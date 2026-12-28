// Deadlock in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's GravNet, Sonic Sensor, Barrier Mesh and Annihilation
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes deadlockShapes.ts makes out of the replay file. The game's own
// models and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for
// the app's effects kit (by C:\Claude-tools\map-3d\checks\gen_deadlock_app.py), then the app's glue. A change to the page's Deadlock
// goes here too. From the game files (13.11):
// GravNet: the grenade on its ribbon; where it lands the ring to 6.3 m in 0.7 s, whipping cables, and the net over the floor round it, bright
//   at 0.6 s, gone at 2.4 s. The net is blue for both teams (the game's); only the flight tells the side. Who is caught: cables circling the
//   body and a small net under it until they pull it off.
// Sonic Sensor: the disc on its wall, a wire drawing round it as it settles, then its listening crescents. Triggered: the floor in front
//   (9 m deep, 9 m wide) lights up in the team's colour for 0.5 s, the sensor bursts at 0.35 s, then the eruption: sheets of energy on both
//   sides, twisting cables, rocks. Shot, switched off (she died) or picked up.
// Barrier Mesh: the disc, its nodes flying out; at 1 s the walls, 3 m high, from the middle to each node; the flash as they harden at 3 s;
//   each goes with its node, all with the middle.
// Annihilation: the tube of wires along the shot and its one bounce, the 6.5 m ball at its end; caught: the cocoon, pulled back on its cable
//   to the knot where she stood; killed, freed or missed.
// The app's own: the net's floor, the nodes' places and the tube's way are worked out of the map (deadlockMap.js), once per shape; the
// page has them from the raw replay. The body in the cocoon is not hidden: the app's players are the stage's own figures. The random
// spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, min, abs, pow, sin, atan, fract, floor, select, dot, normalize,
  dFdx, dFdy, positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, dot3, crossJ, normJ, axes, unrealAxes, frameAlong, lerp, clampJ, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';
import { barrierArms, netFloor, tubeLegs } from './deadlockMap.js';

const PARTS = ['ballstrands', 'ballwires', 'charge', 'cocoon', 'core', 'grenade', 'jam', 'knot', 'loop', 'part1', 'part2', 'part3', 'ring', 'rip', 'rock', 'sensor', 'strands', 'swirl', 'tubein', 'tubeout', 'tubestrand', 'twist4', 'twist6', 'whip', 'whipb', 'wrap1', 'wrap2', 'wrap3'];
/** The pack's models Deadlock needs, and the textures by role (Omen's soft disc, Phoenix's star and ring, Fade's flare and KAY/O's flare, blocks and triangles too). */
export const DEADLOCK_MODELS = PARTS.map(n => `deadlock-${n}`);
export const DEADLOCK_ROLES = [
  'dlGrenDF', 'dlGrenMRAE', 'dlNet', 'dlBands', 'dlRock', 'dlSensorDF', 'dlSensorMRAE', 'dlCurved', 'dlEars', 'dlMarks', 'dlEnergy', 'dlWires', 'dlOff', 'dlDots',
  'dlJamDF', 'dlJamMRAE', 'dlWallBlur', 'dlWall', 'dlChaos', 'dlStrip', 'dlEat', 'omGlowTex', 'pxStar', 'pxStrip', 'fdFlare', 'kyFlares', 'kyBlocks', 'kyTri',
];
export const DEADLOCK_KINDS = ['gravnet', 'sensor', 'fissure', 'barriermesh', 'annihilation'];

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

