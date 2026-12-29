// Killjoy in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Nanoswarm, Turret, Alarmbot and Lockdown
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes killjoyShapes.ts makes out of the replay file. The game's own
// models, movements and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals
// swapped for the app's effects kit (by C:\Claude-tools\map-3d\checks\gen_killjoy_app.py), then the app's glue. A change to the page's
// Killjoy goes here too. From the game files (13.11):
// Nanoswarm: the grenade on its pale ribbon; it folds out, hides (glass, faintly seen); set off, its capsule springs up, then 4.6 m of
//   hexagons, spikes for half a second, drones and lightning for 5.5 s, the collapse.
// Turret: it unfolds, sweeps, and goes limp while it is switched off, a mark turning over it; called back or shot to pieces.
// Alarmbot: it drops, turns to glass, gallops at who it sees, leaps and bursts over their head; who it reached stands behind cracked glass.
// Lockdown: the tripod under its beam, the dome of 32.5 m breathing, a ring running out every 2 s; at 13 s the wave; who it holds.
// The app's own: the bundle has no aim and no shots for the turret, so it only sweeps here; the alarmbot runs straight. The random
// spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, min, abs, pow, sin, atan, fract, floor, round, select, dot, cross, normalize,
  dFdx, dFdy, positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { DEG, add3, sub3, mul3, dot3, crossJ, normJ, axes, unrealAxes, frameAlong, lerp, clampJ, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Killjoy needs, and the textures by role (Omen's soft disc, Cypher's shaft and KAY/O's lightning, flares, bursts and blocks too). */
export const KILLJOY_MODELS = ['killjoy-turret', 'killjoy-alarmbot', 'killjoy-lockdown', 'killjoy-nanoswarm', 'killjoy-cage', 'killjoy-cagelow', 'killjoy-dome', 'kayo-dome'];
export const KILLJOY_ROLES = [
  'kjMarks', 'kjGunDF', 'kjGunMRAE', 'kjCells', 'kjBotDF', 'kjBotMRAE', 'kjBombDF', 'kjBombMRAE', 'kjNanoDF', 'kjNanoMRAE', 'kjTri', 'kjTriLine',
  'kjTriSoft', 'kjPuff', 'kjClaw', 'kjSpike', 'kjFlash', 'kjGlitch', 'kjBlock', 'kjSymbol', 'kjBang', 'kjWhat', 'kjHexes', 'kjTiles',
  'kjBolts', 'kjCracks', 'omGlowTex', 'cyShaft', 'kyBolts', 'kyFlares', 'kyBursts', 'kyBlocks', 'kyTri',
];
export const KILLJOY_KINDS = ['nanoswarm', 'turret', 'alarmbot', 'lockdown'];

// The game's colours as the page takes them: an emissive's colour (its brightest channel to 1), in display values.
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
/** A player's feet below the middle their path keeps (the page's 90.3 cm). */
const FEET_BELOW = 0.903;

/** A path's middle at `t` (`[t, x, y, z, ...]` rows: a player's path or a flight's track), held at its ends. */
function pathAt(path, t) {
  let lo = 0, hi = path.length - 1;
  if (t <= path[0][0]) return path[0].slice(1, 4);
  if (t >= path[hi][0]) return path[hi].slice(1, 4);
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
  const a = path[lo], b = path[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(k => lerp(a[k], b[k], f));
}

/** Killjoy's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape; `stage` for the marks on the map's surfaces. */
export function createKilljoy(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit she draws with, her materials, her models' movements and her draws ─────────────────────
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
  /** A value from (time, value) keys, straight between them, held past the ends. */
  const omKeys = (keys, x) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / Math.max(keys[i][0] - keys[i - 1][0], 1e-6));
    return keys[keys.length - 1][1];
  };
  const lerp3 = (a, b, k) => [0, 1, 2].map(i => lerp(a[i], b[i], k));
  const flatNormal = () => normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
  /** A see-through piece's light: its colour, and how much of what is behind it covers (the game's TranslucentGreyTransmittance). */
  const pxLight = e => {
    const lit = max(e, 0).negate().exp().oneMinus(), a = max(lit.x, max(lit.y, lit.z));
    return vec4(fx.untoneHeld(pow(lit.div(max(a, 0.0001)), vec3(1 / 2.2))), a);
  };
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
  /** Squares for them, `w` by `h` metres whole: facing the eye, standing on the floor turned to the eye, flat on the floor. */
  const pxFacing = (at, w, h, rot = 0, lift = 0.1) => fx.facingSquare(w / 2, h / 2, at, rot, lift);
  function pxFlat(at, w, rot = 0, up = 0.04) {
    const c = Math.cos(rot) * w / 2, s = Math.sin(rot) * w / 2;
    return axes([c, s, 0], [-s, c, 0], [0, 0, 1], add3(at, [0, 0, up]));
  }
  function pxStanding(at, w, h, mirror = 1) {
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    return axes(mul3(across, w / 2 * mirror), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2]));
  }
  /** A light texture on a placed square, in a linear colour above 1 too; `of` picks one picture of a sheet: [columns, rows, which]. */
  function pxGlow(key, placed, tint, alpha, values = {}, of = null) {
    if (!(alpha > 0.0005)) return;
    const u = fx.place(fx.take(key), placed).userData;
    u.tint.set(...tint); u.alpha = alpha; u.foot = -1e4; Object.assign(u, values);
    if (u.cell) { if (of) u.cell.set((of[2] % of[0]) / of[0], Math.floor(of[2] / of[0]) / of[1], 1 / of[0], 1 / of[1]); else u.cell.set(0, 0, 1, 1); }
  }
  /** A pawn on the page from the middle of its body: its feet, how high its cylinder stands (it grows with the zoom), how far to come forward. */
  function pxPawn(mid) {
    const feet = [mid[0], mid[1], mid[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    return { feet, k: Math.sqrt(grow), out: 0.45 * grow + 0.12 };
  }
  /** Their ribbons: a firm core in the team's colour, dying along its length; `blocks`: cut by the tech pattern (the flash's). */
  function kayoRibbonMaterial(pattern) {
    const m = fx.overlay();
    const core = userData('core', 'vec3'), tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), blocks = userData('blocks', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), line = smoothstep(0.2, 0.5, d).oneMinus(), body = smoothstep(0.7, 1, d).oneMinus();
      const cut = mix(float(1), texture(pattern, vec2(st.x.mul(length).mul(0.9).sub(clock.mul(2)), st.y.mul(0.5))).r.mul(0.85).add(0.3), blocks);
      return vec4(fx.untoneHeld(mix(tint, core, line.mul(st.x.oneMinus()))), max(line.mul(0.95), body.mul(0.6)).mul(cut).mul(st.x.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** m_sphere_edgeShake on the half ball (geo_dome_05): `spiky` pushes its facets out in points; brightest at its edge. */
  function kayoDomeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), spiky = userData('spiky', 'float');
    const n = normalize(positionLocal);
    // Each point its own reach, so it stands out in crystals (the same number for every copy of a corner: no seams).
    const reach = fract(sin(dot(round(n.mul(40)), vec3(12.99, 78.23, 37.72)).add(floor(clock))).mul(4375.85)), stands = reach.toVarying();
    m.positionNode = positionLocal.mul(mix(float(1), reach.mul(0.5).add(0.68), spiky));
    m.colorNode = Fn(() => {
      const rim = facingK().oneMinus(), shade = abs(dot(flatNormal(), normalize(vec3(0.4, -0.3, 0.86)))), tip = smoothstep(0.45, 1, stands);
      const k = clamp(pow(rim, 2).mul(0.45).add(tip.mul(0.4)).add(shade.mul(shade).mul(0.4)), 0, 1);
      return vec4(fx.untoneHeld(mix(tint.mul(shade.mul(0.45).add(0.55)), hot, clamp(k.mul(1.15).sub(0.3), 0, 1))), clamp(k.mul(0.7).add(0.2), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Pulse_mat on the pulse's wall: a plain face, firm at its foot, gone at its top. */
  function kayoWallMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const up = positionLocal.z.oneMinus();
      return vec4(fx.untoneHeld(tint), up.mul(up).mul(0.42).add(smoothstep(0.93, 1, up).mul(0.4)).mul(alpha));
    })();
    return m;
  }
  /** An open tube, radius 1, from z = 0 to 1. */
  function openCylinder(n) {
    const pos = [], idx = [], nor = [];
    for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); pos.push(c, s, 0, c, s, 1); nor.push(c, s, 0, c, s, 0); if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k, k + 1, k - 1); } }
    const g = fx.keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    return g;
  }
  // The pieces.
  /** A strip from `at` along `dir`, `length` by `wide` metres, turned to the eye about its length; its picture's top at `at`, or (`tip`) out. */
  function kyStrip(key, at, dir, length, wide, tint, alpha, tip = false, of = null) {
    const across = normJ(crossJ(dir, sub3(fx.eyeAt(), at)));
    pxGlow(key, axes(mul3(across, wide / 2), mul3(dir, (tip ? 1 : -1) * length / 2), crossJ(across, dir), add3(at, mul3(dir, length / 2))), tint, alpha, {}, of);
  }
  const kyDir = (seed, i, low = -1) => { const a = rnd(seed, i) * 6.2832, z = lerp(low, 1, rnd(seed, i + 500)), r = Math.sqrt(Math.max(0, 1 - z * z)); return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  /** The thin lightning (tex_radianite_04), `l` through its life. */
  function kyBolt(at, size, l, rot, tint, lift = 0.3) {
    if (l < 0) return;
    pxGlow('kyBolt', pxFacing(at, size, size, rot, lift), tint, lerp(6, 1.5, Math.min(1, l * 5)), {}, [4, 4, Math.min(15, Math.floor(l * 16))]);
  }
  /** The ribbon behind something on a track over its last `ms`, `half` metres either side at its head, `end` of that at its tail. */
  function kyTrail(track, t, launch, stop, ms, half, end, values) {
    const tip = Math.min(t, stop), from = Math.max(launch, t - ms);
    if (track.length < 2 || tip < from + 8) return;
    const points = [], halves = []; let length = 0;
    for (let i = 0; i <= 24; i++) {
      const at = lerp(tip, from, i / 24), p = pathAt(track, at); if (i) length += Math.hypot(...sub3(p, points[i - 1]));
      points.push(p); halves.push(half * lerp(1, end, (t - at) / ms) * fx.grown(half, 3, p, 8));
    }
    fx.ribbon('kyRibbon', points, halves, { alpha: 1 - (t - tip) / ms, clock: t / 1000, length, blocks: 0, ...values });
  }
  /** A bar in one colour, a little lit: the barrier's edges, the tether. */
  function dlBarMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => vec4(fx.untoneHeld(mix(tint, core, smoothstep(0.72, 1, facingK()))), alpha))();
    return m;
  }
  /** A bar from `a` to `b`, `r` metres thick but never thinner than about two pixels; `k` how much of it there is. */
  function dlBar(a, b, r, tint, core, alpha, k = 1) {
    if (!(alpha > 0.01) || k <= 0) return;
    const d = mul3(sub3(b, a), Math.min(k, 1)), [, y, z] = frameAlong(d), wide = r * fx.grown(r, 1.6, lerp3(a, b, 0.5), 6);
    const u = fx.place(fx.take('dlBar'), axes(mul3(y, wide), mul3(z, wide), d, a)).userData;
    u.alpha = alpha; u.tint.set(...tint); u.core.set(...core);
  }
  /** Sparks thrown from `at`, up to `v` m/s, falling. */
  function dlSparks(at, ms, seed, count, tint, v = 5, life = 500, n = [0, 0, 1]) {
    for (let i = 0; i < count; i++) {
      const own = life * lerp(0.4, 1.2, rnd(seed, i + 900)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, d0 = kyDir(seed, i + 920), d = dot3(d0, n) < 0 ? sub3(d0, mul3(n, 2 * dot3(d0, n))) : d0, speed = v * lerp(0.4, 1, rnd(seed, i + 940));
      kyStrip('pxSoft', add3(at, add3(mul3(d, speed * s), [0, 0, -4.9 * s * s])), normJ(add3(d, [0, 0, -s])), 0.35 * (1 - l) + 0.05, 0.05 * fx.grown(0.05, 2.5, at, 4), tint, 1.8 * (1 - l));
    }
  }

  const KILLJOY = {
    swarm: { r: 4.6, hidden: 700, starts: 500, up: 0.05 }, gun: { scale: 1.2, track: 0.5, reads: 600 }, bot: { track: 0.3, heart: 1.5 },
    lock: { r: 32.45, scale: 1.2, core: 0.78, every: 2000, held: 8000 },
  };
  const KJ_SIDE = {
    ally: { edge: [0.02, 0.1, 0.12], skin: [0.32, 0.2, 1], main: [0.1, 0.86, 0.8], floor: [0.06, 0.8, 0.74], floor2: [0.52, 0.26, 0.86], spike: gameRGB([10, 0, 50]), spikeHot: [0.8, 0.6, 1], arc: [0.1, 1.5, 1.1], drone: [0.16, 0.2, 1],
      bang: [0.05, 0.6, 1], tri: gameRGB([14, 0, 100]), tri2: gameRGB([0, 50, 43]), flash: gameRGB([10, 1, 100]), smoke: [0.3, 0.36, 1], glassA: [0.86, 0.12, 0.62], glassB: [0.2, 0.34, 1], wave: [0.56, 0.14, 1], ball: [0.1, 0.6, 1.4], ray: [0.3, 3, 2.4] },
    enemy: { edge: [0.16, 0.012, 0.01], skin: [1, 0.14, 0.2], main: [0.98, 0.12, 0.14], floor: [0.06, 0.7, 0.66], floor2: [0.96, 0.16, 0.3], spike: gameRGB([20, 0, 0.2]), spikeHot: [1, 0.66, 0.6], arc: [2, 0.12, 0.25], drone: [1, 0.08, 0.05],
      bang: [1, 0.1, 0.24], tri: gameRGB([100, 5.5, 18]), tri2: gameRGB([100, 0, 10]), flash: gameRGB([100, 5.5, 18]), smoke: [1, 0.2, 0.26], glassA: [1, 0.12, 0.5], glassB: [1, 0.3, 0.26], wave: [0.95, 0.08, 0.22], ball: [1.6, 0.1, 0.2], ray: [3, 0.5, 0.5] },
  };
  const KJ_YELLOW = [1, 0.86, 0.06], KJ_ORANGE = [1, 0.34, 0.05], KJ_PINK = [1, 0.42, 0.68], KJ_TEAL = [0.4, 5, 4.4], KJ_BOLT = [9, 0.6, 6];

  // The materials.
  /** Her devices: the game's colours under the board's light, a thin edge in the team's, and the cells they appear and go by (`gone`, 0 whole). */
  function killjoyToolMaterial(df, mrae, cells, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const edge = userData('edge', 'vec3'), skin = userData('skin', 'vec3'), gone = userData('gone', 'float'), lamp = userData('lamp', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), rank = texture(cells, st.mul(3)).level(0).r.mul(0.9).add(0.05);
      Discard(rank.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.72).add(n.z.mul(0.18).add(0.32)), look = texture(df, st).rgb;
      const c = fx.untone(min(look.mul(light.mul(1.25).add(0.25)).mul(texture(mrae, st).b.mul(0.65).add(0.35)), vec3(0.95)));
      const burn = smoothstep(gone, gone.add(0.2), rank).oneMinus().mul(step(0.01, gone));
      return vec4(mix(c.mul(lamp), fx.untoneHeld(skin), burn).add(edge.mul(pow(facingK().oneMinus(), 2.5))), 1);
    })();
    return m;
  }
  /** mi_holo_04: a hidden device as glass, brighter at its edge, small triangles running over it. */
  function killjoyGlassMaterial(marks) {
    const m = fx.overlay();
    const a = userData('glassA', 'vec3'), b = userData('glassB', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const rim = pow(facingK().oneMinus(), 1.4), p = positionLocal.mul(0.04), run = vec2(clock.mul(0.025), clock.mul(-0.05));
      const tri = max(texture(marks, p.xz.add(run)).r, texture(marks, p.yz.add(run)).r), band = sin(positionLocal.z.mul(0.45).sub(clock.mul(2.4))).mul(0.5).add(0.5);
      return vec4(fx.untoneHeld(mix(mix(b, a, rim), vec3(1), tri.mul(0.5))), clamp(rim.mul(0.75).add(tri.mul(0.5)).add(band.mul(0.08)).add(0.1), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** A hard-edged picture in one colour: triangles, puffs, claws, flashes, glitch squares (`cell`: one of a sheet's). */
  function killjoyHardMaterial(map, channel = 'r') {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4');
    m.colorNode = Fn(() => {
      const k = texture(map, cell.xy.add(vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.004, 0.996).mul(cell.zw)))[channel];
      return vec4(fx.untoneHeld(tint.mul(k.mul(0.35).add(0.65))), smoothstep(0.08, 0.4, k).mul(alpha));
    })();
    return m;
  }
  /** The comic signs: their inside in one colour, their outline in another. */
  function killjoySignMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const s = texture(map, vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.004, 0.996));
      return vec4(fx.untoneHeld(mix(tint, line, smoothstep(0.3, 0.6, s.g))), smoothstep(0.15, 0.4, max(s.r, s.g)).mul(alpha));
    })();
    return m;
  }
  /** An arc of a ring in its square: from `turn` over `span` of the way round, thin, its tail fading. */
  function killjoyArcMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), turn = userData('turn', 'float'), span = userData('span', 'float'), thick = userData('thick', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), a = fract(atan(p.y, p.x).div(2 * Math.PI).sub(turn));
      Discard(d.greaterThanEqual(1).or(a.greaterThan(span)));
      const line = smoothstep(0, 1, abs(d.sub(thick.oneMinus())).div(thick).oneMinus().clamp(0, 1)), along = a.div(span);
      return vec4(fx.untoneHeld(mix(tint, vec3(1), line.mul(0.35))), line.mul(smoothstep(0, 0.75, along)).mul(smoothstep(0.94, 1, along).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The swarm's floor (mi_ellipseDecal_*): hexagons 5 to its width, a bright ring running out over them, a hard edge; shown out to `front`. */
  function killjoyFloorMaterial(hexes) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), second = userData('second', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), front = userData('front', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length();
      Discard(d.greaterThan(min(front, 1)));
      const h = texture(hexes, p.mul(2.5).add(0.5)), tile = h.r.mul(0.5).add(h.g.mul(0.5)), run = fract(d.mul(0.8).sub(clock.mul(0.9))), ring = pow(run, 5);
      const lead = smoothstep(front.sub(0.16), front, d).mul(step(front, 1.02)), rim = smoothstep(0.935, 0.95, d);
      const k = tile.mul(0.4).add(ring.mul(0.3)).add(lead.mul(0.6)).add(rim.mul(0.75)).add(0.2);
      return vec4(fx.untoneHeld(mix(mix(tint, second, h.g.mul(0.65)), vec3(1), max(lead, ring.mul(tile)).mul(0.45))), clamp(k, 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Her domes (mi_dome_02 … _04): rows of triangles 30 by 20, see-through in the middle (`centre`), stronger to the edge; `fill`: the whole face. */
  function killjoyDomeMaterial(tiles) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), centre = userData('centre', 'float'), fill = userData('fill', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), h = texture(tiles, st.mul(vec2(30, 20))), rim = pow(facingK().oneMinus(), 3), sweep = pow(fract(st.y.mul(1.5).add(clock.mul(0.25))), 8);
      const k = h.r.mul(0.35).add(h.g.mul(0.4)).add(h.b.mul(0.5)).add(sweep.mul(0.6)), see = centre.add(rim.mul(0.85));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), clamp(sweep.mul(0.3).add(fill.mul(0.25)), 0, 1))), clamp(max(k.mul(see), fill.mul(k.mul(0.5).add(0.5))), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The lightning on the game's own cages (Lightning_3, 3 by 3 pictures, one after the other). */
  function killjoyBoltMaterial(bolts) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), n = floor(clock.mul(14)), cell = vec2(n.mod(3), floor(n.div(3)).mod(3)), k = texture(bolts, vec2(fract(st.x.mul(0.67)), st.y.sub(0.5).mul(0.42).add(0.5)).mul(0.98).add(0.01).add(cell).div(3)).r;
      return vec4(fx.untoneHeld(mix(tint, vec3(1), smoothstep(0.7, 1, k).mul(0.8))), smoothstep(0.015, 0.1, k).mul(alpha));
    })();
    return m;
  }
  /** The swarm's drones: small darts in one mesh, dark bodies with the team's glow at the nose. */
  function killjoyDroneMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), nose = attribute('aNose', 'float');
    m.colorNode = Fn(() => vec4(fx.untoneHeld(mix(tint.mul(0.45).add(vec3(0.1, 0, 0.16)), mix(tint, vec3(1), nose.mul(0.55)), nose)), alpha))();
    return m;
  }
  /** The cracked glass before who takes double damage (Fragile_C, GroundCracks). */
  function killjoyCrackMaterial(cracks) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, q = vec2(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5)), k = texture(cracks, q).r.oneMinus();
      const out = max(abs(p.x).mul(0.95).add(abs(p.y).mul(0.32)), abs(p.y)), edge = smoothstep(0.82, 0.93, out);
      Discard(out.greaterThan(0.97));
      return vec4(fx.untoneHeld(mix(mix(vec3(0.42, 0.6, 0.66), vec3(1, 0.85, 0.85), smoothstep(0.3, 0.8, k)), vec3(1, 0.2, 0.2), edge)), max(max(smoothstep(0.3, 0.8, k).mul(0.9), edge.mul(0.9)), 0.2).mul(alpha));
    })();
    return m;
  }

  // The models' movements.
  /** A mesh of its own for a model that moves: its points and normals are set each frame (kjPose), by the bone each follows. */
  function kjRigged({ geometry, bone, rig, moves }) {
    const g = fx.keep(new THREE.BufferGeometry()), at = new Int16Array(256).fill(-1);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.array), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(geometry.attributes.normal.array), 3));
    g.setAttribute('uv', geometry.attributes.uv); g.setIndex(geometry.index); for (const s of geometry.groups) g.addGroup(s.start, s.count, s.materialIndex);
    rig.used.forEach((b, i) => { at[b] = i; });
    return { geometry: g, rigged: { rig, moves, bone, slot: at, ref: geometry.attributes.position.array, nor: geometry.attributes.normal.array, now: new Float32Array(rig.used.length * 12), key: '' } };
  }
  /** The bones at `s` seconds of a clip, mixed into `out` by `k`. */
  function kjBones({ rig, moves }, clip, s, loop, out, k) {
    const c = rig.clips[clip], n = rig.used.length * 12, f = (loop ? ((s % c.seconds) + c.seconds) % c.seconds : clampJ(s, 0, c.seconds)) / c.seconds * (c.frames - 1), i = Math.floor(f), j = Math.min(i + 1, c.frames - 1), a = c.first + i * n, b = c.first + j * n;
    for (let q = 0; q < n; q++) { const v = lerp(moves[a + q], moves[b + q], f - i); out[q] = k >= 1 ? v : lerp(out[q], v, k); }
  }
  /** Pose it: `[clip, seconds, loop]`, coming from `from` by `k` (0 … 1), and `bend`: { bones, at (the pivot's bone and place), by (degrees up) }. */
  function kjPose(mesh, [clip, s, loop], from = null, k = 1, bend = null) {
    const r = mesh.userData.rigged, key = `${clip} ${s.toFixed(3)} ${from && k < 1 ? from[0] + from[1].toFixed(3) + k.toFixed(3) : ''} ${bend ? bend.by.toFixed(2) : ''}`;
    if (r.key === key) return;
    r.key = key;
    if (from && k < 1) { kjBones(r, from[0], from[1], from[2], r.now, 1); kjBones(r, clip, s, loop, r.now, k); } else kjBones(r, clip, s, loop, r.now, 1);
    if (bend && Math.abs(bend.by) > 0.01) {
      const p = kjBoneAt(mesh, ...bend.at), a = bend.by * DEG, c = Math.cos(a), n = Math.sin(a), M = r.now;
      for (const name of bend.bones) {
        const i = r.slot[r.rig.bones.indexOf(name)] * 12; if (i < 0) continue;
        for (const col of [0, 1, 2]) { const x = M[i + col], z = M[i + 6 + col]; M[i + col] = x * c - z * n; M[i + 6 + col] = x * n + z * c; }
        const x = M[i + 9] - p[0], z = M[i + 11] - p[2]; M[i + 9] = p[0] + x * c - z * n; M[i + 11] = p[2] + x * n + z * c;
      }
    }
    const pos = mesh.geometry.attributes.position, nor = mesh.geometry.attributes.normal, P = pos.array, N = nor.array, M = r.now;
    for (let v = 0, o = 0; v < r.bone.length; v++, o += 3) {
      const i = r.slot[r.bone[v]] * 12, x = r.ref[o], y = r.ref[o + 1], z = r.ref[o + 2], nx = r.nor[o], ny = r.nor[o + 1], nz = r.nor[o + 2];
      P[o] = M[i] * x + M[i + 1] * y + M[i + 2] * z + M[i + 9]; P[o + 1] = M[i + 3] * x + M[i + 4] * y + M[i + 5] * z + M[i + 10]; P[o + 2] = M[i + 6] * x + M[i + 7] * y + M[i + 8] * z + M[i + 11];
      N[o] = M[i] * nx + M[i + 1] * ny + M[i + 2] * nz; N[o + 1] = M[i + 3] * nx + M[i + 4] * ny + M[i + 5] * nz; N[o + 2] = M[i + 6] * nx + M[i + 7] * ny + M[i + 8] * nz;
    }
    pos.needsUpdate = true; nor.needsUpdate = true;
  }
  /** Where a place on a bone is now (the mesh's own centimetres). */
  function kjBoneAt(mesh, bone, [x, y, z]) {
    const { now: M, slot, rig } = mesh.userData.rigged, i = slot[rig.bones.indexOf(bone)] * 12;
    return [M[i] * x + M[i + 1] * y + M[i + 2] * z + M[i + 9], M[i + 3] * x + M[i + 4] * y + M[i + 5] * z + M[i + 10], M[i + 6] * x + M[i + 7] * y + M[i + 8] * z + M[i + 11]];
  }
  /** The drones' mesh: six points and eight faces each. */
  function kjDroneGeometry(count) {
    const g = fx.keep(new THREE.BufferGeometry()), idx = [], nose = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) { const o = i * 6; nose[o] = 1; for (const [a, b] of [[2, 3], [3, 4], [4, 5], [5, 2]]) idx.push(o, o + a, o + b, o + 1, o + b, o + a); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 18), 3)); g.setAttribute('aNose', new THREE.BufferAttribute(nose, 1)); g.setIndex(idx);
    return g;
  }

  // The pieces they share.
  /** Triangles thrown from `at`: `[filled, outlined]`, slowing, `size` metres. */
  function kjTris(at, ms, seed, [filled, lined], look, v = 5.5, life = 900, size = 0.14, delay = 0) {
    for (let i = 0; i < filled + lined; i++) {
      const own = life * lerp(0.35, 1, rnd(seed, i + 300)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 320, -0.2), p = add3(at, mul3(d, v * (1 - Math.exp(-5 * s)) / 5 + 0.1)), w = size * lerp(0.7, 1.2, rnd(seed, i + 340)) * fx.grown(size, 6, p, 5) * (1 - l * 0.5);
      pxGlow(i < filled ? 'kjTri' : 'kjTriLine', pxFacing(p, w, w, rnd(seed, i + 360) * 6.28, 0.1), i < filled ? look.tri : look.tri2, 1 - l * l);
    }
  }
  /** Four crossing half rings of `r` metres round `at`, turning (the reclaim's, the switch-off's). */
  function kjArcs(at, r, ms, tint, alpha, count = 4, speed = 2, thick = 0.07) {
    if (!(alpha > 0.004)) return;
    for (let i = 0; i < count; i++) {
      const tilt = i / count * Math.PI, x = [Math.cos(tilt), Math.sin(tilt), 0], z = normJ([-Math.sin(tilt) * 0.7, Math.cos(tilt) * 0.7, 0.7]);
      fdPut('kjArc', [x, crossJ(z, x), z], r, at, { tint, alpha, turn: ms / 1000 * speed + i * 0.29, span: 0.5, thick });
    }
  }
  /** A pool's mesh on a placed square, its values set. */
  function kjPut(key, placed, values) {
    const u = fx.place(fx.take(key), placed).userData;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) u[k].set(...v); else u[k] = v; }
  }
  const kjSign = (key, at, w, h, tint, line, alpha, lift = 0.4) => { if (alpha > 0.004) { const g = fx.grown(h, 26, at, 3); kjPut(key, pxFacing(at, w * g, h * g, 0, lift), { tint, line, alpha }); } };
  /** Placed: two curls of smoke turning up round it, the cone of teal smoke, the flare (ps_*_materialize). */
  function kjAppear(at, ms, seed, look, size) {
    const l = lifeOf(ms, 0, 1000); if (l < 0) return;
    for (let i = 0; i < 6 && l < 0.62; i++) {
      const a = i / 6 * 6.28 + (1 - Math.exp(-l * 4)) * 5, p = add3(at, [Math.cos(a) * size, Math.sin(a) * size, 0.15 + (i % 3) * 0.32 * size + l * 0.2]), w = size * lerp(0.9, 1.5, l);
      pxGlow('kjPuff', pxFacing(p, w, w, a, 0), lerp3([1, 0.24, 0.4], look.smoke, clampJ(l * 5, 0, 1)), 0.75 * (1 - l / 0.62), {}, [4, 4, Math.min(14, Math.floor(l / 0.62 * 15))]);
    }
    if (l < 0.5) pxGlow('pxSoft', pxStanding(add3(at, [0, 0, -0.1]), size * 2, size * 3.4), look.main.map(v => v * 1.6), 0.8 * (1 - l * 2));
  }
  /** Called back (ps_reclaim_01): half rings, the flash, the flat streak; the triangle for her side. */
  function kjReclaim(at, ms, look, own, size = 1) {
    if (ms < 0 || ms >= 1000) return;
    const l = ms / 1000; kjArcs(at, 0.5 * size, ms, [0.15, 0.95, 0.88], l < 0.1 ? l * 10 : 1 - l, 4, 5 * (1 - l * 0.7), 0.11);
    if (l < 0.35) { pxGlow('pxSoft', pxFacing(at, 1.3 * size, 1.3 * size, 0, 0.3), [1, 6, 4], 1 - l / 0.35); pxGlow('pxSoft', pxFacing(at, 2.4 * size, 0.12, 0, 0.3), KJ_TEAL, 1 - l / 0.35); }
    const m = lifeOf(ms, 300, 350); if (own && m >= 0) pxGlow('kjTriLine', pxFacing(at, 0.9 * size, 0.9 * size, 0, 0.4), [0.1, 0.95, 0.5], 1 - m);
  }
  /** Switched off (ps_alarmBot_deactivating, then its loop): the four curved arms, triangles, a teal arc turning round it. */
  function kjOff(at, ms, seed, look) {
    if (ms < 0) return;
    const l = lifeOf(ms, 60, 1050);
    if (l >= 0) { pxGlow('kjSymbol', pxFacing(at, lerp(0.6, 1.1, l), lerp(0.6, 1.1, l), 1.25 * l, 0.5), [14, 6, 0.6], 1.2 * (1 - l * l)); pxGlow('pxSoft', pxFacing(at, 1.4, 1.4, 0, 0.3), [2.4, 0.1, 1.9], 0.6 * (1 - l)); kjTris(at, ms - 60, seed, [5, 3], look); }
    if (ms > 700) {
      const a = (ms - 700) % 1000 / 1000; kjArcs(at, 0.5, ms, [0.12, 0.85, 0.8], Math.min(1, (ms - 700) / 300) * 0.8, 1, -0.8, 0.09);
      pxGlow('kjSymbol', pxFacing(add3(at, [0, 0, 0.35]), 0.34, 0.34, a * 1.6, 0.5), [10, 4.6, 0.6], Math.sin(a * Math.PI));
    }
  }
  /** Coming back: rings that grow, three a second, for the two seconds it takes; then the "!?" and what draws in. */
  function kjWaking(at, t, o, seed, look, foe) {
    if (o.waking != null && t >= o.waking && (o.on == null || t < o.on)) for (let i = 0; i < 3; i++) {
      const l = ((t - o.waking) / 1000 + i / 3) % 1; if (t - o.waking < i * 333) continue;
      kjPut('kjArc', pxFacing(at, lerp(0.14, 1.9, l), lerp(0.14, 1.9, l), 0, 0.4), { tint: foe ? [1, 0.26, 0.26] : [0.12, 0.92, 0.95], alpha: l < 0.6 ? 1 - l / 0.6 : 0, turn: 0.08, span: 0.34, thick: 0.1 });
    }
    const l = o.on != null ? lifeOf(t, o.on, 700) : -1; if (l < 0) return;
    kjArcs(at, 1.3 * (1 - l), t - o.on, [0.12, 0.85, 0.8], 1 - l, 2, 1); if (l < 0.5) kjSign('kjWhat', add3(at, [0, 0, 1]), 0.6, 0.8, look.bang, [1, 1, 1], 1 - l * 2);
  }
  const kjOffAt = (g, t) => (g.off || []).find(o => t >= o.off && (o.on == null || t < o.on));

  // Nanoswarm.
  /** The throw with its pale ribbon; it lands, folds out and hides; set off, its capsule springs up, the spikes, the floor's hexagons, five
   *  seconds of drones and lightning, the collapse. One never set off lies there, faintly seen. */
  function drawNanoswarm3d(g) {
    const t = now.t, look = KJ_SIDE[g.side], seed = seedOf(`killjoy:${g.effect}`), W = KILLJOY.swarm;
    if (t < g.launch) return;
    const ms = t - g.launch, on = g.pulled != null && t >= g.pulled, z = g.swarm != null ? t - g.swarm : -1;
    if (g.track?.length > 1) kyTrail(g.track, t, g.launch, g.landed, 700, 0.12, 0.5, { tint: [0.62, 0.72, 0.84], core: [0.92, 0.96, 1] });
    if (t < g.landed) {
      const p = pathAt(g.track, t), d = sub3(pathAt(g.track, t + 30), p), f = frameAlong(Math.hypot(...d) < 1e-4 ? [1, 0, 0] : d), a = -ms / 1000 * 9, grow = fx.grown(0.2, 10, p, 5);
      const x = add3(mul3(f[0], Math.cos(a)), mul3(f[2], Math.sin(a))), up = add3(mul3(f[0], -Math.sin(a)), mul3(f[2], Math.cos(a))), m = fdPut('kjNano', [x, f[1], up], 0.01 * grow, add3(p, mul3(up, -0.05 * grow)), { edge: look.edge, skin: look.skin, gone: 0, lamp: 1 });
      kjPose(m, ['idle', 0, false]); pxGlow('pxSoft', pxFacing(p, 0.9 * grow, 0.9 * grow, 0, -0.1), [3, 0.1, 1.2], 0.35);
      for (let i = 0; i < 7; i++) { const l = ((ms + i * 71) % 500) / 500, at = pathAt(g.track, t - l * 420); if (t - l * 420 > g.launch) pxGlow('kjTriLine', pxFacing(add3(at, mul3(kyDir(seed, i + Math.floor((ms + i * 71) / 500) * 9), 0.12 + l * 0.3)), 0.13 * grow, 0.13 * grow, i, 0.1), look.tri, 1 - l); }
      return;
    }
    const at = g.at, over = g.destroyed ? t - g.close : -1, hid = clampJ((t - g.hides) / W.hidden, 0, 1), back = on ? clampJ((t - g.pulled) / 160, 0, 1) : 0, off = kjOffAt(g, t);
    if (t < g.close) {
      const size = fx.grown(0.3, 11, at, 3.5) * 0.01, gone = off ? 0.3 : hid * (1 - back), scale = size * (gone > 0 && gone < 1 && !off ? lerp(1, 1.25, gone) : 1), low = add3(at, [0, 0, 0.07 * size * 100]);
      const clip = on ? ['pop', (t - g.pulled) / 1000, false] : t < g.landed + 500 ? ['pop', (t - g.landed) / 1000 * 0.3, false] : ['idle', 0, false];
      if (gone < 0.98) kjPose(fdPut('kjNano', FLAT, scale, low, { edge: look.edge, skin: look.skin, gone: gone * 0.97, lamp: off ? 0.6 : 1 }), clip);
      if (gone > 0.4 && !off) { fdShadow(at, 0.34 * size * 100, [0.05, 0.03, 0.16], 0.35 * gone); kjPose(fdPut('kjNanoGlass', FLAT, size, low, { glassA: look.glassA, glassB: look.glassB, alpha: 0.75 * gone, clock: t / 1000 }), clip); }
      if (!on && !off && t > g.landed + 200) { const beat = 0.5 + 0.5 * Math.sin(t / 420); stage.mark({ at, r: 0.42, tint: look.floor2, alpha: 0.4 + 0.25 * beat, width: 0.06, high: 0.6 }); }
      if (on && t < g.pulled + 260) kjTris(add3(at, [0, 0, 0.3]), t - g.pulled, seed + 5, [5, 5], look, 4, 500);
      if (off) kjOff(add3(at, [0, 0, 0.4]), t - off.off, seed, look);
    }
    if (over >= 0 && over < 1000) { fdPut('kyDome', FLAT, 0.45 * omKeys([[0, 0.6], [150, 1], [500, 0]], over) * 0.01, at, { tint: KJ_ORANGE, hot: KJ_YELLOW, alpha: 1 - over / 500, clock: 3, spiky: 1 }); kjTris(add3(at, [0, 0, 0.5]), over, seed, [5, 3], look, 4, 800, 0.14, 100); dlSparks(add3(at, [0, 0, 0.3]), over - 200, seed, 8, [10, 5, 1], 4, 400); }
    if (z < 0) return;
    // The zone.
    const end = t - g.swarmEnd, floor = add3(at, [0, 0, W.up]), s = z / 1000;
    if (end < 0) {
      const front = z < 420 ? easeOut3(z / 420) * 1.05 : 1.05, breath = 0.86 + 0.14 * Math.sin(s * 6.28 / 0.7);
      fdPut('kjFloor', FLAT, W.r, floor, { tint: look.floor, second: look.floor2, alpha: 0.78 * breath, clock: s, front });
      stage.mark({ at, r: W.r * Math.min(1, front), tint: look.floor2, alpha: 0.95, width: 0.14, fill: 0.16, high: 0.5 });
      if (z < 300) pxGlow('pxSoft', pxFlat(at, 10, 0, 0.1), look.floor.map(v => v * 3), 0.9 * (1 - z / 300));
      const dome = lifeOf(z, 100, 500); if (dome >= 0) fdPut('kyDome', FLAT, 4.4 * easeOut3(clampJ(dome / 0.3, 0, 1)) * 0.01, at, { tint: look.spike, hot: look.spikeHot, alpha: 0.95 * (1 - dome * dome), clock: 1 + Math.floor(z / 90), spiky: clampJ(1 - dome, 0, 1) });
      if (z < 130) kjSign('kjWhat', add3(at, [0, 0, 0.8 + z / 400]), 0.6, 1, look.bang, [1, 1, 1], 1);
      dlSparks(add3(at, [0, 0, 0.3]), z - 150, seed, 14, [10, 6, 0.6], 11, 700);
      const dark = lifeOf(z, 250, 900); if (dark >= 0) fdShadow(at, 3.5 * easeOut3(dark), [0, 0, 0.02], 0.7 * (1 - dark));
      for (let i = 0; i < 4; i++) { const l = ((s - 0.25) / 1 + i / 4) % 1; if (z > 250 + i * 250) fdPut('kjArc', FLAT, lerp(2.9, 4.3, rnd(seed, i + Math.floor((s - 0.25) + i / 4) * 5)), add3(at, [0, 0, 0.12 + i * 0.06]), { tint: look.arc.map(v => Math.min(v, 1)), alpha: Math.sin(l * Math.PI), turn: s + i * 0.31, span: 0.42, thick: 0.05 }); }
      const w = z - W.starts;
      if (w > 0) {
        const come = clampJ((w - 250) / 300, 0, 1);
        fdPut('kjCage', turnAbout(FLAT, s * 0.7 * 6.2832), [0.0108 * come + 1e-5, 0.0108 * come + 1e-5, 0.013], add3(at, [0, 0, 0.55 + 0.35 * come]), { tint: [0.78, 0.2, 1], alpha: come, clock: s });
        kjSwarm(fx.place(fx.take('kjDrones'), axes([1, 0, 0], [0, 1, 0], [0, 0, 1], at)), w, seed, g.side === 'enemy', look, 1);
        const core = add3(at, [0, 0, 0.4]), beat = 1 + 0.12 * Math.sin(w / 60); pxGlow('pxSoft', pxFacing(core, 1.5 * beat, 1.5 * beat, 0, 0.4), [2.6, 0.2, 7], 0.95 * come); pxGlow('pxSoft', pxFacing(core, 0.45, 0.45, 0, 0.5), [8, 5, 12], come);
        const f = w % 150 / 100; if (f < 1) pxGlow('kjTriLine', pxFacing(add3(core, [0, 0, 0.1]), 0.8 * (1 - f), 0.8 * (1 - f), 0, 0.6), [0.55, 1, 0.92], 1);
      }
    } else if (end < 1000) {
      const l = end / 1000; if (end < 250) { fdPut('kyDome', FLAT, omKeys([[0, 4], [80, 4.8], [250, 0.05]], end) * 0.01, at, { tint: look.spike, hot: look.spikeHot, alpha: 0.9, clock: 9 + Math.floor(end / 70), spiky: 1 }); kjSwarm(fx.place(fx.take('kjDrones'), axes([1 - end / 250, 0, 0], [0, 1 - end / 250, 0], [0, 0, 1], at)), g.swarmEnd - g.swarm - W.starts, seed, false, look, 1 - end / 250); }
      fdPut('kjFloor', FLAT, W.r, floor, { tint: look.floor, second: look.floor2, alpha: 0.7 * Math.max(0, 1 - l * 2.4), clock: s, front: Math.max(0.05, 1 - l * 2.2) });
      kjArcs(add3(at, [0, 0, 0.35]), lerp(1.5, 4, l), end, look.arc.map(v => Math.min(v, 1)), 0.7 * (1 - l), 3, 1.2, 0.05);
      const m = lifeOf(end, 150, 350); if (m >= 0) pxGlow('kjTri', pxFacing(add3(at, [0, 0, lerp(1.5, 0.5, m)]), 0.9, 0.8, 0, 0.5), lerp3(KJ_YELLOW, KJ_ORANGE, m), 1 - m * m); dlSparks(add3(at, [0, 0, 0.3]), end - 250, seed + 2, 8, look.ray, 5, 500);
    }
  }
  /** Sixty drones round the middle, each its own one to three seconds: 1.25 turns a second, growing in and shrinking out. */
  function kjSwarm(mesh, ms, seed, foe, look, alpha) {
    const pos = mesh.geometry.attributes.position, P = pos.array, n = P.length / 18, px = fx.grown(0.18, 5, [mesh.matrix.elements[12], mesh.matrix.elements[13], mesh.matrix.elements[14]], 3.5), wide = foe ? 3.4 : 2.9;
    for (let i = 0; i < n; i++) {
      const life = lerp(1000, 3000, rnd(seed, i)), at = ms + rnd(seed, i + 100) * life, turn = Math.floor(at / life), l = at / life - turn, k = i * 7 + turn * 131, s = ms / 1000;
      const r = wide * Math.sqrt(rnd(seed, k + 200)) + 0.35 * Math.sin(s * 5 + i), a = rnd(seed, k + 400) * 6.28 + s * 7.85, h = 0.25 + 2 * rnd(seed, k + 600) + 0.25 * Math.sin(s * 7 + i * 2), size = lerp(0.1, 0.25, rnd(seed, i + 800)) * px * Math.min(1, l * 6, (1 - l) * 5) * Math.min(1, ms / 200 - i / n * 0.6 > 0 ? 1 : 0);
      const c = Math.cos(a), d = Math.sin(a), x = r * c, y = r * d, f = [-d, c, 0.25 * Math.cos(s * 9 + i)], o = i * 18;
      P.set([x + f[0] * size, y + f[1] * size, h + f[2] * size, x - f[0] * size * 0.7, y - f[1] * size * 0.7, h, x + c * size * 0.55, y + d * size * 0.55, h, x, y, h + size * 0.35, x - c * size * 0.55, y - d * size * 0.55, h, x, y, h - size * 0.35], o);
    }
    pos.needsUpdate = true; mesh.userData.tint.set(...look.drone); mesh.userData.alpha = alpha;
  }

  // Turret.
  /** What the turret does and since when, once: [[time, clip, how long it takes to come to it]], from its alarms, shots and switches. */
  function kjGunActs(g) {
    if (g.acts) return g.acts;
    const acts = [[g.open, 'deploy', 0]], after = t => g.shots.reduce((m, s) => (s.t <= t + 30 && s.t > t - 400 ? Math.max(m, s.t + 220) : m), t);
    for (const [from] of g.sweeps) {
      const alarm = g.alarms.some(a => a[1] <= from + 200 && a[1] > from - 2500), start = after(from);
      if (alarm) acts.push([start, 'idle', 120], [start + 1667, 'search', 200]); else acts.push([from, 'search', 250]);
    }
    for (const [from] of g.alarms) acts.push([from, 'alert', 90]);
    for (const s of g.shots) acts.push([s.t, 'fire', 30]);
    for (const o of g.off) { acts.push([o.off, 'limp', 700]); if (o.on != null) acts.push([o.on, 'wake', 80]); }
    if (g.recall != null) acts.push([g.recall, 'recall', 120]);
    return (g.acts = acts.sort((a, b) => a[0] - b[0]));
  }
  const kjClip = ([from, clip], t) => (clip === 'limp' ? ['wake', 0, false] : clip === 'search' ? ['search', (t - from) / 1000, true] : clip === 'fire' ? ['fire', (t - from) / 1000 + 0.034, false] : [clip, (t - from) / 1000, false]);
  /** Where it looks: [yaw, pitch], held between rows far apart. */
  function kjAim(g, t) {
    const a = g.aim; if (!a.length) return [g.yaw, 0];
    let i = 0; while (i < a.length - 1 && a[i + 1][0] <= t) i++;
    const p = a[i], q = a[i + 1]; if (!q || q[0] - p[0] > 250) return [p[1], p[2]];
    const k = clampJ((t - p[0]) / (q[0] - p[0]), 0, 1), d = ((q[1] - p[1] + 540) % 360) - 180; return [p[1] + d * k, lerp(p[2], q[2], k)];
  }
  const KJ_GUN = { bones: ['Pitch', 'Slide', 'Muzzle'], at: ['Pitch', [0, 0, 56.3]] };
  /** It drops and unfolds, sweeps, hops round at an alarm with its "!", fires three times; limp while switched off; called back or shot to pieces. */
  function drawTurret3d(g) {
    const t = now.t, look = KJ_SIDE[g.side], foe = look === KJ_SIDE.enemy, seed = seedOf(`killjoy:${g.effect}`), G = KILLJOY.gun, floor = add3(g.at, [0, 0, -G.track]), mid = add3(floor, [0, 0, 0.65]);
    if (t < g.open) return;
    const over = t - g.close, gone = over >= 0;
    if (!gone) {
      const acts = kjGunActs(g); let i = acts.length - 1; while (i > 0 && acts[i][0] > t) i--;
      const now = acts[i], from = i ? kjClip(acts[i - 1], now[0]) : null, k = now[2] ? clampJ((t - now[0]) / now[2], 0, 1) : 1, off = kjOffAt(g, t), fall = now[1] === 'limp' ? easeOut3(k) : k;
      const [yaw, pitch] = kjAim(g, t), frame = unrealAxes([0, yaw, 0]), grow = fx.grown(1.2, 24, mid, 2.6), size = 0.01 * G.scale * grow, called = g.recall != null ? t - g.recall : -1, e = t - g.open;
      fdShadow(floor, 0.6 * grow, [0.03, 0.03, 0.06], 0.35);
      const m = fdPut('kjGun', frame, size, floor, { edge: look.edge, skin: look.skin, gone: e < 450 ? 0.85 * (1 - e / 450) : called > 650 ? clampJ((called - 650) / 520, 0, 0.97) : 0, lamp: off ? 0.62 : 1 });
      kjPose(m, kjClip(now, t), from, fall, off || now[1] === 'search' || now[1] === 'deploy' ? null : { ...KJ_GUN, by: pitch });
      kjAppear(floor, e, seed, look, 0.75);
      // The cone it watches, for her side: two thin edges and a pulse.
      if (!foe && !off && called < 0 && e > 2000) for (const side of [-1, 1]) { const a = (yaw + side * 50) * DEG, d = [Math.sin(a), Math.cos(a), 0]; kyStrip('pxSoft', add3(floor, add3(mul3(d, 0.4), [0, 0, 0.06])), d, 2.4, 0.09 * grow, look.main.map(v => v * 1.8), 0.8, true); }
      const muzzle = kjBoneAt(m, 'Muzzle', [38.2, 0, 73.9]), tip = add3(floor, add3(add3(mul3(frame[0], muzzle[0] * size), mul3(frame[1], muzzle[1] * size)), mul3(frame[2], muzzle[2] * size)));
      const alarm = g.alarms.find(a => t >= a[0] && t < Math.min(a[1], a[0] + 900));
      if (alarm) { const l = (t - alarm[0]) / 750, pulse = (l * 3) % 1, b = add3(floor, [0, 0, 2.1 * grow]); kjSign('kjBang', b, 0.42 * lerp(0.8, 1.15, Math.min(1, pulse * 4)), 0.84 * lerp(0.8, 1.15, Math.min(1, pulse * 4)), look.bang, [1, 1, 1], 1); kjTris(add3(b, [0, 0, -0.3]), (t - alarm[0]) % 500, seed + Math.floor((t - alarm[0]) / 500), [2, 3], look, 2.4, 480, 0.13); }
      for (const s of g.shots) {
        const f = lifeOf(t, s.t, 260); if (f < 0) continue;
        const open = Math.min(11, Math.floor(f * 24)), a = Math.max(0, 1 - f * 1.3); kyStrip('kjFlash', tip, s.way, 1.7 * grow, 0.5 * grow, look.flash, a, true, [4, 4, open]);
        pxGlow('kjFlash', pxFacing(tip, 0.75 * grow, 0.75 * grow, s.t % 6, 0.3), lerp3(look.flash, [1, 1, 1], 0.4), a, {}, [4, 4, open]); pxGlow('pxSoft', pxFacing(tip, 1.3 * grow, 1.3 * grow, 0, 0.2), look.flash.map(v => v * 5), 0.7 * a);
      }
      if (off) { kjOff(add3(floor, [0, 0, 0.9]), t - off.off, seed, look); }
      for (const o of g.off) kjWaking(add3(floor, [0, 0, 0.9]), t, o, seed, look, foe);
      if (g.hurt.some(h => t >= h && t < h + 140)) pxGlow('pxSoft', pxFacing(mid, 1, 1, 0, 0.5), [4, 2.6, 2], 0.35);
      if (called >= 0) kjReclaim(mid, called - 150, look, !foe, 1.5);
    }
    for (const [i, s] of g.shots.entries()) kjTracer(s, t, i);
    if (gone && over < 1200 && g.end === 'recalled') kjReclaim(mid, over + 1050 > 1000 ? -1 : 0, look, !foe);
    if (gone && over < 1100 && g.end === 'destroyed') {
      if (over < 170) kjSign('kjWhat', add3(floor, [0, 0, 1.7]), 0.8, 0.9, look.bang, [1, 1, 1], 1);
      const m = lifeOf(over, 120, 380); if (m >= 0) pxGlow('kjTriSoft', pxFacing(add3(floor, [0, 0, 0.9]), lerp(0.7, 1.9, m), lerp(0.6, 1.65, m), 0, 0.6), lerp3(KJ_YELLOW, [1, 0.1, 0.25], m), 1 - m * m);
      if (over < 520) fdPut('kyDome', FLAT, omKeys([[0, 0.7], [200, 1.25], [520, 1]], over) * 0.01, add3(floor, [0, 0, 0.35]), { tint: KJ_ORANGE, hot: KJ_YELLOW, alpha: 1 - over / 520, clock: 2 + Math.floor(over / 80), spiky: 1 });
      const f = lifeOf(over, 60, 260); if (f >= 0) { pxGlow('pxSoft', pxFacing(mid, 2.2, 2.2, 0, 0.4), [1, 8, 7.4], 1 - f); pxGlow('pxSoft', pxFacing(mid, 4.4, 0.2, 0, 0.5), KJ_TEAL, 1 - f); }
      kjTris(mid, over, seed, [6, 4], look, 6, 1000, 0.16, 100); dlSparks(mid, over, seed, 22, [10, 4, 0.8], 7, 600);
      for (let i = 0; i < 5; i++) { const l = lifeOf(over, 80 + i * 40, 900), a = i * 1.26; if (l >= 0) pxGlow('kjPuff', pxFacing(add3(floor, [Math.cos(a) * 0.5 * l, Math.sin(a) * 0.5 * l, 0.4 + l * 1.1]), 0.9 + l, 0.9 + l, a, 0), lerp3(KJ_ORANGE, [0.42, 0.42, 0.46], clampJ(l * 3.5, 0, 1)), 0.75 * (1 - l), {}, [4, 4, Math.min(14, Math.floor(l * 15))]); }
    }
  }
  /** A bullet's line, from the muzzle to who it hit or the wall behind: pink, then white, thinning. */
  function kjTracer(s, t, i) {
    const l = lifeOf(t, s.t, KILLJOY.gun.reads); if (l < 0) return;
    const from = add3(s.at, mul3(s.way, 0.75)), to = add3(s.at, mul3(s.way, s.far)), mid = mul3(add3(from, to), 0.5), r = 0.03 * fx.grown(0.06, 2.6, mid, 5) * (1 - l);
    dlBar(from, to, r, lerp3(KJ_PINK, [1, 0.9, 0.95], clampJ(l * 2, 0, 1)), [1, 1, 1], [1, 0.75, 0.85][i % 3] * (1 - l * l));
    for (const h of s.hits.length ? s.hits : [to]) if (l < 0.35) { const a = 1 - l / 0.35, w = s.hits.length ? 0.7 : 0.45; pxGlow('kyFlare', pxFacing(h, w, w, i, 0.35), s.hits.length ? [7, 2.4, 3] : [4, 3, 2.6], 1.3 * a); dlSparks(h, t - s.t, seedOf(String(s.t)), s.hits.length ? 7 : 4, [8, 3, 2.4], 3.5, 260); }
  }

  // Alarmbot.
  /** It drops, looks round, turns to glass; sees someone, "!", gallops, leaps and bursts over their head; or is called back, shot, switched off. */
  function drawAlarmbot3d(g) {
    const t = now.t, look = KJ_SIDE[g.side], foe = look === KJ_SIDE.enemy, seed = seedOf(`killjoy:${g.effect}`), B = KILLJOY.bot;
    drawVulnerable(g.vulnerable, t);
    if (t < g.open) return;
    const running = g.seen != null && t >= g.seen && g.run?.length > 1, row = running ? g.run[Math.max(0, g.run.findLastIndex(r => r[0] <= t))] : null, spot = running ? pathAt(g.run, t) : g.at, floor = add3(spot, [0, 0, -B.track]), over = t - g.close, e = t - g.open;
    if (over < 0) {
      const frame = row && Math.hypot(row[4], row[5]) > 0.01 ? frameAlong(normJ([row[4], row[5], 0])) : unrealAxes([0, g.yaw, 0]), face = row && Math.hypot(row[4], row[5]) > 0.01 ? [frame[0], mul3(frame[1], -1), frame[2]] : frame;
      const grow = fx.grown(0.5, 15, spot, 3.2), size = 0.01 * grow, off = kjOffAt(g, t), hide = g.hides.find(h => t >= h[0] && t < h[1] + 300);
      const glass = hide ? (t < hide[1] ? clampJ((t - hide[0]) / 1000, 0, 1) : 1 - (t - hide[1]) / 300) : 0, go = running ? t - g.seen : -1;
      let act = ['deploy', e / 1000, false], from = null, k = 1;
      if (g.leap != null && t >= g.leap) { act = ['leap', (t - g.leap) / 1000, false]; from = ['run', 0.37, false]; k = clampJ((t - g.leap) / 90, 0, 1); }
      else if (go >= 240) { act = ['run', 0.37 * (0.62 + 0.38 * Math.sin((go - 240) / 1000 * 3 * 6.28)), false]; from = ['alert', 0.24, false]; k = clampJ((go - 240) / 100, 0, 1); }
      else if (go >= 0) { act = ['alert', go / 1000, false]; from = ['idle', 0, false]; k = clampJ(go / 60, 0, 1); }
      else if (off) { act = ['idle', 0, false]; from = ['idle', (off.off - g.open) / 1000, true]; k = clampJ((t - off.off) / 400, 0, 1); }
      else if (e > 300) { act = ['idle', (e - 300) / 1000, true]; from = ['deploy', 0.3, false]; k = clampJ((e - 300) / 250, 0, 1); }
      const bend = off ? { bones: ['Head', 'Pupil'], at: ['Head', [8, 0, 26]], by: -25 * k } : null, bounce = go >= 240 && (g.leap == null || t < g.leap) ? Math.abs(Math.sin(go / 1000 * 9.4)) * 0.07 : 0, base = add3(floor, [0, 0, bounce]);
      fdShadow(floor, 0.4 * grow, [0.04, 0.03, 0.1], 0.45);
      if (glass < 0.98) kjPose(fdPut('kjBot', face, size, base, { edge: look.edge, skin: look.skin, gone: Math.max(glass * 0.97, e < 350 ? 0.8 * (1 - e / 350) : 0), lamp: off ? 0.6 : 1 }), act, from, k, bend);
      if (glass > 0.05) kjPose(fdPut('kjBotGlass', face, size, base, { glassA: look.glassA, glassB: look.glassB, alpha: 0.95 * glass, clock: t / 1000 }), act, from, k, bend);
      kjAppear(floor, e, seed, look, 0.6);
      if (go >= 0 && go < 520) { const g0 = go < 90 ? KJ_YELLOW : lerp3([0.1, 1, 0.45], [0.5, 0.62, 0.3], clampJ((go - 300) / 220, 0, 1)), pop = lerp(0.6, 1.3, easeOut3(clampJ(go / 120, 0, 1))); kjSign('kjBang', add3(floor, [0, 0, (0.9 + 0.45 * Math.min(1, go / 200)) * Math.sqrt(grow) + 0.2]), 0.42 * pop, 0.84 * pop, g0, [1, 1, 0.8], go > 400 ? 1 - (go - 400) / 120 : 1); }
      if (off) kjOff(add3(floor, [0, 0, 0.45]), t - off.off, seed, look);
      for (const o of g.off) kjWaking(add3(floor, [0, 0, 0.45]), t, o, seed, look, foe);
      return;
    }
    if (over >= 1200) return;
    if (g.end === 'recalled') kjReclaim(add3(floor, [0, 0, 0.35]), over, look, !foe, 1.1);
    else if (g.end === 'destroyed') {
      const p = add3(floor, [0, 0, 0.3]); dlSparks(p, over, seed, 30, [10, 3.4, 0.9], 5, 420); if (over < 220) pxGlow('kyBurst', pxFacing(p, 1.9, 1.9, seed % 6, 0.4), [8, 4, 3], 1 - over / 220);
      for (let i = 0; i < 6; i++) { const l = lifeOf(over, i * 25, 700), a = i * 1.05; if (l >= 0) pxGlow('kjPuff', pxFacing(add3(p, [Math.cos(a) * 0.5 * l, Math.sin(a) * 0.5 * l, l * 0.6]), 0.8 + l * 0.6, 0.8 + l * 0.6, a, 0), lerp3(KJ_ORANGE, [0.42, 0.4, 0.42], clampJ(l * 3.5, 0, 1)), 0.8 * (1 - l), {}, [4, 4, Math.min(14, Math.floor(l * 15))]); }
    } else if (g.end === 'burst') kjBurst(add3(g.burstAt, [0, 0, B.heart]), g.burstAt, over, seed, look);
  }
  /** ps_stealthDrone_explosion_01: claws and streaks at once, rays, the yellow triangle, two turning rings of smoke, the fizzing dome. */
  function kjBurst(at, floor, ms, seed, look) {
    for (let i = 0; i < 3; i++) { const l = lifeOf(ms, 0, 300); if (l >= 0) { const d = kyDir(seed, i + 20, -0.1), w = lerp(2, 0.05, Math.min(1, l * 1.6)); kyStrip('kjClaw', at, d, [6, 6, 3][i] * easeOut3(Math.min(1, l * 3)) + 0.1, w, KJ_YELLOW, 1 - l, true); } }
    for (let i = 0; i < 5; i++) { const l = lifeOf(ms, 120, 700); if (l >= 0) kyStrip('kjSpike', at, kyDir(seed, i + 40, -0.2), 5.6 * easeOut3(Math.min(1, l * 4)) + 0.1, 1.3 * (1 - Math.min(1, l * 1.5)) + 0.02, look.ray, 1.2 * (1 - l), true); }
    const tri = lifeOf(ms, 90, 520); if (tri >= 0) { const s = omKeys([[0, 0.3], [0.14, 0.7], [0.3, 1], [0.71, 1.3], [1, 1.35]], tri); pxGlow('kjTriSoft', pxFacing(add3(at, [0, 0, 0.2]), 2.3 * s, 2 * s, 0, 1), lerp3(KJ_YELLOW, [1, 0.08, 0.2], clampJ(tri * 2, 0, 1)), 1 - tri * tri); }
    for (const [n, delay, life, tilt] of [[0, 180, 600, 0.15], [1, 130, 550, -0.87]]) {
      const l = lifeOf(ms, delay, life); if (l < 0) continue;
      const r = lerp(1.2, 2.5, easeOut3(l)), tint = l < 0.2 ? lerp3([1, 0.2, 0.36], look.smoke, l * 5) : lerp3(look.smoke, lerp3(look.smoke, [1, 1, 1], 0.4), (l - 0.2) / 0.8);
      for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + easeOut3(l) * 2.4 + n, p = add3(at, [Math.cos(a) * r, Math.sin(a) * r * Math.cos(tilt), Math.sin(a) * r * Math.sin(tilt)]), w = lerp(1.1, 1.7, l); pxGlow('kjPuff', pxFacing(p, w, w, a, 0), tint, 0.92 * (1 - l * l), {}, [4, 4, Math.min(14, Math.floor(l * 15))]); }
    }
    for (let i = 0; i < 14; i++) { const own = lerp(350, 650, rnd(seed, i + 60)), l = lifeOf(ms, 80, own); if (l < 0) continue; const s = l * own / 1000, d = kyDir(seed, i + 80, -0.35), p = add3(at, mul3(d, 26 * (1 - Math.exp(-5 * s)) / 5)), w = lerp(0.07, 0.16, rnd(seed, i + 95)); kyStrip('kjBlock', p, d, lerp(0.8, 0.3, l), w * fx.grown(w, 3, p, 3), lerp3(KJ_YELLOW, [1, 0.1, 0.2], clampJ(l * 2, 0, 1)), 1 - l * l, true); }
    if (ms > 120 && ms < 520) fdPut('kyDome', FLAT, omKeys([[120, 0.6], [220, 1.25], [380, 1.4], [520, 1.1]], ms) * 0.01, at, { tint: KJ_ORANGE, hot: KJ_YELLOW, alpha: 1 - (ms - 120) / 400, clock: 4 + Math.floor(ms / 80), spiky: 1 });
    if (ms < 300) { pxGlow('pxSoft', pxFacing(at, 5, 5, 0, 0.6), [9, 6, 1.6], 1 - ms / 300); pxGlow('kyBurst', pxFacing(at, 4.4, 4.4, seed % 6, 0.8), [9, 6.4, 2], 1.2 * (1 - ms / 300)); }
    if (ms < 620) stage.mark({ at: floor, r: 2.5 * easeOut3(Math.min(1, ms / 260)), tint: look.floor2, alpha: 1 - ms / 620, width: 0.16, trail: 1, fill: 0.12, high: 1.6 });
  }
  /** Double damage (FXC_Buff_Vulnerable): the cracked glass before the body, chips falling off it. */
  function drawVulnerable(list, t) {
    for (const v of list || []) {
      if (t < v.from || t >= v.to + 200 || !v.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(v.path, t)), a = Math.min(1, (t - v.from) / 100, (v.to + 200 - t) / 200), at = add3(feet, [0, 0, 1.12 * k]);
      kjPut('kjCrack', pxFacing(at, 0.8 * k, 1.12 * k, 0, out + 0.12), { alpha: 0.95 * a });
      for (let i = 0; i < 10; i++) { const l = ((t + i * 37) % 370) / 370, n = Math.floor((t + i * 37) / 370) * 11 + i, q = add3(feet, [(rnd(n, 1) - 0.5) * 0.7 * k, (rnd(n, 2) - 0.5) * 0.7 * k, (0.7 + rnd(n, 3) * 0.8 - 0.5 * l * l) * k]); pxGlow('kjTri', pxFacing(q, 0.09 * k, 0.09 * k, n, out + 0.15), [0.8, 0.95, 1], a * (1 - l)); }
    }
  }

  // Lockdown.
  /** The tripod unfolds and screws its head up under the beam, the dome builds and breathes over 65 m, a ring runs out on the floor every two
   *  seconds; at thirteen seconds the wave: the whole dome white-teal, then the team's colour; those inside are held for eight seconds. */
  function drawLockdown3d(g) {
    const t = now.t, look = KJ_SIDE[g.side], foe = look === KJ_SIDE.enemy, seed = seedOf(`killjoy:${g.effect}`), L = KILLJOY.lock, at = g.at, e = t - g.open, s = e / 1000;
    drawDetained(g.held, t);
    if (e < 0) return;
    const broken = g.destroyed != null && t >= g.destroyed, w = g.wave != null ? t - g.wave : -1, live = !broken && w < 0 && t < g.close, heart = add3(at, [0, 0, L.core]);
    if (t < g.close && (w < 0 || w < 720)) {
      const grow = fx.grown(1.1, 20, heart, 2.4), size = 0.01 * L.scale * grow, wind = clampJ((t - g.windup) / 3000, 0, 1), frame = unrealAxes([0, g.yaw, 0]);
      fdShadow(at, 0.6 * grow, [0.03, 0.03, 0.06], 0.4);
      const m = fdPut('kjBomb', frame, size, at, { edge: look.edge, skin: look.skin, gone: e < 300 ? 0.8 * (1 - e / 300) : broken ? clampJ((t - g.destroyed - 900) / 150, 0, 0.98) : 0, lamp: 1 });
      kjPose(m, w >= 0 ? ['fold', w / 1000, false] : ['deploy', s, false]);
      // The core, held between the feet and the raised head; the cage of lightning; faster as it winds up.
      const core = add3(at, [0, 0, L.core * grow]), beat = 1 + 0.12 * Math.sin(s * lerp(10, 24, wind)), big = clampJ(s / 3, 0, 1) * beat;
      if (w < 0) {
        pxGlow('pxSoft', pxFacing(core, 1.2 * big * grow, 1.2 * big * grow, 0, 0.35), look.ball.map(v => v * (s > 3 ? 2.2 : 1.4)), 0.95); pxGlow('pxSoft', pxFacing(core, 0.4 * big * grow, 0.4 * big * grow, 0, 0.45), [5, 2, 9], 0.95);
        if (s > 1) fdPut('kjCageLow', turnAbout(FLAT, s * lerp(1.2, 3, wind) * 6.28), 0.0052 * grow * beat, core, { tint: [0.95, 0.3, 0.86], alpha: 0.95, clock: s });
        if (s > 3.25) for (const side of [0, 1]) { const a = s * lerp(1.1, 5, wind) + side * Math.PI, d = [Math.cos(a), Math.sin(a), 0]; kyStrip('pxRay', core, d, 1.1 * grow, 0.75 * grow, [1.6, 2, 2], 0.5 + 0.5 * wind, true); }
      }
    }
    if (e < 1000) {   // Placed: smoke and the shock ring.
      const l = s; for (let i = 0; i < 10 && l < 0.6; i++) { const a = i / 10 * 6.28 + l, r = lerp(0.6, 3.2, easeOut3(l / 0.6)); pxGlow('kjPuff', pxFacing(add3(at, [Math.cos(a) * r, Math.sin(a) * r, 0.4 + l * 0.7]), 2, 2, a, 0), lerp3([0.12, 0.9, 0.6], [0.66, 0.7, 0.72], clampJ(l * 3, 0, 1)), 0.7 * (1 - l / 0.6), {}, [4, 4, Math.min(14, Math.floor(l * 24))]); }
      stage.mark({ at, r: 6.5 * easeOut3(l), tint: look.floor2, alpha: 1 - l, width: 0.3, trail: 2, high: 2 });
      kyStrip('pxSoft', add3(at, [0, 0, 0.2]), [0, 0, 1], 4.5, 0.3, [8, 0.4, 1.6], l < 0.2 ? 1 - l * 5 : 0, true);
    }
    if (live) {
      // The dome builds in the first second (white-teal, then the team's), then two breaths of it overlap, two seconds each.
      if (e < 1000) { const l = e / 1000, r = l < 0.14 ? 6.5 : lerp(6.5, L.r, easeOut3(Math.min(1, (l - 0.14) / 0.36))); fdPut('kjDome', FLAT, r * 0.01, at, { tint: l < 0.5 ? [0.45, 0.98, 0.9] : lerp3([0.45, 0.98, 0.9], look.wave, l * 2 - 1), alpha: l < 0.5 ? 0.75 : 0.75 * (1 - (l - 0.5) * 2), centre: 0.4, fill: 0, clock: s }); }
      for (const n of [0, 1]) { if (s < 0.4 + n) continue; const l = ((s - 0.4 - n) % 2) / 2, a = l < 0.53 ? l / 0.53 : 1 - (l - 0.53) / 0.47; fdPut('kjDome', FLAT, L.r * 0.01, at, { tint: look.main, alpha: (0.6 + 0.25 * clampJ((t - g.windup) / 3000, 0, 1)) * a, centre: 0.15, fill: 0, clock: s }); }
      for (const n of [0, 1]) { const k = Math.floor(s / 2) - n, l = (e - k * L.every) / 2200; if (k < 0 || l >= 1) continue; const a = l < 0.33 ? l * 3 : l > 0.85 ? (1 - l) / 0.15 : 1; stage.mark({ at, r: L.r * Math.min(1, l * 1.1), tint: look.main, alpha: 0.95 * a, width: 0.35, trail: 3.6, high: 12 }); if (l > 0.02) fdPut('kyWall', FLAT, [L.r * Math.min(1, l * 1.1), L.r * Math.min(1, l * 1.1), 1.6], at, { tint: look.main, alpha: 0.5 * a }); }
      stage.mark({ at, r: L.r, tint: look.main, alpha: 0.8 * clampJ((s - 0.5) * 2, 0, 1), width: 0.22, high: 12 });
      stage.mark({ at, r: 2.4, tint: look.main, alpha: 0.55 + 0.25 * Math.sin(s * 5.2), width: 0.12, web: 0.5, fill: 0.1, high: 1.5 });
      // The beam, 30 m up.
      const dip = 0.8 + 0.2 * Math.sin(s * 7), up = clampJ(s * 3, 0, 1), foot = add3(at, [0, 0, 0.9]); kyStrip('pxSoft', add3(at, [0, 0, 0.3]), [0, 0, 1], 30 * up + 0.1, 1.9 * fx.grown(1.9, 9, at, 3), look.main.map(v => v * 1.7), 0.65 * dip, true); dlBar(foot, add3(at, [0, 0, 1 + 29 * up]), 0.03 * fx.grown(0.06, 2, at, 6), look.main, [1, 1, 1], 0.9 * dip);
      for (let i = 0; i < 9; i++) { const l = (s * 1.1 + i / 9) % 1, n = Math.floor(s * 1.1 + i / 9) * 13 + i, a = rnd(seed, n) * 6.28, p = add3(at, [Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.2 + 1.9 * rnd(seed, n + 50)]), z = 0.22 * fx.grown(0.22, 4, p, 3); pxGlow('kjGlitch', pxFacing(p, z, z, 0, 0.1), lerp3([0.8, 0.12, 1], [0.2, 0.95, 0.9], l), Math.sin(l * Math.PI), {}, [4, 4, n % 12]); }
      if (s > 12) kjArcs(add3(at, [0, 0, 0.4 + (s - 12) * 0.35]), 0.7, e, look.main, clampJ((s - 12) * 3, 0, 1), 3, 5, 0.12);
    }
    // The wave.
    if (w >= 0 && w < 900) {
      const l = w / 420, tail = clampJ((w - 200) / 220, 0, 1);
      if (l < 1) { const teal = [0.55, 1, 0.94]; fdPut('kjDome', FLAT, L.r * 0.01, at, { tint: lerp3(teal, look.wave, tail), alpha: 0.72 * (l < 0.12 ? l / 0.12 : 1 - tail * tail), centre: 0.4, fill: 0.5 * (1 - tail), clock: s }); fdPut('kjDome', FLAT, L.r * Math.max(0.02, l) * 0.01, at, { tint: lerp3([0.7, 1, 0.96], look.wave, tail), alpha: 0.85, centre: 0.4, fill: 0.28, clock: s }); }
      stage.mark({ at, r: L.r * Math.min(1, 0.1 + l), tint: look.main, alpha: l < 1 ? 1 : 1 - (w - 420) / 480, width: 0.7, trail: 8, web: 0.3, high: 12 });
      stage.mark({ at, r: L.r, tint: look.wave, alpha: 1 - w / 900, width: 0.5, high: 12 });
      const m = lifeOf(w, 80, 800); if (m >= 0) stage.mark({ at, r: 6.5 * easeOut3(m), tint: look.floor2, alpha: 1 - m, width: 0.4, trail: 2, high: 2 });
      if (w < 350) pxGlow('pxSoft', pxFacing(heart, 7, 7, 0, 0.8), [3, 9, 8], 1 - w / 350);
    }
    // Broken: a crackle for a second, then it blows.
    const b = g.destroyed != null ? t - g.destroyed : -1;
    if (b >= 0 && b < 2100) {
      if (b < 1000) { pxGlow('pxSoft', pxFacing(heart, 1.5, 1.5, 0, 0.4), look.ball.map(v => v * 3), 0.6 + 0.4 * Math.sin(b / 25)); if (b % 160 < 90) kyBolt(heart, 1.5, (b % 160) / 90, b, KJ_BOLT, 0.5); }
      if (b > 850 && b < 1050) kjSign('kjWhat', add3(at, [0, 0, 1.8]), 0.8, 0.9, look.bang, [1, 1, 1], 1);
      if (b >= 1000) { const l = b - 1000, m = lifeOf(l, 0, 420); if (m >= 0) pxGlow('kjTriSoft', pxFacing(add3(at, [0, 0, 1]), lerp(1, 2.6, m), lerp(0.9, 2.2, m), 0, 0.8), lerp3(KJ_YELLOW, [1, 0.1, 0.2], m), 1 - m * m); if (l < 500) fdPut('kyDome', FLAT, omKeys([[0, 0.7], [200, 1.4], [500, 1]], l) * 0.01, heart, { tint: foe ? [1, 0.12, 0.12] : KJ_ORANGE, hot: KJ_YELLOW, alpha: 1 - l / 500, clock: 3, spiky: 1 }); dlSparks(heart, l, seed, 24, [10, 5, 1], 8, 650); kjTris(heart, l, seed, [6, 4], look); }
    }
  }
  /** Held (ps_x_detained_01): glitch squares in a column round the body, triangles falling, a teal glow behind; what is left of it on the icon's ring. */
  function drawDetained(list, t) {
    for (const h of list || []) {
      if (t < h.from || t >= h.to + 250 || !h.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(h.path, t)), a = Math.min(1, (t - h.from) / 150, (h.to + 250 - t) / 250), e = t - h.from, seed = seedOf(String(h.who));
      pxGlow('pxSoft', pxStanding(add3(feet, [0, 0, -0.1]), 1.5 * k, 2.8 * k), [0.2, 2.2, 2.2], 0.45 * a);
      for (let i = 0; i < 13; i++) { const own = 870, n = Math.floor((e + i * 67) / own) * 17 + i, l = ((e + i * 67) % own) / own, r = rnd(seed, n) * 6.28, z = lerp(0.15, 0.3, rnd(seed, n + 40)) * k; pxGlow('kjGlitch', pxFacing(add3(feet, [Math.cos(r) * 0.45 * k, Math.sin(r) * 0.45 * k, (0.2 + 2 * rnd(seed, n + 80)) * k]), z, z, 0, out), lerp3([0.8, 0.12, 1], [0.2, 0.95, 0.9], l), a * Math.sin(l * Math.PI), {}, [4, 4, n % 12]); }
      for (let i = 0; i < 6; i++) { const l = ((e + i * 333) % 2000) / 2000, n = Math.floor((e + i * 333) / 2000) * 7 + i, r = rnd(seed, n + 120) * 6.28; pxGlow(i % 2 ? 'kjTri' : 'kjTriLine', pxFacing(add3(feet, [Math.cos(r) * 0.5 * k, Math.sin(r) * 0.5 * k, lerp(1.9, 0.1, easeOut3(l)) * k]), 0.16 * k, 0.16 * k, r, out + 0.05), i % 2 ? [1, 0.12, 0.6] : [0.2, 0.75, 1], a * (1 - l)); }
      fdPut('kjArc', FLAT, 0.62 * k, add3(feet, [0, 0, 0.08]), { tint: [0.2, 0.95, 0.9], alpha: a, turn: 0.25, span: Math.max(0.01, 1 - e / (h.to - h.from)), thick: 0.12 });
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, hers when they are not in the pack: the soft light, the shaft, the flares and bursts, the ribbon, the bar,
  // the spiky dome, the wall.
  for (const [key, map, channel] of [['pxSoft', tex.omGlowTex, 'r'], ['pxRay', tex.cyShaft, 'r'], ['kyBolt', tex.kyBolts, 'a'], ['kyFlare', tex.kyFlares, 'r'], ['kyBurst', tex.kyBursts, 'r']])
    if (!fx.hasPool(key)) pool(key, fx.square, phoenixLightMaterial(map, channel), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('kyDome')) pool('kyDome', models['kayo-dome'].geometry, kayoDomeMaterial(), () => ({ tint: v3(), hot: v3(), alpha: 1, clock: 0, spiky: 1 }));
  if (!fx.hasPool('kyWall')) pool('kyWall', fx.keep(openCylinder(160)), kayoWallMaterial(), () => ({ tint: v3(), alpha: 1 }));
  if (!fx.hasPool('dlBar')) pool('dlBar', fx.cylinder, dlBarMaterial(), () => ({ tint: v3(), core: v3(), alpha: 1 }));
  if (!fx.hasPool('kyRibbon')) {
    const ribbonLook = kayoRibbonMaterial(tex.kyBlocks);
    fx.pool('kyRibbon', () => {
      const m = new THREE.Mesh(ribbonGeometry(24), ribbonLook);
      Object.assign(m.userData, { core: v3(), tint: v3(), alpha: 1, clock: 0, length: 1, blocks: 0 });
      return m;
    });
  }
  // Her four devices, each with its movements, whole or as glass; the signs, triangles, puffs, claws and flashes; the arcs, the swarm's
  // floor, cage and drones, the dome, the cracked glass.
  const [kjGun, kjBot, kjBomb, kjNano, kjCage, kjCageLow, kjSphere] = ['turret', 'alarmbot', 'lockdown', 'nanoswarm', 'cage', 'cagelow', 'dome'].map(n => models[`killjoy-${n}`]);
  const kjToolData = () => ({ edge: v3(), skin: v3(), gone: 0, lamp: 1 }), kjGlassLook = killjoyGlassMaterial(tex.kjMarks);
  const kjMoving = (key, of, look, depth) => fx.pool(key, () => { const { geometry, rigged } = kjRigged(of), m = twinned(new THREE.Mesh(geometry, look), new THREE.Mesh(geometry, depth)); Object.assign(m.userData, kjToolData(), { rigged }); return m; });
  const kjGlassy = (key, of) => fx.pool(key, () => { const { geometry, rigged } = kjRigged(of), m = new THREE.Mesh(geometry, kjGlassLook); Object.assign(m.userData, { glassA: v3(), glassB: v3(), alpha: 1, clock: 0, rigged }); return m; });
  kjMoving('kjGun', kjGun, ...[false, true].map(depth => killjoyToolMaterial(tex.kjGunDF, tex.kjGunMRAE, tex.kjCells, depth))); kjMoving('kjBot', kjBot, ...[false, true].map(depth => killjoyToolMaterial(tex.kjBotDF, tex.kjBotMRAE, tex.kjCells, depth)));
  kjMoving('kjBomb', kjBomb, ...[false, true].map(depth => killjoyToolMaterial(tex.kjBombDF, tex.kjBombMRAE, tex.kjCells, depth))); kjMoving('kjNano', kjNano, ...[false, true].map(depth => killjoyToolMaterial(tex.kjNanoDF, tex.kjNanoMRAE, tex.kjCells, depth)));
  kjGlassy('kjBotGlass', kjBot); kjGlassy('kjNanoGlass', kjNano);
  for (const [key, map] of [['kjTri', tex.kjTri], ['kjTriLine', tex.kjTriLine], ['kjTriSoft', tex.kjTriSoft], ['kjPuff', tex.kjPuff], ['kjClaw', tex.kjClaw], ['kjSpike', tex.kjSpike], ['kjFlash', tex.kjFlash], ['kjGlitch', tex.kjGlitch], ['kjBlock', tex.kjBlock]]) pool(key, fx.square, killjoyHardMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4() }));
  pool('kjSymbol', fx.square, phoenixLightMaterial(tex.kjSymbol), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  for (const [key, map] of [['kjBang', tex.kjBang], ['kjWhat', tex.kjWhat]]) pool(key, fx.square, killjoySignMaterial(map), () => ({ tint: v3(), line: v3(), alpha: 1 }));
  pool('kjArc', fx.square, killjoyArcMaterial(), () => ({ tint: v3(), alpha: 1, turn: 0, span: 0.5, thick: 0.07 }));
  pool('kjFloor', fx.square, killjoyFloorMaterial(tex.kjHexes), () => ({ tint: v3(), second: v3(), alpha: 1, clock: 0, front: 1 }));
  pool('kjDome', kjSphere.geometry, killjoyDomeMaterial(tex.kjTiles), () => ({ tint: v3(), alpha: 1, centre: 0.16, fill: 0, clock: 0 }));
  { const look = killjoyBoltMaterial(tex.kjBolts), data = () => ({ tint: v3(), alpha: 1, clock: 0 }); pool('kjCage', kjCage.geometry, look, data); pool('kjCageLow', kjCageLow.geometry, look, data); }
  { const look = killjoyDroneMaterial(); fx.pool('kjDrones', () => { const m = new THREE.Mesh(kjDroneGeometry(64), look); Object.assign(m.userData, { tint: v3(), alpha: 1 }); return m; }); }
  pool('kjCrack', fx.square, killjoyCrackMaterial(tex.kjCracks), () => ({ alpha: 1 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'nanoswarm') drawNanoswarm3d(shape);
      else if (shape.kind === 'turret') drawTurret3d(shape);
      else if (shape.kind === 'alarmbot') drawAlarmbot3d(shape);
      else if (shape.kind === 'lockdown') drawLockdown3d(shape);
    },
  };
}
