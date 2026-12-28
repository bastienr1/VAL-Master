// KAY/O in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's FRAG/ment, FLASH/drive, ZERO/point and NULL/cmd
// (C:\Claude-tools\map-3d\index.html, 2026-12-28), drawn from the shapes kayoShapes.ts makes out of the replay file. The game's own
// models and textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for
// the app's effects kit (by C:\Claude-tools\map-3d\checks\gen_kayo_app.py), then the app's glue. A change to the page's KAY/O goes
// here too. From the game files (13.11):
// FRAG/ment: a ball of ferrofluid, its spikes never still (the game has no grenade mesh), on a red (his team: violet) ribbon. It stops on
//   the first floor; there each charge grows a ring for 1 s and half-way through each the pulse goes off: the spiky dome to 3.7 m in
//   0.17 s, the ground wave at 4 m (its damage's edge), thin lightning, spikes, shards.
// FLASH/drive: the grenade itself, a ribbon of blocks; the star over its last 0.3 s; the flash: 15 rays to 10 m, a glow 7 m wide, 0.6 s;
//   the splat where a hit cut its fuse; the mark every blind shares on each blinded head.
// ZERO/point: the knife, outlined in the team's colour. Stuck: the hexagon ball, then for 0.8 s the warning dome at its full 15.4 m,
//   eating itself away tile by tile; at 1.0 s the wave: 15 m in 0.36 s. Both cut the map in a ring (the reading of it from above). Who it
//   reached wears the triangles and a clock.
// NULL/cmd: his body in blue facets while it runs; from 0.75 s every 3 s a wall runs out from where he stood: 42.5 m in 0.7 s. Killed, he
//   goes down instead: a dark body, violet veins, the core turning over him, a ring filling as a teammate holds; the pulses go on.
// The app's own: his body is drawn here from the shape, on the cylinder the page draws as his pawn (the app's players are the stage's own
// figures). Its random spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, min, abs, pow, sqrt, sin, atan, fract, floor, round, select, dot, cross, normalize,
  dFdx, dFdy, positionLocal, positionWorld, normalLocal, normalWorld, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, dot3, crossJ, normJ, axes, unrealAxes, frameAlong, lerp, clampJ, curve, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models KAY/O needs, and the textures by role (Omen's soft disc and Phoenix's ring and blind mark too). */
export const KAYO_MODELS = ['kayo-ball', 'kayo-sphere', 'kayo-dome', 'kayo-flash', 'kayo-knife'];
export const KAYO_ROLES = [
  'kyTri', 'kyPixels', 'kyHexes', 'kyBolts', 'kyShafts', 'kySpikes', 'kyFlares', 'kyBursts', 'kySplats', 'kyBlocks', 'kyFacets', 'kyVeins', 'kyCores',
  'kyGrenDF', 'kyGrenMRAE', 'kyGrenLights', 'kyKnifeDF', 'kyKnifeMRAE', 'kyKnifeLights', 'omGlowTex', 'pxStrip', 'pxGodC', 'pxGodR', 'pxGodF',
];
export const KAYO_KINDS = ['fragment', 'flashdrive', 'zeropoint', 'nullcmd'];

// The game's colours as the page takes them: an emissive's colour (its brightest channel to 1), in display values.
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
/** A player's feet below the middle their path keeps, and the ultimate's records (the page's 90.3 cm). */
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

