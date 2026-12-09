// Clove in 3D (docs/plays-editor-v2.md §2.39): the 3D test page's Ruse (C:\Claude-tools\map-3d\index.html,
// passed 2026-12-08), drawn from the shapes cloveShapes.ts makes out of the replay file. The sphere is the
// game's own (SMO_E_Smoke-Outer-100_SM, 50 cm, u round it and v from the top pole, from the abilities pack);
// its look is the Ruse prototype's shader (VAL-Master-Plays/prototypes/ruse-smoke, ruse_template.html) laid
// on the sphere's own UVs:
//
// GameObject_Smonk_NewSmoke: 1.0 s coming in (a small ball, growing), 0.75 s forming (in from the top, a
// little too big at first), 13.5 s up (5.5 s cast after death, _PDS), then 0.5 s going out in wisps; the
// visible shell 4.10 m across (mesh 50 cm × 10 × FXC scale 0.82). The cover from SMO_SmokeBombPack01 and
// SMO_E_Pack_LUT (pastel pink, lavender, ice blue), the wide white stripes of SMO_Stripes_TFX scrolling round
// and out; after death a dark indigo cover with blue-violet stripes (SMO_E_StripeDead_LUT, narrower); the
// enemy's in red. The cooked materials give parameters and textures, not their node graph: the mixing is the
// prototype's reconstruction, matched to the game's screenshots.
//
// Its edges are hard (the dissolve's smoothstep is 3.5 % wide), so it is drawn solid and cut where it is not
// yet there, with a twin in the depth pre-pass cut the same way (the AO and the blur see the ball). Straight
// down the stage is the minimap: there the ball lies flat on the map where the walls are cut, as the page's.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, smoothstep, max, min, dot, normalize, abs, pow, sin,
  normalWorld, positionWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';
import { axes, lerp, clampJ, easeOut3 } from './fx.js';

/** The pack's models Clove needs, and the textures by role. */
export const CLOVE_MODELS = ['smoke-outer'];
export const CLOVE_ROLES = ['stripes', 'pack', 'lut'];
/** The shapes' kinds Clove draws. */
export const CLOVE_KINDS = ['ruse'];

/** The game's timeline (s) and the visible shell (cm), as the prototype's. */
const RUSE = { shellCm: 410, delay: 1.0, expand: 0.75, contract: 0.5, endWarn: 1.5, alive: { duration: 13.5 }, dead: { duration: 5.5 } };

/** The prototype's ruseState: everything the smoke shows `t` seconds after its actor appears. */
export function ruseState(t, cast) {
  const { delay, expand, contract, endWarn } = RUSE;
  const tEnd = delay + RUSE[cast].duration, total = tEnd + contract;
  const s = { phase: 'gone', scale: 0, dissolve: -1, mode: 0, materialTime: Math.max(0, t - delay) };
  if (t < 0 || t >= total) return s;
  if (t < delay) { s.phase = 'incoming'; s.scale = 0.35 * lerp(0.31, 1, easeOut3(t / 0.95)); s.materialTime = t * 3; return s; }
  const x = t - delay;
  if (t < tEnd) {
    s.scale = 1 + 0.1 * (1 - easeOut3(x / 0.6));
    const form = clampJ(x / expand, 0, 1);
    s.dissolve = lerp(1.05, -0.45, form * form * (3 - 2 * form));
    s.phase = x < expand ? 'forming' : t >= tEnd - endWarn ? 'ending' : 'active';
    return s;
  }
  s.phase = 'dissolving'; s.scale = 1; s.mode = 1; s.dissolve = lerp(-0.45, 1.05, (t - tEnd) / contract);
  return s;
}

