// What the map decides of Vyse's abilities (docs/plays-editor-v2.md §2.44): the match file has the point Shear's bolt hit, not where its line
// ends; where Arc Rose came out, not where the bolt went into the wall; and not which floor Razorvine's vines cover. Checked against the 3D
// page's raw replay of f3818694 (C:\Claude-tools\map-3d\checks\vyse_shapes_vs_page.ts). Pure.
import { fireCells } from './brimstoneMap.js';

/** The vines (m): how far they run and the highest step they take (not up a crate). Shear: its longest line. */
export const VINES = { reach: 5.9, step: 0.35 }, LINE = { most: 12, near: 0.5 };

/** The vines' cells, [0, corners], as the page has them: squares of 1.6 m round the trap, each only as far as `floor` (netFloor's) goes. */
export const vineCells = (floor, at) => fireCells(floor, at, VINES.reach);

/** Shear's line: from the foot of the wall she hit, straight away from that wall, to the next one (12 m at most). Fills in `at` and `far`. */
export function shearLine(ray, shape) {
  const { hit } = shape; let dir = null;
  if (shape.yaw !== null) { const a = shape.yaw * Math.PI / 180; dir = [Math.sin(a), Math.cos(a), 0]; } else {
    // (which way that wall faces: the nearest face round the point)
    let best = LINE.near;
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * 2 * Math.PI, h = ray(hit, [Math.sin(a), Math.cos(a), 0], LINE.near);
      if (h && h.t < best && Math.abs(h.n[2]) < 0.7) { const n = Math.hypot(h.n[0], h.n[1]); best = h.t; dir = [h.n[0] / n, h.n[1] / n, 0]; }
    }
  }
  if (!dir) return;
  const out = [hit[0] + dir[0] * 0.06, hit[1] + dir[1] * 0.06, hit[2]], back = ray(out, [-dir[0], -dir[1], 0], LINE.near), down = ray(out, [0, 0, -1], 8);
  if (shape.wall === null) { const b = back ? back.t : 0.1; shape.at = [out[0] - dir[0] * b, out[1] - dir[1] * b, down ? hit[2] - down.t : hit[2]]; }
  // (over whatever lies on the floor: a kerb does not end it, unless there is nothing behind it to stand on)
  const from = up => [shape.at[0] + dir[0] * 0.06, shape.at[1] + dir[1] * 0.06, shape.at[2] + up], end = ray(from(0.5), dir, LINE.most - 0.06), kerb = end ? null : ray(from(0.3), dir, LINE.most - 0.06);
  const past = kerb && ray([0, 1, 2].map(k => from(0.8)[k] + dir[k] * (kerb.t + 0.6)), [0, 0, -1], 2.8), last = end || (kerb && !past ? kerb : null), long = last ? last.t + 0.06 : LINE.most;
  shape.far = [shape.at[0] + dir[0] * long, shape.at[1] + dir[1] * long, shape.at[2]];
}

/** Where the bolt went into a wall to come out on the other side, or null when it only stuck to the first one. */
export function roseEntry(ray, hand, at) {
  if (!hand) return null;
  const d = [at[0] - hand[0], at[1] - hand[1], at[2] - hand[2]], far = Math.hypot(...d); if (far < 0.5) return null;
  const v = d.map(k => k / far), hit = ray(hand, v, far);
  return hit && hit.t < far - 0.25 ? [hand[0] + v[0] * hit.t, hand[1] + v[1] * hit.t, hand[2] + v[2] * hit.t] : null;
}
