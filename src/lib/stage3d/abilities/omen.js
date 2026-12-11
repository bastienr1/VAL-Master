// Omen in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Dark Cover, Paranoia, Shrouded Step and From the Shadows
// (C:\Claude-tools\map-3d\index.html, proof v2.3, passed with his look 2026-12-11), drawn from the shapes omenShapes.ts makes
// out of the replay file. The game's own models and textures come from the abilities pack; how they are put together is the
// page's, copied as it is, its globals swapped for the app's effects kit (by C:\Claude-tools\map-3d\checks\gen_omen_app.py),
// then the app's glue (the pools, at the end). A change to the page's Omen goes here too. Each in the team's own look: cyan
// for the viewer's team, red for the other (the dark pieces are the same for both).
// From the game files (13.11):
// Dark Cover: the orb (an opaque dark ball, its tail cups and torn ribbon) flies straight, stops; the ball forms there (lilac,
//   darkening, the halo, the implosion, the dark ring); 1 s later the smoke opens on it, sinks to the floor and lives 16 s: the
//   solid dark dome, its wisp and haze shells, the cellular ring on the floor, the shock ring, the ash, the end warning in its
//   last 1.75 s and the outro (the dome gone in 0.13 s, the shells flashing out, the air splits, the ash burst).
// Paranoia: the dark hood rushing ahead with three strands round its flight line, the glow, orb and sparks ahead of it, the cast
//   flash; 25 m in 1.25 s, gone by 1.5 s. The Nearsight dark on each head it hit.
// Shrouded Step: at his feet the dark stain, the rising wisps and his hands' glows; at the destination the disc, the floor
//   cone, the tube, the cocoons rising, the column, the sparks and the late rings; cut short (suppressed or killed), only the
//   dark puff where he stood, and that only if he lives.
// From the Shadows: the orb in his hand while he picks the spot; where he stands the darkening, the smoke columns, the pool and
//   the vanish burst; at the destination the tether, the columns, the pool and the shade in his place for 2.5 s; the arrival.
// Left out: the page tints and hides Omen's own pawn through the Step and darkens it before the ultimate's swap; the app's
//   player figures are the stage's own and stay as they are. The shade, which the page draws in his pawn's place, is drawn
//   here from the shape (his path and facing). A Dark Cover's sink is set again from the stage's walked floor under it
//   (OMEN_TIMES.groundRest), nearer the game's than the shape's own. Its random spreads are seeded by the effect, so they
//   differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, abs, pow, floor, atan, select, dot, normalize, frontFacing,
  positionLocal, positionWorld, normalLocal, normalWorld, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import { DEG, add3, sub3, mul3, crossJ, normJ, axes, frameAlong, relAxes, lerp, clampJ, rnd, seedOf, SHEETS } from './fx.js';
import { OMEN_TIMES, sinkOf } from './omenShapes.ts';

/** The pack's models Omen needs, and the textures by role (Fade's flow texture too: his smoke's shells scroll with it). */
export const OMEN_MODELS = [
  'omen-darkcover-dome', 'omen-darkcover-dome-overlay', 'omen-darkcover-orb-sphere', 'omen-darkcover-orb-bowl', 'omen-darkcover-orb-bowlb',
  'omen-darkcover-airsplit', 'omen-darkcover-warn-dome', 'omen-paranoia-dome-inner', 'omen-paranoia-dome-outer', 'omen-paranoia-tendril',
  'omen-step-portal', 'omen-step-portalB', 'omen-step-portal-ground', 'omen-step-form', 'omen-step-formB', 'omen-step-wisp-line',
  'omen-shadows-shade', 'omen-shadows-summon-smoke', 'omen-shadows-summon-smokeB', 'omen-shadows-groundtether',
  'omen-shadows-equip-powercharge', 'omen-shadows-equip-back-smoke',
];
/** Omen's sprite sheets (columns and rows in SHEETS). */
const OMEN_SHEETS = ['omRadial', 'omCollapse', 'omEther', 'omRawEther', 'omAsh', 'omEmber', 'omBurst', 'omSpark', 'omSparkle', 'omTri', 'omGlowTex', 'omBlast'];
export const OMEN_ROLES = [
  'omCells', 'omTile', 'omTile90', 'omTwist', 'omScroll', 'omScroll2', 'omBallForm', 'omTailMasks', 'omStrip', 'omTris', 'omWrap', 'omWrapBand',
  'omTendril', 'omTendrilMask', 'omPower', 'omSplit', 'omEyes', 'omStreaks', ...OMEN_SHEETS, 'fdFlow',
];
export const OMEN_KINDS = ['darkcover', 'paranoia', 'step', 'shadows'];

// The game's colours as the page takes them: an emissive's colour (its brightest channel to 1) and a plain one, in display values.
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
const shownRGB = c => c.map(v => toScreen(clampJ(v, 0, 1)));
/** A player's feet below the middle their path keeps (the capsule's half height, 93.3 cm). */
const FEET_BELOW = 0.933;
const TAU = Math.PI * 2;

