// Phoenix in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Blaze, Hot Hands, Curveball and Run it Back
// (C:\Claude-tools\map-3d\index.html, proof v2.4, passed with his look 2026-12-12), drawn from the shapes phoenixShapes.ts
// makes out of the replay file. The game's own models and textures come from the abilities pack; how they are put together is
// the page's, copied as it is, its globals swapped for the app's effects kit (by
// C:\Claude-tools\map-3d\checks\gen_phoenix_app.py), then the app's glue. A change to the page's Phoenix goes here too.
// Both teams see the same orange but for Blaze's curtain, the Hot Hands fire, and the Curveball's ring, star and ribbon.
// From the game files (13.11):
// Blaze: the fireball (30 m/s, through walls) lays a point on the floor every 1.25 m, each with its burning patch (in over 1 s) and,
//   0.35 s on, its flame licks and embers; at 0.67 s the curtain opens from his end (60 m/s along, half a second up): 6.75 m high,
//   solid to 3.5 m, torn above, opaque; it stands 8 s, sinks in 1 s. Where the fireball went through a building there are no
//   points: the curtain runs into the wall and comes out on the other side.
// Hot Hands: the comet, the pop where it drops, the burst on the floor, then the pool: spreading at 6 m/s, flames to 4.1 s, floor
//   3.6 to 5.0 s.
// Curveball: the dark little orb in its burning shell, its ribbon, the pulsing star, the ring closing on it as it winds up; the
//   flash at 0.6 s; the flare on each blinded head for as long as they are blind, then its 1 s tail.
// Run it Back: the marker where he cast (the hard orange disc, the star, the flame column, curls and embers), his body burning while
//   it runs; dead or timed out, it burns away in 0.5 s; 1 s later he is back at the marker, the fire dying down over 0.8 s.
// Healed by his own fire (Blaze, Hot Hands), his body burns lightly for as long as the game plays it.
// The app's own: the floor under Blaze's line and the Hot Hands fire's outline come from the stage's grids (the bundle keeps
// neither); his fire is drawn here from the shape, on the cylinder the page draws as his pawn (the app's players are the stage's
// own figures), and burning away it wears his team's colour. Its random spreads are seeded by the effect, so they differ from the
// page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, attribute, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, abs, pow, sqrt, sin, cos, atan, fract, floor, select, dot, normalize,
  dFdx, dFdy, positionLocal, positionWorld, normalWorld, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, dot3, crossJ, normJ, axes, frameAlong, lerp, clampJ, curve, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Phoenix needs, and the textures by role (Omen's collapsing burst and soft disc, Cypher's shaft, Fade's flare and flow map too). */
export const PHOENIX_MODELS = ['phoenix-curveball-flashball', 'phoenix-curveball-sphere', 'phoenix-runitback-burst', 'phoenix-runitback-burstB'];
export const PHOENIX_ROLES = [
  'pxCurl', 'pxTall', 'pxBroken', 'pxJag', 'pxStar', 'pxSpikes', 'pxStrip', 'pxPan', 'pxCells', 'pxWavy', 'pxBeam', 'pxScroll', 'pxGodC', 'pxGodR', 'pxGodF', 'pxBlob',
  'pxStrands', 'pxTile07', 'pxNet', 'pxNoiseBlur', 'pxCone', 'pxArrow', 'pxBlur', 'pxNoise', 'pxSmoke', 'pxCracks', 'pxTear', 'pxTearMask', 'pxFlamePan', 'pxWeb', 'pxDissolve',
  'pxFlame', 'pxFlameTop', 'pxStrand', 'pxComet', 'omCollapse', 'omGlowTex', 'cyShaft', 'fdFlare', 'fdFlow',
];
export const PHOENIX_KINDS = ['blaze', 'hothands', 'curveball', 'runitback'];

// The game's colours as the page takes them: an emissive's colour (its brightest channel to 1), in display values.
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
/** A player's feet below the middle their path keeps (the capsule's half height, 93.3 cm). */
const FEET_BELOW = 0.933;
const TAU = Math.PI * 2;
/** The teams' colours (the page's pawns): what he burns away from. */
const TEAM = { ally: [0.31, 0.62, 1], enemy: [1, 0.36, 0.36] };
/** The other team's look. */
const foeOf = g => (g.side === 'enemy' ? 1 : 0);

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
 * Phoenix's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape; `stage` for the walked floor,
 * what stands on it, and how far the view is tilted.
 */
export function createPhoenix(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v2 = () => new THREE.Vector2(), v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  // The stage sorts the map's triangles at its first drawn floor: here, while the layer loads, not as the first Hot Hands lands.
  stage.drawnFloor(0, 0, 0, 1, () => undefined, 0);
  /** Each shape as it is drawn on this map, made once (what the draws keep is written there, never into the shape). */
  const kept = new WeakMap();
  const settled = shape => {
    let g = kept.get(shape);
    if (!g) kept.set(shape, (g = shape.kind === 'blaze' ? { ...shape, points: onFloor(shape) } : { ...shape }));
    return g;
  };
  /** Blaze's points on the stage's walked floor: 10 cm under it, as the game marks them (the page's 115, within 2 cm median); the
   *  shape's own height where that floor is over the fireball (it went under a bridge) or there is none. */
  function onFloor(shape) {
    return shape.points.map(([t, x, y, z]) => {
      const h = stage.ground(x, y), over = shape.track.length ? pathAt(shape.track, t)[2] : Infinity;
      return [t, x, y, Number.isFinite(h) && h <= over + 0.2 ? h - 0.1 : z];
    });
  }
  /** The half of a round shell nearer the eye (false on the far half), whichever way its faces are wound. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));

  // ── From the page: the kit he draws with, his materials and his draws ──────────────────────────────────────────
  const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  /** The axes turned by `a` about their own z. */
  const turnAbout = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [add3(mul3(x, c), mul3(y, s)), add3(mul3(x, -s), mul3(y, c)), z]; };
  /** Upright axes whose x looks at the eye (the game's camera-facing meshes: X to the camera, Z up). */
  const facingUp = at => { const d = sub3(fx.eyeAt(), at); return frameAlong(Math.hypot(d[0], d[1]) < 1e-3 ? [1, 0, 0] : [d[0], d[1], 0]); };
  /** How far through its life something born at `born` and living `life` (both ms) is at `t`, or -1 outside it. */
  const lifeOf = (t, born, life) => (t < born || t >= born + life ? -1 : (t - born) / life);
  /** A pool's mesh on the axes, scaled (one number, or x, y, z), at `at`; its values set. */
  function fdPut(key, [x, y, z], s, at, values = {}) {
    const [sx, sy, sz] = Array.isArray(s) ? s : [s, s, s];
    const mesh = fx.place(fx.take(key), axes(mul3(x, sx), mul3(y, sy), mul3(z, sz), at));
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) mesh.userData[k].set(...v); else mesh.userData[k] = v; }
    return mesh;
  }
  /** A glow facing the eye that sits where it is (fxGlow brings its own towards the eye): the dark backings. */
  function fdBacking(at, r, colour, alpha) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const m = fx.place(fx.take('glow'), fx.facingSquare(r, r, at, 0, 0));
    m.userData.inner.set(...colour); m.userData.outer.set(...colour); m.userData.deep.set(...colour); m.userData.alpha = Math.min(alpha, 1);
  }

  /** A value from (time, value) keys, straight between them, held past the ends. */
  const omKeys = (keys, x) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / Math.max(keys[i][0] - keys[i - 1][0], 1e-6));
    return keys[keys.length - 1][1];
  };

  const PHOENIX = {
    wall: { high: 6.75, torn: 3.25, side: 0.75, pad: 1.25, open: 27, rise: 500, run: 60, off: 2000, bridge: 2.6, ribbon: 1.6, step: 0.25 },
    pool: { r: 4.75, speed: 6, step: 0.2 },
    ult: { death: 1.63, chest: 1.5, back: 119 },
  };
  // The flames' ramp (their sheets are grey): the closest colours in the files, body_Overlays_MI's two and the marker's core.
  const PX_EDGE = gameRGB([0.5, 0.0247, 0.0048]).map((v, i) => v * [0.8, 0.95, 0.9][i]), PX_BODY = gameRGB([2.5, 0.7665, 0.2135]), PX_CORE = [1, 0.9, 0.62];
  const PX_ORANGE = [7, 1, 0.35], PX_HOT = [30, 3, 1.75], PX_EMBER = [140, 4, 1];
  /** Light (linear, above 1 too) as the screen shows it, each channel filling up on its own: red first, then orange, yellow, white. */
  const pxShown = e => pow(max(e, 0).negate().exp().oneMinus(), vec3(1 / 2.2));
  /** A see-through piece's light: its colour, and how much of what is behind it covers (the game's TranslucentGreyTransmittance). */
  const pxLight = e => {
    const lit = max(e, 0).negate().exp().oneMinus(), a = max(lit.x, max(lit.y, lit.z));
    return vec4(fx.untoneHeld(pow(lit.div(max(a, 0.0001)), vec3(1 / 2.2))), a);
  };
  const pxFire = v => mix(mix(vec3(...PX_EDGE), vec3(...PX_BODY), smoothstep(0.12, 0.6, v)), vec3(...PX_CORE), smoothstep(0.62, 1, v));
  /** Round a centre, 0 to 1, without the seam where it starts again (a whole number of tiles hides it, its mipmaps do not). */
  const pxAround = (y, x) => {
    const a = atan(y, x).div(2 * Math.PI), b = fract(a), jump = v => abs(dFdx(v)).add(abs(dFdy(v)));
    return select(jump(a).lessThan(jump(b).add(0.0001)), a, b);
  };

  // The materials.
  /** A flame sheet (grey, its alpha the hard shape), two frames blended, in the flames' ramp; `heat` shifts it along the ramp; soft where
   *  it meets the floor at height `foot` (the game's depth fade). */
  function phoenixFlipMaterial(sheet) {
    const m = fx.overlay();
    const cell = userData('cell', 'vec4'), next = userData('next', 'vec2'), blend = userData('blend', 'float'), alpha = userData('alpha', 'float'), heat = userData('heat', 'float'), foot = userData('foot', 'float');
    m.colorNode = Fn(() => {
      const q = clamp(vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), 0.004, 0.996);
      const s = mix(texture(sheet, cell.xy.add(q.mul(cell.zw))), texture(sheet, next.add(q.mul(cell.zw))), blend);
      return vec4(fx.untoneHeld(pxFire(s.r.add(heat))), s.a.mul(alpha).mul(smoothstep(0.01, 0.2, positionWorld.z.sub(foot))));
    })();
    return m;
  }
  /** A grey light texture (a star, a soft disc, a ray; one picture of it, `cell`) as light in `tint` (linear, above 1 too), soft at the
   *  floor `foot` as the flames are. */
  function phoenixLightMaterial(map, channel = 'r') {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4'), foot = userData('foot', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5));
      return pxLight(tint.mul(pow(texture(map, cell.xy.add(q.mul(cell.zw)))[channel], 1.5)).mul(alpha).mul(smoothstep(0.01, 0.35, positionWorld.z.sub(foot))));
    })();
    return m;
  }
  /** Phoenix_E_TelegraphicRiing: AnimStrip_VFX's streaks laid round a circle (V 8d − 7: the outer eighth), ragged; and
   *  Phoenix_Q_SolarRing_Inst (`wavy`): the wavy band round the orb. */
  function phoenixRingMaterial(strip, wavy = false) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), a = pxAround(p.y, p.x);
      Discard(d.greaterThanEqual(1));
      const v = wavy ? d.mul(1.35).sub(0.35) : d.mul(8).sub(7).div(1.35).add(0.2);
      const k = texture(strip, vec2(a.mul(wavy ? 2 : 1).add(clock.mul(wavy ? 1 : 0)), clamp(v, 0.01, 0.99))).r;
      const band = wavy ? smoothstep(0.3, 0.6, d).mul(smoothstep(0.85, 1, d).oneMinus()) : smoothstep(0.8, 0.9, d);
      return pxLight(tint.mul(k.mul(k).mul(wavy ? 1 : 0.9)).mul(band).mul(alpha));
    })();
    return m;
  }
  /** Phoenix_E_FlashRing_Inst on the orb's shell: Phoenix_FirePan_TFX rushing over it, twisted by the blurred cells, dark between, its
   *  edge burning (fresnel 2.19); Phoenix_E_Rim_Inst (`rimOnly`) round that. */
  function phoenixShellMaterial(pan, cells, rimOnly = false) {
    const m = fx.overlay();
    const clock = userData('clock', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const rim = pow(facingK().oneMinus(), rimOnly ? 1.5 : 1.8), st = meshUV();
      if (rimOnly) return pxLight(vec3(12, 1.2, 0.6).mul(rim.mul(rim)).mul(alpha));
      const bend = texture(cells, vec2(st.x.add(clock), st.y)).r.sub(0.5).mul(0.35);
      const a = texture(pan, vec2(st.x.mul(2).add(bend), st.y.sub(clock.mul(4.5)))).r, b = texture(pan, vec2(st.x.add(bend), st.y.add(clock))).r;
      const k = smoothstep(0.55, 1, a.mul(b));
      const lit = pxLight(mix(vec3(1.3, 0.1, 0.3), vec3(30, 1.8, 0.6), k).mul(k.mul(0.4).add(rim.mul(2.5))));
      return vec4(lit.xyz, lit.w.mul(alpha));
    })();
    return m;
  }
  /** Phoenix_Q_ProjRibbon: a thin hot line (T_Mask_Beam_Wrap_Gradient) in a scrolling glow (AlphaGrad_ScrollD), ColorA to ColorB. */
  function phoenixRibbonMaterial(beam, scroll) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), from = userData('from', 'float'), reach = userData('reach', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), age = clamp(from.add(st.x.mul(reach)), 0, 1);
      const line = texture(beam, vec2(st.x.mul(length).div(5).add(clock.mul(0.5)), st.y)).r;
      const glow = texture(scroll, vec2(fract(st.x.mul(length).div(5).sub(clock.mul(0.7))), st.y)).r;
      const a = mix(vec3(7, 0.5, 0.2), vec3(7, 0.2, 0.2), foe), b = mix(vec3(60, 4, 2), vec3(65, 2, 2), foe);
      const bright = mix(float(1.71), float(0.5), clamp(age.mul(4), 0, 1));
      return pxLight(mix(a, b, pow(line, 3)).mul(line.mul(0.9).add(glow.mul(0.4))).mul(bright).mul(age.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** Phoenix_E_ProjRibbon_Inst, the Hot Hands comet: the long winding flames (FireBallShapesOuter_TFX) in a comet's shape
   *  (Phoenix_E_Projectile_Mask: a bright point at the head, out along the tail), five times as bright for its first 3.5 m. */
  function phoenixCometMaterial(strand, comet) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), metres = st.x.mul(length);
      const body = texture(comet, vec2(clamp(metres.div(6).add(0.03), 0.01, 0.99), st.y)).r;
      const flame = texture(strand, vec2(metres.mul(0.05).sub(clock.mul(0.4)), st.y)).r;
      const hot = mix(float(5), float(0.6), smoothstep(0, 3.5, metres));
      const a = mix(vec3(7, 0.5, 0.2), vec3(8, 0.2, 0.2), foe), b = mix(vec3(300, 20, 10), vec3(350, 5, 5), foe).mul(0.12);
      const head = body.mul(body);
      return pxLight(mix(a, b, head).mul(flame.mul(0.7).add(head).add(body.mul(0.15))).mul(hot).mul(0.5).mul(st.x.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** glowFlare_02 on a blinded head: GodRay5CG's pale yellow to orange, GodRay5B's ten rays, flickering by GodRay5AM laid round it. */
  function phoenixFlareMaterial(colour, rays, flicker) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, q = p.mul(0.5).add(0.5), d = p.length();
      Discard(d.greaterThanEqual(1));
      const turn = texture(flicker, vec2(pxAround(p.y, p.x).mul(2), d.mul(0.007).add(clock.mul(0.5)))).r;
      const k = texture(rays, q).r.mul(sqrt(turn).mul(0.6).add(0.4));
      return pxLight(pow(texture(colour, q).rgb, vec3(2.2)).mul(tint).mul(k).mul(alpha));
    })();
    return m;
  }
  /** ult_ground_swirl: the marker's hard disc (88 % of its sprite), a slow swirl of the soft distorted disc in it. */
  function phoenixDiscMaterial(soft) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length();
      Discard(d.greaterThanEqual(0.88));
      const a = atan(p.y, p.x).add(d.mul(2.2)).sub(clock.mul(0.31)), w = vec2(cos(a), sin(a)).mul(d);
      const s = texture(soft, w.mul(0.62).add(0.5)).a, rim = smoothstep(0.74, 0.87, d);
      const lit = tint.mul(s.mul(0.55).add(0.28).add(rim.mul(0.9)));
      return vec4(fx.untoneHeld(pxShown(lit)), smoothstep(0.86, 0.88, d).oneMinus().mul(alpha));
    })();
    return m;
  }
  /** Ult_streamer: the marker's flame column, solid and brightest at its foot (bottom_wall_flames), eaten into tongues as it climbs and
   *  thins to the top (here by Phoenix_FirePan, rushing up), bent by the flow map. */
  function phoenixColumnMaterial(pan, flow) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const x = positionLocal.x, up = positionLocal.y.mul(0.5).add(0.5);
      const bend = texture(flow, vec2(x.mul(0.25).add(0.3), up.mul(0.6).sub(clock.mul(0.35)))).rg.sub(0.5);
      const wide = abs(x.add(bend.x.mul(up).mul(0.8)));
      const n = texture(pan, vec2(x.mul(0.75).add(bend.y.mul(0.25)).add(0.2), up.mul(-0.5).add(clock.mul(0.8)))).r.sub(0.5).mul(2);
      const profile = mix(float(0.85), float(0.3), pow(up, 0.8)).mul(smoothstep(0, 0.12, up).mul(0.3).add(0.7));
      const inside = float(1).sub(wide.div(profile.add(0.05))).sub(up.mul(0.1));
      const k = inside.add(n.sub(0.62).mul(up.mul(1.5).add(0.2))).sub(pow(smoothstep(0.35, 1, up), 1.5).mul(1.7)).sub(smoothstep(0.7, 1, abs(x)).mul(1.2));
      const foot = smoothstep(0, 0.25, up).oneMinus();
      return vec4(fx.untoneHeld(pxFire(clamp(k, 0, 1).mul(mix(float(0.95), float(0.6), up)).add(foot.mul(0.2)).add(0.12))), smoothstep(0.02, 0.09, k).mul(smoothstep(0, 0.05, up)).mul(alpha));
    })();
    return m;
  }
  /** ult_return_radial on the burst rings: Smoke_wraparound twice round, panning round (`pan`) and up (`rise`); the outside wall dark, the
   *  inside wall bright. */
  function phoenixBurstMaterial(strands, bright) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), pan = userData('pan', 'float'), rise = userData('rise', 'float'), level = userData('level', 'float');
    m.colorNode = Fn(() => {
      // The page's mirror turns the meshes' winding: which wall is which is told by where it faces, in or out.
      const out = dot(positionWorld.xy.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xy), cameraPosition.xy.sub(positionWorld.xy)).greaterThan(0);
      Discard(bright ? out : out.not());
      const st = meshUV(), s = texture(strands, vec2(st.x.add(pan), st.y.mul(2).add(rise)));
      return vec4(fx.untoneHeld(pxFire(s.r.mul(level))), s.a.mul(alpha));
    })();
    return m;
  }
  /** His burning body (body_Overlays_MI on a plain pawn): tex_tile_07's flame cells climbing it (0.7 a second), bent by the flow map,
   *  thin at the foot; `level` is the game's ULT_On, `soft` the healing fire's fainter one. */
  function phoenixBodyMaterial(cells, flow) {
    const m = fx.overlay();
    const level = userData('level', 'float'), clock = userData('clock', 'float'), soft = userData('soft', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const a = pxAround(positionLocal.y, positionLocal.x), z = positionLocal.z;
      const bend = texture(flow, vec2(a.mul(2), z.sub(clock.mul(0.4)))).rg.sub(0.5).mul(0.35);
      const c = texture(cells, vec2(a.mul(3).add(clock.mul(0.2)).add(bend.x), z.mul(0.9).sub(clock.mul(0.7)).negate().add(bend.y))).r;
      const d = texture(cells, vec2(a.mul(2).add(0.4).sub(bend.x), z.mul(0.6).sub(clock.mul(0.45)).negate())).r;
      const flame = smoothstep(0.52, 0.9, c.mul(0.65).add(d.mul(0.45))), rim = pow(facingK().oneMinus(), 2);
      const where = smoothstep(0.04, 0.4, z);
      const k = flame.mul(where.mul(0.8).add(0.2));
      return vec4(fx.untoneHeld(pxFire(k.mul(0.8).add(rim.mul(0.25)))), clamp(k.mul(0.95).add(rim.mul(0.55)).add(0.12), 0, 1).mul(level).mul(mix(float(1), float(0.6), soft)));
    })();
    return m;
  }
  /** Phoenix_X_3p_AvatarDeath_MI: the body turned to a glowing vein net (energy_flow_top, (70, 10, 1)) and eaten away from the feet up
   *  by NoiseBlur in half a second. */
  function phoenixBurnMaterial(net, noise) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const gone = userData('gone', 'float'), tint = userData('tint', 'vec3'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const a = pxAround(positionLocal.y, positionLocal.x), z = positionLocal.z;
      const n = texture(noise, vec2(a.mul(3), z.mul(0.9))).r;
      const left = z.add(n.sub(0.5).mul(0.5)).sub(gone.mul(1.7).sub(0.3));
      Discard(left.lessThan(0));
      const v = texture(net, vec2(a.mul(4), z.mul(1.1).add(clock.mul(0.1)))).r;
      const veins = smoothstep(0.75, 0.97, v), lip = smoothstep(0, 0.14, left).oneMinus();
      const c = pxShown(pow(tint, vec3(2.2)).mul(0.55).add(vec3(70, 10, 1).mul(veins.mul(veins).mul(0.35))).add(vec3(30, 4, 0.6).mul(lip.mul(lip).mul(0.6))));
      return vec4(fx.untoneHeld(c), 1);
    })();
    return m;
  }
  /** The fireball's tail (Phoenix_Q_ProjFireTail): energy_flow_top's veins, cubed, in a rounded cone and the arrow's bright front. */
  function phoenixTailMaterial(net, cone, arrow) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = vec2(positionLocal.x.mul(-0.5).add(0.5), positionLocal.y.mul(0.5).add(0.5));   // U 0 at the head
      const v = texture(net, vec2(st.y, st.x.mul(0.3).sub(clock.mul(0.7)))).r;
      const k = v.mul(v).mul(v).mul(texture(cone, st).r).mul(texture(arrow, st).r.mul(0.7).add(0.3));
      return pxLight(vec3(...PX_ORANGE).mul(2.4).mul(k).mul(alpha));
    })();
    return m;
  }
  /**
   * Blaze's curtain (Phoenix_Q_wallNew, masked: opaque, hard-cut): the round smoke puffs climbing it (smoke_pan) with light in the cracks
   * between them (smoke_lightmask, low on the curtain), the flame tendrils over them (Phoenix_Pan_Tearaway, cut by its mask), the band of light at its foot; its top 3.25 m
   * and its ends torn (Blur_Pan and T_Noise_Blurry). U is metres along the wall, V runs from the top (0) to the floor (1). `open` is how
   * many seconds it has been opening (each spot starts 1/60 s a metre later and is up in half a second), `sink` the share of its height
   * left as it dissolves. Ally and enemy colours from Phoenix_Q_wallnew_Inst and Phoenix_Q_wallNewFoe_Inst.
   */
  function phoenixWallMaterial(T, depthOnly) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const clock = userData('clock', 'float'), open = userData('open', 'float'), sink = userData('sink', 'float'), foe = userData('foe', 'float');
    const side = (ally, enemy) => mix(vec3(...ally), vec3(...enemy), foe), W = PHOENIX.wall;
    m.colorNode = Fn(() => {
      const st = meshUV(), u = st.x, v = st.y, up = v.oneMinus().mul(W.high), end = attribute('aWall', 'vec2').x, far = attribute('aWall', 'vec2').y;
      const x = clamp(open.sub(far.div(W.run)).div(W.rise / 1000), 0, 1), high = x.oneMinus().mul(x.oneMinus()).mul(x.oneMinus()).oneMinus().mul(sink).mul(W.high);
      Discard(high.lessThan(0.05));
      const q = vec2(u.mul(0.4).sub(clock.mul(0.4)), v.mul(2.5).add(clock.mul(mix(float(0.6), float(0.4), foe))));
      const n = mix(texture(T.pxBlur, q).r, texture(T.pxNoise, q).r, 0.45);
      const room = clamp(min(high.sub(up).div(W.torn), end.div(W.side)), 0, 1);
      const keep = room.add(n.sub(0.5).mul(0.9).mul(room.oneMinus()));
      Discard(keep.lessThan(0.3333));
      if (depthOnly) return vec4(0, 0, 0, 1);
      const p = vec2(u.mul(0.16).sub(clock.mul(0.1)), v.mul(mix(float(1), float(1.3), foe)).add(clock.mul(mix(float(0.7), float(0.5), foe))));
      const puffs = pow(texture(T.pxSmoke, p).r, 1.35);
      const c = mix(side([0.375, 0.0645, 0.0619], [0.275, 0.0275, 0.0454]), side([0.75, 0.171, 0.15], [0.65, 0.0975, 0.1256]), puffs).toVar();
      c.assign(mix(c, side([0.65, 0.0406, 0.0406], [0.65, 0.0325, 0.0933]), v.mul(v).mul(0.6)));
      const crackAt = smoothstep(0.4, 0.6, v).mul(mix(float(1), float(0.25), smoothstep(0.65, 1, v)));
      c.addAssign(mix(side([0.5, 0.05, 0.1], [1, 0.03, 0.0698]), side([1.5, 0.2677, 0.1125], [3, 0.3125, 0.3125]), v).mul(texture(T.pxCracks, p).r).mul(crackAt).mul(1.2));
      const bend = texture(T.fdFlow, vec2(u.mul(0.25), v.mul(0.5).add(clock.mul(0.2)))).rg.sub(0.5).mul(0.05);
      const f = vec2(u.mul(0.18), v.mul(1.2).add(clock.mul(0.75))).add(bend);
      const cover = texture(T.pxTearMask, f).a.mul(v.mul(0.65).add(0.35)), hot = smoothstep(0.15, 0.75, texture(T.pxTear, f).r);
      c.assign(mix(c, mix(side([0.75, 0.1126, 0.0603], [0.75, 0.0375, 0.078]), side([3, 1.0542, 0.45], [3.5, 0.9401, 0.5559]), hot), cover));
      const foot = pow(clamp(v.sub(0.62).div(0.38), 0, 1), 3.4);
      c.addAssign(vec3(5, 1.1856, 0.5).mul(foot));
      c.addAssign(vec3(0.45, 0.0675, 0.0762).mul(smoothstep(0.3333, 0.45, keep).oneMinus()).mul(2));
      return vec4(fx.untoneHeld(pxShown(c)), 1);
    })();
    return m;
  }
  /** Wall_Decal along the curtain's foot, one strip for its patches: the burning tendrils on the floor, soft to its sides, each stretch in
   *  over 1 s from when the fireball laid it. */
  function phoenixTrailMaterial(T) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const clock = userData('clock', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), born = attribute('aWall', 'vec2').y, end = attribute('aWall', 'vec2').x, across = abs(st.y);
      const on = clamp(clock.sub(born), 0, 1).mul(alpha);
      const bend = texture(T.fdFlow, st.mul(0.2)).rg.sub(0.5).mul(0.3);
      const q = vec2(st.x.mul(0.27), st.y.mul(0.42).add(clock.mul(0.05))).add(bend.mul(0.5));
      const tongues = texture(T.pxTearMask, q).a.mul(texture(T.pxTear, q).r);
      const wide = across.add(texture(T.pxBlur, st.mul(0.5)).r.sub(0.5).mul(0.5));
      const soft = smoothstep(0.45, 1, wide).oneMinus().mul(smoothstep(0, 0.7, end));
      const heart = smoothstep(0, 0.34, across).oneMinus();
      const lit = pxLight(vec3(14, 2, 0.7).mul(tongues.mul(0.8).add(heart.mul(0.55)).add(0.045)).mul(soft));
      return vec4(lit.xyz, lit.w.mul(on));
    })();
    return m;
  }
  /**
   * The Hot Hands floor (ps_solarDecal, Phoenix_E_Molotov_Decal_Inst and its _FOE): dark red cells (Z_FireShapeTile), flame lines
   * (Phoenix_FlamePan) streaming outwards, bent by the flow map, its rim hot, its edge broken (Phoenix_E_Flame_Dissolve). The mesh is
   * the pool's own cells: where it is and how far from the pool's edge (aPool: metres to the edge, metres from the middle). It lights
   * at 6 m/s from the middle, six times as bright at first; `fade` is the game's opacity curve.
   */
  function phoenixPoolMaterial(T) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const clock = userData('clock', 'float'), fade = userData('fade', 'float'), birth = userData('birth', 'float'), foe = userData('foe', 'float');
    const side = (ally, enemy) => mix(vec3(...ally), vec3(...enemy), foe), P = PHOENIX.pool;
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, edge = attribute('aPool', 'vec2').x, r = attribute('aPool', 'vec2').y, a = pxAround(p.y, p.x);
      const flow = texture(T.fdFlow, vec2(a.mul(4), r.mul(0.19).sub(clock.mul(0.2)))).level(3).rg.sub(0.5);   // its smaller copy: the full one's compression blocks would step the lines
      const flat = smoothstep(0.7, 1.9, r);   // read flat near the middle, where the round reading pinches
      const two = (map, across, down, pan, tile) => mix(texture(map, p.mul(tile).add(flow.mul(0.12)).add(vec2(0, clock.mul(-pan * 0.6)))).r,
        texture(map, vec2(a.mul(across).add(flow.x.mul(0.2)), r.mul(down).sub(clock.mul(pan)).add(flow.y.mul(0.1)))).r, flat);
      const lines = two(T.pxFlamePan, 3, 0.16, 0.25, 0.24), under = two(T.pxPan, 3, 0.16, 0.25, 0.24), web = two(T.pxWeb, 6, 0.22, 0.2, 0.3);
      const torn = texture(T.pxDissolve, p.mul(0.21)).r;
      // Its edge: ragged by the dissolve texture where it ends, and at the front while it spreads.
      const front = clock.mul(P.speed).sub(r), ragged = torn.sub(0.45).mul(0.7);
      const cut = min(edge.add(ragged.mul(0.3)), front.add(ragged));
      Discard(cut.lessThan(0.015));
      const hot = smoothstep(0.5, 0.95, lines), body = smoothstep(0.66, 0.95, web).mul(0.65).add(smoothstep(0.55, 1, under).mul(0.5));
      const c = mix(side([0.4, 0.06, 0.1], [0.275, 0.0275, 0.0454]), side([1.3, 0.325, 0.195], [1, 0.149, 0.1686]), clamp(body, 0, 1)).toVar();
      c.assign(mix(c, side([4, 0.9485, 0.4], [4, 0.7, 0.4]), hot));
      const rim = smoothstep(0.02, 0.34, cut.add(torn.sub(0.5).mul(0.12))).oneMinus();
      c.addAssign(side([30, 1.5, 0.35], [30, 0.6, 0.2]).mul(rim.mul(rim)).mul(0.75));
      const flash = smoothstep(0, 1.3, front).oneMinus();
      c.addAssign(vec3(10, 0.9, 0.25).mul(flash.mul(flash)));
      return vec4(fx.untoneHeld(pxShown(c.mul(birth))), smoothstep(0.015, 0.07, cut).mul(fade).mul(0.95));
    })();
    return m;
  }
  /** A card of the pool's flames (Phoenix_molotov_flame_Inst, _Birth_Inst and their _FOE): three of Phoenix_Molotov_Flame's tongues (its U
   *  tile), licking upwards, filled and eaten by Phoenix_FirePan; V from the tip (0) to where the floor cuts the card (`floor`). */
  function phoenixFlameMaterial(T) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), seed = userData('seed', 'float'), eat = userData('eat', 'float'), hot = userData('hot', 'float'), foe = userData('foe', 'float'), base = userData('floor', 'float');
    m.colorNode = Fn(() => {
      const x = positionLocal.x.mul(0.5).add(0.5), low = positionLocal.y.mul(-0.5).add(0.5);
      // Each tongue its own height (0.4 to 1 of the card's), width and lean, so a card does not read as three of the same.
      const which = floor(x.mul(3)), dice = n => fract(sin(which.mul(12.99).add(seed.mul(78.23)).add(n)).mul(437.58)), tall = dice(0).mul(0.6).add(0.4);
      const v = max(base.sub(low.oneMinus().mul(base).div(tall)).sub(0.14).mul(1.45).add(0.14), 0.005);   // its belly at the floor
      const bend = texture(T.fdFlow, vec2(x.mul(0.7).add(seed), low.mul(0.9).add(clock.mul(0.9)).add(seed))).level(1).r.sub(0.5), rise = low.oneMinus().div(tall);
      const lean = dice(3.7).sub(0.5).mul(0.5).add(sin(rise.mul(4).sub(clock.mul(7)).add(which.mul(2)).add(seed.mul(9))).mul(0.14)).add(bend.mul(1.5));
      const u = clamp(fract(x.mul(3)).sub(0.5).mul(mix(float(1), float(1.5), dice(8.1))).add(0.5).add(lean.mul(rise.mul(rise).mul(0.6).add(rise.mul(0.25)))), 0.01, 0.99);
      const shape = texture(T.pxFlame, vec2(u, v)).r;
      const e = texture(T.pxPan, vec2(x.mul(1.3).add(seed), low.mul(0.5).add(clock.mul(1.1)))).r.sub(0.5).mul(2);
      const body = smoothstep(0.35, 0.6, shape.sub(e.oneMinus().mul(eat.mul(1.1).add(rise.mul(0.35)))));
      const fill = texture(T.pxPan, vec2(x.mul(0.9).add(seed.mul(1.7)), low.mul(0.45).add(clock.mul(0.35)))).r.sub(0.5).mul(2);
      const tip = texture(T.pxFlameTop, vec2(u, v)).r;
      // Hottest low in the tongue, its tip and its outline red (the files' (0.65, 0.04, 0.07)); an enemy's with less green.
      const k = clamp(fill.mul(0.45).add(low.mul(0.55)).add(shape.sub(0.5).mul(0.5)).sub(tip.mul(0.2)).add(hot.sub(1).mul(0.12)), 0, 1);
      return vec4(fx.untoneHeld(pxFire(k).mul(mix(vec3(1), vec3(1, 0.86, 0.9), foe))), body.mul(smoothstep(0.8, 1, low).oneMinus()).mul(clamp(alpha.mul(1.3), 0, 1)));
    })();
    return m;
  }

  // The pieces.
  const PX_SHEETS = { pxCurl: [4, 4], pxTall: [8, 2], pxBroken: [4, 2], pxJag: [1, 1], pxCollapse: [4, 3] };
  /** A flame sheet's frame (between two, blended) on a placed square. */
  function pxFlip(key, placed, frame, alpha, heat = 0, foot = -1e4) {
    if (!(alpha > 0.004)) return;
    const [c, r] = PX_SHEETS[key], n = c * r, f = clampJ(frame, 0, n - 1), i = Math.floor(f), j = Math.min(n - 1, i + 1);
    const u = fx.place(fx.take(key), placed).userData;
    u.cell.set((i % c) / c, Math.floor(i / c) / r, 1 / c, 1 / r); u.next.set((j % c) / c, Math.floor(j / c) / r);
    u.blend = f - i; u.alpha = Math.min(alpha, 1); u.heat = heat; u.foot = foot;
  }
  /** Squares for them, `w` by `h` metres whole: facing the eye, standing on the floor turned to the eye, flat on the floor. */
  const pxFacing = (at, w, h, rot = 0, lift = 0.1) => fx.facingSquare(w / 2, h / 2, at, rot, lift);
  function pxStanding(at, w, h, mirror = 1) {
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    return axes(mul3(across, w / 2 * mirror), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2]));
  }
  function pxFlat(at, w, rot = 0, up = 0.04) {
    const c = Math.cos(rot) * w / 2, s = Math.sin(rot) * w / 2;
    return axes([c, s, 0], [-s, c, 0], [0, 0, 1], add3(at, [0, 0, up]));
  }
  /** A light texture on a placed square, in a linear colour above 1 too; `of` picks one picture of a sheet: [columns, rows, which]. */
  function pxGlow(key, placed, tint, alpha, values = {}, of = null) {
    if (!(alpha > 0.0005)) return;
    const u = fx.place(fx.take(key), placed).userData;
    u.tint.set(...tint); u.alpha = alpha; u.foot = -1e4; Object.assign(u, values);
    if (u.cell) { if (of) u.cell.set((of[2] % of[0]) / of[0], Math.floor(of[2] / of[0]) / of[1], 1 / of[0], 1 / of[1]); else u.cell.set(0, 0, 1, 1); }
  }
  /** The curls' frame over a life (solar_flare_4x4: 0, 2.7, 6.4, 10, 12.9, 14). */
  const curlFrame = l => curve([0, 2.7, 6.4, 10, 12.9, 14], l);
  /** An ember: a fleck flying with drag, `size` metres at most, seen as a point from far. */
  function pxEmber(at, size, alpha) {
    if (!(alpha > 0)) return;
    const half = size * fx.grown(size, 3.2, at, 12);
    pxGlow('pxSoft', pxFacing(at, half * 2, half * 2, 0, half), PX_EMBER, alpha * 0.6);
  }
  const pxDrift = (v, drag, s) => v.map(k => k * (1 - Math.exp(-drag * s)) / drag);
  /** A pawn on the page from the middle of its body: its feet, how high its cylinder stands (it grows with the zoom), how far to come forward. */
  function pxPawn(mid) {
    const feet = [mid[0], mid[1], mid[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    return { feet, k: Math.sqrt(grow), out: 0.45 * grow + 0.12 };
  }

  // Blaze.
  /** The curtain's line, once: its points split where the fireball went through a solid (more than 2.6 m without a floor), each stretch
   *  1.25 m longer at both ends (WallEndPadding; into the solid at a break), smoothed, a column every 0.25 m: { at, along, born, end }. */
  function blazeStrips(g) {
    if (g.strips) return g.strips;
    const W = PHOENIX.wall, pts = g.points.map(([t, x, y, z]) => ({ at: [x, y, z], t: (t - g.launch) / 1000 }));
    const groups = [], flat = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    pts.forEach((p, i) => { if (i && flat(pts[i - 1].at, p.at) <= W.bridge) groups[groups.length - 1].push(i); else groups.push([i]); });
    /** Past the stretch's end `i`, away from or towards its neighbour `j`. */
    const pad = (i, j, k, far) => {
      const d = sub3(pts[j].at, pts[i].at), gap = Math.hypot(d[0], d[1]) || 1, l = far ? Math.min(W.pad, gap / 2) : W.pad;
      return { at: add3(pts[i].at, [d[0] / gap * k * l, d[1] / gap * k * l, far ? d[2] / gap * l : 0]), t: pts[i].t };
    };
    let along = 0, last = null;
    g.strips = groups.map(ids => {
      const a = ids[0], z = ids[ids.length - 1], line = ids.map(i => pts[i]);
      if (a > 0) line.unshift(pad(a, a - 1, 1, true)); else line.unshift(pad(a, a + 1, -1, false));
      if (z < pts.length - 1) line.push(pad(z, z + 1, 1, true)); else line.push(pad(z, z - 1, -1, false));
      if (last) along += flat(last, line[0].at);
      const cols = [];
      for (let i = 0; i < line.length - 1; i++) {
        const [p, b, c, d] = [line[Math.max(i - 1, 0)], line[i], line[i + 1], line[Math.min(i + 2, line.length - 1)]].map(q => q.at);
        const steps = Math.max(1, Math.round(flat(b, c) / W.step));
        for (let k = 0; k < steps + (i === line.length - 2 ? 1 : 0); k++) {
          const f = k / steps, f2 = f * f, f3 = f2 * f;
          const cr = q => 0.5 * (2 * b[q] + (c[q] - p[q]) * f + (2 * p[q] - 5 * b[q] + 4 * c[q] - d[q]) * f2 + (3 * b[q] - p[q] - 3 * c[q] + d[q]) * f3);
          const at = [cr(0), cr(1), lerp(b[2], c[2], f)], prev = cols[cols.length - 1];
          if (prev) along += flat(prev.at, at);
          cols.push({ at, along, born: lerp(line[i].t, line[i + 1].t, f) });
        }
      }
      last = cols[cols.length - 1].at;
      const from = cols[0].along, to = along;
      for (const c of cols) c.end = Math.min(c.along - from, to - c.along);
      return cols;
    });
    return g.strips;
  }
  /** Its mesh, once: the curtain, or (`trail`) the burning patch under it, laid on the floor as the height map has it (at the point's own
   *  height where that is another floor). */
  function blazeGeometry(g, trail) {
    const key = trail ? 'trailGeo' : 'wallGeo';
    if (g[key]) return g[key];
    const W = PHOENIX.wall, pos = [], st = [], extra = [], idx = [], rows = trail ? 9 : 2;
    for (const cols of blazeStrips(g)) cols.forEach((c, i) => {
      const a = cols[Math.max(i - 1, 0)].at, b = cols[Math.min(i + 1, cols.length - 1)].at, d = normJ([b[0] - a[0], b[1] - a[1], 0]);
      for (let j = 0; j < rows; j++) {
        const n = pos.length / 3;
        if (trail) {
          const s = j / (rows - 1) * 2 - 1, x = c.at[0] - d[1] * s * W.ribbon, y = c.at[1] + d[0] * s * W.ribbon, h = stage.ground(x, y);
          pos.push(x, y, (Number.isFinite(h) && Math.abs(h - c.at[2]) < 0.65 ? h : c.at[2]) + 0.03); st.push(c.along, s); extra.push(c.end, c.born);
        } else { pos.push(c.at[0], c.at[1], c.at[2] + (j ? W.high : -0.08)); st.push(c.along, j ? 0 : 1 + 0.08 / W.high); extra.push(c.end, c.along); }
        if (i && j) idx.push(n - rows - 1, n - rows, n - 1, n - rows, n, n - 1);
      }
    });
    return (g[key] = pxGeometry(pos, st, 'aWall', extra, idx));
  }
  function pxGeometry(pos, st, name, extra, idx) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
    geo.setAttribute(name, new THREE.Float32BufferAttribute(extra, 2)); geo.setIndex(idx);
    return fx.keep(geo);
  }
  /** A pool's mesh wearing a shape of the ability's own. */
  function pxShape(key, geo, values, at = [0, 0, 0]) {
    const mesh = fx.place(fx.take(key), axes(...FLAT, at));
    if (mesh.geometry !== geo) { mesh.geometry = geo; if (mesh.userData.twin) mesh.userData.twin.geometry = geo; }
    Object.assign(mesh.userData, values);
  }
  function drawBlaze3d(g) {
    const t = now.t, W = PHOENIX.wall, ms = t - g.launch, seed = seedOf(`phoenix:${g.effect}`), clock = ms / 1000;
    const build = g.build - g.launch, off = g.close - g.launch - W.off;   // the manager closes 1 s after the last of the dissolve
    if (ms < 0 || ms > off + 1400) return;
    if (g.points.length > 1) {
      const gone = ms - off;
      if (gone < 800) pxShape('pxTrail', blazeGeometry(g, true), { clock, alpha: omKeys([[300, 1], [550, 0.44], [800, 0]], gone) });
      if (ms >= build + W.open && gone < 1000) pxShape('pxWall', blazeGeometry(g, false), { clock, open: (ms - build - W.open) / 1000, sink: gone < 0 ? 1 : curve([1, 0.65, 0.36, 0.14, 0], gone / 1000), foe: foeOf(g) });
      const eye = fx.eyeAt();
      g.points.forEach(([pt, ...p], i) => {
        const next = g.points[Math.min(i + 1, g.points.length - 1)], prev = g.points[Math.max(i - 1, 0)], dir = normJ([next[1] - prev[1], next[2] - prev[2], 0]);
        let face = [-dir[1], dir[0], 0]; if (dot3(face, sub3(eye, p)) < 0) face = mul3(face, -1);   // the curtain's side the eye is on
        const age = t - pt, r = k => rnd(seed, i * 97 + k);
        // Solar: a curling lick a second at the foot, 0.65–0.9 s, from 0.35 s on for 6 s; the last puff as the curtain goes.
        const lick = (l, k, w, h) => pxFlip('pxCurl', pxFacing(add3(add3(p, mul3(dir, (r(k) - 0.5) * 1.44)), add3(mul3(face, 0.12), [0, 0, 0.35 + (r(k + 1) - 0.5) * 0.5 + 0.08 * l])),
          w * (r(k + 2) < 0.5 ? -1 : 1), h, 0, 0.35), curlFrame(l), Math.min(1, l * 10), -0.1 * l, p[2]);
        const now = Math.floor((age - 350) / 1000);
        for (let k = Math.max(0, now - 1); k <= Math.min(5, now); k++) {
          const l = lifeOf(age, 350 + k * 1000 + r(k * 5) * 300, lerp(650, 900, r(k * 5 + 1)));
          if (l >= 0) lick(l, k * 5 + 2, lerp(1.5, 1.75, r(k * 5 + 4)) * lerp(0.5, 1.6, l), lerp(1.3, 1.75, r(k * 5 + 3)) * lerp(0.5, 2, l));
        }
        const last = lifeOf(gone, 490, lerp(450, 700, r(60)));
        if (last >= 0) lick(last, 61, lerp(0.5, 1.8, r(64)) * lerp(0.75, 1.3, last), lerp(0.6, 1.8, r(65)) * lerp(0.75, 1.5, last));
        // Embers: seven at 0.5 s, then three every two seconds; up 3.5–5 m/s, slowing.
        const ember = (born, life, k, speed) => {
          const l = lifeOf(age, born, life); if (l < 0) return;
          const flat = add3(mul3(dir, lerp(1.5, 3.5, r(k))), mul3(face, (r(k + 1) - 0.3) * 1.2));
          pxEmber(add3(add3(p, [0, 0, 0.2]), pxDrift([flat[0], flat[1], speed * lerp(0.75, 1, r(k + 2))], 1, l * life / 1000)), 0.035, omKeys([[0, 0], [0.1, 1], [0.6, 0.8], [1, 0]], l));
        };
        for (let k = 0; k < 4; k++) ember(500, lerp(300, 750, r(70 + k)), 80 + k * 3, 4);
        const n = Math.floor((age - 500) / 667);
        for (let k = Math.max(0, n - 2); k <= Math.min(8, n); k++) ember(500 + k * 667, lerp(1000, 2000, r(100 + k)), 120 + k * 3, 5);
      });
    }
    // The fireball: its burning tail (2 m), the glow round it, the embers it drops; the tail is gone 0.3 s after it ends.
    if (g.track?.length > 1 && ms < build + 1200) {
      const tip = Math.min(t, g.track[g.track.length - 1][0]), at = pathAt(g.track, tip), was = pathAt(g.track, tip - 30), ahead = pathAt(g.track, tip + 30), dir = normJ(sub3(ahead, was));
      const fade = ms < build ? 1 : clampJ(1 - (ms - build) / 300, 0, 1), grow = fx.grown(0.3, 7, at, 4), across = normJ(crossJ(dir, sub3(fx.eyeAt(), at)));
      if (fade > 0 && ms > 20) {
        const card = (key, length, wide, back, values) => Object.assign(fx.place(fx.take(key), axes(mul3(dir, length / 2), mul3(across, wide / 2), crossJ(dir, across), add3(at, mul3(dir, -length * back)))).userData, values);
        pxGlow('pxSoft', axes(mul3(dir, Math.sqrt(grow)), mul3(across, 0.25 * grow), crossJ(dir, across), add3(at, mul3(dir, -0.2 * Math.sqrt(grow)))), PX_ORANGE, 0.7 * fade);
        pxGlow('pxSoft', pxFacing(at, grow, grow, 0, 0.2), PX_ORANGE, 0.7 * fade);
        card('pxTail', 2 * Math.sqrt(grow), 0.5 * grow, 0.4, { alpha: 2 * fade, clock });
      }
      for (let i = 0; i < 15; i++) {
        const born = 100 + i * 40, life = lerp(600, 1100, rnd(seed, 500 + i)), l = lifeOf(ms, born, life);
        if (l < 0 || born > build) continue;
        const from = pathAt(g.track, g.launch + born), s = l * life / 1000;
        pxEmber(add3(add3(from, pxDrift(add3(mul3(dir, -lerp(2, 5, rnd(seed, 520 + i))), [0, 0, lerp(-2, 1, rnd(seed, 540 + i))]), 5, s)), [0, 0, -1.1 * s * s]), 0.04, 1 - l);
      }
    }
  }

  // Hot Hands.
  /**
   * Where the fire runs (the page reads the patch's own cells; the bundle does not keep them): over the walked floor from the
   * middle, in steps of 10 cm, up to 4.4 m out, no more than half a metre up or down at a step, not where something solid stands
   * on the floor (from 30 cm up: a wall, a crate, a low wall). Against the page's 13 pools of 2c2bf382 it covers the same floor to
   * 95 % (91 to 98). Each spot's height (the game's own cells lie 10 cm under that grid), and how far it is from the fire's edge.
   */
  function poolFloor(g) {
    const FINE = 0.1, R = 4.4, UNDER = 0.1, at = g.at, heights = new Map([['0,0', at[2]]]), line = [[0, 0]], edge = [];
    const under = stage.ground(at[0], at[1]);
    // Under another floor (a bridge, a balcony) the grids know the upper one only: the whole disc, on the burst's own floor.
    const open = !Number.isFinite(under) || Math.abs(under - at[2]) > 1;
    for (let k = 0; k < line.length; k++) {
      const [i, j] = line[k], h = heights.get(`${i},${j}`);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj, key = `${a},${b}`;
        if (heights.has(key) || Math.hypot(a, b) * FINE > R) continue;
        const x = at[0] + a * FINE, y = at[1] + b * FINE, walked = open ? null : stage.ground(x, y), z = open ? at[2] : walked === null ? NaN : walked - UNDER;
        if (!open && (!Number.isFinite(z) || Math.abs(z - h) > 0.5 || stage.blocked(x, y, 0.3))) { edge.push([a * FINE, b * FINE]); continue; }
        heights.set(key, z); line.push([a, b]);
      }
    }
    const toEdge = (dx, dy) => {
      let best = R - Math.hypot(dx, dy);
      for (const [a, b] of edge) best = Math.min(best, Math.hypot(dx - a, dy - b) - FINE / 2);
      return Math.max(best, 0);
    };
    return { at: (dx, dy) => heights.get(`${Math.round(dx / FINE)},${Math.round(dy / FINE)}`), toEdge };
  }
  /** The pool's mesh, once, round its middle: a 0.2 m grid over that floor, raised to what is drawn there when that is higher (a rug,
   *  a step: up to 30 cm), each corner with its distance to the fire's edge and to the middle; and where its flames stand (a 1 m
   *  grid, half of it, nudged). */
  function poolGeometry(g, seed) {
    if (g.poolGeo) return g.poolGeo;
    const STEP = PHOENIX.pool.step, at = g.at, floor = poolFloor(g);
    const drawn = stage.drawnFloor(at[0], at[1], 4.6, STEP, (i, j) => floor.at(i * STEP, j * STEP), 0.3);
    const n = Math.ceil(5 / STEP), pos = [], st = [], extra = [], idx = [], made = new Map();
    const corner = (i, j) => {
      const k = i * 1000 + j;
      if (made.has(k)) return made.get(k);
      const dx = i * STEP, dy = j * STEP, z = drawn(i, j);
      let id = -1;
      if (z !== undefined) { id = pos.length / 3; pos.push(dx, dy, z - at[2] + 0.03); st.push(0, 0); extra.push(floor.toEdge(dx, dy), Math.hypot(dx, dy)); }
      made.set(k, id);
      return id;
    };
    for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
      const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i, j + 1), corner(i + 1, j + 1)];
      if (a >= 0 && b >= 0 && c >= 0) idx.push(a, b, c);
      if (b >= 0 && d >= 0 && c >= 0) idx.push(b, d, c);
    }
    g.poolGeo = pxGeometry(pos, st, 'aPool', extra, idx);
    g.flames = [];
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
      const k = (i + 5) * 11 + j + 5; if (rnd(seed, k) > 0.5) continue;
      const dx = i + (rnd(seed, k + 130) - 0.5) * 0.4, dy = j + (rnd(seed, k + 260) - 0.5) * 0.4, z = drawn(Math.round(dx / STEP), Math.round(dy / STEP));
      if (z !== undefined) g.flames.push({ at: [at[0] + dx, at[1] + dy, z], k, born: Math.hypot(dx, dy) / PHOENIX.pool.speed * 1000 });
    }
    return g.poolGeo;
  }
  /** One flame card on the floor point `p`: `w` wide, whole card `h` tall with its middle 5 cm up, so the floor cuts it; it faces the
   *  eye, rising as the eye sees up; from right above it lies outwards from the middle. */
  function pxFlame(p, middle, w, h, values) {
    if (!(values.alpha > 0.01)) return;
    const tall = h / 2 + 0.05, down = smooth01((Math.abs(fx.eyeBack.z) - 0.86) / 0.12), out = normJ([p[0] - middle[0], p[1] - middle[1] + 0.001, 0]);
    const up = normJ(add3(mul3(fx.eyeUp.toArray(), 1 - down), mul3(add3(out, [0, 0, 0.25]), down))), across = normJ(crossJ(up, fx.eyeBack.toArray()));
    const u = fx.place(fx.take('pxFlame'), axes(mul3(across, w / 2), mul3(up, tall / 2), crossJ(across, up), add3(p, add3(mul3(up, tall / 2), [0, 0, 0.03])))).userData;
    Object.assign(u, values); u.floor = 0.5 + 0.05 / h;
  }
  const smooth01 = x => { const k = clampJ(x, 0, 1); return k * k * (3 - 2 * k); };
  function drawHotHands3d(g) {
    const t = now.t, foe = foeOf(g), seed = seedOf(`phoenix:${g.effect}`), zero = g.landed ?? g.close, ms = t - zero;
    if (t < g.launch || ms > 6300) return;
    // The comet: the last 0.8 s of its path, half a metre wide, its head the fireball; a glow at its head for its first 0.35 s.
    if (g.track?.length > 1 && ms < 800) {
      const tip = Math.min(t, g.track[g.track.length - 1][0]), from = Math.max(g.launch, t - 800), fade = t > zero ? 1 - ms / 800 : 1;
      if (tip > from + 8) {
        const points = [], half = []; let length = 0;
        for (let i = 0; i <= 24; i++) { const p = pathAt(g.track, lerp(tip, from, (i / 24) ** 1.5)); if (i) length += Math.hypot(...sub3(p, points[i - 1])); points.push(p); half.push(0.25 * fx.grown(0.25, 6, p, 4)); }
        fx.ribbon('pxComet', points, half, { alpha: fade * fade, clock: t / 1000, length, foe });
      }
      if (t < zero) {
        const at = pathAt(g.track, t), grow = fx.grown(0.16, 6, at, 5);
        pxGlow('pxSoft', pxFacing(at, 0.9 * grow, 0.9 * grow, 0, 0.1), [30, 1.2, 0.3], t - g.launch < 350 ? 0.06 : 0.035);
        pxGlow('pxSoft', pxFacing(at, 0.36 * grow, 0.36 * grow, 0, 0.12), foe ? [30, 5, 2.4] : [30, 8, 3], 0.5);
      }
      const first = Math.max(0, Math.floor((t - g.launch - 700) / 50)), n = Math.floor((tip - g.launch) / 50);
      for (let i = first; i <= n; i++) {
        const life = lerp(400, 700, rnd(seed, 700 + i)), l = lifeOf(t - g.launch, i * 50, life); if (l < 0) continue;
        const p = pathAt(g.track, g.launch + i * 50 - 40), s = l * life / 1000, v = [rnd(seed, 720 + i) - 0.5, rnd(seed, 740 + i) - 0.5, rnd(seed, 760 + i) - 0.5];
        pxEmber(add3(p, add3(mul3(v, 0.25 + 0.8 * s), [0, 0, -0.5 * s * s])), 0.05, omKeys([[0, 0], [0.32, 1], [1, 0]], l));
      }
    }
    // Where it drops (after 1.5 s or on the key): the pop, a curl of flame, three sparks.
    if (g.drop != null && t >= g.drop && t < g.drop + 700) {
      const at = pathAt(g.track, g.drop), e = t - g.drop;
      let l = lifeOf(e, 0, 200);
      if (l >= 0) pxGlow('pxSoft', pxFacing(at, lerp(0.2, 2, l) * 1.3, lerp(0.2, 2, l) * 1.3, 0, 0.3), [40, 3, 0.9], lerp(0.5, 0.07, l) * (l < 0.5 ? 1 : 2 - 2 * l));
      l = lifeOf(e, 0, 700);
      if (l >= 0) pxFlip('pxCurl', pxFacing(add3(at, [0, 0, -0.75 * e / 1000]), lerp(1.05, 2.25, l), lerp(1.05, 2.25, l), rnd(seed, 770) * 6.28, 0.2), l * 15, 1);
      for (let i = 0; i < 3; i++) {
        l = lifeOf(e, 0, lerp(200, 300, rnd(seed, 775 + i))); if (l < 0) continue;
        const a = rnd(seed, 780 + i) * 6.28, s = 0.1 + 1.1 * l;
        pxEmber(add3(at, [Math.cos(a) * s, Math.sin(a) * s, (rnd(seed, 785 + i) - 0.3) * s]), 0.09, 1 - l);
      }
    }
    if (ms < 0) return;
    const clock = ms / 1000, at = g.at;
    // The floor.
    if (ms < 5000) pxShape('pxPool', poolGeometry(g, seed), { clock, foe, fade: omKeys([[3570, 1], [4290, 0.68], [5000, 0]], ms), birth: omKeys([[0, 6.11], [55, 5.11], [109, 4.1], [163, 3.15], [217, 2.3], [271, 1.62], [325, 1.16], [378, 1]], ms) }, at);
    poolGeometry(g, seed);
    // The burst: two stars flat on the floor and two facing the eye, the cel-shaded ring breaking up.
    for (let i = 0; i < 2; i++) {
      let l = lifeOf(ms, 0, 400), size = 3.5 * curve([0.2, 0.7, 1.21, 1.61, 1.87, 2.06, 2.22, 2.22], l);
      if (l >= 0) pxGlow('pxSpikes', pxFlat(at, size, rnd(seed, 790 + i) * 6.28, 0.1 + i * 0.01), [26, 2.2, 1.3], 1 - l, {}, [2, 2, Math.floor(rnd(seed, 794 + i) * 4)]);
      l = lifeOf(ms, 0, 200); size = 3 * curve([0.2, 0.62, 1.15, 1.57, 1.8, 1.97, 2.13, 2.13], l);
      if (l >= 0) pxGlow('pxSpikes', pxFacing(add3(at, [0, 0, 0.15]), size, size, rnd(seed, 792 + i) * 6.28, 0.6), [26, 2.2, 1.3], 1 - l, {}, [2, 2, Math.floor(rnd(seed, 796 + i) * 4)]);
    }
    const ring = lifeOf(ms, 70, 400);
    if (ring >= 0) { const size = 2.5 * omKeys([[0, 0.5], [0.13, 0.92], [0.27, 1.47], [0.4, 1.53], [0.6, 1.7], [1, 2]], ring); pxFlip('pxBroken', pxFacing(add3(at, [0, 0, 0.2]), size, size, rnd(seed, 798) * 6.28, 0.7), Math.max(0, (ring - 0.25) / 0.75 * 8), 1, 0.15); }
    // The flames: at each point one that shoots up as the fire reaches it, then two steady ones (the emitter's two loops).
    const jitter = (k, n) => [(rnd(seed, k * 7 + n) - 0.5) * 0.7, (rnd(seed, k * 7 + n + 3) - 0.5) * 0.7, 0], turn = k => (k < 0.5 ? -1 : 1);
    for (const f of g.flames) {
      const age = ms - f.born, r = n => rnd(seed, 3000 + f.k * 17 + n);
      if (age < 0 || age > 6200) continue;
      let life = lerp(500, 600, r(0)), l = lifeOf(age, 0, life);
      if (l >= 0) pxFlame(add3(f.at, add3(jitter(f.k, 0), [0, 0, lerp(0.2, 0.6, r(1)) * l * 0.4])), at, turn(r(2)) * lerp(2.2, 2.5, r(3)) * lerp(1.13, 1.09, l), lerp(0.4, 0.54, r(4)) * omKeys([[0, 0.68], [0.09, 2.14], [0.175, 3.35], [0.26, 4.33], [0.345, 5.07], [0.43, 5.59], [0.515, 5.9], [0.6, 6]], l),
        { alpha: omKeys([[0, 1], [0.29, 0.98], [0.43, 0.83], [0.57, 0.43], [0.71, 0.16], [0.86, 0.06], [1, 0]], l), clock: age / 1000, seed: r(5) * 2, eat: omKeys([[0, 1], [0.07, 0.67], [0.13, 0.33], [0.27, 0], [0.4, 0], [0.53, 0.07], [0.67, 0.33], [0.8, 0.6], [1, 1]], l), hot: omKeys([[0, 5.5], [0.13, 4.45], [0.27, 3.45], [0.4, 2.53], [0.53, 1.72], [0.67, 1.05], [0.8, 0.55], [1, 0.2]], l), foe });
      let born = 600;
      for (let n = 0; n < 2; n++) {
        life = lerp(1000, 1500, r(10 + n * 8)); l = lifeOf(age, born, life);
        if (l >= 0) pxFlame(add3(f.at, jitter(f.k, 10 + n)), at, turn(r(11 + n * 8)) * 2 * lerp(1.13, 1.09, l), lerp(0.33, 0.55, r(12 + n * 8)) * omKeys([[0, 0.68], [0.09, 1.04], [0.17, 1.73], [0.25, 2.62], [0.33, 3.58], [0.4, 4.49], [0.48, 5.22], [0.56, 5.64], [0.6, 5.7]], l),
          { alpha: omKeys([[0, 1], [0.29, 0.96], [0.43, 0.9], [0.57, 0.77], [0.71, 0.5], [0.86, 0.17], [1, 0]], l), clock: age / 1000, seed: r(13 + n * 8) * 2, eat: omKeys([[0, 1], [0.1, 0.52], [0.16, 0.19], [0.26, 0], [0.68, 0], [0.74, 0.14], [0.84, 0.46], [0.9, 0.68], [1, 1]], l), hot: omKeys([[0, 1], [0.67, 0.99], [0.73, 0.85], [0.8, 0.6], [0.93, 0.2], [1, 0.1]], l), foe });
        born += lerp(500, 1200, r(14 + n * 8));
      }
      // Embers: one shot up as it lights, then one every few seconds, rising.
      l = lifeOf(age, 50, lerp(200, 500, r(40)));
      if (l >= 0) pxEmber(add3(add3(f.at, jitter(f.k, 40)), [0, 0, 0.2 + (1 - Math.exp(-2 * l * 0.35)) / 2 * lerp(1, 5, r(41))]), 0.08, 1 - l);
      for (let k = 0, b = lerp(500, 2000, r(42)); b < 4200 - f.born; b += lerp(1000, 2000, r(44 + k)), k++) {
        const n = lerp(500, 2000, r(50 + k)); l = lifeOf(age, b, n); if (l < 0) continue;
        const s = l * n / 1000, a = r(54 + k) * 6.28 + s * 2;
        pxEmber(add3(add3(f.at, jitter(f.k, 44 + k)), [Math.cos(a) * 0.2 * l, Math.sin(a) * 0.2 * l, 0.25 + lerp(0.3, 0.8, r(58 + k)) * s + 0.16 * s * s]), 0.06, omKeys([[0, 0.5], [0.32, 1], [1, 0]], l));
      }
    }
  }

  // Curveball.
  /** The flare's orb, its ribbon and ring, the flash, and the mark on each head it blinded. */
  function drawCurveball3d(g) {
    const t = now.t, foe = foeOf(g), seed = seedOf(`phoenix:${g.effect}`), ms = t - g.launch, end = g.flash - g.launch, clock = ms / 1000;
    if (g.track?.length > 1 && ms >= 70 && ms < end + 400) {
      // Its ribbon: the last 0.4 s of the path, 8.4 cm wide to 1.4 cm, brightest at the orb; it fades where it lies after the flash.
      const tip = Math.min(t, g.flash), from = Math.max(g.launch + 70, t - 400);
      if (tip > from + 8) {
        const points = [], half = []; let length = 0;
        for (let i = 0; i <= 24; i++) {
          const at = lerp(tip, from, i / 24), p = pathAt(g.track, at); if (i) length += Math.hypot(...sub3(p, points[i - 1]));
          points.push(p); half.push(0.042 * lerp(1, 0.17, (t - at) / 400) * fx.grown(0.042, 4, p, 8));
        }
        fx.ribbon('pxRibbon', points, half, { alpha: 1, clock, length, from: (t - tip) / 400, reach: (tip - from) / 400, foe });
      }
    }
    if (g.track?.length > 1 && ms >= 70 && ms < end) {
      const at = pathAt(g.track, t), grow = fx.grown(0.06, 5, at, 6), wide = Math.sqrt(grow);
      const ring = foe ? [7, 0.5, 0.5] : [7, 1, 0.35], star = foe ? [40, 1, 1] : PX_HOT;
      // GlowFlareLoop: a star twelve times a second, each 0.4 s: out to 1.66 m and back.
      for (let k = 0; k < 8; k++) {
        const age = ms - 70 - k * 83.3; if (age < 0 || age >= 400) continue;
        const size = curve([0.24, 0.61, 0.97, 1.34, 1.66, 1.34, 0.97, 0.61, 0.24], age / 400);
        pxGlow('pxStar', pxFacing(at, size * wide, size * wide, rnd(seed, 10 + k) * 6.28, 0.15), star, 0.06 * omKeys([[0, 1], [151, 9.5], [202, 8.4], [299, 4.8], [400, 1]], age) * omKeys([[160, 1], [240, 0.8], [347, 0.27], [400, 0]], age));
      }
      // TelegraphicCircle: the ring winding up round it, 1.32 m at 0.24 s, closing on the orb as it goes off.
      const size = omKeys([[0, 0.11], [48, 0.58], [97, 0.92], [145, 1.15], [194, 1.28], [242, 1.32], [290, 1.28], [339, 1.19], [387, 1.06], [435, 0.89], [484, 0.71], [532, 0.52], [581, 0.34], [629, 0.19]], ms);
      pxGlow('pxRing', pxFacing(at, size * wide, size * wide, 2.07, 0.15), ring, lerp(10, 1, Math.min(1, ms / 750)), { clock });
      for (let i = 0; i < 10; i++) {
        const born = 120 + i * 50, life = lerp(200, 300, rnd(seed, 40 + i)), l = lifeOf(ms, born, life); if (l < 0) continue;
        const a = rnd(seed, 60 + i) * 6.28, from = pathAt(g.track, g.launch + born);
        pxEmber(add3(from, [Math.cos(a) * 0.1 * wide, Math.sin(a) * 0.1 * wide, (rnd(seed, 80 + i) - 0.5) * 0.2]), 0.028, curve([0, 1, 0.5, 0], l));
      }
      // The orb, 12 cm: near black inside, burning round its edge, a wavy halo.
      const f = facingUp(at);
      fdBacking(at, 0.09 * grow, [0.06, 0.01, 0.02], 1); fdBacking(at, 0.075 * grow, [0.06, 0.01, 0.02], 1);
      fdPut('pxShell', turnAbout(f, clock * 2 * Math.PI), 0.0595 * grow, at, { alpha: 1, clock });
      pxGlow('pxHalo', pxFacing(at, 0.162 * grow * 1.15, 0.162 * grow * 1.15, 0, 0.02), [100, 2.5, 1], 0.25, { clock });
      fdPut('pxRim', f, 0.0629 * grow, at, { alpha: 3, clock });
    }
    // The flash: the star growing to 7.5–10.5 m in 0.2 s and off in a frame, five rays from its heart.
    const l = lifeOf(ms, end, 200);
    if (l >= 0) {
      const size = lerp(2.5, 3.5, rnd(seed, 1)) * 3 * l;
      pxGlow('pxStar', pxFacing(g.at, size, size, rnd(seed, 2) * 6.28, Math.min(size * 0.4, 2)), PX_HOT, 1);
      pxGlow('pxSoft', pxFacing(g.at, size * 0.42, size * 0.42, 0, Math.min(size * 0.3, 1.2)), [30, 5, 2.4], 0.8);
      for (let i = 0; i < 5; i++) {
        const k = lifeOf(ms, end, lerp(150, 200, rnd(seed, 20 + i))); if (k < 0) continue;
        const a = (i + rnd(seed, 25 + i)) * 1.2566, up = rnd(seed, 30 + i) * 0.9 - 0.15, dir = normJ([Math.cos(a), Math.sin(a), up]);
        const length = lerp(1, 1.5, rnd(seed, 35 + i)) * lerp(0.5, 5, k), wide = lerp(0.05, 0.1, rnd(seed, 45 + i)) * lerp(0.1, 20, k), across = normJ(crossJ(dir, sub3(fx.eyeAt(), g.at)));
        pxGlow('pxRay', axes(mul3(across, wide / 2), mul3(dir, -length / 2), crossJ(across, dir), add3(g.at, mul3(dir, length / 2))), [15, 1.6, 0.4], 0.97 * (1 - Math.abs(2 * k - 1)));
      }
    }
    // Blinded (Blind_scaling_3P over the face, off in 75 ms; then Blind_fading_3P behind it, 1 s): the flare on the head.
    for (const b of g.blinded || []) {
      if (t < b.from || t >= b.to + 1000 || !b.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(b.path, t)), head = add3(feet, [0, 0, 1.62 * k]), left = b.to - t, flick = (t - b.from) / 1000;
      const mark = (disc, flare, tint, a) => {
        pxGlow('pxSoft', pxFacing(head, disc * k, disc * k, 0, out), [3, 2, 1], 1.2 * a);
        pxGlow('pxFlare', pxFacing(head, flare * k, flare * k, -0.3238 * 2 * Math.PI, out + 0.02), tint, a, { clock: flick });
      };
      if (left > -75) mark(0.5, 1.3, [19, 8, 8], Math.min(1, flick * 20) * (left > 0 ? 1 : 1 + left / 75));
      if (left <= 0) mark(0.45, 1.1, [16, 6.7, 6.7], omKeys([[0, 0], [100, 0.9], [1000, 0]], -left));
    }
  }

  // Run it Back.
  /** The two walls of a burst ring (EQ_Bomb_radial_Burst, _BurstB), `k` times its size and `h` times its height, `ms` from its birth. */
  function pxBurstRing(at, k, h, ms, fade) {
    if (ms < 0 || ms > fade[1]) return;
    const alpha = omKeys([[fade[0], 1], [fade[1], 0]], ms), pan = omKeys([[0, 0], [64, 0.32], [193, 1.07], [321, 1.72], [386, 1.92], [450, 2]], ms), rise = 0.2 * clampJ((ms - 113) / 562, 0, 1);
    fdPut('pxBurstIn', FLAT, [0.01 * k, 0.01 * k, 0.01 * h], at, { alpha, pan, rise, level: lerp(1.15, 0.9, ms / fade[1]) });
    fdPut('pxBurstOut', FLAT, [0.01 * k, 0.01 * k, 0.01 * h], at, { alpha, pan, rise, level: lerp(0.5, 0.25, ms / fade[1]) });
  }
  function drawRunItBack3d(g) {
    const t = now.t, seed = seedOf(`phoenix:${g.effect}`), ms = t - g.cast, back = (g.rise ?? g.close) - g.cast;
    if (ms < 0) return;
    // The marker, from the cast until he is back.
    const stay = g.close - g.cast;
    if (ms < stay + 100) {
      const at = g.at, clock = ms / 1000, grow = Math.sqrt(fx.grown(0.66, 9, at, 4)), out = ms < stay ? 1 : 1 - (ms - stay) / 100, fade = Math.min(1, ms / 500) * out;
      const open = ms < 500 ? curve([0.25, 0.61, 0.83, 0.96, 1.02, 1, 1, 1], ms / 500) : 1, spin = -0.05 * 2 * Math.PI * clock;
      pxGlow('pxSoft', pxFacing(add3(at, [0, 0, 0.1]), 2 * grow, 2 * grow, 0, 0.5), [2, 0.96, 0.48], 0.75 * fade, { foot: at[2] });
      const dark = ms < 500 ? Math.max(0, 1 - ms / 500) : 1;   // it comes in white, darkening, then jumps to its orange
      pxGlow('pxDisc', pxFlat(at, 1.5 * open * grow, spin, 0.045), ms < 500 ? [3 * dark, 3 * dark, 3 * dark] : [7, 0.841, 0.4229], fade, { clock });
      pxGlow('pxStar', pxFlat(at, 2.7 * open * grow * (1 + 0.1 * (1 + Math.sin(clock * Math.PI))), spin, 0.06), [7, 0.841, 0.4229], 1.4 * fade);
      // Curls on the floor (2–4 a second, 1.1–1.25 s) and standing (one per 0.3–0.6 s from 0.3 s).
      for (let n = Math.floor(ms / 333), k = Math.max(0, n - 4); k <= n; k++) {
        const l = lifeOf(ms, k * 333 + rnd(seed, k) * 120, lerp(1100, 1250, rnd(seed, 200 + k))); if (l < 0) continue;
        const w = lerp(0.8, 1.1, rnd(seed, 300 + k)) * lerp(0.75, 1.65, l) * grow;
        pxFlip('pxCurl', pxFlat(at, w, rnd(seed, 400 + k) * 6.28, 0.07), curlFrame(l), Math.min(1, l / 0.15) * out, -0.08);
      }
      const column = [1.25 * omKeys([[0, 0.5], [750, 1]], ms), 1.5 * omKeys([[0, 0], [105, 0.48], [217, 0.78], [322, 0.95], [427, 1.03], [750, 1]], ms)];
      if (column[1] > 0.03) Object.assign(fx.place(fx.take('pxColumn'), pxStanding(add3(at, [0, 0, 0.02]), column[0] * grow, column[1] * grow)).userData, { alpha: out, clock: clock + rnd(seed, 5) * 3 });
      for (let n = Math.floor((ms - 300) / 450), k = Math.max(0, n - 3); k <= n; k++) {
        const l = lifeOf(ms, 300 + k * 450 + rnd(seed, 500 + k) * 150, lerp(900, 1000, rnd(seed, 600 + k))); if (l < 0) continue;
        const w = lerp(0.85, 1.2, rnd(seed, 700 + k)) * lerp(0.65, 1.75, l) * grow;
        pxFlip('pxCurl', pxFacing(add3(at, [0, 0, 0.25]), w, w, rnd(seed, 800 + k) * 6.28, 0.45), curlFrame(l), curve([0, 0.7, 0.93, 0.8, 0.71, 0.59, 0.47, 0.35, 0.24, 0.12, 0], l) * out, 0, at[2]);
      }
      const big = lifeOf(ms, 0, 750);
      if (big >= 0) pxFlip('pxCurl', pxFacing(add3(at, [0, 0, 0.3]), 1.3 * lerp(0.65, 2, big) * grow, 1.3 * lerp(0.65, 2, big) * grow, 1.57, 0.5), curlFrame(big), Math.min(1, big * 8), 0, at[2]);
      const k = omKeys([[0, 0.7], [33, 1.24], [75, 1.61], [109, 1.84], [142, 1.96], [176, 2]], ms - 50) * 0.7;
      pxBurstRing(at, k * grow, omKeys([[0, 1.5], [400, 1]], ms - 50) * grow, ms - 50, [450, 788]);
      // Embers: 26 in each 1.2 s, spawned climbing the column.
      const loop = Math.floor(ms / 1200);
      for (let c = Math.max(0, loop - 1); c <= loop; c++) for (let i = 0; i < 14; i++) {
        const n = c * 14 + i, f = 1 - Math.sqrt(1 - i / 14), born = c * 1200 + f * 700, life = lerp(400, 1500, rnd(seed, 900 + n)), l = lifeOf(ms, born, life);
        if (l < 0) continue;
        const a = rnd(seed, 1000 + n) * 6.28 + l * 2, r = lerp(0.1, 0.4, rnd(seed, 1100 + n)) * grow;
        pxEmber(add3(at, [Math.cos(a) * r, Math.sin(a) * r, lerp(-0.1, 1.9, Math.min(1, f * 0.93)) + 0.45 * l * life / 1000]), 0.03, omKeys([[0, 0], [0.1, 1], [0.7, 0.7], [1, 0]], l) * out);
      }
    }
    const body = p => { const q = pxPawn(p); return { ...q, up: h => add3(q.feet, [0, 0, h * q.k]) }; };
    const sparks = (count, born, life, where, speed, late) => {
      for (let i = 0; i < count; i++) {
        const l = lifeOf(ms, born + rnd(seed, 1200 + i) * late, lerp(life * 0.75, life, rnd(seed, 1230 + i))); if (l < 0) continue;
        const a = rnd(seed, 1260 + i) * 6.28, z = rnd(seed, 1290 + i) * 2 - 1, d = [Math.cos(a), Math.sin(a), z * 0.6], sec = l * life / 1000;
        pxEmber(add3(add3(where(i), mul3(d, 0.35)), add3(pxDrift(mul3(d, speed), 3, sec), [0, 0, 1.6 * sec * sec])), 0.045, 1 - l);
      }
    };
    // The cast (Phoenix_X_3p_Burst, 1.5 m up): the collapsing ring, the wide flare with its dark halo, the broken ring, the sparks.
    if (ms >= 277 && ms < 1200 && g.path?.length) {
      const b = body(pathAt(g.path, t)), at = b.up(PHOENIX.ult.chest);
      let l = lifeOf(ms, 277, 550);
      if (l >= 0) pxFlip('pxCollapse', pxFacing(at, 1.1 * lerp(0.75, 1.75, l) * b.k, 1.1 * lerp(0.75, 1.75, l) * b.k, 0, b.out), l * 10, 1);
      l = lifeOf(ms, 477, 650);
      if (l >= 0) fdBacking(at, 1.4 * b.k, [0.03, 0.01, 0.01], 0.45 * (l < 0.3 ? 1 : (1 - l) / 0.7));
      l = lifeOf(ms, 477, 250);
      if (l >= 0) { const w = 2 * omKeys([[0, 0.5], [0.09, 0.9], [0.28, 1.83], [0.56, 2.9], [0.65, 3]], l) * b.k; pxGlow('pxWide', pxFacing(at, w, w, 0, b.out + 0.1), [20, 3, 0.5], 1.2 * (1 - l)); }
      l = lifeOf(ms, 527, 300);
      if (l >= 0) pxFlip('pxBroken', pxFacing(at, 1.5 * lerp(0.75, 1.5, l) * b.k, 1.5 * lerp(0.75, 1.5, l) * b.k, 0, b.out + 0.05), l * 8, 1);
      sparks(20, 477, 700, () => at, 1.6, 0);
    }
    // Dead (at his chest) or timed out (climbing from his feet): he burns away.
    const over = g.ended - g.cast, e = ms - over;
    if (g.how !== 'round' && e >= 0 && e < 1200 && g.endAt) {
      const b = body(g.endAt);
      if (g.how === 'death') {
        const at = b.up(PHOENIX.ult.death);
        let l = lifeOf(e, 0, 350);
        if (l >= 0) { const w = 3 * b.k * (l < 0.6 ? 1 : (1 - l) / 0.4); pxGlow('pxStar', pxFacing(at, w, w, rnd(seed, 7) * 6.28, b.out), [70, 10, 3.5], l < 0.15 ? 1 : 0.5 * Math.min(1, (1 - l) / 0.2)); }
        l = lifeOf(e, 0, 300);
        if (l >= 0) { const w = omKeys([[0.2, 1], [0.4, 3], [0.8, 3], [1, 5]], l) * b.k; pxGlow('pxSoft', pxFacing(at, w, w, 0, b.out), [3.5, 0.5, 0.175], 1 - l); }
        l = lifeOf(e, 0, 700);
        if (l >= 0) pxFlip('pxCurl', pxFacing(at, 1.3 * lerp(0.75, 1.75, l) * b.k, 1.3 * lerp(0.75, 1.75, l) * b.k, rnd(seed, 8) * 6.28, b.out + 0.05), curlFrame(l), 1);
        l = lifeOf(e, 100, 300);
        if (l >= 0) { const w = lerp(1.5, 2.25, Math.min(1, l / 0.3)) * b.k; pxFlip('pxBroken', pxFacing(at, w, w, 0, b.out + 0.1), l * 8, 1); }
        sparks(28, over, 700, () => at, 6, 0);
      } else {
        pxClimb(b, e, 0.5, 2, [0.5, 0.9], [0.5, 1.5], 5, seed);
        const l = lifeOf(e, 0, 350);
        if (l >= 0) pxGlow('pxStar', pxFacing(b.up(1.5), 5 * b.k, 5 * b.k, rnd(seed, 7) * 6.28, b.out), [70, 10, 3.5].map(v => v * lerp(1, 0.1, l)), curve([0, 0.65, 0.97, 0.8, 0.55, 0.25, 0], l));
        sparks(28, over, 700, i => b.up(lerp(0.1, 2.1, i / 28)), 1.2, 600);
      }
    }
    // Back at the marker: the jagged ring on the floor, the two fire rings, the flames climbing him, the embers.
    const r = ms - back - PHOENIX.ult.back;
    if (g.rise != null && r >= 0 && r < 1300) {
      const b = body(add3(g.at, [0, 0, FEET_BELOW]));
      const l = lifeOf(r, 0, 250);
      if (l >= 0) pxFlip('pxJag', pxFlat(g.at, 0.75 * omKeys([[0, 0.5], [0.14, 0.97], [0.43, 2], [0.57, 2.48], [1, 3.25]], l) * b.k, rnd(seed, 9) * 6.28, 0.07), 0, l < 0.15 ? 1 : (1 - l) / 0.85, 0.1);
      pxBurstRing(g.at, 2 * omKeys([[0, 0.3], [40, 0.6], [110, 0.85], [176, 1]], r - 50) * b.k, omKeys([[0, 1.5], [400, 1]], r - 50) * b.k, r - 50, [450, 788]);
      pxBurstRing(g.at, 1.33 * omKeys([[0, 0.26], [90, 0.8], [180, 1], [438, 0.9]], r - 50) * b.k, omKeys([[0, 2.4], [400, 1.6]], r - 50) * b.k, r - 50, [250, 438]);
      pxClimb(b, r, 0, 1.8, [0.45, 0.75], [0.5, 1], 8, seed + 3);
      sparks(28, back + PHOENIX.ult.back, 700, i => b.up(lerp(0.1, 2.1, i / 28)), 1.2, 600);
    }
  }
  /** The flames climbing him as he burns away or comes back: curls spawned from `low` to `high` over 0.45 s, the tall flame behind. */
  function pxClimb(b, ms, low, high, size, grows, count, seed) {
    const l = lifeOf(ms, 0, 600);
    if (l >= 0) pxFlip('pxTall', pxFacing(b.up(lerp(0.85, 1.05, l)), lerp(1, 1.5, l) * b.k, lerp(1.9, 2.4, l) * b.k, 0, b.out), l * 15, 1);
    for (let i = 0; i < count; i++) {
      const f = i / count, k = lifeOf(ms, f * 450, lerp(500, 700, rnd(seed, 20 + i))); if (k < 0) continue;
      const w = lerp(size[0], size[1], rnd(seed, 30 + i)) * lerp(grows[0], grows[1], k) * b.k, side = (rnd(seed, 40 + i) - 0.5) * 0.5 * b.k;
      pxFlip('pxCurl', pxFacing(add3(b.up(lerp(low, high, f)), mul3(fx.eyeRight.toArray(), side)), w, w, rnd(seed, 50 + i) * 6.28, b.out + 0.1 + 0.01 * i), curlFrame(k), 1);
    }
  }
  /** His fire over the pawn (its cylinder, `radius` by `height`), with the arms' curls and embers (ULT_LimbFlames) while the ultimate runs. */
  function drawPhoenixFire(feet, yaw, radius, height, fire, colour) {
    if (fire.gone !== undefined) {
      if (fire.gone < 1) fdPut('pxBurn', FLAT, [radius, radius, height], feet, { gone: fire.gone, clock: fire.clock, tint: colour });
      return;
    }
    fdPut('pxBody', FLAT, [radius * 1.04, radius * 1.04, height * 1.02], feet, { level: fire.level, clock: fire.clock, soft: fire.soft });
    const k = height / 1.8, right = [Math.cos(yaw), -Math.sin(yaw), 0], ms = fire.clock * 1000;
    if (fire.level < 0.1) return;
    if (fire.soft) {   // Phoenix_P_3P_HealEmbers_PS: six a second at each shoulder
      for (const s of [-1, 1]) for (let n = Math.floor(ms / 167), i = n - 2; i <= n; i++) {
        const id = s * 500 + i, l = lifeOf(ms, i * 167, lerp(200, 350, rnd(7, id))); if (l < 0) continue;
        pxEmber(add3(add3(feet, mul3(right, s * radius * 0.9)), [0, 0, 1.45 * k + lerp(0.1, 0.65, rnd(9, id)) * l * 0.5]), 0.03, 1 - l);
      }
      return;
    }
    for (const s of [-1, 1]) for (const [i, up] of [1.7, 1.47, 1.28, 1.19].entries()) {
      const id = (s + 1) * 4 + i, every = 520 + 60 * i, n = Math.floor((ms - id * 70) / every), l = lifeOf(ms - id * 70, n * every, lerp(500, 750, rnd(id, n)));
      const at = add3(add3(feet, mul3(right, s * (radius + 0.04))), [0, 0, up * 0.85 * k]);
      if (n >= 0 && l >= 0) { const w = lerp(0.3, 0.45, rnd(id, n + 50)) * lerp(0.6, 1.4, l) * k; pxFlip('pxCurl', pxFacing(add3(at, [0, 0, 0.2 * l]), w, w, rnd(id, n + 90) * 6.28, radius * 0.8), curlFrame(l), (1 - l) * fire.level * 1.5); }
      if (i % 2) { const m = Math.floor(ms / 300 + id * 0.37), e = lifeOf(ms + id * 111, m * 300, 300); if (e >= 0) pxEmber(add3(at, [(rnd(id, m) - 0.5) * 0.2, (rnd(id, m + 7) - 0.5) * 0.2, 0.1 + 0.15 * e]), 0.02, fire.level * (1 - e)); }
    }
  }

  // ── His fire on his body ───────────────────────────────────────────────────
  /** What his own abilities do to his body at `t`, from this shape (the page's phoenixPawn): burning while Run it Back runs (in from
   *  0.35 to 0.8 s, out over 0.8 s once back), burning away in the 0.5 s after it ended; lightly burning while his fire heals him.
   *  Null when nothing. */
  function bodyFire(g, t) {
    if (g.kind === 'runitback') {
      const ms = t - g.cast, back = g.rise ?? g.close, clock = ms / 1000, on = { path: g.path, facing: g.facing };
      if (!g.path.length) return null;
      if (t < g.ended || (g.how === 'round' && t < g.close)) { const x = clampJ((ms - 350) / 450, 0, 1); return x > 0 ? { ...on, level: 1 - (1 - x) ** 3, soft: 0, clock } : null; }
      if (g.how === 'round') return null;
      if (t < back) return g.endAt ? { ...on, path: [[t, ...g.endAt]], gone: (t - g.ended) / 500, clock } : null;
      return g.rise != null && t < back + 800 ? { ...on, level: 1 - (t - back) / 800, soft: 0, clock } : null;
    }
    for (const h of g.healed || []) {
      if (t < h.from || t >= h.to + 500 || !h.path.length) continue;
      const level = clampJ((t - h.from) / 1200, 0, 1) * clampJ((h.to + 500 - t) / 500, 0, 1);
      if (level > 0) return { path: h.path, facing: h.facing, level, soft: 1, clock: t / 1000 };
    }
    return null;
  }
  /** It, on the cylinder the page draws as his pawn: 1.8 m tall, growing with the zoom, flat when seen from straight above. */
  function drawBodyFire(g) {
    const fire = bodyFire(g, now.t);
    if (!fire) return;
    const mid = pathAt(fire.path, now.t), feet = [mid[0], mid[1], mid[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    drawPhoenixFire(feet, yawAt(fire.facing, now.t), 0.45 * grow, 1.8 * Math.sqrt(grow) * (1 - 0.92 * (1 - stage.tilt())), fire, TEAM[g.side]);
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const geo = name => models[name].geometry;
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  /** A solid piece: its twin in the pre-pass (black, or its own cut), so the AO and the blur see it. */
  const solid = (key, geometry, material, data, twinMaterial = fx.preBlack) => fx.pool(key, () => {
    const m = new THREE.Mesh(geometry, material);
    m.userData.twin = new THREE.Mesh(geometry, twinMaterial);
    Object.assign(m.userData, data());
    return m;
  });
  // The flame sheets and the lights.
  for (const [key, sheet] of [['pxCurl', tex.pxCurl], ['pxTall', tex.pxTall], ['pxBroken', tex.pxBroken], ['pxJag', tex.pxJag], ['pxCollapse', tex.omCollapse]])
    pool(key, fx.square, phoenixFlipMaterial(sheet), () => ({ cell: v4(), next: v2(), blend: 0, alpha: 1, heat: 0, foot: -1e4 }));
  for (const [key, map] of [['pxSoft', tex.omGlowTex], ['pxStar', tex.pxStar], ['pxRay', tex.cyShaft], ['pxWide', tex.fdFlare], ['pxSpikes', tex.pxSpikes]])
    pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  // The Curveball: its ring and halo, the shell and rim of its orb, the mark on a blinded head.
  pool('pxRing', fx.square, phoenixRingMaterial(tex.pxStrip), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('pxHalo', fx.square, phoenixRingMaterial(tex.pxWavy, true), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('pxShell', geo('phoenix-curveball-flashball'), phoenixShellMaterial(tex.pxPan, tex.pxCells), () => ({ alpha: 1, clock: 0 }));
  pool('pxRim', geo('phoenix-curveball-sphere'), phoenixShellMaterial(tex.pxPan, tex.pxCells, true), () => ({ alpha: 1, clock: 0 }));
  pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  // The ribbons, each bent in place: each its own geometry.
  const ribbons = (key, material, data) => fx.pool(key, () => { const m = new THREE.Mesh(ribbonGeometry(24), material); Object.assign(m.userData, data()); return m; });
  ribbons('pxRibbon', phoenixRibbonMaterial(tex.pxBeam, tex.pxScroll), () => ({ alpha: 1, clock: 0, length: 1, from: 0, reach: 1, foe: 0 }));
  ribbons('pxComet', phoenixCometMaterial(tex.pxStrand, tex.pxComet), () => ({ alpha: 1, clock: 0, length: 1, foe: 0 }));
  // Run it Back: the marker's disc and column, the burst rings, his body's fire and its burning away.
  pool('pxDisc', fx.square, phoenixDiscMaterial(tex.pxBlob), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('pxColumn', fx.square, phoenixColumnMaterial(tex.pxPan, tex.fdFlow), () => ({ alpha: 1, clock: 0 }));
  const ringData = () => ({ alpha: 1, pan: 0, rise: 0, level: 1 });
  pool('pxBurstIn', geo('phoenix-runitback-burstB'), phoenixBurstMaterial(tex.pxStrands, true), ringData);
  pool('pxBurstOut', geo('phoenix-runitback-burst'), phoenixBurstMaterial(tex.pxStrands, false), ringData);
  pool('pxBody', fx.cylinder, phoenixBodyMaterial(tex.pxTile07, tex.fdFlow), () => ({ level: 1, clock: 0, soft: 0 }));
  solid('pxBurn', fx.cylinder, fx.keep(phoenixBurnMaterial(tex.pxNet, tex.pxNoiseBlur)), () => ({ gone: 0, clock: 0, tint: v3() }));
  // Blaze: the fireball's tail, the curtain (opaque; its twin keeps its cut in the pre-pass) and its burning patch.
  pool('pxTail', fx.square, phoenixTailMaterial(tex.pxNet, tex.pxCone, tex.pxArrow), () => ({ alpha: 1, clock: 0 }));
  solid('pxWall', fx.square, fx.keep(phoenixWallMaterial(tex, false)), () => ({ clock: 0, open: 0, sink: 1, foe: 0 }), fx.keep(phoenixWallMaterial(tex, true)));
  pool('pxTrail', fx.square, phoenixTrailMaterial(tex), () => ({ clock: 0, alpha: 1 }));
  // Hot Hands: the floor and its flames.
  pool('pxPool', fx.square, phoenixPoolMaterial(tex), () => ({ clock: 0, fade: 1, birth: 1, foe: 0 }));
  pool('pxFlame', fx.square, phoenixFlameMaterial(tex), () => ({ alpha: 1, clock: 0, seed: 0, eat: 0, hot: 1, foe: 0, floor: 0.5 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      const g = settled(shape);
      if (g.kind === 'blaze') drawBlaze3d(g);
      else if (g.kind === 'hothands') drawHotHands3d(g);
      else if (g.kind === 'curveball') drawCurveball3d(g);
      else if (g.kind === 'runitback') drawRunItBack3d(g);
      if (g.kind !== 'curveball') drawBodyFire(g);
    },
  };
}
