// Sova in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Shock Bolt, Recon Bolt, Owl Drone and
// Hunter's Fury (C:\Claude-tools\map-3d\index.html, passed 2026-12-09), drawn from the shapes sovaShapes.ts
// makes out of the replay file. The game's own models and textures come from the abilities pack; the
// effects round them are rebuilt from the game's numbers, as the page does:
//
// Shock Bolt: the bolt (ABCS_Hunter_S0_Arrow_Skelmesh, its emissive section in the team's colour) along its
// flight with Hunter_4_TeslaTrail_VFX, a flash where it bounces (Hunter_4_Ricochet), 0.4 s armed where it
// lands (Hunter_4_AOE_Radius_VFX), then the blast (Hunter_4_AOE_Revised_Vfx), from the Shock Dart prototype.
// Recon Bolt: Hunter_Q_FX_Base, two Hunter_Q_FX_Rotate fins and two Hunter_Q_FX_Shell halves 1.2 cm either side,
// in HunterBow_S0's colours (the enemy's HunterBow_S0_Foe) with Hunter_Q_Emissive's light; in flight a helix of
// light round its path (Hunter_Q_SonarTrail_VFX). Stuck, the pieces stand 25 cm out of the surface (the
// SonarBolt's +X), the fins opening and turning. Each ping sends the wave: Hunter_GridCylinder_v2 grown to 30 m in
// 1.875 s, 0.4 as tall as wide. The game draws it where the map hides it (its ReverseDepthTest material), so it
// shows where it cuts the walls and floors: here the map's own shader lights that line (the stage's sonar).
// Owl Drone: AB_Hunter_S0_E_Skelmesh in its rest pose, turned where Sova looks through it (its body takes some
// of the pitch), its two propellers (Hunter_C_PropellerCylinder in the blur texture, Hunter_C_PropellerRing), its
// eye lit; its dart shoots from the drone to the enemy it hit, rides them and pings at 1.6 s and 1.2 s later; a
// drone that ends bursts, larger when it was shot down.
// Hunter's Fury: each shot charges 1.0 s (the aim laser, Ult_Width_Telegraph as a plain tube as wide as the
// shot, the bow gathering its light, rings round the laser) and fires Hunter_X_3P_2_VFX: the beam 66 m long
// (Hunter_Ult_Beam_1, widening and fading in 1.0 s), a hotter core for 0.5 s, the lightning at the bow;
// fainter where the map hides it (it goes through). The enemy's beam is the game's FOE red.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec3, vec4, float, mix, smoothstep, max, dot, normalize, abs, pow, sin,
  positionLocal, positionWorld, normalLocal, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import {
  add3, sub3, mul3, crossJ, normJ, axes, lerp, curve, rnd, seedOf, easeOut3, trackAt, SHEETS, FADE_IN_OUT,
  unrealAxes, relAxes, frameAlong,
} from './fx.js';

/** The pack's models Sova needs, and the textures by role. */
export const SOVA_MODELS = ['arrow', 'recon-base', 'recon-rotate', 'recon-shell', 'owl-drone', 'drone-prop-cyl', 'drone-prop-ring', 'fury-beam', 'fury-ring'];
export const SOVA_ROLES = ['bowDF', 'bowMRAS', 'bowEM', 'bowFoeDF', 'owlDF', 'owlMRAE', 'propBlur', 'spark', 'arm', 'loop', 'branch'];
/** The shapes' kinds Sova draws. */
export const SOVA_KINDS = ['bolt', 'recon', 'drone', 'fury'];

const SHOCK = { armMs: 400, blastMs: 450 };
/** The Shock Dart prototype's colours, each side: core, hot, main, deep. */
const SHOCK_PAL = Object.fromEntries(Object.entries({ ally: ['F2FAFF', '8FD0FF', '2F7DFF', '1247E6'], enemy: ['FFF5F2', 'FF9C8F', 'FF3D2E', 'C81414'] })
  .map(([k, list]) => [k, list.map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255))]));