/** A path's middle at `t` (`[t, x, y, z, ...]` rows: a player's path or a flight's track), held at its ends. */
function pathAt(path, t) {
  let lo = 0, hi = path.length - 1;
  if (t <= path[0][0]) return path[0].slice(1, 4);
  if (t >= path[hi][0]) return path[hi].slice(1, 4);
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
  const a = path[lo], b = path[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(k => lerp(a[k], b[k], f));
}
/** His yaw (radians) at `t` from `[t, yaw]` rows, turning the short way between them; 0 without rows. */
function yawAt(rows, t) {
  if (!rows?.length) return 0;
  let lo = 0, hi = rows.length - 1;
  if (t <= rows[0][0]) return rows[0][1];
  if (t >= rows[hi][0]) return rows[hi][1];
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid; }
  const a = rows[lo], b = rows[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return a[1] + ((((b[1] - a[1]) % TAU) + TAU + Math.PI) % TAU - Math.PI) * f;
}

/**
 * Omen's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape; `stage` for the walked floor.
 */
export function createOmen(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3();
  const now = { t: 0 };
  /** What a shape keeps once worked out (a Dark Cover's sink on this map), without writing into it. */
  const kept = new WeakMap();
  const once = (g, key, make) => {
    let all = kept.get(g);
    if (!all) kept.set(g, (all = {}));
    if (!(key in all)) all[key] = make();
    return all[key];
  };
  /** A Dark Cover with its sink set again from the stage's walked floor under its spot: the map's floor is nearer the game's
   *  trace than the players' feet the shape had (the page's 57 smokes within 0.9 cm median, 0.12 m at most); else the shape's. */
  const settled = g => once(g, 'settled', () => {
    const h = stage?.ground?.(g.at[0], g.at[1]);
    return Number.isFinite(h) ? { ...g, fall: sinkOf(g.open, g.at[2], Math.min(g.at[2], h + OMEN_TIMES.groundRest)) } : g;
  });
  /** The half of a round shell nearer the eye (false on the far half), whichever way its faces are wound. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));

  // ── From the page: Fade's kit he draws with, his team looks, his helpers, his materials and his draws ──────────
  const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  /** The axes turned by `a` about their own z. */
  const turnAbout = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [add3(mul3(x, c), mul3(y, s)), add3(mul3(x, -s), mul3(y, c)), z]; };
  /** How far through its life something born at `born` and living `life` (both ms) is at `t`, or -1 outside it. */
  const lifeOf = (t, born, life) => (t < born || t >= born + life ? -1 : (t - born) / life);
  /** A pool's mesh on the axes, scaled (one number, or x, y, z), at `at`; its values set. */
  function fdPut(key, [x, y, z], s, at, values = {}) {
    const [sx, sy, sz] = Array.isArray(s) ? s : [s, s, s];
    const mesh = fx.place(fx.take(key), axes(mul3(x, sx), mul3(y, sy), mul3(z, sz), at));
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) mesh.userData[k].set(...v); else mesh.userData[k] = v; }
    return mesh;
  }
  /** A soft round patch flat on the floor (the glow's look): dark under the ink pieces. */
  function fdShadow(at, r, colour, alpha) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const m = fx.place(fx.take('glow'), axes([r, 0, 0], [0, r, 0], [0, 0, 1], add3(at, [0, 0, 0.035])));
    m.userData.inner.set(...colour); m.userData.outer.set(...colour); m.userData.deep.set(...colour); m.userData.alpha = Math.min(alpha, 1);
  }
  /** A glow facing the eye that sits where it is (fxGlow brings its own towards the eye): the dark backings. */
  function fdBacking(at, r, colour, alpha) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const m = fx.place(fx.take('glow'), fx.facingSquare(r, r, at, 0, 0));
    m.userData.inner.set(...colour); m.userData.outer.set(...colour); m.userData.deep.set(...colour); m.userData.alpha = Math.min(alpha, 1);
  }
  /** A sprite standing on the floor at `at`, turned to the eye about the upright, `w` either side and `h` tall (the geysers). */
  function fdStanding(sheet, at, w, h, frame, tint, alpha) {
    if (!(alpha > 0)) return;
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    const mesh = fx.place(fx.take(sheet), axes(mul3(across, w), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2])));
    const [cols, rows] = SHEETS[sheet], n = cols * rows, f = ((Math.floor(frame) % n) + n) % n;
    mesh.userData.cell.set((f % cols) / cols, Math.floor(f / cols) / rows, 1 / cols, 1 / rows);
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** A ribbon flat on the floor through `points` (the Terror Trail), `half` metres either side. */

  const OMEN = {
    dc: { delay: 300, duration: 14700, life: 16000, coreCm: 410.4, wispCm: 415, hazeCm: 470.7, floorCm: 564, warnCm: 443.7 },
  };
  const OM_SIDE = {
    ally: {
      hot: gameRGB([0, 3, 4]), flash: gameRGB([0.4, 10, 9.6]), spark: gameRGB([0, 4.5, 6]), column: gameRGB([0, 1.5, 2]), glow: gameRGB([0, 6.22, 10]),
      orb: gameRGB([0.625, 4.87, 5]), ether: gameRGB([1.4, 5.92, 7]), sparkle: gameRGB([0, 0.82, 1]), cast: gameRGB([1.667, 5, 10]), ring: gameRGB([0.5, 1.5, 3]),
      hand: gameRGB([0, 19.1, 25]), eye: gameRGB([0, 10, 9.58]), rim: gameRGB([1, 4.5, 5]), disc: gameRGB([0.35, 0.3, 1]),
      body: shownRGB([0.0268, 0.0553, 0.1979]), smoke: shownRGB([0.012, 0.013, 0.045]), form: [0.0706, 0.0654, 0.1046], implode: shownRGB([0.0428, 0.04, 0.1]),
      upper: shownRGB([0.0773, 0.075, 0.25]), lower: shownRGB([0.3, 0.312, 0.5]), headTop: shownRGB([0.0078, 0.007, 0.035]), headLow: shownRGB([0.0302, 0.0314, 0.15]),
      burst: [0.92, 0.9, 0.98], vanish: gameRGB([0, 3, 4]), foe: 0,
      inside: gameRGB([0, 3, 4]).map(v => v * 0.5 + 0.008),
    },
    enemy: {
      hot: gameRGB([4, 0, 0.2]), flash: gameRGB([4, 0, 0.2]), spark: gameRGB([6, 0, 0.3]), column: gameRGB([4, 0, 0.2]), glow: gameRGB([10, 0.812, 1.409]),
      orb: gameRGB([5, 0.869, 1.218]), ether: gameRGB([7, 1.853, 1.75]), sparkle: gameRGB([5, 0.75, 1]), cast: gameRGB([10, 1, 2]), ring: gameRGB([20, 0.5, 0.5]),
      hand: gameRGB([30, 0.2, 0.2]), eye: gameRGB([20, 4.1, 1.7]), rim: gameRGB([5, 0.1, 0]), disc: gameRGB([20, 0.6, 0.6]),
      body: shownRGB([1, 0.2, 0.35]), smoke: shownRGB([0.04, 0.006, 0.014]), form: [0.1046, 0.0391, 0.0559], implode: shownRGB([0.1, 0.0261, 0.0404]),
      upper: shownRGB([0.15, 0.0324, 0.0657]), lower: shownRGB([0.35, 0.0862, 0.1352]), headTop: shownRGB([0.025, 0.0098, 0.0185]), headLow: shownRGB([0.1, 0.0204, 0.0395]),
      burst: shownRGB([0.035, 0.0225, 0.05]), vanish: gameRGB([10, 0.3, 0.3]), foe: 1,
      inside: gameRGB([4, 0, 0.2]).map(v => v * 0.5 + 0.008),
    },
  };
  const omSide = team => OM_SIDE[team === 'enemy' ? 'enemy' : 'ally'];
  // The dark pieces, the same for both teams, as the screen shows them.
  const OM_DARK = {
    ink: shownRGB([0.0163, 0.0093, 0.0469]), core: shownRGB([0.0146, 0.0105, 0.03]), vein: shownRGB([0.066, 0.06, 0.2]), lilac: gameRGB([0.975, 1.07, 1.5]),
    decal: shownRGB([0.0646, 0.0477, 0.1]), ash: shownRGB([0.0224, 0.012, 0.04]), shock: shownRGB([0.0762, 0.06, 0.1]), halo: shownRGB([0.0355, 0.028, 0.07]),
    ring: shownRGB([0.0175, 0.0123, 0.035]), stain: shownRGB([0.018, 0.0121, 0.04]), disc: shownRGB([0.015, 0.0105, 0.03]), whisp: shownRGB([0.0238, 0.016, 0.04]),
    ember: shownRGB([0.0452, 0.036, 0.06]), collapse: shownRGB([0.0319, 0.025, 0.05]), split: shownRGB([0.2, 0.19, 0.3]), pool: shownRGB([0.006, 0.005, 0.012]),
    warn: gameRGB([0.28, 0.4947, 3.5]), wisp: shownRGB([0.16, 0.15, 0.3]), haze: shownRGB([0.05, 0.042, 0.1]),
  };
  /** A value from (time, value) keys, straight between them, held past the ends. */
  const omKeys = (keys, x) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / Math.max(keys[i][0] - keys[i - 1][0], 1e-6));
    return keys[keys.length - 1][1];
  };
  /** His forward and right on the map at `t` (Unreal yaw 0 is the map's +y), from his track's yaw the shape keeps. */
  function omenFacing(g, t) {
    const yaw = yawAt(g.facing, t);
    return { forward: [Math.sin(yaw), Math.cos(yaw), 0], right: [Math.cos(yaw), -Math.sin(yaw), 0] };
  }
  /** A point on his body, `off` across the floor from his feet and `up` metres high, moved out to the page's player cylinder
   *  (0.45 m round, grown with the zoom as the cylinder is) so what he holds is not inside it; `up` grows as its height. */
  function omOut(feet, off, up) {
    const grow = fx.grown(0.45, 7, feet, 6), r = 0.45 * grow + 0.1, len = Math.hypot(off[0], off[1]), k = len < r ? r / Math.max(len, 1e-6) : 1;
    return [feet[0] + off[0] * k, feet[1] + off[1] * k, feet[2] + up * Math.sqrt(grow)];
  }
  /** His feet at `t` from the entry's own path (the body's middle, every 25 ms). */
  const omenFeet = (g, t) => { if (!g.path?.length) return g.feet; const p = pathAt(g.path, t); return [p[0], p[1], p[2] - FEET_BELOW]; };
  /** A sheet's frame flat on the floor (decals that project down), half `r` across, turned by `rot`. */
  function omFlat(sheet, at, r, tint, alpha, rot = 0, frame = 0) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const [cols, rows] = SHEETS[sheet], n = cols * rows, f = ((Math.floor(frame) % n) + n) % n, c = Math.cos(rot) * r, s = Math.sin(rot) * r;
    const mesh = fx.place(fx.take(sheet), axes([c, s, 0], [-s, c, 0], [0, 0, 1], add3(at, [0, 0, 0.03])));
    mesh.userData.cell.set((f % cols) / cols, Math.floor(f / cols) / rows, 1 / cols, 1 / rows);
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** A soft flat patch on the floor, `rx` by `ry` metres either side, along `dir`: the game's flat glows (BlueGlowFloor). */
  function omFloorGlow(at, dir, rx, ry, colour, alpha) {
    if (!(alpha > 0)) return;
    const d = normJ([dir[0], dir[1], 0]), side = [-d[1], d[0], 0];
    const mesh = fx.place(fx.take('omSoft'), axes(mul3(d, rx), mul3(side, ry), [0, 0, 1], add3(at, [0, 0, 0.04])));
    mesh.userData.tint.set(...colour); mesh.userData.alpha = Math.min(alpha, 1); mesh.userData.hot = 0;
  }
  /** A soft glow facing the eye, `half` metres out, with a white heart as strong as `hot`. */
  function omSoft(at, half, tint, alpha, hot = 0) {
    if (!(alpha > 0) || !(half > 0)) return;
    const mesh = fx.place(fx.take('omSoft'), fx.facingSquare(half, half, at, 0, half * 0.9));
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1); mesh.userData.hot = hot;
  }
  /** A soft glow standing on the floor, turned to the eye about the upright: `w` either side, `h` tall (BlueGlowVert). */
  function omStanding(at, w, h, tint, alpha) {
    if (!(alpha > 0)) return;
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    const mesh = fx.place(fx.take('omSoft'), axes(mul3(across, w), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2])));
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1); mesh.userData.hot = 0;
  }
  /** One air-split ring (3P_X_airsplit, r 74.6 cm, ±14.6): its 6-frame streak flipbook over its life. */
  function omRing(at, rxy, rz, life, tint, alpha) {
    if (life < 0 || life >= 1 || !(alpha > 0)) return;
    const k = rxy / 74.6, h = rz / 14.6;
    fdPut('omRing', FLAT, [k, k, h], at, { frame: Math.min(5, life * 6), tint, alpha });
  }


  // The materials.
  /** The soft glow: the tint fading out from the middle as (1 - d)^2.2, a white heart for `hot`. */
  function omenSoftMaterial() {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), tint = userData('tint', 'vec3'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const d = positionLocal.xy.length();
      Discard(d.greaterThanEqual(1));
      const heart = pow(d.oneMinus(), 7).mul(hot);
      return vec4(fx.untoneHeld(mix(tint, vec3(1, 1, 1), clamp(heart, 0, 1))), pow(d.oneMinus(), 2.2).mul(alpha));
    })();
    return m;
  }
  /** Dome_Inner on Wraith_Dome (r 50.05, v from the top to the bottom): Dark Cover's solid dark core, Masked as the game has it. The
   *  twisted rope bands (wraith_dissolve_height90) and the cells (Wraith_4Xtile_wblur) turn slowly in it, lighter where they cross,
   *  lighter at its edge; it rises from the floor as it forms (DissolveDownUP) and is eaten away in 0.13 s at its end. */
  function omenCoreMaterial(cells, twist, depthOnly) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const clock = userData('clock', 'float'), reveal = userData('reveal', 'float'), gone = userData('gone', 'float'), lit = userData('lit', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      // Round the dome by its UVs, over its caps flat from above (the UVs pinch at the poles), blended by how much the surface faces up.
      const st = meshUV(), up = st.y.oneMinus(), cap = smoothstep(0.55, 0.85, abs(normalLocal.z)), top = positionLocal.xy.div(50.05);
      const two = (map, side, flat) => mix(texture(map, side), texture(map, flat), cap);
      const rope = two(twist, vec2(st.x.mul(2).add(st.y.mul(0.6)).add(clock.mul(0.012)), st.y.mul(1.5).sub(clock.mul(0.02))), top.mul(0.65).add(clock.mul(0.012))).r;
      const c1 = two(cells, vec2(st.x.mul(6).sub(clock.mul(0.01)), st.y.mul(4).sub(clock.mul(0.035))), top.mul(1.05).add(vec2(0.13, clock.mul(-0.02))));
      const c2 = two(cells, vec2(st.x.mul(3).add(0.37).add(clock.mul(0.006)), st.y.mul(2).sub(clock.mul(0.015))), top.mul(0.52).add(vec2(0.41, clock.mul(-0.01))));
      const edge = up.mul(0.75).add(rope.mul(0.25)), eat = c2.g.mul(0.6).add(rope.mul(0.4));
      Discard(edge.greaterThan(reveal).or(eat.lessThan(gone)));
      if (depthOnly) return vec4(0, 0, 0, 1);
      const streaks = smoothstep(0.72, 0.95, c1.r).mul(c2.a.mul(0.6).add(0.4)).add(smoothstep(0.78, 0.95, c2.b).mul(0.5));
      let col = mix(vec3(...OM_DARK.core), vec3(...OM_DARK.vein), clamp(streaks.mul(lit).mul(0.45).add(rope.mul(0.12)), 0, 1));
      col = mix(col, vec3(...OM_DARK.vein), pow(facingK().oneMinus(), 2).mul(0.5));
      col = mix(col, col.mul(vec3(1.6, 0.55, 0.65)), foe.mul(0.35));   // the enemy's slot (Foe_Color): by eye, a red lean
      const lip = smoothstep(reveal.sub(0.05), reveal, edge).add(smoothstep(gone, gone.add(0.08), eat).oneMinus());
      return vec4(fx.untone(mix(col, vec3(...OM_DARK.lilac).mul(0.8), clamp(lip.mul(0.7), 0, 1))), 1);
    })();
    return m;
  }
  /** Dome_outter (the wisp shell, Wraith_Scroll_masks) and Dome_Overlay (the haze, Wraith_Scroll2_Grayscale) round the core: the blob
   *  outlines drifting over it on the flow map, pale lilac, strongest at its edge; the haze's chimney fades out above the dome. */
  function omenShellMaterial(blobs, flow, haze) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), rim = pow(facingK().oneMinus(), 1.5), cap = smoothstep(0.55, 0.85, abs(normalLocal.z));
      const warp = texture(flow, vec2(st.x.mul(2).add(clock.mul(0.01)), st.y)).rg.sub(0.5).mul(0.08);
      const drift = vec2(clock.mul(haze ? -0.006 : 0.01), clock.mul(-0.03));
      const side = texture(blobs, vec2(st.x.mul(haze ? 2 : 3), st.y.mul(haze ? 1 : 1.5)).add(warp).add(drift));
      const flat = texture(blobs, positionLocal.xy.div(haze ? 170 : 105).add(warp).add(drift));
      const b = mix(side, flat, cap), k = haze ? b.r : max(b.r, b.b.mul(0.7));
      const top = haze ? smoothstep(58, 95, positionLocal.z).oneMinus() : float(1);
      const a = k.mul(mix(float(0.05), float(0.32), rim)).add(rim.mul(haze ? 0.22 : 0.1));
      return vec4(fx.untoneHeld(tint), clamp(a, 0, 1).mul(top).mul(alpha));
    })();
    return m;
  }
  /** wraith_pan_grenade_3P on the orb (SphereSolid, opaque): dark with the cells turning on it, a lilac edge. */
  function omenOrbMaterial(cells) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), c = texture(cells, vec2(st.x.mul(2).add(clock.mul(0.3)), st.y.mul(2)));
      const col = mix(vec3(...OM_DARK.core), vec3(...OM_DARK.vein), smoothstep(0.7, 0.95, c.r).mul(0.8));
      return vec4(fx.untone(mix(col, vec3(...OM_DARK.lilac).mul(0.7), pow(facingK().oneMinus(), 2).mul(0.6))), 1);
    })();
    return m;
  }
  /** Wraith_4_Grenade_Form on the forming ball: Wraith_4_ball_form's cloudy cells in its colour (bright at first, darkening), see-through
   *  in the middle and thicker at its edge. */
  function omenFormMaterial(cloud) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), c = texture(cloud, vec2(st.x.mul(2).add(clock.mul(0.4)), st.y.sub(clock.mul(0.6))));
      const rim = pow(facingK().oneMinus(), 1.2);
      return vec4(fx.untoneHeld(tint.mul(c.g.mul(0.5).add(0.6))), clamp(c.r.mul(0.5).add(rim.mul(0.7)).add(0.25), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Wraith_4_trail on the tail cups (v from the nose to the open end): the cells running back along it, fading to the end. */
  function omenTailMaterial(masks, cells) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), along = clamp(st.y, 0, 1);
      const c = texture(cells, vec2(st.x.mul(2), along.mul(3).sub(clock.mul(1.6))));
      const fade = texture(masks, vec2(0.5, along)).r.mul(pow(along.oneMinus(), 1.3));
      return vec4(fx.untoneHeld(tint), clamp(c.g.mul(1.2).sub(0.1), 0, 1).mul(fade).mul(alpha));
    })();
    return m;
  }
  /** wraith_tearaway: the orb's ribbon (Wraith_Dissolve_Strip_Grayscale), torn, running back from the orb (u 1 at its head). */
  function omenStripMaterial(strip) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const u = positionLocal.x.mul(0.5).add(0.5), v = positionLocal.y.mul(0.5).add(0.5);
      const k = texture(strip, vec2(u.mul(0.6).add(clock.mul(0.9)), v)).r;
      return vec4(fx.untoneHeld(tint), k.mul(smoothstep(0, 0.5, u)).mul(smoothstep(0.92, 1, u).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The flat ring on the floor (Wraith_4_DecalGround: an ellipsoid decal, radius 0.7, radial thickness 0.3, soft): Wraith_4Xtile90's
   *  cells round it (cylindrical, ×3, scrolling in). */
  function omenFloorMaterial(cells) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3'), ring = userData('ring', 'float'), soft = userData('soft', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      Discard(r.greaterThanEqual(1));
      const round = atan(p.y, p.x).div(2 * Math.PI).add(0.5);
      const cell = texture(cells, vec2(round.mul(3).add(clock.mul(0.02)), r.mul(1.5).sub(clock.mul(0.2)))).r;
      const band = smoothstep(ring.sub(soft), ring, r).mul(smoothstep(0.86, 1, r).oneMinus()).add(smoothstep(0, ring, r).oneMinus().mul(0.35));
      return vec4(fx.untoneHeld(tint.mul(cell.mul(0.5).add(0.75))), clamp(band.mul(cell.mul(0.7).add(0.45)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** M_SmokeWarn on its dome: the blue triangles turning round it (T_SmokeIndicator_Triangles3), brighter in the band that runs down
   *  it as the smoke's time runs out (SmokeDropController); laid over the board, not added. */
  function omenWarnMaterial(tris) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3'), drop = userData('drop', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), k = texture(tris, vec2(st.x.add(clock.mul(0.045)).mul(10), st.y.mul(5))).r;
      const band = smoothstep(0, 0.25, abs(st.y.sub(drop))).oneMinus();
      return vec4(fx.untoneHeld(tint), clamp(k.mul(band.mul(0.6).add(0.4)).add(pow(facingK().oneMinus(), 3).mul(0.25)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** air_splitting on the ring (u round it, v down it): the streaks of airsplitter_anim's six rows, one row a frame. */
  function omenRingMaterial(sheet) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), frame = userData('frame', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), a = texture(sheet, vec2(st.x.mul(2), clamp(st.y, 0.02, 0.98).add(floor(frame)).div(6))).a;
      return vec4(fx.untoneHeld(tint), a.mul(alpha));
    })();
    return m;
  }
  /** q_ball_wrap on the Paranoia hood (u round the bell, v from its open rim to its tip): the wrap's smoke (its alpha) panning to the
   *  tip in q_ball_wrap_alpha's band, near-black violet with its paler streaks. */
  function omenHoodMaterial(wrap, band) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), outer = userData('outer', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV();
      const w = texture(wrap, vec2(st.x.mul(2).add(outer.mul(0.37)), st.y.mul(1.2).sub(clock.mul(0.9)).add(outer.mul(0.21))));
      const b = texture(band, vec2(0.5, clamp(st.y, 0.01, 0.99))).r;
      const col = mix(vec3(...OM_DARK.ink), vec3(...OM_DARK.lilac).mul(0.75), smoothstep(0.72, 1, w.r).mul(0.7));
      return vec4(fx.untoneHeld(col), w.a.mul(b).mul(alpha).mul(mix(float(1), float(0.7), outer)));
    })();
    return m;
  }
  /** Q_Tendril_A / Q_Tendril_B on the strands (v from the head to the tail): q_tendril's streaks running back along them, q_tendril_mask's
   *  fade; the front faces dark, the inside the team's colour (×2 in the game); grown from the head as it is revealed. */
  function omenTendrilMaterial(strand, mask) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), reveal = userData('reveal', 'float'), front = userData('front', 'vec3'), back = userData('back', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV();
      const k = texture(strand, vec2(st.x, st.y.mul(2).sub(clock.mul(1.5))));
      const fade = texture(mask, vec2(0.5, clamp(st.y, 0.01, 0.99))).r;
      const grow = smoothstep(reveal.sub(0.12), reveal, st.y).oneMinus();
      const col = select(frontFacing, mix(front, vec3(...OM_DARK.lilac).mul(0.7), smoothstep(0.75, 1, k.r).mul(0.5)), back);
      return vec4(fx.untoneHeld(col), k.a.mul(fade).mul(grow).mul(alpha).mul(select(frontFacing, float(1), float(0.6))));
    })();
    return m;
  }
  /** The smoke meshes (the Step's tubes, cocoons, floor cone and strands; the ultimate's columns, tether and equip smoke): the cells
   *  (Wraith_4Xtile_wblur) rising through them, eaten from their thin parts as they go (erode), the team's light in their veins, faded
   *  up the mesh by power_charge_mask (masked) or out from the middle (radial: the floor cone). */
  function omenSmokeMaterial(cells, mask) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), dark = userData('dark', 'vec3'), hot = userData('hot', 'vec3');
    const erode = userData('erode', 'float'), scroll = userData('scroll', 'float'), glow = userData('glow', 'float'), radial = userData('radial', 'float'), masked = userData('masked', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV();
      const a = texture(cells, vec2(st.x.mul(2), st.y.mul(1.4).add(clock.mul(scroll))));
      const b = texture(cells, vec2(st.x.mul(3).add(0.41), st.y.mul(0.9).add(clock.mul(scroll).mul(0.55))));
      const soft = a.g.mul(0.55).add(b.a.mul(0.45));
      const veins = smoothstep(0.2, 0.36, a.r).oneMinus().mul(smoothstep(0.45, 0.7, b.g));
      const fadeV = mix(float(1), texture(mask, vec2(0.5, clamp(st.y, 0.01, 0.99))).r, masked);
      const fade = mix(fadeV, smoothstep(0.25, 1, positionLocal.xy.length().div(137)).oneMinus(), radial);
      const keep = smoothstep(erode, erode.add(0.25), soft);
      const col = mix(dark, hot, clamp(veins.mul(glow), 0, 1));
      return vec4(fx.untoneHeld(col), clamp(soft.mul(1.8).sub(0.2).add(veins.mul(glow).mul(0.6)), 0, 1).mul(fade).mul(keep).mul(alpha));
    })();
    return m;
  }
  /** Ethereal_Form on the shade (cm, its hem 15 cm up and its head at 206): a near-black head and dark chest blending to the lighter
   *  robe (Body Gradient), Wraith_4Xtile's veins and the smoke streaks rising through it, frayed into nothing at its hem (tearaway),
   *  a dark outline at its edge (contrast 0.5, darkness 0.8, width 1.75) and the eyes (eyes_mask) in the team's light. */
  function omenShadeMaterial(eyes, cells, streaks) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: true, forceSinglePass: true });
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), upper = userData('upper', 'vec3'), lower = userData('lower', 'vec3');
    const headTop = userData('headTop', 'vec3'), headLow = userData('headLow', 'vec3'), eye = userData('eye', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), h = clamp(positionLocal.z.sub(15).div(191), 0, 1);
      const n = texture(cells, vec2(st.x.mul(2), st.y.mul(2).add(clock.mul(0.25)))).r;
      const s = texture(streaks, vec2(st.x, st.y.add(clock.mul(0.1)))).r;
      let col = mix(lower.mul(0.45), upper.mul(0.75), smoothstep(0.36, 0.62, h.add(n.sub(0.5).mul(0.12))));   // darker than the colours: they light a see-through form
      col = mix(col, mix(headLow, headTop, smoothstep(0.9, 1, h)), smoothstep(0.84, 0.9, h));
      col = mix(col, col.mul(0.55), smoothstep(0.55, 0.85, n).mul(0.5));
      col = mix(col, col.mul(0.2), pow(facingK().oneMinus(), 1.75).mul(0.8));
      const fray = smoothstep(0.02, 0.32, h.add(n.mul(0.22)).add(s.mul(0.16)).sub(0.19));
      const e = clamp(texture(eyes, st).r.mul(4), 0, 1);
      Discard(fray.lessThan(0.06).and(e.lessThan(0.05)));
      const a = mix(float(0.38), float(1), smoothstep(0.42, 0.7, h)).mul(fray);
      return vec4(fx.untone(mix(col, eye, e)), clamp(a.add(e), 0, 1).mul(alpha));
    })();
    return m;
  }

  // Dark Cover.
  /** Dark Cover: the orb's flight, the ball forming where it stops, the smoke where the zone is (as low as it has sunk). */
  function drawDarkCover3d(g) {
    const t = now.t, side = omSide(g.side), seed = seedOf(`omen:${g.effect}`);
    const end = g.track?.length ? g.track[g.track.length - 1] : null;
    if (end) {
      const dir = normJ(g.track[0].slice(4, 7)), frame = frameAlong(dir), stopAt = end.slice(1, 4);
      if (t >= g.launch && t < g.stop + 250) drawDarkCoverOrb(g, t, dir, frame, t < g.stop ? pathAt(g.track, t) : stopAt);
      if (t >= g.stop && t < (g.gone ?? g.open + 500)) drawDarkCoverForming(g, t - g.stop, stopAt, side);
    }
    const ms = t - g.open;
    if (ms >= 0 && ms < Math.min(OMEN.dc.life, (g.close ?? Infinity) - g.open)) drawDarkCoverSmoke(g, ms, darkCoverCentre(g, t), side, seed);
  }
  /** The smoke's centre at `t`: its spot, at the height the replay has it at as it sinks. */
  function darkCoverCentre(g, t) {
    let z = g.at[2];
    for (const [ft, fz] of g.fall || []) { if (ft > t) break; z = fz; }
    return [g.at[0], g.at[1], z];
  }
  /** The orb in flight (Wraith_4_Projectile, +X along the flight): the opaque ellipsoid, the two tail cups growing to 4.4 m in 0.5 s,
   *  the torn ribbon, the cyan sparks at the launch; it fades for 0.25 s where it stops. */
  function drawDarkCoverOrb(g, t, dir, frame, at) {
    const age = t - g.launch, fade = t < g.stop ? 1 : 1 - (t - g.stop) / 250, grow = fx.grown(0.3, 6, at, 5), clock = age / 1000;
    const [x, y, z] = relAxes(frame, [0, 0, (seedOf(String(g.launch)) % 120)]);
    fdPut('omOrb', [x, y, z], [0.22 * grow, 0.156 * grow, 0.156 * grow], at, { clock });
    const tail = clampJ(age / 500, 0, 1) * fade, nose = add3(at, mul3(dir, 0.269 * Math.max(1, grow * 0.6))), r = 0.045 * Math.sqrt(grow);
    if (tail > 0.01) {
      fdPut('omTail', frame, [0.22 * tail, r, r], nose, { alpha: fade, clock, tint: OM_DARK.ink });
      fdPut('omTailB', frame, [0.22 * tail * 0.96, r * 0.92, r * 0.92], nose, { alpha: fade * 0.9, clock: clock + 0.3, tint: OM_DARK.core });
    }
    const length = 4.6 * clampJ(omKeys([[125, 0], [250, 0.478], [375, 0.85], [500, 1]], age), 0, 1);
    if (length > 0.05) {
      const toEye = normJ(sub3(fx.eyeAt(), at)), across = normJ(crossJ(dir, toEye));
      const centre = add3(at, mul3(dir, 0.27 - length / 2));
      const mesh = fx.place(fx.take('omStrip'), axes(mul3(dir, length / 2), mul3(across, 0.325 * Math.sqrt(grow)), crossJ(dir, across), centre));
      mesh.userData.tint.set(...OM_DARK.ink); mesh.userData.alpha = 0.85 * fade; mesh.userData.clock = clock;
    }
    for (const [born, life] of [[250, 700], [400, 800]]) {
      const l = lifeOf(age, born, life);
      if (l >= 0) fx.sprite('omEther', gameRGB([0, 3, 5]), l * 20, at, 0.25 * grow, 0.25 * grow, born, 0.7 * (1 - l));
    }
  }
  /** Wraith_4_3P_Initiate_VFX at the stop (`ms` from it): the ball growing to 52.5 cm (lilac at first, darkening), the dark halo, the
   *  inner disc, the wisps, the implosion at 0.75 s and the dark ring at 1.2 s (the zone opens at 1.0 s; it all ends at 1.5 s). */
  function drawDarkCoverForming(g, ms, at, side) {
    const s = ms / 1000, grow = fx.grown(0.5, 8, at, 4);
    let l = lifeOf(ms, 300, 1200);
    if (l >= 0) {
      const r = 0.3 * omKeys([[0, 0], [0.3, 0.997], [0.6, 1.375], [0.9, 1.75]], l) * grow, k = l < 0.2 ? 15 : lerp(15, 1, (l - 0.2) / 0.8);
      if (r > 0.005) fdPut('omBall', FLAT, r, at, { alpha: 0.95, clock: s, tint: shownRGB(side.form.map((v, i) => v * (i === 2 ? Math.min(k, 12) : k))) });
    }
    l = lifeOf(ms, 250, 800);
    if (l >= 0) fdBacking(at, lerp(0.5, 1.5, l) * grow, OM_DARK.halo, lerp(0.65, 0.8, l) * Math.min(1, (1 - l) * 4));
    l = lifeOf(ms, 300, 1000);
    if (l >= 0 && l < 0.85) {
      const r = 0.75 * clampJ(l / 0.47, 0, 1) * grow, fade = l < 0.7 ? 1 : (0.85 - l) / 0.15;
      omSoft(at, r * 1.4, side.disc, 0.8 * fade, side.foe ? 0.3 : 1);
    }
    for (const [born, life, half] of [[400, 800, 1.0], [250, 700, 1.125]]) {
      l = lifeOf(ms, born, life);
      if (l >= 0) fx.sprite('omRawEther', OM_DARK.halo, l * 16, at, 0.7 * half * grow, 0.7 * half * grow, born * 0.01, Math.min(1, (1 - l) * 3) * 0.35);
    }
    l = lifeOf(ms, 750, 275);
    if (l >= 0) fx.sprite('omCollapse', side.implode, l * 8, at, 2.5, 2.5, 0, 0.9);
    l = lifeOf(ms, 1200, 450);
    if (l >= 0) fx.sprite('omRadial', OM_DARK.ring, l * 9, at, 2.5 * lerp(1, 2.5, Math.min(1, l * 2)), 2.5 * lerp(1, 2.5, Math.min(1, l * 2)), 0, 1 - l);
  }
  /** The smoke (`ms` from the zone's open), Wraith_4_DomeTwist (component scale 0.82): the core, its shells, the floor ring, the shock
   *  ring, the ash, the end warning and the outro. */
  function drawDarkCoverSmoke(g, ms, c, side, seed) {
    const s = ms / 1000, D = OMEN.dc, out = ms - 15000;
    const floorZ = (g.fall?.length ? g.fall[g.fall.length - 1][1] : c[2]) - 0.65;
    // The core: from 0.2 s, ×0.2 → 1.06 in 86 ms → 1.0 at 100 ms; risen from the floor by 0.5 s; eaten in 0.13 s at 15 s.
    if (ms >= 200 && out < 130) {
      const pop = omKeys([[0, 0.2], [86, 1.06], [100, 1]], ms - 200), k = D.coreCm / 50.05 / 100 * pop;
      fdPut('omCore', FLAT, k, c, { clock: s, reveal: lerp(0.5, 1.1, clampJ((ms - 200) / 300, 0, 1)), gone: out < 0 ? -1 : out / 130,
        lit: clampJ((ms - 550) / 250, 0, 1), foe: side.foe });
    }
    // The wisp shell: in from 0.3 to 2.3 s; at the end a flash (alpha up at 0.15 s, gone by 0.45 s) as it widens ×1.1.
    const wispA = out < 0 ? clampJ((ms - 300) / 2000, 0, 1) : omKeys([[0, 1], [150, 1.6], [450, 0]], out);
    if (wispA > 0) {
      const wide = out < 0 ? 1 : omKeys([[100, 1], [300, 1.1]], out), k = D.wispCm / 50.05 / 100;
      fdPut('omWisps', FLAT, [k * wide, k * wide, k], c, { alpha: Math.min(1, wispA), clock: s, tint: OM_DARK.wisp });
    }
    // The haze: in from 0.8 to 1.5 s; at the end out in 1 s as it widens ×1.25.
    const hazeA = out < 0 ? clampJ((ms - 800) / 700, 0, 1) : 1 - out / 1000;
    if (hazeA > 0) {
      const wide = out < 0 ? 1 : lerp(1, 1.25, out / 1000), k = D.hazeCm / 57.4 / 100;
      fdPut('omHaze', FLAT, [k * wide, k * wide, k], c, { alpha: hazeA * 0.8, clock: s, tint: OM_DARK.haze });
    }
    // The floor ring: from 0.3 s; at the end out from 0.15 to 1 s.
    const floorA = out < 0 ? clampJ((ms - 300) / 500, 0, 1) : omKeys([[150, 1], [1000, 0]], out);
    if (floorA > 0) {
      const r = D.floorCm / 100;
      const mesh = fx.place(fx.take('omFloor'), axes([r, 0, 0], [0, r, 0], [0, 0, 1], [c[0], c[1], floorZ + 0.05]));
      Object.assign(mesh.userData, { alpha: floorA * 0.9, clock: s, ring: 0.7, soft: 0.25 }); mesh.userData.tint.set(...OM_DARK.decal);
    }
    // The shock ring: 0.2 s, for 0.35 s, 10.25 m, ×1.14.
    let l = lifeOf(ms, 200, 350);
    if (l >= 0) fx.sprite('omRadial', OM_DARK.shock, l * 9, c, 5.125 * lerp(1, 1.14, l), 5.125 * lerp(1, 1.14, l), 0, 1 - l);
    // The ash: 30 a second from 0.3 to 10.3 s, 4.5–5.25 m out, orbiting slowly as it rises and fades.
    const first = Math.max(0, Math.floor((ms - 300 - 4000) / 33.3)), last = Math.min(299, Math.floor((ms - 300) / 33.3));
    for (let i = first; i <= last; i++) {
      const born = 300 + i * 33.3, life = lerp(2500, 4000, rnd(seed, i * 7 + 1)), a = (ms - born) / life;
      if (a < 0 || a >= 1) continue;
      const age = (ms - born) / 1000, spin = (rnd(seed, i * 7 + 2) * 2 * Math.PI) + lerp(0.02, 0.1, rnd(seed, i * 7 + 3)) * 2 * Math.PI * age;
      const reach = lerp(4.5, 5.25, rnd(seed, i * 7 + 4)), drift = (1 - Math.exp(-3 * age)) / 3;
      const p = [c[0] + Math.cos(spin) * reach + (rnd(seed, i * 7 + 5) - 0.5) * drift, c[1] + Math.sin(spin) * reach + (rnd(seed, i * 7 + 6) - 0.5) * drift,
        c[2] + lerp(-1.5, 0.5, rnd(seed, i * 7 + 8)) + lerp(0.75, 2.5, rnd(seed, i * 7 + 9)) * drift];
      const size = lerp(0.05, 0.33, rnd(seed, i * 7 + 10)) * lerp(1, 0.5, a);
      fx.sprite('omAsh', OM_DARK.ash, Math.floor(rnd(seed, i * 7 + 11) * 4), p, size, size, rnd(seed, i * 7 + 12) * 6.28 + age, 1 - a);
    }
    // The end warning: 13.5 to 15.25 s, the blue triangles turning on their dome, and the single triangles flying out from 13.6 s.
    l = lifeOf(ms, 13500, 1750);
    if (l >= 0) {
      const k = D.warnCm / 42.66 / 100;
      fdPut('omWarn', FLAT, k, c, { alpha: Math.min(1, lerp(0.25, 1, l)) * Math.min(1, (1 - l) * 8) * 0.85, clock: s, tint: OM_DARK.warn, drop: l });
    }
    for (let i = 0; i < 52; i++) {
      const life = lerp(1000, 1900, rnd(seed, 900 + i)), a = lifeOf(ms, 13600, life);
      if (a < 0) continue;
      const far = i >= 32, r0 = far ? 4.5 : 2.25, theta = rnd(seed, 1000 + i) * 2 * Math.PI, up = rnd(seed, 1100 + i) * 0.9;
      const dirOut = [Math.cos(theta) * Math.sqrt(1 - up * up), Math.sin(theta) * Math.sqrt(1 - up * up), up];
      const drag = lerp(1, 2.6, rnd(seed, 1200 + i)), age = a * life / 1000, flown = r0 + 8 * (1 - Math.exp(-drag * age)) / drag;
      const half = (far ? lerp(0.35, 0.5, rnd(seed, 1300 + i)) : lerp(0.25, 0.4, rnd(seed, 1300 + i))) / 2 * Math.min(1, a * 3);
      fx.sprite('omTri', OM_DARK.warn, 0, add3(c, add3(mul3(dirOut, flown), [0, 0, 0.3 * age])), half, half, lerp(0.1, 0.4, rnd(seed, 1400 + i)) * 6.28 * age, 0.5 * (1 - a));
    }
    // The outro at 15 s: three air splits (one at the middle at once, one 2.5 m above and one below at 15.3 s) and the ash burst.
    if (out >= 0) {
      for (const [born, dz, dim] of [[0, 0.3, 1], [300, 2.5, 0.5], [300, -2.5, 0.5]]) {
        l = lifeOf(out, born, 400);
        if (l >= 0) omRing(add3(c, [0, 0, dz + 0.75 * l * 0.4]), 489 * lerp(0.6, 0.97, l), 192, l, OM_DARK.split, dim * (1 - l));
      }
      for (let i = 0; i < 30; i++) {
        const life = lerp(2000, 3500, rnd(seed, 2000 + i)), a = out / life;
        if (a >= 1) continue;
        const theta = rnd(seed, 2100 + i) * 2 * Math.PI, phi = Math.acos(lerp(-0.3, 1, rnd(seed, 2200 + i))), r0 = lerp(4, 4.5, rnd(seed, 2300 + i));
        const dirOut = [Math.sin(phi) * Math.cos(theta), Math.sin(phi) * Math.sin(theta), Math.cos(phi)], age = out / 1000;
        const flown = r0 + r0 * lerp(1.5, 2.25, rnd(seed, 2400 + i)) * (1 - Math.exp(-7 * age)) / 7, fall = 0.5 * lerp(0.5, 2, rnd(seed, 2500 + i)) * age * age;
        const half = lerp(0.08, 0.16, rnd(seed, 2600 + i)) * lerp(1.5, 0, a);
        fx.sprite('omAsh', OM_DARK.ash, i % 4, add3(add3(c, mul3(dirOut, flown)), [0, 0, -fall]), half, half, rnd(seed, 2700 + i) * 6.28 + age * 2, 1 - a);
      }
    }
  }

  // Paranoia.
  /** Paranoia: the missile (its replay track, straight; 25 m in 1.25 s, fading by 1.5 s), the cast flash, the Nearsight on the hit heads. */
  function drawParanoia3d(g) {
    const t = now.t, side = omSide(g.side), seed = seedOf(`omen:${g.effect}`), age = t - g.launch;
    if (g.track?.length && age >= 0 && t < (g.close ?? g.launch + 1500)) {
      const dir = normJ(g.track[0].slice(4, 7)), frame = frameAlong(dir), at = pathAt(g.track, t), clock = age / 1000;
      const fade = age < 1250 ? 1 : clampJ(1 - (age - 1250) / 250, 0, 1);
      // The hood: the inner bell from the start, the outer from 0.25 s (in by 0.4 s, grown from ×(0.5, 0.3, 0.3) by 1 s); origin 1.48 m ahead.
      const hood = add3(at, mul3(dir, 1.48));
      fdPut('omHood', frame, [0.075, 0.09, 0.09], hood, { alpha: fade, clock, outer: 0 });
      if (age >= 250) {
        const g2 = clampJ((age - 250) / 750, 0, 1), sx = lerp(0.5, 1, g2), syz = lerp(0.3, 1, g2);
        fdPut('omHoodB', frame, [0.075 * sx, 0.09 * syz, 0.09 * syz], hood, { alpha: fade * clampJ((age - 250) / 150, 0, 1), clock: clock + 0.4, outer: 1 });
      }
      // The strands: A (×(30, 10.8, 10.8), pivot 9.75 m back) and B, C (×(15, 17.25, 17.25), 3.28 m back, a third of a turn apart), all
      // turning a full turn a second round the flight line, grown from the head in 0.5 s.
      const spin = 360 * clock, reveal = clampJ(age / 500, 0, 1) * 1.12;
      for (const [scale, back, roll] of [[[0.3, 0.108, 0.108], 9.75, 0], [[0.15, 0.1725, 0.1725], 3.28, 120], [[0.15, 0.1725, 0.1725], 3.28, 240]]) {
        fdPut('omStrand', relAxes(frame, [0, 0, roll + spin]), scale, add3(at, mul3(dir, -back)), { alpha: fade, clock, reveal, front: OM_DARK.ink, back: side.inside });
      }
      // 2.25 m ahead: the centre glow (165 cm, alpha 0.25) and the orb (60 cm), wobbling 7.5 cm round it twice a second; the sparks.
      const wob = [Math.cos(clock * Math.PI) * 0.075, Math.sin(clock * Math.PI) * 0.075], ahead = add3(at, add3(mul3(dir, 2.25), add3(mul3(frame[1], wob[0]), mul3(frame[2], wob[1]))));
      const grow = fx.grown(0.6, 10, ahead, 4);
      omSoft(ahead, 0.825 * grow, side.glow, 0.45 * fade);
      omSoft(ahead, 0.3 * grow, side.orb, fade, 1);
      for (let i = 0; i < 5; i++) {
        const born = i * 333, life = lerp(500, 600, rnd(seed, 30 + i)), l = lifeOf(age, born, life);
        if (l < 0) continue;
        const half = lerp(0.45, 0.6, rnd(seed, 40 + i)) * lerp(1.5, 2, l) / 1.5;
        fx.sprite('omSpark', side.ether, l * 12, add3(ahead, mul3(dir, -0.1 * l)), half, half * 1.05, rnd(seed, 50 + i) * 1.9 - 0.95, 1 - l);
      }
      // The sparkles left behind: 21 a second on a sphere 1.5–2.25 m round the glow, drifting out.
      for (let i = 0; i < 32; i++) {
        const born = i * 47.6, life = lerp(300, 550, rnd(seed, 100 + i)), l = lifeOf(age, born, life);
        if (l < 0) continue;
        const from = add3(pathAt(g.track, g.launch + born), mul3(dir, 2.25));
        const theta = rnd(seed, 200 + i) * 6.28, z = rnd(seed, 300 + i) * 2 - 1, q = Math.sqrt(1 - z * z), out = [q * Math.cos(theta), q * Math.sin(theta), z];
        const r = lerp(1.5, 2.25, rnd(seed, 400 + i)) + lerp(0.5, 1, rnd(seed, 500 + i)) * (1 - Math.exp(-2.5 * l * life / 1000)) / 2.5;
        const half = lerp(0.05, 0.1, rnd(seed, 600 + i)) * omKeys([[0, 0], [0.15, 1.6], [0.8, 1]], l) * fx.grown(0.15, 4, from, 4);
        const tint = side.sparkle.map((v, k) => lerp(v, side.ether[k], l));
        fx.sprite('omSparkle', tint, i % 4, add3(from, mul3(out, r)), half, half, 0, omKeys([[0, 0], [0.14, 0.95], [0.8, 1], [1, 0]], l));
      }
      // The cast flash at his hand (0.3 s): the glow burst, the dark burst, the ring, the orb's disc shrinking.
      if (age < 300) {
        const start = g.track[0].slice(1, 4), l = age / 300, l2 = age / 200;
        if (l2 < 1) {
          omSoft(start, 0.75, side.cast, 0.9 * (l2 < 0.8 ? 1 : (1 - l2) / 0.2), 0.6);
          fdBacking(add3(start, mul3(dir, 0.9)), 1.375, [0, 0, 0], 0.7 * (l2 < 0.8 ? 1 : (1 - l2) / 0.2));
        }
        fx.sprite('omRadial', side.ring, l < 0.2 ? 0 : (l - 0.2) / 0.8 * 9, start, 0.125 * lerp(1, 2.3, l) * 3, 0.125 * lerp(1, 2.3, l) * 3, 0, 1 - l);
        fx.glow(start, lerp(0.375, 0.16, l), side.orb, side.orb, OM_DARK.ink, 0.6 * (1 - l));
      }
    }
    // Nearsight on each head it hit: in over 0.1 s, out over 0.75 s, for as long as the replay has it.
    for (const hit of g.hits || []) {
      if (t < hit.from || t >= hit.to || !hit.path?.length) continue;
      const a = Math.min(1, (t - hit.from) / 100) * Math.min(1, (hit.to - t) / 750), head = add3(pathAt(hit.path, t), [0, 0, 0.69]);
      fx.glow(head, 0.6, [0, 0, 0], [0, 0, 0], [0, 0, 0], 0.95 * a);
      fx.glow(head, 0.5, [0.35, 0.35, 0.35], [0.3, 0.3, 0.32], [0.2, 0.2, 0.22], 0.18 * a);
      fx.glow(head, 0.42, [0.05, 0.04, 0.12], [0.06, 0.05, 0.14], [0.04, 0.03, 0.1], 0.6 * a);
    }
  }

  // Shrouded Step.
  /** Shrouded Step (`ms` from the Depart effect): his hands' glow while he aims, his spot (the stain, the wisp tubes rising, the glows,
   *  the rings and the burst at 1 s), the destination (the dark disc, the floor cone, the tube, the cocoons, the column, the sparks, the
   *  late rings and ash) and the arrival's glows. Omen's own pawn is dissolved in `omenPawn`. */
  /** When a Step was cut short (ms from its Depart): its Depart effect ends well before the arrival (93 and 226 ms in the match), or null. */
  const stepCut = g => (g.arrive == null && g.departEnd != null && g.departEnd - g.depart < 650 ? g.departEnd - g.depart : null);
  function drawStep3d(g) {
    const t = now.t, ms = t - g.depart, s = ms / 1000, side = omSide(g.side), seed = seedOf(`omen:${g.effect}`);
    if (g.depart == null || ms < -900 || ms > 3200) return;
    const F = g.feet, T = g.to, look = [Math.sin((g.yaw ?? 0) * DEG), Math.cos((g.yaw ?? 0) * DEG), 0];
    // Cut short (suppressed, or killed): the replay's Depart ends early and he never arrives. Every piece stops there, as the game's
    // effects follow his Suppressed state or die with him; alive, his spot gets a small dark puff (the game's Activate_Cancel emitter,
    // named in its classes but not in the files: drawn after the spot's own burst, smaller and shorter).
    const cut = stepCut(g);
    if (cut != null && ms >= cut) {
      const l = lifeOf(ms, cut, 470), alive = g.deadAt == null || g.deadAt > g.depart + cut + 30;
      if (l >= 0 && alive) {
        fdShadow(F, 1.2 * lerp(1, 1.3, l), OM_DARK.stain, 0.8 * (1 - l));
        fdStanding('omBurst', F, 0.45, 1.8, l * 16, OM_DARK.whisp, (l < 0.5 ? 1 : (1 - l) * 2) * 0.8);
        omSoft(add3(F, [0, 0, 1]), 0.5, side.hot, 0.5 * (1 - l) * (1 - l), 0.3);
      }
      return;
    }
    // His hands: from the equip until 0.65 s after the depart, two small cyan glows at 1.2 m.
    if (t >= (g.equip ?? g.depart - 530) && ms < 650) {
      const feet = omenFeet(g, t), { forward, right } = omenFacing(g, t), a = Math.min(1, (t - (g.equip ?? g.depart - 530)) / 150) * Math.min(1, (650 - ms) / 150);
      const flare = lifeOf(ms, 118, 529);
      for (const sideOff of [-0.28, 0.28]) {
        const hand = omOut(feet, add3(mul3(right, sideOff), mul3(forward, 0.25)), 1.2), k = fx.grown(0.12, 5, hand, 3);
        const half = flare >= 0 ? 0.125 * lerp(1, 3, flare) : 0.3;   // aiming: the 60 cm fake light on each hand (Equipped-IdleL/R)
        omSoft(hand, half * k, side.hot, flare >= 0 ? 0.9 * (1 - flare) : 0.45 * a, 0.5);
      }
    }
    if (ms < 0) return;
    const smoke = { dark: side.smoke, hot: side.hot, scroll: -0.9, glow: 0.5, masked: 1, radial: 0 };
    // His spot.
    let l = lifeOf(ms, 0, 1294);
    if (l >= 0) fdShadow(F, lerp(0.8, 2.5, clampJ(ms / 280, 0, 1)), OM_DARK.stain, omKeys([[0, 0], [280, 1], [1100, 0]], ms));
    l = lifeOf(ms, 0, 1176);
    if (l >= 0) {
      const h = omKeys([[0, 0.5], [0.5, 1.39], [1, 0.3]], l), xy = lerp(1, 1.5, l), a = omKeys([[0, 0], [270, 1], [1060, 0]], ms);
      fdPut('omPortal', FLAT, [0.01 * xy, 0.01 * xy, 0.012 * h], F, { ...smoke, alpha: a * 0.8, clock: s, erode: 0.1 });
      fdPut('omPortalB', FLAT, [0.01 * xy, 0.01 * xy, 0.012 * h], F, { ...smoke, dark: OM_DARK.ink, glow: 0.4, alpha: a * 0.45, clock: s + 0.5, erode: 0.1 });
    }
    l = lifeOf(ms, 0, 1000);
    if (l >= 0) {
      const xy = 1.2 * omKeys([[0, 1.4], [0.5, 0.94], [1, 1.65]], l), h = 1.2 * omKeys([[0, 0.35], [0.5, 2.07], [1, 0.3]], l), rise = lerp(-1.2, 0, l);
      fdPut('omPortal', FLAT, [0.01 * xy, 0.01 * xy, 0.01 * h], add3(F, [0, 0, rise]), { ...smoke, alpha: 0.75 * (1 - l * l), clock: s * 3.76, erode: lerp(0.35, 0, Math.min(1, l * 2)) });
    }
    for (let i = 0; i < 6; i++) {   // the strands rising round him: 10 a second for 0.6 s
      l = lifeOf(ms, i * 100, lerp(530, 590, rnd(seed, 10 + i)));
      if (l < 0) continue;
      const yaw = rnd(seed, 20 + i) * 6.28, xy = lerp(1.8, 1, l) * lerp(1, 0.5, l), [x, y, z] = turnAbout(FLAT, yaw);
      fdPut('omWisp', [x, y, z], [0.01 * xy, 0.01 * xy, 0.01 * lerp(0.5, 1, l)], F, { ...smoke, dark: side.inside, glow: 0.6, alpha: 0.6 * (1 - l), clock: s, erode: l * 0.5, masked: 0 });
    }
    l = lifeOf(ms, 0, 1030);   // the tall cyan glow, in its second half
    if (l >= 0.5) omStanding(F, lerp(1.5, 0.225, l), 7.5 * lerp(0.4, 1, l), side.hot, 0.6 * (l - 0.5) * 2 * Math.min(1, (1 - l) * 8));
    for (const [born, life, z] of [[588, 590, 2.05], [971, 240, 0.4]]) {
      l = lifeOf(ms, born, life);
      if (l >= 0) omRing(add3(F, [0, 0, z]), 90 * lerp(0.8, 1.3, l), 18, l, OM_DARK.whisp, 1 - l);
    }
    l = lifeOf(ms, 912, 147);
    if (l >= 0) omFloorGlow(F, look, 2.5, 1.5, side.hot, 0.5 * (1 - l));
    l = lifeOf(ms, 1000, 470);
    if (l >= 0) fdStanding('omBurst', F, 0.75, 3.0, l * 16, side.burst, l < 0.5 ? 1 : (1 - l) * 2);
    for (let i = 0; i < 6; i++) {   // dark embers drifting up
      l = lifeOf(ms, 88 + i * 200, lerp(1470, 2350, rnd(seed, 60 + i)));
      if (l < 0) continue;
      const p = add3(F, [(rnd(seed, 70 + i) - 0.5) * 1.2, (rnd(seed, 80 + i) - 0.5) * 1.2, lerp(0.1, 1.6, l) + rnd(seed, 90 + i) * 0.5]);
      const half = 0.05 * fx.grown(0.08, 3, p, 3);
      fx.sprite('omEmber', OM_DARK.ember, i % 4, p, half, half, l * 3, 1 - l);
    }
    // The destination, from the depart, for 1.5 s (2 s for the cocoons), or less if it was cut.
    const destEnd = (g.destEnd ?? g.depart + 2000) - g.depart;
    if (ms < Math.max(destEnd, 1500)) {
      fdShadow(T, 2.375, OM_DARK.disc, omKeys([[0, 1], [1125, 1], [1500, 0]], ms));
      l = lifeOf(ms, 520, 600);
      if (l >= 0) fdShadow(T, 2.2, OM_DARK.disc, 1 - l);
      l = lifeOf(ms, 0, 1625);
      if (l >= 0) {
        const k = 0.021 * (ms > 1220 ? lerp(1, 1.2, (ms - 1220) / 405) : 1);
        fdPut('omCone', FLAT, [k, k, k], add3(T, [0, 0, -0.05]), { ...smoke, alpha: ms < 980 ? 0.85 : 0.85 * (1 - (ms - 980) / 645), clock: s, masked: 0, radial: 1, glow: 0.8 });
      }
      l = lifeOf(ms, 0, 1750);
      if (l >= 0) {
        const h = omKeys([[0, 1], [0.4, 2.36], [0.53, 2.36], [1, 2.0]], l);
        fdPut('omPortal', FLAT, [0.01, 0.01, 0.012 * h], T, { ...smoke, alpha: 0.8 * Math.min(1, (1 - l) * 4), clock: s, erode: l * 0.4 });
        const flash = omKeys([[0, 0], [66, 1], [300, 0]], ms);
        fdPut('omPortalB', FLAT, [0.01, 0.01, 0.012 * h], T, { ...smoke, dark: side.smoke.map((v, k) => lerp(v, side.flash[k], flash)), hot: side.flash,
          glow: 0.6 + flash, alpha: 0.6 * Math.min(1, (1 - l) * 4), clock: s + 0.5, erode: l * 0.4 });
      }
      l = lifeOf(ms, 0, 800);
      if (l >= 0) omStanding(T, 1.125, 8 * lerp(1, 0.5, l), side.column, 0.55 * (1 - l));
      l = lifeOf(ms, 0, 750);
      if (l >= 0) fx.sprite('omSpark', side.hot, l * 12, add3(T, [0, 0, 0.35]), 0.34, 0.4, 0, 1 - l);
      for (let i = 0; i < 12; i++) {   // the sparks rising: 10 a second for 1.2 s, 2.75–6 m/s up, drag 3
        const life = lerp(2500, 3000, rnd(seed, 110 + i));
        l = lifeOf(ms, i * 100, life);
        if (l < 0) continue;
        const age = l * life / 1000, up = lerp(2.75, 6, rnd(seed, 120 + i)) * (1 - Math.exp(-3 * age)) / 3, a = rnd(seed, 130 + i) * 6.28, r = Math.sqrt(rnd(seed, 140 + i)) * 0.5;
        const p = add3(T, [Math.cos(a) * r, Math.sin(a) * r, 0.1 + up]), half = lerp(0.03, 0.075, rnd(seed, 150 + i)) * fx.grown(0.1, 4, p, 3);
        fx.sprite('omSparkle', side.spark, i % 4, p, half, half, 0, (1 - l) * 0.95);
      }
      // The cocoons (E_Wraith_Form, FormB): 113 → 215 cm wide, ~160 cm tall, their middle rising from 0.35 to 1.65 m over 3 s (cut at 2 s).
      if (ms < 2000) {
        const l3 = ms / 3000, xy = 0.7 * lerp(0.5, 0.95, Math.min(1, l3 * 1.6)) * 0.01, z = 0.9 * 0.73 * 0.01, mid = add3(T, [0, 0, lerp(0.35, 1.65, l3)]);
        const [x, y, zz] = turnAbout(FLAT, (g.yaw ?? 0) * DEG);
        fdPut('omForm', [x, y, zz], [xy, xy, z], mid, { ...smoke, dark: side.smoke, glow: lerp(1, 0.25, l3 * 1.5), alpha: 0.75 * omKeys([[0, 0], [150, 1], [1875, 1], [2000, 0]], ms), clock: s, erode: lerp(0, 0.3, ms / 2000), masked: 0 });
        if (ms < 1450) fdPut('omFormB', [x, y, zz], [xy * 1.05, xy * 1.05, z], mid, { ...smoke, glow: lerp(0.6, 2, ms / 1450), alpha: 0.5 * omKeys([[0, 0], [150, 1], [1350, 1], [1450, 0]], ms), clock: s + 0.3, masked: 0 });
      }
      if (ms < destEnd) {
        for (const [born, z] of [[850, 0.7], [1050, 1.25], [1100, 1.5], [1250, 0.2], [1325, 1.8], [1350, 2.1]]) {
          l = lifeOf(ms, born, 400);
          if (l >= 0) omRing(add3(T, [0, 0, z]), 90 * lerp(1.05, 1.5, l), 12, l, OM_DARK.whisp, lerp(1, 0.3, l) * (1 - l));
        }
        for (const [born, n, z] of [[900, 8, 0.8], [1050, 6, 1.3], [1300, 5, 1.9]]) {
          for (let i = 0; i < n; i++) {
            l = lifeOf(ms, born, 1200);
            if (l < 0) continue;
            const a = rnd(seed, born + i) * 6.28, r = lerp(0.7, 0.95, rnd(seed, born + 50 + i)) + l * 0.5, age = l * 1.2;
            const p = add3(T, [Math.cos(a) * r, Math.sin(a) * r, z + lerp(0.3, 1.5, rnd(seed, born + 90 + i)) * age - 0.5 * age * age]);
            fx.sprite('omAsh', OM_DARK.ash, i % 4, p, 0.09, 0.09, age * 4, 1 - l);
          }
        }
      }
    }
    // The arrival: the tall glow and the floor glow for 0.5 s.
    if (g.arrive != null) {
      l = lifeOf(t, g.arrive, 500);
      if (l >= 0) {
        if (l >= 0.5) omStanding(T, lerp(1.5, 0.225, l), 7.5 * lerp(0.4, 1, l), side.hot, 0.6 * (l - 0.5) * 2 * Math.min(1, (1 - l) * 8));
        omFloorGlow(T, look, 2.5 * (l < 0.75 ? 1 : lerp(1, 0.5, (l - 0.75) / 0.25)), 1.5, side.hot, 0.5 * (l < 0.5 ? 1 : (1 - l) * 2));
        for (let i = 0; i < 6; i++) {
          const l2 = lifeOf(t, g.arrive + i * 83, 650);
          if (l2 < 0) continue;
          const [x, y, z] = turnAbout(FLAT, rnd(seed, 160 + i) * 6.28), xy = lerp(0.5, 1.4, l2);
          fdPut('omWisp', [x, y, z], [0.01 * xy, 0.01 * xy, 0.01], T, { ...smoke, dark: OM_DARK.ink, glow: 0.3, alpha: 0.7 * (1 - l2), clock: s, erode: l2 * 0.5, masked: 0 });
        }
      }
    }
  }

  // From the Shadows.
  /** From the Shadows (`ms` from the Depart effect): the orb in his hand while he holds the map; his spot (the columns, the pool, the
   *  sparkles, the vanish at 1.5 s); the destination (the tether, the columns, the pool) while the shade is there; the arrival. The
   *  shade itself is drawn in his pawn's place (`omenPawn`). */
  function drawShadows3d(g) {
    const t = now.t, side = omSide(g.side), seed = seedOf(`omen:${g.effect}`);
    if (g.depart == null) return;
    const ms = t - g.depart, s = ms / 1000, F = g.feet, T = g.to ?? g.mark?.at;
    const swap = (g.swap ?? g.depart + 1513) - g.depart, end = (g.swapEnd ?? g.depart + 4013) - g.depart;
    const smoke = { dark: OM_DARK.ink, hot: side.upper, scroll: -0.6, glow: 0.8, masked: 1, radial: 0 };
    // The equip: the orb in his right hand (35 cm ahead, 1.35 m up), its dark halo, the smoke at his feet and shoulders.
    const equip = g.equip ?? g.depart - 1700;
    if (t >= equip && ms < 1000) {
      const feet = omenFeet(g, t), { forward } = omenFacing(g, t), frame = frameAlong(forward);
      const a = Math.min(1, (t - equip) / 350) * (ms < 0 ? 1 : 1 - ms / 1000), orbA = ms < 0 ? 1 : Math.max(0, 1 - ms / 500);
      const hand = omOut(feet, mul3(forward, 0.35), 1.35), grow = fx.grown(0.15, 6, hand, 3);
      fdBacking(hand, 1.0, [0, 0, 0], 0.55 * orbA * Math.min(1, (t - equip) / 350));
      const handA = orbA * clampJ((t - equip - 350) / 150, 0, 1);
      omSoft(hand, 0.3 * grow, side.hand, handA, 1);
      fdPut('omCharge', frame, 0.01, feet, { ...smoke, alpha: 0.8 * a, clock: (t - equip) / 1000 });
      fdPut('omBack', frame, 0.01, feet, { ...smoke, alpha: 0.7 * a, clock: (t - equip) / 1000 + 0.3 });
    }
    if (ms < 0) return;
    // His spot: the columns (×1 → ×2.5 wide, ×3 tall by 0.7 of their life), the dark pool (0.1 to 1.6 s), the sparkles, the vanish.
    let l = lifeOf(ms, 0, 2500);
    if (l >= 0) {
      const grow = Math.min(1, l / 0.7), xy = lerp(1, 2.5, grow), z = lerp(1, 3, grow), a = l < 0.5 ? 1 : l < 0.8 ? 1 - (l - 0.5) / 0.3 : 0;
      fdPut('omColumn', FLAT, [0.01 * xy, 0.01 * xy, 0.01 * z], F, { ...smoke, alpha: 0.85 * a, clock: s, erode: Math.min(0.6, l * 0.8) });
      fdPut('omColumnB', FLAT, [0.0102 * xy, 0.0102 * xy, 0.01 * z], F, { ...smoke, glow: 0.3, alpha: 0.4 * a, clock: s + 0.4, erode: Math.min(0.6, l * 0.8) });
    }
    l = lifeOf(ms, 0, 2300);
    if (l >= 0) {
      const grow = Math.min(1, l / 0.7), xy = 1.3 * lerp(1, 2.5, grow), z = 0.5 * lerp(1, 3, grow), a = l < 0.5 ? 0.7 : l < 0.8 ? lerp(0.7, 0.1, (l - 0.5) / 0.3) : 0.1 * (1 - l) / 0.2;
      fdPut('omColumn', FLAT, [0.01 * xy, 0.01 * xy, 0.01 * z], F, { ...smoke, alpha: a, clock: s + 0.8, erode: Math.min(0.6, l * 0.8) });
    }
    if (ms >= 100 && ms < 2600) {   // the dark pool: half 2 m → 4 m (eased) and in from 0.1 to 1.6 s, then out over 1 s
      const p = Math.min(1, (ms - 100) / 1500);
      fdShadow(F, (4 - 2 * (1 - p) ** 2) * 0.75, OM_DARK.pool, (ms < 1600 ? p : 1 - (ms - 1600) / 1000) * 0.85);
    }
    for (let i = 0; i < 12; i++) {   // the ether sparkles: grey to 0.9 s, then the team's light to 1.45 s
      const hot = i >= 4, born = hot ? 900 + (i - 4) * 69 : i * 225, life = hot ? 380 : 720;
      l = lifeOf(ms, born, life);
      if (l < 0) continue;
      const p = add3(F, [(rnd(seed, i) - 0.5) * 0.4, (rnd(seed, 20 + i) - 0.5) * 0.4, lerp(0.9, 1.65, rnd(seed, 40 + i))]);
      fx.sprite('omRawEther', hot ? side.hot : [0.5, 0.5, 0.52], l * 16, p, 0.7, 0.7, rnd(seed, 60 + i) * 6.28, 1 - l);
    }
    l = lifeOf(ms, 0, 300);
    if (l >= 0) fx.sprite('omCollapse', OM_DARK.collapse, l * 8, add3(F, [0, 0, 1.45]), 1, 1, 0, 1);
    l = lifeOf(ms, 1500, side.foe ? 700 : 550);
    if (l >= 0) fdStanding('omBurst', F, 1.05, 3.8, l * 16, side.burst, l < 0.5 ? 1 : (1 - l) * 2);
    l = lifeOf(ms, 1500, 200);
    if (l >= 0) omStanding(add3(F, [0, 0, -0.55]), 1.0, 4.0, side.vanish, 1 - l);
    l = lifeOf(ms, 1500, 1500);
    if (l >= 0) omFlat('omBlast', F, 0.75, OM_DARK.pool, omKeys([[0, 1], [0.35, 1], [0.7, 0]], l), seed);
    l = lifeOf(ms, 1500, 400);
    if (l >= 0) omRing(add3(F, [0, 0, 0.15]), 74.6 * 1.25 * lerp(0.5, 1.5, l), 14.6 * 4, l, OM_DARK.whisp, 1 - l);
    // The destination while the shade is there: the tether (3 s), the columns (3.25 s), the dark pool (to the arrival).
    if (T && ms >= swap) {
      const d = ms - swap, look = g.mark?.rot ? [Math.sin(g.mark.rot[1] * DEG), Math.cos(g.mark.rot[1] * DEG), 0] : [0, 1, 0];
      const [x, y, z] = turnAbout(FLAT, Math.PI + Math.atan2(look[0], look[1]));
      l = lifeOf(d, 0, 3000);
      if (l >= 0) {
        const late = l < 0.75 ? 0 : (l - 0.75) / 0.25, xy = omKeys([[0, 1], [0.5, 1.09], [1, 0.9]], late), zz = lerp(1.2, 1.44, late);
        fdPut('omTether', [x, y, z], [0.01 * xy, 0.01 * xy, 0.01 * zz], add3(T, [0, 0, -0.25]), { ...smoke, alpha: 0.85 * (l < 0.75 ? 1 : 1 - late), clock: d / 1000, erode: Math.min(0.75, l * 0.9) });
      }
      l = lifeOf(d, 0, 3250);
      if (l >= 0) {
        const grow = Math.min(1, l / 0.7), xy = lerp(1, 1.5, grow), zz = lerp(1, 2, grow), a = l < 0.5 ? 1 : 1 - (l - 0.5) / 0.5;
        fdPut('omColumn', FLAT, [0.01 * xy, 0.01 * xy, 0.01 * zz], T, { ...smoke, alpha: 0.75 * a, clock: d / 1000, erode: l * 0.5 });
        fdPut('omColumnB', FLAT, [0.0102 * xy, 0.0102 * xy, 0.01 * zz], T, { ...smoke, glow: 0.3, alpha: 0.35 * a, clock: d / 1000 + 0.4, erode: l * 0.5 });
      }
      if (ms < end + 400) fdShadow(T, lerp(1.75, 3.5, 1 - (1 - Math.min(1, d / (end - swap))) ** 2) * 0.8, OM_DARK.pool, Math.min(1, d / ((end - swap) * 0.53)) * 0.8 * (ms < end ? 1 : 1 - (ms - end) / 400));
      for (const [born, z2, w] of [[100, 0.9, 0.65], [100, 1.35, 0.9], [100, 1.8, 0.6]]) {
        l = lifeOf(d, born, 450);
        if (l >= 0) omRing(add3(T, [0, 0, z2]), 74.6 * w * lerp(0.5, 1.5, l), 14.6 * 2, l, OM_DARK.whisp, lerp(1, 0.5, l) * (1 - l));
      }
      l = lifeOf(ms, 3813, 500);
      if (l >= 0) fx.sprite('omEther', side.hot, l * 20, add3(T, [0, 0, 0.4]), 0.7, 0.7, 0, 1 - l);
    }
    // The arrival (the shade's end): the rings, the dark splat, the burst 0.1 s later.
    if (T && ms >= end && g.swapEnd != null) {
      const d = ms - end;
      for (const [born, z2, w] of [[0, 0.15, 1.25], [100, 0.8, 0.8], [150, 1.25, 1], [200, 1.8, 0.9]]) {
        l = lifeOf(d, born, 450);
        if (l >= 0) omRing(add3(T, [0, 0, z2]), 74.6 * w * lerp(0.5, 1.5, l), 14.6 * 3, l, OM_DARK.whisp, 1 - l);
      }
      l = lifeOf(d, 0, 1500);
      if (l >= 0) omFlat('omBlast', T, 0.75, OM_DARK.pool, omKeys([[0, 1], [0.4, 1], [0.7, 0]], l), seed + 1);
      l = lifeOf(d, 100, 550);
      if (l >= 0) fdStanding('omBurst', T, 1.05 * lerp(1.5, 0, Math.min(1, l / 0.85)) / 1.5 + 0.2, 3.8, l * 16, side.burst, l < 0.5 ? 1 : (1 - l) * 2);
    }
  }


  /** The shade at his feet, facing his yaw: 191 cm tall from 15 cm up, in at its start (BlowUP's first 0.25 s), as wide as his pawn is drawn. */
  function drawOmenShade(feet, yaw, shade, grow, tall) {
    const frame = frameAlong([Math.sin(yaw), Math.cos(yaw), 0]), w = 0.01 * Math.sqrt(grow), h = 0.01 * Math.sqrt(grow) * tall;
    const { side } = shade, alpha = Math.min(1, shade.clock / 0.25) * Math.min(1, shade.left / 150);
    fdPut('omShade', frame, [w, w, h], feet, { alpha, clock: shade.clock, upper: side.upper, lower: side.lower, headTop: side.headTop, headLow: side.headLow, eye: side.eye });
  }
  /** The shade in his place from the swap to its end (the page draws it as his pawn): at his feet on the shape's path, facing
   *  his yaw, as tall as his pawn is drawn; not once he is dead. */
  function drawShadowsShade(g) {
    const t = now.t, swap = g.swap ?? g.depart + 1513, end = g.swapEnd ?? g.depart + 4013;
    if (t < swap || t >= end || !g.path?.length || (g.deadAt != null && t >= g.deadAt)) return;
    const feet = omenFeet(g, t), grow = fx.grown(0.45, 7, feet, 6);
    drawOmenShade(feet, yawAt(g.facing, t), { side: omSide(g.side), clock: (t - swap) / 1000, left: end - t }, grow, 1);
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const geo = name => models[name].geometry;
  const pool = (key, geometry, material, data) => fx.pool(key, () => { const m = new THREE.Mesh(geometry, material); Object.assign(m.userData, data()); return m; });
  /** A solid piece: its twin in the pre-pass (black, or its own cut), so the AO and the blur see it. */
  const solid = (key, geometry, material, data, twinMaterial = fx.preBlack) => fx.pool(key, () => {
    const m = new THREE.Mesh(geometry, material);
    m.userData.twin = new THREE.Mesh(geometry, twinMaterial);
    Object.assign(m.userData, data());
    return m;
  });
  for (const sheet of OMEN_SHEETS) pool(sheet, fx.square, fx.spriteMaterial(tex[sheet], SHEETS[sheet][2] ?? 'r'), () => ({ cell: new THREE.Vector4(), tint: v3(), alpha: 1 }));
  // Dark Cover: the dome's solid core (its twin keeps its cut in the pre-pass) and its wisp shell, the haze, the orb, the forming
  // ball, the tail cups, the ribbon, the floor ring, the warning dome and the air splits.
  const dome = geo('omen-darkcover-dome');
  solid('omCore', dome, fx.keep(omenCoreMaterial(tex.omCells, tex.omTwist, false)), () => ({ clock: 0, reveal: 1, gone: -1, lit: 1, foe: 0 }),
    fx.keep(omenCoreMaterial(tex.omCells, tex.omTwist, true)));
  const shellData = () => ({ alpha: 1, clock: 0, tint: v3() });
  pool('omWisps', dome, fx.keep(omenShellMaterial(tex.omScroll, tex.fdFlow, false)), shellData);
  pool('omHaze', geo('omen-darkcover-dome-overlay'), fx.keep(omenShellMaterial(tex.omScroll2, tex.fdFlow, true)), shellData);
  solid('omOrb', geo('omen-darkcover-orb-sphere'), fx.keep(omenOrbMaterial(tex.omCells)), () => ({ clock: 0 }));
  pool('omBall', geo('omen-darkcover-orb-sphere'), fx.keep(omenFormMaterial(tex.omBallForm)), shellData);
  const tailLook = fx.keep(omenTailMaterial(tex.omTailMasks, tex.omCells));
  pool('omTail', geo('omen-darkcover-orb-bowl'), tailLook, shellData);
  pool('omTailB', geo('omen-darkcover-orb-bowlb'), tailLook, shellData);
  pool('omStrip', fx.square, fx.keep(omenStripMaterial(tex.omStrip)), shellData);
  pool('omFloor', fx.square, fx.keep(omenFloorMaterial(tex.omTile90)), () => ({ alpha: 1, clock: 0, tint: v3(), ring: 0.7, soft: 0.25 }));
  pool('omWarn', geo('omen-darkcover-warn-dome'), fx.keep(omenWarnMaterial(tex.omTris)), () => ({ alpha: 1, clock: 0, tint: v3(), drop: 0 }));
  pool('omRing', geo('omen-darkcover-airsplit'), fx.keep(omenRingMaterial(tex.omSplit)), () => ({ alpha: 1, frame: 0, tint: v3() }));
  pool('omSoft', fx.square, fx.keep(omenSoftMaterial()), () => ({ alpha: 1, tint: v3(), hot: 0 }));
  // Paranoia: the hood and its strands.
  const hoodLook = fx.keep(omenHoodMaterial(tex.omWrap, tex.omWrapBand)), hoodData = () => ({ alpha: 1, clock: 0, outer: 0 });
  pool('omHood', geo('omen-paranoia-dome-inner'), hoodLook, hoodData);
  pool('omHoodB', geo('omen-paranoia-dome-outer'), hoodLook, hoodData);
  pool('omStrand', geo('omen-paranoia-tendril'), fx.keep(omenTendrilMaterial(tex.omTendril, tex.omTendrilMask)), () => ({ alpha: 1, clock: 0, reveal: 1, front: v3(), back: v3() }));
  // The Step's and From the Shadows' smoke meshes; the shade (its rest pose: the idle did not export).
  const smokeLook = fx.keep(omenSmokeMaterial(tex.omCells, tex.omPower));
  const smokeData = () => ({ alpha: 1, clock: 0, dark: v3(), hot: v3(), erode: 0, scroll: -0.6, glow: 0, radial: 0, masked: 1 });
  for (const [key, m] of [['omPortal', 'omen-step-portal'], ['omPortalB', 'omen-step-portalB'], ['omCone', 'omen-step-portal-ground'], ['omForm', 'omen-step-form'],
    ['omFormB', 'omen-step-formB'], ['omWisp', 'omen-step-wisp-line'], ['omColumn', 'omen-shadows-summon-smoke'], ['omColumnB', 'omen-shadows-summon-smokeB'],
    ['omTether', 'omen-shadows-groundtether'], ['omCharge', 'omen-shadows-equip-powercharge'], ['omBack', 'omen-shadows-equip-back-smoke']]) pool(key, geo(m), smokeLook, smokeData);
  pool('omShade', geo('omen-shadows-shade'), fx.keep(omenShadeMaterial(tex.omEyes, tex.omTile, tex.omStreaks)),
    () => ({ alpha: 1, clock: 0, upper: v3(), lower: v3(), headTop: v3(), headLow: v3(), eye: v3() }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'darkcover') drawDarkCover3d(settled(shape));
      else if (shape.kind === 'paranoia') drawParanoia3d(shape);
      else if (shape.kind === 'step') drawStep3d(shape);
      else if (shape.kind === 'shadows') { drawShadows3d(shape); drawShadowsShade(shape); }
    },
  };
}