/** Deadlock's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape; `stage` for the map's floor and faces and the marks on them. */
export function createDeadlock(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

  // ── What the map decides, once per shape (deadlockMap.js) ──────────────────
  const NET_STEP = 0.2, NODE_SPEED = 0.0375;   // the net's grid (m); a node's way out (m a ms, the replay's 36 to 42 m/s)
  /** The net's mesh round its middle: a 0.2 m grid over its floor, raised to what is drawn there when that is higher (a rug, a step), each
   *  corner with its distance to the net's edge and to the middle; and spots over it, 0.8 m apart, for the loose cables. */
  function netOf(g) {
    if (g.net) return g.net;
    const at = g.at, own = netFloor(stage.ground, stage.blocked, at), n = Math.ceil(DEADLOCK.net.reach / NET_STEP), pos = [], st = [], extra = [], idx = [], spots = [], made = new Map();
    const drawn = stage.drawnFloor(at[0], at[1], DEADLOCK.net.reach, NET_STEP, (i, j) => own.at(i * NET_STEP, j * NET_STEP), 0.3);
    const corner = (i, j) => {
      const k = i * 1000 + j;
      if (made.has(k)) return made.get(k);
      const dx = i * NET_STEP, dy = j * NET_STEP, z = drawn(i, j);
      let id = -1;
      if (z !== undefined) {
        id = pos.length / 3; pos.push(dx, dy, z - at[2] + 0.03); st.push(0, 0); extra.push(own.toEdge(dx, dy), Math.hypot(dx, dy));
        if (i % 4 === 0 && j % 4 === 0) spots.push([at[0] + dx, at[1] + dy, z]);
      }
      made.set(k, id);
      return id;
    };
    for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
      const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i, j + 1), corner(i + 1, j + 1)];
      if (a >= 0 && b >= 0 && c >= 0) idx.push(a, b, c);
      if (b >= 0 && d >= 0 && c >= 0) idx.push(b, d, c);
    }
    return (g.net = { geo: pxGeometry(pos, st, 'aPool', extra, idx), spots });
  }
  /** The barrier's nodes: where each stands, when it gets there, when its wall stands and hardens (never, if it is gone before). */
  const armsOf = g => (g.landed === null ? [] : g.arms ??= barrierArms(stage.ray, g.at, g.nodes.length).map((a, i) => ({
    ...g.nodes[i], at: a.at, there: g.landed + Math.max(40, a.far / NODE_SPEED), solid: g.landed + 1000, fort: Math.min(g.nodes[i].end, g.close) >= g.landed + 3005 ? g.landed + 3005 : null,
  })));
  /** Annihilation's way, 40 m from her eyes with its one bounce. */
  const legsOf = g => g.legs ??= tubeLegs(stage.ray, g.at, g.aim);

  // ── From the page: the kit she draws with, her materials and her draws ──────────────────────────────────────────
  const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  /** The axes turned by `a` about their own z. */
  const turnAbout = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [add3(mul3(x, c), mul3(y, s)), add3(mul3(x, -s), mul3(y, c)), z]; };
  /** Upright axes whose x looks at the eye (the game's camera-facing meshes: X to the camera, Z up). */
  const facingUp = at => { const d = sub3(fx.eyeAt(), at); return frameAlong(Math.hypot(d[0], d[1]) < 1e-3 ? [1, 0, 0] : [d[0], d[1], 0]); };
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
  /** Phoenix_E_TelegraphicRiing: AnimStrip_VFX's streaks laid round a circle (V 8d − 7: the outer eighth), ragged; and
   *  Phoenix_Q_SolarRing_Inst (`wavy`): the wavy band round the orb. */
  function phoenixRingMaterial(strip, wavy = false) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, d = p.length(), a = pxAround(p.y, p.x);
      Discard(d.greaterThanEqual(1));
      const v = wavy ? d.mul(1.35).sub(0.35) : d.mul(8).sub(7).div(1.35).add(0.2);
      const k = texture(strip, vec2(a.mul(wavy ? 2 : 1).add(clock.mul(wavy ? 1 : 0)), clamp(v, 0.01, 0.99))).r;
      const band = wavy ? smoothstep(0.3, 0.6, d).mul(smoothstep(0.85, 1, d).oneMinus()) : smoothstep(0.8, 0.9, d);
      return pxLight(tint.mul(k.mul(k).mul(wavy ? 1 : 0.9)).mul(band).mul(alpha));
    })();
    return m;
  }
  /** Squares for them, `w` by `h` metres whole: facing the eye, standing on the floor turned to the eye, flat on the floor. */
  const pxFacing = (at, w, h, rot = 0, lift = 0.1) => fx.facingSquare(w / 2, h / 2, at, rot, lift);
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
    return mesh;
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
  /** An open tube, radius 1, from z = 0 to 1. */
  function openCylinder(n) {
    const pos = [], idx = [], nor = [];
    for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); pos.push(c, s, 0, c, s, 1); nor.push(c, s, 0, c, s, 0); if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k, k + 1, k - 1); } }
    const g = new THREE.BufferGeometry();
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

  const DEADLOCK = { net: { reach: 6.5, gone: 2400 }, fissure: { deep: 9, half: 4.5 }, wall: { high: 3, base: 0.18 }, tube: { r: 1.55, ball: 6.5 }, cocoon: { base: 0.62, high: 2.96 } };
  const DL_SIDE = {
    ally: { ribbon: gameRGB([0.32, 0.53, 1]), glow: [0.8, 2, 10], line: [0.2, 0.62, 1], line2: [0.75, 0.93, 1], dark: [0.02, 0.06, 0.32], wall: [0.13, 0.62, 0.72], knot: [[0.02, 0.05, 0.3], [0.1, 0.35, 0.95], [0.6, 1, 0.92]],
      wire: [0.069, 0.178, 0.776], hot: [1.4, 5, 10], beam: [1, 10, 60] },
    enemy: { ribbon: gameRGB([1, 0, 0]), glow: [5, 0.3, 0.2], line: [0.95, 0.1, 0.06], line2: [1, 0.72, 0.6], dark: [0.26, 0.01, 0.02], wall: [0.9, 0.12, 0.08], knot: [[0.24, 0.01, 0.02], [0.88, 0.1, 0.05], [1, 0.75, 0.55]],
      wire: [0.888, 0.069, 0.15], hot: [10, 0.9, 0.6], beam: [30, 1.4, 1] },
  };
  const DL_SPARK = [0.31, 2.7, 5];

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
  /** The knots and the cocoon (Cable_E_Node_MI, Cable_X_Cocoon_HeathTest_M): woven strips, hard-edged, dark to bright, a rim of the bright;
   *  eaten away by her wire dissolve as `gone` rises. `rows`: how many strips over the mesh. */
  function dlWeaveMaterial(strip, lines, eat, rows) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const dark = userData('dark', 'vec3'), tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), clock = userData('clock', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV();
      Discard(texture(eat, st.mul(vec2(1, 2))).r.sub(0.3).div(0.7).mul(0.96).add(0.02).lessThan(gone));
      const a = texture(strip, vec2(st.x.mul(2).add(clock.mul(0.35)), fract(st.y.mul(rows).add(st.x)).mul(0.7).add(0.15))).r, b = texture(lines, st.mul(vec2(2, rows * 0.5)).add(vec2(clock.mul(0.5), 0))).a;
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.4).add(0.65), k = clamp(a.mul(2.2), 0, 1), rim = pow(facingK().oneMinus(), 3);
      return vec4(fx.untoneHeld(mix(mix(dark, tint, smoothstep(0.15, 0.85, k)).mul(light), hot, clamp(b.mul(1.3).add(rim.mul(0.55)).add(pow(k, 6).mul(0.4)), 0, 1))), 1);
    })();
    return m;
  }
  /** NetToss_PatchTechDecal on the floor's cells: the lens-shaped pattern tiled to a net (red: the wires, green: their glow, blue: their
   *  shadow), pulled to the middle, a line inside its edge. aPool: how far the edge is, and the middle, in metres. */
  function dlNetMaterial(pattern) {
    const m = fx.overlay();
    const strength = userData('strength', 'float'), clock = userData('clock', 'float'), bend = userData('bend', 'float'), open = userData('open', 'float');
    m.colorNode = Fn(() => {
      const far = attribute('aPool', 'vec2'), r = far.y, p = positionLocal.xy.mul(bend.mul(smoothstep(0, 4, r).oneMinus()).mul(0.35).add(1)).div(1.15);
      const pic = texture(pattern, fract(p.mul(0.5)).mul(2).sub(1).abs());
      const inside = smoothstep(0, 0.35, far.x).mul(smoothstep(open.sub(0.6), open, r).oneMinus()), rim = smoothstep(0.03, 0.1, far.x).mul(smoothstep(0.2, 0.32, far.x).oneMinus());
      const glint = sin(p.x.add(p.y).mul(1.7).sub(clock.mul(9))).mul(0.5).add(0.5), wire = max(pic.r, rim.mul(0.9)), s = min(strength, 1.6);
      const c = mix(mix(vec3(0, 0.02, 0.13), vec3(0.03, 0.3, 0.95), clamp(pic.g.mul(1.2).add(0.15), 0, 1)), mix(vec3(0.3, 0.72, 1), vec3(0.85, 1, 1), glint.mul(s).mul(0.6)), smoothstep(0.25, 0.75, wire));
      const a = max(max(wire, pic.g.mul(0.8)), pic.b.mul(0.55).add(0.2));
      return vec4(fx.untoneHeld(c), clamp(a.mul(inside.max(rim.mul(0.8))).mul(s), 0, 0.96));
    })();
    return m;
  }
  /** The ring of the landing (EQ_Bomb_radial_Burst): flowing bands round it, with a dark side. */
  function dlRingMaterial(bands) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), v = st.y.sub(0.13).mul(4), b = texture(bands, vec2(st.x.mul(2).add(clock), v.mul(0.9).add(0.05))), up = smoothstep(0, 0.12, v).mul(smoothstep(0.7, 1, v).oneMinus());
      return vec4(fx.untoneHeld(mix(dark, tint, b.r)), b.a.mul(up).mul(alpha));
    })();
    return m;
  }
  /** The barrier's sheet (Cable_E_Wall_wireBLUR): straight slanting wires every 2.5 m, their halo, a film of the team's colour; it comes and goes
   *  through her wire dissolve. On a square from -1 to 1. */
  function dlSheetMaterial(sharp, halo, eat) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float'), length = userData('length', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float'), flash = userData('flash', 'float');
    m.colorNode = Fn(() => {
      const q = positionLocal.xy.mul(0.5).add(0.5), p = q.mul(vec2(length, DEADLOCK.wall.high));
      Discard(texture(eat, p.div(5)).r.sub(0.3).div(0.7).mul(0.96).add(0.02).lessThan(gone));
      const st = p.div(2.5).add(vec2(clock.mul(0.023), 0)), w = texture(sharp, st).r, w2 = texture(sharp, st.mul(vec2(-1, 1)).mul(0.8).add(0.37)).r, h = texture(halo, st).r;
      const foot = smoothstep(0, 0.45, q.y).oneMinus(), wire = clamp(w.mul(1.5).add(w2.mul(0.8)), 0, 1);
      return vec4(fx.untoneHeld(mix(mix(tint.mul(0.75), tint, h), core, clamp(wire.mul(0.7).add(flash.mul(0.6)), 0, 1))), clamp(wire.mul(0.75).add(h.mul(0.22)).add(0.17).add(foot.mul(0.16)).add(flash.mul(0.4)), 0, 0.95).mul(alpha));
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
  /** The fissure on the floor (Cable_Wire_pattern_01, one tile per 5 m: red the wires, green their glow, blue their shadow), its edge broken
   *  into dots. aPool: metres in front of the sensor, and to its side. */
  function dlFissureMaterial(pattern, dots) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), burst = userData('burst', 'float');
    m.colorNode = Fn(() => {
      const at = attribute('aPool', 'vec2'), edge = min(min(at.x, float(DEADLOCK.fissure.deep).sub(at.x)), float(DEADLOCK.fissure.half).sub(abs(at.y)));
      const wob = vec2(sin(at.y.mul(1.3).add(clock.mul(7))), sin(at.x.mul(1.1).add(clock.mul(6)))).mul(0.08), s = texture(pattern, at.add(wob).div(5)), s2 = texture(pattern, at.yx.sub(wob).div(3.4).add(0.4));
      const dot2 = texture(dots, at.div(1.6)).r, inside = clamp(smoothstep(0, 0.9, edge).add(dot2.mul(smoothstep(-0.1, 0.15, edge))), 0, 1), line = smoothstep(0.02, 0.07, edge).mul(smoothstep(0.12, 0.2, edge).oneMinus());
      const wire = clamp(max(s.r, s2.r.mul(0.75)).mul(2.2).add(line), 0, 1), glow = clamp(max(s.g, s2.g.mul(0.7)).mul(1.3).add(burst.mul(0.35)), 0, 1);
      return vec4(fx.untoneHeld(mix(mix(dark, tint, glow), core, wire.mul(burst.mul(0.4).add(0.6)))), clamp(max(wire, glow.mul(0.75)).add(max(s.b, s2.b).mul(0.35)).add(0.36), 0, 0.96).mul(max(inside, line)).mul(alpha));
    })();
    return m;
  }
  /** The sheets of energy (Cable_Q_sensorEnergy_TFX, 4 x 4: each colour channel its own eruption, `pick` which): hot at their heart. */
  function dlEnergyMaterial(sheet) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), cell = userData('cell', 'vec4'), pick = userData('pick', 'vec3');
    m.colorNode = Fn(() => {
      const q = clamp(vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), 0.01, 0.99), k = dot(texture(sheet, cell.xy.add(q.mul(cell.zw))).rgb, pick);
      return vec4(fx.untoneHeld(mix(mix(dark, tint, smoothstep(0.1, 0.5, k)), core, smoothstep(0.55, 0.95, k))), smoothstep(0.08, 0.4, k).mul(alpha));
    })();
    return m;
  }
  /** The fissure's borders, upright: firm at their foot, thin curved wires in them. On a square from -1 to 1. */
  function dlCurtainMaterial(wires) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const q = positionLocal.xy.mul(0.5).add(0.5), up = q.y.oneMinus(), w = texture(wires, q.mul(vec2(3, 0.6)).add(vec2(clock.mul(0.5), 0))).r;
      return vec4(fx.untoneHeld(mix(tint, core, w)), clamp(up.mul(up).mul(0.6).add(w.mul(up).mul(0.8)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** The glass of the tube and the ball (Cable_X_Warning_FresnelTube, Warning_End): its rim, her slanting wires in it. `tube`: an open
   *  cylinder of radius 1, `length` metres long; else a ball. */
  function dlGlassMaterial(wires, tube) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), alpha = userData('alpha', 'float'), length = userData('length', 'float'), clock = userData('clock', 'float'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const a = pxAround(positionLocal.y, positionLocal.x), z = tube ? positionLocal.z.mul(length).div(3) : positionLocal.z.mul(1.6), rim = facingK().oneMinus();
      const w = texture(wires, vec2(a.mul(tube ? 3 : 6), z.add(clock.mul(tube ? 0.4 : 0.05)))).r, k = clamp(pow(rim, 3).mul(0.6).add(w.mul(0.75)).add(0.05), 0, 1);
      return vec4(fx.untoneHeld(mix(tint, core, clamp(w.add(pow(rim, 6).mul(0.4)), 0, 1))), k.mul(alpha).mul(step(gone, w.mul(0.5).add(fract(sin(floor(a.mul(40)).mul(12.9).add(floor(z.mul(12)).mul(78.2))).mul(4375.8)).mul(0.5)).add(0.001))));
    })();
    return m;
  }
  /** Her lines are 2 mm strips in the files; their material thickens them. So here: each pair of points across, `wide` cm apart. */
  function dlWiden(geometry, wide) {
    const pos = geometry.attributes.position, st = geometry.attributes.uv, rows = new Map();
    for (let i = 0; i < pos.count; i++) { const k = Math.round(st.getY(i) * 1e4) + ',' + Math.floor(i / 1e6); rows.set(k, [...(rows.get(k) || []), i]); }
    for (const list of rows.values()) for (const i of list) {
      // The point across from it: the nearest of the same row on the other edge.
      let best = -1, near = 1e9;
      for (const j of list) { if (Math.abs(st.getX(i) - st.getX(j)) < 0.5) continue; const d = Math.hypot(pos.getX(i) - pos.getX(j), pos.getY(i) - pos.getY(j), pos.getZ(i) - pos.getZ(j)); if (d < near) { near = d; best = j; } }
      if (best < i) continue;
      const a = [pos.getX(i), pos.getY(i), pos.getZ(i)], b = [pos.getX(best), pos.getY(best), pos.getZ(best)], mid = lerp3(a, b, 0.5), d = mul3(sub3(b, a), wide / 2 / Math.max(near, 1e-4));
      pos.setXYZ(i, ...sub3(mid, d)); pos.setXYZ(best, ...add3(mid, d));
    }
    pos.needsUpdate = true;
    return geometry;
  }
  /** The square a caught body stands on (NetToss_C_Netted_FakeDecal, 5 m; ours 3.2 m, so it stays theirs), with the net's own distances. */
  function dlSmallNet() {
    const pos = [], extra = [], idx = [], n = 8, half = 1.6;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const x = (i / n * 2 - 1) * half, y = (j / n * 2 - 1) * half, r = Math.hypot(x, y);
      pos.push(x, y, 0); extra.push(Math.max(half - r, 0), r);
      if (i && j) { const k = i * (n + 1) + j; idx.push(k - n - 2, k - 1, k - n - 1, k - 1, k, k - n - 1); }
    }
    return pxGeometry(pos, pos.flatMap((_, i) => (i % 3 ? [] : [0, 0])), 'aPool', extra, idx);
  }
  /** The floor in front of a sensor, `deep` by twice `half` metres, on the map's own heights where that is the same floor. */
  function dlFissureGeometry(g, out, side) {
    if (g.floorGeo) return g.floorGeo;
    const { deep, half } = DEADLOCK.fissure, STEP = 0.25, front = add3(g.at, mul3(out, 0.8)), own = stage.floorUnder(front[0], front[1], front[2] + 0.1, 8) ?? g.at[2] - 1.2;
    g.floor = own;
    const pos = [], st = [], extra = [], idx = [], ids = new Map(), nx = Math.round(deep / STEP), ny = Math.round(2 * half / STEP);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const a = i * STEP, b = j * STEP - half, x = g.at[0] + out[0] * a + side[0] * b, y = g.at[1] + out[1] * a + side[1] * b, h = stage.ground(x, y);
      ids.set(i * 1000 + j, pos.length / 3);
      pos.push(x - g.at[0], y - g.at[1], (Number.isFinite(h) && Math.abs(h - own) < 0.7 ? h : own) - g.at[2] + 0.03); st.push(0, 0); extra.push(a, b);
      if (i && j) { const k = (p, q) => ids.get(p * 1000 + q); idx.push(k(i - 1, j - 1), k(i, j - 1), k(i - 1, j), k(i, j - 1), k(i, j), k(i - 1, j)); }
    }
    g.floorGeo = pxGeometry(pos, st, 'aPool', extra, idx);
    return g.floorGeo;
  }

  // The pieces.
  /** One of her cables: the mesh `key` in the frame `f`, `s` its scale in metres per cm (or three), shown from `from` to `to`. */
  const dlCable = (key, f, s, at, tint, core, alpha, from = -0.2, to = 1.2, clock = 0) => (alpha > 0.01 ? fdPut(key, f, s, at, { tint, core, alpha: Math.min(alpha, 1), from, to, clock, soft: 0.12 }) : null);
  /** A bar from `a` to `b`, `r` metres thick but never thinner than about two pixels; `k` how much of it there is. */
  function dlBar(a, b, r, tint, core, alpha, k = 1) {
    if (!(alpha > 0.01) || k <= 0) return;
    const d = mul3(sub3(b, a), Math.min(k, 1)), [, y, z] = frameAlong(d), wide = r * fx.grown(r, 1.6, lerp3(a, b, 0.5), 6);
    const u = fx.place(fx.take('dlBar'), axes(mul3(y, wide), mul3(z, wide), d, a)).userData;
    u.alpha = alpha; u.tint.set(...tint); u.core.set(...core);
  }
  const lerp3 = (a, b, k) => [0, 1, 2].map(i => lerp(a[i], b[i], k));
  /** Sparks thrown from `at`, up to `v` m/s, falling. */
  function dlSparks(at, ms, seed, count, tint, v = 5, life = 500, n = [0, 0, 1]) {
    for (let i = 0; i < count; i++) {
      const own = life * lerp(0.4, 1.2, rnd(seed, i + 900)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, d0 = kyDir(seed, i + 920), d = dot3(d0, n) < 0 ? sub3(d0, mul3(n, 2 * dot3(d0, n))) : d0, speed = v * lerp(0.4, 1, rnd(seed, i + 940));
      kyStrip('pxSoft', add3(at, add3(mul3(d, speed * s), [0, 0, -4.9 * s * s])), normJ(add3(d, [0, 0, -s])), 0.35 * (1 - l) + 0.05, 0.05 * fx.grown(0.05, 2.5, at, 4), tint, 1.8 * (1 - l));
    }
  }
  /** Her knot (Cable_E_Node_point): woven, facing the eye about its height, `s` its scale. */
  function dlKnot(key, at, s, look, clock, gone = 0) {
    if (!(s > 0.001) || gone >= 1) return;
    const [dark, tint, hot] = look.knot; fdPut(key, facingUp(at), s, at, { dark, tint, hot, clock, gone });
  }

  // GravNet.
  function drawGravNet3d(g) {
    const t = now.t, look = DL_SIDE[g.side], seed = seedOf(`deadlock:${g.effect}`), zero = g.landed ?? g.close, ms = t - g.launch, e = t - zero;
    if (ms < 0) return;
    if (g.track?.length > 1) {
      kyTrail(g.track, t, g.launch, zero, 450, 0.075, 0, { tint: look.ribbon, core: look.ribbon.map(v => lerp(v, 1, 0.6)) });
      if (e < 0) {
        const p = pathAt(g.track, t), d = sub3(pathAt(g.track, t + 30), p), f = frameAlong(Math.hypot(...d) < 1e-4 ? [1, 0, 0] : d), a = ms / 1000 * 11, grow = fx.grown(0.15, 9, p, 5);
        const x = add3(mul3(f[0], Math.cos(a)), mul3(f[2], Math.sin(a))), z = add3(mul3(f[0], -Math.sin(a)), mul3(f[2], Math.cos(a)));
        pxGlow('pxSoft', pxFacing(p, 0.8 * grow, 0.8 * grow, 0, -0.15 * grow), look.glow, 0.6);
        fdPut('dlGren', [x, f[1], z], 0.0125 * grow, p, { glow: look.line.map(v => v * 0.8) });
      }
    }
    if (e < 0 || g.landed == null) return;
    const at = g.at, up = add3(at, [0, 0, 0.3]);
    // The net, over the floor the map gives it, all at once.
    const floor = netOf(g);
    if (e < DEADLOCK.net.gone) pxShape('dlNet', floor.geo, { clock: e / 1000, open: 0.6 + 7.5 * Math.min(1, e / 120),
      bend: omKeys([[0, 3], [260, 0.6], [550, 1.6], [850, 0.6], [1150, 0]], e), strength: omKeys([[0, 0.55], [300, 0.7], [600, 1.77], [900, 1.31], [1500, 1.1], [1800, 1.08], [2100, 0.54], [2400, 0]], e) }, at);
    let l = lifeOf(e, 0, 700);
    if (l >= 0) {
      const s = lerp(0.56, 6.26, easeOut3(l)) / 57;
      fdPut('dlRing', FLAT, [s, s, s * 0.75], at, { tint: [0.72, 0.96, 1], dark: [0.02, 0.06, 0.3], alpha: 0.95 * (1 - l) ** 0.8, clock: l });
      fdPut('dlRing', turnAbout(FLAT, 2), [s * 0.72, s * 0.72, s * 0.9], at, { tint: [0.2, 0.75, 1], dark: [0.02, 0.05, 0.25], alpha: 0.7 * (1 - l), clock: -l });
    }
    if (e < 300) pxGlow('kyFlare', pxFacing(up, 11, 11, 0.4, 2), [1.2, 7, 9], 1.2 * (1 - e / 300));
    if (e < 250) pxGlow('pxSoft', pxFacing(up, 6, 6, 0, 1.5), [0.1, 3.4, 4.2], 0.7 * (1 - e / 250));
    for (let i = 0; i < 12; i++) {   // the cables it throws out
      const k = lifeOf(e, (i % 3) * 40, lerp(400, 620, rnd(seed, i))); if (k < 0) continue;
      const a = (i + rnd(seed, i + 20)) / 12 * 6.283, f = frameAlong([Math.cos(a), Math.sin(a), lerp(-0.1, 0.25, rnd(seed, i + 40))]), s = 0.045 * lerp(0.6, 1.1, rnd(seed, i + 60)) * easeOut3(k * 1.6);
      dlCable(i % 3 ? 'dlWhipB' : 'dlWhip', i % 3 ? turnAbout(f, -Math.PI / 2) : turnAbout(f, -Math.PI / 4), i % 3 ? s : [s, s, s * 0.4], i % 3 ? add3(at, [0, 0, 0.15]) : at, [0.02, 0.4, 0.95], [0.6, 1, 1], 1.4 * (1 - k), k * 0.9 - 0.4, 1.2, k);
    }
    dlSparks(up, e, seed, 20, DL_SPARK, 6, 550);
    // Loose cables rising off the net.
    for (let i = 0; i < 26 && e < 2200; i++) {
      const life = lerp(350, 850, rnd(seed, i + 100)), born = rnd(seed, i + 130) * 1700, k = lifeOf(e, born, life); if (k < 0 || !floor.spots.length) continue;
      const p = floor.spots[Math.floor(rnd(seed, i + 160) * floor.spots.length)], a = rnd(seed, i + 190) * 6.283;
      dlCable('dlTwist4', turnAbout(FLAT, a), [0.011, 0.011, 0.018], add3(p, [0, 0, 0.12 + 0.2 * k]), [0.05, 0.35, 0.95], [0.6, 0.95, 1], omKeys([[0, 0], [0.5, 0.95], [1, 0]], k), k - 0.6, k + 0.6, k);
    }
    // Who is caught.
    for (const [i, n] of g.netted.entries()) {
      if (t < n.from || t >= n.to + 300 || !n.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(n.path, Math.min(t, n.to))), since = t - n.from, off = clampJ(1 - (t - n.to) / 300, 0, 1);
      if (since > 150) pxShape('dlNet', smallNet, { clock: since / 1000, bend: 0.8, open: 4, strength: Math.min(1, (since - 150) / 300) * off * (0.95 + 0.25 * Math.sin(since / 160)) }, add3(feet, [0, 0, 0.07]));
      for (let j = 0; j < 4; j++) {
        const slot = Math.floor(since / 325 + j / 4), q = (since / 325 + j / 4) % 1, id = slot * 7 + j * 31 + i * 101, s = out / 46 * lerp(0.95, 1.35, rnd(seed, id));
        const tilt = (rnd(seed, id + 1) - 0.5) * 0.7, f = turnAbout(FLAT, rnd(seed, id + 2) * 6.283 + q * 1.4), z = add3(mul3(f[2], Math.cos(tilt)), mul3(f[0], Math.sin(tilt))), x = add3(mul3(f[0], Math.cos(tilt)), mul3(f[2], -Math.sin(tilt)));
        dlCable('dlLoop', [x, f[1], z], [s, s, s * 1.8], add3(feet, [0, 0, (lerp(0.5, 1.15, rnd(seed, id + 3)) - 0.15 * q) * k]), [0.01, 0.35, 0.95], [0.6, 1, 1], omKeys([[0, 0], [0.2, 1], [0.7, 1], [1, 0]], q) * off, q * 1.2 - 0.75, q * 1.2 + 0.6, q);
      }
      for (let j = 0; j < 5; j++) {   // taut from the floor to the body
        const a = j * 1.2566 + seed, foot = add3(feet, [Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0.05]), hold = add3(feet, [Math.cos(a) * out * 0.7, Math.sin(a) * out * 0.7, (0.75 + 0.12 * (j % 3)) * k]);
        dlBar(foot, hold, 0.018, [0.02, 0.3, 0.9], [0.55, 0.95, 1], 0.9 * off, since / 200);
      }
    }
  }

  // Sonic Sensor.
  /** A sensor's own directions: out of the wall, to its side, up; and its body's (its local z out of the wall). */
  const dlWall = yaw => { const out = unrealAxes([0, yaw, 0])[0], side = unrealAxes([0, yaw, 0])[1]; return { out, side, up: [0, 0, 1], body: unrealAxes([-90, yaw, 0]) }; };
  function drawSensor3d(g) {
    const t = now.t, look = DL_SIDE[g.side], seed = seedOf(`deadlock:${g.effect}`), ms = t - g.open, w = dlWall(g.yaw), clock = ms / 1000, stop = g.close;
    if (ms < 0 || t > stop + 700) return;
    const at = g.at, gone = t - stop, grow = fx.grown(0.4, 9, at, 3.5), burst = g.trigger != null ? t - g.trigger : -1, off = g.off != null && t >= g.off;
    const front = add3(at, mul3(w.out, 0.06 + 0.04 * grow)), onWall = (key, wide, high, tint, alpha, of = null, lift = 0.03) => pxGlow(key, axes(mul3(w.side, wide / 2), mul3(w.up, high / 2), w.out, add3(at, mul3(w.out, lift))), tint, alpha, {}, of);
    if (gone < 0) {
      const back = g.end === 'picked' ? clampJ((t - stop + 150) / 150, 0, 1) : 0, fly = Math.max(0, 1 - ms / 200, back), shake = burst > 0 ? 0.03 * Math.min(1, burst / 350) : 0, p = add3(add3(at, mul3(w.out, 2.5 * fly)), mul3(w.side, Math.sin(clock * 90) * shake));
      const [x, y, z] = w.body, a = fly * 9, f = turnAbout([x, y, z], a);
      fdPut('dlSensor', f, 0.02 * grow * (1 + 0.15 * Math.max(0, burst) / 500), p, { glow: off ? [0, 0, 0] : look.line.map(v => v * (0.55 + 0.35 * Math.sin(clock * 4.2))) });
      if (burst < 0 && !off && ms > 200) onWall('pxSoft', 0.95 * grow, 0.95 * grow, look.glow, 0.45, null, 0.02);
    }
    // The wires drawing round it as it settles (2.4 s).
    let l = lifeOf(ms, 200, 2400);
    if (l >= 0 && burst < 0 && gone < 0) for (const k of [1, -1]) pxGlow('dlMark', axes(mul3(w.side, 1.6 * k), mul3(w.up, 1.7), w.out, add3(at, mul3(w.out, 0.03))), look.glow, 1.1 * omKeys([[0, 0], [0.1, 1], [0.5, 0.8], [1, 0]], l));
    // Listening: crescents running out to both sides, three every 1.5 s.
    if (g.armed != null && t >= g.armed && burst < 0 && !off && gone < 0) for (let i = 0; i < 3; i++) {
      const k = ((t - g.armed - i * 250) / 1500 % 1 + 1) % 1 * 2; if (k >= 1 || t - g.armed < i * 250) continue;
      const s = 0.5 * grow * (0.7 + 0.5 * k), away = (0.34 + 0.34 * k) * grow;
      for (const m of [1, -1]) pxGlow('dlEar', axes(mul3(w.side, -s / 2 * m), mul3(w.up, s / 2), w.out, add3(front, mul3(w.side, away * m))), look.wire.map(v => v * 9), 3 * Math.sin(Math.PI * Math.min(1, k * 1.2 + 0.1)) * (1 - k * 0.5), {}, [2, 2, (i + Math.floor((t - g.armed) / 1500)) % 4]);
    }
    // Heard: it charges, then bursts at 0.35 s.
    if (burst >= 0) {
      if (burst < 500) onWall('pxSoft', 1.6 * grow, 1.6 * grow, look.hot, 0.9 * Math.min(1, burst / 200));
      dlBurst(front, burst - 352, seed, w, look, true);
    } else if (g.end === 'shot' && gone >= 0) dlBurst(front, gone, seed, w, look, false);
    // Switched off: the crosses on its dead body.
    if (off && gone < 0) {
      const e = t - g.off;
      onWall('dlOff', 0.75 * grow, 0.75 * grow, [2.2, 2.2, 2.4], 0.9 * Math.min(1, e / 200) * (0.75 + 0.25 * Math.sin(e / 150)), null, 0.1 + 0.08 * grow);
      if (e < 400) onWall('pxRing', 1.8 * grow * (0.4 + e / 660), 1.8 * grow * (0.4 + e / 660), look.wire.map(v => v * 6), 1.3 * (1 - e / 400));
    }
  }
  /** The body breaking: its three parts, sparks, a flare; `hot`: the orange sparks of the eruption. */
  function dlBurst(at, e, seed, w, look, hot) {
    if (e < 0 || e > 700) return;
    for (let i = 0; i < 6; i++) {
      const s = e / 1000, d = normJ(add3(add3(w.out, mul3(w.side, rnd(seed, i + 300) * 2 - 1)), [0, 0, rnd(seed, i + 310) * 1.4 - 0.3])), v = lerp(3, 6, rnd(seed, i + 320));
      fdPut('dlPart' + (i % 3 + 1), turnAbout(w.body, s * lerp(6, 16, rnd(seed, i + 330))), 0.02 * (1 - e / 700), add3(at, add3(mul3(d, v * s), [0, 0, -5 * s * s])), { glow: look.line.map(k => k * 0.5) });
    }
    dlSparks(at, e, seed, 18, hot ? [10, 2.5, 0.8] : look.hot, 7, 450, w.out);
    if (e < 250) { pxGlow('kyFlare', pxFacing(at, 3, 3, 0.3, 0.4), hot ? [10, 3.5, 1] : look.hot, 1.4 * (1 - e / 250)); pxGlow('pxSoft', pxFacing(at, 2.4, 2.4, 0, 0.4), [0.2, 1.6, 2.4], 1 * (1 - e / 250)); }
  }
  function drawFissure3d(g) {
    const t = now.t, look = DL_SIDE[g.side], seed = seedOf(`deadlock:${g.effect}`), ms = t - g.open, e = t - g.erupt, w = dlWall(g.yaw), { deep, half } = DEADLOCK.fissure;
    if (ms < 0) return;
    if (e < 750) {
      const geo = dlFissureGeometry(g, w.out, w.side), floor = g.floor, spot = (x, y, z = 0) => { const p = add3(g.at, add3(mul3(w.out, x), mul3(w.side, y))); return [p[0], p[1], floor + z]; };
      const tell = e < 0;
      const u = pxShape('dlFissure', geo, { clock: ms / 1000, burst: tell ? 0 : omKeys([[0, 1], [90, 1], [260, 0.4], [500, 0]], e), alpha: tell ? Math.min(1, ms / 60) * (0.8 + 0.2 * Math.sin(ms / 28)) : omKeys([[0, 1], [420, 0.9], [750, 0]], e) }, g.at).userData;
      u.tint.set(...(tell ? look.line : [0.1, 0.4, 1])); u.core.set(...(tell ? look.line2 : [0.85, 1, 1])); u.dark.set(...(tell ? look.dark : [0.02, 0.04, 0.3]));
      // Its borders, upright at both sides and far end.
      const wall = (a, b, high, alpha) => { const mid = lerp3(a, b, 0.5), d = mul3(sub3(b, a), 0.5); fdPut('dlCurtain', [d, [0, 0, 1], w.out], [1, high / 2, 1], add3(mid, [0, 0, high / 2]), { tint: look.line, core: look.line2, alpha, clock: ms / 1000 }); };
      const rise = tell ? Math.min(1, ms / 180) : 1, a = tell ? 0.95 * Math.min(1, ms / 80) : Math.max(0, 1 - e / 450);
      if (a > 0) { for (const s of [1, -1]) wall(spot(0, half * s), spot(deep, half * s), 1.1 * rise, a); wall(spot(deep, -half), spot(deep, half), 0.7 * rise, a * 0.8); }
      if (tell) for (let i = 0; i < 10; i++) {   // the cables charging along both sides
        const k = lifeOf(ms, 40 + i * 42, 250), s = i % 2 ? 1 : -1; if (k < 0) continue;
        dlCable('dlCharge', [w.out, w.side, w.up], [0.01, 0.008 * s, 0.006], spot(0.3, (half - 0.4 * rnd(seed, i)) * s, 0.15), look.line, look.line2, Math.sin(Math.PI * k), k * 1.3 - 0.6, k * 1.3 + 0.15, k);
      }
      if (!tell) {
        // The sheets of energy: along both sides and across.
        const sheet = (x, y, wide, high, born, life, i, across) => {
          const k = lifeOf(e, born, life); if (k < 0) return;
          const s = omKeys([[0, 0.35], [0.25, 1], [1, 1.15]], k), d = across ? w.side : w.out, pick = [[1, 0, 0], [0, 1, 0], [0, 0, 1]][i % 3], u = fdPut('dlEnergy', [mul3(d, rnd(seed, i + 400) < 0.5 ? 1 : -1), [0, 0, 1], across ? w.out : w.side], [wide / 2 * s, high / 2 * s, 1], spot(x, y, high / 2 * s - 0.05),
            { tint: [0.05, 0.36, 1], core: [0.86, 1, 1], dark: [0.02, 0.05, 0.42], alpha: 0.97 * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4), pick }).userData, n = Math.min(15, Math.floor(1 + k * 15));
          u.cell.set((n % 4) / 4, Math.floor(n / 4) / 4, 0.25, 0.25);
        };
        for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1, row = Math.floor(i / 2); sheet(1.2 + (row % 3) * 2.9, (row < 3 ? half : half - 0.8) * s, 3.7 * lerp(1, 1.3, rnd(seed, i + 410)), 2.5 * lerp(0.8, 1.1, rnd(seed, i + 420)), (row % 3) * 35 + (row > 2 ? 40 : 0), lerp(340, 520, rnd(seed, i + 430)), i, false); }
        for (let i = 0; i < 7; i++) sheet(1.1 + i * 1.15, (rnd(seed, i + 440) - 0.5) * 5, 2.8, 2.3, i * 28, 420, i + 20, true);
        for (let i = 0; i < 8; i++) {   // the twisting cables thrown forward
          const k = lifeOf(e, i * 25, 380); if (k < 0) continue;
          const warm = i % 3 === 0;
          dlCable(i % 2 ? 'dlTwist4' : 'dlTwist6', turnAbout([w.out, w.side, w.up], rnd(seed, i + 450) * 6.28), 0.022, spot(1 + (i % 4) * 2 + 1.6 * k, (rnd(seed, i + 460) - 0.5) * 7.5, 0.7 + 1.1 * k), warm ? [0.95, 0.3, 0.12] : look.line, warm ? [1, 0.85, 0.5] : look.line2, 1.3 * (1 - k), k - 0.7, k + 0.8, k);
        }
        for (let i = 0; i < 16; i++) {   // rocks
          const s = e / 1000, x = 0.6 + rnd(seed, i + 470) * 4 + lerp(4, 10, rnd(seed, i + 480)) * s * 0.6, z = lerp(3, 10, rnd(seed, i + 490)) * s - 10 * s * s, big = lerp(0.1, 0.42, rnd(seed, i + 500) ** 2); if (z < -0.1) continue;
          fdPut('dlRock', turnAbout(frameAlong(kyDir(seed, i + 510)), s * 9), 0.01 * big, spot(x, (rnd(seed, i + 520) - 0.5) * 8, z + 0.1), { glow: [0, 0.12, 0.2] });
        }
        for (let i = 0; i < 6; i++) { const k = lifeOf(e, i * 22, 170); if (k >= 0) pxGlow(i % 2 ? 'pxSoft' : 'kyFlare', pxFacing(spot(1.2 + i * 1.3, (rnd(seed, i + 530) - 0.5) * 6, 0.7), i % 2 ? 2.2 : 3.6, i % 2 ? 2.2 : 3.6, i, 0.6), i % 2 ? [0, 2.5, 5] : [2, 6, 10], 0.75 * (1 - k)); }
        dlSparks(spot(4, 0, 0.3), e, seed + 3, 24, DL_SPARK, 9, 600);
      }
    }
    drawConcussed(g.concussed, t);
  }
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

  // Barrier Mesh.
  function drawBarrierMesh3d(g) {
    const t = now.t, look = DL_SIDE[g.side], seed = seedOf(`deadlock:${g.effect}`), ms = t - g.launch, zero = g.landed, clock = ms / 1000, H = DEADLOCK.wall.high;
    if (ms < 0) return;
    if (g.track?.length > 1 && (zero == null || t < zero + 450)) kyTrail(g.track, t, g.launch, zero ?? g.close, 450, 0.09, 0, { tint: look.ribbon, core: look.ribbon.map(v => lerp(v, 1, 0.55)) });
    const disc = (p, spin, s, glow) => { const grow = fx.grown(0.36, 9, p, 4); fdPut('dlJam', turnAbout(FLAT, spin), s * Math.sqrt(grow), p, { glow: look.line.map(v => v * glow) }); };
    if (zero == null || t < zero) {
      if (!g.track?.length || t > (zero ?? g.close)) return;
      const p = pathAt(g.track, t); disc(p, clock * 9, 0.012, 0.5); pxGlow('pxSoft', pxFacing(p, 1.1, 1.1, 0, -0.2), look.glow, 0.5);
      return;
    }
    const e = t - zero, over = t - g.close, base = add3(g.at, [0, 0, -DEADLOCK.wall.base]), broken = g.shot && over >= 0, left = over < 0 ? 1 : 1 - over / 250;
    const [dark, , bright] = look.knot;
    // The middle: the disc, its knot, the beam up it, strands turning round it.
    if (left > 0) {
      fdShadow(base, 0.75, [0, 0.02, 0.08], 0.55 * left);
      disc(add3(g.at, [0, 0, 0.02]), 0, 0.02, 0.6 + 0.3 * Math.sin(clock * 3));
      const s = omKeys([[125, 0], [220, 1.25], [300, 1]], e) * (broken ? 1 + 0.35 * (1 - left) : 1), mid = add3(base, [0, 0, 0.5]);
      dlKnot('dlKnot', mid, 0.00975 * s, look, clock * 0.5, broken ? 1 - left : 0);
      for (let i = 0; i < 2; i++) dlCable('dlStrands', turnAbout(FLAT, -clock * 3.14 + i * 3.77), 0.0125 * s, mid, look.line, look.line2, 0.9 * left, -0.2, 1.2, clock * 0.3);
      if (e > 1000) kyStrip('pxWide', add3(base, [0, 0, 0.1]), [0, 0, 1], 2.4, 0.5, look.beam, 0.5 * left);
      pxGlow('pxSoft', pxFacing(mid, 1.9, 1.9, 0, -0.4), look.glow, 0.5 * left);
    }
    let l = lifeOf(e, 0, 300);
    if (l >= 0) {   // the landing
      pxGlow('kyFlare', pxFacing(add3(base, [0, 0, 0.3]), 3.4, 3.4, 0, 0.5), look.hot, 1.2 * (1 - l));
      for (let i = 0; i < 6; i++) dlCable('dlTwist6', turnAbout(FLAT, i * 1.05 + seed), 0.02 * easeOut3(l * 1.5), add3(base, [0, 0, 0.35]), look.line, look.line2, 1.2 * (1 - l), l - 0.6, l + 0.6, l);
    }
    if (broken) {
      if (over < 700) dlSparks(add3(base, [0, 0, 0.6]), over, seed, 24, look.hot, 7, 550);
      if (over < 400) { pxGlow('kyFlare', pxFacing(add3(base, [0, 0, 0.7]), 4, 4, 0.5, 0.6), look.hot, 1.4 * (1 - over / 400)); pxGlow('pxSoft', pxFacing(add3(base, [0, 0, 0.6]), 3.3, 3.3, 0, 0.5), look.glow, 1.2 * (1 - over / 400)); }
      for (let i = 0; i < 3; i++) { const k = lifeOf(over, i * 40, 450); if (k >= 0) dlCable('dlLoop', turnAbout(FLAT, i * 2 + k * 3), 0.012 + 0.022 * k, add3(base, [0, 0, 0.5 + 0.5 * k - 1.2 * k * k + i * 0.2]), look.line, look.line2, 1.2 * (1 - k), k - 0.5, k + 0.8, k); }
    }
    // Each node and its wall.
    armsOf(g).forEach((arm, i) => {
      const end = Math.min(arm.end ?? g.close, g.close), gone = t - end, foot = add3(arm.at, [0, 0, -DEADLOCK.wall.base]), there = arm.there ?? zero + 250;
      if (gone > 700) return;
      const knotAt = add3(foot, [0, 0, 0.3]);
      if (t < there) {   // on its way
        const k = clampJ((t - zero) / Math.max(1, there - zero), 0, 1), p = add3(lerp3(add3(base, [0, 0, 0.4]), knotAt, k), [0, 0, 0.5 * Math.sin(Math.PI * k)]);
        dlKnot('dlNodeKnot', p, 0.0053, look, clock);
        dlBar(add3(base, [0, 0, 0.4]), p, 0.03, look.line, look.line2, 0.8);
        return;
      }
      const stay = gone < 0 ? 1 : 1 - gone / 200;
      if (stay > 0) {
        fdShadow(foot, 0.42, [0, 0.02, 0.08], 0.5 * stay);
        dlKnot('dlNodeKnot', knotAt, 0.0062, look, clock * 0.5 + i, gone < 0 ? 0 : 1 - stay);
        dlCable('dlStrands', turnAbout(FLAT, -clock * 0.95 + i), 0.0075, knotAt, look.line, look.line2, 0.8 * stay, -0.2, 1.2, clock * 0.2);
        pxGlow('pxSoft', pxFacing(knotAt, 1.1, 1.1, 0, -0.3), look.glow, 0.4 * stay);
      }
      if (gone >= 0) {
        if (arm.shot && gone < 600) { dlSparks(knotAt, gone, seed + i, 14, look.hot, 5, 450); if (gone < 200) pxGlow('kyFlare', pxFacing(knotAt, 2.2, 2.2, 0, 0.4), look.hot, 1.3 * (1 - gone / 200)); }
      }
      if (arm.solid == null || t < arm.solid || gone > 413) return;
      const s = t - arm.solid, from = [base[0], base[1], foot[2]], d = sub3(foot, from), length = Math.hypot(...d), across = normJ(crossJ(d, [0, 0, 1])), fort = arm.fort;
      const flash = fort != null ? omKeys([[-680, 0], [-60, 0.75], [330, 0]], t - fort) : 0, hard = fort != null && t >= fort, leave = gone < 0 ? 0 : gone / 413;
      fdPut('dlSheet', [normJ(d), [0, 0, 1], across], [length / 2, H / 2, 1], add3(lerp3(from, foot, 0.5), [0, 0, H / 2]), { tint: look.wall, core: look.line2, alpha: Math.min(1, s / 150) * (hard ? 1 : 0.72), length, gone: leave, clock, flash });
      const drawn = gone < 0 ? clampJ(s / 600, 0, 1) : Math.max(0, 1 - gone / 250), a = hard ? 1 : 0.85, top = [0, 0, H], n = mul3(across, 0.045);
      for (const [k, z] of [[-1, 0.06], [1, 0.03], [0, 0.14]]) dlBar(add3(from, add3(mul3(n, k), [0, 0, z])), add3(foot, add3(mul3(n, k), [0, 0, z])), 0.03, k ? look.line : dark, look.line2, a, drawn);
      dlBar(add3(from, top), add3(foot, top), 0.035, look.line, look.line2, a, drawn);
      dlBar(foot, add3(foot, top), 0.035, look.line, look.line2, a, gone < 0 ? clampJ(s / 1000, 0, 1) : drawn);
      if (i === 0 || gone < 0) dlBar(from, add3(from, top), 0.03, look.line, bright, a * 0.9, gone < 0 ? clampJ(s / 1000, 0, 1) : drawn);
    });
  }

  // Annihilation.
  /** A place `d` metres along the shot, and which way it runs there. */
  function dlAlong(legs, d) {
    const leg = legs.find(l => d <= l[1]) || legs[legs.length - 1], k = clampJ((d - leg[0]) / Math.max(leg[1] - leg[0], 1e-6), 0, 1);
    return { at: lerp3(leg[2], leg[3], k), dir: normJ(sub3(leg[3], leg[2])) };
  }
  function drawAnnihilation3d(g) {
    const t = now.t, look = DL_SIDE[g.side], seed = seedOf(`deadlock:${g.effect}`), e = t - g.cast, legs = legsOf(g), c = g.caught, { r, ball } = DEADLOCK.tube, clock = e / 1000;
    if (e < 0 || !legs?.length) return;
    const total = legs[legs.length - 1][1], end = legs[legs.length - 1][3], [dark, mid, bright] = look.knot;
    const out = c ? t - c.t : g.missed != null ? t - g.missed : -1, fade = out < 0 ? 1 : 1 - out / 500, gone = out < 0 ? 0 : omKeys([[0, 0], [185, 0.6], [500, 1]], out);
    if (fade > 0) {
      // The tube along each leg: its glass, the helix of wires, strands turning in it; it draws in from her end.
      const run = Math.min(1, e / 700) * (total + 6);
      for (const [n, [d0, d1, a, b]] of legs.entries()) {
        const d = sub3(b, a), len = Math.hypot(...d), [x, y, z] = frameAlong(d), span = d1 - d0; if (len < 0.05) continue;
        const seen = clampJ((run - d0) / span, 0, 1); if (seen <= 0) continue;
        Object.assign(fdPut('dlTube', [y, z, x], [r, r, len * seen], a, { tint: mid, core: bright, length: len * seen, clock }).userData, { alpha: omKeys([[0, 0], [250, 0.35], [570, 0.8]], e) * fade, gone });
        // The meshes run 39 m along their own -x: shifted so each leg shows its own part.
        for (const [key, turn, rate] of [['dlTubeOut', 0, 0.35], ['dlTubeIn', 2.2, 0.35], ['dlTubeOut', 3.4, -0.2]]) {
          const f = frameAlong(mul3(x, -1), z), q = clock * rate + turn, spin = [f[0], add3(mul3(f[1], Math.cos(q)), mul3(f[2], Math.sin(q))), add3(mul3(f[1], -Math.sin(q)), mul3(f[2], Math.cos(q)))];
          const wires = dlCable(key, spin, 0.01, a, mid, bright, 0.95 * fade, -0.13, Math.min(len, len * seen + 0.4) / 38.96 + 0.06, clock * 0.8);
          if (wires) wires.userData.soft = 0.06;
        }
        for (let i = 0; i * 5.6 < len - 1.5; i++) for (let k = 0; k < 2; k++) {
          const f = frameAlong(mul3(x, -1), z), q = (0.75 - 0.4 * Math.min(1, clock)) * clock * 6.283 + i * 2.1 + k * 3.14 + n, spin = [f[0], add3(mul3(f[1], Math.cos(q)), mul3(f[2], Math.sin(q))), add3(mul3(f[1], -Math.sin(q)), mul3(f[2], Math.cos(q)))];
          const born = 50 + (d0 + i * 5.6) / 40 * 150, cut = Math.min(1, (len - i * 5.6) / 6.85);
          dlCable('dlTubeStrand', spin, 0.01, add3(a, mul3(x, i * 5.6)), dark, mid, 1.2 * clampJ((e - born) / 150, 0, 1) * fade, -0.2, cut >= 1 ? 1.2 : cut, clock * 0.5);
        }
      }
      // The ball at its end, where the net springs open at the last.
      const s = omKeys([[150, 0.5], [420, 1.04], [700, 1]], e), a = omKeys([[150, 0], [500, 1]], e) * fade, armed = g.missed != null ? lifeOf(e, 994, 500) : -1;
      if (a > 0) {
        Object.assign(fdPut('dlGlass', FLAT, ball * s, end, { tint: mid, core: bright, length: 1, clock }).userData, { alpha: a * (armed >= 0 ? 1 : 0.7), gone });
        dlCable('dlBallWires', turnAbout(FLAT, clock * 0.25), 0.01 * s, end, mid, bright, a, -0.2, 1.2, clock * 0.3);
        dlCable('dlBallStrands', turnAbout(FLAT, -clock * 0.4), 0.01 * s, end, dark, mid, a * 0.9, -0.2, 1.2, clock * 0.4);
        stage.mark({ at: end, r: ball * s, tint: look.line, alpha: a, width: 0.2, trail: 0.8, fill: 0.07, sphere: 1 });
      }
    }
    if (e < 350) {   // the shot
      const k = e / 350, x = dlAlong(legs, 0.1);
      pxGlow('kyFlare', pxFacing(x.at, 3, 3, 0.3, 0.4), look.hot, 1.4 * (1 - k));
      for (let i = 0; i < 5; i++) dlCable('dlTwist4', turnAbout(frameAlong(x.dir), i * 1.3), 0.02 * easeOut3(k * 1.5), add3(x.at, mul3(x.dir, k * 1.5)), look.line, look.line2, 1.2 * (1 - k), k - 0.6, k + 0.6, k);
    }
    // The hook itself, invisible in the game: a light where it is.
    if (t > g.hook && (c ? t < c.t : t < (g.missed ?? g.hook) - 400)) {
      const x = dlAlong(legs, Math.min(total, (t - g.hook) / 1000 * g.speed));
      pxGlow('pxSoft', pxFacing(x.at, 1.6, 1.6, 0, 0.3), look.hot, 1.2); kyStrip('pxSoft', x.at, mul3(x.dir, -1), 5, 0.5, look.hot, 1.2);
    }
    if (!c || t < c.t) return;
    // Caught.
    const s = t - c.t, over = t - c.end, home = legs[0][2], pawn = pxPawn(pathAt(c.path, Math.min(t, c.end))), feet = pawn.feet, foot = add3(feet, [0, 0, -DEADLOCK.cocoon.base]), heart = add3(foot, [0, 0, 1.55]);
    const knotGone = t - c.knot, held = over < 0;
    // The cable: from the knot by the bounce to the cocoon; it hangs by the bounce until they are past it.
    if (knotGone < 250) {
      const way = Math.hypot(...sub3(heart, home)), bend = legs.length > 1 ? legs[0][3] : null, past = bend && dlPassed(c, legs, Math.min(t, c.end));
      const points = bend && !past ? [home, bend, heart] : [home, heart], a = (held ? 1 : 1 - Math.min(1, over / 1000)) * (knotGone > 0 ? 1 - knotGone / 250 : 1), k = Math.min(1, s / 120), all = points.slice(1).reduce((n, p, i) => n + Math.hypot(...sub3(p, points[i])), 0);
      let before = 0;
      for (let i = 1; i < points.length; i++) { const len = Math.hypot(...sub3(points[i], points[i - 1])); dlBar(points[i - 1], points[i], 0.065, mid, bright, a, clampJ((all * k - before) / Math.max(len, 0.01), 0, 1)); before += len; }
      if (way > 1 && held) for (let i = 0; i < 2; i++) { const q = (clock * 0.9 + i / 2) % 1, p = lerp3(points[points.length - 1], points[points.length - 2], q); pxGlow('pxSoft', pxFacing(p, 0.5, 0.5, 0, 0.1), look.hot, 0.9 * Math.sin(Math.PI * q)); }
    }
    // The knot where she stood.
    if (knotGone < 300) {
      const pop = omKeys([[0, 0], [110, 1.32], [180, 1]], s) * (knotGone > 0 ? Math.max(0, 1 - knotGone / 220) : 1), grow = Math.sqrt(fx.grown(0.15, 8, home, 5)), a = knotGone > 0 ? 1 - knotGone / 300 : 1;
      fdPut('dlCore', facingUp(home), 0.01 * pop * grow, home, { dark: mid, tint: bright, hot: [1, 1, 1], clock, gone: 0 });
      pxGlow('pxSoft', pxFacing(home, 0.7 * grow, 1.7 * grow, 0, -0.2), look.glow, 1.1 * a);
      for (let i = 0; i < 2; i++) dlCable('dlSwirl', turnAbout(FLAT, clock * (i ? -5 : 4) + i), 0.018 * grow * (knotGone > 0 ? 1 + knotGone / 90 : 1), home, look.line, look.line2, 0.95 * a, -0.2, 1.2, clock);
      if (knotGone > 0) pxGlow('kyFlare', pxFacing(home, 3.4, 3.4, 0.2, 0.3), look.hot, 1.3 * a);
    }
    // The cocoon, round who was caught.
    const come = clampJ((s - 150) / 284, 0, 1), go = held ? 0 : clampJ(over / (c.killed ? 200 : 350), 0, 1);
    if (s > 150 && go < 1) {
      const yaw = c.turn?.length ? pathAt(c.turn.map(v => [v[0], v[1], 0, 0]), t)[0] : 0, f = unrealAxes([0, yaw, 0]), sway = Math.sin(s / 1000 * 7) * 0.05 + Math.sin(s / 1000 * 11.3) * 0.03, twist = Math.sin(s / 1000 * 5.1) * 0.14;
      const z = normJ([sway * f[1][0], sway * f[1][1], 1]), x = normJ(crossJ(f[1], z)), y = crossJ(z, x), turned = turnAbout([mul3(x, dot3(x, f[0]) < 0 ? -1 : 1), y, z], twist), k = Math.max(1, pawn.k * 0.8);
      fdPut('dlCocoon', turned, 0.01 * k * (1 + 0.04 * Math.sin(s / 90)), foot, { dark, tint: mid, hot: bright, clock: s / 1000, gone: Math.max(1 - come, go) });
      pxGlow('pxSoft', pxFacing(add3(heart, [0, 0, 0]), 2.4 * k, 4 * k, 0, -0.7), look.glow, 0.5 * come * (1 - go));
      fdShadow([feet[0], feet[1], Number.isFinite(stage.ground(feet[0], feet[1])) && Math.abs(stage.ground(feet[0], feet[1]) - feet[2]) < 2.5 ? stage.ground(feet[0], feet[1]) : feet[2]], 0.95 * k, [0, 0.01, 0.05], 0.6 * come * (1 - go));
      if (held) for (let i = 0; i < 4; i++) {   // the wires and motes it trails
        const q = (s / 900 + i / 4) % 1, n = Math.floor(s / 900 + i / 4) * 5 + i, b = rnd(seed, n) * 6.283;
        dlCable('dlTwist6', turnAbout(FLAT, b + q), [0.013 * k, 0.013 * k, 0.02], add3(foot, [Math.cos(b) * 0.35 * k, Math.sin(b) * 0.35 * k, lerp(0.7, 2.5, rnd(seed, n + 50))]), mid, bright, Math.sin(Math.PI * q), q - 0.6, q + 0.6, q);
      }
    }
    if (s < 600) {   // the strips closing round them
      pxGlow('kyFlare', pxFacing(heart, 5, 5, 0.4, 0.8), look.hot, 1.3 * Math.max(0, 1 - s / 300));
      for (let i = 0; i < 6; i++) { const k = lifeOf(s, i * 25, 500); if (k >= 0) dlCable('dlWrap' + (i % 3 + 1), turnAbout(FLAT, i * 1.05 + k), [0.014 * lerp(1.3, 0.7, k), 0.014 * lerp(1.3, 0.7, k), 0.014], add3(foot, [0, 0, -0.1]), mid, bright, 1.6 * (1 - k), k * 1.4 - 0.7, k * 1.4 + 0.1, k); }
    }
    if (over >= 0 && over < 650) {   // killed, or freed: it bursts
      pxGlow('pxSoft', pxFacing(heart, 5, 6.5, 0, 0.8), c.killed ? look.hot : [0.36 * 5, 5, 4.2], 1.4 * Math.max(0, 1 - over / 250));
      pxGlow('kyFlare', pxFacing(add3(heart, [0, 0, 0.6]), 5.5, 5.5, 0.2, 0.9), look.hot, 1.5 * Math.max(0, 1 - over / 450));
      for (let i = 0; i < 9; i++) { const k = lifeOf(over, (i % 3) * 30, 380); if (k >= 0) dlCable(i % 2 ? 'dlWhip' : 'dlRip', turnAbout(FLAT, i * 0.7 + seed), (i % 2 ? 0.022 : 0.016) * easeOut3(0.3 + k), add3(foot, [0, 0, i % 2 ? 0.9 : 0.2]), mid, bright, 1.6 * (1 - k), k - 0.5, k + 0.8, k); }
      dlSparks(heart, over, seed, 30, look.hot, 7, 480);
    }
  }
  /** Whether who was caught has been pulled past the bounce: nearer to her leg than to the other. */
  function dlPassed(c, legs, t) {
    const p = pathAt(c.path, t), far = ([, , a, b]) => { const d = sub3(b, a), k = clampJ(dot3(sub3(p, a), d) / Math.max(dot3(d, d), 1e-6), 0, 1); return Math.hypot(...sub3(p, add3(a, mul3(d, k)))); };
    return far(legs[0]) <= far(legs[1]);
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  /** A solid piece: its black twin in the pre-pass, so the AO and the blur see it. */
  const solid = (key, geometry, material, data) => fx.pool(key, () => {
    const m = new THREE.Mesh(geometry, material);
    m.userData.twin = new THREE.Mesh(geometry, fx.preBlack);
    Object.assign(m.userData, data());
    return m;
  });
  stage.marksPass(tex.kyTri);
  // The first call sorts the map's faces by square: here, while the layer loads, not at the first net.
  stage.drawnFloor(0, 0, 0, 1, () => undefined, 0);
  // The soft lights, the ring and the ribbon other agents have too: hers when they are not in the pack.
  for (const [key, map] of [['pxSoft', tex.omGlowTex], ['pxStar', tex.pxStar], ['pxWide', tex.fdFlare], ['kyFlare', tex.kyFlares]])
    if (!fx.hasPool(key)) pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxRing')) pool('pxRing', fx.square, phoenixRingMaterial(tex.pxStrip), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  if (!fx.hasPool('kyRibbon')) {
    const ribbonLook = kayoRibbonMaterial(tex.kyBlocks);
    fx.pool('kyRibbon', () => {
      const m = new THREE.Mesh(ribbonGeometry(24), ribbonLook);
      Object.assign(m.userData, { core: v3(), tint: v3(), alpha: 1, clock: 0, length: 1, blocks: 0 });
      return m;
    });
  }
  // Her tools, the woven knots and cocoon, her cables and strips (one material, three ways along a mesh), the net on the floor, the landing's
  // ring, the barrier's sheet and bars, the fissure with its energy, borders and rocks, the tube's and the ball's glass.
  const dlM = Object.fromEntries(PARTS.map(n => [n, models[`deadlock-${n}`].geometry]));
  for (const [n, wide] of [['loop', 5], ['strands', 5], ['twist4', 5], ['twist6', 5], ['whip', 2.6], ['whipb', 2.6], ['ballstrands', 16], ['tubestrand', 9]]) {
    // Once per opened pack: the layer is made again on the same models when the map changes.
    if (!dlM[n].userData.widened) { dlWiden(dlM[n], wide); dlM[n].userData.widened = true; }
  }
  const smallNet = dlSmallNet();
  const dlBlue = df => () => { const c = texture(df, meshUV()).rgb; return smoothstep(0.03, 0.2, c.b.sub(max(c.r, c.g))); };
  const dlTool = (df, mrae) => fx.modelMaterial(df, { occlusion: () => texture(mrae, meshUV()).b, glowMask: dlBlue(df) });
  const dlSensorLook = dlTool(tex.dlSensorDF, tex.dlSensorMRAE);
  for (const [key, geometry, material] of [['dlGren', dlM.grenade, dlTool(tex.dlGrenDF, tex.dlGrenMRAE)], ['dlJam', dlM.jam, dlTool(tex.dlJamDF, tex.dlJamMRAE)], ['dlSensor', dlM.sensor, dlSensorLook], ['dlPart1', dlM.part1, dlSensorLook], ['dlPart2', dlM.part2, dlSensorLook], ['dlPart3', dlM.part3, dlSensorLook],
    ['dlRock', dlM.rock, fx.modelMaterial(tex.dlRock, { glowMask: () => pow(facingK().oneMinus(), 2) })]]) solid(key, geometry, material, () => ({ glow: v3() }));
  const dlCableData = () => ({ tint: v3(), core: v3(), alpha: 1, from: 0, to: 1, clock: 0, soft: 0.12 }), dlV = dlCableMaterial(tex.dlStrip), dlX = dlCableMaterial(tex.dlStrip, 'x', 4), dlU = dlCableMaterial(tex.dlStrip, 'u', 3);
  for (const [key, n] of [['dlWhip', 'whip'], ['dlWhipB', 'whipb'], ['dlTwist4', 'twist4'], ['dlTwist6', 'twist6'], ['dlCharge', 'charge'], ['dlStrands', 'strands'], ['dlLoop', 'loop'], ['dlSwirl', 'swirl'], ['dlWrap1', 'wrap1'], ['dlWrap2', 'wrap2'], ['dlWrap3', 'wrap3'],
    ['dlRip', 'rip'], ['dlBallStrands', 'ballstrands'], ['dlTubeStrand', 'tubestrand']]) pool(key, dlM[n], dlV, dlCableData);
  pool('dlBallWires', dlM.ballwires, dlU, dlCableData);
  pool('dlTubeOut', dlM.tubeout, dlX, dlCableData); pool('dlTubeIn', dlM.tubein, dlX, dlCableData);
  const dlWeaveData = () => ({ dark: v3(), tint: v3(), hot: v3(), clock: 0, gone: 0 }), dlKnotLook = dlWeaveMaterial(tex.dlStrip, tex.dlChaos, tex.dlEat, 4);
  for (const key of ['dlKnot', 'dlNodeKnot']) solid(key, dlM.knot, dlKnotLook, dlWeaveData);
  solid('dlCore', dlM.core, dlKnotLook, dlWeaveData);
  solid('dlCocoon', dlM.cocoon, dlWeaveMaterial(tex.dlStrip, tex.dlChaos, tex.dlEat, 7), dlWeaveData);
  pool('dlNet', fx.square, dlNetMaterial(tex.dlNet), () => ({ strength: 1, clock: 0, bend: 0, open: 9 }));
  pool('dlRing', dlM.ring, dlRingMaterial(tex.dlBands), () => ({ tint: v3(), dark: v3(), alpha: 1, clock: 0 }));
  pool('dlSheet', fx.square, dlSheetMaterial(tex.dlWall, tex.dlWallBlur, tex.dlEat), () => ({ tint: v3(), core: v3(), alpha: 1, length: 1, gone: 0, clock: 0, flash: 0 }));
  pool('dlBar', fx.cylinder, dlBarMaterial(), () => ({ tint: v3(), core: v3(), alpha: 1 }));
  pool('dlFissure', fx.square, dlFissureMaterial(tex.dlWires, tex.dlDots), () => ({ tint: v3(), core: v3(), dark: v3(), alpha: 1, clock: 0, burst: 0 }));
  pool('dlEnergy', fx.square, dlEnergyMaterial(tex.dlEnergy), () => ({ tint: v3(), core: v3(), dark: v3(), alpha: 1, cell: v4(), pick: v3() }));
  pool('dlCurtain', fx.square, dlCurtainMaterial(tex.dlCurved), () => ({ tint: v3(), core: v3(), alpha: 1, clock: 0 }));
  const dlGlassData = () => ({ tint: v3(), core: v3(), alpha: 1, length: 1, clock: 0, gone: 0 });
  pool('dlTube', fx.keep(openCylinder(64)), dlGlassMaterial(tex.dlWall, true), dlGlassData);
  pool('dlGlass', fx.sphere, dlGlassMaterial(tex.dlWall, false), dlGlassData);
  for (const [key, map] of [['dlEar', tex.dlEars], ['dlMark', tex.dlMarks], ['dlOff', tex.dlOff]]) pool(key, fx.square, phoenixLightMaterial(map, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'gravnet') drawGravNet3d(shape);
      else if (shape.kind === 'sensor') drawSensor3d(shape);
      else if (shape.kind === 'fissure') drawFissure3d(shape);
      else if (shape.kind === 'barriermesh') drawBarrierMesh3d(shape);
      else if (shape.kind === 'annihilation') drawAnnihilation3d(shape);
    },
  };
}
