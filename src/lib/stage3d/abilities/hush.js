// Hush in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Flow, Displacement, Flashbulb and Suspension
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes hushShapes.ts makes out of the replay file. The game's own
// models and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the
// app's effects kit (by C:\Claude-tools\map-3d\checks\gen_hush_app.py), then the app's glue. A change to the page's Hush goes here
// too. From the game files (13.11):
// Flow: her ring of beads, 0.7 s, then she is thrown at it, a ribbon behind her until she lands.
// Displacement: a ball she turns once; its sphere of 5.75 m drags everyone inside to the middle, 0.8 s after it opens.
// Flashbulb: a grenade she turns once, or holds; half a second of wind-up where it stops, a flash that blinds for 1.5 s.
// Suspension: the ball she steers bursts into a dome of 7 m; who is caught hangs 2.25 m up for four seconds.
// The bundle has no guns for her ultimate to lift: with nobody caught it is drawn as a miss. The random spreads are seeded by the effect,
// so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, mix, clamp, smoothstep, step, max, min, abs, pow, sin, sqrt, sign, atan, fract, floor, select, dot, cross, normalize, dFdx, dFdy,
  positionLocal, positionWorld, normalWorld, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import { DEG, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, frameAlong, lerp, clampJ, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Hush needs, and the textures by role (Omen's soft disc, Phoenix's flare and star, Deadlock's strip too). */
export const HUSH_MODELS = ['hush-beads', 'hush-burst', 'hush-burstb', 'hush-nade', 'hush-liquid', 'hush-rock', 'hush-rockb', 'deadlock-loop'];
export const HUSH_ROLES = [
  'huBeads', 'huBrain', 'huSpikes', 'huLines', 'huCloud', 'huStrokes', 'huRings', 'huStar', 'huEther', 'huBroken', 'huCrack', 'huGlow',
  'huSpark', 'huStreak', 'huNadeDF', 'huNadeMRAE', 'huRockDF', 'huFlare', 'huStarburst', 'huFlash', 'huRay', 'huTwinkle', 'huBolts', 'huCracks',
  'omGlowTex', 'pxGodC', 'pxGodR', 'pxGodF', 'pxStar', 'dlStrip', 'kyTri',
];
export const HUSH_KINDS = ['flow', 'displacement', 'flashbulb', 'suspension'];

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

/** Hush's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape; `stage` for the marks on the map's surfaces. */
export function createHush(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };
  /** Only the half of a mesh towards the eye. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);

  // ── From the page: the kit she draws with, her materials and her draws ─────────────────────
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
  /** A pool's mesh wearing a shape of the ability's own. */
  function pxShape(key, geo, values, at = [0, 0, 0]) {
    const mesh = fx.place(fx.take(key), axes(...FLAT, at));
    if (mesh.geometry !== geo) { mesh.geometry = geo; if (mesh.userData.twin) mesh.userData.twin.geometry = geo; }
    Object.assign(mesh.userData, values);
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

  const HUSH = { flow: { wait: 704, burst: 550 }, pull: { r: 5.75, seen: 300, pull: 800, over: 1300 } };
  const HU_SIDE = {
    ally: { foe: 0, edge: [0.05, 0.03, 0.16], mid: [1, 0.16, 0.74], deep: [0.2, 0.14, 0.86], line: [0.86, 0.8, 1], lit: [3, 0.5, 2.5], head: [1, 0.3, 0.84], tail: [0.16, 0.3, 0.86], wave: [0.62, 0.42, 1], white: [2.4, 1.9, 2.4], star: [0.95, 0.84, 1], ether: [0.6, 0.72, 1] },
    enemy: { foe: 1, edge: [0.16, 0.01, 0.03], mid: [1, 0.09, 0.2], deep: [0.6, 0.02, 0.2], line: [1, 0.76, 0.8], lit: [4.4, 0.2, 0.36], head: [1, 0.2, 0.3], tail: [0.62, 0.03, 0.3], wave: [1, 0.24, 0.42], white: [3.4, 0.5, 0.6], star: [1, 0.72, 0.72], ether: [1, 0.3, 0.32] },
  };
  // What the enemy's version leaves in Hush's own colours: the magenta light, the violet smoke, the teal of the anchor.
  const HU_HOT = [7, 0.25, 3], HU_VIOLET = [0.55, 0.42, 1], HU_TEAL = [0.1, 1.5, 1.15];

  // The materials.
  /** Her six beads (AB_Paprika_S0_Beads): near black, faceted, the numeral on each lit in magenta with `glow`; `open` 0 the ball they fly as,
   *  1 the ring they stand in. */
  function hushBeadMaterial(mrae, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const glow = userData('glow', 'float'), open = userData('open', 'float'), edge = userData('edge', 'vec3');
    m.positionNode = mix(positionLocal, attribute('aRing', 'vec3'), open);
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const eye = normalize(cameraPosition.sub(positionWorld)), flat0 = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), n = flat0.mul(sign(dot(flat0, eye)));
      const sun = normalize(fx.sun), light = max(dot(n, sun), 0).mul(0.6).add(n.z.mul(0.15).add(0.35)), wet = pow(max(dot(n, normalize(sun.add(eye))), 0), 30).mul(0.7), mark = smoothstep(0.42, 0.7, texture(mrae, meshUV()).b);
      const c = vec3(0.13, 0.05, 0.27).mul(light).add(vec3(0.85, 0.8, 1).mul(wet));
      return vec4(fx.untone(min(c, vec3(0.95))).add(edge.mul(pow(abs(dot(n, eye)).oneMinus(), 2)).mul(2)).add(mix(vec3(0.5, 0.02, 0.3), vec3(8, 1.2, 6), glow).mul(mark)).add(vec3(0.5, 0.02, 0.32).mul(glow).mul(0.5)), 1);
    })();
    return m;
  }
  /** A brain wave laid round a circle (Paprika_DecalTexture; Paprika_E_Decal with its spikes outwards): `inner` where its band starts, `gone`
   *  eats it from its thin parts. */
  function hushWaveMaterial(map, around, spiky = false) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), inner = userData('inner', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), v = d.sub(inner).div(inner.oneMinus());
      Discard(d.greaterThanEqual(1).or(v.lessThan(0)));
      const k = texture(map, vec2(pxAround(p.y, p.x).mul(around).add(clock), spiky ? v.oneMinus().mul(0.9).add(0.02) : v.mul(0.9).add(0.05))).r, on = smoothstep(gone.add(0.1), gone.add(0.45), k);
      return vec4(fx.untoneHeld(mix(tint, hot, smoothstep(0.55, 1, k))), on.mul(alpha));
    })();
    return m;
  }
  /** The sphere (EnergyAOE): contour lines all over it (Paprika_SwirlLines, laid from three sides), blue in the middle, the team's colour at its
   *  strong edge; `gone` dissolves it. */
  function hushSphereMaterial(lines, noise) {
    const m = fx.overlay();
    const mid = userData('mid', 'vec3'), deep = userData('deep', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float'), scale = userData('scale', 'float'), body = userData('body', 'float');
    m.colorNode = Fn(() => {
      const n = normalize(positionLocal), w0 = pow(abs(n), vec3(5)), w = w0.div(w0.x.add(w0.y).add(w0.z)), q = n.mul(scale), drift = vec2(clock.mul(0.05), clock.mul(-0.035));
      const from3 = map => texture(map, q.yz.add(drift)).b.mul(w.x).add(texture(map, q.xz.add(drift).add(0.37)).b.mul(w.y)).add(texture(map, q.xy.add(drift).add(0.71)).b.mul(w.z));
      const cloud = from3(noise);
      Discard(cloud.lessThan(gone.mul(0.9)));
      const k = smoothstep(0.42, 0.62, from3(lines)), rim = pow(facingK().oneMinus(), 1.7), lip = smoothstep(gone.mul(0.9), gone.mul(0.9).add(0.12), cloud).oneMinus().mul(step(0.01, gone));
      return vec4(fx.untoneHeld(mix(mix(deep, mid, clamp(rim.mul(1.2).add(k.mul(0.45)), 0, 1)), line, clamp(k.mul(rim).mul(0.8).add(lip).add(pow(rim, 4).mul(0.5)), 0, 1))), clamp(rim.mul(0.85).add(k.mul(0.38)).add(lip.mul(0.6)).add(body), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The same lines on a disc: over the floor, or facing the eye. */
  function hushDiscMaterial(lines) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), scale = userData('scale', 'float'), front = userData('front', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length();
      Discard(d.greaterThanEqual(front));
      const k = smoothstep(0.4, 0.62, texture(lines, p.mul(scale).add(clock.mul(0.04))).b), rim = smoothstep(front.sub(0.3), front, d), lead = smoothstep(front.sub(0.025), front.sub(0.005), d);
      return vec4(fx.untoneHeld(mix(tint, hot, max(rim.mul(k), lead))), clamp(k.mul(rim.mul(0.55).add(0.3)).add(rim.mul(0.18)).add(lead), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Her ribbon: contour lines along it, the team's bright colour at its head going to the deep one, a dark edge so it reads on a pale floor. */
  function hushRibbonMaterial(lines) {
    const m = fx.overlay();
    const head = userData('head', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), wide = userData('wide', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), k = smoothstep(0.4, 0.62, texture(lines, vec2(st.x.mul(length).mul(0.42).sub(clock.mul(0.7)), st.y.mul(wide).mul(0.8))).b), core = smoothstep(0.1, 0.45, d).oneMinus();
      const c = mix(mix(head, tail, smoothstep(0.05, 0.8, st.x)), vec3(1), core.mul(st.x.oneMinus()).mul(0.55).add(k.mul(0.22)));
      return vec4(fx.untoneHeld(mix(c, tail.mul(0.42), smoothstep(0.72, 0.9, d))), smoothstep(0.92, 1, d).oneMinus().mul(clamp(k.mul(0.5).add(core.mul(0.6)).add(0.3), 0, 1)).mul(smoothstep(0.55, 1, st.x).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The burst's smoke (EQ_Bomb_radial_Burst with Smoke_wraparound's strokes), torn as `gone` rises. */
  function hushSmokeMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), far = userData('far', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(map, vec2(st.x.mul(2), st.y.mul(0.8).add(clock))).a;
      Discard(k.lessThan(gone.add(0.05)));
      return vec4(fx.untoneHeld(mix(tint, far, st.y)), smoothstep(gone.add(0.05), gone.add(0.3), k).mul(alpha));
    })();
    return m;
  }

  /** The liquid in the flash grenade: pink, clouded, unlit. */
  function hushLiquidMaterial(cloud) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const clock = userData('clock', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => vec4(fx.untoneHeld(mix(tint, vec3(1, 0.92, 1), texture(cloud, meshUV().mul(1.5).add(clock.mul(0.1))).r.mul(0.8))), 1))();
    return m;
  }
  /** The burst's stones (Rocks_1_M0_MediumChunk), lit by the sun, glowing at first. */
  function hushRockMaterial(df, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const glow = userData('glow', 'float'), hot = userData('hot', 'vec3');
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const n = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), eye = normalize(cameraPosition.sub(positionWorld)), up = n.mul(sign(dot(n, eye))), light = max(dot(up, normalize(fx.sun)), 0).mul(0.75).add(up.z.mul(0.15).add(0.3));
      return vec4(fx.untone(min(texture(df, meshUV()).rgb.mul(vec3(1.25, 1.05, 1.3)).mul(light).mul(1.5), vec3(0.9))).add(hot.mul(glow).mul(glow)), 1);
    })();
    return m;
  }
  /** The floor's cracks (Paprika_X_Cracks_V2): plum in the net, the team's light in its middle, spreading to `front`, closing with `shut`. */
  function hushCrackMaterial(map) {
    const m = fx.overlay();
    const line = userData('line', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), front = userData('front', 'float'), glow = userData('glow', 'float'), shut = userData('shut', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), s = texture(map, st), d = st.sub(0.5).length().mul(2);
      Discard(d.greaterThan(min(front, 1)));
      const net = smoothstep(shut.mul(0.7).add(0.12), shut.mul(0.7).add(0.42), s.g), hard = smoothstep(shut.mul(0.6).add(0.3), shut.mul(0.6).add(0.5), s.a), lead = smoothstep(front.sub(0.12), front, d).mul(step(front, 1)), beat = sin(clock.mul(4).sub(d.mul(9))).mul(0.2).add(0.9);
      const light = clamp(hard.mul(glow).mul(beat).mul(0.75).add(s.r.mul(glow).mul(0.3)), 0, 1), edge = smoothstep(0.86, 1, d).oneMinus();
      return vec4(fx.untoneHeld(mix(mix(dark, line, light), line, lead)), clamp(net.mul(0.92).add(s.b.mul(0.35)).add(s.r.mul(0.35)).add(lead.mul(0.7)), 0, 1).mul(edge).mul(alpha));
    })();
    return m;
  }
  /** Who is lifted: her contour lines over the whole body (Paprika_X_Telekinesis). */
  function hushBodyMaterial(lines) {
    const m = fx.overlay();
    const mid = userData('mid', 'vec3'), deep = userData('deep', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = vec2(pxAround(positionLocal.y, positionLocal.x).mul(2), positionLocal.z.mul(0.9).add(clock.mul(0.12))), k = smoothstep(0.4, 0.6, texture(lines, st.mul(0.6)).b), rim = pow(facingK().oneMinus(), 1.6);
      return vec4(fx.untoneHeld(mix(mix(deep, mid, clamp(rim.add(positionLocal.z.mul(0.5)), 0, 1)), line, k.mul(0.7))), clamp(k.mul(0.75).add(rim.mul(0.4)).add(0.2), 0, 1).mul(alpha));
    })();
    return m;
  }

  // What her abilities share.
  /** Her beads: the ball (`open` 0) or the ring (1), `s` metres per cm; the ring's hole looks along the frame's second axis. */
  const huBeads = (frame, at, s, open, glow, look) => fdPut('huBeads', frame, s, at, { glow, open, edge: look.edge });
  const huWave = (placed, tint, hot, alpha, inner = 0.4, gone = 0, clock = 0, key = 'huWave') => { if (alpha > 0.004) kjPut(key, placed, { tint, hot, alpha: Math.min(alpha, 1), inner, gone, clock }); };
  /** A square of `r` metres either side whose middle looks along `d`. */
  const huAcross = (at, r, d) => { const y = normJ(crossJ(Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], d)), z = crossJ(d, y); return axes(mul3(y, r), mul3(z, r), d, at); };
  /** The ribbon behind something on a track or a path over its last `ms`. */
  function huTrail(path, t, start, stop, ms, half, look, alpha = 1, end = 0.15) {
    const tip = Math.min(t, stop), from = Math.max(start, t - ms); if (path.length < 2 || tip < from + 8) return;
    const points = [], halves = []; let length = 0;
    for (let i = 0; i <= 32; i++) { const at = lerp(tip, from, i / 32), p = pathAt(path, at); if (i) length += Math.hypot(...sub3(p, points[i - 1])); points.push(p); halves.push(half * lerp(1, end, (t - at) / ms) * fx.grown(half, 4, p, 5)); }
    fx.ribbon('huRibbon', points, halves, { head: look.head, tail: look.tail, alpha: alpha * clampJ(1 - (t - tip) / ms, 0, 1), clock: t / 1000, length, wide: half * 2 });
  }
  /** Motes thrown out of `at` (or, `back`, drawn into it from `r` metres). */
  function huMotes(at, ms, seed, count, r, life, tints, size, back = false) {
    for (let i = 0; i < count; i++) {
      const own = life * lerp(0.6, 1, rnd(seed, i + 40)), l = lifeOf(ms, rnd(seed, i + 80) * (back ? 100 : 60), own); if (l < 0) continue;
      const d = kyDir(seed, i), k = back ? 1 - l * l : 0.08 + 0.92 * easeOut3(l), p = add3(at, mul3(d, r * lerp(0.75, 1.05, rnd(seed, i + 120)) * k)), w = size * lerp(0.6, 1.3, rnd(seed, i + 160)) * fx.grown(size, 5, p, 5) * (back ? 1 : 1 - l * 0.6);
      if (back) kyStrip('pxSoft', p, d, w * 5, w * 0.8, tints[i % tints.length], 1.5 * Math.min(1, (1 - l) * 3), true);
      pxGlow('huSpark', pxFacing(p, w * 2, w * 2, 0, 0.05), tints[i % tints.length], (back ? 1 : 1 - l * l) * 1.4);
    }
  }

  // Flow.
  /** The ring of beads stands up to 15 m down her aim, lights and bursts; 0.7 s after the cast she is thrown at it, a ribbon behind her until she lands. */
  function drawFlow3d(g) {
    const t = now.t, look = HU_SIDE[g.side], seed = seedOf(`hush:${g.effect}`), ms = t - g.cast, dash = t - g.open; if (ms < 0) return;
    const d = normJ([Math.sin(g.yaw * DEG) * Math.cos(g.pitch * DEG), Math.cos(g.yaw * DEG) * Math.cos(g.pitch * DEG), Math.sin(g.pitch * DEG)]), at = g.at, side = normJ(crossJ(d, [0, 0, 1])), up = crossJ(side, d);
    if (ms < 1100) {
      const grow = fx.grown(0.13, 20, at, 5), open = omKeys([[0, 0], [260, 1.12], [360, 1], [470, 1.15], [570, 0]], ms), glow = clampJ((ms - 200) / 300, 0, 1);
      if (ms < 640) huBeads([side, d, up], at, 0.01 * grow * (ms > 560 ? (640 - ms) / 80 : 1), open, glow, look);
      // The streaks that settle it, teal, out towards her; then the light gathering in it.
      const s = lifeOf(ms, 0, 500); if (s >= 0) for (let i = 0; i < 3; i++) kyStrip('huStreak', add3(at, add3(mul3(side, (i - 1) * 0.12), mul3(up, (i % 2) * 0.1))), d, 4.14 * easeOut3(s * 1.4), 0.34 * fx.grown(0.34, 6, at, 2), HU_TEAL, 1 - s);
      const f = lifeOf(ms, 0, 700); if (f >= 0) { const w = lerp(0.5, 1.3, f) * fx.grown(0.6, 18, at, 3); pxGlow('huSpark', pxFacing(at, w, w, 0, -0.3), lerp3(look.lit, HU_HOT, f), clampJ(f * 1.7, 0, 1) * (ms < 600 ? 0.8 : 1.4)); }
      const b = lifeOf(ms, 0, 600); if (b >= 0) pxGlow('pxSoft', pxFacing(at, 1.5, 1.5, 0, -0.4), look.lit, 0.3 * clampJ(b / 0.6, 0, 1));
      for (const [r, from, life, tint, k] of [[0.63, 0, 900, HU_VIOLET, 0.9], [0.47, 0, 800, look.wave, 1]]) { const l = lifeOf(ms, from, life); if (l >= 0) huWave(huAcross(at, r * fx.grown(r, 12, at, 2) * lerp(0.75, 1.05, l), d), lerp3(tint, look.mid, clampJ(l * 2 - 0.5, 0, 1)), [1, 0.85, 1], k * (1 - Math.abs(l * 2 - 1) ** 3), 0.35, 0, ms / 1500); }
      // The burst.
      const o = lifeOf(ms, HUSH.flow.burst, 500);
      if (o >= 0) { huWave(huAcross(at, 1.18 * easeOut3(o * 1.6), d), look.mid, [1, 0.9, 1], 1 - o * o, 0.42, o * 0.5, o * 0.3); huWave(pxFacing(at, 2.36 * easeOut3(o * 1.6), 2.36 * easeOut3(o * 1.6), 0, 0.2), look.mid, [1, 0.9, 1], 0.8 * (1 - o * o), 0.5, o * 0.5, -o * 0.3); huMotes(at, ms - HUSH.flow.burst, seed, 14, 1.5, 480, [look.lit, HU_HOT], 0.1); if (o < 0.6) pxGlow('pxSoft', pxFacing(at, 1.25 + o, 1.25 + o, 0, 0.3), look.lit, 1.2 * (1 - o / 0.6)); }
    }
    if (!g.path.length) return;
    const mid = pathAt(g.path, t), p = pxPawn(mid);
    // On her: rings run into her raised hand; then the ring she leaves in, and the ribbon.
    if (ms >= 200 && dash < 100) {
      const aim = normJ(sub3(at, mid)), hand = add3(mid, add3(mul3([aim[0], aim[1], 0], 0.62 * p.k), [0, 0, 0.35 * p.k]));
      for (let i = 0; i < 5; i++) { const l = lifeOf(ms, 200 + i * 95, 420); if (l >= 0) huWave(huAcross(add3(hand, mul3(aim, (1 - l) * 0.7)), lerp(0.42, 0.06, l) * p.k, aim), look.wave, [1, 0.85, 1], Math.sin(l * Math.PI), 0.4); }
      const w = clampJ((ms - 200) / 400, 0, 1); pxGlow('huSpark', pxFacing(hand, 0.55 * p.k, 0.55 * p.k, 0, 0.3), look.lit, 1.2 * w);
    }
    if (dash >= 0) {
      huTrail(g.path, t + 40, g.open, g.landed, 500, 0.275, look, 0.95);
      const start = pathAt(g.path, g.open), way = normJ(sub3(at, start)), r = lifeOf(dash, 0, 420); if (r >= 0) { huWave(huAcross(start, 1.38 * easeOut3(r * 1.5), way), look.mid, [1, 0.85, 1], 1 - r, 0.55, r * 0.4, r); huMotes(start, dash, seed + 5, 10, 1.6, 400, [look.lit], 0.09); }
      if (t < g.landed) { const v = normJ(sub3(pathAt(g.path, t + 25), pathAt(g.path, t - 25))), k = clampJ(1 - dash / 600, 0, 1); if (k > 0) huWave(huAcross(add3(mid, mul3(v, 0.3)), 0.79 * p.k, v), HU_VIOLET, look.mid, k, 0.45, 0, dash / 400); pxGlow('pxSoft', pxFacing(mid, 1.5 * p.k, 1.5 * p.k, 0, -0.3), look.lit, 0.4 * clampJ((g.landed - t) / 200, 0, 1)); }
    }
  }

  // Displacement.
  /** The ball flies on an arc, turns once and goes straight; where it stops the sphere swells, falls in on itself and drags everyone inside to its middle. */
  function drawDisplacement3d(g) {
    const t = now.t, look = HU_SIDE[g.side], seed = seedOf(`hush:${g.effect}`), ms = t - g.launch;
    if (ms < 0) {
      if (ms > -805 && g.hand?.length) { const mid = pathAt(g.hand, t), next = pathAt(g.track, g.launch + 40), a = normJ(sub3([next[0], next[1], 0], [g.track[0][1], g.track[0][2], 0])), p = pxPawn(mid), at = add3(mid, add3(mul3(a, 0.85 * p.k), [0, 0, 0.4 * p.k])); huBall(at, t, look, clampJ((ms + 805) / 250, 0, 1), 0.7); }
      return;
    }
    const turned = g.redirect != null && g.corner && g.redirect < g.landed;
    if (t < g.landed) { const p = pathAt(g.track, t), out = turned && t >= g.redirect; huBall(p, t, look, 1, out ? 1.25 : 1); }
    // The ribbons: a broad one on the arc; a narrow, brighter one down the whole straight leg.
    huTrail(g.track, t, g.launch, turned ? g.redirect : g.landed, 600, 0.15, look, 0.85);
    if (turned && t > g.redirect) {
      huTrail(g.track, t, g.redirect, g.landed, 1000, 0.1, look, 1, 0.5);
      const l = lifeOf(t, g.redirect, 420), c = g.corner; if (l >= 0) { const n = fx.grown(0.8, 30, c, 2.2), way = normJ(sub3(g.at, c)); pxGlow('huRings', pxFacing(c, lerp(0.9, 1.7, l) * n, lerp(0.9, 1.7, l) * n, seed, 0.2), look.mid, 1, {}, [3, 3, Math.min(8, Math.floor(l * 9))]); huWave(huAcross(c, lerp(0.5, 0.8, l) * n, way), look.wave, [1, 0.9, 1], 1 - l, 0.3, 0, l * 0.4); if (l < 0.5) pxGlow('huSpark', pxFacing(c, 1.3 * n, 1.3 * n, 0, 0.3), look.white, 2 * (1 - l * 2)); huMotes(c, t - g.redirect, seed + 3, 8, 0.9, 380, [look.lit, HU_HOT], 0.08); }
    }
    for (const [n, b] of g.bounces.entries()) { const l = lifeOf(t, b[0], 500), p = b.slice(1); if (l >= 0) { pxGlow('huCrack', pxFacing(p, 0.8, 0.8, n * 2 + seed, 0.1), look.mid, 1 - l); huMotes(p, t - b[0], seed + n, 7, 0.7, 380, [HU_HOT], 0.07); } }
    if (g.opened) huArea(g, t, look, seed);
    for (const p of g.pulls) {
      huTrail(p.path, t, p.from, p.to, 300, 0.25, { head: [1, 0.3, 0.84], tail: [0.3, 0.3, 0.95] }, 1, 0.3);
      for (const b of p.blocked) { const l = lifeOf(t, b, 380), at = pathAt(p.path, b); if (l >= 0) { huWave(pxFacing(at, 1.8 * easeOut3(l * 1.5), 1.8 * easeOut3(l * 1.5), 0, 0.6), look.mid, [1, 1, 1], 1 - l, 0.5, l * 0.4); pxGlow('huSpark', pxFacing(at, 1.6, 1.6, 0, 0.6), look.white, 1.6 * (1 - l)); } }
    }
    drawConcussed(g.pulls.filter(p => p.daze).map(p => ({ who: p.who, from: p.daze[0], to: p.daze[1], path: p.path })), t);
  }
  /** The ball: six beads packed together, turning, dark on its light. */
  function huBall(at, t, look, size, bright) {
    const n = fx.grown(0.23, 15, at, 4) * size, s = t / 1000, f = unrealAxes([s * -180, s * 126, s * 72]);
    pxGlow('huDark', pxFacing(at, 0.8 * n, 0.8 * n, 0, -0.35 * n), look.foe ? [0.2, 0.01, 0.05] : [0.08, 0.02, 0.26], 0.35 * size); pxGlow('pxSoft', pxFacing(at, 0.8 * n, 0.8 * n, 0, -0.3 * n), look.lit, 0.6 * bright * size);
    huBeads(f, at, 0.02 * n, 0, 1, look); pxGlow('huSpark', pxFacing(at, 0.95 * n, 0.95 * n, 0.4, -0.25 * n), look.white, 0.5 * bright * size);
  }
  /** The area: 0.8 s to wind up, 0.5 s to drag; the sphere is whole from 0.3 to 0.85 s and gone at 1.1. */
  function huArea(g, t, look, seed) {
    const z = t - g.landed, A = HUSH.pull, R = A.r, at = g.at; if (z < 0 || z > 2800) return;
    if (g.floor === undefined) { const f = stage.floorUnder(at[0], at[1], at[2] + 0.2, 5); g.floor = f ?? null; }
    const foot = g.floor != null && at[2] - g.floor < R * 0.8 ? [at[0], at[1], g.floor] : null, l = lifeOf(z, A.seen, 1000);
    // On the floor: how far it reaches, spikes outwards; a wave running out.
    if (foot && z < 1100) {
      const k = clampJ(z / 330, 0, 1), fall = z > 800 ? clampJ((1100 - z) / 300, 0, 1) : 1, reach = Math.sqrt(R * R - (at[2] - g.floor) ** 2), r = reach * easeOut3(k) * (z > 850 ? lerp(0.35, 1, fall) : 1);
      kjPut('huDisc', pxFlat(foot, r * 2, 0, 0.05), { tint: look.deep, hot: look.mid, alpha: 0.75 * k * fall, clock: z / 1000, scale: 0.9, front: 1 }); huWave(pxFlat(foot, r * 2.36, 0, 0.07), look.mid, [1, 0.85, 0.95], k * fall, 0.82, 0, z / 9000, 'huSpiky');
    }
    const w = lifeOf(z, 0, 500); if (w >= 0) for (const placed of [pxFacing(at, R * 2.2 * easeOut3(w), R * 2.2 * easeOut3(w), 0, 0.2), foot && pxFlat(foot, R * 2.2 * easeOut3(w), 0, 0.09)]) if (placed) huWave(placed, HU_VIOLET, [1, 0.6, 1], 0.9 * (1 - w), 0.6, w * 0.4, w * 0.2);
    // The beads open in the middle, on a core that swells until the pull.
    if (z < A.pull + 60) {
      const s = z / 1000, n = 0.018 * fx.grown(0.23, 20, at, 3) * (z > A.pull - 60 ? clampJ((A.pull + 60 - z) / 120, 0, 1) : 1), c = omKeys([[0, 0.3], [640, 3], [800, 0]], z); huBeads(turnAbout(unrealAxes([0, 0, 0]), s * 5), at, n, omKeys([[0, 0], [500, 1.6], [720, 2], [800, 0]], z), 1, look);
      if (c > 0.01) { pxGlow('pxSoft', pxFacing(at, c, c, 0, 0), look.lit, 0.55 + z / 1600); pxGlow('huSpark', pxFacing(at, c * 0.8, c * 0.8, s, 0.1), HU_HOT, 0.9); }
      for (let i = 0; i < 6; i++) { const a = s * 6 + i * 1.047, q = omKeys([[0, 0.05], [500, 0.8], [800, 0.1]], z), p = add3(at, [Math.cos(a) * q, Math.sin(a) * q, Math.sin(a * 1.7) * 0.15]); pxGlow('huSpark', pxFacing(p, 0.42, 0.42, 0, 0.1), look.lit, 0.9); }
    }
    if (z < 420) pxGlow('pxSoft', pxFacing(at, 9 * easeOut3(z / 420), 9 * easeOut3(z / 420), 0, 0), look.lit, 0.35 * (1 - z / 420));
    // The smoke thrown out as it opens.
    for (const [key, life, turn] of [['huSmoke', 1300, 0], ['huSmokeB', 1500, 1.3]]) { const m = lifeOf(z, 0, life); if (m >= 0) { const r = R * 1.1 * (1 - (1 - clampJ(m / 0.32, 0, 1)) ** 2) / 57, f = turnAbout(FLAT, turn); fdPut(key, f, [r, r, r * lerp(2.4, 0.6, clampJ(m * 3, 0, 1))], foot ? add3(foot, [0, 0, 0.3]) : at, { tint: HU_VIOLET, far: [0.3, 0.26, 0.86], alpha: 0.42 * (1 - m), gone: clampJ(m * 1.4, 0, 0.95), clock: -m * 0.6 }); } }
    // The sphere.
    if (l >= 0 && l < 0.82) {
      const size = R * omKeys([[0, 0.94], [0.12, 1], [0.55, 1], [0.6, 0.68], [0.65, 0.44], [0.7, 0.26], [0.75, 0.14], [0.8, 0.06]], l), alpha = omKeys([[0, 0], [0.08, 0.88], [0.18, 1], [0.55, 1], [0.72, 0.8], [0.82, 0]], l), gone = l < 0.16 ? 0.7 * (1 - l / 0.16) : 0;
      kjPut('huSphere', axes([size, 0, 0], [0, size, 0], [0, 0, size], at), { mid: look.mid, deep: look.deep, line: look.line, alpha, gone, clock: z / 1000, scale: 0.75, body: 0.1 }); if (alpha > 0.05) fdPut('huSphereIn', turnAbout(FLAT, 1), size * 0.97, at, { mid: look.mid, deep: look.deep, line: look.line, alpha: alpha * 0.55, gone, clock: -z / 1000, scale: 1.1, body: 0.02 });
    }
    huMotes(at, z - 100, seed, 26, R * 0.9, 900, [[1, 0.8, 9], [9, 0.8, 6]], 0.16);
    // The star and three bursts of ether, then everything runs inwards.
    const s = lifeOf(z, 700, 400); if (s >= 0) { const v = omKeys([[0, 0.57], [0.1, 1.27], [1, 0]], s) * R * 1.75; pxGlow('huStar', pxFacing(at, v, v, seed, 0.6), look.star, 1, {}, [2, 2, Math.min(2, Math.floor(s * 3.6))]); }
    for (let i = 0; i < 3; i++) { const e = lifeOf(z, 700 + i * 40, 420), v = lerp(0.7, 1.4, clampJ(e, 0, 1)) * 2.4; if (e >= 0) pxGlow('huEther', pxFacing(at, v, v, i * 2.1 + seed, 0.7), look.ether, 1, {}, [3, 3, Math.min(8, Math.floor(e * 9))]); }
    const q = z - A.pull;
    if (q >= 0 && q < 600) {
      huMotes(at, q, seed + 11, 34, R, 300, [[9, 2, 9], look.lit], 0.12, true); huMotes(at, q - 160, seed + 12, 24, R * 0.9, 300, [[9, 2, 9], look.lit], 0.1, true);
      const i = lifeOf(q, 0, 220); if (i >= 0) { pxGlow('huBroken', pxFacing(at, R * 2 * (1 - i), R * 2 * (1 - i), seed + i * 2, R * (1 - i)), [1, 0.5, 0.95], 1); kjPut('huDisc', pxFacing(at, R * 2.2 * (1 - i), R * 2.2 * (1 - i), 0, R * (1 - i)), { tint: look.mid, hot: look.line, alpha: 0.8 * (1 - i * 0.4), clock: i, scale: 1.2, front: 1 }); }
      const b = lifeOf(q, 120, 380); if (b >= 0) { pxGlow('pxSoft', pxFacing(at, 6.4 * (1 - b * 0.4), 6.4 * (1 - b * 0.4), 0, 2.4), look.lit, 0.55 * (1 - b)); huWave(pxFacing(at, lerp(5.8, 4, b), lerp(5.8, 4, b), 0, 2.5), HU_VIOLET, [1, 0.7, 1], 1 - b, 0.5, b * 0.5, b * 0.3); }
    }
  }

  // Flashbulb.
  /** The grenade: a dark cage round a glowing pink bottle, turning as it flies. */
  function huNade(at, turn, look, held = false) {
    const n = fx.grown(0.3, 24, at, 3.4), s = (held ? 0.013 : 0.02) * n, f = held ? turnAbout(FLAT, turn * 0.6) : unrealAxes([turn * -180, turn * 126, turn * 72]);
    pxGlow('huDark', pxFacing(at, 0.6 * n, 0.6 * n, 0, -0.12 * n), look.foe ? [0.3, 0.01, 0.05] : [0.2, 0.01, 0.12], 0.45);
    fdPut('huNade', f, s, at, { edge: mul3(look.edge, 3), skin: [0, 0, 0], gone: 0, lamp: 1.15 }); fdPut('huLiquid', f, s, at, { clock: turn, tint: look.foe ? [1, 0.12, 0.2] : [1, 0.24, 0.72] });
  }
  /** The grenade's arc or her hand, one redirect (a corner, then straight), half a second of wind-up where it stops, a flash of 0.2 s. */
  function drawFlashbulb3d(g) {
    const t = now.t, look = HU_SIDE[g.side], seed = seedOf(`hush:${g.effect}`), ms = t - g.launch, hot = look.foe ? [9, 0.25, 0.7] : [10, 1.35, 5.7];
    drawBlinded(g.blinded, t);
    if (ms < 0) {
      if (g.held && g.hand.length && t >= g.hand[0][0]) { const mid = pathAt(g.hand, t), p = pxPawn(mid), a = normJ(sub3([g.at[0], g.at[1], 0], [mid[0], mid[1], 0])), at = add3(mid, add3(mul3(a, 0.85 * p.k), [0, 0, 0.5 * p.k + 0.02 * Math.sin(t / 240)])); pxGlow('huSpark', pxFacing(at, 0.7 * p.k, 0.7 * p.k, t / 900, 0.1), look.lit, 0.7); huNade(at, t / 1000, look, true); }
      return;
    }
    const turned = g.held || (g.redirect != null && g.redirect < g.landed), from = g.held ? g.launch : g.redirect;
    if (t < g.blow) {
      const at = pathAt(g.track, Math.min(t, g.landed)), out = turned && t >= from;
      huNade(at, Math.min(ms, g.landed - g.launch) / 1000, look, g.held);
      if (t < g.landed) { const n = fx.grown(0.5, 30, at, 2.6) * (out ? 1.7 : 0.9); pxGlow('huFlare', pxFacing(at, n, n, ms / 300, -0.3 * n), hot, out ? 0.9 : 0.35); if (out) pxGlow('pxSoft', pxFacing(at, 2.4, 2.4, 0, -0.5), hot, 0.3); }
    }
    // The trails: thin on the arc, a solid bright line with its corner on the straight leg.
    if (!g.held) huTrail(g.track, t, g.launch + 120, turned ? g.redirect : g.landed, 500, 0.075, look, 0.6);
    if (turned && t > from) {
      huTrail(g.track, t, from, g.landed, 700, 0.09, { head: look.foe ? [1, 0.14, 0.22] : [1, 0.26, 0.76], tail: look.foe ? [0.7, 0.02, 0.1] : [0.72, 0.04, 0.5] }, 1, 0.6);
      const l = g.held ? -1 : lifeOf(t, from, 420), c = g.corner; if (l >= 0) { const n = fx.grown(0.8, 36, c, 2.4), way = normJ(sub3(g.at, c)); pxGlow('huRings', pxFacing(c, 1.7 * n * easeOut3(l), 1.7 * n * easeOut3(l), seed, 0.2), look.mid, 1, {}, [3, 3, Math.min(8, Math.floor(l * 9))]); huWave(huAcross(c, lerp(0.5, 0.75, l) * n, way), look.wave, [1, 0.9, 1], 1 - l, 0.3, 0, 1 - l * 2); if (l < 0.5) pxGlow('huSpark', pxFacing(c, 1.4 * n, 1.4 * n, 0, 0.3), look.white, 2 * (1 - l * 2)); }
    }
    for (const [n, b] of g.bounces.entries()) { const l = lifeOf(t, b[0], 500), p = b.slice(1); if (l >= 0) { pxGlow('huCrack', pxFacing(p, 0.95, 0.95, n * 2 + seed, 0.1), [1, 0.35, 0.78], 1 - l); huMotes(p, t - b[0], seed + n, 7, 0.7, 400, [[1, 1, 18], [18, 0.5, 12]], 0.07); huWave(pxFlat(p, 0.8 * easeOut3(l), 0, 0.05), [0.75, 0.2, 0.6], [1, 0.6, 0.9], 0.8 * (1 - l), 0.5, l * 0.5); } }
    // The wind-up: the star at the stop, growing until it goes off.
    const w = lifeOf(t, g.landed, (g.blow ?? g.landed) - g.landed);
    if (g.blow != null && w >= 0) {
      const n = fx.grown(1.2, 44, g.at, 2.2), v = lerp(1.25, 3.5, w) * n, s = lerp(2.5, 1.5, w) * n;
      pxGlow('huDark', pxFacing(g.at, lerp(1.2, 2.6, w) * n, lerp(1.2, 2.6, w) * n, 0, -0.2), look.foe ? [0.3, 0.01, 0.04] : [0.24, 0.01, 0.16], 0.55); pxGlow('pxSoft', pxFacing(g.at, lerp(4, 2.5, w), lerp(4, 2.5, w), 0, -0.4), hot, 0.4);
      pxGlow('huBurst', pxFacing(g.at, s * 1.3, s * 1.3, 1.7, -0.35), look.foe ? [4, 1.2, 1.4] : [4, 1.1, 2.7], 1.2); pxGlow('huFlare', pxFacing(g.at, v, v, w * 0.8 + seed, -0.3), hot, 0.75 + 0.6 * w);
    }
    const f = g.blow == null ? -1 : lifeOf(t, g.blow, 200), at = add3(g.at, [0, 0, 0.2]);
    if (f >= 0) {
      const a = omKeys([[0, 0.35], [0.52, 1], [1, 0]], f), v = lerp(3, 18, easeOut3(f));
      pxGlow('pxSoft', pxFacing(at, v * 1.2, v * 1.2, 0, 0.4), hot, 0.8 * a); pxGlow('huFlash', pxFacing(at, v, v, seed + f * 0.2, 0.6), look.foe ? [14, 4, 5] : [20, 4, 16], a);
      for (let i = 0; i < 13; i++) { const own = i * 0.4833 + rnd(seed, i) * 0.3, k = clampJ(f * lerp(1, 1.3, rnd(seed, i + 20)), 0, 1), r = fx.eyeRight.toArray(), u = fx.eyeUp.toArray(), d = add3(mul3(r, Math.cos(own)), mul3(u, Math.sin(own))); kyStrip('huRay', add3(at, mul3(d, 0.3)), d, lerp(2, 13, k) * lerp(0.6, 1, rnd(seed, i + 40)), lerp(0.3, 2.6, k), hot, 0.7 * a, true); }
    }
  }

  // Suspension.
  /** The floor round `at` out to `reach`, once: the height map's, where that is near its height, else the face under it (a bridge over it). */
  function huFloor(g, at, reach) {
    if (g.floorGeo) return g.floorGeo;
    const STEP = 0.4, n = Math.ceil(reach / STEP), hs = new Map(), pos = [], st = [], idx = [], made = new Map();
    const height = (i, j) => { const k = i * 1000 + j; if (!hs.has(k)) { const x = at[0] + i * STEP, y = at[1] + j * STEP; let h = stage.ground(x, y); if (!Number.isFinite(h) || Math.abs(h - at[2]) > 1.6) h = Math.hypot(i, j) * STEP < reach * 0.8 && Number.isFinite(h) ? stage.floorUnder(x, y, at[2] + 1.2, 3) ?? NaN : NaN; hs.set(k, h); } return hs.get(k); };
    const corner = (i, j) => { const k = i * 1000 + j; if (!made.has(k)) { made.set(k, pos.length / 3); pos.push(i * STEP, j * STEP, height(i, j) - at[2] + 0.05); st.push(i * STEP / reach * 0.5 + 0.5, j * STEP / reach * 0.5 + 0.5); } return made.get(k); };
    for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], h = q.map(c => height(...c)); if (!h.every(Number.isFinite) || Math.max(...h) - Math.min(...h) > 0.5 || Math.hypot(i + 0.5, j + 0.5) * STEP > reach) continue;
      const [a, b, c, d] = q.map(v => corner(...v)); idx.push(a, b, c, a, c, d);
    }
    const geo = fx.keep(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(st), 2)); geo.setIndex(idx); geo.computeVertexNormals();
    return g.floorGeo = geo;
  }
  /** The ball she steers bursts into a dome of 7 m; everyone caught hangs 2.25 m up for four seconds, guns higher; cracks, rocks in the air. */
  function drawSuspension3d(g) {
    const t = now.t, look = HU_SIDE[g.side], seed = seedOf(`hush:${g.effect}`), ms = t - g.launch, z = t - g.landed; if (ms < 0) return;
    // The ball, its rays, its dark shadow, sparks to the floor; the broad ribbon behind it.
    if (z < 0) {
      const at = pathAt(g.track, t), n = fx.grown(0.6, 14, at, 2.4) * clampJ(ms / 300, 0.05, 1), c = ms / 1000;
      pxGlow('huDark', pxFacing(at, 2.3 * n, 2.3 * n, 0, -0.5 * n), [0.05, 0.01, 0.14], 0.75); fdShadow([at[0], at[1], Number.isFinite(stage.ground(at[0], at[1])) && at[2] - stage.ground(at[0], at[1]) < 8 ? stage.ground(at[0], at[1]) : at[2] - 2], 0.9 * n, [0.05, 0.01, 0.12], 0.4);
      huWave(pxFacing(at, 1.15 * n, 1.15 * n, c, -0.1), look.mid, look.line, 0.9, 0.5, 0.05, -c * 0.4); pxGlow('pxSoft', pxFacing(at, 1.7 * n, 1.7 * n, 0, -0.3), look.lit, 0.7);
      fdPut('huSphere', turnAbout(FLAT, c * 2), 0.6 * n, at, { mid: look.mid, deep: look.deep, line: look.line, alpha: 1, gone: 0, clock: c * 3, scale: 0.5, body: 0.35 }); pxGlow('huSpark', pxFacing(at, 1 * n, 1 * n, c, 0.62 * n), [1.5, 1.5, 3], 0.9);
      for (let i = 0; i < 5; i++) { const k = Math.floor(ms / 90) + i * 7, d = kyDir(seed, k % 97), a = lifeOf(ms % 90, 0, 90); kyStrip('huBolt', add3(at, mul3(d, 0.5 * n)), d, 1.5 * n, 0.8 * n, i % 2 ? look.mid : [0.55, 0.5, 1], 0.9 * (1 - a), false, [3, 3, k % 9]); }
      huMotes(at, ms % 500, seed + Math.floor(ms / 500), 10, 1.5 * n, 480, [[1, 1, 16], look.lit], 0.12);
    }
    huTrail(g.track, t, g.launch + 200, g.landed, 1000, 0.25, look, 0.95, 0.35);
    if (z < 0 || !g.opened) return;
    const hit = g.lifted.length > 0, guns = g.guns.length > 0, at = g.at, mid = add3(at, [0, 0, 0.6]), R = 7, foe = look.foe;
    // The floor: plum cracks to 9 m, a firm edge at 7 m for as long as it holds (the game's own is only a soft light).
    if (z < 4500 && (hit || guns)) {
      const a = omKeys([[0, 0], [90, 1], [3600, 1], [4500, 0]], z);
      if (hit) pxShape('huCracks', huFloor(g, at, 9.19), { alpha: a, front: easeOut3(z / 700) * 1.05, glow: omKeys([[0, 2.4], [900, 0.9], [1800, 1.2], [4000, 0.8]], z), shut: omKeys([[2800, 0], [4400, 0.75]], z), clock: z / 1000, line: new THREE.Vector3(...(foe ? [1, 0.06, 0.12] : [1, 0.18, 0.74])), dark: new THREE.Vector3(...(foe ? [0.13, 0.015, 0.03] : [0.12, 0.02, 0.11])) }, at);
      stage.mark({ at, r: R, tint: foe ? [1, 0.12, 0.2] : [1, 0.2, 0.75], alpha: 0.9 * omKeys([[0, 0], [150, 1], [3800, 1], [4100, 0]], z), width: 0.16, fill: 0.06, high: 3 });
    } else if (z < 700) stage.mark({ at, r: R, tint: look.mid, alpha: 1 - z / 700, width: 0.2, high: 3 });
    // The domes: two blinks that swell past 7 m and back, a wave running out; then the shell, faint, for the four seconds.
    const shell = (key, r, alpha, gone, scale, body, turn) => { if (alpha > 0.004) fdPut(key, turnAbout(FLAT, turn), r, at, { mid: look.mid, deep: look.deep, line: look.line, alpha, gone, clock: z / 1000, scale, body }); };
    const d = lifeOf(z, 0, 420); if (d >= 0) { shell('huSphere', R * omKeys([[0, 0.5], [0.26, 1], [0.43, 1.2], [0.6, 1], [1, 1]], d), omKeys([[0, 0.4], [0.25, 0.95], [1, 0]], d), d > 0.5 ? (d - 0.5) * 1.2 : 0, 0.9, 0.22, 0); shell('huSphereIn', R * omKeys([[0, 0.4], [0.35, 1.02], [1, 0.98]], d), 0.6 * (1 - d), 0, 1.3, 0.05, 2); }
    const w = lifeOf(z, 150, 450); if (w >= 0) shell('huSphereIn', R * lerp(1.05, 1.32, easeOut3(w)), 0.6 * (1 - w), w * 0.7, 0.6, 0, 1);
    if ((hit || guns) && z > 400 && z < 4400) shell('huSphere', R, 0.5 * omKeys([[400, 0], [1500, 1], [3600, 0.75], [4400, 0]], z), 0, 1, -0.12, z / 9000);
    // The ball's own end: a glow, the cross, a star, a ring falling in.
    if (z < 300) pxGlow('pxSoft', pxFacing(mid, 8, 8, 0, 0.5), look.lit, 1.4 * (1 - z / 300)); const x = lifeOf(z, 0, 350); if (x >= 0) pxGlow('huStar', pxFacing(mid, 9, 9, seed, 0.8), look.star, 1, {}, [2, 2, Math.min(2, Math.floor(x * 3))]);
    const s = lifeOf(z, 100, 400); if (s >= 0) pxGlow('huTwinkle', pxFacing(mid, 5, 5, 0, 0.9), foe ? [1, 0.45, 0.5] : [0.8, 0.7, 1], 1, {}, [3, 3, Math.min(8, Math.floor(s * 9))]); const i0 = lifeOf(z, 0, 200); if (i0 >= 0) pxGlow('huBroken', pxFacing(mid, 6 * (1 - i0), 6 * (1 - i0), seed, 0.7), [0.75, 0.6, 1], 1);
    huMotes(mid, z, seed, 30, 6, 1400, [[16, 0.6, 9], [1.5, 1.5, 16]], 0.12);
    // Rocks: thrown up, hanging with a slow tumble, falling at the end; or, with nobody caught, thrown up and gone in a second.
    for (let i = 0; i < (hit ? 30 : 15); i++) {
      const small = i >= 20, own = z - 100 - rnd(seed, i) * 60, a = rnd(seed, i + 40) * 6.2832, r = Math.sqrt(rnd(seed, i + 80)) * 5.6, top = lerp(1.6, 5.4, rnd(seed, i + 120)), q = at.slice(); if (own < 0) continue;
      let h = hit ? top * (1 - Math.exp(-own / 260)) : (9 * own - 0.0085 * own * own) / 1000 * (0.6 + top * 0.12), size = (hit ? lerp(small ? 0.09 : 0.16, small ? 0.16 : 0.3, rnd(seed, i + 160)) : lerp(0.06, 0.16, rnd(seed, i + 160))) * fx.grown(0.2, 4.5, at, 3);
      if (hit) { const fall = (own - 4000 - rnd(seed, i + 200) * 350) / 1000; if (fall > 0) { h -= 4.9 * fall * fall; size *= clampJ(1.6 - fall * 1.2, 0, 1); } else h += 0.08 * Math.sin(own / 330 + i); } else size *= clampJ((1050 - own) / 250, 0, 1);
      if (h < -0.1 || size < 0.01) continue; q[0] += Math.cos(a) * r; q[1] += Math.sin(a) * r; q[2] += h;
      fdPut(small || i % 2 ? 'huRockB' : 'huRock', unrealAxes([own * 0.06 * (i % 3 - 1.2) + i * 40, own * 0.05 + i * 77, i * 53]), size / (small || i % 2 ? 80 : 110), q, { glow: clampJ(1 - own / 700, 0, 1), hot: foe ? [6, 0.1, 0.4] : [7, 0.2, 4.6] });
    }
    // Who hangs in the air: the lines over the body, a ring at the head, the shadow on the floor under them that tells the height.
    for (const [n, p] of g.lifted.entries()) {
      if (t < p.from || t >= p.to || !p.path.length) continue;
      const m = pathAt(p.path, t), { feet, k } = pxPawn(m), a = Math.min(1, (t - p.from) / 250, (p.to - t) / 300), c = (t - p.from) / 1000, floor = p.path[0][3] - FEET_BELOW, under = [feet[0], feet[1], floor];
      fdPut('huBody', FLAT, [0.47 * k * k, 0.47 * k * k, 1.92 * k], feet, { alpha: a, clock: c, mid: look.mid, deep: look.deep, line: look.line }); fdShadow(under, 0.75 * k, [0.05, 0.01, 0.08], 0.55 * a);
      if (feet[2] - floor > 0.15) { dlBar(add3(under, [0, 0, 0.05]), feet, 0.018, look.mid, look.line, 0.55 * a); huWave(pxFlat(under, 0.7 * k, c, 0.06), look.mid, look.line, 0.8 * a, 0.55, 0, c * 0.3); }
      const head = add3(feet, [0, 0, 1.75 * k]), l = (c % 1) ; huWave(axes(...turnAbout(FLAT, c * 1.4 + n).map(v => mul3(v, lerp(0.5, 0.75, l) * k)), head), look.wave, look.line, a * (1 - l * 0.7), 0.4, 0, c * 0.2); pxGlow('pxSoft', pxFacing(head, 0.9 * k, 0.9 * k, 0, -0.2), look.lit, 0.7 * a);
    }
    for (const [n, p] of g.guns.entries()) {
      if (t < p.from || t >= p.to) continue;
      const m = pathAt(p.path, t), c = (t - p.from) / 1000, k = fx.grown(0.45, 12, m, 3), a = Math.min(1, c * 5, (p.to - t) / 200), f = unrealAxes([18 * Math.sin(c * 1.3 + n), n * 70 + c * 25, 0]), floor = [m[0], m[1], p.path[0][3] - 0.42];
      pxGlow('huDark', pxFacing(m, 1.2 * k, 1.2 * k, 0, -0.2), [0.24, 0.01, 0.13], 0.5 * a); dlBar(add3(m, mul3(f[0], -0.4 * k)), add3(m, mul3(f[0], 0.4 * k)), 0.05 * k, [0.05, 0.05, 0.07], [0.2, 0.2, 0.24], a); dlBar(add3(m, mul3(f[0], -0.16 * k)), add3(m, add3(mul3(f[0], -0.2 * k), mul3(f[2], -0.2 * k))), 0.045 * k, [0.05, 0.05, 0.07], [0.2, 0.2, 0.24], a);
      huWave(pxFacing(m, 0.6 * k, 0.6 * k, c, 0.15), look.mid, look.line, 0.8 * a, 0.45, 0, c * 0.4); fdShadow(floor, 0.4 * k, [0.05, 0.01, 0.08], 0.45 * a);
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  stage.drawnFloor(0, 0, 0, 1, () => undefined, 0);
  // What other agents have too, hers when they are not in the pack: the soft light, the flare, the star, the bar, the concuss's loop.
  for (const [key, map] of [['pxSoft', tex.omGlowTex], ['pxStar', tex.pxStar]])
    if (!fx.hasPool(key)) pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  if (!fx.hasPool('dlBar')) pool('dlBar', fx.cylinder, dlBarMaterial(), () => ({ tint: v3(), core: v3(), alpha: 1 }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  const HU_MODEL = { huBead: 'beads', huBurst: 'burst', huBurstB: 'burstb', huNade: 'nade', huLiquid: 'liquid', huRock: 'rock', huRockB: 'rockb' };
  const huM = Object.fromEntries(Object.entries(HU_MODEL).map(([key, name]) => [key, models[`hush-${name}`]]));
  // The beads' ring, beside the ball they fly as.
  huM.huBead.geometry.setAttribute('aRing', new THREE.BufferAttribute(huM.huBead.poses.ring, 3));
  // Hush: her beads (the ball they fly as, the ring they stand in), brain waves, contour lines on a sphere, a disc and a ribbon, her smoke.
  { const [look, depth] = [false, true].map(d => hushBeadMaterial(tex.huBeads, d)); fx.pool('huBeads', () => { const m = twinned(new THREE.Mesh(huM.huBead.geometry, look), new THREE.Mesh(huM.huBead.geometry, depth)); Object.assign(m.userData, { glow: 0, open: 0, edge: v3() }); return m; }); }
  const huBand = () => ({ tint: v3(), hot: v3(), alpha: 1, inner: 0.4, gone: 0, clock: 0 }), huCard = () => ({ tint: v3(), alpha: 1, cell: v4() });
  pool('huWave', fx.square, hushWaveMaterial(tex.huBrain, 2), huBand); pool('huSpiky', fx.square, hushWaveMaterial(tex.huSpikes, 10, true), huBand);
  { const ball = fx.keep(new THREE.SphereGeometry(1, 48, 32)), shell = () => ({ mid: v3(), deep: v3(), line: v3(), alpha: 1, gone: 0, clock: 0, scale: 1, body: 0.1 }), look = hushSphereMaterial(tex.huLines, tex.huCloud); pool('huSphereIn', ball, look, shell); pool('huSphere', ball, look, shell); }
  pool('huDisc', fx.square, hushDiscMaterial(tex.huLines), () => ({ tint: v3(), hot: v3(), alpha: 1, clock: 0, scale: 1, front: 1 }));
  { const look = hushRibbonMaterial(tex.huLines); fx.pool('huRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(32), look); Object.assign(m.userData, { head: v3(), tail: v3(), alpha: 1, clock: 0, length: 1, wide: 0.5 }); return m; }); }
  for (const [key, of] of [['huSmoke', huM.huBurst], ['huSmokeB', huM.huBurstB]]) pool(key, of.geometry, hushSmokeMaterial(tex.huStrokes), () => ({ tint: v3(), far: v3(), alpha: 1, gone: 0, clock: 0 }));
  for (const [key, map, channel] of [['huRings', tex.huRings], ['huStar', tex.huStar], ['huEther', tex.huEther, 'a'], ['huBroken', tex.huBroken], ['huCrack', tex.huCrack], ['huDark', tex.huGlow]]) pool(key, fx.square, killjoyHardMaterial(map, channel), huCard);
  for (const [key, map] of [['huSpark', tex.huSpark], ['huStreak', tex.huStreak]]) pool(key, fx.square, phoenixLightMaterial(map), () => ({ ...huCard(), foot: -1e4 }));
  // Hush's flash grenade and its liquid, the stones; the flash's stars and rays, the cracks, who hangs in the air.
  const huSolid = (key, geometry, [look, depth], data) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(geometry, look), new THREE.Mesh(geometry, depth)); Object.assign(m.userData, data()); return m; });
  huSolid('huNade', huM.huNade.geometry, [false, true].map(d => killjoyToolMaterial(tex.huNadeDF, tex.huNadeMRAE, tex.huCloud, d)), () => ({ edge: v3(), skin: v3(), gone: 0, lamp: 1 }));
  { const look = hushLiquidMaterial(tex.huCloud); huSolid('huLiquid', huM.huLiquid.geometry, [look, look], () => ({ clock: 0, tint: v3() })); }
  { const looks = [false, true].map(d => hushRockMaterial(tex.huRockDF, d)), data = () => ({ glow: 0, hot: v3() }); huSolid('huRock', huM.huRock.geometry, looks, data); huSolid('huRockB', huM.huRockB.geometry, looks, data); }
  for (const [key, map] of [['huFlare', tex.huFlare], ['huBurst', tex.huStarburst], ['huFlash', tex.huFlash], ['huRay', tex.huRay]]) pool(key, fx.square, phoenixLightMaterial(map), () => ({ ...huCard(), foot: -1e4 }));
  for (const [key, map, channel] of [['huTwinkle', tex.huTwinkle, 'a'], ['huBolt', tex.huBolts]]) pool(key, fx.square, killjoyHardMaterial(map, channel), huCard);
  pool('huCracks', fx.square, hushCrackMaterial(tex.huCracks), () => ({ line: v3(), dark: v3(), alpha: 1, front: 1, glow: 1, shut: 0, clock: 0 }));
  pool('huBody', fx.cylinder, hushBodyMaterial(tex.huLines), () => ({ mid: v3(), deep: v3(), line: v3(), alpha: 1, clock: 0 }));

  /** What the map decides, once per shape: a wall between keeps someone out of the drag and the lift. */
  function settle(g) {
    if (g.settled) return;
    g.settled = true;
    const list = g.kind === 'displacement' ? 'pulls' : g.kind === 'suspension' ? 'lifted' : null;
    if (!list) return;
    const from = add3(g.at, [0, 0, 0.6]);
    g[list] = g[list].filter(h => { if (!h.path.length) return false; const d = sub3(pathAt(h.path, h.from), from), far = Math.hypot(...d); return far < 0.5 || !stage.ray(from, mul3(d, 1 / far), far - 0.3); });
  }

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      settle(shape);
      if (shape.kind === 'flow') drawFlow3d(shape);
      else if (shape.kind === 'displacement') drawDisplacement3d(shape);
      else if (shape.kind === 'flashbulb') drawFlashbulb3d(shape);
      else if (shape.kind === 'suspension') drawSuspension3d(shape);
    },
  };
}
