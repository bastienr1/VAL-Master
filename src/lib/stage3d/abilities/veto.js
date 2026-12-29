// Veto in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Crosscut, Chokehold, Interceptor and Evolution
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes vetoShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_veto_app.py), then the app's glue. A change to the page's Veto goes here too.
// From the game files (13.11). Crosscut: thrown at 50 m/s; a jump is 0.82 s after he presses, and the cone is gone 1.62 s after. Chokehold: ready
// 1.6 s after it lands; set off, half a second, then a wave to 6.58 m that holds who it passes for 4.5 s. Interceptor: at work for nine seconds.
// Evolution: from about a second after the cast until he dies or the round ends.
// The app's own (vetoMap.js, vetoShapes.ts): who the wave caught is worked out from where they are and from the walls; when his devices were off,
// from Tejo's and KAY/O's pulses and his death. What the file does not have is not drawn: the debuffs Evolution kept off him.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, dFdx, dFdy,
  positionWorld, select, abs, fract, positionLocal, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { caught, offSpans } from './vetoMap.js';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Veto needs, and the textures by role (some are other agents'). */
export const VETO_MODELS = [...['cone', 'blown', 'wrapa', 'wrapb', 'spirala', 'spiralb', 'beam', 'star', 'podshell', 'podcore', 'cage', 'core', 'tendril', 'spikes', 'sweep', 'ringa', 'ringb', 'legwrap', 'pod', 'podheart', 'shella', 'shellb', 'swipe', 'rays', 'x'].map(n => `veto-${n}`)];
export const VETO_ROLES = [
  'veCells', 'vePattern', 'vePodDF', 'vePodMask', 'veCageDF', 'veCageMask', 'veEaterDF', 'veEaterMask', 'vePack', 'veBlot', 'veSplatTex', 'veBubbles',
  'veFire', 'veDrops', 'vePuffs', 'veBursts', 'veSwirls', 'veShards', 'veArc', 'brSoft', 'veHaloTex', 'veRaggedTex', 'veCracks', 'veStrands',
  'omGlowTex', 'pxStar', 'kyTri',
];
export const VETO_KINDS = ['crosscut', 'chokehold', 'interceptor', 'evolution'];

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

/** Veto's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. */
export function createVeto(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit he draws with, his materials and his draws ─────────────────────
  const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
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
  /** A value from (time, value) keys, straight between them, held past the ends. */
  const omKeys = (keys, x) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / Math.max(keys[i][0] - keys[i - 1][0], 1e-6));
    return keys[keys.length - 1][1];
  };
  const PX_ORANGE = [7, 1, 0.35], PX_HOT = [30, 3, 1.75], PX_EMBER = [140, 4, 1];
  /** A see-through piece's light: its colour, and how much of what is behind it covers (the game's TranslucentGreyTransmittance). */
  const pxLight = e => {
    const lit = max(e, 0).negate().exp().oneMinus(), a = max(lit.x, max(lit.y, lit.z));
    return vec4(fx.untoneHeld(pow(lit.div(max(a, 0.0001)), vec3(1 / 2.2))), a);
  };
  /** Round a centre, 0 to 1, without the seam where it starts again (a whole number of tiles hides it, its mipmaps do not). */
  const pxAround = (y, x) => {
    const a = atan(y, x).div(2 * Math.PI), b = fract(a), jump = v => abs(dFdx(v)).add(abs(dFdy(v)));
    return select(jump(a).lessThan(jump(b).add(0.0001)), a, b);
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
  /** A light texture on a placed square, in a linear colour above 1 too; `of` picks one picture of a sheet: [columns, rows, which]. */
  function pxGlow(key, placed, tint, alpha, values = {}, of = null) {
    if (!(alpha > 0.0005)) return;
    const u = fx.place(fx.take(key), placed).userData;
    u.tint.set(...tint); u.alpha = alpha; u.foot = -1e4; Object.assign(u, values);
    if (u.cell) { if (of) u.cell.set((of[2] % of[0]) / of[0], Math.floor(of[2] / of[0]) / of[1], 1 / of[0], 1 / of[1]); else u.cell.set(0, 0, 1, 1); }
  }
  /** An ember: a fleck flying with drag, `size` metres at most, seen as a point from far. */
  function pxEmber(at, size, alpha) {
    if (!(alpha > 0)) return;
    const half = size * fx.grown(size, 3.2, at, 12);
    pxGlow('pxSoft', pxFacing(at, half * 2, half * 2, 0, half), PX_EMBER, alpha * 0.6);
  }
  /** A pawn on the page from the middle of its body: its feet, how high its cylinder stands (it grows with the zoom), how far to come forward. */
  function pxPawn(mid) {
    const feet = [mid[0], mid[1], mid[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    return { feet, k: Math.sqrt(grow), out: 0.45 * grow + 0.12 };
  }
  function pxGeometry(pos, st, name, extra, idx) {
    const geo = fx.keep(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
    geo.setAttribute(name, new THREE.Float32BufferAttribute(extra, 2)); geo.setIndex(idx);
    return geo;
  }
  /** A pool's mesh wearing a shape of the ability's own. */
  function pxShape(key, geo, values, at = [0, 0, 0]) {
    const mesh = fx.place(fx.take(key), axes(...FLAT, at));
    if (mesh.geometry !== geo) { mesh.geometry = geo; if (mesh.userData.twin) mesh.userData.twin.geometry = geo; }
    Object.assign(mesh.userData, values);
  }
  // The pieces.
  /** A strip from `at` along `dir`, `length` by `wide` metres, turned to the eye about its length; its picture's top at `at`, or (`tip`) out. */
  function kyStrip(key, at, dir, length, wide, tint, alpha, tip = false, of = null) {
    const across = normJ(crossJ(dir, sub3(fx.eyeAt(), at)));
    pxGlow(key, axes(mul3(across, wide / 2), mul3(dir, (tip ? 1 : -1) * length / 2), crossJ(across, dir), add3(at, mul3(dir, length / 2))), tint, alpha, {}, of);
  }
  const kyDir = (seed, i, low = -1) => { const a = rnd(seed, i) * 6.2832, z = lerp(low, 1, rnd(seed, i + 500)), r = Math.sqrt(Math.max(0, 1 - z * z)); return [Math.cos(a) * r, Math.sin(a) * r, z]; };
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
  /** A pool's mesh on a placed square, its values set. */
  function kjPut(key, placed, values) {
    const u = fx.place(fx.take(key), placed).userData;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) u[k].set(...v); else u[k] = v; }
  }
  /** A piece of the floor the size asked, on the map's own heights where that is the same floor: `along` and `across` in metres from `g.at`; `height(a)`
   *  is the floor's own height there; the uv is what `uv(a, b)` says. */
  function tjFloor(g, name, along, from, to, half, cell, height, uv) {
    if (g[name]) return g[name];
    const across = [-along[1], along[0], 0], xyz = [], st = [], extra = [], idx = [], nx = Math.round((to - from) / cell), ny = Math.round(2 * half / cell);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const a = from + i * cell, b = j * cell - half, x = along[0] * a + across[0] * b, y = along[1] * a + across[1] * b, own = height(a), h = stage.ground(g.at[0] + x, g.at[1] + y), k = i * (ny + 1) + j;
      xyz.push(x, y, (Number.isFinite(h) && Math.abs(h - own) < 0.9 ? h : own) - g.at[2]); st.push(...uv(a, b)); extra.push(a, b);
      if (i && j) idx.push(k - ny - 2, k - 1, k - ny - 1, k - 1, k, k - ny - 1);
    }
    return (g[name] = pxGeometry(xyz, st, 'aFlat', extra, idx));
  }

  const VETO = {
    cone: { size: 0.02, cut: 11, stain: 1.98, speed: 50 },
    trap: { reach: 6.58, hold: 4500, wind: 500, rope: 0.09, core: 0.11 },
    pod: { size: 0.018, bubble: 0.45, form: 500 },
  };
  const VE_SIDE = {
    ally: { foe: 0, goop: { dark: [0, 0.09, 0.2], main: [0.02, 0.46, 0.68], hot: [0.7, 0.97, 0.84], edge: [0.1, 0.4, 0.5], inner: [0.45, 0.95, 1], deep: [0.05, 0.35, 0.6] }, stain: { dark: [0, 0.1, 0.18], main: [0.03, 0.5, 0.62], hot: [0.66, 0.93, 0.72] },
      line: [0.12, 0.6, 1], rim: [0.05, 0.42, 1], glow: [0.3, 2.4, 6], streak: [0.1, 0.5, 1], streak2: [1, 0.86, 0.2] },
    enemy: { foe: 1, goop: { dark: [0.1, 0.02, 0.1], main: [0.62, 0.06, 0.2], hot: [1, 0.62, 0.55], edge: [1, 0.06, 0.1], inner: [1, 0.42, 0.42], deep: [0.4, 0.02, 0.1] }, stain: { dark: [0.14, 0, 0.05], main: [0.75, 0.05, 0.1], hot: [1, 0.5, 0.4] },
      line: [1, 0.16, 0.2], rim: [1, 0.06, 0.06], glow: [6, 0.5, 0.6], streak: [1, 0.12, 0.25], streak2: [1, 0.55, 0.1] },
  };
  /** The same for both teams: his cone's teal, its hole's warm rim and violet, the yellow light of his core. */
  const VE_OWN = { cone: { dark: [0, 0.1, 0.22], main: [0.02, 0.46, 0.66], hot: [0.62, 0.96, 0.86] }, warm: [1, 0.9, 0.5], violet: [0.12, 0.02, 0.75], yellow: [0.93, 1, 0.32], light: [6, 5, 1.4], night: [0.02, 0.01, 0.07], spark: [10, 3.2, 0.4], smoke: [0.62, 0.9, 1] };

  // The materials.
  /** Where a point of the plain square is in its picture (the square has no texture places of its own). */
  const veUV = () => vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.004, 0.996);
  /** His liquid, solid: dark below, his colour, pale where the light is, a wet spot, the team at its rim. Past `hole` (the model's own height) it
   *  is cut off; its inside (what looks at the axis through `mid`) is `inner` to `deep`. `from` to `to` is the part of a strip that shows, along
   *  its v (or its u where `long` says so); `gone` eats it away in bubbles. */
  function vetoGoopMaterial(cells, long = 'v', depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const dark = userData('dark', 'vec3'), main = userData('main', 'vec3'), hot = userData('hot', 'vec3'), edge = userData('edge', 'vec3'), inner = userData('inner', 'vec3'), deep = userData('deep', 'vec3'), mid = userData('mid', 'vec3');
    const hole = userData('hole', 'float'), from = userData('from', 'float'), to = userData('to', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), along = long === 'v' ? st.y : st.x, wave = texture(cells, st.mul(2).add(vec2(clock.mul(0.1), 0))).level(0), z = positionLocal.z, lip = hole.sub(z).add(wave.g.sub(0.5).mul(1.6));
      Discard(wave.b.lessThan(gone).or(lip.lessThan(0)).or(along.lessThan(from.add(wave.a.sub(0.5).mul(0.08)))).or(along.greaterThan(to.add(wave.a.sub(0.5).mul(0.08)))));
      if (depth) return vec4(0, 0, 0, 1);
      const n = normalize(facingNormal().add(vec3(wave.r.sub(0.5), wave.g.sub(0.5), 0).mul(0.5))), eye = normalize(cameraPosition.sub(positionWorld)), light = max(dot(n, normalize(fx.sun)), 0).mul(0.55).add(n.z.mul(0.22).add(0.3)).add(wave.b.sub(0.6).mul(0.25));
      const wet = smoothstep(0.82, 0.9, dot(n, normalize(eye.add(normalize(fx.sun))))), rim = pow(facingK().oneMinus(), 2.2), turned = dot(facingNormal().xy, positionWorld.xy.sub(mid.xy)).lessThan(-0.0005);
      const skin = mix(mix(dark, main, smoothstep(0.2, 0.52, light)), hot, max(smoothstep(0.72, 0.95, light).mul(0.7), wet)).add(edge.mul(rim).mul(0.9));
      const within = mix(inner, deep, smoothstep(0, 9, lip.min(9))).mul(select(hole.greaterThan(1e3), light.mul(0.7).add(0.5), float(1)));
      return vec4(fx.untoneHeld(mix(select(turned, within, skin), VETO_WARM, smoothstep(0.9, 0.2, lip).mul(step(hole, 1e3)))), 1);
    })();
    return m;
  }
  const VETO_WARM = vec3(1, 0.9, 0.5);
  /** The core of his devices: yellow light between blue cells, the team at its rim. */
  function vetoCoreMaterial(pattern, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const rim = userData('rim', 'vec3'), heat = userData('heat', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV().mul(vec2(2, 1)).add(vec2(clock.mul(0.08), clock.mul(0.05))), k = texture(pattern, st).level(0);
      Discard(k.b.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const c = mix(mix(vec3(0.03, 0.2, 0.42), vec3(0.1, 0.72, 0.6), k.b), vec3(0.95, 1, 0.34), smoothstep(0.25, 0.7, max(k.r, heat)));
      return vec4(fx.untoneHeld(mix(c, rim, pow(facingK().oneMinus(), 1.6).mul(0.95))), 1);
    })();
    return m;
  }
  /** The plates of the cage, the pod and the shells (their own base colour) with the strips that glow (`mask`). */
  function vetoPlateMaterial(df, mask, cells, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const lamp = userData('lamp', 'vec3'), rim = userData('rim', 'vec3'), lit = userData('lit', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), rank = texture(cells, st.mul(3)).level(0).b;
      Discard(rank.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.75).add(n.z.mul(0.2).add(0.5)), c = fx.untone(min(texture(df, st).rgb.mul(light.mul(1.35).add(0.15)), vec3(0.95)));
      const burn = smoothstep(gone, gone.add(0.15), rank).oneMinus().mul(step(0.01, gone));
      return vec4(mix(c, fx.untoneHeld(lamp), clamp(texture(mask, st).r.mul(lit).add(burn), 0, 1)).add(fx.untoneHeld(rim).mul(pow(facingK().oneMinus(), 2.2))), 1);
    })();
    return m;
  }
  /** A thin shell of light, only its outline and a few cells: the bubble round the pod, the armed trap. */
  function vetoShellMaterial(cells, round = false) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), body = userData('body', 'float');
    m.colorNode = Fn(() => {
      const rim = pow(facingK().oneMinus(), 1.8), k = texture(cells, (round ? vec2(pxAround(positionLocal.y, positionLocal.x).mul(2), positionLocal.z) : meshUV().mul(2)).add(vec2(0, clock.mul(0.2)))).g;
      return vec4(fx.untoneHeld(mix(tint, vec3(1), rim.mul(rim).mul(0.35))), clamp(rim.mul(0.95).add(smoothstep(0.5, 0.75, k).mul(0.2)).add(body), 0, 0.96).mul(alpha));
    })();
    return m;
  }
  /** His stain on the floor (Pine_X_TeleportDecal, Pine_4_GoopPopDecal): `solid` the blot's channel, `swirl` its depth, `lines` the cells round it. */
  function vetoStainMaterial(map, solid, swirl, lines) {
    const m = fx.overlay();
    const dark = userData('dark', 'vec3'), main = userData('main', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const k = texture(map, veUV()), d = positionLocal.xy.length(), blot = smoothstep(gone.mul(0.95).add(0.1), gone.mul(0.95).add(0.22), k[solid]), petal = lines ? smoothstep(0.4, 0.75, k[lines]).mul(smoothstep(0.7, 1, d).oneMinus()).mul(gone.oneMinus()) : float(0);
      const c = mix(mix(dark, main, smoothstep(0.25, 0.7, k[swirl])), hot, max(smoothstep(0.75, 0.98, k[swirl]).mul(0.7), petal.mul(blot.oneMinus()).mul(0.75)));
      return vec4(fx.untoneHeld(c), max(blot.mul(0.96), petal.mul(0.85)).mul(alpha));
    })();
    return m;
  }
  /** A splash of it in the air (Pine_TeleportProjectile_Launch: one cluster of bubbles, their walls in A), eaten away as `gone` goes to 1. */
  function vetoSplashMaterial(map) {
    const m = fx.overlay();
    const dark = userData('dark', 'vec3'), main = userData('main', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = veUV(), k = texture(map, st), wall = smoothstep(0.1, 0.45, k.a), body = smoothstep(0.985, 0.9, k.b), light = k.g.mul(0.9).add(k.r.mul(0.3)).sub(0.1);
      const c = mix(mix(dark, main, smoothstep(0.3, 0.6, light)), hot, max(smoothstep(0.6, 0.85, light), wall.mul(0.35)));
      return vec4(fx.untoneHeld(c), max(wall, body.mul(gone.mul(1.6).oneMinus().max(0))).mul(smoothstep(gone.mul(0.9), gone.mul(0.9).add(0.1), max(k.a, 0.12))).mul(alpha));
    })();
    return m;
  }
  /** The wave a closing trap sends over the floor (Pine_Q_Trap_Wave_Decal): a thick wet front at `front`, thin liquid drawn after it. */
  function vetoWaveMaterial(flow) {
    const m = fx.overlay();
    const dark = userData('dark', 'vec3'), main = userData('main', 'vec3'), hot = userData('hot', 'vec3'), front = userData('front', 'float'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = meshUV().sub(0.5).mul(2), d = p.length(), k = texture(flow, meshUV().mul(3).add(vec2(clock.mul(0.2), 0))), at = d.add(k.r.sub(0.5).mul(0.07)), behind = front.sub(at);
      Discard(behind.lessThan(0));
      const edge = smoothstep(0, 0.02, behind).mul(smoothstep(0.1, 0.24, behind).oneMinus()), body = smoothstep(0.3, 0.75, k.b).oneMinus().mul(smoothstep(0, 0.75, behind).oneMinus());
      const c = mix(mix(dark, main, smoothstep(0.35, 0.65, k.g)), hot, smoothstep(0.03, 0, behind.sub(0.025).abs()).max(smoothstep(0.7, 0.9, k.g).mul(0.5)));
      return vec4(fx.untoneHeld(c), max(edge.mul(0.95), body.mul(0.75).add(0.16)).mul(alpha));
    })();
    return m;
  }
  /** A rope or trail of the liquid on a band: round by its shading, strands running along it, a dark outline. */
  function vetoRopeMaterial(strands) {
    const m = fx.overlay();
    const dark = userData('dark', 'vec3'), main = userData('main', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), long = userData('long', 'float'), fade = userData('fade', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), k = texture(strands, vec2(st.x.mul(long).sub(clock), st.y.mul(0.5))).a, out = smoothstep(0.8, 0.98, d.add(k.sub(0.4).mul(0.25))).oneMinus();
      const c = mix(mix(main, hot, smoothstep(0.25, 0.6, k).mul(smoothstep(0.1, 0.65, d).oneMinus()).max(smoothstep(0.12, 0.02, abs(st.y.sub(0.36))).mul(0.8))), dark, smoothstep(0.55, 0.8, d));
      return vec4(fx.untoneHeld(c), out.mul(mix(float(1), smoothstep(0.4, 1, st.x).oneMinus(), fade)).mul(alpha));
    })();
    return m;
  }
  /** The cone of light over a jump (SM_Pine_Teleport_Glow, Pine_X_TransformFire): streaks climbing, pale in the middle of each. */
  function vetoBeamMaterial(fire) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(fire, vec2(st.x.mul(3), st.y.mul(0.8).add(clock))), a = smoothstep(0.35, 0.75, k.b.mul(0.5).add(k.r.mul(0.6)));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), k.r.mul(0.6))), a.mul(smoothstep(0, 0.35, st.y)).mul(smoothstep(0.88, 1, st.y).oneMinus()).mul(0.85).mul(alpha));
    })();
    return m;
  }
  /** Hard light (Pine_Q_Activation_Swoop: x 15): `tint` with `dark` at its rim, eaten away by `gone`. */
  function vetoLightMaterial(cells) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const k = texture(cells, meshUV().mul(2)).level(0).b; Discard(k.lessThan(gone));
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.4).add(0.7);
      return vec4(fx.untoneHeld(mix(mix(tint.mul(light), vec3(1), pow(facingK(), 3).mul(0.35)), dark, pow(facingK().oneMinus(), 2).mul(0.75))), alpha);
    })();
    return m;
  }
  /** The shards the trap leaves in the floor (Pine_Q_Ground_Crack_Decal), in their own brown. */
  function vetoCrackMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => { const k = texture(map, veUV()); return vec4(fx.untoneHeld(mix(tint, k.rgb, 0.6)), smoothstep(0.3, 0.6, k.a).mul(alpha)); })();
    return m;
  }
  /** A shot's streak: white hot along its middle, its colour outside. */
  function vetoStreakMaterial() {
    const m = fx.overlay();
    const head = userData('head', 'vec3'), mid = userData('mid', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1));
      return vec4(fx.untoneHeld(mix(mix(mid, tail, st.x), head, smoothstep(0.1, 0.45, d).oneMinus().mul(alpha).mul(clock.oneMinus()))), smoothstep(0.55, 1, d).oneMinus().mul(alpha));
    })();
    return m;
  }
  /** Evolution over his plain figure (a cylinder whose x looks where he looks): blue below, the dark jacket with the green and yellow X on its back,
   *  above and between them the night blue skin with its lines of light, two amber eyes. `wipe` 0 to 1 brings it on behind a yellow edge. */
  function vetoCoatMaterial(pack, cells, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const wipe = userData('wipe', 'float'), clock = userData('clock', 'float'), lit = userData('lit', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal, z = p.z, a = pxAround(p.y, p.x), side = abs(fract(a.add(0.5)).sub(0.5)).mul(2), top = smoothstep(0.985, 0.995, z), flat = p.xy.mul(0.5).add(0.5);
      const noise = texture(cells, vec2(a.mul(2), z.mul(1.4))).level(0), at = z.mul(0.55).add(noise.b.mul(0.45)), left = wipe.mul(1.12).sub(at); Discard(left.lessThan(0));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.5).add(n.z.mul(0.2).add(0.55));
      const line = texture(pack, mix(vec2(a.mul(3), z.mul(1.7).sub(clock.mul(0.06))), flat.mul(1.2), top)).level(1).g, veins = smoothstep(0.16, 0.42, line);
      const skin = mix(vec3(0.012, 0.03, 0.12).mul(light.add(0.4)), mix(vec3(0.03, 0.62, 1), vec3(0.7, 1, 1), smoothstep(0.55, 0.9, line)), veins.mul(lit));
      const cloth = vec3(0.07, 0.11, 0.3).mul(light), sole = vec3(0.7, 0.86, 0.2).mul(light), jacket = vec3(0.02, 0.05, 0.075).mul(light.add(0.5));
      // The X: two bars crossed on his back, from belt to collar.
      const back = side.sub(1).mul(fract(a).sub(0.5).sign()).mul(1.9), v = z.sub(0.665).div(0.135), bar = min(abs(back.mul(2.1).sub(v)), abs(back.mul(2.1).add(v))), cross_ = smoothstep(0.3, 0.42, bar).oneMinus().mul(step(abs(v), 1)).mul(step(0.55, side)), tip = smoothstep(0.42, 0.62, bar).oneMinus().mul(step(abs(v), 1.05)).mul(step(0.55, side));
      const glow = mix(vec3(0.1, 0.95, 0.5), vec3(0.98, 0.95, 0.25), smoothstep(-0.9, 0.9, v)), front = smoothstep(0.17, 0.2, side);
      const body = mix(cloth, skin, step(0.46, z)), dressed = mix(mix(body, mix(mix(jacket, glow.mul(0.35), tip), glow.mul(lit.max(0.8)), cross_), step(0.52, z).mul(step(z, 0.81)).mul(front)), sole, step(z, 0.05));
      const eyes = smoothstep(0.035, 0.022, abs(z.sub(0.905).sub(side.mul(0.16)))).mul(smoothstep(0.03, 0.05, side)).mul(smoothstep(0.16, 0.18, side).oneMinus());
      const c = mix(mix(dressed, vec3(1, 0.66, 0.08), eyes), vec3(1, 0.95, 0.15), smoothstep(0.09, 0, left).mul(step(wipe, 0.995)));
      return vec4(fx.untoneHeld(mix(c, vec3(0.05, 0.75, 1), smoothstep(0.2, 0.08, left).mul(step(wipe, 0.995)).mul(smoothstep(0, 0.09, left)).mul(0.8)).add(vec3(0.02, 0.25, 0.42).mul(pow(facingK().oneMinus(), 2.5)))), 1);
    })();
    return m;
  }

  // The pieces.
  /** The values of a solid of his liquid, all of them set every time. */
  const veGoop = (look, more = {}) => ({ dark: look.dark, main: look.main, hot: look.hot, edge: look.edge ?? [0, 0, 0], inner: look.inner ?? look.hot, deep: look.deep ?? look.dark, mid: [0, 0, 0], hole: 1e4, from: -1, to: 2, gone: 0, clock: 0, ...more });
  const veCard = (key, placed, tint, alpha, cols, rows, f) => pxGlow(key, placed, tint, alpha, {}, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  /** Splashes: a cluster of bubbles thrown up, turning over and falling, eaten away at the end. */
  function veSplash(at, ms, seed, look, { n = 1, wide = [1, 1.2], tall = 1.35, up = 2, fall = 7.4, life = 600, out = 0, grow = [0.15, 0.94], alpha = 1 } = {}) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.85, 1.1, rnd(seed, i + 3)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, a = rnd(seed, i + 13) * 6.283, w = lerp(wide[0], wide[1], rnd(seed, i + 23)) * lerp(grow[0], grow[1], easeOut3(Math.min(1, l * 1.6)));
      kjPut('veSplash', pxFacing(add3(at, [Math.cos(a) * out * s, Math.sin(a) * out * s, up * s - fall * s * s / 2]), w, w * tall, (rnd(seed, i + 33) - 0.5) * 1.6, 0.3), { dark: look.dark, main: look.main, hot: look.hot, alpha, gone: clampJ((l - 0.45) / 0.55, 0, 1) });
    }
  }
  /** The liquid's drops, thrown and falling. */
  function veDrops(at, ms, seed, look, n, { speed = 4.5, size = 0.2, life = 400, low = 0.1, delay = 0, from = 0.1 } = {}) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.6, 1.2, rnd(seed, i + 43)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 53, low), p = add3(at, add3(mul3(d, from + speed * lerp(0.5, 1, rnd(seed, i + 63)) * s), [0, 0, -5 * s * s])), w = size * fx.grown(size, 6, p, 4) * (1 - l * 0.6);
      veCard('veDrop', pxFacing(p, w, w * 1.5, i * 2.1 + s * 5, 0.05), i % 3 ? look.main : look.hot, Math.min(1, (1 - l) * 3), 2, 2, i % 4);
    }
  }
  /** A burst of it (Pine_3P_DestroyedSplat): dark at its edge, its colour, pale in the middle. */
  function veBurst(at, w, turn, look, l, lift = 0.35) { for (const [k, tint] of [[1.08, look.dark], [1, look.main], [0.66, look.hot]]) veCard('veBurst', pxFacing(at, w * k, w * k, turn, lift + (1.08 - k) * 0.4), tint, 1, 4, 4, l * 14); }
  /** Pale smoke pulled up off him. */
  function veSmoke(at, ms, seed, n, { wide = 1.2, up = 0.6, life = 1000, delay = 0, tint = VE_OWN.smoke, alpha = 0.6, out = 0.3 } = {}) {
    for (let i = 0; i < n; i++) { const l = lifeOf(ms, delay + i * 40, life * lerp(0.8, 1.1, rnd(seed, i + 73))); if (l < 0) continue; const a = rnd(seed, i + 83) * 6.283, w = wide * lerp(0.6, 1.25, l); veCard('vePuff', pxFacing(add3(at, [Math.cos(a) * out, Math.sin(a) * out, 0.4 + up * l]), w * (i % 2 ? -1 : 1), w * 1.25, 0, 0.1), tint, alpha * omKeys([[0, 0], [0.2, 1], [1, 0]], l), 1, 1, 0); }
  }
  /** A device of his that is switched off: orange sparks, and two broken circles on the floor that flicker. */
  function veOff(at, t, seed, r, size = 1) {
    const n = Math.floor(t / 200);
    for (let i = n - 2; i <= n; i++) for (let j = 0; j < 4; j++) { const own = lerp(200, 500, rnd(seed + i, j)), l = lifeOf(t, i * 200, own); if (l < 0) continue; const s = l * own / 1000, d = kyDir(seed + i, j + 5, 0.2), v = add3(mul3(d, 3), [0, 0, -8 * s]), p = add3(at, add3(mul3(d, 3 * s + 0.1), [0, 0, 0.2 * size - 4 * s * s])); kyStrip('veStreak', p, normJ(v), 0.35 * size * fx.grown(0.35, 9, p, 4), 0.06 * fx.grown(0.06, 2.5, p, 4), VE_OWN.spark, 1 - l); }
    const w = 2 * r * fx.grown(2 * r, 40, at, 3); for (let i = 0; i < 2; i++) if (rnd(seed, Math.floor(t / 90) + i * 7) > 0.18) pxGlow('veArcs', pxFlat(at, w * (1 - i * 0.28), t / 1400 * (i ? -1 : 1), 0.07), i ? [1, 0.4, 0.05] : [1, 0.62, 0.12], 0.95);
  }
  /** A body on the page: its feet, its size, its figure's own radius. */
  const veBody = mid => { const p = pxPawn(mid); return { ...p, r: p.out - 0.12 }; };

  // Crosscut.
  /** His cone standing: its liquid, the stain under it, drops climbing off it. `cut` is where its top is open (the model's own height), `s` its size. */
  function veCone(g, look, t, k, cut, { s = 1, dim = 0, stain = 1 } = {}) {
    const turned = unrealAxes([0, g.yaw, 0]), c = t / 1000;
    if (stain > 0.01) kjPut('veStain', pxFlat(g.at, VETO.cone.stain * Math.sqrt(k) * 1.15, g.yaw * -DEG + c * 0.12, 0.045), { dark: look.stain.dark, main: mixv(look.stain.main, [0.12, 0.12, 0.14], dim * 0.6), hot: mixv(look.stain.hot, [0.3, 0.3, 0.32], dim * 0.6), alpha: stain, gone: 0 });
    if (s > 0.02) fdPut('veCone', turned, [VETO.cone.size * k * s, VETO.cone.size * k * s, VETO.cone.size * k * Math.min(1, s * 1.1)], add3(g.at, [0, 0, 0.02]), veGoop(VE_OWN.cone, { edge: look.foe ? look.goop.edge : [0.3, 0.32, 0.06], inner: dim ? [0.2, 0.18, 0.2] : VE_OWN.warm, deep: dim ? [0.03, 0.03, 0.06] : VE_OWN.violet, mid: g.at, hole: cut, clock: c }));
  }
  /** Crosscut: the shuriken to the floor, the cone it turns into; used, strips wind round him, 0.8 s later he stands on the cone, which swallows
   *  itself. Shot, it blows up into a bubble; called back, it runs out over the floor; he dies, it only sparks. */
  function drawCrosscut3d(g) {
    const t = now.t, look = VE_SIDE[g.side], seed = seedOf(`veto:${g.effect}`), P = VETO.cone; if (t < g.launch || t > g.end + 1200) return;
    // The throw.
    if (t < g.shown + 200) {
      const from = add3(g.hand, [0, 0, 0.45]), at = m => lerp3(from, g.at, clampJ((m - g.launch) / Math.max(g.shown - g.launch, 1), 0, 1)), points = [], halves = [], tip = Math.min(t, g.shown), back = Math.max(g.launch, t - 200);
      if (tip > back + 4) { for (let i = 0; i <= 24; i++) { const q = at(lerp(tip, back, i / 24)); points.push(q); halves.push(0.05 * fx.grown(0.05, 4, q, 8)); } fx.ribbon('veTrail', points, halves, { dark: look.goop.dark, main: look.goop.main, hot: look.goop.hot, alpha: 0.95, clock: t / 300, long: 3, fade: 1 }); }
      if (t < g.shown) { const q = at(t), k = fx.grown(0.3, 15, q, 5) * 0.0018; fdPut('veStar', turnAbout(unrealAxes([25, g.yaw, 15]), t / 40), [k, k, k * 0.8], q, veGoop(VE_OWN.cone, { edge: look.goop.edge, clock: t / 500 })); }
    }
    const on = t - g.shown; if (on < 0) return;
    const k = fx.grown(1.26, 34, g.at, 3), jump = [...g.jumps].reverse().find(j => t >= j.t), use = jump ? t - jump.t : -1, off = g.off.some(([a, b]) => t >= a && t < b), over = t - g.end;
    let cut = omKeys([[0, 33], [200, 33], [420, 27], [640, 16], [880, P.cut]], on), s = omKeys([[0, 0.05], [60, 0.05], [160, 1.18], [260, 0.95], [380, 1]], on), stain = clampJ(on / 400, 0, 1);
    if (use >= 0) {
      cut = omKeys([[0, P.cut], [580, 6], [1070, 4], [1360, 0.2]], use); s *= omKeys([[0, 1], [80, 1.12], [300, 1], [900, 1.12], [1360, 1.25]], use); stain *= 1 - clampJ((use - 1200) / 400, 0, 1);
      if (jump.stays && use > 1620) { const again = use - 1620; cut = omKeys([[0, 33], [300, 24], [600, P.cut]], again); s = clampJ(again / 200, 0.05, 1); stain = clampJ(again / 300, 0, 1); }
      else if (use >= 1360) s = 0;
    }
    if (over < 0) {
      veCone(g, look, t, k, cut, { s, dim: off ? 1 : 0, stain });
      if (on < 700) { veSplash(add3(g.at, [0, 0, 0.3]), on, seed, look.goop, { n: 2, wide: [1.5, 1.65], tall: 0.92, up: 2.5, fall: 8 }); }
      if (!off && use < 0 && on > 800) { const n = Math.floor(on / 480); for (let i = n - 2; i <= n; i++) { const l = lifeOf(on, i * 480, 1050); if (l >= 0 && i > 1) { const a = rnd(seed, i) * 6.283, w = 0.5 * Math.sqrt(k) * omKeys([[0, 0.1], [0.4, 0.94], [1, 0.5]], l); kjPut('veSplash', pxFacing(add3(g.at, [Math.cos(a) * 0.22, Math.sin(a) * 0.22, (0.5 + 0.55 * l) * k]), w, w * 1.3, a, 0.1), { ...veLiquid(VE_OWN.cone), alpha: 0.9, gone: clampJ((l - 0.4) / 0.6, 0, 1) }); } } }
      if (off) veOff(add3(g.at, [0, 0, 0.05]), t, seed, 0.62);
      else if (use < 0) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.45 * k]), 0.7 * k, 0.7 * k, 0, 0.1), [2.4, 1.9, 0.9], 0.35 * clampJ((on - 800) / 300, 0, 1));
    }
    if (jump && use < 2700) veJump(g, jump, use, look, seed + jump.t % 97, t);
    if (over < 0 || over > 1100) return;
    // How it goes.
    if (g.how === 'shot') {
      let l = lifeOf(over, 0, 600);
      if (l >= 0) { const w = P.size * k * 1.1; fdPut('veBlown', unrealAxes([0, g.yaw, 0]), [w * omKeys([[0, 0.7], [0.2, 1.64], [0.54, 1.04], [1, 2.35]], l), w * omKeys([[0, 0.65], [0.2, 1.17], [0.54, 1.92], [1, 1.31]], l), w * omKeys([[0, 1.22], [0.2, 1.5], [0.54, 1.36], [1, 1.7]], l)], g.at, veGoop(VE_OWN.cone, { edge: look.goop.edge, mid: g.at, inner: [0.4, 0.9, 1], deep: [0.05, 0.3, 0.5], gone: clampJ((l - 0.3) / 0.6, 0, 0.95), clock: t / 400 })); }
      l = lifeOf(over, 0, 140); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.5]), 3.4, 3.4, 0, 0.6), [2, 6, 5], 0.8 * (1 - l));
      l = lifeOf(over, 50, 900); if (l >= 0) kjPut('veSplat', pxFlat(g.at, 4 * omKeys([[0, 0.4], [0.2, 0.95], [1, 1]], l), seed, 0.05), { ...veLiquid(look.stain), alpha: 1 - clampJ((l - 0.6) / 0.4, 0, 1), gone: clampJ((l - 0.35) / 0.65, 0, 1) });
      veSplash(add3(g.at, [0, 0, 0.5]), over - 138, seed, look.goop, { n: 2, wide: [2.2, 2.8], up: 1, fall: 4, grow: [1, 0.6] }); veDrops(add3(g.at, [0, 0, 0.4]), over, seed, look.goop, 12, { speed: 7, size: 0.3, life: 600 });
      l = lifeOf(over, 160, 260); if (l >= 0) veBurst(add3(g.at, [0, 0, 0.6]), 2.6, seed, look.goop, l); veSmoke(g.at, over, seed, 3, { wide: 1.6 });
    } else if (g.how === 'recalled') {
      const l = lifeOf(over, 0, 800); if (l >= 0) kjPut('veStain', pxFlat(g.at, P.stain * 1.15, g.yaw * -DEG + t / 1000 * 0.12, 0.045), { ...veLiquid(look.stain), alpha: 1, gone: l });
      veSplash(add3(g.at, [0, 0, 0.2]), over, seed, look.goop, { n: 2, wide: [1, 1.3], life: 500 });
    }
  }
  const veLiquid = look => ({ dark: look.dark, main: look.main, hot: look.hot });
  /** One jump, `ms` after he pressed: what plays on the cone, round him where he was, and round him where he comes out. */
  function veJump(g, j, ms, look, seed, t) {
    const c = t / 1000, home = j.path.length ? veBody(pathAt(j.path, t)) : null;
    // On the cone: a pop, the light cone, the night behind it.
    let l = lifeOf(ms, 0, 120); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.6]), 2.6 * (1.3 - l), 2.6 * (1.3 - l), 0, 0.4), VE_OWN.light, 0.7);
    veSplash(add3(g.at, [0, 0, 0.6]), ms, seed, look.goop, { wide: [1.6, 1.7], up: 2.9, fall: 10, life: 700 });
    const beam = (at, size, age, life, alpha = 1) => { const b = lifeOf(age, 0, life); if (b < 0) return; const a = alpha * omKeys([[0, 0], [0.1, 1], [0.56, 1], [1, 0]], b); fdBacking(add3(at, [0, 0, 1.1]), 1.25 * size, VE_OWN.night, 0.75 * a); fdPut('veBeam', turnAbout(FLAT, seed), [0.0065 * size * 1.3, 0.0065 * size * 1.3, 0.0258], at, { tint: look.foe ? [1, 0.5, 0.45] : [0.4, 0.95, 1], alpha: a, clock: c * 1.4 }); };
    beam(g.at, 1, ms, 1250); fdShadow(g.at, 1.5, VE_OWN.night, 0.6 * (1 - clampJ(ms / 1250, 0, 1))); veSmoke(g.at, ms, seed, 3, { wide: 1.3 });
    // Round him, until he is gone.
    if (home) {
      const { feet, k, r } = home, w = Math.max(1, r / 0.42), at = add3(feet, [0, 0, 0.14]);
      l = lifeOf(ms, 0, 1000);
      if (l >= 0 && ms < 960) for (const [key, turn] of [['veWrapA', 0], ['veWrapB', Math.PI]]) fdPut(key, turnAbout(FLAT, turn + ms / 420), [0.0026 * w, 0.0026 * w, 0.0036 * k], at, veGoop(look.goop, { mid: feet, from: omKeys([[0, 0], [0.55, 0], [1, 0.95]], l), to: omKeys([[0, 0], [0.4, 1.05], [1, 1.05]], l), clock: c }));
      l = lifeOf(ms, 200, 700);
      if (l >= 0) for (const [key, turn] of [['veSpiralA', 0.6], ['veSpiralB', 3.7]]) { const wide = lerp(0.35, 0.9, easeOut3(l)) * w / 39; fdPut(key, turnAbout(FLAT, turn - ms / 300), [wide, wide, 0.0196 * k], feet, veGoop(look.goop, { mid: feet, from: clampJ(l * 1.5 - 0.5, 0, 1), to: clampJ(l * 2.2, 0, 1.05), clock: c })); }
      l = lifeOf(ms, 100, 600); if (l >= 0) { const s = 0.02 * w * omKeys([[0, 0.05], [0.5, 1.3], [1, 0.02]], l); fdPut('veCone', turnAbout(FLAT, seed), [s, s, s * 0.6], feet, veGoop(VE_OWN.cone, { edge: look.goop.edge, inner: VE_OWN.warm, deep: VE_OWN.violet, mid: feet, hole: 12, clock: c })); }
      l = lifeOf(ms, 0, 800); if (l >= 0) kjPut('veStain', pxFlat(feet, 2.1 * w, seed + c, 0.05), { ...veLiquid(look.stain), alpha: omKeys([[0, 0], [0.22, 1], [0.85, 1], [1, 0]], l), gone: 0 });
      beam(feet, 0.9 * w, ms, 800, 0.8); veSplash(add3(feet, [0, 0, 0.8 * k]), ms - 60, seed + 4, look.goop, { n: 2, wide: [1.1, 1.3], up: 2.7, fall: 2, life: 560 });
    }
    // Where he comes out.
    const come = t - j.at + 22;
    if (come >= 0 && j.after.length) {
      const { feet, k, r } = veBody(pathAt(j.after, t)), w = Math.max(1, r / 0.42), base = [g.at[0], g.at[1], Math.min(feet[2], g.at[2] + 0.3)];
      l = lifeOf(come, 0, 110); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(feet, [0, 0, 1]), 2.8, 2.8, 0, 0.6), VE_OWN.light, 0.8 * (1 - l));
      l = lifeOf(come, 0, 1300);
      if (l >= 0) for (const [key, turn] of [['veSpiralA', 0], ['veSpiralB', 3.14]]) { const wide = lerp(0.3, 1.35, easeOut3(l)) * w / 39; fdPut(key, turnAbout(FLAT, turn + come / 260), [wide, wide, omKeys([[0, 2.58], [0.4, 0.95], [1, 1.1]], l) / 116 * k], add3(base, [0, 0, 1.0 * l - 1.6 * l * l * 0.6]), veGoop(look.goop, { mid: feet, from: clampJ(l * 1.9 - 0.75, 0, 1.05), to: 1.05, clock: c, gone: clampJ((l - 0.6) * 2, 0, 0.9) })); }
      veSplash(add3(feet, [0, 0, 0.7]), come, seed + 9, look.goop, { n: 2, wide: [1.6, 1.8], life: 700 }); veDrops(add3(feet, [0, 0, 0.8]), come, seed, look.goop, 10, { speed: 5, size: 0.26, life: 600 }); veSmoke(base, come, seed + 2, 3, { wide: 1.4 });
    }
  }

  // Chokehold.
  /** The floor inside the trap's reach, on the map's own heights. */
  const veFloor = g => tjFloor(g, 'waveGeo', [1, 0, 0], -7, 7, 7, 0.7, () => g.at[2], (a, b) => [a / 14 + 0.5, b / 14 + 0.5]);
  const veVec = (look, key, more) => Object.assign((look['v' + key] ??= { dark: new THREE.Vector3(...look.stain.dark), main: new THREE.Vector3(...look.stain.main), hot: new THREE.Vector3(...look.stain.hot) }), more);
  /** The core of the trap, its size in metres across the middle. */
  const veCore = (key, turned, s, at, look, more = {}) => fdPut(key, turned, s, at, { rim: look.rim, heat: 0, gone: 0, clock: 0, ...more });
  /** The rope from the core to who is caught: it whips out, then hangs with a slow sway, and snaps back at the end. */
  function veRope(from, to, on, left, seed, look, c) {
    const reach = left < 0 ? 1 - clampJ((-left - 120) / 200, 0, 1) : omKeys([[0, 0], [100, 0.55], [350, 1]], on), sway = left < 0 ? omKeys([[0, 0], [55, 1.41], [290, -0.72], [500, 0]], -left) : omKeys([[0, 0.72], [200, 0.91], [430, -1.03], [570, 0.53], [1000, 0.12]], on);
    if (reach < 0.02) return;
    const d = sub3(to, from), long = Math.hypot(...d), side = normJ(crossJ(d, [0, 0, 1])), points = [], halves = [];
    for (let i = 0; i <= 24; i++) {
      const f = i / 24 * reach, bow = Math.sin(Math.PI * f), wave = Math.sin(f * 9 - c * 5 + seed) * 0.07 * bow;
      const q = add3(add3(from, mul3(d, f)), add3(mul3(side, bow * (0.3 * sway + wave)), [0, 0, -0.22 * bow * Math.min(1, long / 4) + 0.12 * bow * sway])); points.push(q); halves.push(VETO.trap.rope * lerp(1.25, 0.85, f) * fx.grown(0.18, 5, q, 4));
    }
    fx.ribbon('veRope', points, halves, { dark: look.goop.dark, main: look.goop.main, hot: look.goop.hot, alpha: 1, clock: c * 0.8, long: Math.max(1, long * 0.5), fade: 0 });
  }
  /** Chokehold: the spiky pod bounces to rest, bursts open into a small cage round a core, and turns nearly invisible. An enemy near in its sight
   *  sets it off: half a second of spikes, then a wave of liquid to 6.6 m and a rope to everyone it caught, for four and a half seconds. */
  function drawChokehold3d(g) {
    const t = now.t, look = VE_SIDE[g.side], seed = seedOf(`veto:${g.effect}`), P = VETO.trap, c = t / 1000; if (t < g.launch || t > g.end + 1300) return;
    if (t < g.land + 420 && g.track.length > 1) {
      const tip = Math.min(t, g.land), from = Math.max(g.launch + 60, t - 400);
      if (tip > from + 8) { const points = [], halves = []; for (let i = 0; i <= 24; i++) { const q = pathAt(g.track, lerp(tip, from, i / 24)); points.push(q); halves.push(0.065 * fx.grown(0.065, 4, q, 7)); } fx.ribbon('veTrail', points, halves, { dark: look.goop.dark, main: mixv(look.goop.main, [0.75, 0.7, 0.2], 0.35), hot: VE_OWN.yellow, alpha: 0.95, clock: c * 2, long: 3, fade: 1 }); }
      if (t < g.land) {
        const { p, d } = boltAt(g, Math.max(t, g.track[0][0])), k = fx.grown(0.2, 17, p, 6), x = normJ(crossJ(Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], d)), f = turnAbout([x, crossJ(d, x), d], t / 90);
        fdPut('vePodShell', f, 0.01 * k, p, { lamp: VE_OWN.yellow, rim: look.rim, lit: 1, gone: 0 }); veCore('vePodCore', f, 0.0095 * k, p, look, { clock: c, heat: 0.3 }); pxGlow('pxSoft', pxFacing(p, 0.6 * k ** 0.6, 0.6 * k ** 0.6, 0, 0.05), [3, 2.8, 1], 0.55);
      }
    }
    const on = t - g.land; if (on < 0) return;
    const hold = g.hold ? t - g.hold : -1, wind = g.wind ? t - g.wind : -1, off = g.off.some(([a, b]) => t >= a && t < b), heart = add3(g.at, [0, 0, 0.13]), over = t - g.end, k = fx.grown(0.42, 26, g.at, 3.2);
    // The landing: a burst, two tendrils, the stain that draws back into it, the cage out of it.
    if (on < 2400 && (over < 0 || hold >= 0)) {
      let l = lifeOf(on, 20, 110); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.3]), lerp(1.4, 2.1, l), lerp(1.4, 2.1, l), 0, 0.3), [4, 3.8, 1.4], 0.8 * (1 - l));
      veSplash(add3(g.at, [0, 0, 0.35]), on, seed, look.goop, { n: 1, wide: [1.1, 1.2], tall: 1.28, up: 2, life: 500 }); veDrops(g.at, on, seed, look.goop, 8, { speed: 4.5, size: 0.2, life: 320, low: 0.3 });
      l = lifeOf(on, 0, 1500); if (l >= 0) for (let i = 0; i < 2; i++) fdPut('veTendril', turnAbout(FLAT, seed + i * 3.1 + l * 2), [0.0048 * k, 0.0062 * k * (1 - i * 0.2), 0.0066 * k * (1 - i * 0.18)], g.at, veGoop(look.goop, { mid: g.at, to: omKeys([[0, 0.31], [0.2, 0.91], [0.4, 0.94], [0.8, 0.43], [1, 0]], l), clock: c }));
      l = lifeOf(on, 50, 2250); if (l >= 0) kjPut('veStain', pxFlat(g.at, 1.96 * omKeys([[0, 0.56], [0.15, 0.99], [0.55, 0.94], [0.77, 0.19], [1, 0.05]], l), seed, 0.05), { ...veLiquid(look.stain), alpha: 1, gone: 0 });
      if (on < 2200) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.2]), 1.35, 1.35, 0, 0.2), look.foe ? [3, 0.4, 0.4] : [2.4, 2.3, 0.9], 0.4 * (1 - on / 2200));
    }
    if (hold < 0 && over < 0) {
      kjPut('veCrack', pxFlat(g.at, 0.7 * Math.sqrt(k), seed, 0.05), { tint: [0.16, 0.11, 0.07], alpha: 0.95 * clampJ(on / 400, 0, 1) });
      if (on > 1000) {
        const armed = g.armed ? clampJ((t - g.armed) / 250, 0, 1) : 0, solid = wind >= 0 || off ? 1 : 1 - armed, form = clampJ((on - 1000) / 600, 0, 1), turned = turnAbout(FLAT, seed + 1.66 * form * (2 - form)), s = 0.006 * k, core = add3(g.at, [0, 0, 0.12 * k]), young = clampJ((on - 1250) / 250, 0.02, 1);
        if (solid > 0.02) {
          const burst = wind >= 0 ? clampJ(wind / 200, 0, 1) : 0;
          if (burst < 1) fdPut('veCage', turned, s * (1 + 1.5 * burst), g.at, { lamp: off ? [0.2, 0.2, 0.2] : VE_OWN.yellow, rim: off ? [0.25, 0.12, 0.05] : look.rim, lit: 1, gone: Math.max(1 - form, wind >= 0 ? burst * 0.95 : 0.9 * armed * (off ? 0 : 1)) });
          if (on > 1250) veCore('veCore', turned, [0.005 * k * young, 0.005 * k * young, 0.005 * k * lerp(3.5, 1, young)], core, look, { clock: wind >= 0 ? c * 6 : c, heat: off ? 0 : wind >= 0 ? 0.6 : 0.15 });
        }
        // Armed: only its outline and the light of the core through it.
        if (armed > 0 && wind < 0 && !off) { fdPut('veGhost', turned, s * 1.03, g.at, { tint: look.line, alpha: 0.95 * armed, clock: c * 0.5, body: 0.14 }); fdPut('veGhostCore', turned, 0.005 * k, core, { tint: look.line, alpha: 0.8 * armed, clock: c, body: 0.35 }); }
        if (off) veOff(add3(g.at, [0, 0, 0.05]), t, seed, 0.4, 0.8);
      }
    }
    // Set off: spikes and arms of yellow light over a dark patch.
    if (wind >= 0 && wind < P.wind && over < 0) {
      const l = lifeOf(wind, 0, 460), s = 0.012 * omKeys([[0, 0.02], [0.23, 0.94], [1, 1.15]], Math.max(l, 0)) * Math.sqrt(k); fdShadow(g.at, 1.5, [0.02, 0.02, 0.05], 0.85 * Math.min(1, wind / 60));
      if (l >= 0) { fdPut('veSpikes', turnAbout(FLAT, seed), s, add3(g.at, [0, 0, 0.15]), { tint: VE_OWN.yellow, dark: look.rim, alpha: 1, gone: clampJ((l - 0.72) / 0.28, 0, 1) }); fdPut('veSweep', turnAbout(FLAT, seed + l * 2.4), 0.0085 * Math.sqrt(k) * lerp(0.5, 1.25, l), add3(g.at, [0, 0, 0.03]), { tint: VE_OWN.yellow, dark: look.rim, alpha: 1, gone: clampJ((l - 0.75) / 0.25, 0, 1) }); }
      for (let i = 0; i < 9; i++) { const q = lifeOf(wind, 0, lerp(280, 440, rnd(seed, i + 90))); if (q < 0) continue; const d = kyDir(seed, i + 95, 0.1), w = 0.3 * (1 - q * 0.5) * Math.sqrt(k); veCard('veShard', pxFacing(add3(heart, mul3(d, 0.35 + 1 * easeOut3(q))), w, w * 1.3, i + q * 3, 0.05), [0.2, 0.22, 0.27], Math.min(1, (1 - q) * 3), 2, 2, i % 4); }
      const pop = lifeOf(wind, 0, 130); if (pop >= 0) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.4 + pop]), 1.6 * (1 - pop * 0.5), 1.6 * (1 + pop * 1.5), 0, 0.3), VE_OWN.light, 0.85 * (1 - pop)); pxGlow('pxStar', pxFacing(heart, 1.4, 1.4, seed + wind / 200, 0.3), VE_OWN.light, 0.6);
      stage.mark({ at: g.at, r: P.reach * clampJ(wind / 300, 0.02, 1), tint: look.line, alpha: 0.6 * clampJ(wind / 100, 0, 1), width: 0.1, trail: 0.5 });
    }
    if (hold >= 0) {
      const last = t - g.end, left = g.end - t;
      // The wave over the floor and the ring of liquid standing on its front.
      if (hold < 1000) {
        const l = hold / 1000, r = P.reach * omKeys([[0, 0.05], [200, 0.785], [400, 0.95], [900, 1]], hold), a = omKeys([[0, 0.9], [0.5, 1], [1, 0]], l);
        pxShape('veWave', veFloor(g), veVec(look, 'wave', { front: r / 7, alpha: a, clock: c }), add3(g.at, [0, 0, 0.05]));
        for (const key of ['veRingA', 'veRingB']) fdPut(key, turnAbout(FLAT, l * 0.8), [r / 65.2, r / 65.2, 0.0072 * omKeys([[0, 0.13], [0.14, 0.43], [0.43, 0.82], [1, 1]], l) * 1.2], add3(g.at, [0, 0, 0.3]), veGoop(look.goop, { mid: g.at, gone: omKeys([[0, 0.25], [0.3, 0.42], [1, 1]], l), clock: c * 2 }));
        stage.mark({ at: g.at, r, tint: look.line, alpha: a, width: 0.22, trail: 1 });
      }
      if (last < 0) {
        const beat = 1 + 0.12 * Math.sin(c * 14), s = 0.0055 * k * beat; fdShadow(g.at, 1, [0.02, 0.02, 0.05], 0.75); veCore('veCore', turnAbout(FLAT, c * 1.5), s, heart, look, { clock: c * 4, heat: 0.45 }); pxGlow('pxSoft', pxFacing(heart, 0.9 * k ** 0.5, 0.9 * k ** 0.5, 0, 0.2), [3.4, 3, 1.1], 0.6);
        const n = Math.floor(hold / 125); for (let i = n - 2; i <= n; i++) { const l = lifeOf(hold, i * 125, 350); if (l >= 0) pxGlow('veHalo', pxFlat(g.at, lerp(1.2, 0.5, l) * k ** 0.5, 0, 0.07), look.line, 0.7 * Math.sin(Math.PI * l)); }
        const m = Math.floor(hold / 420); for (let i = m - 2; i <= m; i++) veSmoke(heart, hold - i * 420, seed + i, 1, { wide: 0.7, up: 0.8, alpha: 0.5, tint: look.foe ? [1, 0.6, 0.6] : VE_OWN.smoke });
        if (hold > 700) stage.mark({ at: g.at, r: 4.75, tint: look.line, alpha: 0.4 * Math.min(1, (hold - 700) / 300, left / 200), width: 0.07 });
      } else {
        const l = lifeOf(last, 0, 700); if (l >= 0) { pxShape('veWave', veFloor(g), veVec(look, 'wave', { front: 0.94, alpha: (1 - l) * 0.8, clock: c }), add3(g.at, [0, 0, 0.05])); for (const key of ['veRingA', 'veRingB']) fdPut(key, FLAT, [0.105, 0.105, 0.009], add3(g.at, [0, 0, 0.3]), veGoop(look.goop, { mid: g.at, gone: lerp(0.5, 1, l), clock: c * 2 })); }
        const f = lifeOf(last, 0, 260); if (f >= 0) veCore('veCore', FLAT, 0.0055 * k * (1 + f), heart, look, { heat: 0.8, gone: f }); veDrops(heart, last, seed, look.goop, 8, { speed: 5, size: 0.22 });
      }
      for (const w of g.who) {
        if (t < w.from || t > w.to + 500 || !w.path.length) continue;
        const { feet, k: q, r } = veBody(pathAt(w.path, Math.min(t, w.to))), age = t - w.from, done = w.to - t, own = seedOf(String(w.who)), shin = add3(feet, [0, 0, 0.3 * q]);
        veRope(heart, shin, age, done, own, look, c);
        const s = 0.072 * r * omKeys([[0, 1.8], [180, 0.95], [260, 1]], age), gone = done < 0 ? clampJ(-done / 350, 0, 0.98) : clampJ(1 - age / 120, 0, 0.9);
        fdPut('veWrap', turnAbout(FLAT, own + c * 0.6), [s, s, s * 0.75], shin, veGoop(look.goop, { mid: feet, gone, clock: c }));
        if (done > 0) { fdPut('veWrap', turnAbout(FLAT, own + 2 - c * 0.5), [s * 0.96, s * 0.96, s * 0.6], add3(feet, [0, 0, 0.95 * q]), veGoop(look.goop, { mid: feet, gone, clock: c })); fdShadow(feet, 1.1 * r / 0.45, [0.02, 0.02, 0.06], 0.6); }
        if (age < 500) veSplash(add3(shin, [0, 0, 0.3]), age, own, look.goop, { n: 1, wide: [1, 1.2], life: 450 });
      }
      return;
    }
    // Shot, or called back.
    if (over < 0) return;
    if (g.how === 'shot') {
      let l = lifeOf(over, 0, 500); if (l >= 0) veCore('veCore', FLAT, 0.005 * k * omKeys([[0, 1], [0.5, 1.6], [0.78, 5], [1, 6]], l), heart, look, { heat: 0.7, gone: clampJ((l - 0.35) / 0.6, 0, 1), clock: c * 6 });
      l = lifeOf(over, 350, 120); if (l >= 0) pxGlow('pxSoft', pxFacing(heart, 2.4, 2.4, 0, 0.4), VE_OWN.light, 0.8 * (1 - l)); l = lifeOf(over, 350, 280); if (l >= 0) veBurst(heart, 2.2, seed, look.goop, l);
      l = lifeOf(over, 350, 850); if (l >= 0) kjPut('veSplat', pxFlat(g.at, 2.3, seed, 0.05), { ...veLiquid(look.stain), alpha: 1, gone: clampJ((l - 0.3) / 0.7, 0, 1) }); veDrops(heart, over - 330, seed, look.goop, 10, { speed: 6, size: 0.25, life: 500 }); veSmoke(g.at, over - 350, seed, 1, { wide: 1.2 });
    } else if (g.how === 'recalled') { const l = lifeOf(over, 0, 420); if (l >= 0) { fdPut('veCage', turnAbout(FLAT, seed), 0.006 * k, g.at, { lamp: VE_OWN.yellow, rim: look.rim, lit: 1, gone: l }); veSplash(add3(g.at, [0, 0, 0.2]), over, seed, look.goop, { wide: [0.8, 0.9], life: 420 }); } }
  }

  // Interceptor.
  /** Interceptor: a ball flies out and stops in the air, grows into a plated pod in its bubble; set to work, its shells burst open round the core
   *  and it shoots what it sees out of the air for nine seconds, a blue and a yellow streak each time. */
  function drawInterceptor3d(g) {
    const t = now.t, look = VE_SIDE[g.side], seed = seedOf(`veto:${g.effect}`), P = VETO.pod, c = t / 1000; if (t < g.launch || t > g.end + 900) return;
    const long = Math.max(g.up - g.launch, 1);
    if (t < g.up + 250 && long > 60) {
      const at = m => lerp3(g.out, g.at, clampJ((m - g.launch) / long, 0, 1)), tip = Math.min(t, g.up), back = Math.max(g.launch, t - 250), points = [], halves = [];
      if (tip > back + 4) { for (let i = 0; i <= 24; i++) { const q = at(lerp(tip, back, i / 24)); points.push(q); halves.push(0.13 * fx.grown(0.13, 5, q, 4)); } fx.ribbon('veTrail', points, halves, { dark: look.goop.dark, main: look.streak, hot: look.goop.hot, alpha: 0.95, clock: c * 2, long: 2, fade: 1 }); }
      if (t < g.up) { const q = at(t), k = fx.grown(0.23, 13, q, 4); veCore('veOrb', turnAbout(FLAT, t / 80), 0.0025 * k, q, look, { clock: c * 3, heat: 0.4 }); }
    }
    const on = t - g.up; if (on < 0) return;
    const over = t - g.end, k = fx.grown(0.6, 26, g.at, 3), run = g.active != null ? t - g.active : -1, off = g.off.some(([a, b]) => t >= a && t < b), ground = floorOfPod(g);
    if (over < 0) {
      // Where it hangs: its shadow on the floor under it, a thin line down.
      if (ground != null) { const foot = [g.at[0], g.at[1], ground]; fdShadow(foot, 0.4 * k, [0.02, 0.03, 0.06], 0.6 * Math.min(1, on / 300)); kyStrip('veThread', [g.at[0], g.at[1], g.at[2] - 0.3 * k], [0, 0, -1], Math.max(g.at[2] - 0.3 * k - ground, 0.05), 0.05 * fx.grown(0.05, 1.8, foot, 5), look.line, 0.5 * Math.min(1, on / 500)); }
      const grow = on >= P.form ? 1 : (on / P.form) ** 2.2, turned = turnAbout(FLAT, seed + c * 0.15);
      if (on < 700) {
        for (const [i, r] of [[0, 0, 0], [-0.1, 0.6, -0.65], [0.25, 0, 0.3], [0.7, 0.3, -0.25]].entries()) { const l = lifeOf(on, i * 40, 500); if (l >= 0) fdPut('veSwipe', turnAbout(unrealAxes(r.map(v => v * 360)), l * 5), 0.024 * k, g.at, veGoop(look.goop, { mid: g.at, from: omKeys([[0, 0], [0.47, 0.1], [1, 1]], l), to: omKeys([[0, 0], [0.4, 1], [1, 1.05]], l), clock: c })); }
        let l = lifeOf(on, 40, 400); if (l >= 0) { const w = 1.3 * omKeys([[0, 0.02], [0.23, 1.97], [1, 0.3]], l); pxGlow('pxSoft', pxFacing(g.at, w, w, 0, 0.3), look.glow, 0.45); } l = lifeOf(on, 400, 140); if (l >= 0) pxGlow('pxSoft', pxFacing(g.at, 1.4 * (1 + l * 1.6), 1.4 * (1 - l * 0.6), 0, 0.4), look.glow, 0.8 * (1 - l)); veSmoke(add3(g.at, [0, 0, -0.4]), on - 300, seed, 1, { wide: 1 });
      }
      if (run < 0) {
        const sway = 1 + 0.02 * Math.sin(c * 2.2);
        fdPut('vePod', turned, P.size * k * Math.max(grow, 0.02) * sway, g.at, { lamp: off ? [0.22, 0.2, 0.2] : VE_OWN.yellow, rim: off ? [0.2, 0.1, 0.05] : mul3(look.rim, 0.7), lit: 1, gone: 0 }); veCore('vePodHeart', turned, P.size * k * Math.max(grow, 0.02) * 0.98, g.at, look, { clock: c, heat: off ? 0 : 0.35 });
        const b = clampJ((on - 300) / 300, 0, 1); if (b > 0) fdPut('veBubble', FLAT, 0.1 * P.bubble * k * lerp(0.85, 1, b), g.at, { tint: look.rim, alpha: 0.9 * b, clock: c * 0.3, body: 0.1 });
        if (!off && on > 500) { fdPut('veRays', turnAbout(FLAT, c * 0.5), 0.024 * k, g.at, { tint: [1, 0.95, 0.6], alpha: 0.35, clock: c * 0.4 }); for (let i = 0; i < 3; i++) { const l = ((c * 0.8 + i / 3) % 1), n = Math.floor(c * 0.8 + i / 3), p = add3(g.at, mul3(kyDir(seed + n, i, -1), 0.6 * k * l)); pxEmber(p, 0.03, Math.sin(Math.PI * l)); } }
        if (off) { for (let i = 0; i < 1; i++) veOff(add3(g.at, [0, 0, -0.32 * k]), t, seed, 0.42 * k, 1.1); const l = (t % 750) / 400; if (l < 1) pxGlow('pxStar', pxFacing(g.at, 1.5 * k, 1.5 * k, 0, 0.3), [4, 1.6, 0.6], 0.6 * (1 - l)); }
      } else {
        const lit = { lamp: [1, 0.85, 0.2], rim: look.rim, lit: 1, gone: 0 }, s1 = 0.0085 * k * 1.15 * omKeys([[0, 0.2], [170, 1.19], [300, 1]], run), s2 = 0.0085 * k * 1.15 * omKeys([[0, 0.5], [440, 1.08], [2000, 1]], run);
        fdPut('veShellA', turnAbout(unrealAxes([run * -0.0072, 0, 0]), run * 0.0006 + seed), s1, g.at, lit); fdPut('veShellB', turnAbout(unrealAxes([0, 0, run * 0.036]), seed), s2, g.at, lit);
        veCore('veEye', turnAbout(FLAT, c * 2), 0.0088 * k, g.at, look, { clock: c * 3, heat: 0.6 }); pxGlow('pxSoft', pxFacing(g.at, 1.5 * k, 1.5 * k, 0, 0.1), look.foe ? [4, 1.6, 0.5] : [3, 3, 1.4], 0.45); pxGlow('veHalo', pxFacing(g.at, 0.95 * k, 0.95 * k, 0, 0.2), look.line, 0.85);
        { const n = Math.floor(run / 450), l = lifeOf(run, n * 450, 600), w = 0.75 * k; if (l >= 0) veCard('veSwirl', pxFacing(g.at, w, w, n * 2.3, 0.3), look.line, 0.95, 3, 3, l * 9); }
        let l = lifeOf(run, 0, 90); if (l >= 0) pxGlow('pxSoft', pxFacing(g.at, lerp(1.2, 3.4, l), lerp(1.2, 3.4, l), 0, 0.5), VE_OWN.light, 0.9);
        for (let i = 0; i < 2; i++) { l = lifeOf(run, i * 90, 420); if (l >= 0) pxGlow('veRagged', pxFacing(g.at, lerp(0.6, 2.4, easeOut3(l)) * Math.sqrt(k), lerp(0.6, 2.4, easeOut3(l)) * Math.sqrt(k), seed + i, 0.4), VE_OWN.light, 1 - l); }
        veDrops(g.at, run, seed, look.goop, 10, { speed: 4, size: 0.2, low: -0.5 }); veSmoke(add3(g.at, [0, 0, -0.4]), run, seed, 2, { wide: 1.2, life: 760 });
      }
    }
    for (const s of g.shots) veShot(g.at, s.to, t - s.t, look, seed + s.t % 211, k);
    if (over < 0 || over > 600 || g.how === 'round') return;
    let l = lifeOf(over, 0, 130); if (l >= 0) { pxGlow('pxSoft', pxFacing(g.at, 3 * (1 - l * 0.6), 3 * (1 - l * 0.6), 0, 0.5), [4, 4, 2.2], 0.9 * (1 - l)); veCore('veOrb', FLAT, 0.005 * Math.sqrt(k), g.at, look, { heat: 1, gone: l }); }
    l = lifeOf(over, 20, 350); if (l >= 0) { const w = lerp(1, 2.6, easeOut3(l)); veBurst(g.at, w, seed, VE_SIDE.ally.goop, l); } veDrops(g.at, over, seed, VE_SIDE.ally.goop, 12, { speed: 5.5, size: 0.24, low: -0.6, life: 450 });
    if (g.how !== 'recalled') for (let i = 0; i < 9; i++) { l = lifeOf(over, 0, lerp(300, 560, rnd(seed, i + 120))); if (l < 0) continue; const s = l * 0.5, w = 0.32 * Math.sqrt(k); veCard('veShard', pxFacing(add3(g.at, add3(mul3(kyDir(seed, i + 125, -0.6), 5 * s), [0, 0, -5 * s * s])), w, w * 1.3, i + l * 4, 0.1), [0.24, 0.27, 0.33], Math.min(1, (1 - l) * 3), 2, 2, i % 4); }
  }
  /** The floor under a pod in the air, once. */
  function floorOfPod(g) { if (g.under === undefined) { const h = stage.floorUnder(g.at[0], g.at[1], g.at[2], 14); g.under = h ?? null; } return g.under; }
  /** One shot: there in a few hundredths of a second, two streaks that hang half a second, the splash where it hit. */
  function veShot(from, to, ms, look, seed, k) {
    if (ms < 0 || ms > 650) return;
    const d = sub3(to, from), long = Math.hypot(...d), fly = long / 0.2, side = normJ(crossJ(d, [0, 0, 1])), tip = clampJ(ms / fly, 0.02, 1), a = 1 - clampJ((ms - 180) / 340, 0, 1);
    if (a > 0) for (const [key, tint, turn] of [['veStreakB', look.streak2, 1], ['veStreakA', look.streak, -1]]) {
      const points = [], halves = []; for (let i = 0; i <= 24; i++) { const f = i / 24 * tip, q = add3(add3(from, mul3(d, f)), mul3(side, turn * 0.1 * Math.sin(f * long * 0.9 + seed + ms / 160) * Math.sin(Math.PI * Math.min(1, f + 0.05)))); points.push(q); halves.push(0.09 * (0.45 + 0.55 * a) * fx.grown(0.18, 5, q, 4)); }
      fx.ribbon(key, points, halves, { head: [1, 1, 0.94], mid: tint, tail: tint, alpha: a, clock: 0 });
    }
    let l = lifeOf(ms, 0, 300); if (l >= 0) { const w = 1.5 * Math.sqrt(k); pxGlow('pxSoft', pxFacing(from, w, w, 0, 0.5), lerp3([6, 3, 0.4], [0.3, 1.6, 4.6], l), 0.75 * (1 - l)); pxGlow('veRagged', pxFacing(from, w * (0.7 + l * 0.6), w * (0.7 + l * 0.6), seed, 0.5), lerp3([6, 3, 0.4], [0.3, 1.6, 4.6], l), 0.8 * (1 - l)); }
    const hit = ms - fly; l = lifeOf(hit, 0, 140); if (l >= 0) pxGlow('pxSoft', pxFacing(to, 1.8 * (1.2 - l), 1.8 * (1.2 - l), 0, 0.4), [5, 5, 1.8], 0.9 * (1 - l)); l = lifeOf(hit, 0, 320); if (l >= 0) { const w = lerp(0.8, 1.7, easeOut3(l)); veBurst(to, w, seed, VE_SIDE.ally.goop, l); } veDrops(to, hit, seed, VE_SIDE.ally.goop, 7, { speed: 4, size: 0.2, low: -0.5, life: 350 });
  }

  // Evolution.
  /** Evolution: two strips of liquid wind round him for a second while a yellow edge wipes his skin off; under it he is night blue with lines of
   *  light, the X on his back glowing, until he dies or the round ends. It lights up when a debuff does nothing; healing climbs off him. */
  function drawEvolution3d(g) {
    const t = now.t, look = VE_SIDE[g.side], seed = seedOf(`veto:${g.effect}`), ms = t - g.launch, over = t - g.end, c = t / 1000; if (ms < 0 || over > 1200 || !g.path.length) return;
    if (over > 0 && g.how !== 'dead') return;
    const rows = g.path; let i = 0; while (i < rows.length - 2 && rows[i + 1][0] <= t) i++;
    const a = rows[i], b = rows[Math.min(i + 1, rows.length - 1)], f = b[0] > a[0] ? clampJ((t - a[0]) / (b[0] - a[0]), 0, 1) : 0, own = null, yaw = a[4] + (((b[4] - a[4] + 540) % 360) - 180) * f;
    const { feet, k, r } = veBody(own ? own.mid : pathAt(rows, over > 0 ? g.end : t)), w = r / 0.45, x = [Math.sin(yaw * DEG), Math.cos(yaw * DEG), 0], y = crossJ([0, 0, 1], x), tall = 1.8 * k;
    // Dead: the skin runs off what lies there.
    if (over > 0) {
      veSplash(add3(feet, [0, 0, 0.4]), over, seed, VE_SIDE.ally.goop, { n: 3, wide: [1.3, 1.6], out: 1.2, life: 800 }); veDrops(add3(feet, [0, 0, 0.5]), over, seed, VE_SIDE.ally.goop, 12, { speed: 4, size: 0.26, life: 700 });
      const l = lifeOf(over, 0, 1100); if (l >= 0) kjPut('veSplat', pxFlat(feet, 2.6 * w * omKeys([[0, 0.4], [0.3, 1], [1, 1]], l), seed, 0.05), { ...veLiquid(VE_SIDE.ally.stain), alpha: 1, gone: clampJ((l - 0.4) / 0.6, 0, 1) }); return;
    }
    const block = g.blocks.reduce((m, h) => (t >= h && t < h + 1000 ? t - h : m), -1), flare = block >= 0 ? omKeys([[0, 0], [150, 1], [400, 0.6], [1000, 0]], block) : 0;
    fdPut('veCoat', [x, y, [0, 0, 1]], [r * 1.05, r * 1.05, tall * 1.015], feet, { wipe: clampJ(ms / 1000, 0.02, 1), clock: c, lit: 1 + 0.5 * flare + 0.12 * Math.sin(c * 2.4) });
    // The X stands off his back as it comes, and whenever a debuff does nothing.
    const stamp = (age, life, big) => { const l = lifeOf(age, 0, life); if (l < 0) return; const s = big * lerp(1.7, 1, easeOut3(Math.min(1, l * 2.5))) * k, q = add3(add3(feet, [0, 0, 1.2 * k]), mul3(x, -(r * 1.08 + 0.05 + 0.15 * l))); fdPut('veX', [y, mul3(x, -1), [0, 0, 1]], [0.0016 * s * w ** 0.5, 0.0011 * s, 0.0016 * s], add3(q, [0, 0, -0.04 * s]), { tint: [0.55, 1, 0.3], dark: [0.1, 0.8, 0.5], alpha: omKeys([[0, 0], [0.1, 1], [0.45, 0.8], [1, 0]], l), gone: 0 }); pxGlow('pxSoft', pxFacing(q, 1.8 * s, 1.8 * s, 0, 0), [1.6, 3, 0.9], 0.6 * omKeys([[0, 0], [0.1, 1], [1, 0]], l)); };
    stamp(ms - 250, 1000, 1); if (block >= 0) { stamp(block, 700, 1.25); const l = lifeOf(block, 0, 450); if (l >= 0) fdPut('veHull', FLAT, [r * lerp(1.12, 1.5, l), r * lerp(1.12, 1.5, l), tall * 1.06], add3(feet, [0, 0, -0.03]), { tint: [0.4, 1, 0.8], alpha: 0.9 * (1 - l), clock: c, body: 0.12 }); }
    if (ms < 1500) {
      const on = ms - 100, l = lifeOf(on, 0, 1000);
      if (l >= 0) {
        const wide = 0.0135 * w * 1.15 * omKeys([[0, 0.3], [0.13, 0.81], [0.33, 1.18], [0.67, 1.42], [1, 1.47]], l), high = 0.0148 * k * omKeys([[0, 1.85], [0.2, 1.23], [0.47, 1.06], [1, 1]], l);
        for (const [key, turn] of [['veSpiralA', 0], ['veSpiralB', 3.14]]) fdPut(key, turnAbout(FLAT, turn + on / 230), [wide, wide, high], feet, veGoop(VE_SIDE.ally.goop, { mid: feet, from: omKeys([[0, 0], [0.55, 0], [1, 1]], l), to: omKeys([[0, 0], [0.35, 1.05], [1, 1.05]], l), clock: c }));
        fdBacking(add3(feet, [0, 0, 0.9 * k]), 1.3 * w, [0.01, 0.04, 0.09], 0.6 * (1 - l)); fdShadow(feet, 1.3 * w, [0.01, 0.04, 0.09], 0.7 * (1 - l));
      }
      const h = lifeOf(on, 0, 300); if (h >= 0) pxGlow('pxSoft', pxFacing(add3(feet, [0, 0, 1 * k]), 2.4 * w, 3.7 * k, 0, 0), [0.8, 3, 4], 0.7 * Math.sin(Math.PI * h));
      veSmoke(feet, on, seed, 6, { wide: 1, up: 2, life: 1100, out: r + 0.1, alpha: 0.5 }); veDrops(add3(feet, [0, 0, 1]), on, seed, VE_SIDE.ally.goop, 14, { speed: 4, size: 0.22, life: 700, low: -0.2, from: 0.4 });
    }
    for (const [from, to] of g.heals) { if (t < from || t > to + 1000) continue; const n = Math.floor((t - from) / 110); for (let j = Math.max(0, n - 9); j <= n; j++) { if (from + j * 110 > to) continue; const l = lifeOf(t - from, j * 110, 900); if (l < 0) continue; const q = rnd(seed, j) * 6.283, s = 0.75 * lerp(0.6, 1.1, l); veCard('vePuff', pxFacing(add3(feet, [Math.cos(q) * (r + 0.12), Math.sin(q) * (r + 0.12), 0.3 + 1.7 * k * l]), s, s * 1.4, 0, 0.12), look.foe ? [1, 0.55, 0.85] : [0.4, 1, 0.9], 0.8 * omKeys([[0, 0], [0.33, 1], [1, 0]], l), 1, 1, 0); } }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, his own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  // Veto: the cone and its blown up bubble, the strips and spirals, the light cone, the shuriken; the pod's shell and core, the cage, tendril, spikes, sweep, ring, leg wrap; the plated pod, its shells and swipes; the X and the coat.
  const [veConeM, veBlownM, veWrapAM, veWrapBM, veSpiralAM, veSpiralBM, veBeamM, veStarM, vePodShellM, vePodCoreM, veCageM, veCoreM, veTendrilM, veSpikesM, veSweepM, veRingAM, veRingBM, veWrapM, vePodM, vePodHeartM, veShellAM, veShellBM, veSwipeM, veRaysM, veXM] =
    ['cone', 'blown', 'wrapa', 'wrapb', 'spirala', 'spiralb', 'beam', 'star', 'podshell', 'podcore', 'cage', 'core', 'tendril', 'spikes', 'sweep', 'ringa', 'ringb', 'legwrap', 'pod', 'podheart', 'shella', 'shellb', 'swipe', 'rays', 'x'].map(n => models['veto-' + n]);
  const veSolid = (key, shape, looks, data) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(shape, looks[0]), new THREE.Mesh(shape, looks[1])); Object.assign(m.userData, data()); return m; });
  const veGoopData = () => ({ dark: v3(), main: v3(), hot: v3(), edge: v3(), inner: v3(), deep: v3(), mid: v3(), hole: 1e4, from: -1, to: 2, gone: 0, clock: 0 }), veCoreData = () => ({ rim: v3(), heat: 0, gone: 0, clock: 0 }), vePlateData = () => ({ lamp: v3(), rim: v3(), lit: 1, gone: 0 });
  const veGoopV = [false, true].map(d => vetoGoopMaterial(tex.veCells, 'v', d)), veGoopU = [false, true].map(d => vetoGoopMaterial(tex.veCells, 'u', d)), veCoreLook = [false, true].map(d => vetoCoreMaterial(tex.vePattern, d));
  for (const [key, of] of [['veCone', veConeM], ['veBlown', veBlownM], ['veStar', veStarM], ['veTendril', veTendrilM], ['veRingA', veRingAM], ['veRingB', veRingBM], ['veWrap', veWrapM], ['veSwipe', veSwipeM]]) veSolid(key, of.geometry, veGoopV, veGoopData);
  for (const [key, of] of [['veWrapA', veWrapAM], ['veWrapB', veWrapBM], ['veSpiralA', veSpiralAM], ['veSpiralB', veSpiralBM]]) veSolid(key, of.geometry, veGoopU, veGoopData);
  for (const [key, of] of [['vePodCore', vePodCoreM], ['veCore', veCoreM], ['veOrb', veCoreM], ['veEye', veCoreM], ['vePodHeart', vePodHeartM]]) veSolid(key, of.geometry, veCoreLook, veCoreData);
  veSolid('vePodShell', vePodShellM.geometry, [false, true].map(d => vetoPlateMaterial(tex.vePodDF, tex.vePodMask, tex.veCells, d)), vePlateData); veSolid('veCage', veCageM.geometry, [false, true].map(d => vetoPlateMaterial(tex.veCageDF, tex.veCageMask, tex.veCells, d)), vePlateData);
  { const looks = [false, true].map(d => vetoPlateMaterial(tex.veEaterDF, tex.veEaterMask, tex.veCells, d)); for (const [key, of] of [['vePod', vePodM], ['veShellA', veShellAM], ['veShellB', veShellBM]]) veSolid(key, of.geometry, looks, vePlateData); }
  veSolid('veCoat', fx.cylinder, [false, true].map(d => vetoCoatMaterial(tex.vePack, tex.veCells, d)), () => ({ wipe: 1, clock: 0, lit: 1 }));
  const veShellData = () => ({ tint: v3(), alpha: 1, clock: 0, body: 0 }), veStainData = () => ({ dark: v3(), main: v3(), hot: v3(), alpha: 1, gone: 0 }), veRopeData = () => ({ dark: v3(), main: v3(), hot: v3(), alpha: 1, clock: 0, long: 1, fade: 0 }), veCell = () => ({ tint: v3(), alpha: 1, cell: v4() });
  pool('veGhost', veCageM.geometry, vetoShellMaterial(tex.vePattern), veShellData); pool('veGhostCore', veCoreM.geometry, vetoShellMaterial(tex.vePattern), veShellData); pool('veBubble', new THREE.SphereGeometry(10, 32, 20), vetoShellMaterial(tex.vePattern), veShellData); pool('veHull', fx.cylinder, vetoShellMaterial(tex.vePattern, true), veShellData);
  pool('veStain', fx.square, vetoStainMaterial(tex.veBlot, 'r', 'g', 'b'), veStainData); pool('veSplat', fx.square, vetoStainMaterial(tex.veSplatTex, 'r', 'g'), veStainData); pool('veSplash', fx.square, vetoSplashMaterial(tex.veBubbles), veStainData);
  pool('veWave', fx.square, vetoWaveMaterial(tex.veCells), () => ({ dark: v3(), main: v3(), hot: v3(), front: 0, alpha: 1, clock: 0 }));
  { const look = vetoBeamMaterial(tex.veFire), data = () => ({ tint: v3(), alpha: 1, clock: 0 }); pool('veBeam', veBeamM.geometry, look, data); pool('veRays', veRaysM.geometry, look, data); }
  { const look = vetoLightMaterial(tex.veCells), data = () => ({ tint: v3(), dark: v3(), alpha: 1, gone: 0 }); pool('veSpikes', veSpikesM.geometry, look, data); pool('veSweep', veSweepM.geometry, look, data); pool('veX', veXM.geometry, look, data); }
  for (const [key, map, channel] of [['veDrop', tex.veDrops], ['vePuff', tex.vePuffs], ['veBurst', tex.veBursts, 'g'], ['veSwirl', tex.veSwirls, 'g'], ['veShard', tex.veShards, 'a'], ['veArcs', tex.veArc]]) pool(key, fx.square, killjoyHardMaterial(map, channel), veCell);
  for (const [key, map] of [['veStreak', tex.brSoft], ['veHalo', tex.veHaloTex], ['veRagged', tex.veRaggedTex], ['veThread', tex.brSoft]]) pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  pool('veCrack', fx.square, vetoCrackMaterial(tex.veCracks), () => ({ tint: v3(), alpha: 1 }));
  { const look = vetoRopeMaterial(tex.veStrands); fx.pool('veRope', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { dark: v3(), main: v3(), hot: v3(), alpha: 1, clock: 0, long: 1, fade: 0 }); return m; }); }
  { const look = vetoRopeMaterial(tex.veStrands); fx.pool('veTrail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { dark: v3(), main: v3(), hot: v3(), alpha: 1, clock: 0, long: 1, fade: 0 }); return m; }); }
  { const look = vetoStreakMaterial(); fx.pool('veStreakA', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }
  { const look = vetoStreakMaterial(); fx.pool('veStreakB', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      // (a wall in between keeps the wave off a player, and a pulse off him)
      if (shape.off && !shape.seen) { shape.seen = true; shape.off = offSpans(stage.ray, shape.off); if (shape.who) shape.who = caught(stage.ray, shape.at, shape.who); }
      if (shape.kind === 'crosscut') drawCrosscut3d(shape);
      else if (shape.kind === 'chokehold') drawChokehold3d(shape);
      else if (shape.kind === 'interceptor') drawInterceptor3d(shape);
      else if (shape.kind === 'evolution') drawEvolution3d(shape);
    },
  };
}
