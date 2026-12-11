// Fade in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Haunt, Seize, Prowler and Nightfall
// (C:\Claude-tools\map-3d\index.html, proof v2.2, passed with his look 2026-12-11), drawn from the shapes fadeShapes.ts makes
// out of the replay file. The game's own models, textures and the Prowler's baked run, leap and bite come from the abilities
// pack; how they are put together is the page's, copied as it is, its globals swapped for the app's effects kit (by
// C:\Claude-tools\map-3d\checks\gen_fade_app.py), then the app's glue (the pools, at the end). A change to the page's Fade
// goes here too. Each in the team's own look: blue for the viewer's team, red for the other.
// From the game files (13.11):
// Haunt: the orb (Fade_E_Projectile: the ink ball, its swooshes, its ribbon) to the floor; the telegraph and the root (the
//   decal, three stems, the zip, the burst, ink roots); 492 ms after it lands the watcher head 3.3 m up with its horns and red
//   eyes, looking 1.5 s; then its time-out implosion or, shot, its burst. Who it saw: the reveal mark while seen (held 0.7 s),
//   and a Terror Trail (12 s) behind them. Dropped in flight, an ink pop where it dropped.
// Seize: the orb (BH_OrbCage) and its two ribbons to the floor; the burst (three inkplosions), the range pulse (7 m, 0.7 s),
//   the dark wall ring and the ink mist growing out in 0.7 s, the core gathering in it; with no one caught it fizzles at
//   +891 ms, else the core floats in the middle with a tether to each caught enemy until the zone ends (5.2 s) and pops.
// Prowler: the creature (AB_BountyHunter_S0_4_TrailCreature) along its replay path, pitched by its climb and banked by its
//   turn, its ink tail (as on the 2D map), red whiskers and ink drops; the spawn burst, the fangs when it leaps, the dissolve
//   where it ends, and the Nearsight dark on the bitten enemy's head for 2.75 s.
// Nightfall: the stain on every surface of its lane (the map stage's stain pass) with the henna flowing in it and its front
//   running out with the ten zones, the spirit geysers, the seeker tendrils, and an 8 s Terror Trail behind each enemy it hit.
// Its random spreads are seeded by the effect, so they differ from the page's, not in kind.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, smoothstep, step, max, min, abs, pow, sin, cos, atan,
  select, dot, normalize, positionLocal, positionWorld, normalWorld, cameraPosition, modelWorldMatrix, userData, attribute, uv as meshUV,
} from 'three/tsl';
import {
  DEG, add3, sub3, mul3, crossJ, normJ, axes, frameAlong, unrealAxes, lerp, clampJ, curve, easeOut3, rnd, seedOf, ribbonGeometry, SHEETS,
} from './fx.js';

/** The pack's models Fade needs, and the textures by role. */
export const FADE_MODELS = [
  'fade-haunt-proj-orb', 'fade-haunt-proj-twist', 'fade-haunt-proj-twist-revnorm', 'fade-haunt-head-core', 'fade-haunt-head-wisps',
  'fade-haunt-eye-l', 'fade-haunt-eye-r', 'fade-haunt-eye-wisp-l', 'fade-haunt-eye-wisp-r', 'fade-haunt-ink-coil', 'fade-haunt-ink-twist1',
  'fade-haunt-ink-twist2', 'fade-haunt-ink-root', 'fade-haunt-stem1', 'fade-haunt-stem2', 'fade-haunt-stem3', 'fade-haunt-stemzip-twist',
  'fade-haunt-stemzip-core', 'fade-haunt-sphere', 'fade-haunt-swirl', 'fade-seize-orb', 'fade-seize-core', 'fade-seize-goocage',
  'fade-seize-zone-cylinder', 'fade-seize-pulse-cylinder', 'fade-seize-inkplosion-hor', 'fade-seize-inkplosion-vert',
  'fade-seize-inkplosion-ang', 'fade-seize-swirlball', 'fade-seize-swirl-glide', 'fade-seize-hand', 'fade-seize-forearm',
  'fade-nightfall-seeker-trails', 'fade-prowler-head', 'fade-prowler-spawn-swirl', 'fade-prowler-spawn-swirl01', 'fade-prowler-spawn-swirl02',
];
export const FADE_ROLES = [
  'fdLut', 'fdFoeLut', 'fdNoise', 'fdThorne', 'fdTile', 'fdUVNoise', 'fdHenna', 'fdHennaG', 'fdTendril', 'fdEyeMask', 'fdFlare', 'fdRing',
  'fdPoof', 'fdPuff', 'fdInk', 'fdGlob', 'fdBite', 'fdGeyser', 'fdBeam', 'fdZone', 'fdBorder', 'fdStrand', 'fdSplash', 'fdTether', 'fdWrap',
  'fdQDF', 'fdQMRAE', 'fdCatDF', 'fdCatEyes', 'fdDissolve', 'fdLead', 'fdCells', 'fdFlow', 'fdSmoke', 'fdLow', 'fdEat',
];
export const FADE_KINDS = ['haunt', 'seize', 'prowler', 'nightfall'];

