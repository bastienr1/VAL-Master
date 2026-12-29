// What the map decides of Sage's abilities (docs/plays-editor-v2.md §2.39): the match file says where her Slow Orb lands, not which squares
// the ice crawls over. Worked out here over the walked floor, and checked against the 3D page's raw replay of 301cef9d
// (C:\Claude-tools\map-3d\checks\sage_shapes_vs_page.ts): 217 of the 225 squares are the game's; the others are as far away as the ones it
// took. Pure: `ground` and `blocked` are the stage's.

/** The game's squares (m), how many at most and how far from the middle; the highest step up and down; from which height on something is in the way. */
export const ICE = { cell: 2, most: 15, reach: 9, up: 1.1, down: 2.1, solid: 0.6, step: 0.25, start: 500, pace: 250 };
/** The way it looks round a square: which of two equally far ones it takes depends on it (the order that fits the replay best). */
const ROUND = [[1, 0], [0, -1], [-1, 0], [0, 1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** The squares, [x, y, z of the floor, ms after the landing], nearest first: a grid along `axes` (the field's yaw to the nearest 90°), from
 *  square to square over the floor, not through walls. Under another floor (the grid knows the upper one only) the open diamond, flat. */
export function iceCells(ground, blocked, at, axes) {
  const a = axes * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), under = ground(at[0], at[1]), open = !Number.isFinite(under) || Math.abs(under - at[2]) > 1;
  const spot = (col, row) => [at[0] + ICE.cell * (col * s + row * c), at[1] + ICE.cell * (col * c - row * s)];
  /** The floor's height at `q`, come from `p` (at height `z`), or null when there is no way. */
  const reach = (p, q, z) => {
    if (open) return at[2];
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / ICE.step); let was = z;
    for (let i = 1; i <= n; i++) {
      const x = p[0] + (q[0] - p[0]) * i / n, y = p[1] + (q[1] - p[1]) * i / n, h = ground(x, y);
      if (!Number.isFinite(h) || h - was > ICE.up || was - h > ICE.down || blocked(x, y, ICE.solid)) return null;
      was = h;
    }
    return was;
  };
  const known = new Map(), line = [], out = []; let order = 0;
  const add = (col, row, far, z) => {
    const key = `${col},${row}`, had = known.get(key); if (had && had.far <= far + 1e-4) return;
    const cell = { col, row, far, z, order: order++ }; known.set(key, cell); line.push(cell);
  };
  add(0, 0, 0, at[2]);
  while (line.length && out.length < ICE.most) {
    let i = 0; for (let k = 1; k < line.length; k++) { const d = line[k].far - line[i].far; if (d < -1e-3 || (d < 1e-3 && line[k].order < line[i].order)) i = k; }
    const [cell] = line.splice(i, 1); if (known.get(`${cell.col},${cell.row}`) !== cell) continue;
    const p = spot(cell.col, cell.row); out.push([...p, cell.z, Math.round(ICE.start + ICE.pace * cell.far)]);
    for (const [dc, dr] of ROUND) {
      const col = cell.col + dc, row = cell.row + dr; if (Math.hypot(col, row) * ICE.cell > ICE.reach) continue;
      const z = reach(p, spot(col, row), cell.z); if (z !== null) add(col, row, cell.far + Math.hypot(dc, dr), z);
    }
  }
  return out;
}
