// Reyna's Devour in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's soul orb and its drain (C:\Claude-tools\map-3d\index.html,
// 2026-12-28), drawn from the shapes devourShapes.ts makes out of the replay file. The game's own models and textures come from the
// abilities pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects kit (by
// C:\Claude-tools\map-3d\checks\gen_devour_app.py), then the app's glue. A change to the page's Devour goes here too. On its own beside
// her Leer (reyna.js), so a pack made before it still draws Leer.
// The app's own: the random spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, abs, pow, sin, dot, normalize,
  positionLocal, positionWorld, normalLocal, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, crossJ, normJ, axes, lerp, clampJ, rnd, seedOf, ribbonGeometry } from './fx.js';

/** The pack's models Devour needs, and the textures by role (Omen's soft disc and Fade's flare too). */
export const DEVOUR_MODELS = ['devour-orb', 'devour-ring', 'devour-streak', 'devour-streakflip', 'devour-cone', 'devour-chest'];
export const DEVOUR_ROLES = ['dvWeb', 'dvGlide', 'dvTendril', 'dvFlares', 'dvGlints', 'dvPuffs', 'omGlowTex', 'fdFlare'];
export const DEVOUR_KINDS = ['devour'];

/** A player's feet below the middle their path keeps (the page's 90.3 cm). */
const FEET_BELOW = 0.903;

