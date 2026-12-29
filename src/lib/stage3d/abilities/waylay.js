// Waylay in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Saturate, Lightspeed, Refract and Convergent Paths
// (C:\Claude-tools\map-3d\index.html), drawn from the shapes waylayShapes.ts makes out of the replay file. The game's own models and
// textures come from the abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects
// kit (by C:\Claude-tools\map-3d\checks\gen_waylay_app.py), then the app's glue. A change to the page's Waylay goes here too.
// From the game files (13.11). Saturate: stops in the air a second after the throw, falls, bursts 0.6 s after it lands, slows within 6 m for three
// seconds. Lightspeed: two dashes of 0.4 s, 0.49 s apart. Refract: a marker good from 1 to 9.2 s, she flies back to it as a ball of light.
// Convergent Paths: a strip of 36 m by 13.5 whose bands open at 1.1, 1.3 and 1.4 s and slow for six; she runs faster for seven.
// The app's players are the stage's own figures: hers stays up inside the ball of light.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, positionWorld,
  abs, fract, positionLocal, userData, uv as meshUV, normalWorld, cameraPosition, pow, atan, step,
} from 'three/tsl';
import { DEG, clampJ, lerp, add3, sub3, mul3, crossJ, normJ, axes, unrealAxes, easeOut3, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Waylay needs, and the textures by role (some are other agents'). */
export const WAYLAY_MODELS = [...['ball', 'broken', 'dash1', 'dash2', 'dash3', 'leave', 'emerge'].map(n => `waylay-${n}`)];
export const WAYLAY_ROLES = [
  'waFacets', 'waTable', 'waCells', 'waPack', 'waTrail', 'waGemShape', 'waHoop', 'waPieces9', 'waJumps', 'waOpens', 'waForms', 'waSplinters',
  'waLong', 'waClaws', 'waArrows', 'waImpacts', 'waFlares', 'waHits', 'waRound', 'omGlowTex',
];
export const WAYLAY_KINDS = ['saturate', 'lightspeed', 'refract', 'convergentpaths'];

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

/** Waylay's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape. */
export function createWaylay(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));

  // ── From the page: the kit she draws with, her materials and her draws ─────────────────────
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
  /** Where a thing on a way of rows [t, x, y, z, yaw] is: its place, its turn, how steep and how fast it goes, and how far it has come (m). */
  function skPose(g, t) {
    const rows = g.path;
    if (!g.gone_) { g.gone_ = [0]; for (let i = 1; i < rows.length; i++) g.gone_.push(g.gone_[i - 1] + Math.hypot(rows[i][1] - rows[i - 1][1], rows[i][2] - rows[i - 1][2])); }
    let lo = 0, hi = rows.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (rows[m][0] <= t) lo = m; else hi = m - 1; }
    const a = rows[lo], b = rows[Math.min(lo + 1, rows.length - 1)], f = b[0] > a[0] ? clampJ((t - a[0]) / (b[0] - a[0]), 0, 1) : 0, turn = ((b[4] - a[4]) % 360 + 540) % 360 - 180;
    const was = pathAt(rows, t - 90), next = pathAt(rows, t + 90), flat = Math.hypot(next[0] - was[0], next[1] - was[1]);
    return { at: [1, 2, 3].map(k => lerp(a[k], b[k], f)), yaw: a[4] + turn * f, pitch: flat > 0.15 ? Math.atan2(next[2] - was[2], flat) / DEG : 0, speed: flat / 0.18, far: lerp(g.gone_[lo], g.gone_[Math.min(lo + 1, rows.length - 1)], f) };
  }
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

  const WAYLAY = {
    burst: { r: 6, fuse: 602, slow: 3000 },
    dash: { force: 400, ghosts: [70, 150, 230], stay: 420 },
    mark: { arm: 1000, last: 5500, total: 9200 },
    beam: { long: 36, half: 6.75, bands: [1125, 1257, 1391], slow: 6000, tall: 12.5 },
  };
  const WA_SIDE = {
    ally: { foe: 0, lime: [0.66, 1, 0.3], cyan: [0.24, 0.86, 1], violet: [0.52, 0.2, 1], limeLight: [4.4, 8, 1.3], cyanLight: [1, 5, 7], violetLight: [3.2, 0.7, 8], edge: [0.62, 1, 0.34] },
    enemy: { foe: 1, lime: [1, 0.3, 0.34], cyan: [1, 0.12, 0.24], violet: [0.78, 0.04, 0.36], limeLight: [9, 1.6, 1.7], cyanLight: [9, 0.7, 1.3], violetLight: [6, 0.3, 2], edge: [1, 0.2, 0.26] },
  };
  /** The same for both teams: her violet dark, white, the slow's own mark. */
  const WA_OWN = { ink: [0.05, 0.03, 0.13], white: [1, 1, 0.94], slow: [0.72, 1, 0.52], slowDeep: [0.36, 0.14, 0.8], hot: [9, 11, 6] };

  // The materials.
  /** Her light: facets coloured through a rainbow table that runs over them, an enemy's pulled to red. */
  const waRainbow = (table, k, foe) => { const c = texture(table, vec2(fract(k), 0.5)).rgb; return mix(c, mix(vec3(1, 0.05, 0.2), vec3(1, 0.42, 0.4), dot(c, vec3(0.3, 0.6, 0.1))), foe.mul(0.8)); };
  /** A body (or ball) of facets: `tint` where they are lit, `deep` where not, a bright skin at its sides, broken away by `gone`. */
  function waylayFacetMaterial(facets, table, size, rainbow) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float'), gone = userData('gone', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float'), body = userData('body', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.div(size), k = texture(facets, vec2(p.x.add(p.y), p.z.add(clock.mul(0.12)))).r, side = pow(facingK().oneMinus(), 1.7);
      Discard(k.lessThan(gone.mul(1.1).sub(0.05)));
      const own = rainbow ? waRainbow(table, k.mul(0.55).add(p.z.mul(0.35)).sub(clock.mul(0.5)), foe) : mix(deep, tint, smoothstep(0.15, 0.7, k));
      return vec4(fx.untoneHeld(mix(own, vec3(1, 1, 0.94), smoothstep(0.75, 1, k).mul(0.45).add(side.mul(0.4)))), clamp(side.add(k.mul(body)).add(body.mul(0.45)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Saturate's ground, 6 m: a firm rim (ours), facets under it, more of them as it nears; `hot` as it bursts. */
  function waylayDiscMaterial(facets, cells, table) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const edge = userData('edge', 'vec3'), alpha = userData('alpha', 'float'), grow = userData('grow', 'float'), full = userData('full', 'float'), hot = userData('hot', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float'), at = attribute('aFlat', 'vec2');
    m.colorNode = Fn(() => {
      const far = at.length(), r = far.div(grow.mul(WAYLAY.burst.r)); Discard(r.greaterThan(1));
      const k = texture(facets, at.div(5.5).add(vec2(clock.mul(0.05), 0))).r, crack = texture(cells, at.div(6.5)).r.oneMinus(), left = float(1).sub(r).mul(WAYLAY.burst.r);
      const line = smoothstep(0.2, 0.13, left), soft = pow(r, 3).mul(0.5), lit = smoothstep(full.oneMinus(), full.oneMinus().add(0.25), r);
      const c = mix(mix(vec3(0.05, 0.03, 0.13), waRainbow(table, k.mul(0.5).add(r.mul(0.4)).sub(clock.mul(0.3)), foe), clamp(soft.add(k.mul(lit).mul(0.7)).add(hot), 0, 1)), vec3(1, 1, 0.94), hot.mul(0.5));
      const a = max(max(line, crack.mul(lit).mul(0.8)), max(k.mul(lit).mul(0.62), soft.add(0.24)));
      return vec4(fx.untoneHeld(mix(mix(c, waRainbow(table, k.add(clock.mul(0.4)), foe), crack.mul(lit)), mix(edge, vec3(1), hot.mul(0.6)), line)), a.mul(alpha));
    })();
    return m;
  }
  /** The strip: dark facets, her line down its middle, then band after band opening, then it burns off (`clock`: s since it was sent). */
  function waylayStripMaterial(facets, pack, table) {
    const m = fx.overlay();
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const edge = userData('edge', 'vec3'), line = userData('line', 'vec3'), burn = userData('burn', 'vec3'), clock = userData('clock', 'float'), open = userData('open', 'float'), foe = userData('foe', 'float'), at = attribute('aFlat', 'vec2');
    const B = WAYLAY.beam;
    m.colorNode = Fn(() => {
      const x = at.x, y = abs(at.y), t = clock, k = texture(facets, vec2(x.div(8.5).sub(t.mul(0.12)), at.y.div(8.5))).r, thin = texture(pack, vec2(x.div(13.5).sub(t.mul(0.2)), at.y.div(13.5).add(0.5))).g;
      const ends = min(x.add(0.02), float(B.long).sub(x)), in_ = min(ends, float(B.half).sub(y)); Discard(in_.lessThan(0));
      const run = clamp(t.div(0.33), 0, 1).mul(0.88).add(clamp(t.sub(0.33).div(0.5), 0, 1).mul(0.12)).mul(B.long), shown = step(x, run), dark = smoothstep(0, 0.28, t).mul(smoothstep(run.add(6), run.sub(2), x));
      const since = t.sub(1.12), lit = smoothstep(open.add(0.02), open.sub(0.25), y).mul(step(0, since)), front = smoothstep(0.55, 0, abs(y.sub(open))).mul(step(0, since)).mul(step(open, B.half - 0.02).mul(0.6).add(0.4));
      const flash = max(since.sub(y.div(B.half).mul(0.27)), 0).mul(-2.6).exp().mul(lit), off = clamp(t.sub(1.5).div(1.35), 0, 1), left = smoothstep(off.mul(1.15).sub(0.12), off.mul(1.15), k.mul(0.85).add(0.1));
      const wide = mix(0.13, 0.3, smoothstep(0.75, 1.1, t)), mid = smoothstep(wide, wide.mul(0.6), y).mul(shown).mul(smoothstep(1.5, 1.2, t)), halo = smoothstep(wide.mul(7), 0, y).mul(shown).mul(smoothstep(1.4, 1.1, t)).mul(0.5);
      const rim = smoothstep(0.17, 0.11, in_), low = mix(vec3(0.045, 0.03, 0.11), mix(vec3(0.3, 0.12, 0.55), vec3(0.5, 0.02, 0.14), foe), k.mul(0.65)), c = low.toVar();
      c.assign(mix(c, mix(edge, burn, 0.4), thin.mul(0.75)));
      const own = mix(burn, waRainbow(table, k.mul(0.6).sub(t.mul(0.35)).add(x.mul(0.02)), foe), 0.45);
      c.assign(mix(c, mix(own, vec3(1, 1, 0.94), flash.mul(0.65)), lit.mul(k.mul(0.75).add(0.25))));
      c.assign(mix(c, line, max(mid, halo.mul(0.8)))); c.assign(mix(c, mix(edge, vec3(1), 0.35), max(front, rim)));
      const a = max(max(dark.mul(k.mul(0.25).add(0.6)), max(thin.mul(dark), lit.mul(k.mul(0.4).add(0.5)))).mul(left), max(max(mid, halo), max(front, rim.mul(smoothstep(0, 0.2, t)).mul(0.95).mul(shown)).mul(off.oneMinus())));
      return vec4(fx.untoneHeld(c), a.mul(smoothstep(2.95, 2.6, t)));
    })();
    return m;
  }
  /** A wall of light over the strip, `long` metres of it: bright at its foot, torn, gone at its top. */
  function waylayWallMaterial(facets) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), top = userData('top', 'vec3'), alpha = userData('alpha', 'float'), slide = userData('slide', 'float');
    m.colorNode = Fn(() => {
      const y = positionLocal.y.mul(0.5).add(0.5), k = texture(facets, vec2(positionLocal.x.mul(0.5).add(slide), y.mul(0.5))).r, torn = smoothstep(y, y.add(0.3), k.mul(0.9).add(0.25)), foot = smoothstep(0.12, 0, y);
      return vec4(fx.untoneHeld(mix(mix(tint, top, y), vec3(1, 1, 0.94), foot.mul(0.7))), max(foot, torn.mul(y.oneMinus()).mul(0.8)).mul(alpha));
    })();
    return m;
  }
  /** Her ribbon (TER_C_Trail01: a comet, shards in it): one colour at its head, another at its tail, a dark violet round it to read on sunlit stone. */
  function waylayRibbonMaterial(trail, facets, table) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float'), rainbow = userData('rainbow', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), shard = texture(trail, vec2(st.x.mul(0.9).add(0.05), st.y)).g, k = texture(facets, vec2(st.x.mul(1.4).sub(clock), st.y.mul(0.5))).r, left = st.x.oneMinus();
      const own = mix(mix(tint, tail, smoothstep(0.05, 0.75, st.x)), waRainbow(table, st.x.mul(0.9).add(k.mul(0.35)).sub(clock.mul(0.4)), foe), rainbow), core = smoothstep(0.42, 0.1, d.add(st.x.mul(0.3)));
      const inside = smoothstep(0.78, 0.6, d.add(k.oneMinus().mul(st.x).mul(0.55))), c = mix(mix(vec3(0.07, 0.03, 0.2), own, inside), vec3(1, 1, 0.94), max(core.mul(left), shard.mul(0.6)));
      return vec4(fx.untoneHeld(c), max(smoothstep(1, 0.8, d.add(k.oneMinus().mul(st.x).mul(0.5))).mul(0.62), inside).mul(smoothstep(1, 0.55, st.x)).mul(smoothstep(0, 0.05, st.x)).mul(alpha));
    })();
    return m;
  }
  /** Refract's mark on the floor: facets in a round of light, a diamond in the middle, and round it what is left of its eight seconds (ours). */
  function waylayMarkMaterial(facets, diamond, table) {
    const m = fx.overlay();
    const edge = userData('edge', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), left = userData('left', 'float'), armed = userData('armed', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length(), k = texture(facets, p.mul(0.42).add(vec2(clock.mul(-0.08), clock.mul(-0.05)))).r, gem = texture(diamond, p.mul(0.72).add(0.5).clamp(0, 1)).r;
      const turn = fract(atan(p.x, p.y).div(6.2832).add(1)), ring = smoothstep(0.03, 0.055, r.sub(0.8)).mul(smoothstep(0.985, 0.955, r)), on = step(turn, left), inside = smoothstep(0.8, 0.72, r);
      const c = mix(vec3(0.05, 0.03, 0.13), waRainbow(table, k.mul(0.7).add(r.mul(0.3)).sub(clock.mul(0.25)), foe), k.mul(0.75).add(gem.mul(0.4)).mul(armed.mul(0.65).add(0.35)));
      const a = max(inside.mul(k.mul(0.45).add(0.5)), ring.mul(mix(0.45, 1, on)));
      Discard(a.lessThan(0.01));
      return vec4(fx.untoneHeld(mix(mix(c, vec3(1, 1, 0.94), gem.mul(armed).mul(0.6)), mix(vec3(0.05, 0.03, 0.13), edge, on), ring)), a.mul(alpha));
    })();
    return m;
  }
  /** The light standing on the mark: facets rising through the table, thin at its top and sides. */
  function waylaySmokeMaterial(facets, table) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const x = positionLocal.x, y = positionLocal.y.mul(0.5).add(0.5), k = texture(facets, vec2(x.mul(0.35), y.mul(0.6).sub(clock.mul(0.2)))).r, shape = smoothstep(1, 0.25, abs(x).add(y.mul(0.45))).mul(smoothstep(1, 0.35, y));
      return vec4(fx.untoneHeld(mix(waRainbow(table, k.mul(0.6).add(y.mul(0.5)).sub(clock.mul(0.3)), foe), vec3(1, 1, 0.94), smoothstep(0.7, 1, k).mul(0.6))), shape.mul(smoothstep(0.1, 0.65, k).mul(0.75).add(0.15)).mul(alpha));
    })();
    return m;
  }
  /** Who is slowed: a cracked ring before the body; round it what is left, in the slow's three steps (a tenth, 0.4, 0.7 of the speed). */
  function waylaySlowMaterial(ring, cells) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float'), left = userData('left', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length(), turn = fract(atan(p.x, p.y).div(6.2832).add(1)), crack = texture(cells, p.mul(0.45).add(vec2(clock.mul(0.03), 0))).r, soft = texture(ring, p.mul(0.62).add(0.5).clamp(0, 1)).r;
      const band = smoothstep(0.42, 0.5, r).mul(smoothstep(0.78, 0.72, r)), piece = band.mul(crack.mul(0.95).add(0.05)), gauge = smoothstep(0.83, 0.86, r).mul(smoothstep(0.98, 0.95, r)), on = step(turn, left), notch = max(smoothstep(0.008, 0.004, abs(turn.sub(0.4))), smoothstep(0.008, 0.004, abs(turn.sub(0.15))));
      const a = max(max(piece, soft.mul(0.28).mul(smoothstep(0.95, 0.8, r))), max(gauge.mul(mix(0.45, 1, on)), band.mul(0.55)));
      Discard(a.lessThan(0.01));
      return vec4(fx.untoneHeld(mix(mix(deep.mul(0.35), mix(deep, tint, crack), piece), mix(vec3(0.05, 0.03, 0.13), mix(tint, vec3(1), notch), on), gauge)), a.mul(alpha));
    })();
    return m;
  }

  // The helpers.
  const waCard = (key, placed, tint, alpha, cols = 1, rows = 1, f = 0) => pxGlow(key, placed, tint, alpha, {}, [cols, rows, clampJ(Math.floor(f), 0, cols * rows - 1)]);
  const waGlow = (at, w, tint, a, lift = 0.3) => { if (a > 0.01) pxGlow('pxSoft', pxFacing(at, w, w, 0, lift), tint, a); };
  /** Over a life: her first colour, her second, violet. */
  const waFade = (a, b, c, l) => l < 0.45 ? mixv(a, b, clampJ(l / 0.45, 0, 1)) : mixv(b, c, clampJ((l - 0.45) / 0.55, 0, 1));
  /** Shards of light thrown out of `at` (`dir`: that way), turning, each its own of the nine. */
  function waShards(at, ms, seed, n, look, { speed = 4, life = 520, size = [0.16, 0.42], dir = null, wide = 0.6, up = 0, lift = 0.2 } = {}) {
    for (let i = 0; i < n; i++) {
      const own = life * lerp(0.6, 1.3, rnd(seed, i + 3)), l = lifeOf(ms, 0, own); if (l < 0) continue;
      const s = l * own / 1000, d = kyDir(seed, i + 23, dir ? -1 : -0.2), v = dir ? add3(dir, mul3(d, wide)) : d, far = 0.2 + speed * lerp(0.4, 1, rnd(seed, i + 43)) * (1 - Math.exp(-3 * s)) / 3 * 2, p = add3(at, add3(mul3(v, far), [0, 0, up * s])), w = lerp(size[0], size[1], rnd(seed, i + 63)) * fx.grown(0.3, 8, p, 3) * (1 - l * l);
      waCard('waShard', pxFacing(p, w, w, rnd(seed, i + 83) * 6.28 + s * 5, lift), waFade(look.lime, look.cyan, look.violet, l), 0.95, 3, 3, 2 + Math.floor(rnd(seed, i + 103) * 6));
    }
  }
  /** The chevrons that jump round her light (TER_Energy04, 3 by 3, once through). */
  const waSpark = (at, w, l, rot, tint, lift = 0.25) => { if (l >= 0 && l < 1) waCard('waChevron', pxFacing(at, w, w, rot, lift), tint, 0.95, 3, 3, l * 9); };
  /** The diamond that opens (TER_Burst03) and the prism that comes together (12 frames). */
  const waGem = (at, w, h, l, tint, a = 1, lift = 0.3) => { if (l >= 0 && l < 1) waCard('waGem', pxFacing(at, w, h, 0, lift), tint, a, 3, 3, l * 9); };
  const waPrism = (at, w, l, tint, a, lift = 0.35) => { if (a > 0.01) waCard('waPrism', pxFacing(at, w, w, 0, lift), tint, a, 4, 3, clampJ(l, 0, 0.999) * 12); };
  /** Whoever her light slows. */
  function drawSlowedByLight(list, t, lasts) {
    for (const s of list || []) {
      if (t < s.from || t >= s.to || !s.path?.length) continue;
      const { feet, k, out } = pxPawn(pathAt(s.path, t)), ms = t - s.from, at = add3(feet, [0, 0, 0.95 * k]), a = clampJ(ms / 120, 0, 1) * clampJ((s.to - t) / 250, 0, 1), w = 1.75 * k * (1 + 0.5 * Math.max(0, 1 - ms / 220));
      kjPut('waSlow', pxFacing(at, w, w, 0, out + 0.12), { tint: WA_OWN.slow, deep: WA_OWN.slowDeep, alpha: a, left: clampJ(1 - ms / lasts, 0, 1), clock: ms / 1000 });
    }
  }
  /** Her ribbon along a way, from `tip` back to `from` (`tall`: up from the way's points). */
  function waRibbon(way, tip, from, half, look, values, tall = 0) {
    if (tip < from + 12) return;
    const points = [], halves = [];
    for (let i = 0; i <= 24; i++) { const q = add3(pathAt(way, lerp(tip, from, i / 24)), [0, 0, tall]); points.push(q); halves.push(half * fx.grown(half, 6, q, 4) * lerp(1, 0.55, i / 24)); }
    fx.ribbon('waRibbon', points, halves, { tint: look.lime, tail: look.violet, alpha: 1, clock: 0, foe: look.foe, rainbow: 0, ...values });
  }
  /** A body of light left standing: `at` its middle, facing `yaw`, leaning forward by `lean` degrees. */
  function waBody(key, at, yaw, k, lean, values) {
    const f = unrealAxes([0, yaw - 90, 0]), c = Math.cos(lean * DEG), s = Math.sin(lean * DEG), fwd = add3(mul3(f[1], c), mul3(f[2], -s)), up = add3(mul3(f[2], c), mul3(f[1], s));
    fdPut(key, [f[0], fwd, up], 0.01 * k, at, values);
  }

  // Saturate.
  function drawSaturate3d(g) {
    const t = now.t, look = WA_SIDE[g.side], seed = seedOf(`waylay:${g.effect}`), R = WAYLAY.burst.r, ms = t - g.launch, on = t - g.land, blow = t - g.burst, c = t / 1000;
    drawSlowedByLight(g.slowed, t, WAYLAY.burst.slow);
    if (t < (g.ready ?? g.launch) || t > g.end) return;
    if (ms < 0) { const f = bxFist(g, t, 1), l = clampJ((t - g.ready) / 600, 0, 1); if (f) { const p = add3(f.p, [0, 0, 0.3 * f.k]), lift = f.out + 0.5 * f.k; waGlow(p, 1.1 * f.k, look.cyanLight, 0.35, lift); waPrism(p, 0.95 * f.k, l * 0.95, mixv(look.lime, WA_OWN.white, 0.4), 1, lift + 0.05); waSpark(p, 0.9 * f.k, (ms % 420 + 420) % 420 / 420, Math.floor(ms / 420) * 1.7, look.cyan, lift + 0.1); } return; }
    // The cluster in flight: a comet of shards; where it stops it falls straight down.
    if (on < 260) {
      waRibbon(g.track, Math.min(t, g.land), Math.max(g.launch, t - 520), 0.26, look, { alpha: clampJ(1 - on / 260, 0, 1), clock: c, rainbow: 0.35 });
      if (on < 0) {
        const p = pathAt(g.track, t), k = fx.grown(0.35, 15, p, 4), fall = g.drop != null && t > g.drop;
        fdBacking(p, 0.42 * k, WA_OWN.ink, 0.5); waGlow(p, 1.3 * k, look.cyanLight, 0.7); waCard('waDiamond', pxFacing(p, 0.42 * k, (fall ? 1.1 : 0.72) * k, fall ? 0 : ms / 90, 0.2), mixv(look.lime, WA_OWN.white, 0.45), 1);
        for (let i = 0; i < 3; i++) waSpark(add3(p, mul3(kyDir(seed, i + Math.floor(ms / 160)), 0.2 * k)), 0.8 * k, (ms + i * 53) % 160 / 160, i * 2.1, i % 2 ? look.cyan : look.violet);
      }
      if (g.drop != null) { const l = lifeOf(t, g.drop, 380), p = pathAt(g.track, g.drop); if (l >= 0) { waGem(p, 1.5, 2.1, l, mixv(look.lime, WA_OWN.white, 0.3)); waGlow(p, 2.6 * (1 - l), look.cyanLight, 0.8 * (1 - l)); kyStrip('waSpindle', p, [0, 0, -1], 3.2 * l, 0.5, look.cyan, 1 - l); } }
    }
    if (on < 0) return;
    const warn = clampJ(on / (g.burst - g.land), 0, 1), after = clampJ(blow / 900, 0, 1), grow = lerp(0.5, 1, easeOut3(clampJ(on / 110, 0, 1))), geo = bxFloor(g, 'discGeo', [1, 0], -R - 0.4, R + 0.4, R + 0.4, 0.4, 3.2);
    if (geo.index.count && after < 1) pxShape('waDisc', geo, { edge: new THREE.Vector3(...look.edge), alpha: 1 - after ** 1.5, grow, full: warn, hot: blow < 0 ? 0 : Math.exp(-blow / 160), clock: c, foe: look.foe }, add3(g.at, [0, 0, 0.05]));
    const mid = add3(g.at, [0, 0, 1.1]);
    if (blow < 0) {
      // It draws itself together: a bubble, shards coming in, the prism in the middle.
      const shake = 1 + 0.012 * Math.sin(on / 13) * (0.4 + warn);
      fdPut('waShell', FLAT, R / 50 * grow * shake, g.at, { tint: look.cyan, deep: look.violet, alpha: 0.42 * clampJ(on / 80, 0, 1), gone: 0, clock: c * 2, foe: look.foe, body: 0.12 });
      const k = fx.grown(1.5, 34, mid, 2.2); fdBacking(mid, 0.85 * k, WA_OWN.ink, 0.6 * warn); waGlow(mid, 2.8 * k * lerp(0.4, 1, warn), look.limeLight, 0.55 * warn); waPrism(mid, 1.9 * k, Math.min(0.999, on / 320), mixv(look.lime, WA_OWN.white, 0.45), 1);
      for (let i = 0; i < 12; i++) { const l = (on / 420 + rnd(seed, i)) % 1, d = kyDir(seed, i + 9, -0.1), p = add3(mid, mul3(d, lerp(4.6, 0.3, l * l))), w = lerp(0.5, 0.2, l) * fx.grown(0.3, 8, p, 3); waCard('waShard', pxFacing(p, w, w, i + l * 4, 0.3), waFade(look.violet, look.cyan, look.lime, l), Math.sin(l * 3.14), 3, 3, 2 + i % 6); }
      for (let i = 0; i < 3; i++) waSpark(mid, 2.3 * k, (on + i * 70) % 210 / 210, i * 2.1 + Math.floor((on + i * 70) / 210), i % 2 ? look.cyan : look.violet);
      return;
    }
    // It bursts: shells flung to its edge and breaking, a star of splinters, strips of light.
    let l = lifeOf(blow, 0, 560); if (l >= 0) {
      const s = omKeys([[0, 0.7], [0.2, 0.945], [1, 1.03]], l), tint = mixv(look.lime, look.violet, clampJ(l * 1.3, 0, 1));
      fdPut('waShell', turnAbout(FLAT, 0.4), R / 50 * s, g.at, { tint, deep: mixv(look.cyan, look.violet, l), alpha: 0.95 * (1 - l ** 2), gone: 0.05 + 0.9 * l, clock: c, foe: look.foe, body: 0.3 });
      fdPut('waBroken', turnAbout(FLAT, 1.1 + l), R / 69.6 * lerp(0.5, 1.08, easeOut3(l)), g.at, { tint, deep: look.violet, alpha: 0.55 * (1 - l), gone: l * 0.7, clock: c, foe: look.foe, body: 0.5 });
    }
    l = lifeOf(blow, 0, 700); if (l >= 0) { const w = 9.6 * lerp(0.5, 1.1, easeOut3(l)); waCard('waStar', pxFacing(mid, w, w, seed, 2.5), waFade(look.lime, look.cyan, look.violet, l), (1 - l) ** 1.3 * 0.95); }
    l = lifeOf(blow, 0, 280); if (l >= 0) { waGlow(mid, 6.5, look.limeLight, 0.5 * (1 - l) ** 2, 2.6); waGlow(mid, 2.6, WA_OWN.hot, 1 - l, 2.7); }
    for (let i = 0; i < 6; i++) { const q = lifeOf(blow, 0, lerp(350, 520, rnd(seed, i))); if (q < 0) continue; const d = kyDir(seed, i + 50, 0.05); kyStrip('waSpindle', add3(mid, mul3(d, lerp(0.6, 2.6, easeOut3(q)))), d, 2.6, 0.85, waFade(look.lime, look.cyan, look.violet, q), 1 - q * q, true); }
    waShards(mid, blow, seed + 5, 18, look, { speed: 9, size: [0.25, 0.9], life: 620 });
  }

  // Lightspeed.
  function drawLightspeed3d(g) {
    const t = now.t, look = WA_SIDE[g.side], seed = seedOf(`waylay:${g.effect}`), D = WAYLAY.dash, ms = t - g.launch, c = t / 1000; if (t < (g.ready ?? g.launch) || t > g.end) return;
    if (ms < 0) { const f = bxFist(g, t, -1); if (f) { const lift = f.out + 0.5 * f.k, s = t - g.ready; waGlow(f.p, 0.85 * f.k, look.cyanLight, 0.35, lift); for (let i = 0; i < 2; i++) waSpark(f.p, 0.85 * f.k, (s + i * 210) % 420 / 420, i * 3 + Math.floor((s + i * 210) / 420) * 1.3, i ? look.lime : look.cyan, lift + 0.05); } return; }
    if (!g.path.length) return;
    g.run = g.run || { path: g.path };
    [g.launch, g.second].forEach((from, n) => {
      if (from == null || t < from) return;
      const own = t - from, one = n ? look.lime : look.cyan, light = n ? look.limeLight : look.cyanLight, id = seed + n * 77, start = pathAt(g.path, from), ahead = pathAt(g.path, from + 90), way = normJ(sub3(ahead, start)), chest = add3(start, [0, 0, 0.1]);
      // The ribbon along her own way (kept a little longer than the game's 0.24 s, so the way reads), and its light on the floor.
      const stop = from + D.force + 40, tip = Math.min(t, stop), over = t - stop;
      if (over < 420) waRibbon(g.path, tip, Math.max(from, t - 420), 0.5, look, { tint: one, tail: look.violet, alpha: clampJ(1 - (over - 120) / 300, 0, 1), clock: c * 1.5 }, 0.05);
      if (own < D.force) { const p = pathAt(g.path, t), k = fx.grown(0.6, 14, p, 3); waGlow(p, 1.8 * k, light, 0.3, 0.6); for (let i = 0; i < 3; i++) waSpark(add3(p, mul3(kyDir(id, i + Math.floor(own / 90)), 0.5)), 0.95 * k, (own + i * 30) % 90 / 90, i * 2, i % 2 ? look.violet : one, 0.7); }
      // The burst she leaves from.
      let l = lifeOf(own, 0, 300); if (l >= 0) {
        const w = lerp(2.5, 7, easeOut3(l)); fdBacking(chest, 2 * (1 - l), WA_OWN.ink, 0.6 * (1 - l)); waCard('waRays', pxFacing(chest, w, w, id, 0.5), light, 1.5 * (1 - l)); waCard('waRayCore', pxFacing(chest, w * 0.8, w * 0.8, id + 1, 0.5), mixv(light, look.violetLight, l), 1.2 * (1 - l)); waGlow(chest, 2.4, light, 0.35 * (1 - l), 0.6);
        const h = stage.ground(start[0], start[1]); if (h != null && Number.isFinite(h) && Math.abs(h - start[2]) < 5) pxGlow('pxSoft', pxFlat([start[0], start[1], h], lerp(2, 5, l), 0, 0.06), light, 0.25 * (1 - l));
      }
      l = lifeOf(own, 0, 170); if (l >= 0) waCard('waImpact', pxFacing(chest, 5.2 * Math.sin(Math.min(1, l * 1.6) * 1.57), 5.2 * Math.sin(Math.min(1, l * 1.6) * 1.57), id, 0.7), light, 1.6 * (1 - l * 0.6));
      waGem(chest, 1.5, 2.1, lifeOf(own, 0, 430), mixv(one, WA_OWN.white, 0.35), 1, 0.7); waShards(chest, own, id + 3, 8, { ...look, lime: one }, { dir: mul3(way, -1), wide: 0.8, speed: 5, size: [0.25, 0.6], life: 480, lift: 0.6 });
      // Three bodies of light left standing on her way.
      D.ghosts.forEach((at, i) => {
        const q = lifeOf(own, at, D.stay); if (q < 0) return;
        const s = skPose(g.run, from + at), { k } = pxPawn(s.at), p = add3(s.at, add3(mul3(way, 0.35 + 0.5 * q), [0, 0, 0.05 + 0.2 * q]));
        waBody(`waDash${i + 1}`, p, Math.atan2(way[0], way[1]) / DEG, 0.85 * k, 38, { tint: waFade(look.lime, look.cyan, look.violet, clampJ(q * 1.25, 0, 1)), deep: mixv(look.cyan, look.violet, clampJ(q * 1.6, 0, 1)), alpha: omKeys([[0, 0], [0.18, 1], [0.55, 0.8], [1, 0]], q), gone: clampJ((q - 0.5) * 1.5, 0, 0.8), clock: c, foe: look.foe, body: 0.85 });
      });
    });
  }

  // Refract.
  function drawRefract3d(g) {
    const t = now.t, look = WA_SIDE[g.side], seed = seedOf(`waylay:${g.effect}`), M = WAYLAY.mark, ms = t - g.launch, c = t / 1000, over = t - g.arrive, back = g.back == null ? -1 : t - g.back; if (ms < 0 || t > g.end) return;
    const armed = clampJ((ms - 700) / 350, 0, 1), left = clampJ(1 - (ms - M.arm) / 8000, 0, 1), last = ms > M.last && over < 0 && back < 0 ? 0.72 + 0.28 * Math.sin(ms / 85) : 1, fade = clampJ(1 - over / (g.how === 'rewind' ? 350 : 700), 0, 1), k = fx.grown(1, 20, g.at, 2);
    // Her mark: faceted light on the floor, a flame of it standing there once she can go back.
    if (fade > 0) {
      kjPut('waMark', axes(mul3([1, 0, 0], 1.25 * k), mul3([0, 1, 0], 1.25 * k), [0, 0, 1], add3(g.at, [0, 0, 0.07])), { edge: back >= 0 ? WA_OWN.white : look.edge, alpha: fade * last * clampJ(ms / 200, 0, 1), clock: c, left: back >= 0 ? 1 : left, armed, foe: look.foe });
      const stand = clampJ((ms - 500) / 500, 0, 1) * fade, tall = (back >= 0 ? 1.45 : 1) * 2 * k; if (stand > 0) { kjPut('waSmoke', pxStanding(add3(g.at, [0, 0, 0.05]), 1.5 * k, tall, 1), { alpha: 0.9 * stand * last, clock: c + 0.3, foe: look.foe }); kjPut('waSmoke', pxStanding(add3(g.at, [0, 0, 0.02]), 1.1 * k, tall * 0.8, -1), { alpha: 0.7 * stand * last, clock: c * 1.3, foe: look.foe }); waGlow(add3(g.at, [0, 0, 0.6]), 2 * k, look.violetLight, 0.09 * stand); }
      if (over < 0) for (let i = 0; i < 5; i++) { const own = ms / 700 + i / 5, l = own % 1, n = Math.floor(own), a = rnd(seed + n, i) * 6.28, r = 0.75 * k * rnd(seed + n, i + 9); if (own * 700 > 600) waSpark([g.at[0] + Math.cos(a) * r, g.at[1] + Math.sin(a) * r, g.at[2] + 0.2 + 1.7 * k * l], 0.75 * k, l, a, i % 2 ? look.cyan : look.violet); }
    }
    let l = lifeOf(ms, 0, 900); if (l >= 0) { const w = lerp(0.9, 3.4, easeOut3(l)); waCard('waDonut', pxFlat(g.at, w, 0, 0.1), look.limeLight, 0.7 * (1 - l)); waGlow(add3(g.at, [0, 0, 0.4]), 1.8, look.limeLight, 0.25 * (1 - l) ** 2); waShards(g.at, ms, seed, 8, look, { up: 1.5, speed: 3 }); }
    if (g.how !== 'rewind') { if (over >= 0) waShards(add3(g.at, [0, 0, 0.5]), over, seed + 9, 7, look, { speed: 2.4, up: 1.2, life: 560 }); }
    // Her, while the mark holds: a shimmer on her body.
    if (over < 0 && back < 0 && g.hand.length) { const { feet, k: q, out } = pxPawn(pathAt(g.hand, t)); for (let i = 0; i < 2; i++) { const s = (ms + i * 450) / 900, n = Math.floor(s); waSpark(add3(feet, [0, 0, lerp(0.4, 1.7, rnd(seed + n, i + 30)) * q]), 0.8 * q, s % 1, rnd(seed + n, i) * 6.28, i ? look.cyan : look.violet, out + 0.1); } }
    if (back < -60 || g.back == null) return;
    // Back along her own way: she bursts into light, a ball of it flies, and she steps out of it at the mark.
    const start = pathAt(g.path, g.back);
    if (back < 0) { waGlow(add3(start, [0, 0, 0.5]), 2.4, look.limeLight, 0.8, 0.8); return; }
    l = lifeOf(back, 0, 420); if (l >= 0) {
      const { feet, k: q } = pxPawn(start), yaw = g.path[0][4]; [[look.cyan, -0.3], [look.violet, 0.3]].forEach(([tint, side], i) => waBody('waLeave', add3(feet, add3(mul3([Math.cos(yaw * DEG), -Math.sin(yaw * DEG), 0], side * (1 + l)), [0, 0, 0.3 * q])), yaw, 1.15 * q, 0, { tint, deep: look.violet, alpha: 0.95 * (1 - l), gone: l * 0.7, clock: c + i, foe: look.foe, body: 0.8 }));
      waPrism(add3(start, [0, 0, 0.6]), 1.6 * q, l, WA_OWN.white, 1 - l, 0.9); waGlow(start, 2.8, look.cyanLight, 0.3 * (1 - l) ** 2, 0.8); waShards(start, back, seed + 21, 10, look, { speed: 5 });
    }
    if (over < 260) waRibbon(g.path, Math.min(t, g.arrive), Math.max(g.back, t - 420), 0.62, look, { alpha: clampJ(1 - over / 260, 0, 1), clock: c * 1.4, rainbow: 1 }, 0.3);
    if (over < 0) {
      const p = add3(pathAt(g.path, t), [0, 0, 0.3]), q = fx.grown(1.1, 22, p, 2.2), w = lerp(0.35, 1, easeOut3(clampJ(back / 350, 0, 1))) * q, h = stage.ground(p[0], p[1]);
      fdPut('waOrb', turnAbout(FLAT, c * 3), [w / 50, w / 50, 1.22 * w / 50], p, { tint: look.lime, deep: look.violet, alpha: 1, gone: 0, clock: c * 2, foe: look.foe, body: 0.9 }); waGlow(p, 3.4 * w, look.cyanLight, 0.14, 1.2); waCard('waDiamond', pxFacing(p, 0.6 * w, 1 * w, 0, 1.4 * w), WA_OWN.white, 0.95);
      for (let i = 0; i < 4; i++) waSpark(add3(p, mul3(kyDir(seed, i + Math.floor(back / 110)), 0.7 * w)), 1.2 * w, (back + i * 27) % 110 / 110, i * 1.6, [look.lime, look.cyan, look.violet][i % 3], 1.3 * w); if (h != null && Number.isFinite(h)) pxGlow('pxSoft', pxFlat([p[0], p[1], h], 2.4 * q, 0, 0.06), look.cyanLight, 0.4);
      return;
    }
    const { feet, k: q } = pxPawn(pathAt(g.hand, Math.min(t, g.arrive + 900))), mid = add3(feet, [0, 0, 1.05 * q]);
    l = lifeOf(over, 0, 750); if (l >= 0) { const w = lerp(1.1, 3.1, easeOut3(l)) * q; fdPut('waOrb', turnAbout(FLAT, c * 2), [w / 50, w / 50, 1.15 * w / 50], mid, { tint: look.lime, deep: look.violet, alpha: 0.85 * (1 - l) ** 1.3, gone: 0.1 + 0.85 * l, clock: c, foe: look.foe, body: 0.5 }); }
    l = lifeOf(over, 0, 460); if (l >= 0) for (const e of [-1, 1]) waBody('waEmerge', add3(feet, add3(mul3([Math.cos(g.yaw * DEG), -Math.sin(g.yaw * DEG), 0], e * 0.35 * (1 + l)), [0, 0, 0.18 * q])), g.path[g.path.length - 1][4], 1.1 * q, 0, { tint: e > 0 ? look.lime : mixv(look.lime, WA_OWN.white, 0.5), deep: look.cyan, alpha: 0.9 * (1 - l), gone: l * 0.75, clock: c, foe: look.foe, body: 0.8 });
    l = lifeOf(over, 0, 240); if (l >= 0) { waCard('waBlow', pxFacing(mid, 4.6, 4.6, seed, 1), WA_OWN.hot, 1.2 * (1 - l)); waGlow(mid, 3.6, look.limeLight, 0.4 * (1 - l) ** 2, 1); }
    waGem(mid, 2.2, 3.2, lifeOf(over, 0, 420), mixv(look.lime, WA_OWN.white, 0.4), 1, 1.1); waShards(mid, over, seed + 31, 14, look, { speed: 6, size: [0.2, 0.6], lift: 0.9 });
  }

  // Convergent Paths.
  /** The strip's floor in pieces of 3 m along it: the heights at its middle and at any distance to its sides. */
  function waPieces(g, dir) {
    if (g.pieces) return g.pieces;
    g.pieces = [];
    for (let x = 1.5; x < WAYLAY.beam.long; x += 3) { const at = [g.at[0] + dir[0] * x, g.at[1] + dir[1] * x]; g.pieces.push({ x, at, h: [-6.75, -4.5, -2.25, 0, 2.25, 4.5, 6.75].map(b => bxHeight(g, at[0] - dir[1] * b, at[1] + dir[0] * b, WAYLAY.beam.tall)) }); }
    return g.pieces;
  }
  function drawConvergentpaths3d(g) {
    const t = now.t, look = WA_SIDE[g.side], seed = seedOf(`waylay:${g.effect}`), B = WAYLAY.beam, ms = t - g.launch, c = t / 1000;
    drawSlowedByLight(g.slowed, t, B.slow);
    if (t < (g.ready ?? g.cast) || t > g.end) return;
    const w = g.yaw * DEG, dir = [Math.sin(w), Math.cos(w), 0], across = [-dir[1], dir[0], 0];
    // Both hands alight, then the windup.
    if (ms < 0) { const full = clampJ((t - g.cast) / 600, 0, 1); for (const e of [-1, 1]) { const f = bxFist(g, t, e); if (!f) continue; const lift = f.out + 0.5 * f.k; waGlow(f.p, lerp(0.8, 1.4, full) * f.k, look.limeLight, 0.3 + 0.2 * full, lift); waPrism(f.p, lerp(0.7, 1.1, full) * f.k, 0.95, mixv(look.lime, WA_OWN.white, 0.4), 0.95, lift + 0.05); waSpark(f.p, 1.1 * f.k, ((ms * (1 + full) + e * 90) % 300 + 300) % 300 / 300, e + Math.floor(ms / 300), look.cyan, lift + 0.1); } return; }
    if (ms < 3000) {
      // The ground: the dark strip, her line, the bands.
      const open = omKeys([[0, 0], [B.bands[0], 0.2], [B.bands[0] + 60, 2.25], [B.bands[1], 2.3], [B.bands[1] + 60, 4.5], [B.bands[2], 4.55], [B.bands[2] + 70, 6.75]], ms), pieces = waPieces(g, dir), tip = B.long * omKeys([[0, 0], [330, 0.88], [830, 1]], ms), geo = bxFloor(g, 'beamGeo', dir, 0, B.long, B.half, 0.5, B.tall);
      if (geo.index.count) pxShape('waStrip', geo, { edge: new THREE.Vector3(...look.edge), line: new THREE.Vector3(...(look.foe ? [1, 0.5, 0.55] : WA_OWN.white)), burn: new THREE.Vector3(...look.lime), clock: ms / 1000, open, foe: look.foe }, add3(g.at, [0, 0, 0.05]));
      const wall = (side, tall, alpha, tint, top) => pieces.forEach((p, n) => { const i = clampJ(Math.round(side / 2.25) + 3, 0, 6), h = p.h[i] ?? p.h[3]; if (h == null || p.x > tip) return; kjPut('waWall', axes(mul3(dir, 1.5), [0, 0, tall / 2], mul3(across, -1), [p.at[0] + across[0] * side, p.at[1] + across[1] * side, h + tall / 2]), { tint, top, alpha, slide: n * 0.31 + c * 0.25 }); });
      // The middle wall first; then two that run out to the sides with the bands.
      let a = clampJ((ms - 330) / 350, 0, 1) * clampJ(1 - (ms - 1120) / 160, 0, 1); if (a > 0.01) wall(0, 2.6, 0.75 * a, look.violet, look.lime);
      a = clampJ((ms - 1130) / 60, 0, 1) * clampJ(1 - (ms - 1470) / 420, 0, 1); if (a > 0.01) for (const e of [-1, 1]) wall(e * Math.min(B.half, open), 3.6, a, mixv(look.lime, look.violet, clampJ((ms - 1300) / 500, 0, 1)), look.violet);
      // Light standing up out of the line, streaks running along it.
      if (ms > 300 && ms < 1500) for (let i = 0; i < 14; i++) { const own = ms / 520 + rnd(seed, i), l = own % 1, n = Math.floor(own), x = rnd(seed + n * 7, i + 5) * tip, p = pieces[Math.min(pieces.length - 1, Math.floor(x / 3))], h = p?.h[3]; if (h != null) kyStrip('waSpindle', [g.at[0] + dir[0] * x, g.at[1] + dir[1] * x, h + l * 1.4], [0, 0, 1], 2.6, 0.28, look.lime, Math.sin(l * 3.14), true); }
      if (ms > 60 && ms < 1300) for (let i = 0; i < 8; i++) { const own = ms / 210 + i / 8, l = own % 1, n = Math.floor(own), x = lerp(0, tip, clampJ(rnd(seed + n * 3, i) * 0.8 + l * 0.35, 0, 1)), h = pieces[Math.min(pieces.length - 1, Math.floor(x / 3))]?.h[3]; if (h != null && x + 5 < B.long) kyStrip('waSpindle', [g.at[0] + dir[0] * x + across[0] * (rnd(seed + n, i + 3) - 0.5), g.at[1] + dir[1] * x + across[1] * (rnd(seed + n, i + 3) - 0.5), h + 0.35], dir, 5.5, 0.35, mixv(look.lime, WA_OWN.white, 0.4), Math.sin(l * 3.14)); }
      const heart = add3(g.at, [0, 0, 0.3]); let l = lifeOf(ms, 0, 420); if (l >= 0) { waGlow(heart, 5, look.limeLight, 0.9 * (1 - l), 1); waCard('waRays', pxFacing(heart, 6 * (0.5 + l), 6 * (0.5 + l), seed, 1), look.limeLight, 1.4 * (1 - l)); waShards(heart, ms, seed, 12, look, { dir, wide: 0.4, speed: 9 }); }
      // As the bands open: claws of light out of them, shards adrift over the strip.
      B.bands.forEach((b, n) => pieces.forEach((p, i) => { if ((i + n) % 2) return; for (const e of [-1, 1]) { const q = lifeOf(ms, b + i * 6, 430), y = (n + 0.5) * 2.25 * e, h = p.h[clampJ(Math.round(y / 2.25) + 3, 0, 6)] ?? null; if (q < 0 || h == null) continue; const s = lerp(1.4, 3, easeOut3(q)), out_ = mul3(across, e); kjPut('waClaw', axes(mul3(out_, s * 0.85), mul3(dir, s * 0.7), [0, 0, 1], [p.at[0] + across[0] * y, p.at[1] + across[1] * y, h + 0.14]), { tint: waFade(look.lime, look.violet, look.violet, q), alpha: 0.75 * (1 - q), cell: new THREE.Vector4(0, 0, 1, 1) }); } }));
      if (ms > 1120 && ms < 2500) for (let i = 0; i < 34; i++) { const own = (ms - 1120) / 620 + rnd(seed, i + 200), l = own % 1, n = Math.floor(own); if (n > 1 || (n === 0 && own < rnd(seed, i + 200))) continue; const x = rnd(seed + n, i + 210) * B.long, y = (rnd(seed + n, i + 220) * 2 - 1) * Math.min(B.half, open + 0.1), p = pieces[Math.min(pieces.length - 1, Math.floor(x / 3))], h = p?.h[clampJ(Math.round(y / 2.25) + 3, 0, 6)]; if (h == null) continue; const at = [g.at[0] + dir[0] * x + across[0] * y, g.at[1] + dir[1] * x + across[1] * y, h + 0.3 + 2.2 * l], s = 0.6 * fx.grown(0.3, 8, at, 3) * Math.sin(l * 3.14); waCard('waShard', pxFacing(at, s, s, i + l * 5, 0.2), waFade(look.lime, look.cyan, look.violet, l), 1, 3, 3, 2 + i % 6); }
    }
    // Her own bonus: she runs faster for seven seconds, opening diamonds and arrows behind her.
    const run = t - g.run; if (run < 0 || t > g.over || !g.hand.length) return;
    g.arm = g.arm || { path: g.hand };
    const s = skPose(g.arm, t), { feet, k, out } = pxPawn(s.at), a = clampJ(run / 250, 0, 1) * clampJ((g.over - t) / 500, 0, 1), fwd = [Math.sin(s.yaw * DEG), Math.cos(s.yaw * DEG), 0], mid = add3(feet, [0, 0, 1.05 * k]);
    waGlow(mid, 2.2 * k, look.cyanLight, 0.22 * a, out + 0.1);
    for (let i = 0; i < 4; i++) { const own = run / 640 + i / 4, l = own % 1, n = Math.floor(own), p = add3(feet, add3(mul3(fwd, -lerp(0.2, s.speed > 1 ? 1.5 : 0.4, l) * k), add3(mul3([fwd[1], -fwd[0], 0], (rnd(seed + n, i) - 0.5) * 0.9 * k), [0, 0, lerp(0.3, 1.7, rnd(seed + n, i + 5)) * k]))); waCard('waOpen', pxFacing(p, 0.6 * k, 0.6 * k, 0, out + 0.1), waFade(look.lime, look.cyan, look.violet, l), 0.95 * a, 3, 3, l * 9); }
  }


  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  // What other agents have too, her own when they are not in the pack.
  if (!fx.hasPool('pxSoft')) pool('pxSoft', fx.square, phoenixLightMaterial(tex.omGlowTex, 'r'), () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 }));
  // Waylay: her ball and its broken shell; the bodies of light her dashes and her way back leave.
  const [waBallM, waBrokenM, ...waBodiesM] = ['ball', 'broken', 'dash1', 'dash2', 'dash3', 'leave', 'emerge'].map(n => models['waylay-' + n]);
  const waFacetData = () => ({ tint: v3(), deep: v3(), alpha: 1, gone: 0, clock: 0, foe: 0, body: 0.5 });
  pool('waShell', waBallM.geometry, waylayFacetMaterial(tex.waFacets, tex.waTable, 95, false), waFacetData); pool('waOrb', waBallM.geometry, waylayFacetMaterial(tex.waFacets, tex.waTable, 70, true), waFacetData); pool('waBroken', waBrokenM.geometry, waylayFacetMaterial(tex.waFacets, tex.waTable, 120, false), waFacetData);
  const waBodyLook = waylayFacetMaterial(tex.waFacets, tex.waTable, 85, false); ['waDash1', 'waDash2', 'waDash3', 'waLeave', 'waEmerge'].forEach((key, i) => pool(key, waBodiesM[i].geometry, waBodyLook, waFacetData));
  pool('waDisc', fx.square, waylayDiscMaterial(tex.waFacets, tex.waCells, tex.waTable), () => ({ edge: v3(), alpha: 1, grow: 1, full: 1, hot: 0, clock: 0, foe: 0 }));
  pool('waStrip', fx.square, waylayStripMaterial(tex.waFacets, tex.waPack, tex.waTable), () => ({ edge: v3(), line: v3(), burn: v3(), clock: 0, open: 0, foe: 0 }));
  pool('waWall', fx.square, waylayWallMaterial(tex.waFacets), () => ({ tint: v3(), top: v3(), alpha: 1, slide: 0 }));
  { const look = waylayRibbonMaterial(tex.waTrail, tex.waFacets, tex.waTable); fx.pool('waRibbon', () => { const m = new THREE.Mesh(ribbonGeometry(24), look); Object.assign(m.userData, { tint: v3(), tail: v3(), alpha: 1, clock: 0, foe: 0, rainbow: 0 }); return m; }); }
  pool('waMark', fx.square, waylayMarkMaterial(tex.waFacets, tex.waGemShape, tex.waTable), () => ({ edge: v3(), alpha: 1, clock: 0, left: 1, armed: 1, foe: 0 }));
  pool('waSmoke', fx.square, waylaySmokeMaterial(tex.waFacets, tex.waTable), () => ({ alpha: 1, clock: 0, foe: 0 }));
  pool('waSlow', fx.square, waylaySlowMaterial(tex.waHoop, tex.waCells), () => ({ tint: v3(), deep: v3(), alpha: 1, left: 1, clock: 0 }));
  const waCell = () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 });
  for (const [key, map, channel] of [['waShard', tex.waPieces9, 'r'], ['waChevron', tex.waJumps, 'r'], ['waGem', tex.waOpens, 'r'], ['waPrism', tex.waForms, 'r'], ['waDiamond', tex.waGemShape, 'r'], ['waStar', tex.waSplinters, 'a'], ['waSpindle', tex.waLong, 'r'], ['waClaw', tex.waClaws, 'r'], ['waOpen', tex.waArrows, 'r']]) pool(key, fx.square, killjoyHardMaterial(map, channel), waCell);
  for (const [key, map, channel] of [['waRays', tex.waImpacts, 'g'], ['waRayCore', tex.waImpacts, 'r'], ['waImpact', tex.waFlares, 'r'], ['waBlow', tex.waHits, 'r'], ['waDonut', tex.waRound, 'r']]) pool(key, fx.square, phoenixLightMaterial(map, channel), waCell);

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'saturate') drawSaturate3d(shape);
      else if (shape.kind === 'lightspeed') drawLightspeed3d(shape);
      else if (shape.kind === 'refract') drawRefract3d(shape);
      else if (shape.kind === 'convergentpaths') drawConvergentpaths3d(shape);
    },
  };
}
