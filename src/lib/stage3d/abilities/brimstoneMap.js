// What the map decides of Brimstone's abilities (docs/plays-editor-v2.md §2.39): the match file says where Incendiary's shell stops, not which
// floor its fire covers. Worked out here over the walked floor (deadlockMap.js's netFloor), and checked against the 3D page's raw replay of
// dfe2c8b4 (C:\Claude-tools\map-3d\checks\brimstone_shapes_vs_page.ts). Pure.

/** The fire (m): how far it runs, the squares the game lays it in, and the highest step it takes (not up a crate). */
export const FIRE = { reach: 4.15, square: 1.6, step: 0.35 };

/** The fire's cells, [0, corners], as the page has them: the game's squares of 1.6 m round the middle, each only as far as `floor` (netFloor's) goes.
 *  `reach`: another ability's (Vyse's Razorvine). */
export function fireCells(floor, at, reach = FIRE.reach) {
  const S = FIRE.square, N = 8, step = S / N, most = Math.ceil(reach / S), out = [];
  for (let i = -most; i < most; i++) for (let j = -most; j < most; j++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, n = 0, z = 0;
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
      const x = (i + (a + 0.5) / N) * S, y = (j + (b + 0.5) / N) * S, h = Math.hypot(x, y) <= reach ? floor.at(x, y) : undefined;
      if (h === undefined) continue;
      n++; z += h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (n * step * step < 0.25) continue;
    const h = step / 2, q = (x, y) => [at[0] + x, at[1] + y, z / n];
    out.push([0, [q(x0 - h, y0 - h), q(x1 + h, y0 - h), q(x1 + h, y1 + h), q(x0 - h, y1 + h)]]);
  }
  return out;
}