// The game's colours as the page takes them: an emissive's colour (its brightest channel to 1) and a plain one, in display values.
const toScreen = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const gameRGB = c => { const m = Math.max(...c, 1e-6); return c.map(v => toScreen(Math.max(v, 0) / m)); };
const shownRGB = c => c.map(v => toScreen(clampJ(v, 0, 1)));
const smoothJ = (lo, hi, x) => { const t = clampJ((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
/** A player's feet below the middle their path keeps (the capsule's half height, 93.3 cm). */
const FEET_BELOW = 0.933;

/**
 * Fade's pools in `fx`, from the pack's models and textures (`assets`), the stain pass on `stage`, and her draw by shape.
 */
export function createFade(fx, assets, stage) {
  const tex = assets.tex, models = assets.models;
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  const now = { t: 0 };
  const poses = models['fade-prowler-head'].poses;
  // Colour rows are read whole: no smaller copies to blur them.
  for (const k of ['fdLut', 'fdFoeLut']) { tex[k].generateMipmaps = false; tex[k].minFilter = THREE.LinearFilter; tex[k].needsUpdate = true; }
  const lutRow = (lut, x) => texture(lut, vec2(clamp(x, 0.004, 0.996), 0.5)).rgb;
  /** The half of a round shell nearer the eye (false on the far half), whichever way its faces are wound. */
  const nearHalf = () => dot(positionWorld.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz), cameraPosition.sub(positionWorld)).greaterThan(0);
  /** The surface's normal turned towards the eye (the game's meshes are wound the other way round). */
  const facingNormal = () => {
    const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld));
    return select(dot(n, eye).lessThan(0), n.negate(), n);
  };
  /** What a shape keeps once worked out (the Seize's floor, Nightfall's lane), without writing into it. */
  const kept = new WeakMap();
  const once = (g, key, make) => {
    let all = kept.get(g);
    if (!all) kept.set(g, (all = {}));
    if (!(key in all)) all[key] = make();
    return all[key];
  };
  /** Where what flies along `g.track` is at `t` (null before it starts; held at its end). */
  function boltAt(g, t) {
    const tr = g.track;
    if (!tr.length || t < tr[0][0]) return null;
    let lo = 0, hi = tr.length - 1;
    if (t >= tr[hi][0]) return { p: tr[hi].slice(1, 4), d: tr[hi].slice(4, 7) };
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (tr[mid][0] <= t) lo = mid; else hi = mid; }
    const a = tr[lo], b = tr[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
    return { p: [1, 2, 3].map(k => lerp(a[k], b[k], f)), d: normJ([4, 5, 6].map(k => lerp(a[k], b[k], f))) };
  }
  /** A player's middle on their path at `t`, held at its ends. */
  function pathAt(path, t) {
    let lo = 0, hi = path.length - 1;
    if (t <= path[0][0]) return path[0].slice(1, 4);
    if (t >= path[hi][0]) return path[hi].slice(1, 4);
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
    const a = path[lo], b = path[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map(k => lerp(a[k], b[k], f));
  }
  const fdSide = g => FD_SIDE[g.side === 'enemy' ? 'enemy' : 'ally'];

  // ── From the page: the reveal mark (as Recon's), its team looks, its kit, its materials and its draws ──────────
  const REVEAL = { core: [0.88, 0.67, 0.21], edge: [0.88, 0.21, 0.48], fadeMs: 600, popMs: 550 };
  function revealMaterial() {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide, transparent: true, depthWrite: false, depthTest: false, forceSinglePass: true });
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const facing = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
      const rim = facing.oneMinus();
      const edge = smoothstep(0.62, 0.92, rim), hot = smoothstep(0.3, 0.6, rim).mul(edge.oneMinus());
      const run = sin(positionWorld.z.mul(10).sub(clock.mul(6))).mul(0.5).add(0.5);
      const c = mix(mix(vec3(...REVEAL.core), vec3(...REVEAL.edge), 0.35), mix(vec3(...REVEAL.core), vec3(...REVEAL.edge), edge), max(hot, edge));
      return vec4(fx.untone(c), float(0.1).add(run.mul(0.05)).add(hot.mul(0.7)).add(edge.mul(0.85)).mul(alpha));
    })();
    return m;
  }
  function drawReveal(at, radius, height, { since, strength }) {
    const shell = (r, h, alpha) => {
      const mesh = fx.place(fx.take('fdReveal'), axes([r, 0, 0], [0, r, 0], [0, 0, h], at));
      mesh.userData.alpha = alpha; mesh.userData.clock = now.t / 1000;
    };
    shell(radius * 1.15, height * 1.05 + 0.05, strength);
    if (since < REVEAL.popMs) { const pop = since / REVEAL.popMs; shell(radius * (1.15 + 1.6 * easeOut3(pop)), height * 1.05 + 0.05, 0.8 * (1 - pop)); }
  }
  const FD_SIDE = {
    ally: { hot: gameRGB([0.942, 3, 3]), mid: gameRGB([0.1, 1.215, 2]), dark: shownRGB([0.005, 0.03, 0.069]), ink: [0.105, 0.225, 0.36], deep: [0.06, 0.045, 0.09], foe: 0 },
    enemy: { hot: gameRGB([6, 0.3, 0.32]), mid: gameRGB([4, 0, 0.016]), dark: shownRGB([0.12, 0, 0.015]), ink: [0.45, 0.05, 0.07], deep: [0.09, 0.02, 0.07], foe: 1 },
  };
  const FD_RED = gameRGB([10, 0.5, 0.54]), FD_FLASH_RED = gameRGB([0.5, 0, 0.002]), FD_INK = shownRGB([0.01, 0.014, 0.03]);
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
  /** A glow facing the eye that sits where it is (fxGlow brings its own towards the eye): the dark backings. */
  function fdBacking(at, r, colour, alpha) {
    if (!(alpha > 0) || !(r > 0.01)) return;
    const m = fx.place(fx.take('glow'), fx.facingSquare(r, r, at, 0, 0));
    m.userData.inner.set(...colour); m.userData.outer.set(...colour); m.userData.deep.set(...colour); m.userData.alpha = Math.min(alpha, 1);
  }
  /** A sprite standing on the floor at `at`, turned to the eye about the upright, `w` either side and `h` tall (the geysers). */
  function fdStanding(sheet, at, w, h, frame, tint, alpha) {
    if (!(alpha > 0)) return;
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    const mesh = fx.place(fx.take(sheet), axes(mul3(across, w), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2])));
    const [cols, rows] = SHEETS[sheet], n = cols * rows, f = ((Math.floor(frame) % n) + n) % n;
    mesh.userData.cell.set((f % cols) / cols, Math.floor(f / cols) / rows, 1 / cols, 1 / rows);
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** A ribbon flat on the floor through `points` (the Terror Trail), `half` metres either side. */
  function fdFlatRibbon(kind, points, half, values) {
    const mesh = fx.place(fx.take(kind), new THREE.Matrix4());
    const pos = mesh.geometry.attributes.position, n = points.length - 1;
    for (let i = 0; i <= n; i++) {
      const p = points[i], along = sub3(points[Math.min(i + 1, n)], points[Math.max(i - 1, 0)]);
      const flat = Math.hypot(along[0], along[1]) > 1e-4 ? [along[0], along[1], 0] : [1, 0, 0];
      const side = mul3(normJ(crossJ(flat, [0, 0, 1])), half[i]);
      pos.setXYZ(i * 2, ...sub3(p, side)); pos.setXYZ(i * 2 + 1, ...add3(p, side));
    }
    pos.needsUpdate = true;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) mesh.userData[k].set(...v); else mesh.userData[k] = v; }
  }

  // The materials.
  const facingK = () => abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
  /** Head03_M on Fade's ink balls (the Haunt orb and head): Fade_Lut's colours (the enemy's Fade_Foe_LUT) picked by NoiseBlur
   *  turning over it, deepest where it faces you, the team's highlight at its rim. */
  function fadeInkMaterial(lut, foeLut, noise) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float'), hot = userData('hot', 'vec3'), rim = userData('rim', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), facing = facingK();
      const n = texture(noise, vec2(st.x.mul(2).add(clock.mul(0.12)), st.y.mul(2).sub(clock.mul(0.3)))).r;
      const k = clamp(n.mul(0.7).add(facing.mul(0.45)).sub(0.15), 0, 1);
      const ink = mix(lutRow(lut, k.mul(0.55).add(0.4)), lutRow(foeLut, k.mul(0.55).add(0.4)), foe);
      return vec4(fx.untoneHeld(mix(ink, hot, clamp(pow(facing.oneMinus(), 3).mul(rim).mul(0.5), 0, 1))), alpha);
    })();
    return m;
  }
  /** The swooshes, wisps and ink curls round her pieces (Fade_E_3P_Ball_Wisps, the eye wisps, BH_Trail_InkSwirls): a mask running
   *  along the mesh (its u), the team's highlight where it is full and dark ink where thin, eaten from its faint parts as it
   *  erodes; `solid` fills it in (the ink), `taper` thins its two ends. */
  function fadeWispMaterial(mask) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), hot = userData('hot', 'vec3'), dark = userData('dark', 'vec3');
    const erode = userData('erode', 'float'), pan = userData('pan', 'float'), solid = userData('solid', 'float'), taper = userData('taper', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV();
      const k = texture(mask, vec2(st.x.add(clock.mul(pan)), st.y)).r;
      const keep = smoothstep(erode, erode.add(0.15), k.mul(0.85).add(0.1));
      const ends = mix(float(1), smoothstep(0, 0.12, st.x).mul(smoothstep(0, 0.25, st.x.oneMinus())), taper);
      const c = mix(dark, hot, smoothstep(0.3, 0.95, k).mul(facingK().mul(0.4).add(0.6)));
      return vec4(fx.untoneHeld(c), mix(clamp(k.mul(1.3), 0, 1), float(1), solid).mul(keep).mul(ends).mul(alpha));
    })();
    return m;
  }
  /** Fade_E_3P_Eyes: the watcher's eyes, red in both teams, flashing white as they open. */
  function fadeEyeMaterial() {
    const m = fx.overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float'), flash = userData('flash', 'float');
    m.colorNode = Fn(() => vec4(fx.untoneHeld(mix(tint, vec3(1), clamp(flash.add(facingK().mul(0.15)), 0, 1))), alpha))();
    return m;
  }
  /** Fade_E_3P_Stem (Stem02_M) on the root's stems: grown up from the floor (VerticalErode), ragged where it grows, Fade_Lut's
   *  colours with NoiseBlur running up it, the team's highlight at its rim and its growing end; swaying (its WPO). */
  function fadeStemMaterial(lut, foeLut, noise, tile) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), foe = userData('foe', 'float'), hot = userData('hot', 'vec3'), grow = userData('grow', 'float');
    m.positionNode = Fn(() => {
      const p = positionLocal, h = p.z.div(51.6);
      return vec3(p.x.add(sin(h.mul(5).add(clock.mul(2.2))).mul(h).mul(1.6)), p.y.add(cos(h.mul(4).add(clock.mul(1.7))).mul(h).mul(1.2)), p.z);
    })();
    m.colorNode = Fn(() => {
      const st = meshUV(), h = positionLocal.z.div(51.6);
      const n = texture(noise, vec2(st.x.mul(1.5).add(clock.mul(0.05)), st.y.mul(0.4).sub(clock.mul(0.25)))).r;
      const edge = grow.add(n.sub(0.5).mul(0.14));
      Discard(h.greaterThan(edge));
      const facing = facingK(), lead = smoothstep(edge.sub(0.1), edge, h);
      const k = clamp(n.mul(0.55).add(facing.mul(0.45)), 0, 1);
      const ink = mix(lutRow(lut, k.mul(0.45).add(0.5)), lutRow(foeLut, k.mul(0.45).add(0.5)), foe);
      const c = mix(ink, hot, clamp(lead.mul(select(grow.lessThan(1), float(0.6), float(0))).add(pow(facing.oneMinus(), 3).mul(0.3)), 0, 1));
      const grain = texture(tile, vec2(st.x.mul(2), st.y.mul(0.6).sub(clock.mul(0.4)))).r;
      return vec4(fx.untoneHeld(c), clamp(grain.mul(0.4).add(0.6), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** Fade's floor marks (Fade_E_Projectile_Decal under the Haunt, the Seize mist): BH_ShadowHenna's creatures round the spot in
   *  the dark colour with their lines in the mid and the highlight, an edge round it, scrolling slowly, eaten as it goes. */
  function fadeDecalMaterial(henna, noise) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), dissolve = userData('dissolve', 'float');
    const hot = userData('hot', 'vec3'), mid = userData('mid', 'vec3'), dark = userData('dark', 'vec3'), edge = userData('edge', 'vec3');
    const tiles = userData('tiles', 'float'), fill = userData('fill', 'float'), lines = userData('lines', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal.xy, r = p.length();
      Discard(r.greaterThanEqual(1));
      const pat = texture(henna, p.mul(tiles).mul(0.5).add(vec2(0.5, clock.mul(-0.15)))).r;
      const keep = smoothstep(dissolve, dissolve.add(0.15), texture(noise, p.mul(0.8).add(0.37)).r.mul(0.9).add(0.1));
      const rim = smoothstep(0.8, 0.95, r).mul(smoothstep(0.96, 1, r).oneMinus());
      let c = mix(dark, mid, smoothstep(0.2, 0.7, pat));
      c = mix(c, hot, smoothstep(0.75, 1, pat).mul(0.6));
      c = mix(c, edge, rim);
      const a = max(smoothstep(0.8, 1, r).oneMinus().mul(fill), max(smoothstep(0.25, 0.75, pat).mul(lines), rim.mul(0.9)));
      return vec4(fx.untoneHeld(c), a.mul(keep).mul(alpha));
    })();
    return m;
  }
  /** Fade's ribbons (the orbs' trails, the Prowler's tail): Fade_Lut's colours from the head back (the enemy's Fade_Foe_LUT),
   *  wraith_tendril running along it, the team's highlight near the head, thinning and fading with age. */
  function fadeRibbonMaterial(tendril, lut, foeLut) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), from = userData('from', 'float'), reach = userData('reach', 'float');
    const foe = userData('foe', 'float'), hot = userData('hot', 'vec3'), start = userData('start', 'float'), glow = userData('glow', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), age = clamp(from.add(st.x.mul(reach)), 0, 1), d = abs(st.y.mul(2).sub(1));
      const k = texture(tendril, vec2(st.x.mul(length).div(9).sub(clock.mul(0.8)), st.y)).r;
      const ink = mix(lutRow(lut, age.mul(0.5).add(start)), lutRow(foeLut, age.mul(0.5).add(start)), foe);
      const c = mix(ink, hot, smoothstep(0.4, 1, k).mul(age.oneMinus()).mul(glow));
      return vec4(fx.untoneHeld(c), smoothstep(0.55, 1, d).oneMinus().mul(k.mul(0.6).add(0.4)).mul(age.oneMinus()).mul(alpha));
    })();
    return m;
  }
  /** The Terror Trail (BH_TilingmeshTest, BH_MeshTrail) along a marked enemy's way: a band of ink just over the floor with smoke
   *  drifting through it in the team's colour, ragged at its edges. */
  function fadeTerrorMaterial(noise, thorne) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3');
    const head = userData('head', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), u = st.x.mul(length);
      const s = texture(noise, vec2(u.div(5).sub(clock.mul(0.12)), st.y.mul(0.6).add(clock.mul(0.05)))).r;
      const n = texture(thorne, vec2(u.div(2.5).add(clock.mul(0.2)), st.y.mul(0.8))).r;
      const body = smoothstep(0.35, 0.95, d.add(n.sub(0.2).mul(0.5))).oneMinus();
      const c = mix(dark, tint, smoothstep(0.45, 0.85, s).mul(0.5));
      // Faded in at its newest end (the enemy's feet) over its first metre.
      return vec4(fx.untoneHeld(c), body.mul(smoothstep(0, head, st.x)).mul(s.mul(0.35).add(0.6)).mul(alpha));
    })();
    return m;
  }
  /** The Seize tether (Temp_BountyHunter_Tethers): BH_Q_TetherBeam_TFX's zig-zag ink core in smoke, out from the core as far as
   *  `reach`, scrolling, pinched at both ends. */
  function fadeTetherMaterial(beam, noise) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), reach = userData('reach', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1)), u = st.x.mul(length);
      Discard(st.x.greaterThan(reach));
      const zig = texture(beam, vec2(u.div(1.2).sub(clock.mul(0.35)), st.y)).g;
      const smoke = texture(noise, vec2(u.div(2.5).add(clock.mul(0.3)), st.y.mul(0.7))).r;
      const pinch = smoothstep(0, 0.15, st.x).mul(smoothstep(0, 0.15, st.x.oneMinus())).mul(0.6).add(0.4);
      const body = smoothstep(0.25, 1, d.add(smoke.sub(0.5).mul(0.5))).oneMinus().mul(0.7);
      const c = mix(tint, vec3(0.015, 0.02, 0.035), smoothstep(0.3, 0.8, zig));
      return vec4(fx.untoneHeld(c), max(body, zig.mul(0.95)).mul(pinch).mul(alpha));
    })();
    return m;
  }
  /** Fade_E_Head_Telegraph on its sphere (and the root's burst): BH_ShadowHenna on a see-through shell, bright at its edge. */
  function fadeShellMaterial(henna) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), tint = userData('tint', 'vec3'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      Discard(nearHalf().not());
      const st = meshUV(), rim = pow(facingK().oneMinus(), 2);
      const pat = texture(henna, st.mul(vec2(2, 1)).add(vec2(clock.mul(0.1), 0))).r;
      return vec4(fx.untoneHeld(mix(tint, vec3(1), rim.mul(0.35))), clamp(rim.mul(0.85).add(pat.mul(0.4)).add(0.06), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** BH_Cylinder_MAT on the Seize wall ring: Omen_Wrap_New's smoke running round it (U ×10.68, scroll −0.5) over a slower layer,
   *  faded to its top and bottom (GradientDouble), near black with its orange accent (ColorB) where the smoke thins. */
  function fadeWallMaterial(wrap) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), clock = userData('clock', 'float');
    m.colorNode = Fn(() => {
      const p = positionLocal, u = atan(p.y, p.x).div(2 * Math.PI).add(0.5), v = p.z.div(56.45).mul(0.5).add(0.5);
      const a1 = texture(wrap, vec2(u.mul(10.68).sub(clock.mul(0.5)), v.mul(0.8))).a;
      const a2 = texture(wrap, vec2(u.mul(2).add(0.2), v.mul(0.25).add(0.594).add(clock.mul(0.1)))).a;
      const k = a1.mul(a2.mul(0.6).add(0.4));
      const ends = smoothstep(0, 0.3, v).mul(smoothstep(0, 0.3, v.oneMinus()));
      const accent = smoothstep(0.25, 0.45, k).mul(smoothstep(0.45, 0.65, k).oneMinus());
      const c = mix(vec3(0.07, 0.08, 0.1), vec3(1, 0.36, 0), accent.mul(0.55));
      return vec4(fx.untoneHeld(c), clamp(k.mul(1.8).add(0.15), 0, 1).mul(ends).mul(alpha));
    })();
    return m;
  }
  /** BH_Q_AOETrigger on the range pulse (an open cylinder, 0 to 1 m high): the team colour, bright in a band at the floor. */
  function fadePulseMaterial() {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const h = clamp(positionLocal.z.div(100), 0, 1);
      return vec4(fx.untoneHeld(tint), clamp(pow(h.oneMinus(), 20).mul(0.75).add(h.oneMinus().mul(0.32)), 0, 1).mul(alpha));
    })();
    return m;
  }
  /** BH_Inksplosion on the Seize burst's three meshes: BH_Q_Inkplosion_TFX's drips cut out (dissolving from 85 %), dark ink with a
   *  light edge. */
  function fadeSplashMaterial(drips) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), dissolve = userData('dissolve', 'float'), tint = userData('tint', 'vec3');
    m.colorNode = Fn(() => {
      const a = texture(drips, meshUV()).a;
      Discard(a.lessThan(max(dissolve, 0.3)));
      return vec4(fx.untoneHeld(mix(tint, vec3(0.75, 0.8, 0.95), pow(facingK().oneMinus(), 4).mul(0.5))), alpha);
    })();
    return m;
  }
  /** Nightfall's seeker tendrils (BH_Seekers_HotEdge on nine strands fanned out): the dark smoke of BH_Trail_Scroll_Wave_Lowlight
   *  eaten to strands by BH_Trail_Eataway, both scrolling, shown where Wraith_Strand_Mask's head has run (its u runs back to Fade),
   *  hot at that head. */
  function fadeSeekerMaterial(strand, low, eat) {
    const m = fx.overlay();
    const alpha = userData('alpha', 'float'), run = userData('run', 'float'), scroll = userData('scroll', 'float'), mask = userData('mask', 'float'), hot = userData('hot', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), along = st.x.oneMinus();
      const head = texture(strand, vec2(clamp(run.sub(along).div(0.55).add(0.17), 0.002, 0.998), 0.5)).r;
      const body = texture(eat, vec2(st.x.mul(2).sub(mask), st.y)).r;
      const smoke = texture(low, vec2(st.x.mul(1.5).sub(scroll), st.y)).rgb;
      const k = head.mul(smoothstep(0.08, 0.5, body));
      Discard(k.lessThan(0.02));
      return vec4(fx.untoneHeld(mix(smoke.mul(1.3), hot, smoothstep(0.55, 1, head).mul(0.85))), k.mul(alpha));
    })();
    return m;
  }
  /** Nightfall's spirit geysers (BH_SpiritGeyser_02's ghouls): ink, the team's light in their bright parts, the sheet's own alpha. */
  function fadeGeyserMaterial(sheet) {
    const m = fx.overlay();
    const cell = userData('cell', 'vec4'), tint = userData('tint', 'vec3'), dark = userData('dark', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5));
      const c = texture(sheet, cell.xy.add(q.mul(cell.zw)));
      const lum = dot(c.rgb, vec3(0.3, 0.59, 0.11));
      return vec4(fx.untoneHeld(mix(dark, tint, pow(lum, 2.5).mul(0.8))), c.a.mul(alpha));
    })();
    return m;
  }
  /** The Prowler's tail (BH_TilingmeshTail: Fade_Lut / Fade_Foe_LUT, BH_SmokeTexture, its Core Line) as a tube: lit from above, the
   *  head's light at its edge near the head, the game's smoke streaming back along it, the dark red line along its top. */
  function fadeTailMaterial(lut, foeLut, smoke) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const foe = userData('foe', 'float'), clock = userData('clock', 'float'), length = userData('length', 'float'), rim = userData('rim', 'vec3'), core = userData('core', 'vec3');
    m.colorNode = Fn(() => {
      const st = meshUV(), u = st.x, round = st.y, r = attribute('aRadius', 'float');
      const ink = x => mix(lutRow(lut, x), lutRow(foeLut, x), foe);
      const body = ink(u.mul(0.4).add(0.38));
      const n = facingNormal(), eye = normalize(cameraPosition.sub(positionWorld));
      const lit = clamp(max(dot(n, normalize(fx.sun)), 0).mul(0.7).add(n.z.mul(0.2)).add(0.2), 0, 1);
      const c = mix(body.mul(0.5), mix(body, vec3(1), 0.28), lit).toVar();
      // The sheen along its top on the 2D map: the sun's glint, a cool grey.
      const half = normalize(normalize(fx.sun).add(eye));
      c.assign(c.add(vec3(0.55, 0.66, 0.74).mul(pow(max(dot(n, half), 0), 18).mul(0.45))));
      // BH_SmokeTexture streaming back along it: dark wisps, then light ones, less towards its end.
      const along = u.mul(length).div(4);
      const dark = texture(smoke, vec2(along.sub(clock.mul(0.7)), round)).r;
      const light = texture(smoke, vec2(along.mul(1.3).sub(clock.mul(1.1)).add(0.37), round.mul(1.3).add(0.2))).r;
      const fade = u.mul(-0.6).add(1);
      c.assign(mix(c, c.mul(0.45), smoothstep(0.3, 0.5, dark).oneMinus().mul(0.6).mul(fade)));
      c.assign(mix(c, mix(body, vec3(1), 0.3), smoothstep(0.55, 0.8, light).mul(0.5).mul(fade)));
      // The head's light at its edge near the head; a lighter tone of its own further back.
      const edge = mix(rim, mix(ink(float(0.36)), vec3(1), 0.22), smoothstep(0, 0.5, u));
      c.assign(mix(c, edge, pow(abs(dot(n, eye)).oneMinus(), 3.4).mul(0.7)));
      // The Core Line along its top: 8 cm wide at the head, thinning with it.
      const fromTop = min(round, round.oneMinus()).mul(2 * Math.PI).mul(r);
      const line = float(1).sub(smoothstep(0.04, 0.06, fromTop.div(max(u.oneMinus(), 0.05)))).mul(step(u, 0.9));
      c.assign(mix(c, core, line.mul(0.95)));
      return vec4(fx.untone(min(c, vec3(0.95))), 1);
    })();
    return m;
  }
  /** A tube of `rings` + 1 rings of `sides` + 1 points, posed every frame: u along it, v round from its top; each point's radius. */
  function tubeGeometry(rings, sides) {
    const g = new THREE.BufferGeometry(), n = (rings + 1) * (sides + 1);
    for (const [name, size] of [['position', 3], ['normal', 3], ['aRadius', 1]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage));
    const st = new Float32Array(n * 2), idx = [];
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= sides; j++) st.set([i / rings, j / sides], (i * (sides + 1) + j) * 2);
    for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) { const a = i * (sides + 1) + j, b = a + sides + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    g.setAttribute('uv', new THREE.BufferAttribute(st, 2));
    g.setIndex(idx);
    return g;
  }
  /** The Seize orb and core (BH_OrbCage: near-black navy FP_BountyHunter_S0_AbilityQ, its DF in the emissive, a red Fresnel rim). */
  function fadeCageMaterial(df, mrae) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const rim = userData('rim', 'vec3'), sheen = userData('sheen', 'vec3');
    m.colorNode = Fn(() => {
      const n = facingNormal(), st = meshUV();
      const light = max(dot(n, normalize(fx.sun)), 0).mul(0.55).add(n.z.mul(0.15).add(0.4));
      const albedo = texture(df, st).rgb.mul(texture(mrae, st).b.mul(0.5).add(0.5));
      const facing = abs(dot(n, normalize(cameraPosition.sub(positionWorld))));
      const c = fx.untone(min(albedo.mul(light).mul(1.6), vec3(0.95)));
      return vec4(c.add(sheen.mul(pow(facing.oneMinus(), 1.5).mul(0.35))).add(rim.mul(pow(facing.oneMinus(), 3))), 1);
    })();
    return m;
  }
  /** The Prowler's body (FP_BountyHunter_S0_Ability4_MI_VFXBlend): its colours drawn into the dark navy blend, lit as the board,
   *  the team's Fresnel at its edge, the eyes glowing red; eaten by the noise as it dissolves. */
  function fadeProwlerMaterial(df, eyes, noise) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const fresnel = userData('fresnel', 'vec3'), eye = userData('eye', 'vec3'), dissolve = userData('dissolve', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), n = facingNormal();
      Discard(texture(noise, st.mul(3)).r.mul(0.9).add(0.05).lessThan(dissolve));
      const light = max(dot(n, normalize(fx.sun)), 0).mul(0.55).add(n.z.mul(0.15).add(0.38));
      const albedo = texture(df, st).rgb;
      const body = mix(albedo.mul(0.5), vec3(0.015, 0.05, 0.11), 0.65).mul(light);
      const facing = abs(dot(n, normalize(cameraPosition.sub(positionWorld))));
      const glowEye = texture(eyes, st).r;
      return vec4(fx.untone(min(body, vec3(0.95))).add(fresnel.mul(pow(facing.oneMinus(), 3).mul(0.45))).add(eye.mul(glowEye.mul(1.4))), 1);
    })();
    return m;
  }

  /** A ribbon behind what flies along `g.track`: what it left in the last `ms`, its head at `t` (or where it stopped). */
  function fadeTrail(g, t, born, stop, ms, width, widthCurve, look) {
    const head = Math.min(t, stop), tail = Math.max(born, t - ms), span = head - tail;
    if (span <= 10) return;
    const points = [], half = [];
    for (let i = 0; i <= 24; i++) {
      const back = head - (i / 24) * span, at = boltAt(g, back);
      if (!at) return;
      points.push(add3(at.p, look.lift || [0, 0, 0])); half.push(width / 2 * curve(widthCurve, (t - back) / ms) * fx.grown(width, 3, at.p, 4));
    }
    fx.ribbon('fdRibbon', points, half, { alpha: look.alpha ?? 1, clock: t / 1000, length: Math.hypot(...sub3(points[0], points[24])) + 0.5,
      from: (t - head) / ms, reach: span / ms, foe: look.foe, hot: look.hot, start: look.start ?? 0.3, glow: look.glow ?? 0.7 });
  }
  /** A pop of ink in the air (the orbs' drop, the Seize fizzle): two flares, a smoke poof, swooshes, a puff of ink. */
  function fadePop(at, s, seed, look) {
    if (s < 0 || s >= 1.2) return;
    const grow = fx.grown(0.5, 8, at, 4);
    if (look.flare && s < 0.2) {   // T_Flare_Wide_01: 40 cm × 0 → 10.8 at 20 % → 0
      const w = 0.2 * 10.8 * curve([0, 1, 0.75, 0.5, 0.25, 0], s / 0.2) * (look.flareK ?? 1) * grow;
      fx.sprite('fdFlare', look.flare.map(v => v * 0.45), 0, at, w * 0.7, w * 0.7, 0, 1); fx.sprite('fdFlare', look.flare.map(v => v * 0.35), 0, at, w * 0.5, w * 0.5, (rnd(seed, 3) - 0.5) * 0.5, 0.8);
    }
    const lp = s / (look.poofLife ?? 0.3);
    if (look.poof && lp < 1) {   // SmokeRadial_4x2: 8 frames, × 0.2 → 2, its colour down to an eighth
      const r = look.poofR * lerp(0.2, 2, easeOut3(lp)) * grow / 2;
      fx.sprite('fdPoof', look.poof.map(v => v * lerp(0.8, 0.12, lp)), lp * 8, at, r, r, rnd(seed, 5) * 6.283, 0.75 * curve([1, 1, 0.8, 0.4, 0], lp));
    }
    if (look.swoosh) for (let i = 0; i < 4; i++) {   // the swooshes and their reversed twins, growing in, spinning ±2
      const l = s / lerp(0.3, 0.4, rnd(seed, 10 + i));
      if (l >= 1) continue;
      const f = turnAbout(i % 2 ? [[0, 0, 1], [0, 1, 0], [-1, 0, 0]] : FLAT, rnd(seed, 20 + i) * 6.283 + (i % 2 ? 2 : -2) * 6.283 * s);
      fdPut(i < 2 ? 'fdTwist' : 'fdTwistR', f, 0.01 * look.swooshR * lerp(0.75, 1, rnd(seed, 30 + i)) * easeOut3(l * 2) * grow, at,
        { alpha: curve([0, 1, 1, 0.6, 0], l), clock: s, pan: 1.5, erode: l * 0.6, hot: look.swoosh.hot, dark: look.swoosh.dark, solid: 0, taper: 0 });
    }
    if (look.flow) for (let i = 0; i < 3; i++) {   // Smoke_Flow: 40–50 cm × 1 → 3.5, its colour to near black by a quarter of its life
      const l = s / lerp(0.5, 1, rnd(seed, 40 + i));
      if (l >= 1) continue;
      const r = 0.225 * lerp(1, 3.5, easeOut3(l)) * grow, c = look.flow.map((v, k) => lerp(v, FD_INK[k], clampJ(l * 4, 0, 1)));
      fx.sprite('fdPuff', c, rnd(seed, 50 + i) * 12, add3(at, [rnd(seed, 60 + i) * 0.3 - 0.15, rnd(seed, 61 + i) * 0.3 - 0.15, l * 0.25]), r, r, rnd(seed, 62 + i) * 6.283, 0.8 * (1 - l));
    }
  }

  // ── Haunt ──
  const HAUNT = { orb: 0.87, trailMs: 600, trailW: 0.4, head: 8.5, below: 0.15, life: 1500, rootMs: 500, decalR: 2.56, decalMs: 3000, tail: 700 };
  /** The flying orb (Fade_E_Projectile): the ink ball, its swooshes and its bright spin, a little glow. */
  function hauntOrb(p, dir, age, side, grow) {
    const k = 0.01 * HAUNT.orb * grow, f = turnAbout(frameAlong(dir), age * 0.25 * 2 * Math.PI);
    fdPut('fdOrb', f, k, p, { alpha: 1, clock: age, foe: side.foe, hot: side.mid, rim: 0.8 });
    fdPut('fdTwist', turnAbout(f, age * 2 * Math.PI), k * 1.05, p, { alpha: 0.7, clock: age, pan: 1.2, erode: 0.1, hot: side.mid, dark: side.dark, solid: 0, taper: 0 });
    fdPut('fdTwistR', turnAbout(f, -age * 1.5 * 2 * Math.PI), k * 1.55, p, { alpha: 0.35, clock: age, pan: -1.5, erode: 0.3, hot: side.hot, dark: side.dark, solid: 0, taper: 0 });
  }
  /** The telegraph at the eye spot, `s` seconds in: the henna sphere popping to 70 cm, the ring to 3 m, the dark behind. */
  function hauntTelegraph(spot, s, side, seed) {
    if (s < 0 || s >= 0.5) return;
    const grow = fx.grown(1.4, 14, spot, 3);
    fdBacking(add3(spot, mul3(normJ(sub3(spot, fx.eyeAt())), 0.4)), 1.5 * grow, [0, 0, 0], 0.85 * curve([0, 1, 1, 1, 0.6, 0], s / 0.45));
    const tint = side.foe ? gameRGB([6, 0.3, 0.32]) : gameRGB([0.225, 0.975, 1.5]);
    const k = 0.035 * (s < 0.057 ? lerp(0.35, 1.14, s / 0.057) : s < 0.1 ? lerp(1.14, 1, (s - 0.057) / 0.043) : 1) * grow;
    fdPut('fdShell', facingUp(spot), k, spot, { alpha: 0.75 * (s < 0.1 ? s / 0.1 : 1 - clampJ((s - 0.35) / 0.15, 0, 1)), tint, clock: s });
    const lr = s / lerp(0.1, 0.15, rnd(seed, 1));
    if (lr < 1) {
      const r = 0.95 * lerp(0.2, 1.5, easeOut3(lr)) * grow;
      fx.sprite('fdRing', (side.foe ? gameRGB([1, 0.05, 0.054]) : gameRGB([0.05, 0.607, 1])).map(v => v * 0.55), 0, spot, r, r, 0, curve([0, 1, 0.5, 0], lr));
    }
  }
  /** The watcher head `e` seconds after its eye actor opened (it shows from +50 ms). */
  function hauntHead(spot, e, side, seed, clock, grow) {
    const f = facingUp(spot), k = 0.01 * HAUNT.head * grow, fadeIn = clampJ((e - 0.05) / 0.5, 0, 1);
    if (fadeIn <= 0) return;
    // The fill smoke behind it (190 cm, dark).
    fdBacking(add3(spot, mul3(f[0], -0.5 * grow)), 1.25 * grow, [0, 0, 0], 0.8 * fadeIn);
    for (let i = 0; i < 3; i++) fx.sprite('fdPuff', side.deep, (clock * 6 + i * 4) % 12, add3(spot, add3(mul3(f[0], -0.35 * grow), [(i - 1) * 0.3 * grow, 0, (i % 2 - 0.3) * 0.25 * grow])), 0.75 * grow, 0.75 * grow, i * 2.1 + clock * 0.3, 0.55 * fadeIn);
    fdPut('fdHead', f, k, spot, { alpha: fadeIn, clock, foe: side.foe, hot: side.mid, rim: 0.55 });
    fdPut('fdHeadWisps', f, k, spot, { alpha: 0.9 * fadeIn, clock, pan: 0.3, erode: 0.05, hot: side.ink, dark: side.deep, solid: 0.2, taper: 0 });
    // The horns (eye wisps): 0 → 0.5 from 0.3 to 0.68 s, eroding in; lavender to blue (the enemy's white to pink-red).
    const horn = clampJ((e - 0.3) / 0.38, 0, 1);
    const hornLook = side.foe ? { hot: [1, 0.88, 0.92], dark: [0.85, 0.2, 0.35] } : { hot: [0.8, 0.74, 1], dark: [0.22, 0.32, 0.9] };
    for (const key of ['fdHornL', 'fdHornR']) fdPut(key, f, k, spot, { alpha: 0.5 * horn, clock, pan: 0.25, erode: 0.6 * (1 - horn), ...hornLook, solid: 0, taper: 0 });
    // The eyes: open from 0.24 s, their height popping to 1.66 at 0.45 s and back at 0.55 s; dark blue, then a white flash at 0.4 s, then red.
    if (e >= 0.24) {
      const zs = e < 0.45 ? lerp(0.2, 1.66, (e - 0.24) / 0.21) : lerp(1.66, 1, clampJ((e - 0.45) / 0.1, 0, 1));
      const flash = curve([0, 0, 1, 0.45, 0.2, 0.12, 0.1], clampJ((e - 0.3) / 0.6, 0, 1));
      const tint = e < 0.36 ? gameRGB([0.06, 0.06, 0.3]) : FD_RED, alpha = clampJ((e - 0.24) / 0.12, 0, 1);
      for (const [key, y] of [['fdEyeL', -4.2], ['fdEyeR', 4.2]]) {
        fdPut(key, f, [k, k, k * zs], spot, { tint, alpha, flash });
        fx.glow(add3(spot, add3(mul3(f[0], 5 * k), mul3(f[1], y * k))), 0.1 * grow, FD_RED, FD_RED.map(v => v * 0.6), [0.3, 0, 0], 0.4 * alpha * (0.4 + flash));
      }
    }
    // Ink coiling under it: Base Coil (2 a second, 1–2 s, 1.5–1.75 m curls) and the twists (0.8–1.1 m, 1–1.5 s).
    for (let i = 0; i < 6; i++) {
      const born = i < 2 ? 0.05 : 0.05 + (i - 1) * 0.3, l = (e - born) / lerp(1, 2, rnd(seed, 300 + i));
      if (l < 0 || l >= 1) continue;
      const yaw = rnd(seed, 310 + i) * 6.283 + l * 2.5, cf = turnAbout(FLAT, yaw);
      const key = i % 3 === 0 ? 'fdCoil' : i % 3 === 1 ? 'fdInkTwist1' : 'fdInkTwist2', size = i % 3 === 0 ? lerp(5, 6, rnd(seed, 320 + i)) : lerp(7, 9, rnd(seed, 320 + i)) * 0.6;
      fdPut(key, cf, 0.01 * size * grow, add3(spot, [0, 0, -0.45 * grow + l * 0.3]),
        { alpha: 0.35 * curve([0, 1, 1, 0.7, 0], l) * fadeIn, clock: e, pan: 0.6, erode: l * 0.7, hot: side.ink.map(v => v * 0.5), dark: [0, 0, 0], solid: 1, taper: 1 });
    }
  }
  /** The root at the floor `ms` after it started (landing + 500 ms): the decal, the stems, the zip, the burst, the ink roots. */
  function hauntRoot(g, ms, side, seed, clock) {
    if (ms < 0 || ms >= 4000) return;
    const s = ms / 1000, floor = g.floor, H = Math.max(g.eye[2] - floor[2], 0.5), grow = fx.grown(2.5, 24, floor, 3);
    // The decal: 2.56 m, grown in 0.15 s, gone at 3 s (eaten over its last half).
    if (s < 3) {
      const R = HAUNT.decalR * clampJ(s / 0.15, 0, 1), look = side.foe
        ? { hot: gameRGB([4, 0.2, 0.215]), mid: gameRGB([0.65, 0, 0.08]), dark: shownRGB([0.02, 0, 0.004]), edge: gameRGB([0.029, 0.009, 0.25]) }
        : { hot: gameRGB([1.88, 6, 6]), mid: gameRGB([0.156, 0.533, 0.8]), dark: shownRGB([0.002, 0.011, 0.025]), edge: gameRGB([0.41, 0.026, 1]) };
      fdPut('fdDecal', FLAT, [R, R, 1], add3(floor, [0, 0, 0.03]), { alpha: lerp(0.75, 1, clampJ(s / 0.15, 0, 1)), clock, dissolve: clampJ((s - 1.5) / 1.5, 0, 1) * 0.95,
        ...look, tiles: 1, fill: 0.8, lines: 0.75 });
    }
    // The three stems: 0.8–1.5 m thick, from 20 cm under the floor to the eye, grown in over their first ~1 s, 2.75–3.75 s each.
    for (let i = 0; i < 3; i++) {
      const life = lerp(2.75, 3.75, rnd(seed, 70 + i)), l = s / life;
      if (l >= 1) continue;
      const xy = 0.01 * lerp(7, 10, rnd(seed, 80 + i)), z = 0.01 * (H + 0.05) / 0.516;
      const f = turnAbout(FLAT, rnd(seed, 90 + i) * 6.283 + (i % 2 ? 1 : -1) * lerp(0.1, 0.2, rnd(seed, 95 + i)) * 6.283 * s);
      fdPut('fdStem' + (i + 1), f, [i === 0 ? -xy : xy, xy, z], add3(floor, [0, 0, -0.2]), { alpha: curve([0, 1, 0.67, 0.67, 0.67, 0.67, 0.6, 0], l) * (l > 0.95 ? (1 - l) / 0.05 : 1),
        clock: clock + i * 3.1, foe: side.foe, hot: side.hot, grow: clampJ(l / 0.3, 0, 1) * 1.05 });
    }
    // The zip up the stems: its core 0.7 s, its twist 0.5 s (growing (0, 0, 0.5) → (1.5, 1.5, 1), spinning), the mask running up.
    const zipZ = 0.01 * (H + 0.2) / 0.5446;
    if (s < 0.7) fdPut('fdZipCore', FLAT, [0.1, 0.1, zipZ], add3(floor, [0, 0, -0.2]),
      { alpha: s < 0.525 ? 1 : 1 - (s - 0.525) / 0.175, clock: s, pan: -4 / 0.7, erode: 0, hot: side.hot, dark: side.mid, solid: 0, taper: 0 });
    if (s < 0.5) {
      const l = s / 0.5, w = 0.05 * lerp(0, 1.5, easeOut3(l));
      fdPut('fdZip', turnAbout(FLAT, -lerp(1, 2.5, l) * 6.283 * s), [w, w, zipZ * lerp(0.5, 1, l)], add3(floor, [0, 0, -0.2]),
        { alpha: curve([0, 1, 1, 0.5, 0], l), clock: s, pan: -6, erode: 0, hot: side.hot, dark: side.mid, solid: 0, taper: 0 });
    }
    // The burst sphere (to 1.5 m in 0.3 s), the flashes, the smoke poofs.
    const lb = s / 0.32;
    if (lb < 1) fdPut('fdShell', facingUp(floor), 0.03 * lerp(0, 2.5, easeOut3(lb)) * grow, add3(floor, [0, 0, 0.3]),
      { alpha: curve([0, 1, 0.6, 0.25, 0], lb), tint: side.foe ? gameRGB([4, 0.2, 0.215]) : gameRGB([0.39, 1.33, 2]), clock: s });
    fadePop(add3(floor, [0, 0, 0.4]), s, seed + 7, { flare: side.foe ? FD_FLASH_RED : gameRGB([0.314, 1, 1]), flareK: 0.75,
      poof: side.foe ? gameRGB([6, 0.3, 0.32]) : gameRGB([0.33, 0.77, 1]), poofR: 1.25, poofLife: 0.42, flow: FD_INK });
    // The ink roots on the floor: 2–3 at once then 5 a second for 2.5 s, 0.8–1.6 s each, 2.6–5.7 m long, drawing back.
    for (let i = 0; i < 15; i++) {
      const born = i < 3 ? 0 : (i - 2) * 0.2, l = (s - born) / lerp(0.8, 1.6, rnd(seed, 100 + i));
      if (l < 0 || l >= 1) continue;
      const f = turnAbout(FLAT, rnd(seed, 110 + i) * 6.283), long = 0.01 * lerp(7, 15, rnd(seed, 120 + i)), thin = 0.01 * lerp(5, 8, rnd(seed, 130 + i));
      fdPut('fdRoot', f, [long * lerp(1, 0.55, l), thin, thin], add3(floor, [0, 0, 0.05]),
        { alpha: curve([0, 1, 1, 0.8, 0], l), clock: s, pan: 0.4, erode: l * 0.55, hot: shownRGB([0.03, 0.07, 0.16]), dark: [0, 0, 0], solid: 1, taper: 1 });
    }
  }
  /** The time-out implosion at the eye spot, `s` seconds in (≈ 0.75 s). */
  function hauntTimeout(spot, s, side, seed, grow) {
    if (s < 0 || s >= 0.8) return;
    const f = facingUp(spot), k = 0.01 * HAUNT.head * grow;
    if (s < 0.2) fdPut('fdHead', f, k * lerp(1, 1.25, s / 0.2), spot, { alpha: 1 - s / 0.2, clock: s, foe: side.foe, hot: side.mid, rim: 0.55 });
    if (s < 0.25) {   // the ball (×8: 70 cm) swelling and falling in, spinning faster
      const l = s / 0.25;
      fdPut('fdOrb', turnAbout(f, -lerp(0.5, 3, l) * 6.283 * s), 0.08 * curve([0.8, 1.25, 0.25], l) * grow, spot, { alpha: curve([1, 1, 0], l), clock: s, foe: side.foe, hot: side.hot, rim: 1 });
    }
    for (let i = 0; i < 4; i++) {   // the swooshes (75–94 cm) shrinking to 0.45; two bright ones (red in both teams) from 0.15 s
      const bright = i >= 2, born = bright ? 0.15 : 0, l = (s - born) / (bright ? 0.2 : 0.45);
      if (l < 0 || l >= 1) continue;
      fdPut(i % 2 ? 'fdTwistR' : 'fdTwist', turnAbout(f, rnd(seed, 200 + i) * 6.283 - 3 * 6.283 * s), 0.01 * lerp(8, 10, rnd(seed, 210 + i)) * lerp(1, 0.45, l) * grow, spot,
        { alpha: curve([1, 0.8, 0], l), clock: s, pan: 1.5, erode: l * 0.5, hot: bright ? gameRGB([6, 0.3, 0.32]) : side.hot, dark: bright ? FD_FLASH_RED : side.mid, solid: 0, taper: 0 });
    }
    if (s < 0.4) {   // the eyes sinking (−50 cm/s), widening and shrinking, white to red, gone fast
      const l = s / 0.4, w = curve([1, 2, 0.5], l);
      for (const key of ['fdEyeL', 'fdEyeR']) fdPut(key, f, [k * w, k * w, k * w], add3(spot, [0, 0, -0.5 * s]), { tint: FD_RED, alpha: curve([1, 0.4, 0], l), flash: curve([1, 0.3, 0], l) });
    }
    fdBacking(add3(spot, mul3(f[0], -0.4)), 1.12 * grow, [0, 0, 0], 0.45 * clampJ(1 - s / 0.4, 0, 1));
    for (let i = 0; i < 3; i++) {   // the ring swooshes (0.8–1.2 m), (0.097, 0.294, 0.432) at 0.6, ±25 cm
      const l = s / lerp(0.25, 0.35, rnd(seed, 220 + i));
      if (l >= 1) continue;
      const r = 0.01 * lerp(100, 150, rnd(seed, 230 + i)) * easeOut3(l) * grow;
      fdPut('fdSwirl', turnAbout(FLAT, rnd(seed, 240 + i) * 6.283 + 4 * s), [r, r, r * 0.5], add3(spot, [0, 0, (rnd(seed, 250 + i) - 0.5) * 0.5]),
        { alpha: 0.45 * curve([0, 1, 0.6, 0], l), clock: s, pan: 2, erode: l * 0.5, hot: shownRGB([0.097, 0.294, 0.432]).map(v => v * 1.2), dark: shownRGB([0.02, 0.06, 0.1]), solid: 0, taper: 0 });
    }
    fadePop(spot, s - 0.3, seed + 11, { flare: null, poof: side.foe ? gameRGB([6, 0.3, 0.32]) : gameRGB([0.33, 0.77, 1]), poofR: 0.85, poofLife: 0.3, flow: null });
    fadePop(spot, s - 0.35, seed + 13, { flare: FD_FLASH_RED, poof: null, flow: null });
  }
  /** The head bursting when it is shot, `s` seconds in (≈ 0.4 s). */
  function hauntShot(spot, s, side, seed, grow) {
    if (s < 0 || s >= 0.6) return;
    const f = facingUp(spot), k = 0.01 * HAUNT.head * grow;
    if (s < 0.2) fdPut('fdHead', f, k * lerp(1, 2, easeOut3(s / 0.2)), spot, { alpha: 1 - s / 0.2, clock: s, foe: side.foe, hot: side.hot, rim: 1 });
    if (s < 0.25) {   // the eyes rising (+50 cm/s), stretched ×5 up, white to red
      const l = s / 0.25;
      for (const key of ['fdEyeL', 'fdEyeR']) fdPut(key, f, [k, k, k * lerp(1, 5, l)], add3(spot, [0, 0, 0.5 * s]), { tint: FD_RED, alpha: 1 - l, flash: 1 - l });
    }
    if (s < 0.15) fdBacking(add3(spot, mul3(f[0], -0.4)), 0.95 * grow, [0, 0, 0], 0.5 * (1 - s / 0.15));
    fadePop(spot, s, seed + 17, { flare: side.foe ? FD_FLASH_RED : gameRGB([0.1, 0, 0.002]).map(v => v * 0.8), poof: gameRGB([0.33, 0.77, 1]).map(v => v * (side.foe ? 0.5 : 1)), poofR: 1.5, poofLife: 0.38, flow: FD_INK });
    fadePop(spot, s, seed + 19, { flare: null, poof: gameRGB([6, 0.3, 0.32]), poofR: 1, poofLife: 0.28, flow: null });
    for (let i = 0; i < 2; i++) {   // the ring swooshes (1.07–1.48 m)
      const l = s / 0.3;
      if (l >= 1) continue;
      const r = lerp(1.07, 1.48, rnd(seed, 260 + i)) * easeOut3(l) * grow / 0.82;
      fdPut('fdSwirl', turnAbout(FLAT, rnd(seed, 270 + i) * 6.283), [r * 0.01, r * 0.01, r * 0.005], add3(spot, [0, 0, (i - 0.5) * 0.3]),
        { alpha: 0.6 * curve([0, 1, 0.5, 0], l), clock: s, pan: 2, erode: l * 0.5, hot: side.foe ? shownRGB([0.4, 0.02, 0.022]).map(v => v * 1.6) : shownRGB([0.097, 0.294, 0.432]).map(v => v * 1.6),
          dark: shownRGB([0.02, 0.04, 0.06]), solid: 0, taper: 0 });
    }
  }
  /** The Haunt mark on an enemy its eye saw: whole while seen, held into its 0.7 s tail and then fading. */
  function hauntMark(r, t) {
    if (t < r.from || t >= r.to + HAUNT.tail) return;
    const mid = pathAt(r.path, t), feet = [mid[0], mid[1], mid[2] - FEET_BELOW], grow = fx.grown(0.45, 7, feet, 6);
    const since = t - r.from, after = t - r.to, strength = after <= 0 ? 1 : 1 - clampJ((after - 520) / 180, 0, 1);
    drawReveal(feet, 0.45 * grow, 1.8 * Math.sqrt(grow), { since, strength });
  }
  /** A Terror Trail behind a marked enemy (12 s after the Haunt, 8 s after Nightfall): along their way from when it started to now,
   *  70 cm under their middle, faded in over 1 s, out over 1 s at its end. */
  function fadeTerror(r, t, side, seed) {
    if (t < r.from || t >= r.to + 1000 || !r.path?.length) return;
    const until = Math.min(t, r.to), span = until - r.from;
    if (span < 60) return;
    const points = [], half = [];
    for (let i = 0; i <= 48; i++) {
      const at = pathAt(r.path, until - (i / 48) * span);
      points.push([at[0], at[1], at[2] - 0.7]); half.push(0.5);
    }
    let length = 0;
    for (let i = 1; i <= 48; i++) length += Math.hypot(...sub3(points[i], points[i - 1]));
    const alpha = clampJ((t - r.from) / 1000, 0, 1) * (t > r.to ? 1 - (t - r.to) / 1000 : 1);
    fdFlatRibbon('fdTerror', points, half, { alpha: 0.85 * alpha, clock: t / 1000, length: Math.max(length, 0.1), head: clampJ(1 / Math.max(length, 1), 0, 0.5),
      tint: side.foe ? shownRGB([1, 0.089, 0.109]) : shownRGB([0.053, 0.202, 1]), dark: shownRGB([0, 0.012, 0.04]) });
  }
  /** Fade's Haunt: the orb in flight with its ribbon, the drop, the telegraph, the root, the watcher head, its end; the marks and trails. */
  function drawHaunt3d(g) {
    const t = now.t, side = fdSide(g), seed = seedOf(`fade:${g.effect}`), clock = t / 1000;
    const until = Math.max(g.close + 800, g.landed + HAUNT.rootMs + 4000, ...g.trails.map(r => r.to + 1000), ...g.revealed.map(r => r.to + HAUNT.tail));
    if (t < g.launch || t >= until) return;
    if (t < g.landed) {
      const now = boltAt(g, t);
      if (now) hauntOrb(now.p, now.d, (t - g.launch) / 1000, side, fx.grown(0.15, 8, now.p, 8));
    }
    if (t < g.landed + HAUNT.trailMs) fadeTrail(g, t, g.launch, g.landed, HAUNT.trailMs, HAUNT.trailW, [0.5, 1.1, 0.9, 0.75, 0.6], { foe: side.foe, hot: side.mid, start: 0.42, glow: 0.3, alpha: 0.8 });
    if (g.drop != null) {
      const at = boltAt(g, g.drop);
      if (at) fadePop(at.p, (t - g.drop) / 1000, seed, { flare: side.foe ? gameRGB([1.56, 0, 0.02]) : gameRGB([1.56, 5.33, 7.99]), poof: gameRGB([6, 0.3, 0.32]), poofR: 1,
        swoosh: { hot: side.mid, dark: side.dark }, swooshR: 3.5, flow: side.foe ? gameRGB([4, 0, 0.016]) : gameRGB([0.2, 2.43, 4]) });
    }
    const spot = add3(g.eye, [0, 0, -HAUNT.below]), grow = fx.grown(1.2, 18, spot, 3);
    hauntTelegraph(spot, (t - g.landed - 50) / 1000, side, seed);
    hauntRoot(g, t - g.landed - HAUNT.rootMs, side, seed, clock);
    if (t >= g.up && t < g.close) hauntHead(spot, (t - g.up) / 1000, side, seed, clock, grow);
    if (t >= g.close && g.how === 'shot') hauntShot(spot, (t - g.close) / 1000, side, seed, grow);
    else if (t >= g.close && g.how === 'timeout') hauntTimeout(spot, (t - g.close) / 1000, side, seed, grow);
    for (const r of g.trails) fadeTerror(r, t, side, seed);
    for (const r of g.revealed) hauntMark(r, t);
  }

  // ── Seize ──
  const SEIZE = { hide: 200, trailMs: 250, trailW: 0.35, inkMs: 500, inkW: 0.5, wall: 11.5, mist: 7, pulse: 14, expand: 700, fizzle: 891, lift: 0.5, outro: 500 };
  /** Where the Seize zone stands: the floor under its point (found once). */
  const seizeFloor = g => once(g, 'ground', () => stage.floorUnder(g.at[0], g.at[1], g.at[2] + 0.5) ?? g.at[2]);
  /** The burst where it lands, `s` seconds in: the dark glows, the shadow, the three inkplosions; then the core gathering in it. */
  function seizeExplosion(at, floor, s, side, seed) {
    const grow = fx.grown(2, 20, at, 3), team = side.foe ? [1, 0, 0] : [0.127, 0.217, 0.428], up = [at[0], at[1], floor + 0.3];
    const l = s / 0.65;
    if (l < 1) {
      const size = curve([0.7, 0.88, 1.05, 0.97, 0.89], l), a = l < 0.15 ? 1 : 1 - (l - 0.15) / 0.85;
      fx.glow(up, 2 * size * grow, shownRGB(team.map(v => v * 1.6)), shownRGB(team), [0, 0, 0], 0.85 * a * (side.foe ? 0.5 : 1));
      const flat = 0.01 * size * grow, dissolve = l < 0.85 ? l * 0.3 : lerp(0.25, 1, (l - 0.85) / 0.15);
      const look = { alpha: 1, dissolve, tint: shownRGB([0.097, 0.105, 0.165]) };
      fdPut('fdSplashH', turnAbout(FLAT, rnd(seed, 1) * 6.283), flat, [at[0], at[1], floor + 0.02], look);
      fdPut('fdSplashV', facingUp(up), flat, [at[0], at[1], floor], look);
      fdPut('fdSplashA', turnAbout(FLAT, 0.66 * 6.283), flat, [at[0], at[1], floor + 0.1], look);
    }
    if (s < 0.55) fx.glow(up, 0.3 * grow, shownRGB(side.foe ? [1, 0.083, 0] : [0, 0.242, 0.484]), shownRGB(side.foe ? [0.5, 0.04, 0] : [0, 0.12, 0.24]), [0, 0, 0], 0.7 * (1 - s / 0.55));
    if (s < 0.75) fdShadow([at[0], at[1], floor], 0.47 * lerp(2.35, 0.87, s / 0.75) * grow, [0, 0, 0], 0.5 * (1 - s / 0.75));
    if (s >= 0.5 && s < 1.25) fdShadow([at[0], at[1], floor], 0.47 * lerp(1.94, 0.94, (s - 0.5) / 0.75) * grow, [0, 0, 0], 0.75 * Math.min(1, (1.25 - s) / 0.13));
    // BH_Q_Seize_Intro_Core, 50 cm up: the swirl glides collapsing on it (400–900, 500–1000 ms), the smoke balls (600–1550), a poof
    // (1100–1400) and the red flash (1150–1350).
    const core = [at[0], at[1], floor + SEIZE.lift];
    for (let i = 0; i < 2; i++) {
      const lg = (s - 0.4 - i * 0.1) / 0.5;
      if (lg < 0 || lg >= 1) continue;
      const r = 0.02 * lerp(5, 0.7, easeOut3(lg)) * grow;
      fdPut('fdGlide', turnAbout(FLAT, rnd(seed, 10 + i) * 6.283 - 3 * lg), [r, r, r * 0.6], add3(core, [0, 0, -0.1]),
        { alpha: curve([0, 1, 1, 0.6, 0], lg), clock: s, pan: -2, erode: 0, hot: shownRGB([0.01, 0.033, 0.079]).map(v => v * 2), dark: shownRGB([0.008, 0.017, 0.025]), solid: 0.6, taper: 0 });
    }
    for (const [i, size, alpha] of [[0, 0.728, 0.35 * 2], [1, 1, 0.15 * 3]]) {
      const lb = (s - 0.6) / 0.95;
      if (lb < 0 || lb >= 1) continue;
      const r = 0.01 * size * curve([1.5, 0.5, 1.3], lb) * grow;
      fdPut('fdSwirlBall', turnAbout(FLAT, -4 * 6.283 * s + i), r, core, { alpha: alpha * curve([0, 1, 1, 0], lb), clock: s, pan: 1, erode: 0.1, hot: shownRGB([0, 0.022, 0.08]).map(v => v * 3), dark: [0, 0, 0], solid: 0.4, taper: 0 });
    }
    fadePop(core, s - 1.1, seed + 3, { flare: null, poof: gameRGB([6, 0.3, 0.32]), poofR: 0.5, poofLife: 0.3, flow: null });
    fadePop(core, s - 1.15, seed + 5, { flare: FD_FLASH_RED, flareK: 0.6, poof: null, flow: null });
  }
  /** The zone, `ms` after landing: the range pulse for 0.7 s, the wall ring and the mist growing out in 0.7 s; held while it holds
   *  someone, else gone at +891 ms (the fizzle, 0.5 s); at its end (5.2 s) the outro, 0.5 s. */
  function seizeZone(g, ms, side, floor, held) {
    const base = [g.at[0], g.at[1], floor], s = ms / 1000;
    if (ms < SEIZE.expand) {
      const k = 0.01 * SEIZE.pulse;
      fdPut('fdPulse', FLAT, [k, k, 0.01], base, { alpha: 0.5 * Math.min(1, (SEIZE.expand - ms) / 120), tint: side.foe ? gameRGB([5, 0.749, 0.525]) : gameRGB([0.25, 1.375, 2.5]) });
    }
    const end = held ? g.close : g.landed + SEIZE.fizzle, after = (g.landed + ms - end) / SEIZE.outro;
    if (after >= 1) return;
    const grow = clampJ(ms / SEIZE.expand, 0, 1), fadeOut = after < 0 ? 1 : curve([1, 0.94, 0.6, 0], after);
    const wallA = curve([0, 0.07, 0.4, 0.81, 0.95, 1, 1, 1, 1, 1, 1], clampJ(ms / 1000, 0, 1)) * fadeOut;
    const r = 0.01 * SEIZE.wall * Math.max(grow, 0.02), tall = after >= 0 && held ? lerp(1, 0.6, after) : 1;
    fdPut('fdWall', FLAT, [r, r, 0.01 * tall], base, { alpha: 0.9 * wallA, clock: s });
    const R = SEIZE.mist * Math.max(grow, 0.02);
    fdPut('fdMist', FLAT, [R, R, 1], add3(base, [0, 0, 0.03]), { alpha: 0.85 * fadeOut * clampJ(ms / 150, 0, 1), clock: s, dissolve: after > 0 ? after * 0.6 : 0,
      hot: shownRGB([0.1, 0.333, 0.5]), mid: shownRGB([0.03, 0.07, 0.11]), dark: shownRGB([0.005, 0.006, 0.008]), edge: shownRGB([0.05, 0.15, 0.25]), tiles: 1.6, fill: 0.85, lines: 0.5 });
  }
  /** The core holding them, `ms` after it caught (Z0 + 891): popping in, tumbling, smoking; popping at the end. */
  function seizeCore(core, ms, endMs, side, seed, clock) {
    const grow = fx.grown(0.45, 10, core, 5), s = ms / 1000, after = (ms - endMs) / 250;
    if (after >= 1) return;
    const pop = Math.min(1, ms / 250), swell = after < 0 ? pop : curve([1, 0.86, 1.23, 0], after);
    const k = 0.01 * 2.2 * swell * grow, rimC = side.foe ? gameRGB([5, 0.49, 0.25]) : gameRGB([5, 0.025, 0]);
    fdPut('fdQCore', turnAbout(FLAT, s * 0.4), k, core, { rim: rimC.map(v => v * 0.6), sheen: [0.3, 0.5, 0.75] });
    const a = s * 0.05 * 6.283, tumble = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a) * Math.cos(a), Math.cos(a) * Math.cos(a), Math.sin(a)], [Math.sin(a) * Math.sin(a), -Math.cos(a) * Math.sin(a), Math.cos(a)]];
    fdPut('fdQCage', tumble, k, core, { rim: rimC.map(v => v * 0.8), sheen: [0.3, 0.5, 0.75] });
    fdShadow([core[0], core[1], core[2] - SEIZE.lift], 0.47 * grow, [0, 0, 0], 0.75 * clampJ(ms / 340, 0, 1) * (after > 0 ? 1 - after : 1));
    // Black ink smoke rising off it (1.6 a second, 1.8–2.5 s), drops falling (3 a second).
    const smoke = side.foe ? shownRGB([0.086, 0, 0]) : shownRGB([0, 0.036, 0.107]);
    for (let i = 0; i < 6; i++) {
      const born = (Math.floor(s * 1.6) - i) / 1.6, l = (s - born) / lerp(1.8, 2.5, rnd(seed, 500 + Math.floor(born * 1.6)));
      if (born < 0 || l < 0 || l >= 1 || born * 1000 > endMs) continue;
      const r = 0.095 * lerp(1, 3.5, l) * grow, j = Math.floor(born * 1.6);
      fx.sprite('fdPuff', smoke.map((v, c) => lerp(v, 0, clampJ(l / 0.68, 0, 1))), rnd(seed, 510 + j) * 12, add3(core, [(rnd(seed, 520 + j) - 0.5) * 0.3, (rnd(seed, 530 + j) - 0.5) * 0.3, 0.15 + l * 0.9]),
        r, r, rnd(seed, 540 + j) * 6.283, 0.8 * curve([0, 1, 0.8, 0], l));
    }
    if (after >= 0) {   // BH_Q_Seize_Outro_Core: the poof at +200 ms, the flash, the swooshes
      fadePop(core, (ms - endMs - 200) / 1000, seed + 21, { flare: FD_FLASH_RED, flareK: 0.6, poof: [0.23, 0.23, 0.23], poofR: 0.5, poofLife: 0.28,
        swoosh: { hot: side.mid, dark: side.dark }, swooshR: 2.5, flow: FD_INK });
    }
  }
  /** One caught enemy's tether, `ms` after the catch: the hand flying from the core to them in 0.15 s, the beam behind it, the ink on
   *  their chest; fading as the zone ends. */
  function seizeTether(core, c, ms, endMs, t, side, seed) {
    const after = (ms - endMs) / 150;
    if (after >= 1 || !c.path?.length) return;
    const mid = pathAt(c.path, t), chest = add3(mid, [0, 0, 0.3]), way = sub3(chest, core), far = Math.hypot(...way);
    if (far < 0.05) return;
    const reach = clampJ(ms / 150, 0, 1), dir = normJ(way), grow = fx.grown(0.3, 4, chest, 4);
    if (ms < 150) {   // BH_Q_Tether_Hand (×2.5), near black, its palm leading
      const at = add3(core, mul3(way, easeOut3(reach))), f = frameAlong(dir);
      fdPut('fdHand', turnAbout(f, -Math.PI / 2), 0.025 * grow, at, {});
      fdPut('fdForearm', turnAbout(f, -Math.PI / 2), 0.025 * grow, sub3(at, mul3(dir, 0.3 * grow)), {});
    }
    const points = [], half = [], side3 = normJ(crossJ(dir, [0, 0, 1]));
    for (let i = 0; i <= 16; i++) {
      const u = i / 16, wave = Math.sin(u * Math.PI) * 0.08 * Math.sin(t / 180 + u * 9 + seed);
      points.push(add3(add3(core, mul3(way, u)), add3(mul3(side3, wave), [0, 0, -Math.sin(u * Math.PI) * 0.12 * far / 6])));
      half.push(0.2 * grow * (after > 0 ? lerp(1, 0.4, after) : 1));
    }
    fx.ribbon('fdTether', points, half, { alpha: after > 0 ? 1 - after : 1, clock: t / 1000, length: far, reach,
      tint: side.foe ? shownRGB([0.531, 0.027, 0]) : shownRGB([0, 0.027, 0.084]).map(v => v * 2.2) });
    if (ms >= 100) {   // BH_Q_Tether_PlayerAttach: the ink wrapped round them, spinning a turn a second, with its swooshes
      const wrap = clampJ((ms - 100) / 300, 0, 1) * (after > 0 ? 1 - after : 1), s = ms / 1000;
      for (let i = 0; i < 2; i++) fdPut(i ? 'fdTwistR' : 'fdTwist', turnAbout(FLAT, s * 6.283 * (i ? -1.3 : 1)), 0.01 * 2 * 1.6 * grow, chest,
        { alpha: 0.85 * wrap, clock: s, pan: 1.5, erode: 0.1, hot: side.mid, dark: side.dark, solid: 0.3, taper: 0 });
      fx.glow(chest, 0.3 * grow, shownRGB([0.013, 0.029, 0.06]).map(v => v * 3), shownRGB([0.013, 0.029, 0.06]), [0, 0, 0], 0.6 * wrap);
    }
  }
  /** Fade's Seize: the orb and its ribbons, the drop, the burst, the zone, the fizzle or the catch. */
  function drawSeize3d(g) {
    const t = now.t, side = fdSide(g), seed = seedOf(`fade:${g.effect}`), clock = t / 1000, held = g.caught.length > 0;
    const end = held ? g.close : g.landed + SEIZE.fizzle;
    if (t < g.launch || t >= Math.max(end + 900, g.landed + 1600)) return;
    if (t < g.landed && t >= g.launch + SEIZE.hide) {
      const now = boltAt(g, t);
      if (now) {
        const grow = fx.grown(0.2, 9, now.p, 8), age = (t - g.launch) / 1000;
        fdPut('fdQOrb', turnAbout(frameAlong(now.d), age * 3), 0.01 * grow, now.p, { rim: side.foe ? gameRGB([5, 0.49, 0.25]).map(v => v * 0.5) : [0, 0, 0], sheen: [0.25, 0.45, 0.7] });
        fdBacking(now.p, 0.25 * grow, shownRGB([0.007, 0.04, 0.096]), 0.35);
        if (side.foe) fx.glow(now.p, 0.2 * grow, [1, 0.3, 0.3], [1, 0, 0.02], [0.3, 0, 0], 0.4);
      }
    }
    if (t >= g.launch + SEIZE.hide && t < g.landed + SEIZE.inkMs) {
      const born = g.launch + SEIZE.hide;
      fadeTrail(g, t, born, g.landed, SEIZE.inkMs, SEIZE.inkW, [0.8, 1.2, 1.6, 2.1], { foe: side.foe, hot: shownRGB([0.242, 0.37, 0.461]), start: 0.6, glow: 0.15, alpha: 0.7 });
      fadeTrail(g, t, born, g.landed, SEIZE.trailMs, SEIZE.trailW, [1, 0.75, 0.5], { foe: side.foe, hot: side.foe ? [1, 0.6, 0.6] : gameRGB([0.059, 0.412, 1]), start: 0.4, glow: 0.45, alpha: 0.85 });
    }
    if (g.drop != null) {
      const at = boltAt(g, g.drop);
      if (at) fadePop(at.p, (t - g.drop) / 1000, seed, { flare: side.foe ? FD_FLASH_RED : gameRGB([0.004, 0.037, 0.094]), poof: side.foe ? gameRGB([6, 0.3, 0.32]) : gameRGB([0.017, 0.2, 0.334]),
        poofR: side.foe ? 0.5 : 0.35, poofLife: 0.28, flow: FD_INK });
    }
    if (t < g.landed) return;
    const ms = t - g.landed, s = ms / 1000, floor = seizeFloor(g), core = [g.at[0], g.at[1], floor + SEIZE.lift];
    seizeExplosion(g.at, floor, s, side, seed);
    seizeZone(g, ms, side, floor, held);
    if (held) {
      const caught = ms - SEIZE.fizzle, endMs = g.close - g.landed - SEIZE.fizzle;
      if (caught >= 0) {
        seizeCore(core, caught, endMs, side, seed, clock);
        for (const c of g.caught) seizeTether(core, c, caught, endMs, t, side, seed);
      }
    } else fadePop(core, (ms - SEIZE.fizzle - 250) / 1000, seed + 31, { flare: FD_FLASH_RED, flareK: 0.7, poof: gameRGB([6, 0.3, 0.32]), poofR: 0.5, poofLife: 0.3,
      swoosh: { hot: side.mid, dark: side.dark }, swooshR: 3.5, flow: FD_INK });
  }

  // ── Prowler ──
  const PROWLER = { scale: 1.5, verts: 3133, run: 1867, leap: 333, bite: 467, tailMs: 630, tailW: 0.45, smokeMs: 1000, smokeW: 0.68, whiskerMs: 200, endMs: 1300 };
  // The whiskers' roots (world cm about the body: Wisker3–6 on the upper and lower head), and which way each sweeps.
  const PROWLER_WHISKERS = [[55, 22.5, 27], [55, -22.5, 27], [55, 22.5, -27], [55, -22.5, -27]];
  /** The body's axes at `t`: along its way, pitched by its climb (±60°), banked by its turn. */
  function prowlerFrame(g, t) {
    const t0 = g.track[0][0], t1 = g.track[g.track.length - 1][0];
    t = clampJ(t, t0, t1);
    const a = boltAt(g, Math.max(t - 60, t0)), b = boltAt(g, Math.min(t + 60, t1)), now = boltAt(g, t);
    const dt = (Math.min(t + 60, t1) - Math.max(t - 60, t0)) / 1000;
    let pitch = 0, roll = 0;
    if (a && b && dt > 0.02) {
      const run = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) / dt;
      pitch = clampJ(Math.atan2((b.p[2] - a.p[2]) / dt, Math.max(run, 2)), -60 * DEG, 60 * DEG);
      const turn = Math.atan2(a.d[0] * b.d[1] - a.d[1] * b.d[0], a.d[0] * b.d[0] + a.d[1] * b.d[1]) / dt;
      roll = clampJ(-turn * 0.35, -35 * DEG, 35 * DEG);
    }
    const d = now.d, x = [d[0] * Math.cos(pitch), d[1] * Math.cos(pitch), Math.sin(pitch)];
    const [, y0, z0] = frameAlong(x), z = add3(mul3(z0, Math.cos(roll)), mul3(y0, Math.sin(roll)));
    return { p: now.p, f: [x, crossJ(x, z), z] };
  }
  /** The pose: the baked frames of `anim` (frames × 3133 vertices × xyz, cm) at frame `f`, between two frames, into the mesh. */
  function prowlerPose(mesh, anim, f, loop) {
    const V = PROWLER.verts * 3, n = anim.length / V, a = Math.floor(f), w = f - a;
    const i0 = loop ? ((a % n) + n) % n : clampJ(a, 0, n - 1), i1 = loop ? (i0 + 1) % n : Math.min(i0 + 1, n - 1);
    const key = `${anim.length}:${i0}:${i1}:${w.toFixed(3)}`;
    if (mesh.userData.pose === key) return;
    mesh.userData.pose = key;
    const pos = mesh.geometry.attributes.position, arr = pos.array, A = i0 * V, B = i1 * V;
    for (let i = 0; i < V; i++) arr[i] = anim[A + i] + (anim[B + i] - anim[A + i]) * w;
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }
  // The tail (the game bends BH_TilingmeshTail's two meshes in its shader; BH_Cat_TailVFX adds the ribbon and the smoke): drawn as on the
  // 2D map (VAL-Master-Plays/prototypes/prowler), a tube 45 cm wide where it leaves the head, thinning to nothing over 0.63 s of its way,
  // sinking a little and weaving; Fade_Lut's navy (the enemy's Fade_Foe_LUT) lit from above, the game's smoke streaming back along it,
  // the head's light at its edge, the dark red core line along its top; smoke puffs round it (46 a second, 1.15 s each) and its shadow.
  const PROWLER_TAIL = { rings: 48, sides: 12, flat: 0.75, puffRate: 46, puffLife: 1.15 };
  const prowlerTaper = u => Math.min(1, 0.82 + u * 3) * (1 - u);
  const prowlerRagged = (u, s) => 1 + 0.16 * Math.sin(u * 19 - s * 9) + 0.1 * Math.sin(u * 41 - s * 15);
  const prowlerSink = (u, s) => -0.27 * u + 0.11 * Math.sin(u * 8 - s * 5.5) * Math.min(1, u * 4);
  function prowlerTail(g, t, side, seed, grow, tailIn) {
    const { rings, sides, flat, puffRate, puffLife } = PROWLER_TAIL, s = t / 1000, head = Math.min(t, g.close), t0 = g.track[0][0];
    const span = Math.max(Math.min(PROWLER.tailMs, head - t0), 21);
    const centre = [], radius = [];
    for (let i = 0; i <= rings; i++) {
      const u = i / rings, at = boltAt(g, Math.max(head - lerp(20, span, u), t0));
      if (!at) return;
      centre.push(add3(at.p, [0, 0, prowlerSink(u, s) * grow]));
      radius.push(PROWLER.tailW * grow * tailIn * prowlerTaper(u) * prowlerRagged(u, s) * (span / PROWLER.tailMs) ** 0.3);
    }
    const mesh = fx.place(fx.take('fdTail'), new THREE.Matrix4());
    const pos = mesh.geometry.attributes.position, nor = mesh.geometry.attributes.normal, rad = mesh.geometry.attributes.aRadius;
    let length = 0;
    for (let i = 0; i < rings; i++) length += Math.hypot(...sub3(centre[i + 1], centre[i]));
    for (let i = 0; i <= rings; i++) {
      const back = sub3(centre[Math.max(i - 1, 0)], centre[Math.min(i + 1, rings)]);
      const along = Math.hypot(...back) > 1e-5 ? normJ(back) : boltAt(g, head)?.d ?? [1, 0, 0];
      const flatSide = crossJ(along, [0, 0, 1]), across = Math.hypot(...flatSide) > 1e-4 ? normJ(flatSide) : [0, 1, 0];
      const top = crossJ(across, along);
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), k = i * (sides + 1) + j;
        pos.setXYZ(k, ...add3(centre[i], mul3(add3(mul3(top, c * flat), mul3(across, sn)), radius[i])));
        nor.setXYZ(k, ...normJ(add3(mul3(top, c / flat), mul3(across, sn))));
        rad.setX(k, radius[i]);
      }
    }
    pos.needsUpdate = true; nor.needsUpdate = true; rad.needsUpdate = true;
    Object.assign(mesh.userData, { foe: side.foe, clock: s, length: Math.max(length, 0.5) });
    mesh.userData.rim.set(...(side.foe ? [1, 0.17, 0] : [0.68, 0.8, 0.81]));
    mesh.userData.core.set(...(side.foe ? [0.67, 0.05, 0.09] : [0.51, 0.024, 0.1]));
    // The smoke round it: puffs left where it ran, drifting out and up, in the tail's colour.
    const tint = side.foe ? [0.34, 0.03, 0.07] : [0.07, 0.17, 0.27], start = g.open + 300, last = Math.floor((head - start) / 1000 * puffRate);
    for (let i = Math.max(0, Math.floor(((t - start) / 1000 - puffLife) * puffRate)); i <= last; i++) {
      const born = start + i * 1000 / puffRate, age = (t - born) / 1000;
      if (age < 0 || age >= puffLife) continue;
      const a = age / puffLife, at = boltAt(g, born);
      if (!at) continue;
      const off = (rnd(seed, 900 + i) - 0.5) * 2 * (0.2 + 0.62 * a) * grow;
      const z = prowlerSink(Math.min(1, age), s) * grow + (0.28 * a + (rnd(seed, 910 + i) - 0.5) * 0.4) * grow;
      const p = add3(at.p, [-at.d[1] * off, at.d[0] * off, z]), r = (0.32 + 0.64 * a) * grow * (0.8 + 0.4 * rnd(seed, 920 + i));
      fx.sprite('fdPuff', tint, (i * 5) % 12, p, r, r, rnd(seed, 930 + i) * 6.283, 0.62 * smoothJ(0, 1, a / 0.11) * Math.pow(1 - a, 1.25) * tailIn);
    }
    // Its shadow on the floor under it: the head's, then the tail's, soft.
    for (let i = 0; i <= 6; i++) {
      const u = i / 6, k = Math.round(u * rings), p = centre[k], h = stage.ground(p[0], p[1]);
      if (!Number.isFinite(h) || p[2] < h || p[2] - h > 3) continue;
      fdShadow([p[0], p[1], h], i ? 1.4 * radius[k] : 0.9 * grow, [0, 0, 0], (i ? 0.42 * (1 - u) : 0.5) * 0.6 * tailIn);
    }
  }
  /** Fade's Prowler: the creature running its way with its tail, whiskers and ink; the spawn, the leap's fangs, the end; Nearsight. */
  function drawProwler3d(g) {
    const t = now.t, side = fdSide(g), seed = seedOf(`fade:${g.effect}`), clock = t / 1000, anims = poses;
    if (t < g.open || t >= g.close + PROWLER.endMs + (g.blind ? 3600 : 0)) return;
    const age = (t - g.open) / 1000, endS = (t - g.close) / 1000;
    if (t < g.close + 200 && anims) {
      const { p, f } = prowlerFrame(g, Math.min(t, g.close)), grow = fx.grown(1.85, 22, p, 3), k = 0.01 * PROWLER.scale * grow;
      // Its look: the run until it leaps, the leap's first 333 ms then held, the bite's 467 ms then held.
      let anim = anims.run, frame = (t - g.open) / PROWLER.run * 57, loop = true;
      if (g.bite != null && t >= g.bite) { anim = anims.bite; frame = Math.min((t - g.bite) / PROWLER.bite, 1) * 14; loop = false; }
      else if (g.leap != null && t >= g.leap) { anim = anims.leap; frame = Math.min((t - g.leap) / PROWLER.leap, 1) * 10; loop = false; }
      const body = fdPut('fdProwler', f, k, p, { dissolve: endS > 0 ? endS / 0.2 : 0, fresnel: side.foe ? gameRGB([1, 0.0252, 0]) : shownRGB([0.4233, 0.6105, 0.6172]),
        eye: side.foe ? [1, 0.12, 0.12] : [1, 0.1, 0.1] });
      prowlerPose(body, anim, frame, loop);
      if (t < g.close) {
        // Its tail (from 0.3 s, growing in over 0.3 s): the tube, its smoke and its shadow.
        const tailIn = clampJ((age - 0.3) / 0.3, 0, 1);
        if (tailIn > 0) prowlerTail(g, t, side, seed, grow, tailIn);
        // The four red whiskers (from 0.2 s): 10 cm ribbons, 0.2 s, swept out sideways; red glows at their roots.
        if (age > 0.2) for (const [wx, wy, wz] of PROWLER_WHISKERS) {
          const points = [], half = [];
          for (let i = 0; i <= 16; i++) {
            const back = Math.max(t - (i / 16) * PROWLER.whiskerMs, g.track[0][0]), at = boltAt(g, back), out = 1 + 2 * (t - back) / 1000 * 2;
            points.push(add3(at.p, add3(add3(mul3(f[0], wx * k / PROWLER.scale), mul3(f[1], wy * out * k / PROWLER.scale)), mul3(f[2], wz * k / PROWLER.scale))));
            half.push(0.03 * grow * (1 - i / 16));
          }
          fx.ribbon('trail', points, half, { core: [1, 0.3, 0.25], hot: [0.95, 0.08, 0.05], main: shownRGB([0.604, 0.004, 0.004]), alpha: clampJ((age - 0.2) / 0.3, 0, 1) * 0.8, clock, length: 1 });
          fx.glow(points[0], 0.045 * grow, [1, 0.35, 0.3], gameRGB([1, 0.007, 0.007]), [0.3, 0, 0], 0.35);
        }
        // Ink drops (25 a second from 0.3 s, 1.5–3 s each), left in the air where it ran, sinking.
        const ink = shownRGB([0, 0.0245, 0.1458]);
        for (let j = Math.max(0, Math.floor((age - 0.3 - 3) * 25)); j <= Math.floor((age - 0.3) * 25); j++) {
          const born = g.open + 300 + j * 40, l = (t - born) / 1000 / lerp(1.5, 3, rnd(seed, 600 + j));
          if (l < 0 || l >= 1) continue;
          const at = boltAt(g, born);
          if (!at) continue;
          const p2 = add3(at.p, [(rnd(seed, 610 + j) - 0.5) * 0.6, (rnd(seed, 620 + j) - 0.5) * 0.6, (rnd(seed, 630 + j) - 0.5) * 0.5 - 0.4 * l]);
          const r = 0.05 * lerp(0.5, 1.5, rnd(seed, 640 + j)) * curve([1, 0.89, 0.55, 0.02], l) * fx.grown(0.1, 2, p2, 4);
          fx.sprite('fdInk', ink, rnd(seed, 650 + j) * 16, p2, r, r, rnd(seed, 660 + j) * 6.283, curve([0, 0.8, 1, 1, 0.93, 0.64, 0.26, 0], l));
        }
      }
      // The spawn burst (0.1–1.7 s), on the body 1.5 m ahead: the swirls (0.65 s) dark and in the team colour, the ribbons (0.5 s), the globs.
      if (age < 1.8) {
        const at = add3(p, add3(mul3(f[0], 1.5 * grow), mul3(f[2], 0.15 * grow))), blue = side.foe ? gameRGB([10, 0.187, 0.2864]) : gameRGB([0, 1.184, 3]);
        const ls = (age - 0.1) / 0.65;
        if (ls >= 0 && ls < 1) {
          const sk = 0.01 * 1.5 * grow, look = { clock: ls, pan: 2, solid: 0, taper: 1 };
          fdPut('fdSpawn', f, [0.9 * sk, 0.65 * sk, 0.65 * sk], at, { ...look, alpha: 1 - ls, erode: ls * 0.5, hot: shownRGB([0.0443, 0.3392, 0.7]).map(v => v * 1.2), dark: shownRGB([0.0022, 0.013, 0.0167]) });
          fdPut('fdSpawn', turnAbout(f, 0.4), [0.9 * sk, 0.65 * sk, 0.65 * sk], at, { ...look, alpha: 0.8 * (1 - ls), erode: lerp(-0.2, 0.9, ls), hot: blue, dark: shownRGB([0.0032, 0.0118, 0.0167]) });
        }
        const lr = age / 0.5;
        if (lr < 1) for (const key of ['fdSpawn1', 'fdSpawn2']) fdPut(key, f, [0.004 * PROWLER.scale * grow, 0.01 * PROWLER.scale * grow, 0.005 * PROWLER.scale * grow], add3(p, add3(mul3(f[0], -0.75 * grow), mul3(f[2], 0.15 * grow))),
          { alpha: 1 - lr, clock: lr, pan: 2, erode: lr * 0.6, hot: blue, dark: shownRGB([0.0774, 0.2076, 0.4469]), solid: 0, taper: 1 });
        for (let i = 0; i < 30; i++) {   // the globs: 10 at 0.2 s (20–40 cm, 200 cm/s), 20 at 0.4 s (20–60 cm, 300 cm/s), slowed, blue to black
          const second = i >= 10, born = second ? 0.4 : 0.2, l = (age - born) / (second ? lerp(1, 1.3, rnd(seed, 700 + i)) : lerp(0.4, 0.6, rnd(seed, 700 + i)));
          if (l < 0 || l >= 1) continue;
          const dir = normJ([rnd(seed, 710 + i) - 0.5, rnd(seed, 720 + i) - 0.5, rnd(seed, 730 + i) - 0.5]), drag = second ? 4 : 5, v = second ? 3 : 2, tau = age - born;
          const from = add3(p, mul3(f[0], (second ? 3 : 1.5) * grow)), gp = add3(from, mul3(dir, v / drag * (1 - Math.exp(-drag * tau)) * grow));
          const r = 0.5 * 0.01 * lerp(20, second ? 60 : 40, rnd(seed, 740 + i)) * (l > 0.7 ? 1 - (l - 0.7) / 0.3 : 1) * grow;
          fx.sprite('fdGlob', shownRGB(second ? [0.131, 0.3525, 0.6417] : [0.2018, 0.2965, 0.6208]).map(c => c * clampJ(1 - (l - 0.3) / 0.7, 0, 1)), l * 15.99, gp, r, r, rnd(seed, 750 + i) * 6.283, Math.min(1, l / 0.2));
        }
      }
      // The leap: BH_Cat_Bite's fangs, 2 m, 0.55 s, in front of its mouth.
      if (g.leap != null && t >= g.leap && t < g.leap + 550) {
        const l = (t - g.leap) / 550, at = add3(p, add3(mul3(f[0], 1.5 * grow), mul3(f[2], 0.3 * grow)));
        fx.sprite('fdBite', [1, 1, 1], l * 8.99, at, 1 * grow, 1 * grow, 0, curve([1, 1, 1, 0.8, 0], l));
      }
    }
    // The end (Bite, Death or Expired), where it was: BH_Cat_Disolve: the smoke 4 m (0.6 s), the blue glow 4 m (1 s), twenty drops from 0.3 s.
    if (endS >= 0 && endS < PROWLER.endMs / 1000) {
      const at = g.end || g.track[g.track.length - 1].slice(1, 4), grow = fx.grown(2, 20, at, 3);
      if (endS < 1) { const blue = shownRGB([0, 0.1061, 0.526]); fx.glow(at, 2 * grow, blue, blue.map(v => v * 0.7), shownRGB([0, 0.02, 0.1]), 0.4 * (1 - endS)); }
      const lp = endS / 0.6;
      if (lp < 1) for (let i = 0; i < 3; i++) {
        const r = (i ? 1.2 : 2) * lerp(0.6, 1, easeOut3(lp)) * grow, c = shownRGB([0.02, 0.04, 0.09]).map(v => v * (i ? 1.6 : 1));
        fx.sprite('fdPuff', c, lerp(0, 11.99, lp), add3(at, [(rnd(seed, 800 + i) - 0.5) * 0.6, (rnd(seed, 810 + i) - 0.5) * 0.6, 0.1 * i]), r, r, rnd(seed, 820 + i) * 6.283, 0.85 * curve([0.6, 1, 0.9, 0.5, 0], lp));
      }
      for (let i = 0; i < 20; i++) {
        const tau = endS - 0.3, l = tau / lerp(0.1, 2.5, rnd(seed, 830 + i));
        if (l < 0 || l >= 1) continue;
        const dir = normJ([rnd(seed, 840 + i) - 0.5, rnd(seed, 850 + i) - 0.5, rnd(seed, 860 + i) - 0.3]), v = lerp(0.5, 4, rnd(seed, 870 + i));
        const dp = add3(add3(at, mul3(dir, 0.5)), mul3(dir, v / 2 * (1 - Math.exp(-2 * tau))));
        const r = 0.04 * lerp(1, 2, rnd(seed, 880 + i)) * (1 - l) * fx.grown(0.08, 2, dp, 4);
        fx.sprite('fdInk', shownRGB([0, 0.0242, 0.147]), rnd(seed, 890 + i) * 16, dp, r, r, 0, 1 - l * l);
      }
    }
    // Nearsight on the bitten enemy's head: 2.75 s (in over 0.1 s, out over 0.75 s), a dark orb with a faint grey one round it.
    if (g.blind && t >= g.blind.from && t < g.blind.from + 2750 + 750 && g.blind.path?.length) {
      const ms = t - g.blind.from, a = ms < 100 ? ms / 100 : ms < 2750 ? 1 : 1 - (ms - 2750) / 750;
      const head = add3(pathAt(g.blind.path, t), [0, 0, 0.69]), grow = fx.grown(0.6, 10, head, 4);
      fx.glow(head, 0.6 * grow, [0, 0, 0], [0, 0, 0], [0, 0, 0], 0.95 * a);
      fx.glow(head, 0.5 * grow, [0.3, 0.3, 0.32], [0.1, 0.1, 0.11], [0, 0, 0], 0.18 * a);
      fx.glow(head, 0.42 * grow, shownRGB([0.007, 0.0497, 0.1329]), [0.01, 0.02, 0.04], [0, 0, 0], 0.6 * a);
    }
  }

  // ── Nightfall ──
  const NIGHTFALL = { zones: 10, back: -7, front: 41, first: 425, step: 325, stainMs: 5000, inMs: 250, jets: 5 };
  // Its two looks (the GameObject's UseEnemyColoring): BH_Wave_TriPlanar_Decals (Leading Edge Glow 0, 2.24, 5; Detail Glow 0, 0.045,
  // 0.121) and BH_Ult_Jet_B (0, 3, 10 → 0, 0.18, 0.32) for the viewer's team; _Decals_Foe (5, 0.10, 0.15; 0.09, 0, 0.004) and
  // BH_Ult_Jet_Foe_B (20, 0.7, 0.54 → 5, 0.135, 0.135) for the other. The ink under the henna is near black, a little of each colour.
  const NF_LOOK = {
    ally: { edge: gameRGB([0, 2.24, 5]), line: shownRGB([0, 0.045, 0.121]), deep: [0.03, 0.04, 0.085], jetHot: gameRGB([0, 3, 10]), jetCool: shownRGB([0, 0.18, 0.32]) },
    enemy: { edge: gameRGB([5, 0.104, 0.147]), line: shownRGB([0.09, 0, 0.0044]).map(v => v * 1.4), deep: [0.085, 0.02, 0.035], jetHot: gameRGB([20, 0.7, 0.54]), jetCool: shownRGB([0.5, 0.0135, 0.0135]) },
  };
  /** The lane's axes, once, and each geyser's floor (the page's ground under it, kept within 6 m of Fade's own floor, else hers). */
  function nightfallGround(g) {
    return once(g, 'lane', () => {
    const fwd = unrealAxes([0, g.rot[1], 0])[0], ahead = normJ([fwd[0], fwd[1], 0]), across = [-ahead[1], ahead[0], 0];
    const floorAt = (p, z) => { const h = stage.ground(p[0], p[1]); return Number.isFinite(h) && Math.abs(h - z) < 6 ? h : z; };
    const seed = seedOf(String(g.open)), jets = [];
    for (let k = 0; k < NIGHTFALL.zones; k++) for (let i = 0; i < NIGHTFALL.jets; i++) {
      const a = 4 * k + 0.4 + rnd(seed, 10 + k * 7 + i) * 3.2, b = (i - 2) * 4 + (rnd(seed, 90 + k * 7 + i) - 0.5) * 3;
      const p = add3(add3(g.at, mul3(ahead, a)), mul3(across, b));
      jets.push({ k, i, at: [p[0], p[1], floorAt(p, g.at[2] - FEET_BELOW)] });
    }
    return { ahead, across, jets };
    });
  }
  /** BH_SpiritGeyser_02's frame over a geyser's life (SubImageIndex: 2.4 at 6.7 %, 8 at 27 %, 12.6 at 53 %, 15 at the end). */
  const geyserFrame = l => (l < 0.067 ? 2.4 * l / 0.067 : l < 0.27 ? lerp(2.4, 8, (l - 0.067) / 0.203) : l < 0.53 ? lerp(8, 12.6, (l - 0.27) / 0.26) : lerp(12.6, 15, (l - 0.53) / 0.47));
  /** A ghoul of the geyser sheet standing on the floor at `at`, turned to the eye about the upright, `w` either side and `h` tall. */
  function fdGhoul(at, w, h, frame, light, dark, alpha) {
    if (!(alpha > 0) || !(h > 0.05)) return;
    const across = normJ([fx.eyeRight.x, fx.eyeRight.y, 0]), up = [0, 0, 1];
    const mesh = fx.place(fx.take('fdGeyser'), axes(mul3(across, w), mul3(up, h / 2), crossJ(across, up), add3(at, [0, 0, h / 2])));
    const [cols, rows] = SHEETS.fdGeyser, f = clampJ(Math.floor(frame), 0, cols * rows - 1);
    mesh.userData.cell.set((f % cols) / cols, Math.floor(f / cols) / rows, 1 / cols, 1 / rows);
    mesh.userData.tint.set(...light); mesh.userData.dark.set(...dark); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** Fade's Nightfall: the stain over every surface of its lane with the henna flowing in it and its front running out with the zones,
   *  the spirit geysers rising as each zone bursts, the seeker tendrils; the trails behind who it hit. */
  function drawNightfall3d(g) {
    const t = now.t, side = fdSide(g), seed = seedOf(`fade:${g.effect}`), ms = t - g.open;
    for (const h of g.hits) fadeTerror(h, t, side, seed);
    if (ms < 0 || ms >= NIGHTFALL.stainMs + 200) return;
    const { ahead, across, jets } = nightfallGround(g), look = NF_LOOK[side.foe ? 'enemy' : 'ally'];
    // The stain, painted over the map's surfaces (stainMaterial): in by 250 ms, its front out to 41 m with the zones (4 m every 325 ms from
    // 425 ms), the henna flowing on along the lane, dissolving over its last two thirds (AlphaDissolve 0, 0.027, 0.70, 1.006).
    const front = ms < NIGHTFALL.first ? lerp(NIGHTFALL.back, 0, ms / NIGHTFALL.first) : Math.min(NIGHTFALL.front + 1, 4 * (ms - NIGHTFALL.first) / NIGHTFALL.step);
    stage.stain({ at: g.at, fx: ahead, front, alpha: 0.9 * clampJ(ms / NIGHTFALL.inMs, 0, 1) * clampJ((NIGHTFALL.stainMs + 200 - ms) / 400, 0, 1),
      dissolve: curve([0, 0.027, 0.7, 1.006], ms / NIGHTFALL.stainMs), edge: look.edge, lit: clampJ(1 - (ms - 3756) / 400, 0, 1),
      line: look.line, flow: ms / 1000 * 1.5, deep: look.deep });
    // The spirit geysers: five on each zone's floors as it bursts (425 + 325·k ms), an ink ghoul rising out of a mound, opening its
    // mouth and gone in 0.75–1 s; 2–3 m wide, at most 5–10 m tall (its height over life 0.33, 0.96, 0.71, 0.24, 0), rising 50–70 cm a
    // second; ink with the team's light in its bright parts, bright to dark; a flash at its feet.
    for (const jet of jets) {
      const r = k => rnd(seed, k + jet.k * 7 + jet.i), life = lerp(750, 1000, r(300));
      const born = NIGHTFALL.first + NIGHTFALL.step * jet.k + r(200) * 60, l = (ms - born) / life;
      if (l < 0 || l >= 1) continue;
      const grow = fx.grown(2.5, 16, jet.at, 3), w = 0.5 * lerp(2, 3, r(400)) * lerp(1, 1.2, l) * grow;
      const h = lerp(5, 10, r(500)) * curve([0.33, 0.96, 0.71, 0.24, 0], l) * Math.sqrt(grow);
      const light = look.jetHot.map((v, c) => lerp(v, look.jetCool[c], clampJ(l / 0.4, 0, 1)));
      fdGhoul(add3(jet.at, [0, 0, lerp(0.5, 0.7, r(510)) * (ms - born) / 1000]), w, h, geyserFrame(l), light, look.deep, 0.55 * curve([0, 1, 1, 0.85, 0.5, 0], l));
      if (l < 0.4) fx.glow(add3(jet.at, [0, 0, 0.2]), 0.6 * grow, look.edge, look.edge.map(v => v * 0.5), look.deep, 0.3 * (1 - l / 0.4));
    }
    // The seeker tendrils: three fans of nine strands (straight ahead, and ±8 m rolled ±54°), from 0.5–0.65 s for 2–2.5 s: dark smoke
    // eaten to strands, their heads running out hot (Mask Scroll −0.9 → 2.1, Color Scroll −1.1 → 2.3), the heat gone by 60 %.
    for (let i = 0; i < 3; i++) {
      const born = lerp(500, 650, rnd(seed, 600 + i)), l = (ms - born) / lerp(2000, 2500, rnd(seed, 610 + i));
      if (l < 0 || l >= 1) continue;
      const roll = (i - 1) * 54 * DEG, z = add3(mul3([0, 0, 1], Math.cos(roll)), mul3(across, Math.sin(roll)));
      const f = [ahead, crossJ(ahead, z), z], at = add3(add3(g.at, mul3(across, (i - 1) * 8)), [0, 0, -1.2]);
      const size = i === 1 ? [0.01 * lerp(1.5, 2, rnd(seed, 620)), 0.0045, 0.007] : [0.01 * lerp(0.8, 1, rnd(seed, 620 + i)), 0.005, 0.01 * lerp(0.5, 0.7, rnd(seed, 630 + i))];
      fdPut('fdSeeker', f, size, at, { alpha: curve([0, 1, 1, 0.8, 0], l), run: lerp(-0.2, 1.4, l), scroll: lerp(-1.1, 2.3, l), mask: lerp(-0.9, 2.1, l),
        hot: look.edge.map(v => v * clampJ(1 - l / 0.6, 0, 1)) });
    }
  }


  // ── The pools ──────────────────────────────────────────────────────────────
  const geo = name => models[name].geometry;
  const pool = (key, geometry, material, data) => fx.pool(key, () => { const m = new THREE.Mesh(geometry, material); Object.assign(m.userData, data()); return m; });
  /** A solid piece: its black twin in the pre-pass, so the AO and the blur see it. */
  const solid = (key, geometry, material, data) => fx.pool(key, () => {
    const m = new THREE.Mesh(geometry, material);
    m.userData.twin = new THREE.Mesh(geometry, fx.preBlack);
    Object.assign(m.userData, data());
    return m;
  });
  const imageData = () => ({ cell: v4(), tint: v3(), alpha: 1 });
  for (const sheet of ['fdPoof', 'fdPuff', 'fdInk', 'fdGlob', 'fdBite']) pool(sheet, fx.square, fx.spriteMaterial(tex[sheet], SHEETS[sheet][2] ?? 'r'), imageData);
  for (const k of ['fdFlare', 'fdRing', 'fdBeam']) {   // the flares, the ring and the beam add light
    const material = fx.spriteMaterial(tex[k], 'r');
    material.blending = THREE.AdditiveBlending;
    pool(k, fx.square, material, imageData);
  }
  pool('fdReveal', fx.cylinder, fx.keep(revealMaterial()), () => ({ alpha: 1, clock: 0 }));
  const inkLook = fx.keep(fadeInkMaterial(tex.fdLut, tex.fdFoeLut, tex.fdNoise)), inkData = () => ({ alpha: 1, clock: 0, foe: 0, hot: v3(), rim: 1 });
  const wispLook = fx.keep(fadeWispMaterial(tex.fdTendril)), hornLook = fx.keep(fadeWispMaterial(tex.fdEyeMask)), swirlLook = fx.keep(fadeWispMaterial(tex.fdUVNoise));
  const wispData = () => ({ alpha: 1, clock: 0, hot: v3(), dark: v3(), erode: 0, pan: 0, solid: 0, taper: 0 });
  pool('fdOrb', geo('fade-haunt-proj-orb'), inkLook, inkData);
  pool('fdHead', geo('fade-haunt-head-core'), inkLook, inkData);
  for (const [key, m] of [['fdTwist', 'fade-haunt-proj-twist'], ['fdTwistR', 'fade-haunt-proj-twist-revnorm'], ['fdHeadWisps', 'fade-haunt-head-wisps'],
    ['fdZip', 'fade-haunt-stemzip-twist'], ['fdZipCore', 'fade-haunt-stemzip-core'], ['fdSwirl', 'fade-haunt-swirl'], ['fdSwirlBall', 'fade-seize-swirlball'],
    ['fdGlide', 'fade-seize-swirl-glide'], ['fdSpawn', 'fade-prowler-spawn-swirl'], ['fdSpawn1', 'fade-prowler-spawn-swirl01'],
    ['fdSpawn2', 'fade-prowler-spawn-swirl02']]) pool(key, geo(m), wispLook, wispData);
  for (const [key, m] of [['fdCoil', 'fade-haunt-ink-coil'], ['fdInkTwist1', 'fade-haunt-ink-twist1'], ['fdInkTwist2', 'fade-haunt-ink-twist2'],
    ['fdRoot', 'fade-haunt-ink-root']]) pool(key, geo(m), swirlLook, wispData);
  pool('fdHornL', geo('fade-haunt-eye-wisp-l'), hornLook, wispData);
  pool('fdHornR', geo('fade-haunt-eye-wisp-r'), hornLook, wispData);
  const eyeLook = fx.keep(fadeEyeMaterial());
  pool('fdEyeL', geo('fade-haunt-eye-l'), eyeLook, () => ({ tint: v3(), alpha: 1, flash: 0 }));
  pool('fdEyeR', geo('fade-haunt-eye-r'), eyeLook, () => ({ tint: v3(), alpha: 1, flash: 0 }));
  const stemLook = fx.keep(fadeStemMaterial(tex.fdLut, tex.fdFoeLut, tex.fdNoise, tex.fdTile));
  for (const i of [1, 2, 3]) pool('fdStem' + i, geo('fade-haunt-stem' + i), stemLook, () => ({ alpha: 1, clock: 0, foe: 0, hot: v3(), grow: 0 }));
  pool('fdShell', geo('fade-haunt-sphere'), fx.keep(fadeShellMaterial(tex.fdHenna)), () => ({ alpha: 1, tint: v3(), clock: 0 }));
  const decalData = () => ({ alpha: 1, clock: 0, dissolve: 0, hot: v3(), mid: v3(), dark: v3(), edge: v3(), tiles: 1, fill: 0.5, lines: 0.8 });
  pool('fdDecal', fx.square, fx.keep(fadeDecalMaterial(tex.fdHenna, tex.fdNoise)), decalData);
  pool('fdMist', fx.square, fx.keep(fadeDecalMaterial(tex.fdHennaG, tex.fdNoise)), decalData);
  // The ribbons: each mesh its own geometry, as each is bent its own way in a frame.
  const ribbonPool = (key, n, material, data) => fx.pool(key, () => { const m = new THREE.Mesh(fx.keep(ribbonGeometry(n)), material); Object.assign(m.userData, data()); return m; });
  ribbonPool('fdRibbon', 24, fx.keep(fadeRibbonMaterial(tex.fdTendril, tex.fdLut, tex.fdFoeLut)), () => ({ alpha: 1, clock: 0, length: 1, from: 0, reach: 1, foe: 0, hot: v3(), start: 0.3, glow: 0.7 }));
  ribbonPool('fdTerror', 48, fx.keep(fadeTerrorMaterial(tex.fdNoise, tex.fdThorne)), () => ({ alpha: 1, clock: 0, length: 1, tint: v3(), dark: v3(), head: 0.1 }));
  ribbonPool('fdTether', 16, fx.keep(fadeTetherMaterial(tex.fdTether, tex.fdNoise)), () => ({ alpha: 1, clock: 0, length: 1, reach: 1, tint: v3() }));
  const cageLook = fx.keep(fadeCageMaterial(tex.fdQDF, tex.fdQMRAE)), cageData = () => ({ rim: v3(), sheen: v3() });
  solid('fdQOrb', geo('fade-seize-orb'), cageLook, cageData);
  solid('fdQCore', geo('fade-seize-core'), cageLook, cageData);
  solid('fdQCage', geo('fade-seize-goocage'), cageLook, cageData);
  const handLook = fx.tintMaterial([0.012, 0.014, 0.022]);
  solid('fdHand', geo('fade-seize-hand'), handLook, () => ({ glow: v3() }));
  solid('fdForearm', geo('fade-seize-forearm'), handLook, () => ({ glow: v3() }));
  pool('fdWall', geo('fade-seize-zone-cylinder'), fx.keep(fadeWallMaterial(tex.fdWrap)), () => ({ alpha: 1, clock: 0 }));
  pool('fdPulse', geo('fade-seize-pulse-cylinder'), fx.keep(fadePulseMaterial()), () => ({ alpha: 1, tint: v3() }));
  const splashLook = fx.keep(fadeSplashMaterial(tex.fdSplash)), splashData = () => ({ alpha: 1, dissolve: 0, tint: v3() });
  for (const [key, m] of [['fdSplashH', 'fade-seize-inkplosion-hor'], ['fdSplashV', 'fade-seize-inkplosion-vert'], ['fdSplashA', 'fade-seize-inkplosion-ang']]) pool(key, geo(m), splashLook, splashData);
  // Nightfall's stain: its own pass over the map's surfaces, on the stage.
  stage.stainPass({ henna: tex.fdHennaG, zone: tex.fdZone, border: tex.fdBorder, lead: tex.fdLead, cells: tex.fdCells, flow: tex.fdFlow });
  pool('fdSeeker', geo('fade-nightfall-seeker-trails'), fx.keep(fadeSeekerMaterial(tex.fdStrand, tex.fdLow, tex.fdEat)), () => ({ alpha: 1, run: 0, scroll: 0, mask: 0, hot: v3() }));
  pool('fdGeyser', fx.square, fx.keep(fadeGeyserMaterial(tex.fdGeyser)), () => ({ cell: v4(), tint: v3(), dark: v3(), alpha: 1 }));
  // The Prowler's tail: a tube of its own per Prowler, posed every frame, with its twin for the pre-pass.
  const tailLook = fx.keep(fadeTailMaterial(tex.fdLut, tex.fdFoeLut, tex.fdSmoke));
  fx.pool('fdTail', () => {
    const tube = fx.keep(tubeGeometry(PROWLER_TAIL.rings, PROWLER_TAIL.sides)), m = new THREE.Mesh(tube, tailLook);
    m.userData.twin = new THREE.Mesh(tube, fx.preBlack);
    Object.assign(m.userData, { foe: 0, clock: 0, length: 6, rim: v3(), core: v3() });
    return m;
  });
  const cat = geo('fade-prowler-head'), catLook = fx.keep(fadeProwlerMaterial(tex.fdCatDF, tex.fdCatEyes, tex.fdDissolve));
  fx.pool('fdProwler', () => {
    // Each Prowler its own copy of the positions and normals, posed every frame.
    const body = fx.keep(new THREE.BufferGeometry());
    body.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cat.attributes.position.array), 3).setUsage(THREE.DynamicDrawUsage));
    body.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cat.attributes.normal.array), 3).setUsage(THREE.DynamicDrawUsage));
    body.setAttribute('uv', cat.attributes.uv); body.setIndex(cat.index);
    for (const group of cat.groups) body.addGroup(group.start, group.count, group.materialIndex);
    const m = new THREE.Mesh(body, catLook);
    m.userData.twin = new THREE.Mesh(body, fx.preBlack);
    Object.assign(m.userData, { fresnel: v3(), eye: v3(), dissolve: 0, pose: '' });
    return m;
  });

  return {
    /** Draws one shape at replay time `t` (ms), if it is up then. */
    draw(shape, t) {
      if (t < shape.from || t >= shape.until) return;
      now.t = t;
      if (shape.kind === 'haunt') drawHaunt3d(shape);
      else if (shape.kind === 'seize') drawSeize3d(shape);
      else if (shape.kind === 'prowler') drawProwler3d(shape);
      else if (shape.kind === 'nightfall') drawNightfall3d(shape);
    },
  };
}
