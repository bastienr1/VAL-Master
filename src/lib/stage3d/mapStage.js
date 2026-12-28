// The 3D map stage (docs/plays-editor-v2.md §2.36): the level drawn in three.js, under the Strategizer's
// canvas. A port of the 3D test page (C:\Claude-tools\map-3d\index.html, 2026-12-07) as a module: the
// same WebGPURenderer (WebGL2 when WebGPU is missing), the same map shader in TSL (the slicer, its caps
// and lids, the game's light, the sky light with its sun and sky shadow maps), the sea, GTAO, SSGI, the
// depth of field and the grade, all with the same numbers. What changed for the app:
// - the files come from the map pack on this device (mapPacks.ts), not from a folder on a server;
// - the panel's switches are `settings`, set by the Strategizer's 3D panel;
// - where the camera looks and how far it sees come from the canvas over it (`follow`): the canvas
//   keeps its own zoom and pan, and the stage frames the same part of the map, so a drawing lands on
//   the floor under it. The views (Map, Isometric, 3D, the board angles A to D) only set the angle;
// - the page's own replay (players at height, aims, ability looks) is not here: the Strategizer's
//   replay draws its players on the canvas, laid on this floor.
// Plain JavaScript like the page, with its types in mapStage.d.ts (three ships no types of its own).

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, uniform, uniformArray, attribute, texture, textureLoad, texture3D, vec2, vec3, vec4, ivec2, float, int,
  mix, clamp, smoothstep, max, min, pow, dot, cross, normalize, dFdx, dFdy, frontFacing, positionWorld, select, abs, sqrt, floor,
  fract, sin, round, luminance, screenUV, screenSize, pass, renderOutput, sRGBTransferEOTF, time,
  sign, reference, convertToTexture, perspectiveDepthToViewZ, mrt, output, positionView, cubeTexture, atan, step,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { surfaceField } from './zoneMesh.ts';
import { rayCaster } from './abilities/faceRay.js';

const DEG = Math.PI / 180;
const clampJ = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothJ = (lo, hi, x) => { const t = clampJ((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ease = t => t * t * (3 - 2 * t);
const dprNow = () => Math.min(2, window.devicePixelRatio || 1);

// ── Colour: the proof works in display values; here everything is linear before three's tone map ──
const toLinearJ = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexLinear = h => [0, 2, 4].map(i => toLinearJ(parseInt(h.slice(i, i + 2), 16) / 255));
function neutralJ(c) {   // Khronos PBR Neutral, as three's NeutralToneMapping
  const x = Math.min(...c), off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c = c.map(v => v - off);
  const peak = Math.max(...c);
  if (peak < 0.76) return c;
  const np = 1 - 0.0576 / (peak - 0.52);
  c = c.map(v => v * np / peak);
  const g = 1 - 1 / (0.15 * (peak - np) + 1);
  return c.map(v => v + (np - v) * g);
}
/** The linear colour that three's tone map turns into this display colour: for flat colours (paper, air). */
function untoneJ(display) {
  const target = display.map(toLinearJ);
  let guess = target.slice();
  for (let i = 0; i < 400; i++) { const out = neutralJ(guess); guess = guess.map((v, k) => v + (target[k] - out[k]) * 1.5); }
  return guess;
}
/** The same in the shader, for display colours that vary (the cut stone, the bake on lids, the water). */
const untone = Fn(([display]) => {
  const y = sRGBTransferEOTF(clamp(display, 0, 1)).toVar();
  const peakY = max(y.x, max(y.y, y.z));
  const peak = select(peakY.greaterThan(0.76), float(0.52).add(float(0.0576).div(max(peakY.oneMinus(), 0.001))), peakY);
  const c = y.mul(peak.div(max(peakY, 0.00001))).toVar();
  const lowest = min(c.x, min(c.y, c.z));
  const x = sqrt(max(lowest, 0).div(6.25));
  return c.add(select(lowest.lessThan(0.04), x.sub(x.mul(x).mul(6.25)), float(0.04)));
});

/** The fixed board angles: the map seen from one place, a parallel view. */
export const BOARDS = {
  a: { name: 'classic isometric', yaw: 45, pitch: 35.264 },
  b: { name: 'straight on, 60°', yaw: 0, pitch: 60 },
  c: { name: 'straight on, 45°', yaw: 0, pitch: 45 },
  d: { name: 'diamond, 50°', yaw: 45, pitch: 50 },
};
/** One step of a board turn (degrees): the board turns on the table in eighths. */
export const BOARD_STEP = 45;
/** A board turn held to whole steps, 0 to 315. */
export const boardSpin = deg => ((Math.round((Number(deg) || 0) / BOARD_STEP) * BOARD_STEP) % 360 + 360) % 360;
/** The highest the time-of-day sun stands (the proof's SUN_TOP). */
const SUN_TOP = 62 * DEG;

/** The hour whose sun is the game's own, for a level's sun direction (the proof's daylight()). */
export function gameHourOf(sun) {
  const s = new THREE.Vector3(...sun).normalize();
  return 6 + 14 * (1 - Math.asin(Math.min(Math.asin(s.z) / SUN_TOP, 1)) / Math.PI);
}

/** A WebGPU renderer, or WebGL2 where WebGPU is missing or turns the stage's limits down. */
async function makeRenderer(canvas, webgl) {
  if (!webgl && typeof navigator !== 'undefined' && navigator.gpu) {
    // The small texture sheet has 276 layers; WebGPU's default cap is 256, most desktop GPUs allow 2048.
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, requiredLimits: { maxTextureArrayLayers: 512 } });
    try {
      await renderer.init();
      if (renderer.backend.isWebGPUBackend === true) return renderer;
    } catch (error) {
      console.warn('[stage3d] WebGPU did not start, using WebGL2:', error);
    }
    renderer.dispose();
  }
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: true });
  await renderer.init();
  return renderer;
}

/**
 * Builds the stage on `canvas` from an opened pack's parts.
 * @param {HTMLCanvasElement} canvas
 * @param {import('./mapStage').StagePack} pack
 * @param {import('./mapStage').StageOptions} [options]
 * @returns {Promise<import('./mapStage').MapStage>}
 */
