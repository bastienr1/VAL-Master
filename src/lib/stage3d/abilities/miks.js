// Miks in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's M-pulse, Harmonize, Waveform and Bassquake
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes miksShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_miks_app.py), then the app's glue. A change to the page's Miks goes here too.
// From the game files (13.11). M-pulse: beats after 1, 3 and 5 s, 5.25 m round it. Harmonize: eight seconds, again from every kill. Waveform:
// 4.1 m, solid from 1.3 to 17.9 s. Bassquake: 60 degrees, 40 m, after 1.6 s; deaf for eight seconds.
// The app's own (miksShapes.ts): who a speaker heals or dazes, who Harmonize was for and how long it lasts, who Bassquake deafens, from where
// everyone is, the kills and the walls.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, mix, clamp, smoothstep, max, min, dot, normalize, dFdx, dFdy, positionWorld,
  select, abs, floor, fract, sin, positionLocal, modelWorldMatrix, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { inSight } from './tejoMap.js';
import { pickOption } from './miksShapes.ts';
import { DEG, clampJ, lerp, add3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Miks needs, and the textures by role (some are other agents'). */
export const MIKS_MODELS = [...['speaker', 'dome', 'shell', 'ribbon', 'ball', 'loop', 'disc', 'cone', 'ring', 'chip'].map(n => `miks-${n}`), 'deadlock-loop'];
export const MIKS_ROLES = [
  'mkBands', 'mkDots', 'mkFlow', 'mkRamp', 'mkTorn', 'mkPlates', 'mkPeaks', 'mkWisp', 'mkLine', 'mkTris', 'mkString', 'mkSwirl',
  'mkStim', 'mkSpikes', 'mkGrain', 'mkStreaks', 'mkShape', 'mkShocks', 'mkPuffs', 'mkEnergies', 'mkStars', 'mkWaves', 'mkPentas', 'mkTriangle',
  'mkArrows', 'omGlowTex', 'pxStar', 'dlStrip', 'kyTri',
];
export const MIKS_KINDS = ['mpulse', 'harmonize', 'waveform', 'bassquake'];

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

/** Miks's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. */
export function createMiks(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };
  /** Only the half of a mesh towards the eye. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);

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
  const kyDir = (seed, i, low = -1) => { const a = rnd(seed, i) * 6.2832, z = lerp(low, 1, rnd(seed, i + 500)), r = Math.sqrt(Math.max(0, 1 - z * z)); return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  // The materials.
  /** Her cables and strips (M_Cable_Strips_PanMask and its kin): the woven strip, dark at its edges, bright along its crests; shown from
   *  `from` to `to` of its length. `along`: which of the mesh's coordinates runs along it (its v, its u, or its own x over 39 m). */
  function dlCableMaterial(strip, along = 'v', fine = 0) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float'), from = userData('from', 'float'), to = userData('to', 'float'), clock = userData('clock', 'float'), soft = userData('soft', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), l = along === 'v' ? st.y : along === 'u' ? st.x : positionLocal.x.div(-3896), w = along === 'v' ? st.x : st.y;
      const d = abs(w.mul(2).sub(1)), s = texture(strip, vec2(l.mul(2).sub(clock), w.mul(0.7).add(0.15))).r;
      // `fine`: so many thin wires side by side (the tube's and the ball's bands are a metre wide and nearly all air).
      if (fine) {
        const q = w.mul(fine).add(sin(l.mul(19).add(w.mul(5))).mul(0.32)), line = smoothstep(0.1, 0.2, abs(fract(q).sub(0.5))).oneMinus(), show = smoothstep(from, from.add(soft), l).mul(smoothstep(to.sub(soft), to, l).oneMinus());
        const run = sin(l.mul(26).sub(clock.mul(9)).add(floor(q).mul(2.4))).mul(0.5).add(0.5);
        return vec4(fx.untoneHeld(mix(tint, core, line.mul(run).mul(0.75))), clamp(line.mul(0.95).add(s.mul(0.16)), 0, 1).mul(smoothstep(0.85, 1, d).oneMinus()).mul(show).mul(alpha).min(1));
      }
      const k = clamp(s.mul(2.1).sub(d.mul(0.35)), 0, 1), show = smoothstep(from, from.add(soft), l).mul(smoothstep(to.sub(soft), to, l).oneMinus());
      return vec4(fx.untoneHeld(mix(tint.mul(k.mul(0.6).add(0.45)), core, pow(k, 3))), smoothstep(0.75, 1, d).oneMinus().mul(show).mul(alpha).min(1));
    })();
    return m;
  }
  // The pieces.
  /** One of her cables: the mesh `key` in the frame `f`, `s` its scale in metres per cm (or three), shown from `from` to `to`. */
  const dlCable = (key, f, s, at, tint, core, alpha, from = -0.2, to = 1.2, clock = 0) => { if (alpha > 0.01) fdPut(key, f, s, at, { tint, core, alpha: Math.min(alpha, 1), from, to, clock, soft: 0.12 }); };
  const lerp3 = (a, b, k) => [0, 1, 2].map(i => lerp(a[i], b[i], k));
  /** Who is concussed (ours: the game shakes the victim's own screen): two broken rings turning round the head, a pale star now and then. */
  function drawConcussed(list, t) {
    for (const c of list || []) {
      if (t < c.from || t >= c.to || !c.path?.length) continue;
      const { feet, k } = pxPawn(pathAt(c.path, t)), s = (t - c.from) / 1000, a = Math.min(1, s * 8, (c.to - t) / 300), head = add3(feet, [0, 0, 1.75 * k]);
      for (let i = 0; i < 2; i++) {
        const tilt = 0.35 * Math.sin(s * 5 + i * 2.4), f = turnAbout(FLAT, s * (i ? -5 : 6.5) + i), z = add3(mul3(f[2], Math.cos(tilt)), mul3(f[0], Math.sin(tilt))), x = add3(mul3(f[0], Math.cos(tilt)), mul3(f[2], -Math.sin(tilt)));
        dlCable('dlLoop', [x, f[1], z], 0.0105 * k * (1 - i * 0.22), add3(head, [0, 0, 0.12 * i * k]), [0.25, 0.42, 1], [1, 1, 1], a, -0.1, 0.72, s);
      }
      for (let i = 0; i < 3; i++) { const b = s * 5 + i * 2.094, p = add3(head, [Math.cos(b) * 0.52 * k, Math.sin(b) * 0.52 * k, 0.08 * Math.sin(b * 2)]); pxGlow('pxStar', pxFacing(p, 0.34 * k, 0.34 * k, b, 0.1), [4, 5, 9], 1.4 * a); }
    }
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
  /** A pool's mesh on a placed square, its values set. */
  function kjPut(key, placed, values) {
    const u = fx.place(fx.take(key), placed).userData;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) u[k].set(...v); else u[k] = v; }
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
  /** Which way the smoke's surface looks (its ball is never turned), and how much away from the eye. */
  const brNormal = () => normalize(positionLocal);
  const brSide = () => abs(dot(brNormal(), normalize(cameraPosition.sub(positionWorld)))).oneMinus();
  /** Slanted streaks round it by its UVs, flat over its poles, where they pinch. */
  const brStreaks = (map, channel, tile, slide) => mix(texture(map, meshUV().mul(tile).add(slide))[channel], texture(map, positionLocal.xy.mul(0.55).add(slide.mul(0.4)))[channel], smoothstep(0.8, 0.95, abs(positionLocal.z)));
  /** The end's warning (PS_SmokeWarn): small triangles running over a shell just outside the ball. */
  function brimWarnMaterial(tris) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const k = brStreaks(tris, 'g', vec2(12, 6), vec2(clock.mul(0.15), clock.mul(-0.5))), wave = smoothstep(0.35, 0.8, sin(positionLocal.z.mul(5).sub(clock.mul(7))).mul(0.5).add(0.5));
      return vec4(fx.untoneHeld(tint), smoothstep(0.3, 0.6, k).mul(wave).mul(brSide().mul(0.6).add(0.4)).mul(alpha));
    })();
    return m;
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

  const MIKS = {
    pulse: { r: 5.25, up: 1.13, size: 0.02, every: 2000 },
    smoke: { r: 4.1, lines: 4.18, floor: 0.65, ring: 4, born: 1000, warn: 15750, out: 17250, close: 18250 },
    wedge: { long: 40, half: 30, tall: 4 },
  };
  const MK_SIDE = {
    ally: { foe: 0, trail: [[1, 0.72, 0.2], [0.62, 0.25, 1]], line: [1, 0.55, 0.12], hot: [1, 0.86, 0.5], dome: [1, 0.55, 0.15], healTrail: [[0.35, 1, 0.72], [0.8, 0.3, 1]], card: [0.6, 4.2, 3], band: [1, 1, 1], wedge: [1, 0.55, 0.15], heat: [1, 0.85, 0.45] },
    enemy: { foe: 1, trail: [[1, 0.25, 0.14], [0.75, 0.1, 0.12]], line: [1, 0.2, 0.12], hot: [1, 0.6, 0.35], dome: [1, 0.25, 0.12], healTrail: [[1, 0.3, 0.25], [0.8, 0.12, 0.16]], card: [6, 0.6, 0.5], band: [1, 0.17, 0.15], wedge: [1, 0.12, 0.08], heat: [1, 0.5, 0.35] },
  };
  /** The same for both teams: the plum ground, the heal's mint, the lilac and orange of his sound, the smoke's greens and violets. */
  const MK_OWN = { plum: [0.31, 0.07, 0.27], mint: [0.35, 1, 0.8], mintLight: [0.3, 3.4, 1.9], lilac: [0.75, 0.6, 1], lilacLight: [2, 1.2, 3.6], orange: [1, 0.62, 0.2], orangeLight: [6, 2.2, 0.4], floor: [0.33, 0.27, 0.49], shell: [0.28, 0.24, 0.36], shellDeep: [0.07, 0.05, 0.12] };

  // The materials.
  /** A ball seen by its edge only (Iris_C_Dome): the team's light where it turns away from the eye. */
  function miksDomeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), firm = userData('firm', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const side = facingK().oneMinus();
      return vec4(fx.untoneHeld(mix(tint, vec3(1), pow(side, 9).mul(0.5))), pow(side, firm).mul(alpha));
    })();
    return m;
  }
  /** The shell of pentagon speakers a daze beat shows (Iris_C_PentagonSpeakers): the plates' rings, hot at first. */
  function miksShellMaterial(plates) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const k = texture(plates, meshUV()), a = max(k.r, k.g.mul(0.6)).add(k.b.mul(0.14));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), k.r.mul(0.45))), clamp(a, 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The circle on the ground (Iris_C_ZoneConcussDecal, ZoneHealDecal): a ground colour, an outline at `ring` of its radius, and spikes of a sound
   *  level running round inside it (`spike`: how tall, 0 none). */
  function miksFloorMaterial(peaks) {
    const m = fx.overlay();
    const ground = userData('ground', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), fill = userData('fill', 'float'), ring = userData('ring', 'float'), spike = userData('spike', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = meshUV().mul(2).sub(1).mul(5.4 / 5.25), d = p.length(), around = pxAround(p.y, p.x), inside = smoothstep(1.004, 0.992, d);
      const deep = ring.sub(d), a = texture(peaks, vec2(around.mul(6).add(clock.mul(0.05)), deep.div(max(spike, 0.01)).oneMinus().clamp(0.01, 0.99))).r, b = texture(peaks, vec2(around.mul(5).sub(clock.mul(0.07)), deep.div(max(spike.mul(0.6), 0.01)).oneMinus().clamp(0.01, 0.99))).r;
      const on = step(0, deep), teeth = max(a.mul(0.75), b).mul(on).mul(step(0.01, spike)), edge = smoothstep(0.022, 0.006, abs(d.sub(ring.min(0.985)))), wake = pow(clamp(deep.div(0.5), 0, 1).oneMinus(), 2).mul(on).mul(0.35);
      const lit = max(max(teeth.mul(0.85), edge), wake);
      return vec4(fx.untoneHeld(mix(ground, line, clamp(lit.mul(1.2), 0, 1))), max(lit, fill).mul(inside).mul(alpha));
    })();
    return m;
  }
  /** A band behind the thrown speaker: two colours, shaking like a string. */
  function miksTrailMaterial() {
    const m = fx.overlay();
    const head = userData('head', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), wave = sin(st.x.mul(26).sub(clock.mul(20))).mul(0.28).mul(st.x), d = abs(st.y.mul(2).sub(1).sub(wave)), thin = mix(0.75, 0.2, st.x);
      return vec4(fx.untoneHeld(mix(mix(head, tail, smoothstep(0.1, 0.6, st.x)), vec3(1), smoothstep(0.35, 0, d).mul(st.x.oneMinus()).mul(0.5))), smoothstep(thin, thin.mul(0.4), d).mul(st.x.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** Which way the smoke's surface looks; a sheet wrapped round it, flat over its poles where it would pinch. */
  const mkUp = () => normalize(positionLocal);
  const mkWrap = (map, channel, tile, slide) => { const n = mkUp(); return mix(texture(map, vec2(pxAround(n.y, n.x), atan(n.z, max(n.xy.length(), 0.001)).div(3.14159).add(0.5)).mul(tile).add(slide))[channel], texture(map, n.xy.mul(0.55).add(slide.mul(0.4)))[channel], smoothstep(0.78, 0.95, abs(n.z))); };
  /** The smoke (IRIS_E_SmokeProxy5), solid: a green body, bands of a sound wave across it coloured by its ramp from mint to amber (an enemy's red),
   *  violet where it turns away, dark at its top; `gone` eats it away. */
  function miksSmokeMaterial(bands, dots, flow, ramp, noise, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const clock = userData('clock', 'float'), gone = userData('gone', 'float'), foe = userData('foe', 'float'), wipe = userData('wipe', 'float');
    m.colorNode = Fn(() => {
      const torn = mkWrap(noise, 'r', vec2(3, 2), vec2(clock.mul(0.02), 0)).mul(0.6).add(mkWrap(flow, 'g', vec2(2, 1), vec2(0)).mul(0.4));
      Discard(torn.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = mkUp(), bend = mkWrap(flow, 'g', vec2(3, 2), vec2(clock.mul(-0.04), clock.mul(0.03))).sub(0.5), bend2 = mkWrap(flow, 'r', vec2(2, 2), vec2(clock.mul(0.03), clock.mul(0.02))).sub(0.5);
      const a = mkWrap(bands, 'r', vec2(2, 1), vec2(clock.mul(0.05).add(bend2.mul(0.2)), bend.mul(0.28))), b = mkWrap(dots, 'r', vec2(3, 2), vec2(clock.mul(-0.035), bend.mul(-0.22).add(0.13)));
      const k = clamp(a.mul(0.8).add(b.mul(0.5)), 0, 1), side = facingK().oneMinus(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.24).add(n.z.mul(0.12).add(0.82));
      const wave = mix(texture(ramp, vec2(k.clamp(0.02, 0.98), 0.5)).rgb, mix(vec3(0.72, 0.1, 0.12), vec3(1, 0.34, 0.26), k), foe);
      const c = mix(mix(vec3(0.42, 0.74, 0.55), vec3(0.3, 0.52, 0.5), smoothstep(0.3, 0.02, k)), wave, smoothstep(0.3, 0.7, k)).toVar();
      c.assign(mix(c, vec3(0.29, 0.22, 0.5), smoothstep(0.8, 1, abs(n.z)).mul(0.22)));
      c.assign(mix(c, vec3(0.65, 0.46, 0.84), pow(side, 2.4).mul(0.75)).mul(light));
      const lip = smoothstep(gone, gone.add(0.14), torn).oneMinus().mul(step(0.001, gone)), sweep = smoothstep(0.22, 0, abs(n.z.mul(0.5).add(0.5).sub(wipe)));
      return vec4(fx.untoneHeld(mix(c, vec3(0.9, 1, 0.82), max(lip.mul(0.8), sweep.mul(0.75)))), 1);
    })();
    return m;
  }
  /** The lines of sound climbing round it (SmokeProxy5_OuterLayer): ten along its height, a sharp edge and a soft tail, bent by the noise. */
  function miksLineMaterial(flow, line) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), open = userData('open', 'float'), count = userData('count', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const n = mkUp(), v = atan(n.z, max(n.xy.length(), 0.001)).div(3.14159).add(0.5), bend = mkWrap(flow, 'g', vec2(3, 1), vec2(clock.mul(0.05), clock.mul(-0.03))).sub(0.5);
      const k = texture(line, vec2(fract(v.mul(count).add(bend.mul(1.6)).sub(clock.mul(0.2))), 0.5)).r, side = facingK().oneMinus();
      return vec4(fx.untoneHeld(mix(tint, vec3(1), smoothstep(0.7, 1, k).mul(0.5))), smoothstep(0.35, 0.95, k).mul(side.mul(0.65).add(0.25)).mul(smoothstep(open, open.sub(0.2), v)).mul(alpha));
    })();
    return m;
  }
  /** The wave that stands on the spot before the smoke comes (Iris_E_Nora_Flat): a string of light in a soft violet body. */
  function miksWaveMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float'), thin = userData('thin', 'float');
    m.colorNode = Fn(() => {
      const x = positionLocal.x, y = positionLocal.y.div(max(thin, 0.02)), k = texture(map, vec2(x.mul(0.5).add(at), y.mul(-0.5).add(0.5).clamp(0.01, 0.99))).r, fade = smoothstep(1, 0.35, abs(x)).mul(step(abs(y), 1));
      return vec4(fx.untoneHeld(mix(mix(vec3(0.72, 0.45, 0.95), tint, smoothstep(0.35, 0.8, k)), vec3(1), smoothstep(0.88, 1, k))), smoothstep(0.12, 0.95, k).mul(fade).mul(alpha));
    })();
    return m;
  }
  /** The flame of a stim (Iris_Q_stimNora, rebuilt by hand): a tongue that narrows and sways, coloured by the stim's ramp, burning away from below. */
  function miksFlameMaterial(noise, ramp) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), cool = userData('cool', 'float'), seed = userData('seed', 'float');
    m.colorNode = Fn(() => {
      const y = positionLocal.y.mul(0.5).add(0.5), sway = texture(noise, vec2(y.mul(0.5).sub(clock.mul(1.1)).add(seed), seed)).r.sub(0.5).mul(y).mul(1.1), x = abs(positionLocal.x.sub(sway));
      const lick = texture(noise, vec2(positionLocal.x.mul(0.35).add(seed), y.mul(0.8).sub(clock.mul(1.6)))).r, wide = pow(y.add(0.02), 0.45).mul(pow(y.oneMinus().max(0), 0.75)).mul(1.15), k = wide.sub(x).add(lick.sub(0.5).mul(0.45));
      const c = mix(texture(ramp, vec2(clamp(k.mul(1.5).add(0.25).sub(cool.mul(0.45)), 0.03, 0.97), 0.5)).rgb, vec3(0.66, 0.5, 0.95), cool.mul(0.45));
      return vec4(fx.untoneHeld(c), smoothstep(0, 0.1, k).mul(smoothstep(cool.mul(1.2).sub(0.35), cool.mul(1.2).sub(0.05), y)).mul(alpha));
    })();
    return m;
  }
  /** A ring at someone's feet that shows how much is left (`left`, 1 to 0): lilac, orange at its running end. */
  function miksTimeMaterial() {
    const m = fx.overlay();
    const left = userData('left', 'float'), alpha = userData('alpha', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const d = positionLocal.xy.length(), a = pxAround(positionLocal.x, positionLocal.y), on = step(a, left), band = smoothstep(0.8, 0.83, d).mul(smoothstep(1, 0.97, d));
      const c = mix(mix(vec3(0.72, 0.52, 1), vec3(1, 0.42, 0.5), foe), vec3(1, 0.72, 0.3), smoothstep(left.sub(0.22), left, a));
      return vec4(fx.untoneHeld(c), band.mul(on.mul(0.95).add(0.12)).mul(alpha));
    })();
    return m;
  }
  /** The wedge (IRIS_X_Warning, IRIS_X_DecalBlast) on the ground, along uv.x and across it: a plum ground, its outline, ripples of sound running
   *  out and hard spikes of energy in them; `shown` of it so far, `heat`, and the blast's `front` with the light it leaves behind it. */
  function miksWedgeMaterial(ripples, spikes) {
    const m = fx.overlay();
    const ground = userData('ground', 'vec3'), line = userData('line', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), shown = userData('shown', 'float'), heat = userData('heat', 'float'), run = userData('run', 'float'), front = userData('front', 'float'), fill = userData('fill', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), r = st.x, metres = r.mul(40), edge = min(st.y, st.y.oneMinus()).mul(metres).mul(1.0472), last = r.oneMinus().mul(40), soft = max(max(abs(dFdx(edge)), abs(dFdy(edge))), 0.02);
      const outline = max(smoothstep(soft.mul(2).add(0.16), 0.08, edge), smoothstep(0.3, 0.12, last)), glowing = smoothstep(1.6, 0, edge).mul(0.3);
      const wave = texture(ripples, vec2(st.y.mul(3), metres.div(9).sub(run))).r, fine = texture(ripples, vec2(st.y.mul(5).add(0.4), metres.div(5).sub(run.mul(1.5)))).r, energy = texture(spikes, vec2(st.y.mul(4), metres.div(7).sub(run.mul(1.2)))).r;
      const beat = clamp(wave.mul(0.55).add(fine.mul(0.5)).add(energy.mul(heat).mul(0.5)), 0, 1).mul(smoothstep(0, 0.08, r));
      const near = front.sub(r), wall = smoothstep(0, 0.012, near).mul(smoothstep(0.1, 0.02, near)), wake = step(0, near).mul(step(front, 4));
      const lit = clamp(max(outline, beat.mul(heat.mul(0.5).add(0.32))).add(glowing), 0, 1), a = max(lit, fill).mul(smoothstep(shown, shown.sub(0.03), r));
      return vec4(fx.untoneHeld(mix(mix(ground, line, lit), hot, clamp(max(wall, beat.mul(heat).mul(0.55)), 0, 1))), max(a, wall).mul(mix(1, wake, step(0, front))).mul(alpha));
    })();
    return m;
  }
  /** A big ring of sound (Iris_X_WobbleShockwave): rough at its edges, breaking up as it goes. */
  function miksRingMaterial(noise) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const a = pxAround(positionLocal.z, positionLocal.y), along = positionLocal.x.div(17.2).add(0.5), k = texture(noise, vec2(a.mul(5).add(clock.mul(0.2)), along.mul(0.6).add(clock.mul(0.5)))).r, side = facingK().oneMinus();
      const body = smoothstep(gone, gone.add(0.16), k.add(0.1)), rim = smoothstep(0.32, 0.5, abs(along.sub(0.5)));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), max(rim, side.mul(side)).mul(0.35))), body.mul(rim.mul(0.5).add(0.5)).mul(alpha));
    })();
    return m;
  }
  /** What shoots down the wedge at the blast: the discs (Iris_X_Soundwave) and the cone of speed lines (Iris_X_Soundwave02), streaks running `at`. */
  function miksRushMaterial(streaks, cone) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const a = pxAround(positionLocal.z, positionLocal.y);
      if (cone) { const v = positionLocal.x.div(308), k = texture(streaks, vec2(v.mul(0.5).sub(at.mul(0.6)), a.mul(6))).r; return vec4(fx.untoneHeld(mix(tint, vec3(1), k.mul(0.6))), smoothstep(0.55, 0.95, k).mul(smoothstep(0, 0.15, v)).mul(smoothstep(1, 0.6, v)).mul(alpha)); }
      const d = positionLocal.yz.length().div(102), k = texture(streaks, vec2(a.mul(4), d.mul(0.7).sub(at))).r;
      return vec4(fx.untoneHeld(mix(tint, vec3(1), smoothstep(0.75, 1, d).mul(0.6))), clamp(smoothstep(0.35, 1, d).mul(k.mul(0.55).add(0.35)).add(smoothstep(0.93, 0.97, d).mul(0.5)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The mark over a deafened head (VFX_Iris_3P_deafen): a jagged sound wave mirrored about its middle line. */
  function miksDeafMaterial(shape) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), back = userData('back', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const x = positionLocal.x, y = abs(positionLocal.y), k = texture(shape, vec2(x.mul(0.5).add(clock.mul(0.35)), y.oneMinus().clamp(0.01, 0.99))).r, fade = smoothstep(1, 0.55, abs(x)), body = smoothstep(0.25, 0.7, k), mid = smoothstep(0.09, 0.03, y);
      return vec4(fx.untoneHeld(mix(mix(back, tint, body), vec3(1), mid)), max(body.mul(0.95), mid).mul(fade).mul(alpha));
    })();
    return m;
  }

  /** A healing ribbon round who it heals (Thorn_E_1P_AllyHealingRibbon): streaks climbing along it, gone at its ends. */
  function miksHealMaterial(streaks) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(streaks, vec2(st.x.mul(2).sub(clock.mul(0.8)), st.y)).r, along = sin(st.x.mul(3.14159));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), k.mul(0.4))), clamp(k.mul(0.8).add(0.2), 0, 1).mul(along.max(0)).mul(alpha));
    })();
    return m;
  }
  /** A thin ring of sound off his hands (Iris_1P_torus). */
  function miksLoopMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => vec4(fx.untoneHeld(mix(tint, vec3(1), 0.25)), alpha))();
    return m;
  }

  // The pieces.
  /** A card of one of his sheets, `cols` by `rows`, at frame `f`. */
  const mkCard = (key, placed, tint, alpha, cols, rows, f) => pxGlow(key, placed, tint, alpha, {}, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  /** A pool's mesh wearing a ground of the ability's own, on the axes, at `at`. */
  function mkGroundOn(key, geo, axes_, at, values) { const mesh = fdPut(key, axes_, 1, at, values); if (mesh.geometry !== geo) mesh.geometry = geo; }
  /** Miks while he casts: his feet and which way he looks, from [x, y, z, yaw] of the middle of his body. */
  const mkBody = c => ({ ...pxPawn(c), front: [Math.sin(c[3] * DEG), Math.cos(c[3] * DEG), 0], right: [Math.cos(c[3] * DEG), -Math.sin(c[3] * DEG), 0] });
  /** Soft light swelling and going. */
  const mkSoft = (at, w, l, tint, a, lift = 0.3) => { if (l >= 0 && l < 1 && a > 0.01) pxGlow('pxSoft', pxFacing(at, w, w, 0, lift), tint, a); };
  /** The speaker itself, `s` times its size: a dark body with his colour on its edges, the pentagon on its front beating. */
  function mkSpeaker(at, yaw, tip, s, tint, beat) {
    const k = MIKS.pulse.size * s * fx.grown(0.4, 17, at, 2.6), w = 0.3 * k / 0.02;
    fdPut('mkSpeaker', unrealAxes([tip, yaw, 0]), k, at, { tint: mixv(MK_OWN.shell, tint, 0.25 + 0.25 * beat), deep: MK_OWN.shellDeep, glow: 0.25 + 0.5 * beat });
    pxGlow('mkPlate', pxFacing(at, w * (1 + 0.25 * beat), w * (1 + 0.25 * beat), 0, 0.3 * k / 0.02), tint.map(v => v * 3), 0.55 + 0.45 * beat);
  }

  // M-pulse.
  const mkFloorGeo = g => tjFloor(g, 'floorGeo', [1, 0, 0], -5.4, 5.4, 5.4, 0.6, () => g.at[2] - 0.05, (a, b) => [a / 10.8 + 0.5, b / 10.8 + 0.5]);
  function drawMpulse3d(g) {
    const t = now.t, look = MK_SIDE[g.side], seed = seedOf(`miks:${g.effect}`), up = t - g.launch, ms = t - g.landed, over = t - g.end, P = MIKS.pulse, c = t / 1000; if (up < 0 || over > 2600) return;
    const heal = g.heal, main = heal ? MK_OWN.mint : look.line, lit = heal ? MK_OWN.mintLight : look.foe ? [7, 1.1, 0.6] : MK_OWN.orangeLight, trail = heal ? look.healTrail : look.trail;
    if (g.track.length > 1 && ms < 450) {
      const first = g.track[0][0], stop = Math.max(Math.min(t, g.landed), first), back = Math.max(first, t - 470);
      if (ms < 0) { const q = boltAt(g, Math.max(t, g.track[0][0])); mkSpeaker(q.p, g.yaw + up * 0.7, up * 0.9, 1, main, 0.4); pxGlow('pxSoft', pxFacing(q.p, 0.9, 0.9, 0, 0.1), lit, 0.35); }
      if (back < stop) for (const s of [-1, 1]) {
        const pts = [], half = []; for (let i = 0; i <= 24; i++) { const q = boltAt(g, lerp(stop, back, i / 24)), r = normJ(crossJ(q.d, [0, 0, 1])); pts.push(add3(q.p, mul3(r, 0.07 * s))); half.push(0.13 * fx.grown(0.13, 4.5, q.p, 5)); }
        fx.ribbon('mkTrail', pts, half, { head: trail[0], tail: trail[1], alpha: 0.95 * clampJ(1 - ms / 450, 0, 1), clock: c + s });
      }
    }
    if (ms < 0) return;
    const mid = add3(g.at, [0, 0, P.up * omKeys([[0, 0], [300, 1.076], [520, 0.956], [800, 1]], ms)]), centre_ = add3(g.at, [0, 0, P.up]), floor = add3(g.at, [0, 0, 0.2]), geo = mkFloorGeo(g);
    const last = g.beats.filter(b => b <= t).pop(), since = last == null ? 1e9 : t - last, charge = [0, 1, 2].map(i => [g.landed + i * P.every, g.beats[i] ?? g.landed + 1000 + i * P.every]).find(([a, b]) => t >= a && t < b), load = charge && over < 0 ? (t - charge[0]) / (charge[1] - charge[0]) : -1;
    if (over < 0) { mkSpeaker(add3(mid, [0, 0, 0.03 * Math.sin(ms / 260)]), g.yaw, 0, 1 + 0.35 * clampJ(1 - since / 260, 0, 1) - (load >= 0 ? 0.12 * load : 0), main, Math.max(clampJ(1 - since / 500, 0, 1), load >= 0 ? load * 0.7 : 0)); pxGlow('pxSoft', pxFacing(mid, 1.3, 1.3, 0, 0.1), lit, 0.25); }
    if (heal) {
      // The healing ground: its outline all the while, two ripples as it lands.
      const on = clampJ(ms / 250, 0, 1) * clampJ(1 - over / 350, 0, 1);
      if (on > 0) mkGroundOn('mkFloor', geo, FLAT, floor, { ground: [0.45, 0.95, 0.75], line: MK_OWN.mint, alpha: on * (0.62 + 0.1 * Math.sin(ms / 240)), fill: 0.16, ring: 1, spike: 0, clock: c });
      for (const l of [ms / 1000, (ms - 250) / 1000]) if (l >= 0 && l < 1) pxGlow('mkHalo', pxFlat(floor, 5.76 * lerp(0.25, 1, easeOut3(l)), l * 2, 0.05), MK_OWN.mint, 0.9 * (1 - l), { at: 0, gone: l * 0.5 });
      if (load >= 0) for (const s of [0, 0.15]) { const l = (load * 1000 - s * 1000) / 750; if (l >= 0 && l < 1) mkCard('mkShock', pxFacing(mid, 3 * lerp(0.25, 1.25, l), 3 * lerp(0.25, 1.25, l), s * 9, 0.2), [0.45, 1, 0.8], 0.55 * Math.sin(Math.PI * l), 3, 3, l * 6); }
    } else if (load >= 0) {
      // The charge: plum ground, spikes drawing in, the ball drawing in and snapping back, sparks and light at the speaker.
      const ring = omKeys([[0, 1], [0.55, 0.93], [0.8, 0.86], [1, 1]], load), ball = P.r * omKeys([[0, 1], [0.4, 0.9], [0.77, 0.77], [1, 1]], load);
      mkGroundOn('mkFloor', geo, FLAT, floor, { ground: MK_OWN.plum, line: look.line, alpha: clampJ(load * 6, 0, 1) * lerp(0.72, 0.95, load), fill: lerp(0.4, 0.6, load), ring, spike: 0.12 + 0.3 * Math.sin(Math.PI * clampJ(load, 0, 1)), clock: c * 3 });
      fdPut('mkDome', FLAT, ball, centre_, { tint: look.dome, alpha: 0.7 * clampJ(load * 5, 0, 1), firm: 4 });
      mkCard('mkEnergy', pxFacing(mid, 2, 2, 0, 0.4), mixv([2.1, 1.6, 5], [8, 2.1, 0.5], load), 1.1, 4, 4, load * 15);
      mkSoft(mid, 3 * omKeys([[0, 1], [0.7, 1.26], [1, 0.4]], load), load, mixv([0.6, 0.25, 2], [4, 0.6, 0.1], load), lerp(0.3, 0.8, load));
    } else if (over < 0) mkGroundOn('mkFloor', geo, FLAT, floor, { ground: MK_OWN.plum, line: look.line, alpha: 0.42, fill: 0.2, ring: 1, spike: 0, clock: c });
    g.beats.forEach((b, i) => {
      const e = t - b; if (e < 0 || e > 1750) return;
      const s = seed + i * 31, l5 = e / 500, l = e / 1700;
      if (heal) {
        const h = e / 1000; if (h < 1) mkGroundOn('mkFloor', geo, FLAT, add3(floor, [0, 0, 0.03]), { ground: MK_OWN.mint, line: h < 0.05 ? [1, 0.85, 0.35] : mixv([0.5, 1, 0.8], [0.8, 0.74, 1], clampJ((h - 0.25) * 4, 0, 1)), alpha: Math.min(1, (1 - h) * 1.4), fill: 0.42 * (1 - h), ring: omKeys([[0, 0.7], [0.2, 1], [1, 0.9]], h), spike: 0.16 * (1 - h), clock: c * 2 });
        if (e < 400) mkCard('mkStar', pxFacing(mid, 1.4 * lerp(1, 1.7, e / 400), 1.4 * lerp(1, 1.7, e / 400), s, 0.5), mixv([0.4, 8, 3.2], [0.4, 1.6, 5], e / 400), 1.2 * (1 - e / 400), 3, 3, e / 400 * 8);
        mkSoft(mid, 3.4 * lerp(0.5, 1.3, easeOut3(clampJ(l5, 0, 1))), l5, MK_OWN.mintLight, 0.5 * (1 - l5));
        skSparks(mid, e, s, 22, MK_OWN.mintLight, { speed: 7, life: 700, size: 0.09 });
      } else {
        if (l < 1) mkGroundOn('mkFloor', geo, FLAT, add3(floor, [0, 0, 0.03]), { ground: mixv([0.9, 0.42, 0.12], MK_OWN.plum, clampJ(l * 2, 0, 1)), line: mixv(look.hot, look.line, clampJ(l * 4, 0, 1)), alpha: Math.min(1, (1 - l) * 1.5), fill: 0.62 * (1 - l), ring: omKeys([[0, 0.35], [0.16, 1], [1, 1]], l), spike: omKeys([[0, 0.5], [0.16, 0.5], [0.7, 0.08], [1, 0]], l), clock: c * 5 });
        if (e < 750) fdPut('mkDome', FLAT, P.r * omKeys([[0, 0.5], [0.21, 1], [1, 1.02]], e / 750), centre_, { tint: mixv(look.hot, look.dome, e / 300 > 1 ? 1 : e / 300), alpha: 1 - e / 750, firm: 2.6 });
        if (l5 < 1) { fdPut('mkShell', FLAT, P.r * lerp(0.72, 1, easeOut3(l5)), centre_, { tint: mixv([1, 0.62, 0.22], [0.62, 0.1, 0.36], l5), alpha: 0.95 * (1 - l5) });
          mkCard('mkWave', pxFacing(mid, 2 * lerp(1.45, 2, l5), 4 * lerp(1.9, 0.5, l5) * 0.5, 0, 0.6), mixv([12, 3.2, 0.6], [2, 0.3, 1.4], l5), 1.3 * (1 - l5), 3, 3, 0);
          mkCard('mkShock', pxFacing(mid, 2.4 * lerp(0.5, 2.2, l5), 2.4 * lerp(0.5, 2.2, l5), s, 0.5), [1, 0.78, 0.3], 1 - l5, 3, 3, l5 * 8); mkSoft(mid, 4 * lerp(0.5, 1.25, l5), l5, look.foe ? [5, 0.6, 0.6] : [2.4, 0.5, 2.6], 0.9 * (1 - l5)); mkSoft(mid, 3, e / 180, [10, 4, 0.8], 1.2 * (1 - e / 180)); }
        skSparks(mid, e, s, 26, lit, { speed: 9, life: 700, size: 0.1 });
      }
    });
    if (over >= 0 && over < 1300) {
      // Its end: sparks, chips of its shell, a puff, one ring.
      skSparks(mid, over, seed + 5, 14, lit, { speed: 4, life: 800 }); skChunks(mid, over, seed + 6, 11, MK_OWN.shell, MK_OWN.shellDeep, { size: [0.08, 0.2], speed: 3.4, up: 2.4, life: [500, 900], glow: 0.1, key: 'mkChip' });
      if (over < 500) { mkCard('mkSmoke', pxFacing(mid, 1.3 * lerp(0.6, 1.3, over / 500), 1.3 * lerp(0.6, 1.3, over / 500), seed, 0.2), [0.62, 0.56, 0.64], 0.7 * (1 - over / 500), 4, 4, over / 500 * 15); if (over < 400) mkCard('mkShock', pxFacing(mid, 1.6 * lerp(0.6, 1.3, over / 400), 1.6 * lerp(0.6, 1.3, over / 400), 0, 0.3), heal ? [0.6, 1, 0.8] : [1, 0.7, 0.3], 1 - over / 400, 3, 3, over / 400 * 8); }
    }
    // Who it heals: the flare as it starts, ribbons and points of light round them while they stand in it.
    for (const h of g.healed) {
      if (t < h.from || t > h.to + 500 || !h.path?.length) continue;
      const on = t - h.from, { feet, k, out } = pxPawn(pathAt(h.path, t)), chest = add3(feet, [0, 0, 1.05 * k]), a = clampJ(on / 200, 0, 1) * clampJ(1 - (t - h.to) / 450, 0, 1), glow = look.foe ? [2.6, 0.9, 2.2] : MK_OWN.mintLight, beat = g.beats.find(b => t >= b && t < b + 300);
      if (on < 260 || beat != null) { const l = beat != null ? (t - beat) / 300 : on / 260, w = 1.5 * k * lerp(0.6, 2, l); pxGlow('pxStar', pxFacing(chest, w, w * 0.75, 0, out), MK_OWN.mintLight, 1.6 * (1 - l)); }
      pxGlow('pxSoft', pxFacing(chest, 1.9 * k, 2.3 * k, 0, out + 0.45 * k), glow, 0.42 * a);
      if (on > 350) for (let i = 0; i < 2; i++) fdPut('mkRibbon', turnAbout(FLAT, on / 420 * (i ? 1 : -1) + i * 2), [0.0118 * k, 0.0118 * k, 0.0155 * k], feet, { tint: MK_OWN.mint, alpha: 0.85 * a, clock: on / 1000 + i * 0.4 });
      skStream(on, 100, 900, (i, l, s) => { const b = rnd(seed, i + 13) * 6.283 + s * 3, r = lerp(0.6, 0.85, rnd(seed, i + 3)) * k, p = add3(feet, [Math.cos(b) * r, Math.sin(b) * r, (0.2 + 1.7 * l) * k]), w = 0.16 * fx.grown(0.08, 2.5, p, 5); pxGlow('pxSoft', pxFacing(p, w, w, 0, 0.1), MK_OWN.mintLight, Math.sin(Math.PI * l)); }, h.to - h.from);
    }
    drawConcussed(g.dazed, t);
  }

  // Harmonize.
  function drawHarmonize3d(g) {
    const t = now.t, look = MK_SIDE[g.side], seed = seedOf(`miks:${g.effect}`), ms = t - g.launch; if (ms < 0 || t > g.end + 500) return;
    const other = g.own ? null : g.stimmed[0];
    if (g.caster && ms < 650) {
      const me = mkBody(g.caster), hand = add3(me.feet, add3(mul3(me.front, 0.62 * me.k), [0, 0, 1.4 * me.k])), l = ms / 420;
      if (ms < 260) pxGlow('pxStar', pxFacing(hand, 1.3 * me.k, 1.3 * me.k, ms / 200, 0.3), MK_OWN.lilacLight, 1.5 * (1 - ms / 260));
      for (let i = 0; i < 6; i++) { const q = lifeOf(ms, i * 45, 380); if (q < 0) continue; const p = add3(hand, mul3(me.front, 0.25 + i * 0.14 + q * 0.5)), r = lerp(0.12, 0.5, q) * me.k; fdPut('mkLoop', unrealAxes([-90, g.caster[3], 0]), r / 0.6, p, { tint: mixv(MK_OWN.orange, MK_OWN.lilac, q), alpha: 1 - q }); }
      // The wave that runs to who he stims.
      if (other && l < 1.5) {
        const at = pathAt(other.path, t), to = [at[0], at[1], at[2] + 0.2], pts = [], half = [], end = clampJ(ms / 160, 0, 1), start = clampJ((ms - 180) / 260, 0, 1);
        if (end > start) { for (let i = 0; i <= 24; i++) { const u = lerp(end, start, i / 24), w = Math.sin(u * 40 - ms / 22) * 0.22 * Math.sin(Math.PI * u); pts.push(add3(lerp3(hand, to, u), [0, 0, w])); half.push(0.06 * fx.grown(0.06, 3, lerp3(hand, to, u), 8)); } fx.ribbon('mkTrail', pts, half, { head: MK_OWN.orange, tail: MK_OWN.lilac, alpha: 0.95, clock: t / 1000 }); }
      }
    }
    for (const m of g.stimmed) {
      if (t < m.from || t > m.to + 400 || !m.path?.length) continue;
      const start = g.again.filter(a => a <= t && a >= m.from).pop() ?? m.from, on = t - start, { feet, k, out } = pxPawn(pathAt(m.path, t)), a = clampJ(1 - (t - m.to) / 350, 0, 1), left = clampJ(1 - on / 8000, 0, 1);
      fdPut('mkTime', FLAT, [0.82 * k, 0.82 * k, 1], add3(feet, [0, 0, 0.06]), { left: t > m.to ? 0 : left, alpha: a * clampJ((t - m.from) / 200, 0, 1), foe: look.foe });
      // The flame, as it starts and again at each kill.
      if (on < 1500) {
        const x = fx.eyeRight.toArray();
        for (const [s, born, w, h] of [[1, 60, 0.85, 1.9], [-1, 160, 0.7, 1.55]]) { const l = lifeOf(on, born, 1150); if (l < 0) continue; const p = add3(feet, add3(mul3(x, s * 0.26 * k), [0, 0, 0.35 * k])); kjPut('mkFlame', pxStanding(add3(p, mul3(fx.eyeBack.toArray(), out * 0.9)), w * k * 1.5, h * k * 1.15), { alpha: Math.min(1, l * 9, (1 - l) * 4), clock: on / 1000, cool: clampJ((l - 0.12) * 1.15, 0, 1), seed: s * 0.23 + (seed % 7) / 7 }); }
        for (const [born, life, w, h] of [[50, 700, 1.3, 2.3], [120, 950, 2, 2.5]]) { const l = lifeOf(on, born, life); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(feet, [0, 0, 1 * k]), w * k, h * k, 0, out + 0.4), l < 0.25 ? MK_OWN.orangeLight : MK_OWN.lilacLight, 0.4 * (1 - l)); }
        skSparks(add3(feet, [0, 0, 0.8 * k]), on, seed + (start % 97), 16, MK_OWN.orangeLight, { speed: 3, life: 700, size: 0.09 });
      }
      // The small arrows of Brimstone's stim that the game borrows, rising round them.
      skStream(t - m.from, 260, 700, (i, l) => { const b = rnd(seed, i + 3) * 6.283, r = 0.62 * k, p = add3(feet, [Math.cos(b) * r, Math.sin(b) * r, (0.4 + 1.1 * l + 0.5 * rnd(seed, i)) * k]), w = 0.2 * k * fx.grown(0.2, 5, p, 2.5); pxGlow('mkArrow', pxFacing(p, w, w * 1.3, 0, 0.15), i % 2 ? MK_OWN.orangeLight : MK_OWN.lilacLight, 0.8 * Math.sin(Math.PI * l)); }, m.to - m.from);
    }
  }

  // Waveform.
  function drawWaveform3d(g) {
    const t = now.t, look = MK_SIDE[g.side], seed = seedOf(`miks:${g.effect}`) + Math.round(g.at[0] * 7), P = MIKS.smoke, ms = t - g.launch, at = g.at, c = ms / 1000, b = ms - P.born; if (ms < 0 || t >= g.end || ms >= P.close + 300) return;
    const floor = add3(at, [0, 0, 0.06 - P.floor]), out = clampJ((ms - P.out) / 1000, 0, 1), turn = turnAbout(FLAT, c * 0.314);
    if (ms < 1600) {
      // The click: two wave rings, the wave standing on the spot, pentagon sparks, then the faint ball swelling out.
      for (const [born, life, r, z, sink] of [[100, 1000, 0.61, 0.5, 1.2], [100, 1150, 1.23, -0.35, 0.3]]) { const l = lifeOf(ms, born, life); if (l >= 0) pxGlow('mkHalo', pxFlat(add3(at, [0, 0, Math.max(z - sink * (1 - Math.exp(-l)), 0.12 - P.floor)]), 2 * r * omKeys([[0, 0.05], [0.2, 0.8], [1, 5]], l) * 0.55, l), mixv([1, 0.9, 0.5], MK_OWN.lilac, clampJ(l * 3, 0, 1)), 1 - l, { at: c * 0.2, gone: l * 0.45 }); }
      const w = ms / 1100; if (w < 1) kjPut('mkNora', pxStanding(add3(at, [0, 0, -P.floor]), 3 * omKeys([[0, 0.1], [0.23, 1], [1, 1.1]], w), 3.5), { tint: look.foe ? [1, 0.2, 0.16] : [0.35, 1, 0.8], alpha: Math.min(1, w * 10), at: omKeys([[0, 0], [0.8, 1.29], [1, 0.6]], w), thin: omKeys([[0, 0.15], [0.23, 1], [0.6, 0.7], [1, 0.02]], w) });
      stage.mark({ at, r: P.r, tint: look.foe ? [1, 0.25, 0.2] : [0.55, 1, 0.8], alpha: 0.85 * clampJ(ms / 200, 0, 1) * clampJ((1500 - ms) / 300, 0, 1), width: 0.12, sphere: 1, fill: 0.07 });
      for (let i = 0; i < 70; i++) { const own = lerp(900, 1300, rnd(seed, i)), l = lifeOf(ms, i * 9, own); if (l < 0) continue; const a = rnd(seed, i + 100) * 6.283, r = lerp(0.4, 3.4, Math.sqrt(rnd(seed, i + 200))) * easeOut3(clampJ(l * 2, 0, 1)), p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, lerp(-0.4, 0.5, rnd(seed, i + 300)) + 0.5 * l]), s = 0.26 * fx.grown(0.2, 5, p, 3); pxGlow('mkPenta', pxFacing(p, s, s, a, 0.1), MK_OWN.lilacLight, 1.2 * (1 - l)); }
      const d = (ms - 800) / 700; if (d >= 0 && d < 1) { const r = P.r * omKeys([[0, 0.02], [0.29, 0.69], [1, 1.03]], d), a = omKeys([[0, 1], [0.64, 0.5], [1, 0]], d); fdPut('mkDome', FLAT, r, at, { tint: [0.76, 0.66, 1], alpha: a, firm: 2 }); fdPut('mkLines', turn, r, at, { tint: [0.8, 0.7, 1], alpha: a, clock: c * 3, open: 1.3, count: 10 }); }
      const f = b / 500; if (f >= 0 && f < 1) { mkSoft(at, 9 * lerp(0.4, 1, easeOut3(f)), f, [2.6, 2.2, 3], 0.7 * (1 - f), 1); pxGlow('mkHalo', pxFlat(floor, 9 * omKeys([[0, 0.5], [0.2, 1], [1, 1.1]], f), 0, 0.05), [0.9, 0.8, 1], 0.7 * Math.sin(Math.PI * f), { at: 0, gone: 0 }); }
    }
    if (b < 0) return;
    // The smoke, its lines, its foot on the ground.
    if (out < 1) fdPut('mkSmokeBall', turn, P.r, at, { clock: c, gone: out > 0 ? 0.02 + 0.98 * out : clampJ(1 - clampJ(b / 850, 0, 1) ** 1.25, 0, 1), foe: look.foe, wipe: b < 500 ? lerp(-0.4, 1.5, b / 500) : out > 0 ? lerp(1.35, -0.5, out) : -2 });
    const lines = clampJ((b - 400) / 450, 0, 1) * clampJ(1 - out * 2, 0, 1), foot = clampJ((b - 300) / 300, 0, 1) * clampJ(1 - (ms - P.out) / 600, 0, 1);
    if (lines > 0) fdPut('mkLines', turnAbout(FLAT, -c * 0.12), P.lines, at, { tint: look.foe ? [1, 0.72, 0.8] : [0.86, 0.76, 1], alpha: 0.75 * lines, clock: c, open: lerp(0, 1.3, lines), count: 10 });
    if (foot > 0) { fdShadow(floor, 5.2, [0.1, 0.07, 0.16], 0.45 * foot); pxGlow('mkFoot', pxFlat(floor, 10.6, c * 0.2, 0.03), MK_OWN.floor, 0.85 * foot, { at: c * 0.05, gone: 0 }); }
    skStream(b, 60, 3000, (i, l, s) => { const a = rnd(seed, i) * 6.283 + s * 0.22, r = lerp(3.95, 4.45, rnd(seed, i + 9)), p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, lerp(-0.5, 1.6, rnd(seed, i + 19)) + 0.35 * s]), w = 0.2 * fx.grown(0.14, 4, p, 3); pxGlow('mkPenta', pxFacing(p, w, w, a, 0.15), MK_OWN.lilacLight, 0.9 * Math.sin(Math.PI * l)); }, P.out - P.born);
    // The end's warning: blue triangles over it and thrown out of it.
    const w = (ms - P.warn) / 2450; if (w >= 0 && w < 1) {
      fdPut('mkWarn', FLAT, 4.43, at, { tint: [0.45, 0.72, 1], alpha: omKeys([[0, 0], [0.55, 1], [1, 0]], w), clock: c });
      for (let i = 0; i < 46; i++) { const own = lerp(1000, 1900, rnd(seed, i + 400)), l = lifeOf(ms - P.warn, 100 + i * 22, own); if (l < 0) continue; const d = kyDir(seed, i + 420, -0.15), r = lerp(3.9, 4.6, rnd(seed, i + 440)) + 2.6 * (1 - Math.exp(-1.8 * l * own / 1000)), p = add3(at, mul3(d, r)), s = lerp(0.5, 1, rnd(seed, i + 460)); if (p[2] > floor[2]) pxGlow('mkTri', pxFacing(p, s, s, i * 1.3 + l, 0.1), [0.9, 2.4, 9], 1.5 * Math.min(1, l * 5) * (1 - l)); }
    }
  }

  // Bassquake.
  /** The wedge's ground: from Miks's feet 40 m out, 30° to either side, laid on the floors under it (x along his aim, y to his right). */
  function mkWedgeGeo(g, foot, yaw) {
    if (g.wedgeGeo) return g.wedgeGeo;
    const xyz = [], st = [], extra = [], idx = [], n = 56, m = 44, high = Array(m + 1).fill(foot[2]), a0 = yaw * DEG;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      const r = Math.max(i / n * 40, 0.05), q = (j / m - 0.5) * 60 * DEG, x = Math.cos(q) * r, y = Math.sin(q) * r, h = stage.ground(foot[0] + Math.sin(a0 + q) * r, foot[1] + Math.cos(a0 + q) * r), k = i * (m + 1) + j;
      if (Number.isFinite(h) && Math.abs(h - foot[2]) < MIKS.wedge.tall) high[j] = h;
      xyz.push(x, y, high[j] - foot[2]); st.push(r / 40, j / m); extra.push(r, q);
      if (i && j) idx.push(k - m - 2, k - 1, k - m - 1, k - 1, k, k - m - 1);
    }
    return (g.wedgeGeo = pxGeometry(xyz, st, 'aFlat', extra, idx));
  }
  function drawBassquake3d(g) {
    const t = now.t, look = MK_SIDE[g.side], seed = seedOf(`miks:${g.effect}`), ms = t - g.launch, W = MIKS.wedge, hit = g.blast == null ? -1 : t - g.blast; if (ms < -1000 || !g.path.length || t > Math.max(g.end + 300, (g.blast ?? g.end) + 4600)) return;
    const pose = skPose(g, Math.min(t, g.blast ?? t)), c = t / 1000;
    if (!g.apex) { const q = skPose(g, g.blast ?? g.path[g.path.length - 1][0]), f = pxPawn(q.at).feet; g.apex = [f[0], f[1], f[2]]; g.aim = q.yaw; }
    const geo = mkWedgeGeo(g, g.apex, g.aim), axes_ = yaw => { const x = [Math.sin(yaw * DEG), Math.cos(yaw * DEG), 0]; return [x, [x[1], -x[0], 0], [0, 0, 1]]; };
    if (hit < 0 || hit < 250) {
      // His hands heating up, then the clap.
      const me = mkBody([...skPose(g, t).at, pose.yaw]), warm = clampJ((ms + 1000) / 700, 0, 1);
      if (hit < 0) for (const s of [-1, 1]) {
        const near = clampJ((ms - 1300) / 300, 0, 1), hand = add3(me.feet, add3(add3(mul3(me.front, 0.6 * me.k), mul3(me.right, s * lerp(0.42, 0.1, near) * me.k)), [0, 0, 1.4 * me.k]));
        pxGlow('pxSoft', pxFacing(hand, 0.9 * me.k, 0.9 * me.k, 0, 0.2), s < 0 ? [2.6, 1, 6] : MK_OWN.orangeLight, 0.75 * warm);
        skStream(ms + 1000, 200, 500, (i, l) => mkCard('mkShock', pxFacing(hand, lerp(0.3, 1.1, l) * me.k, lerp(0.3, 1.1, l) * me.k, i, 0.25), s < 0 ? MK_OWN.lilac : MK_OWN.orange, 0.9 * (1 - l), 3, 3, l * 6));
        mkCard('mkWave', pxFacing(hand, 0.8 * me.k, 0.5 * me.k, 0, 0.3), s < 0 ? [3, 1.4, 6] : [7, 2, 0.4], warm * (0.75 + 0.25 * Math.sin(t / 40 + s)), 3, 3, 0);
      }
    }
    if (ms >= 0 && hit < 0) {
      const l = ms / 1600, over = g.blast == null && t > g.end ? 1 - clampJ((t - g.end) / 1000, 0, 1) : 1, f = pxPawn(pose.at).feet;
      mkGroundOn('mkWedge', geo, axes_(pose.yaw), [f[0], f[1], f[2] + 0.2], { ground: MK_OWN.plum, line: look.wedge, hot: look.heat, alpha: over, shown: omKeys([[0, 0.02], [0.25, 1.05]], l), heat: omKeys([[0, 0.12], [0.5, 0.2], [0.8, 1], [1, 1]], l), run: 0.1 + l * 1.6, front: -1, fill: 0.48 });
    }
    if (hit >= 0) {
      const at = g.apex, yaw = g.aim, fwd = axes_(yaw)[0], mid = add3(at, [0, 0, 1.2]), face = unrealAxes([0, yaw, 0]);
      if (hit < 2000) { const l = hit / 2000, f = hit / 300; mkGroundOn('mkWedge', geo, axes_(yaw), [at[0], at[1], at[2] + 0.22], { ground: mixv([0.95, 0.52, 0.24], [0.6, 0.32, 0.2], clampJ(l * 2, 0, 1)), line: mixv(look.heat, [1, 0.62, 0.3], clampJ(l * 3, 0, 1)), hot: [1, 0.96, 0.82], alpha: omKeys([[0, 1], [0.21, 1], [0.53, 0.6], [0.95, 0]], l), shown: 1.05, heat: clampJ(1 - l * 1.6, 0, 1), run: 1.7 + l * 5, front: f < 1.12 ? f : 1.2, fill: 0.55 * (1 - l) }); }
      if (hit < 200) {
        const l = hit / 200;
        fdPut('mkDisc', face, 0.01 * lerp(1.2, 4.8, l), add3(mid, mul3(fwd, 1.5 + 5 * l)), { tint: [1, 0.74, 0.46], alpha: 1 - l, at: l }); fdPut('mkDisc', face, 0.01 * lerp(5, 20, l), add3(mid, mul3(fwd, 15 + 7 * l)), { tint: [1, 0.74, 0.46], alpha: 0.85 * (1 - l), at: l });
        fdPut('mkCone', face, [0.1, 0.07, 0.07], mid, { tint: [1, 0.72, 0.36], alpha: 0.8 * (1 - l), at: lerp(-1, 1, l) });
      }
      [[1.5, 0, 0.75, 3.75, 1.55], [9, 50, 1.75, 8.75, 3.1], [16.5, 100, 2.75, 13.75, 3.1], [24, 150, 3.75, 18.75, 3.1]].forEach(([far, born, small, big, thick], i) => {
        const l = lifeOf(hit, born, 2000); if (l < 0) return;
        const s = l * 2, r = lerp(small, big, easeOut3(l)) / 100, p = add3(mid, mul3(fwd, far + 6 * (1 - Math.exp(-s))));
        fdPut('mkRing', unrealAxes([0, yaw, rnd(seed, i) * 360 + l * 25]), [thick / 17.2 * lerp(0.5, 1, l), r, r], p, { tint: l < 0.1 ? [1, 0.78, 0.5] : mixv([1, 0.62, 0.3], [0.92, 0.45, 0.32], l), alpha: omKeys([[0, 0.95], [0.1, 0.62], [0.6, 0.4], [1, 0]], l), gone: clampJ((l - 0.45) * 1.7, 0, 0.95), clock: c });
      });
      // The clap at his hands, the puff in front of him, dust along the wedge.
      const clap = add3(at, add3(mul3(fwd, 0.8), [0, 0, 1.4]));
      if (hit < 260) { const l = hit / 260; mkCard('mkStar', pxFacing(clap, 2.6 * lerp(0.7, 1.4, l), 2.6 * lerp(0.7, 1.4, l), 0, 0.5), [8, 5, 2], 1.4 * (1 - l), 3, 3, l * 8); mkSoft(clap, 3.4, l, MK_OWN.lilacLight, 1 - l); }
      for (let i = 0; i < 40; i++) { const own = lerp(700, 1200, rnd(seed, i + 40)), far = lerp(1, 30, rnd(seed, i + 60) ** 1.3), l = lifeOf(hit, far * 7.5, own); if (l < 0) continue; const q = (yaw + lerp(-27, 27, rnd(seed, i + 80))) * DEG, x = at[0] + Math.sin(q) * (far + 2.5 * easeOut3(l)), y = at[1] + Math.cos(q) * (far + 2.5 * easeOut3(l)), h = stage.ground(x, y), w = lerp(1.2, 3.4, l) * (far < 4 ? 0.8 : 1); if (Number.isFinite(h) && Math.abs(h - at[2]) < W.tall) mkCard('mkSmoke', pxFacing([x, y, h + 0.35 * w], w, w * 0.8, rnd(seed, i) * 6, 0.1), [0.74, 0.62, 0.52], 0.42 * (1 - l), 4, 4, l * 15); }
    }
    // Who is deaf: the sound wave over their head, for eight seconds; the push's streaks at first.
    for (const d of g.deaf) {
      if (t < d.from || t > d.to + 300 || !d.path?.length) continue;
      const on = t - d.from, { feet, k } = pxPawn(pathAt(d.path, t)), head = add3(feet, [0, 0, 2.25 * k]), a = Math.min(1, on / 120) * (on < 5200 ? 1 : lerp(1, 0.55, (on - 5200) / 2800)) * clampJ(1 - (t - d.to) / 300, 0, 1), s = fx.grown(0.8, 26, head, 2) * k;
      kjPut('mkDeaf', pxFacing(head, 1.5 * s, 0.85 * s, 0, 0.2), { tint: [1, 0.55, 1], back: [0.55, 0.3, 0.9], alpha: a, clock: on / 1000 }); pxGlow('pxSoft', pxFacing(head, 1.7 * s, 1.1 * s, 0, 0.1), [2.6, 0.8, 4], 0.4 * a);
      if (on < 700) { const l = on / 700; mkCard('mkShock', pxFacing(add3(feet, [0, 0, k]), 2.6 * k * lerp(0.5, 1.4, l), 2.6 * k * lerp(0.5, 1.4, l), 0, 0.6), [1, 0.75, 0.4], 1 - l, 3, 3, l * 8); }
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, his own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  // Miks: his speaker, the ball, the shell of pentagons, a healing ribbon, the smoke's ball, a small ring, the ultimate's disc, cone and ring, a chip.
  const [mkSpeakerM, mkDomeM, mkShellM, mkRibbonM, mkBallM, mkLoopM, mkDiscM, mkConeM, mkRingM, mkChipM] =
    ['speaker', 'dome', 'shell', 'ribbon', 'ball', 'loop', 'disc', 'cone', 'ring', 'chip'].map(n => models['miks-' + n]);
  const mkBallG = fx.keep(mkBallM.geometry.clone()); mkBallG.scale(0.02, 0.02, 0.02);
  const mkSolid = (key, shape, looks, data) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(shape, looks[0]), new THREE.Mesh(shape, looks[1])); Object.assign(m.userData, data()); return m; });
  const mkPlain = [false, true].map(d => skyeChunkMaterial(d)), mkPlainData = () => ({ tint: v3(), deep: v3(), glow: 0 });
  mkSolid('mkSpeaker', mkSpeakerM.geometry, mkPlain, mkPlainData); mkSolid('mkChip', mkChipM.geometry, mkPlain, mkPlainData);
  mkSolid('mkSmokeBall', mkBallG, [false, true].map(d => miksSmokeMaterial(tex.mkBands, tex.mkDots, tex.mkFlow, tex.mkRamp, tex.mkTorn, d)), () => ({ clock: 0, gone: 0, foe: 0, wipe: -2 }));
  pool('mkDome', mkDomeM.geometry, miksDomeMaterial(), () => ({ tint: v3(), alpha: 1, firm: 4 })); pool('mkShell', mkShellM.geometry, miksShellMaterial(tex.mkPlates), () => ({ tint: v3(), alpha: 1 }));
  pool('mkFloor', fx.square, miksFloorMaterial(tex.mkPeaks), () => ({ ground: v3(), line: v3(), alpha: 1, fill: 0, ring: 1, spike: 0, clock: 0 }));
  { const look = miksTrailMaterial(); fx.pool('mkTrail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }
  pool('mkRibbon', mkRibbonM.geometry, miksHealMaterial(tex.mkWisp), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('mkLines', mkBallG, miksLineMaterial(tex.mkFlow, tex.mkLine), () => ({ tint: v3(), alpha: 1, clock: 0, open: 1.3, count: 10 }));
  pool('mkWarn', mkBallG, brimWarnMaterial(tex.mkTris), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('mkNora', fx.square, miksWaveMaterial(tex.mkString), () => ({ tint: v3(), alpha: 1, at: 0, thin: 1 }));
  pool('mkFlame', fx.square, miksFlameMaterial(tex.mkSwirl, tex.mkStim), () => ({ alpha: 1, clock: 0, cool: 0, seed: 0 }));
  pool('mkTime', fx.square, miksTimeMaterial(), () => ({ left: 1, alpha: 1, foe: 0 }));
  pool('mkLoop', mkLoopM.geometry, miksLoopMaterial(), () => ({ tint: v3(), alpha: 1 }));
  pool('mkWedge', fx.square, miksWedgeMaterial(tex.mkBands, tex.mkSpikes), () => ({ ground: v3(), line: v3(), hot: v3(), alpha: 1, shown: 1, heat: 0, run: 0, front: -1, fill: 0.4 }));
  pool('mkRing', mkRingM.geometry, miksRingMaterial(tex.mkGrain), () => ({ tint: v3(), alpha: 1, gone: 0, clock: 0 }));
  pool('mkDisc', mkDiscM.geometry, miksRushMaterial(tex.mkStreaks, false), () => ({ tint: v3(), alpha: 1, at: 0 })); pool('mkCone', mkConeM.geometry, miksRushMaterial(tex.mkStreaks, true), () => ({ tint: v3(), alpha: 1, at: 0 }));
  pool('mkDeaf', fx.square, miksDeafMaterial(tex.mkShape), () => ({ tint: v3(), back: v3(), alpha: 1, clock: 0 }));
  const mkRound = () => ({ tint: v3(), alpha: 1, at: 0, gone: 0 }), mkCell = () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 });
  pool('mkHalo', fx.square, jettRoundMaterial(tex.mkGrain, { inner: 0.84, outer: 1, tile: 5, cut: [0.02, 0.2] }), mkRound); pool('mkFoot', fx.square, jettRoundMaterial(tex.mkGrain, { inner: 0.7, outer: 1, tile: 5, twist: 0.2, cut: [0.15, 0.55] }), mkRound);
  for (const [key, map, channel] of [['mkShock', tex.mkShocks, 'r'], ['mkSmoke', tex.mkPuffs, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), mkCell);
  for (const [key, map, channel] of [['mkPlate', tex.mkPlates, 'g'], ['mkEnergy', tex.mkEnergies, 'r'], ['mkStar', tex.mkStars, 'r'], ['mkWave', tex.mkWaves, 'r'], ['mkPenta', tex.mkPentas, 'r'], ['mkTri', tex.mkTriangle, 'r'], ['mkArrow', tex.mkArrows, 'a']]) pool(key, fx.square, phoenixLightMaterial(map, channel), mkCell);

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      // (what the map decides: who he can see to stim, and that a wall keeps a beat's daze off a player)
      if (!shape.seen) {
        shape.seen = true;
        if (shape.options) pickOption(shape, h => inSight(stage.ray, shape.caster, h));
        if (shape.dazed?.length) shape.dazed = shape.dazed.filter(h => inSight(stage.ray, [shape.at[0], shape.at[1], shape.at[2] + 0.63], h));
      }
      if (shape.kind === 'mpulse') drawMpulse3d(shape);
      else if (shape.kind === 'harmonize') drawHarmonize3d(shape);
      else if (shape.kind === 'waveform') drawWaveform3d(shape);
      else if (shape.kind === 'bassquake') drawBassquake3d(shape);
    },
  };
}
