// Chamber in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Trademark, Rendezvous and slow zone
// (C:\Claude-tools\map-3d\index.html, passed with his look 2026-12-10), drawn from the shapes chamberShapes.ts
// makes out of the replay file. The game's own models and textures come from the abilities pack; the effects round
// them are rebuilt from the game's numbers, as the page does:
//
// Trademark (AB_Deadeye_S0_4_Trap, its Rotator and its Eye, ×3): put down, it forms (FXC_Deadeye_4_Trap_Formation,
// 1.0 s) and is armed 2.0 s after (InitialArmTime); armed, its head turns to and fro (a look of its own: the replay
// keeps no turn), its lights glow in the team colour and a faint ring shows how far it sees (DetectionRadius2D,
// 10 m: a replay aid, the game draws none). Gone before its round ended (picked up or broken), it goes in a flash.
// The slow zone (Patch_Deadeye_E_Slow_Large, from a Trademark's dart or a kill with Tour De Force): it spreads at
// 24 m/s to 6 m, is on for 6.0 s, then fades for 1.0 s. Deadeye_SlowPatch's look: the organic cloud over the dark
// violet, the circuit in the zone's colour, the decal's ring and the perimeter ring (the game's colours).
// Rendezvous (AB_Deadeye_S0_E_Teleport, ×1.25): it rises in 0.25 s on its emblem (DE_TP_MarkerGround), its range
// (18 m) a faint ring (a replay aid). Each teleport: a flash where Chamber left (DE_Teleport_PointA), an arc to the
// anchor, the arrival (DE_Teleport_PointB, 1.2 s: the sleeve lit, rings in LUT_TP_Rings' colours). Picked up it
// sinks; broken it bursts. Its dark glass glows only faintly (its emissive mask is not in the files), brighter as
// Chamber arrives. Both models wear TP_Base_V5, whose MRAE has no emissive mask in its alpha: what glows is what
// the MRAE marks as plain and not metal (its green well above its red): the Trademark's lenses, the anchor's glass.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, abs, pow, sin, atan, fract, select,
  dot, normalize, positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, axes, lerp, clampJ, rnd, seedOf, easeOut3, unrealAxes, SHEETS } from './fx.js';

/** The pack's models Chamber needs, and the textures by role. */
export const CHAMBER_MODELS = ['chamber-trap', 'chamber-trap-rotator', 'chamber-trap-eye', 'chamber-anchor', 'chamber-sleeve'];
export const CHAMBER_ROLES = ['chTrapDF', 'chTrapMRAE', 'chAnchorDF', 'chAnchorMRAE', 'chMark', 'chOrganic', 'chCircuit', 'spark'];
/** The shapes' kinds Chamber draws. */
export const CHAMBER_KINDS = ['trademark', 'slowzone', 'anchor'];

const CHAMBER = { trap: 3, eyeUp: 8.732, anchor: 1.25, form: 1.0, rise: 0.25, gone: 0.45, recall: 0.35, spawned: 1.5,
  detect: 10, sweep: 35, sweepPeriod: 5, depart: 0.8, arrive: 1.2, streak: 0.45 };
// Deadeye_Inst_SlowPatch_Enemy / _Friendly: the zone's colour ("Yellow") and the decal's ring; the lights' glow; the
// emblem and the range (enemy: DE_TP_MarkerFOE's red; ally: DE_TPZone's gold). Held at 0.92 so they stay a colour.
const CHAMBER_SIDE = {
  enemy: { zone: [0.92, 0, 0.007], ring: [0.92, 0.025, 0.017], glow: [2.2, 0.16, 0.1], mark: [0.92, 0.08, 0.06] },
  ally: { zone: [0.92, 0.278, 0.055], ring: [0.92, 0.456, 0.116], glow: [1.9, 1.15, 0.3], mark: [0.92, 0.61, 0.15] },
};
const PINK = [0.92, 0.197, 0.05], DEEP = [0.006, 0, 0.042], EDGE = [0.92, 0.214, 0], WHITE = [0.95, 0.92, 0.85];
const TP_RINGS = [[0.98, 0.8, 0.1], [0.98, 0.45, 0.08], [0.9, 0.08, 0.06], [0.12, 0.02, 0.35]];   // LUT_TP_Rings, left to right
const lutAt = (lut, f) => {
  const x = clampJ(f, 0, 1) * (lut.length - 1), i = Math.min(Math.floor(x), lut.length - 2);
  return lut[i].map((v, k) => lerp(v, lut[i + 1][k], x - i));
};
/** The points of the teleport's arc (the beam ribbon's own count). */
const ARC_POINTS = 24;

