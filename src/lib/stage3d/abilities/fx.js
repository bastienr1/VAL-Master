// The abilities' effects kit (docs/plays-editor-v2.md §2.39): what the 3D test page draws its game
// abilities with (C:\Claude-tools\map-3d\index.html, "The game's own models" to "The pools"), as a
// module the stage's ability layer makes once. The same materials in TSL and the same numbers:
// - a model wears the game's base colour under the board's light (the sun and the sky above), its
//   occlusion, and what glows in its own colour;
// - an overlay (a sprite from one of the game's sheets, a radial glow, a ribbon that faces the eye) is
//   laid over the map, untoned like every other colour of the stage;
// - pools: what a frame draws is taken from them, the rest put away at the end of the frame. A solid
//   piece (a model) has a black twin in the depth pre-pass, so the AO and the depth of field see it.
// A model keeps Unreal's own axes and centimetres; its matrix swaps x and y and turns cm into m, as the
// map's export does (so it is mirrored as the map is, and three turns its faces round for it).
// Plain JavaScript like the stage (three ships no types); fx.d.ts has its types.

import * as THREE from 'three/webgpu';
import {
  Fn, Discard, texture, vec2, vec3, vec4, float, mix, clamp, max, min, dot, normalize, select, abs, sqrt, sin, smoothstep,
  positionLocal, positionWorld, normalWorld, cameraPosition, userData, uv as meshUV,
} from 'three/tsl';

export const DEG = Math.PI / 180;
export const clampJ = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const crossJ = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normJ = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** A model matrix from its three axes (each already scaled) and where its origin goes. */
export const axes = (x, y, z, at) => new THREE.Matrix4().set(x[0], y[0], z[0], at[0], x[1], y[1], z[1], at[1], x[2], y[2], z[2], at[2], 0, 0, 0, 1);
/** A unit shape stood upright at `at`: `r` across, `h` tall. */
export const upright = (r, h, at) => axes([r, 0, 0], [0, r, 0], [0, 0, h], at);
/** Unreal's FRotationMatrix: the actor's own x, y and z, turned to the stage's axes (x and y swapped). */
export function unrealAxes([pitch, yaw, roll]) {
  const [sp, cp, sy, cy, sr, cr] = [Math.sin(pitch * DEG), Math.cos(pitch * DEG), Math.sin(yaw * DEG), Math.cos(yaw * DEG), Math.sin(roll * DEG), Math.cos(roll * DEG)];
  const swap = v => [v[1], v[0], v[2]];
  return [swap([cp * cy, cp * sy, sp]), swap([sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp]), swap([-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp])];
}
/** A mesh turned by `rot` (pitch, yaw, roll) inside an actor whose own axes on the stage are `frame`: the mesh's x, y, z on the stage. */
export function relAxes(frame, [pitch, yaw, roll]) {
  const [sp, cp, sy, cy, sr, cr] = [Math.sin(pitch * DEG), Math.cos(pitch * DEG), Math.sin(yaw * DEG), Math.cos(yaw * DEG), Math.sin(roll * DEG), Math.cos(roll * DEG)];
  const raw = [[cp * cy, cp * sy, sp], [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp], [-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp]];
  return raw.map(v => add3(add3(mul3(frame[0], v[0]), mul3(frame[1], v[1])), mul3(frame[2], v[2])));
}
/** An actor's axes from the way it faces: x along `dir`, z as near the given up as it can be, y = x × z (the stage's hand). */
export function frameAlong(dir, up = [0, 0, 1]) {
  const x = normJ(dir);
  let z = sub3(up, mul3(x, dot3(up, x)));
  z = Math.hypot(...z) < 1e-3 ? normJ(sub3([1, 0, 0], mul3(x, x[0]))) : normJ(z);
  return [x, crossJ(x, z), z];
}
export const easeOut3 = x => 1 - Math.pow(1 - clampJ(x, 0, 1), 3);
/** The prototypes' fade in and out over a life, from 0 to 1. */
export const FADE_IN_OUT = [0, 0.333, 0.667, 0.988, 0.917, 0.833, 0.75, 0.667];
/** A value along a table of evenly spaced points, x from 0 to 1. */
export const curve = (table, x) => { const at = clampJ(x, 0, 1) * (table.length - 1), i = Math.min(table.length - 2, Math.floor(at)); return lerp(table[i], table[i + 1], at - i); };
/** The same random number for the same seed and index, every frame. */
export const rnd = (seed, i) => { const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453; return x - Math.floor(x); };
export const seedOf = id => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9973, 7);

