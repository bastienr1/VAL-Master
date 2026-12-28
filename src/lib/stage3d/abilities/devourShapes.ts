/**
 * Reyna's Devour in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shape the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "devour"), made here from the bundle's own records, so the app and the page
 * draw the same:
 *
 *   devour  a soul orb (GameObject_Vampire_Q_Heal_HealPool), where an enemy she had just hurt died. It waits 3 s. Her Q cast in that
 *           time drains it (`use`): +50 health over 3 s, and it closes when it is dry, when she stops, or when she dies. Without one it
 *           either runs out by itself (`expired`: 3 s old at its end) or her Dismiss took it. Of two orbs up at the cast she drains the
 *           one she looks at. In her ultimate the drain starts by itself (its own actor, HealPool_AutoActivate): `auto`, no orb.
 *
 * `path` is Reyna's middle while it drains, [t, x, y, z] on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z /
 * 100, metres). Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Times are the bundle's. A bundle from
 * before 0.9.0 has no heights: it gives no shapes, and Devour stays the 2D symbol. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { isA, sideOf, spotOf, wayOf, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { rowsOf } from './omenShapes.ts'
import { stagePoint, type Vec3 } from './razeShapes.ts'

export interface DevourShape {
  kind: 'devour'
  /** The orb's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (its 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From the kill to the last ember of its burst. */
  from: number
  until: number
  side: KayoSide
  born: number
  /** When she starts to drain it; null when she never does. */
  use: number | null
  /** The orb's end. */
  end: number
  /** Her ultimate's own drain: no orb. */
  auto: boolean
  /** It ran out unused. */
  expired: boolean
  at: Vec3
  path: KayoPath
}

/** How long an orb waits, how old at its end counts as run out, how long its burst's embers last (ms). */
export const DEVOUR_TIMES = { life: 3000, spent: 2900, burst: 1000 } as const

const POOL = /(^|\.)GameObject_Vampire_Q_Heal_HealPool(_\w+)?_C$/
const AUTO = 'GameObject_Vampire_Q_Heal_HealPool_AutoActivate_C'

/** Reyna's turn (degrees, 0 to 180) from where she looks at `t` to a spot. */
function turnTo(bundle: ReplayBundle, who: string, t: number, e: ReplayEffect): number {
  const rows = bundle.tracks.byPlayer[who] ?? []
  let near = rows[0]
  for (const row of rows) if (Math.abs(row[0] - t) < Math.abs(near[0] - t)) near = row
  if (!near) return 180
  const to = (Math.atan2(e.y - near[2], e.x - near[1]) * 180) / Math.PI
  return Math.abs(((((to - near[3]) % 360) + 540) % 360) - 180)
}

/** Every Devour of the match the 3D layer can draw, in time order. */
export function devourShapes(bundle: ReplayBundle): DevourShape[] {
  const orbs = bundle.effects.map((e, index) => ({ e, index })).filter(({ e }) => POOL.test(e.cls) && e.z !== undefined)
  const waiting = orbs.filter(({ e }) => !isA(e, AUTO))
  // Which orb each Q cast drains: the one she looks at, of those up.
  const drained = new Map<number, number>()
  for (const cast of bundle.casts) {
    if (cast.slot !== 'Q') continue
    const up = waiting.filter(({ e, index }) => !drained.has(index) && e.owner === cast.player && e.start <= cast.t && cast.t < (e.end ?? e.start + DEVOUR_TIMES.life))
    if (!up.length) continue
    const best = up.reduce((a, b) => (turnTo(bundle, cast.player, cast.t, b.e) < turnTo(bundle, cast.player, cast.t, a.e) ? b : a))
    drained.set(best.index, cast.t)
  }
  return orbs
    .map(({ e, index }): DevourShape => {
      const auto = isA(e, AUTO), use = auto ? e.start : (drained.get(index) ?? null), end = e.end ?? e.start + DEVOUR_TIMES.life
      return {
        kind: 'devour', effect: index, effects: [index], from: e.start, until: end + DEVOUR_TIMES.burst, side: sideOf(bundle, e.owner ?? null),
        born: e.start, use, end, auto, expired: use === null && end - e.start >= DEVOUR_TIMES.spent, at: stagePoint(spotOf(e)),
        path: use === null || !e.owner ? [] : wayOf(rowsOf(bundle, e.owner), use - 200, end + 400),
      }
    })
    .sort((a, b) => a.from - b.from)
}