/**
 * Chamber's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. `stage` is the
 * stage's kit (the map's faces: the floor under his Trademarks, anchors and slow zones).
 */
export function createChamber(fx, assets, stage) {
  const { untoneHeld, overlay, grown, glow, sprite, ribbon, place, take, placeModel } = fx;
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  /** The floor under a shape (the replay's point stands a little over it), found once and kept by shape. */
  const floors = new WeakMap();
  const floorOf = g => {
    if (!floors.has(g)) floors.set(g, stage.floorUnder(g.at[0], g.at[1], g.at[2] + 0.5) ?? g.at[2]);
    return floors.get(g);
  };
  /** The floor where Chamber left from, for each teleport. */
  const departures = new WeakMap();
  const departureFloor = hop => {
    if (!departures.has(hop)) departures.set(hop, stage.floorUnder(hop.from[0], hop.from[1], hop.from[2]) ?? hop.from[2] - 1);
    return departures.get(hop);
  };

  // ── The materials the page made for Chamber ────────────────────────────────
  /** The slow zone: the cloud, the circuit and its rings, out to the spreading front. */
  function slowZoneMaterial(organic, circuit) {
    const m = overlay();
    const zone = userData('zone', 'vec3'), ring = userData('ring', 'vec3'), alpha = userData('alpha', 'float'), reveal = userData('reveal', 'float');
    const clock = userData('clock', 'float'), size = userData('size', 'float'), seed = userData('seed', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      Discard(r.greaterThanEqual(1));
      const drift = vec2(clock.mul(0.015), clock.mul(-0.01));
      const cloud = clamp(texture(organic, p.mul(0.55).add(seed).add(drift)).r.mul(0.65).add(texture(organic, p.mul(1.1).sub(drift.mul(2)).add(seed.mul(0.37))).r.mul(0.35)), 0, 1);
      let c = mix(vec3(...DEEP), zone, cloud.mul(0.7));
      let a = cloud.mul(0.3).add(0.28);
      const lit = texture(circuit, p.mul(size).add(seed.mul(0.5))).r.mul(sin(r.mul(18).sub(clock.mul(5))).mul(0.3).add(0.7)).mul(0.85);
      c = mix(c, mix(zone, vec3(...PINK), 0.45), lit); a = max(a, lit);
      const decal = smoothstep(0.84, 0.88, r).mul(smoothstep(0.9, 0.93, r).oneMinus());
      c = mix(c, ring, decal); a = max(a, decal.mul(0.7));
      const rim = smoothstep(0.945, 0.965, r).mul(smoothstep(0.985, 1, r).oneMinus());
      c = mix(c, vec3(...EDGE), rim); a = max(a, rim);
      const inside = smoothstep(reveal.sub(0.03), reveal, r).oneMinus();
      const head = smoothstep(0, 0.035, abs(r.sub(reveal))).oneMinus().mul(smoothstep(0.97, 1, reveal).oneMinus());
      c = mix(c, vec3(0.92, 0.75, 0.6), head);
      return vec4(untoneHeld(c), max(a.mul(inside), head).mul(alpha));
    })();
    return m;
  }
  /** A ring on the floor: its line `width` (of the radius) wide at the edge, a soft glow inside it, dashed if `dashes`. */
  function floorRingMaterial() {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), width = userData('width', 'float'), dashes = userData('dashes', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      Discard(r.greaterThanEqual(1));
      const line = smoothstep(width.mul(0.35), width, abs(r.sub(float(1).sub(width)))).oneMinus();
      const halo = smoothstep(float(1).sub(width.mul(8)), float(1).sub(width), r).mul(0.22);
      const dash = select(dashes.lessThan(0.5), float(1), step(0.42, fract(atan(p.y, p.x).div(2 * Math.PI).mul(dashes).add(clock.mul(0.05)))));
      return vec4(untoneHeld(tint), max(line, halo).mul(dash).mul(alpha));
    })();
    return m;
  }
  /** A see-through shell, bright at its edge (the anchor's sleeve). */
  function shellGlowMaterial() {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const rim = pow(abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld)))).oneMinus(), 1.6);
      return vec4(untoneHeld(mix(tint, vec3(0.92), rim.mul(0.4))), rim.mul(0.8).add(0.12).mul(alpha));
    })();
    return m;
  }

  // ── The pools ─────────────────────────────────────────────────────────────
  const plainLights = mrae => () => { const c = texture(mrae, meshUV()); return smoothstep(0.15, 0.5, c.g.sub(c.r)); };
  const trapBody = fx.modelMaterial(tex.chTrapDF, { occlusion: () => texture(tex.chTrapMRAE, meshUV()).b, glowMask: plainLights(tex.chTrapMRAE) });
  fx.modelPool('chTrap', models['chamber-trap'].geometry, trapBody);
  fx.modelPool('chRotor', models['chamber-trap-rotator'].geometry, trapBody);
  fx.modelPool('chEye', models['chamber-trap-eye'].geometry, trapBody);
  fx.modelPool('chAnchor', models['chamber-anchor'].geometry, fx.modelMaterial(tex.chAnchorDF, { glowMask: plainLights(tex.chAnchorMRAE) }));
  fx.simplePool('chSleeve', models['chamber-sleeve'].geometry, shellGlowMaterial(), () => ({ tint: v3(), alpha: 1 }));
  fx.simplePool('chZone', fx.square, slowZoneMaterial(tex.chOrganic, tex.chCircuit), () => ({ zone: v3(), ring: v3(), alpha: 1, reveal: 1, clock: 0, size: 1, seed: 0 }));
  fx.simplePool('chMark', fx.square, fx.spriteMaterial(tex.chMark, 'r'), () => ({ cell: v4(), tint: v3(), alpha: 1 }));
  fx.simplePool('chRing', fx.square, floorRingMaterial(), () => ({ tint: v3(), alpha: 1, width: 0.05, dashes: 0, clock: 0 }));
  // The sparks' sheet: Sova's, when he is in the pack; Chamber's own otherwise.
  if (!fx.hasPool('spark')) fx.simplePool('spark', fx.square, fx.spriteMaterial(tex.spark, SHEETS.spark[2]), () => ({ cell: v4(), tint: v3(), alpha: 1 }));

  /** A ring on the floor about `at`: radius `r`, its line `w` metres wide, lifted a little off the floor. */
  function floorRing(at, r, w, tint, alpha, t, dashes = 0) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const mesh = place(take('chRing'), axes([r, 0, 0], [0, r, 0], [0, 0, 1], [at[0], at[1], at[2] + 0.03]));
    Object.assign(mesh.userData, { alpha: Math.min(alpha, 1), width: clampJ(w / r, 0.002, 0.5), dashes, clock: t / 1000 });
    mesh.userData.tint.set(...tint);
  }

  // ── Trademark ─────────────────────────────────────────────────────────────
  /** Forming, arming, armed (its head turning, its lights in the team colour, its sight's ring); gone in a flash. */
  function drawTrademark(g, t, seed) {
    if (t < g.open) return;
    const side = CHAMBER_SIDE[g.side], base = [g.at[0], g.at[1], floorOf(g)];
    if (t >= g.close) {
      const age = (t - g.close) / 1000 / CHAMBER.gone;
      if (!g.gone || age >= 1) return;
      const at = add3(base, [0, 0, 0.2]), grow = grown(0.4, 10, at, 4);
      glow(at, (0.3 + 0.5 * easeOut3(age)) * Math.min(grow, 2), WHITE, side.mark, mul3(side.mark, 0.4), 0.9 * (1 - age));
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + seed, p = add3(at, mul3([Math.cos(a), Math.sin(a), 0.6], (0.1 + 0.4 * easeOut3(age)) * grow));
        sprite('spark', side.mark, age * 16 + i * 5, p, 0.3 * grow, 0.3 * grow, rnd(seed, i) * 6.283, 1 - age);
      }
      return;
    }
    const s = (t - g.open) / 1000, arm = (g.armed - g.open) / 1000, armedFor = s - arm;
    const grow = grown(0.4, 12, base, 3), k = 0.01 * CHAMBER.trap * grow * lerp(0.4, 1, easeOut3(s / (CHAMBER.form * 0.4)));
    const unfold = lerp(0.25, 1, easeOut3((s - 0.3) / (CHAMBER.form - 0.3)));
    const lights = armedFor >= 0 ? 1 : 0.25 * clampJ((s - CHAMBER.form) / Math.max(arm - CHAMBER.form, 0.1), 0, 1);
    const flash = armedFor >= 0 && armedFor < 0.4 ? 1 - armedFor / 0.4 : 0;
    const glowRgb = mul3(side.glow, 0.8 * lights + 1.2 * flash), yaw = g.rot[1] ?? 0;
    placeModel('chTrap', unrealAxes([0, yaw, 0]), k, base).userData.glow.set(...glowRgb);
    // The head: turning to and fro once armed.
    const turn = armedFor > 0 ? CHAMBER.sweep * Math.sin(2 * Math.PI * armedFor / CHAMBER.sweepPeriod + rnd(seed, 3) * 6.283) * Math.min(armedFor / 0.6, 1) : 0;
    const [rx, ry, rz] = unrealAxes([0, yaw + turn, 0]);
    place(take('chRotor'), axes(mul3(rx, k), mul3(ry, k), mul3(rz, k * unfold), base)).userData.glow.set(...glowRgb);
    const eye = add3(base, mul3(rz, k * unfold * CHAMBER.eyeUp));
    placeModel('chEye', [rx, ry, rz], k, eye).userData.glow.set(...glowRgb);
    if (s < CHAMBER.form) glow(add3(base, [0, 0, 0.15]), 0.3 * Math.min(grow, 1.5), WHITE, side.mark, mul3(side.mark, 0.3), 0.5 * (1 - s / CHAMBER.form));
    if (flash > 0) glow(eye, 0.25 * Math.min(grow, 2), WHITE, side.mark, mul3(side.mark, 0.3), flash);
    if (armedFor >= 0) {
      const pulse = armedFor / 0.7;
      if (pulse < 1) floorRing(base, CHAMBER.detect * easeOut3(pulse), 0.12, side.ring, 0.7 * (1 - pulse), t);
      floorRing(base, CHAMBER.detect, 0.06 * grown(0.06, 2.5, base, 14), side.ring, 0.5, t, 64);
    }
  }

  // ── The slow zone ─────────────────────────────────────────────────────────
  /** Spreading from its centre, on, then fading. */
  function drawSlowZone(g, t, seed) {
    const s = (t - g.open) / 1000;
    if (s < 0 || t >= g.close) return;
    const side = CHAMBER_SIDE[g.side], R = g.radius, floor = floorOf(g);
    const fading = clampJ((t - g.open - g.on) / g.fade, 0, 1);
    const mesh = place(take('chZone'), axes([R, 0, 0], [0, R, 0], [0, 0, 1], [g.at[0], g.at[1], floor + 0.035]));
    Object.assign(mesh.userData, { alpha: 1 - fading, reveal: clampJ(s * g.spread / R, 0.001, 1), clock: s, size: R / 2.4, seed: rnd(seed, 1) });
    mesh.userData.zone.set(...side.zone); mesh.userData.ring.set(...side.ring);
    if (s < 0.35) glow([g.at[0], g.at[1], floor + 0.3], R * 0.5 * easeOut3(s / 0.35), WHITE, side.zone, DEEP, 0.5 * (1 - s / 0.35));
  }

  // ── Rendezvous ────────────────────────────────────────────────────────────
  /** One teleport: the flash where Chamber left and its ring, the arc to the anchor, the rings and glow as he arrives. */
  function drawTeleport(hop, foot, side, t) {
    const dt = (t - hop.t) / 1000;
    if (dt < -0.25 || dt >= CHAMBER.arrive) return;
    if (dt < CHAMBER.depart) {
      const f = (dt + 0.25) / (CHAMBER.depart + 0.25), fade = dt < 0 ? (dt + 0.25) / 0.25 : 1 - dt / CHAMBER.depart;
      glow(hop.from, (0.6 + 0.8 * f) * grown(1, 10, hop.from, 3), WHITE, side.mark, mul3(side.mark, 0.3), 0.85 * fade);
      if (dt >= 0) {
        const q = dt / CHAMBER.depart;
        floorRing([hop.from[0], hop.from[1], departureFloor(hop)], lerp(0.4, 1.8, easeOut3(q)), 0.1, lutAt(TP_RINGS, q), 0.85 * (1 - q), t);
      }
    }
    if (dt < 0) return;
    if (dt < CHAMBER.streak) {   // an arc over what lies between (he goes in an instant: it only links the two places)
      const points = [], half = [], span = Math.hypot(...sub3(hop.to, hop.from)), lift = Math.min(0.3 * span, 6);
      for (let i = 0; i <= ARC_POINTS; i++) {
        const f = i / ARC_POINTS, p = add3(add3(hop.from, mul3(sub3(hop.to, hop.from), f)), [0, 0, 4 * lift * f * (1 - f)]);
        points.push(p); half.push(0.06 * grown(0.06, 3, p, 40));
      }
      const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(...sub3(p, points[i])), 0);
      ribbon('beam', points, half, { core: WHITE, main: side.mark, hot: [0, 0, 0], alpha: 1 - dt / CHAMBER.streak, clock: t / 1000, length });
    }
    for (const lag of [0, 0.15]) {
      const q = (dt - lag) / (CHAMBER.arrive - lag);
      if (q >= 0 && q < 1) floorRing(foot, lerp(0.3, 2.4, easeOut3(q)), 0.12, lutAt(TP_RINGS, q), 0.9 * (1 - q), t);
    }
    const f = dt / CHAMBER.arrive;
    glow(hop.to, (0.9 - 0.4 * f) * grown(1, 10, hop.to, 3), WHITE, side.mark, mul3(side.mark, 0.3), 0.8 * (1 - f));
  }
  /** The anchor: rising, its emblem and its range on the floor, its teleports; then picked up (sinking) or broken. */
  function drawAnchor(g, t, seed) {
    const s = (t - g.open) / 1000;
    if (s < 0) return;
    const side = CHAMBER_SIDE[g.side], foot = [g.at[0], g.at[1], floorOf(g)];
    for (const hop of g.teleports) drawTeleport(hop, foot, side, t);
    const after = (t - g.close) / 1000, grow = grown(0.5, 14, foot, 3);
    let stand = easeOut3(s / CHAMBER.rise);
    if (after >= 0) {
      if (g.how === 'broken' && after < CHAMBER.gone) {
        const age = after / CHAMBER.gone, at = add3(foot, [0, 0, 0.3]);
        glow(at, (0.35 + 0.7 * easeOut3(age)) * Math.min(grow, 2), WHITE, side.mark, mul3(side.mark, 0.4), 0.9 * (1 - age));
        for (let i = 0; i < 4; i++) {
          const a = i * 1.7 + seed, p = add3(at, mul3([Math.cos(a), Math.sin(a), 0.8], (0.15 + 0.5 * easeOut3(age)) * grow));
          sprite('spark', side.mark, age * 16 + i * 4, p, 0.35 * grow, 0.35 * grow, rnd(seed, i) * 6.283, 1 - age);
        }
      }
      if (g.how !== 'recalled' || after >= CHAMBER.recall) return;
      stand = 1 - easeOut3(after / CHAMBER.recall);
    }
    const [x, y, z] = unrealAxes(g.rot), k = 0.01 * CHAMBER.anchor * grow;
    // Lit while Chamber arrives (and as it goes up).
    let arrival = s < CHAMBER.spawned ? 0.7 * (1 - s / CHAMBER.spawned) : 0;
    for (const hop of g.teleports) { const dt = (t - hop.t) / 1000; if (dt >= 0 && dt < CHAMBER.arrive) arrival = Math.max(arrival, 1 - dt / CHAMBER.arrive); }
    place(take('chAnchor'), axes(mul3(x, k), mul3(y, k), mul3(z, k * stand), foot)).userData.glow.set(...mul3(side.glow, 0.08 + 0.6 * arrival));
    if (arrival > 0) {
      const shell = place(take('chSleeve'), axes(mul3(x, k * 1.08), mul3(y, k * 1.08), mul3(z, k * 1.08 * stand), foot));
      shell.userData.tint.set(...side.mark); shell.userData.alpha = arrival;
    }
    const mark = place(take('chMark'), axes(mul3(x, 0.75 * grow), mul3(y, 0.75 * grow), [0, 0, 1], add3(foot, [0, 0, 0.03])));
    mark.userData.cell.set(0, 0, 1, 1); mark.userData.tint.set(...side.mark); mark.userData.alpha = Math.min(0.5 * stand + 0.5 * arrival, 1);
    if (s < CHAMBER.spawned) { const f = s / CHAMBER.spawned; floorRing(foot, lerp(0.3, 1.6, easeOut3(f)), 0.1, lutAt(TP_RINGS, f), 0.8 * (1 - f), t); }
    const out = easeOut3(s / 0.8);
    floorRing(foot, g.range * out, 0.07 * grown(0.07, 2.5, foot, 14), side.mark, lerp(0.7, 0.45, out) * stand, t, 96);
  }

  const draws = { trademark: drawTrademark, slowzone: drawSlowZone, anchor: drawAnchor };
  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      draws[shape.kind]?.(shape, t, seedOf(`effect:${shape.effect}`));
    },
  };
}
