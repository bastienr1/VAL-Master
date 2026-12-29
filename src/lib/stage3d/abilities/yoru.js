// Yoru in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Fakeout, Blindside, Gatecrash and Dimensional Drift
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes yoruShapes.ts makes out of the replay file. The game's own
// models and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the
// app's effects kit (by C:\Claude-tools\map-3d\checks\gen_yoru_app.py), then the app's glue. A change to the page's Yoru goes here
// too. From the game files (13.11):
// Fakeout: a decoy that runs straight for ten seconds; shot, it cracks for 0.6 s and flashes what is before it (30° either side).
// Blindside: a ball of black liquid; its first bounce arms it, 0.6 s later it flashes.
// Gatecrash: a tether that runs along the floor, seen from 6.05 m; he jumps to it, or fakes it and leaves a crack for half a minute.
// Dimensional Drift: his body turns to liquid for 0.95 s, then he is hidden for ten seconds at most; the ring is what his own team sees.
// The decoy is drawn as a man of black liquid for both teams: the game shows enemies a plain Yoru, which would mislead a viewer here.
// The app's players are the stage's own figures: his stays up, with the drifting body in it.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, mix, clamp, smoothstep, step, max, min, abs, pow, sqrt, sign, atan, fract, select, dot, cross, normalize, dFdx, dFdy,
  positionLocal, positionWorld, normalWorld, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import { DEG, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, lerp, clampJ, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Yoru needs, and the textures by role (Omen's soft disc, Phoenix's flare and star, Chamber's rays and web too). */
const PARTS = ['clump', 'fins', 'plate', 'platel', 'peak', 'spikes', 'funnel', 'cone', 'starorb', 'swirl', 'swirlb', 'ribbona', 'ribbonb'];
export const YORU_MODELS = ['yoru-decoy', ...PARTS.map(n => `yoru-${n}`)];
export const YORU_ROLES = [
  'yoFacets', 'yoVeins', 'yoNoise', 'yoTrail', 'yoShatter', 'yoHoleTex', 'yoHoleMask', 'tar90', 'yoPan', 'yoGlass', 'yoTorn', 'yoLiquid',
  'yoLiquidB', 'yoLiquidC', 'yoDebris', 'yoCrystal', 'pxStar', 'cyShaft', 'omGlowTex', 'pxGodC', 'pxGodR', 'pxGodF', 'kyTri',
];
export const YORU_KINDS = ['fakeout', 'blindside', 'gatecrash', 'drift'];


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

/** Yoru's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape; `stage` for the marks on the map's surfaces. */
export function createYoru(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };
  /** Only the half of a mesh towards the eye. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);

  // ── From the page: the kit he draws with, his materials and his draws ─────────────────────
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
  const lerp3 = (a, b, k) => [0, 1, 2].map(i => lerp(a[i], b[i], k));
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
  // The pieces.
  /** A strip from `at` along `dir`, `length` by `wide` metres, turned to the eye about its length; its picture's top at `at`, or (`tip`) out. */
  function kyStrip(key, at, dir, length, wide, tint, alpha, tip = false, of = null) {
    const across = normJ(crossJ(dir, sub3(fx.eyeAt(), at)));
    pxGlow(key, axes(mul3(across, wide / 2), mul3(dir, (tip ? 1 : -1) * length / 2), crossJ(across, dir), add3(at, mul3(dir, length / 2))), tint, alpha, {}, of);
  }
  const kyDir = (seed, i, low = -1) => { const a = rnd(seed, i) * 6.2832, z = lerp(low, 1, rnd(seed, i + 500)), r = Math.sqrt(Math.max(0, 1 - z * z)); return [Math.cos(a) * r, Math.sin(a) * r, z]; };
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

  const YORU = { mid: 0.98, forms: 700, crack: 600, puddle: 1.84, stride: 451, sight: 6.05, orb: 0.7, crackFor: 30000 };
  const YO_SIDE = {
    ally: { foe: 0, glow: [0.02, 0.28, 8], glint: [0.5, 1.6, 9], main: [0.1, 0.34, 1], pale: [0.66, 0.82, 1], dark: [0.012, 0.025, 0.15], ink: [0.01, 0.014, 0.045], edge: [0.04, 0.22, 1.2], hot: [0.12, 0.55, 3.4] },
    enemy: { foe: 1, glow: [8, 0.05, 0.035], glint: [9, 0.9, 0.7], main: [1, 0.11, 0.12], pale: [1, 0.7, 0.66], dark: [0.15, 0.008, 0.02], ink: [0.03, 0.008, 0.014], edge: [1, 0.03, 0.05], hot: [3.2, 0.12, 0.1] },
  };

  // The materials.
  /** Light on something black and wet: a little of the sun, a hard glint, the team's light at its edge. */
  const yoWet = (n, ink, edge) => {
    const eye = normalize(cameraPosition.sub(positionWorld)), sun = normalize(fx.sun), light = max(dot(n, sun), 0).mul(1.1).add(n.z.mul(0.3).add(0.7));
    return fx.untone(min(ink.mul(light).add(vec3(0.8, 0.86, 1).mul(pow(max(dot(n, normalize(sun.add(eye))), 0), 38).mul(0.6))), vec3(0.92))).add(edge.mul(pow(abs(dot(n, eye)).oneMinus(), 4.2)));
  };
  /** The decoy's body: black liquid with veins of the team's light; `crack` opens it along the crystal's facets (tex_radianite_rgb), `form`
   *  0 to 1 builds it from the feet up. */
  function yoruBodyMaterial(facets, veins, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const ink = userData('ink', 'vec3'), edge = userData('edge', 'vec3'), hot = userData('hot', 'vec3'), crack = userData('crack', 'float'), form = userData('form', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), vein = texture(veins, st.mul(5).add(vec2(clock.mul(0.05), clock.mul(-0.09)))).r, up = positionLocal.z.div(205).add(vein.mul(0.16)), line = form.mul(1.2);
      Discard(up.greaterThan(line));
      if (depth) return vec4(0, 0, 0, 1);
      const lip = smoothstep(line.sub(0.09), line, up).mul(step(form, 0.995)), k = texture(facets, st.mul(4)).g;
      const open = smoothstep(crack.mul(-0.5).add(0.86), crack.mul(-0.5).add(1), k).mul(step(0.001, crack));
      return vec4(yoWet(facingNormal(), ink, edge).add(edge.mul(smoothstep(0.62, 0.95, vein)).mul(0.35)).add(hot.mul(open.mul(crack).add(lip.mul(0.5)))), 1);
    })();
    return m;
  }
  /** Black liquid or crystal of any shape; `lit` fills it with `hot`. */
  function yoruInkMaterial(depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const ink = userData('ink', 'vec3'), edge = userData('edge', 'vec3'), hot = userData('hot', 'vec3'), lit = userData('lit', 'float');
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const f = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), n = f.mul(sign(dot(f, cameraPosition.sub(positionWorld))));
      return vec4(yoWet(n, ink, edge).add(hot.mul(lit).mul(max(dot(n, normalize(fx.sun)), 0).mul(0.6).add(0.5))), 1);
    })();
    return m;
  }
  /** The spirals (mi_swirl): tex_trail_02 along the band, a window of it running up; dark with a light middle, so it reads on a pale floor. */
  function yoruSwirlMaterial(trail) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(trail, vec2(st.x.mul(1.5).sub(at.mul(0.8)), st.y)).r, band = smoothstep(at.sub(0.62), at.sub(0.1), st.x).mul(smoothstep(at, at.add(0.14), st.x).oneMinus());
      return vec4(fx.untoneHeld(mix(dark, tint, smoothstep(0.22, 0.6, k))), smoothstep(0.06, 0.22, k).mul(band).mul(alpha));
    })();
    return m;
  }
  /** What darkens the floor (the game's grey is no change): the shattered patch, or the hole with its own mask. */
  function yoruDarkMaterial(map, mask = null) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), k = clamp(texture(map, q).r.sub(0.46).negate().mul(2.2), 0, 1), on = mask ? k.mul(texture(mask, q).r) : k;
      return vec4(fx.untoneHeld(mix(tint, vec3(0.008, 0.008, 0.02), smoothstep(0.15, 0.75, k))), smoothstep(0.02, 0.3, on).mul(alpha));
    })();
    return m;
  }
  /** The fake's crack (M_Fake_Teleport_Crack): a web of lines out to a ragged circle, lit at first, then nearly black. */
  function yoruWebMaterial(web) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), front = userData('front', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), k = texture(web, p.mul(0.5).add(0.5).mul(vec2(1.6, 1.6))).r, far = d.div(max(front, 0.01));
      return vec4(fx.untoneHeld(tint), smoothstep(far.mul(0.3).add(0.42), far.mul(0.3).add(0.58), k).mul(smoothstep(0.72, 1, far.add(k.mul(-0.2)).add(0.1)).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The decoy's puddle: black, its edge ragged, light lines moving in it (Pandemic_liquid_Pan). */
  function yoruPuddleMaterial(lines, noise) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), n = texture(noise, p.mul(0.55).add(0.3)).r, edge = d.add(n.mul(0.34)).add(gone);
      Discard(edge.greaterThan(1.02));
      const k = texture(lines, p.mul(0.7).add(vec2(clock.mul(0.05), n.mul(0.12)))).r, rim = smoothstep(0.86, 1, edge);
      return vec4(fx.untoneHeld(mix(dark, tint, clamp(k.mul(0.5).mul(smoothstep(0.1, 0.9, edge)).add(rim.mul(0.8)), 0, 1))), alpha.mul(0.94));
    })();
    return m;
  }
  /** The sheet he tears open (m_X_worldverse): broken-glass lines over a dark middle, a soft ragged edge. */
  function yoruPortalMaterial(lines, mask) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const q = positionLocal.xy.mul(0.5).add(0.5), on = texture(mask, vec2(q.x, q.y.mul(0.94).add(0.03))).r, g = texture(lines, q.mul(0.55).add(vec2(clock.mul(0.1), 0))), k = max(max(g.r, g.g), g.b), rim = smoothstep(0.12, 0.3, on).mul(smoothstep(0.35, 0.75, on).oneMinus());
      return vec4(fx.untoneHeld(mix(dark, mix(tint, vec3(1), smoothstep(0.6, 1, k).mul(0.7)), clamp(smoothstep(0.15, 0.6, k).add(rim), 0, 1))), smoothstep(0.1, 0.25, on).mul(alpha));
    })();
    return m;
  }
  /** The funnel of light under the orb and the cone he arrives in: strongest at its foot or its top, brighter where it turns away. */
  function yoruFunnelMaterial(noise) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), h = positionLocal.z.div(30), k = texture(noise, vec2(st.x.mul(2).add(clock), st.y.mul(0.5).sub(clock.mul(0.8)))).r;
      return pxLight(tint.mul(h.oneMinus().clamp(0, 1)).mul(k.mul(0.7).add(0.3)).mul(alpha));
    })();
    return m;
  }
  /** The ribbon behind his things: the team's colour in a dark edge, torn by tex_trail_03. */
  function yoruRibbonMaterial(trail) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), k = texture(trail, vec2(st.x.mul(length).mul(0.5).sub(clock.mul(1.2)), st.y)).r;
      return vec4(fx.untoneHeld(mix(tint, dark, smoothstep(0.3, 0.7, d))), smoothstep(0.75, 1, d).oneMinus().mul(k.mul(0.5).add(0.6).clamp(0, 1)).mul(smoothstep(0.45, 1, st.x).oneMinus()).mul(alpha));
    })();
    return m;
  }

  // The decoy's movement: 14 frames of its run and a standing one, baked (abilities3d/yoru-decoy: poses and normals).
  /** Its frames.bin: 15 frames of places (int16, 1/64 cm), then 15 of normals (int8, 1/127), then nothing up to whole numbers of f32 x 3. */
  const yoRun = (buffer, n) => ({ poses: new Int16Array(buffer, 0, n * 45), normals: new Int8Array(buffer, n * 90, n * 45) });
  /** Pose the body: frame `f` of its run, coming to stand by `stand`. */
  function yoPose(mesh, f, stand) {
    const { poses, normals } = yoFrames, geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, V = pos.array.length, i = ((Math.floor(f) % 14) + 14) % 14, a = i * V, b = ((i + 1) % 14) * V, c = 14 * V, w = f - Math.floor(f);
    const key = `${f.toFixed(2)} ${stand.toFixed(2)}`; if (mesh.userData.pose === key) return; mesh.userData.pose = key;
    const P = pos.array, N = nor.array, ka = (1 - w) * (1 - stand), kb = w * (1 - stand);
    for (let v = 0; v < V; v++) { P[v] = (poses[a + v] * ka + poses[b + v] * kb + poses[c + v] * stand) / 64; N[v] = (normals[a + v] * ka + normals[b + v] * kb + normals[c + v] * stand) / 127; }
    pos.needsUpdate = true; nor.needsUpdate = true;
  }

  // What his abilities share.
  const yoInk = (key, frame, s, at, look, lit = 0, edge = 1) => fdPut(key, frame, s, at, { ink: look.ink, edge: mul3(look.edge, edge), hot: look.hot, lit });
  /** A square of `r` metres either side whose middle looks along `d`. */
  const yoAcross = (at, r, d, tall = r) => { const y = normJ(crossJ(Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], d)), z = crossJ(d, y); return axes(mul3(y, r), mul3(z, tall), d, at); };
  /** Drops of the liquid (mi_flipbookQuad): sixteen pictures over a life, black, the team's colour a moment at a fifth of it, black again. */
  function yoDrops(at, ms, seed, { n, r = 0.2, size = [0.4, 0.6], life = 700, up = [0, 0], fall = 3, out = 0.6, delay = 0, over = 0, key = 'yoBlob' }, look) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.8, 1.1, rnd(seed, i + 10)), l = lifeOf(ms, delay + (over ? i / n * over : rnd(seed, i + 20) * 40), own); if (l < 0) continue;
      const s = l * own / 1000, a = rnd(seed, i + 30) * 6.283, d = Math.sqrt(rnd(seed, i + 40)) * r + out * s, p = add3(at, [Math.cos(a) * d, Math.sin(a) * d, lerp(up[0], up[1], rnd(seed, i + 50)) * s - fall * s * s / 2]);
      const w = lerp(size[0], size[1], rnd(seed, i + 60)) * fx.grown(size[1], 9, p, 3), lit = omKeys([[0, 0.15], [0.12, 0.85], [0.24, 1], [0.5, 0.12]], l);
      pxGlow(key, pxFacing(p, w, w, a, 0.12), lerp3(look.dark, look.main, lit), 1 - Math.max(0, l - 0.55) / 0.45, {}, [4, 4, Math.min(15, Math.floor(16 * omKeys([[0, 0], [0.14, 0.35], [0.43, 0.785], [0.71, 0.965], [1, 1]], l)))]);
    }
  }
  /** The three spirals of a jump, a fake or a decoy falling apart (geo_swirl): one after the other, 0.8 s each, the band running up them. */
  function yoSpirals(floor, ms, look, scale = 1, life = 800) {
    for (const [i, [key, turn]] of [['yoSwirlB', 0], ['yoSwirl', 0], ['yoSwirl', 144]].entries()) {
      const l = lifeOf(ms, i * 50, life); if (l < 0) continue;
      const s = 0.0115 * scale * fx.grown(1, 20, floor, 2.2);
      fdPut(key, turnAbout(FLAT, turn * DEG + l * 1.2), s, add3(floor, [0, 0, 0.16]), { tint: lerp3([1, 1, 1], look.main, clampJ(l * 5, 0, 1)), dark: look.dark, alpha: Math.min(1, (1 - l) * 3), at: omKeys([[0, 0], [0.14, 0.45], [0.29, 0.75], [0.43, 0.95], [0.57, 1.1], [1, 1.75]], l) });
    }
  }
  /** Slivers of crystal thrown out of `at`. */
  function yoSlivers(at, ms, seed, n, reach, size, life, tints, key = 'yoShard', drop = 3, delay = 0) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.6, 1.1, rnd(seed, i + 200)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 210, -0.35), k = 1 - Math.exp(-4 * l), p = add3(add3(at, mul3(d, reach * lerp(0.45, 1, rnd(seed, i + 220)) * k + 0.1)), [0, 0, -drop * s * s]);
      const w = lerp(size[0], size[1], rnd(seed, i + 230)) * fx.grown(size[1], 7, p, 4) * omKeys([[0, 0.2], [0.29, 1], [1, 0]], l);
      pxGlow(key, pxFacing(p, w * 0.5, w, rnd(seed, i + 240) * 6.283 + l * 2, 0.06), lerp3(tints[0], tints[1], clampJ(l * 2 - 0.3, 0, 1)), 1, {}, key === 'yoShard' ? [4, 1, i % 4] : [2, 2, i % 4]);
    }
  }
  /** The game's flash (Blast_FlashGrenade): the star to 18 m across in a fifth of a second, ten rays, slivers. */
  function yoFlash(at, ms, seed, star, ray, slivers) {
    const f = lifeOf(ms, 0, 200);
    if (f >= 0) {
      const a = omKeys([[0, 0.4], [0.5, 1], [1, 0]], f), v = lerp(2, 18, easeOut3(f));
      pxGlow('pxSoft', pxFacing(at, v * 0.9, v * 0.9, 0, 0.4), star, 0.3 * a); pxGlow('yoStar', pxFacing(at, v, v, seed, 0.6), star, a);
      for (let i = 0; i < 10; i++) { const own = i * 0.6283 + rnd(seed, i) * 0.4, r = fx.eyeRight.toArray(), u = fx.eyeUp.toArray(), d = add3(mul3(r, Math.cos(own)), mul3(u, Math.sin(own))); kyStrip('yoRay', add3(at, mul3(d, 0.2)), d, lerp(2.5, 12, f) * lerp(0.7, 1, rnd(seed, i + 40)), lerp(0.2, 2.2, f), ray, 0.8 * a, true); }
    }
    yoSlivers(at, ms, seed, 34, 5.5, [0.2, 0.5], 700, slivers, 'yoShard', 4, 60);
  }
  /** The dark, shattered patch where something of his touches a surface. */
  const yoCrackAt = (at, w, away, tint, alpha) => { if (alpha > 0.004) kjPut('yoCrack', yoAcross(add3(at, mul3(away, 0.05)), w / 2, away), { tint, alpha }); };

  // Fakeout.
  /** The decoy: its puddle when it was placed first, the liquid rising into a man, his straight run, the shot that cracks it and the flash, or its
   *  fall into a puddle after ten seconds. */
  function drawFakeout3d(g) {
    const t = now.t, look = YO_SIDE[g.side], seed = seedOf(`yoru:${g.effect}`), ms = t - g.open, c = t / 1000, floor0 = [g.at[0], g.at[1], g.at[2] - YORU.mid];
    drawBlinded(g.blinded, t);
    const puddle = (at, w, alpha, gone) => { if (alpha > 0.004) kjPut('yoPuddle', pxFlat(at, w * fx.grown(1.8, 22, at, 2.2), seed, 0.05), { tint: look.main, dark: look.dark, alpha, clock: c, gone }); };
    if (g.placed != null && t >= g.placed && ms < 700) {
      const m = t - g.placed, a = Math.min(1, m / 600) * (ms > 0 ? 1 - ms / 700 : 1); puddle(floor0, YORU.puddle, a, 0.5 * (1 - Math.min(1, m / 600)));
      const n = Math.floor(m / 420); for (let i = 0; i < 2; i++) yoDrops(add3(floor0, [0, 0, 0.1]), m - (n - i) * 420, seed + n - i, { n: 3, r: 0.3, size: [0.3, 0.5], up: [1.2, 2.4], fall: 7 }, look);
      const l = lifeOf(m % 1100, 0, 1100), k = fx.grown(0.3, 8, floor0, 3) * 0.012; if (ms < 0) yoInk('yoClump', turnAbout(FLAT, Math.floor(m / 1100) * 2.1), [k, k, k * 2.4 * Math.sin(Math.PI * l)], add3(floor0, [0, 0, 0.03]), look);
    }
    if (ms < 0) return;
    const here = boltAt(g, Math.min(t, g.gone)), mid = here.p, { k } = pxPawn(mid), feet = [mid[0], mid[1], mid[2] - YORU.mid], d = normJ([here.d[0], here.d[1], 0]), left = t - g.gone;
    // The man.
    const cracking = g.crack != null && t >= g.crack ? clampJ((t - g.crack) / YORU.crack, 0, 1) : 0, melts = g.end === 'timeout' && left > 0 ? clampJ(left / 420, 0, 1) : 0;
    if (left < 0 || (g.end === 'timeout' && melts < 1)) {
      if (g.pace == null) { const q = g.track.findIndex(r => r[0] >= g.track[0][0] + 300), a = g.track[0], b = g.track[Math.max(q, 1)] || a; g.pace = clampJ(Math.hypot(b[1] - a[1], b[2] - a[2]) / Math.max(0.05, (b[0] - a[0]) / 1000) / 6.3, 0.6, 1.1); }
      const stand = g.crack != null && t >= g.crack ? clampJ((t - g.crack) / 90, 0, 1) : melts, body = fx.take('yoBody'), run = Math.min(t, g.crack ?? g.gone) - g.open;
      yoPose(body, run * g.pace / YORU.stride * 14 + seed % 14, stand);
      const s = 0.0096 * k; fdPutOn(body, axes(mul3(d, s), mul3(yoBeside(d), s), [0, 0, s], feet), { ink: look.ink, edge: look.edge, hot: look.hot, crack: cracking * cracking * 0.4 + cracking * 0.6, form: melts > 0 ? 1 - melts : easeOut3(ms / YORU.forms), clock: c });
      // Its burning eyes; a dark ground so it stands out from the players' plain cylinders.
      const head = add3(feet, add3(mul3(d, 0.17 * k), [0, 0, 1.82 * k])); if (ms > 350 && !melts) pxGlow('pxSoft', pxFacing(head, 0.42 * k, 0.26 * k, 0, 0.05), look.glint, 0.75 + 0.2 * Math.sin(c * 17));
      fdShadow(feet, 0.62 * k, look.dark, 0.55 * Math.min(1, ms / 300));
    }
    // Forming: spikes and drops out of the floor and off its body.
    if (ms < 1100) { yoDrops(add3(feet, [0, 0, 0.3]), ms, seed, { n: 9, r: 0.4, size: [0.35, 0.6], life: 650, up: [1, 3.4], fall: 4 }, look); yoDrops(add3(feet, [0, 0, 1.2]), ms, seed + 5, { n: 7, r: 0.3, size: [0.3, 0.5], life: 600, up: [0.4, 1.4], fall: 3, delay: 180 }, look); const l = lifeOf(ms, 0, 450); if (l >= 0) yoInk('yoClump', FLAT, [0.022 * k, 0.022 * k, 0.09 * k * omKeys([[0, 0.2], [0.29, 1], [1, 0]], l)], feet, look); }
    // Running: wet steps left behind, drops off its shoulders.
    const until = Math.min(t, g.crack ?? g.gone), every = YORU.stride / 2 / (g.pace || 1), last = Math.floor((until - g.open) / every);
    for (let i = Math.max(1, last - 4); i <= last; i++) {
      const born = g.open + i * every, l = lifeOf(t, born, 1000); if (l < 0) continue;
      const q = boltAt(g, born), side = yoBeside(normJ([q.d[0], q.d[1], 0])), p = add3(q.p, add3(mul3(side, i % 2 ? 0.12 : -0.12), [0, 0, -YORU.mid])), a = l < 0.1 ? l * 10 : 1 - (l - 0.1) / 0.9;
      kjPut('yoPuddle', pxFlat(p, 0.8 * fx.grown(0.8, 9, p, 2.4), i * 2.4, 0.05), { tint: look.main, dark: look.dark, alpha: 0.85 * a, clock: i, gone: 0.35 * l });
      if (l < 0.5) yoInk('yoClump', turnAbout(FLAT, i * 1.7), [0.012 * k, 0.012 * k, 0.035 * k * omKeys([[0, 0.2], [0.2, 1], [0.5, 0]], l)], p, look);
    }
    if (left < 0 && !cracking) { const n = Math.floor(ms / 160); for (let i = 0; i < 4; i++) { const born = g.open + (n - i) * 160, q = born >= g.open + 300 && boltAt(g, born); if (q) yoDrops(add3(q.p, [0, 0, 0.35]), t - born, seed + (n - i) * 3, { n: 1, r: 0.35, size: [0.22, 0.42], life: 560, fall: 5 }, look); } }
    // Shot: it turns, its body opens into bright fins and plates, a thin wedge says who will be blind.
    const chest = add3(feet, [0, 0, 1.35 * k]);
    if (cracking && left < 0) {
      const m = t - g.crack, beside = yoBeside(d);
      for (let i = 0; i < 6; i++) { const l = lifeOf(m, i * 95, 620); if (l < 0) continue; const s = lerp(0.0034, 0.0052, rnd(seed, i + 60)) * k * (0.6 + 0.5 * l), a = rnd(seed, i + 70) * 6.283; yoInk('yoFins', turnAbout([beside, [0, 0, 1], d], a), s, add3(chest, mul3(d, 0.05 - 0.08 * i)), look, 0.12 + 0.45 * l); }
      for (const [i, [key, h, o, s]] of [['yoPlate', 1.3, 0.12, 1], ['yoPlateL', 0.85, 0.16, 1.1], ['yoPlateL', 0.45, -0.17, 1], ['yoPlateL', 1.25, 0.36, 0.9], ['yoPlateL', 1.2, -0.36, 0.9]].entries()) { const l = clampJ((m - i * 25) / 180, 0, 1); if (l > 0) yoInk(key, turnAbout([d, beside, [0, 0, 1]], i * 0.4), 0.0072 * s * k * omKeys([[0, 0.6], [0.6, 1.1], [1, 1]], l), add3(feet, add3(mul3(beside, o * k), [0, 0, h * k])), look, 0.05 + 0.3 * cracking * cracking); }
      yoSlivers(chest, m, seed, 26, 2.1 * k, [0.1, 0.3], 620, [look.main, look.dark]); pxGlow('pxSoft', pxFacing(chest, 2.6 * k, 2.6 * k, 0, -0.3), look.glow, 0.12 + 0.3 * cracking);
      const b = lifeOf(m, 0, 110); if (b >= 0) pxGlow('yoStar', pxFacing(chest, 7 * b + 1, 7 * b + 1, seed, 0.5), look.glint, 1 - b);
      kjPut('yoWedge', axes(mul3(d, 9), mul3(beside, 9), [0, 0, 1], add3(feet, [0, 0, 0.07])), { tint: look.main, alpha: 0.2 + 0.3 * cracking });
    }
    if (g.end === 'flash' && left >= 0) { yoFlash(add3(chest, [0, 0, 0.15]), left, seed, look.foe ? [16, 0.5, 0.3] : [0.5, 3, 16], look.foe ? [12, 0.12, 0.3] : [0.05, 0.6, 12], [look.pale, look.main]); yoSlivers(chest, left, seed + 9, 22, 4, [0.25, 0.55], 800, [look.dark, look.dark], 'yoShard', 5, 80); }
    // Time out: spirals, black splashes, the puddle it leaves for four seconds.
    if (g.end === 'timeout' && left >= 0) {
      yoSpirals(feet, left, look); yoDrops(add3(feet, [0, 0, 1.4 * k]), left, seed + 1, { n: 11, r: 0.25, size: [0.5, 0.75], life: 900, fall: 7, over: 300 }, look); yoDrops(add3(feet, [0, 0, 0.75 * k]), left, seed + 2, { n: 8, r: 0.35, size: [0.5, 0.75], life: 800, fall: 5, over: 300, delay: 150 }, look);
      yoDrops(feet, left, seed + 3, { n: 14, r: 0.5, size: [0.35, 0.7], life: 700, up: [2, 4], fall: 7, over: 1700, delay: 100, key: 'yoCrown' }, look);
      const l = lifeOf(left, 100, 4000); if (l >= 0) puddle(feet, YORU.puddle * omKeys([[0, 0.8], [0.5, 1.02], [1, 0.8]], l), Math.min(1, l * 30, (1 - l) * 5), l > 0.8 ? (l - 0.8) * 2 : 0.12 * (1 - Math.min(1, l * 12)));
    }
  }
  /** What is on the right of a heading, as the game's models have it. */
  const yoBeside = d => [d[1], -d[0], 0];
  /** A mesh already taken, placed, its values set. */
  function fdPutOn(mesh, placed, values) { fx.place(mesh, placed); for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) mesh.userData[k].set(...v); else mesh.userData[k] = v; } }

  // Blindside.
  /** The ball of black liquid, whirling as it forms, its trail; one bounce, then it floats up for 0.6 s with rays breaking out of it, and flashes. */
  function drawBlindside3d(g) {
    const t = now.t, look = YO_SIDE[g.side], seed = seedOf(`yoru:${g.effect}`), ms = t - g.launch, b = g.bounce == null ? -1 : t - g.bounce;
    drawBlinded(g.blinded, t);
    if (ms < 0) return;
    const end = g.blow ?? g.close, wind = b >= 0 && g.blow != null ? clampJ(b / (g.blow - g.bounce), 0, 1) : 0;
    if (t < end) {
      const at = boltAt(g, Math.max(t, g.track[0][0])).p, n = fx.grown(0.28, 15, at, 4) * omKeys([[0, 0.3], [200, 1.5], [375, 1]], ms);
      pxGlow('pxSoft', pxFacing(at, 0.75 * n, 0.75 * n, 0, -0.15 * n), look.dark.map(v => v * 0.6), 1.4);
      yoInk('yoBall', turnAbout(unrealAxes([ms * 0.3, ms * 0.2, 0]), ms / 200), 0.15 * n, at, look, 0.1 + 0.55 * wind * wind, 1 + wind);
      for (const [i, key] of ['yoRibbonA', 'yoRibbonB'].entries()) { const a = b < 0 ? 1 - clampJ((ms - 350) / 250, 0, 1) : 0; if (a > 0) fdPut(key, turnAbout(FLAT, (i ? -1 : 1) * ms / 80), 0.14 * n, at, { tint: look.main, dark: look.dark, alpha: a, at: 1.1 }); }
      yoTrail(g.track, t, b >= 0 ? g.bounce : g.launch, end, 400, b >= 0 ? 0.11 : 0.06, look, b >= 0 ? 1 : 0.6);
      const m = Math.floor(ms / 70); for (let i = 0; i < 6; i++) { const born = g.launch + (m - i) * 70; if (born >= g.launch) yoDrops(boltAt(g, Math.max(born, g.track[0][0])).p, t - born, seed + m - i, { n: 1, r: 0.08, size: [0.16, 0.34], life: 520, fall: 2, out: 0.3 }, look); }
      if (b >= 0) {
        // Rays of light out of it, the dots that run from the team's colour to violet.
        const hot = lerp3(look.glow, look.foe ? [9, 0.3, 7] : [1.4, 3.4, 12], wind);
        for (let i = 0; i < 5; i++) { const d = kyDir(seed, i + 3, -0.4); kyStrip('yoRay', at, d, (1.1 + 1.5 * wind) * n, 0.34 * n, hot, 0.4 * Math.min(1, b / 80), true); }
        const pulse = (b % 100) / 100; pxGlow('pxSoft', pxFacing(at, lerp(0.7, 1.6, wind) * n, lerp(0.7, 1.6, wind) * n, 0, 0.2), hot, 0.3 + 0.3 * wind); pxGlow('yoStar', pxFacing(at, (0.8 + 1.6 * wind + 0.4 * pulse) * n, (0.8 + 1.6 * wind + 0.4 * pulse) * n, seed + b / 300, 0.3), hot, 0.25 + 0.45 * wind);
      }
    }
    if (b >= 0 && b < 1000) {
      const p = g.hit, l = b / 1000; yoCrackAt(p, 1.97 * fx.grown(1.9, 22, p, 2) * omKeys([[0, 0.5], [0.12, 0.95], [0.47, 1.03], [0.87, 0.6], [1, 0.3]], l), g.away, look.dark, Math.min(1, (1 - l) * 4));
      const f = lifeOf(b, 0, 350); if (f >= 0) pxGlow('pxSoft', pxFacing(add3(p, mul3(g.away, 0.2)), 3.4 * f + 0.6, 3.4 * f + 0.6, 0, 0.2), look.glow, 1 - f);
      yoDrops(add3(p, mul3(g.away, 0.1)), b, seed + 40, { n: 7, r: 0.3, size: [0.35, 0.7], life: 620, up: [0.8, 3], fall: 6, key: 'yoCrown', out: 1.4 }, look); yoSlivers(p, b, seed + 50, 10, 1.8, [0.08, 0.2], 450, [look.pale, look.main]);
    }
    if (g.blow != null && t >= g.blow) yoFlash(g.at, t - g.blow, seed, [5, 4.4, 16], [0.7, 0.35, 5], [[0.86, 0.8, 1], [0.3, 0.26, 0.8]]);
  }
  /** The ribbon behind something of his over its last `ms`. */
  function yoTrail(path, t, start, stop, ms, half, look, alpha = 1) {
    const tip = Math.min(t, stop), from = Math.max(start, t - ms); if (path.length < 2 || tip < from + 8) return;
    const points = [], halves = []; let length = 0;
    for (let i = 0; i <= 24; i++) { const p = pathAt(path, lerp(tip, from, i / 24)); if (i) length += Math.hypot(...sub3(p, points[i - 1])); points.push(p); halves.push(half * lerp(1, 0.2, i / 24) * fx.grown(half, 4, p, 5)); }
    fx.ribbon('yoRibbon', points, halves, { tint: look.main, dark: look.dark, alpha: alpha * clampJ(1 - (t - tip) / ms, 0, 1), clock: t / 1000, length });
  }

  // Gatecrash.
  /** The tether: a black orb over a peak of liquid that runs along the floor, the ring of where enemies see it; then his jump to it, a fake one that
   *  leaves a crack for half a minute, or the orb popping. */
  function drawGatecrash3d(g) {
    const t = now.t, look = YO_SIDE[g.side], seed = seedOf(`yoru:${g.effect}`), ms = t - g.open, c = t / 1000; if (ms < 0) return;
    const place = boltAt(g, Math.min(t, g.close))?.p ?? g.at, floor = [place[0], place[1], place[2] - YORU.mid], ends = g.end === 'jump' ? g.jump : g.close, orb = add3(floor, [0, 0, YORU.orb]);
    if (t < ends) {
      const in0 = clampJ(ms / 250, 0, 1), up = clampJ((ms - 100) / 200, 0, 1), k = fx.grown(0.4, 17, floor, 3.4), at = add3(floor, [0, 0, YORU.orb * Math.sqrt(k) * up]), n = k * (0.3 + 0.7 * up);
      fdShadow(floor, 0.75 * k, look.dark, 0.6 * in0); yoCrackAt(floor, 1.58 * k ** 0.7, [0, 0, 1], look.dark, 0.95 * in0);
      stage.mark({ at: floor, r: YORU.sight, tint: look.main, alpha: 0.5 * in0 * clampJ((ms - 200) / 500, 0, 1), width: 0.07, high: 3 });
      yoInk('yoPeak', turnAbout(FLAT, c * 0.4), [0.0085 * k, 0.0085 * k, 0.013 * k * in0 * (1 + 0.06 * Math.sin(c * 5))], add3(floor, [0, 0, -0.08]), look, 0, 0.5);
      const p = (c / 0.75 + seed) % 1; yoInk('yoSpikes', turnAbout(FLAT, Math.floor(c / 0.75 + seed) * 1.9), [0.02 * k, 0.02 * k, 0.03 * k * Math.sin(Math.PI * p) * in0], floor, look, 0, 0.5);
      if (up > 0) {
        yoInk('yoBall', turnAbout(FLAT, c * 2), 0.17 * n, at, look, 0.04, 1.5); pxGlow('pxSoft', pxFacing(at, 0.95 * n, 0.95 * n, 0, -0.2 * n), look.glow, 0.3); pxGlow('pxSoft', pxFacing(at, 0.16 * n, 0.16 * n, 0, 0.2 * n), look.glint, 0.9);
        for (let i = 0; i < 2; i++) yoInk('yoStarOrb', turnAbout(unrealAxes([20 + i * 50, i * 77, 30 * i]), (i ? -1 : 1) * c * 2.4), 0.0021 * n * (1 + 0.15 * Math.sin(c * 7 + i * 2)), at, look, 0, 0.5);
        fdPut('yoFunnel', [[1, 0, 0], [0, 1, 0], [0, 0, -1]], [0.032 * k, 0.032 * k, 0.032 * Math.sqrt(k) * 0.7], at, { tint: look.glow, alpha: 0.2 * up, clock: c });
      }
      if (t < g.rests + 400 && ms > 230) yoTrail(g.trail ??= g.track.map(([q, x, y, z]) => [q, x, y, z - YORU.mid + 0.67]), t, g.open + 220, Math.min(ends, g.rests), 400, 0.13, look, 0.95);
      if (ms < 900) { yoSpirals(floor, ms, look, 0.8, 600); yoDrops(floor, ms, seed, { n: 5, r: 0.2, size: [0.4, 0.9], life: 600, up: [2, 5], fall: 5 }, look); }
    }
    const spot = floor;
    if (g.end === 'jump') { drawYoruLeaves(g, t, look, seed); const a = t - g.jump; if (a >= 0) drawYoruComes([g.to[0], g.to[1], g.to[2] - YORU.mid], a, look, seed); }
    if (g.end === 'fake') {
      const a = t - g.fake, d = yoToEye(spot), up = add3(spot, [0, 0, 1]); if (a < 0) return;
      const p = lifeOf(a, 100, 400); if (p >= 0) kjPut('yoPortal', yoAcross(up, omKeys([[0, 0.7], [0.3, 1], [1, 1]], p), d, omKeys([[0, 0.7], [0.3, 1], [0.85, 1], [1, 0.03]], p)), { tint: look.main, dark: look.dark, alpha: Math.min(1, p * 6), clock: c });
      yoSpirals(spot, a - 400, look); yoSlivers(up, a, seed, 20, 2.4, [0.12, 0.36], 560, [look.pale, look.main], 'yoScrap', 2, 400); yoDrops(spot, a, seed + 4, { n: 5, r: 0.3, size: [0.4, 0.9], life: 600, up: [2, 5], fall: 6, delay: 400 }, look);
      const f = lifeOf(a, 450, 350); if (f >= 0) pxGlow('pxSoft', pxFacing(add3(spot, [0, 0, 0.2]), 4 * f + 0.6, 4 * f + 0.6, 0, 0.3), look.glow, 1 - f);
      const w = a - 400; if (w >= 0 && w < YORU.crackFor) { const lit = clampJ(1 - w / 700, 0, 1), out = w > 27400 ? (w - 27400) / 2600 : 0; kjPut('yoWeb', pxFlat(spot, 3.41 * (1 + 0.21 * out), seed, 0.05), { tint: lerp3(look.dark, look.main, 0.12 + 0.88 * lit), alpha: 0.95 * (1 - out), front: easeOut3(w / 240) }); if (lit > 0) pxGlow('pxSoft', pxFlat(spot, 3.4, 0, 0.09), look.glow, 0.5 * lit); }
    }
    if (g.end === 'timeout' || g.end === 'death') {
      const a = t - g.close, s = lifeOf(a, 0, 500), n = fx.grown(0.4, 17, orb, 3.4); if (a < 0 || a > 2000) return;
      if (s >= 0) yoInk('yoBall', FLAT, 0.17 * n * omKeys([[0, 1], [0.4, 2.2], [0.6, 1.4], [1, 0]], s), orb, look, s * 0.6, 2);
      const f = lifeOf(a, 0, 350); if (f >= 0) pxGlow('pxSoft', pxFacing(orb, 3.7 * f * n ** 0.5 + 0.4, 3.7 * f * n ** 0.5 + 0.4, 0, 0.2), look.glow, 1 - f);
      const q = lifeOf(a, 100, 500); if (q >= 0) fdBacking(orb, 0.9 * q * n ** 0.5 + 0.1, look.dark, 0.7 * (1 - q)); yoDrops(orb, a, seed + 6, { n: 9, r: 0.15, size: [0.35, 0.7], life: 650, up: [0, 2], fall: 6, out: 1.6 }, look); yoSlivers(orb, a, seed + 7, 12, 2, [0.1, 0.26], 500, [look.pale, look.main]);
    }
  }
  /** From a place on the floor, level, towards the eye. */
  const yoToEye = p => { const e = sub3(fx.eyeAt(), p); return Math.hypot(e[0], e[1]) < 0.01 ? [1, 0, 0] : normJ([e[0], e[1], 0]); };
  /** Where he jumps from: the sheet torn open before him, shards sucked in, the black sweep over him (yoruPawn), then nothing. */
  function drawYoruLeaves(g, t, look, seed) {
    const a = t - g.start; if (a < 0 || a > 1200) return;
    const mid = pathAt(g.path, Math.min(t, g.jump - 1)), feet = [mid[0], mid[1], mid[2] - YORU.mid]; if (!g.faces) { const w = normJ([g.to[0] - g.leaves[0], g.to[1] - g.leaves[1], 0]); g.faces = w; }
    const d = g.faces, up = add3(feet, [0, 0, 1]), p = lifeOf(a, 40, g.jump - g.start - 40);
    if (p >= 0) { const near = p > 0.55 ? 0.5 * (1 - (p - 0.55) / 0.45) : 0.5; kjPut('yoPortal', yoAcross(add3(up, mul3(d, near + 0.35)), 1.25 * omKeys([[0, 0.5], [0.3, 1], [1, 1]], p), d, 1.25 * omKeys([[0, 0.2], [0.25, 1], [0.8, 1], [1, 0.05]], p)), { tint: look.main, dark: look.dark, alpha: Math.min(1, p * 6), clock: t / 1000 }); }
    for (let i = 0; i < 16; i++) { const l = lifeOf(a, i * 26, 330); if (l < 0) continue; const own = rnd(seed, i) * 6.283, s = yoBeside(d), q = add3(up, add3(mul3(add3(mul3(s, Math.cos(own)), [0, 0, Math.sin(own)]), 1.1 * (1 - l * 0.6)), mul3(d, 0.6 - l * 0.9))), w = 0.26 * fx.grown(0.26, 7, q, 3) * (1 - l * 0.5); pxGlow('yoScrap', pxFacing(q, w, w, own + l * 3, 0.06), i % 3 ? look.main : look.pale, 1, {}, [2, 2, i % 4]); }
    yoDrops(add3(feet, [0, 0, 0.5]), a, seed + 11, { n: 6, r: 0.35, size: [0.7, 1.1], life: 600, up: [0.5, 2], fall: 7, delay: 150 }, look);
    const f = lifeOf(a, 0, 260), e = lifeOf(a, g.jump - g.start, 350); if (f >= 0) pxGlow('pxSoft', pxFlat(feet, 2.4, 0, 0.08), look.glow, 1 - f); if (e >= 0) { pxGlow('pxSoft', pxFacing(up, 3 * e + 0.8, 3 * e + 0.8, 0, 0.2), look.glow, 1 - e); yoSlivers(up, a - (g.jump - g.start), seed + 12, 12, 1.8, [0.1, 0.3], 450, [look.pale, look.dark]); }
  }
  /** Where he arrives: the hole in the floor, the cone of light, three spirals, splashes. */
  function drawYoruComes(floor, a, look, seed) {
    if (a > 1300) return;
    const l = lifeOf(a, 0, 1000);
    if (l >= 0) {
      kjPut('yoHole', pxFlat(floor, 1.55 * fx.grown(1.4, 20, floor, 2) * omKeys([[0, 0.6], [0.2, 1.05], [1, 0.9]], l), seed, 0.06), { tint: look.main, alpha: Math.min(1, l / 0.12, (1 - l) / 0.27) });
      const s = 0.05 * fx.grown(1, 20, floor, 2); fdPut('yoCone', FLAT, [s, s, 0.055 * fx.grown(1.5, 26, floor, 2)], floor, { tint: lerp3(look.glint, look.glow, clampJ(l * 4, 0, 1)), alpha: 1.1 * Math.sin(Math.PI * Math.min(1, l + 0.18)), clock: a / 1000 });
      pxGlow('pxSoft', pxFacing(add3(floor, [0, 0, 1.2]), lerp(1.4, 0.3, l), lerp(2, 4, l), 0, 0.3), look.glow, 1 - l);
    }
    yoSpirals(floor, a, look); yoDrops(floor, a, seed + 13, { n: 8, r: 0.35, size: [0.4, 1], life: 650, up: [2, 5], fall: 6 }, look);
    const f = lifeOf(a, 0, 350); if (f >= 0) pxGlow('pxSoft', pxFlat(floor, 4 * f + 0.8, 0, 0.1), look.glow, 1.2 * (1 - f));
  }

  // Dimensional Drift.
  /** Yoru while he drifts (ultimate_X_materialOverlay): the body cut into holes by a moving noise, hot blue veins, the rim in the team's colour. */
  function yoruGhostMaterial(veins, noise) {
    const m = fx.overlay();
    const edge = userData('edge', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), cut = userData('cut', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), n = texture(noise, st.mul(3).add(vec2(clock.mul(0.15), clock.mul(-0.21)))).r, v = texture(veins, st.mul(3).add(n.mul(0.12)).add(vec2(0, clock.mul(0.15)))).r, rim = pow(facingK().oneMinus(), 1.6), vein = smoothstep(0.45, 0.85, v);
      Discard(n.add(rim.mul(0.55)).add(vein.mul(0.4)).lessThan(cut));
      return vec4(fx.untoneHeld(mix(mix(vec3(0.012, 0.02, 0.16), edge, smoothstep(0.25, 0.75, rim)), core, vein.mul(0.9))), alpha);
    })();
    return m;
  }
  /** The wedge a cracking decoy will blind: 30° either side of where it faces, two firm edges. */
  function yoruWedgeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), a = abs(p.y).div(max(p.x, 0.0001)).div(0.5774);
      Discard(p.x.lessThan(0.03).or(a.greaterThan(1)).or(d.greaterThan(1)));
      const edge = smoothstep(0.93, 0.965, a);
      return vec4(fx.untoneHeld(mix(tint, vec3(1), edge.mul(0.35))), edge.mul(0.75).add(0.28).mul(smoothstep(0.55, 1, d).oneMinus()).mul(alpha));
    })();
    return m;
  }
  const YO_VEIN = [0.42, 0.7, 1];
  /** The mask out of a spark, his body turning to liquid for 0.95 s, then hidden from the enemy: a see-through body and the ring only his team has;
   *  a flash at his right hand as he comes back. */
  function drawDrift3d(g) {
    const t = now.t, look = YO_SIDE[g.side], seed = seedOf(`yoru:${g.effect}`), ms = t - g.cast, c = t / 1000, over = t - g.to; if (!g.track.length || t < g.equip || over > 900) return;
    const here = boltAt(g, t); if (!here) return;
    const { k } = pxPawn(here.p), feet = [here.p[0], here.p[1], here.p[2] - YORU.mid], face = normJ([here.d[0], here.d[1], 0]), beside = yoBeside(face), chest = add3(feet, add3(mul3(face, 0.5 * k), [0, 0, 1.3 * k]));
    const spark = (at, m, life) => {
      const l = lifeOf(m, 0, life); if (l < 0) return;
      pxGlow('pxSoft', pxFacing(at, omKeys([[0, 0.3], [0.17, 0.5], [1, 3]], l) * k, omKeys([[0, 0.3], [0.17, 2.2], [1, 0.4]], l) * k, 0, 0.4), look.glint, 0.8 * (1 - l * l)); for (let i = 0; i < 7; i++) { const d = kyDir(seed, i + 9); kyStrip('yoRay', at, d, 1.1 * k * (0.4 + 0.6 * l), 0.16 * k, look.glow, 0.45 * (1 - l), true); }
      yoSlivers(at, m, seed + 3, 9, 1.3 * k, [0.08, 0.2], 480, [look.pale, look.main], 'yoScrap', 1);
    };
    if (g.equip < g.cast) { spark(chest, t - g.equip - 300, 380); yoDrops(chest, t - g.equip, seed, { n: 2, r: 0.05, size: [0.4, 0.5], life: 600, delay: 300, fall: 1, key: 'yoWebs' }, look); }
    if (over >= 0) { spark(add3(feet, add3(mul3(beside, 0.42 * k), [0, 0, 1.15 * k])), over - 200, 430); yoDrops(add3(feet, [0, 0, 1.1]), over, seed + 2, { n: 6, r: 0.35, size: [0.35, 0.6], life: 560, up: [0, 1.5], fall: 5 }, look); return; }
    if (ms < 0) return;
    // His own run, by how far he has come; standing when he stands.
    if (!g.gone) { let s = 0; g.gone = g.track.map((r, i) => { if (i) s += Math.hypot(r[1] - g.track[i - 1][1], r[2] - g.track[i - 1][2]); return [r[0], s, 0, 0]; }); }
    const far = pathAt(g.gone, t)[0], pace = (pathAt(g.gone, t + 60)[0] - pathAt(g.gone, t - 60)[0]) / 0.12, a = boltAt(g, Math.max(g.track[0][0], t - 50)).p, b = boltAt(g, t + 50).p, way = pace > 1.2 ? normJ([b[0] - a[0], b[1] - a[1], 0]) : face;
    const f = far / 2.84 * 14, stand = clampJ(1.4 - pace / 2, 0, 1), s = 0.0096 * k, placed = axes(mul3(way, s), mul3(yoBeside(way), s), [0, 0, s], feet), hid = clampJ((ms - (g.hidden - g.cast) + 150) / 200, 0, 1);
    if (hid < 1) { const body = fx.take('yoBody'); yoPose(body, f, stand); fdPutOn(body, placed, { ink: [0.012, 0.02, 0.12], edge: mul3(look.edge, 1 + ms / 300), hot: [0.12, 0.42, 3], crack: omKeys([[0, 0.05], [550, 0.9], [950, 1]], ms), form: 1, clock: c }); }
    else { const body = fx.take('yoGhost'); yoPose(body, f, stand); fdPutOn(body, placed, { edge: look.main, core: YO_VEIN, alpha: 0.86, clock: c, cut: 0.62 }); }
    fdShadow(feet, 0.6 * k, look.dark, 0.5);
    if (hid > 0) stage.mark({ at: feet, r: 7.26, tint: look.main, alpha: 0.5 * clampJ((t - g.hidden) / 500, 0, 1), width: 0.08, high: 3 });
    if (ms < 1100) { yoDrops(add3(feet, [0, 0, 1]), ms, seed + 1, { n: 12, r: 0.4, size: [0.3, 0.6], life: 620, up: [0.5, 2.4], fall: 5, over: 700 }, look); const l = lifeOf(ms, 800, 300); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(feet, [0, 0, 1.1]), 3 * l + 1, 3 * l + 1, 0, 0.3), look.glow, 0.8 * (1 - l)); }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, his when they are not in the pack: the soft light and the flare.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  const yoM = Object.fromEntries(PARTS.map(n => [n, models[`yoru-${n}`]])), yoMan = models['yoru-decoy'];
  // His run, as the pack keeps it: its bytes are places and normals, not the f32 a pose's are.
  const yoFrames = yoRun(yoMan.poses.frames.buffer, yoMan.geometry.attributes.position.count);
  // Yoru: the decoy's posed body, his small black shapes, the spirals, the floor's cracks and holes, the torn sheet.
  const yoOwn = () => { const g = fx.keep(new THREE.BufferGeometry()), n = yoMan.geometry.attributes.position.array.length; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', yoMan.geometry.attributes.uv); g.setIndex(yoMan.geometry.index); return g; };
  { const [look, depth] = [false, true].map(d => yoruBodyMaterial(tex.yoFacets, tex.yoVeins, d)); fx.pool('yoBody', () => { const g = yoOwn(), m = twinned(new THREE.Mesh(g, look), new THREE.Mesh(g, depth)); Object.assign(m.userData, { ink: v3(), edge: v3(), hot: v3(), crack: 0, form: 1, clock: 0, pose: '' }); m.userData.twin.userData = m.userData; return m; }); }
  { const look = yoruGhostMaterial(tex.yoVeins, tex.yoNoise); fx.pool('yoGhost', () => { const m = new THREE.Mesh(yoOwn(), look); Object.assign(m.userData, { edge: v3(), core: v3(), alpha: 1, clock: 0, cut: 0, pose: '' }); return m; }); }
  { const [look, depth] = [false, true].map(yoruInkMaterial), solid = { yoClump: yoM.clump, yoFins: yoM.fins, yoPlate: yoM.plate, yoPlateL: yoM.platel, yoPeak: yoM.peak, yoSpikes: yoM.spikes, yoStarOrb: yoM.starorb, yoBall: { geometry: fx.keep(new THREE.SphereGeometry(1, 24, 16)) } };
    for (const [key, of] of Object.entries(solid)) fx.pool(key, () => { const m = twinned(new THREE.Mesh(of.geometry, look), new THREE.Mesh(of.geometry, depth)); Object.assign(m.userData, { ink: v3(), edge: v3(), hot: v3(), lit: 0 }); return m; }); }
  const yoBand = () => ({ tint: v3(), dark: v3(), alpha: 1, at: 1 }), yoCard = () => ({ tint: v3(), alpha: 1, cell: v4() });
  for (const [key, of] of [['yoSwirl', yoM.swirl], ['yoSwirlB', yoM.swirlb], ['yoRibbonA', yoM.ribbona], ['yoRibbonB', yoM.ribbonb]]) pool(key, of.geometry, yoruSwirlMaterial(tex.yoTrail), yoBand);
  pool('yoCrack', fx.square, yoruDarkMaterial(tex.yoShatter), () => ({ tint: v3(), alpha: 1 })); pool('yoHole', fx.square, yoruDarkMaterial(tex.yoHoleTex, tex.yoHoleMask), () => ({ tint: v3(), alpha: 1 }));
  pool('yoWeb', fx.square, yoruWebMaterial(tex.tar90), () => ({ tint: v3(), alpha: 1, front: 1 })); pool('yoWedge', fx.square, yoruWedgeMaterial(), () => ({ tint: v3(), alpha: 1 }));
  pool('yoPuddle', fx.square, yoruPuddleMaterial(tex.yoPan, tex.yoNoise), () => ({ tint: v3(), dark: v3(), alpha: 1, clock: 0, gone: 0 }));
  pool('yoPortal', fx.square, yoruPortalMaterial(tex.yoGlass, tex.yoTorn), () => ({ tint: v3(), dark: v3(), alpha: 1, clock: 0 }));
  for (const [key, of] of [['yoFunnel', yoM.funnel], ['yoCone', yoM.cone]]) pool(key, of.geometry, yoruFunnelMaterial(tex.yoNoise), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  { const look = yoruRibbonMaterial(tex.yoTrail); fx.pool('yoRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { tint: v3(), dark: v3(), alpha: 1, clock: 0, length: 1 }); return m; }); }
  for (const [key, map, channel] of [['yoBlob', tex.yoLiquid], ['yoWebs', tex.yoLiquidB], ['yoCrown', tex.yoLiquidC], ['yoScrap', tex.yoDebris], ['yoShard', tex.yoCrystal, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), yoCard);
  for (const [key, map] of [['yoStar', tex.pxStar], ['yoRay', tex.cyShaft]]) pool(key, fx.square, phoenixLightMaterial(map), () => ({ ...yoCard(), foot: -1e4 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'fakeout') drawFakeout3d(shape);
      else if (shape.kind === 'blindside') drawBlindside3d(shape);
      else if (shape.kind === 'gatecrash') drawGatecrash3d(shape);
      else if (shape.kind === 'drift') drawDrift3d(shape);
    },
  };
}
