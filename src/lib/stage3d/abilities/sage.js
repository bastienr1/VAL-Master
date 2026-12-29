// Sage in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Barrier Orb, Slow Orb, Healing Orb and Resurrection
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes sageShapes.ts makes out of the replay file. The game's own
// models and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the
// app's effects kit (by C:\Claude-tools\map-3d\checks\gen_sage_app.py), then the app's glue. A change to the page's Sage goes here
// too. From the game files (13.11):
// Barrier Orb: four blocks grow out of the floor in 1.3 s, are fortified at 2.0 s, wear from the 35th second and burst at the 40th.
// Slow Orb: it lands, rises a metre and bursts; the ice crawls over fifteen squares of 2 m in 1.1 s and goes at 7.0 s. Which squares is worked
// out over the map's floor (sageMap.js).
// Healing Orb: ribbons turn round who is healed for five seconds, twenty points a second.
// Resurrection: a crystal figure grows round who comes back and bursts at 2.0 s; they can act at 3.3 s.
// The app's players are the stage's own figures: who comes back stands there from the start, with the crystal growing round them.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, float, vec2, vec3, vec4, mix, clamp, smoothstep, step, max, abs, pow, sin, sign, select, dot, cross, normalize, dFdx, dFdy,
  positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { iceCells } from './sageMap.js';
