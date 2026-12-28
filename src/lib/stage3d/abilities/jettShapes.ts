/**
 * Jett's Cloudburst in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "cloudburst"), made here from the bundle's own records. Checked against the
 * page's files of 301cef9d (checks/jett_shapes_vs_page.ts there):
 *
 *   cloudburst   Projectile_Wushu_4_Smoke: the ball, sampled every 8 to 16 ms, so where she bent it is in its samples; it stops at its
 *                `pop`. GameObject_Wushu_4_SmokeZone: the smoke, 65 cm off what the ball met, for three seconds.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres). Times are the bundle's. A bundle from before 0.9.0 has no heights: it gives no shapes, and
 * Jett stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, type KayoSide } from './kayoShapes.ts'
import { samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

export interface CloudburstShape {
  kind: 'cloudburst'
  /** The ball's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  launch: number
  landed: number
  /** The middle of the smoke. */
  at: Vec3
  close: number
  track: TrackRow[]
}
export type JettShape = CloudburstShape

/** Cloudburst's timings (ms), from the game files and the page's files of 301cef9d. */
export const JETT_TIMES = { smoke: 3000, gone: 3420, longest: 2000 } as const

const CLS = { ball: 'Projectile_Wushu_4_Smoke_C', zone: 'GameObject_Wushu_4_SmokeZone_C' } as const

/** Every Cloudburst of the match the 3D layer can draw, in time order. */
export function jettShapes(bundle: ReplayBundle): JettShape[] {
  const shapes: JettShape[] = []
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !isA(e, CLS.ball)) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity)
    const zoneAt = bundle.effects.findIndex(z => isA(z, CLS.zone) && z.owner === e.owner && z.z !== undefined && (e.pop ? Math.abs(z.start - e.pop[0]) <= 60 : z.start >= e.start && z.start <= e.start + JETT_TIMES.longest + 200))
    const zone = zoneAt < 0 ? null : bundle.effects[zoneAt], landed = zone?.start ?? e.pop?.[0] ?? Math.min(stop, e.start + JETT_TIMES.longest)
    if (landed <= e.start) return
    const samples = samplesOf(e, e.start, landed - 1).filter(s => Math.hypot(...s[2]) > 100)
    if (!samples.length || samples[0][0] > e.start) samples.unshift([e.start, spotOf(e), samples[0]?.[2] ?? [0, 0, 0]])
    const last = samples[samples.length - 1][1], spot: Vec3 = zone ? spotOf(zone) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : last
    shapes.push({
      kind: 'cloudburst', effect: index, effects: zone ? [index, zoneAt] : [index], from: e.start, until: Math.min(stop, landed + JETT_TIMES.gone), side: sideOf(bundle, e.owner),
      launch: e.start, landed, at: stagePoint(spot), close: zone?.end ?? landed + JETT_TIMES.smoke, track: track(samples),
    })
  })
  return shapes.sort((a, b) => a.from - b.from)
}