/** KAY/O's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape; `stage` for the marks on the map's surfaces and the tilt. */
export function createKayo(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** The half of a round shell nearer the eye (false on the far half), whichever way its faces are wound. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  const facingNormal = () => { const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld)); return select(dot(n, eye).lessThan(0), n.negate(), n); };
  const fwidthOf = v => abs(dFdx(v)).add(abs(dFdy(v)));

  // ── From the page: the kit he draws with, his materials and his draws ──────────────────────────────────────────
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
  /** A value from (time, value) keys, straight between them, held past the ends. */
  const omKeys = (keys, x) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / Math.max(keys[i][0] - keys[i - 1][0], 1e-6));
    return keys[keys.length - 1][1];
  };
  /** Light (linear, above 1 too) as the screen shows it, each channel filling up on its own: red first, then orange, yellow, white. */
  const pxShown = e => pow(max(e, 0).negate().exp().oneMinus(), vec3(1 / 2.2));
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
  /** A grid line at each whole `x`, about a pixel and a half wide on screen, fading out where the lines crowd. */
  function gridLine(x) {
    const w = max(abs(dFdx(x)).add(abs(dFdy(x))), 1e-4);
    const g = abs(fract(x.sub(0.5)).sub(0.5)).div(w);
    return clamp(float(1).sub(g.div(1.3)), 0, 1).mul(float(1).sub(smoothstep(0.22, 0.55, w)));
  }

  const KAYO = { frag: { r: 4, dome: 3.68, ball: 0.13 }, zero: { dome: 15.37, wave: 15, waveMs: 360, stuckMs: 1000, lasts: 8000 }, cmd: { r: 42.5, ms: 700, high: 3.5, lasts: 4000 } };
  const KY_SIDE = {
    ally: { ball: [[0.03, 0.12, 0.1], [0.35, 1, 0.75]], line: gameRGB([0.3, 0, 1]), ring: gameRGB([1.6, 0.25, 5]), dome: gameRGB([2.5, 0.5, 5]), pulse: gameRGB([2.5, 1, 10]),
      ribbon: gameRGB([0, 1, 1]), bolt: [3, 1.2, 20], burst: [5, 0.6, 9], glow: [2.5, 0.8, 5], flash: [4, 7, 18], star: [3, 2.6, 0.92], white: [6, 5.7, 2] },
    enemy: { ball: [[0.13, 0.01, 0.012], [1, 0.16, 0.06]], line: gameRGB([1, 0, 0]), ring: gameRGB([3, 0.05, 0.1]), dome: gameRGB([5, 0.1, 0.1]), pulse: gameRGB([10, 0, 0]),
      ribbon: gameRGB([3, 0, 0]), bolt: [20, 0.5, 0.4], burst: [10, 0.35, 0.3], glow: [5, 0.25, 0.15], flash: [16, 1.2, 0.5], star: [8, 1.1, 0.4], white: [10, 1.64, 1.5] },
  };
  const KY_VIOLET = [4, 0.6, 30];

  // The materials.
  /** How far the ferrofluid stands out along a direction, 0 to 1: rows of spikes that wander. */
  const kySpiked = (n, clock, k) => {
    const a = sin(n.x.mul(k).add(clock.mul(2.1))), b = sin(n.y.mul(k * 1.13).sub(clock.mul(1.7))), c = sin(n.z.mul(k * 0.91).add(clock.mul(1.3)));
    return pow(clamp(a.mul(b).add(b.mul(c)).add(c.mul(a)).mul(0.5).add(0.35), 0, 1), 2);
  };
  const flatNormal = () => normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
  /** mi_nanogel_07 on the ball (geo_Q_01): dark, facetted, its spikes pushed out along it and hot at their tips. */
  function kayoBallMaterial() {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const clock = userData('clock', 'float'), dark = userData('dark', 'vec3'), hot = userData('hot', 'vec3');
    const n = normalize(positionLocal), out = kySpiked(n, clock, 7);
    m.positionNode = n.mul(positionLocal.length().mul(out.mul(0.55).add(0.75)));
    m.colorNode = Fn(() => {
      const shade = abs(dot(flatNormal(), normalize(vec3(0.4, -0.3, 0.86)))), tip = smoothstep(0.25, 0.75, kySpiked(normalize(positionLocal), clock, 7));
      return vec4(fx.untoneHeld(mix(dark, hot, clamp(tip.mul(0.9).add(shade.mul(0.35)).sub(0.08), 0, 1)).add(pow(shade, 12).mul(0.35))), 1);
    })();
    return m;
  }
  /** m_sphere_edgeShake on the half ball (geo_dome_05): `spiky` pushes its facets out in points; brightest at its edge. */
  function kayoDomeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), spiky = userData('spiky', 'float');
    const n = normalize(positionLocal);
    // Each point its own reach, so it stands out in crystals (the same number for every copy of a corner: no seams).
    const reach = fract(sin(dot(round(n.mul(40)), vec3(12.99, 78.23, 37.72)).add(floor(clock))).mul(4375.85)), stands = reach.toVarying();
    m.positionNode = positionLocal.mul(mix(float(1), reach.mul(0.5).add(0.68), spiky));
    m.colorNode = Fn(() => {
      const rim = facingK().oneMinus(), shade = abs(dot(flatNormal(), normalize(vec3(0.4, -0.3, 0.86)))), tip = smoothstep(0.45, 1, stands);
      const k = clamp(pow(rim, 2).mul(0.45).add(tip.mul(0.4)).add(shade.mul(shade).mul(0.4)), 0, 1);
      return vec4(fx.untoneHeld(mix(tint.mul(shade.mul(0.45).add(0.55)), hot, clamp(k.mul(1.15).sub(0.3), 0, 1))), clamp(k.mul(0.7).add(0.2), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** m_knifeDome (and the wave) on the ball: a net of square cells (tex_eqWeb_01's grid, `cells` round it), its tiles going one by one as
   *  `gone` rises over their own grey (tex_pixelsE_01), the going ones lit. */
  function kayoNetMaterial(pixels) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), cells = userData('cells', 'float'), fill = userData('fill', 'float');
    m.colorNode = Fn(() => {
      const q = meshUV().mul(vec2(cells, cells.mul(0.5))), rank = texture(pixels, floor(q).add(0.5).div(10)).level(0).r.mul(0.94).add(0.03);
      Discard(rank.lessThan(gone));
      const edge = max(gridLine(q.x), gridLine(q.y)), cut = smoothstep(0.94, 1, max(abs(fract(q.x).sub(0.5)), abs(fract(q.y).sub(0.5))).mul(2));
      const burn = smoothstep(gone, gone.add(0.12), rank).oneMinus().mul(step(0.01, gone)), rim = pow(facingK().oneMinus(), 4);
      const k = max(max(edge.mul(0.8), cut.mul(0.75)), fill.add(rank.mul(fill)).add(burn.mul(0.3)).add(rim.mul(0.4)));
      return vec4(fx.untoneHeld(mix(tint, vec3(1), burn.mul(0.35))), clamp(k.mul(alpha), 0, 1));
    })();
    return m;
  }
  /** m_grenadier_hex_01: the ball of hexagons that runs out as the knife sticks. */
  function kayoHexMaterial(hexes) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const k = texture(hexes, meshUV().mul(vec2(10, 5))).r;
      return vec4(fx.untoneHeld(tint), k.mul(alpha));
    })();
    return m;
  }
  /** The flash grenade and the knife: the game's colours under the board's light, their lights by the overlay's masks (red and blue: `side`,
   *  green: `lamp`), going tile by tile as `gone` rises. */
  function kayoToolMaterial(df, mrae, lights, pixels) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const lamp = userData('lamp', 'vec3'), side = userData('side', 'vec3'), gone = userData('gone', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV();
      Discard(texture(pixels, st.mul(2)).level(0).r.mul(0.95).add(0.03).lessThan(gone));
      const n = facingNormal(), light = max(dot(n, normalize(fx.sun)), 0).mul(0.72).add(n.z.mul(0.18).add(0.32)), on = texture(lights, st);
      const c = fx.untone(min(texture(df, st).rgb.mul(light).mul(texture(mrae, st).b), vec3(0.95)));
      return vec4(c.add(side.mul(max(on.r, on.b))).add(lamp.mul(on.g)), 1);
    })();
    return m;
  }
  /** e_Knife_Outline_Inst: the mesh again, `out` cm wider, only its far side drawn. */
  function kayoOutlineMaterial(pixels) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const tint = userData('tint', 'vec3'), out = userData('out', 'float'), gone = userData('gone', 'float');
    m.positionNode = positionLocal.sub(normalLocal.mul(out));
    m.colorNode = Fn(() => {
      // The far side alone (the models' own normals point in; normalWorld would be turned to the eye).
      Discard(dot(modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz, cameraPosition.sub(positionWorld)).lessThan(0));
      Discard(texture(pixels, meshUV().mul(2)).level(0).r.mul(0.95).add(0.03).lessThan(gone));
      return vec4(fx.untoneHeld(tint), 1);
    })();
    return m;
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
  /** mi_X_overlay_01: his body in crystal facets (tex_radianite_rgb_01), strong blue. */
  function kayoBodyMaterial(facets) {
    const m = fx.overlay();
    const level = userData('level', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = vec2(pxAround(positionLocal.y, positionLocal.x).mul(2), positionLocal.z.mul(0.9)), s = texture(facets, st), w = texture(facets, st.add(vec2(0, clock.mul(0.08)))).b;
      const k = clamp(s.g.mul(0.9).add(s.r.mul(0.7)).add(sin(clock.mul(5).add(s.a.mul(9))).mul(0.12)), 0, 1), rim = pow(facingK().oneMinus(), 2);
      const c = mix(vec3(0.06, 0.03, 0.42), mix(vec3(0.22, 0.2, 1), vec3(0.72, 0.85, 1), smoothstep(0.55, 1, k)), smoothstep(0.1, 0.65, k));
      return vec4(fx.untoneHeld(mix(c, vec3(0.35, 0.3, 1), rim.mul(0.7))), clamp(w.mul(0.2).add(0.72).add(rim.mul(0.3)), 0, 1).mul(level));
    })();
    return m;
  }
  /** m_downstate_overlay_Inst: the dark body with violet veins running up it; `up`: the green squares of the revive over it. */
  function kayoDownMaterial(veins) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const clock = userData('clock', 'float'), up = userData('up', 'float');
    m.colorNode = Fn(() => {
      const a = pxAround(positionLocal.y, positionLocal.x), z = positionLocal.z;
      const v = texture(veins, vec2(a.mul(2), z.mul(0.8).sub(clock.mul(0.12)))).r.mul(sin(clock.mul(8).add(z.mul(5))).mul(0.2).add(0.8)), rim = pow(facingK().oneMinus(), 3);
      const c = pxShown(vec3(0.012, 0.008, 0.035).add(vec3(...KY_VIOLET).mul(v.mul(v).mul(0.4))).add(vec3(1.2, 0.4, 5).mul(rim.mul(0.12))));
      return vec4(fx.untoneHeld(mix(c, vec3(0.05, 0.95, 0.45), up.mul(smoothstep(0.3, 0.6, v.add(0.35))))), 1);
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
  /** Pulse_mat on the pulse's wall: a plain face, firm at its foot, gone at its top. */
  function kayoWallMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const up = positionLocal.z.oneMinus();
      return vec4(fx.untoneHeld(tint), up.mul(up).mul(0.42).add(smoothstep(0.93, 1, up).mul(0.4)).mul(alpha));
    })();
    return m;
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
  /** The thin lightning (tex_radianite_04), `l` through its life. */
  function kyBolt(at, size, l, rot, tint, lift = 0.3) {
    if (l < 0) return;
    pxGlow('kyBolt', pxFacing(at, size, size, rot, lift), tint, lerp(6, 1.5, Math.min(1, l * 5)), {}, [4, 4, Math.min(15, Math.floor(l * 16))]);
  }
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
  /** The triangles on each suppressed body, over its chest, with what is left of its `lasts` ms. */
  function drawSuppressed(list, t, lasts) {
    for (const s of list || []) {
      if (t < s.from || t >= s.to + 250 || !s.path?.length) continue;
      // Caught by the knife and the ultimate at once: one icon, the longer one's.
      if (s.hideAt !== null && t >= s.hideAt) continue;
      const { feet, k, out } = pxPawn(pathAt(s.path, t)), at = add3(feet, [0, 0, 1.25 * k]), size = 0.62 * k;
      const since = s.hits.reduce((at, h) => (h <= t ? h : at), s.from), fade = clampJ((t - s.from) / 150, 0, 1) * (t > s.to ? 1 - (t - s.to) / 250 : 1);
      const pop = 1 + 0.5 * Math.max(0, 1 - (t - s.from) / 200);
      const u = fx.place(fx.take('kyIcon'), pxFacing(at, size * pop, size * pop, 0, out + 0.1)).userData;
      Object.assign(u, { alpha: fade, left: clampJ(1 - (t - since) / lasts, 0, 1), icon: 1, clock: t / 1000 }); u.tint.set(0.62, 0.52, 1);
    }
  }

  // FRAG/ment.
  function drawFragment3d(g) {
    const t = now.t, look = KY_SIDE[g.side], seed = seedOf(`kayo:${g.effect}`), ms = t - g.launch, stop = g.landed ?? g.close, clock = ms / 1000;
    if (ms < 0) return;
    if (g.track?.length > 1) kyTrail(g.track, t, g.launch, stop, 450, 0.075, 0.1, { tint: look.ribbon, core: look.ribbon.map(v => lerp(v, 1, 0.55)) });
    const floor = g.at;
    if (t < g.close) {
      const p = t < stop ? pathAt(g.track, t) : floor, r = KAYO.frag.ball * fx.grown(KAYO.frag.ball, 6, p, 5), at = add3(p, [0, 0, t < stop ? 0 : r * 0.7]);
      const swell = 1 + 0.12 * Math.sin(clock * 9);
      fdPut('kyBall', turnAbout(FLAT, clock * 1.57), r / 2.5 * 0.01 * swell, at, { clock: clock * 2, dark: look.ball[0], hot: look.ball[1] });
      pxGlow('pxSoft', pxFacing(at, r * 5, r * 5, 0, -r * 1.2), look.glow, 0.5);
      for (let i = 0; i < 10 && t < stop; i++) {   // the little triangles it sheds
        const born = Math.floor(ms / 50) * 50 - i * 50, l = lifeOf(ms, born, lerp(250, 850, rnd(seed, i + born))); if (l < 0 || born < 0) continue;
        pxGlow('pxSoft', pxFacing(add3(pathAt(g.track, g.launch + born), mul3(kyDir(seed, born), 0.12)), 0.12 * (1 - l), 0.12 * (1 - l), 0, 0.05), look.burst, 1 - l);
      }
    }
    if (t < stop) return;
    // Each charge: a ring growing for 1 s inside the edge of what it will hit, a small ball in it, shafts of light.
    g.charges.forEach((c, n) => {
      const l = lifeOf(t, c, 1000); if (l < 0) return;
      stage.mark({ at: floor, r: 3.67 * l, tint: look.ring, alpha: Math.min(1, l * 2.5), width: 0.14, web: 0.4, fill: 0.08, high: 2.2 });
      stage.mark({ at: floor, r: KAYO.frag.r, tint: look.ring, alpha: 0.8 * clampJ(l * 6, 0, 1), width: 0.06, high: 2.2 });
      const core = 0.5 * Math.min(1, l / 0.2);
      fx.ball(add3(floor, [0, 0, 0.1]), core, look.ring, look.ring.map(v => lerp(v, 1, 0.5)), clampJ(l / 0.35, 0, 1) * (1 - l) * 1.4);
      for (let i = 0; i < 10; i++) {
        const k = lifeOf(l * 1000, 200 + 260 * (i % 2), lerp(500, 800, rnd(seed, n * 40 + i))); if (k < 0) continue;
        kyStrip('kyShaft', add3(floor, [0, 0, 0.1]), kyDir(seed, n * 40 + i + 10, 0), 1.2, 0.6, look.burst, 1.1 * (1 - k) * (k < 0.2 ? k / 0.2 : 1));
      }
    });
    // Each pulse.
    g.pulses.forEach((c, n) => {
      const e = t - c, s = seed + n * 13; if (e < 0 || e > 1500) return;
      const l = e / 1150, open = curve([0, 1.26, 2.23, 2.94, 3.44, 3.75, 3.95, 4], Math.min(1, e / 172)) / 4;
      if (l < 0.45) fdPut('kyDome', frameAlong([0, 0, 1]), KAYO.frag.dome * open * 0.01, floor, { tint: look.dome, hot: look.dome.map(v => lerp(v, 1, 0.45)), alpha: 1 - l / 0.45, clock: 2 + e / 260 + n * 3, spiky: 1 });
      stage.mark({ at: floor, r: KAYO.frag.r * Math.min(1, open * 1.05), tint: look.dome, alpha: omKeys([[0, 0.75], [530, 0.95], [1000, 0]], e), width: 0.26, trail: 1.6, web: 0.75, fill: 0.14 * Math.max(0, 1 - e / 500), high: 2.2 });
      pxGlow('pxSoft', pxFacing(add3(floor, [0, 0, 0.3]), 5 * open, 5 * open, 0, 0.8), look.burst, Math.max(0, 1 - e / 260));
      for (let i = 0; i < 6; i++) kyBolt(add3(floor, [0, 0, 0.6]), 4, lifeOf(e, i * 100, 500), rnd(s, i) * 6.28, look.bolt, 1.2);
      const k = lifeOf(e, 60, 420);
      if (k >= 0) for (let i = 0; i < 7; i++) kyStrip('kySpike', add3(floor, [0, 0, 0.1]), kyDir(s, i + 30, 0.05), 6 * Math.min(1, 0.5 + k * 2), 0.5 * (1 - k), look.burst, 1.6 * (1 - k), true);
      kyShards(floor, e, s, 10, look.burst, 0.14);
    });
  }

  // FLASH/drive.
  function drawFlashdrive3d(g) {
    const t = now.t, look = KY_SIDE[g.side], seed = seedOf(`kayo:${g.effect}`), ms = t - g.launch, end = g.flash - g.launch, clock = ms / 1000;
    if (ms < 0) return;
    if (g.track?.length > 1) kyTrail(g.track, t, g.launch, g.flash, 260, 0.08, 0.6, { tint: look === KY_SIDE.enemy ? [1, 0.1, 0.08] : [0.95, 0.95, 0.85], core: look === KY_SIDE.enemy ? [1, 0.55, 0.4] : [1, 1, 1], blocks: 1 });
    if (ms < end && g.track?.length) {
      const p = pathAt(g.track, t), ahead = pathAt(g.track, t + 30), d = sub3(ahead, p), grow = fx.grown(0.104, 7, p, 5);
      const x = normJ([d[0], d[1] + 1e-5, 0]), y = [-x[1], x[0], 0], tele = 1 - (end - ms) / 300, flick = 0.75 + 0.25 * Math.sin(clock * 40);
      pxGlow('pxSoft', pxFacing(p, 0.7 * grow, 0.7 * grow, 0, -0.1 * grow), look.glow, 0.45);
      fdPut('kyGren', [x, y, [0, 0, 1]], 0.012 * grow, add3(p, [0, 0, -0.025 * grow]), { side: [1.1 * flick, 0.5 * flick, 0], lamp: [0, 1, 1] });
      if (tele > 0) {   // the star of its last 0.3 s
        const a = Math.min(1, tele * 5), pulse = 0.8 + 0.2 * Math.sin(tele * 25);
        pxGlow('pxSoft', pxFacing(p, 3 * pulse, 3 * pulse, 0, 0.1), look.star.map(v => v * 1.4), 0.55 * a);
        pxGlow('kyFlare', pxFacing(p, 5 * a, 5 * a, 0.27, 0.2), look.star.map(v => v * 1.6), 1.2 * a);
        pxGlow('pxSoft', pxFacing(p, 6 * a, 0.3, 0, 0.25), look.star.map(v => v * 1.5), 1.1 * a);
        pxGlow('pxSoft', pxFacing(p, 1, 1, 0, 0.3), look.white, 1.2 * a);
      }
    }
    // The hit that cut its fuse: the splat on what it hit, a glow, sparks.
    if (g.fuse) {
      const e = t - g.fuse.t, n = frameAlong(g.fuse.out);
      const l = lifeOf(e, 0, 900);
      if (l >= 0) {
        const w = 0.79 * Math.sqrt(fx.grown(0.79, 14, g.fuse.at, 5));
        pxGlow('kySplat', axes(mul3(n[1], w / 2), mul3(n[2], w / 2), n[0], add3(g.fuse.at, mul3(n[0], 0.03))), look.white, 1.5 * (1 - l));
        pxGlow('pxSoft', pxFacing(g.fuse.at, 1.5, 1.5, 0, 0.3), look.glow, Math.max(0, 1 - e / 250));
        for (let i = 0; i < 8; i++) { const k = lifeOf(e, 0, lerp(200, 450, rnd(seed, i + 60))); if (k >= 0) kyStrip('pxSoft', add3(g.fuse.at, mul3(kyDir(seed, i + 70), 0.6 * k)), kyDir(seed, i + 70), 0.25, 0.05, look.white, 1.5 * (1 - k)); }
      }
    }
    // The flash.
    const e = t - g.flash;
    if (e >= 0 && e < 650) {
      const l = e / 500, size = 2 * curve([1, 2.54, 3.34, 3.56, 3.37, 3, 2.59, 2.3, 2, 1.6, 1.2, 0.8, 0.5, 0.2, 0, 0], l);
      if (l < 1) {
        pxGlow('pxSoft', pxFacing(g.at, size, size, 0, Math.min(size * 0.4, 2)), look.flash, 1.5 * Math.sin(Math.PI * Math.min(1, l * 0.8 + 0.2)));
        pxGlow('kyFlare', pxFacing(g.at, size * 1.3, size * 1.3, rnd(seed, 3) * 6.28, Math.min(size * 0.4, 2)), look.white, 1.4 * (1 - l));
        for (let i = 0; i < 15; i++) {
          const out = Math.min(1, l / 0.27) * 0.9 + 0.1 * l;
          kyStrip('kyShaft', g.at, kyDir(seed, i + 100), 10.3 * out * lerp(0.6, 1, rnd(seed, i + 140)), 2.06 * out, look.flash, 0.9 * (1 - l) ** 1.5);
        }
      }
      const b = lifeOf(e, 0, 200);
      if (b >= 0) fx.ball(g.at, 1.5 * b + 0.05, look === KY_SIDE.enemy ? [1, 0.25, 0.2] : [1, 0.97, 0.75], [1, 1, 0.95], 1.3 * Math.sin(Math.PI * b));
      for (let i = 0; i < 10; i++) { const k = lifeOf(e, 0, lerp(350, 600, rnd(seed, i + 160))); if (k < 0) continue; const d = kyDir(seed, i + 170); kyStrip('pxSoft', add3(g.at, mul3(d, 0.1 + 1.6 * (1 - Math.exp(-6 * k)))), d, 0.9 * (1 - k), 0.08, look.white, 2 * (1 - k)); }
    }
    drawBlinded(g.blinded, t);
  }

  // ZERO/point.
  function drawZeropoint3d(g) {
    const t = now.t, look = KY_SIDE[g.side], seed = seedOf(`kayo:${g.effect}`), Z = KAYO.zero, stuck = g.stuck, pulse = g.pulse ?? (stuck != null ? stuck + Z.stuckMs : null), clock = t / 1000;
    if (t < g.launch) return;
    const knife = (x, y, z, s, at, gone, wide) => {
      fdPut('kyKnife', [x, y, z], s, at, { side: [0.3, 0.16, 1.15].map(v => v * (0.75 + 0.25 * Math.sin(clock * 9))), lamp: [0.2, 0.9, 1], gone });
      fdPut('kyLine', [x, y, z], s, at, { tint: look.line, out: wide, gone });
    };
    if (g.track?.length > 1) kyTrail(g.track, t, g.launch, stuck ?? g.close, 350, 0.1, 0, { tint: look.line, core: look.line.map(v => lerp(v, 1, 0.5)) });
    if (t < (stuck ?? g.close)) {
      if (!g.track?.length) return;
      const p = pathAt(g.track, t), d = sub3(pathAt(g.track, t + 25), pathAt(g.track, t - 25)), z = normJ(Math.hypot(...d) < 1e-4 ? [0, 0, -1] : d);
      const y = normJ(crossJ(z, Math.abs(z[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1])), x = crossJ(y, z), grow = fx.grown(0.35, 9, p, 3.5);
      pxGlow('pxSoft', pxFacing(p, 0.9 * grow, 0.9 * grow, 0, -0.2), look.glow, 0.6);
      knife(x, y, z, 0.015 * grow, p, 0, 0.7);
      return;
    }
    if (stuck == null) return;
    const at = g.at, own = unrealAxes(g.rot), n = own[0], ms = t - stuck, after = t - pulse, dead = g.shot != null && t >= g.shot;
    if (!dead && after < 1000) {
      const grow = fx.grown(0.47, 11, at, 3.5), origin = add3(at, mul3(n, 0.4 * grow));
      knife(own[2], own[1], mul3(n, -1), 0.02 * grow, origin, clampJ((after - 500) / 500, 0, 1), 0.9);
      pxGlow('pxSoft', pxFacing(add3(at, mul3(n, 0.3)), 1.4 * grow, 1.4 * grow, 0, -0.3), look.glow, 0.5 * (1 - clampJ((after - 500) / 500, 0, 1)));
    }
    const heart = add3(at, mul3(n, 0.25)), face = (key, w, tint, alpha, rot = 0, of = null) => { const c = Math.cos(rot) * w / 2, s = Math.sin(rot) * w / 2; pxGlow(key, axes(add3(mul3(own[1], c), mul3(own[2], s)), add3(mul3(own[1], -s), mul3(own[2], c)), n, add3(at, mul3(n, 0.05))), tint, alpha, {}, of); };
    if (after < 0 && !dead) {
      let l = lifeOf(ms, 0, 350);
      if (l >= 0) fdPut('kyHex', FLAT, 15.25 / 25 * (0.03 + 0.97 * l), at, { tint: look.dome, alpha: 0.6 * (1 - l) });
      l = lifeOf(ms, 200, 800);
      if (l >= 0) {
        const come = Math.min(1, l * 8);
        fdPut('kyNet', FLAT, Z.dome / 25, at, { tint: look.dome, alpha: come * lerp(1, 0.75, l), gone: clampJ((l - 0.12) * 1.05, 0, 0.97), cells: 60, fill: 0.07 });
        stage.mark({ at, r: Z.dome, tint: look.dome, alpha: come, width: 0.3, trail: 2.2, fill: 0.07, web: 0.3, sphere: 1 });
      }
      face('pxRing', 1 + 0.25 * Math.sin(ms / 1000 * 15.7), look.burst, 1.4 * Math.min(1, ms / 100), 0, null);
      for (let i = 0; i < 15; i++) {   // small balls of energy drawn in to it
        const k = lifeOf(ms, 100 + rnd(seed, i) * 200, lerp(500, 800, rnd(seed, i + 20))); if (k < 0) continue;
        const d = kyDir(seed, i + 40), out = dot3(d, n) < 0 ? mul3(d, -1) : d, w = lerp(0.3, 0.1, k);
        pxGlow('pxSoft', pxFacing(add3(heart, mul3(out, 3.5 * (1 - k * k))), w, w, 0, 0.1), look.burst, 1.5 * Math.min(1, k * 5));
      }
      for (let i = 0; i < 2; i++) kyBolt(heart, 2.2, lifeOf(ms, i * 100, 500), rnd(seed, i + 60) * 6.28, look.bolt);
    }
    if (after >= 0 && !dead) {
      // The wave: the true one's cut with the map (15 m in 360 ms), and the drawn shell.
      if (after < 620) stage.mark({ at, r: Z.wave * Math.min(1, after / Z.waveMs), tint: look.dome, alpha: after < Z.waveMs ? 1 : 1 - (after - Z.waveMs) / 260, width: 0.4, trail: 3.5, sphere: 1, web: 0.35 });
      let l = after / 1300;
      if (l < 0.5) fdPut('kyNet', FLAT, 15.5 / 25 * omKeys([[0, 0.02], [0.04, 0.29], [0.09, 0.51], [0.13, 0.67], [0.17, 0.79], [0.21, 0.88], [0.26, 0.95], [0.3, 1]], l), at, { tint: look.dome, alpha: omKeys([[0, 0.5], [0.17, 0.85], [0.5, 0]], l), gone: clampJ(l * 1.2 - 0.1, 0, 0.9), cells: 80, fill: 0.09 });
      l = after / 750;
      if (l < 0.4) fdPut('kyDome', frameAlong(n), 11 * Math.min(1, l / 0.15) * 0.01, add3(at, mul3(n, -0.5)), { tint: look.dome, hot: look.dome.map(v => lerp(v, 1, 0.4)), alpha: 0.55 * (1 - l / 0.4), clock: 1 + after / 300, spiky: 0.8 });
      if (after < 110) fx.ball(at, 6.25 * (1 - after / 110) * 0.6, look.dome, look.dome.map(v => lerp(v, 1, 0.6)), 0.8);
      l = lifeOf(after, 60, 420);
      if (l >= 0) for (let i = 0; i < 7; i++) { const d = kyDir(seed, i + 80), out = dot3(d, n) < 0.05 ? normJ(add3(d, mul3(n, 0.1 - dot3(d, n)))) : d; kyStrip('kySpike', at, out, 13.5 * Math.min(1, 0.45 + l * 2), 1.1 * (1 - l), look.burst, 1.8 * (1 - l), true); }
      l = lifeOf(after, 0, 300);
      if (l >= 0) face('kyBurst', 7 * (0.4 + 0.6 * l), look.burst, 1.6 * (1 - l), rnd(seed, 9) * 6.28, [4, 2, Math.min(6, 1 + Math.floor(l * 6))]);
      l = lifeOf(after, 0, 500);
      if (l >= 0) pxGlow('pxSoft', pxFacing(heart, 3.5, 3.5, 0, 0.8), look.burst, 1.3 * (1 - l));
      for (let i = 0; i < 2; i++) kyBolt(heart, 5, lifeOf(after, i * 90, 600), rnd(seed, i + 65) * 6.28, look.bolt, 1);
    }
    if (dead) {   // shot (untested: nobody shot one in the match): it breaks, no pulse
      const e = t - g.shot;
      fx.ball(at, 1.4 * Math.min(1, e / 200), look.dome, look.dome.map(v => lerp(v, 1, 0.5)), Math.max(0, 1 - e / 500));
      for (let i = 0; i < 2; i++) kyBolt(heart, 2.2, lifeOf(e, i * 100, 500), rnd(seed, i + 65) * 6.28, look.bolt);
      kyShards(at, e, seed, 10, look.burst, 0.1);
    }
    drawSuppressed(g.suppressed, t, Z.lasts);
  }

  // NULL/cmd.
  function drawNullcmd3d(g) {
    const t = now.t, look = KY_SIDE[g.side], seed = seedOf(`kayo:${g.effect}`), C = KAYO.cmd;
    if (t < g.cast) return;
    for (const p of g.pulses) {
      const e = t - p.t; if (e < 0 || e > C.ms) continue;
      const r = C.r * e / C.ms, a = omKeys([[0, 0.4], [80, 1], [595, 1], [700, 0]], e), base = [p.at[0], p.at[1], p.at[2] - FEET_BELOW];   // from the floor under him: the replay's spot is his middle
      stage.mark({ at: base, r, tint: look.pulse, alpha: a, width: 0.5, trail: 4.5 });
      if (r > 0.3) fdPut('kyWall', FLAT, [r, r, C.high], base, { tint: look.pulse, alpha: a });
    }
    drawSuppressed(g.suppressed, t, C.lasts);
    const d = g.down;
    if (!d) return;
    const feet = [d.at[0], d.at[1], d.at[2] - FEET_BELOW], e = t - d.t;
    if (e >= 0 && e < 700) {   // the burst as he goes down
      const chest = add3(feet, [0, 0, 1]);
      pxGlow('pxSoft', pxFacing(chest, 0.4 * lerp(0.5, 7, Math.min(1, e / 500)), 0.4 * lerp(0.5, 7, Math.min(1, e / 500)), 0, 0.6), KY_VIOLET, Math.max(0, 1 - e / 500));
      for (let i = 0; i < 20; i++) { const k = lifeOf(e, (i % 5) * 60, 260); if (k >= 0) kyStrip('kyShaft', chest, kyDir(seed, i + 200), 1.8, 0.5, [3, 0.5, 9], 1.2 * (1 - k)); }
    }
    if (t >= d.t && t < d.end) {
      const grow = Math.sqrt(fx.grown(0.45, 7, feet, 6)), up = add3(feet, [0, 0, 1.75 * grow]), s = 0.8 * grow * omKeys([[0, 0], [90, 1.3], [150, 1]], e);
      pxGlow('pxSoft', pxFacing(up, s * 1.5, s * 1.5, 0, 0.3), [1.2, 0.3, 9], 0.8);
      pxGlow('kyCore', pxFacing(up, s, s, 0, 0.4), [4, 1.6, 20], 2.4, {}, [7, 8, Math.floor(e / 45) % 56]);
      kyStrip('kyShaft', add3(up, [0, 0, -0.35 * s]), [0, 0, -1], 0.7 * grow, 0.6 * grow, [3, 0.4, 8], 0.7);
      kyBolt(add3(feet, [0, 0, 0.5 * grow]), 1.1 * grow, lifeOf(e, Math.floor(e / 160) * 160, 300), rnd(seed, Math.floor(e / 160)) * 6.28, [3, 2, 20], 0.7 * grow);
      // The hold that raises him: a ring round him, filling over its 1.5 s.
      const rows = (d.hold || []).filter(h => h[0] <= t), held = rows[rows.length - 1];
      if (held && t - held[0] < 200) {
        const u = fx.place(fx.take('kyIcon'), pxFlat(feet, 2.4 * grow, 0, 0.08)).userData;
        Object.assign(u, { alpha: 1, left: clampJ(held[1] / 1.5, 0, 1), icon: 0, clock: 0 }); u.tint.set(0.15, 0.95, 0.6);
      }
    }
  }
  /** Down, he kneels: a dark body half as high; lit, the facets over his own. */
  function drawKayoBody(feet, radius, height, ky) {
    if (ky.down !== undefined) {
      const low = lerp(1, 0.55, Math.min(ky.into, ky.down));
      fdPut('kyDown', FLAT, [radius * 1.05, radius * 1.05, height * low], feet, { clock: ky.clock, up: 1 - ky.down });
    } else if (ky.level > 0) fdPut('kyBody', FLAT, [radius * 1.04, radius * 1.04, height * 1.02], feet, { level: ky.level, clock: ky.clock });
    // Raised: sparks climbing him as he goes on, green for his own team, red for the other.
    if (ky.raised >= 0) for (let i = 0; i < 14; i++) {
      const l = lifeOf(ky.raised, i * 60, lerp(250, 500, rnd(77, i + 240))); if (l < 0) continue;
      const a = rnd(77, i + 260) * 6.28, out = radius * 1.35;
      kyStrip('pxSoft', add3(feet, [Math.cos(a) * out, Math.sin(a) * out, 0.2 + rnd(77, i + 280) * 0.5 + 0.7 * l]), [0, 0, 1], 0.7 * l + 0.1, 0.07, ky.side === KY_SIDE.enemy ? [12, 0.4, 0.3] : [0.5, 10, 3], 1.8 * (1 - l));
    }
  }

  // ── His body in his ultimate ───────────────────────────────────────────────
  /** What NULL/cmd does to his body at `t` (the page's kayoPawn): lit blue (in over 0.5 s, out over the last second), down, or just raised. */
  function bodyOf(g, t) {
    const d = g.down, clock = (t - g.cast) / 1000;
    if (d && t >= d.t && t < d.end + 250) return { down: 1 - clampJ((t - d.end) / 250, 0, 1), into: clampJ((t - d.t) / 300, 0, 1), clock };
    if (d && d.raised !== null && t >= d.end && t < d.end + 1300) return { level: 0, clock, raised: t - d.raised - 200, side: KY_SIDE[g.side] };
    const end = Math.min(g.ended, d?.t ?? Infinity);
    return t < end ? { level: Math.min(1, (t - g.cast) / 500, (end - t) / 1000 + 0.15), clock } : null;
  }
  /** It, on the cylinder the page draws as his pawn: 1.8 m tall, growing with the zoom, flat when seen from straight above. */
  function drawBody(g) {
    const ky = bodyOf(g, now.t);
    if (!ky) return;
    // Killed for good he leaves no path: his body is where he went down, or nowhere.
    const at = g.down && now.t >= g.down.t && now.t < g.down.end ? g.down.at : g.path.length ? pathAt(g.path, now.t) : null;
    if (!at) return;
    const feet = [at[0], at[1], at[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    drawKayoBody(feet, 0.45 * grow, 1.8 * Math.sqrt(grow) * (1 - 0.92 * (1 - stage.tilt())), ky);
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const geo = name => models[name].geometry;
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  /** A solid piece: its black twin in the pre-pass, so the AO and the blur see it. */
  const solid = (key, geometry, material, data) => fx.pool(key, () => {
    const m = new THREE.Mesh(geometry, material);
    m.userData.twin = new THREE.Mesh(geometry, fx.preBlack);
    Object.assign(m.userData, data());
    return m;
  });
  stage.marksPass(tex.kyTri);
  // Phoenix's soft light, ring and blind mark, his own when Phoenix is not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  if (!fx.hasPool('pxRing')) pool('pxRing', fx.square, phoenixRingMaterial(tex.pxStrip), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  if (!fx.hasPool('pxFlare')) pool('pxFlare', fx.square, phoenixFlareMaterial(tex.pxGodC, tex.pxGodR, tex.pxGodF), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  // His lights, the ferrofluid ball, the domes and shells, the grenade and the knife with its outline, the ribbon, his body's facets and
  // veins, the pulse's wall, the icon on who is suppressed.
  for (const [key, map, channel] of [['kyBolt', tex.kyBolts, 'a'], ['kyShaft', tex.kyShafts, 'r'], ['kySpike', tex.kySpikes, 'r'], ['kyFlare', tex.kyFlares, 'r'], ['kyBurst', tex.kyBursts, 'r'], ['kySplat', tex.kySplats, 'r'], ['kyCore', tex.kyCores, 'a']])
    pool(key, fx.square, phoenixLightMaterial(map, channel), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  solid('kyBall', geo('kayo-ball'), kayoBallMaterial(), () => ({ clock: 0, dark: v3(), hot: v3() }));
  pool('kyDome', geo('kayo-dome'), kayoDomeMaterial(), () => ({ tint: v3(), hot: v3(), alpha: 1, clock: 0, spiky: 1 }));
  pool('kyNet', geo('kayo-sphere'), kayoNetMaterial(tex.kyPixels), () => ({ tint: v3(), alpha: 1, gone: 0, cells: 60, fill: 0.1 }));
  pool('kyHex', geo('kayo-sphere'), kayoHexMaterial(tex.kyHexes), () => ({ tint: v3(), alpha: 1 }));
  const tool = () => ({ lamp: v3(), side: v3(), gone: 0 });
  solid('kyGren', geo('kayo-flash'), kayoToolMaterial(tex.kyGrenDF, tex.kyGrenMRAE, tex.kyGrenLights, tex.kyPixels), tool);
  solid('kyKnife', geo('kayo-knife'), kayoToolMaterial(tex.kyKnifeDF, tex.kyKnifeMRAE, tex.kyKnifeLights, tex.kyPixels), tool);
  pool('kyLine', geo('kayo-knife'), kayoOutlineMaterial(tex.kyPixels), () => ({ tint: v3(), out: 0.6, gone: 0 }));
  // The ribbon, bent in place: each its own geometry.
  const ribbonLook = kayoRibbonMaterial(tex.kyBlocks);
  fx.pool('kyRibbon', () => {
    const m = new THREE.Mesh(ribbonGeometry(24), ribbonLook);
    Object.assign(m.userData, { core: v3(), tint: v3(), alpha: 1, clock: 0, length: 1, blocks: 0 });
    return m;
  });
  pool('kyBody', fx.cylinder, kayoBodyMaterial(tex.kyFacets), () => ({ level: 1, clock: 0 }));
  solid('kyDown', fx.cylinder, kayoDownMaterial(tex.kyVeins), () => ({ clock: 0, up: 0 }));
  pool('kyWall', fx.keep(openCylinder(160)), kayoWallMaterial(), () => ({ tint: v3(), alpha: 1 }));
  pool('kyIcon', fx.square, kayoIconMaterial(), () => ({ alpha: 1, left: 1, icon: 1, clock: 0, tint: v3() }));

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'fragment') drawFragment3d(shape);
      else if (shape.kind === 'flashdrive') drawFlashdrive3d(shape);
      else if (shape.kind === 'zeropoint') drawZeropoint3d(shape);
      else if (shape.kind === 'nullcmd') { drawNullcmd3d(shape); drawBody(shape); }
    },
  };
}