import { DEG, add3, mul3, crossJ, normJ, axes, unrealAxes, lerp, clampJ, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Sage needs, and the textures by role (Omen's soft disc, Phoenix's star, Fade's noise and puff too). */
const PARTS = ['wall', 'beams', 'skirt', 'chunk', 'orb', 'heal', 'figure', 'rise', 'swirl', 'wind'];
export const SAGE_MODELS = PARTS.map(n => `sage-${n}`);
export const SAGE_ROLES = [
  'saIce', 'saFoe', 'saThick', 'saCracks', 'saOrder', 'fdDissolve', 'saNoise', 'saBody', 'saBodyFoe', 'saFacet', 'saBeam', 'saTail',
  'saFloor', 'saFloorCracks', 'saFloorFoe', 'saPack', 'saWisp', 'saStrands', 'saEther', 'fdPuff', 'saSplash', 'saSpark', 'saDebris', 'saBolt',
  'saImpact', 'saSpikes', 'saRing', 'saLine', 'omGlowTex', 'pxStar',
];
export const SAGE_KINDS = ['barrier', 'slowfield', 'heal', 'revive'];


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

/** Sage's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape; `stage` for the floor her ice crawls over. */
export function createSage(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };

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

  const SAGE = { mid: 0.98, form: 1300, fortify: 2000, life: 600, weak: 400, cell: 2.5, gone: 7030, figure: [-0.4, 0.05, -1.17], grow: [500, 2000], free: 3303 };
  const SA_SIDE = {
    ally: { foe: 0, main: [0.16, 0.95, 0.78], pale: [0.72, 1, 0.94], dark: [0.01, 0.13, 0.13], glow: [0.25, 3.4, 2.2], heal: [0.2, 2, 1], star: [0.75, 3.2, 5], ring: [0.05, 1.65, 3], shard: [0.2, 0.8, 0.98], shardEnd: [0.1, 0.5, 0.72], crack: [0.5, 1, 0.86] },
    enemy: { foe: 1, main: [1, 0.16, 0.3], pale: [1, 0.74, 0.78], dark: [0.12, 0.012, 0.04], glow: [10, 0.5, 0.8], heal: [2, 0.4, 1.356], star: [5, 1.39, 0.79], ring: [2, 0.86, 0.74], shard: [1, 0.2, 0.36], shardEnd: [0.86, 0.1, 0.26], crack: [1, 0.2, 0.26] },
  };
  const SA_ICE = SA_SIDE.ally;

  // The materials.
  const saLight = n => max(dot(n, normalize(fx.sun)), 0).mul(0.62).add(n.z.mul(0.2).add(0.5));
  const saFace = () => { const f = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))); return f.mul(sign(dot(f, cameraPosition.sub(positionWorld)))); };
  /** A block of the wall (AB_Thorne_E_Wall_Styled): thick teal ice, light inside, dark at its rims; `damage` lets the crack net in along its own
   *  gradient, `foe` turns the masked parts red, `form` 0 to 1 builds it from the floor up with a bright line, `hard` is the fortified look. */
  function sageIceMaterial(maps, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const damage = userData('damage', 'float'), foe = userData('foe', 'float'), form = userData('form', 'float'), hard = userData('hard', 'float'), flash = userData('flash', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), n = texture(maps.cells, vec2(positionLocal.y, positionLocal.z).mul(0.008).add(positionLocal.x.mul(0.003))).r, up = positionLocal.z.add(4).div(282).add(n.mul(0.2)), line = form.mul(1.24);
      Discard(up.greaterThan(line));
      if (depth) return vec4(0, 0, 0, 1);
      const normal = facingNormal(), eye = normalize(cameraPosition.sub(positionWorld)), thick = texture(maps.thick, st.add(vec2(sin(clock.mul(0.5)).mul(0.002), 0))).r;
      const base = texture(maps.ice, st).rgb, inner = pow(thick, 2.2).mul(pow(abs(dot(normal, eye)), 0.7));
      const ice = base.mul(vec3(1.05, 1.45, 1.5)).add(vec3(0.03, 0.34, 0.26).mul(inner)).add(vec3(0.02, 0.05, 0.06));
      const red = clamp(texture(maps.foe, st).r.mul(1.5), 0, 1).mul(foe).mul(0.86), lit = mix(ice, vec3(0.95, 0.13, 0.25).mul(inner.mul(0.7).add(0.42)), red);
      const shine = pow(max(dot(normal, normalize(normalize(fx.sun).add(eye))), 0), 24).mul(0.35), edge = pow(abs(dot(normal, eye)).oneMinus(), 3).mul(0.3);
      const order = texture(maps.order, st).r, net = texture(maps.cracks, st), open = smoothstep(order.sub(0.12), order.add(0.16), damage.mul(1.15)).mul(smoothstep(0.01, 0.06, damage));
      let c = lit.mul(saLight(normal)).add(mix(vec3(0.5, 1, 0.92), vec3(1, 0.6, 0.6), red).mul(shine.add(edge)));
      c = mix(c, vec3(0.62, 0.95, 0.9), hard.oneMinus().mul(0.22));
      c = mix(c, vec3(0.01, 0.05, 0.07), net.a.mul(open).mul(0.55));
      c = mix(c, mix(vec3(0.8, 1, 0.97), vec3(1, 0.8, 0.78), foe), smoothstep(0.25, 0.7, net.r).mul(open));
      c = mix(c, vec3(0.7, 1, 0.93), clamp(flash.add(smoothstep(line.sub(0.07), line, up).mul(step(form, 0.995))), 0, 0.95));
      return vec4(fx.untoneHeld(c), 1);
    })();
    return m;
  }
  /** Hard crystal in one colour: the shards of a wall, of the ice, the orb. */
  function sageShardMaterial(depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const n = saFace(), eye = normalize(cameraPosition.sub(positionWorld));
      return vec4(fx.untoneHeld(tint.mul(saLight(n)).add(pow(max(dot(n, normalize(normalize(fx.sun).add(eye))), 0), 14).mul(0.55)).add(tint.mul(pow(abs(dot(n, eye)).oneMinus(), 3).mul(0.5)))), 1);
    })();
    return m;
  }
  /** The glass orb (Thorne_4_Orb_Dissolve, Thorne_Q_Orb_Dissolve): cells moving in it, bright at its rim. */
  function sageOrbMaterial(noise, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const clock = userData('clock', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      if (depth) return vec4(0, 0, 0, 1);
      const rim = facingK().oneMinus(), k = texture(noise, positionLocal.xy.mul(0.045).add(vec2(clock.mul(0.1), clock.mul(0.3))).add(positionLocal.z.mul(0.03))).r;
      return vec4(fx.untoneHeld(mix(mix(vec3(0.02, 0.3, 0.32), vec3(0.12, 0.86, 0.66), smoothstep(0.25, 0.7, k)), vec3(0.75, 1, 0.95), clamp(pow(rim, 2.2).add(smoothstep(0.7, 0.95, k).mul(0.6)).add(hot), 0, 1))), 1);
    })();
    return m;
  }
  /** Bands of light on her shapes: `map` along them, `at` the place of the window that runs up it; a dark edge so it reads on a pale floor. */
  function sageBandMaterial(map, channel, { along = 'y', width = 0.5, tile = 1, dark = true } = {}) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), v = along === 'y' ? st.y : st.x, w = along === 'y' ? st.x : st.y;
      const k = texture(map, along === 'y' ? vec2(st.x, v.mul(tile).sub(at)) : vec2(v.mul(tile).sub(at), st.y))[channel];
      const band = smoothstep(at.sub(width), at, v).mul(smoothstep(at.add(width), at.add(width * 1.6), v).oneMinus()), side = smoothstep(0, 0.16, w).mul(smoothstep(0.84, 1, w).oneMinus());
      const c = mix(mix(deep, tint, smoothstep(0.12, 0.42, k)), core, smoothstep(0.6, 0.95, k));
      return vec4(fx.untoneHeld(c), smoothstep(dark ? 0.03 : 0.12, dark ? 0.2 : 0.45, k).mul(band).mul(side).mul(alpha));
    })();
    return m;
  }
  /** The healing ribbon (ThorneQRibbon): the wisp running along it, teal with a light middle, its ends soft, a dark edge. */
  function sageHealMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), core = userData('core', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(map, vec2(st.x, st.y.sub(at)).clamp(0.002, 0.998)).a, face = facingK(), d = abs(st.x.mul(2).sub(1));
      const body = smoothstep(0.02, 0.3, k).mul(smoothstep(0, 0.12, st.y)).mul(smoothstep(0.88, 1, st.y).oneMinus());
      return vec4(fx.untoneHeld(mix(mix(tint, deep, smoothstep(0.4, 0.75, d)), core, smoothstep(0.5, 0.95, k).mul(face.mul(0.5).add(0.5)))), body.mul(alpha));
    })();
    return m;
  }
  /** The floor wave while the wall grows (ThornWallSkirtNew): a bright foot under a fading band. */
  function sageSkirtMaterial(tail) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), at = userData('at', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(tail, vec2(0.5, st.y.add(at).clamp(0.01, 0.99))).r, up = smoothstep(0, 1.9, positionLocal.z.div(100)).oneMinus();
      return vec4(fx.untoneHeld(mix(tint, vec3(0.7, 1, 0.94), smoothstep(0.75, 1, k).mul(0.6))), smoothstep(0.05, 0.6, k).mul(up).mul(alpha));
    })();
    return m;
  }
  /** The blades of light in a block (Wall_LightBeams), faint. */
  function sageBeamMaterial(map) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => { const st = meshUV(), k = texture(map, st).r.mul(smoothstep(0, 0.2, st.x)).mul(smoothstep(0.8, 1, st.x).oneMinus()); return vec4(fx.untoneHeld(mix(tint, vec3(1), k.mul(0.3))), k.mul(alpha)); })();
    return m;
  }
  /** One square of the ice (GroundMaterial): Floor_Diffuse in two blues, its broken edge, the glowing crack tree; an enemy's is dark with red cracks
   *  and orange running through them. `show` 0 to 1 opens it from its middle, its plates one after the other. */
  function sageCrustMaterial(floor, cracks, foeMask, pack) {
    const m = fx.overlay();
    const show = userData('show', 'float'), alpha = userData('alpha', 'float'), foe = userData('foe', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)), d = texture(floor, q), p = texture(pack, q), k = texture(cracks, q).r, grey = texture(foeMask, q).r;
      const line = show.mul(1.5), far = positionLocal.xy.length().add(p.r.mul(0.25)), on = smoothstep(line.sub(0.14), line, far).oneMinus();
      const ice = d.rgb.mul(mix(vec3(0.95, 1.36, 1.24), vec3(0.72, 1.1, 1.6), smoothstep(0.25, 0.75, p.g))).mul(p.r.mul(0.35).add(0.75));
      const run = sin(p.b.mul(6).add(positionLocal.x.mul(2.4)).sub(clock.mul(2.2))).mul(0.5).add(0.5), red = mix(vec3(1, 0.1, 0.2), vec3(1, 0.5, 0.16), smoothstep(0.72, 0.98, run));
      const c = mix(mix(ice, ice.mul(vec3(0.3, 0.34, 0.42)).add(vec3(0.34, 0.02, 0.06).mul(grey.mul(1.4).add(0.35))), foe), mix(vec3(0.66, 1, 0.9), red, foe), smoothstep(0.05, mix(float(0.42), float(0.24), foe), k));
      return vec4(fx.untoneHeld(mix(c, mix(vec3(0.75, 1, 0.95), vec3(1, 0.6, 0.6), foe), smoothstep(line.sub(0.3), line.sub(0.05), far).mul(step(show, 0.98)).mul(0.7))), smoothstep(0.3, 0.6, d.a).mul(on).mul(alpha).mul(0.96));
    })();
    return m;
  }
  /** The orb's trail and her ribbons in the air: strands of light in the teal, thin at the end. */
  function sageTrailMaterial(strands) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), k = texture(strands, vec2(st.y.mul(0.8), st.x.mul(1.4).sub(clock))).r;
      return vec4(fx.untoneHeld(mix(mix(tint, dark, smoothstep(0.35, 0.8, d)), vec3(0.85, 1, 0.97), smoothstep(0.5, 0.9, k).mul(d.oneMinus()))), smoothstep(0.7, 1, d).oneMinus().mul(k.mul(0.6).add(0.5).clamp(0, 1)).mul(pow(st.x.oneMinus(), 1.3)).mul(alpha));
    })();
    return m;
  }
  /** Who comes back, in crystal (AB_Thorne_X_Body, its enemy's red): facets, a light in it, built from the feet up behind a bright line. */
  function sageFigureMaterial(body, foeBody, facets, depth = false) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const form = userData('form', 'float'), foe = userData('foe', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), f = texture(facets, st.mul(3)).r, up = positionLocal.z.sub(33).div(231).add(f.mul(0.16)), line = form.mul(1.2);
      Discard(up.greaterThan(line));
      if (depth) return vec4(0, 0, 0, 1);
      const n = normalize(mix(facingNormal(), saFace(), 0.7)), eye = normalize(cameraPosition.sub(positionWorld)), k = abs(dot(n, eye)), base = mix(texture(body, st).rgb, texture(foeBody, st).rgb, foe);
      const c = base.mul(1.35).add(mix(vec3(0.02, 0.34, 0.25), vec3(0.3, 0.05, 0.08), foe).mul(pow(k, 2))).mul(saLight(n)).add(vec3(0.6, 1, 0.92).mul(pow(max(dot(n, normalize(normalize(fx.sun).add(eye))), 0), 18).mul(0.5).add(pow(k.oneMinus(), 4).mul(0.35))));
      return vec4(fx.untoneHeld(mix(c, vec3(0.75, 1, 0.92), clamp(smoothstep(line.sub(0.08), line, up).mul(step(form, 0.995)).add(hot), 0, 0.95))), 1);
    })();
    return m;
  }

  // What her abilities share.
  const saFrame = yaw => unrealAxes([0, yaw, 0]);
  /** Shards of crystal thrown out of `at`: from a ball of `r`, slowed by the air, falling, one bounce off the floor, smaller to their end. */
  function saShards(at, ms, seed, { n, r = 0.6, out = [3, 6], up = [1, 3], size = [0.1, 0.3], life = 400, drag = 4, fall = 16, floor = null, delay = 0, tints }) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.75, 1.1, rnd(seed, i + 300)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 310, -0.4), k = (1 - Math.exp(-drag * s)) / drag, p = add3(add3(at, mul3(d, r * lerp(0.5, 1, rnd(seed, i + 320)))), add3(mul3(d, lerp(out[0], out[1], rnd(seed, i + 330)) * k), [0, 0, lerp(up[0], up[1], rnd(seed, i + 340)) * k - fall * s * s / 2]));
      if (floor != null && p[2] < floor + 0.05) p[2] = floor + 0.05 + (floor - p[2]) * 0.3;
      const w = lerp(size[0], size[1], rnd(seed, i + 350) ** 1.6) * fx.grown(size[1], 8, p, 3) * omKeys([[0, 1], [0.55, 0.9], [1, 0.25]], l) * 0.01, turn = rnd(seed, i + 360) * 6.283 + l * 5;
      fdPut('saShard', turnAbout(turnAbout([d, normJ(crossJ(Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], d)), crossJ(d, normJ(crossJ(Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], d)))], turn), turn * 0.6), w, p, { tint: lerp3(tints[0], tints[1], clampJ(l * 2, 0, 1)) });
    }
  }
  /** Splinters: the sixteen flat pieces of Debris_4x4, `n` of them. */
  function saSplinters(at, ms, seed, { n, box = [0.3, 0.3, 0.3], out = 0.6, up = [1, 4], size = [0.2, 0.5], life = 700, delay = 0, fall = 6, drag = 2, turn = 0 }, tints) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.6, 1.1, rnd(seed, i + 400)), l = lifeOf(ms, delay, own); if (l < 0) continue;
      const s = l * own / 1000, k = (1 - Math.exp(-drag * s)) / drag, x = (rnd(seed, i + 410) * 2 - 1) * box[0], y = (rnd(seed, i + 420) * 2 - 1) * box[1], c = Math.cos(turn), q = Math.sin(turn), a = rnd(seed, i + 430) * 6.283;
      const p = add3(at, [x * c - y * q + Math.cos(a) * out * k, x * q + y * c + Math.sin(a) * out * k, (rnd(seed, i + 440) * 2 - 1) * box[2] + lerp(up[0], up[1], rnd(seed, i + 450)) * k - fall * s * s / 2]), w = lerp(size[0], size[1], rnd(seed, i + 460)) * fx.grown(size[1], 8, p, 3) * omKeys([[0, 1], [0.6, 0.8], [1, 0.15]], l);
      pxGlow('saDebris', pxFacing(p, w, w, rnd(seed, i + 470) * 6.283 + l * 4, 0.05), lerp3(tints[0], tints[1], clampJ(l * 1.6, 0, 1)), 1, {}, [4, 4, i % 16]);
    }
  }
  /** Small sparks turning up round something. */
  function saSparks(at, t, seed, { rate, life = 900, r = 0.5, up = 0.5, size = 0.12, from, to, tint = SA_ICE.glow }) {
    const every = 1000 / rate, last = Math.floor((Math.min(t, to) - from) / every);
    for (let i = Math.max(0, Math.ceil((t - from - life) / every)); i <= last; i++) {
      const l = lifeOf(t, from + i * every, life); if (l < 0) continue;
      const a = rnd(seed, i) * 6.283 + l * 1.5, d = r * lerp(0.7, 1.1, rnd(seed, i + 77)), p = add3(at, [Math.cos(a) * d, Math.sin(a) * d, rnd(seed, i + 154) * 1.4 + l * up]);
      pxGlow('pxSoft', pxFacing(p, size * fx.grown(size, 6, p, 4), size * fx.grown(size, 6, p, 4), 0, 0.1), tint, 0.9 * Math.sin(Math.PI * l));
    }
  }
  /** The ring of Ring_Anim, played once. */
  const saRing = (placed, l, tint, alpha) => { if (l >= 0) pxGlow('saRing', placed, tint, alpha, {}, [3, 3, Math.min(8, Math.floor(l * 9))]); };
  /** The orb: hers, thrown or in her hand, `r` metres. */
  const saOrb = (at, r, clock, hot = 0) => fdPut('saOrb', turnAbout(FLAT, clock * 2), r, at, { clock, hot });
  /** Her hand while she holds something up: in front of her, a little to the right. */
  function saHand(g, t) {
    if (!g.hand?.length) return null;
    const { p, d } = boltAt({ track: g.hand }, clampJ(t, g.hand[0][0], g.hand[g.hand.length - 1][0])), { feet, k, out } = pxPawn(p), f = normJ([d[0], d[1], 0]);
    return { at: add3(feet, add3(mul3(f, out + 0.12 * k), add3(mul3([f[1], -f[0], 0], 0.2 * k), [0, 0, 1.22 * k]))), feet, k, out, f };
  }

  // Barrier Orb.
  /** A block's life at `t`: what its last hit left it; 400 at first, 600 once fortified. */
  function saLife(b, t) {
    const rows = b.life; let i = rows.length - 1; while (i >= 0 && rows[i][0] > t) i--;
    const hard = b.fortify != null && t >= b.fortify, most = hard ? SAGE.life : SAGE.weak;
    if (i < 0) return 1;
    return clampJ((rows[i][1] + (hard && rows[i][0] < b.fortify ? 200 : 0)) / most, 0, 1);
  }
  /** The wall: the floor wave and the four blocks growing out of it, fortified at 2.0 s, each cracked by what hit it, each bursting on its own. */
  function drawBarrier3d(g) {
    const t = now.t, look = SA_SIDE[g.side], seed = seedOf(`sage:${g.effect}`), ms = t - g.open; if (ms < 0) return;
    const c = t / 1000, side = [Math.cos(g.yaw * DEG), -Math.sin(g.yaw * DEG), 0], wave = lifeOf(ms, 0, 1200);
    if (wave >= 0) fdPut('saSkirt', saFrame(g.yaw), [0.01, 0.01, 0.01 * omKeys([[0, 0.2], [0.26, 0.6], [0.64, 1], [1, 1]], wave)], add3(g.at, [0, 0, 0.02]), { tint: SA_ICE.main, alpha: omKeys([[0, 0], [0.2, 0.5], [0.5, 0.45], [1, 0]], wave), at: omKeys([[0, -0.9], [0.8, 0.1], [1, 0.3]], wave) });
    if (ms < 1900) saSplinters(add3(g.at, [0, 0, 1.75]), ms, seed, { n: 44, box: [1.2, 5, 0.3], out: 1.5, up: [1.5, 5], size: [0.3, 0.62], life: 800, delay: 900, turn: -g.yaw * DEG }, [[0.8, 1, 0.95], SA_ICE.main]);
    for (const [i, b] of g.blocks.entries()) {
      const s = seed + i * 31, broke = b.broke != null ? t - b.broke : -1, foot = b.at;
      if (t < b.close) {
        const hard = b.fortify != null ? clampJ((t - b.fortify) / 200, 0, 1) : 0, f = b.fortify != null ? t - b.fortify : -1, frame = saFrame(b.yaw);
        const values = { damage: 1 - saLife(b, t), foe: look.foe, form: clampJ(ms / SAGE.form, 0, 1), hard, flash: f >= 0 && f < 500 ? omKeys([[0, 0], [130, 0.6], [500, 0]], f) : 0, clock: c + i };
        fdPut('saWall', frame, 0.01, foot, values);
        if (ms > 900) fdPut('saBeams', frame, 0.01, foot, { tint: look.foe ? [1, 0.55, 0.6] : SA_ICE.pale, alpha: 0.3 * clampJ((ms - 900) / 500, 0, 1) });
        if (ms > 800) for (let n = 0; n < 6; n++) { const l = ((ms / 1100 + rnd(s, n)) % 1 + 1) % 1, turn = Math.floor(ms / 1100 + rnd(s, n)), a = rnd(s + turn, n + 9) * 2.6 - 1.3, e = rnd(s + turn, n + 19) > 0.5 ? 0.95 : -0.95, p = add3(foot, add3(mul3(side, e), [-side[1] * a, side[0] * a, 0.4 + rnd(s + turn, n + 29) * 2 + l * 0.3])); pxGlow('pxSoft', pxFacing(p, 0.24, 0.24, 0, 0.1), look.foe ? [2.4, 1.2, 1.3] : [1, 2.4, 1.8], 0.8 * Math.sin(Math.PI * l)); }
      }
      if (broke >= 0 && broke < 1300) saBreak(foot, broke, s, look);
    }
  }
  /** A block bursting (Thorne_E_Destroyed): splash, star, ring, shards that bounce, a puff; for enemies the star and the ring are orange. */
  function saBreak(foot, ms, seed, look) {
    const at = add3(foot, [0, 0, 1.25]), l = lifeOf(ms, 0, 500), star = lifeOf(ms, 0, 200), ring = lifeOf(ms, 0, 300), puff = lifeOf(ms, 0, 800), spark = lifeOf(ms, 60, 450);
    fdShadow(foot, 1.7, SA_ICE.dark, 0.5 * (1 - clampJ(ms / 600, 0, 1)));
    if (puff >= 0) pxGlow('saPuff', pxFacing(add3(at, [0, 0, 0.2 + puff * 0.5]), 2.5, 2.5, seed, 0.3), lerp3([0.86, 0.95, 1], [0.6, 0.7, 0.8], puff), 0.7 * (1 - clampJ(puff - 0.35, 0, 1) / 0.65), {}, [4, 3, Math.min(11, Math.floor(puff * 12))]);
    if (l >= 0) pxGlow('saSplash', pxFacing(at, 1.6 * lerp(0.7, 2.25, easeOut3(l)), 1.6 * lerp(0.7, 2.25, easeOut3(l)), seed * 2, 0.5), lerp3([0.95, 1, 1], look.main, clampJ(l * 1.6, 0, 1)), 1 - l * l);
    if (ring >= 0) pxGlow('saSpikes', pxFacing(at, 3 * lerp(0.75, 1.25, ring), 3 * lerp(0.75, 1.25, ring), seed, 0.6), look.ring, 1.2 * (1 - ring));
    if (star >= 0) pxGlow('saImpact', pxFacing(at, 2.5 * lerp(1, 3, star), 2.5 * lerp(1, 3, star), seed, 0.7), look.star, 1.4 * (1 - star * 0.7));
    if (spark >= 0) pxGlow('saSpark', pxFacing(at, 1.8, 1.8, 0, 0.8), [0.95, 0.97, 1], 1, {}, [3, 3, Math.min(8, Math.floor(spark * 9))]);
    const tints = [[0.5, 1, 1], [0.14, 0.62, 0.85]];
    saShards(at, ms, seed, { n: 9, r: 0.8, out: [9, 17], up: [1.5, 3], size: [0.25, 0.42], life: 520, floor: foot[2], tints });
    saShards(at, ms, seed + 7, { n: 6, r: 0.75, out: [6, 11], up: [1.5, 3], size: [0.6, 1], life: 460, floor: foot[2], tints });
    saSplinters(at, ms, seed + 3, { n: 10, box: [0.6, 0.6, 0.9], out: 4, up: [1, 3], size: [0.2, 0.45], life: 900 }, tints);
  }

  // Slow Orb.
  /** The squares lie as the floor does: flat, or along the ramp where the crawl went up or down one. */
  function saCells(g) {
    if (g.lie) return g.lie;
    g.lie = g.cells.map(([x, y, z, at], i) => {
      const steep = g.cells.some(o => Math.hypot(o[0] - x, o[1] - y) < 2.1 && Math.abs(o[2] - z) > 0.08), f = (dx, dy) => { const h = steep ? stage.floorUnder(x + dx, y + dy, z + 0.75, 1.5) : null; return h == null || Math.abs(h - z) > 0.7 ? z : h; };
      return { at: [x, y, z], born: g.landed + at, along: steep ? [(f(0.8, 0) - f(-0.8, 0)) / 1.6, (f(0, 0.8) - f(0, -0.8)) / 1.6] : [0, 0], turn: rnd(seedOf(`${g.landed}`), i) * 6.283, i };
    });
    return g.lie;
  }
  /** The orb's flight and its bounces, its rise and burst where it lands, the ice crawling over fifteen squares, its end. */
  function drawSlowfield3d(g) {
    const t = now.t, look = SA_SIDE[g.side], seed = seedOf(`sage:${g.effect}`), c = t / 1000, ms = t - g.landed; if (t < g.launch) return;
    // In the air.
    if (ms < 1000 && g.track.length > 1) {
      const tip = Math.min(t, g.landed), tail = Math.max(g.launch, t - 1000), n = 24;
      if (tip > tail + 20) { const pts = Array.from({ length: n + 1 }, (_, i) => boltAt(g, lerp(tip, tail, i / n)).p), w = 0.12 * fx.grown(0.24, 7, pts[0], 5); fx.ribbon('saTrail', pts, pts.map((_, i) => w * (1 - 0.7 * i / n)), { tint: SA_ICE.main, dark: SA_ICE.dark, alpha: ms < 0 ? 0.95 : 0.95 * (1 - ms / 1000), clock: c }); }
    }
    if (ms < 0) {
      const { p } = boltAt(g, t), k = fx.grown(0.2, 12, p, 4); saOrb(p, 0.1 * k, c);
      for (let i = 0; i < 2; i++) { const l = (c * (5 - i) + i * 0.4) % 1; pxGlow('pxStar', pxFacing(p, 0.9 * k, 0.9 * k, Math.floor(c * (5 - i)) * 1.3, 0.15), [0.5, 2.6, 1.2], 0.6 * Math.sin(Math.PI * l)); }
      for (const b of g.bounces) { const l = lifeOf(t, b[0], 260); if (l >= 0) { saRing(pxFacing(b.slice(1, 4), 0.9, 0.9, 0, 0.1), l, SA_ICE.ring, 1.2 * (1 - l)); pxGlow('pxSoft', pxFacing(b.slice(1, 4), 0.6, 0.6, 0, 0.1), SA_ICE.glow, 0.8 * (1 - l)); } }
      return;
    }
    // Where it lands: up a metre in 0.4 s, then it swells and bursts.
    if (ms < 1300) {
      const up = add3(g.at, [0, 0, 0.12 + easeOut3(clampJ(ms / 400, 0, 1))]), burst = lifeOf(ms, 400, 250), big = lifeOf(ms, 500, 500), ring = lifeOf(ms, 500, 400);
      if (ms < 580) saOrb(up, 0.13 * fx.grown(0.26, 12, up, 3) * (ms < 250 ? 1 : lerp(1, 2.6, clampJ((ms - 250) / 330, 0, 1))), c, clampJ((ms - 250) / 330, 0, 1) * 0.6);
      if (burst >= 0) pxGlow('pxSoft', pxFacing(up, 1.6, 1.6, 0, 0.2), SA_ICE.glow, 1 - burst);
      if (big >= 0) { const w = 7 * omKeys([[0, 0.3], [0.12, 1], [1, 0]], big); pxGlow('pxStar', pxFacing(up, w, w, 0.4, 0.3), [1, 6, 4], 0.8 * (1 - big)); }
      saRing(pxFacing(up, 2.5 * omKeys([[0, 0.5], [0.2, 1], [1, 1]], ring), 2.5 * omKeys([[0, 0.5], [0.2, 1], [1, 1]], ring), 0, 0.25), ring, [0.4, 3, 4.65], 1.4 * (1 - ring * 0.6));
      saSplinters(up, ms, seed, { n: 18, box: [0.15, 0.15, 0.15], out: 7, up: [-1, 4], size: [0.15, 0.4], life: 420, delay: 480 }, [[0.8, 1, 0.95], SA_ICE.main]);
    }
    // The ice.
    const tints = look.foe ? [[1, 0.42, 0.52], look.shard] : [[0.55, 1, 1], look.shard];
    for (const q of saCells(g)) {
      const m = t - q.born; if (m < 0) continue;
      const end = Math.min(q.born - g.landed + (look.foe ? 6440 : 6290), SAGE.gone), left = end - ms, s = seed + q.i * 13, w = SAGE.cell / 2, ca = Math.cos(q.turn) * w, sa = Math.sin(q.turn) * w, [ax, ay] = q.along, lift = v => [v[0], v[1], v[0] * ax + v[1] * ay], leave = ms - (end - 190);
      if (left > 0) kjPut('saCrust', axes(lift([ca, sa, 0]), lift([-sa, ca, 0]), [0, 0, 1], add3(q.at, [0, 0, 0.045 + q.i * 0.0015])), { show: clampJ(m / 330, 0.02, 1), alpha: Math.min(clampJ(m / 200, 0, 1), clampJ(left / (look.foe ? 250 : 400), 0, 1)), foe: look.foe, clock: c });
      // Shards at its start, three left lying in it, wisps of light over them, shards again when it goes.
      if (m < 420) saShards(add3(q.at, [0, 0, 0.1]), m, s, { n: 5, r: 0.9, out: [0.6, 1.6], up: [2.5, 5], size: [0.1, 0.3], life: 380, drag: 5, fall: 14, floor: q.at[2], tints });
      if (left > 200) for (let i = 0; i < 3; i++) { const a = rnd(s, i + 60) * 6.283, d = lerp(0.3, 1, rnd(s, i + 70)), v = [Math.cos(a) * d, Math.sin(a) * d], p = add3(q.at, [v[0], v[1], v[0] * ax + v[1] * ay + 0.09]), z = lerp(0.12, 0.32, rnd(s, i + 80)) * 0.01 * clampJ(m / 200, 0, 1); fdPut('saShard', turnAbout([[0, 0, 1], [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0]], rnd(s, i + 90) * 0.8 - 0.4), z, p, { tint: look.shard }); }
      if (left > 0) for (let i = 0; i < 2; i++) { const life = 1450 + i * 260, n = Math.floor((m + rnd(s, i) * 900) / life), l = (m + rnd(s, i) * 900) / life - n, a = rnd(s + n, i + 40) * 6.283, d = rnd(s + n, i + 50) * 0.9, z = lerp(0.6, 1.25, rnd(s + n, i + 45)); pxGlow('saBolt', pxFacing(add3(q.at, [Math.cos(a) * d, Math.sin(a) * d, 0.35]), z, z, 0, 0.1), look.foe ? [1, 0.62, 0.55] : [0.75, 1, 0.95], 0.95 * Math.sin(Math.PI * l), {}, [4, 4, Math.min(13, Math.floor(l * 14))]); }
      const enter = lifeOf(m, 0, 275); if (enter >= 0) pxGlow('saSpikes', pxFlat(q.at, 3 * lerp(0.5, 1.4, enter), s, 0.09), look.foe ? look.ring : SA_ICE.ring, 0.9 * (1 - enter));
      if (leave >= 0) { saShards(add3(q.at, [0, 0, 0.1]), leave, s + 5, { n: 6, r: 0.9, out: [0.5, 1.4], up: [3.5, 9], size: [0.08, 0.25], life: 400, drag: 3.5, fall: 14, floor: q.at[2], tints }); const l = lifeOf(leave, 40, 260); if (l >= 0) pxGlow('saSplash', pxFlat(q.at, 1.9 * lerp(0.5, 1.4, l), s, 0.1), look.main, 0.7 * (1 - l)); }
    }
  }

  // Healing Orb.
  /** Held up, it breaks in her hand; the ribbons turn round who is healed for five seconds. For an enemy the game changes only the glow, to pink. */
  function drawHeal3d(g) {
    const t = now.t, look = SA_SIDE[g.side], seed = seedOf(`sage:${g.effect}`), ms = t - g.cast, c = t / 1000; if (t < g.equip || t >= g.cast + 5400) return;
    const hand = t < g.cast + 1700 ? saHand(g, t) : null;
    if (hand && ms < (g.self ? 1600 : 500)) {
      const up = clampJ((t - g.equip) / 400, 0, 1), l = ms / 1000, r = 0.085 * fx.grown(0.17, 11, hand.at, 3), swell = ms < 0 ? 1 : g.self ? omKeys([[0, 1], [0.4, 1.1], [0.8, 2.2], [1.6, 0.2]], l) : 1 - ms / 500;
      saOrb(add3(hand.at, [0, 0, ms > 0 ? 0.05 * l : 0]), r * up * swell, c * (ms > 0 ? 3 : 1), ms > 0 ? clampJ(l, 0, 0.8) : 0);
      pxGlow('pxSoft', pxFacing(hand.at, 0.6 * hand.k, 0.6 * hand.k, 0, 0.1), SA_ICE.glow, 0.5 * up * (ms < 0 ? 1 : clampJ(swell, 0, 1)));
    }
    if (hand && ms >= 0) {
      const l = lifeOf(ms, g.self ? 700 : 100, 500); if (l >= 0) pxGlow('saLine', pxFacing(hand.at, 0.8 * lerp(0.6, 4, easeOut3(l)) * hand.k, 0.5 * hand.k, 0, 0.3), SA_ICE.glow, 1 - l);
      saSplinters(hand.at, ms, seed, { n: 10, box: [0.08, 0.08, 0.08], out: 2.2, up: [0, 2], size: [0.07, 0.16], life: 480, delay: g.self ? 750 : 60 }, [[0.8, 1, 0.95], SA_ICE.main]);
    }
    if (ms < 0 || t >= g.to + 60 || !g.path.length) return;
    // On who is healed.
    const { feet, k, out } = pxPawn(pathAt(g.path, t)), mid = add3(feet, [0, 0, SAGE.mid * k]), wide = Math.max(k, out / 0.42), first = lifeOf(ms, 0, 1000), loop = lifeOf(ms, 650, 4000), ring = lifeOf(ms, 0, 500), flare = lifeOf(ms, 0, 1000), fade = clampJ((g.to - t) / 250, 0, 1);
    const ribbon = (l, turn, lift, alpha) => { const a = alpha * clampJ(l / 0.12, 0, 1) * clampJ((1 - l) * 8, 0, 1) * fade; if (a > 0.004) fdPut('saHeal', turnAbout(FLAT, turn), [0.0084 * wide, 0.0084 * wide, 0.0085 * k], add3(mid, [0, 0, lift]), { tint: SA_ICE.main, core: [0.86, 1, 0.97], deep: SA_ICE.dark, alpha: a, at: lerp(-0.5, 0.5, l) }); };
    if (first >= 0) ribbon(first, seed, 0, 0.85);
    // The one long ribbon of the game, here as two turning ones a half turn apart: seen from above, one alone hides behind the figure half the time.
    if (loop >= 0) for (let i = 0; i < 2; i++) for (let n = 0; n < 2; n++) { const l = ((ms - 650) / 1600 + n / 2 + i * 0.25) % 1; ribbon(l, seed + c * 1.4 + i * Math.PI + n * 1.9, (i - 0.5) * 0.5 * k, 0.95 * Math.min(1, (1 - loop) * 9)); }
    fdBacking(mid, 0.95 * wide, look.foe ? [0.5, 0.05, 0.26] : SA_ICE.dark, 0.34 * fade); pxGlow('pxSoft', pxFacing(mid, 1.7 * wide, 2.3 * k, 0, 0), look.heal, 0.36 * fade);
    if (ring >= 0) saRing(pxFacing(mid, 1.6 * wide * lerp(0.3, 1.1, easeOut3(ring)), 1.6 * wide * lerp(0.3, 1.1, easeOut3(ring)), 0, out + 0.1), ring, [0.5, 2.42, 5], 1.4 * (1 - ring * 0.5));
    if (flare >= 0) { pxGlow('saLine', pxFacing(mid, 1.2 * wide * lerp(0.6, 4, easeOut3(flare)), 0.8 * k, 0, out + 0.1), SA_ICE.glow, 1 - flare); pxGlow('pxStar', pxFacing(mid, 2 * wide * omKeys([[0, 0.5], [0.19, 1.6], [1, 0.6]], flare), 2 * wide * omKeys([[0, 0.5], [0.19, 1.6], [1, 0.6]], flare), flare * 2, out + 0.12), [1, 5, 3.6], 0.7 * (1 - flare)); }
    saSparks(feet, t, seed, { rate: 11, r: 0.5 * wide, up: 0.7, size: 0.13, from: g.cast + 100, to: g.to - 500, tint: look.foe ? [2.2, 1.6, 1.8] : [0.6, 3, 2] });
  }

  // Resurrection.
  /** The ribbons round her while she holds it, the swirl where the body lay, ribbons climbing, the crystal figure growing for a second and a half, its
   *  burst at 2.0 s: they drop out of it and can act at 3.3 s. */
  function drawRevive3d(g) {
    const t = now.t, look = SA_SIDE[g.side], seed = seedOf(`sage:${g.effect}`), ms = t - g.cast, c = t / 1000; if (t < g.equip || ms >= 3700) return;
    const band = (key, frame, s, at, l, alpha, from = -0.6, to = 1.1) => { if (l >= 0) fdPut(key, frame, s, at, { tint: SA_ICE.main, core: [0.88, 1, 0.97], deep: SA_ICE.dark, alpha: alpha * clampJ(l / 0.1, 0, 1) * clampJ((1 - l) * 2.4, 0, 1), at: lerp(from, to, l) }); };
    if (t < g.cast + 1700) {
      const her = saHand(g, t), e = t - g.equip;
      for (let i = 0; i < 2; i++) { band('saWind', turnAbout(FLAT, c * 1.8 - i * 1.57), [0.04 * her.k, 0.04 * her.k, 0.03 * her.k], add3(her.feet, [0, 0, -0.5 * her.k]), lifeOf(e, 0, 2000), 0.9); if (t < g.held) band('saWind', turnAbout(FLAT, c * 1.4 + i * 3.1 + 1), [0.033 * her.k, 0.033 * her.k, 0.03 * her.k], add3(her.feet, [0, 0, -0.55 * her.k]), lifeOf(e, 500 + i * 500, 3000), 0.8); }
      saSparks(her.feet, t, seed + 4, { rate: 22, r: 0.75 * her.k, up: 1.6, size: 0.12, from: g.equip, to: g.held });
      if (ms < 100) { const a = clampJ(e / 300, 0, 1) * clampJ((100 - ms) / 200, 0, 1); pxGlow('pxSoft', pxFacing(her.at, 0.9, 0.9, 0, 0.1), SA_ICE.glow, 0.7 * a); pxGlow('pxStar', pxFacing(her.at, 1.3, 1.3, c * 2, 0.15), [1, 5, 3], 0.6 * a); }
    }
    if (ms < 0) return;
    const foot = [g.at[0], g.at[1], g.at[2] - SAGE.mid], frame = saFrame(g.yaw), [fx, fy] = frame, spot = add3(foot, add3(mul3(fx, -0.3), mul3(fy, 0.03)));
    const bloom = lifeOf(ms, 0, 1000), flare = lifeOf(ms, 400, 1200), climb = lifeOf(ms, 500, 1300), form = clampJ((ms - SAGE.grow[0]) / (SAGE.grow[1] - SAGE.grow[0]), 0, 1);
    fdShadow(spot, 1.9, SA_ICE.dark, 0.6 * Math.min(clampJ(ms / 300, 0, 1), clampJ((2600 - ms) / 500, 0, 1)));
    if (bloom >= 0) {
      const a = omKeys([[0, 0], [0.13, 1], [1, 0]], bloom); pxGlow('pxSoft', pxFlat(spot, 5 * omKeys([[0, 0.5], [0.1, 1], [1, 1.1]], bloom), 0, 0.06), SA_ICE.glow, a); pxGlow('pxSoft', pxFacing(add3(spot, [0, 0, 0.7]), 3, 2, 0, 0.1), SA_ICE.glow, 0.7 * a);
    }
    for (let i = 0; i < 3; i++) for (let n = 0; n < 2; n++) { band('saSwirl', turnAbout(FLAT, i * 2.094 + n * 0.8 + c * 1.2), [0.2, 0.2, 0.05], add3(spot, [0, 0, 0.07 + n * 0.04]), lifeOf(ms, n * 260, 1000), 0.85); band('saRise', turnAbout(FLAT, i * 2.094 + n * 0.7 + c * 1.5), [0.0085, 0.0085, 0.0092], add3(spot, [0, 0, 0.18]), lifeOf(ms, 500 + n * 240, 1300), 0.95); }
    if (flare >= 0) { const w = omKeys([[0, 0.1], [0.2, 1], [1, 0]], flare); pxGlow('pxStar', pxFlat(spot, 4.4 * w, flare * 3, 0.1), [1, 6, 4.4], 0.8); }
    if (climb >= 0) saSparks(spot, t, seed, { rate: 40, r: 0.75, up: 2.4, size: 0.14, life: 900, from: g.cast + 550, to: g.cast + 1300 });
    // The figure; then its burst, two metres up.
    const at = add3([g.at[0], g.at[1], g.at[2]], add3(add3(mul3(fx, SAGE.figure[0]), mul3(fy, SAGE.figure[1])), [0, 0, SAGE.figure[2]])), head = add3(spot, [0, 0, 1.9]), b = ms - 2000;
    if (form > 0 && b < 0) fdPut('saFigure', frame, 0.01, at, { form, foe: look.foe, hot: clampJ((ms - 1850) / 150, 0, 1) * 0.6 });
    if (b < 0) return;
    const star = lifeOf(b, 0, 200), halo = lifeOf(b, 0, 600), puff = lifeOf(b, 0, 800), spark = lifeOf(b, 0, 450), line = lifeOf(b, 0, 700);
    if (puff >= 0) pxGlow('saPuff', pxFacing(head, 1.9, 2 * lerp(0.7, 1.25, puff), 0, 0.5), lerp3([0.86, 0.95, 1], [0.6, 0.7, 0.8], puff), 0.75 * (1 - clampJ(puff - 0.35, 0, 1) / 0.65), {}, [4, 3, Math.min(11, Math.floor(puff * 12))]);
    if (halo >= 0) pxGlow('pxSoft', pxFacing(head, 3 * lerp(0.6, 1.4, halo), 3, 0, 0.5), [0.1, 1.2, 2], 0.8 * (1 - halo));
    if (star >= 0) pxGlow('saImpact', pxFacing(head, 1.5 * lerp(1, 3, star), 1.5 * lerp(1, 3, star), 0.3, 0.7), SA_ICE.star, 1.4 * (1 - star * 0.6));
    if (line >= 0) pxGlow('saLine', pxFacing(head, 2 * lerp(0.6, 4, easeOut3(line)), 1.2, 0, 0.7), SA_ICE.glow, 1 - line);
    if (spark >= 0) pxGlow('saSpark', pxFacing(head, 1.9, 1.9, 0, 0.8), [0.95, 0.97, 1], 1, {}, [3, 3, Math.min(8, Math.floor(spark * 9))]);
    const tints = look.foe ? [[1, 0.6, 0.62], [0.2, 0.8, 0.7]] : [[0.7, 1, 0.95], [0.1, 0.72, 0.58]];
    saSplinters(add3(spot, [0, 0, 1.4]), b, seed, { n: 46, box: [0.35, 0.35, 0.9], out: 5, up: [1.5, 4], size: [0.16, 0.42], life: 950, fall: 7, drag: 3 }, tints);
    saShards(add3(spot, [0, 0, 1.4]), b, seed + 9, { n: 12, r: 0.7, out: [4, 8], up: [1, 3.5], size: [0.15, 0.38], life: 750, drag: 3, fall: 10, floor: foot[2], tints: look.foe ? [[1, 0.45, 0.5], [0.8, 0.16, 0.26]] : tints });
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const twinned = (mesh, twin) => { mesh.userData.twin = twin; return mesh; };
  // What other agents have too, hers when they are not in the pack: the soft light and the star.
  for (const [key, map] of [['pxSoft', tex.omGlowTex], ['pxStar', tex.pxStar]]) {
    if (!fx.hasPool(key)) pool(key, fx.square, phoenixLightMaterial(map), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  }
  const saM = Object.fromEntries(PARTS.map(n => [n, models[`sage-${n}`]]));
  // Sage: a block of her wall, its light, the floor wave, shards, the orb, the squares of ice, the ribbons, the crystal figure.
  const saSolid = (key, geometry, make, data) => { const [look, depth] = [make(false), make(true)]; fx.pool(key, () => { const m = twinned(new THREE.Mesh(geometry, look), new THREE.Mesh(geometry, depth)); Object.assign(m.userData, data()); return m; }); };
  saSolid('saWall', saM.wall.geometry, d => sageIceMaterial({ ice: tex.saIce, foe: tex.saFoe, thick: tex.saThick, cracks: tex.saCracks, order: tex.saOrder, cells: tex.fdDissolve }, d), () => ({ damage: 0, foe: 0, form: 1, hard: 1, flash: 0, clock: 0 }));
  saSolid('saShard', saM.chunk.geometry, sageShardMaterial, () => ({ tint: v3() }));
  { const g = fx.keep(saM.orb.geometry.clone()); g.scale(0.15, 0.15, 0.15); saSolid('saOrb', g, d => sageOrbMaterial(tex.saNoise, d), () => ({ clock: 0, hot: 0 })); }
  saSolid('saFigure', saM.figure.geometry, d => sageFigureMaterial(tex.saBody, tex.saBodyFoe, tex.saFacet, d), () => ({ form: 1, foe: 0, hot: 0 }));
  pool('saBeams', saM.beams.geometry, sageBeamMaterial(tex.saBeam), () => ({ tint: v3(), alpha: 1 })); pool('saSkirt', saM.skirt.geometry, sageSkirtMaterial(tex.saTail), () => ({ tint: v3(), alpha: 1, at: 0 }));
  pool('saCrust', fx.square, sageCrustMaterial(tex.saFloor, tex.saFloorCracks, tex.saFloorFoe, tex.saPack), () => ({ show: 1, alpha: 1, foe: 0, clock: 0 }));
  const saBand = () => ({ tint: v3(), core: v3(), deep: v3(), alpha: 1, at: 0 }), saCard = () => ({ tint: v3(), alpha: 1, cell: v4() });
  pool('saHeal', saM.heal.geometry, sageHealMaterial(tex.saWisp), saBand);
  pool('saRise', saM.rise.geometry, sageBandMaterial(tex.saStrands, 'r', { width: 0.55, tile: 0.7 }), saBand); pool('saSwirl', saM.swirl.geometry, sageBandMaterial(tex.saStrands, 'r', { width: 0.6, tile: 0.5 }), saBand); pool('saWind', saM.wind.geometry, sageBandMaterial(tex.saStrands, 'r', { width: 0.5, tile: 0.7 }), saBand);
  { const look = sageTrailMaterial(tex.saEther); fx.pool('saTrail', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { tint: v3(), dark: v3(), alpha: 1, clock: 0 }); return m; }); }
  for (const [key, map, channel] of [['saPuff', tex.fdPuff, 'a'], ['saSplash', tex.saSplash, 'a'], ['saSpark', tex.saSpark, 'a'], ['saDebris', tex.saDebris, 'a'], ['saBolt', tex.saBolt, 'a']]) pool(key, fx.square, killjoyHardMaterial(map, channel), saCard);
  for (const [key, map, channel] of [['saImpact', tex.saImpact], ['saSpikes', tex.saSpikes], ['saRing', tex.saRing, 'a'], ['saLine', tex.saLine]]) pool(key, fx.square, phoenixLightMaterial(map, channel), () => ({ ...saCard(), foot: -1e4 }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      // The squares of ice, once: the replay file does not say which.
      if (shape.kind === 'slowfield') shape.cells ??= iceCells(stage.ground, stage.blocked, shape.at, shape.axes);
      if (shape.kind === 'barrier') drawBarrier3d(shape);
      else if (shape.kind === 'slowfield') drawSlowfield3d(shape);
      else if (shape.kind === 'heal') drawHeal3d(shape);
      else if (shape.kind === 'revive') drawRevive3d(shape);
    },
  };
}
