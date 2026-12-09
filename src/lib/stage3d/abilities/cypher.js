// Cypher in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Trapwire, Cyber Cage, Spycam and Neural
// Theft (C:\Claude-tools\map-3d\index.html, passed 2026-12-08 with his look at the beams and the cage), drawn
// from the shapes cypherShapes.ts makes out of the replay file. The game's own models and textures come from
// the abilities pack; the effects round them are rebuilt from the game's numbers, as the page does:
//
// Trapwire: the device (AB_Gumshoe_S0_4) at each anchor, its back on the wall, and the beam between them in
// one deep blue (the enemy's red), read off the game with his look.
// Cyber Cage: the thrown device (AB_Gumshoe_S0_4, ×3, pitched 120° in its projectile and spinning), the trap on
// the floor (×3, pitched 90°: solid for DissolveTime 0.7 s, then in its stealth look) and the cage
// (Zone_Gumshoe_Q_Cage: DeployTime 0.35 s, SustainTime 6.4 s, the glitch in the 0.3 s before ContractTime 0.5 s;
// RuntimeRadius from the replay). Its walls are TunableRadius_Trap_Idle's: the game's Cylinder (406 cm round,
// 293 cm tall) scaled to the radius; the static shell (StaticWall_Inst: scanlines and square noise in
// (0.5, 1, 1.5), 3 tall from 3.75 m down) round the grey core (0.4 × (0.8, 0.8, 1), 2 tall from 2.6 m down);
// Ground_Circuit on the floor (to 1.28 times the radius); the 8 m glow; sparks on the walls. Under the floor
// the walls are cut at 1.5 m. The enemy's cage takes TunableRadius_Trap_In_Foe's colour, (3, 0.8, 1).
// Spycam: AB_Gumshoe_S0_Q_Skelmesh at 2.35, its back on the surface the actor stands 24 cm off (the nearest face
// of the map), its head (CameraBody, Top, Bot) turned about CameraPivot to where the replay says it looks; the
// red light (Amb_BlinkLight) while Cypher watches through it, with a faint view cone (not the game's: a replay
// aid); Camera_Decal's circuit on the wall. Its darts (AB_Gumshoe_S0_Q_Dart, ×2) fly straight (no gravity) in
// DartBeam's light (0.5 s), then ride the enemy they hit and ping every 2 s (PingMarkedTargetDelay).
// Neural Theft: the hat (AB_Gumshoe_S0_X_Skelmesh at 1.6, turned −90°) flies from Cypher to the body (the
// flight at FixedTravelSpeed, 15 m/s) and sits there with X_SpiderBase's glow, light cone and sparks; at each
// ping (1 s + 2 s, then 2 s on) every living enemy of Cypher shows X_EnemyIcon for 3 s where they stood.
//
// Flat on the map (straight down, as the Ruse) the cage's walls are a ring at the cut; tilted, they stand.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, smoothstep, step, max, min, dot, normalize, abs, pow, sin, atan,
  floor, fract, select, positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import {
  add3, sub3, mul3, crossJ, normJ, dot3, axes, lerp, clampJ, rnd, seedOf, easeOut3, trackAt, travelled, SHEETS,
  unrealAxes, relAxes, frameAlong,
} from './fx.js';

/** The pack's models Cypher needs, and the textures by role. */
export const CYPHER_MODELS = ['trap', 'cypher-cage', 'cypher-camera', 'cypher-dart', 'cypher-hat', 'cypher-vfx-Cylinder'];
export const CYPHER_ROLES = ['trapDF', 'trapMRAE', 'cyTpDF', 'cyTpMRAE', 'cyScan', 'cyNoise', 'cyCircuit', 'cyIcon', 'cyShaft', 'cyStar', 'branch'];
/** The shapes' kinds Cypher draws. */
export const CYPHER_KINDS = ['tripwire', 'cagetrap', 'cage', 'camera', 'hat'];

