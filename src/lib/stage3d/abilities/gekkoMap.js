// What the map decides of Gekko's abilities (docs/plays-editor-v2.md §2.39): the match file says where Wingman and Thrash start and end, not
// the way they went, and where Mosh lands, not which spots his goo covers. Worked out here over the walked floor, and checked against the 3D
// page's raw replay of 301cef9d (C:\Claude-tools\map-3d\checks\gekko_shapes_vs_page.ts). Pure: `ground` and `blocked` are the stage's.

/** The search's grid (m), how far round the two ends it looks, the highest step, from which height on something is in the way. */
export const WAY = { cell: 0.4, round: 14, step: 0.6, solid: 0.45, wide: 0.3 };

/** Whether one can go straight from `a` to `b` ([x, y]) over the walked floor, `wide` to either side. */
export function clearWay(ground, blocked, a, b, wide = WAY.wide) {
  const dx = b[0] - a[0], dy = b[1] - a[1], far = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(far / 0.2)), sx = -dy / (far || 1) * wide, sy = dx / (far || 1) * wide;
  let was = null;
  for (let i = 0; i <= n; i++) {
    const x = a[0] + dx * i / n, y = a[1] + dy * i / n, z = ground(x, y);
    // (an end may stand closer to a wall than its own width)
    const ends = Math.min(i, n - i) * far / n < 0.6;
    if (!Number.isFinite(z) || (was !== null && Math.abs(z - was) > WAY.step)) return false;
    if (!ends && (blocked(x, y, WAY.solid) || blocked(x + sx, y + sy, WAY.solid) || blocked(x - sx, y - sy, WAY.solid))) return false;
    was = z;
  }
  return true;
}

/** A way over the walked floor from `a` to `b` ([x, y, z of the floor]) as corners [x, y], the two ends first and last; straight when there is
 *  none, or when an end stands under another floor (the grid knows the upper one only). */
export function findWay(ground, blocked, a, b) {
  const plain = [[a[0], a[1]], [b[0], b[1]]], on = p => { const z = ground(p[0], p[1]); return Number.isFinite(z) && Math.abs(z - p[2]) < 1; };
  if (!on(a) || !on(b) || clearWay(ground, blocked, a, b)) return plain;
  const C = WAY.cell, x0 = Math.min(a[0], b[0]) - WAY.round, y0 = Math.min(a[1], b[1]) - WAY.round, w = Math.ceil((Math.abs(a[0] - b[0]) + 2 * WAY.round) / C) + 1, h = Math.ceil((Math.abs(a[1] - b[1]) + 2 * WAY.round) / C) + 1;
  const at = k => [x0 + (k % w) * C, y0 + Math.floor(k / w) * C], cellOf = p => Math.round((p[1] - y0) / C) * w + Math.round((p[0] - x0) / C);
  const height = new Float32Array(w * h).fill(NaN), known = new Uint8Array(w * h), cost = new Float32Array(w * h).fill(Infinity), from = new Int32Array(w * h).fill(-1), start = cellOf(a), goal = cellOf(b);
  /** The floor's height at a cell, NaN where one cannot stand. */
  const floor = k => {
    if (!known[k]) { known[k] = 1; const [x, y] = at(k), z = ground(x, y); if (Number.isFinite(z) && (k === start || k === goal || !blocked(x, y, WAY.solid))) height[k] = z; }
    return height[k];
  };
  // A heap of [guess, cell].
  const heap = [], push = item => { let i = heap.push(item) - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= item[0]) break; heap[i] = heap[p]; i = p; } heap[i] = item; };
  const pull = () => {
    const top = heap[0], last = heap.pop(); if (!heap.length) return top;
    let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; }
    heap[i] = last; return top;
  };
  const left = k => { const [x, y] = at(k); return Math.hypot(x - b[0], y - b[1]); };
  cost[start] = 0; push([left(start), start]);
  while (heap.length) {
    const [guess, k] = pull(); if (k === goal) break; if (guess > cost[k] + left(k) + 1e-4) continue;
    const q = k % w, r = Math.floor(k / w), z = floor(k); if (!Number.isFinite(z)) continue;
    for (let dr = -1; dr <= 1; dr++) for (let dq = -1; dq <= 1; dq++) {
      if ((!dq && !dr) || q + dq < 0 || q + dq >= w || r + dr < 0 || r + dr >= h) continue;
      const n = k + dr * w + dq, zn = floor(n); if (!Number.isFinite(zn) || Math.abs(zn - z) > WAY.step) continue;
      // Not across a corner; and rather not along a wall.
      if (dq && dr && !(Number.isFinite(floor(k + dq)) && Number.isFinite(floor(k + dr * w)))) continue;
      let tight = 0; for (const s of [1, -1, w, -w]) if (n + s >= 0 && n + s < w * h && !Number.isFinite(floor(n + s))) tight = 1.5;
      const c = cost[k] + Math.hypot(dq, dr) * C * (1 + tight); if (c < cost[n] - 1e-6) { cost[n] = c; from[n] = k; push([c + left(n), n]); }
    }
  }
  if (!Number.isFinite(cost[goal]) || goal === start) return plain;
  const cells = []; for (let k = goal; k >= 0; k = from[k]) cells.push(at(k)); cells.reverse(); cells[0] = plain[0]; cells[cells.length - 1] = plain[1];
  // Only the corners that are needed: from each, the furthest one in sight.
  const out = [cells[0]]; let i = 0;
  while (i < cells.length - 1) { let j = Math.min(cells.length - 1, i + 60); while (j > i + 1 && !clearWay(ground, blocked, cells[i], cells[j])) j--; out.push(cells[j]); i = j; }
  return out;
}

