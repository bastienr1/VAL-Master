// What the map decides of Breach's abilities (docs/plays-editor-v2.md §2.45): the match file has where Aftershock went into a wall, not where it
// comes out, and where Flashpoint came out, not where it went in; nor which way those faces look. Checked against the 3D page's raw replay of
// 80d407de (C:\Claude-tools\map-3d\checks\breach_shapes_vs_page.ts). Pure.

/** How thick a wall may be, and how far past a face there must be open floor for it to be the far side (m). */
export const WALL = { most: 16, past: 0.3 };
const on = (p, d, m) => [p[0] + d[0] * m, p[1] + d[1] * m, p[2] + d[2] * m];

/** The far side of the wall a throw went into at `entry` along `way`: the first face with walked floor and nothing solid behind it, or null. */
export function farSide({ ray, ground, blocked }, entry, way) {
  for (let far = 0.05, n = 0; far < WALL.most && n < 40; n++) {
    const hit = ray(on(entry, way, far), way, WALL.most - far); if (!hit) return null;
    far += hit.t;
    const q = on(entry, way, far + WALL.past), floor = ground(q[0], q[1]);
    if (floor !== null && !blocked(q[0], q[1], Math.max(q[2] - floor, 0.3))) return { at: on(entry, way, far), n: hit.n.map(v => -v) };
    far += 0.03;
  }
  return null;
}

/** Fills in what the map says: Aftershock's `entry` on the wall, its `at` and `normal` and the near `face`; Flashpoint's `entry` and `normal`. */
export function throughWall(stage, shape) {
  const { way } = shape, back = way.map(v => -v), start = shape.track[0].slice(1, 4);
  if (shape.kind === 'aftershock') {
    // (the file's own point lies a little inside the wall)
    const long = Math.hypot(...[0, 1, 2].map(k => shape.entry[k] - start[k])), near = stage.ray(start, way, long + 0.3);
    if (near) { shape.entry = on(start, way, near.t); shape.track[1] = [shape.track[1][0], ...shape.entry]; }
    const far = farSide(stage, shape.entry, way);
    if (far) { shape.at = far.at; shape.normal = far.n; }
    if (near) shape.face = near.n;
  } else {
    const long = Math.hypot(...[0, 1, 2].map(k => shape.at[k] - start[k])), near = stage.ray(start, way, long), far = stage.ray(shape.at, back, 0.6);
    if (near) shape.entry = on(start, way, near.t);
    if (far) shape.normal = far.n;
  }
}
