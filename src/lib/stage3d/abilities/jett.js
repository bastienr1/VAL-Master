// Jett in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Cloudburst
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes jettShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_jett_app.py), then the app's glue. A change to the page's Jett goes here too.
// From the game files (13.11): the ball flies (and bends while she holds the key), stops on the first thing it meets, waits as a knot for
// half a second, snaps open at 0.6 s into a ball of 3.5 m, is eaten away from 2.5 s and gone at 3 s.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, mix, smoothstep, max, dot, normalize, positionWorld, abs, positionLocal, modelWorldMatrix, userData,
  uv as meshUV, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { clampJ, lerp, add3, mul3, crossJ, normJ, axes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Jett needs, and the textures by role (some are other agents'). */
export const JETT_MODELS = [...['sphere', 'stroke', 'swirl'].map(n => `jett-${n}`)];
export const JETT_ROLES = [
  'jtBlur', 'fdDissolve', 'jtBand', 'jtBars', 'jtTorn', 'jtZigzag', 'jtPuff', 'jtFlecks',
];
export const JETT_KINDS = ['cloudburst'];

/** Jett's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape. */
export function createJett(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** Only the half of a mesh towards the eye. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);

  // ── From the page: the kit she draws with, her materials and her draws ─────────────────────
  /** Where the bolt is at a time of the round, and which way it flies: the export's points every 10 ms. */
  function boltAt(g, t) {
    const tr = g.track;
    if (t < tr[0][0]) return null;
    let lo = 0, hi = tr.length - 1;
    if (t >= tr[hi][0]) return { p: tr[hi].slice(1, 4), d: tr[hi].slice(4, 7) };
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (tr[mid][0] <= t) lo = mid; else hi = mid; }
    const a = tr[lo], b = tr[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
    return { p: [1, 2, 3].map(k => lerp(a[k], b[k], f)), d: normJ([4, 5, 6].map(k => lerp(a[k], b[k], f))) };
  }
  const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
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
  /** Squares for them, `w` by `h` metres whole: facing the eye, standing on the floor turned to the eye, flat on the floor. */
  const pxFacing = (at, w, h, rot = 0, lift = 0.1) => fx.facingSquare(w / 2, h / 2, at, rot, lift);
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
  const lerp3 = (a, b, k) => [0, 1, 2].map(i => lerp(a[i], b[i], k));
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

  const JETT = { hidden: 50, open: 600, warn: 2050, out: 2500, gone: 3000, end: 3420, fade: 300, r: 3.5, rim: 3.61, floor: 4.94 };
  const JT_SIDE = {
    ally: { foe: 0, swirl: [0.5, 0.86, 1], rim: [0.86, 0.96, 1], rimAt: 700 },
    enemy: { foe: 1, swirl: [1, 0.16, 0.18], rim: [1, 0.12, 0.13], rimAt: 600 },
  };
  const JT_WIND = { dark: [0.39, 0.5, 0.62], mid: [0.62, 0.75, 0.86], pale: [0.9, 0.97, 1], stroke: [0.8, 0.92, 1], fleck: [0.22, 0.28, 0.33] };
  /** How large the knot is from the stop on (Curve_Wushu_4_SmokeExpand's look): it swells, waits, then snaps open. */
  const JT_KNOT = [[0, 0.8], [66, 1.59], [132, 1.92], [335, 1.45], [402, 1.36], [468, 3.84], [534, 6.32], [600, 8.8]];

  // The materials.
  /** The streaks (BlurAngle) round a ball by its UVs, flat over its poles, where the UVs pinch. */
  const jtStreaks = (map, tile, slide, flat) => mix(texture(map, meshUV().mul(tile).add(slide)).r, texture(map, positionLocal.xy.mul(flat).add(slide.mul(0.35))).r, smoothstep(0.72, 0.92, abs(positionLocal.z)));
  /** Which way a ball's surface looks (it is never turned: its own place says so), and how much away from the eye. */
  const jtNormal = () => normalize(positionLocal);
  const jtSide = () => abs(dot(jtNormal(), normalize(cameraPosition.sub(positionWorld)))).oneMinus();
  /** The ball of wind (Jett_C_MainShape, MidLayer, SoftRim), solid: slanted streaks sliding round it, a pale band inside its edge, an enemy's red
   *  streaks there. `gone` 0 to 1 eats holes in it, `spin` is how far it has turned. */
  function jettBallMaterial(map, holes, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const spin = userData('spin', 'float'), clock = userData('clock', 'float'), gone = userData('gone', 'float'), foe = userData('foe', 'float'), rimK = userData('rim', 'float');
    m.colorNode = Fn(() => {
      const cut = texture(holes, meshUV().mul(vec2(3, 2)).add(vec2(spin.mul(0.5), 0))).r.mul(0.7).add(jtStreaks(map, vec2(2, 1.5), vec2(spin.negate(), 0), 0.4).mul(0.5));
      Discard(cut.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const a = jtStreaks(map, vec2(3, 2), vec2(clock.negate().add(spin.negate()), clock.mul(0.3)), 0.55), b = jtStreaks(map, vec2(2, 1.4), vec2(spin.mul(-1.6).add(0.37), clock.mul(0.08)), 0.38);
      const k = smoothstep(0.3, 0.7, a.mul(0.62).add(b.mul(0.38))), side = jtSide(), n = jtNormal(), sun = max(dot(n, normalize(fx.sun)), 0).mul(0.22).add(n.z.mul(0.12).add(0.8));
      const wind = mix(mix(vec3(...JT_WIND.dark), vec3(...JT_WIND.mid), smoothstep(0, 0.5, k)), vec3(...JT_WIND.pale), smoothstep(0.55, 1, k)).mul(sun);
      const band = pow(side, 3).mul(rimK), edge = mix(wind, vec3(...JT_WIND.pale), band.mul(0.6)), red = smoothstep(0.5, 0.74, b.mul(0.7).add(side.mul(0.4))).mul(smoothstep(0.3, 0.75, side)).mul(foe).mul(rimK);
      const lip = smoothstep(gone, gone.add(0.1), cut).oneMinus().mul(step(0.001, gone));
      return vec4(fx.untoneHeld(mix(mix(edge, vec3(0.98, 0.1, 0.12), red), vec3(...JT_WIND.pale), lip.mul(0.8))), 1);
    })();
    return m;
  }
  /** The torn edge round it (MidLayer_b, the rim outline): wisps of the streaks, only where the ball turns away from the eye. */
  function jettWispMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), spin = userData('spin', 'float'), power = userData('power', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const k = jtStreaks(map, vec2(2, 2), vec2(spin.negate(), spin.mul(0.12)), 0.5), side = jtSide();
      return vec4(fx.untoneHeld(tint.mul(k.mul(0.5).add(0.6))), smoothstep(0.44, 0.62, k).mul(pow(side, power)).mul(smoothstep(0.93, 1, side).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** A stroke of wind on her swirls: the ragged band (wraith_ribbon_pan_dissolve1) running round, `at` how far, thin at both ends of the turn. */
  function jettStrokeMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(map, vec2(st.x.mul(1.5).add(at), st.y)).r, ends = smoothstep(0, 0.18, st.x).mul(smoothstep(0.55, 1, st.x).oneMinus());
      return vec4(fx.untoneHeld(tint.mul(k.mul(0.4).add(0.65))), smoothstep(0.16, 0.5, k).mul(ends).mul(alpha));
    })();
    return m;
  }
  /** A picture bent round a square's middle: `at` its angle, from `inner` to `outer` (of the half width); the air ring, the launch swirl, the floor. */
  function jettRoundMaterial(map, { inner, outer, tile, twist = 0, cut = [0.2, 0.5] }) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const d = positionLocal.xy.length(), v = d.sub(inner).div(outer - inner);
      Discard(v.lessThan(0).or(v.greaterThan(1)));
      const a = atan(positionLocal.y, positionLocal.x).div(6.28318).add(v.mul(twist)).add(at), k = texture(map, vec2(a.mul(tile), v)).r;
      return vec4(fx.untoneHeld(tint.mul(k.mul(0.4).add(0.65))), smoothstep(cut[0], cut[1], k.sub(gone)).mul(smoothstep(0, 0.12, v)).mul(smoothstep(0.85, 1, v).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The trail behind the ball: a band brightest in its middle, the zigzag streak in it, thin at its far end. */
  function jettTrailMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), k = texture(map, vec2(st.x.mul(1.2).add(clock.mul(0.75)), st.y)).r;
      return vec4(fx.untoneHeld(mix(tint, dark, smoothstep(0.3, 0.9, d))), smoothstep(0.55, 1, d).oneMinus().mul(k.mul(0.45).add(0.6).clamp(0, 1)).mul(pow(st.x.oneMinus(), 0.8)).mul(alpha));
    })();
    return m;
  }

  /** The flecks round the ball (Jett_C_Debris): dark, on its circle, orbiting and rising: `ms` since each was made. */
  function jtFleck(at, seed, l, own, { turn, up, sink = 0 }) {
    const s = l * own / 1000, a = rnd(seed, 1) * 6.283 + turn * 6.283 * s, z = lerp(-2.06, 1.03, rnd(seed, 2)) + up * s * s / 2 - sink * s * s, p = add3(at, [Math.cos(a) * 3.65, Math.sin(a) * 3.65, z]);
    const w = lerp(0.2, 0.55, rnd(seed, 3)) * fx.grown(0.4, 7, p, 3);
    pxGlow('jtFleck', pxFacing(p, w, w * 1.3, rnd(seed, 4) * 6.283 + s * 2, 0.1), JT_WIND.fleck, 0.9 * Math.min(1, l * 6, (1 - l) * 3), {}, [2, 2, Math.floor(rnd(seed, 5) * 4)]);
  }
  /** A stroke of wind: her swirl laid round the ball, `r` across and `h` high, turned `yaw` and tipped a little. */
  function jtStroke(key, at, yaw, tilt, r, h, tint, alpha, run) {
    const q = Math.sin(tilt), c = Math.cos(tilt), x = [Math.cos(yaw), Math.sin(yaw), 0], y = [-Math.sin(yaw) * c, Math.cos(yaw) * c, q];
    fdPut(key, [x, y, crossJ(x, y)], [r / 0.82, r / 0.82, h / 0.17], at, { tint, alpha, at: run });
  }
  /** Cloudburst: the ball flies (and bends while she holds the key), stops on the first thing it meets, waits as a knot, snaps open at 0.6 s, turns
   *  for two seconds and a half and is eaten away. */
  function drawCloudburst3d(g) {
    const t = now.t, look = JT_SIDE[g.side], seed = seedOf(`jett:${g.effect}`), c = t / 1000, ms = t - g.landed, born = g.launch + JETT.hidden; if (t < born || ms >= JETT.end) return;
    // The trail, over its whole way, rising; it fades where the ball stopped.
    if (ms < JETT.fade && g.track.length > 1) {
      const tip = Math.min(t, g.track[g.track.length - 1][0]), n = 24;
      if (tip > born + 20) {
        const pts = Array.from({ length: n + 1 }, (_, i) => { const u = lerp(tip, born, i / n); return add3(boltAt(g, u).p, [0, 0, 0.5 * (t - u) / 1000]); });
        fx.ribbon('jtTrail', pts, pts.map((_, i) => 0.5 * (1 - 0.35 * i / n)), { tint: JT_WIND.pale, dark: [0.36, 0.52, 0.68], alpha: 0.95 * (ms < 0 ? 1 : 1 - ms / JETT.fade), clock: c });
      }
    }
    if (ms < 0) {
      const { p } = boltAt(g, t), k = fx.grown(0.4, 12, p, 3), l = lifeOf(t, born, 1000);
      fdPut('jtBall', FLAT, 0.24 * k, p, { spin: c * 3, clock: c, gone: 0, foe: 0, rim: 0.4 });
      fdPut('jtWisp', FLAT, 0.42 * k, p, { tint: JT_WIND.pale, alpha: 0.9, spin: c * 4, power: 0.8 });
      if (l >= 0) pxGlow('jtVortex', pxFacing(p, 6.5 * lerp(0.35, 1, easeOut3(l)), 6.5 * lerp(0.35, 1, easeOut3(l)), -c * 12.6, 0.2), look.swirl, 0.6 * (1 - l), { at: 0, gone: 0 });
      return;
    }
    // The knot, then the ball: from the stop (where the zone is, 65 cm off what it met).
    const at = ms < 60 ? lerp3(g.track[g.track.length - 1].slice(1, 4), g.at, ms / 60) : g.at, out = ms - JETT.out;
    const knot = 0.412 * omKeys(JT_KNOT, ms), r = ms < JETT.open ? knot * (ms < 402 ? fx.grown(0.6, 12, at, 2) : 1) : lerp(knot, JETT.r, clampJ((ms - JETT.open) / 100, 0, 1)), small = out < 250 ? 1 : lerp(1, 0.9, clampJ((out - 250) / 250, 0, 1));
    // Fast at first, calmer to its end (ScrollUV).
    const spin = 1.4 * (ms / 1000) - 0.095 * (ms / 1000) ** 2 + (ms < JETT.open ? 0 : 0.6 * (1 - Math.exp(-(ms - JETT.open) / 300)));
    if (ms < JETT.gone) fdPut('jtBall', FLAT, r * small, at, { spin, clock: c, gone: out < 200 ? 0 : 0.02 + 0.98 * clampJ((out - 200) / 300, 0, 1), foe: look.foe, rim: clampJ((ms - look.rimAt) / 120, 0, 1) * (out < 0 ? 1 : 1 - clampJ(out / 400, 0, 1)) });
    if (look.foe && ms < 300) fdPut('jtWisp', FLAT, 0.62 * fx.grown(0.6, 12, at, 2), at, { tint: look.rim, alpha: 1, spin: c * 4, power: 0.7 });
    if (ms < 400) fdPut('jtWisp', FLAT, 0.412 * omKeys([[0, 0.8], [133, 2.25], [400, 1.3]], ms) * fx.grown(0.6, 12, at, 2), at, { tint: JT_WIND.pale, alpha: 1 - ms / 400, spin: c * 5, power: 0.6 });
    if (ms >= look.rimAt && ms < JETT.gone - 100) fdPut('jtWisp', FLAT, JETT.rim * small, at, { tint: look.rim, alpha: Math.min(1, (ms - look.rimAt) / 120) * (out < 0 ? 1 : 1 - out / 400), spin: spin * 1.5 + 0.3, power: look.foe ? 1.2 : 1.6 });
    const puff = lifeOf(ms, 0, 500);
    if (puff >= 0) { const w = omKeys([[0, 0.5], [0.2, 3.1], [1, 6.2]], puff); pxGlow('jtPuff', pxFacing(at, w, w, seed, 0.2), JT_WIND.pale, 0.8 * (1 - puff) ** 1.5); }
    // It snaps open: swirls flung out, then the ring in the air.
    for (let i = 0; i < 4; i++) { const own = 400 + 100 * rnd(seed, i + 10), l = lifeOf(ms, 350 + i * 20, own); if (l >= 0) jtStroke('jtSwirl', at, rnd(seed, i + 20) * 6.283 + l * 1.5, (rnd(seed, i + 30) - 0.5) * 1.2, 5 * clampJ(l * 2, 0.02, 1) * 0.8, 0.55, JT_WIND.stroke, 0.95 * (1 - l), -l * 1.5); }
    const ring = lifeOf(ms, JETT.open, 620);
    if (ring >= 0) { const w = 7.21 * omKeys([[0, 1.3], [0.32, 2.5], [1, 2.6]], ring); pxGlow('jtRing', pxFacing(at, w, w, seed, 0.2), JT_WIND.pale, 0.9 * Math.min(1, (1 - ring) * 2.5), { at: 0, gone: 0.75 * clampJ((ring - 0.25) / 0.75, 0, 1) }); }
    // Strokes of wind round it, four a second; three flung out as it goes.
    for (let i = 0; i < 9; i++) { const l = lifeOf(ms, JETT.open + i * 250, 450); if (l >= 0 && ms < JETT.gone) jtStroke('jtStroke', add3(at, [0, 0, (rnd(seed, i + 40) - 0.5) * 2.2]), rnd(seed, i + 50) * 6.283, (rnd(seed, i + 60) - 0.5) * 0.32, 3.75, 0.9, JT_WIND.stroke, Math.min(1, (1 - l) * 1.5), 0.5 * l - l * l * 0.75); }
    for (let i = 0; i < 3; i++) { const own = lerp(480, 800, rnd(seed, i + 70)), l = lifeOf(out, 100, own); if (l >= 0) jtStroke('jtStroke', add3(at, [0, 0, (i - 1) * 1.55]), rnd(seed, i + 80) * 6.283 + l, (rnd(seed, i + 90) - 0.5) * 0.5, lerp(1.9, lerp(3.7, 6.2, rnd(seed, i + 100)), l), 0.45 * lerp(1, 3.5, l), JT_WIND.stroke, l < 0.29 ? 1 : (1 - l) / 0.71, -l * 1.2); }
    // Dark flecks round it: a hundred a second, then sixty at once as a warning.
    if (ms >= JETT.open) {
      const from = Math.max(0, Math.floor((ms - JETT.open - 1000) / 14)), to = Math.min(Math.floor((ms - JETT.open) / 14), (JETT.out - JETT.open) / 14);
      for (let i = from; i <= to; i++) { const own = lerp(700, 1000, rnd(seed, i + 200)), l = lifeOf(ms, JETT.open + i * 14, own); if (l >= 0) jtFleck(at, seed + i * 7, l, own, { turn: -0.3, up: 4 }); }
    }
    if (ms >= JETT.warn) for (let i = 0; i < 60; i++) { const own = lerp(1000, 1200, rnd(seed, i + 500)), l = lifeOf(ms, JETT.warn, own); if (l >= 0) jtFleck(at, seed + 9000 + i * 7, l, own, { turn: -0.2, up: 4.2, sink: 3.2 * l }); }
    // The wind on the floor under it, if one is near enough.
    if (ms >= JETT.open && out < 400) {
      const floor = g.floor === undefined ? (g.floor = stage.floorUnder(g.at[0], g.at[1], g.at[2], 4.61)) : g.floor;
      if (floor != null) {
        const on = Math.min(1, (ms - JETT.open) / 150) * (out < 0 ? 1 : 1 - out / 400), spot = [g.at[0], g.at[1], floor];
        fdShadow(spot, 4.4, [0.12, 0.17, 0.22], 0.45 * on);
        pxGlow('jtFloor', pxFlat(spot, JETT.floor * 2, 0, 0.05), JT_WIND.dark, 0.7 * on, { at: spin * 0.35, gone: 0 });
      }
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  // Jett: the ball of wind and its torn edge, her two swirls, the ring, the vortex, the floor's streaks, the trail, puff and flecks.
  const [jtSphere, jtSwirlA, jtSwirlB] = ['sphere', 'stroke', 'swirl'].map(n => models['jett-' + n]);
  { const look = jettBallMaterial(tex.jtBlur, tex.fdDissolve), depth = jettBallMaterial(tex.jtBlur, tex.fdDissolve, true); fx.pool('jtBall', () => { const m = twinned(new THREE.Mesh(jtSphere.geometry, look), new THREE.Mesh(jtSphere.geometry, depth)); Object.assign(m.userData, { spin: 0, clock: 0, gone: 0, foe: 0, rim: 1 }); return m; }); }
  pool('jtWisp', jtSphere.geometry, jettWispMaterial(tex.jtBlur), () => ({ tint: v3(), alpha: 1, spin: 0, power: 1 }));
  const jtBand = () => ({ tint: v3(), alpha: 1, at: 0 }), jtRound = () => ({ tint: v3(), alpha: 1, at: 0, gone: 0 }), jtLook = jettStrokeMaterial(tex.jtBand);
  pool('jtStroke', jtSwirlA.geometry, jtLook, jtBand); pool('jtSwirl', jtSwirlB.geometry, jtLook, jtBand);
  pool('jtRing', fx.square, jettRoundMaterial(tex.jtBars, { inner: 0.62, outer: 0.98, tile: 3, cut: [0.12, 0.3] }), jtRound);
  pool('jtVortex', fx.square, jettRoundMaterial(tex.jtTorn, { inner: 0.15, outer: 1, tile: 2, twist: 0.6 }), jtRound);
  pool('jtFloor', fx.square, jettRoundMaterial(tex.jtBlur, { inner: 0.3, outer: 1, tile: 4, twist: 0.35, cut: [0.45, 0.75] }), jtRound);
  { const look = jettTrailMaterial(tex.jtZigzag); fx.pool('jtTrail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { tint: v3(), dark: v3(), alpha: 1, clock: 0 }); return m; }); }
  for (const [key, map] of [['jtPuff', tex.jtPuff], ['jtFleck', tex.jtFlecks]]) pool(key, fx.square, killjoyHardMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4() }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'cloudburst') drawCloudburst3d(shape);
    },
  };
}
