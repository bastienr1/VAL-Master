/**
 * A callout's grid as triangles on the real floor (docs/plays-editor-v2.md
 * §2.40): the lines as flat ribbons that follow the map's surface, the fill as
 * strips between them. Pure: metres in, arrays out, so `node --test` covers it;
 * `zoneLayer.js` draws them.
 */

import { gridLines, insideLoops, spansAt } from '../calloutZones.ts'

type Point = [number, number]

export interface ZoneMesh {
  /** The ribbons' middles (x, y, z), `side` how far each corner stands off it in line widths, and the triangles. */
  lines: { position: Float32Array; side: Float32Array; index: Uint32Array }
  fill: { position: Float32Array; index: Uint32Array }
}

/** How finely the lines and the fill follow the floor (m). */
const SAMPLE = 0.25
/** Over the floor they lie on (m): the fill under the lines. */
const FILL_UP = 0.05
const LINE_UP = 0.08
/** What stands out of the floor by more than `PEAK` (m) over less than twice `PEAK_REACH` (m) is not floor: a crate, a lamp, a ledge. */
const PEAK_REACH = 1.5
const PEAK = 0.9
/** The outline's width, in grid lines. */
const OUTLINE = 1.8

/**
 * The map's surface seen from above, every quarter metre: the highest face that lies flat enough to stand
 * on and is no higher than `cut` there (what the slicer leaves). From the map's own triangles, as the pack's
 * walked heights know one storey only (Ascent's A Rafters over A Site). Within `box`, or everywhere. Null where
 * no such face is.
 */
export function surfaceField(
  position: ArrayLike<number>,
  index: ArrayLike<number>,
  cut: (x: number, y: number) => number,
  box?: readonly [x0: number, y0: number, x1: number, y1: number],
): (x: number, y: number) => number | null {
  let [x0, y0, x1, y1] = box ?? [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; !box && i < position.length; i += 3) {
    x0 = Math.min(x0, position[i])
    x1 = Math.max(x1, position[i])
    y0 = Math.min(y0, position[i + 1])
    y1 = Math.max(y1, position[i + 1])
  }
  if (!(x1 >= x0)) return () => null
  const w = Math.floor((x1 - x0) / SAMPLE) + 1
  const h = Math.floor((y1 - y0) / SAMPLE) + 1
  const top = new Float32Array(w * h).fill(-Infinity)
  const limit = new Float32Array(w * h)
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) limit[r * w + c] = cut(x0 + c * SAMPLE, y0 + r * SAMPLE) + 0.02
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, d] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
    const ax = position[a], ay = position[a + 1], az = position[a + 2]
    const bx = position[b], by = position[b + 1], bz = position[b + 2]
    const dx = position[d], dy = position[d + 1], dz = position[d + 2]
    const c0 = Math.max(0, Math.ceil((Math.min(ax, bx, dx) - x0) / SAMPLE))
    const c1 = Math.min(w - 1, Math.floor((Math.max(ax, bx, dx) - x0) / SAMPLE))
    if (c1 < c0) continue
    const r0 = Math.max(0, Math.ceil((Math.min(ay, by, dy) - y0) / SAMPLE))
    const r1 = Math.min(h - 1, Math.floor((Math.max(ay, by, dy) - y0) / SAMPLE))
    if (r1 < r0) continue
    // Its normal: up or down alike, as the map's faces are drawn from both sides; a wall is left out.
    const nx = (by - ay) * (dz - az) - (bz - az) * (dy - ay)
    const ny = (bz - az) * (dx - ax) - (bx - ax) * (dz - az)
    const nz = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    if (!(Math.abs(nz) > 0.6 * Math.hypot(nx, ny, nz))) continue
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const x = x0 + c * SAMPLE
      const y = y0 + r * SAMPLE
      const u = ((bx - x) * (dy - y) - (by - y) * (dx - x)) / nz
      const v = ((dx - x) * (ay - y) - (dy - y) * (ax - x)) / nz
      const t = 1 - u - v
      if (u < -1e-6 || v < -1e-6 || t < -1e-6) continue
      const z = u * az + v * bz + t * dz
      const at = r * w + c
      if (z > top[at] && z <= limit[at]) top[at] = z
    }
  }
  return (x, y) => {
    const c = Math.round((x - x0) / SAMPLE)
    const r = Math.round((y - y0) / SAMPLE)
    const z = c >= 0 && c < w && r >= 0 && r < h ? top[r * w + c] : -Infinity
    return z > -Infinity ? z : null
  }
}