/** Where a tracked thing is at `t` and which way it moves (rows [t, x, y, z, along x, y, z]); null before its first row. */
export function trackAt(rows, t) {
  if (!rows.length || t < rows[0][0]) return null;
  let lo = 0, hi = rows.length - 1;
  if (t >= rows[hi][0]) return { p: rows[hi].slice(1, 4), d: rows[hi].slice(4, 7) };
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid; }
  const a = rows[lo], b = rows[lo + 1], f = (t - a[0]) / (b[0] - a[0]);
  return { p: [1, 2, 3].map(k => lerp(a[k], b[k], f)), d: normJ([4, 5, 6].map(k => lerp(a[k], b[k], f))) };
}
/** How far along its track a thing has gone by `t` (for its roll); the distances are kept on `o`. */
export function travelled(o, t) {
  const tr = o.track;
  if (!o.dist) { o.dist = [0]; for (let i = 1; i < tr.length; i++) o.dist.push(o.dist[i - 1] + Math.hypot(tr[i][1] - tr[i - 1][1], tr[i][2] - tr[i - 1][2], tr[i][3] - tr[i - 1][3])); }
  if (t <= tr[0][0]) return 0;
  let lo = 0, hi = tr.length - 1;
  if (t >= tr[hi][0]) return o.dist[hi];
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (tr[mid][0] <= t) lo = mid; else hi = mid; }
  return lerp(o.dist[lo], o.dist[lo + 1], (t - tr[lo][0]) / (tr[lo + 1][0] - tr[lo][0]));
}

/** A flat square from -1 to 1, facing +z: the sprites, glows, puffs and streaks. */
function squareGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return g;
}
/** The proof's unit shapes, with the normals their shading reads: a cylinder (radius 1, z from 0 to 1, with a top) and a ball. */
function shapeGeometry(p, n) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  return g;
}
function cylinderGeometry(segments = 28) {
  const p = [], n = [];
  for (let i = 0; i < segments; i++) {
    const a = i / segments * 2 * Math.PI, b = (i + 1) / segments * 2 * Math.PI;
    const [ax, ay, bx, by] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    p.push(ax, ay, 0, bx, by, 0, bx, by, 1, ax, ay, 0, bx, by, 1, ax, ay, 1); n.push(ax, ay, 0, bx, by, 0, bx, by, 0, ax, ay, 0, bx, by, 0, ax, ay, 0);
    p.push(0, 0, 1, ax, ay, 1, bx, by, 1); n.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
  }
  return shapeGeometry(p, n);
}
function sphereGeometry(rings = 16, segments = 32) {
  const p = [], n = [];
  const at = (i, j) => { const a = i / rings * Math.PI, b = j / segments * 2 * Math.PI; return [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)]; };
  for (let i = 0; i < rings; i++) for (let j = 0; j < segments; j++) {
    for (const v of [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1)]) { p.push(...v); n.push(...v); }
  }
  return shapeGeometry(p, n);
}
/** A ribbon of `n` pieces: two points each, along u, across v. */
export function ribbonGeometry(n) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage));
  const st = new Float32Array((n + 1) * 4), idx = [];
  for (let i = 0; i <= n; i++) st.set([i / n, 0, i / n, 1], i * 4);
  for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute('uv', new THREE.BufferAttribute(st, 2));
  g.setIndex(idx);
  return g;
}