const RECON = { reach: 30, waveMs: 1875, tall: 0.4, fin: 0.02, shell: 0.012, trailMs: 350 };
const RECON_GLOW = { ally: [0.004, 0.2, 3], enemy: [3, 0.02, 0] };    // Hunter_Q_Emissive_MI (10, 500, 10000), _Enemy (10000, 2, 0)
const RECON_WAVE = { ally: [0.25, 0.65, 1], enemy: [1, 0.07, 0.03] };  // the team's blue; ReverseDepthTest_Enemy_Hit (10, 0.17, 0), red
const OWL = { scale: 1, turbines: [[7.21, -17.97, -1.83], [7.21, 17.97, -1.83]], eye: [4.3, 0, -11.2], shotMs: 250 };   // mesh cm: +X up, -Z ahead
const FURY = { reach: 66, radius: 1.76, chargeMs: 1000, beamMs: 1000, coreMs: 500 };
const FURY_FOE = { a: [1, 0.5, 0.5], b: [1, 0.05, 0.05] };   // Ult_Beam_Inst_FOE: ColorA, ColorB (the enemy's beam is red)
/** SizeMultiplyLife across the beam: the game's first steps (0, 0.536, 1.032, 1.363 in the first tenth), then slower. */
const furyWiden = f => (f * 31 < 3 ? curve([0, 0.536, 1.032, 1.363], f * 31 / 3) : 1.363 + 0.55 * (1 - Math.exp(-(f * 31 - 3) / 9)));

/** Where a path [t, x, y, z] is at `t`, held at its ends. */
function pathAt(path, t) {
  let lo = 0, hi = path.length - 1;
  if (t <= path[0][0]) return path[0].slice(1, 4);
  if (t >= path[hi][0]) return path[hi].slice(1, 4);
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
  const a = path[lo], b = path[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(k => lerp(a[k], b[k], f));
}
/** Where Sova looks through the drone at `t`: [yaw, pitch], the yaw the short way round. */
function lookAt(g, t) {
  const rows = g.look;
  if (t <= rows[0][0]) return [rows[0][1], rows[0][2]];
  let lo = 0, hi = rows.length - 1;
  if (t >= rows[hi][0]) return [rows[hi][1], rows[hi][2]];
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid; }
  const a = rows[lo], b = rows[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [a[1] + ((((b[1] - a[1]) % 360) + 540) % 360 - 180) * f, lerp(a[2], b[2], f)];
}
/** Sova's eyes and aim at a time of the Fury: its rows [t, x, y, z, yaw, pitch]. */
function furyAim(g, t) {
  const rows = g.aim;
  if (!rows?.length) return null;
  let a = rows[0], b = rows[0], f = 0;
  if (t >= rows[rows.length - 1][0]) a = b = rows[rows.length - 1];
  else if (t > rows[0][0]) {
    let lo = 0, hi = rows.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid; }
    a = rows[lo]; b = rows[lo + 1]; f = (t - a[0]) / (b[0] - a[0]);
  }
  const yaw = a[4] + ((((b[4] - a[4]) % 360) + 540) % 360 - 180) * f, pitch = lerp(a[5], b[5], f);
  return { eye: [1, 2, 3].map(k => lerp(a[k], b[k], f)), dir: unrealAxes([pitch, yaw, 0])[0] };
}
const furyBow = aim => add3(add3(aim.eye, mul3(aim.dir, 0.45)), [0, 0, -0.12]);

/**
 * Sova's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. `sonar(wave)`
 * hands a Recon Bolt's wave to the stage, which draws it on the map this frame.
 */