/** The lowest (`pick` Math.min) or highest (Math.max) height within `reach` samples, along rows then columns. */
function within(z: Float32Array, w: number, h: number, reach: number, pick: (a: number, b: number) => number): Float32Array {
  const rows = new Float32Array(z.length)
  const out = new Float32Array(z.length)
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let v = z[r * w + c]
    for (let k = Math.max(0, c - reach); k <= Math.min(w - 1, c + reach); k++) v = pick(v, z[r * w + k])
    rows[r * w + c] = v
  }
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let v = rows[r * w + c]
    for (let k = Math.max(0, r - reach); k <= Math.min(h - 1, r + reach); k++) v = pick(v, rows[k * w + c])
    out[r * w + c] = v
  }
  return out
}

/**
 * The floor's height anywhere in the box: `ground` every quarter metre, where it has none the
 * height nearest by, narrow peaks taken down to the floor round them, and smooth between. 0 when there is no
 * floor at all.
 */
export function floorField(x0: number, y0: number, x1: number, y1: number, ground: (x: number, y: number) => number | null) {
  const w = Math.max(2, Math.ceil((x1 - x0) / SAMPLE) + 1)
  const h = Math.max(2, Math.ceil((y1 - y0) / SAMPLE) + 1)
  const z = new Float32Array(w * h).fill(NaN)
  let edge: number[] = []
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const g = ground(x0 + c * SAMPLE, y0 + r * SAMPLE)
    if (g === null || !Number.isFinite(g)) continue
    z[r * w + c] = g
    edge.push(r * w + c)
  }
  if (edge.length === 0) z.fill(0)
  while (edge.length > 0) {
    const next: number[] = []
    for (const i of edge) {
      const c = i % w
      for (const j of [c > 0 ? i - 1 : -1, c < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= z.length || !Number.isNaN(z[j])) continue
        z[j] = z[i]
        next.push(j)
      }
    }
    edge = next
  }
  const reach = Math.round(PEAK_REACH / SAMPLE)
  const level = within(within(z, w, h, reach, Math.min), w, h, reach, Math.max)
  for (let i = 0; i < z.length; i++) if (z[i] - level[i] > PEAK) z[i] = level[i]
  return (x: number, y: number): number => {
    const fx = Math.min(Math.max((x - x0) / SAMPLE, 0), w - 1.001)
    const fy = Math.min(Math.max((y - y0) / SAMPLE, 0), h - 1.001)
    const c = Math.floor(fx)
    const r = Math.floor(fy)
    const i = r * w + c
    const a = fx - c
    const b = fy - r
    return (z[i] * (1 - a) + z[i + 1] * a) * (1 - b) + (z[i + w] * (1 - a) + z[i + w + 1] * a) * b
  }
}

