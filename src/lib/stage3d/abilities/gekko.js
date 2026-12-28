// Gekko in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Mosh Pit, Dizzy, Wingman, Thrash and globules
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes gekkoShapes.ts makes out of the replay file. The game's own
// models, movements and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals
// swapped for the app's effects kit (by C:\Claude-tools\map-3d\checks\gen_gekko_app.py), then the app's glue. A change to the page's
// Gekko goes here too. From the game files (13.11):
// Mosh Pit: Mosh bursts, the goo runs 5.7 m over the floor, copies of him swell all over it, three waves of goo at 3.1 to 3.3 s.
// Dizzy: in her bubble 0.6 s after the throw; a blast at each enemy she sees, her goo over their face for 2 s; her body falls.
// Wingman: runs 6.3 m/s; claps and blows a cone of 15 m by 5 m, or plants the spike in four seconds, or his five seconds are over.
// Thrash: runs, leaps, bursts in a dome of 5 m; who is held stands in hooks of plasma for six seconds.
// Globules: the creature's drop with its two eyes in a glass ball, for 20 s, or until Gekko takes it back in 1.5 s.
// The app's own (gekkoMap.js): the bundle has no way for Wingman and Thrash, so theirs is looked for over the walked floor, and the goo's
// floor is flooded from where Mosh lands. The random spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, min, abs, pow, sin, atan, fract, floor, select, dot, normalize, dFdx, dFdy,
  positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { DEG, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, frameAlong, lerp, clampJ, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';
import { netFloor } from './deadlockMap.js';
import { gooSpots, runTrack } from './gekkoMap.js';

/** The pack's models Gekko needs, and the textures by role (Omen's soft disc, Fade's flare, Phoenix's star, Deadlock's strip and KAY/O's blocks too). */
export const GEKKO_MODELS = ['gekko-mosh', 'gekko-clone', 'gekko-dizzy', 'gekko-wingman', 'gekko-thrash', 'gekko-cone', 'gekko-clover', 'deadlock-loop'];
export const GEKKO_ROLES = [
  'gkCells', 'gkDizzyDF', 'gkDizzyFoe', 'gkDizzyMRAE', 'gkWingDF', 'gkWingFoe', 'gkWingMRAE', 'gkThrashDF', 'gkThrashFoe', 'gkThrashMRAE', 'gkMoshDF', 'gkMoshMRAE',
  'gkFaceMask', 'gkMoco', 'gkWorm', 'gkDrop', 'gkSlime', 'gkSplash', 'gkCrown', 'gkIdle', 'gkColumn', 'gkBurst', 'gkFoot', 'gkCrescent',
  'gkSpikes', 'gkZig', 'gkSwirl', 'gkPlasma', 'gkSpray', 'gkHook', 'gkPuff', 'gkSparkle', 'gkTri', 'gkStar', 'gkBang', 'gkBangFoe',
  'gkDark', 'gkDarkMask', 'gkDarkFoe', 'gkCover', 'gkComet', 'gkTiles', 'gkBands', 'gkStripes', 'gkWalls', 'gkFlame', 'gkMarble', 'gkTongues',
  'gkSplat', 'gkInk', 'gkBlobC', 'gkRowC', 'gkEyesC', 'gkBlobE', 'gkRowE', 'gkEyesE', 'gkShapeE', 'gkBlobQ', 'gkRowQ', 'gkEyesQ',
  'gkShapeQ', 'gkBlobX', 'gkRowX', 'gkEyesX', 'gkShapeX', 'omGlowTex', 'fdFlare', 'pxStar', 'dlStrip', 'kyBlocks', 'kyTri',
];
export const GEKKO_KINDS = ['moshpit', 'dizzy', 'wingman', 'thrash', 'globule'];

// The game's colours as the page takes them: an emissive's colour (its brightest channel to 1), in display values.
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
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

/** Gekko's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape; `stage` for the marks on the map's surfaces. */
export function createGekko(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── From the page: the kit he draws with, his materials, his creatures' movements and his draws ─────────────────────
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
  /** Squares for them, `w` by `h` metres whole: facing the eye, standing on the floor turned to the eye, flat on the floor. */
  const pxFacing = (at, w, h, rot = 0, lift = 0.1) => fx.facingSquare(w / 2, h / 2, at, rot, lift);
  function pxFlat(at, w, rot = 0, up = 0.04) {
    const c = Math.cos(rot) * w / 2, s = Math.sin(rot) * w / 2;
    return axes([c, s, 0], [-s, c, 0], [0, 0, 1], add3(at, [0, 0, up]));
  }
  function pxStanding(at, w, h, mirror = 1) {
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    return axes(mul3(across, w / 2 * mirror), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2]));
  }
  /** A light texture on a placed square, in a linear colour above 1 too; `of` picks one picture of a sheet: [columns, rows, which]. */
  function pxGlow(key, placed, tint, alpha, values = {}, of = null) {
    if (!(alpha > 0.0005)) return;
    const u = fx.place(fx.take(key), placed).userData;
    u.tint.set(...tint); u.alpha = alpha; u.foot = -1e4; Object.assign(u, values);
    if (u.cell) { if (of) u.cell.set((of[2] % of[0]) / of[0], Math.floor(of[2] / of[0]) / of[1], 1 / of[0], 1 / of[1]); else u.cell.set(0, 0, 1, 1); }
  }
  function pxGeometry(pos, st, name, extra, idx) {
    const geo = new THREE.BufferGeometry();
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
  /** A pawn on the page from the middle of its body: its feet, how high its cylinder stands (it grows with the zoom), how far to come forward. */
  function pxPawn(mid) {
    const feet = [mid[0], mid[1], mid[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    return { feet, k: Math.sqrt(grow), out: 0.45 * grow + 0.12 };
  }
  /** Their ribbons: a firm core in the team's colour, dying along its length; `blocks`: cut by the tech pattern (the flash's). */
  function kayoRibbonMaterial(pattern) {
    const m = fx.overlay();
    const core = userData('core', 'vec3'), tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), blocks = userData('blocks', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), line = smoothstep(0.2, 0.5, d).oneMinus(), body = smoothstep(0.7, 1, d).oneMinus();
      const cut = mix(float(1), texture(pattern, vec2(st.x.mul(length).mul(0.9).sub(clock.mul(2)), st.y.mul(0.5))).r.mul(0.85).add(0.3), blocks);
      return vec4(fx.untoneHeld(mix(tint, core, line.mul(st.x.oneMinus()))), max(line.mul(0.95), body.mul(0.6)).mul(cut).mul(st.x.oneMinus()).mul(alpha));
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
  /** The ribbon behind something on a track over its last `ms`, `half` metres either side at its head, `end` of that at its tail. */
  function kyTrail(track, t, launch, stop, ms, half, end, values) {
    const tip = Math.min(t, stop), from = Math.max(launch, t - ms);
    if (track.length < 2 || tip < from + 8) return;
    const points = [], halves = []; let length = 0;
    for (let i = 0; i <= 24; i++) {
      const at = lerp(tip, from, i / 24), p = pathAt(track, at); if (i) length += Math.hypot(...sub3(p, points[i - 1]));
      points.push(p); halves.push(half * lerp(1, end, (t - at) / ms) * fx.grown(half, 3, p, 8));
    }
    fx.ribbon('kyRibbon', points, halves, { alpha: 1 - (t - tip) / ms, clock: t / 1000, length, blocks: 0, ...values });
  }
  /** SMO_Q_SpikyDistortion on a spike: its colour, lighter and fainter to its tip. */
  function meddleSpikeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const along = clamp(positionLocal.x.div(6.4), 0, 1);
      const rim = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld)))).oneMinus();
      return vec4(fx.untoneHeld(mix(tint, vec3(1), along.mul(0.5))), clamp(rim.mul(0.6).add(0.35), 0, 1).mul(along.mul(0.6).oneMinus()).mul(alpha));
    })();
    return m;
  }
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
  /** An arc of a ring in its square: from `turn` over `span` of the way round, thin, its tail fading. */
  function killjoyArcMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), turn = userData('turn', 'float'), span = userData('span', 'float'), thick = userData('thick', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), a = fract(atan(p.y, p.x).div(2 * Math.PI).sub(turn));
      Discard(d.greaterThanEqual(1).or(a.greaterThan(span)));
      const line = smoothstep(0, 1, abs(d.sub(thick.oneMinus())).div(thick).oneMinus().clamp(0, 1)), along = a.div(span);
      return vec4(fx.untoneHeld(mix(tint, vec3(1), line.mul(0.35))), line.mul(smoothstep(0, 0.75, along)).mul(smoothstep(0.94, 1, along).oneMinus()).mul(alpha));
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

  const GEKKO = {
    mosh: { r: 5.85, gone: 4000, fade: 500, clones: 1000, pop: 3200 }, dizzy: { r: 0.77, blind: 2000 },
    wing: { floor: 0.57, tall: 1.08, reach: 15, wide: 5 }, thrash: { floor: 0.42, r: 5, held: 6000 }, globule: { r: 0.32, floor: 0.83, stays: 20000, outro: 15000 },
  };
  const GK_SIDE = {
    ally: { foe: 0, edge: [0.02, 0.08, 0.14], team: gameRGB([0.047, 0.261, 1]), deep: [0.03, 0.1, 0.55], line: [0.45, 0.85, 1], glow: [0.05, 0.9, 3.4], dark: [0.02, 0.05, 0.3], pool: [0.82, 1, 0.12], lip: [0.62, 0.95, 0.12], rim: [0.1, 0.42, 0.06], ray: [0.1, 5, 0.6],
      cone: [1, 0.78, 0.06], cone2: [0.3, 0.1, 0.92], dome: [0.42, 0.2, 1], domeLine: [0.62, 0.86, 1], star: [0.25, 0.9, 4] },
    enemy: { foe: 1, edge: [0.16, 0.012, 0.01], team: gameRGB([1, 0.078, 0.078]), deep: [0.5, 0.02, 0.05], line: [1, 0.66, 0.6], glow: [3.6, 0.3, 0.25], dark: [0.26, 0.02, 0.04], pool: [1, 0.2, 0.08], lip: [0.95, 0.16, 0.1], rim: [0.9, 0.05, 0.08], ray: [5, 0.8, 0.1],
      cone: [1, 0.2, 0.08], cone2: [0.75, 0.02, 0.2], dome: [0.95, 0.16, 0.3], domeLine: [1, 0.74, 0.7], star: [4, 0.4, 0.4] },
  };
  // Each creature's own colours: its goo, a lighter one, its triangles (light, above 1), its glow; and its globule's sizes (m).
  const GK_KIN = {
    moshpit: { goo: [0.36, 0.86, 0.1], pale: [0.8, 1, 0.35], tri: [0.8, 3, 0.1], glow: [0.4, 1.7, 0.1], face: 0.65, blob: 0.7 },
    dizzy: { goo: [0.1, 0.62, 1], pale: [0.6, 0.95, 1], tri: [0.2, 2, 4], glow: [0.2, 0.9, 1.8], face: 0.72, blob: 0.65, shape: 0.9 },
    wingman: { goo: [1, 0.8, 0.08], pale: [1, 0.95, 0.5], tri: [3.67, 1.33, 0.3], glow: [2, 1.4, 0.1], face: 0.9, blob: 0.7, shape: 1 },
    thrash: { goo: [1, 0.24, 0.66], pale: [1, 0.72, 0.6], tri: [3.67, 0.5, 0.6], glow: [2, 0.4, 0.9], face: 0.9, blob: 0.7, shape: 0.9 },
  };

  // The materials.
  /** A creature: its own picture (the enemy's differs in the eyes) under the board's light, wet, light coming through its thin edges in
   *  `under`; `gone` 0 (whole) to 1 melts it in drops. */
  function gekkoSkinMaterial(df, foeDF, mrae, cells, under, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const foe = userData('foe', 'float'), gone = userData('gone', 'float'), edge = userData('edge', 'vec3'), lamp = userData('lamp', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), rank = texture(cells, st.mul(2)).level(0).r.mul(0.9).add(0.05);
      Discard(rank.lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), sun = normalize(fx.sun), eye = normalize(cameraPosition.sub(positionWorld)), rim = facingK().oneMinus();
      const light = max(dot(n, sun), 0).mul(0.72).add(n.z.mul(0.18).add(0.36)), mr = texture(mrae, st), look = mix(texture(df, st).rgb, texture(foeDF, st).rgb, foe);
      const wet = pow(max(dot(n, normalize(sun.add(eye))), 0), 48).mul(mr.g.oneMinus()).mul(0.7);
      const c = look.mul(light.mul(1.2).add(0.3)).mul(mr.b.mul(0.5).add(0.5)).add(vec3(...under).mul(pow(rim, 1.8)).mul(mr.r.oneMinus()).mul(0.42)).add(wet);
      return vec4(fx.untone(min(c.mul(lamp), vec3(0.95))).add(edge.mul(pow(rim, 2.5))), 1);
    })();
    return m;
  }
  /** A copy of Mosh: a smooth dome with the game's face mask on it (Channel_packed_texture_bbtov: the belly, the ring of each eye). */
  function gekkoCloneMaterial(mask, cells, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const tint = userData('tint', 'vec3'), rim = userData('rim', 'vec3'), gone = userData('gone', 'float'), pale = userData('pale', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), f = texture(mask, st);
      Discard(texture(cells, st.mul(1.5)).level(0).r.mul(0.9).add(0.05).lessThan(gone));
      if (depth) return vec4(0, 0, 0, 1);
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.6).add(n.z.mul(0.2).add(0.4)), eye = smoothstep(0.3, 0.6, f.b), belly = smoothstep(0.2, 0.7, f.r);
      const c = mix(mix(tint.mul(0.72), tint, belly), vec3(0.98, 0.95, 0.35), pale.mul(0.55).mul(belly));
      const wet = pow(max(dot(n, normalize(normalize(fx.sun).add(normalize(cameraPosition.sub(positionWorld))))), 0), 40).mul(0.55);
      return vec4(fx.untone(min(mix(c.mul(light.mul(0.8).add(0.36)), vec3(0.04, 0.16, 0.3), eye).add(wet), vec3(0.95))).add(rim.mul(pow(facingK().oneMinus(), 2)).mul(0.8)), 1);
    })();
    return m;
  }
  /** Goo from a sheet of pictures: hard-edged, wet, lit at its upper edge and dark at its lower one. `two`: the sheet has its light in green. */
  function gekkoGooMaterial(map, two = false) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.004, 0.996);
      const at = (x, y) => { const s = texture(map, cell.xy.add(q.add(vec2(x, y)).clamp(0.004, 0.996).mul(cell.zw))); return two ? max(s.r, s.g) : s.r; };
      const k = at(0, 0), lit = k.sub(at(-0.02, -0.05)).clamp(0, 1), low = k.sub(at(0.02, 0.05)).clamp(0, 1), own = two ? texture(map, cell.xy.add(q.mul(cell.zw))).g.mul(0.35).add(0.75) : float(1);
      Discard(k.lessThan(0.2));
      const c = mix(tint.mul(tint).mul(0.62), tint, q.y.oneMinus().mul(0.5).add(0.5)).mul(own).mul(low.mul(0.5).oneMinus());
      return vec4(fx.untoneHeld(mix(c, vec3(1), lit.mul(0.5))), smoothstep(0.2, 0.42, k).mul(alpha));
    })();
    return m;
  }
  /** The pool (Aggrobot_PatchTechDecal) on the replay's cells: green goo with a ragged lip, the triangles in the team's colour, out to `front`
   *  metres; `wave`: where the shock runs through it, m from the middle. */
  function gekkoPoolMaterial(tris, cells) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const tint = userData('tint', 'vec3'), lip = userData('lip', 'vec3'), alpha = userData('alpha', 'float'), front = userData('front', 'float'), clock = userData('clock', 'float'), bright = userData('bright', 'float'), wave = userData('wave', 'float');
    const edge = attribute('aPool', 'vec2');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = edge.y, n = texture(cells, p.mul(0.31).add(vec2(clock.mul(0.03), clock.mul(-0.02)))).r, big = texture(cells, p.mul(0.11).add(vec2(0.3, clock.mul(0.015)))).r;
      const inside = min(edge.x, front.sub(r)).add(n.sub(0.62).mul(0.3));
      Discard(inside.lessThan(0.03));
      const tri = max(texture(tris, p.mul(0.55).add(vec2(0, clock.mul(0.03)))).r, texture(tris, p.mul(0.33).add(vec2(clock.mul(-0.02), 0.4))).r), rim = smoothstep(0.06, 0.34, inside).oneMinus();
      const band = smoothstep(0, 0.9, abs(r.sub(wave))).oneMinus(), bubble = smoothstep(0.82, 0.95, n);
      const goo = mix(vec3(0.07, 0.3, 0.05), vec3(0.34, 0.72, 0.1), n.mul(0.6).add(big.mul(0.4)));
      const c = mix(mix(goo, tint, tri.mul(bright.mul(0.6).add(0.3))), lip, rim.mul(0.85));
      return vec4(fx.untoneHeld(mix(c, vec3(1, 1, 0.75), max(band.mul(0.7), bubble.mul(0.22)))), smoothstep(0.03, 0.12, inside).mul(alpha).mul(0.9));
    })();
    return m;
  }
  /** A bubble (Dizzy's plasma, the globule's glass): see-through in the middle, its edge in the team's colour, specks and bands running over it. */
  function gekkoBubbleMaterial(tris, bands) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), deep = userData('deep', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), stir = userData('stir', 'float');
    const n = positionLocal;
    m.positionNode = positionLocal.mul(sin(n.x.mul(5).add(clock.mul(4))).add(sin(n.y.mul(6).sub(clock.mul(3)))).add(sin(n.z.mul(5).add(clock.mul(5)))).mul(stir).add(1));
    m.colorNode = Fn(() => {
      const rim = pow(facingK().oneMinus(), 1.6), speck = max(texture(tris, n.xz.mul(0.9).add(vec2(clock.mul(0.05), 0))).r, texture(tris, n.yz.mul(0.9).add(vec2(0, clock.mul(0.05)))).r);
      const band = texture(bands, vec2(n.x.add(n.y).mul(0.35).add(clock.mul(0.12)), n.z.mul(0.5).add(n.x.mul(0.2)))).r, glint = pow(max(dot(normalize(normalWorld), normalize(normalize(fx.sun).add(normalize(cameraPosition.sub(positionWorld))))), 0), 60);
      const c = mix(mix(deep, tint, rim.mul(1.3).clamp(0, 1)), line, clamp(pow(rim, 3).mul(0.7).add(speck.mul(0.7)).add(band.mul(rim).mul(0.45)), 0, 1));
      return vec4(fx.untoneHeld(mix(c, vec3(1), glint)), clamp(rim.mul(0.95).add(speck.mul(0.4)).add(band.mul(rim).mul(0.3)).add(glint).add(0.07), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Wingman's cone (Aggrobot_Q_BlastExplosion): bands of flame along it over the marbled stripes, gold first, then violet; `gone` eats it. */
  function gekkoConeMaterial(flame, stripes) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), f = texture(flame, vec2(st.x.mul(3), st.y.mul(0.8).add(clock.mul(1.4)))).r, s = texture(stripes, vec2(st.x.mul(2).add(clock.mul(0.3)), st.y.add(clock.mul(0.9)))).r;
      const k = f.mul(0.6).add(s.mul(0.4)), far = smoothstep(0.02, 0.2, st.y);
      Discard(k.lessThan(gone));
      return vec4(fx.untoneHeld(mix(tint, hot, smoothstep(gone, gone.add(0.3), k).oneMinus().mul(0.7).add(s.mul(0.3)))), clamp(k.mul(0.7).add(0.5), 0, 1).mul(far).mul(alpha));
    })();
    return m;
  }
  /** The wedge on the floor as he claps (Aggrobot_Q_Pie_VFX): marbled stripes from its point outwards, a clear edge. */
  function gekkoWedgeMaterial(stripes) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), far = userData('far', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), front = userData('front', 'float');
    m.colorNode = Fn(() => {
      const y = positionLocal.y.mul(0.5).add(0.5), half = y.mul(0.94).add(0.06), x = positionLocal.x.div(half);
      Discard(abs(x).greaterThan(1).or(y.greaterThan(front)));
      const s = texture(stripes, vec2(positionLocal.x.mul(0.5), y.mul(1.5).sub(clock.mul(0.7)))).r, edge = smoothstep(0.88, 0.97, abs(x)), lead = smoothstep(front.sub(0.08), front, y);
      return vec4(fx.untoneHeld(mix(mix(tint, far, smoothstep(0.1, 0.9, y)), vec3(1), max(edge, lead).mul(0.5))), clamp(s.mul(0.45).add(edge.mul(0.7)).add(lead.mul(0.5)).add(0.3), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Thrash's dome (Aggrobot_X_impact_02): marbled, its edge strong, then eaten cell by cell with the walls between the cells last. */
  function gekkoDomeMaterial(stripes, walls) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const n = normalize(positionLocal), around = pxAround(n.y, n.x), up = n.z;
      Discard(up.lessThan(-0.01));
      const w = texture(walls, vec2(around.mul(6), up.mul(1.6))).r, s = texture(stripes, vec2(around.mul(4).add(clock.mul(0.1)), up.sub(clock.mul(0.25)))).r, rim = pow(facingK().oneMinus(), 2);
      Discard(w.lessThan(gone));
      const lip = smoothstep(gone, gone.add(0.14), w).oneMinus().mul(step(0.01, gone));
      return vec4(fx.untoneHeld(mix(tint, line, clamp(rim.mul(0.5).add(s.mul(0.25)).add(lip.mul(0.8)), 0, 1))), clamp(rim.mul(0.75).add(s.mul(0.2)).add(smoothstep(0.55, 0.9, w).mul(0.3)).add(lip.mul(0.5)).add(0.2), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The dome's foot: tongues of goo laid round the circle (Aggrobot_X_GroundDecal). */
  function gekkoTonguesMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length();
      Discard(d.greaterThanEqual(1).or(d.lessThan(0.56)));
      const k = texture(map, vec2(pxAround(p.y, p.x).mul(8).add(clock.mul(0.15)), d.sub(0.56).div(0.44).mul(0.95).add(0.03))).r;
      return vec4(fx.untoneHeld(tint), smoothstep(0.3, 0.6, k).mul(alpha));
    })();
    return m;
  }
  /** A picture with its own colours (`mask`: its shape in another picture's red; else in its own alpha), times `tint`. */
  function gekkoPictureMaterial(map, mask = null) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4');
    m.colorNode = Fn(() => {
      const st = cell.xy.add(vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.004, 0.996).mul(cell.zw)), c = texture(map, st);
      return vec4(fx.untoneHeld(c.rgb.mul(tint)), (mask ? texture(mask, st).r : c.a).mul(alpha).clamp(0, 1));
    })();
    return m;
  }
  /** The drop in a globule with its two eyes: the game's drop through its row of colours, the eyes blinking. The square is the eyes' (`wide`
   *  of them across the drop's). */
  function gekkoDropMaterial(drop, row, eyes, wide) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), blink = userData('blink', 'float'), melt = userData('melt', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), flow = vec2(sin(q.y.mul(9).add(clock.mul(2.3))), sin(q.x.mul(8).sub(clock.mul(2)))).mul(melt.mul(0.05).add(0.012));
      const b = q.sub(0.5).mul(wide).add(0.5).add(flow), s = texture(drop, b.clamp(0.002, 0.998)), inside = step(abs(b.x.sub(0.5)), 0.498).mul(step(abs(b.y.sub(0.5)), 0.498));
      const e = texture(eyes, vec2(q.x, q.y.sub(0.46).div(max(blink, 0.02)).add(0.46)).clamp(0.002, 0.998)), eye = e.a.mul(step(0.03, blink));
      return vec4(fx.untoneHeld(mix(min(texture(row, vec2(s.r.mul(0.96).add(0.02), 0.5)).rgb.mul(1.3), vec3(1)), e.rgb, eye)), max(smoothstep(0.3, 0.6, s.a).mul(inside), eye).mul(alpha));
    })();
    return m;
  }
  /** The creature's shadow as it turns into its globule: its shape with a light edge, going from the outside in. */
  function gekkoShapeMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const s = texture(map, vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).clamp(0.002, 0.998)), k = smoothstep(gone, gone.add(0.08), s.a.add(s.r.mul(0.1)));
      return vec4(fx.untoneHeld(mix(tint.mul(s.r.mul(0.7).add(0.3)), vec3(1), smoothstep(0.75, 0.95, s.r))), k.mul(step(0.02, s.a)).mul(alpha));
    })();
    return m;
  }
  /** Dizzy's goo on a face (Aggrobot_E_splat): the star of goo with inked rings in it, shrinking to its middle as it goes. */
  function gekkoSplatMaterial(high, ink) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), deep = userData('deep', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), h = texture(high, q).r, up = texture(high, q.add(vec2(-0.02, -0.03))).r, out = h.sub(gone);
      Discard(out.lessThan(0));
      const r = texture(ink, q.mul(0.9).add(vec2(0.05, clock.mul(0.05)))), wet = clamp(h.sub(up).mul(5), 0, 1);
      return vec4(fx.untoneHeld(mix(mix(mix(deep, tint, smoothstep(0.02, 0.2, out)), line, r.r.mul(0.55)), vec3(1), wet.mul(0.6))), smoothstep(0, 0.03, out).mul(alpha));
    })();
    return m;
  }

  // What the runners share.
  /** Where a runner is at `t`: its place, the way it faces (degrees), how far it has run and how fast it goes. */
  function gkRun(g, t) {
    const T = g.track;
    if (!g.way) { let d = 0; g.way = T.map((r, i) => (d += i ? Math.hypot(r[1] - T[i - 1][1], r[2] - T[i - 1][2]) : 0)); }
    let lo = 0, hi = T.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T[m][0] <= t) lo = m; else hi = m - 1; }
    const a = T[lo], b = T[Math.min(lo + 1, T.length - 1)], k = b[0] > a[0] ? clampJ((t - a[0]) / (b[0] - a[0]), 0, 1) : 0, back = Math.max(0, lo - 8), yaw = Math.atan2(a[4], a[5]) / DEG;
    return { at: [1, 2, 3].map(i => lerp(a[i], b[i], k)), yaw, run: lerp(g.way[lo], g.way[Math.min(lo + 1, T.length - 1)], k), speed: lo > back ? (g.way[lo] - g.way[back]) / Math.max(a[0] - T[back][0], 1) * 1000 : 0 };
  }
  /** Goo left behind by the metre: tongues along the way, worms and drops, triangles (Aggrobot_Q_gooTrail, Aggrobot_X_idleTrail). */
  const GK_TRAIL = [[2.25, 420, 1.1, 1.9, 'gkMoco', [3, 3], 9, 0.25], [1.6, 420, 0.75, 0.75, 'gkWorm', [4, 4], 16, 0.4], [0.7, 340, 0.24, 0.24, 'gkDrop', [2, 2], 0, 0.3]];
  function gkTrail(g, t, kin, low, seed) {
    const here = gkRun(g, t);
    for (const [every, life, wide, tall, key, sheet, frames, up] of GK_TRAIL) for (let n = Math.floor(here.run / every); n > 0; n--) {
      let lo = 0, hi = g.way.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (g.way[m] < n * every) lo = m + 1; else hi = m; }
      const row = g.track[lo], l = (t - row[0]) / life; if (l >= 1) break; if (l < 0) continue;
      const d = normJ([row[4], row[5], 0]), s = rnd(seed, n), side = (s - 0.5) * 0.7, p = [row[1] - d[0] * (0.5 + l * 1.2) - d[1] * side, row[2] - d[1] * (0.5 + l * 1.2) + d[0] * side, row[3] - low + up + s * 0.3 - l * 0.15], big = lerp(0.7, 1.15, rnd(seed, n + 40)) * fx.grown(wide, 9, p, 2.4);
      if (key === 'gkMoco') kyStrip(key, p, mul3(d, -1), tall * big, wide * big, kin.goo, 1 - l * l, false, [...sheet, Math.min(frames - 1, Math.floor(l * frames))]);
      else pxGlow(key, pxFacing(p, wide * big * (key === 'gkDrop' ? 1 - l * 0.6 : 1), tall * big * (key === 'gkDrop' ? 1 - l * 0.6 : 1), key === 'gkDrop' ? s * 6 : 0, 0.05), key === 'gkDrop' ? kin.pale : kin.goo, 1 - l * l * 0.7, {}, [...sheet, frames ? Math.min(frames - 1, Math.floor(l * frames)) : n % 4]);
    }
    gkTris(here.run, g, t, kin, low, seed);
  }
  function gkTris(run, g, t, kin, low, seed) {
    for (let n = Math.floor(run / 0.8); n > 0; n--) {
      let lo = 0, hi = g.way.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (g.way[m] < n * 0.8) lo = m + 1; else hi = m; }
      const row = g.track[lo], l = (t - row[0]) / 650; if (l >= 1) break; if (l < 0) continue;
      const p = [row[1] + (rnd(seed, n + 80) - 0.5) * 0.8, row[2] + (rnd(seed, n + 120) - 0.5) * 0.8, row[3] - low + 0.2 + rnd(seed, n + 160) * 0.7 + l * 0.3], w = lerp(0.14, 0.34, rnd(seed, n + 200)) * fx.grown(0.24, 6, p, 3) * (1 - l * 0.8);
      pxGlow('gkTri', pxFacing(p, w, w, rnd(seed, n) * 6 + l * 2, 0.1), kin.tri, 1.3 * (1 - l), {}, [2, 2, n % 4]);
    }
  }
  /** Goo thrown from `at`: `count` drops in the creature's colour, slowing and falling. */
  function gkDrops(at, ms, seed, count, kin, v = 4, life = 700, size = 0.2) {
    for (let i = 0; i < count; i++) {
      const own = life * lerp(0.5, 1.1, rnd(seed, i + 300)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 320, 0), p = add3(at, add3(mul3(d, v * lerp(0.5, 1, rnd(seed, i + 340)) * s), [0, 0, -4.9 * s * s])), w = size * lerp(0.5, 1.2, rnd(seed, i + 360)) * fx.grown(size, 5, p, 4) * (1 - l * 0.5);
      pxGlow('gkDrop', pxFacing(p, w, w, i, 0.1), i % 3 ? kin.goo : kin.pale, 1 - l * l, {}, [2, 2, i % 4]);
    }
  }
  /** Goo bursting in one of its sheets, facing the eye, from `at`. */
  const gkBurst = (key, at, w, ms, life, sheet, tint, alpha = 1, rot = 0, lift = 0.3) => { const l = lifeOf(ms, 0, life), n = sheet[0] * sheet[1]; if (l >= 0) pxGlow(key, pxFacing(at, w, w, rot, lift), tint, alpha * (l > 0.7 ? (1 - l) / 0.3 : 1), {}, [...sheet, Math.min(n - 1, Math.floor(l * n))]); };
  /** The same standing on the floor. */
  const gkStand = (key, at, w, h, ms, life, sheet, tint, mirror = 1) => { const l = lifeOf(ms, 0, life), n = sheet[0] * sheet[1]; if (l >= 0) pxGlow(key, pxStanding(at, w, h, mirror), tint, l > 0.75 ? (1 - l) * 4 : 1, {}, [...sheet, Math.min(n - 1, Math.floor(l * n))]); };
  const gkBody = (look, gone = 0, lamp = 1) => ({ foe: look.foe, edge: look.edge, gone, lamp });
  /** A ring that faces the eye. */
  const gkRing = (at, r, tint, alpha, thick = 0.09, turn = 0, span = 1) => { if (alpha > 0.004 && r > 0.01) kjPut('gkArc', pxFacing(at, r * 2, r * 2, 0, 0.3), { tint, alpha, turn, span, thick }); };

  // Mosh Pit.
  /** How far the goo has come at `ms` after the landing: from when the replay says each spot joined it. */
  function gkFront(g, ms) {
    if (!g.fronts) { let far = 0; const rows = g.spots.map(([t, x, y]) => [t, Math.hypot(x - g.at[0], y - g.at[1]) + 1.1]).sort((a, b) => a[0] - b[0]); g.fronts = [[60, 0.3]]; for (const [t, d] of rows) { far = Math.max(far, d); const last = g.fronts[g.fronts.length - 1]; if (last[0] === t) last[1] = far; else g.fronts.push([t, far]); } g.fronts.push([(rows.length ? rows[rows.length - 1][0] : 600) + 200, GEKKO.mosh.r + 1.5]); }
    return omKeys(g.fronts, ms);
  }
  /** Mosh flies and bursts; the pool spreads over its cells; his copies swell all over it; three waves of goo at 3.1, 3.2 and 3.3 s; it fades. */
  function drawMoshPit3d(g) {
    const t = now.t, look = GK_SIDE[g.side], kin = GK_KIN.moshpit, seed = seedOf(`gekko:${g.effect}`), M = GEKKO.mosh, ms = t - g.launch;
    if (ms < 0) return;
    if (g.track?.length > 1) kyTrail(g.track, t, g.launch, g.landed, 420, 0.2, 0.1, { tint: [0.3, 0.8, 0.12], core: [0.86, 1, 0.5] });
    if (t < g.landed) {
      const p = pathAt(g.track, t), d = sub3(pathAt(g.track, t + 20), p), f = unrealAxes([Math.sin(ms / 130) * 22 - ms * 0.35, Math.atan2(d[0], d[1]) / DEG, 0]), grow = fx.grown(0.2, 13, p, 5), sq = 1 + 0.12 * Math.sin(ms / 55);
      fdPut('gkMosh', f, [0.014 * grow * sq, 0.014 * grow / Math.sqrt(sq), 0.014 * grow / Math.sqrt(sq)], p, gkBody(look));
      for (let i = 0; i < 12; i++) { const own = 380, at = ms + i * 32, l = (at % own) / own, born = t - l * own; if (born < g.launch) continue; const q = pathAt(g.track, born), w = (i % 2 ? 0.13 : 0.16) * grow * (1 - l * 0.6), a = rnd(seed, i + Math.floor(at / own) * 7) * 6.28; pxGlow(i % 2 ? 'gkTri' : 'gkDrop', pxFacing(add3(q, [Math.cos(a) * 0.12, Math.sin(a) * 0.12, -l * l * 0.35]), w, w, a, 0), i % 2 ? (look.foe ? [3, 0.3, 0.1] : kin.tri) : kin.goo, 1 - l, {}, [2, 2, i % 4]); }
      return;
    }
    const at = g.at, z = t - g.landed, s = z / 1000;
    // The landing: two crowns, blobs, a ring.
    gkStand('gkCrown', at, 2.4, 2.9, z, 900, [4, 4], [0.12, 0.62, 0.14]); gkStand('gkCrown', at, 3, 2, z - 60, 900, [4, 4], [0.5, 0.86, 0.12], -1); gkDrops(add3(at, [0, 0, 0.2]), z, seed, 14, kin, 5, 800, 0.3);
    if (z < 600) stage.mark({ at, r: 2.2 * easeOut3(z / 600), tint: look.lip, alpha: 1 - z / 600, width: 0.16, high: 0.4 });
    if (z > M.gone + M.fade || !g.cells.length) return;
    // The pool.
    const fade = z > M.gone ? 1 - (z - M.gone) / M.fade : 1, front = gkFront(g, z), bright = omKeys([[250, 0], [815, 0.16], [1950, 0.7], [2800, 1], [3365, 0.8], [4500, 0]], z), blow = g.blow != null ? t - g.blow : -1;
    if (z > 60) pxShape('gkPool', poolGeometry(g, seed, 7), { tint: new THREE.Vector3(...look.pool), lip: new THREE.Vector3(...look.lip), alpha: fade, front, clock: s, bright, wave: blow >= 0 && blow < 420 ? blow / 420 * 7 : -9 }, at);
    if (!g.pits) g.pits = g.spots.map(([born, x, y, h], i) => ({ i, born, at: [x, y, h], far: Math.hypot(x - at[0], y - at[1]) })).sort((a, b) => a.far - b.far).map((p, n, all) => ({ ...p, wave: Math.min(2, Math.floor(n / all.length * 3)), clone: rnd(seed, p.i + 700) > 0.42 }));
    const waves = g.waves.length ? g.waves : [3100, 3202, 3303].map(w => g.landed + w);
    for (const p of g.pits) {
      const i = p.i;
      for (const [n, from, big] of [[0, 250, 0.4], [1, 750, 0.4], [2, 1000, 0.6]]) { if ((i + n) % 2) continue; const e = z - p.born - from; gkStand('gkIdle', add3(p.at, [rnd(seed, i + n * 60) - 0.5, rnd(seed, i + n * 90) - 0.5, 0.02]), big * 1.3, big * 1.3, e, 1050, [4, 4], n === 2 ? [0.5, 0.92, 0.14] : [0.16, 0.66, 0.26]); }
      // A copy of Mosh: swells, turns pale, stretches and pops with the second wave.
      if (p.clone && z >= Math.max(M.clones, p.born) && z < M.pop) {
        const l = (z - M.clones) / (M.pop - M.clones), k = omKeys([[0, 0.5], [0.25, 0.9], [0.38, 0.99], [0.55, 0.91], [0.75, 1], [0.87, 0.8], [1, 1.6]], l) * lerp(0.75, 1.2, rnd(seed, i + 800)) * Math.min(1, (z - Math.max(M.clones, p.born)) / 150) * fx.grown(0.5, 8, p.at, 2), a = rnd(seed, i + 830) * 6.28, wob = 0.06 * Math.sin(s * 9 + i), tall = k * (1 + (l > 0.61 ? (l - 0.61) * 1.1 : 0) - wob);
        fdPut('gkClone', turnAbout(FLAT, a), [0.01 * k * (1 + wob), 0.01 * k * (1 + wob), 0.01 * tall], add3(p.at, [0, 0, 0.04 * k]), { tint: [0.5, 0.86, 0.14], rim: look.rim, gone: l > 0.85 ? (l - 0.85) / 0.15 * 0.8 : 0, pale: clampJ((l - 0.4) / 0.35, 0, 1) });
      }
      // The eruption: this spot's wave.
      const w = t - waves[Math.min(p.wave, waves.length - 1)] - rnd(seed, i + 860) * 60; if (w < 0 || w > 950) continue;
      const h = lerp(1.7, 3.4, rnd(seed, i + 880)); gkStand('gkColumn', p.at, h * 0.8, h, w, lerp(480, 880, rnd(seed, i + 900)), [4, 4], i % 3 ? [0.5, 0.98, 0.14] : [0.8, 1, 0.35], i % 2 ? 1 : -1);
      if (i % 2) { const l = lifeOf(w, 0, 620); if (l >= 0) pxGlow('gkFoot', pxStanding(p.at, 1.7, 0.9 * (1 - l * 0.5)), [0.3, 0.8, 0.12], 1 - l * l); }
      else { const l = lifeOf(w, 0, 420); if (l >= 0) pxGlow('gkSpray', pxStanding(p.at, 2.4, 2.8 * (0.6 + 0.5 * l)), look.foe ? [1, 0.3, 0.1] : [0.75, 1, 0.3], 0.55 * (1 - l)); }
      gkDrops(add3(p.at, [0, 0, 0.3]), w, seed + i, 2, kin, 5, 700, 0.32);
    }
    // The middle: what it draws in, the glow, three big bursts.
    for (let i = 0; i < 26; i++) { const l = lifeOf(z, 2600 + (i % 2) * 100, lerp(270, 500, rnd(seed, i))); if (l < 0) continue; const d = kyDir(seed, i + 40, 0.05), p = add3(at, add3(mul3(d, 3 * (1 - l * l)), [0, 0, 0.3])); pxGlow('pxSoft', pxFacing(p, 0.14, 0.14), [1.5, 4.9, 0.3], l * 1.5); }
    for (const from of [2900, 3025]) { const l = lifeOf(z, from, 230); if (l >= 0) pxGlow('pxSoft', pxFacing(add3(at, [0, 0, 0.6]), lerp(3, 9, l), lerp(3, 9, l), 0, 0.6), [2, 3.4, 0.2], 0.9 * (1 - l)); }
    for (const [x, y, w] of [[-0.15, 0.5, 5], [-1.25, -0.5, 5], [0.75, 1.25, 8]]) { const l = lifeOf(z, 3000, 520); if (l >= 0) { const k = w * lerp(0.45, 0.95, easeOut3(l)); pxGlow('gkBurst', pxStanding(add3(at, [x, y, 0]), k, k * 0.9), l < 0.25 ? [0.88, 1, 0.4] : [0.3, 0.78, 0.12], 1 - l * l, {}, [4, 4, Math.min(15, Math.floor(l * 16))]); } }
    if (blow >= 0 && blow < 900) stage.mark({ at, r: 6 * easeOut3(blow / 420), tint: look.lip, alpha: 1 - blow / 900, width: 0.22, trail: 1.4, high: 0.4 });
  }

  // Dizzy.
  const GK_NOD = { bones: ['Head', 'Spine_01'], at: ['Body', [0, 0, -14]] };
  /** She is thrown up, slows inside her bubble, drifts on, spits at every enemy she sees; the bubble bursts and she drops. */
  function drawDizzy3d(g) {
    const t = now.t, look = GK_SIDE[g.side], kin = GK_KIN.dizzy, seed = seedOf(`gekko:${g.effect}`), D = GEKKO.dizzy, ms = t - g.launch, b = t - g.bloom, over = t - g.close;
    for (const s of g.shots) gkBlast(s, t, look, seed);
    drawGooped(g.blinds, t, look);
    if (ms < 0 || !g.track?.length) return;
    const falling = over >= 0 && g.fall?.length > 1 && t < g.fall[g.fall.length - 1][0], track = falling ? g.fall : g.track;
    if (over < 0 || falling) {
      const p = pathAt(track, t), d = sub3(pathAt(track, t + 30), sub3(p, [0, 0, 0])), flat = Math.hypot(d[0], d[1]), yaw = flat > 1e-3 ? Math.atan2(d[0], d[1]) / DEG : g.yaw || 0; if (flat > 1e-3) g.yaw = yaw;
      const pitch = falling ? -over * 0.12 : clampJ(Math.atan2(d[2], Math.max(flat, 1e-3)) / DEG, -50, 50) * (b > 0 ? 0.5 : 1), grow = fx.grown(1, 24, p, 2.6), k = clampJ(lerp(0.3, 1, (ms - 350) / 450), 0.3, 1), size = 0.01 * grow * k;
      const nod = g.shots.reduce((v, s) => { const l = (t - s.t + 120) / 380; return l >= 0 && l < 1 ? (l < 0.32 ? l / 0.32 * 14 : 14 - (l - 0.32) / 0.68 * 14 - Math.sin((l - 0.32) / 0.68 * Math.PI) * 26) : v; }, 0);
      const m = fdPut('gkDizzy', unrealAxes([pitch, yaw, 0]), size, p, gkBody(look, 0, 1.6));
      if (ms < 230) kjPose(m, ['intro', ms / 1000, false]); else kjPose(m, ['active', ms / 1000 * (falling ? 2.2 : b > 0 ? 1 : 0.5), true], ['intro', 0.2, false], clampJ((ms - 230) / 250, 0, 1), { ...GK_NOD, by: nod });
      if (!g.floors) g.floors = [g.track[0], g.track[g.track.length - 1]].map(r => stage.floorUnder(r[1], r[2], r[3], 25)?.at?.[2] ?? stage.floorUnder(r[1], r[2], r[3], 25));
      const low = g.floors[ms > 900 ? 1 : 0]; if (typeof low === 'number') { fdShadow([p[0], p[1], low], 0.75 * grow, look.dark, 0.45 * clampJ(ms / 400, 0, 1)); if (b > 0 && over < 0) dlBar([p[0], p[1], low + 0.05], add3(p, [0, 0, -0.8]), 0.012, look.team, look.line, 0.3); }
      if (over < 0) {
        // The red light from her eyes, the swirl she comes out of, then the bubble.
        const f = unrealAxes([pitch, yaw, 0]); for (const side of [-1, 1]) { const e = add3(p, add3(add3(mul3(f[0], 0.19 * grow * k), mul3(f[1], 0.13 * side * grow * k)), mul3(f[2], -0.04 * grow * k))); kyStrip('gkZig', e, mul3(normJ(f[0]), -1), 0.7 * grow * k, 0.13 * grow, [1, 0.24, 0.1], 0.75 * clampJ(ms / 300, 0, 1)); pxGlow('pxSoft', pxFacing(e, 0.24 * grow * k, 0.24 * grow * k, 0, 0.1), [3, 0.1, 0.05], 0.7 * k); }
        const w = lifeOf(ms, 0, 600); if (w >= 0) pxGlow('gkSwirl', pxFacing(p, 1.6 * grow, 1.6 * grow, ms / 1000 * 15.7, -0.2), look.line, 0.6 * (1 - w));
        if (b < 60) kyTrail(g.track, t, g.launch, g.bloom, 420, 0.42, 0.1, { tint: look.team, core: look.line });
        if (b >= 0) {
          const open = easeOut3(b / 180), r = D.r * open * grow * (1 + 0.03 * Math.sin(b / 90)); fdBacking(p, r * 1.5, look.dark, 0.5);
          kjPut('gkBubble', axes([r, 0, 0], [0, r, 0], [0, 0, r], p), { tint: look.team, deep: look.deep, line: look.line, alpha: 0.92, clock: ms / 1000, stir: 0.012 });
          for (const n of [0, 1]) { const e = ms - 700; if (e > 0) pxGlow('gkPlasma', pxFacing(p, 2.7 * r, 2 * r, n * Math.PI, r), look.line, 0.75, {}, [5, 4, Math.floor(e / 75 + n * 10) % 20]); }
          pxGlow('pxSoft', pxFacing(p, r * 4.6, r * 4.6, 0, -0.3), look.glow, 0.35);
          const q = lifeOf(b, 100, 600); if (q >= 0) gkRing(p, lerp(2.2, 1.45, q) * grow, look.line, 1 - q, 0.12);
        }
      }
    }
    // Her bubble bursts.
    if (over >= 0 && over < 650) {
      const p = pathAt(g.track, g.close), l = over / 400; fdBacking(p, 2, look.dark, 0.6 * Math.max(0, 1 - l));
      if (l < 1) { gkRing(p, lerp(0.55, 2, easeOut3(l)), look.line, 1 - l, 0.16); pxGlow('pxWide', pxFacing(p, 5.6, 1.4, 0, 0.5), look.glow.map(v => v * 4), l < 0.14 ? l / 0.14 : 1 - l); pxGlow('gkSwirl', pxFacing(p, 1.7, 1.7, -over / 90, 0.1), look.team, 0.7 * (1 - l)); }
      gkDrops(p, over, seed, 14, { goo: look.team, pale: look.line }, 5, 600, 0.2);
    }
  }
  /** One blast: a bolt there in a tenth of a second, its ribbon a second long, the burst where it hits. */
  function gkBlast(s, t, look, seed) {
    const e = t - s.t; if (e < 0 || t > s.hit + 1000) return;
    const d = sub3(s.at, s.from), far = Math.hypot(...d) || 1, n = mul3(d, 1 / far), k = clampJ(e / Math.max(s.hit - s.t, 1), 0, 1), head = lerp3(s.from, s.at, k), l = clampJ((t - s.hit) / 1000, 0, 1), mid = lerp3(s.from, head, 0.5), own = seed + s.t % 97;
    kyStrip('pxSoft', s.from, n, far * k * 1.02, 0.9 * fx.grown(0.9, 8, mid, 3) * (1 - l * 0.6), look.glow, 0.55 * (1 - l), true);
    dlBar(s.from, head, 0.09 * (1 - l) + 0.01, look.team, look.line, 0.95 * (1 - l * l));
    for (let i = 0; i < 9; i++) { const p = lerp3(s.from, s.at, (i + 0.5) / 9); if ((i + 0.5) / 9 > k) break; const q = lifeOf(e, 60 + i * 12, 650); if (q >= 0) pxGlow('gkTri', pxFacing(add3(p, mul3(kyDir(own, i), q * 0.45)), 0.28 * (1 - q * 0.5), 0.28 * (1 - q * 0.5), i + q * 3, 0), look.glow, 1.4 * (1 - q), {}, [2, 2, i % 4]); }
    if (e < 420) { const a = 1 - e / 420; pxGlow('gkStar', pxFacing(s.from, 1.5, 1.5, own, 0.4), look.glow.map(v => v * 3), a); }
    if (k < 1) { fdBacking(head, 0.9, look.dark, 0.7); pxGlow('pxSoft', pxFacing(head, 0.95, 0.95, 0, 0.2), look.glow.map(v => v * 4), 1); pxGlow('pxSoft', pxFacing(head, 0.4, 0.4, 0, 0.3), [6, 8, 9], 1); return; }
    const h = t - s.hit; if (h > 520) return;
    const a = h / 500; fdBacking(s.at, 2.2, look.dark, 0.65 * Math.max(0, 1 - a)); gkRing(s.at, lerp(0.3, 1.5, easeOut3(a)), look.line, Math.max(0, 1 - a), 0.2); pxGlow('gkStar', pxFacing(s.at, lerp(1.4, 3, a), lerp(1.4, 3, a), own, 0.5), look.glow.map(v => v * 4), Math.max(0, 1 - a)); gkDrops(s.at, h, own, 14, { goo: look.team, pale: look.line }, 6, 500, 0.2);
  }
  /** Who was hit: her goo over the face for as long as it lasted, drops running off it. */
  function drawGooped(list, t, look) {
    for (const v of list || []) {
      if (t < v.from || t >= v.to + 250 || !v.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(v.path, t)), e = t - v.from, seed = seedOf(String(v.who)), left = (v.to + 250 - t) / 250, head = add3(feet, [0, 0, 1.62 * k]), size = 1.5 * k * lerp(0.6, 1, clampJ(e / 90, 0, 1));
      kjPut('gkSplat', pxFacing(head, size, size, rnd(seed, 3) * 6.28, out + 0.12), { tint: look.team, deep: look.deep, line: look.line, alpha: Math.min(1, left), gone: lerp(0.08, 0.26, clampJ(e / GEKKO.dizzy.blind, 0, 1)), clock: e / 1000 });
      gkDrops(head, e, seed, 14, { goo: look.team, pale: look.line }, 5, 500, 0.16);
      const r = lifeOf(e, 60, 350); if (r >= 0) gkRing(head, lerp(0.5, 1.6, r) * k, look.line, 1 - r, 0.1);
      for (let i = 0; i < 4; i++) { const l = ((e + i * 190) % 760) / 760, n = Math.floor((e + i * 190) / 760) * 5 + i; pxGlow('gkDrop', pxFacing(add3(head, [(rnd(seed, n) - 0.5) * 0.55 * k, (rnd(seed, n + 50) - 0.5) * 0.55 * k, (-0.2 - l * l * 1.1) * k]), 0.13 * k, 0.17 * k, 0, out), look.team, Math.min(1, left) * (1 - l), {}, [2, 2, n % 4]); }
    }
  }

  // Wingman.
  /** He is let go and runs; meets an enemy, claps, and blows a cone of fifteen metres; or he plants (or defuses); or his time runs out, or he is shot. */
  function drawWingman3d(g) {
    const t = now.t, look = GK_SIDE[g.side], kin = GK_KIN.wingman, seed = seedOf(`gekko:${g.effect}`), W = GEKKO.wing, ms = t - g.open, over = t - g.close, here = gkRun(g, Math.min(t, g.close)), feet = add3(here.at, [0, 0, -W.floor]);
    drawConcussed(g.hits, t);
    if (ms < 0) return;
    gkTrail(g, t, kin, W.floor, seed);
    const grow = fx.grown(W.tall, 26, feet, 2.4);
    if (over < 0) {
      const work = g.plant ?? g.defuse, busy = work != null && t >= work, clap = g.windup != null && t >= g.windup, turn = g.bounces.find(b => t >= b[0] && t < b[0] + 467), size = 0.01 * grow * omKeys([[0, 0.35], [180, 1.12], [330, 1]], ms), pace = here.run / (6.3 * 0.4);
      const run = [g.carrier ? 'carry' : g.active && t > g.active + 1200 ? 'aggro' : 'run', pace * 0.4, true];
      let act = run, from = null, k = 1;
      if (busy) { const e = (t - work) / 1000; act = e < 1.6 ? ['plant', e, false] : ['work', (e - 1.6) * 0.8, true]; from = e < 1.6 ? run : ['plant', 1.6, false]; k = clampJ((e < 1.6 ? e : e - 1.6) / 0.15, 0, 1); }
      else if (clap) { const e = (t - g.windup) / 1000; act = e < 0.27 ? ['clap', e, false] : ['claps', e - 0.27, true]; from = e < 0.27 ? run : null; k = clampJ(e / 0.06, 0, 1); }
      else if (turn) { act = [turn[1], (t - turn[0]) / 1000, false]; from = run; k = clampJ((t - turn[0]) / 60, 0, 1) * clampJ((turn[0] + 467 - t) / 60, 0.01, 1); }
      else if (ms < 600 && !g.carrier) { act = ['intro', ms / 1000, false]; }
      else if (here.speed < 0.4) { act = ['run', 0.1, false]; }
      fdShadow(feet, 0.55 * grow, [0.1, 0.07, 0.01], 0.4);
      const m = fdPut('gkWing', unrealAxes([0, here.yaw, 0]), size, feet, gkBody(look, 0, 1.55)); kjPose(m, act, from, k);
      // (the defusing that stands in for the plant lifts him off the floor: he is put back on it)
      if (busy) { const v = m.geometry.attributes.position.array; let low = 1e9; for (let i = 2; i < v.length; i += 3) if (v[i] < low) low = v[i]; fx.place(m, axes(...unrealAxes([0, here.yaw, 0]).map(a => mul3(a, size)), add3(feet, [0, 0, -low * size]))); }
      if (ms < 420) { gkBurst('gkSlime', add3(feet, [0, 0, 0.6]), 1.7, ms, 420, [4, 4], kin.goo, 1, 0, -0.3); gkDrops(add3(feet, [0, 0, 0.5]), ms, seed, 9, kin, 4, 500); }
      if (look.foe) for (const side of [-1, 1]) { const f = unrealAxes([0, here.yaw, 0]), e = add3(feet, add3(add3(mul3(f[0], 0.07 * grow), mul3(f[1], 0.11 * side * grow)), [0, 0, 0.76 * grow])); pxGlow('pxSoft', pxFacing(e, 0.2 * grow, 0.2 * grow, 0, 0.12), [4, 0.1, 0.05], 0.8); if (here.speed > 1) kyStrip('gkZig', e, mul3(f[0], -1), 0.6 * grow, 0.12 * grow, [1, 0.2, 0.1], 0.8); }
      if (g.carrier && !busy) { const f = unrealAxes([0, here.yaw, 0]), p = add3(feet, add3(mul3(f[0], 0.02), [0, 0, 1.1 * grow])); gkSpike(p, here.yaw, grow, t); }
      if (busy) gkWorking(add3(feet, mul3(unrealAxes([0, here.yaw, 0])[0], 0.7)), t - work, here.yaw, g.defuse != null, look, seed);
      if (clap) { const f = unrealAxes([0, here.yaw, 0]); gkClap(feet, t - g.windup, g.turn ? g.turn[1] : here.yaw, grow, look, seed, [['L_Elbow', -73], ['R_Elbow', 73]].map(([bone, y]) => { const p = kjBoneAt(m, bone, [0, y, 62]); return add3(feet, add3(add3(mul3(f[0], p[0] * size), mul3(f[1], p[1] * size)), mul3(f[2], p[2] * size))); })); }
      return;
    }
    if (g.done != null) gkPlanted(add3(feet, mul3(unrealAxes([0, here.yaw, 0])[0], 0.7)), t - g.done, seed);
    if (g.end === 'blast') gkCone(add3(feet, [0, 0, 1.07]), feet, t - g.blow, g.turn || [0, here.yaw, 0], look, seed);
    if (g.end !== 'blast' && over < 600) { const p = add3(feet, [0, 0, 0.6]); gkBurst('gkSlime', p, 1.9, over, 480, [4, 4], kin.goo, 1, seed % 6); gkDrops(p, over, seed, g.end === 'killed' ? 22 : 12, kin, g.end === 'killed' ? 6 : 4, 700); if (g.end === 'killed' && over < 220) pxGlow('gkStar', pxFacing(p, 2.2, 2.2, seed % 6, 0.4), [8, 5, 2], 1 - over / 220); }
  }
  /** The spike in his arms: a small dark case with its light (ours: the page has no spike of its own). */
  function gkSpike(p, yaw, grow, t) {
    const f = unrealAxes([0, yaw, 0]), a = add3(p, mul3(f[1], -0.22 * grow)), b = add3(p, mul3(f[1], 0.22 * grow)); dlBar(a, b, 0.1 * grow, [0.1, 0.11, 0.14], [0.24, 0.26, 0.3], 1);
    pxGlow('pxSoft', pxFacing(p, 0.3 * grow, 0.3 * grow, 0, 0.15), [1, 5, 4.4], 0.7 + 0.3 * Math.sin(t / 160));
  }
  /** At the spike: it stands before him while he works at it, a ring filling round it over the four seconds. */
  function gkWorking(at, ms, yaw, defuse, look, seed) {
    const g = fx.grown(0.4, 12, at, 2.5), k = clampJ(ms / (defuse ? 7000 : 4000), 0, 1); dlBar(add3(at, [0, 0, 0.02]), add3(at, [0, 0, 0.5 * g]), 0.1 * g, [0.1, 0.11, 0.14], [0.24, 0.26, 0.3], 1);
    pxGlow('pxSoft', pxFacing(add3(at, [0, 0, 0.5 * g]), 0.4 * g, 0.4 * g, 0, 0.2), defuse ? [0.6, 2, 6] : [1, 5, 4.4], 0.6 + 0.4 * Math.sin(ms / 90));
    kjPut('gkArc', pxFlat(at, 1.5, 0, 0.05), { tint: look.line, alpha: 0.9, turn: 0.25, span: Math.max(0.01, k), thick: 0.12 });
    for (let i = 0; i < 4; i++) { const l = ((ms + i * 150) % 600) / 600, n = Math.floor((ms + i * 150) / 600) * 7 + i; pxGlow('gkTri', pxFacing(add3(at, [(rnd(seed, n) - 0.5) * 0.6, (rnd(seed, n + 30) - 0.5) * 0.6, 0.2 + l * 0.7]), 0.15, 0.15, n, 0.2), [3.4, 1.6, 0.3], 1 - l, {}, [2, 2, n % 4]); }
  }
  /** Planted: a ring from white to violet, a puff. */
  function gkPlanted(at, ms, seed) {
    const l = lifeOf(ms, 60, 520); if (l >= 0) stage.mark({ at, r: 1.4 * easeOut3(l), tint: lerp3([1, 1, 1], [0.5, 0.2, 1], l), alpha: 1 - l, width: 0.2, trail: 0.7, high: 1.2 });
    for (let i = 0; i < 6; i++) { const p = lifeOf(ms, i * 30, 900), a = i * 1.05 + seed; if (p >= 0) pxGlow('gkPuff', pxFacing(add3(at, [Math.cos(a) * 0.7 * easeOut3(p), Math.sin(a) * 0.7 * easeOut3(p), 0.35 + p * 0.5]), 0.9 + p * 0.5, 0.9 + p * 0.5, a, 0), [0.86, 0.84, 0.9], 0.6 * (1 - p), {}, [4, 4, Math.min(15, Math.floor(p * 16))]); }
  }
  /** The clap: gold flashes at his hands, the marbled wedge over the floor, five metres wide at fifteen. */
  function gkClap(feet, ms, yaw, grow, look, seed, hands) {
    const f = unrealAxes([0, yaw, 0]), l = clampJ(ms / 750, 0, 1), a = omKeys([[0, 0], [0.16, 0.95], [0.6, 1], [1, 0]], l), W = GEKKO.wing, x = [f[0][1], -f[0][0], 0];
    kjPut('gkWedge', axes(mul3(x, W.wide / 2), mul3(f[0], W.reach / 2), [0, 0, 1], add3(feet, add3(mul3(f[0], W.reach / 2), [0, 0, 0.07]))), { tint: look.cone, far: look.cone2, alpha: 0.85 * a, clock: ms / 1000, front: Math.min(1.01, ms / 260) });
    for (const from of [0, 150, 300, 450]) { const q = lifeOf(ms, from, 267); if (q < 0) continue; for (const p of hands) { const w = 0.95 * grow * omKeys([[0, 0.25], [0.45, 1.6], [1, 0.5]], q); pxGlow('gkStar', pxFacing(p, w, w, seed + from, 0.3), lerp3(look.foe ? [9, 1.6, 0.4] : [9, 5, 0.3], [2.4, 0.3, 6], q), 1.2 * (1 - q)); } }
  }
  /** The blast: three gold cones thrown forward one after the other, turning violet as they widen, smoke of ochre spikes, triangles. */
  function gkCone(from, feet, ms, [pitch, yaw], look, seed) {
    if (ms < 0 || ms > 1300) return;
    const f = unrealAxes([clampJ(pitch, -40, 40), yaw, 0]), n = f[0], W = GEKKO.wing, smoke = look.foe ? [0.5, 0.16, 0.1] : [0.6, 0.44, 0.16];
    for (const [i, [delay, wide, long]] of [[0, 1.7, 6], [90, 1.05, 11], [150, 1.35, 15]].entries()) {
      const l = lifeOf(ms, delay * 0.8, 612); if (l < 0) continue;
      const r = wide * omKeys([[0, 0.3], [0.2, 1], [1, 1.9]], l), reach = long * omKeys([[0, 0.12], [0.25, 0.8], [1, 1]], l), heat = clampJ(l / 0.32, 0, 1);
      // (the model's point is at its top: it is laid with the point at him and its mouth ahead)
      kjPut('gkCone', axes(mul3(f[1], r / 60), mul3(f[2], r / 60 * 0.8), mul3(n, -reach / 100), add3(from, mul3(n, reach))), { tint: lerp3(look.cone, look.cone2, heat), hot: lerp3([1, 0.97, 0.7], look.foe ? [1, 0.5, 0.4] : [0.35, 0.7, 1], heat), alpha: l < 0.7 ? 0.95 : (1 - l) / 0.3, gone: l > 0.3 ? (l - 0.3) / 0.7 * 0.75 : 0, clock: ms / 1000 + i * 0.3 });
    }
    const w = lifeOf(ms, 0, 500), x = [n[1], -n[0], 0]; if (w >= 0) kjPut('gkWedge', axes(mul3(x, W.wide / 2), mul3(n, W.reach / 2), [0, 0, 1], add3(feet, add3(mul3([n[0], n[1], 0], W.reach / 2), [0, 0, 0.07]))), { tint: look.cone, far: look.cone2, alpha: 0.85 * (1 - w), clock: 1 + ms / 1000, front: 1.01 });
    for (let i = 0; i < 6; i++) { const l = lifeOf(ms, 110 + i * 25, 640); if (l < 0) continue; const side = (i % 2 ? 1 : -1) * lerp(0.5, 1.9, i / 5) * (0.5 + l), p = add3(from, add3(mul3(n, 2.4 + i * 1.7 + 4 * easeOut3(l)), add3(mul3(x, side), [0, 0, -0.35]))), s = lerp(2, 3.6, l); pxGlow('gkSpikes', pxFacing(p, s * (i % 2 ? 1 : -1), s, 0, 0), lerp3(smoke, mul3(smoke, 0.5), l), 0.85 * (1 - l * l), {}, [4, 4, Math.min(15, Math.floor(l * 16))]); }
    if (ms < 270) { const l = ms / 270; pxGlow('gkStar', pxFacing(from, lerp(1.4, 3.4, l), lerp(1.4, 3.4, l), seed, 0.6), look.foe ? [9, 1, 0.5] : [10, 6.9, 0.6], 1.4 * (1 - l)); pxGlow('pxSoft', pxFacing(add3(from, mul3(n, 1)), 5, 5, 0, 0.4), look.foe ? [4, 0.2, 0.2] : [4, 2.4, 0.4], 1 - l); }
    for (let i = 0; i < 30; i++) { const own = lerp(300, 800, rnd(seed, i)), l = lifeOf(ms, 125 + (i % 2) * 140, own); if (l < 0) continue; const s = l * own / 1000, d = kyDir(seed, i + 60), p = add3(from, add3(mul3(n, (i % 2 ? 6 : 11) + 3 * l), add3(mul3(d, 1.2 + 2.5 * s), [0, 0, -4.9 * s * s]))); pxGlow('gkTri', pxFacing(p, 0.24, 0.24, i + l * 4, 0.1), look.foe ? [4, 0.5, 0.4] : [2, 1.2, 4], 1.4 * (1 - l), {}, [2, 2, i % 4]); }
  }

  // Thrash.
  /** Gekko steers her; she leaps and bursts: a dome of five metres that everyone in it is held by for six seconds. */
  function drawThrash3d(g) {
    const t = now.t, look = GK_SIDE[g.side], kin = GK_KIN.thrash, seed = seedOf(`gekko:${g.effect}`), X = GEKKO.thrash, ms = t - g.open, stop = g.blow ?? g.close, here = gkRun(g, Math.min(t, stop)), over = t - stop;
    drawThrashed(g.held, t);
    if (ms < 0) return;
    gkTrail(g, t, kin, X.floor, seed);
    if (over < 0) {
      const leap = g.lunge != null ? t - g.lunge : -1, feet = add3(here.at, [0, 0, -X.floor]), grow = fx.grown(2, 40, feet, 2), size = 0.01 * grow * omKeys([[0, 0.3], [220, 1.1], [380, 1]], ms), before = gkRun(g, t - 60), turn = ((here.yaw - before.yaw + 540) % 360) - 180, rise = leap >= 0 ? lerp(24, -14, clampJ(leap / 370, 0, 1)) : clampJ((here.at[2] - before.at[2]) / 0.06 * 3, -30, 30);
      if (!g.low || t < g.low[0] || t - g.low[0] > 120) { const hit = stage.floorUnder(here.at[0], here.at[1], here.at[2], 6), h = typeof hit === 'number' ? hit : hit?.at?.[2]; g.low = [t, h ?? feet[2]]; }
      fdShadow([here.at[0], here.at[1], g.low[1]], 1 * grow, [0.14, 0.02, 0.08], 0.45);
      const m = fdPut('gkThrash', unrealAxes([rise, here.yaw, clampJ(turn * 2.5, -22, 22)]), size, feet, gkBody(look, 0, 1.3));
      const run = ['run', here.run / 10.1 * 1.1, true]; if (here.speed < 0.6 && leap < 0) kjPose(m, ['idle', 0, false], run, clampJ(1 - here.speed / 0.6, 0.01, 1)); else if (leap >= 0) kjPose(m, ['run', 0.55, false], run, clampJ(leap / 90, 0, 1)); else kjPose(m, run);
      if (ms < 420) { gkBurst('gkSlime', add3(feet, [0, 0, 0.6]), 2.6, ms, 420, [4, 4], kin.goo, 1, 0, -0.4); gkDrops(add3(feet, [0, 0, 0.5]), ms, seed, 14, kin, 5, 600, 0.26); }
      if (look.foe) for (const side of [-1, 1]) { const f = unrealAxes([rise, here.yaw, 0]), e = add3(feet, add3(add3(mul3(f[0], 0.42 * grow), mul3(f[1], 0.2 * side * grow)), [0, 0, 0.38 * grow])); pxGlow('pxSoft', pxFacing(e, 0.3 * grow, 0.3 * grow, 0, 0.12), [4, 0.1, 0.05], 0.8); if (here.speed > 1) kyStrip('gkZig', e, mul3(f[0], -1), 0.9 * grow, 0.16 * grow, [1, 0.2, 0.1], 0.8); }
      if (leap >= 0) {
        // The leap: streaks of air round her, a dark halo, the flare.
        const f = unrealAxes([rise, here.yaw, 0]), mid = add3(feet, [0, 0, 0.5]), fly = normJ(sub3(here.at, before.at)), way = Number.isFinite(fly[0]) && here.speed > 1 ? fly : f[0]; fdShadow([here.at[0], here.at[1], g.low[1]], 3, look.dark, 0.55);
        for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + leap / 160, r = 0.75 + 0.35 * rnd(seed, i), p = add3(mid, add3(mul3(f[1], Math.cos(a) * r), mul3(f[2], Math.sin(a) * r))), l = ((leap + i * 47) % 260) / 260; kyStrip('pxSoft', add3(p, mul3(way, 1 - l * 2.6)), mul3(way, -1), 2.4, 0.13, look.glow.map(v => v * 1.4), Math.sin(l * Math.PI)); }
        const q = lifeOf(leap, 0, 380); if (q >= 0) pxGlow('pxWide', pxFacing(mid, 6 * Math.sin(q * Math.PI), 2.4 * Math.sin(q * Math.PI), 0, 0.6), look.foe ? [6, 1.4, 1] : [3.6, 1.2, 5], 1.1);
        stage.mark({ at: [here.at[0], here.at[1], g.low[1]], r: X.r, tint: look.dome, alpha: 0.7 * clampJ(leap / 150, 0, 1), width: 0.1, high: 0.4 });
      }
      return;
    }
    if (g.blow != null) { const hit = g.lowBlow ??= stage.floorUnder(g.at[0], g.at[1], g.at[2], 6), h = typeof hit === 'number' ? hit : hit?.at?.[2]; gkBang([g.at[0], g.at[1], h ?? g.at[2] - 1.39], g.at, over, look, kin, seed); }
    else if (over < 700) { const p = add3(here.at, [0, 0, 0.1]); gkBurst('gkSlime', p, 2.8, over, 520, [4, 4], kin.goo, 1, seed % 6); gkDrops(p, over, seed, 24, kin, 6, 800, 0.28); }
  }
  /** The burst: a dark star, a white one, the dome swelling to its five metres and eaten cell by cell, the plasma star, goo at its foot, dust. */
  function gkBang(floor, at, ms, look, kin, seed) {
    if (ms > 1000) return;
    const R = GEKKO.thrash.r, l = ms / 700, mid = add3(floor, [0, 0, 1.4]), s = ms / 1000;
    if (ms < 125) pxGlow(look.foe ? 'gkDarkFoe' : 'gkDark', pxFacing(mid, 13, 13, seed % 6, 1), [1, 1, 1], 0.95);
    if (ms < 190) { const q = ms / 190; for (const n of [0, 1]) pxGlow(look.foe ? 'gkBangFoe' : 'gkBang', pxFacing(mid, 7.5 * lerp(1.7, 0.9, q), 7.5 * lerp(1.7, 0.9, q), seed + n * 1.7, 1.4), [1.15, 1.15, 1.15], 1, {}, [2, 2, Math.min(2, Math.floor(q * 3))]); }
    if (ms < 420) fdShadow(floor, 6, look.dark, 0.7 * (1 - ms / 420));
    if (l < 1) {
      const r = R * omKeys([[0, 0.7], [0.4, 1], [1, 1]], l), gone = l > 0.4 ? omKeys([[0.4, 0.02], [0.57, 0.45], [0.83, 0.85], [1, 0.98]], l) : 0;
      for (const n of [0, 1]) kjPut('gkDome', axes([r * (1 - n * 0.02), 0, 0], [0, r * (1 - n * 0.02), 0], [0, 0, r * (1 - n * 0.02)], floor), { tint: n ? (look.foe ? [0.7, 0.12, 0.3] : [0.2, 0.24, 1]) : look.dome, line: look.domeLine, alpha: n ? 0.6 : 0.95, gone, clock: s + n });
      kjPut('gkTongues', pxFlat(floor, R * 2.5, 0, 0.08), { tint: look.dome, alpha: omKeys([[0, 0], [0.25, 0.95], [0.6, 0.8], [1, 0]], l), clock: s });
      for (const [i, m] of ['gkClover', 'gkClover', 'gkClover'].entries()) { const q = lifeOf(ms, i * 50, 650 - i * 110); if (q < 0) continue; const a = i * 2.09 + s * 2.2, tilt = 0.5 + i * 0.4, z = [Math.cos(a) * Math.cos(tilt), Math.sin(a) * Math.cos(tilt), Math.sin(tilt)], f = frameAlong(z); fdPut(m, [f[1], f[2], f[0]], 0.42 * lerp(1, 0.68, q), mid, { tint: lerp3([1, 0.3, 0.86], look.dome, q), alpha: 0.85 * (1 - q * q) }); }
    }
    stage.mark({ at: floor, r: R, tint: look.line, alpha: ms < 700 ? 1 : 1 - (ms - 700) / 300, width: 0.14, fill: 0.14 * Math.max(0, 1 - l), high: 0.4 });
    const c = lifeOf(ms, 100, 430); if (c >= 0) pxGlow('gkCover', pxFacing(mid, 4.6, 4.6, seed % 5, 1.2), look.foe ? [1, 0.5, 0.4] : [1, 1, 1], 1.2 * (1 - c));
    const w = lifeOf(ms, 100, 600); if (w >= 0) pxGlow('pxWide', pxFacing(mid, 15 * Math.sin(w * Math.PI), 5 * Math.sin(w * Math.PI), 0, 1.6), look.star.map(v => v * 1.6), 1);
    gkBurst('gkCrescent', mid, 6.8, ms - 100, 760, [4, 4], look.foe ? [1, 0.4, 0.4] : [0.75, 0.4, 1], 0.95, seed % 6, 1);
    for (let i = 0; i < 16; i++) { const own = lerp(300, 700, rnd(seed, i)), q = lifeOf(ms, 0, own); if (q < 0) continue; const d = kyDir(seed, i + 20, 0), p = add3(mid, mul3(d, 1.4 + 4.2 * easeOut3(q))), z = lerp(0.5, 1, rnd(seed, i + 40)) * (1 - q * 0.6); pxGlow('gkTri', pxFacing(p, z, z, i + q * 3, 0.2), look.foe ? [6, 1, 1.4] : [3, 0.8, 6], 1.5 * (1 - q), {}, [2, 2, i % 4]); }
    for (let i = 0; i < 6; i++) { const q = lifeOf(ms, 40, 420), d = kyDir(seed, i + 70, 0.05); if (q >= 0) kyStrip('gkComet', add3(mid, mul3(d, 1 + 5 * easeOut3(q))), mul3(d, -1), 2.2 * (1 - q * 0.5), 0.5, look.foe ? [1.1, 0.6, 0.6] : [1.1, 1, 1], 1 - q * q, false, [3, 1, i % 3]); }
    gkDrops(add3(floor, [0, 0, 0.8]), ms, seed, 26, kin, 9, 850, 0.4);
    const d = lifeOf(ms, 150, 650); if (d >= 0) for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + seed, r = lerp(0.8, 5.6, easeOut3(d)); pxGlow('gkPuff', pxFacing(add3(floor, [Math.cos(a) * r, Math.sin(a) * r, 0.35]), 1.5 + d, 1.1 + d * 0.6, a, 0), [0.52, 0.42, 0.36], 0.6 * (1 - d), {}, [4, 4, Math.min(15, Math.floor(d * 16))]); }
  }
  /** Held (Aggrobot_X_detained_3p): bright blue hooks of plasma round the body, triangles from orange to pink, the glow, what is left on a ring. */
  function drawThrashed(list, t) {
    for (const h of list || []) {
      if (t < h.from || t >= h.to + 250 || !h.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(h.path, t)), a = Math.min(1, (t - h.from) / 120, (h.to + 250 - t) / 250), e = t - h.from, seed = seedOf(String(h.who));
      fdBacking(add3(feet, [0, 0, 1 * k]), 0.95 * k, [0.03, 0.03, 0.2], 0.5 * a); pxGlow('pxSoft', pxStanding(add3(feet, [0, 0, -0.1]), 1.4 * k, 2.6 * k), [2.4, 0.2, 3.6], 0.45 * a);
      for (let i = 0; i < 15; i++) { const own = 850, n = Math.floor((e + i * 57) / own) * 17 + i, l = ((e + i * 57) % own) / own, r = rnd(seed, n) * 6.28 + l * 0.9, z = lerp(0.3, 0.55, rnd(seed, n + 40)) * k; pxGlow('gkHook', pxFacing(add3(feet, [Math.cos(r) * 0.46 * k, Math.sin(r) * 0.46 * k, (0.15 + 1.9 * rnd(seed, n + 80)) * k]), z, z, rnd(seed, n + 90) * 6, out), i % 3 ? [0.35, 0.75, 1] : [0.85, 0.95, 1], a * Math.min(1, (1 - l) * 2), {}, [4, 4, Math.min(15, Math.floor(l * 16))]); }
      for (let i = 0; i < 6; i++) { const l = ((e + i * 260) % 1560) / 1560, n = Math.floor((e + i * 260) / 1560) * 7 + i, r = rnd(seed, n + 120) * 6.28; pxGlow('gkTri', pxFacing(add3(feet, [Math.cos(r) * 0.5 * k, Math.sin(r) * 0.5 * k, lerp(0.4, 2, l) * k]), 0.3 * k * (1 - l * 0.4), 0.3 * k * (1 - l * 0.4), r + l * 3, out + 0.05), lerp3([5, 1.6, 0.1], [5, 0.1, 1.6], l), 1.3 * a * Math.sin(l * Math.PI), {}, [2, 2, n % 4]); }
      kjPut('gkArc', pxFlat(feet, 1.35 * k, 0, 0.08), { tint: [1, 0.35, 0.72], alpha: a, turn: 0.25, span: Math.max(0.01, 1 - e / Math.max(h.to - h.from, 1)), thick: 0.14 });
    }
  }

  // The globules.
  /** The creature's shape swells and melts into a drop with two eyes in a glass ball, bobbing; it stirs over its last five seconds; Gekko takes
   *  it back in a second and a half, or it swells and is gone. */
  function drawGlobule3d(g) {
    const t = now.t, look = GK_SIDE[g.side], of = g.of === 'planted' ? 'wingman' : g.of, kin = GK_KIN[of], seed = seedOf(`gekko:${g.effect}`), G = GEKKO.globule, ms = t - g.open, over = t - g.close;
    if (ms < 0 || over > 700) return;
    const late = clampJ((ms - G.outro) / 5000, 0, 1), beat = ms / 1000 * 2.4 + late * late * 34, at = add3(g.at, [0, 0, 0.05 * Math.sin(beat) * (1 + late * 1.5)]), grow = fx.grown(0.64, 16, at, 3), floor = add3(g.at, [0, 0, -G.floor]);
    if (over >= 0) {
      if (g.end !== 'reclaimed') return;
      const l = over / 550; if (l < 1) { const r = G.r * grow * lerp(1, 1.9, easeOut3(l)); kjPut('gkBubble', axes([r, 0, 0], [0, r, 0], [0, 0, r], at), { tint: look.team, deep: look.deep, line: look.line, alpha: 1 - l, clock: ms / 1000, stir: 0.05 * l }); pxGlow('gkSparkle', pxFacing(at, 1.3 * grow, 1.3 * grow, 0, 0.5), [0.7, 0.9, 1], 1, {}, [3, 3, Math.min(8, Math.floor(l * 9))]); gkRing(at, lerp(0.4, 1.3, easeOut3(l)) * grow, look.line, 1 - l, 0.1); }
      gkDrops(at, over, seed, 12, kin, 3, 600, 0.12);
      return;
    }
    const hold = g.hold != null && t >= g.hold ? clampJ((t - g.hold) / Math.max(g.close - g.hold, 1), 0, 1) : 0, pop = omKeys([[800, 0], [960, 1.387], [1100, 1]], ms), out = g.end === 'expired' ? omKeys([[0.92, 1], [0.95, 1.343], [1, 0]], late) : 1, shrink = hold > 0.8 ? omKeys([[0.8, 1], [0.88, 1.34], [1, 0.1]], hold) : 1, size = out * shrink * grow;
    // Out of the creature: its shape, goo thrown up and down, rays.
    if (ms < 520) { gkBurst('gkSlime', add3(at, [0, 0, -0.2]), 1.5 * grow, ms, 420, [4, 4], kin.goo, 1, seed % 6, 0); gkStand('gkSplash', floor, 2, 2, ms, 520, [3, 3], kin.pale); gkDrops(at, ms, seed, 9, kin, 3.4, 500, 0.16); }
    if (kin.shape && ms < 620) { const l = ms / 620, w = kin.shape * grow * omKeys([[0, 1], [0.45, 1.5], [1, 1.05]], l); kjPut('gkShape' + of, pxFacing(at, w, w, 0, 0.2), { tint: kin.goo, alpha: 1, gone: lerp(0.02, 0.85, l * l) }); }
    if (g.of === 'planted') { const l = lifeOf(ms, 200, 330); if (l >= 0) gkRing(at, lerp(1.3, 0.2, l) * grow, [1, 0.75, 0.2], Math.sin(l * Math.PI), 0.12); if (ms > 280 && ms < 560) pxGlow('gkStar', pxFacing(at, 1.9 * grow, 1.9 * grow, 0, 0.5), [6, 4.4, 1.8], 1 - (ms - 280) / 280); }
    fdShadow(floor, 0.42 * grow, kin.goo.map(v => v * 0.25), 0.35); kjPut('gkArc', pxFlat(floor, 1.05 * grow, 0, 0.05), { tint: look.team, alpha: 0.8 * clampJ((ms - 700) / 300, 0, 1) * out, turn: beat * 0.05, span: 1, thick: 0.14 });
    const drop = clampJ((ms - 350) / 450, 0, 1); pxGlow('pxSoft', pxFacing(at, 1.1 * size, 1.1 * size, 0, -0.2), kin.glow, 0.5 * Math.min(1, ms / 300));
    if (drop > 0) {
      const blink = ms < 700 ? 0 : ms < 900 ? omKeys([[700, 0], [800, 1.38], [900, 1]], ms) : (ms % 2000 < 180 ? Math.abs((ms % 2000) / 90 - 1) * 0.9 + 0.1 : 1), w = kin.face * size * lerp(0.6, 1, easeOut3(drop));
      kjPut('gkDrop' + of, pxFacing(at, w, w, 0, 0.02), { alpha: drop, clock: ms / 1000, blink, melt: 1 - drop + late * 0.6 });
    }
    if (pop > 0) { const r = G.r * pop * size; kjPut('gkBubble', axes([r, 0, 0], [0, r, 0], [0, 0, r], at), { tint: look.team, deep: look.deep, line: look.line, alpha: 0.95, clock: ms / 1000, stir: 0.008 + 0.03 * late + 0.03 * hold }); }
    if (ms > 1000) for (let i = 0; i < 7; i++) { const a = ms / 1000 * (0.5 + 0.1 * (i % 3)) + i * 0.9, z = 0.16 * size * (0.7 + 0.5 * rnd(seed, i)); pxGlow('gkTri', pxFacing(add3(at, [Math.cos(a) * 0.4 * size, Math.sin(a) * 0.4 * size, 0.22 * size * Math.sin(a * 1.4 + i)]), z, z, a, 0.05), kin.tri, 0.9, {}, [2, 2, i % 4]); }
    if (hold > 0) gkRing(at, 0.62 * grow, [1, 1, 1], 0.95, 0.14, 0.25, Math.max(0.01, hold));
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  stage.marksPass(tex.kyTri);
  stage.drawnFloor(0, 0, 0, 1, () => undefined, 0);
  // What other agents have too, his when they are not in the pack: the soft light, the flare, the star, the ribbon, the bar, the concuss's loop.
  for (const [key, map] of [['pxSoft', tex.omGlowTex], ['pxWide', tex.fdFlare], ['pxStar', tex.pxStar]])
    if (!fx.hasPool(key)) pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('dlBar')) pool('dlBar', fx.cylinder, dlBarMaterial(), () => ({ tint: v3(), core: v3(), alpha: 1 }));
  if (!fx.hasPool('dlLoop')) pool('dlLoop', models['deadlock-loop'].geometry, dlCableMaterial(tex.dlStrip), () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }));
  if (!fx.hasPool('kyRibbon')) {
    const ribbonLook = kayoRibbonMaterial(tex.kyBlocks);
    fx.pool('kyRibbon', () => {
      const m = new THREE.Mesh(ribbonGeometry(24), ribbonLook);
      Object.assign(m.userData, { core: v3(), tint: v3(), alpha: 1, clock: 0, length: 1, blocks: 0 });
      return m;
    });
  }
  // The four creatures (each with its movements) and Mosh's copies; goo in its sheets, the pool, bubbles, the cone, the wedge, the dome, the
  // drops with their eyes, the goo on a face.
  const GK_MODEL = { gkMosh: 'mosh', gkClone: 'clone', gkDizzy: 'dizzy', gkWing: 'wingman', gkThrash: 'thrash', gkCone: 'cone', gkClover: 'clover' };
  const gkM = Object.fromEntries(Object.entries(GK_MODEL).map(([key, name]) => [key, models[`gekko-${name}`]]));
  // The drops' colour rows are read by position: no smaller copies of them.
  for (const k of ['gkRowC', 'gkRowE', 'gkRowQ', 'gkRowX']) { tex[k].generateMipmaps = false; tex[k].minFilter = THREE.LinearFilter; tex[k].needsUpdate = true; }
  const gkData = () => ({ foe: 0, gone: 0, edge: v3(), lamp: 1 }), gkLooks = (df, foe, mrae, under) => [false, true].map(depth => gekkoSkinMaterial(df, foe, mrae, tex.gkCells, under, depth));
  const gkMoving = (key, of, [look, depth]) => fx.pool(key, () => { const { geometry, rigged } = kjRigged(of), m = twinned(new THREE.Mesh(geometry, look), new THREE.Mesh(geometry, depth)); Object.assign(m.userData, gkData(), { rigged }); return m; });
  const gkStill = (key, geometry, [look, depth], data) => fx.pool(key, () => { const m = twinned(new THREE.Mesh(geometry, look), new THREE.Mesh(geometry, depth)); Object.assign(m.userData, data()); return m; });
  gkMoving('gkDizzy', gkM.gkDizzy, gkLooks(tex.gkDizzyDF, tex.gkDizzyFoe, tex.gkDizzyMRAE, [0.2, 0.75, 1])); gkMoving('gkWing', gkM.gkWing, gkLooks(tex.gkWingDF, tex.gkWingFoe, tex.gkWingMRAE, [1, 0.95, 0.1])); gkMoving('gkThrash', gkM.gkThrash, gkLooks(tex.gkThrashDF, tex.gkThrashFoe, tex.gkThrashMRAE, [1, 0.3, 0.75]));
  gkStill('gkMosh', gkM.gkMosh.geometry, gkLooks(tex.gkMoshDF, tex.gkMoshDF, tex.gkMoshMRAE, [0.6, 1, 0.1]), gkData); gkStill('gkClone', gkM.gkClone.geometry, [false, true].map(depth => gekkoCloneMaterial(tex.gkFaceMask, tex.gkCells, depth)), () => ({ tint: v3(), rim: v3(), gone: 0, pale: 0 }));
  const gkCard = () => ({ tint: v3(), alpha: 1, cell: v4() });
  for (const [key, map, two] of [['gkMoco', tex.gkMoco], ['gkWorm', tex.gkWorm], ['gkDrop', tex.gkDrop], ['gkSlime', tex.gkSlime], ['gkSplash', tex.gkSplash], ['gkCrown', tex.gkCrown], ['gkIdle', tex.gkIdle], ['gkColumn', tex.gkColumn, true], ['gkBurst', tex.gkBurst, true], ['gkFoot', tex.gkFoot, true], ['gkCrescent', tex.gkCrescent], ['gkSpikes', tex.gkSpikes]]) pool(key, fx.square, gekkoGooMaterial(map, two), gkCard);
  for (const [key, map, channel] of [['gkZig', tex.gkZig], ['gkSwirl', tex.gkSwirl, 'a'], ['gkPlasma', tex.gkPlasma, 'a'], ['gkSpray', tex.gkSpray], ['gkHook', tex.gkHook], ['gkPuff', tex.gkPuff, 'a'], ['gkSparkle', tex.gkSparkle, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), gkCard);
  for (const [key, map, channel] of [['gkTri', tex.gkTri, 'a'], ['gkStar', tex.gkStar]]) pool(key, fx.square, phoenixLightMaterial(map, channel), () => ({ ...gkCard(), foot: -1e4 }));
  for (const [key, map, mask] of [['gkBang', tex.gkBang], ['gkBangFoe', tex.gkBangFoe], ['gkDark', tex.gkDark, tex.gkDarkMask], ['gkDarkFoe', tex.gkDarkFoe, tex.gkDarkMask], ['gkCover', tex.gkCover, tex.gkCover], ['gkComet', tex.gkComet]]) pool(key, fx.square, gekkoPictureMaterial(map, mask), gkCard);
  pool('gkArc', fx.square, killjoyArcMaterial(), () => ({ tint: v3(), alpha: 1, turn: 0, span: 0.5, thick: 0.07 }));
  pool('gkPool', fx.square, gekkoPoolMaterial(tex.gkTiles, tex.gkCells), () => ({ tint: v3(), lip: v3(), alpha: 1, front: 1, clock: 0, bright: 0, wave: -9 }));
  const gkBall = new THREE.SphereGeometry(1, 48, 32);
  pool('gkBubble', gkBall, gekkoBubbleMaterial(tex.gkTiles, tex.gkBands), () => ({ tint: v3(), deep: v3(), line: v3(), alpha: 1, clock: 0, stir: 0 }));
  pool('gkDome', gkBall, gekkoDomeMaterial(tex.gkStripes, tex.gkWalls), () => ({ tint: v3(), line: v3(), alpha: 1, gone: 0, clock: 0 }));
  pool('gkCone', gkM.gkCone.geometry, gekkoConeMaterial(tex.gkFlame, tex.gkStripes), () => ({ tint: v3(), hot: v3(), alpha: 1, gone: 0, clock: 0 }));
  pool('gkClover', gkM.gkClover.geometry, meddleSpikeMaterial(), () => ({ tint: v3(), alpha: 1 }));
  pool('gkWedge', fx.square, gekkoWedgeMaterial(tex.gkMarble), () => ({ tint: v3(), far: v3(), alpha: 1, clock: 0, front: 1 }));
  pool('gkTongues', fx.square, gekkoTonguesMaterial(tex.gkTongues), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  pool('gkSplat', fx.square, gekkoSplatMaterial(tex.gkSplat, tex.gkInk), () => ({ tint: v3(), deep: v3(), line: v3(), alpha: 1, gone: 0, clock: 0 }));
  for (const [of, drop, row, eyes, shape] of [['moshpit', tex.gkBlobC, tex.gkRowC, tex.gkEyesC], ['dizzy', tex.gkBlobE, tex.gkRowE, tex.gkEyesE, tex.gkShapeE], ['wingman', tex.gkBlobQ, tex.gkRowQ, tex.gkEyesQ, tex.gkShapeQ], ['thrash', tex.gkBlobX, tex.gkRowX, tex.gkEyesX, tex.gkShapeX]]) {
    pool('gkDrop' + of, fx.square, gekkoDropMaterial(drop, row, eyes, GK_KIN[of].face / GK_KIN[of].blob), () => ({ alpha: 1, clock: 0, blink: 1, melt: 0 }));
    if (shape) pool('gkShape' + of, fx.square, gekkoShapeMaterial(shape), () => ({ tint: v3(), alpha: 1, gone: 0 }));
  }

  /** What the map decides, once per shape: the goo's floor and spots; the runner's way; whom a wall hid from the burst. */
  function settle(g) {
    if (g.settled) return;
    g.settled = true;
    if (g.kind === 'moshpit') {
      const floor = g.goo = netFloor(stage.ground, stage.blocked, g.at, 5.7);
      g.spots = gooSpots(floor, g.at); g.cells = g.spots;
    } else if (g.kind === 'wingman' || g.kind === 'thrash') {
      g.track = runTrack(stage.ground, stage.blocked, g, GEKKO[g.kind === 'wingman' ? 'wing' : 'thrash'].floor);
      const list = g.kind === 'wingman' ? 'hits' : 'held', from = g.kind === 'wingman' ? add3(g.stop, [0, 0, 1.07]) : g.at;
      g[list] = g[list].filter(h => { if (!h.path.length) return false; const d = sub3(pathAt(h.path, h.from), from), far = Math.hypot(...d); return far < 0.5 || !stage.ray(from, mul3(d, 1 / far), far - 0.3); });
    }
  }
  /** The goo's mesh, once, round where Mosh landed: a 0.2 m grid over that floor, raised to what is drawn there when that is higher (up to
   *  30 cm), each corner with its distance to the goo's edge and to the middle. */
  function poolGeometry(g) {
    if (g.poolGeo) return g.poolGeo;
    const STEP = 0.2, at = g.at, floor = g.goo, drawn = stage.drawnFloor(at[0], at[1], 6, STEP, (i, j) => floor.at(i * STEP, j * STEP), 0.3), n = Math.ceil(6 / STEP), pos = [], st = [], extra = [], idx = [], made = new Map();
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

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      settle(shape);
      if (shape.kind === 'moshpit') drawMoshPit3d(shape);
      else if (shape.kind === 'dizzy') drawDizzy3d(shape);
      else if (shape.kind === 'wingman') drawWingman3d(shape);
      else if (shape.kind === 'thrash') drawThrash3d(shape);
      else if (shape.kind === 'globule') drawGlobule3d(shape);
    },
  };
}