const CAGE = { deploy: 0.35, contract: 0.5, glitch: 0.3, dissolve: 700, scale: 3, meshR: 405.96, meshH: 293.15, top: 5.04, coreTop: 3.26, under: 1.5, floor: 1.28 };
const SPYCAM = { scale: 2.35, back: 0.24, pivotCm: 4.008, lensCm: 15.8, dartScale: 2, beamMs: 500, pingMs: 2000, cone: 6, coneHalf: 26 * Math.PI / 180 };
const HAT = { scale: 1.6, iconMs: 3000, telegraphMs: 1000, corpseLift: 0.933 };
// Game colours, brought to the board's display range: the ally's (0.5, 1, 1.5), the foe's (3, 0.8, 1). Kept under 0.88: the
// untone turns a display channel near 1 into a very bright linear one, which a faint overlay would add at full strength.
const CYPHER_TINT = { ally: [0.37, 0.7, 0.88], enemy: [0.88, 0.24, 0.29] };
const CY_WHITE = [0.86, 0.9, 0.92];
// The Trapwire's and the Spycam dart's beam, read off the game (a deep blue glow round a light blue core); the enemy's stays red.
// At 0.95 the brightest channel stays a colour: from about 0.97 the tone map washes it to white.
const CYPHER_BEAM = { ally: { main: [0.1, 0.3, 0.95], core: [0.42, 0.7, 0.95] }, enemy: { main: [0.95, 0.16, 0.12], core: [0.95, 0.62, 0.55] } };
const CYPHER_GLOW = { ally: [0.35, 1.1, 1.6], enemy: [2.2, 0.2, 0.15] };
const HEAD_BONES = ['CameraBody', 'CameraTop', 'CameraBot'];

/** The part of a skinned model whose triangles hang on the named bones (or, with `keep` false, the rest). */
function modelPart(model, names, keep = true) {
  const wanted = new Set(names.map(n => model.meta.bones.findIndex(b => b.name === n)));
  const idx = model.geometry.index.array, out = [];
  for (let i = 0; i < idx.length; i += 3) if (wanted.has(model.bone[idx[i]]) === keep) out.push(idx[i], idx[i + 1], idx[i + 2]);
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'uv', 'normal']) g.setAttribute(k, model.geometry.attributes[k]);
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(out), 1));
  return g;
}
/** The camera's view while Cypher watches (a replay aid): a cone along +x, fading out along its length. */
function coneGeometry(n) {
  const g = new THREE.BufferGeometry(), pos = [0, 0, 0], idx = [];
  for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; pos.push(1, Math.cos(a), Math.sin(a)); }
  for (let i = 0; i < n; i++) idx.push(0, i + 1, i + 2);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}
