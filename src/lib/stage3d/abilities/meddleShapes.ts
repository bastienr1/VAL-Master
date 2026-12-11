/**
 * Clove's Meddle in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shape the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "meddle"), made here
 * from the bundle's own records (reducer 0.9.0: the projectile's height, `flight` and `pop`), so the app and the
 * page draw the same:
 *
 *   meddle  Meddle (Projectile_Smonk_DecayNade): thrown, it can bounce off walls; its flight, bounces included,
 *           to where it lands on the floor (the explode indicator's spot and time, `pop`); it lies there 0.5 s
 *           (FuseTimer), then bursts as the projectile closes (GameObject_Smonk_Q_DecayExplosion, 4 m: Radius,
 *           whose actor lives 10 s: the decay it gives). Without `pop`, it lies at the burst's spot (or its last
 *           sample) from 0.5 s before the burst.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player). Points
 * are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100, metres). A bundle from
 * before 0.9.0 has no flights or heights: it gives no shapes, and Meddle stays the 2D symbol on the floor.
 * Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle } from '../../replayBundle.ts'
import { fillFlight, samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'
import type { CloveSide } from './cloveShapes.ts'

export interface MeddleShape {
  kind: 'meddle'
  /** The projectile's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws, the burst's too (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From the throw to the burst's last butterfly. */
  from: number
  until: number
  side: CloveSide
  launch: number
  /** When it came to rest on the floor, and where (the orb's centre). */
  landed: number
  at: Vec3
  /** When it burst: the projectile's end. */
  burst: number
  /** When the decay it gave ends (the burst's actor closes). */
  gone: number
  track: TrackRow[]
  /** How many replicated samples its flight was made from. */
  samples: number
}

/** Meddle's times (ms), from the game files: the fuse once it lies, the burst's actor's life, the burst's look. */
export const MEDDLE_TIMES = { fuseMs: 500, decayMs: 10000, burstLookMs: 2600 } as const

const CLS = { nade: 'Projectile_Smonk_DecayNade_C', burst: 'GameObject_Smonk_Q_DecayExplosion_C' } as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)

/** Every Meddle of the match the 3D layer can draw, in time order. */
export function meddleShapes(bundle: ReplayBundle): MeddleShape[] {
  const shapes: MeddleShape[] = []
  bundle.effects.forEach((nade, index) => {
    if (!isA(nade, CLS.nade) || nade.end === null || nade.z === undefined) return
    const end = nade.end
    const spawn: Vec3 = [nade.x, nade.y, nade.z]
    const samples = samplesOf(nade, nade.start, end)
    const burstIndex = bundle.effects.findIndex(e => isA(e, CLS.burst) && e.owner === nade.owner && Math.abs(e.start - end) <= 30)
    const burst = burstIndex >= 0 ? bundle.effects[burstIndex] : null
    let landed: number, atCm: Vec3
    if (nade.pop) {
      landed = nade.pop[0]
      atCm = [nade.pop[1], nade.pop[2], nade.pop[3]]
    } else {
      atCm = burst && burst.z !== undefined ? [burst.x, burst.y, burst.z] : samples.length ? samples[samples.length - 1][1] : spawn
      landed = end - MEDDLE_TIMES.fuseMs
    }
    landed = Math.min(Math.max(landed, nade.start), end)
    const legs: Sample[] = [[nade.start, spawn, samples.length ? samples[0][2] : [0, 0, 0]], ...samples.filter(s => s[0] > nade.start && s[0] < landed)]
    const team = bundle.players.find(p => p.subject === nade.owner)?.team
    const effects = [index]
    if (burstIndex >= 0) effects.push(burstIndex)
    shapes.push({
      kind: 'meddle', effect: index, effects, from: nade.start, until: end + MEDDLE_TIMES.burstLookMs,
      side: team === 'ENEMY' ? 'enemy' : 'ally', launch: nade.start, landed, at: stagePoint(atCm), burst: end,
      gone: burst?.end ?? end + MEDDLE_TIMES.decayMs, track: track(fillFlight(legs, landed, atCm, [0, 0, 0])), samples: samples.length,
    })
  })
  return shapes.sort((a, b) => a.from - b.from)
}
