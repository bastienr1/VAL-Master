// What the map decides of Deadlock's abilities (docs/plays-editor-v2.md §2.39): the match file says where and when, not where her barrier's
// nodes run to, how her ultimate bounces, or which floor her net covers. Worked out here from the map itself, as the game does, and checked
// against the 3D page's raw replay of 2c2bf382 (C:\Claude-tools\map-3d\checks\deadlock_shapes_vs_page.ts). Pure: `cast` is faceRay.js's.

const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const Q = Math.SQRT1_2;
/** The four ways the nodes run, in the order the game makes them (stage axes). */
export const ARM_WAYS = [[Q, Q, 0], [Q, -Q, 0], [-Q, -Q, 0], [-Q, Q, 0]];
/** A node (m): how far it runs at most, its radius, the heights it is looked for at, the height a rising ramp stops it at, and from where it settles on what is under it. */
const NODE = { reach: 10, r: 0.25, heights: [0.3, 0.5, 0.7], sides: [-0.2, 0, 0.2], ramp: 0.22, drop: 0.7, over: 0.025 };

/** How far a node gets from the middle along `d`: a ball of 25 cm flying level, to a wall or up to where a ramp has risen under it. */
export function armReach(cast, at, d) {
  const from = h => [at[0], at[1], at[2] + h], most = NODE.reach + 0.6;
  let best = NODE.reach;
  const ramp = cast(from(NODE.ramp), d, most);
  if (ramp && Math.abs(ramp.n[2]) > 0.7) best = Math.min(best, ramp.t);
  for (const h of NODE.heights) for (const w of NODE.sides) {
    const p = from(h), hit = cast([p[0] - d[1] * w, p[1] + d[0] * w, p[2]], d, most);
    if (!hit || Math.abs(hit.n[2]) > 0.7) continue;
    const into = Math.abs(d[0] * hit.n[0] + d[1] * hit.n[1]), round = hit.t - Math.sqrt(NODE.r ** 2 - w ** 2);
    // A flat wall across all of it: where the ball touches it, from its middle. An edge: where the ball's own side does.
    const flat = into > 0.3 ? hit.t + (w * (-d[1] * hit.n[0] + d[0] * hit.n[1]) * Math.sign(d[0] * hit.n[0] + d[1] * hit.n[1])) / into - NODE.r / into : round;
    best = Math.min(best, Math.max(Math.min(flat, round + 0.05), hit.t - 0.6));
  }
  return best;
}

/** Where `count` nodes stand: the ways with the most room, in the game's own order. */
export function barrierArms(cast, at, count) {
  const far = ARM_WAYS.map(d => armReach(cast, at, d));
  const kept = [0, 1, 2, 3].sort((i, j) => far[j] - far[i]).slice(0, count).sort((i, j) => i - j);
  return kept.map(i => {
    const [x, y] = add(at, ARM_WAYS[i], Math.max(far[i], 0)), top = at[2] + NODE.drop, under = cast([x, y, top], [0, 0, -1], 4);
    return { at: [x, y, under ? top - under.t + NODE.over : at[2] - 0.57], far: Math.max(far[i], 0) };
  });
}

/** Annihilation's way: 40 m along her aim with one bounce, ending at the second thing it meets. Each leg [from metre, to metre, from, to]. */
export function tubeLegs(cast, from, dir, total = 40) {
  const hit = cast(from, dir, total);
  if (!hit) return [[0, total, [...from], add(from, dir, total)]];
  const turn = add(from, dir, hit.t), k = 2 * (dir[0] * hit.n[0] + dir[1] * hit.n[1] + dir[2] * hit.n[2]);
  const out = add(dir, hit.n, -k), start = add(turn, hit.n, 0.01), left = total - hit.t;
  if (left < 0.05) return [[0, hit.t, [...from], turn]];
  const next = cast(start, out, left), run = next ? next.t : left;
  return [[0, hit.t, [...from], turn], [hit.t, hit.t + run, start, add(start, out, run)]];
}

/** GravNet's floor (m): the game lays it in cells to 6.15 m, over floor she could walk to from where it landed. */
export const NET = { fine: 0.1, reach: 6.1, step: 0.5, solid: 0.3, under: 0.1 };
/**
 * That floor: the spots reached from the middle in steps of 10 cm, no more than half a metre up or down at a step and not through anything
 * solid from 30 cm up. `ground(x, y)` and `blocked(x, y, over)` are the stage's. Under another floor (a bridge) the grid knows the upper one
 * only: the whole disc, at the net's own height. `reach`, `step`: another ability's (Gekko's Mosh Pit, Brimstone's Incendiary). `at(dx, dy)`: the height there or undefined; `toEdge(dx, dy)`: how far the net's edge is.
 */
export function netFloor(ground, blocked, at, reach = NET.reach, step = NET.step) {
  const heights = new Map([['0,0', at[2]]]), line = [[0, 0]], edge = [], under = ground(at[0], at[1]);
  const open = !Number.isFinite(under) || Math.abs(under - at[2]) > 1;
  for (let k = 0; k < line.length; k++) {
    const [i, j] = line[k], h = heights.get(`${i},${j}`);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, key = `${a},${b}`;
      if (heights.has(key) || Math.hypot(a, b) * NET.fine > reach) continue;
      const x = at[0] + a * NET.fine, y = at[1] + b * NET.fine, walked = open ? null : ground(x, y), z = open ? at[2] : Number.isFinite(walked) ? walked - NET.under : NaN;
      if (!open && (!Number.isFinite(z) || Math.abs(z - h) > step || blocked(x, y, NET.solid))) { edge.push([a * NET.fine, b * NET.fine]); continue; }
      heights.set(key, z); line.push([a, b]);
    }
  }
  return {
    at: (dx, dy) => heights.get(`${Math.round(dx / NET.fine)},${Math.round(dy / NET.fine)}`),
    toEdge: (dx, dy) => {
      let best = reach - Math.hypot(dx, dy);
      for (const [a, b] of edge) best = Math.min(best, Math.hypot(dx - a, dy - b) - NET.fine / 2);
      return Math.max(best, 0);
    },
  };
}