/** The grid of one zone, its outline in metres: squares of `step` metres counted from (0, 0). */
export function zoneMesh(loops: readonly (readonly Point[])[], step: number, ground: (x: number, y: number) => number | null): ZoneMesh {
  const xs = loops.flatMap(l => l.map(p => p[0]))
  const ys = loops.flatMap(l => l.map(p => p[1]))
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  // Only the zone's own floor counts: the one beside it may be a storey lower.
  const height = floorField(x0, y0, x1, y1, (x, y) => (insideLoops(loops, x, y) ? ground(x, y) : null))

  const position: number[] = []
  const side: number[] = []
  const index: number[] = []
  /** A ribbon from a to b: its corners `left` and `right` line widths off it, run on past its ends by `on` widths. */
  const ribbon = (a: Point, b: Point, left: number, right: number, on: Point) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (!(length > 1e-6)) return
    const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    const n = Math.max(1, Math.ceil(length / SAMPLE))
    const first = position.length / 3
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n
      const y = a[1] + ((b[1] - a[1]) * i) / n
      const past = i === 0 ? -on[0] : i === n ? on[1] : 0
      for (const off of [left, right]) {
        position.push(x, y, height(x, y) + LINE_UP)
        side.push(-along[1] * off + along[0] * past, along[0] * off + along[1] * past, 0)
      }
      if (i > 0) {
        const at = first + i * 2
        index.push(at - 2, at - 1, at, at - 1, at + 1, at)
      }
    }
  }
  for (const [a, b] of gridLines(loops, [step, step], [0, 0])) ribbon(a, b, 0.5, -0.5, [0, 0])
  // The outline lies wholly inside the zone, so a wall never covers half of it and two zones' show side by side.
  for (const loop of loops) {
    const corners = loop.filter((p, i) => Math.hypot(p[0] - loop[(i + 1) % loop.length][0], p[1] - loop[(i + 1) % loop.length][1]) > 1e-6)
    if (corners.length < 3) continue
    const at = (i: number) => corners[(i + corners.length) % corners.length]
    // Which side of an edge is the zone's: read a little off the longest one's middle.
    let long = 0
    const len = (i: number) => Math.hypot(at(i + 1)[0] - at(i)[0], at(i + 1)[1] - at(i)[1])
    for (let i = 1; i < corners.length; i++) if (len(i) > len(long)) long = i
    const [p, q] = [at(long), at(long + 1)]
    const l = len(long)
    const inward = insideLoops(loops, (p[0] + q[0]) / 2 - ((q[1] - p[1]) / l) * 0.01, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / l) * 0.01) ? 1 : -1
    /** Past a corner that turns away from the zone the ribbon runs on, so the two meet. */
    const on = (i: number) => {
      const [a, b, c] = [at(i - 1), at(i), at(i + 1)]
      const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      return turn * inward < 0 ? OUTLINE : 0
    }
    corners.forEach((a, i) => ribbon(a, at(i + 1), inward * OUTLINE, 0, [on(i), on(i + 1)]))
  }

  const fill: number[] = []
  const faces: number[] = []
  for (let y = y0; y < y1 - 1e-6; y += SAMPLE) {
    const top = Math.min(y + SAMPLE, y1)
    for (const [from, to] of spansAt(loops, 1, (y + top) / 2)) {
      const n = Math.max(1, Math.ceil((to - from) / (SAMPLE * 2)))
      const first = fill.length / 3
      for (let i = 0; i <= n; i++) {
        const x = from + ((to - from) * i) / n
        fill.push(x, y, height(x, y) + FILL_UP, x, top, height(x, top) + FILL_UP)
        if (i > 0) {
          const at = first + i * 2
          faces.push(at - 2, at, at - 1, at - 1, at, at + 1)
        }
      }
    }
  }
  return {
    lines: { position: new Float32Array(position), side: new Float32Array(side), index: new Uint32Array(index) },
    fill: { position: new Float32Array(fill), index: new Uint32Array(faces) },
  }
}

/**
 * The floor under a line of sight, given the points where it passes `high` and `low` metres: from above, the
 * first point at or under the floor, and the floor's height there. Null when it meets none.
 */
export function floorAlong(from: Point, to: Point, high: number, low: number, ground: (x: number, y: number) => number | null): { at: Point; height: number } | null {
  const n = Math.max(8, Math.ceil(Math.max(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.15, (high - low) / 0.25)))
  for (let i = 0; i <= n; i++) {
    const f = i / n
    const x = from[0] + (to[0] - from[0]) * f
    const y = from[1] + (to[1] - from[1]) * f
    const g = ground(x, y)
    if (g !== null && high + (low - high) * f <= g) return { at: [x, y], height: g }
  }
  return null
}
