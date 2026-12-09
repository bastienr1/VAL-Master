// Raze in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Paint Shells, Blast Pack, Boom Bot and
// Showstopper (C:\Claude-tools\map-3d\index.html, 2026-12-08), drawn from the shapes razeShapes.ts makes
// out of the replay file. The game's own models and textures come from the abilities pack; the effects
// round them are rebuilt from the game's numbers, as the page does:
//
// Paint Shells: the grenade (AB_Clay_S0_4_Skelmesh, ×1.25, the bomblets ×1), its blink
// (VFX_Clay_4_BlinkProjectile: an orange glow five times a second, each 0.2 s) and its trail
// (VFX_Clay_4_ProjectileTrail: each piece lives 1 s, 40 cm wide at the throw down to 15 cm at 2.9 s, growing
// from 0.4 to 1 of that as it ages; pink, then yellow, then green; the Clouds texture through it). The blasts
// are E_Blast_NEW (the grenade) and E2a_Blast_NEW (each bomblet), with their own numbers: the CoreBoom sheet
// on the game's dome (SDome_Mesh, its UVs seen from above), the AOE bubble (SDOME_Cutout2_Mesh, Wraith cells
// three times round), the paint splat on the floor (Clay_TopCylinder, the grenade's only), the white-hot
// spikes, the smoke puffs (SharpCloud, the grenade's only) and the paint streaks flung from a sphere at
// 16.5 m/s against a drag of 5.
// Blast Pack: the satchel (AB_Clay_S0_Q_Satchel_Skelmesh, at the game's size) tumbling along its track, then
// stuck where the replay has it, its X out of what it stuck to, its light blinking while it waits; the blast
// is Q_Blast_New.
// Boom Bot: the bot (AB_Clay_S0_E_Skelmesh ×2.5, 25 cm under its capsule's middle, in its rest pose) along
// its drive, facing its turn; its eye; its search on the floor ahead (Searching_Boomba: the decal 3 m by 5 m
// ahead, the scan cones flickering across it pink to orange); its blast is C_Blast_New.
// Showstopper: the rocket has no mesh in the game (its look is its effect): the head's glow and its shine
// every 0.1 s, the Ult_Trail ribbon (50 cm, 0.6 s, pink to green to yellow) and its smoke, then
// X_Blast_Variant13_Scalable.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, max, min, dot, normalize, select, abs, pow,
  positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, crossJ, normJ, axes, lerp, clampJ, curve, rnd, seedOf, easeOut3, trackAt, travelled, ribbonGeometry, SHEETS } from './fx.js';

/** The pack's models Raze needs, and the textures by role. */
export const RAZE_MODELS = ['paint-shell', 'paint-sdome-mesh', 'paint-sdome-cutout2-mesh', 'paint-clay-topcylinder', 'raze-satchel', 'raze-boombot'];
export const RAZE_ROLES = ['clayDF', 'clayMRAE', 'coreBoom', 'spikes', 'sharpCloud', 'clouds', 'cells92', 'satchelDF', 'satchelAEM', 'botDF', 'botMRAE'];