/** Clove's pools and draw, on the layer's kit (`fx`) and the stage's (its tilt, cut and slicer). */
export function createClove(fx, assets, stage) {
  const { untone, keep, pool, take, place } = fx;
  const { stripes, pack, lut: lutTex } = assets.tex;
  const sphere = assets.models['smoke-outer'].geometry;

  function ruseMaterial(depthOnly) {
    const m = keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const t = userData('clock', 'float'), dissolve = userData('dissolve', 'float'), mode = userData('mode', 'float');
    const dead = userData('dead', 'float'), enemy = userData('enemy', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), u = st.x, v = st.y;
      const r = sin(v.mul(Math.PI));                      // 0 at the poles, 1 round the middle
      const core = smoothstep(0.03, 0.38, r);             // where the wrap pinches, the angle is let go
      const lut = (row, x) => texture(lutTex, vec2(x, (row + 0.5) / 8)).rgb;
      const packAt = p => texture(pack, p);
      const stripeAt = (p, free) => mix(texture(stripes, vec2(free, p.y)).r, texture(stripes, p).r, core);
      const drift = vec2(0.1, -0.05).mul(t.mul(0.5)), drift2 = vec2(0.012, -0.02).mul(t);
      const pk = mix(packAt(vec2(0.31, v.mul(2)).add(drift)).rgb, packAt(vec2(u.mul(2).sub(v.mul(2)), v.mul(2)).add(drift)).rgb, core);
      const bands = pk.z;
      const soft = mix(packAt(vec2(0.6, v.mul(1.2)).add(drift2)).r, packAt(vec2(u.add(v), v.mul(1.2)).add(drift2)).r, core);
      const facing = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
      const fres = pow(facing.oneMinus(), 1.3);
      // The cover: banded, blue-violet in its creases, a lighter middle, a darker rim; dark indigo after death.
      let body = lut(0, bands.mul(0.55).add(soft.mul(0.6)).add(t.mul(0.045)));
      body = mix(body, vec3(0.34, 0.27, 0.93), bands.oneMinus().mul(0.3));
      body = mix(body, vec3(1), fres.oneMinus().mul(0.08));
      body = body.mul(mix(float(0.96), float(0.74), fres));
      body = mix(body, mix(vec3(0.085, 0.06, 0.3), body.mul(vec3(0.42, 0.36, 0.78)), bands.mul(0.25).add(0.4)), dead);
      // The stripes, scrolling round and outward, slightly warped, with their soft purple shadow.
      const warp = packAt(vec2(u.mul(4), v.mul(3)).add(vec2(0.02, -0.02).mul(t))).xy.sub(0.5).mul(0.05).mul(core);
      const suv = vec2(u, v).add(vec2(0.05, -0.035).mul(t)).add(warp);
      const width = mix(float(0.3), float(0.21), dead), free = t.mul(0.05).add(0.13);
      const sv = stripeAt(suv, free);
      const stripe = smoothstep(width.sub(0.04), width.add(0.04), sv);
      const shadow = smoothstep(width.sub(0.14), width.add(0.14), stripeAt(suv.sub(vec2(0, 0.022)), free)).mul(stripe.oneMinus());
      const stripeCol = mix(lut(3, sv.mul(2).add(t.mul(0.3))), lut(4, sv.mul(0.28).add(0.34).add(soft.mul(0.2)).add(sin(t.mul(0.9)).mul(0.1))), dead)
        .mul(mix(float(1), float(0.86), fres));
      // The dissolve: in from the top as it forms, out in wisps as it ends, through the mid and under ramps.
      const e = mix(r.mul(0.72).add(soft.mul(0.28)).oneMinus(), soft.mul(0.55).add(pk.y.mul(0.25)).add(r.oneMinus().mul(0.2)), mode).sub(dissolve);
      const vis = smoothstep(0, 0.035, e), under = smoothstep(0.02, 0.13, e).oneMinus(), mid = smoothstep(0.1, 0.3, e).oneMinus();
      const stripeVis = smoothstep(0, 0.035, e.add(0.12));
      let col = mix(body, body.mul(vec3(0.69, 0.47, 0.81)), shadow.mul(0.7).mul(dead.oneMinus()));
      col = mix(col, lut(1, pk.y.add(t.mul(0.2))), mid.mul(0.85));
      col = mix(col, min(lut(2, soft.mul(0.8).add(0.1)).mul(1.15), vec3(1)), under);
      col = mix(col, vec3(1, 0, 0.2).mul(dot(col, vec3(0.3, 0.59, 0.11)).mul(0.65).add(0.35)).add(col.mul(0.25)), enemy.mul(0.58));
      col = mix(col, stripeCol, stripe.mul(0.94).mul(stripeVis));
      Discard(max(vis, stripe.mul(stripeVis)).lessThan(0.5));
      return depthOnly ? vec4(0, 0, 0, 1) : vec4(untone(col), 1);
    })();
    return m;
  }

  const look = ruseMaterial(false), depth = ruseMaterial(true);
  pool('ruse', () => {
    const mesh = new THREE.Mesh(sphere, look);
    mesh.userData.twin = new THREE.Mesh(sphere, depth);
    Object.assign(mesh.userData, { clock: 0, dissolve: -1, mode: 0, dead: 0, enemy: 0 });
    return mesh;
  });

  /** A Ruse: the game's sphere, 4.10 m, round the smoke's own centre (as high as the replay has it). */
  function drawRuse(g, t) {
    const s = ruseState((t - g.open) / 1000, g.cast);
    if (s.phase === 'gone') return;
    const [x, y, z] = g.centre, k = RUSE.shellCm / 50 / 100 * s.scale, tilt = stage.tilt();
    // Flat on the map, as the 2D look: a disc where the walls are cut; tilted, the ball where it is.
    const flatAt = stage.cutAt(x, y) + (stage.slice.whole() ? 25 : stage.slice.raise() + 0.4);
    const mesh = place(take('ruse'), axes([k, 0, 0], [0, k, 0], [0, 0, k * lerp(0.02, 1, tilt)], [x, y, lerp(flatAt, z, tilt)]));
    Object.assign(mesh.userData, { clock: s.materialTime, dissolve: s.dissolve, mode: s.mode, dead: g.cast === 'dead' ? 1 : 0, enemy: g.side === 'enemy' ? 1 : 0 });
  }

  return { draw: drawRuse };
}
