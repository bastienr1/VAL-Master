// Tejo in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Stealth Drone, Special Delivery, Guided Salvo and Armageddon
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes tejoShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_tejo_app.py), then the app's glue. A change to the page's Tejo goes here too.
// From the game files (13.11). Stealth Drone: runs for up to 6.3 s; set off it hops, hangs a quarter of a second, and a ring runs out to 16 m in
// two thirds of a second. Special Delivery: sticks, draws light in under a dome of 5.25 m, goes off after 0.9 s. Guided Salvo: two rockets, each
// with a circle of 4.5 m and three blasts at 1.25, 2.06 and 2.86 s. Armageddon: a strip of 32 by 12 m; from 2.75 s a wall of fire walks it.
// The app's own (tejoMap.js, tejoShapes.ts): who the pulse suppresses and the grenade concusses is worked out from where they are, and for the
// pulse from the walls; the heights of the strip's steps the file does not have are the map's.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, dFdx, dFdy,
  positionWorld, select, abs, floor, fract, sin, positionLocal, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { inSight, stepHeights } from './tejoMap.js';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Tejo needs, and the textures by role (some are other agents'). */
export const TEJO_MODELS = [...['grenade', 'dome', 'domein', 'smokering', 'rocket', 'blastring', 'star', 'skirt'].map(n => `tejo-${n}`), 'tejo-drone', 'deadlock-loop'];
export const TEJO_ROLES = [
  'tjDroneDF', 'tjDroneMRAE', 'tjErode', 'tjNadeDF', 'tjRocketDF', 'tjTris', 'tjPlates', 'tjCrystal', 'tjDust', 'tjJagged', 'tjRings', 'tjStripTex',
  'tjScan', 'tjJets', 'tjFlakes', 'tjSpikesTex', 'tjPuffs', 'tjShapes', 'brSoft', 'tjBeam', 'tjExhaust', 'tjFolds', 'omGlowTex', 'pxStar',
  'dlStrip', 'kyTri',
];
export const TEJO_KINDS = ['stealthdrone', 'delivery', 'salvo', 'armageddon'];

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

/** Tejo's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. */
export function createTejo(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit he draws with, his materials and his draws ─────────────────────
  const smoothJ = (lo, hi, x) => { const t = clampJ((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
  const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const fwidthOf = v => abs(dFdx(v)).add(abs(dFdy(v)));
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
  /** Suppression_V2_MAT: nested triangles on a dark round, and round them the time left (ours: the game counts it on the victim's own
   *  screen). `icon` 0: the ring alone, filling as `left` rises (the hold that raises him). */
  function kayoIconMaterial() {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), left = userData('left', 'float'), icon = userData('icon', 'float'), clock = userData('clock', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      Discard(r.greaterThanEqual(1));
      const soft = max(fwidthOf(r), 0.004), band = (d, a, b) => smoothstep(a - 0.012, a + 0.012, d).mul(smoothstep(b - 0.012, b + 0.012, d).oneMinus());
      const tri = max(p.y, abs(p.x).mul(0.866).sub(p.y.mul(0.5)));   // how far out in a triangle standing on its point
      const beat = sin(clock.mul(6)).mul(0.5).add(0.5);
      const outer = band(tri, 0.33, 0.4), middle = band(tri, 0.21, 0.28), core = smoothstep(0.1, 0.13, tri).oneMinus();
      const turn = fract(atan(p.x, p.y).div(2 * Math.PI)), ring = smoothstep(0.8, float(0.8).add(soft), r).mul(smoothstep(float(0.97).sub(soft), 0.97, r).oneMinus());
      const on = ring.mul(step(turn, left)), off = ring.sub(on);
      const back = smoothstep(0.96, 1, r).oneMinus().mul(0.72).mul(icon);
      let c = mix(vec3(0.05, 0.03, 0.2), vec3(0.3, 0.22, 0.95), outer), a = max(back, outer.mul(icon));
      c = mix(c, vec3(0.45, 0.4, 1), middle); a = max(a, middle.mul(icon));
      c = mix(c, mix(vec3(0.75, 0.7, 1), vec3(1), beat), core); a = max(a, core.mul(icon));
      c = mix(c, vec3(0.03, 0.02, 0.1), off); a = max(a, off.mul(0.7));
      c = mix(c, tint, on); a = max(a, on);
      return vec4(fx.untoneHeld(c), a.mul(alpha));
    })();
    return m;
  }
  // The pieces.
  /** A strip from `at` along `dir`, `length` by `wide` metres, turned to the eye about its length; its picture's top at `at`, or (`tip`) out. */
  function kyStrip(key, at, dir, length, wide, tint, alpha, tip = false, of = null) {
    const across = normJ(crossJ(dir, sub3(fx.eyeAt(), at)));
    pxGlow(key, axes(mul3(across, wide / 2), mul3(dir, (tip ? 1 : -1) * length / 2), crossJ(across, dir), add3(at, mul3(dir, length / 2))), tint, alpha, {}, of);
  }
  const kyDir = (seed, i, low = -1) => { const a = rnd(seed, i) * 6.2832, z = lerp(low, 1, rnd(seed, i + 500)), r = Math.sqrt(Math.max(0, 1 - z * z)); return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  /** The triangles on each suppressed body, over its chest, with what is left of its `lasts` ms. */
  function drawSuppressed(list, t, lasts, renewed = null) {
    for (const s of list || []) {
      if (t < s.from || t >= s.to + 250 || !s.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(s.path, t)), at = add3(feet, [0, 0, 1.25 * k]), size = 0.62 * k;
      const since = renewed ? renewed(s.who, t) ?? s.from : s.from, fade = clampJ((t - s.from) / 150, 0, 1) * (t > s.to ? 1 - (t - s.to) / 250 : 1);
      const pop = 1 + 0.5 * Math.max(0, 1 - (t - s.from) / 200);
      const u = fx.place(fx.take('kyIcon'), pxFacing(at, size * pop, size * pop, 0, out + 0.1)).userData;
      Object.assign(u, { alpha: fade, left: clampJ(1 - (t - since) / lasts, 0, 1), icon: 1, clock: t / 1000 }); u.tint.set(0.62, 0.52, 1);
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

  const TEJO = {
    drone: { reach: 16, spread: 665, tall: 6.4, stride: 1.48, last: 8000 },
    nade: { reach: 5.25, wind: 102, dome: 280 },
    salvo: { ring: 4.5, box: 4.74, nose: 0.0432 },
    strip: { long: 32, half: 6, first: 2750, step: 250, show: 2250, off: 7000 },
  };
  const TJ_SIDE = {
    ally: { foe: 0, main: [1, 0.5, 0.06], hot: [1, 0.93, 0.6], line: [1, 0.62, 0.14], deep: [0.2, 0.06, 0.16], glow: [9, 3.6, 0.5], flash: [16, 8, 2.4], mark: [1, 0.55, 0.08], rim: [0.42, 0.61, 0.62], jet: [1, 0.6, 0.15] },
    enemy: { foe: 1, main: [1, 0.13, 0.15], hot: [1, 0.86, 0.72], line: [1, 0.22, 0.22], deep: [0.22, 0.02, 0.08], glow: [9, 0.7, 0.6], flash: [16, 3.6, 2.6], mark: [1, 0.14, 0.12], rim: [0.95, 0.08, 0.04], jet: [1, 0.22, 0.14] },
  };
  /** His own colours, the same for both teams: the chips' gold, their violet black, the smoke's grey, the drone's blue as it hides. */
  const TJ_OWN = { chip: [1, 0.72, 0.16], ember: [1, 0.45, 0.22], ash: [0.11, 0.035, 0.15], navy: [0.06, 0.09, 0.3], smoke: [0.62, 0.5, 0.42], hide: [0.24, 0.42, 0.95] };

  // The materials.
  /** LUT_CashewCrystal1_TEX: navy, brown, salmon, orange, cream. */
  const tejoRamp = k => mix(mix(mix(vec3(0.106, 0.098, 0.18), vec3(0.5, 0.25, 0.24), smoothstep(0, 0.3, k)), mix(vec3(0.87, 0.47, 0.42), vec3(1, 0.7, 0.32), smoothstep(0.5, 0.68, k)), smoothstep(0.28, 0.52, k)), vec3(1, 0.92, 0.65), smoothstep(0.72, 1, k));
  /** That ramp, turned to the enemy's red. */
  const tejoTeam = (k, foe) => { const c = tejoRamp(k), g = dot(c, vec3(0.3, 0.55, 0.15)); return mix(c, mix(vec3(0.16, 0.02, 0.07), mix(vec3(1, 0.16, 0.14), vec3(1, 0.86, 0.74), smoothstep(0.62, 0.95, g)), smoothstep(0.1, 0.6, g)), foe); };
  /** The pulse (Cashew_DronePulse_M) on an upright band, 0 at its foot to 1 at its top, through the walls: strongest at the drone's own
   *  height, a hard line there, small triangles flickering on a grid, dark plum between. */
  function tejoPulseMaterial(tris) {
    const m = fx.overlay(); m.depthTest = false;
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), size = userData('size', 'float');
    m.colorNode = Fn(() => {
      const u = pxAround(positionLocal.y, positionLocal.x), v = positionLocal.z.sub(0.5), band = smoothstep(0.02, 0.36, abs(v)).oneMinus();
      const at = vec2(u.mul(float(8).add(floor(size.mul(0.9)))), v.mul(5)), pick = texture(tris, vec2(floor(at.x.mul(8)).add(0.5).div(8), floor(at.y.mul(8)).add(0.5).div(8))).level(0).a;
      const on = step(0.45, fract(pick.add(clock.mul(5)))), tri = texture(tris, at).b.mul(on), front = smoothstep(0.004, 0.02, abs(v)).oneMinus();
      const near = smoothstep(0.1, 0.6, normalize(cameraPosition.sub(positionWorld)).xy.length());
      const c = mix(mix(deep, tint, clamp(band.mul(0.75).add(tri), 0, 1)), hot, max(front, tri.mul(band)));
      return vec4(fx.untoneHeld(c), max(front, max(band.mul(band).mul(0.55), tri.mul(band))).mul(alpha).mul(near.mul(0.7).add(0.3)));
    })();
    return m;
  }
  /** The dome of a blast (Cashew_Semtex_ExplosionDome_M): round plates of raised triangles, brightest at its rim and where it stands on the floor. */
  function tejoDomeMaterial(plates) {
    const m = fx.overlay();
    const foe = userData('foe', 'float'), alpha = userData('alpha', 'float'), heat = userData('heat', 'float'), foot = userData('foot', 'float'), open = userData('open', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), pic = texture(plates, st), rim = pow(facingK().oneMinus(), 1.5), facet = pic.r.mul(0.55).add(pic.g.mul(0.45)), line = smoothstep(0.35, 0.75, pic.a).oneMinus(), gap = smoothstep(0.35, 0.65, pic.b);
      const low = smoothstep(0.02, 0.45, positionWorld.z.sub(foot)).oneMinus().mul(step(foot, positionWorld.z));
      Discard(positionWorld.z.lessThan(foot.sub(0.02)));
      const k = clamp(facet.mul(0.5).add(rim.mul(0.55)).add(heat).sub(line.mul(0.22)).add(low.mul(0.6)), 0, 1);
      return vec4(fx.untoneHeld(tejoTeam(k, foe)), clamp(rim.mul(0.75).add(0.14).add(line.mul(0.22)).add(low.mul(0.7)).add(heat.mul(0.5)).mul(gap.mul(0.55).oneMinus()), 0, 0.96).mul(open).mul(alpha));
    })();
    return m;
  }
  /** Hard crystal (MI_BlastRing, the star): facets out of `noise`, eaten away as `gone` goes to 1. */
  function tejoCrystalMaterial(noise, tile = 1) {
    const m = fx.overlay();
    const foe = userData('foe', 'float'), alpha = userData('alpha', 'float'), heat = userData('heat', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(noise, st.mul(vec2(tile, tile === 1 ? 1 : 0.5))).level(0).r, edge = smoothstep(0, 0.12, k.sub(gone));
      Discard(k.lessThan(gone));
      const light = abs(facingNormal().z).mul(0.3).add(0.7);
      return vec4(fx.untoneHeld(tejoTeam(clamp(smoothstep(0.15, 0.85, k).mul(0.62).add(heat.mul(0.7)).add(edge.oneMinus().mul(0.35)), 0, 1), foe).mul(light)), alpha);
    })();
    return m;
  }
  /** A skirt of dust standing round a circle: `map` `tile` times round, its foot at the model's own foot. */
  function tejoSkirtMaterial(map, channel, tile) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(map, vec2(fract(st.x.mul(tile)), st.y.clamp(0.02, 0.98))).level(1)[channel];
      return vec4(fx.untoneHeld(tint.mul(k.mul(0.5).add(0.55))), smoothstep(0.12, 0.5, k).mul(alpha));
    })();
    return m;
  }
  /** The target on the floor (Cashew_E_decalAnim_TFX): two outer rings, the ring of ticks, the diamond; `drawn` 0 to 1 draws it from its middle out;
   *  `solid` 1 the dark crystal under it once the rocket is down. */
  function tejoTargetMaterial(target, crystal) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), drawn = userData('drawn', 'float'), solid = userData('solid', 'float'), beat = userData('beat', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), p = st.sub(0.5).mul(2), d = p.length(), pic = texture(target, st).rgb, k = max(pic.r, max(pic.g, pic.b)), tip = smoothstep(0, 0.12, abs(d.sub(drawn.mul(1.1)))).oneMinus().mul(step(drawn, 0.995));
      Discard(d.greaterThan(1));
      const seen = smoothstep(drawn.mul(1.1), drawn.mul(1.1).add(0.03), d).oneMinus(), body = smoothstep(0.93, 0.95, d).oneMinus().mul(texture(crystal, st.mul(3)).r.mul(0.5).add(0.35)).mul(solid);
      const line = smoothstep(0.12, 0.4, k), run = smoothstep(0.86, 0.94, fract(d.sub(beat))).mul(solid).mul(step(d, 0.93));
      const a = max(max(line, body.mul(0.95)), tip.mul(0.5)).max(run.mul(0.6));
      return vec4(fx.untoneHeld(mix(mix(vec3(0.05, 0.02, 0.07), tint.mul(0.55), run.mul(0.8)), mix(tint, hot, smoothstep(0.55, 1, k).mul(0.55)), max(line, tip))), a.mul(seen).mul(alpha));
    })();
    return m;
  }
  /** Armageddon's strip (MAT_Cashew_UltimateDecal) and its squares (TEX_ScanSquare), drawn whole from the clock: metres along and across in the uv.
   *  It unrolls in 1.36 s, chevrons run along it over cracked crystal; where the fire has passed it fades. */
  function tejoStripMaterial(decal, square) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), clock = userData('clock', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const P = TEJO.strip, st = meshUV(), x = st.x, y = st.y, end = clock.div(1.355).mul(P.long);
      Discard(x.greaterThan(end));
      const k = vec2(x.div(12), y.div(12).add(0.5)), arrows = texture(decal, k.sub(vec2(clock.mul(0.11), 0))).r, facets = texture(decal, k.mul(1.2)).g, cracks = texture(decal, k.mul(1.2)).b;
      const side = float(P.half).sub(abs(y)), ends = min(x, float(P.long).sub(x)), edge = smoothstep(0.16, 0.22, min(side, ends)).oneMinus(), tip = smoothstep(0, 1.4, end.sub(x)).oneMinus().mul(step(clock, 1.36));
      const n = floor(x.div(2)), since = clock.sub(P.show / 1000).sub(n.mul(P.step / 1000)), over = smoothstep(1.1, 1.55, since), q = vec2(fract(x.div(2)), fract(y.div(2.25).add(0.5))), grow = clamp(since.div(0.1), 0.02, 1), z = q.sub(0.5).div(grow).add(0.5);
      const box = texture(square, z.clamp(0.002, 0.998)).level(0), inside = step(abs(z.x.sub(0.5)), 0.5).mul(step(abs(z.y.sub(0.5)), 0.5)), due = step(0, since).mul(smoothstep(0.35, 0.55, since).oneMinus()), sq = max(smoothstep(0.2, 0.5, box.r), smoothstep(0.2, 0.5, box.g).mul(step(0.08, since))).mul(inside).mul(due);
      const line = max(max(smoothstep(0.3, 0.6, arrows), edge), max(tip.mul(0.8), sq)), body = facets.mul(1.1).add(0.2), a = max(line, max(cracks.mul(0.6), body.mul(0.55).add(0.18)));
      const c = mix(mix(tint.mul(0.42).add(vec3(0.03, 0.005, 0.04)), tint.mul(0.95), max(body.mul(0.75), cracks.mul(0.8))), mix(tint, hot, max(sq, tip).max(smoothstep(0.7, 1, arrows).mul(0.6))), line);
      return vec4(fx.untoneHeld(c), a.mul(mix(float(1), float(0.12), over)).mul(alpha));
    })();
    return m;
  }
  /** A fire jet (TEX_PolySmokeJet, 8 by 2, hard-edged): yellow and orange in black crystal; the enemy's in red. */
  function tejoJetMaterial(jet) {
    const m = fx.overlay();
    const cell = userData('cell', 'vec4'), foe = userData('foe', 'float'), heat = userData('heat', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.01, 0.99), pic = texture(jet, cell.xy.add(q.mul(cell.zw)));
      const g = dot(pic.rgb, vec3(0.4, 0.45, 0.15)), own = pic.rgb.mul(heat), red = mix(vec3(0.1, 0.01, 0.04), mix(vec3(1, 0.14, 0.1), vec3(1, 0.85, 0.7), smoothstep(0.55, 1, g.mul(heat))), smoothstep(0.04, 0.3, g.mul(heat)));
      return vec4(fx.untoneHeld(min(mix(own, red, foe), vec3(0.98))), smoothstep(0.35, 0.6, pic.a).mul(alpha));
    })();
    return m;
  }

  // The pieces.
  const tjCard = (key, placed, tint, alpha, cols, rows, f, more = {}) => pxGlow(key, placed, tint, alpha, more, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  const tjTool = (key, turned, s, at, lamp, { hot = 0, lit = 1 } = {}) => fdPut(key, turned, s, at, { lamp, hot, lit });
  /** A chip of his: gold, then its last colour, one of four flat shapes, never smaller than a few pixels. */
  function tjChip(at, size, l, rot, late = TJ_OWN.ember) {
    const w = size * fx.grown(size, 5, at, 5); if (l < 0 || l >= 1) return;
    tjCard('tjFlake', pxFacing(at, w, w, rot, 0.05), l < 0.12 ? [1, 0.95, 0.7] : mixv(TJ_OWN.chip, late, clampJ((l - 0.12) / 0.3, 0, 1)), Math.min(1, (1 - l) * 2.5), 2, 2, Math.floor(rot * 7) % 4);
  }
  /** Chips thrown from a ball of `from` metres, slowed by the air. */
  function tjBurst(at, ms, seed, count, { from = 0.5, speed = 8, drag = 6, size = 0.4, life = [450, 800], delay = 0, low = -0.2, late } = {}) {
    for (let i = 0; i < count; i++) {
      const own = lerp(life[0], life[1], rnd(seed, i + 10)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 40, low), p = add3(at, mul3(d, from + speed * lerp(0.5, 1, rnd(seed, i + 70)) * (1 - Math.exp(-drag * s)) / drag)); p[2] = Math.max(p[2] - 1.5 * s * s, at[2] - 0.6);
      tjChip(p, size * lerp(1, 0.25, l), l, rnd(seed, i + 100) * 6.283 + s * 6, late);
    }
  }
  /** The spiky flash (Cashew_E_RadialSpikes_TFX): opens fast to `wide` metres, eaten away by six tenths of its life. */
  function tjSpikes(at, l, wide, look, turn, lift = 0.6) {
    if (l < 0 || l >= 0.62) return;
    const w = wide * omKeys([[0, 0.1], [0.14, 0.42], [0.3, 0.68], [0.6, 1]], l);
    tjCard('tjSpike', pxFacing(at, w, w, turn, lift), l < 0.16 ? look.hot : mixv(look.hot, look.main, clampJ((l - 0.16) / 0.2, 0, 1)), l < 0.3 ? 1 : 1 - (l - 0.3) / 0.32, 1, 1, 0);
  }
  /** Streaks and cones rushing in to `at` from a ball of `from` metres. */
  function tjRush(at, ms, end, seed, from, look, size = 1) {
    if (ms < 0 || ms >= end) return;
    const n = Math.floor(ms / 9);
    for (let i = Math.max(0, n - 13); i <= n; i++) { const l = (ms - i * 9) / 118; if (l < 0 || l >= 1) continue; const d = kyDir(seed, i + 300, -0.15), p = add3(at, mul3(d, from * (1 - l) * lerp(0.7, 1, rnd(seed, i + 500)))); kyStrip('tjStreak', p, d, 0.9 * size, 0.2 * size, look.flash, Math.min(1, l * 5)); }
    const c = Math.floor(ms / 45);
    for (let i = Math.max(0, c - 5); i <= c; i++) { const l = (ms - i * 45) / 260; if (l < 0 || l >= 1) continue; kyStrip('tjCone', at, kyDir(seed, i + 700, 0), lerp(3, 4.6, rnd(seed, i + 720)) * size, 0.65 * size * (1 - l * 0.6), look.glow, 0.45 * (1 - l)); }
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

  /** How far the drone has run at each row of its way, for its legs, and whether it is off the floor there. */
  function tjWay(g) {
    if (g.way) return g.way;
    let s = 0;
    return (g.way = g.path.map((r, i) => {
      if (i) s += Math.hypot(r[1] - g.path[i - 1][1], r[2] - g.path[i - 1][2]);
      const h = stage.ground(r[1], r[2]), up = Number.isFinite(h) ? r[3] - 0.6 - h : 0;
      return { s, up: up > 0.3 && up < 3.5 };
    }));
  }
  /** Stealth Drone: thrown, it runs on Tejo's word, half hidden; set off, it hops and hangs for a quarter of a second drawing light in, then its ring
   *  runs out to 16 m, seen through the walls, and silences who has no wall in between. Shot or out of time, it only bursts. */
  function drawStealthDrone3d(g) {
    const t = now.t, look = TJ_SIDE[g.side], seed = seedOf(`tejo:${g.effect}`), P = TEJO.drone; if (t < g.launch) return;
    drawSuppressed(g.suppressed, t, P.last);
    if (t < g.end) {
      const rows = g.path; let i = 0; while (i < rows.length - 2 && rows[i + 1][0] <= t) i++;
      const a = rows[i], b = rows[Math.min(i + 1, rows.length - 1)], f = b[0] > a[0] ? clampJ((t - a[0]) / (b[0] - a[0]), 0, 1) : 0, p = [1, 2, 3].map(k => lerp(a[k], b[k], f)), yaw = a[4] + (((b[4] - a[4] + 540) % 360) - 180) * f;
      const way = tjWay(g), s = lerp(way[i].s, way[Math.min(i + 1, way.length - 1)].s, f), air = way[i].up || t - g.launch < 330, set = g.set ? t - g.set : -1, k = fx.grown(0.72, 26, p, 3.2);
      const hidden = clampJ((t - g.launch - 1000) / 900, 0, 1) * (set < 0 ? 1 : 1 - clampJ(set / 120, 0, 1)), feet = add3(p, [0, 0, -0.6]), swell = set > 155 ? 1 + 0.12 * (set - 155) / 250 : 1;
      const m = fdPut('tjDrone', unrealAxes([0, yaw, 0]), 0.01 * k * swell, feet, { edge: mixv(look.rim, TJ_OWN.hide, hidden * 0.75), skin: TJ_OWN.hide, gone: 0.3 * hidden, lamp: set >= 0 ? 1.25 : 1 });
      kjPose(m, ['run', (air || set >= 0 ? (set >= 0 ? 6 : 4) : 23 + ((s / P.stride) % 1) * 6) / 31, false]);
      const floor = stage.ground(p[0], p[1]), low = Number.isFinite(floor) && floor < feet[2] + 0.4 && feet[2] - floor < 4 ? [p[0], p[1], floor] : feet;
      fdShadow(low, 0.62 * k, [0.02, 0.02, 0.03], 0.6);
      if (set >= 0) {
        const from = add3(feet, [0, 0, 0.45 * k]);
        let l = set / 650; if (l < 1) { pxGlow('tjRing', pxFlat(low, 2 * omKeys([[0, 0.15], [0.27, 0.64], [1, 0.9]], l) * Math.sqrt(k)), TJ_OWN.smoke, 0.8 * (1 - l), { at: 0, gone: l * 0.4 }); tjCard('tjPlume', pxStanding(low, 1.1 * k, 1.9 * k), [0.95, 0.72, 0.42], 0.75 * (1 - l), 1, 1, 0); }
        tjRush(from, set - (g.end - g.set - 250), 250, seed, 3.2 * Math.sqrt(k), look); pxGlow('pxSoft', pxFacing(from, 1.6 * k, 1.6 * k, 0, 0.3), look.glow, 0.5 * clampJ((set - 100) / 250, 0, 1));
      }
      return;
    }
    const ms = t - g.end, at = g.at, floor = stage.ground(at[0], at[1]), foot = Number.isFinite(floor) && Math.abs(floor - at[2]) < 3 ? floor : at[2] - 0.6; if (ms >= 1100) return;
    if (g.how !== 'pulse') {
      let l = lifeOf(ms, 0, 800); tjSpikes(at, l, 5.3, look, seed); tjBurst(at, ms, seed, 10, { delay: 100, size: 0.45, speed: 9 });
      l = lifeOf(ms, 60, 500); if (l >= 0) pxGlow('pxSoft', pxFacing(at, 4, 4, 0, 0.4), [6, 2.2, 0.6], 0.8 * Math.sin(Math.PI * l));
      for (let i = 0; i < 4; i++) { l = lifeOf(ms, i ? 100 : 40, lerp(600, 900, rnd(seed, i + 5))); if (l < 0) continue; const d = kyDir(seed, i + 15, 0), w = lerp(1.2, 2.2, easeOut3(l)); tjCard('tjPuff', pxFacing(add3(at, add3(mul3(d, 0.9 * easeOut3(l)), [0, 0, 0.6 * l])), w, w, rnd(seed, i + 25) * 6.283, 0.2), mixv([0.95, 0.62, 0.34], [0.34, 0.25, 0.22], Math.min(1, l * 1.8)), 0.95 * (1 - l * l), 2, 2, i); }
      for (let i = 0; i < 12; i++) { l = lifeOf(ms, 60, lerp(250, 650, rnd(seed, i + 205))); if (l < 0) continue; const s = l * 0.5, d = kyDir(seed, i + 215, 0.1), v = add3(mul3(d, 9), [0, 0, -16 * s]); kyStrip('tjStreak', add3(at, add3(mul3(d, 9 * s), [0, 0, -8 * s * s])), normJ(v), 0.7 * (1 - l), 0.1, [9, 4.5, 1.6], 1 - l); }
      return;
    }
    // The pulse, its front on the floor and in the air, and what is thrown out with it.
    const r = P.reach * Math.min(ms / P.spread, 1), a = omKeys([[0, 1], [222, 0.95], [428, 0.6], [600, 0.25], [700, 0]], ms);
    if (ms < 700 && r > 0.05) {
      fdPut('tjPulse', FLAT, [r, r, P.tall * 2], add3(at, [0, 0, -P.tall]), { tint: look.main, hot: look.hot, deep: look.deep, alpha: a, clock: t / 1000, size: r });
      stage.mark({ at: [at[0], at[1], foot], r, tint: look.deep, alpha: 0.7 * a, width: 0.1, trail: 4.5 }); stage.mark({ at: [at[0], at[1], foot], r, tint: look.line, alpha: a, width: 0.3, trail: 0.8 });
    }
    tjSpikes(at, lifeOf(ms, 0, 500), 5.3, look, seed, 1); let l = lifeOf(ms, 30, 500); if (l >= 0) pxGlow('pxSoft', pxFacing(at, 6, 6, 0, 0.8), look.glow, 0.55 * (1 - l));
    tjBurst(at, ms, seed, 9, { delay: 100, from: 2, size: 0.4, speed: 9 });
    for (let i = 0; i < 10; i++) { l = lifeOf(ms, 50, lerp(300, 500, rnd(seed, i + 405))); if (l >= 0) kyStrip('tjCone', at, kyDir(seed, i + 415, 0.02), lerp(8, 15, rnd(seed, i + 425)), 0.85, look.glow, 0.4 * (1 - l)); }
    for (let i = 0; i < 44; i++) {
      const born = i / 44 * 480; l = lifeOf(ms, born, lerp(310, 620, rnd(seed, i + 505))); if (l < 0) continue;
      const d = kyDir(seed, i + 515, -0.05), q = add3(at, mul3(d, omKeys([[0, 4.4], [250, 12.5], [480, 16]], born) + 1.2 * easeOut3(l))); d[2] = 0; q[2] = Math.max(at[2] - 0.3, Math.min(q[2], at[2] + 5));
      const w = 0.55 * omKeys([[0, 0.7], [0.4, 0.94], [1, 0.09]], l); tjCard('tjShard', pxFacing(q, w, w, rnd(seed, i + 525) * 6 + l * 5, 0.05), l < 0.25 ? look.hot : look.main, 1 - l * l, 2, 2, i % 4);
    }
  }

  /** Which way the surface looks that a grenade sits on. */
  function tjFace(g) {
    if (g.face) return g.face;
    const d = g.track[g.track.length - 1].slice(4, 7), back = mul3(d, -1), face = stage.nearestFace(g.at, 0.35, add3(g.at, mul3(back, 0.4)));
    return (g.face = { n: face ? face.n : back });
  }
  /** Special Delivery: the canister flies nearly straight behind a ribbon of smoke, sticks where it lands (or on the second touch), draws light in for
   *  eight tenths of a second under a dome of its true reach, and goes off. */
  function drawDelivery3d(g) {
    const t = now.t, look = TJ_SIDE[g.side], seed = seedOf(`tejo:${g.effect}`), P = TEJO.nade; if (t < g.launch) return;
    drawConcussed(g.who, t);
    // The smoke behind it, its chips.
    if (t < g.stuck + 600 && g.track.length > 1) {
      const tip = Math.min(t, g.stuck), from = Math.max(g.launch, t - 600);
      if (tip > from + 8) {
        const points = [], halves = [];
        for (let i = 0; i <= 24; i++) { const q = pathAt(g.track, lerp(tip, from, i / 24)); points.push(q); halves.push(0.11 * lerp(0.8, 1.4, i / 24) * fx.grown(0.11, 4, q, 6)); }
        fx.ribbon('tjSmoke', points, halves, { head: [1, 0.9, 0.6], mid: [1, 0.5, 0.1], tail: [0.24, 0.2, 0.5], alpha: 1, clock: 0.3 + (g.launch % 997) / 100 });
      }
      for (let i = Math.max(0, Math.floor((t - g.launch - 400) / 22)); i <= (t - g.launch) / 22; i++) { const born = g.launch + i * 22; if (born > g.stuck) break; const l = (t - born) / lerp(150, 400, rnd(seed, i + 5)); if (l < 1) tjChip(add3(pathAt(g.track, born), mul3(kyDir(seed, i + 25), 0.12 + 0.3 * l)), 0.17 * (1 - l), l, i); }
    }
    if (t < g.blast) {
      const { p, d } = boltAt(g, Math.max(t, g.track[0][0])), k = fx.grown(0.4, 20, p, 5), on = t - g.stuck, w = on - P.wind, out = on < 0 ? mul3(d, -1) : tjFace(g).n, x = normJ(crossJ(Math.abs(out[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], out)), at = on < 0 ? add3(p, mul3(d, 0.3)) : g.at;
      tjTool('tjNade', [x, crossJ(out, x), out], 0.01 * k, at, look.foe ? [1, 0.3, 0.2] : [1, 0.6, 0.15], { lit: on < 0 ? 1 : 1.3 + 0.7 * Math.sin(on / 40) });
      const core = add3(at, mul3(out, 0.4 * k));
      if (on < 0) { const n = Math.floor(t / 45); kyStrip('tjFlame', core, out, 1.4, 0.3 * k ** 0.5, [10, 5, 1.6], 0.9); pxGlow('pxStar', pxFacing(core, 1.1 * k ** 0.5, 0.9 * k ** 0.5, 0, 0.1), [6, 2.6, 0.9], 0.6 + 0.3 * rnd(seed, n)); }
      else {
        tjSpikes(core, lifeOf(on, 0, 500), 1.9, look, seed, 0.2); tjBurst(core, on, seed, 6, { from: 0.2, speed: 6, drag: 10, size: 0.22, life: [250, 450] });
        if (w > 0) {
          pxGlow('pxSoft', pxFacing(core, 2.4, 2.4, 0, 0.3), look.glow, 0.5 * clampJ(w / 300, 0, 1)); tjRush(core, w, g.blast - g.stuck - P.wind, seed + 3, 4.6, look, 1.25);
          const l = (w - P.dome) / Math.max(g.blast - g.stuck - P.wind - P.dome, 1);
          stage.mark({ at: g.at, r: P.reach * clampJ(w / 200, 0.02, 1), tint: look.mark, alpha: clampJ(w / 150, 0, 1), width: 0.2, trail: 1.2, fill: 0.1, web: 0.35, sphere: 1 });
          if (l > 0) { const c = { foe: look.foe, foot: -1e4, heat: 0.5 * Math.max(0, 1 - l * 6), open: 1 }; fdPut('tjDome', FLAT, 0.01 * P.reach, g.at, { ...c, alpha: 0.62 * clampJ(l * 6, 0, 1) }); fdPut('tjDomeIn', FLAT, 0.01 * P.reach * 0.98, g.at, { ...c, alpha: 0.4 * clampJ(l * 4, 0, 1) }); }
        }
      }
      if (g.bounce) for (const b of g.bounces) { const ms = t - b[0]; if (ms >= 0 && ms < 500) { const at = b.slice(1, 4); tjSpikes(at, ms / 500, 2.6, look, seed + b[0], 0.2); tjBurst(at, ms, seed + 9, 7, { from: 0.3, speed: 7, drag: 9, size: 0.3, life: [250, 450] }); } }
      return;
    }
    const ms = t - g.blast, at = g.at; if (ms >= 1000) return;
    // Dark first, then the light.
    let l = lifeOf(ms, 0, 650);
    if (l >= 0) { fdBacking(at, 6 * omKeys([[0, 0.32], [0.14, 0.66], [0.2, 0.95], [1, 1]], l), [0.03, 0.02, 0.05], 0.9 * omKeys([[0, 0.5], [0.16, 0.97], [0.51, 0.74], [1, 0]], l)); stage.mark({ at, r: P.reach, tint: [0.05, 0.03, 0.07], alpha: 0.8 * omKeys([[0, 0.6], [0.13, 1], [0.8, 0.5], [1, 0]], l), width: 0.1, trail: P.reach, fill: 0.6, sphere: 1 }); }
    l = lifeOf(ms, 0, 400);
    if (l >= 0) { const v = { foe: look.foe, foot: -1e4, heat: 0.75 * Math.max(0, 1 - l * 8) + 0.12, open: 1, alpha: omKeys([[0, 1], [0.33, 1], [0.53, 0.81], [0.66, 0.38], [1, 0]], l) }; fdPut('tjDomeIn', FLAT, 0.01 * P.reach, at, v); fdPut('tjDome', FLAT, 0.01 * P.reach * 1.02, at, v); stage.mark({ at, r: P.reach, tint: look.line, alpha: v.alpha, width: 0.3, trail: 1.2, sphere: 1 }); }
    l = lifeOf(ms, 0, 650); if (l >= 0) pxGlow('pxSoft', pxFacing(at, 9.5 * omKeys([[0, 0.32], [0.2, 0.55], [0.31, 0.9], [1, 1]], l), 9.5 * omKeys([[0, 0.32], [0.2, 0.55], [0.31, 0.9], [1, 1]], l), 0, 1), look.glow, 0.65 * (1 - l));
    tjSpikes(at, l, 15.5, look, seed, 2);
    for (let i = 0; i < 2; i++) { l = lifeOf(ms, 100, 750); if (l >= 0) { const tip = turnAbout(FLAT, rnd(seed, i + 4) * 6), r = lerp(3.6, 6, easeOut3(l)); fdPut('tjDustRing', tip, [0.0095 * r, 0.0095 * r, 0.036], add3(at, [0, 0, -0.35 + i * 0.25]), { tint: l < 0.2 ? mixv([1, 0.86, 0.6], look.main, l / 0.2) : mixv(look.main, [0.42, 0.36, 0.36], clampJ((l - 0.2) / 0.3, 0, 1)), alpha: 0.85 * (1 - l) }); } }
    tjBurst(at, ms, seed + 5, 18, { from: 2.6, speed: 12, drag: 2.7, size: 0.5, life: [350, 650], low: -0.1 });
  }

  /** The circle a rocket is meant for, on the floor's own heights. */
  const tjTarget = g => tjFloor(g, 'targetGeo', [1, 0, 0], -TEJO.salvo.box, TEJO.salvo.box, TEJO.salvo.box, TEJO.salvo.box / 8, () => g.at[2], (a, b) => [a / TEJO.salvo.box / 2 + 0.5, b / TEJO.salvo.box / 2 + 0.5]);
  /** Where a rocket is at `t`, its last metres straight down to the target. */
  function tjRocketAt(g, t) {
    const last = g.path[g.path.length - 1];
    return t <= g.slam ? pathAt(g.path, t) : lerp3(last.slice(1, 4), g.at, clampJ((t - g.slam) / Math.max(g.landed - g.slam, 1), 0, 1));
  }
  /** Guided Salvo, one rocket: up from Tejo, round the walls to its circle on an orange ribbon, down into the floor; there it goes off three times. */
  function drawSalvo3d(g) {
    const t = now.t, look = TJ_SIDE[g.side], seed = seedOf(`tejo:${g.effect}`), P = TEJO.salvo, ms = t - g.launch, on = t - g.landed; if (ms < 0 || t >= g.close) return;
    // The ribbon: gold, then red, a dark blue tail behind it.
    if (t < g.landed + 800) {
      for (const [key, half, life, from] of [['tjDark', 0.17, 800, 0.35], ['tjRibbon', 0.12, 420, 0]]) {
        const tip = Math.min(t - life * from, g.landed), back = Math.max(g.launch, t - life); if (tip < back + 8) continue;
        const points = [], halves = []; for (let i = 0; i <= 24; i++) { const q = tjRocketAt(g, lerp(tip, back, i / 24)); points.push(q); halves.push(half * fx.grown(half, 4, q, 6)); }
        fx.ribbon(key, points, halves, key === 'tjDark' ? { head: TJ_OWN.navy, mid: TJ_OWN.navy, tail: TJ_OWN.navy, alpha: 0.75, clock: g.launch % 7 } : { head: [1, 0.95, 0.7], mid: look.main, tail: mixv(look.main, look.deep, 0.5), alpha: 1, clock: g.launch % 7 });
      }
      for (let i = Math.max(0, Math.floor((ms - 420) / 17)); i <= ms / 17; i++) { const born = g.launch + i * 17; if (born > g.landed) break; const l = (t - born) / 400; if (l < 0 || l >= 1) continue; const q = add3(tjRocketAt(g, born), mul3(kyDir(seed, i % 991 + 5), 0.1 + 0.25 * l)), w = omKeys([[0, 0.08], [0.08, 0.5], [0.4, 0.2], [1, 0]], l) * fx.grown(0.3, 4, q, 4); tjCard('tjFlake', pxFacing(q, w, w, i * 1.7, 0.03), l < 0.1 ? look.hot : l < 0.3 ? look.main : TJ_OWN.navy, 1, 2, 2, i % 4); }
    }
    const box = tjTarget(g), lift = add3(g.at, [0, 0, 0.05]);
    if (on < 0) {
      const p = tjRocketAt(g, t), q = tjRocketAt(g, t - 24), d = Math.hypot(...sub3(p, q)) > 0.01 ? normJ(sub3(p, q)) : [0, 0, 1], k = fx.grown(0.48, 18, p, 4), side = normJ(crossJ([0, 0, 1], Math.abs(d[2]) > 0.98 ? [1, 0, 0] : d));
      tjTool('tjRocket', [d, side, crossJ(d, side)], P.nose * k, p, look.foe ? [1, 0.3, 0.2] : [1, 0.6, 0.2], { lit: 0 });
      const tail = sub3(p, mul3(d, 0.2 * k)); kyStrip('tjFlame', tail, mul3(d, -1), 0.9 * k ** 0.5, 0.35 * k ** 0.5, [12, 7, 1.5], 0.95); pxGlow('pxSoft', pxFacing(tail, 1 * k ** 0.5, 1 * k ** 0.5, 0, 0.1), look.glow, 0.8);
      // The circle draws itself, a sphere of light round it at first, where the walls cut it lit up as the rocket nears.
      pxShape('tjTarget', box, tjColours(look, 'target', { alpha: 1, drawn: clampJ(ms / 750, 0, 1), solid: 0, beat: 0 }), lift);
      stage.mark({ at: g.at, r: P.ring, tint: look.mark, alpha: 0.35 + 0.4 * clampJ(ms / (g.landed - g.launch), 0, 1), width: 0.12, trail: 0.9, sphere: 1 });
      if (ms < 1500) fdPut('tjDome', FLAT, 0.01 * P.ring, g.at, { foe: look.foe, foot: g.at[2] - 0.3, heat: 0, open: 1, alpha: 0.42 * omKeys([[0, 0], [0.15, 0.7], [0.6, 1], [1, 0]], ms / 1500) });
      return;
    }
    const end = g.blasts[g.blasts.length - 1] ?? g.landed + 2860, fade = t < end ? 1 : 1 - clampJ((t - end) / 250, 0, 1);
    if (fade > 0) {
      const next = g.blasts.find(b => b > t), last = [...g.blasts].reverse().find(b => b <= t) ?? g.landed, beat = next ? clampJ((t - last) / (next - last), 0, 1) : 0;
      pxShape('tjTarget', box, tjColours(look, 'target', { alpha: fade, drawn: 1, solid: clampJ(on / 200, 0, 1), beat }), lift); stage.mark({ at: g.at, r: P.ring, tint: look.mark, alpha: 0.8 * fade, width: 0.16, trail: 1, sphere: 1 });
      if (t < end) {
        const k = fx.grown(0.48, 22, g.at, 4), spin = rnd(seed, 3) * 6.283, c = Math.cos(spin), s = Math.sin(spin);
        tjTool('tjRocket', [[0, 0, -1], [c, s, 0], [s, -c, 0]], P.nose * k, add3(g.at, [0, 0, 0.3 * k]), look.foe ? [1, 0.3, 0.2] : [1, 0.6, 0.2], { lit: 0, hot: next ? 0.8 * smoothJ(0.72, 1, beat) : 0 });
        const b = (t - g.landed) % 330 / 250; if (b < 1) pxGlow('pxStar', pxFacing(add3(g.at, [0, 0, 0.5 * k]), 1.5 * k ** 0.5, 1.5 * k ** 0.5, 0, 0.2), look.flash, 0.9 * (1 - b));
        if (next && beat > 0.7) pxGlow('pxSoft', pxFacing(add3(g.at, [0, 0, 0.3]), 3, 3, 0, 0.4), look.glow, 0.7 * smoothJ(0.7, 1, beat));
      }
    }
    for (const b of g.blasts) if (t >= b && t < b + 900) tjBlast(g.at, t - b, look, seed + b % 1000, P);
  }
  /** A look's colours as the vectors a shape's own values need, made once. */
  const tjColours = (look, key, more) => Object.assign((look['v' + key] ??= { tint: new THREE.Vector3(...look.mark), hot: new THREE.Vector3(...look.hot) }), more);
  function tjBlast(at, ms, look, seed, P) {
    let l = lifeOf(ms, 0, 350); if (l >= 0) fdBacking(add3(at, [0, 0, 0.4]), 3.6, [0.03, 0.015, 0.05], 0.8 * (1 - l));
    if (ms < 420) stage.mark({ at, r: P.ring * clampJ(ms / 260, 0.05, 1), tint: look.hot, alpha: 1 - ms / 420, width: 0.35, trail: 2.5, fill: 0.2 });
    l = lifeOf(ms, 25, 400); if (l >= 0) fdPut('tjSkirt', FLAT, [0.01 * lerp(3.8, 5.4, l), 0.01 * lerp(3.8, 5.4, l), 0.0269 * lerp(1.38, 0.69, l) / 1.38], at, { tint: l < 0.3 ? look.hot : mixv(look.main, look.deep, l), alpha: 0.85 * (1 - l) });
    l = lifeOf(ms, 0, 640); if (l >= 0) { const r = 2.25 * omKeys([[0, 0.5], [0.1, 1.28], [0.23, 1.96], [0.5, 2.01], [1, 2.05]], l), h = 0.22 * omKeys([[0, 0.3], [0.1, 1.24], [0.23, 2.5], [0.5, 3.04], [1, 4]], l); fdPut('tjRingHard', FLAT, [r / 99.8, r / 99.8, h / 19.6 * 1.6], add3(at, [0, 0, h * 0.7]), { foe: look.foe, alpha: 1, heat: 0.62 * (1 - l) + 0.1, gone: omKeys([[0, 0], [0.3, 0.12], [1, 0.95]], l) }); }
    l = lifeOf(ms, 0, 400); if (l >= 0) { const r = 0.75 * omKeys([[0, 0.25], [0.1, 0.4], [0.34, 1.01], [1, 1.1]], l); fdPut('tjStar', turnAbout(FLAT, l + seed), r / 17, add3(at, [0, 0, 0.4]), { foe: look.foe, alpha: 1 - l, heat: 0.35, gone: 0 }); }
    l = lifeOf(ms, 0, 700); tjSpikes(add3(at, [0, 0, 0.5]), l, 11.5, look, seed, 1.2); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(at, [0, 0, 0.5]), 7, 7, 0, 0.8), look.glow, 0.7 * (1 - l) ** 2);
    l = lifeOf(ms, 0, 700); if (l >= 0) { const w = 8.55 * omKeys([[0, 0.1], [0.19, 0.71], [0.3, 1.29], [1, 1.5]], l); pxGlow('tjShock', pxFacing(at, w, w, seed, 0.8), look.foe ? [0.9, 0.5, 0.48] : [1, 0.86, 0.62], 0.55 * (1 - l) ** 1.5); }
    tjBurst(add3(at, [0, 0, 0.4]), ms, seed, 14, { from: 0.8, speed: 13, drag: 4, size: 0.42, life: [300, 750], low: 0, late: TJ_OWN.ash });
  }

  /** Armageddon: the strip rolls out over the floor, 32 by 12 m; after 2.75 s a wall of fire jets four steps deep walks it from its near end, a step
   *  each quarter of a second, each step going off four times. */
  function drawArmageddon3d(g) {
    const t = now.t, look = TJ_SIDE[g.side], seed = seedOf(`tejo:${g.effect}`), P = TEJO.strip, ms = t - g.launch; if (ms < 0 || ms > 8300) return;
    const w = g.yaw * DEG, dir = [Math.sin(w), Math.cos(w), 0], across = [-dir[1], dir[0], 0], tops = g.steps.map(s => s.z ?? g.at[2]);
    const height = a => { const n = clampJ(a / 2 - 0.5, 0, 15), i = Math.floor(n); return lerp(tops[i], tops[Math.min(i + 1, 15)], n - i); };
    if (ms < P.off) pxShape('tjStrip', tjFloor(g, 'stripGeo', dir, 0, P.long, P.half, 0.5, height, (a, b) => [a, b]), tjColours(look, 'strip', { clock: ms / 1000, alpha: omKeys([[0, 0.4], [300, 1], [6230, 1], [6450, 0.7], [7000, 0]], ms) }), add3(g.at, [0, 0, 0.05]));
    // Seen from high above a jet would be a line: it leans to the camera.
    const steep = smoothJ(0.72, 0.97, fx.eyeBack.z), up = normJ(add3([0, 0, 1 - 0.45 * steep], mul3(fx.eyeUp.toArray(), 1.1 * steep))), right = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), face = crossJ(right, up);
    g.steps.forEach((s, n) => s.blasts.forEach((b, m) => {
      const on = t - b; if (on < 0 || on > 800) return;
      for (let j = -2; j <= 2; j++) {
        const id = seed + n * 40 + m * 10 + j + 2, own = on - 50 * (1 + rnd(id, 1)), foot = [g.at[0] + dir[0] * (1 + 2 * n) + across[0] * j * 2.25, g.at[1] + dir[1] * (1 + 2 * n) + across[1] * j * 2.25, tops[n]];
        let l = lifeOf(own, 0, lerp(400, 500, rnd(id, 2)));
        if (l >= 0) {
          const tall = lerp(7.5, 12, rnd(id, 3)), wide = lerp(1.9, 2.7, rnd(id, 4)) * lerp(0.6, 1, Math.min(1, l * 2)), i = clampJ(Math.floor(l * 16), 0, 15), u = fx.place(fx.take('tjJet'), axes(mul3(right, wide / 2), mul3(up, tall / 2), face, add3(foot, mul3(up, tall * 0.42)))).userData;
          u.cell.set((i % 8) / 8, Math.floor(i / 8) / 2, 1 / 8, 1 / 2); u.foe = look.foe; u.heat = lerp(1.45, 1, Math.min(1, l / 0.4)); u.alpha = 1 - clampJ((l - 0.75) / 0.25, 0, 1);
        }
        l = lifeOf(own, 0, 300);
        if (l >= 0 && l < 0.6) { const h = 2 * omKeys([[0, 0.4], [0.1, 4], [0.32, 5.8], [0.6, 7]], l), a = l < 0.06 ? l / 0.06 : 1 - (l - 0.06) / 0.54; pxGlow('pxSoft', axes(mul3(right, 0.8), mul3(up, h / 2), face, add3(foot, add3(mul3(up, h * 0.4), mul3(face, 0.2)))), look.glow, 0.45 * a); }
        for (let i = 0; i < 2; i++) { const life = lerp(250, 700, rnd(id, i + 20)); l = lifeOf(own, 0, life); if (l < 0) continue; const x = l * life / 1000, k = (1 - Math.exp(-5 * x)) / 5, q = add3(foot, [(rnd(id, i + 30) - 0.5) * 10 * k, (rnd(id, i + 40) - 0.5) * 10 * k, 0.2 + lerp(6, 34, rnd(id, i + 50)) * k]); tjChip(q, 0.5 * (l < 0.3 ? 1 : 1 - (l - 0.3) / 0.7), l, i * 2.1 + id, TJ_OWN.ash); }
      }
    }));
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  // What other agents have too, his own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxStar')) pool('pxStar', fx.square, phoenixLightMaterial(tex.pxStar, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('kyIcon')) pool('kyIcon', fx.square, kayoIconMaterial(), () => ({ alpha: 1, left: 1, icon: 1, clock: 0, tint: v3() }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  // Tejo: the drone with its run, the canister, the rocket; the pulse's band, the dome, the crystal ring and star, the target, the strip and its jets.
  const [tjNadeM, tjDomeM, tjDomeInM, tjSmokeM, tjRocketM, tjRingM, tjStarM, tjSkirtM] = ['grenade', 'dome', 'domein', 'smokering', 'rocket', 'blastring', 'star', 'skirt'].map(n => models['tejo-' + n]), tjDroneM = models['tejo-drone'];
  const tjSolid = (key, make, looks, data) => fx.pool(key, () => { const [geo, more] = make(), m = twinned(new THREE.Mesh(geo, looks[0]), new THREE.Mesh(geo, looks[1])); Object.assign(m.userData, data(), more); return m; });
  tjSolid('tjDrone', () => { const made = kjRigged(tjDroneM); return [made.geometry, { rigged: made.rigged }]; }, [false, true].map(d => killjoyToolMaterial(tex.tjDroneDF, tex.tjDroneMRAE, tex.tjErode, d)), () => ({ edge: v3(), skin: v3(), gone: 0, lamp: 1 }));
  const tjToolData = () => ({ lamp: v3(), hot: 0, lit: 1 });
  tjSolid('tjNade', () => [tjNadeM.geometry, {}], [false, true].map(d => brimToolMaterial(tex.tjNadeDF, tex.tjNadeDF, d)), tjToolData); tjSolid('tjRocket', () => [tjRocketM.geometry, {}], [false, true].map(d => brimToolMaterial(tex.tjRocketDF, tex.tjRocketDF, d)), tjToolData);
  pool('tjPulse', openCylinder(96), tejoPulseMaterial(tex.tjTris), () => ({ tint: v3(), hot: v3(), deep: v3(), alpha: 1, clock: 0, size: 1 }));
  const tjDomeData = () => ({ foe: 0, alpha: 1, heat: 0, foot: -1e4, open: 1 }), tjHard = () => ({ foe: 0, alpha: 1, heat: 0, gone: 0 }), tjCell = () => ({ tint: v3(), alpha: 1, cell: v4() });
  pool('tjDome', tjDomeM.geometry, tejoDomeMaterial(tex.tjPlates), tjDomeData); pool('tjDomeIn', tjDomeInM.geometry, tejoDomeMaterial(tex.tjPlates), tjDomeData);
  pool('tjRingHard', tjRingM.geometry, tejoCrystalMaterial(tex.tjCrystal, 3), tjHard); pool('tjStar', tjStarM.geometry, tejoCrystalMaterial(tex.tjCrystal), tjHard);
  pool('tjDustRing', tjSmokeM.geometry, tejoSkirtMaterial(tex.tjDust, 'g', 6), () => ({ tint: v3(), alpha: 1 })); pool('tjSkirt', tjSkirtM.geometry, tejoSkirtMaterial(tex.tjJagged, 'r', 6), () => ({ tint: v3(), alpha: 1 }));
  pool('tjTarget', fx.square, tejoTargetMaterial(tex.tjRings, tex.tjCrystal), () => ({ tint: v3(), hot: v3(), alpha: 1, drawn: 1, solid: 0, beat: 0 })); pool('tjStrip', fx.square, tejoStripMaterial(tex.tjStripTex, tex.tjScan), () => ({ tint: v3(), hot: v3(), alpha: 1, clock: 0 }));
  pool('tjJet', fx.square, tejoJetMaterial(tex.tjJets), () => ({ cell: v4(), foe: 0, heat: 1, alpha: 1 }));
  for (const [key, map, channel] of [['tjFlake', tex.tjFlakes, 'g'], ['tjShard', tex.tjFlakes, 'g'], ['tjSpike', tex.tjSpikesTex], ['tjPuff', tex.tjPuffs, 'a'], ['tjPlume', tex.tjDust, 'b'], ['tjShock', tex.tjShapes]]) pool(key, fx.square, killjoyHardMaterial(map, channel), tjCell);
  for (const [key, map] of [['tjStreak', tex.brSoft], ['tjCone', tex.tjBeam], ['tjFlame', tex.tjExhaust]]) pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  pool('tjRing', fx.square, jettRoundMaterial(tex.tjErode, { inner: 0.55, outer: 1, tile: 4, cut: [0.1, 0.4] }), () => ({ tint: v3(), alpha: 1, at: 0, gone: 0 }));
  { const look = brimRibbonMaterial(tex.tjFolds); fx.pool('tjSmoke', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }
  { const look = brimRibbonMaterial(tex.tjFolds); fx.pool('tjRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }
  { const look = brimRibbonMaterial(tex.tjFolds); fx.pool('tjDark', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0 }); return m; }); }

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'armageddon' && !shape.set) { shape.set = true; stepHeights(stage.ground, shape.at, shape.yaw, shape.steps).forEach((z, n) => { shape.steps[n].z = z; }); }
      // (a wall in between keeps the pulse off a player)
      else if (shape.kind === 'stealthdrone' && !shape.seen) { shape.seen = true; shape.suppressed = shape.suppressed.filter(h => inSight(stage.ray, shape.at, h)); }
      if (shape.kind === 'stealthdrone') drawStealthDrone3d(shape);
      else if (shape.kind === 'delivery') drawDelivery3d(shape);
      else if (shape.kind === 'salvo') drawSalvo3d(shape);
      else if (shape.kind === 'armageddon') drawArmageddon3d(shape);
    },
  };
}