const PAINT_PAL = { pink: [1, 0.18, 0.55], yellow: [1, 0.93, 0.3], green: [0.2, 1, 0.3], teal: [0.15, 1, 0.58] };
const PAINT_BLAST = {
  shell: {
    fire: { at: 0, life: 0.3, size: [2.5, 4], grow: [1, 1, 1], pink: [0, 0.52, 0.8], alpha: [1, 0.5] },
    bubble: { at: 0.1, life: 0.4, r: 7, alpha: [1.5, 0.5], tint: [1, 0.74, 0.16] },
    splat: { at: 0.05, life: 0.2, r: 0.147 * 22, grow: [1.545, 2.286, 2.345] },
    spikes: { n: 10, life: [0.15, 0.25], len: [2.24, 2.94], wid: [0.24, 1.1], mult: [[1, 1], [0.5, 8]] },
    puffs: { n: 5, at: 0.1, life: [0.35, 0.45], size: [2, 2.75] },
    streaks: [{ n: 20, r: 3.87, tint: PAINT_PAL.yellow, life: [0.2, 0.5] }, { n: 15, r: 2.75, tint: PAINT_PAL.teal, life: [0.2, 0.5] }],
    up: false, ends: 1,
  },
  bomblet: {
    fire: { at: 0.1, life: 0.45, size: [1.5, 2.25], grow: [0.8, 1.139, 1.15], pink: [0, 0.902, 0.557], alpha: [0.7, 0.5] },
    bubble: { at: 0.1, life: 0.25, r: 5.25, alpha: [1.5, 0.4], tint: [0.62, 0.92, 0.18] },
    splat: null,
    spikes: { n: 4, life: [0.1, 0.15], len: [1, 1.5], wid: [0.2, 1.1], mult: [[2, 1], [0.25, 8]] },
    puffs: null,
    streaks: [{ n: 10, r: 1.5, tint: PAINT_PAL.yellow, life: [0.35, 0.7] }, { n: 5, r: 0.93, tint: PAINT_PAL.teal, life: [0.2, 0.4] }],
    up: true, ends: 0.8,
  },
};
const BOOMBOT = { scale: 2.5, drop: 0.25, scanHalf: 17 * Math.PI / 180, scanM: 5.35 };
const RAZE_BLAST = {
  // Q_Blast_New: the orange ball (2.74 m across, 0.4 s), the AOE bubble (5.15 m, red, from 0.1 s), six spikes,
  // three grey puffs (1.75 to 2.25 m), three bursts of paint (18 at 3.04 m, 12 at 1.92 m, 17 at 0.68 m).
  satchel: {
    glow: { at: 0, life: 0.4, r: [1.2, 1.5], inner: [1, 0.95, 0.7], outer: [1, 0.55, 0.05], deep: [1, 0.22, 0], alpha: [1, 0.6, 0] },
    fire: null,
    bubble: { at: 0.1, life: 0.4, r: 5.149, alpha: [1, 0.724], tint: [0.99, 0.092, 0.131] },
    splat: null,
    spikes: { n: 6, life: [0.1, 0.15], len: [1.99, 2.55], wid: [0.22, 0.74], mult: [[1, 1], [0.6, 4]] },
    puffs: { n: 3, at: 0, life: [0.3, 0.5], size: [1.75, 2.25], ramp: [[0.45, 0.43, 0.43], [0.3, 0.3, 0.3], [0.19, 0.19, 0.19]], edge: [0.12, 0.11, 0.12] },
    streaks: [{ n: 18, r: 3.04, tint: PAINT_PAL.yellow, life: [0.2, 0.5] }, { n: 12, r: 1.92, tint: PAINT_PAL.pink, life: [0.2, 0.5] }, { n: 17, r: 0.68, tint: PAINT_PAL.teal, life: [0.2, 0.5] }],
    up: false, ends: 0.6,
  },
  // C_Blast_New: the white-hot ball (Glow_Fresnel, 0.3 s), the AOE bubble (6 m, magenta, 0.25 s from 0.1 s), nine
  // spikes, four puffs (orange-hot, then violet, then slate), 30 drops of paint 0.7 to 2.5 m out.
  bot: {
    glow: { at: 0, life: 0.3, r: [0.3, 1.4], inner: [1, 1, 1], outer: [1, 0.85, 0.6], deep: [1, 0.45, 0.1], alpha: [1, 0.5, 0] },
    fire: null,
    bubble: { at: 0.1, life: 0.25, r: 6, alpha: [1.2, 1], tint: [1, 0, 0.5] },
    splat: null,
    spikes: { n: 9, life: [0.15, 0.15], len: [0.99, 1.5], wid: [0.24, 0.6], mult: [[1, 1], [0.5, 6]] },
    puffs: { n: 4, at: 0, life: [0.4, 0.5], size: [1.5, 2], ramp: [[1, 0.5, 0.05], [0.257, 0.106, 0.576], [0.133, 0.161, 0.266]], edge: [0.1, 0.04, 0.16] },
    streaks: [{ n: 18, r: 2.5, tint: [1, 0.3, 0.05], life: [0.35, 0.65], at: 0 }, { n: 12, r: 0.9, tint: [1, 0.55, 0.1], life: [0.35, 0.65], at: 0 }],
    up: false, ends: 0.7,
  },
  // A Boom Bot that ran out of time (or was shot): a small flash and a puff where it stopped.
  fizzle: {
    glow: { at: 0, life: 0.2, r: [0.2, 0.6], inner: [1, 0.9, 0.7], outer: [1, 0.45, 0.05], deep: [0.6, 0.1, 0], alpha: [0.8, 0] },
    fire: null, bubble: null, splat: null, spikes: null,
    puffs: { n: 2, at: 0, life: [0.35, 0.45], size: [0.6, 0.8], spread: 0.3, rise: [0.1, 0.2], ramp: [[0.45, 0.43, 0.45], [0.3, 0.3, 0.32], [0.2, 0.2, 0.22]], edge: [0.1, 0.1, 0.12] },
    streaks: [], up: false, ends: 0.5,
  },
  // X_Blast_Variant13_Scalable: the shine, the CoreBlast dome (2.5 m, from 0.15 s for 0.55 s, dark red to pink),
  // the AOE bubble (4.5 m, 0.7 s from 0.3 s), the spikes (3.8 m), six dark puffs (2 to 4.5 m), three bursts of
  // paint (15 white at 3.5 m, 10 blue and 35 red at 2.5 m).
  rocket: {
    glow: { at: 0.02, life: 0.12, r: [0.5, 3.3], inner: [1, 1, 1], outer: [1, 0.9, 0.95], deep: [1, 0.5, 0.8], alpha: [1, 0.8, 0] },
    fire: { at: 0.15, life: 0.55, size: [2.5, 2.5], grow: [0.8, 1.144, 1.2], pink: [0.4, 1, 1], alpha: [1, 1, 0.6] },
    bubble: { at: 0.3, life: 0.7, r: 4.5, alpha: [1.5, 0.5], tint: [0.15, 1, 0.45] },
    splat: null,
    spikes: { n: 10, life: [0.1, 0.15], len: [2.75, 3.81], wid: [0.56, 1.02], mult: [[1, 1], [0.5, 8]] },
    puffs: { n: 6, at: 0.2, life: [0.55, 0.65], size: [2, 4.5], spread: 2.4, ramp: [[0.08, 0.07, 0.1], [0.36, 0.34, 0.4], [0.24, 0.22, 0.27]], edge: [0.04, 0.03, 0.05] },
    streaks: [{ n: 15, r: 3.5, tint: [1, 1, 1], life: [0.2, 0.8], at: 0.15 }, { n: 10, r: 2.5, tint: [0, 0.681, 1], life: [0.2, 0.8], at: 0.15 }, { n: 35, r: 2.5, tint: [1, 0, 0.159], life: [0.2, 0.8], at: 0.15 }],
    up: false, ends: 1.4,
  },
};

