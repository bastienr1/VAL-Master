// Brimstone in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Stim Beacon, Incendiary, Sky Smoke and Orbital Strike
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes brimstoneShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_brimstone_app.py), then the app's glue. A change to the page's Brimstone goes here too.
// From the game files (13.11). Stim Beacon: a circle of 6 m for twelve seconds, seen by his own team only. Incendiary: bounces twice, its fire
// runs 4.15 m over the floor at 6 m/s, blue at its front, for eight seconds. Sky Smoke: a canister falls for a second; a brown ball of 4.3 m
// for 19 s, red veins in an enemy's. Orbital Strike: two seconds of warning, then a column of 8.5 m for 3.3 s.
// The app's own (brimstoneMap.js): which floor the fire covers is worked out on the map (the bundle does not have the patch's cells).

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, dFdx,
  dFdy, positionWorld, select, abs, fract, sin, positionLocal, modelWorldMatrix, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { netFloor } from './deadlockMap.js';
import { FIRE, fireCells } from './brimstoneMap.js';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, frameAlong, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Brimstone needs, and the textures by role (some are other agents'). */
export const BRIMSTONE_MODELS = [...['dome', 'shell', 'canister', 'beacon'].map(n => `brimstone-${n}`)];
export const BRIMSTONE_ROLES = [
  'brPackDF', 'brPackAEM', 'brShellDF', 'brShellAEM', 'brCanDF', 'brSmoke', 'brGlide', 'brWisps', 'brTris', 'brLines', 'brGrid', 'brPanels',
  'brStrands', 'brCells', 'brTorn', 'brFlameSharp', 'brFlameSoft', 'brVeins', 'fdFlow', 'fdDissolve', 'brPuff', 'brRing', 'brSpike', 'brArrow',
  'jtFlecks', 'brChips', 'brRocks', 'brSoft', 'brPlane', 'brScorch', 'omGlowTex', 'pxStar', 'kyTri',
];
export const BRIMSTONE_KINDS = ['stim', 'incendiary', 'skysmoke', 'orbital'];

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

/** Brimstone's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. */
export function createBrimstone(fx, assets, stage) {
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
  /** A pool's mesh wearing a shape of the ability's own. */
  function pxShape(key, geo, values, at = [0, 0, 0]) {
    const mesh = fx.place(fx.take(key), axes(...FLAT, at));
    if (mesh.geometry !== geo) { mesh.geometry = geo; if (mesh.userData.twin) mesh.userData.twin.geometry = geo; }
    Object.assign(mesh.userData, values);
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

  const BRIM = {
    stim: { r: 5.95, wall: 0.34, out: 13313, beacon: 0.02 },
    fire: { r: 4.15, delay: 200, speed: 6, gone: 8500 },
    smoke: { r: 4.28, wisp: 4.51, born: 350, warn: 17750, fall: 18 },
    strike: { r: 8.55, edge: 8.51, danger: 9, top: 22 },
  };
  const BR_SIDE = {
    ally: { foe: 0, lamp: [1, 0.55, 0.18], glow: [20, 5, 0.15], line: [0.16, 0.95, 0.68], ribbon: [[1, 0.86, 0.5], [1, 0.45, 0.12], [0.72, 0.16, 0.06]], wide: 0.15, vein: [1, 0.45, 0.12], rim: [1, 0.62, 0.22], marker: [0.36, 0.95, 0.88], front: [0.8, 1, 1], beam: [1, 0.5, 0.16], hot: [1, 0.86, 0.6] },
    enemy: { foe: 1, lamp: [1, 0.3, 0.26], glow: [10, 1, 1], line: [1, 0.2, 0.2], ribbon: [[1, 0.8, 0.7], [1, 0.33, 0.24], [0.68, 0.1, 0.1]], wide: 0.3, vein: [1, 0.38, 0.2], rim: [1, 0.36, 0.2], marker: [1, 0.24, 0.24], front: [1, 0.72, 0.7], beam: [1, 0.34, 0.32], hot: [1, 0.78, 0.74] },
  };
  const BR_FLAME = { hot: [1, 0.88, 0.46], main: [1, 0.55, 0.14], late: [0.93, 0.27, 0.06], blue: [0.36, 0.42, 1], violet: [0.68, 0.32, 0.95] };
  const BR_SMOKE = { dark: [0.2, 0.14, 0.11], mid: [0.43, 0.34, 0.28], light: [0.64, 0.53, 0.44], cream: [0.95, 0.88, 0.78], wisp: [0.78, 0.66, 0.55], ember: [1, 0.6, 0.26], chip: [0.3, 0.19, 0.12] };

  // The materials.
  /** His things of metal: the game's colours under the board's light, their occlusion, what glows (`mask`: which channel) in `lamp`; `hot` 1: white-hot. */
  function brimToolMaterial(df, aem, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const lamp = userData('lamp', 'vec3'), hot = userData('hot', 'float'), lit = userData('lit', 'float');
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const st = meshUV(), n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.72).add(n.z.mul(0.18).add(0.45)), more = texture(aem, st);
      const c = fx.untone(min(texture(df, st).rgb.mul(light.mul(1.5).add(0.15)).mul(more.r.mul(0.6).add(0.4)), vec3(0.95))), rim = pow(facingK().oneMinus(), 2.5);
      return vec4(mix(c.add(fx.untoneHeld(lamp).mul(clamp(more.g.mul(lit).add(rim.mul(0.35)), 0, 1))), fx.untoneHeld(mix(lamp, vec3(1, 0.95, 0.85), facingK())), hot), 1);
    })();
    return m;
  }
  /** The beacon's circle on the floor (Sarge_E_Indicator): the circuit's outline over a fine grid, a bright band at its edge, dark under it. */
  function brimCircuitMaterial(lines, grid) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), size = userData('size', 'float'), flash = userData('flash', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), at = p.mul(size);
      Discard(d.greaterThanEqual(1));
      const line = texture(lines, at.mul(0.17)).r, fine = texture(grid, at.mul(0.6)).r.oneMinus(), run = fract(d.mul(1.5).sub(clock.mul(0.45))), wave = smoothstep(0.55, 1, run);
      const band = smoothstep(0.86, 0.985, d), lit = clamp(line.mul(wave.mul(0.9).add(0.55)).add(band.mul(band).mul(0.75)).add(fine.mul(0.12)).add(flash.mul(0.35)), 0, 1);
      return vec4(fx.untoneHeld(mix(vec3(0.01, 0.12, 0.11), mix(tint, vec3(1), line.mul(wave).mul(0.45)), lit)), max(lit, float(0.26)).mul(alpha));
    })();
    return m;
  }
  /** A band round a circle (openCylinder: its foot at 0, its top at 1): `map` `tile` times round, firm at its foot; `solid` 1: the tech ring's panels. */
  function brimBandMaterial(map, tile, solid = 0) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const u = pxAround(positionLocal.y, positionLocal.x), v = positionLocal.z, k = texture(map, vec2(u.mul(tile).add(at), v.oneMinus()));
      const look = solid ? k.r.mul(0.8).add(k.a.mul(0.35)) : k.r.oneMinus().mul(0.35).add(0.2).mul(v.oneMinus()).add(smoothstep(0.75, 1, v.oneMinus()).mul(0.55));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), k.r.mul(solid ? 0.35 : 0))), clamp(look, 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The shell's ribbon: a ragged band, white-yellow at the shell, orange, then deep red as it dies. */
  function brimRibbonMaterial(band) {
    const m = fx.overlay();
    const head = userData('head', 'vec3'), mid = userData('mid', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), x = st.x, d = abs(st.y.mul(2).sub(1)), torn = texture(band, vec2(x.mul(1.6).add(clock.mul(1.2)), st.y)).r.sub(0.5);
      const c = mix(mix(head, mid, smoothstep(0.02, 0.28, x.add(d.mul(0.12)))), tail, smoothstep(0.35, 0.8, x.add(torn.mul(0.2))));
      return vec4(fx.untoneHeld(c), smoothstep(0.62, 0.95, d.add(torn.mul(0.5)).add(x.mul(0.25))).oneMinus().mul(smoothstep(0.55, 1, x).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** A flame of the fire (Sarge_FireFB: a sheet of 4 × 4, sharp and soft): flat, hard-edged, hotter inside. */
  function brimFlameMaterial(sharp, soft) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4');
    m.colorNode = Fn(() => {
      const q = cell.xy.add(vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.01, 0.99).mul(cell.zw));
      const k = texture(sharp, q).a, inside = smoothstep(0.55, 0.98, texture(soft, q).a);
      return vec4(fx.untoneHeld(mix(tint, core, inside.mul(0.6))), smoothstep(0.3, 0.6, k).mul(alpha));
    })();
    return m;
  }
  /** The fire's floor (Sarge_FireDecal_PatchTech), on the cells it really covers: dark navy, orange veins running out, a bright ragged rim. */
  function brimPoolMaterial(veins, flow, holes) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const front = userData('front', 'float'), fade = userData('fade', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, edge = attribute('aPool', 'vec2').x, r = attribute('aPool', 'vec2').y;
      const warp = texture(flow, p.mul(0.16).add(vec2(clock.mul(-0.03), clock.mul(0.05)))).level(2).rg.sub(0.5);
      const out = p.div(max(r, 0.2)).mul(clock.mul(-0.16)), a = texture(veins, p.mul(0.2).add(warp.mul(0.3)).add(out)).r, b = texture(veins, p.mul(0.13).add(warp.mul(0.4)).add(out.mul(0.6)).add(0.37)).r;
      const torn = texture(holes, p.mul(0.3)).r.sub(0.45), cut = min(edge.add(torn.mul(0.22)), front.sub(r).add(torn.mul(0.6)));
      Discard(cut.lessThan(0.02).or(texture(holes, p.mul(0.22).add(0.5)).r.lessThan(fade.oneMinus())));
      const vein = smoothstep(0.52, 0.72, a.mul(0.6).add(b.mul(0.4))), wide = mix(float(0.26), float(0.13), foe), rim = smoothstep(wide.mul(0.6), wide, cut).oneMinus();
      const c = mix(vec3(0.03, 0.05, 0.13), mix(vec3(0.95, 0.42, 0.1), vec3(1, 0.34, 0.2), foe), vein.mul(0.85)).toVar();
      c.assign(mix(c, vec3(1, 0.86, 0.5), smoothstep(0.72, 0.9, a.mul(0.6).add(b.mul(0.4))).mul(0.8)));
      c.assign(mix(c, mix(vec3(1, 0.62, 0.2), vec3(1, 0.42, 0.24), foe), rim));
      const lead = smoothstep(0, 1.1, front.sub(r)).oneMinus();
      c.assign(mix(c, vec3(0.42, 0.4, 1), lead.mul(hot)));
      return vec4(fx.untoneHeld(c), smoothstep(0.02, 0.05, cut).mul(0.94));
    })();
    return m;
  }
  /** Which way the smoke's surface looks (its ball is never turned), and how much away from the eye. */
  const brNormal = () => normalize(positionLocal);
  const brSide = () => abs(dot(brNormal(), normalize(cameraPosition.sub(positionWorld)))).oneMinus();
  /** Slanted streaks round it by its UVs, flat over its poles, where they pinch. */
  const brStreaks = (map, channel, tile, slide) => mix(texture(map, meshUV().mul(tile).add(slide))[channel], texture(map, positionLocal.xy.mul(0.55).add(slide.mul(0.4)))[channel], smoothstep(0.8, 0.95, abs(positionLocal.z)));
  /** The ball (SmokeBomb_FOE_Inst), solid: brown streaks drifting, darker to its poles, a pale line at its edge, embers in it as it is made; an enemy's red veins. */
  function brimBallMaterial(pack, glide, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const clock = userData('clock', 'float'), gone = userData('gone', 'float'), foe = userData('foe', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const slide = vec2(clock.mul(-0.05), clock.mul(0.05)), torn = brStreaks(glide, 'a', vec2(3, 2), slide.mul(1.6)).mul(0.75).add(brStreaks(glide, 'r', vec2(2, 1.5), slide).mul(0.25));
      Discard(torn.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const a = brStreaks(pack, 'g', vec2(3, 3), slide), b = brStreaks(pack, 'b', vec2(3, 3), slide), line = brStreaks(pack, 'r', vec2(3, 3), slide), soft = brStreaks(pack, 'a', vec2(2, 1), slide.mul(2.2));
      const n = brNormal(), side = brSide(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.26).add(n.z.mul(0.14).add(0.8));
      const k = clamp(a.sub(0.33).mul(4.5).mul(0.55).add(soft.sub(0.5).mul(0.7)).add(line.mul(0.22)), 0, 1);
      const c = mix(mix(vec3(...BR_SMOKE.dark), vec3(...BR_SMOKE.mid), smoothstep(0, 0.5, k)), vec3(...BR_SMOKE.light), smoothstep(0.5, 1, k)).mul(light).toVar();
      c.assign(mix(c, mix(vec3(0.34, 0.2, 0.12), vec3(0.98, 0.16, 0.14), foe), smoothstep(0.22, 0.5, b).mul(foe.mul(0.8).add(0.12))));
      c.assign(mix(c, vec3(...BR_SMOKE.cream), pow(side, 6).mul(0.7)));
      c.assign(mix(c, vec3(...BR_SMOKE.ember), hot.mul(line.mul(0.6).add(0.35))));
      const lip = smoothstep(gone, gone.add(0.12), torn).oneMinus().mul(step(0.001, gone));
      return vec4(fx.untoneHeld(mix(c, vec3(...BR_SMOKE.ember), lip.mul(0.75))), 1);
    })();
    return m;
  }
  /** The wisps round it (Dome_LowRes): thin cream and dark streaks, most where it turns away from the eye. */
  function brimWispMaterial(pack) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const slide = vec2(clock.mul(-0.09), clock.mul(0.07)), thin = brStreaks(pack, 'r', vec2(8, 4), slide), net = brStreaks(pack, 'g', vec2(6, 4), slide.mul(0.7)), side = brSide();
      const k = thin.mul(0.65).add(net.mul(0.35)).sub(gone);
      return vec4(fx.untoneHeld(mix(dark, tint, smoothstep(0.45, 0.8, k))), smoothstep(0.3, 0.5, k).mul(side.mul(0.75).add(0.12)).mul(smoothstep(0.96, 1, side).oneMinus()).mul(alpha));
    })();
    return m;
  }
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
  /** The strike's column (Sarge_X_Laser): strands of flame running down it, firm where it turns away from the eye, hot at its foot, gone at its top. */
  function brimColumnMaterial(strands) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), body = userData('body', 'float'), tile = userData('tile', 'float'), blaze = userData('blaze', 'float');
    m.colorNode = Fn(() => {
      const u = pxAround(positionLocal.y, positionLocal.x), v = positionLocal.z, eye = cameraPosition.sub(positionWorld).xy, side = abs(dot(normalize(positionLocal.xy), normalize(eye))).oneMinus();
      const k = texture(strands, vec2(u.mul(tile), v.mul(1.4).add(clock.mul(1.7)))).r, fine = texture(strands, vec2(u.mul(tile.mul(2)).add(0.31), v.mul(2.2).add(clock.mul(2.6)))).r;
      const run = smoothstep(0.55, 0.9, k.mul(0.6).add(fine.mul(0.4))), foot = pow(v.oneMinus(), 7), top = smoothstep(0.35, 1, v).oneMinus();
      const c = mix(tint, hot, clamp(run.mul(0.75).add(foot.mul(0.4)).add(blaze), 0, 1));
      return vec4(fx.untoneHeld(c), clamp(body.add(run.mul(0.42)).add(pow(side, 3).mul(0.5)).add(foot.mul(0.25)).add(blaze.mul(0.6)), 0, 1).mul(top).mul(alpha).mul(smoothstep(0.22, 0.6, normalize(cameraPosition.sub(positionWorld)).xy.length())));
    })();
    return m;
  }
  /** The band where the column burns the walls and the floor's edge (meltwall): bright cells eaten away from above. */
  function brimMeltMaterial(cells) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const u = pxAround(positionLocal.y, positionLocal.x), v = positionLocal.z, k = texture(cells, vec2(u.mul(9), v.mul(1.2).sub(clock.mul(0.9)))).r;
      return vec4(fx.untoneHeld(mix(tint, hot, smoothstep(0.55, 0.95, k))), smoothstep(v.mul(0.75), v.mul(0.75).add(0.25), k).mul(v.oneMinus()).mul(alpha));
    })();
    return m;
  }

  // The pieces.
  /** A card of one of his sheets, `cols` by `rows`, at frame `f`. */
  const brCard = (key, placed, tint, alpha, cols, rows, f, more = {}) => pxGlow(key, placed, tint, alpha, more, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  function brFlame(at, size, f, rot, tint, core, alpha, lift = 0.35) {
    if (!(alpha > 0.01)) return;
    const m = fx.place(fx.take('brFlame'), pxFacing(at, size, size, rot, lift)).userData, i = clampJ(Math.floor(f), 0, 15);
    m.tint.set(...tint); m.core.set(...core); m.alpha = Math.min(alpha, 1); m.cell.set((i % 4) / 4, Math.floor(i / 4) / 4, 0.25, 0.25);
  }
  /** An ember: orange, never smaller than a few pixels. */
  const brEmber = (at, size, alpha, tint = BR_FLAME.main) => { if (alpha > 0.01) { const w = size * fx.grown(size, 4, at, 5); pxGlow('brFleck', pxFacing(at, w * 1.6, w * 1.6, size * 40, 0.1), tint, alpha, {}, [2, 2, Math.floor(size * 997) % 4]); } };
  const brTool = (key, turned, s, at, lamp, { hot = 0, lit = 1 } = {}) => fdPut(key, turned, s, at, { lamp, hot, lit });

  /** Stim Beacon: the puck flies level, spinning; where it stops it unfolds, and for twelve seconds lights a circle of 6 m for his own team
   *  (the other sees the beacon and its red light only). Whoever stands in it glows, with arrows rising. */
  function drawStim3d(g) {
    const t = now.t, look = BR_SIDE[g.side], seed = seedOf(`brimstone:${g.effect}`), P = BRIM.stim, b = t - g.landed; if (t < g.launch + 80 || t >= g.close) return;
    const at = g.at, base = unrealAxes([0, g.yaw, 0]);
    if (b < 0) {
      const { p } = boltAt(g, Math.max(t, g.track[0][0])), k = fx.grown(0.34, 16, p, 3.5);
      kjPose(brTool('brBeacon', unrealAxes([0, g.yaw + (t - g.launch) * 0.08, 0]), 0.01 * k, p, look.lamp, { lit: 1.5 }), ['deploy', 0, false]);
      pxGlow('pxSoft', pxFacing(p, 0.7 * k, 0.7 * k, 0, 0.1), look.glow, 0.25);
      return;
    }
    const folding = t - g.end, size = 0.02 * fx.grown(0.94, 26, at, 2), foot = add3(at, [0, 0, -0.02]);
    if (folding < 1300) {
      const m = brTool('brBeacon', base, size, foot, look.lamp, { lit: folding < 0 ? 1.4 + 0.6 * Math.sin(b / 180) : 0.8 });
      kjPose(m, folding >= 0 ? ['fold', folding / 1000, false] : ['deploy', b / 1000 + 0.167, false]);
      fdShadow(at, 0.75 * size / 0.02, [0.04, 0.05, 0.05], 0.5 * (folding < 0 ? 1 : 1 - folding / 1300));
    }
    // Its light: a flash as it opens, then a slow pulse.
    const core = add3(at, [0, 0, 0.3 * size / 0.02]);
    let l = lifeOf(b, 550, 700); if (l >= 0) { const f = omKeys([[0, 0.3], [0.2, 1], [1, 0]], l); pxGlow('pxSoft', pxFacing(core, lerp(2.4, 4.8, l), lerp(0.8, 0.4, l), 0, 0.4), look.glow, 2 * f); pxGlow('pxStar', pxFacing(core, 3.4, 3.4, 0, 0.45), look.glow, 1.5 * f); }
    if (b > 560 && folding < 300) pxGlow('pxSoft', pxFacing(core, 1.15, 1.15, 0, 0.1), look.glow, (0.07 + 0.035 * Math.sin(b / 260)) * clampJ((b - 560) / 700, 0, 1) * (folding < 0 ? 1 : 1 - folding / 300));
    // The circle.
    if (!look.foe) {
      const on = clampJ(b / 400, 0, 1) * (1 - clampJ((b - 10990) / 1360, 0, 1)), grow = omKeys([[0, 0.05], [74, 0.31], [148, 0.56], [298, 0.87], [446, 0.99], [521, 1]], b), r = P.r * grow;
      if (on > 0) {
        fdPut('brCircuit', FLAT, r, add3(at, [0, 0, 0.05]), { tint: look.line, alpha: 0.95 * on, clock: b / 1000, size: r, flash: Math.max(0, 1 - b / 1000) });
        stage.mark({ at, r, tint: look.line, alpha: on, width: 0.14, high: 0.8 });
        const up = clampJ((b - 260) / 390, 0, 1); if (up > 0) fdPut('brWall', FLAT, [r, r, P.wall * 2 * up], add3(at, [0, 0, 0.02]), { tint: look.line, alpha: 0.75 * on, at: b * 0.00002 });
      }
    }
    for (const w of g.who || []) {
      if (t < w.from || t >= w.to || !w.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(w.path, t)), mid = add3(feet, [0, 0, 1 * k]), age = t - w.from, on = Math.min(1, age / 200, (w.to - t) / 300);
      pxGlow('pxSoft', pxFacing(mid, 1.5 * k, 2.1 * k, 0, out), look.foe ? [3, 0.3, 0.3] : [0.2, 3, 2], 0.42 * on);
      for (let i = 0; i < 3; i++) { const u = ((age / 900 + i / 3) % 1), a = i * 2.1 + seed; pxGlow('brArrow', pxFacing(add3(feet, [Math.cos(a) * 0.45 * k, Math.sin(a) * 0.45 * k, (0.5 + 1.5 * u) * k]), 0.34 * k, 0.44 * k, 0, out + 0.05), look.lamp, on * Math.min(1, u * 5, (1 - u) * 3)); }
    }
  }

  /** Where the fire's flames stand: about one in each cell, and when its front reaches each. */
  function brFlameSpots(g, seed) {
    if (g.spots) return g.spots;
    g.spots = [];
    g.cells.forEach(([, c], n) => {
      const mid = c.reduce((s, v) => add3(s, mul3(v, 1 / c.length)), [0, 0, 0]);
      const area = Math.abs(c.reduce((s, v, i) => { const w = c[(i + 1) % c.length]; return s + v[0] * w[1] - w[0] * v[1]; }, 0)) / 2;
      for (let i = 0; i < (area > 1.7 ? 2 : 1); i++) {
        const v = c[Math.floor(rnd(seed, n * 5 + i) * c.length)], f = area > 1.7 || area < 0.6 ? 0.45 * rnd(seed, n * 5 + i + 2) : 0.2, at = lerp3(mid, v, f);
        g.spots.push({ at, k: n * 5 + i, born: BRIM.fire.delay + Math.hypot(at[0] - g.at[0], at[1] - g.at[1]) / BRIM.fire.speed * 1000 });
      }
    });
    return g.spots;
  }
  /** Incendiary: the shell with its ribbon, its bounces; where it stops it bursts, and the fire runs out over the cells it really covered, blue at
   *  its front, then orange over a dark floor for eight seconds. */
  function drawIncendiary3d(g) {
    const t = now.t, look = BR_SIDE[g.side], seed = seedOf(`brimstone:${g.effect}`), P = BRIM.fire, ms = t - g.landed, c = t / 1000; if (t < g.launch || ms >= 8800) return;
    if (ms < 450 && g.track.length > 1) {
      const born = g.track[0][0], tip = Math.min(t, g.landed), from = Math.max(born, t - 450), n = 24;
      if (tip > from + 8) {
        const pts = Array.from({ length: n + 1 }, (_, i) => boltAt(g, lerp(tip, from, i / n)).p);
        fx.ribbon('brRibbon', pts, pts.map((p, i) => look.wide * 1.5 * (1 - 0.6 * i / n) * fx.grown(0.3, 8, p, 3)), { head: look.ribbon[0], mid: look.ribbon[1], tail: look.ribbon[2], alpha: ms < 0 ? 1 : 1 - ms / 450, clock: c });
      }
      for (let i = Math.max(0, Math.floor((t - g.launch - 900) / 60)); i * 60 < tip - g.launch; i++) {
        const own = lerp(450, 900, rnd(seed, i + 700)), l = lifeOf(t - g.launch, i * 60, own); if (l < 0) continue;
        brEmber(add3(boltAt(g, Math.max(born, g.launch + i * 60)).p, [(rnd(seed, i + 720) - 0.5) * 0.5 * l, (rnd(seed, i + 740) - 0.5) * 0.5 * l, 1.2 * (l * own / 1000) ** 2]), 0.09, 1 - l);
      }
    }
    const flash = lifeOf(t - g.launch, 0, 110); if (flash >= 0) pxGlow('pxStar', pxFacing(g.track[0].slice(1, 4), 1.8, 1.8, seed, 0.4), [60, 12, 3], 1.2 * (1 - flash));
    if (ms < 0) {
      const { p, d } = boltAt(g, Math.max(t, g.track[0][0])), k = fx.grown(0.34, 14, p, 3.2), [x, y] = frameAlong(d), spin = turnAbout([y, crossJ(d, y), x], c * 14);
      brTool('brShell', spin, 0.02 * k, p, look.lamp, { lit: 0 });
      pxGlow('pxSoft', pxFacing(p, 0.9 * k, 0.9 * k, 0, 0.12), [25, 2.4, 0.4], 0.35);
      for (const [bt, ...at] of g.bounces || []) { const l = lifeOf(t, bt, 200); if (l >= 0) pxGlow('pxStar', pxFacing(at, 1.1 + l, 1.1 + l, bt, 0.2), [40, 8, 2], 1 - l); }
      return;
    }
    const at = g.at, s = ms / 1000;
    // The floor, on its own cells.
    if (ms < P.gone && g.cells?.length) pxShape('brPool', poolGeometry(g, seed, 4.8), { front: Math.max(0.35, (ms - P.delay) / 1000 * P.speed + 0.6) + (ms > 1000 ? 9 : 0), fade: ms < 7600 ? 1 : 1 - (ms - 7600) / (P.gone - 7600), clock: s, foe: look.foe, hot: clampJ(1 - (ms - 700) / 300, 0, 1) }, at);
    // The burst.
    let l = lifeOf(ms, 0, 160);
    if (l >= 0) { pxGlow('pxStar', pxFacing(add3(at, [0, 0, 0.3]), lerp(1.6, 4.6, l), lerp(1.6, 4.6, l), seed, 0.8), [60, 12, 3], 1.3 * (1 - l * 0.6)); pxGlow('pxStar', pxFlat(at, lerp(2, 5.6, l), seed + 1, 0.12), [60, 12, 3], 1 - l * 0.5); }
    for (let i = 0; i < 14; i++) { const own = lerp(150, 220, rnd(seed, i + 10)); l = lifeOf(ms, 0, own); if (l >= 0) { const d = kyDir(seed, i + 20, 0.05); kyStrip('brSpike', add3(at, mul3(d, 0.4 + 2.4 * easeOut3(l))), d, 2.6 * (1 - 0.5 * l), 0.7, look.ribbon[0], 1 - l, true, [4, 1, i % 4]); } }
    for (let i = 0; i < 22; i++) { const own = lerp(350, 700, rnd(seed, i + 60)); l = lifeOf(ms, 0, own); if (l >= 0) { const d = kyDir(seed, i + 80, 0.1), v = lerp(4, 12, rnd(seed, i + 100)), e = l * own / 1000; brEmber(add3(at, [d[0] * v * e, d[1] * v * e, Math.max(0.05, d[2] * v * e - 3.5 * e * e)]), 0.13, 1 - l, BR_FLAME.hot); } }
    l = lifeOf(ms, 60, 460); if (l >= 0) { const w = lerp(1.6, 6.1, easeOut3(l)); brCard('brRing', pxFacing(add3(at, [0, 0, 0.5]), w, w, seed, 0.5), mixv(BR_FLAME.main, [0.6, 0.5, 0.42], Math.min(1, l * 1.6)), 0.95 * (1 - l * 0.5), 4, 2, l * 8); }
    for (let i = 0; i < 2; i++) { l = lifeOf(ms, 60 + i * 60, 420); if (l >= 0) { const w = lerp(1, 3.8, easeOut3(l)); brCard('brPuff', pxFacing(add3(at, [(i - 0.5) * 0.8, 0, 0.6 + l * 0.6]), w, w, seed + i * 2, 0.6), mixv(BR_FLAME.main, [0.6, 0.5, 0.42], Math.min(1, l * 2)), 0.9, 4, 4, l * 16); } }
    for (let i = 0; i < 10; i++) { const own = lerp(300, 420, rnd(seed, i + 120)); l = lifeOf(ms, 80 + i * 52, own); if (l >= 0) { const a = rnd(seed, i + 140) * 6.283, q = rnd(seed, i + 160) * 0.9; brFlame(add3(at, [Math.cos(a) * q, Math.sin(a) * q, 0.5 + 1.6 * easeOut3(l)]), lerp(2, 2.8, rnd(seed, i + 180)), l * 15, a, mixv(BR_FLAME.main, BR_FLAME.late, l), BR_FLAME.hot, 1, 0.7); } }
    // The flames: blue-violet as the front comes by, then one after another till the fire ends.
    for (const f of brFlameSpots(g, seed)) {
      const age = ms - f.born, r = n => rnd(seed, 3000 + f.k * 31 + n); if (age < 0) continue;
      l = lifeOf(age, 0, 400); if (l >= 0) pxGlow('pxSoft', pxFlat(f.at, 2.1, 0, 0.09), l < 0.4 ? [0.8, 0.8, 9] : [6, 1.6, 6], 0.5 * (1 - l));
      for (let i = 0; i < 3; i++) { const own = lerp(400, 500, r(i)); l = lifeOf(age, i * 150, own); if (l >= 0) { const q = add3(f.at, [(r(i + 5) - 0.5) * 0.8, (r(i + 9) - 0.5) * 0.8, 0.45 + 0.9 * l * (0.5 + r(i + 13))]); brFlame(q, lerp(1.9, 2.15, r(i + 17)), l * 15, r(i + 21) * 6.283, l < 0.4 ? mixv(BR_FLAME.blue, BR_FLAME.violet, l / 0.4) : mixv(BR_FLAME.violet, BR_FLAME.late, Math.min(1, (l - 0.4) / 0.35)), l < 0.5 ? [0.72, 0.78, 1] : BR_FLAME.main, 0.95); } }
      for (let i = 0, born = 350; born < 8000 - f.born && i < 14; i++) {
        const own = lerp(480, 700, r(i * 3 + 40)); l = lifeOf(age, born, own);
        if (l >= 0) brFlame(add3(f.at, [(r(i * 3 + 41) - 0.5) * 0.9, (r(i * 3 + 42) - 0.5) * 0.9, 0.3 + l * own / 1000]), lerp(1.35, 1.75, r(i * 3 + 90)), l * 15, r(i * 3 + 91) * 6.283, mixv(BR_FLAME.main, BR_FLAME.late, clampJ(l * 1.3, 0, 1)), l < 0.3 ? BR_FLAME.hot : BR_FLAME.main, 1);
        born += lerp(260, 850, r(i * 3 + 92));
      }
      const own = lerp(600, 1100, r(150)), from = 500 + r(151) * 1200, e = (age - from) % 1700; l = lifeOf(e, 0, own);
      if (age > from && l >= 0 && ms < 8000) brEmber(add3(f.at, [Math.sin(e / 300 + f.k) * 0.25, Math.cos(e / 260 + f.k) * 0.25, 0.3 + 1.8 * e / 1000]), 0.12, Math.min(1, (1 - l) * 2));
    }
  }

  /** Sky Smoke: the canister falls 150 m in a second on the marked spot, flashes; the brown ball is up 0.8 s later and stands for 19 s. */
  function drawSkySmoke3d(g) {
    const t = now.t, look = BR_SIDE[g.side], seed = seedOf(`brimstone:${g.effect}`) + g.at[0] * 7, P = BRIM.smoke, up = t - g.launch, ms = t - g.landed, at = g.at, c = t / 1000; if (up < 0 || up >= 21700) return;
    const floor = add3(at, [0, 0, -0.65]);
    // The marker: its line on floor and walls, round where the ball will stand.
    if (up < 1500) { const on = clampJ(up / 300, 0, 1) * (1 - clampJ((up - 1300) / 200, 0, 1)); stage.mark({ at, r: 4.05, tint: look.marker, alpha: on, width: 0.16, fill: 0.12, sphere: 1 }); if (up < 1000) stage.mark({ at, r: 4.05 * up / 1000, tint: look.marker, alpha: 0.8 * on, width: 0.1, sphere: 1 }); }
    // The fall: only its last metres are over the board; the puffs it leaves are what the eye gets.
    if (ms < 0) {
      const h = -ms * 0.15;
      if (h < P.fall * 1.8) {
        const p = add3(at, [0, 0, h]); brTool('brCanister', FLAT, [0.13, 0.13, 0.09], p, [1, 0.62, 0.3], { hot: 0.8, lit: 0 });
        kyStrip('brStreak', p, [0, 0, 1], 7, 1.5, look.front, 0.95, true); pxGlow('pxStar', pxFacing(p, 7, 3.4, 0, 0.5), look.foe ? [9, 2.4, 2.4] : [3, 7, 8], 0.9);
      }
    }
    if (ms > -130 && ms < 1000) for (let i = 0; i < P.fall; i++) {
      const own = lerp(850, 1000, rnd(seed, i + 10)), l = lifeOf(ms, -i / 0.15, own); if (l < 0) continue;
      const w = lerp(2, 3.6, rnd(seed, i + 30)) * lerp(0.6, 1.7, easeOut3(l)), rise = i + 2.4 * l + l * l;
      brCard('brPuff', pxFacing(add3(at, [(rnd(seed, i + 50) - 0.5) * 0.7, (rnd(seed, i + 70) - 0.5) * 0.7, rise]), w, w, rnd(seed, i + 90) * 6.283, 0.3), l < 0.22 ? mixv([1, 0.9, 0.8], [0.8, 0.72, 0.66], l / 0.22) : mixv([0.8, 0.72, 0.66], [0.36, 0.32, 0.29], Math.min(1, (l - 0.22) / 0.5)), omKeys([[0, 1], [0.5, 0.75], [1, 0]], l), 4, 4, l * 15);
    }
    // The landing.
    let l = lifeOf(ms, 0, 200); if (l >= 0) { pxGlow('pxStar', pxFacing(at, lerp(9, 17, l), lerp(7, 9, l), 0, 1), [20, 10, 5], 1.4 * (1 - l)); pxGlow('pxSoft', pxFacing(at, lerp(2, 12, l), lerp(2, 12, l), 0, 1), [30, 12, 5], 0.4 * (1 - l)); }
    l = lifeOf(ms, 0, 800); if (l >= 0) { const w = 14.1 * lerp(0.05, 1, easeOut3(l)); pxGlow('brShock', pxFlat(floor, w, seed, 0.12), mixv([1, 0.88, 0.68], [0.45, 0.33, 0.24], Math.min(1, l * 2)), 0.9 * (1 - l), { at: 0, gone: l * 0.5 }); }
    for (let i = 0; i < 8; i++) { l = lifeOf(ms, 60, lerp(420, 560, rnd(seed, i + 110))); if (l >= 0) { const d = kyDir(seed, i + 120, -0.1), w = lerp(1.9, 5.6, easeOut3(l)); brCard('brPuff', pxFacing(add3(at, mul3(d, 1 + 2 * easeOut3(l))), w, w, rnd(seed, i + 140) * 6.283, 0.8), mixv([1, 0.8, 0.52], [0.62, 0.5, 0.42], Math.min(1, l * 2)), 0.9, 4, 4, 2 + l * 13); } }
    if (ms < 150) return;
    // The ball: a first rough shell, then the solid one; its wisps, the chips round it, its streaks on the floor.
    const end = t - g.end, out = clampJ(end / 1200, 0, 1), b = ms - P.born, r = omKeys([[0, 2.14], [139, 3.47], [279, 4.11], [418, P.r]], b);
    if (ms < 1300) fdPut('brWisp', FLAT, omKeys([[150, 1.12], [500, 3.86], [900, 4.4], [1300, 4.6]], ms), at, { tint: [0.98, 0.88, 0.74], dark: [0.72, 0.5, 0.34], alpha: 1 - clampJ((ms - 700) / 600, 0, 1), clock: c * 3, gone: -0.25 + 0.3 * clampJ((ms - 400) / 900, 0, 1) });
    if (b >= 0 && out < 1) fdPut('brBall', FLAT, r, at, { clock: c, gone: end < 0 ? 0 : 0.03 + 0.97 * out, foe: look.foe, hot: 0.85 * clampJ(1 - b / 600, 0, 1) });
    if (b >= 150) fdPut('brWisp', FLAT, P.wisp * Math.min(1, r / P.r), at, { tint: BR_SMOKE.wisp, dark: [0.28, 0.18, 0.13], alpha: 0.6 * clampJ((b - 150) / 400, 0, 1) * (1 - clampJ(end / 1000, 0, 1)), clock: c, gone: end < 0 ? 0 : 0.4 * clampJ(end / 1000, 0, 1) });
    if (b >= 0) {
      const from = Math.max(0, Math.floor((b - 1000) / 26)), to = Math.floor(Math.min(b, 19900 - 350) / 26);
      for (let i = from; i <= to; i++) {
        const n = i % 997, own = lerp(700, 1000, rnd(seed, n + 200)); l = lifeOf(b, i * 26, own); if (l < 0) continue;
        const e = l * own / 1000, a = rnd(seed, n + 1300) * 6.283 + e * 1.9, z = lerp(-0.6, 1.2, rnd(seed, n + 2400)) + 1.9 * e * e, q = Math.sqrt(Math.max(0.2, 4.62 ** 2 - z * z)), p = add3(at, [Math.cos(a) * q, Math.sin(a) * q, z]), w = 0.24 * fx.grown(0.24, 6, p, 3);
        pxGlow('brChip', pxFacing(p, w, w, a * 3 + e * 4, 0.05), BR_SMOKE.chip, Math.min(1, l * 5, (1 - l) * 3), {}, [2, 2, n % 4]);
      }
      const on = clampJ(b / 300, 0, 1) * (1 - clampJ(end / 500, 0, 1)); fdShadow(floor, 5.4, [0.06, 0.042, 0.033], 0.6 * on);
      pxGlow('brGround', pxFlat(floor, 10.4, 0, 0.06), [0.3, 0.22, 0.17], 0.7 * on, { at: c * 0.03, gone: 0 });
    }
    if (up >= P.warn + 1000 && end < 300) fdPut('brWarn', FLAT, 4.62, at, { tint: [1, 0.86, 0.68], alpha: clampJ((up - P.warn - 1000) / 700, 0, 1) * (end < 0 ? 1 : 1 - end / 300), clock: c });
  }

  /** Orbital Strike: two seconds of warning, circles running out and eight thin beams opening from the middle; then the column burns for 3.25 s
   *  and pinches shut. */
  function drawOrbital3d(g) {
    const t = now.t, look = BR_SIDE[g.side], seed = seedOf(`brimstone:${g.effect}`), P = BRIM.strike, w = t - g.launch, b = t - g.beam, s = t - g.shut, c = t / 1000; if (w < 0 || s >= 2100) return;
    if (g.floor === undefined) g.floor = stage.floorUnder(g.at[0], g.at[1], g.at[2] + 0.3, 3) ?? g.at[2] - 0.25;
    const at = [g.at[0], g.at[1], g.floor];
    // The warning.
    if (w < 1950) {
      const on = Math.min(1, w / 120) * (1 - clampJ((w - 1850) / 100, 0, 1));
      fdShadow(at, 9.4, [0.16, 0.05, 0.02], 0.42 * on);
      stage.mark({ at, r: P.edge, tint: look.beam, alpha: on, width: 0.26, fill: 0.08, high: 4 }); stage.mark({ at, r: 8.69 * w / 1900, tint: look.hot, alpha: on, width: 0.2, high: 4 });
      for (let i = 0; i < 6; i++) { const l = lifeOf(w, i * 333, 2000); if (l >= 0 && (i > 1 || l < 0.98)) pxGlow('brCircle', pxFlat(at, 18 * l, 0, 0.1), look.beam, 0.85 * on * Math.min(1, l * 6), { at: 0, gone: 0 }); }
      const tech = omKeys([[0, 0.1], [0.42, 1.5], [0.85, 0]], w / 2500), spin = w / 1000 * (0.2 + w / 1600);
      for (const [r, low, high, k] of [[8.69, 0.2, 1, 9], [5.95, 4, 7, 6], [2.98, 2.5, 8, 3], [1.19, 5, 12, 2]]) fdPut(k > 6 ? 'brTech' : 'brTechUp', FLAT, [r, r, 1.1 * tech + 0.05], add3(at, [0, 0, lerp(low, high, w / 1900)]), { tint: k > 6 ? look.beam : [1, 0.42, 0.12], alpha: 0.9 * on, at: spin });
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + w / 1000 * 0.95 + g.yaw * DEG, r = lerp(0.02, 9.12, w / 1900), p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, 0]); pxGlow('brRay', pxStanding(p, 0.5 * fx.grown(0.5, 5, p, 2), P.top), [1, 0.5, 0.16], on); pxGlow('pxSoft', pxFlat(p, 0.9, 0, 0.14), [30, 6, 1], 0.7 * on); }
      pxGlow('pxSoft', pxFlat(at, 3.2, 0, 0.12), [30, 3, 0.4], 0.5 * on);
      for (let i = 0; i < 46; i++) { const own = lerp(600, 800, rnd(seed, i)), l = ((w + rnd(seed, i + 50) * 800) % own) / own, a = rnd(seed, i + 100 + Math.floor((w + rnd(seed, i + 50) * 800) / own)) * 6.283, r = [9, 7, 5, 2.5, 1][i % 5], p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, 5 * l * l + 0.6 * l]); brEmber(p, 0.09, on * (1 - l)); }
    }
    if (b < 0) return;
    // The column.
    const pinch = s < 0 ? 1 : omKeys([[0, 1], [233, 0.82], [466, 0.48], [700, 0]], s), on = s < 700 ? 1 : 0, full = clampJ(b / 370, 0, 1);
    const dark = clampJ((b - 200) / 400, 0, 1) * (s < 0 ? 1 : 1 - clampJ(s / 1300, 0, 1));
    if (dark > 0) { fdShadow(at, 11, [0.09, 0.05, 0.03], 0.75 * dark); pxGlow('brScorch', pxFlat(at, 21.5, seed, 0.08), [0.2, 0.11, 0.07], 0.75 * dark); }
    if (on && pinch > 0.01) {
      // The tip falls, then all of it stands.
      const low = b < 370 ? P.top * (1 - full) : 0, blaze = Math.max(0, 1 - b / 700), base = add3(at, [0, 0, low]), tall = P.top - low * 0.5;
      const col = (r, k, body, tile, tint = look.beam) => fdPut('brColumn', FLAT, [r * pinch, r * pinch, tall], base, { tint, hot: look.hot, alpha: k, clock: c, body, tile, blaze: 0.8 * blaze });
      col(2.39, 0.75, 0.32, 2, look.hot); col(4.78, 0.6, 0.12, 3); if (b > 100) col(5.38, 0.65, 0, 5); col(P.r, 0.85, 0.2, 8); if (b > 600) col(8.97, 0.55, 0, 9);
      if (b >= 370) {
        if (s < 350) stage.mark({ at, r: P.r * pinch, tint: look.hot, alpha: 1 - clampJ(s / 350, 0, 1), width: 0.3, fill: 0.22, high: 5 });
        fdPut('brMelt', FLAT, [8.62 * pinch, 8.62 * pinch, 3.6 * clampJ((b - 100) / 1000, 0, 1)], at, { tint: look.beam, hot: look.hot, alpha: 1 - clampJ(s / 700, 0, 1), clock: c });
        const beat = ((b - 370) % 500) / 500; pxGlow('pxSoft', pxFlat(at, 17.5 * pinch, 0, 0.13), look.foe ? [9, 1.4, 1.4] : [10, 2, 0.4], 0.75 * Math.sin(Math.PI * Math.min(1, beat * 1.16)));
        for (let i = 0; i < 3; i++) { const k = Math.floor(b / 66) * 3 + i, a = rnd(seed, k % 997) * 6.283, r = 6.1 * pinch * rnd(seed, k % 991 + 5), p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, 1.6]); pxGlow('pxStar', pxFacing(p, 5.5 * pinch, 7.5 * pinch, 0, 0.5), look.glow, 0.7); }
        // What it throws: slivers up and down, dark rock, sparks.
        const many = (n, own, key, draw) => { for (let i = 0; i < n; i++) { const o = own * lerp(0.75, 1, rnd(seed, i + key)), e = b - 370 + rnd(seed, i + key + 60) * own, turn = Math.floor(e / o), l = e / o - turn, q = (n2 => rnd(seed + turn * 3.7, i + key + n2)); draw(l, q, i); } };
        many(16, 500, 1000, (l, q) => { const a = q(1) * 6.283, r = 8.2 * Math.sqrt(q(2)) * pinch, p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, 18 * l * l + 1]); kyStrip('brStreak', p, [0, 0, 1], 3.6, 0.42, look.hot, 0.9 * (1 - l), true); });
        many(8, 600, 1200, (l, q) => { const a = q(1) * 6.283, r = 1.6 * pinch, p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, 18 * (1 - l)]); kyStrip('brStreak', p, [0, 0, 1], 9, 0.5, look.hot, 0.8 * Math.min(1, l * 4), true); });
        many(54, 420, 1400, (l, q, i) => { const a = q(1) * 6.283, r = 7.6 * Math.sqrt(q(2)) * pinch, p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, lerp(6, 13, q(3)) * l]), z = lerp(0.4, 1.1, q(4)) * lerp(1.2, 0.6, l); pxGlow('brRock', pxFacing(p, z, z, q(5) * 6.283 + l * 3, 0.1), [0.07, 0.04, 0.035], Math.min(1, (1 - l) * 3), {}, [2, 2, i % 4]); });
        many(26, 700, 1700, (l, q) => { const a = q(1) * 6.283, r = 9 * Math.sqrt(q(2)) * pinch; brEmber(add3(at, [Math.cos(a) * r, Math.sin(a) * r, 14 * l * l + 0.3]), 0.17, 1 - l, look.hot); });
      }
      if (b < 450) { const l = b / 450; pxGlow('pxStar', pxFacing(add3(at, [0, 0, 2]), 22 * full + 2, 14 * full + 2, 0, 1), [40, 18, 7], 1.1 * full * (1 - l * l)); }
    }
    // It shuts: a burst left on the floor, embers and rock rising from it.
    if (s >= 0) {
      pxGlow('brBurn', pxFlat(at, 20, seed + 1, 0.15), look.foe ? [12, 1.2, 1.2] : [14, 2.6, 0.4], 0.9 * (1 - clampJ(s / 1365, 0, 1)) ** 1.5);
      for (let i = 0; i < 48; i++) { const own = lerp(1000, 1600, rnd(seed, i + 2000)), l = lifeOf(s, rnd(seed, i + 2050) * 500, own); if (l < 0) continue; const a = rnd(seed, i + 2100) * 6.283, r = 7 * Math.sqrt(rnd(seed, i + 2150)), p = add3(at, [Math.cos(a) * r, Math.sin(a) * r, lerp(2, 9, rnd(seed, i + 2200)) * (1 - Math.exp(-2.4 * l)) + 0.1]); if (i % 2) brEmber(p, 0.18, 1 - l, look.foe ? look.beam : BR_FLAME.main); else pxGlow('brRock', pxFacing(p, 0.4, 0.4, i + l * 4, 0.1), [0.07, 0.04, 0.035], Math.min(1, (1 - l) * 2), {}, [2, 2, i % 4]); }
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, his own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  /** The floor its fire covers: what can be walked from where the shell stopped (the page has the patch's own cells). */
  function floorOf(g) { return g.floor ??= netFloor(stage.ground, stage.blocked, g.at, FIRE.reach, FIRE.step); }
  /** The fire's mesh, once, round its middle: a 0.2 m grid over that floor, raised to what is drawn there, each corner with how far the
   *  fire's edge is and how far the middle. */
  function poolGeometry(g) {
    if (g.poolGeo) return g.poolGeo;
    const STEP = 0.2, at = g.at, floor = floorOf(g), drawn = stage.drawnFloor(at[0], at[1], 4.6, STEP, (i, j) => floor.at(i * STEP, j * STEP), 0.3), n = Math.ceil(4.6 / STEP), pos = [], st = [], extra = [], idx = [], made = new Map();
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
  // Brimstone: the beacon with its two movements, the shell, the canister; the circle and its wall, the fire's floor and flames, the ball of smoke, the strike's column.
  const [brDome, brShellM, brCanM] = ['dome', 'shell', 'canister'].map(n => models['brimstone-' + n]), brBeaconM = models['brimstone-beacon'];
  const brData = () => ({ lamp: v3(), hot: 0, lit: 1 }), brSolid = (key, make, looks, data) => fx.pool(key, () => { const [geometry, more] = make(), m = twinned(new THREE.Mesh(geometry, looks[0]), new THREE.Mesh(geometry, looks[1])); Object.assign(m.userData, data(), more); return m; });
  const brLooks = (df, aem) => [false, true].map(d => brimToolMaterial(df, aem, d));
  brSolid('brBeacon', () => { const { geometry, rigged } = kjRigged(brBeaconM); return [geometry, { rigged }]; }, brLooks(tex.brPackDF, tex.brPackAEM), brData);
  brSolid('brShell', () => [brShellM.geometry, {}], brLooks(tex.brShellDF, tex.brShellAEM), brData); brSolid('brCanister', () => [brCanM.geometry, {}], brLooks(tex.brCanDF, tex.brCanDF), brData);
  const brBallG = fx.keep(brDome.geometry.clone()); brBallG.scale(1 / 42.7, 1 / 42.7, 1 / 42.7);
  brSolid('brBall', () => [brBallG, {}], [false, true].map(d => brimBallMaterial(tex.brSmoke, tex.brGlide, d)), () => ({ clock: 0, gone: 0, foe: 0, hot: 0 }));
  pool('brWisp', brBallG, brimWispMaterial(tex.brWisps), () => ({ tint: v3(), dark: v3(), alpha: 1, clock: 0, gone: 0 })); pool('brWarn', brBallG, brimWarnMaterial(tex.brTris), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('brCircuit', fx.square, brimCircuitMaterial(tex.brLines, tex.brGrid), () => ({ tint: v3(), alpha: 1, clock: 0, size: 1, flash: 0 }));
  const brTube = openCylinder(96), brBand = () => ({ tint: v3(), alpha: 1, at: 0 });
  pool('brWall', brTube, brimBandMaterial(tex.brGrid, 46), brBand); pool('brTech', brTube, brimBandMaterial(tex.brPanels, 9, 1), brBand); pool('brTechUp', brTube, brimBandMaterial(tex.brPanels, 4, 1), brBand);
  pool('brColumn', brTube, brimColumnMaterial(tex.brStrands), () => ({ tint: v3(), hot: v3(), alpha: 1, clock: 0, body: 0, tile: 8, blaze: 0 }));
  pool('brMelt', brTube, brimMeltMaterial(tex.brCells), () => ({ tint: v3(), hot: v3(), alpha: 1, clock: 0 }));
  { const look = brimRibbonMaterial(tex.brTorn); fx.pool('brRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }
  pool('brFlame', fx.square, brimFlameMaterial(tex.brFlameSharp, tex.brFlameSoft), () => ({ tint: v3(), core: v3(), alpha: 1, cell: v4() }));
  pool('brPool', fx.square, brimPoolMaterial(tex.brVeins, tex.fdFlow, tex.fdDissolve), () => ({ front: 1, fade: 1, clock: 0, foe: 0, hot: 0 }));
  const brRound = () => ({ tint: v3(), alpha: 1, at: 0, gone: 0 }), brCardData = () => ({ tint: v3(), alpha: 1, cell: v4() });
  pool('brShock', fx.square, jettRoundMaterial(tex.brGlide, { inner: 0.6, outer: 1, tile: 5, cut: [0.1, 0.35] }), brRound); pool('brGround', fx.square, jettRoundMaterial(tex.brGlide, { inner: 0.78, outer: 1, tile: 6, twist: 0.3, cut: [0.35, 0.65] }), brRound);
  pool('brCircle', fx.square, jettRoundMaterial(tex.brGlide, { inner: 0.955, outer: 1, tile: 1, cut: [-0.3, -0.1] }), brRound);
  for (const [key, map, channel] of [['brPuff', tex.brPuff, 'a'], ['brRing', tex.brRing], ['brSpike', tex.brSpike], ['brArrow', tex.brArrow, 'a'], ['brFleck', tex.jtFlecks], ['brChip', tex.brChips], ['brRock', tex.brRocks], ['brStreak', tex.brSoft], ['brRay', tex.brPlane], ['brScorch', tex.brScorch]]) pool(key, fx.square, killjoyHardMaterial(map, channel), brCardData);
  pool('brBurn', fx.square, phoenixLightMaterial(tex.brScorch), () => ({ ...brCardData(), foot: -1e4 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'incendiary') shape.cells ??= fireCells(floorOf(shape), shape.at);
      if (shape.kind === 'stim') drawStim3d(shape);
      else if (shape.kind === 'incendiary') drawIncendiary3d(shape);
      else if (shape.kind === 'skysmoke') drawSkySmoke3d(shape);
      else if (shape.kind === 'orbital') drawOrbital3d(shape);
    },
  };
}
