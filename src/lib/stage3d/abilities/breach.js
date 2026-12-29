// Breach in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Aftershock, Flashpoint, Fault Line and Rolling Thunder
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes breachShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_breach_app.py), then the app's glue. A change to the page's Breach goes here too.
// From the game files (13.11). Aftershock: a cylinder of 3 m by 10 on the far side of a wall, bursting at 2.2 and 2.8 s. Flashpoint: half a second
// on the far side, then a flash that blinds for up to 2.25 s. Fault Line: 8 m wide, up to 48 long, goes off 1.1 s after he lets go. Rolling
// Thunder: eight slabs of 4 m by 18, one each quarter of a second.
// The app's own (breachMap.js): where a throw goes into a wall and comes out is worked out on the map.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, dFdx,
  dFdy, positionWorld, select, abs, sqrt, floor, fract, sin, positionLocal, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { throughWall } from './breachMap.js';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Breach needs, and the textures by role (some are other agents'). */
export const BREACH_MODELS = [...['tube', 'curtainl', 'curtainr', 'rockc', 'rocke', 'sphere'].map(n => `breach-${n}`), 'deadlock-loop'];
export const BREACH_ROLES = [
  'bxCrackTile', 'bxPlates', 'bxBlotch', 'bxBand', 'bxCells', 'bxWaves', 'bxJetSheet', 'bxClouds', 'bxSpikes', 'bxTongues', 'bxStreaks', 'bxBolts',
  'bxShafts', 'bxCone', 'bxFlares', 'bxStars', 'bxFractures', 'bxBursts', 'omGlowTex', 'pxStar', 'pxGodC', 'pxGodR', 'pxGodF', 'dlStrip',
  'kyTri',
];
export const BREACH_KINDS = ['aftershock', 'flashpoint', 'faultline', 'rollingthunder'];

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

/** Breach's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. */
export function createBreach(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit he draws with, his materials and his draws ─────────────────────
  const smoothJ = (lo, hi, x) => { const t = clampJ((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
  const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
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
  /** A pool's mesh on a placed square, its values set. */
  function kjPut(key, placed, values) {
    const u = fx.place(fx.take(key), placed).userData;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) u[k].set(...v); else u[k] = v; }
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
  /** Points of light thrown out and sinking. */
  function skSparks(at, ms, seed, n, tint, { speed = 3, life = 900, delay = 0, size = 0.12, start = 0.2 } = {}) {
    for (let i = 0; i < n; i++) { const own = life * lerp(0.6, 1.3, rnd(seed, i + 7)), l = lifeOf(ms, delay, own); if (l < 0) continue; const s = l * own / 1000, d = kyDir(seed, i + 27, -0.4), far = start + speed * lerp(0.3, 1, rnd(seed, i + 47)) * (1 - Math.exp(-3 * s)) / 3, p = add3(at, [d[0] * far, d[1] * far, d[2] * far - 0.5 * s * s]), w = size * 2 * fx.grown(size, 3, p, 6); pxGlow('pxSoft', pxFacing(p, w, w, 0, 0.05), tint, 1.3 * Math.sin(Math.PI * Math.min(1, l * 0.9 + 0.1))); }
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

  const BREACH = {
    blast: { r: 3, long: 10, gap: 602, stay: 1500 },
    flash: { fuse: 500, last: 2250 },
    fault: { half: 4, step: 3, speed: 150, tall: 9 },
    wave: { half: 9, long: 32, slab: 4, first: 300, step: 255, stay: 1750, tall: 9 },
  };
  const BX_SIDE = {
    ally: { foe: 0, edge: [1, 0.62, 0.13], main: [1, 0.46, 0.07], light: [9, 3.1, 0.35], core: [24, 11, 1.2], crack: [1, 0.94, 0.8], flash: [1, 0.86, 0.3], flashLight: [11, 5.2, 0.7], jet: [1, 0.56, 0.1] },
    enemy: { foe: 1, edge: [1, 0.17, 0.08], main: [1, 0.2, 0.05], light: [9, 1.1, 0.25], core: [24, 4.4, 0.9], crack: [1, 0.36, 0.08], flash: [1, 0.36, 0.14], flashLight: [13, 1.7, 0.4], jet: [1, 0.2, 0.08] },
  };
  /** The same for both teams: rock, soot, the heat of the first moment. */
  const BX_OWN = { rock: [0.42, 0.34, 0.28], deep: [0.09, 0.07, 0.06], soot: [0.13, 0.11, 0.11], ink: [0.05, 0.04, 0.04], hot: [1, 0.9, 0.55], spark: [16, 6, 0.8] };

  // The materials.
  /** Ground breaking up: plates with black gaps, fine cracks that open and glow, a thin edge; it goes off (`quake`, or slab after slab) and fades. */
  function breachGroundMaterial(cracks, plates, noise, slabs) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const edge = userData('edge', 'vec3'), main = userData('main', 'vec3'), crack = userData('crack', 'vec3'), clock = userData('clock', 'float'), quake = userData('quake', 'float'), long = userData('long', 'float'), half = userData('half', 'float'), alpha = userData('alpha', 'float');
    const along = attribute('aFlat', 'vec2'), W = BREACH.wave;
    m.colorNode = Fn(() => {
      const x = along.x, y = along.y, n = floor(clamp(x.div(W.slab), 0, 7.99));
      const born = slabs ? n.mul(W.step / 1000).add(W.first / 1000) : x.div(BREACH.fault.speed), blow = slabs ? born.add(W.step / 1000) : quake;
      const age = clock.sub(born), since = clock.sub(blow), open = clamp(age.div(blow.sub(born)), 0, 1), after = step(0, since), rank = texture(noise, vec2(x, y).div(9)).r;
      const p = vec2(x, y), fine = texture(cracks, p.div(slabs ? 5.2 : 3.6)).r, gap = texture(plates, p.div(slabs ? 6.5 : 4.4)).r.oneMinus();
      const here = step(0, age).mul(smoothstep(rank.mul(0.75).sub(0.05), rank.mul(0.75).add(0.12), open)), flash = after.mul(since.mul(-5.5).exp()), glow = clamp(open.mul(open).mul(0.75).mul(after.oneMinus()).add(flash.mul(1.2)), 0, 1);
      const fade = slabs ? clamp(since.sub(0.35).div(W.stay / 1000), 0, 1).oneMinus() : clamp(since.sub(0.9).div(2), 0, 1).oneMinus();
      const lines = smoothstep(mix(0.75, 0.32, open), mix(0.95, 0.6, open), fine), wide = smoothstep(0.35, 0.75, gap).mul(smoothstep(0.1, 0.5, open));
      const heat = mix(main, vec3(1, 0.92, 0.6), clamp(glow.mul(1.15).sub(0.3), 0, 1));
      const c = mix(vec3(0.12, 0.095, 0.085), vec3(0.03, 0.022, 0.02), wide).toVar();
      c.assign(mix(c, heat, wide.mul(glow).mul(0.92)));
      c.assign(mix(c, mix(crack, heat, flash), lines.mul(mix(0.55, 1, open)).mul(after.oneMinus().mul(0.5).add(0.5))));
      c.assign(mix(c, heat, flash.mul(0.45)));
      const body = max(max(float(0.34), wide.mul(0.93)), lines.mul(0.9)).mul(here).mul(fade);
      const rim = min(half.sub(abs(y)), min(x, long.sub(x))), line = smoothstep(0.03, 0.06, rim).mul(smoothstep(slabs ? 0.24 : 0.17, slabs ? 0.18 : 0.12, rim)).mul(slabs ? float(1) : step(0, age)).mul(clamp(since.div(0.7), 0, 1).oneMinus()).mul(slabs ? mix(0.6, 1, step(0, age)) : float(0.95));
      const soft = smoothstep(1.6, 0, rim).mul(0.3).mul(clamp(since.div(0.5), 0, 1).oneMinus()).mul(step(0, age)), a = max(max(body, line), soft).mul(alpha);
      Discard(a.lessThan(0.01));
      return vec4(fx.untoneHeld(mix(c, edge, max(line, soft.mul(body.oneMinus())))), a);
    })();
    return m;
  }
  /** Where Aftershock's cylinder meets the floor: a dark ground, slanted lines, a firm edge (the outline is ours). */
  function breachFootMaterial(plates) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const from = userData('origin', 'vec3'), way = userData('way', 'vec3'), edge = userData('edge', 'vec3'), alpha = userData('alpha', 'float'), full = userData('full', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const d = positionWorld.sub(from), x = dot(d, way), r = d.sub(way.mul(x)).length(), in_ = min(float(BREACH.blast.r).sub(r), min(x.add(0.3), float(BREACH.blast.long).sub(x)));
      Discard(in_.lessThan(0));
      const line = smoothstep(0.15, 0.1, in_), stripe = smoothstep(0.42, 0.5, abs(fract(x.add(r.mul(0.35)).mul(0.55)).sub(0.5))), shown = step(x, full.mul(BREACH.blast.long)), gap = smoothstep(0.35, 0.75, texture(plates, positionWorld.xy.div(4)).r.oneMinus());
      const c = mix(mix(vec3(0.1, 0.075, 0.065), edge, max(line, stripe.mul(0.55))), vec3(1, 0.85, 0.5), hot.mul(0.6));
      return vec4(fx.untoneHeld(c), max(max(line, stripe.mul(0.34)), max(float(0.22), gap.mul(0.5))).mul(alpha).mul(shown));
    })();
    return m;
  }
  /** Cracks round a point of a wall or floor, a disc of them. */
  function breachCrackMaterial(cracks, plates) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -6;
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), open = userData('open', 'float'), size = userData('size', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length(), fine = texture(cracks, p.mul(size).div(3.2).add(0.37)).r, gap = texture(plates, p.mul(size).div(2.6).add(0.12)).r.oneMinus(), ragged = r.add(fine.mul(0.25));
      const inside = smoothstep(open, open.sub(0.18), ragged), line = smoothstep(0.42, 0.7, fine), wide = smoothstep(0.35, 0.75, gap);
      return vec4(fx.untoneHeld(mix(mix(vec3(0.09, 0.07, 0.06), vec3(0.02, 0.015, 0.015), wide), tint, line.mul(0.95))), max(max(line, wide.mul(0.9)), smoothstep(1, 0.2, r).mul(0.4)).mul(inside).mul(alpha));
    })();
    return m;
  }
  /** A band round an axis (the tech rings and hoops): bright edges, slanted gaps. */
  function breachHoopMaterial(band) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), spin = userData('spin', 'float'), solid = userData('solid', 'float');
    m.colorNode = Fn(() => {
      const st = vec2(pxAround(positionLocal.y, positionLocal.x).mul(5).add(spin), mix(0.38, 0.62, positionLocal.z)), pic = texture(band, st), rim = smoothstep(0.75, 0.95, abs(positionLocal.z.mul(2).sub(1)));
      const line = max(smoothstep(0.3, 0.7, pic.r), rim), a = max(line, mix(smoothstep(0.3, 0.7, pic.a).mul(0.45), float(0.8), solid));
      return vec4(fx.untoneHeld(mix(tint, vec3(1, 0.95, 0.75), line.mul(0.5))), a.mul(alpha));
    })();
    return m;
  }
  /** The blast's tube: soot torn open over the fire inside it (`fire` 1: the fire itself), its skin heaving. */
  function breachTubeMaterial(cells, fire) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), heat = userData('heat', 'float'), gone = userData('gone', 'float'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    const out_ = normalize(vec3(positionLocal.xy, 0.0001)), heave = sin(positionLocal.z.mul(0.034).add(clock.mul(9))).add(sin(pxAroundPlain(positionLocal.y, positionLocal.x).mul(3).add(positionLocal.z.mul(0.017)).add(clock.mul(5)))).mul(fire ? 7 : 12);
    m.positionNode = positionLocal.add(out_.mul(heave));
    m.colorNode = Fn(() => {
      const st = vec2(pxAround(positionLocal.y, positionLocal.x).mul(2), positionLocal.z.div(260).sub(clock.mul(0.7))), k = texture(cells, st).r, side = pow(facingK().oneMinus(), 1.6);
      Discard(k.lessThan(gone.mul(1.15).sub(0.05)));
      const burn = smoothstep(gone.add(0.3), gone.add(0.02), k), hot = clamp(heat.mul(fire ? 1 : 0.8).add(burn.mul(0.75)).sub(fire ? 0 : k.mul(0.35)), 0, 1);
      const own = fire ? tint : mix(vec3(0.1, 0.085, 0.085), vec3(0.32, 0.28, 0.27), k.mul(side.oneMinus()));
      return vec4(fx.untoneHeld(mix(mix(own, tint, hot), vec3(1, 0.95, 0.68), smoothstep(0.62, 1, hot))), alpha.mul(fire ? k.mul(0.4).add(0.5) : float(0.93)));
    })();
    return m;
  }
  const pxAroundPlain = (y, x) => atan(y, x);
  /** A ball of plasma: cells of light in a hot skin. */
  function breachPlasmaMaterial(cells) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal, k = texture(cells, vec2(pxAround(p.y, p.x).mul(2), p.z.mul(0.45).add(clock.mul(0.4)))).r, side = facingK().oneMinus(), glow = clamp(k.mul(0.7).add(side.mul(0.75)).add(hot), 0, 1);
      return vec4(fx.untoneHeld(mix(mix(tint.mul(0.55), tint, smoothstep(0.2, 0.6, glow)), vec3(1, 0.96, 0.72), smoothstep(0.62, 1, glow))), glow.mul(0.6).add(0.36).mul(alpha));
    })();
    return m;
  }
  /** A curtain of the Fault Line: a jagged wave, fire or dark smoke, worn from its top. */
  function breachCurtainMaterial(wave) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), late = userData('late', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), slide = userData('slide', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(wave, vec2(st.x.add(slide), st.y.mul(0.92).add(0.04))).r, up = st.y.oneMinus(), ends = smoothstep(0, 0.12, st.x).mul(smoothstep(1, 0.88, st.x)), left = k.mul(ends).sub(gone.mul(0.85)).sub(up.mul(0.12));
      return vec4(fx.untoneHeld(mix(late, mix(tint, vec3(1, 0.93, 0.62), smoothstep(0.55, 0.95, k)), smoothstep(0.1, 0.5, left))), smoothstep(0.05, 0.2, left).mul(alpha));
    })();
    return m;
  }
  /** The upright sheet along an edge: the band's bright lines and slanted gaps, `long` metres of it. */
  function breachSheetMaterial(band) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), long = userData('long', 'float'), slide = userData('slide', 'float');
    m.colorNode = Fn(() => {
      const y = positionLocal.y.mul(0.5).add(0.5), pic = texture(band, vec2(positionLocal.x.mul(0.5).add(0.5).mul(long).div(11).add(slide), mix(0.62, 0.38, y))), foot = smoothstep(0.09, 0.03, y), fall = y.oneMinus();
      return vec4(fx.untoneHeld(mix(tint, vec3(1, 0.9, 0.6), smoothstep(0.5, 0.9, pic.r).mul(0.45))), max(foot, max(smoothstep(0.25, 0.7, pic.r).mul(0.75), smoothstep(0.3, 0.7, pic.a).mul(0.3)).mul(fall.mul(0.75).add(0.25))).mul(alpha));
    })();
    return m;
  }
  /** A jet out of the ground (ExplosionJet, 8 by 2, hard edged): fire first, then dark smoke. */
  function breachJetMaterial(jet) {
    const m = fx.overlay();
    const cell = userData('cell', 'vec4'), tint = userData('tint', 'vec3'), heat = userData('heat', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.012, 0.988), pic = texture(jet, cell.xy.add(q.mul(cell.zw))), g = pic.r;
      const fire = mix(tint.mul(0.5), mix(tint, vec3(1, 0.93, 0.6), smoothstep(0.55, 0.95, g)), smoothstep(0.12, 0.5, g)), smoke = mix(vec3(0.07, 0.055, 0.055), vec3(0.42, 0.36, 0.33), g);
      return vec4(fx.untoneHeld(mix(smoke, fire, clamp(heat.sub(q.y.oneMinus().mul(0.25)), 0, 1))), smoothstep(0.35, 0.6, pic.a).mul(alpha));
    })();
    return m;
  }
  /** His ribbons: white hot in the middle, his colour round it, gone at its tail. */
  function breachRibbonMaterial(cloud) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), dark = userData('dark', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), k = texture(cloud, vec2(st.x.mul(0.8).sub(clock), st.y.mul(0.5).add(0.25))).r, c = mix(tint, vec3(1, 0.95, 0.7), smoothstep(0.45, 0, d).mul(st.x.oneMinus()));
      return vec4(fx.untoneHeld(mix(c, vec3(0.13, 0.11, 0.11), dark)), smoothstep(1, 0.35, d.add(k.oneMinus().mul(0.4))).mul(st.x.oneMinus()).mul(alpha));
    })();
    return m;
  }

  // The helpers.
  const bxCard = (key, placed, tint, alpha, cols, rows, f) => pxGlow(key, placed, tint, alpha, {}, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  const bxGlow = (at, w, tint, a, lift = 0.3) => { if (a > 0.01) pxGlow('pxSoft', pxFacing(at, w, w, 0, lift), tint, a); };
  /** Axes whose third runs along `way`. */
  function bxFrame(way) { const x = normJ(Math.abs(way[2]) > 0.95 ? crossJ([1, 0, 0], way) : crossJ([0, 0, 1], way)); return [x, crossJ(way, x), way]; }
  /** The floor under a piece, once: a grid along `dir` from its place, on the walked ground, without the cells that jump a step. */
  function bxFloor(g, name, dir, from, to, half, cell, tall) {
    if (g[name]) return g[name];
    const across = [-dir[1], dir[0]], xyz = [], st = [], extra = [], idx = [], made = [], nx = Math.round((to - from) / cell), ny = Math.round(2 * half / cell);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const a = from + i * cell, b = j * cell - half, x = dir[0] * a + across[0] * b, y = dir[1] * a + across[1] * b, h = stage.ground(g.at[0] + x, g.at[1] + y);
      if (h != null && Number.isFinite(h) && Math.abs(h - g.at[2]) < tall) { made.push(xyz.length / 3); xyz.push(x, y, h - g.at[2]); st.push(a, b); extra.push(a, b); } else made.push(-1);
    }
    const put = (a, b, c) => { if (a < 0 || b < 0 || c < 0) return; const h = [a, b, c].map(k => xyz[k * 3 + 2]); if (Math.max(...h) - Math.min(...h) < 0.75) idx.push(a, b, c); };
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const k = i * (ny + 1) + j, [a, b, c, d] = [made[k], made[k + ny + 1], made[k + 1], made[k + ny + 2]]; put(a, b, c); put(b, d, c); }
    return (g[name] = pxGeometry(xyz, st, 'aFlat', extra, idx));
  }
  /** The floor's height at a spot of a strip, or null: a wall's top or out of its reach. */
  function bxHeight(g, x, y, tall) { const h = stage.ground(x, y); return h != null && Number.isFinite(h) && Math.abs(h - g.at[2]) < tall ? h : null; }
  /** His fist at a time: `right` 1 or -1; in front of his figure. */
  function bxFist(g, t, right) {
    if (!g.hand.length) return null;
    g.arm = g.arm || { path: g.hand };
    const { at, yaw } = skPose(g.arm, t), { feet, k, out } = pxPawn(at), fwd = [Math.sin(yaw * DEG), Math.cos(yaw * DEG), 0], side = [fwd[1], -fwd[0], 0];
    return { p: add3(feet, add3(mul3(side, right * 0.42 * k), add3(mul3(fwd, out * 0.8), [0, 0, 1.12 * k]))), k, out, fwd, feet };
  }
  /** What he holds: light swelling on his gauntlet, bolts round it; `full` 0 to 1. */
  function bxHold(f, ms, full, look, seed, size = 1) {
    if (!f) return;
    const w = lerp(0.4, 0.72, full) * f.k * size, lift = f.out + 0.5 * f.k, n = Math.floor(ms / 70);
    bxGlow(f.p, w * 1.9, look.light, 0.4 + 0.2 * full, lift); bxGlow(f.p, w * 0.75, look.core, 0.9, lift + 0.02);
    for (let i = 0; i < 2; i++) bxCard('bxArc', pxFacing(f.p, w * 2.1, w * 2.1, rnd(seed + n, i) * 6.28, lift + 0.04), look.core, 0.7 + 0.5 * full, 5, 2, (n * 3 + i * 7) % 8);
  }
  /** Rock thrown up out of the ground and falling back. */
  function bxRocks(at, ms, seed, n, { size = [0.15, 0.6], up = [8, 17], pull = 26, wide = 1.4, life = [600, 1100], dir = null } = {}) {
    for (let i = 0; i < n; i++) {
      const own = lerp(life[0], life[1], rnd(seed, i + 3)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, a = rnd(seed, i + 23) * 6.283, v = lerp(up[0], up[1], rnd(seed, i + 43)), w = lerp(size[0], size[1], rnd(seed, i + 63) ** 1.6), z = v * s - pull / 2 * s * s; if (z < -0.5) continue;
      const p = dir ? add3(at, add3(mul3(dir, v * s), [Math.cos(a) * wide * (0.6 + s * 2), Math.sin(a) * wide * (0.6 + s * 2), rnd(seed, i + 83) * 2 - pull / 4 * s * s])) : add3(at, [Math.cos(a) * wide * (0.4 + s), Math.sin(a) * wide * (0.4 + s), z]);
      fdPut(i % 2 ? 'bxRockC' : 'bxRockE', turnAbout(unrealAxes([rnd(seed, i + 103) * 360, rnd(seed, i + 123) * 360, 0]), s * lerp(4, 11, rnd(seed, i + 143))), w * 0.01 * fx.grown(w, 7, p, 3) * (1 - l ** 4), p, { tint: BX_OWN.rock, deep: BX_OWN.deep, glow: 0.1 * (1 - l) });
    }
  }
  const bxSparks = (at, ms, seed, n, look, more = {}) => skSparks(at, ms, seed, n, look.core, { speed: 7, life: 420, size: 0.06, ...more });
  /** The charge in flight, `ms` after the shot, `long` ms to the wall: a hot core, bolts and ribbons behind it. */
  function bxShot(g, t, stop, look, seed, wide) {
    const ms = t - g.launch, over = t - stop; if (ms < 0 || over > 220) return;
    const tip = Math.min(t, stop), from = Math.max(g.launch, t - 170), p = pathAt(g.track, tip);
    if (tip > from + 6) for (const s of [-1, 1]) { const points = [], halves = []; for (let i = 0; i <= 24; i++) { const q = pathAt(g.track, lerp(tip, from, i / 24)), side = bxFrame(g.way)[0], w = Math.sin(i * 0.7 + t / 28 + s) * 0.16 * s * (i / 24); points.push(add3(q, mul3(side, w))); halves.push(wide * 0.3 * fx.grown(wide * 0.3, 4, q, 6)); } fx.ribbon('bxRibbon', points, halves, { tint: look.main, alpha: 0.95 * clampJ(1 - over / 220, 0, 1), clock: t / 200 + s, dark: 0 }); }
    if (over < 0) {
      const k = fx.grown(wide * 0.5, 14, p, 4); bxGlow(p, wide * 1.6 * k, look.light, 0.8); bxGlow(p, wide * 0.7 * k, look.core, 1);
      for (let i = 0; i < 2; i++) kyStrip('bxBolt', p, mul3(g.way, -1), lerp(1.4, 3.4, rnd(seed, Math.floor(t / 60) + i)), 0.95 * k ** 0.5, look.core, 0.9, false, [4, 1, Math.floor(t / 45 + i * 2) % 4]);
    }
    const l = lifeOf(ms, 0, 300); if (l >= 0) { const o = g.track[0].slice(1, 4); fdPut('bxHoop', bxFrame(g.way), [lerp(0.2, 0.75, easeOut3(l)), lerp(0.2, 0.75, easeOut3(l)), 0.12], o, { tint: look.main, alpha: 1 - l, spin: ms / 500, solid: 0.6 }); bxSparks(o, ms, seed + 1, 12, look); bxGlow(o, 1.4, look.light, 0.8 * (1 - l)); }
  }

  // Aftershock.
  function drawAftershock3d(g) {
    const t = now.t, look = BX_SIDE[g.side], seed = seedOf(`breach:${g.effect}`), P = BREACH.blast, ms = t - g.launch, on = t - g.stuck, c = t / 1000; if (t < (g.ready ?? g.launch) || t > g.end) return;
    if (ms < 0) { bxHold(bxFist(g, t, 1), t - g.ready, clampJ((t - g.ready) / 900, 0, 1), look, seed); return; }
    bxShot(g, t, g.stuck, look, seed, 0.8);
    if (on < 0) return;
    const [one, two] = g.bursts, left = one - t, fr = bxFrame(g.way), wall = bxFrame(g.normal), done = t - two, end = clampJ(1 - (done - 700) / 800, 0, 1), warn = clampJ(on / (one - g.stuck), 0, 1);
    // The charge on the wall it went into: a hot knot in cracked plaster, dripping, until it has gone off.
    if (done < 300) {
      const a = clampJ(1 - done / 300, 0, 1), q = add3(g.entry, mul3(g.face, 0.06)), k = fx.grown(0.3, 11, q, 2.5), beat = 0.85 + 0.15 * Math.sin(c * (9 + 20 * warn));
      kjPut('bxCracks', axes(...bxFrame(g.face).slice(0, 2).map(v => mul3(v, 0.75)), g.face, q), { tint: look.crack, alpha: a, open: 0.4 + 0.6 * clampJ(on / 150, 0, 1), size: 0.75 });
      bxGlow(q, 1.5 * k * beat, look.light, 0.8 * a, 0.12); bxGlow(q, 0.55 * k * beat, look.core, a, 0.14); bxSparks(q, on % 480, seed + Math.floor(on / 480), 4, look, { speed: 3 });
    }
    // The far side: cracks, and the shape of what is coming: a ring at the wall, one half way, one at its end; its floor (the outline is ours).
    if (t < two + 700) {
      const a = clampJ(on / 200, 0, 1) * clampJ(1 - done / 600, 0, 1), flat = normJ([g.way[0], g.way[1], 0]), reach = P.long * Math.hypot(g.way[0], g.way[1]), hit = Math.max(lifeOf(t, one, 300) >= 0 ? 1 - (t - one) / 300 : 0, lifeOf(t, two, 300) >= 0 ? 1 - (t - two) / 300 : 0);
      const geo = bxFloor(g, 'footGeo', flat, -0.5, Math.ceil(reach) + 0.5, 3.5, 0.5, 5);
      if (geo.index.count) pxShape('bxFoot', geo, { origin: new THREE.Vector3(...g.at), way: new THREE.Vector3(...g.way), edge: new THREE.Vector3(...look.edge), alpha: a, full: clampJ(on / 330, 0, 1), hot: hit }, add3(g.at, [0, 0, 0.05]));
      stage.mark({ at: g.at, r: P.r, sphere: 1, tint: look.edge, alpha: 0.75 * a, width: 0.1, fill: 0.14, web: 0.5 });
    }
    if (t < g.end) kjPut('bxCracks', axes(mul3(wall[0], 1.7), mul3(wall[1], 1.7), g.normal, add3(g.at, mul3(g.normal, 0.05))), { tint: mixv(look.crack, look.main, 0.35), alpha: 0.95 * end, open: 0.35 + 0.65 * omKeys([[0, 0], [250, 0.55], [2200, 1]], on), size: 1.7 });
    if (left > 0) {
      const grow = easeOut3(clampJ(on / 210, 0, 1)), ride = easeOut3(clampJ((on - 100) / 550, 0, 1)), tall = lerp(0.62, 0.2, warn), beat = 0.8 + 0.2 * Math.sin(on / lerp(130, 45, warn));
      [[0, 1], [5 * ride, 0.85], [10 * easeOut3(clampJ((on - 300) / 550, 0, 1)), 1]].forEach(([far, a], i) => { const own = i === 0 ? grow : clampJ((on - i * 100) / 210, 0, 1); if (own > 0.02) fdPut('bxHoop', fr, [P.r * lerp(0.35, 1, own), P.r * lerp(0.35, 1, own), tall], add3(g.at, mul3(g.way, far + 0.1)), { tint: look.main, alpha: a * beat * own, spin: c * (i % 2 ? -0.12 : 0.12), solid: 0 }); });
      const r = lerp(0.62, 1.25, warn) * (0.95 + 0.05 * Math.sin(on / 30)), ball = add3(g.at, mul3(g.way, 0.35 + 0.3 * warn));
      fdPut('bxPlasma', turnAbout(FLAT, c * 2), r, ball, { tint: look.main, alpha: 0.9 * clampJ(on / 250, 0, 1), clock: c, hot: 0.12 + 0.35 * warn }); bxGlow(ball, 3.6 * r, look.light, 0.4 + 0.35 * warn, 0.6);
      kyStrip('bxRays', g.at, g.way, 10, lerp(1.4, 3.2, warn), look.light, 0.16 + 0.22 * warn);
      // Rocks and sparks creeping out along the shell.
      for (let i = 0; i < 12; i++) { const l = ((on / 1400 + rnd(seed, i)) % 1), a = i * 2.4 + on / 2600, p = add3(g.at, add3(mul3(g.way, 0.3 + l * 9), mul3(add3(mul3(fr[0], Math.cos(a)), mul3(fr[1], Math.sin(a))), 1.6 + rnd(seed, i + 20)))), w = lerp(0.1, 0.32, rnd(seed, i + 40)) * Math.sin(l * 3.14); fdPut(i % 2 ? 'bxRockC' : 'bxRockE', turnAbout(unrealAxes([i * 60, i * 97, 0]), on / 400 + i), Math.max(0.0001, w * 0.01 * fx.grown(0.2, 5, p, 3)), p, { tint: mixv(BX_OWN.rock, look.main, 0.35 * warn), deep: BX_OWN.deep, glow: 0.3 * warn }); if (i < 7) bxGlow(add3(p, [0, 0, 0.2]), 0.16 * fx.grown(0.16, 3, p, 5), look.core, Math.sin(l * 3.14)); }
    }
    // Twice: the wall throws its cylinder out.
    g.bursts.forEach((b, n) => {
      const s = t - b; if (s < 0 || s > 1100) return;
      const id = seed + n * 60 + 9, l = s / 600, long = omKeys([[0, 0.3], [40, 1.6], [165, 10.6], [600, 10]], s), r = lerp(1.72, 2.15, easeOut3(clampJ(l, 0, 1)));
      if (l < 1) {
        const heat = omKeys([[0, 1], [110, 0.85], [230, 0.35], [420, 0.05]], s), gone = omKeys([[0, 0], [150, 0.02], [330, 0.45], [600, 1]], s);
        fdPut('bxFire', fr, [r * 0.9 / 96.8, r * 0.9 / 96.8, long * 0.97 / 369.8], g.at, { tint: look.main, heat: omKeys([[0, 1], [200, 0.8], [600, 0.2]], s), gone: gone * 0.9, alpha: 1, clock: s / 1000 + n });
        fdPut('bxSmoke', fr, [r / 96.8, r / 96.8, long / 369.8], g.at, { tint: look.main, heat, gone: gone * 0.95, alpha: 1, clock: s / 1000 + n + 0.3 });
        bxGlow(add3(g.at, mul3(g.way, 1.2)), lerp(5, 9, l), look.light, 0.75 * (1 - l) ** 2, 2.6); if (s < 200) bxGlow(add3(g.at, mul3(g.way, long * 0.6)), 7, look.core, 0.4 * (1 - s / 200), 2.6);
      }
      let q = lifeOf(s, 0, 650); if (q >= 0) fdPut('bxHoop', fr, [omKeys([[0, 0.6], [150, 2.9], [650, 3.25]], s), omKeys([[0, 0.6], [150, 2.9], [650, 3.25]], s), lerp(0.6, 0.12, q)], add3(g.at, mul3(g.way, 0.15)), { tint: look.main, alpha: 1 - q * q, spin: s / 900, solid: 1 - q });
      q = lifeOf(s, 100, 500); if (q >= 0) { const w = omKeys([[0, 0.85], [0.3, 2.95], [1, 3.3]], q); fdPut('bxHoop', fr, [w, w, lerp(0.5, 0.1, q)], add3(g.at, mul3(g.way, 5.5 + 4.4 * (1 - Math.exp(-4 * q)))), { tint: look.main, alpha: 1 - q * q, spin: -s / 900, solid: 1 - q }); }
      if (s < 230) for (let i = 0; i < 5; i++) { const d = normJ(add3(g.way, mul3(kyDir(id, i), 0.28))); kyStrip('bxSpike', g.at, d, lerp(3.5, 10, rnd(id, i + 9)) * easeOut3(clampJ(s / 90, 0, 1)), lerp(0.6, 1.5, rnd(id, i + 19)), mixv(look.main, BX_OWN.hot, 0.5), 1 - s / 230, false, [1, 3, i % 3]); }
      for (let i = 0; i < 3; i++) { const own = s - 60; if (own < 0 || own > 900) continue; const a = i * 2.1 + id, out_ = add3(mul3(fr[0], Math.cos(a)), mul3(fr[1], Math.sin(a))), v = add3(mul3(g.way, lerp(9, 14, rnd(id, i + 30))), add3(mul3(out_, 3), [0, 0, 5])), points = [], halves = []; for (let j = 0; j <= 24; j++) { const x = Math.max(0, own - j * 14) / 1000, p = add3(g.at, add3(mul3(v, x), [0, 0, -9 * x * x])); points.push(p); halves.push(lerp(0.12, 0.32, j / 24)); } fx.ribbon('bxRibbon', points, halves, { tint: look.main, alpha: 0.9 * (1 - own / 900), clock: s / 400, dark: clampJ(own / 350, 0, 0.9) }); }
      bxRocks(g.at, s, id + 3, 12, { dir: g.way, up: [7, 15], wide: 1.3, size: [0.14, 0.5], life: [450, 900] }); bxSparks(add3(g.at, mul3(g.way, 0.6)), s, id + 5, 18, look, { speed: 11, size: 0.07, life: 520 });
    });
  }

  // Flashpoint.
  function drawFlashpoint3d(g) {
    const t = now.t, look = BX_SIDE[g.side], seed = seedOf(`breach:${g.effect}`), ms = t - g.launch, on = t - g.stop, pop = g.pop == null ? -1 : t - g.pop, c = t / 1000;
    drawBlinded(g.blinded, t);
    if (t < (g.ready ?? g.launch) || t > g.end + 200) return;
    const hot = { ...look, light: look.flashLight, main: look.flash };
    if (ms < 0) { bxHold(bxFist(g, t, -1), t - g.ready, clampJ((t - g.ready) / 1000, 0, 1), hot, seed, 0.85); return; }
    bxShot(g, t, g.stop, hot, seed, 0.55);
    if (on < 0) { const p = pathAt(g.track, t), w = 2.54 * lerp(0.45, 1, rnd(seed, Math.floor(ms / 25))); pxGlow('bxFlare', pxFacing(p, w, w, 0, 0.1), look.flashLight, 1); return; }
    const f = bxFrame(g.normal), rays = (n, long, wide, a, id, spread = 1) => { for (let i = 0; i < n; i++) { const r = i * 2.39996 + id, tilt = Math.sqrt((i + 0.5) / n) * 1.1 * spread, d = add3(mul3(g.normal, Math.cos(tilt)), mul3(add3(mul3(f[0], Math.cos(r)), mul3(f[1], Math.sin(r))), Math.sin(tilt))); kyStrip('bxShaft', g.at, d, long * lerp(0.65, 1, rnd(id, i + 5)), wide * lerp(0.7, 1.4, rnd(id, i + 15)), look.flashLight, a); } };
    // Out of the wall: cracks round the hole, a knot of light, rays through it; half a second.
    const crack = clampJ(on / 60, 0, 1) * clampJ(1 - (on - 700) / 600, 0, 1);
    if (crack > 0) kjPut('bxCracks', axes(mul3(f[0], 0.95), mul3(f[1], 0.95), g.normal, add3(g.exit, mul3(g.normal, 0.04))), { tint: pop >= 0 && !look.foe ? BX_OWN.deep : look.crack, alpha: crack, open: 0.5 + 0.5 * clampJ(on / 120, 0, 1), size: 0.95 });
    if (pop < 0) {
      const l = clampJ(on / BREACH.flash.fuse, 0, 1), flick = 0.85 + 0.15 * Math.sin(on / 14), w = lerp(1.1, 2.6, l) * flick, k = fx.grown(1, 26, g.at, 2.4);
      fdBacking(g.at, 0.85 * k * lerp(0.7, 1.15, l), BX_OWN.ink, 0.55); bxGlow(g.at, lerp(2.5, 5, l), look.flashLight, 0.35 + 0.15 * l, 0.15); rays(12, lerp(1.2, 4, easeOut3(clampJ(on / 100, 0, 1))), 0.42, 0.42, seed);
      pxGlow('bxFlare', pxFacing(g.at, w * k, w * k, 0, 0.35), look.flashLight, 1.5); fdPut('bxPlasma', turnAbout(FLAT, c * 5), 0.24 * k * lerp(0.7, 1.15, l) * flick, g.at, { tint: look.flash, alpha: 1, clock: c * 2, hot: 0.35 + 0.4 * l });
      stage.mark({ at: g.exit, r: 1.05 + 0.25 * l, sphere: 1, tint: look.flash, alpha: 0.7, width: 0.07, fill: 0.15 });
      return;
    }
    // It pops: a star, a ball of light that stays two seconds and thins out.
    let l = lifeOf(pop, 0, 260); if (l >= 0) { const w = 9.5 * Math.sin(Math.min(1, l * 1.7) * 1.57) * (1 - l * 0.35); pxGlow('bxStar', pxFacing(g.at, w, w, seed, 3), look.flashLight, 1.6 * (1 - l)); pxGlow('bxFlare', pxFacing(g.at, w * 1.1, w * 1.1, 0, 3.1), look.flashLight, 1.6 * (1 - l)); bxGlow(g.at, 7, look.core, 0.6 * (1 - l), 3); }
    l = lifeOf(pop, 0, 140); if (l >= 0) rays(12, 4 * (1 - l), 0.6, 1, seed);
    l = lifeOf(pop, 0, 2000); if (l >= 0) {
      const r = omKeys([[0, 0.4], [200, 1.445], [2000, 1.6]], pop), a = omKeys([[0, 1], [200, 0.85], [700, 0.42], [2000, 0]], pop), late = clampJ(pop / 700, 0, 1);
      fdPut('bxPlasma', turnAbout(FLAT, c * 0.8), r, g.at, { tint: mixv(look.flash, look.main, late), alpha: a, clock: c, hot: 0.55 * (1 - late) }); bxGlow(g.at, 4 * r, look.flashLight, 0.5 * a, 2.2);
    }
    for (let i = 0; i < 7; i++) { const s = pop - i * 32, q = lifeOf(s, 0, lerp(125, 250, rnd(seed, i + 70))); if (q >= 0) bxGlow(add3(g.at, mul3(kyDir(seed, i + 80), 0.79)), lerp(0.35, 1.4, rnd(seed, i + 90)) * Math.sin(q * 3.14), look.core, 1, 0.5); }
    bxSparks(g.at, pop, seed + 7, 18, hot, { speed: 9, life: 480, size: 0.06 });
  }

  // Fault Line.
  /** Its sets, one each three metres along it: { x, foot } where there is a floor. */
  function bxSets(g, dir) {
    if (g.sets) return g.sets;
    g.sets = [];
    for (let x = BREACH.fault.step / 2; x < g.long; x += BREACH.fault.step) { const px = g.at[0] + dir[0] * x, py = g.at[1] + dir[1] * x, h = [-2.4, 0, 2.4].map(b => bxHeight(g, px - dir[1] * b, py + dir[0] * b, BREACH.fault.tall)); if (h.some(v => v != null)) g.sets.push({ x, at: [px, py], h, foot: h[1] ?? h[0] ?? h[2] }); }
    return g.sets;
  }
  function drawFaultline3d(g) {
    const t = now.t, look = BX_SIDE[g.side], seed = seedOf(`breach:${g.effect}`), P = BREACH.fault, ms = t - g.launch, blow = t - g.quake, c = t / 1000;
    drawConcussed(g.dazed, t);
    if (t < (g.ready ?? g.held ?? g.launch) || t > g.end) return;
    if (ms < 0) { const from = g.held ?? g.launch, full = clampJ((t - from) / 1000, 0, 1), f = bxFist(g, t, 1); bxHold(f, t - (g.ready ?? from), full, look, seed, 0.9 + 0.35 * full); if (f && full >= 1) bxCard('bxFracture', pxFacing(f.p, 1.7 * f.k, 1.7 * f.k, c * 5, f.out + 0.6 * f.k), look.light, 0.8, 1, 1, 0); return; }
    const w = g.yaw * DEG, dir = [Math.sin(w), Math.cos(w), 0], across = [-dir[1], dir[0], 0], tip = Math.min(g.long, ms / 1000 * P.speed), fuse = g.quake - g.launch, warn = clampJ(ms / fuse, 0, 1), sets = bxSets(g, dir), clear = clampJ(1 - (blow - 2700) / 300, 0, 1);
    pxShape('bxGround', bxFloor(g, 'stripGeo', dir, 0, g.long, P.half, 0.5, P.tall), { edge: new THREE.Vector3(...look.edge), main: new THREE.Vector3(...look.main), crack: new THREE.Vector3(...look.crack), clock: ms / 1000, quake: fuse / 1000, long: g.long, half: P.half, alpha: clear }, add3(g.at, [0, 0, 0.05]));
    // The slam: his fist, a bolt along the ground.
    if (ms < 320) {
      const f = bxFist(g, t, 1), l = ms / 320, foot = [g.at[0] - dir[0] * 7, g.at[1] - dir[1] * 7, g.at[2] - 0.2];
      bxGlow(f ? f.p : foot, 2.6, look.light, 1 - l, 1.2); for (let i = 0; i < 3; i++) kyStrip('bxStreak', add3(foot, [0, 0, 0.4 + 0.3 * i]), dir, lerp(6, 9.5, rnd(seed, i)), 1.9, look.core, 1 - l, true, [5, 2, clampJ(Math.floor(l * 8) + i, 0, 9)]);
      bxSparks(foot, ms, seed, 14, look, { speed: 9 });
    }
    if (blow < 0) {
      for (const [n, s] of sets.entries()) {
        if (s.x > tip) continue;
        const own = ms - s.x / P.speed * 1000, push = lifeOf(own, 0, 240);
        if (push >= 0) { bxGlow([...s.at, s.foot + 0.3], 3.4, look.light, 0.6 * (1 - push), 0.4); bxRocks([...s.at, s.foot], own, seed + n * 9, 3, { size: [0.1, 0.3], up: [3, 5], wide: 2.6, life: [300, 500] }); }
        // Bolts jumping across it, faster as it nears.
        for (let i = 0; i < 3; i++) { const beat = lerp(190, 90, warn), k = Math.floor((own + i * 60) / beat), l = ((own + i * 60) % beat) / beat, b = (rnd(seed + n, k * 3 + i) - 0.5) * 2 * (P.half - 1), h = b < -1.3 ? s.h[0] : b > 1.3 ? s.h[2] : s.h[1], size = i ? lerp(1.1, 2, rnd(seed + n, k + 7)) : lerp(2, 3, rnd(seed + n, k + 9)); if (h != null && rnd(seed + n * 3, k + i) < 0.4 + 0.5 * warn) bxCard('bxArc', pxFacing([s.at[0] + across[0] * b + dir[0] * (rnd(seed, k + n) - 0.5) * 2, s.at[1] + across[1] * b + dir[1] * (rnd(seed, k + n) - 0.5) * 2, h + size * 0.35], size, size, 0, 0.2), look.core, 0.9, 5, 2, (k + i) % 4 + l * 4); }
        // An enemy's has a light standing on both its edges.
        if (look.foe) for (const e of [-1, 1]) { const h = e < 0 ? s.h[0] : s.h[2]; if (h != null) kjPut('bxSheet', axes(mul3(dir, P.step / 2), [0, 0, 0.9], mul3(across, -1), [s.at[0] + across[0] * P.half * e, s.at[1] + across[1] * P.half * e, h + 0.9]), { tint: look.main, alpha: lerp(0.35, 0.95, warn) * clampJ(own / 150, 0, 1), long: P.step, slide: n * P.step / 11 - c * 0.12 }); }
      }
      return;
    }
    // It goes up, all of it at once: curtains of fire inside, of smoke outside, tongues at its sides, rock.
    if (blow < 1300) for (const [n, s] of sets.entries()) {
      const id = seed + n * 31, l = lifeOf(blow, 0, 420);
      for (const e of [-1, 1]) {
        const h = (e < 0 ? s.h[0] : s.h[2]) ?? s.h[1]; if (h == null) continue;
        if (l >= 0) {
          const rise = omKeys([[0, 0.25], [70, 1.1], [420, 1.3]], blow), key = e > 0 ? 'bxCurtainR' : 'bxCurtainL', foot = [s.at[0], s.at[1], h - 0.05], turned = [dir, across, [0, 0, 1]], flip = e;
          fdPut(key, turned, [0.0155, (look.foe ? 0.0085 : 0.0125), 0.021 * rise], foot, { tint: look.main, late: mixv(look.main, BX_OWN.soot, clampJ(l * 1.7, 0, 1)), alpha: 1, gone: clampJ((l - 0.35) / 0.65, 0, 1), slide: rnd(id, 1) + flip * l * 0.2 });
          fdPut(key, turned, [0.0165, 0.0165, 0.025 * rise], foot, { tint: mixv(BX_OWN.soot, look.main, clampJ(0.55 - l * 1.6, 0, 1)), late: BX_OWN.soot, alpha: 0.92, gone: clampJ((l - 0.25) / 0.75, 0, 1), slide: rnd(id, 2) - flip * l * 0.15 });
        }
        for (let i = 0; i < 2; i++) { const q = lifeOf(blow, i * 45, 330); if (q < 0) continue; const b = (look.foe ? 2.6 : 3.3) * e, a = (rnd(id, i + e + 5) - 0.5) * 2.6, foot = [s.at[0] + across[0] * b + dir[0] * a, s.at[1] + across[1] * b + dir[1] * a, h], tall = lerp(1.1, 2.1, rnd(id, i + 10)) * lerp(0.6, 1.45, easeOut3(q)); kyStrip('bxTongue', foot, normJ(add3(mul3(across, 0.5 * e), [0, 0, 1])), tall, tall * 0.42, mixv(look.main, BX_OWN.soot, clampJ(q * 1.4, 0, 1)), 1 - q * q, true, [4, 1, Math.floor(rnd(id, i + e + 20) * 4)]); }
      }
      if (l >= 0) { bxGlow([...s.at, s.foot + 0.8], 4.6, look.light, 0.42 * (1 - l) ** 2, 0.2); if (n % 2 === 0) bxCard('bxArc', pxFacing([...s.at, s.foot + 1.4], 3.2, 3.2, rnd(id, 3) * 6, 1), look.core, 1 - l, 5, 2, 2 + l * 6); }
      bxRocks([...s.at, s.foot], blow, id + 5, 5, { size: [0.15, 0.7], up: [7, 14], pull: 30, wide: 2.8, life: [600, 1000] });
      if (n % 2) bxSparks([...s.at, s.foot + 0.4], blow, id + 6, 6, look, { speed: 9, life: 600 });
    }
  }

  // Rolling Thunder.
  /** A slab's feet: where its jets stand, seeded (how many and where is not in the files): [x, y, floor, along]. */
  function bxJets(g, dir, seed) {
    if (g.jets) return g.jets;
    const W = BREACH.wave; g.jets = [];
    for (let n = 0; n < 8; n++) { const row = []; for (let j = 0; j < 7; j++) { const x = (n + 0.5) * W.slab + (j % 2 ? 0.8 : -0.8) + (rnd(seed, n * 9 + j) - 0.5) * 1.2, b = (j - 3) * 2.6 + (rnd(seed, n * 9 + j + 100) - 0.5) * 1.1, p = [g.at[0] + dir[0] * x - dir[1] * b, g.at[1] + dir[1] * x + dir[0] * b], h = bxHeight(g, ...p, W.tall); if (h != null) row.push([...p, h, x]); } g.jets.push(row); }
    return g.jets;
  }
  function drawRollingthunder3d(g) {
    const t = now.t, look = BX_SIDE[g.side], seed = seedOf(`breach:${g.effect}`), W = BREACH.wave, ms = t - g.launch, hit = t - g.slam, c = t / 1000;
    drawConcussed(g.hits, t);
    if (t < (g.ready ?? g.slam) || ms > 5200) return;
    const w = g.yaw * DEG, dir = [Math.sin(w), Math.cos(w), 0], across = [-dir[1], dir[0], 0];
    // Both gauntlets charged, a bolt between them; then he strikes the ground.
    if (ms < 0) {
      const ready = g.ready ?? g.slam - 400, full = clampJ((t - ready) / 1100, 0, 1), a = bxFist(g, t, 1), b = bxFist(g, t, -1);
      bxHold(a, t - ready, full, look, seed, 1.25); bxHold(b, t - ready, full, { ...look, light: look.flashLight }, seed + 5, 1.25);
      if (a && full > 0.3) for (let i = 0; i < 2; i++) { const d = sub3(b.p, a.p), far = Math.hypot(...d); kyStrip('bxBolt', add3(a.p, mul3(fx.eyeBack.toArray(), a.out + 0.6 * a.k)), mul3(d, 1 / far), far, 0.6 * a.k, look.core, 0.9, false, [4, 1, Math.floor(t / 50 + i * 2) % 4]); }
    }
    if (hit > 380 && hit < 1800) {
      const l = (hit - 380) / 1420, f = bxFist(g, Math.min(t, g.launch), 1), foot = f ? f.feet : add3(g.at, mul3(dir, -8)), h = hit - 380, front = add3(foot, mul3(dir, 3.6)), k = 4.2;
      kjPut('bxCracks', axes(mul3(dir, k), mul3(across, k), [0, 0, 1], add3(front, [0, 0, 0.09])), { tint: look.crack, alpha: 0.95 * clampJ(3 - l * 3, 0, 1), open: easeOut3(clampJ(h / 220, 0, 1)), size: k });
      if (h < 420) { const q = h / 420; bxCard('bxFracture', pxFlat(add3(foot, mul3(dir, 1)), lerp(2, 6, easeOut3(q)), 0, 0.15), look.light, 1.4 * (1 - q), 1, 1, 0); bxGlow(add3(foot, add3(mul3(dir, 0.8), [0, 0, 0.5])), 5, look.light, 1 - q, 1.4); for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.3; kyStrip('bxStreak', add3(foot, [0, 0, 0.5]), normJ(add3(dir, mul3(across, a))), lerp(7, 13, rnd(seed, i + 3)), 2.6, look.core, 1 - q, true, [5, 2, clampJ(Math.floor(q * 9), 0, 9)]); } }
      bxSparks(foot, h, seed + 2, 24, look, { speed: 12, life: 600 }); bxRocks(foot, h, seed + 3, 10, { size: [0.12, 0.4], up: [4, 8], wide: 2.4 });
    }
    if (ms < 0) return;
    pxShape('bxWave', bxFloor(g, 'waveGeo', dir, 0, W.long, W.half, 0.5, W.tall), { edge: new THREE.Vector3(...look.edge), main: new THREE.Vector3(...look.main), crack: new THREE.Vector3(...look.crack), clock: ms / 1000, quake: 0, long: W.long, half: W.half, alpha: clampJ(ms / 150, 0, 1) }, add3(g.at, [0, 0, 0.05]));
    // Seen from high above a jet would be a line: it leans to the camera.
    const steep = smoothJ(0.72, 0.97, fx.eyeBack.z), up = normJ(add3([0, 0, 1 - 0.45 * steep], mul3(fx.eyeUp.toArray(), 1.1 * steep))), right = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), face = crossJ(right, up);
    bxJets(g, dir, seed).forEach((row, n) => {
      const from = ms - W.first - W.step * n, on = from - W.step, mid = (n + 0.5) * W.slab;
      if (from < 0) return;
      // The light standing on both long sides, brighter as the slab nears.
      if (on < 420) for (const e of [-1, 1]) { const p = [g.at[0] + dir[0] * mid + across[0] * W.half * e, g.at[1] + dir[1] * mid + across[1] * W.half * e], h = bxHeight(g, ...p.map((v, i) => v - across[i] * 0.4 * e), W.tall); if (h != null) kjPut('bxSheet', axes(mul3(dir, W.slab / 2), [0, 0, 0.95], mul3(across, -1), [...p, h + 0.95]), { tint: look.main, alpha: clampJ(from / 220, 0, 1) * clampJ(1 - on / 420, 0, 1), long: W.slab, slide: n * W.slab / 11 - c * 0.12 }); }
      if (on < 0) { row.forEach(([x, y, h], j) => { if (j % 2 === 0) { const k = Math.floor(from / 80); bxCard('bxArc', pxFacing([x, y, h + 0.7], 1.9, 1.9, 0, 0.2), look.core, 0.9, 5, 2, (k * 5 + j * 3) % 8); } }); return; }
      if (on > 1600) return;
      row.forEach(([x, y, h], j) => {
        const id = seed + n * 40 + j, own = on - 70 * rnd(id, 1), foot = [x, y, h], life = lerp(620, 1000, rnd(id, 2)); if (own < 0) return;
        let l = lifeOf(own, 0, life);
        if (l >= 0) {
          const tall = lerp(6, 14, rnd(id, 3) ** 1.3) * lerp(0.45, 1, easeOut3(clampJ(l * 4, 0, 1))), wide = lerp(2.2, 3.2, rnd(id, 4)) * lerp(0.6, 1, Math.min(1, l * 3)), i = clampJ(Math.floor(l * 16), 0, 15), u = fx.place(fx.take('bxJet'), axes(mul3(right, wide / 2 * (j % 2 ? 1 : -1)), mul3(up, tall / 2), face, add3(foot, mul3(up, tall * 0.46)))).userData;
          u.cell.set((i % 8) / 8, Math.floor(i / 8) / 2, 1 / 8, 1 / 2); u.tint.set(...look.jet); u.heat = omKeys([[0, 1.3], [0.18, 1.1], [0.45, 0.35], [0.7, 0]], l); u.alpha = 1 - clampJ((l - 0.8) / 0.2, 0, 1);
        }
        l = lifeOf(own, 0, 300); if (l >= 0) { const s = 3.3 * omKeys([[0, 0.7], [0.4, 1.33], [1, 0.5]], l); bxCard('bxBurst', pxFlat(foot, s * 1.3, rnd(id, 5) * 6.28, 0.16), look.light, 1.3 * (1 - l), 1, 1, 0); bxGlow(add3(foot, [0, 0, 1.2]), 4.2, look.light, 0.6 * (1 - l), 0.9); }
        l = lifeOf(own, 0, 240); if (l >= 0) for (let i = 0; i < 3; i++) { const d = normJ(add3(mul3(kyDir(id, i + 6, 0), 0.55), [0, 0, 1])); kyStrip('bxSpike', foot, d, lerp(2.7, 7.8, rnd(id, i + 12)) * easeOut3(clampJ(l * 2.5, 0, 1)), lerp(0.7, 1.5, rnd(id, i + 16)), mixv(look.main, BX_OWN.hot, 0.4), 1 - l, false, [1, 3, i]); }
        bxRocks(foot, own, id + 20, 4, { size: [0.25, 1.15], up: [9.3, 19], pull: 28, wide: 1.5, life: [800, 1450] });
        if (j % 2) bxSparks(add3(foot, [0, 0, 0.4]), own, id + 30, 5, look, { speed: 10, life: 800, size: 0.07 });
      });
    });
    // Whom a slab threw up: light and dust under them until they are down again (their height is the replay's).
    for (const h of g.hits) { const on = t - h.from; if (on < 0 || on > 1250 || !h.path.length) continue; const { feet, k } = pxPawn(pathAt(h.path, t)), l = on / 1250, foot = h.path[0].slice(1, 4), low = [foot[0], foot[1], foot[2] - 1]; if (on < 420) { bxGlow(add3(low, [0, 0, 0.8]), 4.6, look.light, 1 - on / 420, 1); bxCard('bxFracture', pxFlat(low, lerp(1.6, 4.4, easeOut3(on / 420)) * k, 0, 0.18), look.light, 1.5 * (1 - on / 420), 1, 1, 0); } const points = [], halves = []; for (let i = 0; i <= 24; i++) { points.push(lerp3(feet, pathAt(h.path, Math.max(h.from, t - 420)).map((v, q) => v - (q === 2 ? 1 : 0)), i / 24)); halves.push(0.34 * k); } if (Math.hypot(...sub3(points[0], points[24])) > 0.25) fx.ribbon('bxRibbon', points, halves, { tint: look.main, alpha: 0.8 * (1 - l), clock: c, dark: clampJ(l * 1.4, 0, 0.8) }); }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, his own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  // Breach: the blast's tube, a curtain's left and right, two rocks, a ball.
  const [bxTubeM, bxCurtLM, bxCurtRM, bxRockCM, bxRockEM, bxSphereM] = ['tube', 'curtainl', 'curtainr', 'rockc', 'rocke', 'sphere'].map(n => models['breach-' + n]);
  const bxSolid = (key, shape) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(shape, bxPlain[0]), new THREE.Mesh(shape, bxPlain[1])); Object.assign(m.userData, { tint: v3(), deep: v3(), glow: 0 }); return m; }), bxPlain = [false, true].map(d => skyeChunkMaterial(d));
  bxSolid('bxRockC', bxRockCM.geometry); bxSolid('bxRockE', bxRockEM.geometry);
  const bxGroundData = () => ({ edge: v3(), main: v3(), crack: v3(), clock: 0, quake: 1, long: 1, half: 1, alpha: 1 });
  pool('bxGround', fx.square, breachGroundMaterial(tex.bxCrackTile, tex.bxPlates, tex.bxBlotch, false), bxGroundData); pool('bxWave', fx.square, breachGroundMaterial(tex.bxCrackTile, tex.bxPlates, tex.bxBlotch, true), bxGroundData);
  pool('bxFoot', fx.square, breachFootMaterial(tex.bxPlates), () => ({ origin: v3(), way: v3(), edge: v3(), alpha: 1, full: 1, hot: 0 }));
  pool('bxCracks', fx.square, breachCrackMaterial(tex.bxCrackTile, tex.bxPlates), () => ({ tint: v3(), alpha: 1, open: 1, size: 1 }));
  pool('bxHoop', openCylinder(64), breachHoopMaterial(tex.bxBand), () => ({ tint: v3(), alpha: 1, spin: 0, solid: 0 }));
  const bxTubeData = () => ({ tint: v3(), heat: 0, gone: 0, alpha: 1, clock: 0 }); pool('bxFire', bxTubeM.geometry, breachTubeMaterial(tex.bxCells, true), bxTubeData); pool('bxSmoke', bxTubeM.geometry, breachTubeMaterial(tex.bxCells, false), bxTubeData);
  pool('bxPlasma', bxSphereM.geometry, breachPlasmaMaterial(tex.bxCells), () => ({ tint: v3(), alpha: 1, clock: 0, hot: 0 }));
  const bxCurtainData = () => ({ tint: v3(), late: v3(), alpha: 1, gone: 0, slide: 0 }), bxCurtainLook = breachCurtainMaterial(tex.bxWaves); pool('bxCurtainL', bxCurtLM.geometry, bxCurtainLook, bxCurtainData); pool('bxCurtainR', bxCurtRM.geometry, bxCurtainLook, bxCurtainData);
  pool('bxSheet', fx.square, breachSheetMaterial(tex.bxBand), () => ({ tint: v3(), alpha: 1, long: 1, slide: 0 }));
  pool('bxJet', fx.square, breachJetMaterial(tex.bxJetSheet), () => ({ cell: v4(), tint: v3(), heat: 1, alpha: 1 }));
  { const look = breachRibbonMaterial(tex.bxClouds); fx.pool('bxRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { tint: v3(), alpha: 1, clock: 0, dark: 0 }); return m; }); }
  const bxCell = () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 });
  for (const [key, map, channel] of [['bxSpike', tex.bxSpikes, 'a'], ['bxTongue', tex.bxTongues, 'r']]) pool(key, fx.square, killjoyHardMaterial(map, channel), bxCell);
  for (const [key, map, channel] of [['bxArc', tex.bxStreaks, 'a'], ['bxBolt', tex.bxBolts, 'a'], ['bxStreak', tex.bxStreaks, 'a'], ['bxRays', tex.bxShafts, 'r'], ['bxShaft', tex.bxCone, 'r'], ['bxFlare', tex.bxFlares, 'r'], ['bxStar', tex.bxStars, 'r'], ['bxFracture', tex.bxFractures, 'r'], ['bxBurst', tex.bxBursts, 'r']]) pool(key, fx.square, phoenixLightMaterial(map, channel), bxCell);

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      // (what the map decides: where a throw went into a wall and where it came out)
      if (!shape.mapped) { shape.mapped = true; if (shape.track) throughWall(stage, shape); }
      if (shape.kind === 'aftershock') drawAftershock3d(shape);
      else if (shape.kind === 'flashpoint') drawFlashpoint3d(shape);
      else if (shape.kind === 'faultline') drawFaultline3d(shape);
      else if (shape.kind === 'rollingthunder') drawRollingthunder3d(shape);
    },
  };
}