/** A flat fan on the floor, `half` either side of x, 1 long. */
function fanGeometry(half, n) {
  const g = new THREE.BufferGeometry(), pos = [0, 0, 0], idx = [];
  for (let i = 0; i <= n; i++) { const a = -half + 2 * half * i / n; pos.push(Math.cos(a), Math.sin(a), 0); }
  for (let i = 0; i < n; i++) idx.push(0, i + 1, i + 2);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

/** Raze's pools in `fx`, from the pack's models and textures (`assets`), and her draw by shape. */
export function createRaze(fx, assets) {
  const { untone, overlay } = fx;
  const tex = assets.tex, models = assets.models;

  /** A streamer through points, head first: the paint trail. Its colour by age (head, middle, tail), broken up by the clouds. */
  function streamerMaterial(clouds) {
    const m = overlay();
    const head = userData('head', 'vec3'), mid = userData('mid', 'vec3'), tail = userData('tail', 'vec3'), alpha = userData('alpha', 'float');
    const clock = userData('clock', 'float'), length = userData('length', 'float'), from = userData('from', 'float'), reach = userData('reach', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), age = clamp(from.add(st.x.mul(reach)), 0, 1), d = abs(st.y.mul(2).sub(1));
      const c = select(age.lessThan(0.5), mix(head, mid, age.mul(2)), mix(mid, tail, age.mul(2).sub(1)));
      // Trail7: the Clouds texture (Scale 1.5) running through it.
      const cloud = texture(clouds, vec2(st.x.mul(length).div(1.5).sub(clock.mul(0.4)), st.y.mul(0.7).add(0.15))).r;
      const across = smoothstep(0.5, 1, d).oneMinus();
      return vec4(untone(c), across.mul(min(cloud.mul(1.5).add(0.3), 1)).mul(age.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The CoreBoom sheet on the game's dome: white puffs edged in dark, here the paint's yellow edged in pink. */
  function fireballMaterial(sheet) {
    const m = overlay();
    const cell = userData('cell', 'vec4'), turn = userData('turn', 'vec2'), hot = userData('hot', 'vec3'), line = userData('line', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const q = meshUV().sub(0.5);
      const r = vec2(q.x.mul(turn.x).sub(q.y.mul(turn.y)), q.x.mul(turn.y).add(q.y.mul(turn.x))).add(0.5);
      const s = texture(sheet, cell.xy.add(clamp(r, 0.004, 0.996).mul(cell.zw)));
      return vec4(untone(mix(line, hot, s.r)), s.a.mul(alpha));
    })();
    return m;
  }
  /** Clay_AOE_Bubble: the Wraith cells three times round the cut dome, bright at its edge; the wave lights the edge first. */
  function bubbleMaterial(cells) {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), spin = userData('spin', 'float'), wave = userData('wave', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV();
      const cell = pow(texture(cells, vec2(st.x.mul(3).add(spin), st.y)).r, 2.2);
      const facing = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
      const rim = pow(facing.oneMinus(), 2);
      const top = smoothstep(0.79, 0.83, st.y).oneMinus();   // the cut at the top of the dome, softened
      const lit = clamp(cell.mul(0.3).add(rim.mul(wave).mul(0.6)), 0, 1);
      return vec4(untone(mix(tint, vec3(1, 0.96, 0.8), lit)), clamp(cell.mul(0.9).add(rim.mul(0.7)).add(rim.mul(wave)), 0, 1).mul(top).mul(alpha));
    })();
    return m;
  }
  /** Ring_Splat_Mat on the floor disc: eaten from the middle out as it ages, its edge broken by the cloud. */
  function splatMaterial(noise) {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), erode = userData('erode', 'float'), spin = userData('spin', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), v = st.y;
      const n = texture(noise, vec2(st.x.mul(3).add(spin), v.mul(0.6).add(spin.mul(0.37)))).a;
      const e = v.add(n.mul(0.3)).sub(erode);
      return vec4(untone(tint), smoothstep(0, 0.05, e).mul(smoothstep(0.86, 1, v).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** Smoke_Poof: the SharpCloud, hot at first and red at the end, dissolving through its own alpha. */
  function puffMaterial(cloud) {
    const m = overlay();
    const hot = userData('hot', 'vec3'), edge = userData('edge', 'vec3'), alpha = userData('alpha', 'float'), dissolve = userData('dissolve', 'float'), turn = userData('turn', 'vec2');
    m.colorNode = Fn(() => {
      const q = positionLocal.xy;
      const r = vec2(q.x.mul(turn.x).sub(q.y.mul(turn.y)), q.x.mul(turn.y).add(q.y.mul(turn.x))).mul(0.5).add(0.5);
      const s = texture(cloud, clamp(r, 0.002, 0.998));
      return vec4(untone(mix(edge, hot, s.r)), smoothstep(dissolve, dissolve.add(0.25), s.a).mul(0.8).mul(alpha));
    })();
    return m;
  }
  /** Splatter_SingleDot: a soft streak along its flight. */
  function streakMaterial() {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const d = positionLocal.xy.length();
      Discard(d.greaterThanEqual(1));
      return vec4(untone(mix(tint, vec3(1), smoothstep(0, 0.5, d).oneMinus().mul(0.45))), smoothstep(0.35, 1, d).oneMinus().mul(alpha));
    })();
    return m;
  }
  /** Searching_Boomba on the floor: the fan ahead of the bot (BoombaScan_Decal, alpha 0.25), its scan (ScanFade, 0.35) sweeping across, pink to orange. */
  function scanMaterial() {
    const m = overlay();
    const sweep = userData('sweep', 'float'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      const across = p.y.div(max(p.x, 0.001).mul(Math.tan(BOOMBOT.scanHalf)));   // -1 to 1 across the fan
      const off = across.sub(sweep).mul(3), line = off.mul(off).negate().exp();
      const tint = mix(vec3(1, 0, 0.837), vec3(1, 0.439, 0), across.mul(0.5).add(0.5));
      const edge = smoothstep(0.85, 1, abs(across)).mul(0.14);
      const a = float(0.035).add(line.mul(0.14)).add(edge.mul(0.6)).mul(smoothstep(0.45, 1, r).oneMinus()).mul(smoothstep(0.03, 0.2, r));
      return vec4(untone(mix(tint, vec3(1, 0.85, 0.7), line.mul(0.3))), a.mul(alpha));
    })();
    return m;
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  const v3 = () => new THREE.Vector3(), v2 = () => new THREE.Vector2(), v4 = () => new THREE.Vector4();
  const spikesLook = fx.spriteMaterial(tex.spikes, SHEETS.spikes[2]);
  fx.simplePool('spikes', fx.square, spikesLook, () => ({ cell: v4(), tint: v3(), alpha: 1 }));
  // Raze's grenade (AB_Clay_S0_4_Skelmesh): its colour, its occlusion in MRAE's blue.
  fx.modelPool('shell', models['paint-shell'].geometry, fx.modelMaterial(tex.clayDF, { occlusion: () => texture(tex.clayMRAE, meshUV()).b }));
  const trailGeometry = fx.keep(ribbonGeometry(24)), fanGeo = fx.keep(fanGeometry(BOOMBOT.scanHalf, 24));
  fx.simplePool('streamer', trailGeometry, streamerMaterial(tex.clouds), () => ({ head: v3(), mid: v3(), tail: v3(), alpha: 1, clock: 0, length: 1, from: 0, reach: 1 }));
  fx.simplePool('fireball', models['paint-sdome-mesh'].geometry, fireballMaterial(tex.coreBoom), () => ({ cell: v4(), turn: v2(), hot: v3(), line: v3(), alpha: 1 }));
  fx.simplePool('bubble', models['paint-sdome-cutout2-mesh'].geometry, bubbleMaterial(tex.cells92), () => ({ tint: v3(), alpha: 1, spin: 0, wave: 0 }));
  fx.simplePool('splat', models['paint-clay-topcylinder'].geometry, splatMaterial(tex.sharpCloud), () => ({ tint: v3(), alpha: 1, erode: 0, spin: 0 }));
  fx.simplePool('puff', fx.square, puffMaterial(tex.sharpCloud), () => ({ hot: v3(), edge: v3(), alpha: 1, dissolve: 0, turn: v2() }));
  fx.simplePool('streak', fx.square, streakMaterial(), () => ({ tint: v3(), alpha: 1 }));
  // Raze's Blast Pack (AB_Clay_S0_Q_Satchel_Skelmesh): its body, and its light's glass (SatchelGlass_MI, its tint).
  fx.modelPool('satchel', models['raze-satchel'].geometry, [
    fx.modelMaterial(tex.satchelDF, { occlusion: () => texture(tex.satchelAEM, meshUV()).r, glowMask: () => texture(tex.satchelAEM, meshUV()).g }),
    fx.tintMaterial([1, 0.948, 0.341])]);
  // The Boom Bot (AB_Clay_S0_E_Skelmesh, in its rest pose): its body, and its emissive section (Clay_S0_AbilityE_Emissive_MI).
  fx.modelPool('boombot', models['raze-boombot'].geometry, [
    fx.modelMaterial(tex.botDF, { occlusion: () => texture(tex.botMRAE, meshUV()).b }),
    fx.modelMaterial(tex.botDF, { glowMask: () => float(1) })]);
  fx.simplePool('scan', fanGeo, scanMaterial(), () => ({ sweep: 0, alpha: 1 }));

  const { take, place, glow, sprite, facingSquare, screenAngle, ribbon, grown, eyeRight, eyeUp } = fx;

  /** A streamer behind a thrown thing: what it left in the last `lifeMs`, up to `headT` (it stops where the thing went off). */
  function streamerBehind(o, start, headT, t, lifeMs, width, colours, alpha) {
    const tail = Math.max(start, o.track[0][0], t - lifeMs), span = headT - tail;
    if (span <= 10) return;
    const points = [], half = [];
    for (let i = 0; i <= 24; i++) {
      const back = headT - (i / 24) * span, at = trackAt(o.track, back);
      if (!at) return;
      points.push(at.p); half.push(width(back, (t - back) / lifeMs) / 2);
    }
    ribbon('streamer', points, half, { ...colours, alpha, clock: t / 1000, length: Math.hypot(...sub3(points[0], points[24])) + 0.5, from: (t - headT) / lifeMs, reach: span / lifeMs });
  }
  /** Raze's grenade or a bomblet in flight: the model rolling along its track, its blink, its trail. */
  function drawShell(o, start, end, t, scale, seed) {
    if (t < end) {
      const now = trackAt(o.track, t);
      if (!now) return;
      const grow = grown(0.16 * scale, 12, now.p, 8);
      let dir = Math.hypot(...now.d) > 0.5 ? now.d : null;
      for (let i = o.track.length - 1; !dir && i >= 0; i--) if (Math.hypot(...o.track[i].slice(4, 7)) > 0.5) dir = o.track[i].slice(4, 7);
      dir ||= [1, 0, 0];
      const flat = Math.hypot(dir[0], dir[1]);
      const X = flat > 1e-3 ? [dir[1] / flat, -dir[0] / flat, 0] : [1, 0, 0];   // it turns over about the level line across its path
      const turn = travelled(o, t) * 6 + rnd(seed, 3) * 6.283, [c, s] = [Math.cos(turn), Math.sin(turn)];
      const Z = [X[1] * s, -X[0] * s, c], Y = crossJ(X, Z), k = 0.01 * scale * grow;
      const at = add3(now.p, [0, 0, 0.06 * scale * (grow - 1)]);   // grown, it still rests on the floor
      place(take('shell'), axes(mul3(X, k), mul3(Y, k), mul3(Z, k), sub3(at, mul3(Z, 0.02 * scale * grow)))).userData.glow.set(0, 0, 0);
      // The blink: RedBlink and SingleGlow, a new one every 0.2 s fading as it goes.
      const blink = 1 - ((t - start) % 200) / 200;
      glow(at, 0.09 * 1.6 * grow, [1, 0.78, 0.4], [1, 0.42, 0.05], [0.95, 0.15, 0], 0.9 * blink);
    }
    // The trail: still there for its last second after the shell went off.
    const g = grown(0.2, 3, (trackAt(o.track, Math.min(t, end)) || { p: o.track[o.track.length - 1].slice(1, 4) }).p, 4);
    streamerBehind(o, start, Math.min(t, end), t, 1000, (back, age) => lerp(0.4, 0.15, clampJ((back - start) / 2900, 0, 1)) * lerp(0.4, 1, age) * scale * g,
      { head: PAINT_PAL.pink, mid: PAINT_PAL.yellow, tail: PAINT_PAL.green }, 0.9);
  }
  /** One of the blasts (`P`), `s` seconds after it went off at `at`. */
  function blast(at, s, P, seed) {
    if (s < 0 || s > P.ends) return;
    if (P.glow) {   // a ball of light (the satchel's Ball_Particle, the Boom Bot's Glow_Fresnel, the rocket's Shine)
      const G = P.glow, gl = (s - G.at) / G.life;
      if (gl >= 0 && gl < 1) glow(at, lerp(G.r[0], G.r[1], Math.sqrt(gl)), G.inner, G.outer, G.deep, curve(G.alpha, gl));
    }
    const F = P.fire, fl = F ? (s - F.at) / F.life : -1;
    if (fl >= 0 && fl < 1) {
      const k = curve(F.grow, fl) * 0.01, [h, r] = F.size, f = Math.min(15, Math.floor(fl * 16)), pink = curve(F.pink, fl), spin = rnd(seed, 200) * 6.283;
      const mesh = place(take('fireball'), axes([0, 0, h * k], [r * k, 0, 0], [0, r * k, 0], at));
      mesh.userData.cell.set((f % 4) / 4, Math.floor(f / 4) / 4, 0.25, 0.25); mesh.userData.turn.set(Math.cos(spin), Math.sin(spin));
      mesh.userData.hot.set(...[1, 0.86, 0.32].map((c, i) => lerp(c, [1, 0.5, 0.3][i], pink)));
      mesh.userData.line.set(...[1, 0.42, 0.08].map((c, i) => lerp(c, [0.88, 0.1, 0.38][i], pink)));
      mesh.userData.alpha = Math.min(1, 1.1 * curve(F.alpha, fl));
    }
    const B = P.bubble, bl = B ? (s - B.at) / B.life : -1;
    if (bl >= 0 && bl < 1) {
      const k = curve([0.678, 0.993, 1.005], bl) * B.r * 0.01;
      const mesh = place(take('bubble'), axes([0, 0, k], [k, 0, 0], [0, k, 0], at));
      mesh.userData.tint.set(...B.tint);
      Object.assign(mesh.userData, { alpha: 0.16 * curve(B.alpha, bl), spin: rnd(seed, 201), wave: Math.max(0, 1 - bl / 0.5) });
    }
    if (P.splat) {
      const S = P.splat, sl = (s - S.at) / S.life;
      if (sl >= 0 && sl < 1) {
        const k = curve(S.grow, sl) * 22 * 0.01, drop = 0.5 * 2.4 * (s - S.at) ** 2;   // Acceleration: down at 1.6 to 3.3 m/s²
        const mesh = place(take('splat'), axes([0, 0, k], [k, 0, 0], [0, k, 0], add3(at, [0, 0, -0.03 - drop])));
        mesh.userData.tint.set(...PAINT_PAL.pink.map((c, i) => lerp(c, [1, 0.75, 0.05][i], sl)));
        Object.assign(mesh.userData, { alpha: 0.85, erode: lerp(0, 0.75, sl), spin: rnd(seed, 202) });
      }
    }
    const K = P.spikes || { n: 0 }, up = [0, 0, 1];
    for (let i = 0; i < K.n; i++) {
      const sl = s / lerp(K.life[0], K.life[1], rnd(seed, 210 + i));
      if (sl >= 1) continue;
      const w = lerp(K.len[0], K.len[1], rnd(seed, 220 + i)) * lerp(K.mult[0][0], K.mult[1][0], sl) / 2;
      const h = lerp(K.wid[0], K.wid[1], rnd(seed, 230 + i)) * lerp(K.mult[0][1], K.mult[1][1], sl) / 2;
      const rot = rnd(seed, 240 + i) * 6.283, out = add3(mul3(eyeRight.toArray(), Math.cos(rot)), mul3(eyeUp.toArray(), Math.sin(rot)));
      const centre = add3(add3(at, mul3(out, w)), mul3(up, 0.75 * s));   // the pivot is the spike's broad end, at the blast
      sprite('spikes', [1, 0.86, 0.42].map((c, j) => lerp(c, [1, 0.48, 0.08][j], sl)), i % 3, centre, w, h, rot, 0.85 * (1 - sl * sl));
    }
    if (P.puffs) {
      const Q = P.puffs;
      for (let i = 0; i < Q.n; i++) {
        const pl = (s - Q.at) / lerp(Q.life[0], Q.life[1], rnd(seed, 250 + i));
        if (pl < 0 || pl >= 1) continue;
        const r = lerp(Q.size[0], Q.size[1], rnd(seed, 260 + i)) / 2 * curve([0.83, 1.697, 1.775], pl);
        const spread = Q.spread || 1.2, [rise, riseMore] = Q.rise || [0.3, 0.9];
        const centre = add3(at, [(rnd(seed, 270 + i) - 0.5) * spread, (rnd(seed, 280 + i) - 0.5) * spread, rise + rnd(seed, 290 + i) * riseMore]);
        const mesh = place(take('puff'), facingSquare(r, r, centre, 0, Math.min(r, 1.5 * rnd(seed, 300 + i))));
        const spin = rnd(seed, 310 + i) * 6.283;
        // Each blast's smoke has its own colours over its life (the paint's: hot yellow, orange, red).
        const [c0, c1, c2] = Q.ramp || [[1, 0.9, 0.55], [1, 0.5, 0.1], [0.6, 0.08, 0.1]];
        mesh.userData.turn.set(Math.cos(spin), Math.sin(spin));
        mesh.userData.hot.set(...(pl < 0.5 ? c0.map((c, j) => lerp(c, c1[j], pl * 2)) : c1.map((c, j) => lerp(c, c2[j], pl * 2 - 1))));
        mesh.userData.edge.set(...(Q.edge || [0.75, 0.05, 0.12]));
        Object.assign(mesh.userData, { alpha: 1, dissolve: clampJ(pl * 0.95, 0, 0.9) });
      }
    }
    P.streaks.forEach((G, gi) => {
      const fly = s - (G.at ?? 0.1);
      if (fly < 0) return;
      const travel = 16.47 / 5 * (1 - Math.exp(-5 * fly));
      for (let i = 0; i < G.n; i++) {
        const n = 400 + gi * 100 + i * 4, sl = fly / lerp(G.life[0], G.life[1], rnd(seed, n));
        if (sl >= 1) continue;
        const dir = normJ([rnd(seed, n + 1) - 0.5, rnd(seed, n + 2) - 0.5, P.up ? rnd(seed, n + 3) * 0.5 : rnd(seed, n + 3) - 0.5]);
        if (dir[2] < -0.15) continue;   // under the floor in the game too
        const size = lerp(0.085, 0.21, rnd(seed, n + 3));
        const mesh = place(take('streak'), facingSquare(size * curve([3.698, 1.709, 0], sl) / 2, size * curve([0.25, 0.803, 0], sl) / 2, add3(at, mul3(dir, G.r + travel)), screenAngle(dir), 0.1));
        mesh.userData.tint.set(...G.tint); mesh.userData.alpha = Math.min(1, curve([1.544, 1.36, 0.3], sl));
      }
    });
  }

  /** Paint Shells: the grenade's flight and blast, then each bomblet's. */
  function drawPaint(g, t, seed) {
    drawShell(g, g.launch, g.burst, t, 1.25, seed);
    blast(g.burstAt, (t - g.burst) / 1000, PAINT_BLAST.shell, seed);
    g.bomblets.forEach((b, i) => {
      const s = seed + 101 * (i + 1), start = b.track[0][0];
      if (t < start) return;
      drawShell(b, start, b.close, t, 1, s);
      blast(b.at, (t - b.close) / 1000, PAINT_BLAST.bomblet, s);
    });
  }
  /** Blast Pack: thrown (tumbling along its track, its light on), stuck where it stuck with its light blinking, then the blast. */
  function drawSatchel(g, t, seed) {
    const P = RAZE_BLAST.satchel, goes = g.blast, at = g.blastAt || g.at;
    const GLOW = [1, 0.35, 0];   // the emissive colour (1, 0.35, 0)
    if (t < goes) {
      let X, Y, Z, centre, grow, light;
      if (t < g.stuck) {
        const now = trackAt(g.track, Math.max(t, g.track[0][0]));
        if (!now) return;
        grow = grown(0.22, 12, now.p, 8);
        const moving = g.track.find(r => Math.hypot(r[4], r[5], r[6]) > 0.5) || [0, 0, 0, 0, 1, 0, 0];
        const dir = Math.hypot(...now.d) > 0.5 ? now.d : moving.slice(4, 7);
        const flat = Math.hypot(dir[0], dir[1]), ahead = flat > 1e-3 ? [dir[0] / flat, dir[1] / flat, 0] : [1, 0, 0];
        // It turns over as it flies, about the level line across its path.
        const turn = travelled(g, t) * 4 + rnd(seed, 3) * 6.283, c = Math.cos(turn), s = Math.sin(turn);
        X = add3(mul3(ahead, c), [0, 0, s]); Z = add3(mul3(ahead, -s), [0, 0, c]); Y = crossJ(X, Z);
        centre = now.p; light = 1;
        // FXC_Clay_Q_ProjectileLoop: a short orange streak behind it.
        streamerBehind(g, g.launch, t, t, 250, () => 0.08 * grow, { head: [1, 0.75, 0.3], mid: [1, 0.35, 0.05], tail: [0.9, 0.15, 0.3] }, 0.8);
      } else {
        // Stuck: its X out of the surface, its length along the way it came in.
        const n = normJ(g.normal), last = [...g.track].reverse().find(r => Math.hypot(r[4], r[5], r[6]) > 0.5);
        const din = last ? last.slice(4, 7) : [1, 0, 0];
        let along = sub3(din, mul3(n, din[0] * n[0] + din[1] * n[1] + din[2] * n[2]));
        along = Math.hypot(...along) > 1e-3 ? normJ(along) : normJ(Math.abs(n[2]) < 0.9 ? crossJ(n, [0, 0, 1]) : [1, 0, 0]);
        grow = grown(0.22, 12, g.at, 8);
        X = n; Z = along; Y = crossJ(X, Z);
        centre = add3(g.at, mul3(n, 0.026 * grow));   // its back (2.6 cm behind its middle) on what it stuck to
        light = 1 - ((t - g.stuck) % 250) / 250;   // blinking while it waits
      }
      const k = 0.01 * grow;
      const mesh = place(take('satchel'), axes(mul3(X, k), mul3(Y, k), mul3(Z, k), centre));
      mesh.userData.glow.set(...GLOW.map(c => c * (0.5 + 1.5 * light)));
      // The light (a point light 80 cm across in the game): a small glow on its glass, not over the satchel.
      glow(add3(centre, add3(mul3(X, 4 * k + 0.01), mul3(Z, 0.5 * k))), 0.045 * grow, [1, 0.8, 0.5], [1, 0.5, 0.05], [1, 0.2, 0], 0.55 * light);
      return;
    }
    blast(at, (t - goes) / 1000, P, seed);
  }
  /** Boom Bot: rolling along its drive with its eye and its search ahead; then its blast (or a puff when it ran out). */
  function drawBoomBot(g, t, seed) {
    const P = g.end === 'blast' ? RAZE_BLAST.bot : RAZE_BLAST.fizzle;
    if (t >= g.close) { blast(g.endAt, (t - g.close) / 1000, P, seed); return; }
    const now = trackAt(g.track, Math.max(t, g.track[0][0]));
    if (!now) return;
    const up = [0, 0, 1], f = Math.hypot(now.d[0], now.d[1]) > 0.1 ? normJ([now.d[0], now.d[1], 0]) : [1, 0, 0], side = crossJ(f, up);
    const grow = grown(0.5, 14, now.p, 5), born = easeOut3((t - g.open) / 250), k = 0.01 * BOOMBOT.scale * grow * lerp(0.4, 1, born);
    const base = add3(now.p, [0, 0, -BOOMBOT.drop]);   // grown, it stays on its wheels
    const pulse = 0.75 + 0.25 * Math.sin((t - g.open) / 1000 * 6 * Math.PI);
    place(take('boombot'), axes(mul3(f, k), mul3(side, k), mul3(up, k), base)).userData.glow.set(1.4 * pulse, 0.43 * pulse, 0);
    // Its eye (Body_Eye: 7.5 cm ahead, 10.4 cm up in the mesh) and Searching_Boomba's glow on it (11, 2, 0.1).
    glow(add3(base, add3(mul3(f, 7.5 * k + 0.03), mul3(up, 10.4 * k))), 0.1 * grow, [1, 0.92, 0.75], [1, 0.45, 0.05], [0.85, 0.12, 0], 0.85 * pulse);
    const L = BOOMBOT.scanM * lerp(0.3, 1, born);
    const scan = place(take('scan'), axes(mul3(f, L), mul3(side, L), up, add3(base, [0, 0, 0.04])));
    Object.assign(scan.userData, { sweep: Math.sin((t - g.open) / 1000 * 3 * Math.PI), alpha: born });
  }
  /** Showstopper: the rocket's head, its trail and smoke, then the blast where it hit. */
  function drawRocket(g, t, seed) {
    const P = RAZE_BLAST.rocket;
    const head = Math.min(t, g.hit), now = trackAt(g.track, Math.max(head, g.track[0][0]));
    if (!now) return;
    const grow = grown(0.5, 12, now.p, 6);
    // Ult_Trail: Trail4, 50 cm wide, each piece living 0.6 s, pink, then green, then yellow.
    streamerBehind(g, g.launch, head, t, 600, (back, age) => 0.5 * lerp(1, 0.55, age) * grow, { head: [1, 0.15, 0.95], mid: [0.3, 1, 0.15], tail: [0.6, 1, 0.05] }, 0.95);
    // Its smoke: a grey puff left every 60 ms, each living 0.5 s.
    for (let k = Math.ceil(g.launch / 60) * 60; k < head; k += 60) {
      const pl = (t - k) / 500, p = trackAt(g.track, Math.max(k, g.track[0][0]));
      if (pl < 0 || pl >= 1 || !p) continue;
      const r = lerp(0.2, 0.6, Math.sqrt(pl)) * grow, spin = rnd(seed, k) * 6.283;
      const mesh = place(take('puff'), facingSquare(r, r, p.p, 0, r * 0.3));
      mesh.userData.turn.set(Math.cos(spin), Math.sin(spin));
      mesh.userData.hot.set(0.62, 0.6, 0.64); mesh.userData.edge.set(0.32, 0.3, 0.35);
      Object.assign(mesh.userData, { alpha: 0.7 * (1 - pl), dissolve: pl * 0.8 });
    }
    if (t < g.hit) {
      const ang = screenAngle(now.d);
      glow(now.p, 0.26 * grow, [1, 1, 1], [1, 0.4, 0.85], [0.7, 0.05, 0.5], 0.9);
      const body = place(take('streak'), facingSquare(0.45 * grow, 0.13 * grow, sub3(now.p, mul3(now.d, 0.15 * grow)), ang, 0.1));
      body.userData.tint.set(1, 0.6, 0.92); body.userData.alpha = 1;
      glow(now.p, 0.5 * grow, [1, 1, 1], [1, 0.85, 0.95], [1, 0.5, 0.8], 0.35 * (1 - ((t - g.launch) % 100) / 100));   // Shine, every 0.1 s
      return;
    }
    blast(g.hitAt, (t - g.hit) / 1000, P, seed);
  }

  const draws = { paint: drawPaint, satchel: drawSatchel, boombot: drawBoomBot, rocket: drawRocket };
  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      draws[shape.kind]?.(shape, t, seedOf(`effect:${shape.effect}`));
    },
    /** Her streamer behind a thrown thing, for the others' trails in the same look (Cypher's cage device, Reyna's Leer). */
    streamerBehind,
  };
}
