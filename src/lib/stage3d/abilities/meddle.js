// Clove's Meddle in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Meddle (C:\Claude-tools\map-3d\index.html,
// passed with his look 2026-12-10), drawn from the shapes meddleShapes.ts makes out of the replay file. The game's own
// models and textures come from the abilities pack; how they are put together is rebuilt from the game's numbers, as
// the page does. From the game files (13.11): thrown at 29 m/s (Projectile_Smonk_DecayNade, gravity 0.45; it bounces
// off walls), it lies where it lands for 0.5 s (FuseTimer; the explode indicator marks the spot), then bursts there
// (GameObject_Smonk_Q_DecayExplosion, 4 m: Radius), decaying everyone inside. Its look:
//   in flight, SMO_Q_Projectile_PS: the orb (SMO_Q_Orb_SM, 7.5 cm, ×1.3), its belt (×1.4, SMO_Q_Orb_Belt), a 30 cm
//     ribbon living 0.45 s in SMO_Q_LUT's colours (the enemy's half-way to red: its TeamColor), a 45 cm bloom in its
//     first second;
//   on the floor, SMO_Q_Projectile_GroundIndicator_PS (1.2 s, cut short by the burst): the orb ×1.5 and the belt ×1.75
//     swelling and rippling faster, five spikes (SMO_Q_SpikeOrigin_SM, blue and pink), a bloom brightening and a violet
//     disc spreading on the floor;
//   bursting, SMO_Q_Explosion_PS (the enemy's: _FOE_PS), authored for 6 m and drawn at 4/6 of it: the flash
//     (SMO_Q_Impact_TFX, 6 frames), a blue bloom, a dark disc, the dome (SMO_E_Smoke-Half-100_SM ×12, at 4 m after
//     0.15 s, dissolving in 0.7 s; the enemy's tinted red) with its inside darkened (Mage_Q_Dome_Inner), the ring on the
//     floor (SMO_Q_GroundDecal_TFX, 0.8 s), the smoke (SMO_Q_Smoke_TFX_v2, 16 frames, 0.85 s), ten sparkles and 26
//     butterflies (SMO_ButterflyV2_VAT_SM, 1–2 s each, circling inside it, eroding).
// Rebuilt (the material graphs are not in the files): how the layers mix, the spikes' reach, the dark disc's strength,
// the sparkles' fade, and the butterflies' wingbeat (the game plays a 28-frame vertex animation; here the two wings
// turn about the body). Its random spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, abs, pow, sin, cos, sign, atan, fract,
  select, dot, normalize, positionLocal, positionWorld, normalWorld, cameraPosition, modelWorldMatrix, userData, uv as meshUV,
} from 'three/tsl';
import { add3, sub3, mul3, crossJ, normJ, axes, lerp, clampJ, curve, rnd, seedOf, unrealAxes, trackAt, ribbonGeometry, SHEETS } from './fx.js';

/** The pack's models Meddle needs, and the textures by role. */
export const MEDDLE_MODELS = ['meddle-orb', 'meddle-half', 'meddle-dome-inner', 'meddle-spike', 'meddle-butterfly'];
export const MEDDLE_ROLES = [
  'mdBubbleLut', 'mdLut', 'mdBeltLut', 'mdSmokeLut', 'mdTop', 'mdSwirl', 'mdWaves', 'mdHud', 'mdDecal', 'mdSmoke', 'mdImpact',
  'mdSparkle', 'mdNoise', 'mdDissolve',
];
/** The shapes' kinds Meddle draws. */
export const MEDDLE_KINDS = ['meddle'];

const MEDDLE = { orb: 1.3, belt: 1.4, lyingOrb: 1.5, lyingBelt: 1.75, trailMs: 450, trailW: 0.3, bloom: 0.225, fit: 400 / 600,
  dome: 0.12, decal: 9.17, impact: 2.56, shadow: 4, flash: 1.5, smoke: 4.48, flies: 26, sparkles: 10, spikeReach: 2.5 };
