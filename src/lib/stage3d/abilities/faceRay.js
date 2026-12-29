// Rays against the map's own faces (docs/plays-editor-v2.md §2.39), for what the game places by them: Deadlock's barrier nodes and the way of
// her Annihilation. Pure: the stage hands over the faces near a stretch of the ray, so a ray costs only what it passes.

/** How much of a ray is looked at in one go (m): it stops at the first stretch with a face in it. */
const STRETCH = 4;

/**
 * `cast(from, dir, most)`: the nearest face the ray meets within `most` metres, `{ t: how far, n: its normal, turned against the ray }`, or
 * null. `near(xa, xb, ya, yb, visit)` visits every triangle that reaches into an area (the place of its first corner in `idx`; more, or one
 * twice, does no harm).
 */
export function rayCaster(pos, idx, near) {
  return (from, dir, most) => {
    const L = Math.hypot(dir[0], dir[1], dir[2]) || 1, dx = dir[0] / L, dy = dir[1] / L, dz = dir[2] / L;
    let best = most, hit = -1;
    const meet = i => {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      const ux = pos[b] - ax, uy = pos[b + 1] - ay, uz = pos[b + 2] - az, vx = pos[c] - ax, vy = pos[c + 1] - ay, vz = pos[c + 2] - az;
      const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx, det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-9) return;
      const sx = from[0] - ax, sy = from[1] - ay, sz = from[2] - az, u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) return;
      const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) return;
      const t = (vx * qx + vy * qy + vz * qz) / det;
      if (t > 0.02 && t < best) { best = t; hit = i; }
    };
    for (let s = 0; s < best; s += STRETCH) {
      const e = Math.min(s + STRETCH, best), x1 = from[0] + dx * s, x2 = from[0] + dx * e, y1 = from[1] + dy * s, y2 = from[1] + dy * e;
      near(Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2), meet);
    }
    if (hit < 0) return null;
    const a = idx[hit] * 3, b = idx[hit + 1] * 3, c = idx[hit + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], size = Math.hypot(...n) || 1, turn = n[0] * dx + n[1] * dy + n[2] * dz > 0 ? -1 : 1;
    return { t: best, n: n.map(k => (k / size) * turn) };
  };
}
