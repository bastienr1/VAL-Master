// Vyse in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Razorvine, Shear, Arc Rose and Steel Garden
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes vyseShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_vyse_app.py), then the app's glue. A change to the page's Vyse goes here too.
// From the game files (13.11). Razorvine: vines over about 6 m of floor for six seconds. Shear: a line of 12 m at most between two walls; an
// enemy who crosses it has a wall behind him for six seconds. Arc Rose: flashes half a second after she uses it, blinds for two. Steel Garden:
// 28 m round her, jams primary guns for eight seconds.
// The app's own (vyseMap.js): the floor the vines cover, where Shear's line ends and where a bolt went into a wall are worked out on the map.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, dFdx,
  dFdy, positionWorld, select, abs, sqrt, fract, sin, positionLocal, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { netFloor } from './deadlockMap.js';
import { VINES, roseEntry, shearLine, vineCells } from './vyseMap.js';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Vyse needs, and the textures by role (some are other agents'). */
export const VYSE_MODELS = [...['trap', 'vinea', 'vineb', 'vinec', 'crowna', 'crownb', 'wall', 'bolt', 'rose', 'jam', 'ball', 'chip'].map(n => `vyse-${n}`)];
export const VYSE_ROLES = [
  'vyNoise', 'vyVineDF', 'vyTrapDF', 'vyWallDF', 'vyRoseDF', 'vyJamDF', 'vyWallPack', 'vyCracks', 'vyRing', 'vyGarden', 'vyGardenGlow', 'vyStripMap',
  'vyDirtMap', 'vySpikeMap', 'vyFlames', 'vyPuffs', 'vyShards', 'vyBlasts', 'vyHalos', 'vyRays', 'vyStars', 'omGlowTex', 'pxGodC', 'pxGodR',
  'pxGodF', 'kyTri',
];
export const VYSE_KINDS = ['razorvine', 'shear', 'arcrose', 'steelgarden'];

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

/** Vyse's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape. */
export function createVyse(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit she draws with, her materials and her draws ─────────────────────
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
  /** A value from (time, value) keys, straight between them, held past the ends. */
  const omKeys = (keys, x) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / Math.max(keys[i][0] - keys[i - 1][0], 1e-6));
    return keys[keys.length - 1][1];
  };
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
  /** The mark on each blinded head (Blind_scaling_3P, then Blind_fading_3P's 1 s tail: every blind in the game shares them). */
  function drawBlinded(blinded, t) {
    for (const b of blinded || []) {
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
  /** One plain colour in the board's light: crystals, bark, blossoms (`glow`: light of its own). */
  function skyeChunkMaterial(depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const tint = userData('tint', 'vec3'), deep = userData('deep', 'vec3'), glow = userData('glow', 'float');
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.8).add(n.z.mul(0.2).add(0.25));
      return vec4(fx.untoneHeld(mix(mix(deep, tint, clamp(light.add(glow), 0, 1)), vec3(1), pow(facingK().oneMinus(), 3).mul(glow))), 1);
    })();
    return m;
  }
  /** What comes off something all the time: one every `every` ms, `life` long each; `put(i, l, s, born)`. */
  function skStream(ms, every, life, put, stop = 1e9) { for (let i = Math.max(0, Math.ceil((ms - life) / every)), n = Math.floor(Math.min(ms, stop) / every); i <= n; i++) { const born = i * every, l = (ms - born) / life; if (l >= 0 && l < 1) put(i, l, l * life / 1000, born); } }
  /** Points of light thrown out and sinking. */
  function skSparks(at, ms, seed, n, tint, { speed = 3, life = 900, delay = 0, size = 0.12, start = 0.2 } = {}) {
    for (let i = 0; i < n; i++) { const own = life * lerp(0.6, 1.3, rnd(seed, i + 7)), l = lifeOf(ms, delay, own); if (l < 0) continue; const s = l * own / 1000, d = kyDir(seed, i + 27, -0.4), far = start + speed * lerp(0.3, 1, rnd(seed, i + 47)) * (1 - Math.exp(-3 * s)) / 3, p = add3(at, [d[0] * far, d[1] * far, d[2] * far - 0.5 * s * s]), w = size * 2 * fx.grown(size, 3, p, 6); pxGlow('pxSoft', pxFacing(p, w, w, 0, 0.05), tint, 1.3 * Math.sin(Math.PI * Math.min(1, l * 0.9 + 0.1))); }
  }
  /** Crystals (or shards of bark) bursting out of `at` and falling. */
  function skChunks(at, ms, seed, n, tint, deep, { size = [0.1, 0.35], speed = 4, up = 2.2, life = [250, 500], glow = 0.35, key = 'skChunk', of = 115 } = {}) {
    for (let i = 0; i < n; i++) {
      const own = lerp(life[0], life[1], rnd(seed, i + 5)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 25, 0), w = lerp(size[0], size[1], rnd(seed, i + 45)), p = add3(at, [d[0] * speed * s, d[1] * speed * s, (d[2] * speed * 0.5 + up) * s - 9 * s * s]), k = w / of * fx.grown(w, 9, p, 3) * (1 - l * l * 0.8);
      fdPut(key, turnAbout(unrealAxes([rnd(seed, i + 65) * 360, rnd(seed, i + 85) * 360, 0]), s * 9), k, p, { tint, deep, glow: glow * (1 - l) });
    }
  }
  /** Where a thing on a way of rows [t, x, y, z, yaw] is: its place, its turn, how steep and how fast it goes, and how far it has come (m). */
  function skPose(g, t) {
    const rows = g.path;
    if (!g.gone_) { g.gone_ = [0]; for (let i = 1; i < rows.length; i++) g.gone_.push(g.gone_[i - 1] + Math.hypot(rows[i][1] - rows[i - 1][1], rows[i][2] - rows[i - 1][2])); }
    let lo = 0, hi = rows.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (rows[m][0] <= t) lo = m; else hi = m - 1; }
    const a = rows[lo], b = rows[Math.min(lo + 1, rows.length - 1)], f = b[0] > a[0] ? clampJ((t - a[0]) / (b[0] - a[0]), 0, 1) : 0, turn = ((b[4] - a[4]) % 360 + 540) % 360 - 180;
    const was = pathAt(rows, t - 90), next = pathAt(rows, t + 90), flat = Math.hypot(next[0] - was[0], next[1] - was[1]);
    return { at: [1, 2, 3].map(k => lerp(a[k], b[k], f)), yaw: a[4] + turn * f, pitch: flat > 0.15 ? Math.atan2(next[2] - was[2], flat) / DEG : 0, speed: flat / 0.18, far: lerp(g.gone_[lo], g.gone_[Math.min(lo + 1, rows.length - 1)], f) };
  }

  const VYSE = {
    vine: { r: 5.9, trap: 0.475, near: 3.5, crown: 8.96, crownMs: 1000 },
    wall: { long: 12, tall: 2.74, wide: 1.5, bolt: 2.9, warn: 4000, sink: 5260, down: 5750 },
    rose: { size: 0.045, deep: 0.05, wind: 500, back: 2995 },
    field: { r: 28, start: 400, run: 4000, tall: 9 },
  };
  const VY_SIDE = {
    ally: { foe: 0, edge: [0.62, 0.24, 1], edgeLight: [3.4, 0.8, 9], rim: [0.42, 0.61, 0.62], front: [1, 0.55, 0.14], frontLight: [9, 3.2, 0.5], line: [0.55, 0.3, 1], ghost: [0.4, 0.25, 1], vine: [0.2, 0.19, 0.35], mark: [1, 0.62, 0.2] },
    enemy: { foe: 1, edge: [1, 0.16, 0.08], edgeLight: [9, 0.7, 0.3], rim: [1, 0.06, 0.03], front: [1, 0.17, 0.09], frontLight: [9, 0.9, 0.4], line: [1, 0.2, 0.14], ghost: [1, 0.22, 0.16], vine: [0.2, 0.14, 0.24], mark: [1, 0.3, 0.22] },
  };
  /** The same for both teams: her steels, the heat of metal just made, the violet and orange of the flash. */
  const VY_OWN = { steel: [0.62, 0.66, 0.78], dark: [0.13, 0.13, 0.2], deep: [0.03, 0.03, 0.06], pale: [0.82, 0.87, 1], heat: [1, 0.5, 0.1], heatLight: [10, 4.2, 0.9], violet: [0.6, 0.3, 1], violetLight: [3.2, 1.3, 11], shard: [0.75, 0.62, 1], ink: [0.05, 0.045, 0.08] };

  // The materials.
  /** Her steel: the game's colours under the board's light, orange where it is still hot, worn away by `gone`, the team's colour on its rim. */
  function vyseSteelMaterial(df, noise, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const tint = userData('tint', 'vec3'), rim = userData('rim', 'vec3'), heat = userData('heat', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), rank = texture(noise, st.mul(2.3)).level(1).r.mul(0.7).add(0.15);
      Discard(rank.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.8).add(n.z.mul(0.2).add(0.42)), base = texture(df, st).rgb;
      const c = fx.untone(min(base.mul(tint).mul(light.mul(1.4)), vec3(0.95))), burn = smoothstep(gone, gone.add(0.14), rank).oneMinus().mul(step(0.01, gone));
      const hot = clamp(heat.mul(rank.add(0.55)).add(burn), 0, 1);
      return vec4(mix(c, fx.untoneHeld(mix(vec3(1, 0.3, 0.05), vec3(1, 0.85, 0.5), hot.mul(hot))), hot).add(fx.untoneHeld(rim).mul(pow(facingK().oneMinus(), 2.4))), 1);
    })();
    return m;
  }
  /** The wall: pale steel standing up out of the floor to `form` of its height, its upper edge torn and burning, its seams lit by `seam`. */
  function vyseWallMaterial(df, packed, noise, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const rim = userData('rim', 'vec3'), form = userData('form', 'float'), seam = userData('seam', 'float'), warn = userData('warn', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), up = positionLocal.z.div(274), torn = texture(noise, vec2(positionLocal.y.div(210), up.mul(0.7))).r, left = form.sub(up).add(torn.sub(0.5).mul(0.16));
      Discard(left.lessThan(0).and(form.lessThan(1.15)));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.5).add(n.z.mul(0.12).add(0.68)), base = texture(df, st).rgb;
      const c = mix(fx.untone(min(base.mul(vec3(0.84, 0.88, 0.98)).mul(light), vec3(0.95))), vec3(0.62, 0.72, 1), warn.mul(0.45));
      const line = smoothstep(0.62, 0.3, base.r).mul(0.5).add(smoothstep(0.3, 0.7, texture(packed, st).r).mul(0.6)), edge = smoothstep(0.2, 0, left).mul(step(form, 1.15));
      const hot = clamp(line.mul(seam).add(edge), 0, 1), foot = smoothstep(0.16, 0, up), side = abs(positionLocal.x), top = max(smoothstep(0.955, 0.975, up).mul(smoothstep(34, 38, side)), smoothstep(38, 42, side).mul(smoothstep(0.93, 0.95, up)));
      return vec4(mix(mix(c, vec3(0.1, 0.1, 0.16), foot.mul(0.55)), fx.untoneHeld(mix(vec3(1, 0.3, 0.05), vec3(1, 0.85, 0.5), hot)), hot).mul(max(pow(facingK().oneMinus(), 3).mul(0.55), top.mul(0.8)).oneMinus()).add(fx.untoneHeld(rim).mul(max(pow(facingK().oneMinus(), 3).mul(0.55), top.mul(0.8)))), 1);
    })();
    return m;
  }
  /** What is hidden: only its outline, in the team's colour, running to orange. */
  function vyseGhostMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const side = pow(facingK().oneMinus(), 1.5), run = sin(positionWorld.z.mul(9).add(clock)).mul(0.5).add(0.5);
      return vec4(fx.untoneHeld(mix(tint, vec3(1, 0.62, 0.25), run.mul(side).mul(0.45))), clamp(side.mul(0.95).add(0.16), 0, 0.95).mul(alpha));
    })();
    return m;
  }
  /** The ground the vines hold: cracks that glow first, the ring of thorns, a dark ground, and its outer edge in the team's colour. */
  function vysePatchMaterial(cracks, ring, noise) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const edge = userData('edge', 'vec3'), vine = userData('vine', 'vec3'), alpha = userData('alpha', 'float'), front = userData('front', 'float'), heat = userData('heat', 'float'), turn = userData('turn', 'vec2'), bright = userData('bright', 'float');
    const far = attribute('aPool', 'vec2');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, q = vec2(p.x.mul(turn.x).sub(p.y.mul(turn.y)), p.x.mul(turn.y).add(p.y.mul(turn.x))), torn = texture(noise, p.mul(0.21)).r.sub(0.5);
      const inside = min(far.x, front.sub(far.y)).add(torn.mul(0.24));
      Discard(inside.lessThan(0.02));
      const crack = texture(cracks, q.div(11.6).add(0.5)), wide = texture(ring, q.div(11.2).add(0.5)), small = texture(ring, q.mul(1.75).div(11.2).add(0.5)), on = step(far.y, 5.55);
      const thorn = max(wide.a.mul(on), small.a.mul(step(far.y, 3.2))), split = clamp(max(crack.g, crack.a).mul(1.2), 0, 1), rim = smoothstep(0.05, 0.12, inside).mul(smoothstep(0.34, 0.2, inside)), glow = smoothstep(0.95, 0.1, inside);
      const c = mix(mix(vec3(0.07, 0.06, 0.1), vec3(1, 0.42, 0.1), split.mul(heat.mul(0.9).add(0.1))), mix(vine, vec3(1, 0.55, 0.15), heat), thorn.mul(0.92)).toVar();
      c.assign(mix(c, edge, clamp(rim.mul(bright).add(glow.mul(0.4)), 0, 1)));
      return vec4(fx.untoneHeld(c), max(max(float(0.52), thorn.mul(0.95)), max(rim, split.mul(0.75))).mul(smoothstep(0.02, 0.08, inside)).mul(alpha));
    })();
    return m;
  }
  /** Steel Garden's ground: thorny steel vines inside `front` metres, dark edged, its running front a hot line with a dark one behind it. */
  function vyseFieldMaterial(vines, soft, noise) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), front = userData('front', 'float'), flare = userData('flare', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = meshUV().mul(29), r = p.length(), torn = texture(noise, p.mul(0.09).add(vec2(clock.mul(0.05), 0))).r.sub(0.5), left = front.sub(r).add(torn.mul(1.1));
      Discard(left.lessThan(-0.1));
      const st = p.div(6.5), v = texture(vines, st), body = texture(soft, st).g, hot = smoothstep(2.6, 0, left), edge = smoothstep(0, 0.12, left).mul(smoothstep(0.62, 0.3, left)), back = smoothstep(0.5, 0.8, left).mul(smoothstep(1.7, 0.9, left));
      const steel = mix(vec3(0.05, 0.045, 0.09), v.rgb.mul(vec3(1.05, 1, 1.2)), smoothstep(0.35, 0.8, v.a)), c = mix(mix(steel, line, hot.mul(0.7)), vec3(0.06, 0.04, 0.09), back.mul(v.a.oneMinus()).mul(0.8)).toVar();
      c.assign(mix(c, mix(line, vec3(1, 0.93, 0.7), flare.mul(0.7).add(0.3)), edge));
      const a = max(max(smoothstep(0.1, 0.6, v.a).mul(0.94), body.mul(0.34)), max(edge, back.mul(0.55)));
      return vec4(fx.untoneHeld(mix(c, line, flare.mul(0.4))), max(a, float(0.15)).mul(alpha));
    })();
    return m;
  }
  /** A band of the shimmer allies see over a set Shear: light at its foot and top, slanted streaks between. */
  function vyseSheenMaterial(noise) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), long = userData('long', 'float');
    m.colorNode = Fn(() => {
      const st = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(0.5).add(0.5)), k = texture(noise, vec2(st.x.mul(long).mul(0.3).add(st.y.mul(0.25)).add(clock.mul(0.05)), st.y.mul(0.35).sub(clock.mul(0.06)))).r;
      const ends = min(st.x, st.x.oneMinus()).mul(long), post = smoothstep(0.12, 0.05, ends);
      return vec4(fx.untoneHeld(mix(tint, vec3(1), k.mul(0.25))), max(max(pow(st.y.oneMinus(), 2.2).mul(0.6), smoothstep(0.93, 0.98, st.y).mul(0.6)), max(smoothstep(0.45, 0.75, k).mul(0.34), post.mul(0.7))).mul(alpha));
    })();
    return m;
  }
  /** Her steel in flight: grey, a band of blue, purple and pink running down it. */
  function vyseRibbonMaterial() {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), x = fract(st.x.mul(1.3).sub(clock)), d = abs(st.y.mul(2).sub(1)), a = mix(vec3(0.62, 0.65, 0.75), vec3(0.16, 0.22, 1), smoothstep(0.1, 0.35, x)), b = mix(vec3(0.5, 0.18, 0.95), vec3(1, 0.42, 0.6), smoothstep(0.55, 0.75, x));
      const c = mix(mix(a, b, smoothstep(0.35, 0.55, x)), vec3(0.62, 0.65, 0.75), smoothstep(0.8, 1, x));
      return vec4(fx.untoneHeld(mix(mix(c, vec3(1, 0.55, 0.15), hot), vec3(1), smoothstep(0.35, 0, d).mul(0.45))), smoothstep(mix(0.95, 0.15, st.x), mix(0.6, 0.02, st.x), d).mul(alpha));
    })();
    return m;
  }
  /** The crown of spikes that runs out when a trap is used: hot at its foot, clear at its tips. */
  function vyseCrownMaterial(noise) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const r = positionLocal.xy.length().div(57), k = texture(noise, vec2(pxAround(positionLocal.y, positionLocal.x).mul(4), r.sub(at))).r;
      return vec4(fx.untoneHeld(mix(tint, vec3(1, 0.93, 0.75), smoothstep(0.75, 1, r).mul(0.6))), smoothstep(0.1, 0.85, r).mul(smoothstep(at.mul(0.75), at.mul(0.75).add(0.3), k)).mul(alpha));
    })();
    return m;
  }

  // The helpers.
  /** A card of a sheet, `f` its frame. */
  const vyCard = (key, placed, tint, alpha, cols, rows, f) => pxGlow(key, placed, tint, alpha, {}, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  /** Soft light swelling and going. */
  const vySoft = (at, w, l, tint, a, lift = 0.3) => { if (l >= 0 && l < 1 && a > 0.01) pxGlow('pxSoft', pxFacing(at, w, w, 0, lift), tint, a); };
  const vySteel = (key, axes_, s, at, look, { heat = 0, gone = 0, tint = [0.75, 0.78, 1], rim = null } = {}) => fdPut(key, axes_, s, at, { tint, rim: rim || (look.foe ? [0.75, 0.05, 0.03] : [0.12, 0.1, 0.3]), heat, gone });
  /** How hidden it is, 0 to 1: `hides` when it starts to go, `shows` what brings it back, `spots` while an enemy near it shows it. */
  function vyHidden(t, hides, shows, spots) {
    let from = -1; for (const h of hides) if (h <= t && h > from) from = h;
    if (from < 0) return 0;
    let k = clampJ((t - from) / 1000, 0, 1);
    for (const s of shows) if (s >= from && s <= t) k = Math.min(k, 1 - clampJ((t - s) / 250, 0, 1));
    for (const [a, b] of spots || []) if (t >= a && t < b + 700) k = Math.min(k, t < b ? 1 - clampJ((t - a) / 250, 0, 1) : (t - b) / 700);
    return k;
  }
  /** Sparks and a broken ring: she is dead, it does nothing. */
  function vyOff(at, t, seed, r, look) {
    const n = Math.floor(t / 420); skSparks(at, t - n * 420, seed + n, 5, look.foe ? [7, 0.8, 0.4] : [8, 2.4, 0.4], { speed: 2, life: 380, size: 0.05, start: r * 0.5 });
    if (rnd(seed, Math.floor(t / 110)) > 0.2) stage.mark({ at, r: r * 1.15, tint: [0.5, 0.42, 0.42], alpha: 0.6, width: 0.05 });
  }
  /** The bolt of steel from her hand to what it hits, for `long` ms, its ribbon after it. */
  function vyBolt(from, to, ms, long, seed) {
    if (!from || ms < 0 || ms > long + 260) return;
    const d = sub3(to, from), far = Math.hypot(...d); if (far < 0.3) return;
    const dir = mul3(d, 1 / far), tip = clampJ(ms / long, 0, 1), p = add3(from, mul3(d, tip)), points = [], half = [], tail = clampJ((ms - 170) / long, 0, 1);
    if (tail < tip) { for (let i = 0; i <= 24; i++) { const q = add3(from, mul3(d, lerp(tip, tail, i / 24))); points.push(q); half.push(0.1 * fx.grown(0.1, 4.5, q, 5)); } fx.ribbon('vyRibbon', points, half, { alpha: 0.95 * (1 - clampJ((ms - long) / 260, 0, 1)), clock: ms / 300, hot: 0 }); }
    if (tip < 1) { const z = [0, 0, 1], side = normJ(crossJ(z, dir)), k = fx.grown(0.16, 7, p, 3); vySteel('vyBolt', [dir, side, crossJ(dir, side)], [0.15, 0.08 * k, 0.08 * k], p, VY_SIDE.ally, { tint: [0.6, 0.62, 0.8] }); }
    const l = lifeOf(ms, long, 260); if (l >= 0) { skSparks(to, ms - long, seed, 7, VY_OWN.heatLight, { speed: 5, life: 240, size: 0.05 }); vySoft(to, 0.9 * (1 - l * 0.4), l, VY_OWN.heatLight, 0.7 * (1 - l)); skChunks(to, ms - long, seed + 3, 6, VY_OWN.steel, VY_OWN.dark, { size: [0.06, 0.16], speed: 3, up: 1, key: 'vyChip' }); }
  }

  // Razorvine.
  /** Where the vines stand, once: points of the cells within 3.5 m, two or three kinds of vine each, seeded (the replay does not keep them). */
  function vyVines(g, seed) {
    if (g.vines) return g.vines;
    g.vines = [];
    const cells = g.cells.map(c => c[1]), kinds = [['vyVineA', [0.025, 0.022, 0.02], -1.12, 0.4], ['vyVineB', [0.028, 0.017, 0.02], -0.26, 0.6], ['vyVineC', [0.025, 0.02, 0.02], -0.42, 0.35]];
    for (let i = 0; i < 40 && g.vines.length < 19; i++) {
      const a = i * 2.39996 + seed, r = Math.sqrt((i % 13 + 0.6) / 13) * VYSE.vine.near * lerp(0.8, 1, rnd(seed, i + 9)), x = g.at[0] + Math.cos(a) * r, y = g.at[1] + Math.sin(a) * r;
      const c = cells.find(q => { let xs = q.map(v => v[0]), ys = q.map(v => v[1]); return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys); });
      if (!c) continue;
      const z = c.reduce((s, v) => s + v[2], 0) / c.length;
      kinds.forEach(([key, s, up, chance], j) => { if (rnd(seed, i * 3 + j + 60) < chance && g.vines.length < 19) g.vines.push({ key, s, at: [x, y, z + up], r, axes: turnAbout(unrealAxes([(rnd(seed, i + j * 7 + 200) - 0.5) * 14, 0, (rnd(seed, i + j * 7 + 240) - 0.5) * 20]), rnd(seed, i * 5 + j + 280) * 6.283), late: rnd(seed, i + j * 11 + 320) }); });
    }
    return g.vines;
  }
  function drawRazorvine3d(g) {
    const t = now.t, look = VY_SIDE[g.side], seed = seedOf(`vyse:${g.effect}`), P = VYSE.vine, ms = t - g.launch, on = t - g.landed, used = g.used == null ? -1 : t - g.used, wake = g.open == null ? -1 : t - g.open, over = t - g.end, c = t / 1000;
    if (ms < 0 || (g.close != null ? t > g.close + 200 : over > 700)) return;
    // The ball of steel and the ribbons after it.
    if (g.track.length > 1 && on < 260) {
      const first = g.track[0][0], tip = Math.max(first, Math.min(t, g.landed)), from = Math.max(first, t - 260);
      if (tip > from + 8) for (const s of [-1, 1]) { const points = [], half = []; for (let i = 0; i <= 24; i++) { const q = boltAt(g, lerp(tip, from, i / 24)), side = normJ(crossJ(q.d, [0, 0, 1])), a = i * 0.45 + c * 14; points.push(add3(q.p, add3(mul3(side, 0.09 * s * Math.cos(a)), [0, 0, 0.09 * s * Math.sin(a)]))); half.push(0.1 * fx.grown(0.1, 3.5, q.p, 5)); } fx.ribbon('vyRibbon', points, half, { alpha: 0.95 * clampJ(1 - on / 260, 0, 1), clock: c * 2 + s, hot: 0 }); }
      if (on < 0) { const p = boltAt(g, tip).p, k = fx.grown(0.25, 13, p, 4); fdPut('vyBall', turnAbout(unrealAxes([ms * 0.7, ms * 0.4, 0]), c * 6), 0.127 / 1.77 * 0.01 * k, p, { tint: VY_OWN.steel, deep: VY_OWN.deep, glow: 0.5 }); pxGlow('pxSoft', pxFacing(p, 0.7 * k ** 0.6, 0.7 * k ** 0.6, 0, 0.05), [2, 1.3, 0.5], 0.4); }
    }
    if (on < 0) return;
    const k = fx.grown(0.95, 24, g.at, 2.3), s = 0.01 * k, at = add3(g.at, [0, 0, 0.04]), turned = unrealAxes([0, g.yaw, 0]), off = g.off != null && t >= g.off && over < 0;
    // It pops up out of the ground, hot; then it goes from sight.
    if (used < 400 && over < 420) {
      const going = over >= 0 && g.how !== 'used' ? clampJ(over / 420, 0, 0.99) : 0, rise = omKeys([[0, 0.05], [70, 1.15], [160, 1]], on), hidden = off || used >= 0 ? 0 : g.armed == null ? 0 : vyHidden(t, [g.armed], [], g.seen), worn = Math.max(going, hidden * 0.98), wide = used >= 0 ? 1 + 2 * easeOut3(clampJ(used / 400, 0, 1)) : 1;
      if (worn < 0.97) vySteel('vyTrap', turned, [s * wide, s * wide, s * rise], at, look, { heat: Math.max(clampJ(1 - on / 900, 0, 1), used >= 0 ? 1 : 0), gone: Math.max(worn, used >= 0 ? clampJ(used / 420, 0, 0.98) : 0), tint: off ? [0.4, 0.4, 0.45] : [0.8, 0.84, 1.05] });
      if (hidden > 0.02 && going === 0) { fdPut('vyGhost', turned, [s * 1.03, s * 1.03, s * 1.03], at, { tint: look.ghost, alpha: 0.95 * hidden, clock: c * 3 }); }
      if (used < 0 && going === 0) {
        pxGlow('vyDirt', pxFlat(g.at, 1.45 * k, seed, 0.03), VY_OWN.ink, 0.85 * clampJ(on / 200, 0, 1));
        stage.mark({ at: g.at, r: 0.75 * k, tint: off ? [0.45, 0.4, 0.42] : look.line, alpha: 0.75 * clampJ(on / 400, 0, 1), width: 0.07 });
        for (const [a, b] of g.seen) if (t >= a && t < b) { const m = (t - a) % 600 / 600; stage.mark({ at: g.at, r: (0.7 + 0.8 * m) * k, tint: look.mark, alpha: 1 - m, width: 0.09 }); vySoft(add3(at, [0, 0, 0.2]), 1.9, 0.5, look.foe ? [6, 0.7, 0.4] : [6, 3, 0.4], 0.45); }
        if (off) vyOff(add3(at, [0, 0, 0.3]), t - g.off, seed, 0.5 * k, look);
      }
      let l = lifeOf(on, 0, 260); if (l >= 0) { pxGlow('vyHalo', pxFlat(g.at, 2 * lerp(0.7, 1.7, l), 0, 0.06), VY_OWN.heat, 1 - l); vySoft(add3(at, [0, 0, 0.3]), 1.5, l, VY_OWN.heatLight, 0.8 * (1 - l)); }
      if (going > 0) { l = lifeOf(over, 0, 420); skChunks(add3(at, [0, 0, 0.2]), over, seed + 8, g.how === 'destroyed' ? 12 : 5, VY_OWN.steel, VY_OWN.dark, { size: [0.07, 0.2], speed: 3, key: 'vyChip' }); if (g.how === 'destroyed') skSparks(at, over, seed + 9, 12, VY_OWN.heatLight, { speed: 5, life: 350, size: 0.06 }); }
    }
    if (used >= 0 && used < 420) { const l = used / 420, w = omKeys([[0, 2], [0.12, 6.5], [1, 3]], l); vySoft(add3(at, [0, 0, 0.6]), w, l, VY_OWN.heatLight, 0.62 * (1 - l) ** 1.4, 1.2); vyCard('vyBlast', pxFacing(add3(at, [0, 0, 0.7]), lerp(1.6, 4.6, l), lerp(1.6, 4.6, l), 0, 1), [1, 0.62, 0.2], 1 - l, 4, 4, l * 7); }
    if (wake < 0 || !g.cells.length) return;
    // The crown of spikes runs out over the ground, then the vines stand up out of it, hot, and cool to dark steel.
    const gone = g.fade == null ? 0 : clampJ((t - g.fade) / Math.max(1, g.close - g.fade), 0, 1), heat = omKeys([[0, 1], [350, 0.9], [1500, 0]], wake), last = clampJ(1 - gone, 0, 1);
    pxShape('vyPatch', poolGeometry(g, seed, 6.4), { edge: new THREE.Vector3(...look.edge), vine: new THREE.Vector3(...look.vine), alpha: last, front: omKeys([[0, 0.5], [180, 3.6], [420, 5.6], [700, 12]], wake), heat: heat * 0.9, turn: new THREE.Vector2(Math.cos(seed), Math.sin(seed)), bright: 1 }, g.at);
    const crown = lifeOf(wake, 0, P.crownMs);
    if (crown >= 0) {
      const r = lerp(0.3, P.crown, easeOut3(crown)), tint = lerp3([1, 0.86, 0.55], [1, 0.42, 0.12], crown);
      for (const [i, key] of ['vyCrownA', 'vyCrownB'].entries()) fdPut(key, turnAbout(FLAT, seed + i), [r / 57, r / 57, 0.034 * (1 - crown * 0.4)], add3(g.at, [0, 0, 0.06]), { tint, alpha: 0.95 * (1 - crown) ** 0.8, at: crown });
      stage.mark({ at: g.at, r: Math.min(r, P.r), tint: VY_OWN.heat, alpha: 0.9 * (1 - crown), width: 0.16, trail: 0.8, high: 1.2 });
      skChunks(add3(at, [0, 0, 0.3]), wake, seed + 20, 14, VY_OWN.dark, VY_OWN.deep, { size: [0.12, 0.34], speed: 7, up: 5, life: [450, 850], key: 'vyChip', glow: 0.1 }); skSparks(add3(at, [0, 0, 0.4]), wake, seed + 21, 16, VY_OWN.heatLight, { speed: 8, life: 600, size: 0.07 });
      for (let i = 0; i < 5; i++) { const l = lifeOf(wake, 60 + i * 40, 650); if (l < 0) continue; const a = seed + i * 1.26, w = lerp(1.6, 3, l); vyCard('vySmoke', pxFacing(add3(g.at, [Math.cos(a) * (1 + 2.2 * l), Math.sin(a) * (1 + 2.2 * l), 0.6 + 0.8 * l]), w, w, a, 0.1), lerp3([0.85, 0.5, 0.25], [0.24, 0.21, 0.26], clampJ(l * 2, 0, 1)), 0.55 * (1 - l), 4, 4, l * 15); }
    }
    for (const v of vyVines(g, seed)) {
      const born = 60 + v.r * 75 + v.late * 90, l = clampJ((wake - born) / 680, 0, 1); if (l <= 0) continue;
      const up = easeOut3(l), shake = Math.sin(wake / 38 + v.late * 9) * 0.05 * (1 - clampJ((wake - born) / 1000, 0, 1)), own = clampJ(1 - (wake - born) / 1300, 0, 1);
      vySteel(v.key, turnAbout(v.axes, shake), [v.s[0] * lerp(0.5, 1, up), v.s[1] * lerp(0.5, 1, up), v.s[2] * lerp(0.35, 1, up)], add3(v.at, [0, 0, (up - 1) * 0.9 - gone * 0.5]), look, { heat: own ** 0.8, gone: Math.max(clampJ(0.75 - l * 1.2, 0, 0.9), gone * 0.95), tint: look.foe ? [0.42, 0.34, 0.5] : [0.36, 0.38, 0.62], rim: look.foe ? [0.8, 0.1, 0.06] : [0.4, 0.2, 0.55] });
    }
    // Whom they cut: sparks and thorns at their legs.
    for (const h of g.hurt) {
      const b = t - h.t; if (b < 0 || b > 480 || !h.path?.length) continue;
      const { feet, k: q } = pxPawn(pathAt(h.path, t)), p = add3(feet, [0, 0, 0.45 * q]), l = b / 480; skSparks(p, b, seedOf(String(h.t)), 10, look.frontLight, { speed: 4, life: 380, size: 0.07 }); vyCard('vyThorn', pxFacing(p, lerp(0.8, 1.7, easeOut3(l)) * q, lerp(0.8, 1.7, easeOut3(l)) * q, l * 1.2, 0.5), look.mark, 1 - l, 1, 1, 0);
    }
  }

  // Shear.
  function drawShear3d(g) {
    const t = now.t, look = VY_SIDE[g.side], seed = seedOf(`vyse:${g.effect}`), P = VYSE.wall, ms = t - g.launch, over = t - g.end, c = t / 1000, trip = g.trip == null ? -1 : t - g.trip, w = g.wall == null ? -1 : t - g.wall;
    if (ms < 0 || (w >= 0 ? t > g.gone + 300 : g.wall == null && over > 600)) return;
    const d = sub3(g.far, g.at), long = Math.hypot(d[0], d[1]), dir = [d[0] / long, d[1] / long, 0], side = [dir[1], -dir[0], 0], mid = add3(g.at, mul3(dir, long / 2));
    if (g.hand && g.hit) { const far = Math.hypot(...sub3(g.hit, g.hand)); vyBolt(g.hand, g.hit, ms, clampJ(far / 0.07, 60, 300), seed); }
    // The line on the floor and, for whoever may see it, the shimmer over it.
    if (w < 420 && over < 500) {
      const hidden = g.armed == null ? 0 : clampJ((t - g.armed) / 1000, 0, 1), off = g.off != null && t >= g.off, gone = w < 0 && over >= 0 ? clampJ(1 - over / 500, 0, 1) : w >= 0 ? clampJ(1 - w / 420, 0, 1) : 1, born = clampJ(ms / 350, 0, 1);
      const strip = tjFloor(g, 'strip', dir, 0, long, P.wide / 2, 0.5, () => g.at[2], (a, b) => [b / P.wide + 0.5, a / P.long]);
      pxShape('vyStrip', strip, { tint: new THREE.Vector3(...(off ? [0.22, 0.2, 0.22] : mixv(VY_OWN.ink, look.line, 0.1 + 0.32 * hidden))), rim: new THREE.Vector3(...(off ? [0.4, 0.36, 0.38] : look.line)), alpha: born * gone * lerp(1, 0.8, hidden), shown: born * long + 0.2, heat: Math.max(clampJ(1 - ms / 800, 0, 1), trip >= 0 ? 1 : 0) }, add3(g.at, [0, 0, 0.05]));
      if (!off) kjPut('vySheen', axes(mul3(dir, long / 2), [0, 0, 0.59], side, add3(mid, [0, 0, 0.6])), { tint: look.line, alpha: born * gone * lerp(0.95, 0.62, hidden) * (look.foe ? 0.8 : 1), clock: c, long });
      for (const p of [g.at, g.far]) pxGlow('vySpike', pxStanding(add3(p, mul3(dir, p === g.at ? 0.12 : -0.12)), 0.8 * fx.grown(0.8, 12, p, 1.8), 2 * born * fx.grown(0.8, 12, p, 1.5)), off ? [0.3, 0.27, 0.3] : mixv(VY_OWN.dark, look.line, 0.35), 0.95 * gone);
      if (off) vyOff(add3(mid, [0, 0, 0.3]), t - g.off, seed, 0.5, look);
    }
    if (w < 0) return;
    // Someone crossed it: the wall shoots up out of the line, hot along its edge, stands, warns, and sinks.
    const from = g.solid - g.wall, stand = w - from, form = w < from ? omKeys([[0, 0.02], [0.45, 0.35], [1, 1.02]], w / from) : 1.3, last = P.sink + from, sink = clampJ((w - last) / (P.down - P.sink), 0, 1), tall = 1 - sink, hot = Math.max(clampJ(1 - stand / 500, 0, 1), clampJ((w - P.sink) / 500, 0, 1) * 0.9), warn = w > P.warn ? (0.5 + 0.5 * Math.sin((w - P.warn) / 110)) * clampJ((w - P.warn) / 300, 0, 1) : 0;
    if (sink < 1) {
      fdPut('vyWall', [side, mul3(dir, -1), [0, 0, 1]], [0.01, 0.01 * long / 11.985, 0.01], add3(g.at, [0, 0, -sink * P.tall]), { rim: look.rim, form, seam: hot, warn });
      for (const s of [-1, 1]) kjPut('vyShade', axes(mul3(dir, long / 2), mul3(side, 0.55), [0, 0, 1], add3(mid, add3(mul3(side, s * 0.5), [0, 0, 0.05]))), { tint: [0.03, 0.03, 0.06], alpha: 0.5 * tall });
    }
    if (w < 700) {
      const l = w / 700, n = Math.round(long * 1.4);
      for (let i = 0; i < n; i++) { const f = (i + rnd(seed, i)) / n, p = add3(g.at, add3(mul3(dir, f * long), mul3(side, i % 2 ? 0.6 : -0.6))), q = lifeOf(w, rnd(seed, i + 40) * 180, 380); if (q >= 0) vyCard('vyFlame', pxStanding(p, 0.9, 1.7 * (0.6 + 0.6 * q), i % 3 ? 1 : -1), look.foe ? [1, 0.42, 0.16] : [1, 0.6, 0.2], 1 - q, 2, 2, i % 4); }
      skSparks(add3(mid, [0, 0, 0.4]), w, seed + 4, 16, VY_OWN.heatLight, { speed: 7, life: 500, size: 0.07, start: long * 0.25 }); vySoft(add3(mid, [0, 0, 1]), long * 0.55, l, VY_OWN.heatLight, 0.28 * (1 - l) ** 2, 0.7);
    }
    if (sink > 0 && t < g.gone + 300) skStream(w - last, 60, 420, (i, l) => vyCard('vySmoke', pxFacing(add3(g.at, add3(mul3(dir, rnd(seed, i + 70) * long), [0, 0, 0.35 + 0.4 * l])), 1 + l, 1 + l, i, 0.4), [0.45, 0.42, 0.5], 0.45 * (1 - l), 4, 4, l * 15), 500);
  }

  // Arc Rose.
  function drawArcrose3d(g) {
    const t = now.t, look = VY_SIDE[g.side], seed = seedOf(`vyse:${g.effect}`), P = VYSE.rose, ms = t - g.launch, live = g.live == null ? -1 : t - g.live, over = t - g.end, c = t / 1000;
    for (const u of g.uses) drawBlinded(u.blinded.filter(b => b.to - b.from > 200), t);
    if (ms < 0 || over > 700) return;
    const n = g.normal, x = normJ(Math.abs(n[2]) > 0.95 ? crossJ([1, 0, 0], n) : crossJ([0, 0, 1], n)), face = [x, crossJ(x, n), n], out = add3(g.at, mul3(n, 0.2));
    if (g.hand) vyBolt(g.hand, g.entry || g.at, ms, Math.max(60, (g.live ?? g.launch + 205) - g.launch), seed);
    if (g.entry) { const l = lifeOf(ms, 150, 700); if (l >= 0) { const m = normJ(sub3(g.entry, g.at)), xm = normJ(crossJ([0, 0, 1], m)); pxGlow('vyDirt', axes(mul3(xm, 0.5), mul3(crossJ(m, xm), 0.5), m, add3(g.entry, mul3(m, 0.04))), VY_OWN.dark, 1 - l * l); } }
    if (live < 0) return;
    let use = null; for (const u of g.uses) if (t >= u.t) use = u;
    const u = use ? t - use.t : 1e9, f = use?.pop == null ? -1 : t - use.pop, k = fx.grown(0.94, 22, g.at, 2.4), off = g.off != null && t >= g.off && over < 0, hidden = off ? 0 : vyHidden(t, g.hides, g.uses.map(q => q.t), g.seen), going = over >= 0 ? clampJ(over / 500, 0, 0.98) : 0;
    const open = omKeys([[0, 0.02], [300, 0.85], [620, 1.08], [1000, 1]], live), push = u < 1300 ? omKeys([[0, 0], [140, 0.55], [500, 1], [620, 1.35], [1300, 0]], u) : 0, s = P.size * k * open, at = add3(g.at, mul3(n, -P.deep * k + 0.16 * push)), turned = turnAbout(face, seed + 0.9 * push + (1 - open) * 1.6);
    if (hidden < 0.97) vySteel('vyRose', turned, [s * (1 + 0.18 * push), s * (1 + 0.18 * push), s * (1 + 0.45 * push)], at, look, { heat: Math.max(clampJ(0.8 - live / 900, 0, 1), u < 700 ? 0.55 * push : 0), gone: Math.max(hidden * 0.97, going), tint: off ? [0.45, 0.42, 0.48] : [0.95, 0.9, 1.1], rim: look.foe ? [1, 0.12, 0.05] : [1, 0.4, 0.14] });
    if (hidden > 0.02 && going === 0) fdPut('vyRoseGhost', turned, s * 1.05, at, { tint: look.ghost, alpha: 0.95 * hidden, clock: c * 3 });
    // Our own ring round it on its wall: from above the rose alone is too small to find.
    if (going === 0) pxGlow('vyHalo', axes(mul3(x, 0.72 * k * open), mul3(face[1], 0.72 * k * open), n, add3(g.at, mul3(n, 0.06))), off ? [0.45, 0.4, 0.42] : look.line, 0.8 * open);
    for (const [a, b] of g.seen) if (t >= a && t < b) { const m = (t - a) % 600 / 600; pxGlow('vyHalo', axes(mul3(x, (0.7 + m) * k), mul3(face[1], (0.7 + m) * k), n, add3(g.at, mul3(n, 0.08))), look.mark, 1 - m); }
    if (off) vyOff(out, t - g.off, seed, 0.3 * k, look);
    let l = lifeOf(live, 0, 320); if (l >= 0) { pxGlow('vyHalo', axes(mul3(x, lerp(0.45, 1.35, l)), mul3(face[1], lerp(0.45, 1.35, l)), n, add3(g.at, mul3(n, 0.05))), VY_OWN.heat, 1 - l); vySoft(out, 1.4, l, VY_OWN.heatLight, 0.6 * (1 - l)); skChunks(out, live, seed + 2, 7, VY_OWN.steel, VY_OWN.dark, { size: [0.05, 0.14], speed: 3, key: 'vyChip' }); }
    if (going > 0) { skChunks(out, over, seed + 5, g.how === 'destroyed' ? 12 : 5, VY_OWN.steel, VY_OWN.dark, { size: [0.06, 0.18], speed: 4, key: 'vyChip' }); if (g.how === 'destroyed') { skSparks(out, over, seed + 6, 14, VY_OWN.heatLight, { speed: 6, life: 380, size: 0.06 }); l = lifeOf(over, 0, 200); vySoft(out, 1.8, l, VY_OWN.heatLight, 0.8 * (1 - l)); } }
    // Set off: orange rays break out of it, then the flash.
    const ray = (i, wide, far, tint, a, low = 0.12) => { const q = rnd(seed, i) * 6.283, z = lerp(low, 1, rnd(seed, i + 60)), r = Math.sqrt(1 - z * z), v = add3(mul3(n, z), add3(mul3(x, Math.cos(q) * r), mul3(face[1], Math.sin(q) * r))); kyStrip('vyRay', add3(g.at, mul3(n, 0.12)), v, far, wide, tint, a, true); };
    if (u < P.wind && (use.pop != null || over < 0)) {
      const w = u / P.wind; for (let i = 0; i < 15; i++) { const b = clampJ((w - i * 0.035) / 0.4, 0, 1); if (b > 0) ray(i, lerp(0.05, 0.55, b * w), lerp(0.4, 2.6, b * w), look.foe ? [9, 1.2, 0.5] : [9, 2.8, 0.5], 0.8 * b); }
      vySoft(out, lerp(0.7, 2, w), 0.5, VY_OWN.heatLight, 0.3 + 0.5 * w); pxGlow('vyStar', pxFacing(out, lerp(1, 2.6, w), lerp(1, 2.6, w), c * 2, 0.4), VY_OWN.heatLight, 0.7 * w);
    }
    if (f >= 0 && f < 700) {
      l = lifeOf(f, 0, 200); if (l >= 0) { for (let i = 0; i < 14; i++) ray(i + 100, lerp(0.4, 2.4, l) * lerp(0.6, 1, rnd(seed, i)), lerp(4, 9, l) * lerp(0.5, 1, rnd(seed, i + 20)), VY_OWN.violetLight, 1 - l * l); }
      l = lifeOf(f, 0, 260); if (l >= 0) { vySoft(out, lerp(5.5, 8.5, l), l, [10, 6, 5], 0.95 * (1 - l) ** 1.3, 0.8); pxGlow('vyStar', pxFacing(out, lerp(5, 9.5, l), lerp(5, 9.5, l), seed, 1), VY_OWN.violetLight, 1.2 * (1 - l)); }
      l = lifeOf(f, 0, 380); if (l >= 0) pxGlow('vyHalo', pxFacing(out, lerp(8.4, 4, l), lerp(8.4, 4, l), 0, 0.6), lerp3(VY_OWN.violet, VY_OWN.heat, l), 0.95 * (1 - l));
      for (let i = 0; i < 34; i++) { const own = lerp(320, 640, rnd(seed, i + 300)), q = lifeOf(f, 0, own); if (q < 0) continue; const v = kyDir(seed, i + 330, -0.9), a = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], h = a < 0 ? sub3(v, mul3(n, 2 * a)) : v, p = add3(out, mul3(h, 0.5 + 4.2 * easeOut3(q))), z = lerp(0.28, 0.6, rnd(seed, i + 360)) * fx.grown(0.3, 7, p, 2.2) * (1 - q * 0.6); vyCard('vyShard', pxFacing(p, z, z * 1.5, i + q * 4, 0.1), mixv(VY_OWN.shard, VY_OWN.violet, q), Math.min(1, 2.5 * (1 - q)), 4, 1, i % 4); }
    }
    // Whom it blinded: a line from the flash to their eyes, gone in half a second (our own).
    if (f >= 0 && f < 600) for (const b of use.blinded) { if (b.to - b.from <= 200 || !b.path?.length) continue; const { feet, k: q } = pxPawn(pathAt(b.path, use.pop)), head = add3(feet, [0, 0, 1.62 * q]), v = sub3(head, out), far = Math.hypot(...v); kyStrip('vyRay', head, mul3(v, -1 / far), far, 0.5, VY_OWN.violetLight, 0.85 * (1 - f / 600), true); }
  }

  // Steel Garden.
  /** Its ground, once: 29 m round the middle, laid on the floors under it. */
  function vyFieldGeo(g) {
    if (g.fieldGeo) return g.fieldGeo;
    const N = 116, R = 29, cell = 2 * R / N, xyz = [], st = [], extra = [], idx = [], made = [], foot = g.centre[2];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = i * cell - R, y = j * cell - R, h = Math.hypot(x, y) < R + 0.6 ? stage.ground(g.centre[0] + x, g.centre[1] + y) : NaN;
      if (Number.isFinite(h) && Math.abs(h - foot) < VYSE.field.tall) { made.push(xyz.length / 3); xyz.push(x, y, h - foot); st.push(x / R, y / R); extra.push(0, 0); } else made.push(-1);
    }
    const high = k => xyz[k * 3 + 2], put = (a, b, c) => { if (a >= 0 && b >= 0 && c >= 0 && Math.max(high(a), high(b), high(c)) - Math.min(high(a), high(b), high(c)) < 0.9) idx.push(a, b, c); };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const k = i * (N + 1) + j, [a, b, c, d] = [made[k], made[k + N + 1], made[k + 1], made[k + N + 2]]; put(a, b, c); put(b, d, c); }
    return (g.fieldGeo = pxGeometry(xyz, st, 'aFlat', extra, idx));
  }
  function drawSteelgarden3d(g) {
    const t = now.t, look = VY_SIDE[g.side], seed = seedOf(`vyse:${g.effect}`), P = VYSE.field, ms = t - g.launch, run = ms - P.start, blow = g.blow == null ? -1 : t - g.blow, c = t / 1000; if (ms < 0 || t > Math.max(g.blow ?? 0, g.launch + 4400) + 9400) return;
    // Her hand strikes the ground: blades, flames, a ring of heat.
    if (ms < 1300 && g.path.length) {
      const { feet, k, out } = pxPawn(pathAt(g.path, t)), hand = add3(feet, [0, 0, 1.1 * k]);
      if (run < 0) { const w = clampJ(ms / P.start, 0, 1); vySoft(hand, 1.7 * k * w, 0.5, look.frontLight, 0.7 * w, out + 0.5 * k); skStream(ms, 60, 300, (i, l) => { const v = kyDir(seed, i, -0.2), p = add3(hand, mul3(v, 1.3 * (1 - l) * k)); pxGlow('pxSoft', pxFacing(p, 0.18, 0.18, 0, 0.3), VY_OWN.heatLight, l); }); }
      else {
        const l = lifeOf(run, 0, 420); if (l >= 0) { pxGlow('vyHalo', pxFlat(feet, lerp(1.5, 7.5, easeOut3(l)), 0, 0.12), look.front, 1 - l); vySoft(hand, 3, l, VY_OWN.heatLight, 0.9 * (1 - l), out + 0.5 * k); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + seed, p = add3(feet, [Math.cos(a) * (1 + 1.4 * l), Math.sin(a) * (1 + 1.4 * l), 0]); vyCard('vyFlame', pxStanding(p, 0.8, 1.6 * (1 - 0.4 * l), i % 2 ? 1 : -1), look.foe ? [1, 0.34, 0.14] : [1, 0.6, 0.2], 1 - l, 2, 2, i % 4); } }
        skChunks(hand, run, seed + 2, 12, VY_OWN.steel, VY_OWN.dark, { size: [0.14, 0.4], speed: 8, up: 2, life: [300, 520], key: 'vyChip' });
      }
    }
    // The field: vines of steel over the ground, out to its running front.
    if (run >= 0 && blow < 420 && run < P.run + 500) {
      const f = clampJ(run / P.run, 0, 1), r = P.r * f, end = blow >= 0 ? blow / 420 : 0, mid = add3(g.centre, [0, 0, 0.06]);
      pxShape('vyField', vyFieldGeo(g), { line: new THREE.Vector3(...look.front), alpha: clampJ(run / 120, 0, 1) * (1 - end), front: Math.max(0.3, r), flare: clampJ((run - 3850) / 150, 0, 1), clock: c }, mid);
      stage.mark({ at: g.centre, r: P.r, tint: look.front, alpha: 0.85 * clampJ(run / 250, 0, 1) * (1 - end), width: 0.16, high: P.tall }); if (r > 1) stage.mark({ at: g.centre, r, tint: look.front, alpha: 1 - end, width: 0.3, trail: 1.6, high: P.tall });
      // Tongues of hot metal standing on the front.
      const n = Math.min(64, Math.round(12 + r * 2)); for (let i = 0; i < n; i++) { const a = (i + 0.5 * rnd(seed, i)) / n * 6.283, x = g.centre[0] + Math.cos(a) * r, y = g.centre[1] + Math.sin(a) * r, h = stage.ground(x, y); if (!Number.isFinite(h) || Math.abs(h - g.centre[2]) > P.tall) continue; const beat = Math.sin(run / 90 + i * 2.1) * 0.25 + 0.85, big = 1 + 1.3 * clampJ((run - 3800) / 200, 0, 1); vyCard('vyFlame', pxStanding([x, y, h], 1.1 * big, 1.35 * beat * big, i % 2 ? 1 : -1), look.foe ? [1, 0.3, 0.12] : [1, 0.6, 0.2], 0.92 * (1 - end) * clampJ(run / 200, 0, 1), 2, 2, (i + Math.floor(run / 130)) % 4); }
    }
    if (blow >= 0 && blow < 500) { const l = blow / 500; stage.mark({ at: g.centre, r: P.r, tint: look.front, alpha: 1 - l, width: 0.5, trail: 4, high: P.tall }); }
    // Whom it jammed: steel vines close round their gun, for eight seconds; a ring of thorns at their feet and the time it has left (our own).
    for (const j of g.jammed) {
      if (t < j.from || t > j.to + 700 || !j.path?.length) continue;
      const on = t - j.from, left = j.to - t, q = pathAt(j.path, Math.min(t, j.to)), { feet, k, out } = pxPawn(q), yaw = skPose(j, Math.min(t, j.to)).yaw, own = seedOf(String(j.who)), end = left < 0 ? clampJ(-left / 700, 0, 0.98) : 0, grow = clampJ(on / 360, 0, 1);
      const fwd = [Math.sin(yaw * DEG), Math.cos(yaw * DEG), 0], right = [fwd[1], -fwd[0], 0], gun = add3(feet, add3(mul3(fwd, out + 0.02), [0, 0, 1.2 * k])), size = 0.0185 * k * omKeys([[0, 1.03], [0.5, 1.2], [1, 1]], grow);
      vySteel('vyJam', [right, fwd, [0, 0, 1]], size, gun, look, { heat: clampJ(1 - on / 950, 0, 1), gone: Math.max(clampJ(0.8 - grow, 0, 0.8), end), tint: [0.8, 0.8, 1.05], rim: look.foe ? [1, 0.12, 0.06] : [1, 0.42, 0.14] });
      if (on < 720) { const l = on / 720; vySoft(gun, 1.7 * k, l, look.frontLight, 0.9 * (1 - l), out + 0.5 * k); }
      const wide = 1.9 * k * lerp(1.7, 1, easeOut3(clampJ(on / 420, 0, 1))); fdShadow(feet, wide * 0.55, VY_OWN.ink, 0.55 * (1 - end)); vyCard('vyThorn', pxFlat(feet, wide, own + c * 0.35, 0.09), mixv(look.front, [1, 0.9, 0.7], clampJ(1 - on / 500, 0, 1)), 1 - end, 1, 1, 0);
      if (left > 0) kjPut('vyTime', pxFlat(feet, wide * 1.22, 0, 0.1), { tint: look.front, left: clampJ(left / 8000, 0, 1), alpha: 0.95 });
    }
  }
  /** The strip a Shear leaves on the floor: torn dark metal, its edges in the team's colour, laid out from its wall. */
  function vyseStripMaterial(torn) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const tint = userData('tint', 'vec3'), rim = userData('rim', 'vec3'), alpha = userData('alpha', 'float'), shown = userData('shown', 'float'), heat = userData('heat', 'float'), along = attribute('aFlat', 'vec2');
    m.colorNode = Fn(() => {
      const k = texture(torn, meshUV()).a, thin = smoothstep(0.09, 0.03, abs(along.y)), edge = smoothstep(0.1, 0.35, k).mul(smoothstep(0.9, 0.5, k));
      return vec4(fx.untoneHeld(mix(mix(tint, rim, max(edge.mul(0.8), thin)), vec3(1, 0.58, 0.18), heat.mul(max(edge, thin)))), max(smoothstep(0.1, 0.45, k), thin).mul(smoothstep(shown, shown.sub(0.2), along.x)).mul(alpha));
    })();
    return m;
  }
  /** A ring that runs out: `left` of it is still there, from the top, clockwise. */
  function vyseTimeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), left = userData('left', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length(), a = pxAround(p.x, p.y), ring = smoothstep(0.86, 0.89, r).mul(smoothstep(1, 0.97, r)), on = step(fract(a), left);
      return vec4(fx.untoneHeld(mix(vec3(0.06, 0.05, 0.09), tint, on)), ring.mul(mix(0.55, 1, on)).mul(alpha));
    })();
    return m;
  }
  /** The dark the wall lays along its foot. */
  function vyseShadeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => vec4(fx.untoneHeld(tint), smoothstep(1, 0.1, abs(positionLocal.y)).mul(smoothstep(1, 0.96, abs(positionLocal.x))).mul(alpha)))();
    return m;
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, her own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  /** The floor her vines cover: what can be reached from the trap (the page has the patch's own cells). */
  function floorOf(g) { return g.floor ??= netFloor(stage.ground, stage.blocked, g.at, VINES.reach, VINES.step); }
  /** The vines' floor as a mesh, once, round its middle: a 0.2 m grid over that floor, raised to what is drawn there, each corner with how far
   *  the edge is and how far the middle. */
  function poolGeometry(g) {
    if (g.poolGeo) return g.poolGeo;
    const STEP = 0.2, REACH = 6.4, at = g.at, floor = floorOf(g), drawn = stage.drawnFloor(at[0], at[1], REACH, STEP, (i, j) => floor.at(i * STEP, j * STEP), 0.3), n = Math.ceil(REACH / STEP), pos = [], st = [], extra = [], idx = [], made = new Map();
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
    return g.poolGeo = pxGeometry(pos, st, 'aPool', extra, idx);
  }
  // Vyse: her trap, the three vines, the crown's two halves, the wall, the bolt, the rose, the vines on a gun, a ball, a chip.
  const [vyTrapM, vyVineAM, vyVineBM, vyVineCM, vyCrownAM, vyCrownBM, vyWallM, vyBoltM, vyRoseM, vyJamM, vyBallM, vyChipM] =
    ['trap', 'vinea', 'vineb', 'vinec', 'crowna', 'crownb', 'wall', 'bolt', 'rose', 'jam', 'ball', 'chip'].map(n => models['vyse-' + n]);
  const vySolid = (key, shape, looks, data) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(shape, looks[0]), new THREE.Mesh(shape, looks[1])); Object.assign(m.userData, data()); return m; });
  const vyMetal = map => [false, true].map(d => vyseSteelMaterial(map, tex.vyNoise, d)), vyMetalData = () => ({ tint: v3(), rim: v3(), heat: 0, gone: 0 }), vyVineLooks = vyMetal(tex.vyVineDF);
  vySolid('vyTrap', vyTrapM.geometry, vyMetal(tex.vyTrapDF), vyMetalData); vySolid('vyVineA', vyVineAM.geometry, vyVineLooks, vyMetalData); vySolid('vyVineB', vyVineBM.geometry, vyVineLooks, vyMetalData); vySolid('vyVineC', vyVineCM.geometry, vyVineLooks, vyMetalData);
  vySolid('vyBolt', vyBoltM.geometry, vyMetal(tex.vyWallDF), vyMetalData); vySolid('vyRose', vyRoseM.geometry, vyMetal(tex.vyRoseDF), vyMetalData); vySolid('vyJam', vyJamM.geometry, vyMetal(tex.vyJamDF), vyMetalData);
  vySolid('vyWall', vyWallM.geometry, [false, true].map(d => vyseWallMaterial(tex.vyWallDF, tex.vyWallPack, tex.vyNoise, d)), () => ({ rim: v3(), form: 1, seam: 0, warn: 0 }));
  const vyPlain = [false, true].map(d => skyeChunkMaterial(d)), vyPlainData = () => ({ tint: v3(), deep: v3(), glow: 0 });
  vySolid('vyBall', vyBallM.geometry, vyPlain, vyPlainData); vySolid('vyChip', vyChipM.geometry, vyPlain, vyPlainData);
  const vyGhostData = () => ({ tint: v3(), alpha: 1, clock: 0 }); pool('vyGhost', vyTrapM.geometry, vyseGhostMaterial(), vyGhostData); pool('vyRoseGhost', vyRoseM.geometry, vyseGhostMaterial(), vyGhostData);
  pool('vyPatch', fx.square, vysePatchMaterial(tex.vyCracks, tex.vyRing, tex.vyNoise), () => ({ edge: v3(), vine: v3(), alpha: 1, front: 0, heat: 0, turn: new THREE.Vector2(1, 0), bright: 1 }));
  pool('vyField', fx.square, vyseFieldMaterial(tex.vyGarden, tex.vyGardenGlow, tex.vyNoise), () => ({ line: v3(), alpha: 1, front: 0, flare: 0, clock: 0 }));
  pool('vyStrip', fx.square, vyseStripMaterial(tex.vyStripMap), () => ({ tint: v3(), rim: v3(), alpha: 1, shown: 0, heat: 0 }));
  pool('vySheen', fx.square, vyseSheenMaterial(tex.vyNoise), () => ({ tint: v3(), alpha: 1, clock: 0, long: 1 }));
  { const look = vyseRibbonMaterial(); fx.pool('vyRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { alpha: 1, clock: 0, hot: 0 }); return m; }); }
  const vyCrownData = () => ({ tint: v3(), alpha: 1, at: 0 }); pool('vyCrownA', vyCrownAM.geometry, vyseCrownMaterial(tex.vyNoise), vyCrownData); pool('vyCrownB', vyCrownBM.geometry, vyseCrownMaterial(tex.vyNoise), vyCrownData);
  pool('vyTime', fx.square, vyseTimeMaterial(), () => ({ tint: v3(), left: 1, alpha: 1 }));
  pool('vyShade', fx.square, vyseShadeMaterial(), () => ({ tint: v3(), alpha: 1 }));
  const vyCell = () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 });
  for (const [key, map, channel] of [['vyDirt', tex.vyDirtMap, 'a'], ['vyThorn', tex.vyRing, 'a'], ['vySpike', tex.vySpikeMap, 'a'], ['vyFlame', tex.vyFlames, 'a'], ['vySmoke', tex.vyPuffs, 'a'], ['vyShard', tex.vyShards, 'a'], ['vyBlast', tex.vyBlasts, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), vyCell);
  for (const [key, map, channel] of [['vyHalo', tex.vyHalos, 'r'], ['vyRay', tex.vyRays, 'r'], ['vyStar', tex.vyStars, 'r']]) pool(key, fx.square, phoenixLightMaterial(map, channel), vyCell);

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      // (what the map decides: the floor the vines cover, where Shear's line ends, where a rose's bolt went into the wall)
      if (!shape.mapped) {
        shape.mapped = true;
        if (shape.kind === 'razorvine') shape.cells = shape.open === null ? [] : vineCells(floorOf(shape), shape.at);
        if (shape.kind === 'shear') shearLine(stage.ray, shape);
        if (shape.kind === 'arcrose') shape.entry = roseEntry(stage.ray, shape.hand, shape.at);
      }
      if (shape.kind === 'razorvine') drawRazorvine3d(shape);
      else if (shape.kind === 'shear') drawShear3d(shape);
      else if (shape.kind === 'arcrose') drawArcrose3d(shape);
      else if (shape.kind === 'steelgarden') drawSteelgarden3d(shape);
    },
  };
}