/** A path's middle at `t` (`[t, x, y, z]` rows), held at its ends. */
function pathAt(path, t) {
  let lo = 0, hi = path.length - 1;
  if (t <= path[0][0]) return path[0].slice(1, 4);
  if (t >= path[hi][0]) return path[hi].slice(1, 4);
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
  const a = path[lo], b = path[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(k => lerp(a[k], b[k], f));
}

/** Devour's pools in `fx`, from the pack's models and textures (`assets`), and its draw. */
export function createDevour(fx, assets) {
  const tex = assets.tex, geo = name => assets.models[name].geometry;
  const v2 = () => new THREE.Vector2(), v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  /** How square the surface faces the eye (1 face on, 0 edge on). */
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));

  // ── From the page: the kit it draws with, its materials and its draw ───────────────────────────────────────────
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

  // ── Reyna's Devour ──────────────────────────────────────────────────────────────────────────────
  // The orb an enemy leaves where they died (GameObject_Vampire_Q_Heal_HealPool, Vampire_Corpse_Orb): the game's dark ball with its lit
  // rim, tar turning round it, a flare every 0.125 s; 3 s, then it shrinks away in 0.2 s. While Reyna drains it (3 s: +50 health) the tar
  // streams 1.25 m towards her (OrbActivate_3p, a new streak every 1/7 s from each of four), and from there the beam runs to her chest
  // (Beam_3P: dark at first, lit from 0.75 to 1.5 s), where the cone of Vampire_Q_Buff_onCharacter takes it in. Used up it bursts
  // (Corpse_Orb_Death). Reyna's side sees it violet, the other side red (the _FOE systems). In her ultimate the drain starts by itself.
  const DV = { orb: 0.229, reach: 1.25, tar: [0.0032, 0, 0.0104], rim: [1, 0.2865, 0.7964] };
  const DV_SIDE = {
    ally: { flare: [3, 0.13, 1.03], glow: [0.55, 0.02, 2], body: [0.0343, 0, 0.0521], mid: [0.0885, 0.0018, 0.0448], hot: [4, 0.2, 2], beam: [15, 0.5, 5], puff: [1, 0, 0.7222] },
    enemy: { flare: [3, 0.13, 0.2], glow: [2.2, 0.02, 0.35], body: [0.0521, 0, 0.01], mid: [0.0885, 0, 0.0038], hot: [7, 0.1, 0.15], beam: [20, 0.25, 0.4], puff: [1, 0, 0.06] },
  };
  /** Vampire_Corpse_Orb: near black, its violet moving through it (Wraith_4Xtile), the rim lit (Fresnel_Color, power 5), its skin never still. */
  function devourOrbMaterial(web) {
    const m = fx.keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const body = userData('body', 'vec3'), clock = userData('clock', 'float'), hot = userData('hot', 'float');
    m.positionNode = positionLocal.add(normalLocal.mul(sin(positionLocal.x.mul(0.22).add(clock.mul(5))).add(sin(positionLocal.z.mul(0.27).sub(clock.mul(6.3)))).mul(1.4)));
    m.colorNode = Fn(() => {
      const n = clamp(texture(web, meshUV().sub(vec2(clock.mul(0.2), clock.mul(0.2)))).r.mul(2), 0, 1);
      const rim = pow(facingK().oneMinus(), 4).mul(5).mul(hot);
      return vec4(fx.untoneHeld(pxShown(mix(vec3(0.0093, 0, 0.0104), body, n).mul(2.2).add(vec3(...DV.rim).mul(rim)))), 1);
    })();
    return m;
  }
  /** The tar's flat rings round it (TarGlide_Radial): streaks running out and round, near black; `v` runs from the middle out. */
  function devourRingMaterial(glide) {
    const m = fx.overlay();
    const body = userData('body', 'vec3'), clock = userData('clock', 'float'), alpha = userData('alpha', 'float'), tile = userData('tile', 'vec2'), run = userData('run', 'vec2');
    m.colorNode = Fn(() => {
      const st = meshUV(), s = texture(glide, st.mul(tile).add(run.mul(clock)));
      const k = s.a.mul(s.r), v = st.y;
      return vec4(fx.untoneHeld(pxShown(mix(vec3(...DV.tar), body.mul(3), k))), smoothstep(0.12, 0.5, k).mul(smoothstep(0.35, 0.6, v)).mul(smoothstep(0.72, 1, v).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** One streak of tar on its way (GooStreaks, u 1 at the orb and 0 at its far end): `sweep` 0 to 1 carries it along, its brightest line lit. */
  function devourStreakMaterial(tendril) {
    const m = fx.overlay();
    const mid = userData('mid', 'vec3'), hot = userData('hot', 'vec3'), sweep = userData('sweep', 'float'), roll = userData('roll', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), along = st.x.oneMinus(), k = texture(tendril, vec2(st.x.mul(0.5).add(roll).add(sweep.mul(0.4)), st.y)).r;
      const shown = smoothstep(0.15, 0.6, abs(along.sub(mix(float(-0.35), float(1.35), sweep)))).oneMinus();
      return vec4(fx.untoneHeld(pxShown(mix(vec3(...DV.tar), mid.mul(2), k).add(hot.mul(pow(k, 5)).mul(0.8)))), smoothstep(0.12, 0.32, k).mul(shown).mul(smoothstep(0, 0.06, st.x)));
    })();
    return m;
  }
  /** The tar's cones: round the streaks (GooStreaks_D) and on her chest (Q_Chest); `v` 1 at the orb or at the chest cone's point, u round. */
  function devourConeMaterial(web) {
    const m = fx.overlay();
    const mid = userData('mid', 'vec3'), clock = userData('clock', 'float'), alpha = userData('alpha', 'float'), tile = userData('tile', 'vec2'), run = userData('run', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = clamp(pow(texture(web, st.mul(tile).add(vec2(clock.mul(0.15), clock.mul(run)))).r, 3).mul(1.3), 0, 1);
      return vec4(fx.untoneHeld(pxShown(mix(vec3(...DV.tar), mid.mul(4), k))), smoothstep(0.1, 0.55, k).mul(smoothstep(0, 0.25, st.y)).mul(smoothstep(0.85, 1, st.y).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** Q_Beam_B: the tendril (one every 0.8 m, running 1 a second to her), dark, then lit along its middle by `lit`. */
  function devourBeamMaterial(tendril) {
    const m = fx.overlay();
    const deep = userData('deep', 'vec3'), hot = userData('hot', 'vec3'), clock = userData('clock', 'float'), length = userData('length', 'float'), alpha = userData('alpha', 'float'), lit = userData('lit', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), k = texture(tendril, vec2(st.x.mul(length).div(0.8).sub(clock), st.y)).r;
      const ends = smoothstep(0, 0.06, st.x).mul(smoothstep(0.94, 1, st.x).oneMinus());
      return vec4(fx.untoneHeld(pxShown(deep.add(hot.mul(pow(k, 2)).mul(lit)))), smoothstep(0.08, 0.3, k).mul(ends).mul(alpha));
    })();
    return m;
  }
  /** SmokeRadial_4x2: a torn ring of smoke, dark in its thin parts and in the side's colour where it is thick, at `level` of brightness. */
  function devourPuffMaterial(sheet) {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), cell = userData('cell', 'vec4'), level = userData('level', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const k = texture(sheet, cell.xy.add(vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5)).mul(cell.zw))).r;
      return vec4(fx.untoneHeld(pxShown(mix(vec3(0.05, 0, 0.045), tint, k).mul(level))), smoothstep(0.02, 0.35, k).mul(alpha));
    })();
    return m;
  }
  /** A flare of the orb's (Vampire_Orb_Flare), `size` metres across, turned by chance. */
  const dvFlare = (at, size, tint, power, turn, lift = 0.3) => pxGlow('dvFlare', pxFacing(at, size, size, turn * 6.283, lift), mul3(tint, power), 1);
  function drawDevour3d(g) {
    const t = now.t, seed = seedOf(`devour:${g.effect}`), look = DV_SIDE[g.side];
    if (t < g.born || t >= g.end + 1000) return;
    const at = g.at, clock = (t - g.born) / 1000, over = t - g.end, grow = fx.grown(2 * DV.orb, 15, at, 4), S1 = 1 / 100;
    const using = g.use !== null && t >= g.use, since = using ? t - g.use : -1;
    // The orb and its tar; idle, being drained (smaller, its rings gone), or shrinking away unused.
    const size = g.auto ? 0 : over >= 0 ? (g.expired ? 1 - over / 200 : 0) : clampJ((t - g.born) / 100, 0, 1) * (using ? lerp(1, 0.78, clampJ(since / 100, 0, 1)) : 1);
    if (size > 0.01) {
      const k = grow * size * S1, u = fdPut('dvOrb', turnAbout(FLAT, clock * 0.9 + seed), k, at).userData;
      u.body.set(...look.body); u.clock = clock; u.hot = using ? 1.8 : 1;
      const rings = (using ? 1 - since / 200 : 1) * (over >= 0 ? size : 1);
      if (rings > 0) for (const [scale, tile, run, lift] of [[2.5, [2, 0.4], [0, -0.2], 0.05], [4, [2, 1], [0.1, -0.7], -0.05]]) {
        const r = fx.place(fx.take('dvRing'), axes(fx.eyeBack.toArray(), mul3(fx.eyeRight.toArray(), scale * k), mul3(fx.eyeUp.toArray(), scale * k), add3(at, mul3(normJ(sub3(fx.eyeAt(), at)), lift)))).userData;
        r.body.set(...look.body); r.clock = clock; r.alpha = 0.9 * rings; r.tile.set(...tile); r.run.set(...run);
      }
      pxGlow('pxSoft', pxFacing(at, 1.5 * grow * size, 1.5 * grow * size, 0, -0.25), look.glow, 0.4);
    }
    // Its flares: at its birth (1.07 m), then a new one every 0.125 s (0.77 m), while it is there.
    const swell = [[0, 0.1], [0.19, 0.52], [0.38, 1], [0.57, 0.8], [0.76, 0.34], [1, 0]];
    if (!g.auto) {
      const birth = lifeOf(t, g.born, 200);
      if (birth >= 0) dvFlare(at, 1.07 * grow * omKeys(swell, birth), look.flare, 10 * (1 - birth), rnd(seed, 1));
      if (over < 0) for (let i = Math.max(0, Math.floor((clock - 0.1) * 8) - 2), n = Math.floor((clock - 0.1) * 8); i <= n; i++) {
        const l = lifeOf(clock, 0.1 + i / 8, 0.25);
        if (l >= 0) dvFlare(at, 0.77 * grow * omKeys(swell, l), look.flare, 8 * (1 - l), rnd(seed, i + 10));
      }
    }
    if (over >= 0) {
      if (g.expired) { const l = over / 230; if (l < 1) dvFlare(at, 0.8 * grow * (1 - l), look.flare, lerp(8, 20, l), rnd(seed, 2)); }
      else if (!g.auto) {
        // Used up (or taken by her Dismiss): the flash, two torn rings of smoke, embers.
        const l = over / 200, k = Math.min(grow, 2.2);
        if (l < 1) for (let i = 0; i < 2; i++) pxGlow('pxWide', pxFacing(at, 4.3 * k * omKeys([[0, 0], [0.2, 1], [1, 0]], l), 3 * k * omKeys([[0, 0], [0.2, 1], [1, 0]], l), rnd(seed, 3 + i) * 6.283, 0.4), mul3(look.flare, 3), 1);
        for (const [wide, life, level, i] of [[1.5, 450, [[0, 1.2], [0.7, 0.4]], 0], [1, 400, [[0, 10], [0.5, 0.5]], 1]]) {
          const q = lifeOf(over, 0, life);
          if (q < 0) continue;
          const w = wide * k * omKeys([[0, 0.2], [0.14, 0.85], [0.29, 1.32], [0.43, 1.64], [0.57, 1.84], [1, 2]], q), f = Math.min(7, Math.floor(8 * q * q * (3 - 2 * q)));
          const u = fx.place(fx.take('dvPuff'), pxFacing(at, w, w, rnd(seed, 6 + i) * 6.283, 0.35)).userData;
          u.tint.set(...look.puff); u.cell.set((f % 4) / 4, Math.floor(f / 4) / 2, 1 / 4, 1 / 2); u.level = omKeys(level, q); u.alpha = 1 - q;
        }
        for (let i = 0; i < 24; i++) {
          const q = lifeOf(over, 0, lerp(500, 1000, rnd(seed, i + 30)));
          if (q < 0) continue;
          const a = rnd(seed, i + 60) * 6.283, z = rnd(seed, i + 90) * 2 - 1, r = Math.sqrt(1 - z * z), far = (0.12 + 0.3 * rnd(seed, i + 120) + 0.5 * q) * k;
          const w = lerp(0.04, 0.1, rnd(seed, i + 150)) * k * (1 - q) * 2;
          pxGlow('pxSoft', pxFacing(add3(at, [Math.cos(a) * r * far, Math.sin(a) * r * far, z * far]), w, w, 0, 0.2), mul3(look.flare, 4), 1 - q);
        }
      }
    }
    if (!using || over >= 200 || !g.path.length) return;
    // The drain: from the orb to her chest.
    const fade = over < 0 ? 1 : 1 - over / 200, her = pxPawn(pathAt(g.path, t)), chest = add3(her.feet, [0, 0, 1.25 * her.k]);
    const line = sub3(chest, at), far = Math.hypot(...line);
    if (far < 0.3) return;
    const d = mul3(line, 1 / far), side = normJ(crossJ(Math.abs(d[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], d)), up = crossJ(d, side), reach = Math.min(DV.reach * Math.sqrt(grow), far * 0.5);
    const turned = a => [d, add3(mul3(side, Math.cos(a)), mul3(up, Math.sin(a))), add3(mul3(side, -Math.sin(a)), mul3(up, Math.cos(a)))];
    const point = add3(at, mul3(d, reach)), long = reach / 57.3, wide = 0.01 * Math.sqrt(grow);
    if (since >= 100) for (let j = 0; j < 4; j++) for (let s = (since - (j % 2 ? 140 : 100)) / 1000, i = Math.max(0, Math.floor(s * 7) - 2); i <= Math.floor(s * 7); i++) {
      const l = lifeOf(s, i / 7, 0.4), n = 200 + i * 9 + j * 1000;
      if (l < 0) continue;
      const u = fdPut(j % 2 ? 'dvStreakB' : 'dvStreak', turned(rnd(seed, n) * 6.283), [long, wide * lerp(1, 2.6, rnd(seed, n + 1)), wide * lerp(1, 2.6, rnd(seed, n + 2))], at).userData;
      u.mid.set(...look.mid); u.hot.set(...look.hot); u.sweep = l; u.roll = rnd(seed, n + 3);
    }
    if (since >= 140) {
      const u = fdPut('dvCone', turned(clock), [reach / 62.2, 1.75 * wide, 1.75 * wide], at).userData;
      u.mid.set(...look.mid); u.clock = clock; u.alpha = 0.75 * fade; u.tile.set(1, 0.5); u.run = 1;
    }
    // Where the tar comes to a point: the core, its flares (10 a second, 0.6 m), the glint at the start.
    if (since >= 150) {
      const s = (since - 150) / 1000;
      if (fade === 1) for (let i = Math.max(0, Math.floor(s * 10) - 2); i <= Math.floor(s * 10); i++) { const l = lifeOf(s, i / 10, 0.2); if (l >= 0) dvFlare(point, 0.6 * Math.sqrt(grow) * omKeys([[0, 0.1], [0.5, 1], [1, 0]], l), look.flare, 6, rnd(seed, 900 + i), 0.2); }
      const l = s / 0.25;
      if (l < 1) for (const [where, w] of [[point, 0.8], [chest, 0.6]]) pxGlow('dvGlint', pxFacing(where, w * grow, w * grow, -2.356, 0.3), mul3(look.flare, 8), 1, {}, [3, 3, Math.min(8, Math.floor(l * 9))]);
    }
    // The beam, waving a little on its way, and her chest's cone taking it in.
    const enters = add3(chest, mul3(d, -0.3)), points = [], half = [], s = since / 1000, thick = 0.09 * fx.grown(0.09, 5, chest, 4);
    for (let i = 0; i <= 24; i++) {
      const q = i / 24, bow = Math.sin(q * Math.PI) * 0.05;
      points.push(add3(add3(point, mul3(sub3(enters, point), q)), add3(mul3(side, Math.sin(q * 9 - clock * 7) * bow), mul3(up, Math.cos(q * 7 - clock * 6) * bow))));
      half.push(thick * lerp(2, 1, clampJ(s / 0.175, 0, 1)));
    }
    fx.ribbon('dvBeam', points, half, { deep: [0.0126, 0, 0.0625], hot: look.beam, clock, length: Math.hypot(...sub3(enters, point)), alpha: fade * clampJ(0.35 + s * 0.65, 0, 1), lit: lerp(0.05, 0.6, omKeys([[0.3, 0], [0.75, 0.15], [1, 0.4], [1.5, 1]], s)) });
    if (since >= 140) {
      const u = fdPut('dvChest', [mul3(d, -1), turned(clock * 2)[1], turned(clock * 2)[2]], [0.035 * her.k, 0.0085 * her.k, 0.0085 * her.k], chest).userData;
      u.mid.set(...look.mid); u.clock = clock; u.alpha = fade; u.tile.set(3, 0.6); u.run = -1;
      pxGlow('pxSoft', pxFacing(chest, 1.1 * her.k, 1.5 * her.k, 0, her.out + 0.05), look.flare, (0.35 + 0.12 * Math.sin(s * Math.PI * 2)) * fade);
    }
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const pool = (key, geometry, material, data) => fx.simplePool(key, geometry, material, data);
  const light = () => ({ tint: v3(), alpha: 1, cell: v4(), foot: -1e4 });
  // The soft light and the wide flare, their own when no other agent has made them.
  for (const [key, map] of [['pxSoft', tex.omGlowTex], ['pxWide', tex.fdFlare]]) if (!fx.hasPool(key)) pool(key, fx.square, phoenixLightMaterial(map), light);
  for (const [key, map, channel] of [['dvFlare', tex.dvFlares, 'r'], ['dvGlint', tex.dvGlints, 'a']]) pool(key, fx.square, phoenixLightMaterial(map, channel), light);
  // The orb, solid: its black twin in the pre-pass, so the AO and the blur see it.
  const orbLook = devourOrbMaterial(tex.dvWeb);
  fx.pool('dvOrb', () => {
    const m = new THREE.Mesh(geo('devour-orb'), orbLook);
    m.userData.twin = new THREE.Mesh(geo('devour-orb'), fx.preBlack);
    Object.assign(m.userData, { body: v3(), clock: 0, hot: 1 });
    return m;
  });
  pool('dvRing', geo('devour-ring'), devourRingMaterial(tex.dvGlide), () => ({ body: v3(), clock: 0, alpha: 1, tile: v2(), run: v2() }));
  const streakLook = devourStreakMaterial(tex.dvTendril), coneLook = devourConeMaterial(tex.dvWeb);
  for (const [key, name] of [['dvStreak', 'devour-streak'], ['dvStreakB', 'devour-streakflip']]) pool(key, geo(name), streakLook, () => ({ mid: v3(), hot: v3(), sweep: 0, roll: 0 }));
  for (const [key, name] of [['dvCone', 'devour-cone'], ['dvChest', 'devour-chest']]) pool(key, geo(name), coneLook, () => ({ mid: v3(), clock: 0, alpha: 1, tile: v2(), run: 1 }));
  pool('dvPuff', fx.square, devourPuffMaterial(tex.dvPuffs), () => ({ tint: v3(), cell: v4(), level: 1, alpha: 1 }));
  // The beam, bent in place: each its own geometry.
  const beamLook = devourBeamMaterial(tex.dvTendril);
  fx.pool('dvBeam', () => {
    const m = new THREE.Mesh(ribbonGeometry(24), beamLook);
    Object.assign(m.userData, { deep: v3(), hot: v3(), clock: 0, length: 1, alpha: 1, lit: 0 });
    return m;
  });

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      drawDevour3d(shape);
    },
  };
}