/** The runner's track, [t, x, y, z of its middle, and which way it goes, 0], every 40 ms from `g.open` to `g.close`: along the way found, off
 *  within a quarter of a second and then at one speed, there at `g.arrive`. `low`: its middle over the floor (m). */
export function runTrack(ground, blocked, g, low) {
  const way = findWay(ground, blocked, g.start, g.stop), len = [0]; for (let i = 1; i < way.length; i++) len.push(len[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
  const total = len[len.length - 1], rows = [], pace = ms => { const s = Math.max(ms, 0); return s - 260 * (1 - Math.exp(-s / 260)); }, whole = pace(g.arrive - g.open) || 1;
  const facing = [Math.sin(g.yaw * Math.PI / 180), Math.cos(g.yaw * Math.PI / 180)]; let d = total > 0.05 ? null : facing;
  for (let t = g.open; ; t = Math.min(t + 40, g.close)) {
    const s = Math.min(1, pace(t - g.open) / whole) * total; let i = 1; while (i < way.length - 1 && len[i] < s) i++;
    const span = len[i] - len[i - 1], k = span > 0 ? Math.min(1, (s - len[i - 1]) / span) : 0, x = way[i - 1][0] + (way[i][0] - way[i - 1][0]) * k, y = way[i - 1][1] + (way[i][1] - way[i - 1][1]) * k;
    const to = span > 0.01 ? [(way[i][0] - way[i - 1][0]) / span, (way[i][1] - way[i - 1][1]) / span] : d ?? facing;
    // It turns, over some 0.15 s, rather than snaps round.
    d ??= to; const m = [d[0] + (to[0] - d[0]) * 0.25, d[1] + (to[1] - d[1]) * 0.25], l = Math.hypot(...m); d = l > 1e-3 ? [m[0] / l, m[1] / l] : to;
    const f = total > 0 ? s / total : 1, plain = g.start[2] + (g.stop[2] - g.start[2]) * f, h = ground(x, y), z = Number.isFinite(h) && Math.abs(h - plain) < 3 && !(way.length === 2 && Math.abs(h - plain) > 1) ? h : plain;
    rows.push([t, x, y, z + low, d[0], d[1], 0]);
    if (t >= g.close) return rows;
  }
}

/** The goo's spots, as the game lays them (a grid of 1.6 m round the middle): [ms after the landing, x, y, z] where `floor` (netFloor's) has a
 *  floor within its 5.7 m; the time is the page's nine pools' (0.12 s for the first four, a metre every quarter of a second after). */
export function gooSpots(floor, at) {
  const out = [];
  for (let i = -4; i < 4; i++) for (let j = -4; j < 4; j++) {
    const dx = (i + 0.5) * 1.6, dy = (j + 0.5) * 1.6, r = Math.hypot(dx, dy), z = floor.at(dx, dy);
    if (z !== undefined) out.push([Math.round(r < 1.5 ? 118 : 120 + (r - 1.1) * 255), at[0] + dx, at[1] + dy, z]);
  }
  return out;
}
