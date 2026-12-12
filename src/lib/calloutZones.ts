/**
 * The floor each callout covers (docs/plays-editor-v2.md §2.40): what the
 * Strategizer's Callout grid tool picks and fills. The outlines come from the
 * game's own callout volumes, the ones that name the spot under its minimap,
 * cut to the playable floor: `public/callouts/<map uuid>.json`, made outside
 * the app by `VAL_REPLAY_HOME/mapbake/callout_zones.py`. Callouts one above
 * the other (Ascent's A Rafters over A Site) overlap.
 *
 * Pure: image units in, image units out, so `node --test` covers it.
 */

import type { MapTransform } from './replayScene.ts'

type Point = [number, number]

export interface CalloutZone {
  /** The callout as the app names it: "A Site". */
  name: string
  /** The floor it covers, in square metres. */
  m2: number
  /** Its outline in image units, each loop closed; a loop inside another is a hole. */
  loops: Point[][]
  /** The game's own volumes: they tell which of two storeys a spot is on. */
  rooms: ZoneRoom[]
}

/** One volume of a callout: its footprint in image units, its lowest and highest metre. */
export type ZoneRoom = [outline: Point[], low: number, top: number]

/** The side of a grid square, in metres. */
export const ZONE_GRID_M = 2.5

/** A new grid's colour until another is picked. */
export const ZONE_COLOR = '#FF6BD6'

export const calloutZonesUrl = (mapUuid: string) => `/callouts/${mapUuid.toLowerCase()}.json`

const isPoint = (p: unknown): p is Point => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && Number.isFinite(n))

const isRoom = (r: unknown): r is ZoneRoom =>
  Array.isArray(r) && r.length === 3 && Array.isArray(r[0]) && r[0].length >= 3 && r[0].every(isPoint) && Number.isFinite(r[1]) && Number.isFinite(r[2])

/** The zones of a map's file; anything malformed is left out. */
export function parseCalloutZones(raw: unknown): CalloutZone[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((z: unknown): CalloutZone[] => {
    if (typeof z !== 'object' || z === null) return []
    const { name, m2, loops, rooms } = z as Record<string, unknown>
    if (typeof name !== 'string' || !name.trim() || typeof m2 !== 'number' || !Array.isArray(loops)) return []
    const kept = loops.filter((l): l is Point[] => Array.isArray(l) && l.length >= 3 && l.every(isPoint))
    return kept.length > 0 ? [{ name: name.trim(), m2, loops: kept, rooms: Array.isArray(rooms) ? rooms.filter(isRoom) : [] }] : []
  })
}

/** The zone of that callout, its name matched without case. */
export function findZone(zones: readonly CalloutZone[], callout: string): CalloutZone | null {
  const key = callout.trim().toLowerCase()
  return zones.find(z => z.name.toLowerCase() === key) ?? null
}

/** Whether a point is inside the loops (even-odd, so holes are out). */
export function insideLoops(loops: readonly (readonly Point[])[], x: number, y: number): boolean {
  let inside = false
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [ax, ay] = loop[i]
      const [bx, by] = loop[j]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
    }
  }
  return inside
}

/** A floor a little under its volume still belongs to it (m). */
const SILL = 0.5

/** The highest a callout reaches over a point (m): the floor above belongs to another. Infinity where no volume says. */
export function roomTop(rooms: readonly ZoneRoom[], x: number, y: number): number {
  let top = -Infinity
  for (const [outline, , high] of rooms) if (high > top && insideLoops([outline], x, y)) top = high
  return top > -Infinity ? top : Infinity
}

/**
 * The zone under an image point. Of callouts one above the other the one on the storey at `height` (m), and
 * without a height (the flat map) the smallest, so each can still be picked.
 */
export function zoneAt(zones: readonly CalloutZone[], u: number, v: number, height: number | null = null): CalloutZone | null {
  let best: CalloutZone | null = null
  let bestOn = false
  for (const zone of zones) {
    if (!insideLoops(zone.loops, u, v)) continue
    const on = height !== null && zone.rooms.some(([outline, low, top]) => height >= low - SILL && height <= top && insideLoops([outline], u, v))
    if (best && (on === bestOn ? zone.m2 >= best.m2 : bestOn)) continue
    best = zone
    bestOn = on
  }
  return best
}

/** Where a straight line at `at` on one axis runs inside the loops: pairs of the other axis, in order. */
export function spansAt(loops: readonly (readonly Point[])[], axis: 0 | 1, at: number): Point[] {
  const other = axis === 0 ? 1 : 0
  const hits: number[] = []
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const a = loop[i]
      const b = loop[j]
      // Half-open, so a corner on the line counts once and an edge along it not at all.
      if (a[axis] > at !== b[axis] > at) hits.push(a[other] + ((b[other] - a[other]) * (at - a[axis])) / (b[axis] - a[axis]))
    }
  }
  hits.sort((p, q) => p - q)
  const spans: Point[] = []
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > 1e-9) spans.push([hits[i], hits[i + 1]])
  return spans
}

/**
 * The grid's lines inside the loops, on both axes: every `step` from `origin`,
 * so two zones side by side share one grid. Each is [from, to].
 */
export function gridLines(loops: readonly (readonly Point[])[], step: Point, origin: Point): [Point, Point][] {
  const lines: [Point, Point][] = []
  for (const axis of [0, 1] as const) {
    const size = Math.abs(step[axis])
    if (!(size > 0)) continue
    let low = Infinity
    let high = -Infinity
    for (const loop of loops) for (const p of loop) {
      low = Math.min(low, p[axis])
      high = Math.max(high, p[axis])
    }
    if (!(high > low)) continue
    for (let k = Math.ceil((low - origin[axis]) / size); ; k++) {
      const at = origin[axis] + k * size
      if (!(at < high)) break
      for (const [from, to] of spansAt(loops, axis, at)) lines.push(axis === 0 ? [[at, from], [at, to]] : [[from, at], [to, at]])
    }
  }
  return lines
}

/** A zone's grid in image units: `ZONE_GRID_M` squares counted from the world's origin. */
export function zoneGrid(zone: CalloutZone, transform: MapTransform): [Point, Point][] {
  const cm = ZONE_GRID_M * 100
  return gridLines(
    zone.loops,
    [cm * transform.xMultiplier, cm * transform.yMultiplier],
    [transform.xScalarToAdd, transform.yScalarToAdd],
  )
}

/** A spot inside the loops to write the name on: the middle of the widest stretch, among rows near the middle first. */
export function zoneLabelPoint(zone: CalloutZone): Point {
  const ys = zone.loops.flatMap(l => l.map(p => p[1]))
  const top = Math.min(...ys)
  const height = Math.max(...ys) - top
  let best: Point = zone.loops[0][0]
  let score = -Infinity
  for (let i = 1; i < 12; i++) {
    const y = top + (height * i) / 12
    for (const [from, to] of spansAt(zone.loops, 1, y)) {
      const s = to - from - Math.abs(i - 6) * 0.1 * height
      if (s > score) {
        score = s
        best = [(from + to) / 2, y]
      }
    }
  }
  return best
}