const MD_GROW = [0.5, 0.911, 0.999, 1.011, 1.023, 1.04, 1.052, 1.064, 1.076, 1.088, 1.1];   // the dome's and the ring's SizeScale
const MD_FADE = [1, 0.945, 0.802, 0.606, 0.394, 0.198, 0.055, 0];
const MD_LYING = {   // the ground indicator over its 1.2 s
  grow: [1, 1.034, 1.095, 1.006, 0.906, 0.994, 0.903, 1.025, 1.08, 1.263, 1.609], ripple: [1.367, 1.75, 2.174, 2.718, 4.058, 5.555, 6.296, 6.996, 8.168, 8.856, 8.952],
  spike: [0.5, 0.591, 0.692, 0.915, 1.03, 1.142, 1.346, 1.431, 1.497, 1.419, 1.294, 1.05, 1], spikes: [0.503, 0.942, 1.018, 0.978, 0.808, 0.917, 0.812, 1.002, 1.119, 1.464, 0.098],
  bloom: [0.7, 0.704, 0.72, 0.747, 0.789, 0.862, 0.947, 1.055, 1.191, 1.389, 2.117],
};
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
/** A game colour (linear, often over 1) at full brightness, as the screen shows it: its hue kept. */
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
/** A dark game colour (linear, under 1) as the screen shows it. */
const shownRGB = c => c.map(v => toScreen(clampJ(v, 0, 1)));
const MD_LINE = gameRGB([1.67, 0.15, 3]), MD_FLY = gameRGB([1.622, 1.571, 2]);
const MD_SIDE = {
  ally: { fill: shownRGB([0.0465, 0.0465, 0.4392]), edge: gameRGB([4.333, 0, 10]), glow: gameRGB([1.013, 0.486, 5]), foe: 0 },
  enemy: { fill: shownRGB([0.2865, 0.0104, 0.0242]), edge: gameRGB([10, 0.0789, 0]), glow: gameRGB([5, 0, 0]), foe: 1 },
};
// The ground indicator's spikes: their size along the spike, their turn (StartRotation: roll, pitch, yaw in turns), pink or blue.
const MD_SPIKES = [[2.15, [0, 0.14, 0.076], 0], [1.65, [0, 0.129, -0.219], 0], [1.65, [0, 0.15, 0.45], 0], [2.15, [0, 0, 0.17], 1], [1.45, [0, -0.02, -0.3], 1]];
const MD_BLUE = gameRGB([0.25, 0.42, 1]), MD_PINK = gameRGB([1, 0.3, 0.85]);
const BLOOM_FROM = gameRGB([1.4, 0.8, 8]), BLOOM_TO = gameRGB([2.042, 1.25, 25]);
const DISC = gameRGB([3.4, 0.1, 10]), DISC_OUT = gameRGB([0.14, 0.1, 0.5]), DISC_DEEP = shownRGB([0.14, 0.1, 0.5]);
const FLASH_TO = gameRGB([0.383, 0, 1]), FLASH_BLOOM = gameRGB([0.08, 0.08, 2]);
const DARK = [shownRGB([0.07, 0, 0.31]), shownRGB([0.05, 0, 0.2]), shownRGB([0.02, 0, 0.08])];
const SPARK_CYAN = gameRGB([0.45, 2.041, 3]), SPARK_VIOLET = gameRGB([0.78, 0.281, 3]);
const FLY_GLOW = [gameRGB([1.2, 0.9, 2]), gameRGB([0.9, 0.6, 2])];
/** The points of the ribbon behind the orb (its geometry's pieces). */
const TRAIL_POINTS = 24;

/**
 * Meddle's pools in `fx`, from the pack's models and textures (`assets`), and its draw by shape.
 */
