// Neon in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Fast Lane, Relay Bolt, High Gear and Overdrive
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes neonShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_neon_app.py), then the app's glue. A change to the page's Neon goes here too.
// From the game files (13.11). Fast Lane: a ball runs ahead, two solid walls 3.5 m apart come up behind it at 92 m/s, stand four seconds and go
// from her end. Relay Bolt: two hits; at each a circle of 4 m winds up for a second, then bursts over 5 m. High Gear: 9.2 m/s, a print each
// step, a slide of 0.6 s. Overdrive: a second of powering up, then a bolt from her hand to what she aims at.
// The app's own (neonMap.js, neonShapes.ts): the lane's points are found on the map; the beam is drawn where it hits someone (the bundle does
// not say when she fires).

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, dFdx, dFdy, positionWorld, select,
  abs, sqrt, floor, fract, sin, positionLocal, userData, uv as meshUV, pow, atan, step,
} from 'three/tsl';
import { aimWay, lanePoints } from './neonMap.js';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Neon needs, and the textures by role (some are other agents'). */
export const NEON_MODELS = [...[].map(n => `neon-${n}`), 'deadlock-loop'];
export const NEON_ROLES = [
  'neVeins', 'nePlasma', 'neStorm', 'neBeam', 'neRushes', 'neLine', 'neStarHard', 'neStarLine', 'neStarLast', 'neFire', 'neFences', 'neCracks',
  'neRocks', 'neWallCrack', 'neSole', 'neRounds', 'neImpact', 'jtBars', 'omGlowTex', 'pxStar', 'fdFlare', 'pxGodC', 'pxGodR', 'pxGodF',
  'dlStrip', 'kyTri',
];
export const NEON_KINDS = ['fastlane', 'relaybolt', 'highgear', 'overdrive'];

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

/** Neon's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape. */
export function createNeon(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };

  // ── From the page: the kit she draws with, her materials and her draws ─────────────────────
  const smoothJ = (lo, hi, x) => { const t = clampJ((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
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
  /** A ribbon flat on the floor through `points` (the Terror Trail), `half` metres either side. */
  function fdFlatRibbon(kind, points, half, values) {
    const mesh = fx.place(fx.take(kind), new THREE.Matrix4());
    const pos = mesh.geometry.attributes.position, n = points.length - 1;
    for (let i = 0; i <= n; i++) {
      const p = points[i], along = sub3(points[Math.min(i + 1, n)], points[Math.max(i - 1, 0)]);
      const flat = Math.hypot(along[0], along[1]) > 1e-4 ? [along[0], along[1], 0] : [1, 0, 0];
      const side = mul3(normJ(crossJ(flat, [0, 0, 1])), half[i]);
      pos.setXYZ(i * 2, ...sub3(p, side)); pos.setXYZ(i * 2 + 1, ...add3(p, side));
    }
    pos.needsUpdate = true;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) mesh.userData[k].set(...v); else mesh.userData[k] = v; }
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
  const kyDir = (seed, i, low = -1) => { const a = rnd(seed, i) * 6.2832, z = lerp(low, 1, rnd(seed, i + 500)), r = Math.sqrt(Math.max(0, 1 - z * z)); return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  /** Shards: chips thrown from `at`, falling, drawn as glints. */
  function kyShards(at, ms, seed, count, tint, size = 0.12) {
    for (let i = 0; i < count; i++) {
      const life = lerp(500, 1300, rnd(seed, i + 700)), l = lifeOf(ms, 0, life); if (l < 0) continue;
      const s = l * life / 1000, k = 1 - Math.exp(-s), a = rnd(seed, i + 720) * 6.28, v = lerp(1.5, 5.5, rnd(seed, i + 740)), z = lerp(5, 9, rnd(seed, i + 760)) * k - 7.5 * s * s;
      const p = add3(at, [Math.cos(a) * v * k, Math.sin(a) * v * k, Math.abs(z) * (z < 0 ? 0.25 : 1) + 0.05]), w = size * lerp(1, 0.4, l) * fx.grown(size, 3, p, 6);
      pxGlow('pxSoft', pxFacing(p, w * 2, w * 2, 0, 0.05), tint, 1.4 * (1 - l));
    }
  }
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

  const NEON = {
    lane: { half: 1.75, tall: 6.75, solid: 3.5, build: 92, rise: 750, out: 32.5 },
    relay: { ring: 4, blast: 5 },
    run: { step: 330, foot: 0.15, print: 1000 },
    hand: [0.24, 0.28, 0.3],
  };
  const NE_SIDE = {
    ally: { foe: 0, vein: [0.2, 0.82, 1], ring: [0.22, 0.7, 1], crack: [1, 0.88, 0.3], hot: [1, 0.97, 0.7], bolt: [[1, 0.93, 0.4], [0.3, 0.82, 0.92], [0.16, 0.36, 0.95]], zap: [1, 0.92, 0.35], glow: [0.4, 2.4, 9], burst: [8, 7, 0.9], late: [0.3, 0.85, 1], near: [0.95, 1, 0.3], far: [0.15, 0.93, 1], lane: [1, 0.95, 0.62] },
    enemy: { foe: 1, vein: [1, 0.16, 0.14], ring: [1, 0.2, 0.3], crack: [1, 0.32, 0.36], hot: [1, 0.86, 0.84], bolt: [[1, 0.93, 0.4], [1, 0.42, 0.38], [0.85, 0.1, 0.2]], zap: [1, 0.4, 0.36], glow: [9, 0.6, 1], burst: [10, 0.9, 1.4], late: [1, 0.3, 0.34], near: [1, 0.36, 0.26], far: [1, 0.1, 0.1], lane: [1, 0.97, 0.94] },
  };
  /** What is hers in both looks: yellow at its hottest, cyan, then blue. */
  const NE_OWN = { hot: [1, 0.96, 0.55], cyan: [0.3, 0.86, 1], blue: [0.18, 0.42, 1], deep: [0.03, 0.07, 0.24], glow: [0.1, 2, 7] };
  /** A wall (Sprinter_C_wallNew), solid: navy, veins of the team's colour running in it, 3.5 m firm, frayed above; it comes up from her end and
   *  goes from her end. uv: metres along, metres up. */
  function neonWallMaterial(hard, soft, flame, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const vein = userData('vein', 'vec3'), clock = userData('clock', 'float'), gone = userData('gone', 'float'), thin = userData('thin', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const st = attribute('uv', 'vec2'), x = st.x, z = st.y, W = NEON.lane, side = attribute('aWall', 'vec2').y;
      const age = clamp(clock.sub(x.div(W.build)).div(W.rise / 1000), 0, 1), up = age.mul(age.sub(2)).negate();
      const n = texture(flame, vec2(x.mul(0.11).add(side.mul(0.37)), z.mul(0.13).sub(clock.mul(mix(float(0.42), float(0.52), foe))))).r, n2 = texture(flame, vec2(x.mul(0.23).add(0.4), z.mul(0.3).sub(clock.mul(0.8)))).r, fray = n.mul(0.7).add(n2.mul(0.3));
      const top = z.div(max(up, 0.01)).sub(W.solid).div(W.tall - W.solid), left = fray.mul(1.5).sub(0.18).sub(thin.mul(0.25)).sub(top), front = x.sub(gone).add(fray.sub(0.5).mul(3.2)).sub(z.mul(0.18));
      Discard(up.lessThan(0.005).or(top.greaterThan(0).and(left.lessThan(0))).or(front.lessThan(0)));
      if (depth) return vec4(0, 0, 0, 1);
      const run = vec2(clock.mul(0.14), clock.mul(0.1)), at = vec2(x.mul(0.13), z.mul(-0.19)), lines = texture(hard, at.add(run)).r, more = texture(hard, at.mul(1.7).add(0.31).sub(run.mul(0.8))).r, body = texture(soft, at.add(run)).r;
      const c = mix(vec3(0.012, 0.035, 0.2), vec3(0.03, 0.15, 0.5), body.mul(0.75)).toVar();
      c.assign(mix(c, mix(vec3(0.06, 0.32, 0.62), vec3(0.4, 0.06, 0.2), foe), smoothstep(0.3, 0.75, body).mul(0.45)));
      c.assign(mix(c, vein, smoothstep(0.5, 0.78, max(lines, more.mul(0.86)))));
      c.assign(mix(c, vec3(1), smoothstep(0.86, 1, lines).mul(0.55)));
      c.assign(mix(c, vec3(0.3, 0.38, 0.78), smoothstep(0.2, 1, top).mul(0.4)));
      const lip = max(smoothstep(0, 0.16, left).oneMinus().mul(step(0, top)), smoothstep(0, 0.9, front).oneMinus()), foot = smoothstep(0, 0.35, z).oneMinus(), young = smoothstep(0.55, 1, age).oneMinus();
      c.assign(mix(c, mix(vein, vec3(1), 0.25), clamp(lip.mul(0.85).add(foot.mul(0.6)).add(young.mul(lines.mul(0.7).add(0.15))), 0, 1)));
      return vec4(fx.untoneHeld(c), 1);
    })();
    return m;
  }
  /** The line of light at a wall's foot. */
  function neonFootMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => { const d = abs(meshUV().y.mul(2).sub(1)); return vec4(fx.untoneHeld(mix(tint, vec3(1), smoothstep(0.1, 0.35, d).oneMinus().mul(0.5))), smoothstep(0.35, 1, d).oneMinus().mul(alpha)); })();
    return m;
  }
  /** Lightning along a card (positionLocal.y, `tile` times; positionLocal.x across): one row of a sheet of `rows`, navy round it, one colour
   *  at its near end, another at its far. */
  function neonBoltMaterial(sheet, rows) {
    const m = fx.overlay();
    const near = userData('near', 'vec3'), far = userData('far', 'vec3'), alpha = userData('alpha', 'float'), row = userData('row', 'float'), tile = userData('tile', 'float'), slide = userData('slide', 'float'), dark = userData('dark', 'float');
    m.colorNode = Fn(() => {
      const u = positionLocal.y.mul(0.5).add(0.5), v = positionLocal.x.mul(0.5).add(0.5), d = abs(positionLocal.x);
      const k = texture(sheet, vec2(u.mul(tile).add(slide), row.add(v.clamp(0.03, 0.97)).div(rows))).r, line = smoothstep(0.25, 0.6, k), halo = smoothstep(0.15, 0.75, d).oneMinus();
      const c = mix(vec3(...NE_OWN.deep), mix(mix(near, far, smoothstep(0, 0.5, u)), vec3(1), smoothstep(0.75, 1, k).mul(0.6)), line);
      return vec4(fx.untoneHeld(c), max(line, halo.mul(dark)).mul(alpha));
    })();
    return m;
  }
  /** A ribbon of hers: `map`'s lightning run along it, hot at its head, then blue, thin at its end. */
  function neonTrailMaterial(map) {
    const m = fx.overlay();
    const head = userData('head', 'vec3'), mid = userData('mid', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), body = userData('body', 'float'), tile = userData('tile', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), x = st.x, d = abs(st.y.mul(2).sub(1)), k = texture(map, vec2(x.mul(tile).add(clock), st.y.mul(0.9).add(0.05))).r, line = smoothstep(0.3, 0.7, k), core = smoothstep(body.mul(0.7), body, d.add(x.mul(0.3))).oneMinus();
      const c = mix(mix(head, mid, smoothstep(0.02, 0.32, x)), tail, smoothstep(0.35, 0.85, x));
      return vec4(fx.untoneHeld(mix(c, vec3(1), line.mul(x.oneMinus()).mul(0.55))), clamp(max(line, core.mul(0.85)), 0, 1).mul(smoothstep(0.5, 1, x).oneMinus()).mul(smoothstep(0, 0.05, x)).mul(alpha));
    })();
    return m;
  }
  /** The star crack (Sprinter_Q_GroundCracks): opens from its middle by its own steps, white-hot inside, shrinks to its last bits. */
  function neonCrackMaterial(hard, line, last) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), open = userData('open', 'float'), shut = userData('shut', 'float');
    m.colorNode = Fn(() => {
      const st = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), d = positionLocal.xy.length();
      Discard(d.greaterThan(open));
      const k = texture(hard, st).r, e = texture(line, st).r, bits = texture(last, st).r, a = mix(smoothstep(0.35, 0.65, k), smoothstep(0.3, 0.6, bits), shut);
      return vec4(fx.untoneHeld(mix(tint, hot, clamp(smoothstep(0.6, 1, k).mul(d.oneMinus()).add(e.mul(0.3)), 0, 1))), a.mul(alpha));
    })();
    return m;
  }
  /** A band round a circle (openCylinder): a sheet of `cols` by `rows` run round it, its foot at the band's foot; hot low, then the tint. */
  function neonBandMaterial(sheet, cols, rows, tile) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const u = pxAround(positionLocal.y, positionLocal.x).mul(tile).add(at), v = positionLocal.z, q = cols === 1 ? vec2(u, cell.add(v.oneMinus().clamp(0.02, 0.98)).div(rows)) : vec2(fract(u).add(cell.mod(cols)).div(cols), cell.div(cols).floor().add(v.oneMinus().clamp(0.02, 0.98)).div(rows));
      const k = texture(sheet, q).level(1).r;
      return vec4(fx.untoneHeld(mix(tint, hot, smoothstep(0.5, 0.95, k))), smoothstep(0.18, 0.5, k).mul(alpha));
    })();
    return m;
  }

  // The pieces.
  const neCard = (key, placed, tint, alpha, cols, rows, f, more = {}) => pxGlow(key, placed, tint, alpha, more, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  /** One of her small zaps: a frame of a sheet, turned at random, never too small to see. */
  const neZap = (at, size, f, rot, tint, alpha, lift = 0.15) => { if (alpha > 0.01) { const w = size * fx.grown(size, 12, at, 4); neCard('neRound', pxFacing(at, w, w, rot, lift), tint, alpha, 4, 4, f); } };
  const neSpark = (at, size, alpha, tint = NE_OWN.hot) => { if (alpha > 0.01) { const w = size * fx.grown(size, 4, at, 5); pxGlow('pxSoft', pxFacing(at, w * 2.4, w * 2.4, 0, 0.1), tint.map(v => v * 5), alpha); } };
  /** Lightning from `a` to `b`: a card on that line, turned to the eye. */
  function neBolt(a, b, wide, near, far, alpha, { row = 0, tile = 1, slide = 0, dark = 0.5 } = {}, key = 'neBolt') {
    const way = sub3(b, a), len = Math.hypot(...way); if (len < 0.05 || !(alpha > 0.01)) return;
    const dir = mul3(way, 1 / len), mid = lerp3(a, b, 0.5), across = normJ(crossJ(dir, sub3(fx.eyeAt(), mid)));
    const m = fx.place(fx.take(key), axes(mul3(across, wide / 2), mul3(dir, len / 2), crossJ(across, dir), mid)).userData;
    m.near.set(...near); m.far.set(...far); m.alpha = Math.min(alpha, 1); m.row = row; m.tile = tile; m.slide = slide; m.dark = dark;
  }
  /** A card lying along `dir` on a face looking `up`. */
  const neLying = (at, dir, len, wide, up = 0.05) => axes(mul3(dir, len / 2), [-dir[1] * wide / 2, dir[0] * wide / 2, 0], [0, 0, 1], add3(at, [0, 0, up]));
  /** A card on a face looking `n`. */
  const neOnFace = (at, n, w, rot = 0) => { const a = normJ(crossJ(Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], n)), b = crossJ(n, a), c = Math.cos(rot) * w / 2, s = Math.sin(rot) * w / 2; return axes(add3(mul3(a, c), mul3(b, s)), add3(mul3(a, -s), mul3(b, c)), n, add3(at, mul3(n, 0.05))); };

  /** The lane's line: from her, metre by metre, with the floor under each of its two walls. */
  function neLane(g) {
    if (g.lane) return g.lane;
    const p = g.points.map(q => q.slice(1, 4)), a = p[0], b = p[p.length - 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, 0], out = [-dir[1], dir[0], 0], rows = [];
    let from = p.map(q => (q[0] - a[0]) * dir[0] + (q[1] - a[1]) * dir[1]);
    const middle = x => { let i = 1; while (i < p.length - 1 && from[i] < x) i++; return lerp(p[i - 1][2], p[i][2], clampJ((x - from[i - 1]) / Math.max(from[i] - from[i - 1], 0.01), 0, 1)) - 0.05; };
    const n = Math.max(1, Math.round(len / 0.625));
    for (let i = 0; i <= n; i++) {
      const x = len * i / n, z = middle(x), foot = [1, -1].map(s => { const q = add3(a, add3(mul3(dir, x), mul3(out, s * NEON.lane.half))), f = stage.floorUnder(q[0], q[1], z + 1, 4); return [q[0], q[1], f ?? z]; });
      rows.push({ x, z, foot });
    }
    return g.lane = { a, dir, out, len, rows, at: x => rows[clampJ(Math.round(x / len * n), 0, n)] };
  }
  function neWallShape(g) {
    if (g.wallGeo) return g.wallGeo;
    const lane = neLane(g), pos = [], st = [], extra = [], idx = [];
    for (const s of [0, 1]) lane.rows.forEach((r, i) => {
      const f = r.foot[s], k = pos.length / 3;
      pos.push(...sub3(f, g.at), ...sub3(add3(f, [0, 0, NEON.lane.tall]), g.at)); st.push(r.x, 0, r.x, NEON.lane.tall); extra.push(lane.len, s, lane.len, s);
      if (i) idx.push(k - 2, k, k - 1, k, k + 1, k - 1);
    });
    return g.wallGeo = pxGeometry(pos, st, 'aWall', extra, idx);
  }
  /** Fast Lane: the ball runs ahead over the ground, an arm of lightning to each side; behind it two walls come up, stand four seconds, then go
   *  from her end to the far one. */
  function drawFastLane3d(g) {
    const t = now.t, look = NE_SIDE[g.side], seed = seedOf(`neon:${g.effect}`), P = NEON.lane, b = t - g.built, c = t / 1000; if (t < g.launch || t >= g.close) return;
    const lane = neLane(g), gone = t < g.end ? -99 : (t - g.end) / 1000 * P.out - 1, warn = clampJ((b - 3400) / 1000, 0, 1), over = gone > lane.len + 3;
    // The ball.
    if (g.ball.length > 1 && t < g.ballEnd) {
      const at = pathAt(g.ball, Math.max(t, g.ball[0][0])), k = fx.grown(0.7, 16, at, 3), x = clampJ((at[0] - lane.a[0]) * lane.dir[0] + (at[1] - lane.a[1]) * lane.dir[1], 0, lane.len), row = lane.at(x), f = Math.floor(c * 24);
      const low = [at[0], at[1], Math.min(at[2], row.z + 0.75)], from = add3(low, mul3(lane.dir, -Math.min(4, x)));
      neBolt(low, from, 1.1 * k, NE_OWN.hot, NE_OWN.blue, 1, { row: f % 8, tile: 1 }); pxGlow('pxSoft', pxFacing(low, 1.9 * k, 1.9 * k, 0, 0.1), [3, 2.4, 0.5], 0.8); pxGlow('pxStar', pxFacing(low, 1.8 * k, 1.8 * k, f, 0.15), [1.4, 7, 10], 0.9);
      neZap(low, 1.1 * k, f % 16, f, NE_OWN.cyan, 1);
      if (x > 1) for (const s of [0, 1]) neBolt(low, add3(row.foot[s], [0, 0, 0.3]), 1.1, NE_OWN.hot, NE_OWN.cyan, 1, { row: (f + s * 3) % 8, tile: 0.5 });
    }
    const hit = t - g.ballEnd, end = lane.rows[lane.rows.length - 1];
    if (hit >= 0 && hit < 600 && g.ball.length > 1) {
      const at = [lane.a[0] + lane.dir[0] * lane.len, lane.a[1] + lane.dir[1] * lane.len, end.z + 0.75], l = hit / 600; pxGlow('pxStar', pxFacing(at, 2.6, 2.6, seed, 0.3), [8, 7, 1.5], 1 - l); kyShards(at, hit, seed, 10, [5, 4.4, 0.7], 0.08);
      pxGlow('neSplat', neOnFace(at, mul3(lane.dir, -1), 0.9), look.lane, 1 - l);
    }
    if (b < 0) return;
    // The building lightning, along both lines at once.
    if (b < 620) for (const s of [0, 1]) for (let i = 0; i < 2; i++) { const a = lane.rows[0].foot[s], z = lane.rows[lane.rows.length - 1].foot[s], l = b / 620; neBolt(add3(a, [0, 0, 0.7 + i * 0.7]), add3(z, [0, 0, 0.7 + i * 0.7]), 2.6 * (1 - 0.4 * l), look.foe ? [1, 0.6, 0.3] : NE_OWN.hot, look.late, (1 - l) * 0.95, { row: Math.floor(b / 45 + i * 3 + s * 2) % 8, tile: lane.len / 9, slide: rnd(seed, i + s * 3), dark: 0 }, 'neRush'); }
    if (!over) pxShape('neWall', neWallShape(g), { clock: b / 1000, gone, thin: warn, foe: look.foe, vein: look.wall ??= new THREE.Vector3(...look.vein) }, g.at);
    // The floor: a line of light at each foot, cracks at every second point, sparks.
    const steps = Math.floor(lane.len / 2.5);
    for (const s of [0, 1]) {
      const from = clampJ(gone, 0, lane.len), to = Math.min(lane.len, b / 1000 * P.build);
      if (to > from + 0.3) { const pts = Array.from({ length: 25 }, (_, i) => add3(lane.at(lerp(from, to, i / 24)).foot[s], [0, 0, 0.06])); pts[0] = add3(lane.at(from).foot[s], [0, 0, 0.06]); fdFlatRibbon('neFoot', pts, pts.map(p => 0.16 * fx.grown(0.32, 5, p, 3)), { tint: look.vein, alpha: 0.9 * (1 - 0.3 * warn) }); }
      for (let i = 0; i <= steps; i++) {
        const x = 0.7 + i * 2.5, k = i * 2 + s, age = b - 400 - x / P.build * 1000; if (x > lane.len || age < 0) continue;
        const q = lane.at(x).foot[s], late = gone > x ? clampJ(1 - (gone - x) / P.out / 0.747, 0, 1) : 1, grow = omKeys([[0, 0.2], [90, 1]], age); if (late <= 0) continue;
        neCard('neCrack', neLying(q, lane.dir, 3.3 * grow, 1.7 * (0.5 + 0.5 * grow)), age < 60 ? [1, 1, 1] : look.lane, late, 1, 2, k % 2);
        if (age < 700) for (let j = 0; j < 3; j++) { const own = lerp(250, 700, rnd(seed, k * 7 + j)), l = lifeOf(age, 0, own); if (l < 0) continue; const d = kyDir(seed, k * 9 + j, 0.2), p = add3(q, [d[0] * 1.6 * l, d[1] * 1.6 * l, 1.5 * l - 1.1 * l * l + 0.1]), w = lerp(0.25, 0.7, rnd(seed, k * 5 + j)); neCard('neRock', pxFacing(p, w, w, d[0] * 6 + l * 3, 0.1), [0.42, 0.42, 0.6], Math.min(1, (1 - l) * 3), 2, 2, j); }
        const beat = (b + rnd(seed, k + 60) * 1000) % 1000 / 500, turn = Math.floor((b + rnd(seed, k + 60) * 1000) / 1000);
        if (beat < 1 && late === 1) neZap(add3(q, [0, 0, 0.35 + 2.2 * rnd(seed, k + turn * 3)]), lerp(0.7, 1.4, rnd(seed, k + turn * 7)), beat * 15, k + turn, NE_OWN.hot, 1, 0.3);
      }
    }
    drawBlinded(g.blinded, t);
  }

  /** Relay Bolt: a bolt nearly straight; at each of its two hits lightning strikes down to a circle of 4 m on the floor, and a second later it
   *  bursts up over 5 m. */
  function drawRelayBolt3d(g) {
    const t = now.t, look = NE_SIDE[g.side], seed = seedOf(`neon:${g.effect}`), c = t / 1000; if (t < g.launch) return;
    const first = g.track[0][0], tip = Math.min(t, g.landed), from = Math.max(first, t - 150);
    if (tip > from + 6) {
      const pts = Array.from({ length: 25 }, (_, i) => boltAt(g, lerp(tip, from, i / 24)).p);
      fx.ribbon('neTrail', pts, pts.map((p, i) => 0.42 * (1 - 0.55 * i / 24) * fx.grown(0.8, 14, p, 3)), { head: look.bolt[0], mid: look.bolt[1], tail: look.bolt[2], alpha: 1, clock: -c * 7, body: 0.55, tile: 1.4 });
    }
    if (t < g.landed) {
      const { p } = boltAt(g, Math.max(t, first)), k = fx.grown(0.45, 14, p, 3.2), f = Math.floor(c * 28);
      pxGlow('pxSoft', pxFacing(p, 1.3 * k, 1.3 * k, 0, 0.1), look.foe ? [9, 0.6, 1] : [6, 5, 0.7], 0.8); neZap(p, 0.8 * k, f % 12, f * 1.7, look.zap, 1); neZap(p, 0.55 * k, (f + 5) % 12, f * 2.3, [1, 1, 1], 1, 0.2);
      const l = lifeOf(t - g.launch, 0, 200); if (l >= 0) { const h = g.track[0].slice(1, 4); pxGlow('pxStar', pxFacing(h, 0.9, 0.9, seed, 0.3), [14, 12, 1.4], 1 - l); }
    }
    g.hits.forEach((h, n) => {
      const ms = t - h.t, z = t - h.blast, s = seed + n * 13, at = h.at; if (ms < 0 || z > 2700) { drawConcussed(h.who, t); return; }
      const off = Math.hypot(h.at[0] - h.hit[0], h.at[1] - h.hit[1]), face = off > 0.5 ? normJ([h.at[0] - h.hit[0], h.at[1] - h.hit[1], 0]) : [0, 0, 1];
      // The hit, and the lightning down to the circle.
      let l = lifeOf(ms, 0, 900); if (l >= 0) pxGlow('neSplat', neOnFace(h.hit, face, 1.5, s), l < 0.25 ? NE_OWN.hot : [0.95, 0.8, 0.35], 1 - l);
      l = lifeOf(ms, 0, 350); if (l >= 0) { pxGlow('pxStar', pxFacing(h.hit, lerp(1.4, 2.6, l), lerp(1.4, 2.6, l), s, 0.3), [9, 8, 1.6], 1 - l); pxGlow('neRing', neOnFace(h.hit, face, lerp(0.8, 2.6, easeOut3(l))), NE_OWN.hot, 0.8 * (1 - l), { at: 0, gone: l * 0.4 }); }
      l = lifeOf(ms, 0, 500); if (l >= 0 && Math.hypot(...sub3(h.hit, at)) > 0.4) for (let i = 0; i < 2; i++) neBolt(h.hit, add3(at, [0, 0, 0.05]), lerp(1.7, 1.1, l), [0.75, 1, 1], NE_OWN.blue, 1 - l * l, { row: Math.floor(ms / 60 + i * 4) % 8, tile: 0.4 + 0.2 * i, slide: rnd(s, i) });
      // The circle winds up.
      if (z < 0) {
        const r = NEON.relay.ring * clampJ(ms / 150, 0, 1), pulse = 0.5 + 0.5 * Math.sin(ms / 45);
        fdShadow(at, r * 1.12, [0.02, 0.03, 0.12], 0.5); stage.mark({ at: add3(at, [0, 0, 0.1]), r, tint: look.ring, alpha: 1, width: 0.2, fill: 0.1, high: 0.8 });
        pxGlow('neStar', pxFlat(at, 8.8, s, 0.07), look.crack, 1, { hot: look.warm ??= new THREE.Vector3(...look.hot), open: omKeys([[0, 0], [40, 0.05], [200, 0.38], [450, 0.7], [800, 1.2]], ms), shut: 0 });
        pxGlow('pxSoft', pxFlat(at, lerp(3, 6, ms / 1000), 0, 0.1), look.burst, 0.25 + 0.2 * pulse * ms / 1000);
        for (let i = 0; i < 4; i++) { const e = lifeOf(ms, i * 270, 420); if (e >= 0) neZap(add3(at, [(rnd(s, i) - 0.5) * 1.2, (rnd(s, i + 4) - 0.5) * 1.2, 0.7]), 1.7, e * 15, i * 2, look.zap, 1, 0.4); }
        for (let i = 0; i < 12; i++) { const e = ((ms + rnd(s, i + 20) * 400) % 400) / 400, a = (i + rnd(s, i + 40 + Math.floor((ms + rnd(s, i + 20) * 400) / 400))) / 12 * 6.283; neSpark(add3(at, [Math.cos(a) * r, Math.sin(a) * r, 0.1 + 0.9 * e]), 0.05, 1 - e, look.zap); }
        return;
      }
      // The blast.
      const r = NEON.relay.blast;
      l = lifeOf(z, 0, 260); if (l >= 0) fdPut('neWave', FLAT, [r, r, omKeys([[0, 1.2], [0.4, 3.9], [1, 4.3]], l)], at, { tint: look.foe ? [1, 0.3, 0.34] : [1, 0.86, 0.3], hot: look.hot, alpha: 1 - l * l, cell: 0, at: l * 0.2 });
      for (let i = 0; i < 2; i++) { l = lifeOf(z, i * 40, 450); if (l >= 0) fdPut('neFence', FLAT, [r * (1 - i * 0.05), r * (1 - i * 0.05), 5.2 - i * 1.4], at, { tint: mixv(look.zap, look.foe ? look.late : NE_OWN.blue, clampJ(l * 1.5, 0, 1)), hot: look.hot, alpha: 1 - l * l, cell: Math.min(15, Math.floor(l * 16)), at: i * 0.21 + rnd(s, 3) }); }
      l = lifeOf(z, 0, 320); if (l >= 0) { pxGlow('pxStar', pxFlat(at, 11 * easeOut3(Math.min(1, l * 3)), s, 0.14), look.burst, 1.3 * (1 - l)); pxGlow('pxSoft', pxFacing(add3(at, [0, 0, 1]), 7, 5, 0, 0.6), look.burst, 0.5 * (1 - l)); }
      l = lifeOf(z, 0, 1200); if (l >= 0) { fdShadow(at, 5.4, [0.02, 0.03, 0.12], 0.45 * (1 - l)); pxGlow('neStar', pxFlat(at, 11, s, 0.07), look.crack, Math.min(1, (1 - l) * 2), { hot: look.warm ??= new THREE.Vector3(...look.hot), open: 1.5, shut: smoothJ(0.25, 0.85, l) }); }
      for (let i = 0; i < 44; i++) { const e = lifeOf(z, 0, lerp(260, 520, rnd(s, i + 100))); if (e < 0) continue; const a = rnd(s, i + 150) * 6.283, q = r * lerp(0.9, 1.05, rnd(s, i + 200)), w = lerp(0.18, 0.42, rnd(s, i + 250)); neCard('neRock', pxFacing(add3(at, [Math.cos(a) * q, Math.sin(a) * q, lerp(2, 5, rnd(s, i + 300)) * easeOut3(e)]), w, w, a * 4 + e * 5, 0.1), [0.42, 0.42, 0.6], Math.min(1, (1 - e) * 3), 2, 2, i % 4); }
      for (let i = 0; i < 26; i++) { const e = lifeOf(z, 0, lerp(400, 800, rnd(s, i + 400))); if (e < 0) continue; const d = kyDir(s, i + 420, 0.1), q = 6.5 * easeOut3(e); neSpark(add3(at, [d[0] * q, d[1] * q, Math.max(0.1, d[2] * q * 0.9 - 2 * e * e)]), 0.09, 1 - e, i % 3 ? look.zap : look.late); }
      drawConcussed(h.who, t);
    });
  }

  /** Which way she runs at a moment, flat. */
  function neWay(path, t) { const a = pathAt(path, t - 60), b = pathAt(path, t + 60), d = [b[0] - a[0], b[1] - a[1], 0], l = Math.hypot(d[0], d[1]); return l > 0.05 ? mul3(d, 1 / l) : null; }
  /** High Gear: a blue light on her back, a glowing print at each step; the slide a run can end in, with its two ribbons, sparks and the wakes
   *  left where it began. */
  function drawHighGear3d(g) {
    const t = now.t, seed = seedOf(`neon:${g.effect}`), R = NEON.run, ms = t - g.launch, c = t / 1000; if (ms < 0 || t >= g.close + 1100 || g.path.length < 2) return;
    // The prints: only where she covers ground.
    for (let i = Math.max(1, Math.ceil((ms - R.print) / R.step)); i * R.step <= Math.min(ms, g.end - g.launch); i++) {
      const at = g.launch + i * R.step, way = neWay(g.path, at), age = t - at, l = age / R.print; if (!way || Math.hypot(...sub3(pathAt(g.path, at + 100), pathAt(g.path, at - 100)).slice(0, 2)) < 1) continue;
      const mid = pathAt(g.path, at), side = i % 2 ? 1 : -1, floor = [mid[0] - way[1] * R.foot * side, mid[1] + way[0] * R.foot * side, mid[2] - FEET_BELOW], k = fx.grown(0.7, 16, floor, 2.4);
      fdShadow(floor, 0.5 * k, NE_OWN.deep, 0.55 * (1 - l)); pxGlow('nePrint', neLying(floor, mul3(way, -1), 0.8 * k, 0.4 * k * side, 0.06), l < 0.12 ? [0.9, 1, 1] : mixv(NE_OWN.cyan, NE_OWN.blue, clampJ((l - 0.12) * 1.5, 0, 1)), Math.min(1, (1 - l) * 1.7));
      for (let j = 0; j < 2; j++) { const e = lifeOf(age, j * 60, lerp(250, 480, rnd(seed, i * 3 + j))); if (e >= 0) neZap(add3(floor, [(rnd(seed, i + j * 5) - 0.5) * 0.4, (rnd(seed, i + j * 5 + 2) - 0.5) * 0.4, 0.25]), 0.8, e * 15, i + j * 2, mixv(NE_OWN.hot, NE_OWN.cyan, e), 1 - e * 0.4); }
    }
    const on = t < g.close, { feet, k, out } = pxPawn(pathAt(g.path, Math.min(t, g.close))), way = neWay(g.path, Math.min(t, g.close)) || [0, 1, 0];
    if (on) {
      // Her back.
      const wake = clampJ(ms / 200, 0, 1), first = lifeOf(ms, 0, 1000), back = add3(feet, [-way[0] * 0.4 * k, -way[1] * 0.4 * k, (g.slide && t >= g.slide ? 0.9 : 1.35) * k]), puff = first >= 0 ? 1 + 1.4 * omKeys([[0, 0], [0.3, 1], [0.7, 1.2], [1, 0]], first) : 1;
      pxGlow('pxSoft', pxFacing(back, 1.15 * k * puff, 1.15 * k * puff, 0, out), NE_OWN.glow, (0.45 + 0.12 * Math.sin(ms / 160)) * wake); pxGlow('pxStar', pxFacing(back, 0.8 * k, 0.8 * k, c, out + 0.05), [0.6, 4, 9], 0.7 * wake);
      if (first >= 0) for (const [at, x, y, z] of [[400, 0, -0.3, 1.4], [500, 0.35, 0.1, 1], [500, -0.35, 0.1, 1], [525, 0, 0, 1.2]]) { const l = lifeOf(ms, at, 330); if (l >= 0) neZap(add3(feet, [(way[1] * x + way[0] * y) * k, (-way[0] * x + way[1] * y) * k, z * k]), 0.8 * k, l * 15, at + x * 5, NE_OWN.hot, 1, out + 0.1); }
    }
    if (!g.slide || t < g.slide) return;
    // The slide.
    const s = t - g.slide, tip = Math.min(t, g.close), low = p => [p[0], p[1], p[2] - FEET_BELOW + 0.35], start = pathAt(g.path, g.slide), floor = add3(start, [0, 0, -FEET_BELOW]), dir = neWay(g.path, g.slide + 80) || way;
    const from = Math.max(g.slide, t - 700); if (tip > from + 20) {
      const span = (up, wide, key, more, life) => { const a = Math.max(g.slide, t - life); if (tip < a + 20) return; const pts = Array.from({ length: 25 }, (_, i) => add3(low(pathAt(g.path, lerp(tip, a, i / 24))), up)); fx.ribbon(key, pts, pts.map((p, i) => wide / 2 * Math.min(1, 0.25 + i * 0.25) * (1 - 0.5 * i / 24) * fx.grown(wide, 8, p, 2.5)), more); };
      const side = 0.22; span([0, 0, 0.35], 0.75, 'neTrail', { head: NE_OWN.cyan, mid: NE_OWN.blue, tail: [0.1, 0.2, 0.7], alpha: 0.85, clock: -c * 3, body: 0.85, tile: 1.2 }, 700);
      span([-dir[1] * side, dir[0] * side, -0.15], 0.8, 'neTrail', { head: [1, 0.96, 0.3], mid: [0.55, 1, 0.5], tail: NE_OWN.blue, alpha: 1, clock: -c * 6, body: 0.35, tile: 1.6 }, 380);
    }
    let l = lifeOf(s, 0, 420);
    if (l >= 0) for (const m of [1, -1]) for (let j = 0; j < 2; j++) {
      // The two wakes: curved out and back from where she dropped.
      const pts = Array.from({ length: 25 }, (_, i) => { const u = i / 24, back = -0.4 - 3.3 * u * (0.55 + 0.45 * easeOut3(l)), wide = (0.35 + 0.95 * Math.sin(Math.PI * Math.min(1, u * 0.75 + 0.12))) * (0.6 + 0.4 * l); return add3(floor, [dir[0] * back - dir[1] * wide * m, dir[1] * back + dir[0] * wide * m, 0.12 + (0.25 + 0.75 * j) * Math.sin(Math.PI * u) * (0.4 + 0.6 * easeOut3(l))]); });
      fx.ribbon('neTrail', pts, pts.map((_, i) => 0.3 * Math.sin(Math.PI * clampJ(i / 24 + 0.08, 0, 1))), { head: [1, 1, 1], mid: [0.72, 0.93, 1], tail: NE_OWN.cyan, alpha: (1 - l) ** 0.8, clock: -c * 2 + j, body: 0.75, tile: 1 });
    }
    l = lifeOf(s, 0, 320); if (l >= 0) { pxGlow('pxSoft', pxFlat(floor, 3.4, 0, 0.1), [0.6, 4, 7], 0.6 * (1 - l)); pxGlow('pxStar', pxFacing(add3(floor, [0, 0, 0.3]), 2.4 * (1 - 0.5 * l), 2.4 * (1 - 0.5 * l), seed, 0.3), [3, 8, 10], 1 - l); }
    if (s < g.close - g.slide) {
      pxGlow('pxSoft', pxFlat(add3(feet, [0, 0, 0]), 2.6 * k, 0, 0.1), [0.4, 3, 6], 0.4);
      for (let i = 0; i < 3; i++) { const e = (s / 130 + i / 3) % 1, n = Math.floor(s / 130 + i / 3) * 3 + i; pxGlow('pxStar', pxFacing(add3(feet, [dir[0] * 0.4 * k + (rnd(seed, n) - 0.5) * 0.5, dir[1] * 0.4 * k + (rnd(seed, n + 50) - 0.5) * 0.5, 0.2]), 0.8 * k, 0.8 * k, n, out), [9, 8, 1.4], 1 - e); }
    }
    for (let i = 0; i < 15; i++) { const born = i * 40, own = lerp(200, 480, rnd(seed, i + 80)), e = lifeOf(s, born, own); if (e < 0 || g.slide + born > g.close) continue; const p = low(pathAt(g.path, g.slide + born)), v = lerp(1.5, 4, rnd(seed, i + 100)) * e, a = (rnd(seed, i + 120) - 0.5) * 1.6; neSpark(add3(p, [(-dir[0] * Math.cos(a) - dir[1] * Math.sin(a)) * v, (-dir[1] * Math.cos(a) + dir[0] * Math.sin(a)) * v, 0.5 * Math.sin(Math.PI * e) - 0.25]), 0.07, 1 - e, i % 2 ? NE_OWN.hot : NE_OWN.cyan); }
  }

  /** Where she aims from and to in a stretch of the beam: her hand, the beam's end. */
  function neAim(b, t) {
    const a = b.aims; if (!a.length) return null; let i = 0; while (i < a.length - 1 && a[i + 1][0] <= t) i++;
    const p = a[i], q = a[Math.min(i + 1, a.length - 1)], f = q[0] > p[0] ? clampJ((t - p[0]) / (q[0] - p[0]), 0, 1) : 0, eye = [1, 2, 3].map(k => lerp(p[k], q[k], f)), turn = ((q[4] - p[4] + 540) % 360) - 180, yaw = (p[4] + turn * f) * DEG, pitch = lerp(p[5], q[5], f) * DEG;
    const d = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)], right = [Math.cos(yaw), -Math.sin(yaw), 0], H = NEON.hand;
    return { hand: add3(eye, add3(mul3(right, H[0]), add3([0, 0, -H[1]], mul3(d, H[2])))), end: add3(eye, mul3(d, (f < 0.5 ? p : q)[6])), d };
  }
  /** Overdrive: a second of powering up, then she runs lit up, and as long as she holds it a thin bolt goes from her hand to what she aims at. */
  function drawOverdrive3d(g) {
    const t = now.t, look = NE_SIDE[g.side], seed = seedOf(`neon:${g.effect}`), ms = t - g.launch; if (ms < 0 || t >= g.end + 200 || g.path.length < 2) return;
    if (t < g.end) {
      const { feet, k, out } = pxPawn(pathAt(g.path, t)), glow = omKeys([[150, 0], [350, 0.5], [500, 0.55], [700, 2.2], [1000, 0.6]], ms), mid = add3(feet, [0, 0, 1.05 * k]), head = add3(feet, [0, 0, 1.8 * k]), way = neWay(g.path, t) || [0, 1, 0], hands = [1, -1].map(s => add3(feet, [way[1] * 0.42 * s * k + way[0] * 0.15 * k, -way[0] * 0.42 * s * k + way[1] * 0.15 * k, 0.95 * k]));
      pxGlow('pxSoft', pxFacing(mid, 1.7 * k, 2.6 * k, 0, out), [0.3, 3, 9], 0.6 * glow); pxGlow('pxSoft', pxFacing(head, 1 * k, 0.8 * k, 0, out + 0.05), [5, 5, 1.2], 0.55 * glow);
      for (const [i, h] of hands.entries()) { pxGlow('pxSoft', pxFacing(h, 0.55 * k, 0.55 * k, 0, out + 0.05), [2, 9, 12], 0.8 * Math.min(1, glow * 1.6)); const n = Math.floor((ms + i * 450) / 900), l = lifeOf((ms + i * 450) % 900, 0, 550); if (l >= 0 && ms > 450) neZap(h, 0.7 * k, l * 15, n * 2 + i, NE_OWN.hot, 1, out + 0.1); }
      if (ms > 100 && ms < 1000) for (let i = 0; i < 6; i++) { const l = lifeOf(ms, 150 + i * 110, 300); if (l >= 0) { const a = rnd(seed, i) * 6.283; neZap(add3(feet, [Math.cos(a) * 0.5 * k, Math.sin(a) * 0.5 * k, lerp(0.5, 1.9, rnd(seed, i + 9)) * k]), 1 * k, l * 15, a, i % 2 ? NE_OWN.hot : NE_OWN.cyan, 1, out + 0.12); } }
      const peak = lifeOf(ms, 560, 360); if (peak >= 0) pxGlow('pxStar', pxFacing(mid, 4.4 * k, 4.4 * k, seed, out + 0.1), [2, 8, 12], Math.sin(Math.PI * peak)); if (ms > 700) fdShadow(feet, 0.9 * k, NE_OWN.deep, 0.4);
    }
    for (const b of g.beams) {
      if (t < b.from || t >= b.to) continue; const a = neAim(b, t); if (!a) continue;
      const n = Math.floor((t - b.from) / 100), row = Math.floor((t - b.from) % 100 / 12.5), len = Math.hypot(...sub3(a.end, a.hand)), w = 0.42 * fx.grown(0.42, 13, lerp3(a.hand, a.end, 0.5), 3);
      neBolt(a.hand, a.end, w * 1.5, look.near, look.far, 1, { row, tile: Math.max(1, len / 5), slide: rnd(seed, n), dark: 0.75 }); neBolt(a.hand, a.end, w * 2, look.foe ? [1, 0.5, 0.4] : [0.8, 1, 1], look.foe ? [1, 0.2, 0.2] : NE_OWN.cyan, 0.8, { row: (row + 3) % 8, tile: Math.max(1, len / 8), slide: rnd(seed, n + 40), dark: 0 });
      const f = Math.floor((t - b.from) / 30), k = fx.grown(0.4, 10, a.hand, 3);
      pxGlow('pxStar', pxFacing(a.hand, 0.75 * k, 0.75 * k, f * 1.9, 0.2), [10, 8.6, 1], 1); pxGlow('pxWide', pxFacing(a.hand, 3 * k, 0.9 * k, 0, 0.25), [0.2, 2, 4], 0.45); neZap(a.hand, 0.6 * k, f % 12, f, NE_OWN.hot, 1, 0.25);
      const e = mul3(a.d, -0.12), end = add3(a.end, e), z = fx.grown(0.5, 12, end, 3); pxGlow('neStarry', pxFacing(end, 0.95 * z, 0.95 * z, f * 2.4, 0.2), f % 2 ? NE_OWN.hot : look.late, 1); pxGlow('pxSoft', pxFacing(end, 1.2 * z, 1.2 * z, 0, 0.15), look.foe ? [8, 1.4, 1.6] : [0.6, 7, 8], 0.6);
      for (let i = 0; i < 6; i++) { const u = ((t - b.from) / 220 + i / 6) % 1, m = Math.floor((t - b.from) / 220 + i / 6) * 6 + i, d = kyDir(seed, m % 400); neSpark(add3(end, [d[0] * 0.8 * u - a.d[0] * 0.5 * u, d[1] * 0.8 * u - a.d[1] * 0.5 * u, d[2] * 0.8 * u - 0.6 * u * u]), 0.05, 1 - u, i % 2 ? NE_OWN.hot : NE_OWN.cyan); }
    }
    for (const [ht, , at] of g.hits) { const l = lifeOf(t, ht, 160); if (l >= 0) { pxGlow('pxStar', pxFacing(at, 1.7 * (1 + l), 1.7 * (1 + l), ht, 0.5), [9, 9, 2], 1 - l); neZap(at, 1.3, l * 15, ht, NE_OWN.hot, 1, 0.55); } }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, her own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxWide')) pool('pxWide', fx.square, phoenixLightMaterial(tex.fdFlare, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  // Neon: the lane's walls, its lightning and cracks; the bolt's ribbon, the star crack, the blast's two bands; prints, zaps and the beam.
  const neWallOf = d => neonWallMaterial(tex.neVeins, tex.nePlasma, tex.neStorm, d), neWallData = () => ({ vein: v3(), clock: 0, gone: 0, thin: 0, foe: 0 });
  fx.pool('neWall', () => { const m = twinned(new THREE.Mesh(fx.square, neWallLook), new THREE.Mesh(fx.square, neWallDepth)); Object.assign(m.userData, neWallData()); return m; });
  const neWallLook = neWallOf(false), neWallDepth = neWallOf(true), neBoltData = () => ({ near: v3(), far: v3(), alpha: 1, row: 0, tile: 1, slide: 0, dark: 0 }), neCardData = () => ({ tint: v3(), alpha: 1, cell: v4() });
  pool('neBolt', fx.square, neonBoltMaterial(tex.neBeam, 8), neBoltData); pool('neRush', fx.square, neonBoltMaterial(tex.neRushes, 8), neBoltData);
  { const look = neonTrailMaterial(tex.neLine); fx.pool('neTrail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0, body: 0.5, tile: 1 }); return m; }); }
  { const look = neonFootMaterial(); fx.pool('neFoot', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { tint: v3(), alpha: 1 }); return m; }); }
  pool('neStar', fx.square, neonCrackMaterial(tex.neStarHard, tex.neStarLine, tex.neStarLast), () => ({ tint: v3(), hot: v3(), alpha: 1, open: 1, shut: 0 }));
  const neTube = openCylinder(96), neBand = () => ({ tint: v3(), hot: v3(), alpha: 1, cell: 0, at: 0 });
  pool('neWave', neTube, neonBandMaterial(tex.neFire, 1, 1, 7), neBand); pool('neFence', neTube, neonBandMaterial(tex.neFences, 2, 8, 9), neBand);
  for (const [key, map, channel] of [['neCrack', tex.neCracks], ['neRock', tex.neRocks], ['neSplat', tex.neWallCrack], ['nePrint', tex.neSole], ['neRound', tex.neRounds, 'a'], ['neStarry', tex.neImpact, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), neCardData);
  pool('neRing', fx.square, jettRoundMaterial(tex.jtBars, { inner: 0.62, outer: 0.98, tile: 3, cut: [0.12, 0.3] }), () => ({ tint: v3(), alpha: 1, at: 0, gone: 0 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'fastlane') shape.points ??= lanePoints(stage.ground, shape.at, shape.yaw, shape.length).map(p => [0, ...p]);
      // (where the beam hits nobody it runs on to the map, at most 60 m)
      else if (shape.kind === 'overdrive') for (const b of shape.beams) for (const a of b.aims) a[6] ??= stage.ray(a.slice(1, 4), aimWay(a[4], a[5]), 60)?.t ?? 60;
      if (shape.kind === 'fastlane') drawFastLane3d(shape);
      else if (shape.kind === 'relaybolt') drawRelayBolt3d(shape);
      else if (shape.kind === 'highgear') drawHighGear3d(shape);
      else if (shape.kind === 'overdrive') drawOverdrive3d(shape);
    },
  };
}