/** Where the camera looks at `t` (yaw, pitch in degrees) from the replay's rows, the yaw the short way round. */
function lookAt(g, t) {
  const rows = g.look;
  if (!rows.length) return [g.rot[1] ?? 0, g.rot[0] ?? 0];
  if (t <= rows[0][0]) return [rows[0][1], rows[0][2]];
  let lo = 0, hi = rows.length - 1;
  if (t >= rows[hi][0]) return [rows[hi][1], rows[hi][2]];
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid; }
  const a = rows[lo], b = rows[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [a[1] + ((((b[1] - a[1]) % 360) + 540) % 360 - 180) * f, lerp(a[2], b[2], f)];
}
/** Where a tagged enemy is at `t`: their path [t, x, y, z], held at its ends. */
function pathAt(path, t) {
  let lo = 0, hi = path.length - 1;
  if (t <= path[0][0]) return path[0].slice(1, 4);
  if (t >= path[hi][0]) return path[hi].slice(1, 4);
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
  const a = path[lo], b = path[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(k => lerp(a[k], b[k], f));
}

/**
 * Cypher's pools in `fx`, from the pack's models and textures (`assets`), and his draw by shape. `stage` is the
 * stage's kit (its tilt, the cut and the slicer, the map's faces); `streamerBehind` Raze's trail, which his
 * thrown cage device wears in his colours.
 */
export function createCypher(fx, assets, stage, streamerBehind) {
  const { untone, overlay, grown, glow, sprite, ball, ribbon, place, take, placeModel, facingSquare, eyeRight } = fx;
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  /** What a shape needs once (the floor under the cage, the camera's wall), kept by shape. */
  const kept = new WeakMap();
  const once = (g, key, make) => {
    let memo = kept.get(g);
    if (!memo) kept.set(g, (memo = {}));
    if (!(key in memo)) memo[key] = make();
    return memo[key];
  };

  // ── The materials the page made for Cypher ─────────────────────────────────
  const facingNormal = () => {
    const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld));
    return select(dot(n, eye).lessThan(0), n.negate(), n);
  };
  /** StaticWall_Inst round the cage (or its grey core): scanlines rising, square noise jumping 12 times a second, rows shoved sideways in the glitch. */
  function cageWallMaterial(scan, noise, core) {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), glitch = userData('glitch', 'float'), flash = userData('flash', 'float');
    const floorZ = userData('floorZ', 'float');
    m.colorNode = Fn(() => {
      const pl = positionLocal, u = atan(pl.y, pl.x).div(2 * Math.PI).add(0.5), v = pl.z.div(CAGE.meshH);
      const facing = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
      const edge = pow(facing.oneMinus(), 2);
      const tick = floor(clock.mul(12)), jump = fract(sin(tick.mul(12.9898)).mul(43758.5453));
      const row = floor(v.mul(18)), shove = fract(sin(row.mul(78.233).add(tick.mul(3.7))).mul(43758.5453)).sub(0.5).mul(glitch).mul(0.25);
      const uu = u.add(shove);
      // The textures are soft greys: their contrast is pulled up so the lines and the blocks read on the bright board.
      const lines = smoothstep(0.38, 0.62, texture(scan, vec2(uu.mul(6), v.mul(2.5).sub(clock.mul(0.3)))).r);
      const blocks = smoothstep(0.3, 0.85, texture(noise, vec2(uu.mul(10).add(jump), v.mul(4).add(jump.mul(0.7)))).r);
      const top = smoothstep(0.8, 1, v).oneMinus();
      const blink = mix(float(1), step(0.35, fract(sin(row.mul(91.7).add(tick)).mul(437.585))).mul(1.7), glitch);
      // Where the wall meets the floor: a band of the team colour (the circuit's light on it).
      const above = positionWorld.z.sub(floorZ), band = above.div(0.35).pow(2).negate().exp().mul(step(-0.05, above));
      if (core) {
        let c = mix(vec3(0.58, 0.62, 0.64), vec3(0.78, 0.82, 0.83), blocks).mul(lines.mul(0.14).add(0.86));
        c = mix(c, tint, band.mul(0.6)).add(flash.mul(0.4));
        return vec4(untone(min(c, vec3(0.88))), min(float(0.88).add(blocks.mul(0.05)).add(edge.mul(0.05)).add(band.mul(0.1)).mul(top).mul(blink).mul(alpha), 0.97));
      }
      const grey = mix(vec3(0.7, 0.75, 0.77), vec3(0.86, 0.88, 0.88), lines);
      const c = mix(grey, tint, min(edge.mul(0.7).add(band.mul(0.6)), 1)).add(flash.mul(0.3));
      const a = lines.mul(0.5).add(edge.mul(0.3)).add(band.mul(0.55)).add(flash.mul(0.35)).mul(top);
      return vec4(untone(c), min(a.mul(blink).mul(alpha), 1));
    })();
    return m;
  }
  /** Ground_Circuit (the cage's floor, a ring out to 1.28 times the radius) or Camera_Decal's patch: the circuit's three layers in the team colour. */
  function circuitMaterial(circuits, ring) {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), reveal = userData('reveal', 'float'), size = userData('size', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      Discard(r.greaterThanEqual(ring ? 1 : 1.42));
      const c = texture(circuits, p.mul(size)).rgb, lines = max(c.r, max(c.g, c.b));
      const rr = r.mul(CAGE.floor);
      const mask = ring ? smoothstep(0.4, 0.92, rr).mul(smoothstep(1, CAGE.floor, rr).oneMinus())
        : smoothstep(0.55, 1, abs(p.x)).oneMinus().mul(smoothstep(0.55, 1, abs(p.y)).oneMinus());
      const front = smoothstep(reveal.sub(0.08), reveal, r).oneMinus();
      const pulse = sin(r.mul(16).sub(clock.mul(5))).mul(0.25).add(0.75);
      return vec4(untone(mix(tint, vec3(0.88), lines.mul(0.3))), lines.mul(mask).mul(front).mul(pulse).mul(alpha));
    })();
    return m;
  }
  /** Cypher's devices in their stealth look (Q_Stealth): the body faint, its rim in the team colour. */
  function stealthMaterial(df) {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const n = facingNormal(), eye = normalize(cameraPosition.sub(positionWorld));
      const rim = pow(abs(dot(n, eye)).oneMinus(), 2.2);
      const c = mix(texture(df, meshUV()).rgb.mul(0.6), tint, rim.mul(0.75).add(0.15));
      return vec4(untone(c), rim.mul(0.65).add(0.25).mul(alpha));
    })();
    return m;
  }
  function coneMaterial() {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const x = positionLocal.x;
      return vec4(untone(tint), pow(x.oneMinus(), 2).mul(smoothstep(0, 0.08, x)).mul(0.16).mul(alpha));
    })();
    return m;
  }

  // ── Pools ──────────────────────────────────────────────────────────────────
  // Cypher's devices (AB_Gumshoe_S0_MI: the trap, the cage, the camera, its dart, the hat's spider): their occlusion in
  // MRAE's blue. MRAE's alpha is solid over the whole texture (not an emissive mask), so what glows is what the
  // albedo paints as a cyan light: where its blue stands well above its red. The hat's fedora wears TP_Gumshoe_S0_MI.
  const cyanLights = df => () => { const c = texture(df, meshUV()).rgb; return smoothstep(0.12, 0.35, c.b.sub(c.r)).mul(c.b); };
  const trapBody = fx.modelMaterial(tex.trapDF, { occlusion: () => texture(tex.trapMRAE, meshUV()).b, glowMask: cyanLights(tex.trapDF) });
  const camera = models['cypher-camera'];
  fx.modelPool('trap', models.trap.geometry, trapBody);
  fx.modelPool('cyCage', models['cypher-cage'].geometry, trapBody);
  fx.simplePool('cyCageGhost', models['cypher-cage'].geometry, stealthMaterial(tex.trapDF), () => ({ tint: v3(), alpha: 1 }));
  fx.modelPool('cyCamBase', fx.keep(modelPart(camera, HEAD_BONES, false)), trapBody);
  fx.modelPool('cyCamHead', fx.keep(modelPart(camera, HEAD_BONES)), trapBody);
  fx.modelPool('cyDart', models['cypher-dart'].geometry, trapBody);
  const hatTP = fx.modelMaterial(tex.cyTpDF, { occlusion: () => texture(tex.cyTpMRAE, meshUV()).b, glowMask: cyanLights(tex.cyTpDF) });
  fx.modelPool('cyHat', models['cypher-hat'].geometry, [hatTP, trapBody]);
  const tube = models['cypher-vfx-Cylinder'].geometry;
  const wallData = () => ({ tint: v3(), alpha: 1, clock: 0, glitch: 0, flash: 0, floorZ: 0 }), circuitData = () => ({ tint: v3(), alpha: 1, reveal: 1, size: 1, clock: 0 });
  fx.simplePool('cyCore', tube, cageWallMaterial(tex.cyScan, tex.cyNoise, true), wallData);
  fx.simplePool('cyWall', tube, cageWallMaterial(tex.cyScan, tex.cyNoise, false), wallData);
  fx.simplePool('cyFloor', fx.square, circuitMaterial(tex.cyCircuit, true), circuitData);
  fx.simplePool('cyDecal', fx.square, circuitMaterial(tex.cyCircuit, false), circuitData);
  fx.simplePool('cyCone', fx.keep(coneGeometry(32)), coneMaterial(), () => ({ tint: v3(), alpha: 1 }));
  const imageData = () => ({ cell: v4(), tint: v3(), alpha: 1 });
  fx.simplePool('cyShaft', fx.square, fx.spriteMaterial(tex.cyShaft, 'r'), imageData);
  fx.simplePool('cyIconFrame', fx.square, fx.spriteMaterial(tex.cyIcon, 'r'), imageData);
  fx.simplePool('cyIconFill', fx.square, fx.spriteMaterial(tex.cyIcon, 'g'), imageData);
  fx.simplePool('cyStar', fx.square, fx.spriteMaterial(tex.cyStar, 'b'), imageData);
  // The sparks' sheet: Sova's, when he is in the pack; Cypher's own otherwise.
  if (!fx.hasPool('branch')) fx.simplePool('branch', fx.square, fx.spriteMaterial(tex.branch, SHEETS.branch[2]), imageData);

  /** A picture facing the eye (one cell: the whole texture). */
  function image(key, tint, at, w, h, rot, alpha, lift = Math.min(w, h)) {
    if (!(alpha > 0)) return;
    const mesh = place(take(key), facingSquare(w, h, at, rot, lift));
    mesh.userData.cell.set(0, 0, 1, 1); mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** A picture standing on `foot`, `h` tall and half `w` wide, turned to the eye about the upright (its top is the texture's top). */
  function stand(key, tint, foot, w, h, alpha) {
    if (!(alpha > 0)) return;
    const across = normJ([eyeRight.x, eyeRight.y, 0]), up = [0, 0, 1];
    const mesh = place(take(key), axes(mul3(across, w), mul3(up, h / 2), crossJ(across, up), add3(foot, [0, 0, h / 2])));
    mesh.userData.cell.set(0, 0, 1, 1); mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }

  // ── Trapwire ───────────────────────────────────────────────────────────────
  function drawTripwire(g, t) {
    if (t < g.open || (g.close !== null && t >= g.close) || g.anchors.length < 2) return;
    const ends = [], glowRgb = CYPHER_GLOW[g.side];
    g.anchors.forEach((anchor, i) => {
      const [x, y, z] = unrealAxes(i === 0 ? anchor.rot : [-anchor.rot[0], anchor.rot[1] + 180, anchor.rot[2]]);
      const grow = grown(0.31, 12, anchor.at, 6), s = 0.025 * grow;
      const centre = add3(anchor.at, mul3(x, 0.1 + 0.03 * (grow - 1)));   // its back stays on the wall as it grows
      place(take('trap'), axes(mul3(x, s), mul3(y, s), mul3(z, s), centre)).userData.glow.set(...glowRgb);
      ends.push(centre);
    });
    const n = 24, points = [], half = [], length = Math.hypot(...sub3(ends[1], ends[0]));
    for (let i = 0; i <= n; i++) {
      const p = add3(ends[0], mul3(sub3(ends[1], ends[0]), i / n));
      points.push(p); half.push(0.03 * grown(0.024, 2.5, p, 60));
    }
    const beam = CYPHER_BEAM[g.side];
    ribbon('beam', points, half, { core: beam.core, main: beam.main, hot: [0, 0, 0], alpha: 1, clock: t / 1000, length });
  }

  // ── Cyber Cage ─────────────────────────────────────────────────────────────
  /** The device: thrown (spinning, a short trail), then on the floor, solid for 0.7 s and then in its stealth look. */
  function drawCageTrap(g, t, seed) {
    const end = g.gone ?? g.activated ?? Infinity;
    if (t < g.launch || t >= end) return;
    const tint = CYPHER_TINT[g.side], glowRgb = CYPHER_GLOW[g.side];
    const moving = [...g.track].reverse().find(r => Math.hypot(r[4], r[5]) > 0.05) || [0, 0, 0, 0, 1, 0, 0];
    if (t < g.landed) {
      const now = trackAt(g.track, Math.max(t, g.track[0][0]));
      if (!now) return;
      const grow = grown(0.36, 12, now.p, 6), s = 0.01 * CAGE.scale * grow;
      const dir = Math.hypot(...now.d) > 0.3 ? now.d : moving.slice(4, 7);
      let [x, y, z] = frameAlong([dir[0], dir[1], 0]);
      const turn = travelled(g, t) * 3 + rnd(seed, 3) * 6.283, c = Math.cos(turn), sn = Math.sin(turn);   // GrenadeCosmeticSpin
      [y, z] = [add3(mul3(y, c), mul3(z, sn)), sub3(mul3(z, c), mul3(y, sn))];
      placeModel('cyCage', relAxes([x, y, z], [120, 0, 0]), s, now.p).userData.glow.set(...glowRgb);
      // ProjectileTrail: a short streak in the team colour.
      streamerBehind?.(g, g.launch, t, t, 300, () => 0.07 * grow, { head: CY_WHITE, mid: tint, tail: mul3(tint, 0.6) }, 0.7);
      return;
    }
    const grow = grown(0.36, 12, g.at, 6), s = 0.01 * CAGE.scale * grow;
    const frame = frameAlong([moving[4], moving[5], 0]);
    const origin = add3(g.at, [0, 0, 0.03 * grow]);   // its underside (3 cm below its middle) on the floor
    const mesh = placeModel(t < g.landed + CAGE.dissolve ? 'cyCage' : 'cyCageGhost', relAxes(frame, [90, 0, 0]), s, origin);
    if (mesh.userData.tint) { mesh.userData.tint.set(...tint); mesh.userData.alpha = clampJ((t - g.landed - CAGE.dissolve) / 300, 0, 1) * 0.6 + 0.4; }
    else mesh.userData.glow.set(...glowRgb);
  }
  /** The cage itself: the walls rising, standing and folding, the circuit on the floor, its glow and its sparks. */
  function drawCage(g, t, seed) {
    const life = (g.close - g.open) / 1000, s = (t - g.open) / 1000;
    if (s < 0 || s >= life) return;
    const tint = CYPHER_TINT[g.side], tilt = stage.tilt();
    // The floor under the device (the replay's point can sit a little under or over it), found once.
    const z0 = once(g, 'floor', () => stage.floorUnder(g.at[0], g.at[1], g.at[2] + 0.5) ?? g.at[2]);
    const R = g.radius, [x, y] = g.at;
    const rise = easeOut3(s / CAGE.deploy), folding = clampJ((s - (life - CAGE.contract)) / CAGE.contract, 0, 1);
    const up = rise * (1 - folding * folding * folding);
    const glitchFrom = life - CAGE.contract - CAGE.glitch, glitch = s >= glitchFrom && s < glitchFrom + 0.9 * CAGE.glitch ? 1 : 0;
    const flash = Math.max(0, 1 - s / 0.4) * 0.8;
    // Flat on the map (as the Ruse): the walls are a ring at the cut; tilted, they stand where they are.
    const foot = lerp(stage.cutAt(x, y) + (stage.slice.whole() ? 25 : stage.slice.raise() + 0.4), z0 - CAGE.under, tilt);
    const high = lerp(0.02, 1, tilt);
    const k = R / CAGE.meshR, kc = 0.985 * R / CAGE.meshR;
    const wallH = (CAGE.top + CAGE.under) * up * high / CAGE.meshH, coreH = (CAGE.coreTop + CAGE.under) * up * high / CAGE.meshH;
    if (up > 0.002) {
      const values = { clock: s, glitch, flash, alpha: 1, floorZ: lerp(foot + CAGE.under * high, z0, tilt) };
      const core = place(take('cyCore'), axes([kc, 0, 0], [0, kc, 0], [0, 0, coreH], [x, y, foot]));
      Object.assign(core.userData, values); core.userData.tint.set(...tint);
      const wall = place(take('cyWall'), axes([k, 0, 0], [0, k, 0], [0, 0, wallH], [x, y, foot]));
      Object.assign(wall.userData, values); wall.userData.tint.set(...tint);
    }
    // Ground_Circuit: spreading out as the cage goes up, gone as it folds.
    const F = R * CAGE.floor;
    const ground = place(take('cyFloor'), axes([F, 0, 0], [0, F, 0], [0, 0, 1], [x, y, z0 + 0.03]));
    Object.assign(ground.userData, { alpha: 0.9 * (1 - folding), reveal: 1.05 * easeOut3(s / 0.5), size: F / 4.4, clock: s });
    ground.userData.tint.set(...tint);
    // The device in the middle (×3, flat on the floor; grown at most twice, it stays small in its cage).
    const grow = grown(0.36, 12, g.at, 2);
    placeModel('cyCage', relAxes(frameAlong([1, 0, 0]), [90, 0, 0]), 0.01 * CAGE.scale * grow, [x, y, z0 + 0.03 * grow]).userData.glow.set(...CYPHER_GLOW[g.side]);
    // The 8 m glow (0.7 of (1, 5, 5)) inside, and the deploy's flash.
    const inner = [1, 1, 1], deep = mul3(tint, 0.5);
    glow([x, y, z0 + 0.3], R * 0.9 * Math.max(rise, 0.2), tint, tint, deep, 0.05 * up);
    if (s < 0.5) glow([x, y, z0 + 0.4], R * 1.15 * easeOut3(s / 0.5), inner, tint, deep, 0.35 * (1 - s / 0.5));
    // Sparks on the walls (Electric: 25 to 75 cm, 0.3 to 0.5 s, (1, 3, 4)), a few at a time.
    if (tilt > 0.5 && up > 0.3) for (let i = 0; i < 4; i++) {
      const period = 0.45, n = Math.floor(s / period + i / 4), at0 = (n - i / 4) * period, age = (s - at0) / lerp(0.3, 0.5, rnd(seed, n * 7 + i));
      if (age < 0 || age >= 1) continue;
      const a = rnd(seed, n * 13 + i) * 6.283, h = lerp(0.2, CAGE.coreTop, rnd(seed, n * 17 + i)) * up;
      const at = [x + Math.cos(a) * R, y + Math.sin(a) * R, z0 + h], size = lerp(0.25, 0.75, rnd(seed, n * 19 + i));
      sprite('branch', i % 2 ? [1, 1, 1] : tint, rnd(seed, n * 23 + i) * 4, at, size, size * 0.3, rnd(seed, n * 29 + i) * 6.283, 1 - age);
    }
  }

  // ── Spycam ─────────────────────────────────────────────────────────────────
  /** The Spycam: its back on its surface, its head turned to the look, the red light and the view while watched; then its darts. */
  function drawCamera(g, t) {
    const tint = CYPHER_TINT[g.side], glowRgb = CYPHER_GLOW[g.side];
    if (t >= g.open && t < g.close) {
      const facing = unrealAxes(g.rot);
      // The surface: the map's face nearest the point 24 cm behind the actor (found once).
      const face = once(g, 'face', () => stage.nearestFace(sub3(g.at, mul3(facing[0], SPYCAM.back)), 0.4, g.at));
      const n = face ? face.n : facing[0], wall = face ? face.at : sub3(g.at, mul3(facing[0], SPYCAM.back));
      const base = frameAlong(n, Math.abs(dot3(facing[2], n)) < 0.95 ? facing[2] : facing[1]);
      const grow = grown(0.37, 14, g.at, 5), s = 0.01 * SPYCAM.scale * grow;
      placeModel('cyCamBase', base, s, add3(wall, mul3(n, 0.002))).userData.glow.set(...mul3(glowRgb, 0.6));
      const [yaw, pitch] = lookAt(g, t), dir = unrealAxes([pitch, yaw, 0])[0];
      const head = frameAlong(dir, base[2]);
      const pivot = add3(wall, mul3(n, SPYCAM.pivotCm * s));
      const on = g.watched.find(([a, b]) => t >= a && (b == null || t < b));
      placeModel('cyCamHead', head, s, sub3(pivot, mul3(head[0], SPYCAM.pivotCm * s))).userData.glow.set(...mul3(glowRgb, on ? 1 : 0.5));
      // Camera_Decal: the circuit on the wall round it (50 × 30 × 20 at 0.43).
      const decal = place(take('cyDecal'), axes(mul3(base[1], 0.129 * grow), mul3(base[2], 0.086 * grow), base[0], add3(wall, mul3(n, 0.006))));
      Object.assign(decal.userData, { alpha: 0.8, reveal: 2, size: 0.3, clock: t / 1000 });
      decal.userData.tint.set(...tint);
      if (on) {
        const lens = add3(pivot, mul3(head[0], (SPYCAM.lensCm - SPYCAM.pivotCm) * s));
        const since = t - on[0];
        glow(lens, 0.07 * grow, [1, 0.75, 0.7], [1, 0.12, 0.06], [0.6, 0, 0], 0.95 * Math.max(0, 1 - (since % 1000) / 500));
        const L = SPYCAM.cone, w = L * Math.tan(SPYCAM.coneHalf);
        const cone = place(take('cyCone'), axes(mul3(head[0], L), mul3(head[1], w), mul3(head[2], w), lens));
        cone.userData.tint.set(...tint); cone.userData.alpha = clampJ(since / 300, 0, 1);
      }
    }
    for (const d of g.darts) drawDart(d, t, tint, glowRgb, CYPHER_BEAM[g.side]);
  }
  /** A Spycam dart: its flight in DartBeam's light, then on the enemy (or where it stuck), pinging every 2 s. */
  function drawDart(d, t, tint, glowRgb, beam) {
    if (t < d.launch || t >= d.close) return;
    const flying = t < d.hit, f = clampJ((t - d.launch) / Math.max(d.hit - d.launch, 1), 0, 1);
    const p = flying ? add3(d.from, mul3(sub3(d.at, d.from), f)) : d.onEnemy && d.path ? add3(pathAt(d.path, t), d.offset) : d.at;
    const frame = flying ? frameAlong(sub3(d.at, d.from)) : unrealAxes(d.rot);
    const grow = grown(0.27, 10, p, 5);
    placeModel('cyDart', relAxes(frame, [90, 0, 180]), 0.01 * SPYCAM.dartScale * grow, p).userData.glow.set(...glowRgb);
    const since = t - d.launch;
    if (since < SPYCAM.beamMs) {   // DartBeam: from the camera to the dart, 0.5 s
      const n = 24, points = [], half = [], length = Math.hypot(...sub3(p, d.from));
      for (let i = 0; i <= n; i++) { const q = add3(d.from, mul3(sub3(p, d.from), i / n)); points.push(q); half.push(0.03 * grown(0.024, 2.5, q, 60)); }
      ribbon('beam', points, half, { core: beam.core, main: beam.main, hot: [0, 0, 0], alpha: 1 - since / SPYCAM.beamMs, clock: t / 1000, length });
      glow(p, 0.12 * grow, [1, 1, 1], beam.main, mul3(beam.main, 0.4), 0.8 * (1 - since / SPYCAM.beamMs));
    }
    if (!flying && d.onEnemy) for (let k = d.hit; k < d.close; k += SPYCAM.pingMs) {
      const age = (t - k) / 600;
      if (age < 0 || age >= 1) continue;
      ball(p, lerp(0.2, 1.6, easeOut3(age)), tint, CY_WHITE, 0.4 * (1 - age));
      glow(p, 0.3 * grow, [1, 1, 1], tint, mul3(tint, 0.4), 0.9 * (1 - age));
    }
  }

  // ── Neural Theft ───────────────────────────────────────────────────────────
  /** The hat's flight to the body, the spider base's light while it sits, the enemies shown at each ping. */
  function drawHat(g, t, seed) {
    const tint = CYPHER_TINT[g.side];
    // The body's floor: the map's face under the replay's middle (a crouched or falling body's middle is lower than a standing one's).
    const rest = once(g, 'rest', () => [g.at[0], g.at[1], stage.floorUnder(g.at[0], g.at[1], g.at[2]) ?? g.at[2] - HAT.corpseLift]);
    if (t < g.close) {
      const f = clampJ((t - g.open) / Math.max(g.flight, 1), 0, 1);
      const from = add3(g.thrower ?? add3(rest, [0, 0, 1.2]), [0, 0, 0.3]);
      const p = f < 1 ? add3(add3(from, mul3(sub3(rest, from), easeOut3(f))), [0, 0, Math.sin(Math.PI * f) * 0.6]) : rest;
      const grow = grown(0.6, 18, p, 4);
      const frame = unrealAxes([0, (g.rot[1] ?? 0) + (f < 1 ? (1 - f) * 540 : 0), 0]);
      placeModel('cyHat', relAxes(frame, [0, -90, 0]), 0.01 * HAT.scale * grow, add3(p, [0, 0, 0.05 * grow])).userData.glow.set(...CYPHER_GLOW[g.side]);
      if (f >= 1) {
        // X_SpiderBase: the 60 cm glow, the light cone down onto it from 2.48 m (brighter in the second before a ping), sparks.
        const life = (t - g.open - g.flight) / 1000;
        const tele = Math.max(0, ...g.pings.map(q => (t > q - HAT.telegraphMs && t <= q ? (t - (q - HAT.telegraphMs)) / HAT.telegraphMs : 0)));
        glow(add3(rest, [0, 0, 0.12]), 0.2 * grow, CY_WHITE, tint, mul3(tint, 0.4), 0.25 * clampJ(life / 0.3, 0, 1));
        stand('cyShaft', tint, rest, 0.45 + 0.25 * tele, 2.48, (0.35 + 0.5 * tele) * clampJ(life / 0.4, 0, 1));
        for (let i = 0; i < 3; i++) {
          const n = Math.floor(life / 0.35 + i / 3), age = (life - (n - i / 3) * 0.35) / 0.3;
          if (age < 0 || age >= 1) continue;
          const a = rnd(seed, n * 11 + i) * 6.283, at = add3(rest, [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.1 + rnd(seed, n * 5 + i) * 0.4]);
          sprite('branch', i % 2 ? CY_WHITE : tint, rnd(seed, n + i) * 4, at, 0.16, 0.05, a, 1 - age);
        }
      }
    }
    // X_EnemyIcon over every enemy of Cypher alive at the ping, where they stood: 1.2 to 1.8 m, 3 s, a dark back at 0.5.
    let i = 0, last = null;
    for (const [ping, x, y, z] of g.icons) {
      i = ping === last ? i + 1 : 0; last = ping;
      const age = t - ping;
      if (age < 0 || age >= HAT.iconMs) continue;
      const fade = Math.min(1, age / 150) * Math.min(1, (HAT.iconMs - age) / 1000), feet = [x, y, z];
      const baseSize = lerp(0.6, 0.9, rnd(seed, i + ping)), size = baseSize * grown(baseSize * 2, 34, add3(feet, [0, 0, 2.5]), 3), over = add3(feet, [0, 0, 2.1 + size]);
      image('cyIconFill', [0.02, 0.04, 0.06], over, size * 1.2, size * 1.2, 0, 0.5 * fade, size);
      image('cyIconFill', tint, over, size, size, 0, 0.45 * fade, size);
      image('cyIconFrame', CY_WHITE, over, size, size, 0, fade, size);
      if (age < 350) image('cyStar', tint, over, size * 1.4, size * 1.4, rnd(seed, i) * 6.283, 1 - age / 350, size);
      if (age < 600) ball(add3(feet, [0, 0, 0.9]), lerp(0.3, 1.2, easeOut3(age / 600)), tint, CY_WHITE, 0.35 * (1 - age / 600));
    }
  }

  const draws = { tripwire: drawTripwire, cagetrap: drawCageTrap, cage: drawCage, camera: drawCamera, hat: drawHat };
  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      draws[shape.kind]?.(shape, t, seedOf(`effect:${shape.effect}`));
    },
  };
}
