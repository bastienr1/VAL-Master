/**
 * Clove's Ruse in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shape the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "smoke"), made here
 * from the bundle's own records, so the app and the page draw the same:
 *
 *   ruse    Ruse: the sphere's centre (where its actor appeared, GameObject_Smonk_NewSmoke, or its _PDS
 *           child for one cast after Clove's death), and when it appeared; its timeline is the game's
 *           (RUSE in clove.js): 1.0 s coming in, 13.5 s up (5.5 s after death), 0.5 s going.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player). A
 * Ruse cast after death has no owner in the replay: its Clove (a player who owns a Ruse cast alive) is the
 * one who is dead when it appears (died this round, before it); when both Cloves are, the one whose E cast
 * is nearest its start, within 1.5 s (the cast comes between 0.55 s before and 1.0 s after). In the
 * replays so far 226 of 253 such smokes have one Clove dead then, the other 27 both. The nearest cast
 * alone is not enough: in 2de69be2 round 1 the living Clove cast 0.15 s from the dead one's Ruse. The page
 * leaves these without a side and draws them as the ally's; here they take their Clove's.
 *
 * Points are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100). A bundle
 * from before 0.9.0 has no heights and gives no shapes. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { stagePoint, type Vec3 } from './razeShapes.ts'

export type CloveSide = 'ally' | 'enemy'
/** Cast alive, or after Clove's death (the smoke's _PDS child: shorter, and darker). */
export type RuseCast = 'alive' | 'dead'

export interface RuseShape {
  kind: 'ruse'
  /** The smoke's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (its 2D symbol is not drawn while the 3D layer draws it). */
  effects: number[]
  from: number
  until: number
  side: CloveSide
  cast: RuseCast
  /** When its actor appeared: the smoke's clock starts here. */
  open: number
  /** When its actor closed (null when the replay never says). */
  close: number | null
  /** The sphere's centre, as high as its actor appeared. */
  centre: Vec3
}
export type CloveShape = RuseShape

/**
 * A Ruse's whole life after its actor appears (ms): 1.0 s coming in, its duration, 0.5 s going
 * (GameObject_Smonk_NewSmoke: SmokeDelayTime 1.0, SmokeDuration 13.5, _PDS 5.5; the parent's contract
 * 0.5). The actors in the replays live 15.0 s and 7.0 s.
 */
export const RUSE_LIFE_MS = { alive: 15000, dead: 7000 } as const
/** How far from a Ruse cast after death its Clove's E cast may be (ms). */
const AFTER_DEATH_CAST_MS = 1500

const CLS = { alive: 'GameObject_Smonk_NewSmoke_C', dead: 'GameObject_Smonk_NewSmoke_PDS_C' } as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)

function sideOf(bundle: ReplayBundle, subject: string | null): CloveSide {
  return bundle.players.find(p => p.subject === subject)?.team === 'ENEMY' ? 'enemy' : 'ally'
}

/** The Clove who cast a Ruse after death: the one dead then, else (both dead) the one whose E cast is nearest. */
function deadCaster(bundle: ReplayBundle, smoke: ReplayEffect, cloves: ReadonlySet<string>): string | null {
  let roundStart = -Infinity
  for (const r of bundle.rounds ?? []) if (r.buyStartMs <= smoke.start && r.buyStartMs > roundStart) roundStart = r.buyStartMs
  const dead = new Set<string>()
  for (const k of bundle.kills ?? []) {
    if (k.victim && cloves.has(k.victim) && k.t >= roundStart && k.t <= smoke.start) dead.add(k.victim)
  }
  const who = dead.size ? dead : cloves
  if (who.size === 1) return [...who][0]
  let best: string | null = null, gap = Infinity
  for (const cast of bundle.casts) {
    if (cast.slot !== 'E' || !who.has(cast.player)) continue
    const d = Math.abs(cast.t - smoke.start)
    if (d <= AFTER_DEATH_CAST_MS && d < gap) { best = cast.player; gap = d }
  }
  return best
}

/** Every Ruse of the match the 3D layer can draw, in time order. */
export function cloveShapes(bundle: ReplayBundle): CloveShape[] {
  const cloves = new Set<string>()
  for (const e of bundle.effects) if (isA(e, CLS.alive) && e.owner) cloves.add(e.owner)
  const shapes: CloveShape[] = []
  bundle.effects.forEach((smoke, index) => {
    const cast: RuseCast | null = isA(smoke, CLS.alive) ? 'alive' : isA(smoke, CLS.dead) ? 'dead' : null
    if (!cast || smoke.z === undefined) return
    const owner = cast === 'alive' ? smoke.owner : smoke.owner ?? deadCaster(bundle, smoke, cloves)
    shapes.push({
      kind: 'ruse', effect: index, effects: [index], from: smoke.start, until: smoke.start + RUSE_LIFE_MS[cast],
      side: sideOf(bundle, owner), cast, open: smoke.start, close: smoke.end,
      centre: stagePoint([smoke.x, smoke.y, smoke.z]),
    })
  })
  return shapes.sort((a, b) => a.from - b.from)
}
