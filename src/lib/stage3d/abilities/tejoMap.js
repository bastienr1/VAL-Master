// What the map decides of Tejo's abilities (docs/plays-editor-v2.md §2.40): the match file has where Armageddon's strip starts and which way it
// runs, and the height of only some of its sixteen steps; and not whom the Stealth Drone's pulse suppressed: who has a wall in between is not. Checked against the 3D page's raw replay of 0f3f6aa8
// (C:\Claude-tools\map-3d\checks\tejo_shapes_vs_page.ts). Pure.

/** Whether nothing stands between the pulse's middle and a player's head or middle, where they were as the front reached them. */
export function inSight(ray, at, hold) {
  const q = hold.path.find(r => r[0] >= hold.from) ?? hold.path[hold.path.length - 1]; if (!q) return false;
  return [0.7, 0].some(up => {
    const from = [at[0], at[1], at[2] + 0.5], d = [q[1] - from[0], q[2] - from[1], q[3] + up - from[2]], far = Math.hypot(...d); if (far < 0.5) return true;
    const hit = ray(from, d.map(v => v / far), far); return !hit || hit.t >= far - 0.3;
  });
}

/** The floor's height (m) at each step: the file's own where it has one, else the map's under the step's middle, as long as that is at most
 *  1.4 m off the last step's (a roof or a pit is not the floor it runs on). */
export function stepHeights(ground, at, yaw, steps) {
  const a = yaw * Math.PI / 180; let last = at[2] - 0.3;
  return steps.map(({ z }, n) => {
    const h = z ?? ground(at[0] + Math.sin(a) * (1 + 2 * n), at[1] + Math.cos(a) * (1 + 2 * n));
    if (Number.isFinite(h) && (z !== null || Math.abs(h - last) < 1.4)) last = h;
    return last;
  });
}