// The sheets: columns, rows, and the channel that holds the shape (Raze's spikes and Meddle's flash keep it in
// alpha; Sova's Shock Bolt lightning is the others).
export const SHEETS = {
  spark: [4, 4], arm: [7, 3], loop: [3, 3], branch: [1, 4], spikes: [1, 3, 'a'], mdImpact: [3, 2, 'a'],
  fdFlare: [1, 1], fdRing: [1, 1], fdBeam: [1, 1], fdPoof: [4, 2], fdPuff: [4, 3, 'a'], fdInk: [4, 4], fdGlob: [4, 4, 'a'], fdBite: [3, 3], fdGeyser: [8, 2, 'a'],
  omRadial: [3, 3], omCollapse: [4, 3, 'a'], omEther: [5, 4, 'a'], omRawEther: [4, 4], omAsh: [2, 2], omEmber: [2, 2], omBurst: [8, 2, 'a'], omSpark: [4, 4],
  omSparkle: [2, 2], omTri: [1, 1], omGlowTex: [1, 1], omBlast: [1, 1],
};

/**
 * The kit, made once per layer from the stage's (`StageLayerKit`) and the pack's assets: the
 * materials' makers, the pools, and the draw helpers that face the eye.
 */
export function createFx(stage) {
  const { untone, sun, camera } = stage;
  const group = new THREE.Group(), pre = new THREE.Group();
  stage.scene.add(group); stage.pre.add(pre);
  const square = squareGeometry(), cylinder = cylinderGeometry(), sphere = sphereGeometry();
  const owned = [square, cylinder, sphere];
  const pools = new Map();
  let drawOrder = 0;

  const preBlack = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  preBlack.colorNode = vec4(0, 0, 0, 1);
  owned.push(preBlack);

  // The materials. A model is lit as the board is lit (the day's sun and the sky above), its normal turned
  // towards the eye: the game's meshes are wound the other way round, and the map's mirror turns them again.
  const facingNormal = () => {
    const n = normalize(normalWorld), eye = normalize(cameraPosition.sub(positionWorld));
    return select(dot(n, eye).lessThan(0), n.negate(), n);
  };
  const keep = m => { owned.push(m); return m; };
  /** The game's base colour (DF) under the board's light, its occlusion if it has one, and what glows in the model's glow. */
  function modelMaterial(df, { occlusion = null, glowMask = null } = {}) {
    const m = keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const glow = userData('glow', 'vec3');
    m.colorNode = Fn(() => {
      const n = facingNormal();
      const light = max(dot(n, normalize(sun)), 0).mul(0.72).add(n.z.mul(0.18).add(0.32));
      const albedo = texture(df, meshUV()).rgb;
      let c = untone(min(albedo.mul(light).mul(occlusion ? occlusion() : float(1)), vec3(0.95)));
      if (glowMask) c = c.add(glow.mul(glowMask()));
      return vec4(c, 1);
    })();
    return m;
  }
  /** A section with a plain colour and no texture (the satchel's glass), lit as the rest, glowing with the model's glow. */
  function tintMaterial(rgb) {
    const m = keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
    const glow = userData('glow', 'vec3');
    m.colorNode = Fn(() => {
      const n = facingNormal();
      const light = max(dot(n, normalize(sun)), 0).mul(0.72).add(n.z.mul(0.18).add(0.32));
      return vec4(untone(min(vec3(...rgb).mul(light), vec3(0.95))).add(glow), 1);
    })();
    return m;
  }
  const overlay = () => keep(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true }));
  // The proof's colours go up to 1 (the ally blue, the enemy red, white). Untoned, 1 is far past white, and
  // blended or blurred it glows: they are held at 0.92 first, which untones to about 0.86.
  const untoneHeld = c => untone(min(c, vec3(0.92)));
  function spriteMaterial(sheet, channel = 'r') {
    const m = overlay();
    const cell = userData('cell', 'vec4'), tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const q = vec2(positionLocal.x.mul(0.5).add(0.5), positionLocal.y.mul(-0.5).add(0.5));
      return vec4(untone(tint), texture(sheet, cell.xy.add(q.mul(cell.zw)))[channel].mul(alpha));
    })();
    return m;
  }
  function ballMaterial() {   // see-through: faint in the middle, bright at its edge
    const m = overlay();
    m.side = THREE.FrontSide;
    const main = userData('main', 'vec3'), hot = userData('hot', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const facing = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))));
      const r = sqrt(max(facing.mul(facing).oneMinus(), 0));   // 0 in the middle of the ball, 1 at its edge
      const k = clamp(r.sub(0.72).div(0.23), 0, 1);
      const a = select(r.lessThan(0.72), mix(float(0.16), float(0.3), r.div(0.72)), select(r.lessThan(0.95), mix(float(0.3), float(0.95), k), mix(float(0.95), float(0), r.sub(0.95).div(0.05))));
      return vec4(untone(mix(main, hot, k)), a.mul(alpha));
    })();
    return m;
  }
  /** A ribbon that faces the eye: a bolt's trail (three strokes, blue, hot and white) or a beam (a white core in a soft glow, light running along it). */
  function ribbonMaterial(kind) {
    const m = overlay();
    const core = userData('core', 'vec3'), hot = userData('hot', 'vec3'), main = userData('main', 'vec3'), alpha = userData('alpha', 'float');
    const clock = userData('clock', 'float'), length = userData('length', 'float');
    m.colorNode = Fn(() => {
      const st = meshUV(), d = abs(st.y.mul(2).sub(1));
      if (kind === 'trail') {
        // The prototype's three strokes, one over the other: blue at half, hot at 0.8, the white core.
        const k1 = smoothstep(0.85, 1, d).oneMinus(), k2 = smoothstep(0.36, 0.46, d).oneMinus(), k3 = smoothstep(0.1, 0.18, d).oneMinus();
        const c = mix(mix(main, hot, k2), core, k3);
        return vec4(untone(c), max(max(k1.mul(0.5), k2.mul(0.8)), k3).mul(st.x.oneMinus()).mul(alpha));
      }
      // TripWire_Beam_Inst: Frequency 5, Speed 0.5. A white core in a soft glow, light running along it.
      const pulse = sin(st.x.mul(length).mul(5).sub(clock.mul(0.5 * 2 * Math.PI))).mul(0.5).add(0.5);
      const glow = d.mul(d).mul(-2.5).exp().mul(pulse.mul(0.3).add(0.6)), centre = smoothstep(0.12, 0.28, d).oneMinus();
      return vec4(untone(mix(main, core, centre)), max(glow, centre).mul(alpha));
    })();
    return m;
  }
  /** One colour, as see-through as `alpha` (the drone's propeller rings, the Fury's rings). */
  function tintGlowMaterial() {
    const m = overlay();
    const tint = userData('tint', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => vec4(untone(tint), alpha))();
    return m;
  }
  function glowMaterial() {   // the prototype's radial glow: inner to outer by 35 %, then out to nothing
    const m = overlay();
    const inner = userData('inner', 'vec3'), outer = userData('outer', 'vec3'), deep = userData('deep', 'vec3'), alpha = userData('alpha', 'float');
    m.colorNode = Fn(() => {
      const d = positionLocal.xy.length();
      Discard(d.greaterThanEqual(1));
      const out = clamp(d.sub(0.35).div(0.65), 0, 1);
      return vec4(untone(select(d.lessThan(0.35), mix(inner, outer, d.div(0.35)), mix(outer, deep, out))), out.oneMinus().mul(alpha));
    })();
    return m;
  }

  // ── The pools ──────────────────────────────────────────────────────────────
  /** A pool of meshes made by `make` (each mesh's userData holds its material's values). */
  function pool(key, make) { pools.set(key, { make, meshes: [], used: 0 }); }
  /** Whether an agent has made the pool already (the sprite sheets the agents share). */
  const hasPool = key => pools.has(key);
  /** A pool of one geometry and material, each mesh starting with `data()` in its userData. */
  function simplePool(key, geometry, material, data) {
    pool(key, () => { const m = new THREE.Mesh(geometry, material); Object.assign(m.userData, data()); return m; });
  }
  /** A pool of a game model (its sections' materials), each mesh with a black twin in the pre-pass and a `glow`. */
  function modelPool(key, geometry, materials, extra = {}) {
    pool(key, () => {
      const mesh = new THREE.Mesh(geometry, materials);
      mesh.userData.twin = new THREE.Mesh(geometry, preBlack);
      Object.assign(mesh.userData, { glow: new THREE.Vector3() }, extra);
      return mesh;
    });
  }
  function take(key) {
    const p = pools.get(key);
    let mesh = p.meshes[p.used];
    if (!mesh) {
      mesh = p.make();
      mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
      group.add(mesh);
      const twin = mesh.userData.twin;
      if (twin) { twin.matrixAutoUpdate = false; twin.frustumCulled = false; twin.userData = mesh.userData; pre.add(twin); }
      p.meshes.push(mesh);
    }
    p.used++;
    mesh.visible = true; mesh.renderOrder = ++drawOrder;
    return mesh;
  }
  function place(mesh, model) {
    mesh.matrix.copy(model); mesh.matrixWorldNeedsUpdate = true;
    const twin = mesh.userData.twin;
    if (twin) { twin.matrix.copy(model); twin.matrixWorldNeedsUpdate = true; twin.visible = true; }
    return mesh;
  }
  function putAway() {
    for (const p of pools.values()) {
      for (let i = p.used; i < p.meshes.length; i++) { p.meshes[i].visible = false; if (p.meshes[i].userData.twin) p.meshes[i].userData.twin.visible = false; }
      p.used = 0;
    }
  }

  // ── Facing the eye ─────────────────────────────────────────────────────────
  const eyeRight = new THREE.Vector3(), eyeUp = new THREE.Vector3(), eyeBack = new THREE.Vector3();
  const eyeAt = () => camera.position.toArray();
  /** The frame starts: the eye's own axes, and the draw order from the start. */
  function begin() { camera.matrixWorld.extractBasis(eyeRight, eyeUp, eyeBack); drawOrder = 0; }
  /** Which way a direction of the map runs on the screen, as an angle from the eye's right. */
  const screenAngle = d => Math.atan2(d[0] * eyeUp.x + d[1] * eyeUp.y + d[2] * eyeUp.z, d[0] * eyeRight.x + d[1] * eyeRight.y + d[2] * eyeRight.z);
  /** A square facing the eye, half `w` by half `h`, turned by `rot`; brought `lift` metres towards the eye so the floor does not cut it. */
  function facingSquare(w, h, at, rot, lift = 0) {
    const c = Math.cos(rot), s = Math.sin(rot), r = eyeRight.toArray(), u = eyeUp.toArray(), b = eyeBack.toArray();
    const x = add3(mul3(r, c * w), mul3(u, s * w)), y = add3(mul3(r, -s * h), mul3(u, c * h));
    const toEye = normJ(sub3(eyeAt(), at));
    return axes(x, y, b, add3(at, mul3(toEye, lift)));
  }
  function sprite(sheet, tint, frame, at, w, h, rot, alpha) {
    if (!(alpha > 0)) return;
    const [cols, rows] = SHEETS[sheet], n = cols * rows, f = ((Math.floor(frame) % n) + n) % n;
    const mesh = place(take(sheet), facingSquare(w, h, at, rot, Math.min(w, h)));
    mesh.userData.cell.set((f % cols) / cols, Math.floor(f / cols) / rows, 1 / cols, 1 / rows);
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }
  function glow(at, r, inner, outer, deep, alpha) {
    if (!(alpha > 0) || !(r > 0)) return;
    const mesh = place(take('glow'), facingSquare(r, r, at, 0, r * 0.9));
    mesh.userData.inner.set(...inner); mesh.userData.outer.set(...outer); mesh.userData.deep.set(...deep); mesh.userData.alpha = Math.min(alpha, 1);
  }
  function ball(at, r, main, hot, alpha) {
    if (!(alpha > 0)) return;
    const mesh = place(take('ball'), upright(r, r, at));
    mesh.userData.main.set(...main); mesh.userData.hot.set(...hot); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** One of a blast's arms of lightning: standing on it, leaning by `lean`, turned to the eye about the upright. */
  function arm(at, w, h, lean, tint, frame, alpha) {
    if (!(alpha > 0)) return;
    const across = normJ([eyeRight.x, eyeRight.y, 0]), up = add3(mul3([0, 0, 1], Math.cos(lean)), mul3(across, Math.sin(lean)));
    const mesh = place(take('arm'), axes(mul3(across, w), mul3(up, h / 2), crossJ(across, up), add3(at, mul3(up, h / 2))));
    const [cols, rows] = SHEETS.arm, n = cols * rows, f = ((Math.floor(frame) % n) + n) % n;
    mesh.userData.cell.set((f % cols) / cols, Math.floor(f / cols) / rows, 1 / cols, 1 / rows);
    mesh.userData.tint.set(...tint); mesh.userData.alpha = Math.min(alpha, 1);
  }
  /** A model from its pool, its axes `frame` scaled by `s`, its origin at `origin`. */
  const placeModel = (key, [x, y, z], s, origin) => place(take(key), axes(mul3(x, s), mul3(y, s), mul3(z, s), origin));
  /** A ribbon through `points`, `half` metres wide either side at each, facing the eye. */
  function ribbon(kind, points, half, values) {
    const mesh = place(take(kind), new THREE.Matrix4());
    const pos = mesh.geometry.attributes.position, n = points.length - 1, eye = eyeAt();
    for (let i = 0; i <= n; i++) {
      const p = points[i], along = sub3(points[Math.min(i + 1, n)], points[Math.max(i - 1, 0)]);
      const side = mul3(normJ(crossJ(along, sub3(eye, p))), half[i]);
      pos.setXYZ(i * 2, ...sub3(p, side)); pos.setXYZ(i * 2 + 1, ...add3(p, side));
    }
    pos.needsUpdate = true;
    for (const [k, v] of Object.entries(values)) { if (Array.isArray(v)) mesh.userData[k].set(...v); else mesh.userData[k] = v; }
  }

  const glowLook = glowMaterial(), ballLook = ballMaterial();
  simplePool('glow', square, glowLook, () => ({ inner: new THREE.Vector3(), outer: new THREE.Vector3(), deep: new THREE.Vector3(), alpha: 1 }));
  simplePool('ball', sphere, ballLook, () => ({ main: new THREE.Vector3(), hot: new THREE.Vector3(), alpha: 1 }));
  // The ribbons: each mesh its own geometry, as each is bent its own way in a frame.
  for (const kind of ['trail', 'beam']) {
    const material = ribbonMaterial(kind);
    pool(kind, () => {
      const m = new THREE.Mesh(ribbonGeometry(kind === 'trail' ? 16 : 24), material);
      Object.assign(m.userData, { core: new THREE.Vector3(), hot: new THREE.Vector3(), main: new THREE.Vector3(), alpha: 1, clock: 0, length: 1 });
      return m;
    });
  }

  function dispose() {
    stage.scene.remove(group); stage.pre.remove(pre);
    const geometries = new Set();
    for (const p of pools.values()) for (const m of p.meshes) geometries.add(m.geometry);
    for (const g of geometries) g.dispose();
    for (const o of owned) o.dispose();
  }

  return {
    untone, untoneHeld, sun, grown: stage.grown, square, cylinder, sphere, eyeRight, eyeUp, eyeBack, eyeAt, preBlack,
    modelMaterial, tintMaterial, overlay, spriteMaterial, glowMaterial, tintGlowMaterial,
    pool, hasPool, simplePool, modelPool, take, place, placeModel, putAway, begin,
    screenAngle, facingSquare, sprite, glow, ball, arm, ribbon, keep, dispose,
  };
}