export function createSova(fx, assets, sonar) {
  const { untoneHeld, overlay, grown, glow, sprite, ball, arm, ribbon, place, take, placeModel, screenAngle, eyeAt } = fx;
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();

  // ── The materials the page made for Sova ───────────────────────────────────
  function propMaterial(blur) {
    const m = overlay();
    const tint = userData('tint', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const k = texture(blur, meshUV()).r;
      return vec4(untoneHeld(mix(tint, hot, k)), k.mul(alpha));
    })();
    return m;
  }
  function furyBeamMaterial(hidden) {
    const m = overlay();
    if (hidden) m.depthFunc = THREE.GreaterDepth;
    const core = userData('core', 'vec3'), main = userData('main', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      // How square on the eye the beam's round side is, from its own radius (as wide in both directions across).
      const radial = normalize(modelWorldMatrix.mul(vec4(0, positionLocal.y, positionLocal.z, 0)).xyz);
      const facing = abs(dot(radial, normalize(cameraPosition.sub(positionWorld))));
      const along = positionLocal.x.div(176.2);
      const ends = smoothstep(0, 0.006, along).mul(smoothstep(0.92, 1, along).oneMinus());
      return vec4(untoneHeld(mix(main, core, pow(facing, 6))), facing.mul(0.55).add(0.05).mul(ends).mul(alpha).mul(hidden ? 0.5 : 1));
    })();
    return m;
  }
  function furyTelegraphMaterial(hidden) {
    const m = overlay();
    if (hidden) m.depthFunc = THREE.GreaterDepth;
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      Discard(abs(normalLocal.z).greaterThan(0.5));   // the tube only, not its top
      const radial = normalize(modelWorldMatrix.mul(vec4(positionLocal.x, positionLocal.y, 0, 0)).xyz);
      const facing = abs(dot(radial, normalize(cameraPosition.sub(positionWorld))));
      const along = positionLocal.z;
      const run = sin(along.mul(140).sub(clock.mul(18))).mul(0.5).add(0.5);
      const edge = pow(facing.oneMinus(), 1.5);
      const ends = smoothstep(0, 0.004, along).mul(smoothstep(0.9, 1, along).oneMinus());
      return vec4(untoneHeld(mix(tint, vec3(1), edge.mul(0.3))), edge.mul(0.45).add(0.015).add(run.mul(0.03)).mul(ends).mul(alpha).mul(hidden ? 0.6 : 1));
    })();
    return m;
  }
  // The drone's cyan lights: AB_Hunter_S0's MRAE has no emissive mask, so what glows is what the albedo paints as a
  // cyan light: where its blue stands well above its red (as Cypher's devices on the page).
  const cyanLights = df => () => { const c = texture(df, meshUV()).rgb; return smoothstep(0.12, 0.35, c.b.sub(c.r)).mul(c.b); };

  // ── The pools ─────────────────────────────────────────────────────────────
  const bowBody = fx.modelMaterial(tex.bowDF, { occlusion: () => texture(tex.bowMRAS, meshUV()).b });
  const bowGlow = fx.modelMaterial(tex.bowDF, { glowMask: () => texture(tex.bowEM, meshUV()).r });
  fx.modelPool('arrow', models.arrow.geometry, [bowBody, bowGlow]);
  for (const sheet of ['spark', 'arm', 'loop', 'branch']) {
    fx.simplePool(sheet, fx.square, fx.spriteMaterial(tex[sheet], SHEETS[sheet][2]), () => ({ cell: v4(), tint: v3(), alpha: 1 }));
  }
  for (const [foe, df] of [['', tex.bowDF], ['Foe', tex.bowFoeDF]]) {
    const body = fx.modelMaterial(df, { occlusion: () => texture(tex.bowMRAS, meshUV()).b }), lit = fx.modelMaterial(df, { glowMask: () => float(1) });
    fx.modelPool('reconBase' + foe, models['recon-base'].geometry, [body, lit]);
    fx.modelPool('reconFin' + foe, models['recon-rotate'].geometry, [body, lit]);
    fx.modelPool('reconShell' + foe, models['recon-shell'].geometry, body);
  }
  fx.modelPool('owl', models['owl-drone'].geometry,
    fx.modelMaterial(tex.owlDF, { occlusion: () => mix(float(1), texture(tex.owlMRAE, meshUV()).b, 0.5), glowMask: cyanLights(tex.owlDF) }));
  fx.simplePool('owlProp', models['drone-prop-cyl'].geometry, propMaterial(tex.propBlur), () => ({ tint: v3(), hot: v3(), alpha: 1 }));
  const ringLook = fx.tintGlowMaterial();
  fx.simplePool('owlRing', models['drone-prop-ring'].geometry, ringLook, () => ({ tint: v3(), alpha: 1 }));
  fx.simplePool('furyCore', models['fury-beam'].geometry, furyBeamMaterial(false), () => ({ core: v3(), main: v3(), alpha: 1 }));
  fx.simplePool('furyCoreHidden', models['fury-beam'].geometry, furyBeamMaterial(true), () => ({ core: v3(), main: v3(), alpha: 1 }));
  fx.simplePool('furyTele', fx.cylinder, furyTelegraphMaterial(false), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  fx.simplePool('furyTeleHidden', fx.cylinder, furyTelegraphMaterial(true), () => ({ tint: v3(), alpha: 1, clock: 0 }));
  fx.simplePool('furyRing', models['fury-ring'].geometry, ringLook, () => ({ tint: v3(), alpha: 1 }));

  // ── Shock Bolt ────────────────────────────────────────────────────────────
  /** Sova's bolt, its tip at `tip`, flying along `dir`; the model is 77 cm long, drawn up to `grow` times that. */
  function drawArrow(tip, dir, grow, light) {
    const x = normJ(dir);
    let z = sub3([0, 0, 1], mul3(x, x[2]));
    z = Math.hypot(...z) < 1e-3 ? [1, 0, 0] : normJ(z);
    const y = crossJ(x, z), s = 0.01 * grow;   // x, then y = x × z: Unreal's hand, as the map's mirror wants
    const mesh = place(take('arrow'), axes(mul3(x, s), mul3(y, s), mul3(z, s), sub3(tip, mul3(x, 0.769 * grow))));
    mesh.userData.glow.set(...light);
  }
  /** The Shock Bolt: its flight with the Tesla trail, the flash where it bounces, 0.4 s armed where it lands, then the blast. */
  function drawBolt(g, t, seed) {
    const enemy = g.side === 'enemy', [CORE, HOT, MAIN, DEEP] = SHOCK_PAL[enemy ? 'enemy' : 'ally'];
    // Emissive_ColorMult 0.5, 25, 250 on the bolt; the enemy's as the FOE effects (10, 0.2, 0.1).
    const light = enemy ? [2.5, 0.05, 0.025] : [0.005, 0.25, 2.5];
    for (const [bt, ...at] of g.bounces) {   // Hunter_4_Ricochet: a soft flash 5 m across, 5 to 7 branches
      const since = (t - bt) / 1000;
      if (since < 0 || since >= 0.45) continue;
      glow(at, 2.5, HOT, MAIN, DEEP, 0.8 * (1 - since / 0.35));
      const count = 5 + Math.floor(rnd(seed, 40) * 3);
      for (let i = 0; i < count; i++) {
        const life = lerp(0.15, 0.45, rnd(seed, 50 + i));
        if (since >= life) continue;
        const dir = normJ([rnd(seed, 60 + i) - 0.5, rnd(seed, 61 + i) - 0.5, rnd(seed, 62 + i) * 0.6]);
        const len = lerp(0.6, 1, rnd(seed, 70 + i)) * 1.6, wid = lerp(0.1, 0.25, rnd(seed, 80 + i)) * 3;
        sprite('branch', i % 2 ? CORE : HOT, rnd(seed, 90 + i) * 4, add3(at, mul3(dir, 0.3 + 1.6 * since / life)), len / 2, wid / 2, screenAngle(dir), 1 - since / life);
      }
    }
    if (t < g.landed) {
      // The bundle's launch can come a few ms before the replay's first sample of the flight: hold it there till then.
      const now = trackAt(g.track, Math.max(t, g.track[0][0])), ts = (t - g.launch) / 1000;
      const grow = grown(0.77, 26, now.p, 5);
      drawArrow(now.p, now.d, grow, light);
      // Hunter_4_TeslaTrail_VFX: a ribbon 20 cm wide that lives 0.4 s, redrawn jagged 25 times a second. It
      // starts behind the bolt's tail, so the ribbon does not lie over the model.
      let behind = 0;
      while (behind < 150 && Math.hypot(...sub3((trackAt(g.track, t - behind) || now).p, now.p)) < 0.77 * grow) behind += 5;
      const jag = Math.floor(ts * 25), span = Math.max(Math.min(0.4, ts) * 1000 - behind, 0), points = [], half = [], eye = eyeAt();
      for (let i = 0; i <= 16; i++) {
        const back = trackAt(g.track, t - behind - (i / 16) * span) || now;
        const side = normJ(crossJ(back.d, sub3(eye, back.p)));
        points.push(add3(back.p, mul3(side, (rnd(seed + jag, i) - 0.5) * 0.26 * Math.min(1, i / 3) * grow)));
        half.push(0.13 * grow * (1 - 0.6 * i / 17));
      }
      ribbon('trail', points, half, { core: CORE, hot: HOT, main: MAIN, alpha: 1 });
      const ang = screenAngle(now.d);
      for (let i = 0; i < 2; i++) sprite('loop', i ? HOT : MAIN, ts * 28 + i * 4, add3(now.p, mul3(now.d, -(0.35 + i * 0.3) * grow)), 0.45 * grow, 0.28 * grow, ang + (i ? 0.5 : -0.4), 0.45);
      // The prototype's 55 cm glow hid the bolt under it; here it is the tip's.
      glow(now.p, 0.25 * grow, CORE, MAIN, DEEP, 0.85);
      return;
    }
    const age = t - g.landed, at = g.blast, last = g.track[g.track.length - 1];
    if (age < SHOCK.armMs) {
      // Armed: the bolt in the floor, Hunter_4_AOE_Radius_VFX showing the radius it will reach, the core swelling.
      const p = age / SHOCK.armMs * 0.8;
      drawArrow(at, last.slice(4, 7), grown(0.77, 26, at, 5), light);
      ball(at, 4.06, MAIN, HOT, 0.55 * curve(FADE_IN_OUT, p));
      glow(at, 0.3 * (1 + 5 * Math.pow(p, 1.2)) * 1.6, CORE, MAIN, DEEP, 0.9);
      const w = 0.5 * (1 + 3 * p), rot = rnd(seed, 1) * 6.283;
      sprite('spark', MAIN, p * 16, at, w * 1.15, w * 1.15, rot, 0.9);
      sprite('spark', CORE, p * 16, at, w, w, rot, 1);
      return;
    }
    // Hunter_4_AOE_Revised_Vfx: white first frames, two glowing balls, the 4.03 m blast ball, three arms, the spark, the shell.
    const bt = (age - SHOCK.armMs) / 1000;
    glow(at, 3, CORE, HOT, DEEP, 1 - bt / 0.07);
    const q = bt / 0.3;
    if (q < 1) {
      const a = curve([1, 0.423, 0.1, 0], q);
      glow(at, 2.43 * (1 + 0.6 * q), HOT, MAIN, DEEP, a * 0.75);
      glow(at, 0.99 * (1 + 0.6 * q) * 1.4, CORE, HOT, DEEP, a);
    }
    const s = (bt - 0.1) / 0.2;
    if (s >= 0 && s < 1) ball(at, 4.03 * curve([0.98, 1.036, 1.02], s), MAIN, HOT, curve(FADE_IN_OUT, s));
    const a = bt / 0.325;
    if (a < 1) for (let i = 0; i < 3; i++) {   // in the game they stand 4.5 m tall on the ball
      const lean = (rnd(seed, 10 + i) - 0.5) * 1.3, frame = ((rnd(seed, 20 + i) + a * 0.55) % 1) * 21, alpha = Math.min(1, 1.2 * (1 - a));
      arm(at, 1.96, 4.2, lean, a < 0.5 ? MAIN : DEEP, frame, alpha);
      arm(at, 1.87, 4.1, lean, MAIN, frame, alpha * 0.8);
      arm(at, 1.78, 4.0, lean, a < 0.45 ? CORE : HOT, frame, alpha);
    }
    const f = bt / 0.4;
    if (f < 1) {
      const w = 0.545 * (2 + 2 * f), rot = rnd(seed, 2) * 6.283;
      sprite('spark', MAIN, f * 16, at, w * 1.12, w * 1.12, rot, 1 - f * 0.5);
      sprite('spark', CORE, f * 16, at, w, w, rot, 1);
    }
    const d = (bt - 0.15) / 0.275;
    if (d >= 0 && d < 1) ball(at, 4, DEEP, HOT, 0.55 * (1 - d / 0.45));
  }

  // ── Recon Bolt ────────────────────────────────────────────────────────────
  /** The bolt's pieces round `at`, its axes `frame` (x along the bolt), the fins turned by `spin` and opened by `open`. */
  function reconBolt(side, frame, at, grow, spin, open, light) {
    const foe = side === 'enemy' ? 'Foe' : '', s = 0.01 * grow, [x, y, z] = frame;
    placeModel('reconBase' + foe, frame, s, at).userData.glow.set(...light);
    for (const k of [0, 1]) {
      const roll = spin + k * Math.PI, c = Math.cos(roll), sn = Math.sin(roll);
      const fy = add3(mul3(y, c), mul3(z, sn)), fz = sub3(mul3(z, c), mul3(y, sn));
      placeModel('reconFin' + foe, [x, fy, fz], s * (0.75 + 0.35 * open), add3(at, mul3(fy, -(RECON.fin + 0.025 * open) * grow))).userData.glow.set(...mul3(light, 0.6 + 0.6 * open));
    }
    for (const k of [1, -1]) {
      placeModel('reconShell' + foe, [x, mul3(y, k), z], s, add3(at, mul3(y, k * (RECON.shell + 0.03 * open) * grow))).userData.glow.set(...mul3(light, 0.3));
    }
  }
  /** The Recon Bolt: its flight with the helix trail, the flash where it bounces, stuck in its surface, and its waves. */
  function drawRecon(g, t, seed, key) {
    const side = g.side, [CORE, HOT, MAIN, DEEP] = SHOCK_PAL[side], light = RECON_GLOW[side];
    for (const [bt, ...at] of g.bounces) {   // Hunter_Q_SonarBoltRicochet: a short flash
      const since = (t - bt) / 1000;
      if (since >= 0 && since < 0.3) glow(at, 1.2, HOT, MAIN, DEEP, 0.7 * (1 - since / 0.3));
    }
    if (t < g.stuck) {
      const now = trackAt(g.track, Math.max(t, g.track[0][0]));
      const grow = grown(0.28, 14, now.p, 6), frame = frameAlong(now.d);
      reconBolt(side, frame, now.p, grow, t / 1000 * 14, 0, light);
      // Hunter_Q_SonarTrail_VFX (HelixTrail): two strands of light turning round the path behind it.
      const span = Math.min(RECON.trailMs, t - g.launch);
      for (const phase of [0, Math.PI]) {
        const points = [], half = [];
        for (let i = 0; i <= 16; i++) {
          const at = t - (i / 16) * span, back = trackAt(g.track, Math.max(at, g.track[0][0])) || now;
          const [, by, bz] = frameAlong(back.d), a = at / 1000 * 50 + phase, r = 0.1 * grow * Math.min(1, 0.2 + i / 3);
          points.push(add3(back.p, add3(mul3(by, Math.cos(a) * r), mul3(bz, Math.sin(a) * r))));
          half.push(0.02 * grow * (1 - 0.7 * i / 16));
        }
        ribbon('trail', points, half, { core: CORE, hot: HOT, main: MAIN, alpha: 0.9 });
      }
      glow(now.p, 0.08 * grow, CORE, MAIN, DEEP, 0.8);
    } else if (t < g.gone) {
      const n = g.normal, grow = grown(0.28, 14, g.at, 5), since = (t - g.stuck) / 1000, open = easeOut3(since / 0.35);
      const frame = frameAlong(mul3(n, -1), Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]);
      // Its middle 25 cm out, its tip (15 cm ahead of the middle) kept off the surface as it is drawn larger.
      reconBolt(side, frame, add3(g.at, mul3(n, 0.1 + 0.155 * grow)), grow, since * (2 + 6 * open), open, light);
      // Its light beats faster as the next ping comes.
      const next = g.pings.find(p => p.t > t), beat = next ? 0.5 + 0.5 * Math.cos(Math.PI * 2 * (next.t - t) / Math.max(120, (next.t - t) / 2)) : 0.5;
      glow(add3(g.at, mul3(n, 0.1 + 0.155 * grow)), (0.07 + 0.04 * beat) * grow, CORE, MAIN, DEEP, (0.45 + 0.35 * beat) * open);
    }
    for (const p of g.pings) {
      const age = t - p.t;
      if (age < 0 || age >= RECON.waveMs) continue;
      const f = age / RECON.waveMs, r = Math.max(RECON.reach * f, 0.05), fade = Math.min(1, age / 80) * (1 - Math.pow(f, 2.5));
      // The wave is lit on the map's own surfaces (the stage's sonar), seen from the bolt 30 cm off its wall.
      sonar?.({ key, at: p.at, r, tint: RECON_WAVE[side], strength: fade, eye: add3(g.at, mul3(g.normal, 0.3)) });
      if (age < 300) glow(p.at, 0.9 * grown(0.28, 14, p.at, 5), CORE, MAIN, DEEP, 1 - age / 300);
    }
  }

  // ── Owl Drone ─────────────────────────────────────────────────────────────
  function drawOwlDart(d, t, [CORE, HOT, MAIN, DEEP]) {
    if (t < d.hit || t >= d.close) return;
    const p = d.onEnemy && d.path ? add3(pathAt(d.path, t), d.offset) : d.at;
    const grow = grown(0.1, 8, p, 6), since = t - d.hit;
    if (since < OWL.shotMs) {   // the shot: a streak from the drone to where it stuck
      const points = [], half = [], length = Math.hypot(...sub3(p, d.from));
      for (let i = 0; i <= 24; i++) { const q = add3(d.from, mul3(sub3(p, d.from), i / 24)); points.push(q); half.push(0.03 * grown(0.024, 2.5, q, 60)); }
      ribbon('beam', points, half, { core: CORE, main: MAIN, hot: [0, 0, 0], alpha: 1 - since / OWL.shotMs, clock: t / 1000, length });
    }
    glow(p, 0.08 * grow, CORE, MAIN, DEEP, 0.9);
    for (const k of d.pings) {
      const age = (t - k) / 600;
      if (age < 0 || age >= 1) continue;
      ball(p, lerp(0.2, 1.6, easeOut3(age)), MAIN, HOT, 0.3 * (1 - age));
      glow(p, 0.3 * grow, CORE, MAIN, DEEP, 0.9 * (1 - age));
    }
  }
  function drawDrone(g, t, seed) {
    const side = g.side, pal = SHOCK_PAL[side], [CORE, HOT, MAIN, DEEP] = pal;
    const light = side === 'enemy' ? [2.2, 0.2, 0.15] : [0.35, 1.1, 1.6];
    for (const d of g.darts) drawOwlDart(d, t, pal);
    const burst = g.end === 'destroyed' ? 450 : 350;
    if (t < g.open || t >= g.close + burst) return;
    if (t < g.close) {
      const now = trackAt(g.track, Math.max(t, g.track[0][0]));
      // The pawn faces where Sova looks (its body takes some of the pitch); its mesh is turned 90° in it (CharacterMesh0's
      // RelativeRotation pitch 90): the mesh's +X is up, its front (-Z, the front panels) ahead, the tail behind.
      const [yaw, pitch] = lookAt(g, t), frame = relAxes(frameAlong(unrealAxes([pitch * 0.4, yaw, 0])[0]), [90, 0, 0]);
      const grow = grown(0.56, 22, now.p, 5), rise = easeOut3((t - g.open) / 400), s = 0.01 * OWL.scale * grow;
      const at = add3(now.p, [0, 0, 0.03 * Math.sin(t / 260)]);
      placeModel('owl', frame, s * (0.4 + 0.6 * rise), at).userData.glow.set(...light);
      const local = v => add3(at, add3(add3(mul3(frame[0], v[0] * s), mul3(frame[1], v[1] * s)), mul3(frame[2], v[2] * s)));
      OWL.turbines.forEach((tb, i) => {
        const prop = placeModel('owlProp', relAxes(frame, [0, 0, (t * 1.1 + i * 90) % 360]), s, local([tb[0] + 0.6, tb[1], tb[2]]));
        prop.userData.tint.set(...MAIN); prop.userData.hot.set(...HOT); prop.userData.alpha = 0.6 * rise;
        const ring = placeModel('owlRing', frame, s, local(tb));
        ring.userData.tint.set(...HOT); ring.userData.alpha = 0.3 * rise;
      });
      glow(local(OWL.eye), 0.06 * grow, CORE, MAIN, DEEP, 0.95);
      return;
    }
    const at = g.track[g.track.length - 1].slice(1, 4), age = (t - g.close) / burst, grow = grown(0.56, 22, at, 5);
    const big = g.end === 'destroyed' ? 1 : 0.6;
    glow(at, (0.3 + 0.8 * age) * grow * big, HOT, MAIN, DEEP, 0.9 * (1 - age));
    for (let i = 0; i < 6; i++) {
      const a = rnd(seed, 30 + i) * 6.283, dir = normJ([Math.cos(a), Math.sin(a), rnd(seed, 40 + i) - 0.3]);
      sprite('branch', i % 2 ? HOT : MAIN, rnd(seed, 50 + i) * 4, add3(at, mul3(dir, (0.2 + 0.8 * age) * grow * big * 0.5)), 0.35 * grow * big, 0.08 * grow * big, screenAngle(dir), 1 - age);
    }
  }

  // ── Hunter's Fury ─────────────────────────────────────────────────────────
  function furyLine(from, dir, half, grows, core, main, alpha, t) {
    const points = [], halfs = [];
    for (let i = 0; i <= 24; i++) { const q = add3(from, mul3(dir, FURY.reach * i / 24)); points.push(q); halfs.push(grows ? half * grown(0.024, 2.5, q, 60) : half); }
    ribbon('beam', points, halfs, { core, main, hot: [0, 0, 0], alpha, clock: t / 1000, length: FURY.reach });
  }
  function drawFury(g, t, seed) {
    const side = g.side;
    let [CORE, HOT, MAIN, DEEP] = SHOCK_PAL[side];
    if (side === 'enemy') { CORE = FURY_FOE.a; MAIN = FURY_FOE.b; }   // the game's FOE beam: no white in it
    const WHITE = side === 'enemy' ? FURY_FOE.a : [1, 1, 1];
    g.shots.forEach((s, i) => {
      if (t >= s.charge && t < s.fire) {
        const aim = furyAim(g, t);
        if (!aim) return;
        const c = (t - s.charge) / FURY.chargeMs, bow = furyBow(aim), frame = frameAlong(aim.dir), grow = grown(0.3, 10, bow, 5);
        for (const key of ['furyTele', 'furyTeleHidden']) {
          const m = place(take(key), axes(mul3(frame[1], FURY.radius), mul3(frame[2], FURY.radius), mul3(aim.dir, FURY.reach), bow));
          m.userData.tint.set(...MAIN); m.userData.alpha = 0.25 + 0.6 * c; m.userData.clock = t / 1000;
        }
        furyLine(bow, aim.dir, 0.03, true, CORE, MAIN, 0.6 + 0.4 * c, t);
        glow(bow, (0.15 + 0.45 * c) * grow, CORE, MAIN, DEEP, 0.95);
        sprite('spark', MAIN, c * 16 + i * 5, bow, (0.2 + 0.4 * c) * grow, (0.2 + 0.4 * c) * grow, rnd(seed, i) * 6.283, 0.9);
        for (let k = 0; k < 3; k++) {
          const q = (0.25 + 0.15 * k) * Math.min(grow, 3) / 263.7, at = add3(bow, mul3(aim.dir, (0.8 + 0.9 * k) * Math.min(grow, 3)));
          const ring = place(take('furyRing'), axes(mul3(frame[1], q), mul3(frame[2], q), mul3(frame[0], q), at));
          ring.userData.tint.set(...HOT); ring.userData.alpha = 0.5 * Math.min(1, c * 3) * (1 - 0.2 * k);
        }
      } else if (t >= s.fire && t < s.fire + FURY.beamMs) {
        const aim = furyAim(g, s.fire);
        if (!aim) return;
        const f = (t - s.fire) / FURY.beamMs, bow = furyBow(aim), frame = frameAlong(aim.dir), kx = FURY.reach / 176.2;
        const beam = (key, radius, core, main, alpha) => {
          const m = place(take(key), axes(mul3(aim.dir, kx), mul3(frame[1], radius / 3.5), mul3(frame[2], radius / 3.5), bow));
          m.userData.core.set(...core); m.userData.main.set(...main); m.userData.alpha = alpha;
        };
        const wide = 1.05 * furyWiden(f);
        beam('furyCore', wide, CORE, MAIN, 1 - f);
        beam('furyCoreHidden', wide, CORE, MAIN, 1 - f);
        const h = (t - s.fire) / FURY.coreMs;
        if (h < 1) beam('furyCore', 0.525 * furyWiden(h) * 0.47, WHITE, CORE, 1 - h);
        if (h < 1) {
          const grow = grown(0.3, 10, bow, 5);
          glow(bow, (0.5 + 1.5 * h) * grow, CORE, HOT, DEEP, 1 - h);
          sprite('spark', MAIN, h * 16, bow, (0.5 + h) * grow, (0.5 + h) * grow, rnd(seed, 9 + i) * 6.283, 1 - h);
        }
      }
    });
  }

  const draws = { bolt: drawBolt, recon: drawRecon, drone: drawDrone, fury: drawFury };
  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      const key = `effect:${shape.effect}`;
      draws[shape.kind]?.(shape, t, seedOf(key), key);
    },
  };
}
