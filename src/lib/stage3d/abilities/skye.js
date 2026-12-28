// Skye in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Regrowth, Trailblazer, Guiding Light and Seekers
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes skyeShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_skye_app.py), then the app's glue. A change to the page's Skye goes here too.
// From the game files (13.11). Regrowth: 18 m round her while she holds it. Trailblazer: 7.45 m/s for six seconds, the burst reaches 3.5 m.
// Guiding Light: charged after 0.75 s, two seconds at most, the flash 0.3 s after it ends. Seekers: 6.5 m/s, 7.5 once they see their target,
// nearsight for three seconds.
// The app's own (skyeShapes.ts): when the wolf leaps and when a seeker sees its target, from how fast they go; who the wolf dazed, from where
// they are and from the walls. What the file does not have is not drawn: every shot the wolf took but the last.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, mix, clamp, smoothstep, max, min, dot, normalize, dFdx, dFdy, positionWorld,
  select, abs, sqrt, floor, fract, sin, positionLocal, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { inSight } from './tejoMap.js';
import { DEG, clampJ, lerp, add3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Skye needs, and the textures by role (some are other agents'). */
export const SKYE_MODELS = [...['band', 'bloom', 'curly', 'castq', 'form', 'loop', 'caste', 'wrap', 'castx', 'raise', 'ring', 'chunk', 'wood', 'bark'].map(n => `skye-${n}`), 'skye-wolf', 'skye-hawk', 'skye-flower', 'deadlock-loop'];
export const SKYE_ROLES = [
  'skWolfDF', 'skWolfMask', 'skCells', 'skHawkDF', 'skHawkMask', 'skFlowerDF', 'skFlowerMask', 'skLeaves', 'skWisps', 'skLeafs', 'skHawktail', 'skTentacleTex',
  'skBursts', 'skPoofs', 'skCharges', 'skEthers', 'skStarsH', 'skStarsL', 'skImpacts', 'skFans', 'brSoft', 'omGlowTex', 'pxStar', 'pxGodC',
  'pxGodR', 'pxGodF', 'dlStrip', 'kyTri',
];
export const SKYE_KINDS = ['regrowth', 'trailblazer', 'guidinglight', 'seeker'];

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

/** Skye's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape. */
export function createSkye(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit she draws with, her materials and her draws ─────────────────────
  const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function fxGlow(at, r, inner, outer, deep, alpha) {
    if (!(alpha > 0) || !(r > 0)) return;
    const mesh = fx.place(fx.take('glow'), fx.facingSquare(r, r, at, 0, r * 0.9));
    mesh.userData.inner.set(...inner); mesh.userData.outer.set(...outer); mesh.userData.deep.set(...deep); mesh.userData.alpha = Math.min(alpha, 1);
  }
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
  /** A pool's mesh on a placed square, its values set. */
  function kjPut(key, placed, values) {
    const u = fx.place(fx.take(key), placed).userData;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) u[k].set(...v); else u[k] = v; }
  }

  const SKYE = {
    zone: { reach: 17.73, scale: 0.175, tall: 0.35, up: 0.65 },
    wolf: { size: 0.01, sink: 0.6, stride: 5.96, clip: 0.8, form: 750, blast: 3.5 },
    hawk: { size: 0.01, ball: 5.85, lean: 0.08, most: 50 },
    pack: { size: 0.015, intro: 833, tail: 600 },
  };
  const SK_SIDE = {
    ally: { foe: 0, energy: [0.16, 0.94, 0.42], burn: [0.55, 1, 0.45], edge: [0.1, 0.5, 0.25], glow: [0.4, 4, 1.4], swirl: [0.25, 0.95, 0.75], ball: [[0.95, 1, 0.55], [0.35, 0.95, 0.5]], ballGlow: [2.2, 5, 0.6], star: [3, 4, 0.6], shard: [0.3, 0.95, 0.5], shardDeep: [0.05, 0.4, 0.28],
      burst: [0.45, 0.95, 0.8], streak: [[0.95, 1, 0.45], [0.95, 0.5, 0.4]], tail: [[1, 0.92, 0.6], [0.3, 0.7, 0.42]], tentacle: [[0.4, 0.6, 0.25], [0.5, 1, 0.82]], spark: [0.6, 4, 1], leaves: [[0.42, 0.72, 0.22], [0.25, 0.55, 0.2], [0.6, 0.78, 0.3]] },
    enemy: { foe: 1, energy: [1, 0.26, 0.24], burn: [1, 0.4, 0.3], edge: [0.85, 0.08, 0.08], glow: [5, 0.6, 0.5], swirl: [1, 0.5, 0.42], ball: [[1, 0.72, 0.6], [1, 0.22, 0.2]], ballGlow: [6, 0.9, 0.7], star: [5, 1.4, 0.9], shard: [1, 0.42, 0.36], shardDeep: [0.45, 0.04, 0.05],
      burst: [1, 0.5, 0.48], streak: [[1, 0.45, 0.4], [1, 0.1, 0.2]], tail: [[1, 0.75, 0.55], [0.85, 0.25, 0.25]], tentacle: [[0.6, 0.3, 0.2], [1, 0.45, 0.42]], spark: [6, 0.8, 0.7], leaves: [[0.42, 0.72, 0.22], [0.85, 0.25, 0.2], [0.6, 0.6, 0.25]] },
  };
  /** The same for both teams: the wolf's brown and orange leaves, the heal's green, the gold of a charged hawk, bark. */
  const SK_OWN = { brown: [[0.66, 0.36, 0.26], [0.83, 0.58, 0.27], [0.5, 0.26, 0.15]], heal: [0.4, 3.2, 1.6], gold: [9, 4, 0.5], wood: [0.45, 0.42, 0.36], leafA: [0.5, 0.7, 0.46], leafB: [0.5, 0.42, 0.18], mulchA: [0.78, 0.55, 0.28], mulchB: [0.36, 0.22, 0.08] };

  // The materials.
  /** Her beasts: the game's colours in the board's light, what glows on them (`mask`) in the team's energy, a bright rim where the leaves are still
   *  closing (`gone`, 1 not there yet, 0 whole), the team at the outline. */
  function skyeBeastMaterial(df, mask, cells, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const energy = userData('energy', 'vec3'), burn = userData('burn', 'vec3'), edge = userData('edge', 'vec3'), lit = userData('lit', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), rank = texture(cells, st.mul(3)).level(0).r.mul(0.9).add(0.05);
      Discard(rank.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.75).add(n.z.mul(0.2).add(0.42)), c = fx.untone(min(texture(df, st).rgb.mul(light.mul(1.4).add(0.15)), vec3(0.95)));
      const near = smoothstep(gone, gone.add(0.22), rank).oneMinus().mul(step(0.01, gone));
      return vec4(mix(mix(c, fx.untoneHeld(energy.mul(light.mul(0.62).add(0.5))), clamp(texture(mask, st).r.mul(lit), 0, 1)), fx.untoneHeld(burn), near).add(fx.untoneHeld(edge).mul(pow(facingK().oneMinus(), 2.6))), 1);
    })();
    return m;
  }
  /** The wolf's tail (Q_Wolftail_Inst), drawn as a band behind it: leaves running down it, orange over the team's energy, ragged at its end. */
  function skyeTailMaterial(leaves) {
    const m = fx.overlay();
    const clock = userData('clock', 'float'), gone = userData('gone', 'float'), energy = userData('energy', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(leaves, vec2(st.y.mul(0.86), st.x.mul(1.4).sub(clock.mul(0.6)))).r, d = abs(st.y.mul(2).sub(1));
      const a = smoothstep(0.3, 0.42, k.add(d.oneMinus().mul(0.5)).sub(d.mul(d).mul(0.55)).sub(st.x.mul(st.x).mul(0.45))).mul(gone.oneMinus());
      return vec4(fx.untoneHeld(mix(mix(vec3(0.42, 0.2, 0.06), energy.mul(0.75), step(0.68, k).mul(0.7)), vec3(1, 0.62, 0.12), smoothstep(0.35, 0.7, k).mul(smoothstep(0.7, 0.2, d)))), a.mul(0.92));
    })();
    return m;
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
  /** A leaf (Leaves24x4: four of them, shaded in R, cut out in A) on a card; `whole`, on a curled mesh. */
  function skyeLeafMaterial(map, whole = false) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4');
    m.colorNode = Fn(() => {
      const st = whole ? meshUV() : vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), k = texture(map, cell.xy.add(st.clamp(0.02, 0.98).mul(cell.zw)));
      return vec4(fx.untoneHeld(tint.mul(k.r.mul(0.85).add(0.4))), smoothstep(0.35, 0.6, k.a).mul(alpha));
    })();
    return m;
  }
  /** A strip of leaves turning round something (MulchSwirls): cut from the leaf pattern, thin light between them; `head` runs along it, `long` of it shows. */
  function skyeSwirlMaterial(leaves, wisps, tile, along = 'v') {
    const m = fx.overlay();
    const a = userData('leafA', 'vec3'), b = userData('leafB', 'vec3'), wisp = userData('wisp', 'vec3'), alpha = userData('alpha', 'float'), head = userData('head', 'float'), long = userData('long', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const uv = meshUV(), st = along === 'v' ? uv : uv.yx, k = texture(leaves, vec2(st.x.mul(tile[0]), st.y.mul(tile[1]).sub(clock))).r, w = texture(wisps, vec2(st.x.mul(tile[0]), st.y.mul(tile[1] * 0.5).sub(clock.mul(1.4)))).r;
      const ragged = k.sub(0.5).mul(0.3), front = head.sub(st.y).add(ragged), back = st.y.sub(head.sub(long)).add(ragged), side = abs(st.x.mul(2).sub(1));
      const shown = smoothstep(0, 0.05, front).mul(smoothstep(0, 0.35, back)), leaf = smoothstep(0.34, 0.44, k.sub(side.mul(side).mul(0.3))), light = smoothstep(0.5, 0.8, w);
      return vec4(fx.untoneHeld(mix(mix(b, a, k), wisp, max(light, smoothstep(0.12, 0.02, front)).mul(0.85))), max(leaf.mul(0.92), light.mul(0.8)).mul(shown).mul(alpha));
    })();
    return m;
  }
  /** Regrowth's band (HealRing_Inst): leaves 18 times round and 3 up, scrolling, thinner to the top, green to cyan light on them. */
  function skyeBandMaterial(leaves, wisps) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), open = userData('open', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), v = st.y, bend = sin(st.x.mul(37.7).add(clock.mul(2.2))).mul(0.05);
      const k = texture(leaves, vec2(st.x.mul(18).add(clock.mul(0.35)), v.add(bend).mul(3).add(clock.mul(0.3)))).r, w = texture(wisps, vec2(st.x.mul(8).sub(clock.mul(0.12)), v.mul(1.2).add(clock.mul(0.35)))).r;
      const foot = smoothstep(0.05, 0.85, v), thick = k.add(foot.mul(0.62)).sub(0.86).sub(open.oneMinus().mul(0.6)), leaf = smoothstep(0, 0.045, thick), rim = smoothstep(0.1, 0.02, thick).mul(leaf);
      const light = smoothstep(0.42, 0.75, w).mul(smoothstep(0.02, 0.6, v)).mul(smoothstep(1, 0.93, v)), fade = smoothstep(1, 0.96, v);
      const c = mix(mix(vec3(0.3, 0.24, 0.1), vec3(0.42, 0.68, 0.34), k), mix(vec3(0.3, 1, 0.75), vec3(0.3, 1, 0.35), v), max(light, rim.mul(0.8)));
      return vec4(fx.untoneHeld(c), max(leaf.mul(0.85), light.mul(0.75)).max(foot.mul(0.14)).mul(fade).mul(alpha));
    })();
    return m;
  }
  /** The ring a burst throws out (SDOME_Cutout2, turned to the eye): leaves with their tips outwards. */
  function skyeRingMaterial(leaves) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = vec2(positionLocal.y, positionLocal.z).div(100), d = p.length(), k = texture(leaves, vec2(pxAround(p.y, p.x).mul(7), d.mul(-1.6).add(clock.mul(0.5)))).r;
      const at = k.sub(0.42).sub(smoothstep(0.55, 0.2, d)).sub(smoothstep(0.86, 1, d).mul(0.6)).sub(clock.mul(0.3)), a = smoothstep(0, 0.05, at);
      return vec4(fx.untoneHeld(mix(deep, tint, smoothstep(0.35, 0.85, k))), a.mul(0.95).mul(alpha));
    })();
    return m;
  }
  /** A band behind something that flies: `map` along it from its head, two colours. */
  function skyeRibbonMaterial(map) {
    const m = fx.overlay();
    const head = userData('head', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(map, vec2(st.x.clamp(0.01, 0.99), st.y)).r;
      return vec4(fx.untoneHeld(mix(mix(head, tail, st.x), vec3(1), smoothstep(0.7, 1, k).mul(0.3))), smoothstep(0.12, 0.5, k).mul(alpha));
    })();
    return m;
  }
  /** The burning ball a hawk folds into: a soft sphere, pale in its middle. */
  function skyeBallMaterial() {
    const m = fx.overlay();
    const inner = userData('inner', 'vec3'), outer = userData('outer', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const d = positionLocal.xy.length(), k = smoothstep(1, 0.1, d);
      return vec4(fx.untoneHeld(mix(outer, inner, smoothstep(0.35, 0.95, k))), pow(k, 0.8).mul(alpha));
    })();
    return m;
  }

  // The pieces.
  const skCard = (key, placed, tint, alpha, cols, rows, f) => pxGlow(key, placed, tint, alpha, {}, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  const skLeaf = (p, w, long, rot, tint, alpha, i) => { const s = w * fx.grown(w, 4.5, p, 5); skCard('skLeaf', pxFacing(p, s, s * long, rot, 0.05), tint, alpha, 2, 2, i % 4); };
  /** A curled leaf turning in the air. */
  function skCurly(p, size, seed, i, s, tint, alpha) {
    if (!(alpha > 0.01)) return;
    const f = turnAbout(unrealAxes([rnd(seed, i + 1) * 360, rnd(seed, i + 2) * 360, s * 300 * (i % 2 ? 1 : -1)]), s * 4 + i), k = size / 61 * fx.grown(size, 7, p, 4);
    fdPut('skCurly', f, k, p, { tint, alpha, cell: [0.02, 0.02, 0.46, 0.46] });
  }
  /** Leaves (and curled ones) thrown from `at`, slowed by the air and falling. */
  function skThrow(at, ms, seed, tints, n, { speed = 4, drag = 2.75, size = [0.07, 0.14], life = [500, 900], up = 1.5, fall = 2.5, long = 1.7, start = 0.2, delay = 0, curly = 0, low = -0.5 } = {}) {
    for (let i = 0; i < n + curly; i++) {
      const own = lerp(life[0], life[1], rnd(seed, i + 11)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 31, low), far = speed * lerp(0.45, 1, rnd(seed, i + 51)) * (1 - Math.exp(-drag * s)) / drag + start, p = add3(at, [d[0] * far, d[1] * far, d[2] * far + up * (1 - Math.exp(-drag * s)) / drag - fall * s * s / 2]);
      const tint = tints[i % tints.length], a = Math.min(1, (1 - l) * 4), w = lerp(size[0], size[1], rnd(seed, i + 71));
      if (i < n) skLeaf(p, w, long, rnd(seed, i + 91) * 6.283 + s * 6 * (i % 2 ? 1 : -1), tint, a, i); else skCurly(p, w * 2.2, seed, i, s, tint, a);
    }
  }
  /** What comes off something all the time: one every `every` ms, `life` long each; `put(i, l, s, born)`. */
  function skStream(ms, every, life, put, stop = 1e9) { for (let i = Math.max(0, Math.ceil((ms - life) / every)), n = Math.floor(Math.min(ms, stop) / every); i <= n; i++) { const born = i * every, l = (ms - born) / life; if (l >= 0 && l < 1) put(i, l, l * life / 1000, born); } }
  /** Points of light thrown out and sinking. */
  function skSparks(at, ms, seed, n, tint, { speed = 3, life = 900, delay = 0, size = 0.12, start = 0.2 } = {}) {
    for (let i = 0; i < n; i++) { const own = life * lerp(0.6, 1.3, rnd(seed, i + 7)), l = lifeOf(ms, delay, own); if (l < 0) continue; const s = l * own / 1000, d = kyDir(seed, i + 27, -0.4), far = start + speed * lerp(0.3, 1, rnd(seed, i + 47)) * (1 - Math.exp(-3 * s)) / 3, p = add3(at, [d[0] * far, d[1] * far, d[2] * far - 0.5 * s * s]), w = size * 2 * fx.grown(size, 3, p, 6); pxGlow('pxSoft', pxFacing(p, w, w, 0, 0.05), tint, 1.3 * Math.sin(Math.PI * Math.min(1, l * 0.9 + 0.1))); }
  }
  const skEther = (at, size, l, rot, tint, a = 1) => { if (l >= 0 && l < 1) skCard('skEther', pxFacing(at, size, size, rot, 0.2), tint, a, 4, 4, l * 16); };
  /** Crystals (or shards of bark) bursting out of `at` and falling. */
  function skChunks(at, ms, seed, n, tint, deep, { size = [0.1, 0.35], speed = 4, up = 2.2, life = [250, 500], glow = 0.35, key = 'skChunk', of = 115 } = {}) {
    for (let i = 0; i < n; i++) {
      const own = lerp(life[0], life[1], rnd(seed, i + 5)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 25, 0), w = lerp(size[0], size[1], rnd(seed, i + 45)), p = add3(at, [d[0] * speed * s, d[1] * speed * s, (d[2] * speed * 0.5 + up) * s - 9 * s * s]), k = w / of * fx.grown(w, 9, p, 3) * (1 - l * l * 0.8);
      fdPut(key, turnAbout(unrealAxes([rnd(seed, i + 65) * 360, rnd(seed, i + 85) * 360, 0]), s * 9), k, p, { tint, deep, glow: glow * (1 - l) });
    }
  }
  /** The ring of leaves a burst throws, facing the eye, `r` metres. */
  function skRing(at, r, tint, deep, alpha, clock) {
    if (!(alpha > 0.01)) return;
    const b = fx.eyeBack.toArray(), x = fx.eyeRight.toArray(), u = fx.eyeUp.toArray();
    fdPut('skRing', [b, x, u], [r / 200, r / 100, r / 100], at, { tint, deep, alpha, clock });
  }
  const skSwirl = (key, frame_, s, at, colours, head, alpha, more = {}) => { if (alpha > 0.01) fdPut(key, frame_, s, at, { leafA: colours[0], leafB: colours[1], wisp: colours[2], head, long: 0.75, clock: 0, alpha, ...more }); };
  /** Where a thing on a way of rows [t, x, y, z, yaw] is: its place, its turn, how steep and how fast it goes, and how far it has come (m). */
  function skPose(g, t) {
    const rows = g.path;
    if (!g.gone_) { g.gone_ = [0]; for (let i = 1; i < rows.length; i++) g.gone_.push(g.gone_[i - 1] + Math.hypot(rows[i][1] - rows[i - 1][1], rows[i][2] - rows[i - 1][2])); }
    let lo = 0, hi = rows.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (rows[m][0] <= t) lo = m; else hi = m - 1; }
    const a = rows[lo], b = rows[Math.min(lo + 1, rows.length - 1)], f = b[0] > a[0] ? clampJ((t - a[0]) / (b[0] - a[0]), 0, 1) : 0, turn = ((b[4] - a[4]) % 360 + 540) % 360 - 180;
    const was = pathAt(rows, t - 90), next = pathAt(rows, t + 90), flat = Math.hypot(next[0] - was[0], next[1] - was[1]);
    return { at: [1, 2, 3].map(k => lerp(a[k], b[k], f)), yaw: a[4] + turn * f, pitch: flat > 0.15 ? Math.atan2(next[2] - was[2], flat) / DEG : 0, speed: flat / 0.18, far: lerp(g.gone_[lo], g.gone_[Math.min(lo + 1, rows.length - 1)], f) };
  }
  /** Skye while she casts: her feet and her own axes, from [x, y, z, yaw] of the middle of her body. */
  const skBody = c => { const p = pxPawn(c); return { ...p, axes_: unrealAxes([0, c[3], 0]), front: [Math.sin(c[3] * DEG), Math.cos(c[3] * DEG), 0] }; };

  // Regrowth.
  function drawRegrowth3d(g) {
    const t = now.t, look = SK_SIDE[g.side], seed = seedOf(`skye:${g.effect}`), ms = t - g.launch, over = t - g.end; if (t < g.equip || over > 1100 || !g.path.length) return;
    const pose = skPose(g, t), me = skBody([...pose.at, pose.yaw]), floor_ = me.feet[2], hand = add3(me.feet, add3(mul3(me.front, 0.5 * me.k + 0.1), [0, 0, 1.2 * me.k]));
    // The flower in her hands: four blossoms opening, the bud's light (red for an enemy).
    const out = clampJ((t - g.equip) / 350, 0, 1) * clampJ(1 - over / 250, 0, 1);
    if (out > 0.02) {
      const s = 0.0034 * me.k * easeOut3(out) * fx.grown(0.34, 13, hand, 2.5), spin = t / 900;
      for (let i = 0; i < 4; i++) fdPut('skBloom', turnAbout(unrealAxes([i ? 24 * i - 20 : 0, i * 90, 0]), spin * (i % 2 ? 1 : -0.7)), s * (1.15 - i * 0.2), add3(hand, [0, 0, i * 0.05 * me.k]), { tint: i % 2 ? [0.62, 1, 0.3] : [0.35, 0.88, 0.2], deep: [0.1, 0.42, 0.08], glow: 0.35 });
      pxGlow('pxSoft', pxFacing(hand, 0.95 * me.k, 0.95 * me.k, 0, 0.1), look.foe ? [5, 0.6, 0.4] : [1.4, 3, 0.4], 0.75 * out);
      skEther(hand, 0.7 * me.k, (t / 420) % 1, Math.floor(t / 420) * 2.4, look.foe ? [4, 0.8, 0.5] : [2.4, 3, 0.4], out);
      if (over < 0) skStream(t - g.equip, 90, 600, (i, l, s_) => { const a = rnd(seed, i) * 6.283 + s_ * 5, r = lerp(0.15, 0.5, l) * me.k; pxGlow('pxSoft', pxFacing(add3(hand, [Math.cos(a) * r, Math.sin(a) * r, 0.5 * l]), 0.1, 0.1, 0, 0.1), look.spark, 1 - l); });
    }
    if (ms < 0) return;
    // The zone: the leaf band at the edge of her reach, going with her; leaves marking the edge, leaves round her, pollen and the flash at the start.
    const Z = SKYE.zone, mid = [pose.at[0], pose.at[1], floor_], grow = omKeys([[0, 0.02], [75, 0.3], [225, 0.72], [425, 0.985], [500, 1]], ms), fade = clampJ(1 - over / 600, 0, 1), clock = ms / 1000;
    if (fade > 0) fdPut('skBand', FLAT, [Z.scale * grow, Z.scale * grow, Z.tall * lerp(0.4, 1, grow)], add3(mid, [0, 0, Z.up]), { alpha: fade, clock, open: over < 0 ? 1 : fade });
    if (fade > 0) stage.mark({ at: mid, r: 17.7 * grow, tint: [0.3, 0.95, 0.5], alpha: 0.6 * fade, width: 0.14, trail: 1.2 });
    skStream(ms, 10, 650, (i, l, s) => {
      const a = rnd(seed, i) * 6.283, r = lerp(17.2, 18, rnd(seed, i + 9)) * grow, z = lerp(0.1, 2.4, rnd(seed, i + 19)) + (i % 2 ? 1 : -0.6) * 2 * s, p = [mid[0] + Math.cos(a) * r, mid[1] + Math.sin(a) * r, floor_ + z];
      if (z > 0) skLeaf(p, 0.13, 2.4, Math.sin(i) * 0.6, SK_SIDE.ally.leaves[i % 3], Math.sin(Math.PI * l), i);
    }, g.end - g.launch);
    skStream(ms, 80, 900, (i, l, s) => { const a = rnd(seed, i + 3) * 6.283 + s * 6, r = lerp(0.6, 0.85, l) * me.k; skLeaf(add3(me.feet, [Math.cos(a) * r, Math.sin(a) * r, 0.2 + 2.3 * (1 - Math.exp(-2.75 * s))]), 0.09, 2.6, a, SK_SIDE.ally.leaves[i % 3], Math.sin(Math.PI * l), i); }, g.end - g.launch);
    skStream(ms, 330, 1000, (i, l, s) => { const a = rnd(seed, i + 5) * 6.283 - s * 4, r = 0.75 * me.k; skCurly(add3(me.feet, [Math.cos(a) * r, Math.sin(a) * r, 0.4 + 1.5 * l]), 0.2, seed, i, s, SK_SIDE.ally.leaves[i % 3], Math.sin(Math.PI * l)); }, g.end - g.launch);
    if (ms < 750) skSparks(add3(me.feet, [0, 0, 0.9]), ms, seed, 40, [1.6, 5, 2.4], { speed: 4, life: 620, size: 0.09 });
    if (ms < 420) { const l = ms / 400; pxGlow('pxSoft', pxFlat(mid, 9 * lerp(0.6, 1, l), 0, 0.05), l < 0.35 ? [2.4, 1.8, 0.2] : l < 0.7 ? [0.1, 2.2, 0.9] : [0.1, 1.6, 1.8], 1.5 * Math.sin(Math.PI * clampJ(l, 0, 1))); pxGlow('pxSoft', pxFlat(mid, 7 * l, 0, 0.06), [0.6, 2.4, 0.8], 0.8 * (1 - l)); }
    drawRegrown(g.healed, t, seed);
  }
  /** Who it heals: the star as it starts, a soft green light and leaves turning round them while it runs. There is no beam. */
  function drawRegrown(list, t, seed) {
    for (const h of list || []) {
      if (t < h.from || t > h.to + 900 || !h.path?.length) continue;
      const on = t - h.from, off = t - h.to, { feet, k, out } = pxPawn(pathAt(h.path, t)), chest = add3(feet, [0, 0, 1.1 * k]), run = h.to - h.from, a = clampJ(on / 200, 0, 1) * clampJ(1 - off / 500, 0, 1);
      if (on < 1500) { const l = on / 1500, w = 0.75 * k * omKeys([[0, 0.7], [0.12, 2.5], [0.25, 4.6], [1, 5]], l); pxGlow('skStarH', pxFacing(chest, w, w * 0.72, 0, out), mixv([0.8, 5, 2.6], SK_OWN.heal, l), omKeys([[0, 1.6], [0.25, 1], [0.6, 0.35], [1, 0]], l)); }
      pxGlow('pxSoft', pxFacing(chest, 1.9 * k, 2.3 * k, 0, out + 0.45 * k), SK_OWN.heal, 0.55 * a * (0.85 + 0.15 * Math.sin(on / 160)));
      skStream(on, 90, 700, (i, l, s) => { const b = rnd(seed, i + 13) * 6.283 + s * 7, r = 0.68 * k; skLeaf(add3(feet, [Math.cos(b) * r, Math.sin(b) * r, (0.2 + 1.6 * rnd(seed, i + 23) + 0.5 * l) * k]), 0.12 * k, 2.2, b, SK_SIDE.ally.leaves[i % 3], Math.sin(Math.PI * l), i); }, run);
      skStream(on, 300, 1000, (i, l, s) => { const b = rnd(seed, i + 33) * 6.283 - s * 5, r = 0.72 * k; skCurly(add3(feet, [Math.cos(b) * r, Math.sin(b) * r, (0.3 + 1.5 * l) * k]), 0.24 * k, seed, i, s, SK_SIDE.ally.leaves[i % 3], Math.sin(Math.PI * l)); }, run);
    }
  }

  // Trailblazer.
  /** The wolf at `t`: on its feet, running by how far it has come, stretched in its leap. */
  function skWolf(g, t, look, gone, clock) {
    const pose = skPose(g, t), W = SKYE.wolf, k = fx.grown(1.7, 46, pose.at, 2.6), leap = g.leap != null && t >= g.leap, at = add3(pose.at, [0, 0, -W.sink]);
    const mesh = fdPut('skWolf', unrealAxes([clampJ(pose.pitch, -38, 38), pose.yaw, 0]), W.size * k, at, { energy: look.energy, burn: look.burn, edge: look.edge, lit: 0.55 + 0.15 * Math.sin(clock * 5), gone, clock });
    const run = ['run', -pose.far / W.stride * W.clip, true];
    if (leap) kjPose(mesh, ['leap', (t - g.leap) / 1000, false], run, clampJ((t - g.leap) / 90, 0, 1)); else kjPose(mesh, run);
    // Its tail, streaming behind it.
    const back = [-Math.sin(pose.yaw * DEG), -Math.cos(pose.yaw * DEG)], root = [pose.at[0] + back[0] * 0.5 * k, pose.at[1] + back[1] * 0.5 * k, pose.at[2] - W.sink + 0.86 * k], points = [], halves = [];
    for (let i = 0; i <= 24; i++) { const u = i / 24, s = u * 1.15 * k, sway = Math.sin(clock * 7 - u * 4) * 0.13 * u * k; points.push([root[0] + back[0] * s - back[1] * sway, root[1] + back[1] * s + back[0] * sway, root[2] + (0.16 * Math.sin(u * 3) - 0.16 * u + 0.05 * Math.sin(clock * 9 - u * 5) * u) * k]); halves.push((0.05 + 0.15 * Math.sin(Math.min(1, u * 1.25 + 0.12) * 2.6)) * k); }
    fx.ribbon('skWolfTail', points, halves, { energy: look.energy, clock, gone });
    return { ...pose, k, feet: at };
  }
  function drawTrailblazer3d(g) {
    const t = now.t, look = SK_SIDE[g.side], seed = seedOf(`skye:${g.effect}`), ms = t - g.launch, over = t - g.end, W = SKYE.wolf; if (t < g.summon || over > 3200) return;
    // At Skye: the swirl as she sets it down, leaves round her while she steers it.
    if (g.caster) {
      const me = skBody(g.caster), cast = t - g.summon, l = cast / 700, hand = add3(me.feet, add3(mul3(me.front, 0.6 * me.k), [0, 0, 1.45 * me.k])), mulch = [SK_OWN.mulchA, SK_OWN.mulchB, look.swirl];
      if (l < 1) skSwirl('skCastQ', me.axes_, 0.01 * me.k, me.feet, mulch, lerp(-0.1, 1.7, l), 1, { clock: l });
      if (cast < 400) { skEther(hand, 1.1 * me.k, cast / 400, seed, look.foe ? [6, 0.8, 0.3] : [1, 6, 0.7], 1.2); if (cast < 250) skCard('skBurst', pxFacing(hand, 1.3 * me.k * lerp(0.5, 1, cast / 250), 1.3 * me.k * lerp(0.5, 1, cast / 250), seed, 0.2), look.burst, 1 - cast / 250, 1, 1, 0); }
      if (over < 0 && ms > 0) {
        skStream(ms, 90, 1000, (i, q, s) => { const a = rnd(seed, i) * 6.283 + s * 5, r = 0.72 * me.k; skLeaf(add3(me.feet, [Math.cos(a) * r, Math.sin(a) * r, (0.6 + 1.2 * rnd(seed, i + 4)) * me.k + 0.3 * q]), 0.1, 2.2, a, SK_OWN.brown[i % 3], Math.sin(Math.PI * q), i); });
        skStream(ms, 420, 1000, (i, q) => skSwirl('skLoop', unrealAxes([20 * Math.sin(i * 2.1), i * 137, 18]), 0.026 * me.k, add3(me.feet, [0, 0, (1.05 + 0.3 * q) * me.k]), mulch, lerp(0, 1.7, q), 0.85, { clock: q * 0.6 }));
      }
    }
    if (ms < 0) return;
    if (over < 0) {
      const wolf = skWolf(g, t, look, clampJ(1 - ms / W.form * 1.1, 0, 1), ms / 1000), mid = add3(wolf.feet, [0, 0, 0.7 * wolf.k]);
      if (ms < 720) {
        const l = ms / 700; skSwirl('skForm', FLAT, [0.0062, 0.0062, 0.0152], add3(wolf.feet, [0, 0, 1.1]), [SK_OWN.mulchA, SK_OWN.mulchB, look.swirl], lerp(0, 1.8, clampJ(l, 0, 1)), 1, { clock: l });
        if (ms < 400) pxGlow('pxSoft', pxFacing(mid, 2.7, 2.7, 0, 0.3), look.glow, 1.1 * Math.sin(Math.PI * ms / 400));
        for (let i = 0; i < 5; i++) skEther(add3(mid, mul3(kyDir(seed, i, -0.3), 0.6)), 0.9, (ms - i * 100) / 300, i * 1.7, look.glow, 1.2);
        skThrow(add3(wolf.feet, [0, 0, 0.3]), ms, seed, SK_OWN.brown, 26, { speed: 2.6, up: 6, fall: 3, size: [0.09, 0.2], life: [300, 700] });
      }
      // Leaves it loses on the way.
      skStream(ms, 85, 750, (i, l, s, born) => { const p = pathAt(g.path, g.launch + born), a = rnd(seed, i) * 6.283, r = 0.15 + 0.5 * s; skLeaf(add3(p, [Math.cos(a) * r, Math.sin(a) * r, 0.25 * rnd(seed, i + 2) + 0.4 * s - 1.1 * s * s]), 0.11, 1.9, a + s * 6, SK_OWN.brown[i % 3], 1 - l * l, i); });
      skStream(ms, 230, 900, (i, l, s, born) => { const p = pathAt(g.path, g.launch + born), a = rnd(seed, i + 6) * 6.283; skCurly(add3(p, [Math.cos(a) * 0.4 * s, Math.sin(a) * 0.4 * s, 0.2 + 0.3 * s - 0.9 * s * s]), 0.28, seed, i, s, look.foe && i % 2 ? [0.85, 0.2, 0.16] : SK_OWN.brown[i % 3], 1 - l * l); });
      for (const h of g.hits) if (t >= h && t < h + 260) { const l = (t - h) / 260; pxGlow('pxSoft', pxFacing(mid, 1.5, 1.5, 0, 0.5), look.glow, 0.9 * (1 - l)); skThrow(mid, t - h, seed + h % 91, SK_OWN.brown, 7, { speed: 5, life: [180, 260] }); }
    } else if (g.how === 'burst') skBlast(g.at, over, seed, look);
    else skFall(add3(g.at, [0, 0, 0.1]), over, seed, look, SK_OWN.brown);
    drawConcussed(g.dazed, t);
  }
  /** Where the leap lands: the ring of leaves 3.3 to 4.2 m wide, the splat, green crystals and leaves. */
  function skBlast(at, ms, seed, look) {
    if (ms > 1700) return;
    const l = ms / 400, g6 = ms / 600, b = ms / 500;
    if (l < 1) skRing(at, lerp(3.34, 4.2, easeOut3(l)), mixv([1, 0.9, 0.42], [0.72, 0.45, 0.25], l), [0.45, 0.26, 0.1], Math.min(1, (1 - l) * 3), l);
    if (g6 < 1) { pxGlow('pxSoft', pxFacing(at, 4 * lerp(0.9, 2, easeOut3(g6)), 4 * lerp(0.9, 2, easeOut3(g6)), 0, 0.5), look.foe ? [6, 1, 0.8] : [1, 3.4, 2.6], 1.4 * (1 - g6) ** 1.5); }
    if (b < 1) { const w = 1.5 * lerp(0.7, 2.25, easeOut3(b)); skCard('skBurst', pxFacing(at, w * 1.25, w * 1.25, seed, 0.4), look.burst, Math.min(1, (1 - b) * 1.6), 1, 1, 0); skCard('skBurst', pxFacing(at, w * 0.8, w * 0.8, seed + 2, 0.5), [1, 1, 0.95], Math.min(1, (1 - b) * 1.3), 1, 1, 0); }
    if (look.foe && ms < 200) pxGlow('skImpact', pxFacing(at, 2.5 * lerp(1, 3, ms / 200), 2.5 * lerp(1, 3, ms / 200), seed, 0.5), [5, 1.6, 1], 1 - ms / 200);
    skChunks(at, ms, seed, 21, look.shard, look.shardDeep, { size: [0.14, 0.55], speed: 6.5, up: 3 });
    skThrow(at, ms, seed + 3, look.foe ? [...SK_OWN.brown, [0.85, 0.22, 0.18]] : SK_OWN.brown, 50, { speed: 11, size: [0.1, 0.2], life: [500, 900], start: 0.4, curly: 22, long: 2 });
    skSparks(at, ms, seed + 5, 21, look.spark, { speed: 5, delay: 100, life: 1000, size: 0.16 });
  }
  /** Shot down, or let go: crystals, a puff, leaves, three pieces of wood. */
  function skFall(at, ms, seed, look, tints, s = 1) {
    if (ms > 1500) return;
    skChunks(at, ms, seed, 9, look.shard, look.shardDeep, { size: [0.12, 0.5], speed: 4, up: 2.6, life: [300, 600] });
    for (let i = 0; i < 3; i++) { const l = lifeOf(ms, i * 60, 800); if (l >= 0) skCard('skPoof', pxFacing(add3(at, mul3(kyDir(seed, i, 0), 0.35)), 1.5 * s, 1.5 * s, i * 2.1, 0.3), look.foe ? [1, 0.72, 0.68] : [0.8, 0.95, 0.8], 0.55 * (1 - l), 4, 4, l * 15); }
    if (ms < 400) pxGlow('pxSoft', pxFacing(at, 1.9 * lerp(0.7, 1.6, ms / 400) * s, 1.9 * lerp(0.7, 1.6, ms / 400) * s, 0, 0.4), look.glow, 1.2 * (1 - ms / 400));
    skThrow(at, ms, seed + 3, tints, 16, { speed: 6, size: [0.09, 0.18], life: [500, 1000], curly: 26 });
    skChunks(at, ms, seed + 9, 3, [0.62, 0.5, 0.33], [0.3, 0.22, 0.13], { size: [0.35, 0.65], speed: 2.6, up: 3.2, life: [600, 900], glow: 0, key: 'skWood', of: 79 });
    skSparks(at, ms, seed + 5, 14, look.spark, { speed: 3, life: 900 });
  }

  // Guiding Light.
  /** The hawk at `t`: along its flight, leaning into its turns, a few beats then a glide. */
  function skHawk(g, t, look, gone, s = 1) {
    const way = g.track, end = way[way.length - 1][0], at = m => boltAt(g, clampJ(m, way[0][0], end)), pose = at(t), a = at(t - 70), b = at(t + 70), yaw = d => Math.atan2(d[0], d[1]) / DEG, H = SKYE.hawk;
    const turn = ((yaw(b.d) - yaw(a.d)) % 360 + 540) % 360 - 180, lean = clampJ(turn / 0.14 * H.lean, -H.most, H.most), ms = t - g.launch, k = fx.grown(2.6, 52, pose.p, 2.4), charged = g.charged != null && t >= g.charged;
    const mesh = fdPut('skHawk', unrealAxes([Math.asin(clampJ(pose.d[2], -1, 1)) / DEG, yaw(pose.d), lean]), H.size * k * s, pose.p, { energy: charged ? [1, 0.93, 0.45] : look.foe ? [1, 0.6, 0.45] : [0.75, 1, 0.45], burn: look.burn, edge: look.edge, lit: charged ? 0.95 : 0.5, gone });
    kjPose(mesh, ['fly', ms / 1000, true], ['open', ms / 1000, false], clampJ((ms - 200) / 150, 0, 1));
    return { ...pose, k };
  }
  function drawGuidinglight3d(g) {
    const t = now.t, look = SK_SIDE[g.side], seed = seedOf(`skye:${g.effect}`), ms = t - g.launch, over = t - g.end; if (ms < 0 || t > g.shut + 3300) return;
    if (g.caster && ms < 700) { const me = skBody(g.caster), l = ms / 700; skSwirl('skCastE', unrealAxes([0, g.caster[3] - 90, 0]), 0.01 * me.k, me.feet, [SK_OWN.leafA, SK_OWN.leafB, look.swirl], lerp(-0.1, 1.7, l), 1, { clock: l }); }
    if (over < 90 && g.track.length > 1) {
      const hawk = skHawk(g, t, look, clampJ(1 - ms / 420 * 1.1, 0, 1), over > 0 ? 1 - over / 110 : 1), charged = g.charged != null && t >= g.charged, k = hawk.k;
      // The streaks off its brows, the band off its tail.
      const from = Math.max(g.launch, t - 500), tail = Math.max(g.launch, t - 210);
      if (ms > 60) {
        for (const side of [-1, 1]) { const pts = [], half = []; for (let i = 0; i <= 24; i++) { const q = boltAt(g, clampJ(lerp(Math.min(t, g.end), from, i / 24), g.track[0][0], g.end)), r = normJ(crossJ(q.d, [0, 0, 1])); pts.push(add3(q.p, add3(mul3(r, side * 0.11 * k), [0, 0, 0.12 * k]))); half.push(0.022 * fx.grown(0.022, 2.2, q.p, 8)); } fx.ribbon('skTail', pts, half, { head: look.streak[0], tail: look.streak[1], alpha: 0.95 }); }
        const pts = [], half = []; for (let i = 0; i <= 24; i++) { const q = boltAt(g, clampJ(lerp(Math.min(t, g.end), tail, i / 24), g.track[0][0], g.end)); pts.push(add3(q.p, add3(mul3(q.d, -0.35 * k), [0, 0, 0.12 * k]))); half.push(0.16 * k); } fx.ribbon('skTail', pts, half, { head: look.tail[0], tail: look.tail[1], alpha: 0.85 });
      }
      // The light it carries, gold once it is charged; the dark round it that sets it off.
      const glow = clampJ(ms / 1000, 0.15, 1); fdBacking(hawk.p, 1.7 * glow, [0.1, 0.09, 0.02], 0.22);
      pxGlow('pxSoft', pxFacing(hawk.p, 1.9 * k * glow, 1.9 * k * glow, 0, -0.1), charged ? [4, 2.4, 0.3] : look.foe ? [2.4, 0.5, 0.2] : [1.4, 1.6, 0.2], charged ? 0.5 : 0.35);
      if (ms < 430) { const l = ms / 400; skSwirl('skWrap', unrealAxes([0, Math.atan2(hawk.d[0], hawk.d[1]) / DEG, 0]), [0.005, 0.005, 0.0125], hawk.p, [SK_OWN.leafA, SK_OWN.leafB, look.swirl], lerp(0, 1.8, l), 1, { clock: l }); skThrow(boltAt(g, g.track[0][0]).p, ms, seed, look.leaves, 14, { speed: 3, life: [300, 500] }); }
      skStream(ms, 90, 800, (i, l, s, born) => { const p = boltAt(g, clampJ(g.launch + born, g.track[0][0], g.end)).p, a = rnd(seed, i) * 6.283; skCurly(add3(p, [Math.cos(a) * 0.5 * s, Math.sin(a) * 0.5 * s, -0.4 * s - 0.8 * s * s]), lerp(0.18, 0.36, rnd(seed, i + 1)), seed, i, s, look.leaves[i % 3], 1 - l * l); }, g.end - g.launch);
      if (charged && t < g.charged + 420) { const l = (t - g.charged) / 375, w = 1.5 * k; if (l < 1) { skCard('skCharge', pxFacing(hawk.p, w * 1.5, w * 1.5, 0, 0.5), [1, 0.86, 0.35], 1, 3, 3, l * 6); pxGlow('pxSoft', pxFacing(hawk.p, 2.6 * k, 2.6 * k, 0, 0.4), SK_OWN.gold, 1.3 * (1 - l)); } }
    }
    if (over >= 0) {
      // The ball it folds into, then the flash.
      const wait = Math.max((g.flash ?? g.end + 305) - g.end, 1), B = SKYE.hawk.ball, lit = g.flash != null ? t - g.flash : -1, l = clampJ(over / wait, 0, 1);
      if (lit < 0) {
        const w = B * lerp(0.15, 0.62, l ** 1.4); skBall(g.at, w, look.ball, 0.9, look.ballGlow, 1);
        pxGlow('skStarL', pxFacing(g.at, 3.2 * lerp(0.6, 2.2, l), 3.2 * lerp(0.6, 2.2, l), 0, 0.6), look.star, clampJ((l - 0.4) * 2, 0, 1) * 1.4);
        for (let i = 0; i < 2; i++) skEther(g.at, 1.8, (over - i * 150) / 200, i * 2, look.foe ? [5, 1, 0.6] : [2.4, 3.4, 0.5], 1.2);
      } else if (lit < 520) {
        const f = lit / 500; if (f < 1) skBall(g.at, B * lerp(0.85, 1.25, easeOut3(f)), look.foe ? look.ball : [[1, 1, 0.8], mixv([0.8, 1, 0.4], [0.3, 0.85, 1], f)], (1 - f) ** 0.8, look.foe ? look.ballGlow : mixv([5, 5, 0.6], [0.4, 3, 4], f), 1.6 * (1 - f));
        if (f < 1) pxGlow('skStarL', pxFacing(g.at, 3.2 * lerp(1.4, 3, f), 3.2 * lerp(1.4, 3, f), 0, 0.8), look.star, 1.8 * (1 - f));
        for (let i = 0; i < 8; i++) { const q = lit / lerp(180, 300, rnd(seed, i)), a = i * 0.785 + rnd(seed, i + 2) * 0.5; if (q < 1) { const long = lerp(1.2, 5.4, q); pxGlow('skStreak', fx.facingSquare(0.32 * lerp(0.4, 1, q), long / 2, add3(g.at, add3(mul3(fx.eyeRight.toArray(), -Math.sin(a) * long * 0.55), mul3(fx.eyeUp.toArray(), Math.cos(a) * long * 0.55))), a, 0.5), look.star, 1.2 * (1 - q)); } }
      }
      const ring = over / (wait + 420); if (ring < 1) skRing(g.at, lerp(1.4, 3.3, easeOut3(ring)), look.foe ? mixv([1, 0.3, 0.25], [0.45, 0.5, 0.25], ring) : mixv([0.4, 0.95, 0.4], [0.5, 0.62, 0.32], ring), [0.12, 0.3, 0.1], Math.min(1, (1 - ring) * 2.5), ring);
      skThrow(g.at, over, seed + 7, look.leaves, 30, { speed: 7, size: [0.1, 0.24], life: [500, 900], curly: 12, start: 0.5 });
      if (lit >= 0) { skThrow(g.at, lit, seed + 17, look.foe ? look.leaves : [[0.3, 0.9, 0.85], [0.5, 1, 0.7], ...look.leaves], 34, { speed: 9, size: [0.12, 0.28], life: [500, 1000], start: 1, curly: 14 }); skSparks(g.at, lit, seed + 27, 24, look.spark, { speed: 7, life: 900, size: 0.16 }); }
    }
    drawBlinded(g.blinded, t);
  }
  /** The burning ball: its body, and light round it. */
  function skBall(at, w, [inner, outer], alpha, glow, k) { if (alpha > 0.01) { kjPut('skBall', pxFacing(at, w, w, 0, 0.2), { inner, outer, alpha }); pxGlow('pxSoft', pxFacing(at, w * 1.5, w * 1.5, 0, 0.3), glow, 0.8 * k); } }

  // Seekers.
  function drawSeeker3d(g) {
    const t = now.t, look = SK_SIDE[g.side], seed = seedOf(`skye:${g.effect}`), ms = t - g.launch, over = t - g.end, P = SKYE.pack; if (t < g.summon || over > 4200) return;
    if (g.first && g.caster && t < g.summon + 1200) {
      const me = skBody(g.caster), cast = t - g.summon, l = cast / 700, colours = [SK_OWN.leafA, SK_OWN.leafB, look.foe ? look.swirl : [0.7, 1, 0.5]], hand = add3(me.feet, add3(mul3(me.front, 0.45 * me.k), [0, 0, 1.6 * me.k]));
      if (l < 1) skSwirl('skCastX', me.axes_, 0.01 * me.k, me.feet, colours, lerp(-0.1, 1.7, l), 1, { clock: l });
      if (cast < 600) skSwirl('skRaiseX', me.axes_, 0.009 * me.k, me.feet, colours, lerp(0, 1.7, cast / 600), 1, { clock: cast / 600 });
      if (cast < 450) { pxGlow('pxSoft', pxFacing(hand, 2 * me.k, 2 * me.k, 0, 0.3), look.foe ? [6, 1, 0.8] : [0.8, 5, 1.8], 1.2 * (1 - cast / 450)); pxGlow('skFan', pxFacing(hand, 1.8 * me.k * lerp(1, 1.6, cast / 450), 1.8 * me.k * lerp(1, 1.6, cast / 450), cast / 900, 0.4), look.glow, 2 * (1 - cast / 450)); }
      skThrow(hand, cast, seed, look.leaves, 16, { speed: 3.5, life: [400, 800], curly: 6 });
    }
    if (ms < 0) return;
    if (over < 0) {
      const pose = skPose(g, t), open = clampJ(ms / P.intro, 0, 1), k = fx.grown(0.95, 40, pose.at, 2.8), sees = g.sees != null && t >= g.sees, hot = sees ? clampJ((t - g.sees) / 300, 0, 1) : 0, beat = 0.5 + 0.5 * Math.sin(ms / 1000 * 6.283 * (sees ? 1.67 : 1)), front = [Math.sin(pose.yaw * DEG), Math.cos(pose.yaw * DEG), 0];
      const mesh = fdPut('skFlower', unrealAxes([clampJ(pose.pitch, -35, 35), pose.yaw, 180 * (1 - easeOut3(open)) + ms / 40]), P.size * k * lerp(0.12, 1, easeOut3(open)), pose.at, { energy: look.energy, burn: look.burn, edge: look.edge, lit: 1 + 0.9 * beat + 0.6 * hot, gone: clampJ(0.9 - ms / 700, 0, 1) });
      if (hot > 0) kjPose(mesh, ['attack', ms / 1000, true], ['swim', ms / 1000, true], hot); else kjPose(mesh, ['swim', ms / 1000, true]);
      // Two lights in it, three tentacles where it has been, swinging out behind it.
      pxGlow('pxSoft', pxFacing(add3(pose.at, mul3(front, -0.25 * k)), 1.3 * k, 1.3 * k, 0, 0.1), look.glow, (0.35 + 0.35 * beat) * open); pxGlow('pxSoft', pxFacing(add3(pose.at, mul3(front, 0.12 * k)), 0.6 * k, 0.6 * k, 0, 0.1), look.glow, (0.3 + 0.3 * beat) * open);
      if (ms > 200) {
        const back = Math.max(g.launch, t - P.tail);
        for (let j = 0; j < 3; j++) {
          const pts = [], half = [];
          for (let i = 0; i <= 24; i++) {
            const u = i / 24, m = lerp(t, back, u), q = pathAt(g.path, m), w = Math.sin(u * 2.9) * 0.42 * k, sway = Math.sin(m / 170 + j * 2.1) * 0.16 * u * k, s = j === 0 ? -1 : j === 1 ? 1 : 0;
            pts.push(add3(q, add3(mul3([front[1], -front[0], 0], s * w + (s ? 0 : sway)), add3([0, 0, s ? -0.3 * w + sway : 0.85 * w], mul3(front, -0.3 * k * (1 - u))))));
            half.push(0.085 * fx.grown(0.085, 5, q, 4));
          }
          fx.ribbon('skTentacle', pts, half, { head: look.tentacle[0], tail: look.tentacle[1], alpha: 0.95 });
        }
      }
      skStream(ms, 140, 900, (i, l, s, born) => { const p = pathAt(g.path, g.launch + born), a = rnd(seed, i) * 6.283; skCurly(add3(p, [Math.cos(a) * (0.2 + 0.3 * s), Math.sin(a) * (0.2 + 0.3 * s), 0.1 - 0.5 * s * s]), 0.24, seed, i, s, look.leaves[i % 3], 1 - l * l); });
      skStream(ms, 85, 700, (i, l, s, born) => { const p = pathAt(g.path, g.launch + born), a = rnd(seed, i + 8) * 6.283; skLeaf(add3(p, [Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0.15 - 0.4 * s]), 0.09, 2.4, a + s * 5, look.leaves[i % 3], 1 - l, i); });
      skStream(ms, 100, 900, (i, l, s, born) => { const p = pathAt(g.path, g.launch + born), a = rnd(seed, i + 18) * 6.283, w = 0.2 * fx.grown(0.1, 3, p, 5); pxGlow('pxSoft', pxFacing(add3(p, [Math.cos(a) * 0.3, Math.sin(a) * 0.3, -0.4 * s]), w, w, 0, 0.05), look.spark, 1 - l); });
      if (ms > 200 && ms < 1000) { const l = (ms - 200) / 450; if (l < 1) skRing(pose.at, lerp(0.5, 0.95, l) * Math.sqrt(k), look.foe ? [1, 0.5, 0.35] : [0.72, 0.95, 0.3], [0.3, 0.42, 0.1], 1 - l, l); skSparks(pose.at, ms, seed, 16, look.spark, { delay: 400, speed: 2.5, life: 500 }); }
      if (sees && t < g.sees + 750) { const l = (t - g.sees) / 750; pxGlow('pxSoft', pxFacing(pose.at, 2.4 * k * lerp(0.5, 1, l), 2.4 * k * lerp(0.5, 1, l), 0, 0.2), look.glow, 1.3 * Math.sin(Math.PI * l)); }
    } else if (g.how === 'caught') {
      const l = over / 600, b = over / 500;
      if (l < 1) pxGlow('pxSoft', pxFacing(g.at, 4 * lerp(0.7, 1.6, easeOut3(l)), 4 * lerp(0.7, 1.6, easeOut3(l)), 0, 0.5), look.foe ? [6, 1, 0.8] : [1, 3.6, 2.8], 1.5 * (1 - l) ** 1.5);
      if (b < 1) { const w = 1.5 * lerp(0.7, 2.25, easeOut3(b)); skCard('skBurst', pxFacing(g.at, w * 1.2, w * 1.2, seed, 0.5), look.burst, Math.min(1, (1 - b) * 1.6), 1, 1, 0); skCard('skBurst', pxFacing(g.at, w * 0.75, w * 0.75, seed + 2, 0.6), [1, 1, 0.95], Math.min(1, (1 - b) * 1.3), 1, 1, 0); }
      skThrow(g.at, over, seed + 3, look.leaves, 50, { speed: 9, size: [0.14, 0.24], life: [500, 1200], start: 0.4, curly: 10 }); skSparks(g.at, over, seed + 5, 21, look.spark, { speed: 5, life: 1000, size: 0.16 });
    } else if (g.how === 'shot') skFall(add3(g.at, [0, 0, 0.1]), over, seed, look, look.leaves, 0.9);
    else if (g.how === 'lost') {
      // Its target died first: it falls to bark in a few shafts of light.
      skChunks(add3(g.at, [0, 0, 0.1]), over, seed, 18, [0.62, 0.55, 0.45], [0.26, 0.21, 0.15], { size: [0.2, 0.5], speed: 2.2, up: 1.6, life: [450, 900], glow: 0, key: 'skBark', of: 53 });
      if (over < 320) for (let i = 0; i < 7; i++) { const a = i * 0.9 + seed; pxGlow('skStreak', fx.facingSquare(0.12, lerp(0.5, 1.5, over / 320), add3(g.at, [Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0.5]), Math.cos(a) * 0.35, 0.3), [3, 2.4, 1.6], 1.1 * (1 - over / 320)); }
      skThrow(g.at, over, seed + 3, look.leaves, 18, { speed: 3, life: [500, 1000], curly: 8 });
    }
    // Nearsight on who it caught: a dark ball about the head, and her leaves turning round it.
    for (const c of g.caught || []) {
      if (t < c.from || t >= c.to || !c.path?.length) continue;
      const a = Math.min(1, (t - c.from) / 100, (c.to - t) / 500), { feet, k } = pxPawn(pathAt(c.path, t)), head = add3(feet, [0, 0, 1.62 * k]);
      fxGlow(head, 0.62 * k, [0, 0, 0], [0, 0, 0], [0, 0, 0], 0.95 * a); fxGlow(head, 0.44 * k, [0.02, 0.09, 0.05], [0.01, 0.05, 0.03], [0, 0, 0], 0.7 * a);
      for (let i = 0; i < 8; i++) { const b = (t - c.from) / 420 + i * 0.785; skLeaf(add3(head, [Math.cos(b) * 0.62 * k, Math.sin(b) * 0.62 * k, 0.1 * Math.sin(b * 3) * k]), 0.17 * k, 1.8, b, look.leaves[i % 3], a, i); }
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, her own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  // Skye: the wolf, the hawk and the seekers' flower on their rigs; the heal's band and blossom, the curled leaf, the swirls of each cast, the leaf ring, crystal, wood and bark.
  const [skWolfM, skHawkM, skFlowerM] = [models['skye-wolf'], models['skye-hawk'], models['skye-flower']];
  const [skBandM, skBloomM, skCurlyM, skCastQM, skFormM, skLoopM, skCastEM, skWrapM, skCastXM, skRaiseM, skRingM, skChunkM, skWoodM, skBarkM] =
    ['band', 'bloom', 'curly', 'castq', 'form', 'loop', 'caste', 'wrap', 'castx', 'raise', 'ring', 'chunk', 'wood', 'bark'].map(n => models['skye-' + n]);
  const skNone = new THREE.MeshBasicNodeMaterial(); skNone.visible = false;
  const skMoving = (key, of, looks, twins) => fx.pool(key, () => { const { geometry, rigged } = kjRigged(of), m = twinned(new THREE.Mesh(geometry, looks), new THREE.Mesh(geometry, twins)); Object.assign(m.userData, { energy: v3(), burn: v3(), edge: v3(), lit: 1, gone: 0, clock: 0, rigged }); return m; });
  const [skWolfLook, skWolfDeep] = [false, true].map(d => skyeBeastMaterial(tex.skWolfDF, tex.skWolfMask, tex.skCells, d)), [skHawkLook, skHawkDeep] = [false, true].map(d => skyeBeastMaterial(tex.skHawkDF, tex.skHawkMask, tex.skCells, d)), [skFlowerLook, skFlowerDeep] = [false, true].map(d => skyeBeastMaterial(tex.skFlowerDF, tex.skFlowerMask, tex.skCells, d));
  skMoving('skWolf', skWolfM, [skNone, skWolfLook], [skNone, skWolfDeep]); skMoving('skHawk', skHawkM, skHawkLook, skHawkDeep); skMoving('skFlower', skFlowerM, skFlowerLook, skFlowerDeep);
  const skChunkLook = [false, true].map(d => skyeChunkMaterial(d)), skSolid = (key, shape) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(shape, skChunkLook[0]), new THREE.Mesh(shape, skChunkLook[1])); Object.assign(m.userData, { tint: v3(), deep: v3(), glow: 0 }); return m; });
  skSolid('skBloom', skBloomM.geometry); skSolid('skChunk', skChunkM.geometry); skSolid('skWood', skWoodM.geometry); skSolid('skBark', skBarkM.geometry);
  const skCell = () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }), skSwirlData = () => ({ leafA: v3(), leafB: v3(), wisp: v3(), alpha: 1, head: 0, long: 0.75, clock: 0 });
  pool('skBand', skBandM.geometry, skyeBandMaterial(tex.skLeaves, tex.skWisps), () => ({ alpha: 1, clock: 0, open: 1 }));
  pool('skLeaf', fx.square, skyeLeafMaterial(tex.skLeafs), skCell); pool('skCurly', skCurlyM.geometry, skyeLeafMaterial(tex.skLeafs, true), skCell);
  { const look = skyeSwirlMaterial(tex.skLeaves, tex.skCells, [0.8, 3]); pool('skCastQ', skCastQM.geometry, look, skSwirlData); pool('skForm', skFormM.geometry, look, skSwirlData); pool('skLoop', skLoopM.geometry, look, skSwirlData); pool('skCastE', skCastEM.geometry, look, skSwirlData); pool('skWrap', skWrapM.geometry, look, skSwirlData); pool('skCastX', skCastXM.geometry, look, skSwirlData); pool('skRaiseX', skRaiseM.geometry, look, skSwirlData); }
  pool('skRing', skRingM.geometry, skyeRingMaterial(tex.skLeaves), () => ({ tint: v3(), deep: v3(), alpha: 1, clock: 0 }));
  pool('skBall', fx.square, skyeBallMaterial(), () => ({ inner: v3(), outer: v3(), alpha: 1 }));
  { const look = skyeRibbonMaterial(tex.skHawktail); fx.pool('skTail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), tail: v3(), alpha: 1 }); return m; }); }
  { const look = skyeTailMaterial(tex.skLeaves); fx.pool('skWolfTail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { energy: v3(), clock: 0, gone: 0 }); return m; }); }
  { const look = skyeRibbonMaterial(tex.skTentacleTex); fx.pool('skTentacle', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), tail: v3(), alpha: 1 }); return m; }); }
  for (const [key, map, channel] of [['skBurst', tex.skBursts, 'a'], ['skPoof', tex.skPoofs, 'a'], ['skCharge', tex.skCharges, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), skCell);
  for (const [key, map, channel] of [['skEther', tex.skEthers, 'r'], ['skStarH', tex.skStarsH, 'g'], ['skStarL', tex.skStarsL, 'g'], ['skImpact', tex.skImpacts, 'r'], ['skFan', tex.skFans, 'a'], ['skStreak', tex.brSoft, 'r']]) pool(key, fx.square, phoenixLightMaterial(map, channel), skCell);

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      // (a wall in between keeps the wolf's burst off a player)
      if (shape.dazed?.length && !shape.seen) { shape.seen = true; shape.dazed = shape.dazed.filter(h => inSight(stage.ray, shape.at, h)); }
      if (shape.kind === 'regrowth') drawRegrowth3d(shape);
      else if (shape.kind === 'trailblazer') drawTrailblazer3d(shape);
      else if (shape.kind === 'guidinglight') drawGuidinglight3d(shape);
      else if (shape.kind === 'seeker') drawSeeker3d(shape);
    },
  };
}