export function createMeddle(fx, assets) {
  const { untone, untoneHeld, overlay, grown, glow, sprite, ribbon, place, take, facingSquare } = fx;
  const tex = assets.tex, models = assets.models;
  const v2 = () => new THREE.Vector2(), v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  // Colour rows are read whole: no smaller copies to blur them.
  for (const k of ['mdBubbleLut', 'mdLut', 'mdBeltLut', 'mdSmokeLut']) {
    tex[k].generateMipmaps = false; tex[k].minFilter = THREE.LinearFilter; tex[k].needsUpdate = true;
  }
  const lutRow = (lut, x) => texture(lut, vec2(clamp(x, 0.004, 0.996), 0.5)).rgb;
  /** The half of a round shell nearer the eye (false on the far half), whichever way its faces are wound. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);
  const rimOf = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld)))).oneMinus();

  // ── The materials the page made for Meddle ─────────────────────────────────
  /** SMO_Q_Orb_MI on the orb: SMO_Q_Bubble_LUT's colours stirred by the noise, lighter to its edge. */
  function orbMaterial(lut, noise) {
    const m = overlay();
    const clock = userData('clock', 'float'), alpha = userData('alpha', 'float'), bright = userData('bright', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), rim = rimOf();
      const n = texture(noise, vec2(st.x.mul(2).sub(clock.mul(0.1)), st.y.mul(2).sub(clock.mul(0.5)))).r;
      const c = mix(lutRow(lut, n.mul(0.3).add(rim.mul(0.15)).add(0.55)).mul(0.75), vec3(1, 0.88, 1), clamp(pow(rim, 2.5).mul(0.7).add(bright.sub(1).mul(0.1)), 0, 0.85));
      return vec4(untone(c), alpha);
    })();
    return m;
  }
  /** SMO_Q_Orb_Belt round the orb: SMO_Orb_TopLayer's bands running round it over SMO_Q_Generic's swirl, in
   *  SMO_Q_Belt_LUT's colours; on the floor its ripple runs out through it. */
  function beltMaterial(lut, top, swirl) {
    const m = overlay();
    const clock = userData('clock', 'float'), alpha = userData('alpha', 'float'), ripple = userData('ripple', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), rim = rimOf();
      const band = texture(top, vec2(st.x.sub(clock.mul(0.5)), st.y));
      const s = texture(swirl, vec2(st.x.mul(2).sub(clock.mul(0.3)), st.y.add(clock.mul(0.2)))).r;
      const wave = sin(st.y.mul(18).sub(clock.mul(ripple).mul(6))).mul(0.5).add(0.5).mul(ripple.div(9));
      const k = clamp(band.g.mul(0.7).add(band.b.mul(0.5)).add(s.mul(0.35)).add(wave.mul(0.5)), 0, 1);
      return vec4(untone(lutRow(lut, k.mul(0.8).add(rim.mul(0.2)))), clamp(smoothstep(0.25, 0.9, k).mul(0.7).add(rim.mul(0.3)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** SMO_Q_Projectile_Trail: SMO_Q_LUT's colours from the head to the end, SMO_C_HUD_Waves running through; the
   *  enemy's half-way to red (TeamColor: DefaultEnemyColor 1, 0, 0 at 0.5). */
  function trailMaterial(lut, waves) {
    const m = overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float');
    const from = userData('from', 'float'), reach = userData('reach', 'float'), foe = userData('foe', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), age = clamp(from.add(st.x.mul(reach)), 0, 1), d = abs(st.y.mul(2).sub(1));
      const c = mix(lutRow(lut, age.mul(0.85).add(0.05)), vec3(1, 0.08, 0.1), foe.mul(0.5));
      const w = texture(waves, vec2(st.x.mul(length).div(12).sub(clock.mul(1.2)), st.y)).r;
      return vec4(untone(c), smoothstep(0.45, 1, d).oneMinus().mul(w.mul(0.6).add(0.4)).mul(age.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** SMO_Q_Bubble on the half dome (its pole along x), the near half: SMO_Q_Waves_Blurry scrolling up it picks
   *  SMO_Q_Bubble_LUT's colours under its tint; its rim in FresnelColor; DepthHighlightColor where it meets the floor;
   *  eaten by the noise as it dissolves. The enemy's: FOE Tint Color at 0.75 and a red rim. */
  function bubbleMaterial(lut, waves, noise) {
    const m = overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), dissolve = userData('dissolve', 'float');
    const foe = userData('foe', 'float'), bright = userData('bright', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV();
      const rim = clamp(pow(rimOf(), 1.5).mul(4 * 0.7), 0, 1);
      const w = texture(waves, vec2(st.x.mul(2), st.y.sub(clock.mul(0.5)))).r;
      let c = lutRow(lut, w.mul(0.75).add(rim.mul(0.25))).mul(vec3(...gameRGB([0.555, 0.506, 1])));
      c = mix(c, mix(vec3(...gameRGB([1.11, 0.3, 3])), vec3(1, 0.05, 0.05), foe), rim.mul(0.8));
      const base = smoothstep(0, 5, positionLocal.x).oneMinus();
      c = mix(c, vec3(...MD_LINE), base.mul(0.8));
      c = mix(c, vec3(...gameRGB([2, 0.4, 0.48])), foe.mul(0.75).mul(rim.oneMinus().mul(0.6).add(0.4)));
      c = mix(c, vec3(1), clamp(bright.sub(1).div(3), 0, 1).mul(0.3));
      const keep = smoothstep(dissolve, dissolve.add(0.12), texture(noise, vec2(st.x.mul(3), st.y.mul(2))).r.mul(0.9).add(0.1));
      return vec4(untoneHeld(c), clamp(rim.add(w.mul(0.18)).add(0.08).add(base.mul(0.6)), 0, 1).mul(keep).mul(alpha));
    })();
    return m;
  }
  /** SMO_Q_Bubble_Backside on the inner dome, its far half above the floor: the inside tinted (BG_Bubble_Color, brightening). */
  function insideMaterial() {
    const m = overlay();
    const alpha = userData('alpha', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      Discard(nearHalf());
      Discard(positionWorld.z.lessThan(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).z));
      return vec4(untone(tint), alpha);
    })();
    return m;
  }
  /** SMO_Q_GroundDecal on the floor: SMO_Q_GroundDecal_TFX's spiky line wrapped round the centre (Radius Scale 1.1),
   *  Color over Color2, shaken by the noise and eaten as it dissolves. */
  function decalMaterial(mask, noise) {
    const m = overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), dissolve = userData('dissolve', 'float');
    const fill = userData('fill', 'vec3'), line = userData('line', 'vec3');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length().mul(1.1);
      Discard(r.greaterThanEqual(1));
      const shake = texture(noise, p.mul(0.9).add(vec2(clock.mul(0.1), clock.mul(-0.075)))).r.sub(0.5).mul(0.06);
      const u = atan(p.y, p.x).div(2 * Math.PI).add(0.5);
      const spikes = texture(mask, vec2(u.mul(5), clamp(r.add(shake), 0.002, 0.998))).r;
      const inside = smoothstep(0.78, 0.86, r).oneMinus();
      const keep = smoothstep(dissolve, dissolve.add(0.15), texture(noise, p.mul(1.4).add(0.3)).r.mul(0.9).add(0.1));
      return vec4(untoneHeld(mix(fill, line, clamp(spikes.mul(1.4), 0, 1))), max(spikes, inside.mul(0.45)).mul(keep).mul(alpha));
    })();
    return m;
  }
  /** SMO_Q_Smoke on its puff: a frame of SMO_Q_Smoke_TFX_v2 (its shape in alpha) coloured by SMO_Q_Smoke_LUT, its
   *  dark edges in BloomColor (the enemy's red). */
  function smokeMaterial(sheet, lut) {
    const m = overlay();
    const cell = userData('cell', 'vec4'), alpha = userData('alpha', 'float'), edge = userData('edge', 'vec3'), turn = userData('turn', 'vec2');
    m.colorNode = Fn(() => {
      const q = positionLocal.xy;
      const r = vec2(q.x.mul(turn.x).sub(q.y.mul(turn.y)), q.x.mul(turn.y).add(q.y.mul(turn.x))).mul(vec2(0.5, -0.5)).add(0.5);
      const s = texture(sheet, cell.xy.add(clamp(r, 0.004, 0.996).mul(cell.zw)));
      return vec4(untoneHeld(mix(edge, lutRow(lut, s.r).mul(1.1), smoothstep(0.1, 0.55, s.r))), s.a.mul(alpha));
    })();
    return m;
  }
  /** SMO_Butterfly-VAT on the game's butterfly (its body along x, its two wings raised): the wings beat about the
   *  body, lilac, eroded by the noise as it goes. The mesh's two marker triangles (its bounds, for the vertex
   *  animation) are left out. */
  function flyMaterial(noise) {
    const m = overlay();
    const alpha = userData('alpha', 'float'), flap = userData('flap', 'float'), erode = userData('erode', 'float'), tint = userData('tint', 'vec3');
    m.positionNode = Fn(() => {
      const p = positionLocal, a = flap.mul(sign(p.y)), c = cos(a), s = sin(a);
      const beat = vec3(p.x, p.y.mul(c).sub(p.z.mul(s)), p.y.mul(s).add(p.z.mul(c)));
      return select(abs(p.y).greaterThan(12), vec3(0), beat);
    })();
    m.colorNode = Fn(() => {
      const st = meshUV();
      const keep = smoothstep(erode, erode.add(0.2), texture(noise, st.mul(1.5)).r.mul(0.9).add(0.1));
      return vec4(untoneHeld(mix(tint, vec3(1), smoothstep(0.5, 0, st.sub(0.6).length()).mul(0.3))), keep.mul(alpha));
    })();
    return m;
  }
  /** SMO_Q_Sparkles (additive): a frame of SMO_Q_Sparkle_TFX, its core white-hot at first, its glow in the colour. */
  function sparkleMaterial(sheet) {
    const m = overlay();
    m.blending = THREE.AdditiveBlending;
    const cell = userData('cell', 'vec4'), tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), hot = userData('hot', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5));
      const s = texture(sheet, cell.xy.add(q.mul(cell.zw))).r;
      return vec4(untone(mix(tint, vec3(1), smoothstep(0.35, 0.9, s).mul(hot))), pow(s, 1.6).mul(alpha));
    })();
    return m;
  }
  /** SMO_Q_SpikyDistortion on a spike: its colour, lighter and fainter to its tip. */
  function spikeMaterial() {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const along = clamp(positionLocal.x.div(6.4), 0, 1);
      return vec4(untoneHeld(mix(tint, vec3(1), along.mul(0.5))), clamp(rimOf().mul(0.6).add(0.35), 0, 1).mul(along.mul(0.6).oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** A ring on the floor: its line `width` (of the radius) wide at the edge, a soft glow inside it (the page's floorRing). */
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

  // ── The pools ─────────────────────────────────────────────────────────────
  const orbModel = models['meddle-orb'].geometry;
  fx.simplePool('mdOrb', orbModel, orbMaterial(tex.mdBubbleLut, tex.mdNoise), () => ({ clock: 0, alpha: 1, bright: 1 }));
  fx.simplePool('mdBelt', orbModel, beltMaterial(tex.mdBeltLut, tex.mdTop, tex.mdSwirl), () => ({ clock: 0, alpha: 1, ripple: 0 }));
  // The ribbon: each mesh its own geometry, as each is bent its own way in a frame.
  const trailLook = trailMaterial(tex.mdLut, tex.mdHud);
  fx.pool('mdTrail', () => {
    const m = new THREE.Mesh(ribbonGeometry(TRAIL_POINTS), trailLook);
    Object.assign(m.userData, { alpha: 1, clock: 0, length: 1, from: 0, reach: 1, foe: 0 });
    return m;
  });
  fx.simplePool('mdDome', models['meddle-half'].geometry, bubbleMaterial(tex.mdBubbleLut, tex.mdWaves, tex.mdDissolve), () => ({ alpha: 1, clock: 0, dissolve: 0, foe: 0, bright: 1 }));
  fx.simplePool('mdInside', models['meddle-dome-inner'].geometry, insideMaterial(), () => ({ alpha: 1, tint: v3() }));
  fx.simplePool('mdDecal', fx.square, decalMaterial(tex.mdDecal, tex.mdDissolve), () => ({ alpha: 1, clock: 0, dissolve: 0, fill: v3(), line: v3() }));
  fx.simplePool('mdSmoke', fx.square, smokeMaterial(tex.mdSmoke, tex.mdSmokeLut), () => ({ cell: v4(), alpha: 1, edge: v3(), turn: v2() }));
  fx.simplePool('mdSpike', models['meddle-spike'].geometry, spikeMaterial(), () => ({ tint: v3(), alpha: 1 }));
  fx.simplePool('mdSparkle', fx.square, sparkleMaterial(tex.mdSparkle), () => ({ cell: v4(), tint: v3(), alpha: 1, hot: 1 }));
  fx.simplePool('mdFly', models['meddle-butterfly'].geometry, flyMaterial(tex.mdDissolve), () => ({ alpha: 1, flap: 0, erode: 0, tint: v3() }));
  fx.simplePool('mdImpact', fx.square, fx.spriteMaterial(tex.mdImpact, SHEETS.mdImpact[2]), () => ({ cell: v4(), tint: v3(), alpha: 1 }));
  fx.simplePool('mdRing', fx.square, floorRingMaterial(), () => ({ tint: v3(), alpha: 1, width: 0.05, dashes: 0, clock: 0 }));

  /** A ring on the floor about `at`: radius `r`, its line `w` metres wide, lifted a little off the floor. */
  function floorRing(at, r, w, tint, alpha, t) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const mesh = place(take('mdRing'), axes([r, 0, 0], [0, r, 0], [0, 0, 1], [at[0], at[1], at[2] + 0.03]));
    Object.assign(mesh.userData, { alpha: Math.min(alpha, 1), width: clampJ(w / r, 0.002, 0.5), dashes: 0, clock: t / 1000 });
    mesh.userData.tint.set(...tint);
  }

  // ── The draws ─────────────────────────────────────────────────────────────
  /** The orb at `p` (`orb` times its 7.5 cm) with its belt (`belt` times), turning; `ripple` on the floor. */
  function orb(p, clock, grow, orbK, beltK, ripple, bright) {
    const k = 0.01 * orbK * grow, spin = clock * 4, X = [Math.cos(spin), Math.sin(spin), 0], Y = [-Math.sin(spin), Math.cos(spin), 0];
    Object.assign(place(take('mdOrb'), axes(mul3(X, k), mul3(Y, k), [0, 0, k], p)).userData, { clock, alpha: 1, bright });
    const kb = 0.01 * beltK * grow;
    Object.assign(place(take('mdBelt'), axes(mul3(Y, kb), mul3(X, -kb), [0, 0, kb], p)).userData, { clock, alpha: 0.9, ripple });
  }
  /** The ribbon behind the orb: what it left in the last 0.45 s, narrowing to nothing as it ages; it stops where the orb lands. */
  function trail(g, t, side) {
    const head = Math.min(t, g.landed), tail = Math.max(g.launch, g.track[0][0], t - MEDDLE.trailMs), span = head - tail;
    if (span <= 10) return;
    const points = [], half = [];
    for (let i = 0; i <= TRAIL_POINTS; i++) {
      const back = head - (i / TRAIL_POINTS) * span, at = trackAt(g.track, back);
      if (!at) return;
      points.push(at.p); half.push(MEDDLE.trailW / 2 * Math.max(1 - (t - back) / MEDDLE.trailMs, 0) * grown(0.3, 3, at.p, 4));
    }
    ribbon('mdTrail', points, half, { alpha: 0.95, clock: t / 1000, length: Math.hypot(...sub3(points[0], points[TRAIL_POINTS])) + 0.5,
      from: (t - head) / MEDDLE.trailMs, reach: span / MEDDLE.trailMs, foe: side.foe });
  }
  /** The ground indicator, `ms` after the orb landed. */
  function lying(g, ms, clock, t) {
    const at = g.at, life = ms / 1200, grow = grown(0.2, 9, at, 8), swell = curve(MD_LYING.grow, life);
    const p = add3(at, [0, 0, 0.075 * MEDDLE.lyingBelt * swell * grow]);
    orb(p, clock, grow, MEDDLE.lyingOrb * swell, MEDDLE.lyingBelt * swell, curve(MD_LYING.ripple, life), 1 + 2.5 * life);
    const along = curve(MD_LYING.spike, life), all = curve(MD_LYING.spikes, life);
    for (const [size, [roll, pitch, yaw], pink] of MD_SPIKES) {
      const [x, y, z] = unrealAxes([pitch * 360, yaw * 360, roll * 360]);
      const long = 0.01 * size * along * all * MEDDLE.spikeReach * grow, thin = 0.01 * 0.65 * all * grow;
      const spike = place(take('mdSpike'), axes(mul3(x, long), mul3(y, thin), mul3(z, thin), p));
      spike.userData.tint.set(...(pink ? MD_PINK : MD_BLUE)); spike.userData.alpha = 0.95;
    }
    // The bloom (Vampire_Plane ×3.65, 21 cm), violet and brightening; the indicator's disc spreading on the floor (1.31 m in 1.2 s).
    glow(p, 0.21 * curve(MD_LYING.bloom, life) * grow, [1, 0.92, 1], BLOOM_FROM.map((v, k) => lerp(v, BLOOM_TO[k], life)), [0.1, 0, 0.3], 2 * curve([0.1, 0.116, 0.221, 0.5], life));
    const disc = 1.31 * life;
    floorRing(at, disc, 0.03, DISC, 0.55, t);
    if (disc > 0.05) {
      const fill = place(take('glow'), axes([disc, 0, 0], [0, disc, 0], [0, 0, 1], add3(at, [0, 0, 0.025])));
      fill.userData.inner.set(...DISC); fill.userData.outer.set(...DISC_OUT); fill.userData.deep.set(...DISC_DEEP);
      fill.userData.alpha = 0.3;
    }
  }
  /** The burst at `at` (on the floor), `s` seconds after it: authored for 6 m, drawn at 4/6. */
  function burst(at, s, seed, side) {
    const fit = MEDDLE.fit;
    // The flash: SMO_Q_Impact's six frames on a plane, 0.1 s in for 0.3 s, growing ×1 → 2, white to violet.
    const li = (s - 0.1) / 0.3;
    if (li >= 0 && li < 1) {
      const h = MEDDLE.impact * fit * curve([1, 1.247, 1.464, 1.648, 1.797, 1.907, 1.976, 1.999], li);
      sprite('mdImpact', MD_FLY.map((v, k) => lerp(v, FLASH_TO[k], li)), curve([0, 0.415, 0.819, 1], li) * 5.99, add3(at, [0, 0, 0.3]), h, h, rnd(seed, 1) * 6.283, curve(MD_FADE, li));
    }
    // The bloom: 3 m, blue (0.08, 0.08, 2), 0.1 s in for 0.3 s, growing ×1 → 2.2.
    if (li >= 0 && li < 1) glow(add3(at, [0, 0, 0.6]), MEDDLE.flash * fit * curve([1, 1.066, 1.238, 1.472, 1.728, 1.962, 2.134, 2.2], li), [0.85, 0.85, 1], FLASH_BLOOM, [0, 0, 0.15], curve([1, 0.999, 0.911, 0.722, 0.485, 0.25, 0.071, 0], li));
    // The dark disc behind it (SMO_CircleParticle_Dark, Simple_Plane ×2.5 growing ×0.5 → 1.5, 0.2 s in for 0.5 s).
    const ls = (s - 0.2) / 0.5;
    if (ls >= 0 && ls < 1) {
      const r = MEDDLE.shadow * fit * lerp(0.5, 1.5, ls), dark = place(take('glow'), facingSquare(r, r, add3(at, [0, 0, 0.5]), 0, 0));
      dark.userData.inner.set(...DARK[0]); dark.userData.outer.set(...DARK[1]); dark.userData.deep.set(...DARK[2]);
      dark.userData.alpha = 0.45 * curve([0, 0.467, 0.996, 1.004, 1.004, 0.997, 0.871, 0.621, 0.334, 0.098, 0], ls);
    }
    // The dome: 0.15 s in for 0.7 s, at 4 m within 0.15 s, its inside tinted.
    const ld = (s - 0.15) / 0.7;
    if (ld >= 0 && ld < 1) {
      const k = MEDDLE.dome * fit * curve(MD_GROW, ld), spin = rnd(seed, 7) * 6.283, X = [Math.cos(spin), Math.sin(spin), 0], Y = [-Math.sin(spin), Math.cos(spin), 0];
      const dome = place(take('mdDome'), axes([0, 0, k], mul3(X, k), mul3(Y, k), at));
      Object.assign(dome.userData, { alpha: curve([1, 1, 1, 1, 1, 0.933, 0.8, 0.667, 0.4, 0.133, 0], ld), clock: s, dissolve: curve([0, 0.234, 0.665, 1], ld) * 0.85, foe: side.foe,
        bright: curve([1, 1.714, 2.548, 3.262, 3.972, 3.76, 3.221, 2.529, 1.831, 1.206, 1], ld) });
      const inside = place(take('mdInside'), axes([k, 0, 0], [0, k, 0], [0, 0, k], at));
      inside.userData.tint.set(...shownRGB(mul3([0.0272, 0.0118, 0.1441], curve([1, 1.952, 3.063, 4.016, 4.962, 4.674, 3.955, 3.033, 2.105, 1.273, 1], ld))));
      inside.userData.alpha = 0.55 * curve(MD_FADE, ld);
    }
    // The ring on the floor: 0.15 s in for 0.8 s (ParticleCube ×700: 9.17 m across its middle at full size).
    const lr = (s - 0.15) / 0.8;
    if (lr >= 0 && lr < 1) {
      const R = MEDDLE.decal * fit * curve(MD_GROW, lr), ring = place(take('mdDecal'), axes([R, 0, 0], [0, R, 0], [0, 0, 1], add3(at, [0, 0, 0.04])));
      Object.assign(ring.userData, { alpha: 0.7 * Math.min(curve([0, 1.333, 1.981, 1.968, 1.703, 1.263, 1.014, 0.764, 0.318, 0.04, 0], lr), 1), clock: s, dissolve: curve([0, 0.069, 0.408, 1], lr) * 0.85 });
      ring.userData.fill.set(...side.fill); ring.userData.line.set(...MD_LINE);
    }
    // The smoke: one puff, 0.27 s in for 0.85 s (the half dome ×9 across, ×2 deep, turned to the eye), growing ×1 → 1.5, 60 cm down.
    const lk = (s - 0.27) / 0.85;
    if (lk >= 0 && lk < 1) {
      const r = MEDDLE.smoke * fit * curve([1, 1.207, 1.349, 1.436, 1.483, 1.501, 1.502, 1.5], lk), rot = (rnd(seed, 12) * 0.2 - 0.1) * 6.283;
      const f = Math.min(Math.floor(curve([0, 0.487, 0.844, 1], lk) * 16), 15);
      const puff = place(take('mdSmoke'), facingSquare(r, r, add3(at, [0, 0, -0.6 * fit]), 0, 1));
      puff.userData.cell.set((f % 4) / 4, Math.floor(f / 4) / 4, 1 / 4, 1 / 4);
      puff.userData.turn.set(Math.cos(rot), Math.sin(rot)); puff.userData.edge.set(...side.edge);
      puff.userData.alpha = 0.6 * curve([0.25, 0.999, 0.997, 0.971, 0.863, 0.7, 0.523, 0.329, 0.159, 0.047, 0], lk);
    }
    // Ten sparkles off a 1 m ball at 20–30 m/s, slowed (drag 5), 0.2–0.5 s each, 2–4 m shrinking to a fifth, cyan or violet.
    for (let i = 0; i < MEDDLE.sparkles; i++) {
      const tau = s - 0.1, l = tau / lerp(0.2, 0.5, rnd(seed, 20 + i));
      if (l < 0 || l >= 1) continue;
      const az = rnd(seed, 40 + i) * 6.283, el = Math.asin(rnd(seed, 60 + i)), dir = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
      const p = add3(at, mul3(dir, fit * (1 + lerp(20, 30, rnd(seed, 80 + i)) / 5 * (1 - Math.exp(-5 * tau)))));
      const r = 0.5 * lerp(2, 4, rnd(seed, 100 + i)) * fit * lerp(1, 0.2, l);
      const f = Math.floor(rnd(seed, 140 + i) * 6), spark = place(take('mdSparkle'), facingSquare(r, r, p, rnd(seed, 160 + i) * 6.283, r));
      spark.userData.cell.set((f % 3) / 3, Math.floor(f / 3) / 2, 1 / 3, 1 / 2);
      spark.userData.tint.set(...(rnd(seed, 120 + i) < 0.5 ? SPARK_CYAN : SPARK_VIOLET));
      spark.userData.alpha = 1 - l; spark.userData.hot = 1 - l;
    }
    // 26 butterflies, born in 0.1–0.4 s, 1–2 s each: set within ±4 m of it (the upper half; Orbit), circling it at
    // 0.1–0.2 turns a second, drifting out or in (±0.5 m/s, drag 1), 3–8 times the game's 11 cm wingspan, growing in
    // and out, eroded over their life.
    for (let i = 0; i < MEDDLE.flies; i++) {
      const born = 0.1 + (i === 0 ? 0 : rnd(seed, 200 + i) * 0.3), age = s - born, l = age / (1 + rnd(seed, 230 + i));
      if (l < 0 || l >= 1) continue;
      const o = [(rnd(seed, 260 + i) * 2 - 1) * 4 * fit, (rnd(seed, 290 + i) * 2 - 1) * 4 * fit, (0.1 + Math.abs(rnd(seed, 320 + i) * 2 - 1) * 0.9) * 4 * fit];
      const way = rnd(seed, 350 + i) < 0.5 ? -1 : 1, a = rnd(seed, 410 + i) * 6.283 + way * lerp(0.1, 0.2, rnd(seed, 380 + i)) * 2 * Math.PI * age;
      const c = Math.cos(a), sn = Math.sin(a), flat = Math.hypot(o[0], o[1]) || 1, out = lerp(-0.5, 0.5, rnd(seed, 440 + i)) * (1 - Math.exp(-age));
      const rx = o[0] + (o[0] / flat) * out, ry = o[1] + (o[1] / flat) * out;
      const p = add3(at, [rx * c - ry * sn, rx * sn + ry * c, o[2] + 0.15 * Math.sin(age * 3 + i)]);
      const ahead = normJ([-(rx * sn + ry * c) * way, (rx * c - ry * sn) * way, 0.1]), left = normJ(crossJ([0, 0, 1], ahead)), up = crossJ(ahead, left);
      const k = 0.01 * lerp(3, 8, rnd(seed, 470 + i)) * fit * curve([0, 0.667, 0.991, 1, 1, 1, 1, 1, 0.991, 0.333, 0], l) * grown(0.2, 4, p, 3);
      if (!(k > 0)) continue;
      const fly = place(take('mdFly'), axes(mul3(ahead, k), mul3(left, k), mul3(up, k), p));
      Object.assign(fly.userData, { alpha: 0.9, erode: curve([0, 0.055, 0.198, 0.394, 0.606, 0.802, 0.945, 1], l) * 0.9,
        flap: -0.4 + 0.8 * Math.sin(2 * Math.PI * (age * lerp(3.5, 5, rnd(seed, 500 + i)) + rnd(seed, 530 + i))) });
      fly.userData.tint.set(...MD_FLY);
      // A faint lilac glow round each (the game's are lit: its material is unlit and they bloom).
      glow(p, 7 * k, FLY_GLOW[0], FLY_GLOW[1], [0.2, 0.05, 0.4], 0.12 * (1 - fly.userData.erode));
    }
  }
  /** Meddle: the orb in flight with its belt, bloom and ribbon; lying 0.5 s where it landed; then the burst. */
  function drawMeddle(g, t, seed) {
    const side = MD_SIDE[g.side === 'enemy' ? 'enemy' : 'ally'];
    if (t < g.burst) {
      const clock = (t - g.launch) / 1000;
      if (t >= g.landed) lying(g, t - g.landed, clock, t);
      else {
        const now = trackAt(g.track, t);
        if (now) {
          const grow = grown(0.2, 9, now.p, 8);
          orb(now.p, clock, grow, MEDDLE.orb, MEDDLE.belt, 0, 1);
          // BG_Bloom: once as it is thrown, growing to 45 cm in its one second of life.
          if (clock < 1) glow(now.p, MEDDLE.bloom * clock * grow, [1, 0.92, 1], side.glow, [0.12, 0, 0.3], 2 * curve([0, 0.476, 1.007, 0.975, 0.87, 0.661, 0.48, 0.302, 0.148, 0.039, 0], clock));
        }
      }
    }
    if (t < g.landed + MEDDLE.trailMs) trail(g, t, side);
    if (t >= g.burst) burst(g.at, (t - g.burst) / 1000, seed, side);
  }

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      drawMeddle(shape, t, seedOf(`effect:${shape.effect}`));
    },
  };
}