export async function createMapStage(canvas, pack, options = {}) {
  const status = options.onStatus ?? (() => {});
  let W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight);

  // ── Renderer, scene, camera ──────────────────────────────────────────────────
  const renderer = await makeRenderer(canvas, options.webgl);
  const webgpu = renderer.backend.isWebGPUBackend === true;
  renderer.setPixelRatio(dprNow());
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  const scene = new THREE.Scene();
  const depthScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(0.6, W / H, 1, 2000);
  camera.up.set(0, 0, 1);

  // ── The pack ─────────────────────────────────────────────────────────────────
  status('Building the map…');
  const S = pack.scene, T = S.transform, GRID = S.grid, OUTSIDE = S.outside;
  // A sea round the map only where the game has one (scene "sea"); packs from before the key keep theirs.
  const hasSea = S.sea !== false;
  const cutField = pack.arrays.cut, groundField = pack.arrays.ground;
  let lowestFloor = Infinity;
  const walked = [];
  for (let i = 0; i < cutField.length; i++) {
    if (cutField[i] >= OUTSIDE * 0.5) continue;
    const g = groundField[i];
    if (!Number.isFinite(g)) continue;
    if (g < lowestFloor) lowestFloor = g;
    if (i % 7 === 0) walked.push(g);
  }
  walked.sort((a, b) => a - b);
  /** Where the canvas is laid: the middle of the walked floors (Ascent 3.1 m; they run from -0.8 to 6.4). */
  const floorZ = walked.length ? walked[walked.length >> 1] : S.lowestCut;
  const UNDER = lowestFloor - 4;
  const worldWidth = 1 / (100 * T.xMultiplier);
  const centre = new THREE.Vector3((0.5 - T.xScalarToAdd) / (100 * T.xMultiplier), (0.5 - T.yScalarToAdd) / (100 * T.yMultiplier), S.lowestCut);

  // The mesh: one array per attribute, straight from the pack.
  const pos = pack.arrays.position;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aUV', new THREE.BufferAttribute(pack.arrays.uv, 2));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(pack.arrays.color1, 4, true));
  geometry.setAttribute('aColor2', new THREE.BufferAttribute(pack.arrays.color2, 4, true));
  geometry.setAttribute('aNormal', new THREE.BufferAttribute(pack.arrays.normal, 4, true));
  geometry.setAttribute('aLayers', new THREE.BufferAttribute(Float32Array.from(pack.arrays.layers), 2));
  geometry.setIndex(new THREE.BufferAttribute(pack.arrays.index, 1));

  // Textures.
  const picture = img => {
    const t = new THREE.Texture(img);
    t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
    return t;
  };
  // The game's own picture of the level, lit (lit.webp) and unlit (albedo.webp): their ratio is the
  // game's baked light, which the views without the board look show, as the proof does.
  const bakeTex = picture(pack.images.lit), plainTex = picture(pack.images.albedo);
  const layerSheet = (img, { tile, columns, count }) => {
    const sheet = document.createElement('canvas');
    sheet.width = img.width; sheet.height = img.height;
    const ctx = sheet.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const data = new Uint8Array(tile * tile * 4 * Math.max(count, 1));
    for (let i = 0; i < count; i++) data.set(ctx.getImageData((i % columns) * tile, Math.floor(i / columns) * tile, tile, tile).data, i * tile * tile * 4);
    const t = new THREE.DataArrayTexture(data, tile, tile, Math.max(count, 1));
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  const bigTex = layerSheet(pack.images.big, S.big), smallTex = layerSheet(pack.images.small, S.small);
  const cutTex = new THREE.DataTexture(cutField, GRID, GRID, THREE.RedFormat, THREE.FloatType);
  cutTex.minFilter = cutTex.magFilter = THREE.NearestFilter; cutTex.needsUpdate = true;
  const solidTex = new THREE.Data3DTexture(pack.arrays.solid, GRID, GRID, S.solid.layers);
  solidTex.format = THREE.RedFormat; solidTex.type = THREE.UnsignedByteType;
  solidTex.minFilter = solidTex.magFilter = THREE.LinearFilter; solidTex.wrapS = solidTex.wrapT = solidTex.wrapR = THREE.ClampToEdgeWrapping; solidTex.needsUpdate = true;

  // ── The panel's switches, with the page's defaults ──────────────────────────
  const gameSun = new THREE.Vector3(...S.sun).normalize();
  const sunDay = { az: Math.atan2(gameSun.y, gameSun.x), hour: gameHourOf(S.sun) };
  const settings = {
    board: true, skylight: true, sunTime: sunDay.hour, sunStrength: 1, slice: 0, town: false, water: true,
    ao: true, aoAmount: 1, gi: true, giAmount: 1, blur: 'dof', blurAmount: 1,
    ...options.settings,
  };

  // ── The day (proof.html's daylight(), unchanged) ────────────────────────────
  const skyLook = {
    sun: [1.0, 0.76, 0.52], sunGain: 4.5, sky: 5.5, exposure: 0.45, bounce: 0.5,
    zenith: hexLinear('6f9fd6'), horizon: hexLinear('d6dcec'), ground: hexLinear('ebe1e2'), paper: [0.91, 0.867, 0.867],
  };
  function daylight() {
    const h = settings.sunTime, strength = settings.sunStrength;
    const up = SUN_TOP * Math.sin(Math.PI * (h - 6) / 14), e = up / DEG;
    const az = sunDay.az + (h - sunDay.hour) * 15 * DEG;
    const dir = [Math.cos(up) * Math.cos(az), Math.cos(up) * Math.sin(az), Math.sin(up)];
    const gameUp = Math.asin(gameSun.z) / DEG;
    const colour = e < gameUp ? mixv([1.0, 0.40, 0.14], skyLook.sun, smoothJ(2, gameUp, e)) : mixv(skyLook.sun, [1.0, 0.86, 0.70], smoothJ(gameUp, 62, e));
    const gain = skyLook.sunGain * strength * smoothJ(0, 9, e);
    const skyGain = skyLook.sky * (0.35 + 0.65 * smoothJ(0, 32, e));
    const dusk = 1 - smoothJ(4, 26, e), warm = hexLinear('f2a37a');
    return {
      dir, e,
      sunColour: colour.map(v => v * gain / Math.PI),
      zenith: skyLook.zenith.map(v => v * skyGain * (1 - 0.25 * dusk)),
      horizon: mixv(skyLook.horizon, warm, 0.65 * dusk).map(v => v * skyGain),
      ground: mixv(skyLook.ground, warm, 0.35 * dusk).map(v => v * skyGain),
      water: mixv([0.78, 0.60, 0.50], [1, 1, 1], smoothJ(2, 30, e)).map(v => v * (0.82 + 0.18 * Math.min(strength, 1.2))),
    };
  }
  const SKY_DIRS = [[0, 0, 1]].concat([0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 + 0.3, e = 40 * DEG; return [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)]; }));
  const SKY_NORM = SKY_DIRS.reduce((s, d) => s + Math.max(d[2], 0), 0);

  // ── Uniforms ─────────────────────────────────────────────────────────────────
  const v3 = a => new THREE.Vector3(...a);
  const U = {
    transform: uniform(new THREE.Vector4(T.xMultiplier, T.yMultiplier, T.xScalarToAdd, T.yScalarToAdd)),
    under: uniform(UNDER), raise: uniform(0), roofsOnly: uniform(0), all: uniform(0), town: uniform(0), flip: uniform(0),
    sun: uniform(v3(S.sun)), sunColour: uniform(new THREE.Vector3()), zenith: uniform(new THREE.Vector3()), horizon: uniform(new THREE.Vector3()), ground: uniform(new THREE.Vector3()),
    exposure: uniform(2 ** skyLook.exposure), bounce: uniform(skyLook.bounce),
    forward: uniform(new THREE.Vector3(0, 0, -1)), eye: uniform(new THREE.Vector3(0, 0, 1000)), haze: uniform(new THREE.Vector3(1e9, 1, 0)),
    air: uniform(v3(untoneJ(skyLook.paper))), water: uniform(new THREE.Vector3(1, 1, 1)),
    // The view, as the proof's draw(): how far the picture is tilted off the flat map, how much of the
    // board look and of the sky light it has, how much the town around is pushed back.
    tilt: uniform(1), board: uniform(1), sky: uniform(1), townDim: uniform(0),
    // The game's own light has its own air (display values): dark blue round the flat map, the board's
    // blue-grey once tilted, and the colour the underside fades into.
    hazeG: uniform(new THREE.Vector3(1e9, 1, 0)), airG: uniform(new THREE.Vector3(0.043, 0.055, 0.078)), floorG: uniform(new THREE.Vector3(0.043, 0.055, 0.078)),
    sunVP: uniform(new THREE.Matrix4()), skyVP: SKY_DIRS.map(() => uniform(new THREE.Matrix4())),
  };
  const blendVectors = Array.from({ length: 128 }, (_, i) => new THREE.Vector4(...(S.blends?.[i] || [1, 2, 0, 1])));
  const blends = uniformArray(blendVectors, 'vec4');

  // ── Depth maps: the sun's (4096) and the sky's seven (1024), as the proof ───
  const depthOf = z => (webgpu ? z : z.mul(0.5).add(0.5));
  const targets = [];
  function depthTarget(size) {
    const rt = new THREE.RenderTarget(size, size);
    rt.depthTexture = new THREE.DepthTexture(size, size);
    rt.depthTexture.compareFunction = THREE.LessEqualCompare;
    rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
    targets.push(rt);
    return rt;
  }
  function alongCamera(dir) {
    const d = new THREE.Vector3(...dir).normalize(), half = worldWidth * 0.78;
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0, 700);
    cam.position.copy(centre).addScaledVector(d, 300);
    cam.up.set(...(Math.abs(d.z) > 0.95 ? [0, 1, 0] : [0, 0, 1]));
    cam.lookAt(centre);
    cam.coordinateSystem = renderer.coordinateSystem; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    return cam;
  }
  const vpOf = cam => new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const sunMap = { rt: depthTarget(4096), cam: null };
  const skyMaps = SKY_DIRS.map(dir => ({ rt: depthTarget(1024), cam: alongCamera(dir) }));
  SKY_DIRS.forEach((_, i) => U.skyVP[i].value.copy(vpOf(skyMaps[i].cam)));
  /** How much of a depth map's view sees this point: a few hardware-filtered taps round it. */
  function seenFrom(map, vp, p, taps, spread, bias) {
    const s = vp.mul(vec4(p, 1));
    const c = s.xyz.div(s.w);
    const uv = vec2(c.x.mul(0.5).add(0.5), c.y.mul(0.5).add(0.5).oneMinus());
    const z = depthOf(c.z).sub(bias);
    let seen = float(0);
    for (const [i, j] of taps) seen = seen.add(texture(map.rt.depthTexture, uv.add(vec2(i, j).mul(spread))).compare(z));
    const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1)).and(z.greaterThan(0)).and(z.lessThan(1));
    return select(inside, seen.div(taps.length), float(1));
  }
  const NINE = [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => [i, j]));
  const FOUR = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  // ── Ambient occlusion: three's GTAO on a depth pre-pass, denoised ───────────
  // The pre-pass draws exactly what the board shows (the sliced map, its caps and lids, the water) with
  // depth-only materials, without multisampling. GTAO rebuilds the normals from that depth: the stored
  // normals can't be trusted on a level modelled inside out. The result only darkens the sky and the bounce
  // light in the map shader; the sun keeps its own shadow map. The same depth drives the depth of field.
  const aoScene = new THREE.Scene();
  const prePass = pass(aoScene, camera);
  // Beside its depth the pre-pass keeps the face each pixel shows, in view space and turned towards the eye
  // (the normals SSGI and its denoiser read), and, while the GI is on, each surface's own colour (albedo).
  prePass.setMRT(mrt({ output, normal: Fn(() => {
    const n = normalize(cross(dFdx(positionView), dFdy(positionView)));
    return vec4(select(dot(n, positionView).greaterThan(0), n.negate(), n), 1);
  })() }));
  const preDepth = prePass.getTextureNode('depth');
  const preNormal = prePass.getTextureNode('normal');
  const preAlbedo = prePass.getTextureNode('output');
  const aoPass = ao(preDepth, null, camera);
  aoPass.radius.value = 3.5;        // metres
  aoPass.thickness.value = 6;       // metres
  aoPass.samples.value = 16;
  aoPass.scale.value = 1.5;         // an exponent: above 1 deepens the corners
  // How much of the AO reaches what the sun lights: the contact shadow its 4096 map is too coarse to cast.
  const aoOnSun = uniform(0.4);
  const aoTex = convertToTexture(denoise(aoPass.getTextureNode(), preDepth, null, camera));
  const aoAmount = uniform(1);
  const occlusion = () => clamp(mix(float(1), aoTex.sample(screenUV).r, aoAmount), 0, 1);

  // ── A Recon Bolt's wave on the map (the page's SONAR, docs/plays-editor-v2.md §2.39) ─────────────────
  // The game draws its wave (Hunter_GridCylinder_v2: 30 m round, 0.4 as tall as wide) only where the map hides
  // it, so in the game it shows where it cuts through the walls and floors. Here the map lights the same cut: a
  // line where the cylinder meets each surface, with the grid's rings on it, and behind it, for a few metres, the
  // surfaces the bolt can see (a replay aid: what its ping reveals is in its sight). The sight is the distance
  // from the bolt to the first surface each way, rendered once per bolt with the map whole (its walls are not
  // sliced in the game). The ability layer hands this frame's waves to `layerKit.sonar`.
  const SONAR_WAVES = 3, SONAR_SIGHTS = 2, SONAR_FAR = 100;
  const sonarAt = uniformArray(Array.from({ length: SONAR_WAVES }, () => new THREE.Vector4(0, 0, -1e4, 0)), 'vec4');      // centre, radius
  const sonarTint = uniformArray(Array.from({ length: SONAR_WAVES }, () => new THREE.Vector4(0, 0, 0, 0)), 'vec4');      // colour, strength
  const sonarUse = uniformArray(Array.from({ length: SONAR_WAVES }, () => new THREE.Vector4(0, 0, 0, 0)), 'vec4');       // which sight
  const sonarSights = Array.from({ length: SONAR_SIGHTS }, () => new THREE.CubeRenderTarget(768, {
    type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
  const untoneHeld = c => untone(min(c, vec3(0.92)));
  /** A grid line at each whole `x`, about a pixel and a half wide on screen, fading out where the lines crowd. */
  function gridLine(x) {
    const w = max(abs(dFdx(x)).add(abs(dFdy(x))), 1e-4);
    const g = abs(fract(x.sub(0.5)).sub(0.5)).div(w);
    return clamp(float(1).sub(g.div(1.3)), 0, 1).mul(float(1).sub(smoothstep(0.22, 0.55, w)));
  }
  /** The map's colour (display values) with this frame's waves on it. */
  function sonarOn(colour, p) {
    let out = colour;
    for (let i = 0; i < SONAR_WAVES; i++) {
      const at = sonarAt.element(i), tint = sonarTint.element(i), use = sonarUse.element(i);
      const r = at.w, d = p.sub(at.xyz), rho = d.xy.length(), dist = d.length();
      // The cylinder's height: 0.4 of its radius up and down.
      const tall = float(1).sub(smoothstep(r.mul(0.34), r.mul(0.4), abs(d.z)));
      // Seen from the bolt: nearer than the first surface that way (with a little give for the sight's texels).
      const near = select(use.x.lessThan(0.5), cubeTexture(sonarSights[0].texture, d).r, cubeTexture(sonarSights[1].texture, d).r).mul(SONAR_FAR);
      const nrm = normalize(cross(dFdx(p), dFdy(p)));
      const facing = max(abs(dot(nrm, d.div(max(dist, 0.001)))), 0.08);
      const give = dist.mul(0.0035).div(facing).add(0.08);
      const seen = float(1).sub(smoothstep(give, give.add(0.35), dist.sub(near)));
      // The line where the cylinder meets the surface, the grid's 12 rings bright on it, and the trail behind.
      const width = r.mul(0.012).add(0.22);
      const line = float(1).sub(smoothstep(0, width, abs(rho.sub(r))));
      const ring = smoothstep(0.7, 0.95, abs(fract(d.z.div(max(r.mul(0.8 / 12), 0.05))).sub(0.5)).mul(2));
      const trail = float(1).sub(smoothstep(0, 6, r.sub(rho))).mul(step(rho, r));
      // The grid (the cylinder's 12 bands up its 0.8 r height, 90 ribs round), on the surfaces the wave has just passed:
      // on a wall its rings and ribs, on a floor its ribs and circles that move out with the front. The rings spread as the
      // cylinder grows and the circles keep pace with it, so the grid scrolls over the map as it goes.
      const behind = r.sub(rho);
      const band = step(0, behind).mul(float(1).sub(smoothstep(0, min(r.mul(0.35).add(1.5), 7), behind)));
      const ribs = gridLine(atan(d.y, d.x).mul(90 / (2 * Math.PI)));
      const rings = gridLine(d.z.add(r.mul(0.4)).div(max(r.mul(0.8 / 12), 0.05)));
      const circles = gridLine(behind.div(1.25));
      const lines = max(ribs, mix(rings, circles, smoothstep(0.55, 0.85, abs(nrm.z))));
      const k = tint.w.mul(tall);
      const glow = untoneHeld(tint.xyz);
      // The line: the surface takes the wave's colour, and its light over it; the seen part of the trail is tinted.
      const lineK = clamp(line.mul(ring.mul(0.4).add(0.8)).mul(seen.mul(0.5).add(0.5)).mul(k), 0, 1);
      out = mix(out, glow, lineK.mul(0.75)).add(glow.mul(lineK).mul(0.6));
      out = mix(out, glow, trail.mul(seen).mul(k).mul(0.26));
      const gridK = clamp(lines.mul(band).mul(seen.mul(0.65).add(0.35)).mul(k), 0, 1);
      out = mix(out, glow, gridK.mul(0.55)).add(glow.mul(gridK).mul(0.35));
    }
    return out;
  }

  // ── The map's material: MAP_FS of the proof, sky-light path, in TSL ─────────
  const CUT = [0.455, 0.435, 0.405];
  const BIG = S.big.count;
  /**
   * The map's shader, in one of five kinds, each only as much as its view needs:
   * - 'depth': nothing but the cut, for the shadow maps and the pre-pass
   * - 'pre': the cut and the surface's own colour, for the pre-pass while the GI is on
   * - 'flat': straight down, where every surface shows the minimap picture (no textures, no light)
   * - 'game': the game's own light (no board look, or the board look without the sky light)
   * - 'sky': the sky light over it, with its sun and sky shadow maps
   * - 'ao': the same with the ambient occlusion
   */
  function mapColour(mode) {
    const depthOnly = mode === 'depth', withAO = mode === 'ao';
    return Fn(() => {
      const p = positionWorld;
      const uv = vec2(p.x.mul(100).mul(U.transform.x).add(U.transform.z), p.y.mul(100).mul(U.transform.y).add(U.transform.w));
      Discard(uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1)).or(p.z.lessThan(U.under)));
      // The cut is level: one height per cell of its grid.
      const cell = ivec2(clamp(floor(vec2(uv.x, uv.y.oneMinus()).mul(GRID)), 0, GRID - 1));
      const raw = textureLoad(cutTex, cell).r;
      const playable = raw.lessThan(OUTSIDE * 0.5);
      const height = select(playable, raw, raw.sub(OUTSIDE));
      const whole = select(playable, U.roofsOnly.greaterThan(0.5), U.town.greaterThan(0.5));
      const aNormal = attribute('aNormal', 'vec4');
      const roof = aNormal.w.greaterThan(0.5);
      const raise = select(playable, U.raise, float(0));
      const goneWhole = playable.and(roof).and(p.z.greaterThan(height)).and(U.all.lessThan(0.5));
      const goneCut = p.z.greaterThan(height.add(raise)).or(playable.and(roof).and(p.z.greaterThan(height)));
      Discard(select(whole, goneWhole, goneCut));
      // Each surface's own textures: one or two layers of the arrays.
      const vUV = attribute('aUV', 'vec2');
      const dx = dFdx(vUV), dy = dFdy(vUV);
      const layers = attribute('aLayers', 'vec2');
      const layerAt = L => {
        const big = texture(bigTex, vUV).depth(int(min(L, BIG - 1))).grad(dx, dy);
        const small = texture(smallTex, vUV).depth(int(max(L.sub(BIG), 0))).grad(dx, dy);
        return select(L.lessThan(BIG), big, small);
      };
      const first = layerAt(round(layers.x)).toVar(), second = layerAt(round(layers.y)).toVar();
      const c1 = attribute('aColor', 'vec4'), c2 = attribute('aColor2', 'vec4');
      const kind = floor(c2.a.mul(255).add(0.5));
      const cutout = kind.greaterThan(254.5);
      Discard(cutout.and(first.a.lessThan(0.33)));
      if (depthOnly) return vec4(1);
      if (mode === 'flat') return vec4(untone(texture(bakeTex, uv).rgb), 1);
      // Two layers: the paint says where the second shows, the height map brings it up brick by brick.
      const blend = blends.element(int(clamp(kind, 0, 127)));
      const relief0 = select(blend.y.lessThan(0.5), first.a.mul(2).sub(1), select(blend.y.lessThan(1.5), second.a.mul(2).sub(1), float(0.5)));
      const relief = select(blend.z.greaterThan(0.5), relief0.oneMinus(), relief0);
      const blended = clamp(c1.a.mul(blend.w).mul(blend.x.add(1)).sub(relief.oneMinus()).div(max(blend.x, 0.0001)), 0, 1);
      const amount = select(kind.lessThan(127.5), blended, c1.a);
      const own = mix(first.rgb.mul(c1.rgb), second.rgb.mul(c2.rgb), amount);
      // Facing. The level is modelled inside out: the side the mesh was not made to be seen from is its
      // front face, the proof's `back`.
      const face = normalize(cross(dFdx(p), dFdy(p)));
      const m = select(dot(face, p.sub(U.eye)).greaterThan(0), face.negate(), face).toVar();   // towards the eye
      const back = select(U.flip.greaterThan(0.5), frontFacing.not(), frontFacing);
      const n0 = normalize(aNormal.xyz);
      const n = select(back, n0.negate(), n0);
      const up = smoothstep(0.45, 0.8, n.z);
      const key = max(dot(n, U.sun), 0);
      const away = p.sub(U.eye).length();
      const lip = select(whole, float(0), up.oneMinus().mul(smoothstep(0, 0.28, height.add(raise).sub(p.z)).oneMinus()));
      const lipShade = float(1).sub(lip.mul(0.40).mul(U.board).mul(select(playable, float(1), float(0.6))));
      const opened = playable.and(whole.not()).and(p.z.lessThan(height.add(U.raise).add(0.05)));
      const showsCut = back.and(opened).and(cutout.not().or(first.a.greaterThan(0.99)));
      // For the GI: the surface's own colour, less where the sky light below will fade it into the air or
      // the paper, and none on the cut stone.
      if (mode === 'pre') {
        const keep = clamp(away.sub(U.haze.x).div(U.haze.y), 0, 1).mul(U.haze.z).oneMinus()
          .mul(smoothstep(0, 2.5, p.z.sub(U.under))).mul(lipShade);
        return vec4(select(showsCut, vec3(0), sRGBTransferEOTF(clamp(own, 0, 1)).mul(keep)), 1);
      }
      // ── The game's own light (the proof's path without the sky light), in display values ──
      const base = texture(bakeTex, uv).rgb;
      const lightAt = blur => clamp(texture(bakeTex, uv).level(blur).rgb.div(max(texture(plainTex, uv).level(blur).rgb, vec3(0.06))), 0, 2.6);
      const side = key.mul(0.45).add(0.78).mul(mix(vec3(1), mix(vec3(0.90, 0.95, 1.10), vec3(1.10, 1.02, 0.88), key), U.board));
      const foot = clamp(height.sub(p.z).div(3), 0, 1).mul(up.oneMinus());
      const game = own.mul(mix(lightAt(5.5).mul(side).mul(mix(float(1), float(0.85), foot)), lightAt(1.5), up)).mul(lipShade).toVar();
      // The town around is the setting, not the board: it loses light and some of its colour.
      const dimmed = mix(game, vec3(dot(game, vec3(0.299, 0.587, 0.114))), U.townDim.mul(0.32)).mul(U.townDim.mul(0.36).oneMinus());
      game.assign(select(playable, game, dimmed));
      game.assign(select(showsCut, mix(vec3(0.17, 0.19, 0.235), vec3(...CUT).mul(0.70), U.board).mul(key.mul(0.4).add(0.62)), game));
      game.assign(mix(game, U.airG, clamp(away.sub(U.hazeG.x).div(U.hazeG.y), 0, 1).mul(U.hazeG.z)));
      game.assign(mix(U.floorG, game, smoothstep(0, 2.5, p.z.sub(U.under))));
      if (mode === 'game') return vec4(sonarOn(mix(untone(base), untone(game), U.tilt), p), 1);
      // Sky light: a warm sun with its own shadow map, a blue sky seen from seven directions, bounce.
      const albedo = sRGBTransferEOTF(clamp(own, 0, 1));
      const sunVis = seenFrom(sunMap, U.sunVP, p.add(m.mul(0.06)).add(U.sun.mul(0.04)), NINE, 1.5 / 4096, 0.0004);
      let sky = vec3(0);
      SKY_DIRS.forEach((d, i) => {
        const dir = vec3(...d);
        const w = max(dot(m, dir), 0);
        const seen = seenFrom(skyMaps[i], U.skyVP[i], p.add(m.mul(0.15)).add(dir.mul(0.1)), FOUR, 1.5 / 1024, 0.0015);
        sky = sky.add(mix(U.horizon, U.zenith, float(smoothJ(0, 1, d[2]))).mul(w).mul(seen));
      });
      // Ambient occlusion takes from the sky and the bounce in full, and a part of the sun (aoOnSun).
      const occl = withAO ? occlusion().toVar() : float(1);
      const ambient = sky.div(SKY_NORM).add(U.ground.mul(U.bounce).mul(float(0.55).sub(m.z.mul(0.45))));
      const sunOccl = withAO ? mix(float(1), occl, aoOnSun) : float(1);
      const light = U.sunColour.mul(max(dot(m, U.sun), 0)).mul(sunVis).mul(sunOccl).add(ambient.mul(occl));
      const colour = albedo.mul(light).mul(U.exposure).toVar();
      // The wall's own thickness: a shadow line just under the cut.
      colour.mulAssign(lipShade);
      // The back of a wall where the slice opens it: the cut stone.
      const stone = untone(vec3(...CUT).mul(0.70).mul(key.mul(0.4).add(0.62)));
      colour.assign(select(showsCut, stone, colour));
      // The far side of the board sinks a little into the air; the underside fades into the paper.
      colour.assign(mix(colour, U.air, clamp(away.sub(U.haze.x).div(U.haze.y), 0, 1).mul(U.haze.z)));
      colour.assign(mix(U.air, colour, smoothstep(0, 2.5, p.z.sub(U.under))));
      // As the proof: the sky light over the game's light, and straight down the page is the minimap itself.
      const lit = mix(untone(game), colour, U.sky);
      return vec4(sonarOn(mix(untone(base), lit, U.tilt), p), 1);
    })();
  }
  // One material per kind, built the first time it is needed and kept: the frame swaps them as the view
  // changes, so a view never pays for what it doesn't show.
  const mapMaterials = {};
  function mapMaterialFor(mode) {
    if (!mapMaterials[mode]) {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      m.colorNode = mapColour(mode);
      mapMaterials[mode] = m;
    }
    return mapMaterials[mode];
  }
  const depthMaterial = mapMaterialFor('depth');
  const mapMesh = new THREE.Mesh(geometry, mapMaterialFor(settings.ao ? 'ao' : 'sky')); mapMesh.frustumCulled = false;
  const depthMesh = new THREE.Mesh(geometry, depthMaterial); depthMesh.frustumCulled = false;
  scene.add(mapMesh); depthScene.add(depthMesh);
  // The Recon Bolt's sight: the map whole (nothing sliced), each surface's distance from the bolt, once per bolt.
  const sightAt = uniform(new THREE.Vector3());
  const sightMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  sightMaterial.colorNode = Fn(() => vec4(positionWorld.sub(sightAt).length().div(SONAR_FAR), 0, 0, 1))();
  const sightScene = new THREE.Scene();
  sightScene.background = new THREE.Color(1, 1, 1);   // nothing that way: as far as it goes
  const sightMesh = new THREE.Mesh(geometry, sightMaterial); sightMesh.frustumCulled = false; sightScene.add(sightMesh);
  const sightCams = sonarSights.map(rt => new THREE.CubeCamera(0.05, SONAR_FAR, rt));
  const sightFor = Array(SONAR_SIGHTS).fill(null);
  /** This frame's waves (the ability layer adds them): onto the map's uniforms, each with the sight of its bolt. */
  const sonarWaves = [];
  function sonarApply() {
    const slots = new Map();
    for (let i = 0; i < SONAR_WAVES; i++) {
      const w = sonarWaves[i];
      let slot = w ? slots.get(w.key) : undefined;
      if (w && slot === undefined && slots.size < SONAR_SIGHTS) {
        // Keep a bolt in the slot it already has; else the first free one.
        slot = sightFor.indexOf(w.key);
        if (slot < 0 || [...slots.values()].includes(slot)) slot = [...Array(SONAR_SIGHTS).keys()].find(k => ![...slots.values()].includes(k) && !sonarWaves.some(o => o.key === sightFor[k]));
        if (slot === undefined) slot = [...Array(SONAR_SIGHTS).keys()].find(k => ![...slots.values()].includes(k));
        slots.set(w.key, slot);
        if (sightFor[slot] !== w.key) {
          sightFor[slot] = w.key;
          sightAt.value.set(...w.eye);
          sightCams[slot].position.set(...w.eye);
          sightCams[slot].update(renderer, sightScene);
        }
      }
      if (!w || slot === undefined) { sonarTint.array[i].w = 0; sonarAt.array[i].set(0, 0, -1e4, 0); continue; }
      sonarAt.array[i].set(...w.at, w.r);
      sonarTint.array[i].set(...w.tint, w.strength);
      sonarUse.array[i].x = slot;
    }
    sonarWaves.length = 0;
  }

  // ── Fade's Nightfall stain (BH_Wave_TriPlanar_Decals, BH_X_HennaDecal_AlphaControl) ──────────
  // The game projects it as a decal on every surface in a box 48 m along the lane (7 m behind the actor to 41 m ahead),
  // 20 m wide and ±22 m high, so floors and walls take it alike. Here it is a pass of its own over the map's own surfaces
  // (the same mesh, the same cut), made when the ability layer first asks for it (`layerKit.stainPass`): the stain's
  // outline (BH_ShadowZone_Mask) as far as the zones have burst, the henna (BH_ShadowHenna_Grayscale) laid on each
  // surface from the side it faces and flowing on along the lane, the glowing front (BH_LeadingEdge) running out with
  // the zones, the rim (BH_ShadowZone_BorderMask), and the cells it dissolves by (Smoke_Dissolve_2). Two at once (one
  // per team); drawn only while one is on. As the 3D page's (C:\Claude-tools\map-3d\index.html, passed 2026-12-11).
  const STAINS = 2;
  const stainVec = (x, y, z, w) => uniformArray(Array.from({ length: STAINS }, () => new THREE.Vector4(x, y, z, w)), 'vec4');
  const stainAt = stainVec(0, 0, -1e4, -99);   // the actor, the front (m ahead)
  const stainDir = stainVec(1, 0, 0, 0);       // forward, alpha, dissolve
  const stainEdge = stainVec(0, 0, 0, 0);      // the front's colour, lit
  const stainLine = stainVec(0, 0, 0, 0);      // the henna's colour, flow (m)
  const stainDeep = stainVec(0, 0, 0, 0);      // the ink's colour
  /** This frame's stains (the ability layer adds them), onto the pass's uniforms; the pass shown only while there are any. */
  const stains = [], stainMeshes = [], stainMaterials = [];
  function stainApply() {
    for (let i = 0; i < STAINS; i++) {
      const s = stains[i];
      if (!s) { stainAt.array[i].set(0, 0, -1e4, -99); stainDir.array[i].z = 0; continue; }
      stainAt.array[i].set(...s.at, s.front);
      stainDir.array[i].set(s.fx[0], s.fx[1], s.alpha, s.dissolve);
      stainEdge.array[i].set(...s.edge, s.lit);
      stainLine.array[i].set(...s.line, s.flow);
      stainDeep.array[i].set(...s.deep, 0);
    }
    for (const m of stainMeshes) {
      m.visible = stains.length > 0 && (!m.userData.of || m.userData.of.visible);
      if (m.userData.of) m.position.copy(m.userData.of.position);
    }
    stains.length = 0;
  }
  /** What the map's own pass leaves out (outside the map, under it, above the cut, the cut-out leaves): the stain leaves it too. */
  function mapCutOnly(p) {
    const uv = vec2(p.x.mul(100).mul(U.transform.x).add(U.transform.z), p.y.mul(100).mul(U.transform.y).add(U.transform.w));
    Discard(uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1)).or(p.z.lessThan(U.under)));
    const raw = textureLoad(cutTex, ivec2(clamp(floor(vec2(uv.x, uv.y.oneMinus()).mul(GRID)), 0, GRID - 1))).r;
    const playable = raw.lessThan(OUTSIDE * 0.5);
    const height = select(playable, raw, raw.sub(OUTSIDE));
    const whole = select(playable, U.roofsOnly.greaterThan(0.5), U.town.greaterThan(0.5));
    const roof = attribute('aNormal', 'vec4').w.greaterThan(0.5);
    const raise = select(playable, U.raise, float(0));
    const goneWhole = playable.and(roof).and(p.z.greaterThan(height)).and(U.all.lessThan(0.5));
    const goneCut = p.z.greaterThan(height.add(raise)).or(playable.and(roof).and(p.z.greaterThan(height)));
    Discard(select(whole, goneWhole, goneCut));
    const vUV = attribute('aUV', 'vec2'), dx = dFdx(vUV), dy = dFdy(vUV), L = round(attribute('aLayers', 'vec2').x);
    const first = select(L.lessThan(BIG), texture(bigTex, vUV).depth(int(min(L, BIG - 1))).grad(dx, dy), texture(smallTex, vUV).depth(int(max(L.sub(BIG), 0))).grad(dx, dy));
    Discard(floor(attribute('aColor2', 'vec4').a.mul(255).add(0.5)).greaterThan(254.5).and(first.a.lessThan(0.33)));
  }
  /** What a cut wall's top at `band` leaves out (as flatColour): the stain is laid on the caps too, as the game's on the walls' tops. */
  const capCutOnly = band => p => {
    const uv = vec2(p.x.mul(100).mul(U.transform.x).add(U.transform.z), p.y.mul(100).mul(U.transform.y).add(U.transform.w));
    Discard(uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1)));
    const raw = textureLoad(cutTex, ivec2(clamp(floor(vec2(uv.x, uv.y.oneMinus()).mul(GRID)), 0, GRID - 1))).r;
    const playable = raw.lessThan(OUTSIDE * 0.5);
    Discard(abs(select(playable, raw, raw.sub(OUTSIDE)).sub(band)).greaterThan(0.01).or(playable.not()));
    Discard(texture3D(solidTex, vec3(uv.x, uv.y.oneMinus(), capStop.add(0.5).div(S.solid.layers))).r.lessThan(0.42));
  };
  /**
   * The stain pass's material: the map's surfaces, the stain on them (premultiplied: its ink over the map, its front's
   * light added). `pre`: its twin in the pre-pass, the ink alone over the surfaces' own colour there, so the bounce light
   * the GI lays on that colour stays off the stain (else it lights the ink back up, a lilac veil).
   */
  function stainMaterial(maps, clip, pre) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true });
    m.depthFunc = THREE.LessEqualDepth; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
    m.colorNode = Fn(() => {
      const p = positionWorld;
      clip(p);
      const inside = i => {
        const at = stainAt.element(i), dir = stainDir.element(i), d = p.sub(at.xyz);
        const along = d.x.mul(dir.x).add(d.y.mul(dir.y)), across = d.y.mul(dir.x).sub(d.x.mul(dir.y));
        return along.greaterThan(-7).and(along.lessThan(41)).and(abs(across).lessThan(10)).and(abs(d.z).lessThan(22)).and(dir.z.greaterThan(0.001));
      };
      const second = inside(1), pick = v => select(second, v.element(1), v.element(0));
      const at = pick(stainAt), dir = pick(stainDir), edge = pick(stainEdge), line = pick(stainLine), deep = pick(stainDeep);
      const d = p.sub(at.xyz);
      const along = d.x.mul(dir.x).add(d.y.mul(dir.y)), across = d.y.mul(dir.x).sub(d.x.mul(dir.y));
      const box = step(-7, along).mul(step(along, 41)).mul(step(abs(across), 10)).mul(float(1).sub(smoothstep(19, 22, abs(d.z)))).mul(dir.z);
      // Its outline (the rounded end ahead), as far as the zones have burst: the front ragged by the cells.
      const st = vec2(clamp(across.div(20).add(0.5), 0.002, 0.998), clamp(float(41).sub(along).div(48), 0.002, 0.998));
      const zone = texture(maps.zone, st).r, rim = texture(maps.border, st).r;
      const cells = texture(maps.cells, vec2(along, across).div(7)).r;
      const ahead = along.sub(at.w).add(cells.sub(0.5).mul(1.4));
      const reached = float(1).sub(smoothstep(-0.25, 0.05, ahead));
      // It dissolves cell by cell over its last two thirds: the cells ranked (Smoke_Dissolve_2 is mostly dark: a fifth of
      // its texels are below 0.1, half below 0.21) so each share of the dissolve takes that share of the stain, cut clean
      // (a soft cut leaves a thin veil that the tone curve turns lilac), with a thin edge of the henna's colour along each hole.
      const rank = pow(clamp(cells.div(0.45), 0, 1), 0.8).add(0.03);
      const keep = smoothstep(dir.w, dir.w.add(0.03), rank);
      const burn = keep.sub(smoothstep(dir.w.add(0.03), dir.w.add(0.07), rank)).mul(step(0.02, dir.w));
      // The henna on each surface from the side it faces (world-aligned, a tile 4.5 m), flowing on along the lane, warped slowly.
      const nrm = abs(normalize(cross(dFdx(p), dFdy(p))));
      const w = nrm.mul(nrm).mul(nrm).mul(nrm), ws = w.div(w.x.add(w.y).add(w.z).add(1e-4));
      const warp = texture(maps.flow, p.xy.div(11)).rg.sub(0.5).mul(0.3);
      const q = p.sub(vec3(vec2(dir.x, dir.y).mul(line.w), 0)).div(4.5);
      const henna = texture(maps.henna, vec2(q.y, q.z.negate()).add(warp)).r.mul(ws.x)
        .add(texture(maps.henna, vec2(q.x, q.z.negate()).add(warp)).r.mul(ws.y))
        .add(texture(maps.henna, q.xy.add(warp)).r.mul(ws.z));
      const a = zone.mul(reached).mul(keep).mul(box);
      // Its layers over the map, as the game's mixes: the ink, the henna in it, the rim, the dissolving edge; the front's light added.
      const layers = [[untoneHeld(deep.xyz), a.mul(0.94)], [untoneHeld(line.xyz), smoothstep(0.3, 0.75, henna).mul(a).mul(0.85)],
        [untoneHeld(edge.xyz), smoothstep(0.35, 1, rim).mul(a).mul(0.4)], [untoneHeld(line.xyz), burn.mul(zone).mul(reached).mul(box).mul(0.8)]];
      let colour = vec3(0), alpha = float(0);
      for (const [c, k] of layers) { colour = c.mul(k).add(colour.mul(k.oneMinus())); alpha = k.add(alpha.mul(k.oneMinus())); }
      const lead = texture(maps.lead, vec2(0.5, clamp(ahead.div(10).add(0.5), 0.002, 0.998))).r.mul(edge.w).mul(zone).mul(box);
      const glow = untoneHeld(edge.xyz).mul(lead).mul(0.85);
      Discard(alpha.add(lead).lessThan(0.002));
      if (pre) return vec4(0, 0, 0, alpha);
      return vec4(colour.add(glow), alpha);
    })();
    stainMaterials.push(m);
    return m;
  }
  /**
   * The stain pass, once its textures are in (`maps`: henna, zone, border, lead, cells, flow): the map's own mesh again,
   * and a sheet over each cap (following it up and down); each with its twin in the pre-pass. Made once.
   */
  function makeStain(maps) {
    if (stainMeshes.length) return;
    const put = (geo, clip, of) => {
      for (const pre of [false, true]) {
        const m = new THREE.Mesh(geo, stainMaterial(maps, clip, pre));
        m.frustumCulled = false; m.visible = false; m.renderOrder = -1; m.userData.of = of;
        (pre ? aoScene : scene).add(m); stainMeshes.push(m);
      }
    };
    put(geometry, mapCutOnly, null);
    for (const cap of caps) put(sheet, capCutOnly(cap.userData.band), cap);
  }

  // ── Marks on the map's surfaces (KAY/O's rings and waves) ────────────────────
  // Rings an ability draws over the map's own surfaces, floors, boxes and walls alike, where a ball (sphere 1: the distance from `at`) or an
  // upright cylinder (sphere 0: the distance across) of radius r meets them: a firm line `width` m wide at its edge, a trail behind it for
  // `trail` m, a faint fill, and a pattern (`web`: rows of triangles round it, tex_gradient_nonUniformBlur_03) in its outer part; only within
  // `high` m above and below `at`. A pass of its own, as the stain's (made when an ability first asks for it, `layerKit.marksPass`);
  // drawn only while there are any. From the 3D test page, as it is.
  const MARKS = 8;
  const markVec = (...v) => uniformArray(Array.from({ length: MARKS }, () => new THREE.Vector4(...v)), 'vec4');
  const markAt = markVec(0, 0, -1e4, 0), markTint = markVec(0, 0, 0, 0), markLook = markVec(1, 1, 0, 1), markMore = markVec(0, 0, 0, 0);
  const marks = [], markMeshes = [], markMaterials = [];
  /** Frames the pass is still drawn empty once made: its shaders are built then, not at the first ring. */
  let markWarm = 0;
  /** One for this frame. `tint` in display colours. */
  function markOn({ at, r, tint, alpha, width = 0.2, trail = 0, fill = 0, web = 0, sphere = 0, high = 1e3 }) {
    if (alpha > 0.003 && r > 0.02 && marks.length < MARKS) marks.push({ at, r, tint, alpha: Math.min(alpha, 1), width, trail, fill, web, sphere, high });
  }
  function marksApply() {
    for (let i = 0; i < MARKS; i++) {
      const s = marks[i];
      if (!s) { markAt.array[i].set(0, 0, -1e4, 0); markTint.array[i].w = 0; continue; }
      markAt.array[i].set(...s.at, s.r); markTint.array[i].set(...s.tint, s.alpha);
      markLook.array[i].set(s.width, Math.max(s.trail, 0.001), s.fill, s.sphere); markMore.array[i].set(s.web, s.high, s.trail > 0 ? 1 : 0, 0);
    }
    for (const m of markMeshes) {
      m.visible = (marks.length > 0 || markWarm > 0) && (!m.userData.of || m.userData.of.visible);
      if (m.userData.of) m.position.copy(m.userData.of.position);
    }
    if (markWarm > 0) markWarm--;
    marks.length = 0;
  }
  const fwidthOf = v => abs(dFdx(v)).add(abs(dFdy(v)));
  /** Round a centre, 0 to 1, without the seam where it starts again. */
  const markAround = (y, x) => {
    const a = atan(y, x).div(2 * Math.PI), b = fract(a);
    return select(fwidthOf(a).lessThan(fwidthOf(b).add(0.0001)), a, b);
  };
  function markMaterial(pattern, clip) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    m.depthFunc = THREE.LessEqualDepth; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
    m.colorNode = Fn(() => {
      const p = positionWorld;
      clip(p);
      let colour = vec3(0), alpha = float(0);
      for (let i = 0; i < MARKS; i++) {
        const at = markAt.element(i), tint = markTint.element(i), look = markLook.element(i), more = markMore.element(i);
        const d = p.sub(at.xyz), flat = d.xy.length(), s = mix(flat, d.length(), look.w), behind = at.w.sub(s), inside = step(0, behind);
        // Never thinner than a pixel and a half, so it holds from far.
        const soft = max(fwidthOf(s), 0.001), w = max(look.x, soft.mul(1.5));
        const line = smoothstep(soft.negate(), 0, behind).mul(smoothstep(w, w.add(soft), behind).oneMinus());
        const wake = clamp(behind.div(look.y), 0, 1).oneMinus(), trail = wake.mul(wake).mul(inside).mul(more.z).mul(0.45);
        const around = markAround(d.y, d.x);
        const web = texture(pattern, vec2(around.mul(round(at.w.mul(1.1)).add(1)), behind.div(2.4))).r.mul(inside).mul(smoothstep(0.35, 1, s.div(max(at.w, 0.01)))).mul(more.x);
        const k = max(max(line, trail), max(look.z.mul(inside), web)).mul(tint.w).mul(smoothstep(more.y.mul(0.85), more.y, abs(d.z)).oneMinus());
        colour = tint.xyz.mul(k).add(colour.mul(k.oneMinus())); alpha = k.add(alpha.mul(k.oneMinus()));
      }
      Discard(alpha.lessThan(0.004));
      return vec4(untoneHeld(colour.div(max(alpha, 0.001))), alpha);
    })();
    markMaterials.push(m);
    return m;
  }
  function makeMarks(pattern) {
    if (markMeshes.length) return;
    markWarm = 2;
    const put = (geo, clip, of) => {
      const m = new THREE.Mesh(geo, markMaterial(pattern, clip));
      m.frustumCulled = false; m.visible = false; m.renderOrder = -1; m.userData.of = of;
      scene.add(m); markMeshes.push(m);
    };
    put(geometry, mapCutOnly, null);
    for (const cap of caps) put(sheet, capCutOnly(cap.userData.band), cap);
  }

  // ── Caps and lids (FLAT_FS): a level sheet per height the cut can have ──────
  const capStop = uniform(0);
  const flatMaterials = [];
  function flatMaterial(band, lids, depthOnly = false, withAO = false) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.colorNode = flatColour(band, lids, depthOnly, withAO);
    flatMaterials.push(m);
    return m;
  }
  function flatColour(band, lids, depthOnly, withAO) {
    return Fn(() => {
      const p = positionWorld;
      const uv = vec2(p.x.mul(100).mul(U.transform.x).add(U.transform.z), p.y.mul(100).mul(U.transform.y).add(U.transform.w));
      Discard(uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1)));
      const raw = textureLoad(cutTex, ivec2(clamp(floor(vec2(uv.x, uv.y.oneMinus()).mul(GRID)), 0, GRID - 1))).r;
      const playable = raw.lessThan(OUTSIDE * 0.5);
      const height = select(playable, raw, raw.sub(OUTSIDE));
      Discard(abs(height.sub(band)).greaterThan(0.01).or(lids ? playable : playable.not()));
      const layer = lids ? float(S.solid.lids) : capStop;
      const solid = texture3D(solidTex, vec3(uv.x, uv.y.oneMinus(), layer.add(0.5).div(S.solid.layers))).r;
      Discard(solid.lessThan(0.42));
      if (depthOnly) return vec4(0, 0, 0, 1);   // the pre-pass: no GI on the caps and lids
      const base = texture(bakeTex, uv).rgb;
      let colour, game;
      if (lids) {
        colour = untone(base);
        // The roofs of the town around, pushed back with the rest of it (the game's light only).
        game = mix(base, vec3(dot(base, vec3(0.299, 0.587, 0.114))), U.townDim.mul(0.32)).mul(U.townDim.mul(0.36).oneMinus());
      } else {
        // A cut wall's top: one stone, lighter where the room it stands in is lit, a darker rim on its outline.
        const inside = smoothstep(0.42, 0.88, solid);
        const room = clamp(luminance(texture(bakeTex, uv).level(5).rgb).mul(2.6), 0.45, 1.5);
        const stone = vec3(...CUT).mul(mix(0.38, 1.0, inside)).mul(room.mul(0.42).add(0.70));
        colour = untone(stone);
        // The cap is lit by the sky like any top: occlusion darkens it along the walls that stand over it.
        if (withAO) colour = colour.mul(mix(float(1), occlusion(), 0.8));
        game = mix(vec3(0.17, 0.19, 0.235).mul(1.12), stone, U.board);
      }
      const away = p.sub(U.eye).length();
      colour = mix(colour, U.air, clamp(away.sub(U.haze.x).div(U.haze.y), 0, 1).mul(U.haze.z));
      game = untone(mix(game, U.airG, clamp(away.sub(U.hazeG.x).div(U.hazeG.y), 0, 1).mul(U.hazeG.z)));
      return vec4(sonarOn(mix(untone(base), mix(game, colour, U.sky), U.tilt), p), 1);
    })();
  }
  const sheet = new THREE.PlaneGeometry(worldWidth, worldWidth);
  const lids = [], caps = [];
  for (const band of S.bands) {
    const lid = new THREE.Mesh(sheet, flatMaterial(band, true)); lid.position.set(centre.x, centre.y, band - 0.03); lid.frustumCulled = false;
    const cap = new THREE.Mesh(sheet, flatMaterial(band, false, false, settings.ao)); cap.position.set(centre.x, centre.y, band - 0.03); cap.frustumCulled = false; cap.userData.band = band;
    cap.userData.materials = { [settings.ao]: cap.material };
    lids.push(lid); caps.push(cap); scene.add(lid, cap);
  }
  // The pre-pass for the AO and the depth of field: the same pieces with depth-only materials.
  const aoMap = new THREE.Mesh(geometry, depthMaterial); aoMap.frustumCulled = false;
  const preMaterial = mapMaterialFor('pre');
  aoScene.add(aoMap);
  const aoSheets = [...lids, ...caps].map(piece => {
    const twin = new THREE.Mesh(sheet, flatMaterial(piece.userData.band ?? piece.position.z + 0.03, lids.includes(piece), true));
    twin.frustumCulled = false; twin.userData.of = piece; aoScene.add(twin);
    return twin;
  });
  const view = { tilt: 1, board: 1, sky: 1, eyeDistance: 1 };
  /**
   * Which shading the view needs (the frame asks every time):
   * - straight down the page is the minimap: 'flat'
   * - no sky light (or no board look): the game's light, 'game'
   * - the sky light, with the AO when it is switched on and above 0: 'ao', else 'sky'
   * Only 'ao' reads the AO, so in every other view its pre-pass and passes are not drawn at all.
   */
  function shadingFor() {
    if (view.tilt < 0.0005) return 'flat';
    if (view.sky <= 0.002) return 'game';
    return settings.ao && settings.aoAmount > 0 ? 'ao' : 'sky';
  }
  let shading = '';
  function useShading(mode) {
    if (mode === shading) return;
    shading = mode;
    mapMesh.material = mapMaterialFor(mode);
    const withAO = mode === 'ao';
    for (const c of caps) c.material = c.userData.materials[withAO] ??= flatMaterial(c.userData.band, false, false, withAO);
  }

  // ── The sea (WATER_FS) ───────────────────────────────────────────────────────
  status('Finding the shore…');
  const SHORE_CELLS = 768, SHORE_SPAN = 1.4, SHORE_FAR = 80, WATER_Z = UNDER + 2.5;
  const SHORE_REACH = 2, SHORE_OPEN = 20;
  /** For each cell of the shore grid, how far (in cells) the nearest cell whose mask is `target` is. */
  function chamfer(mask, target) {
    const n = SHORE_CELLS, d = new Float32Array(n * n), diag = Math.SQRT2;
    for (let i = 0; i < d.length; i++) d[i] = mask[i] === target ? 0 : 1e9;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const i = r * n + c; let v = d[i];
      if (c > 0) v = Math.min(v, d[i - 1] + 1);
      if (r > 0) { v = Math.min(v, d[i - n] + 1); if (c > 0) v = Math.min(v, d[i - n - 1] + diag); if (c < n - 1) v = Math.min(v, d[i - n + 1] + diag); }
      d[i] = v;
    }
    for (let r = n - 1; r >= 0; r--) for (let c = n - 1; c >= 0; c--) {
      const i = r * n + c; let v = d[i];
      if (c < n - 1) v = Math.min(v, d[i + 1] + 1);
      if (r < n - 1) { v = Math.min(v, d[i + n] + 1); if (c < n - 1) v = Math.min(v, d[i + n + 1] + diag); if (c > 0) v = Math.min(v, d[i + n - 1] + diag); }
      d[i] = v;
    }
    return d;
  }
  /**
   * Where the sea meets the land, as a distance field the water shader reads (metres, 0 on land). Of the level,
   * only what is inside the map's square counts (the map shader drops the rest), and only:
   * - ground: a surface standing in the water, no more than SHORE_REACH above it, where the foam draws a line
   * - inland: anything over the cell, more than SHORE_OPEN in from the open sea; stored as -1, solid foam
   * Elsewhere the sea goes on under what covers it (a model floating over the water shows the sea under it).
   */
  function buildShore() {
    const n = SHORE_CELLS, side = worldWidth * SHORE_SPAN, cell = side / n, x0 = centre.x - side / 2, y0 = centre.y - side / 2, z = WATER_Z;
    const idx = geometry.index.array;
    const inSquare = new Uint8Array(n * n), covered = new Uint8Array(n * n), ground = new Uint8Array(n * n);
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
      const u = (x0 + (q + 0.5) * cell) * 100 * T.xMultiplier + T.xScalarToAdd, v = (y0 + (r + 0.5) * cell) * 100 * T.yMultiplier + T.yScalarToAdd;
      inSquare[r * n + q] = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? 1 : 0;
    }
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const za = pos[a + 2], zb = pos[b + 2], zc = pos[c + 2];
      if (Math.max(za, zb, zc) < z) continue;
      // The surface's height over a cell: its own for a large triangle, its lowest point above the water otherwise.
      const low = Math.max(Math.min(za, zb, zc), z);
      const mark = (q, r, h = low) => {
        if (q < 0 || r < 0 || q >= n || r >= n || !inSquare[r * n + q]) return;
        covered[r * n + q] = 1;
        if (h >= z && h <= z + SHORE_REACH) ground[r * n + q] = 1;
      };
      const ax = (pos[a] - x0) / cell, ay = (pos[a + 1] - y0) / cell, bx = (pos[b] - x0) / cell, by = (pos[b + 1] - y0) / cell, cx = (pos[c] - x0) / cell, cy = (pos[c + 1] - y0) / cell;
      const c0 = Math.floor(Math.min(ax, bx, cx)), c1 = Math.floor(Math.max(ax, bx, cx)), r0 = Math.floor(Math.min(ay, by, cy)), r1 = Math.floor(Math.max(ay, by, cy));
      if ((c1 - c0 + 1) * (r1 - r0 + 1) <= 4) { for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) mark(q, r); continue; }
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 0.5) {
        const e = [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]].sort((p, q) => Math.hypot(q[2] - q[0], q[3] - q[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]))[0];
        const len = Math.ceil(Math.hypot(e[2] - e[0], e[3] - e[1]) * 2) + 1;
        for (let k = 0; k <= len; k++) mark(Math.floor(e[0] + (e[2] - e[0]) * k / len), Math.floor(e[1] + (e[3] - e[1]) * k / len));
        continue;
      }
      for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) {
        const px = q + 0.5, py = r + 0.5;
        const w0 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), w1 = (cx - bx) * (py - by) - (cy - by) * (px - bx), w2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
        if ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0)) mark(q, r, (w1 * za + w2 * zb + w0 * zc) / area);
      }
    }
    const open = chamfer(covered, 0), land = new Uint8Array(n * n), inland = new Uint8Array(n * n);
    for (let i = 0; i < land.length; i++) {
      inland[i] = covered[i] && open[i] * cell > SHORE_OPEN ? 1 : 0;
      land[i] = ground[i] || inland[i] ? 1 : 0;
    }
    const d = chamfer(land, 1);
    const half = new Uint16Array(n * n);
    for (let i = 0; i < d.length; i++) half[i] = THREE.DataUtils.toHalfFloat(inland[i] ? -1 : Math.min(d[i] * cell, SHORE_FAR));
    const t = new THREE.DataTexture(half, n, n, THREE.RedFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return { t, x0, y0, side };
  }
  const shore = buildShore();
  const waterMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  {
    const hash = q => fract(sin(dot(q, vec2(127.1, 311.7))).mul(43758.5453));
    const noise = q => {
      const i = floor(q), f0 = fract(q), f = f0.mul(f0).mul(f0.mul(-2).add(3));
      return mix(mix(hash(i), hash(i.add(vec2(1, 0))), f.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x), f.y);
    };
    const shoreAt = q => {
      const t = q.sub(vec2(shore.x0, shore.y0)).div(shore.side);
      const inside = t.x.greaterThan(0).and(t.x.lessThan(1)).and(t.y.greaterThan(0)).and(t.y.lessThan(1));
      return select(inside, texture(shore.t, t).r, float(SHORE_FAR));
    };
    const water = Fn(() => {
      const p = positionWorld.xy;
      const wob = vec2(noise(p.mul(0.35).add(time.mul(0.12))), noise(vec2(p.y, p.x).mul(0.35).sub(time.mul(0.10)))).mul(2).sub(1);
      const d = shoreAt(p.add(wob.mul(0.7)));
      let c = mix(vec3(0.55, 0.88, 0.84), vec3(0.29, 0.68, 0.82), smoothstep(0, 7, d));
      c = mix(c, vec3(0.19, 0.44, 0.70), smoothstep(7, 45, d));
      c = c.mul(noise(p.mul(0.08).add(vec2(time.mul(0.03), time.mul(0.02)))).mul(0.10).add(0.94));
      const band = fract(d.div(3.4).sub(time.mul(0.22)));
      const ring = smoothstep(0, 0.06, band).mul(smoothstep(0.10, 0.20, band).oneMinus())
        .mul(smoothstep(3, 16, d).oneMinus()).mul(smoothstep(0.35, 0.55, noise(p.mul(0.22).add(time.mul(0.04)))));
      // Foam: a line round the ground (the sea under it stays sea where it shows), solid on the inland cells (d < 0).
      const foam = max(smoothstep(0.3, noise(p.mul(0.9).add(time.mul(0.35))).mul(0.5).add(0.8), d).oneMinus().mul(smoothstep(0.02, 0.3, d)),
        smoothstep(0.1, 0.6, d.negate()));
      const glint = smoothstep(0.90, 0.96, noise(p.mul(1.6).add(vec2(time.mul(0.5), time.mul(-0.35))))).mul(smoothstep(6, 20, d));
      c = mix(c, vec3(0.97, 0.99, 1.0), clamp(foam.mul(0.95).add(ring.mul(0.5)).add(glint.mul(0.45)), 0, 1));
      const lit = seenFrom(sunMap, U.sunVP, vec3(p, positionWorld.z), NINE, 2 / 4096, 0.0006);
      c = c.mul(mix(0.70, 1.0, mix(float(1), lit, U.sky))).mul(mix(vec3(1), U.water, U.sky));
      return untone(c);
    })();
    waterMaterial.colorNode = water;
    const r = positionWorld.xy.sub(vec2(centre.x, centre.y)).length().div(worldWidth * 1.15);
    waterMaterial.opacityNode = smoothstep(0.72, 1.0, r).oneMinus().mul(U.tilt);
  }
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldWidth * 2.4, worldWidth * 2.4), waterMaterial);
  waterMesh.position.set(centre.x, centre.y, WATER_Z); waterMesh.frustumCulled = false;
  scene.add(waterMesh);
  const aoWater = new THREE.Mesh(waterMesh.geometry, new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
  aoWater.material.colorNode = vec4(0, 0, 0, 1);   // no GI on the water: it keeps its own light
  aoWater.position.copy(waterMesh.position); aoWater.frustumCulled = false;
  aoScene.add(aoWater);

  // ── The base (BASE_FS): a floor under the land ───────────────────────────────
  // Tilted, the eye can look under a roof's edge, past the step between two roofs, into a shell with no
  // wall on that side. That look ends here, in shadow, and not in the sky or the sea's foam. It lies just
  // over the sea, which still shows round the level and in its canals (no base there). Packs made before
  // 2026-12-08 have no base layer, and draw none.
  const BASE_Z = WATER_Z + 0.05, BASE_SHADE = 0.6;
  function baseMaterial(depthOnly) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.colorNode = Fn(() => {
      const p = positionWorld;
      const uv = vec2(p.x.mul(100).mul(U.transform.x).add(U.transform.z), p.y.mul(100).mul(U.transform.y).add(U.transform.w));
      Discard(uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1)));
      const on = texture3D(solidTex, vec3(uv.x, uv.y.oneMinus(), float((S.solid.base + 0.5) / S.solid.layers))).r;
      Discard(on.lessThan(0.42));
      if (depthOnly) return vec4(0, 0, 0, 1);   // the pre-pass: no GI on the base
      // Straight down it is the minimap; tilted, the minimap in shade and a little soft, so a look under a
      // roof meets the roof's own colour, darker. Never black: the bake's cut walls are.
      const away = p.sub(U.eye).length();
      const shade = max(texture(bakeTex, uv).level(2).rgb.mul(BASE_SHADE), vec3(...CUT).mul(0.3));
      const colour = mix(untone(shade), U.air, clamp(away.sub(U.haze.x).div(U.haze.y), 0, 1).mul(U.haze.z));
      const game = untone(mix(shade, U.airG, clamp(away.sub(U.hazeG.x).div(U.hazeG.y), 0, 1).mul(U.hazeG.z)));
      return vec4(mix(untone(texture(bakeTex, uv).rgb), mix(game, colour, U.sky), U.tilt), 1);
    })();
    flatMaterials.push(m);
    return m;
  }
  if (S.solid.base !== undefined) {
    const baseSheet = new THREE.Mesh(sheet, baseMaterial(false));
    baseSheet.position.set(centre.x, centre.y, BASE_Z); baseSheet.frustumCulled = false; baseSheet.name = 'base';
    const aoBase = new THREE.Mesh(sheet, baseMaterial(true));
    aoBase.position.copy(baseSheet.position); aoBase.frustumCulled = false;
    scene.add(baseSheet); aoScene.add(aoBase);
  }

  // What is behind the level (SKY_FS): dark round the flat map; the board's blue-grey air with a pool of
  // light under it once tilted with the board look; the paper with the sky light on.
  const look = { near: [0.038, 0.048, 0.068], far: [0.074, 0.086, 0.115], glow: [0.050, 0.058, 0.076] };
  const DARK = [0.043, 0.055, 0.078];
  const paperNear = untoneJ(skyLook.paper), paperFar = untoneJ(skyLook.paper.map(v => Math.min(1, v * 1.04)));
  const bgPaper = uniform(1);
  scene.backgroundNode = Fn(() => {
    const vT = vec2(screenUV.x, screenUV.y.oneMinus());
    const g = smoothstep(0, 0.92, vT.y);
    const pool = smoothstep(0.05, 0.66, vT.sub(vec2(0.5, 0.44)).mul(vec2(1, 1.3)).length()).oneMinus();
    const air = mix(vec3(...look.near), vec3(...look.far), g).add(vec3(...look.glow).mul(pool));
    return mix(untone(mix(vec3(...DARK), air, U.board)), mix(vec3(...paperNear), vec3(...paperFar), g), bgPaper);
  })();

  // ── The finish: the blur (a depth-of-field lens, or the proof's tilt-shift band), then the frame's corners ──
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  const scenePass = pass(scene, camera, { samples: 4 });
  const sceneTex = scenePass.getTextureNode('output');
  const lens = { focus: 0.5, band: 0.18, reach: 22 };
  const focus = uniform(new THREE.Vector3(lens.focus, lens.band, lens.reach * dprNow()));
  const lensOn = uniform(1);
  // Depth of field, three's DepthOfFieldNode, focused on the board's centre, with a dead zone around the
  // focus so a band of the board stays sharp, as on the proof.
  const dofFocus = uniform(1000), dofSharp = uniform(10), dofReach = uniform(30), dofBokeh = uniform(11);
  const viewZ = perspectiveDepthToViewZ(preDepth, reference('near', 'float', camera), reference('far', 'float', camera));
  const offFocus = viewZ.negate().sub(dofFocus);
  const lensZ = dofFocus.add(sign(offFocus).mul(max(abs(offFocus).sub(dofSharp), 0))).negate();
  function bandBlur(src) {
    const vT = vec2(screenUV.x, screenUV.y.oneMinus());
    const away = clamp(abs(vT.y.sub(focus.x)).sub(focus.y).div(max(focus.y.oneMinus(), 0.001)), 0, 1);
    const radius = focus.z.mul(away).mul(away).mul(lensOn);
    const stepUV = vec2(1).div(screenSize);
    const centreColour = src.sample(screenUV).rgb;
    let sum = centreColour;
    for (let i = 0; i < 6; i++) {
      const a = (i + 0.5) * 1.0471976;
      const off = vec2(Math.cos(a), Math.sin(a)).mul(radius).mul(stepUV);
      sum = sum.add(src.sample(screenUV.add(off)).rgb).add(src.sample(screenUV.sub(off.mul(0.52))).rgb);
    }
    return select(radius.greaterThan(0.3), sum.div(13), centreColour);
  }
  // ── Global illumination: three's SSGI (screen-space, live), on the sky light only ──
  const giPass = ssgi(sceneTex, preDepth, preNormal, camera);
  giPass.useTemporalFiltering = false;
  giPass.sliceCount.value = 3;
  giPass.stepCount.value = 8;
  giPass.useScreenSpaceSampling.value = false;
  giPass.radius.value = 12;         // metres
  giPass.thickness.value = 1;       // metres
  giPass.giIntensity.value = 30;    // three's default 10 barely shows on a sunlit board
  giPass.resolutionScale = 1;
  const giTex = convertToTexture(denoise(giPass.getGINode(), preDepth, preNormal, camera));
  const giAmount = uniform(1);
  // Added in linear light before the blur and the tone map, as much as the sky light shows.
  const litWithGI = convertToTexture(vec4(sceneTex.sample(screenUV).rgb
    .add(preAlbedo.sample(screenUV).rgb.mul(giTex.sample(screenUV).rgb).mul(giAmount.mul(U.sky).mul(U.tilt))), 1));
  // Each finish and lens is built once and kept: building them again on every switch piles up passes.
  const dofs = new Map();
  const dofOf = src => dofs.get(src) ?? dofs.set(src, dof(src, lensZ, dofFocus, dofReach, dofBokeh)).get(src);
  // The proof's grade on the displayed picture: colour, exposure, how far the corners fall away.
  const grade = uniform(new THREE.Vector3(1, 1, -0.03));
  const finishes = {};
  function finish(mode, gi) {
    return finishes[mode + (gi ? '+gi' : '')] ??= Fn(() => {
      const src = gi ? litWithGI : sceneTex;
      const colour = mode === 'band' ? bandBlur(src) : mode === 'dof' ? dofOf(src).rgb : src.sample(screenUV).rgb;
      const toned = renderOutput(vec4(colour, 1)).rgb;
      const graded = mix(vec3(dot(toned, vec3(0.299, 0.587, 0.114))), toned, grade.x).mul(grade.y);
      const vT = vec2(screenUV.x, screenUV.y.oneMinus());
      const d = vT.sub(0.5).mul(vec2(1, 0.94));
      return vec4(clamp(graded.mul(float(1).sub(grade.z.mul(smoothstep(0.1, 0.62, dot(d, d).mul(2.2))))), 0, 1), 1);
    })();
  }
  let finishMode = '';
  function useFinish(mode, gi) {
    const key = mode + (gi ? '+gi' : '');
    if (key === finishMode) return;
    finishMode = key;
    pipeline.outputNode = finish(mode, gi); pipeline.needsUpdate = true;
  }

  // ── The camera: the proof's one perspective camera. Far away with a narrow lens it is the flat map (a
  //    parallel view in practice); the lens widens for 3D. Where it looks and how much it sees come from
  //    the canvas over it (`follow`); the views and boards only set its angle and lens. ──────────────
  /** How much of the canvas's view a pose frames: the map square, turned and tilted, fits the stage. */
  function fitFor(yaw, pitch) {
    const A = W / H, c = Math.abs(Math.cos(yaw * DEG)), s = Math.abs(Math.sin(yaw * DEG));
    const ew = c + s, eh = (c + s) * Math.sin(pitch * DEG);     // the square's outline on screen, in squares
    const h0 = Math.max(1, 1 / A);                              // the canvas's view at zoom 1, in squares
    return Math.max(eh, ew / A) * 1.03 / h0;
  }
  const NARROW = Math.tan(0.3 * DEG), WIDE = Math.tan(24 * DEG);
  /** The three views (Map, Isometric, 3D) as poses; the blend goes through them. Map frames the canvas exactly. */
  function viewAt(v) {
    const stops = [
      { yaw: 0, pitch: 90, tan: NARROW, fit: 1 },
      { yaw: 45, pitch: 35.264, tan: NARROW, fit: fitFor(45, 35.264) },
      { yaw: 38, pitch: 30, tan: WIDE, fit: fitFor(38, 30) * 0.55 },
    ];
    const i = Math.min(1, Math.floor(v)), t = ease(clampJ(v - i, 0, 1)), a = stops[i], b = stops[i + 1];
    const out = {};
    for (const key of Object.keys(a)) out[key] = lerp(a[key], b[key], t);
    return out;
  }
  /**
   * A board angle as a pose, turned by the board's spin (BOARD_STEP steps round the view's centre). The scale holds
   * through a turn where the board's own frame is the wider (the diamonds, A and D); a straight board (B, C) turned
   * onto its corner widens its frame so the whole map still fits at zoom 1, and narrows it again a step on.
   */
  const boardPose = key => {
    const { yaw, pitch } = BOARDS[key];
    return { yaw: yaw + state.spin, pitch, tan: NARROW, fit: Math.max(fitFor(yaw, pitch), fitFor(yaw + state.spin, pitch)) };
  };
  const state = { view: 0, board: options.board ?? 'd', anim: null, turned: { yaw: 0, pitch: 0 }, spin: boardSpin(options.spin) };
  if (options.view !== undefined) { state.view = options.view; if (options.board === undefined) state.board = null; }
  const poseOf = () => (state.board ? boardPose(state.board) : viewAt(state.view));
  let pose = poseOf();
  const follow = { x: centre.x, y: centre.y, height: worldWidth, turn: 0 };
  const cam = { x: centre.x, y: centre.y, z: floorZ, yaw: 0, pitch: 90, lens: 0.6, frame: worldWidth, focus: 0, pivot: null };
  const wrap180 = deg => ((((deg % 360) + 540) % 360) - 180);
  /**
   * Glide to the pose the state now asks for, from where the camera is: 0.8 to 2.8 s, the shorter way round; or,
   * for a board turn (`step`, degrees), that far on from where the glide under way was going, 0.7 s a step.
   */
  function glide(step) {
    const from = { yaw: pose.yaw + state.turned.yaw, pitch: clampJ(pose.pitch + state.turned.pitch, 8, 90), tan: pose.tan, fit: pose.fit };
    const aim = state.anim ? state.anim.toYaw : from.yaw;
    state.turned = { yaw: 0, pitch: 0 };
    const to = poseOf();
    const toYaw = step === undefined ? from.yaw + wrap180(to.yaw - from.yaw) : aim + step;
    const turn = Math.abs(toYaw - from.yaw);
    const span = Math.abs(to.pitch - from.pitch) / 55 + turn / 90 + Math.abs(Math.log(to.tan / from.tan)) / Math.log(WIDE / NARROW);
    const ms = step === undefined ? 1400 * clampJ(span, 0.6, 2) : 700 * clampJ(turn / BOARD_STEP, 1, 3);
    state.anim = { from, toYaw, start: performance.now(), ms };
  }
  function stepGlide() {
    const a = state.anim, f = clampJ((performance.now() - a.start) / a.ms, 0, 1), e = ease(f);
    const to = poseOf(), b = a.from;
    pose = {
      yaw: lerp(b.yaw, a.toYaw, e),
      pitch: lerp(b.pitch, to.pitch, e),
      tan: lerp(b.tan, to.tan, e),
      fit: lerp(b.fit, to.fit, e),
    };
    if (f >= 1) { state.anim = null; pose = { ...to, yaw: a.toYaw }; }
  }

  // ── The pivot: what a right-drag turns round and the lens focuses on (docs/plays-editor-v2.md §2.36) ──
  // The camera aims at the floor's height under the canvas's centre (`follow`). A turn round a point anywhere
  // else moves that centre, so the stage asks the canvas to pan there (`steer`): the canvas stays the one
  // owner of where the view is, and its drawings stay in step with the floor.
  /** { at, focus }: the point that holds its place on screen while the view turns, and the point the lens is on. */
  let pivot = null;
  /** A glide of the view's centre onto a point (`frameOn`), stepped each frame. */
  let framing = null;
  let steerTo = null, steering = false, steered = false;
  /** Moves the view's centre to (x, y) m: through the canvas when it steers, else here. `done` ends a gesture. */
  function moveTo(x, y, done = false) {
    steering = true;
    try {
      if (!steerTo || steerTo(x, y, done) === false) Object.assign(follow, { x, y });
    } finally {
      steering = false;
    }
    steered = !done;
  }
  /** The camera's frame as the state has it now (not as last drawn): its target, axes and distance. */
  function eyeNow() {
    const yaw = (pose.yaw + state.turned.yaw - follow.turn) * DEG, pitch = clampJ(pose.pitch + state.turned.pitch, 8, 90) * DEG;
    const h = [Math.sin(yaw), Math.cos(yaw)];
    const f = [Math.cos(pitch) * h[0], Math.cos(pitch) * h[1], -Math.sin(pitch)];
    const u = [Math.sin(pitch) * h[0], Math.sin(pitch) * h[1], Math.cos(pitch)];
    const r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
    return { t: [follow.x, follow.y, floorZ], f, u, r, d: follow.height * pose.fit / 2 / pose.tan };
  }
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  /** Where `p` is on screen in a frame: its offsets right and up over its depth (the same at any lens). */
  function slopesOf(p, e) {
    const q = [p[0] - e.t[0] + e.d * e.f[0], p[1] - e.t[1] + e.d * e.f[1], p[2] - e.t[2] + e.d * e.f[2]];
    const depth = dot3(e.f, q);
    return depth > 1e-6 ? [dot3(e.r, q) / depth, dot3(e.u, q) / depth] : null;
  }
  /**
   * The view's centre (on the floor's height, same distance) that puts `p` where `slopes` say in the frame
   * the state now has: two linear equations in the centre's x and y. False when there is none.
   */
  function holdOnScreen(p, slopes) {
    const e = eyeNow(), [a, b] = slopes, dz = p[2] - floorZ;
    const m11 = e.r[0] - a * e.f[0], m12 = e.r[1] - a * e.f[1], c1 = a * e.d - (e.r[2] - a * e.f[2]) * dz;
    const m21 = e.u[0] - b * e.f[0], m22 = e.u[1] - b * e.f[1], c2 = b * e.d - (e.u[2] - b * e.f[2]) * dz;
    const det = m11 * m22 - m12 * m21;
    if (!(Math.abs(det) > 1e-9)) return false;
    const dx = (c1 * m22 - m12 * c2) / det, dy = (m11 * c2 - c1 * m21) / det;
    moveTo(p[0] - dx, p[1] - dy);
    return true;
  }
  /** The view's centre that shows `p` in the middle of the screen: on the floor's height, along the view's ray through `p`. */
  function centreOn(p) {
    const e = eyeNow(), s = (floorZ - p[2]) / e.f[2];
    return [p[0] + s * e.f[0], p[1] + s * e.f[1]];
  }
  function stepFraming() {
    const f = framing, k = ease(clampJ((performance.now() - f.start) / f.ms, 0, 1));
    const aim = centreOn(f.at);
    if (k >= 1) framing = null;
    moveTo(lerp(f.from[0], aim[0], k), lerp(f.from[1], aim[1], k), k >= 1);
  }
  const toPoint = new THREE.Vector3(), onScreen = new THREE.Vector3();
  function updateCamera() {
    cam.yaw = pose.yaw + state.turned.yaw - follow.turn;
    cam.pitch = clampJ(pose.pitch + state.turned.pitch, 8, 90);
    cam.lens = 2 * Math.atan(pose.tan) / DEG;
    cam.frame = follow.height * pose.fit;
    cam.x = follow.x; cam.y = follow.y; cam.z = floorZ;
    const yaw = cam.yaw * DEG, pitch = cam.pitch * DEG;
    const heading = [Math.sin(yaw), Math.cos(yaw), 0];
    const forward = new THREE.Vector3(Math.cos(pitch) * heading[0], Math.cos(pitch) * heading[1], -Math.sin(pitch));
    const up = new THREE.Vector3(Math.sin(pitch) * heading[0], Math.sin(pitch) * heading[1], Math.cos(pitch));
    const target = new THREE.Vector3(cam.x, cam.y, cam.z);
    const distance = cam.frame / 2 / Math.tan(cam.lens * DEG / 2);
    view.eyeDistance = distance;
    camera.fov = cam.lens; camera.aspect = W / H;
    camera.near = Math.max(distance - 420, distance * 0.02, 0.3); camera.far = distance + 420;
    camera.position.copy(target).addScaledVector(forward, -distance);
    camera.up.copy(up); camera.lookAt(target);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    U.forward.value.copy(forward); U.eye.value.copy(camera.position);
    // The board look belongs to the tilted picture (from straight above the page is the minimap itself),
    // and the sky light to the board look.
    const tilt = ease(clampJ((90 - cam.pitch) / 25, 0, 1));
    const board = settings.board ? tilt : 0;
    const sky = settings.skylight && board > 0.002 ? board : 0;
    Object.assign(view, { tilt, board, sky });
    U.tilt.value = tilt; U.board.value = board; U.sky.value = sky;
    U.townDim.value = board ? (settings.town ? 0.45 : 1) : 0;
    // Haze only once the lens is wide; on a board the air is measured over the board itself and only its
    // far side sinks away. The sky light keeps a quarter of it, in the paper instead of the blue.
    const wide = clampJ((cam.lens - 4) / 30, 0, 1);
    const onBoard = [distance - cam.frame * 0.30, cam.frame * 0.75, Math.max(0.5 * wide, 0.34 * board)];
    U.haze.value.set(onBoard[0], onBoard[1], onBoard[2] * 0.25);
    U.hazeG.value.set(...(board > 0.002 ? onBoard : [distance * 1.05, distance * 1.6, 0.5 * wide]));
    U.airG.value.set(...mixv(DARK, look.far, board));
    bgPaper.value = settings.skylight ? board : 0;
    const raw = settings.skylight ? board : 0;
    grade.value.set(lerp(1, lerp(1.16, 1, raw), board), lerp(1, lerp(1.1, 1, raw), board), lerp(0, lerp(0.38, -0.03, raw), board));
    // The lens: focus on the pivot, else on the ground the view's centre shows, eased so it slides over a step
    // or a box as the view pans; the board's depth across the screen grows as the view flattens.
    const span = cam.frame * Math.max(1 / Math.tan(clampJ(cam.pitch, 10, 89) * DEG), 0.35);
    const want = focusDepth(target, forward), now = performance.now();
    lensFocus.depth = lensFocus.depth === null ? want : lerp(lensFocus.depth, want, 1 - Math.exp(-(now - lensFocus.at) / 180));
    lensFocus.at = now;
    cam.focus = distance + lensFocus.depth;
    cam.pivot = pivot ? [...pivot.at] : null;
    dofFocus.value = cam.focus; dofSharp.value = lens.band * span; dofReach.value = 0.8 * span;
  }
  /** How far past the camera's target (m, along the view) the lens focuses, before easing. */
  const lensFocus = { depth: null, at: 0 };
  function focusDepth(t, f) {
    if (pivot) return (pivot.focus[0] - t.x) * f.x + (pivot.focus[1] - t.y) * f.y + (pivot.focus[2] - t.z) * f.z;
    // Down the centre's ray to the ground: the ground where the ray meets it is not the ground under the target,
    // so a few rounds, each from where the last one landed. Off the walked floor the lens stays on the floor's height.
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const g = groundAt(t.x + s * f.x, t.y + s * f.y);
      if (g === null) break;
      s = (g - t.z) / f.z;
    }
    return s;
  }
  /** A point of the map on the canvas (CSS pixels), or null behind the camera. */
  function project(x, y, z) {
    toPoint.set(x, y, z);
    if (toPoint.clone().sub(camera.position).dot(U.forward.value) <= 0) return null;
    onScreen.copy(toPoint).project(camera);
    return [(onScreen.x + 1) / 2 * W, (1 - onScreen.y) / 2 * H];
  }

  // ── The slicer ───────────────────────────────────────────────────────────────
  const slice = { raise: () => settings.slice, whole: () => settings.slice >= 9.95, all: () => settings.slice >= 10.45 };

  // ── Frame ────────────────────────────────────────────────────────────────────
  const depthKeys = { slice: '', sun: '' };
  function updateDepthMaps(day) {
    // The town at full height casts other shadows: it is part of what the maps were drawn for.
    const sliceKey = [slice.whole(), slice.all(), slice.raise(), settings.town].join('|');
    const sunKey = day.dir.map(v => v.toFixed(4)).join(',');
    const everything = sliceKey !== depthKeys.slice;
    if (!everything && sunKey === depthKeys.sun) return;
    depthKeys.slice = sliceKey; depthKeys.sun = sunKey;
    sunMap.cam = alongCamera(day.dir);
    U.sunVP.value.copy(vpOf(sunMap.cam));
    const render = map => { renderer.setRenderTarget(map.rt); renderer.render(depthScene, map.cam); };
    render(sunMap);
    if (everything) skyMaps.forEach(render);
    renderer.setRenderTarget(null);
  }
  const frameListeners = new Set();
  // ── Layers: 3D things drawn with the map (the abilities' game models, §2.39) ──
  // A layer is made once from what it needs to draw with the map: the scene; the depth pre-pass's scene,
  // where a solid piece puts a black twin so the AO and the depth of field see it (as the page's
  // fxPre); the camera; the light (U.sun) and the page's untone for colours; and `grown`, how many times
  // its size a thing is drawn so it stays readable from far (the page's grown()). Its update() runs each
  // frame once the camera is placed, before the draw.
  const layers = new Set();
  /** How many times its size something `metres` big is drawn so it is at least `px` on screen, at most `most` times. */
  function grown(metres, px, at, most) {
    const along = toPoint.set(at[0], at[1], at[2]).sub(camera.position).dot(U.forward.value);
    const perMetre = canvas.height / 2 / (Math.tan(cam.lens * DEG / 2) * Math.max(along, 0.1));
    return clampJ(px / (metres * perMetre / renderer.getPixelRatio()), 1, most);
  }
  /** The height of the cut map under a point (m): the page's cutAt(), from the pack's cut grid. */
  function cutAt(x, y) {
    const col = clampJ(Math.floor((x * 100 * T.xMultiplier + T.xScalarToAdd) * GRID), 0, GRID - 1);
    const row = clampJ(Math.floor((1 - (y * 100 * T.yMultiplier + T.yScalarToAdd)) * GRID), 0, GRID - 1);
    const h = cutField[row * GRID + col];
    return h > OUTSIDE / 2 ? h - OUTSIDE : h;
  }
  /** The walked floor under a point (m), from the pack's ground grid; null off the map or off the playable floor. */
  function groundAt(x, y) {
    const u = x * 100 * T.xMultiplier + T.xScalarToAdd, v = y * 100 * T.yMultiplier + T.yScalarToAdd;
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
    const i = clampJ(Math.floor((1 - v) * GRID), 0, GRID - 1) * GRID + clampJ(Math.floor(u * GRID), 0, GRID - 1);
    if (cutField[i] >= OUTSIDE * 0.5) return null;
    const g = groundField[i];
    return Number.isFinite(g) ? g : null;
  }
  /** Whether something solid stands on the walked floor at a point, from `over` m up: a wall, a crate, a low wall the walked floor
   *  runs under (the slice's own layers, the first that high over the floor). True too where no floor is walked. */
  function blockedAt(x, y, over) {
    const g = groundAt(x, y);
    if (g === null) return true;
    const col = clampJ(Math.floor((x * 100 * T.xMultiplier + T.xScalarToAdd) * GRID), 0, GRID - 1);
    const row = clampJ(Math.floor((1 - (y * 100 * T.yMultiplier + T.yScalarToAdd)) * GRID), 0, GRID - 1);
    const i = row * GRID + col, layer = S.slices.findIndex(s => cutField[i] + s >= g + over);
    return layer >= 0 && pack.arrays.solid[layer * GRID * GRID + i] >= 100;
  }
  // The map's own faces, for what a layer sets on them (Cypher's Spycam on its wall, his cage and hat on the
  // floor): the page's nearestFace(), a scan over all of the map's triangles (once per ability: the layer keeps
  // the answer), and floorUnder(), over those of its 8 m square.
  const facePos = geometry.attributes.position.array, faceIdx = geometry.index.array;
  /** The face of the map nearest a point (within `reach` m): the point on it, its normal turned towards `towards`, and how far. */
  function nearestFace(p, reach, towards) {
    const tri = new THREE.Triangle(), q = new THREE.Vector3(), P = new THREE.Vector3(...p), n = new THREE.Vector3();
    let best = null, bestD = reach;
    for (let i = 0; i < faceIdx.length; i += 3) {
      const a = faceIdx[i] * 3, b = faceIdx[i + 1] * 3, c = faceIdx[i + 2] * 3;
      if (Math.min(facePos[a], facePos[b], facePos[c]) > p[0] + bestD || Math.max(facePos[a], facePos[b], facePos[c]) < p[0] - bestD) continue;
      if (Math.min(facePos[a + 1], facePos[b + 1], facePos[c + 1]) > p[1] + bestD || Math.max(facePos[a + 1], facePos[b + 1], facePos[c + 1]) < p[1] - bestD) continue;
      if (Math.min(facePos[a + 2], facePos[b + 2], facePos[c + 2]) > p[2] + bestD || Math.max(facePos[a + 2], facePos[b + 2], facePos[c + 2]) < p[2] - bestD) continue;
      tri.a.fromArray(facePos, a); tri.b.fromArray(facePos, b); tri.c.fromArray(facePos, c);
      tri.closestPointToPoint(P, q);
      const d = q.distanceTo(P);
      if (d < bestD) {
        tri.getNormal(n);
        const out = (towards[0] - q.x) * n.x + (towards[1] - q.y) * n.y + (towards[2] - q.z) * n.z;
        bestD = d; best = { at: q.toArray(), n: out < 0 ? [-n.x, -n.y, -n.z] : n.toArray(), d };
      }
    }
    return best;
  }
  /** The highest face of the map straight under (x, y), no higher than `z` and at most `depth` m below it, or null. */
  function floorUnder(x, y, z, depth = 2) {
    let best = null;
    facesNear(x, x, y, y, i => {
      const a = faceIdx[i] * 3, b = faceIdx[i + 1] * 3, c = faceIdx[i + 2] * 3;
      if (Math.min(facePos[a], facePos[b], facePos[c]) > x || Math.max(facePos[a], facePos[b], facePos[c]) < x) return;
      if (Math.min(facePos[a + 1], facePos[b + 1], facePos[c + 1]) > y || Math.max(facePos[a + 1], facePos[b + 1], facePos[c + 1]) < y) return;
      if (Math.min(facePos[a + 2], facePos[b + 2], facePos[c + 2]) > z || Math.max(facePos[a + 2], facePos[b + 2], facePos[c + 2]) < z - depth) return;
      const ax = facePos[a], ay = facePos[a + 1], az = facePos[a + 2], bx = facePos[b], by = facePos[b + 1], bz = facePos[b + 2];
      const cx = facePos[c], cy = facePos[c + 1], cz = facePos[c + 2];
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-9) return;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) return;
      const h = u * az + v * bz + w * cz;
      if (h <= z && h >= z - depth && (best === null || h > best)) best = h;
    });
    return best;
  }
  let surface = null;
  /** The map's surface under (x, y) seen from above, walls and roofs cut away, or null. Its heights are read from the triangles once, on first use. */
  function surfaceAt(x, y) {
    surface ??= surfaceField(facePos, faceIdx, cutAt);
    return surface(x, y);
  }
  /** The same within a box (x0, y0, x1, y1 in m) and no higher than `top(x, y)`: one storey's floor, another above it or not. */
  const surfaceUnder = (box, top) => surfaceField(facePos, faceIdx, (x, y) => Math.min(cutAt(x, y), top(x, y)), box);
  // The map's triangles by the 8 m square they reach into, made once (about 0.1 s): `first[s]` to `first[s + 1]` of `list`.
  let squares = null;
  function facesBySquare() {
    if (squares) return squares;
    const SIZE = 8, count = faceIdx.length / 3;
    let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
    for (let i = 0; i < facePos.length; i += 3) {
      xa = Math.min(xa, facePos[i]); xb = Math.max(xb, facePos[i]); ya = Math.min(ya, facePos[i + 1]); yb = Math.max(yb, facePos[i + 1]);
    }
    const wide = Math.floor((xb - xa) / SIZE) + 1, deep = Math.floor((yb - ya) / SIZE) + 1, first = new Uint32Array(wide * deep + 1);
    const each = put => {
      for (let i = 0; i < count; i++) {
        const a = faceIdx[i * 3] * 3, b = faceIdx[i * 3 + 1] * 3, c = faceIdx[i * 3 + 2] * 3;
        const i1 = Math.floor((Math.min(facePos[a], facePos[b], facePos[c]) - xa) / SIZE), i2 = Math.floor((Math.max(facePos[a], facePos[b], facePos[c]) - xa) / SIZE);
        const j1 = Math.floor((Math.min(facePos[a + 1], facePos[b + 1], facePos[c + 1]) - ya) / SIZE), j2 = Math.floor((Math.max(facePos[a + 1], facePos[b + 1], facePos[c + 1]) - ya) / SIZE);
        for (let j = j1; j <= j2; j++) for (let k = i1; k <= i2; k++) put(j * wide + k, i);
      }
    };
    each(s => { first[s + 1]++; });
    for (let s = 0; s < wide * deep; s++) first[s + 1] += first[s];
    const list = new Uint32Array(first[wide * deep]), next = first.slice();
    each((s, i) => { list[next[s]++] = i; });
    return (squares = { SIZE, xa, ya, wide, deep, first, list });
  }
  /** Calls `visit(i)` for each triangle (its place in the index) that reaches into the squares over an area; some come twice. */
  function facesNear(xa, xb, ya, yb, visit) {
    const S8 = facesBySquare(), square = (v, from, count) => clampJ(Math.floor((v - from) / S8.SIZE), 0, count - 1);
    const i2 = square(xb, S8.xa, S8.wide), j2 = square(yb, S8.ya, S8.deep);
    for (let j = square(ya, S8.ya, S8.deep); j <= j2; j++) for (let i = square(xa, S8.xa, S8.wide); i <= i2; i++) {
      const s = j * S8.wide + i;
      for (let f = S8.first[s]; f < S8.first[s + 1]; f++) visit(S8.list[f] * 3);
    }
  }
  /** A ray against the map's faces, `(from, dir, most)` as faceRay.js has it (Deadlock's nodes, her Annihilation). */
  const castRay = rayCaster(facePos, faceIdx, facesNear);
  /**
   * The drawn floor round a point, on a grid of `step` m out to `reach` m: at each node the highest face of the map no more than
   * `most` m over the height `walked(i, j)` gives there (undefined where nothing is wanted), else that height. The first call
   * sorts the map's triangles by square; a layer makes it while it loads (with a reach of 0).
   */
  function drawnFloor(x0, y0, reach, step, walked, most) {
    const n = Math.ceil(reach / step), side = 2 * n + 1, base = new Float32Array(side * side).fill(NaN);
    let low = Infinity, high = -Infinity;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const z = walked(i, j);
      if (Number.isFinite(z)) { base[(i + n) * side + j + n] = z; low = Math.min(low, z); high = Math.max(high, z); }
    }
    const top = base.slice(), xa = x0 - reach, xb = x0 + reach, ya = y0 - reach, yb = y0 + reach;
    high += most;
    facesNear(xa, xb, ya, yb, i => {
      const a = faceIdx[i] * 3, b = faceIdx[i + 1] * 3, c = faceIdx[i + 2] * 3;
      const ax = facePos[a], bx = facePos[b], cx = facePos[c], x1 = Math.min(ax, bx, cx), x2 = Math.max(ax, bx, cx);
      if (x1 > xb || x2 < xa) return;
      const ay = facePos[a + 1], by = facePos[b + 1], cy = facePos[c + 1], y1 = Math.min(ay, by, cy), y2 = Math.max(ay, by, cy);
      if (y1 > yb || y2 < ya) return;
      const az = facePos[a + 2], bz = facePos[b + 2], cz = facePos[c + 2];
      if (Math.min(az, bz, cz) > high || Math.max(az, bz, cz) < low) return;
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-9) return;
      const i2 = Math.min(n, Math.floor((x2 - x0) / step)), j2 = Math.min(n, Math.floor((y2 - y0) / step));
      for (let p = Math.max(-n, Math.ceil((x1 - x0) / step)); p <= i2; p++) for (let q = Math.max(-n, Math.ceil((y1 - y0) / step)); q <= j2; q++) {
        const k = (p + n) * side + q + n, under = base[k];
        if (Number.isNaN(under)) continue;
        const x = x0 + p * step, y = y0 + q * step;
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det, w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const h = u * az + v * bz + w * cz;
        if (h > top[k] && h <= under + most) top[k] = h;
      }
    });
    return (i, j) => { const z = Math.abs(i) <= n && Math.abs(j) <= n ? top[(i + n) * side + j + n] : NaN; return Number.isNaN(z) ? undefined : z; };
  }
  // ── Picking: the map's surface under a point of the screen (the pivot of a right-drag, a double-click's frame) ──
  // A ray from the eye against the map's triangles, keeping the nearest face the map shader draws: what the slicer
  // cuts away (the walls above the cut, the roofs) the ray goes through, as the eye does. One scan per press, with
  // the triangles off the ray's stretch between the map's top and its underside thrown out first.
  const faceNormal = pack.arrays.normal;
  let topZ = null;
  /** Whether the map shader draws a point of a face (its discards, in JavaScript); `roof` is the face's roof flag. */
  function drawnAt(x, y, z, roof) {
    const u = x * 100 * T.xMultiplier + T.xScalarToAdd, v = y * 100 * T.yMultiplier + T.yScalarToAdd;
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1) || z < UNDER) return false;
    const raw = cutField[clampJ(Math.floor((1 - v) * GRID), 0, GRID - 1) * GRID + clampJ(Math.floor(u * GRID), 0, GRID - 1)];
    const playable = raw < OUTSIDE * 0.5, height = playable ? raw : raw - OUTSIDE;
    const whole = playable ? slice.whole() : settings.town;
    const raise = playable && !slice.whole() ? slice.raise() : 0;
    const goneWhole = playable && roof && z > height && !slice.all();
    const goneCut = z > height + raise || (playable && roof && z > height);
    return !(whole ? goneWhole : goneCut);
  }
  const caster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  /** The map's surface under a stage px (CSS px from the canvas's corner), or null where the ray meets none. */
  function pick(sx, sy) {
    if (!(W > 0 && H > 0)) return null;
    updateCamera();
    ndc.set((sx / W) * 2 - 1, 1 - (sy / H) * 2);
    caster.setFromCamera(ndc, camera);
    const o = caster.ray.origin, d = caster.ray.direction;
    if (!(d.z < -1e-6)) return null;
    if (topZ === null) { topZ = -Infinity; for (let i = 2; i < facePos.length; i += 3) if (facePos[i] > topZ) topZ = facePos[i]; }
    const tA = Math.max((topZ + 0.01 - o.z) / d.z, 0), tB = (UNDER - o.z) / d.z;
    if (!(tB > tA)) return null;
    const x0 = Math.min(o.x + d.x * tA, o.x + d.x * tB) - 0.01, x1 = Math.max(o.x + d.x * tA, o.x + d.x * tB) + 0.01;
    const y0 = Math.min(o.y + d.y * tA, o.y + d.y * tB) - 0.01, y1 = Math.max(o.y + d.y * tA, o.y + d.y * tB) + 0.01;
    let best = tB, hit = null;
    for (let i = 0; i < faceIdx.length; i += 3) {
      const a = faceIdx[i] * 3, b = faceIdx[i + 1] * 3, c = faceIdx[i + 2] * 3;
      const ax = facePos[a], bx = facePos[b], cx = facePos[c];
      if ((ax < x0 && bx < x0 && cx < x0) || (ax > x1 && bx > x1 && cx > x1)) continue;
      const ay = facePos[a + 1], by = facePos[b + 1], cy = facePos[c + 1];
      if ((ay < y0 && by < y0 && cy < y0) || (ay > y1 && by > y1 && cy > y1)) continue;
      const az = facePos[a + 2];
      // Möller-Trumbore.
      const e1x = bx - ax, e1y = by - ay, e1z = facePos[b + 2] - az, e2x = cx - ax, e2y = cy - ay, e2z = facePos[c + 2] - az;
      const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det, tx = o.x - ax, ty = o.y - ay, tz = o.z - az;
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t < tA || t >= best) continue;
      const hx = o.x + d.x * t, hy = o.y + d.y * t, hz = o.z + d.z * t;
      if (!drawnAt(hx, hy, hz, faceNormal[faceIdx[i] * 4 + 3] > 63)) continue;
      best = t; hit = [hx, hy, hz];
    }
    return hit;
  }
  const layerKit = {
    scene, pre: aoScene, camera, renderer, sun: U.sun, untone, grown, floor: floorZ,
    sonar: wave => { if (sonarWaves.length < SONAR_WAVES) sonarWaves.push(wave); },
    // Straight down (tilt 0) the stage is the minimap: a Ruse lies flat on it there, as on the page.
    tilt: () => view.tilt, cutAt, slice,
    // The map's faces, for what sits on them (Cypher's Spycam, cage and hat).
    nearestFace, floorUnder,
    // The walked floor under a point (Fade's Prowler's shadow, Nightfall's geysers), and what stands on it (Phoenix's Hot Hands).
    ground: groundAt, blocked: blockedAt, drawnFloor, ray: castRay,
    // A storey's surface from above, as the slicer leaves it (the callout grids, §2.40).
    surfaceUnder,
    // Fade's Nightfall stain: its pass made once with its textures, then up to two stains a frame.
    stainPass: makeStain,
    stain: s => { if (stains.length < STAINS) stains.push(s); },
    // Rings and waves over the map's surfaces (KAY/O): the pass made once with its pattern, then up to eight a frame.
    marksPass: makeMarks, mark: markOn,
  };
  let frames = 0, fpsAt = performance.now(), fps = 0;
  function frame(warmUp = null) {
    if (state.anim) stepGlide();
    if (framing) stepFraming();
    const day = daylight();
    U.sun.value.set(...day.dir); U.sunColour.value.set(...day.sunColour); U.zenith.value.set(...day.zenith);
    U.horizon.value.set(...day.horizon); U.ground.value.set(...day.ground); U.water.value.set(...day.water);
    U.raise.value = slice.whole() ? 0 : slice.raise(); U.roofsOnly.value = slice.whole() ? 1 : 0; U.all.value = slice.all() ? 1 : 0;
    // The town at full height: nothing of it is cut, so it needs no lids over it.
    const town = settings.town;
    U.town.value = town ? 1 : 0;
    for (const l of lids) l.visible = !town;
    // The sheet that closes the slice at each band: the stop nearest the slider.
    const lift = slice.raise();
    const stop = S.slices.reduce((best, value, i) => (Math.abs(value - lift) < Math.abs(S.slices[best] - lift) ? i : best), 0);
    capStop.value = stop;
    for (const c of caps) { c.visible = !slice.whole(); c.position.z = c.userData.band + lift - 0.03; }
    updateCamera();
    for (const listener of frameListeners) listener();
    for (const layer of layers) layer.update();
    sonarApply();
    stainApply();
    marksApply();
    waterMesh.visible = hasSea && settings.water && view.tilt > 0.01;
    for (const twin of aoSheets) { twin.visible = twin.userData.of.visible; twin.position.copy(twin.userData.of.position); }
    aoWater.visible = waterMesh.visible;
    aoAmount.value = settings.aoAmount;
    // The lens belongs to the board look, as on the proof: none on the flat map or without the look.
    const blurAmount = settings.blurAmount * view.board;
    lensOn.value = blurAmount;
    focus.value.z = lens.reach * renderer.getPixelRatio();
    dofBokeh.value = lens.reach / 2 * renderer.getPixelRatio() * blurAmount;
    // Only what this view shows is drawn: the shading it needs, the blur only where there is one to see,
    // and the sun and sky shadow maps only for the sky light (as the proof). A warm-up frame forces one
    // kind and one finish, with the water on, so they are compiled before the stage shows.
    const mode = warmUp ? warmUp[0] : shadingFor();
    useShading(mode);
    // The GI belongs to the sky light: it only gathers what the sun and the sky lit.
    giAmount.value = settings.giAmount;
    const gi = warmUp ? !!warmUp[2] : settings.gi && settings.giAmount > 0 && (mode === 'sky' || mode === 'ao');
    aoMap.material = gi ? preMaterial : depthMaterial;
    useFinish(warmUp ? warmUp[1] : blurAmount > 0.001 ? settings.blur : 'off', gi);
    if (warmUp) waterMesh.visible = aoWater.visible = true;
    if (warmUp || mode === 'sky' || mode === 'ao') updateDepthMaps(day);
    pipeline.render();
    frames++;
    const now = performance.now();
    if (now - fpsAt > 1000) { fps = frames * 1000 / (now - fpsAt); frames = 0; fpsAt = now; }
  }

  // The first seven frames draw every kind of shading and every finish (with and without the GI) once,
  // behind the loading cover, so no view stops to compile its shaders the first time it is shown.
  // One per frame: three draws its scene pass once per animation frame.
  status('Compiling shaders…');
  const warmUps = options.warm === false ? [] : [['flat', 'off'], ['game', 'band'], ['sky', 'dof'], ['ao', 'dof'],
    ['ao', 'dof', true], ['sky', 'band', true], ['ao', 'off', true]];
  let markReady;
  const ready = new Promise(resolve => { markReady = resolve; });
  if (!warmUps.length) markReady();
  let running = false, failed = null;
  const loop = () => {
    try {
      frame(warmUps.shift() || null);
      if (!warmUps.length) markReady();
    } catch (error) {
      renderer.setAnimationLoop(null); running = false; failed = error;
      options.onError?.(error);
      console.error(error);
    }
  };
  const run = on => {
    if (on === running || failed) return;
    running = on;
    renderer.setAnimationLoop(on ? loop : null);
  };
  run(true);

  const stage = {
    backend: webgpu ? 'WebGPU' : 'WebGL2',
    gameHour: sunDay.hour,
    floor: floorZ,
    sea: hasSea,
    transform: { ...T },
    triangles: S.triangles,
    settings,
    ready,
    set(partial) { Object.assign(settings, partial); },
    pose() {
      return {
        view: state.view, board: state.board, gliding: !!state.anim, turned: state.turned.yaw !== 0 || state.turned.pitch !== 0,
        spin: state.spin, pivot: pivot ? [...pivot.at] : null,
      };
    },
    // A new view starts from its own centre: the pivot goes, and the lens is back on the ground there.
    goTo(v) { pivot = null; state.board = null; state.view = clampJ(v, 0, 2); glide(); },
    setBoard(key) { pivot = null; state.board = BOARDS[key] ? key : null; glide(); },
    setBlend(v) { pivot = null; state.anim = null; state.board = null; state.turned = { yaw: 0, pitch: 0 }; state.view = clampJ(v, 0, 2); pose = viewAt(state.view); },
    turnBoard(steps) {
      if (!state.board || !steps) return state.spin;
      state.spin = boardSpin(state.spin + steps * BOARD_STEP);
      glide(steps * BOARD_STEP);
      return state.spin;
    },
    turn(dx, dy, about) {
      if (state.board) return;
      // Round a point: where it is on screen before the turn, then the centre that keeps it there after.
      const slopes = about ? slopesOf(about, eyeNow()) : null;
      state.anim = null;
      framing = null;
      state.turned.yaw += dx * 0.3;
      state.turned.pitch = clampJ(pose.pitch + state.turned.pitch + dy * 0.3, 8, 90) - pose.pitch;
      if (slopes) holdOnScreen(about, slopes);
    },
    pick,
    ground: groundAt,
    surface: surfaceAt,
    setPivot(next) { pivot = next ? { at: [...next.at], focus: [...(next.focus ?? next.at)] } : null; },
    frameOn(next) {
      stage.setPivot(next);
      const aim = centreOn(next.at), away = Math.hypot(aim[0] - follow.x, aim[1] - follow.y) / Math.max(follow.height, 1);
      framing = { at: [...next.at], from: [follow.x, follow.y], start: performance.now(), ms: 450 + 550 * Math.min(1, away) };
    },
    settle() { if (steered) moveTo(follow.x, follow.y, true); },
    steer(fn) { steerTo = fn; },
    follow(next) {
      // The canvas moved by itself (a pan, not the stage's own steer, not a zoom): the pivot and a framing go.
      if (!steering && (pivot || framing)) {
        const moved = (next.x !== undefined && Math.abs(next.x - follow.x) > 1e-6) || (next.y !== undefined && Math.abs(next.y - follow.y) > 1e-6);
        const zoomed = next.height !== undefined && Math.abs(next.height - follow.height) > 1e-6 * follow.height;
        if (moved && !zoomed) { pivot = null; framing = null; }
      }
      Object.assign(follow, next);
    },
    project,
    camera: () => ({ ...cam }),
    resize() {
      const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
      if (w === W && h === H) return;
      W = w; H = h;
      renderer.setSize(W, H, false);
      // The fit of a pose depends on the stage's shape.
      if (!state.anim) pose = poseOf();
    },
    size: () => [W, H],
    onFrame(listener) { frameListeners.add(listener); return () => frameListeners.delete(listener); },
    addLayer(make) {
      const layer = make(layerKit);
      layers.add(layer);
      return () => { if (layers.delete(layer)) layer.dispose(); };
    },
    fps: () => fps,
    pause() { run(false); },
    resume() { run(true); },
    dispose() {
      run(false);
      frameListeners.clear();
      for (const layer of layers) layer.dispose();
      layers.clear();
      geometry.dispose(); sheet.dispose(); waterMesh.geometry.dispose();
      for (const t of [bakeTex, plainTex, bigTex, smallTex, cutTex, solidTex, shore.t]) t.dispose();
      for (const m of [...Object.values(mapMaterials), ...flatMaterials, ...stainMaterials, ...markMaterials, waterMaterial, aoWater.material, sightMaterial]) m.dispose();
      for (const rt of sonarSights) rt.dispose();
      for (const rt of targets) rt.dispose();
      pipeline.dispose?.();
      renderer.dispose();
    },
  };
  if (import.meta.env?.DEV) window.__stage3d = { stage, renderer, scene, camera, cam, U, view, state, pipeline, aoPass, giPass, used: () => ({ shading, finish: finishMode }) };
  return stage;
}
