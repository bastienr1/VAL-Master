// What the map decides of Neon's abilities (docs/plays-editor-v2.md §2.39): the match file says where Fast Lane begins, which way and how far
// its builder flew, not the points it set on the floor; nor where Overdrive's beam ends when it hits nobody. Checked against the 3D page's raw
// replay of dfe2c8b4 (C:\Claude-tools\map-3d\checks\neon_shapes_vs_page.ts). Pure.

/** The lane's points (m), 1.25 m apart: 5 cm over the floor under each; it ends where the floor does. */
export function lanePoints(ground, at, yaw, length) {
  const a = yaw * Math.PI / 180, out = []; let z = null;
  for (let i = 0; i * 1.25 <= length + 0.01; i++) {
    const x = at[0] + Math.sin(a) * i * 1.25, y = at[1] + Math.cos(a) * i * 1.25, h = ground(x, y);
    out.push([x, y, Number.isFinite(h) ? h : null]);
  }
  while (out.length > 2 && out[out.length - 1][2] === null) out.pop();
  z = out.find(p => p[2] !== null)?.[2] ?? at[2] - 1.7;
  return out.map(([x, y, h]) => [x, y, z = h ?? z]);
}

/** Which way an aim looks, on the stage's axes, from Unreal's degrees. */
export function aimWay(yaw, pitch) {
  const a = yaw * Math.PI / 180, e = pitch * Math.PI / 180;
  return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)];
}
