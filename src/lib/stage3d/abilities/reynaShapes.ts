/**
 * Reyna's Leer in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shape the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "leer"), made here
 * from the bundle's own records, so the app and the page draw the same:
 *
 *   leer   the eye's flight (Projectile_Vampire_4_NearsightAoE: straight ahead, up to 10 m), then where it
 *          hangs (GameObject_Vampire_4_NearsightAOE_Source, born as the eye stops) from when to when. Without
 *          its source it hangs where the flight ended, for the game's 2 s.
 *
 * The flight is a cubic through the eye's spawn and each replicated sample with their velocities, every 10 ms,
 * ending still where it hangs, as the exporter fills it (no gravity: the eye flies straight). Points are on the
 * stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100). The eye looks the same to both
 * teams, so a Leer has no side. A bundle from before 0.9.0 has no heights: it gives no shapes, and Leer stays
 * the 2D symbol. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

export interface LeerShape {
  kind: 'leer'
  /** The eye's effect index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (its 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From the throw to the end of its death poof. */
  from: number
  until: number
  launch: number
  /** Born where it stopped. */
  open: number
  /** Gone (its time up, or shot). */
  close: number
  at: Vec3
  track: TrackRow[]
}
export type ReynaShape = LeerShape

/** How long a Leer hangs when the bundle has no source for it (ms), and how long its death poof lasts. */
export const LEER_LIFE_MS = 2000
export const LEER_DEATH_MS = 300

const CLS = {
  eye: 'Projectile_Vampire_4_NearsightAoE_C',
  source: 'GameObject_Vampire_4_NearsightAOE_Source_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)

/** The ms between the points of a flight. */
const STEP = 10
const lerp = (a: number, b: number, f: number) => a + (b - a) * f

/** A cubic through each pair of legs with their velocities, every STEP ms (the exporter's Leer flight). */
function straightFlight(legs: Sample[]): Sample[] {
  const points: Sample[] = []
  for (let i = 0; i + 1 < legs.length; i++) {
    const [t0, p0, v0] = legs[i]
    const [t1, p1, v1] = legs[i + 1]
    const d = (t1 - t0) / 1000
    if (d <= 0) continue
    for (let t = Math.ceil(t0 / STEP) * STEP; t < t1; t += STEP) {
      const f = (t - t0) / 1000 / d
      const h00 = 2 * f ** 3 - 3 * f ** 2 + 1, h10 = f ** 3 - 2 * f ** 2 + f, h01 = -2 * f ** 3 + 3 * f ** 2, h11 = f ** 3 - f ** 2
      points.push([
        t,
        [0, 1, 2].map(k => h00 * p0[k] + h10 * d * v0[k] + h01 * p1[k] + h11 * d * v1[k]) as Vec3,
        [0, 1, 2].map(k => lerp(v0[k], v1[k], f)) as Vec3,
      ])
    }
  }
  return points
}

/** One Leer: the eye's flight, then where and how long it hangs; null when the bundle cannot place it. */
function leerShape(bundle: ReplayBundle, index: number): LeerShape | null {
  const eye = bundle.effects[index]
  if (eye.end === null || eye.z === undefined) return null
  const end = eye.end
  const samples = samplesOf(eye, eye.start, end)
  const sourceIndex = bundle.effects.findIndex(
    (e: ReplayEffect) => isA(e, CLS.source) && e.owner === eye.owner && Math.abs(e.start - end) <= 30 && e.z !== undefined,
  )
  const source = sourceIndex >= 0 ? bundle.effects[sourceIndex] : null
  const stop: Vec3 | null = source ? [source.x, source.y, source.z!] : samples.length ? samples[samples.length - 1][1] : null
  if (!stop) return null
  const legs: Sample[] = [[eye.start, [eye.x, eye.y, eye.z], samples.length ? samples[0][2] : [0, 0, 0]], ...samples.filter(s => s[0] > eye.start)]
  const points = straightFlight([...legs, [end, stop, [0, 0, 0]]])
  if (points.length) points.push([end, stop, points[points.length - 1][2]])
  const open = source ? source.start : end
  const close = source ? (source.end ?? source.start + LEER_LIFE_MS) : end + LEER_LIFE_MS
  return {
    kind: 'leer', effect: index, effects: sourceIndex >= 0 ? [index, sourceIndex] : [index],
    from: eye.start, until: close + LEER_DEATH_MS,
    launch: eye.start, open, close, at: stagePoint(stop), track: track(points),
  }
}

/** Every Leer of the match the 3D layer can draw, in time order. */
export function reynaShapes(bundle: ReplayBundle): ReynaShape[] {
  const shapes: ReynaShape[] = []
  bundle.effects.forEach((effect, index) => {
    if (!isA(effect, CLS.eye)) return
    const shape = leerShape(bundle, index)
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
