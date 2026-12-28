/**
 * Brimstone's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the
 * raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "stim", "incendiary", "skysmoke" and "orbital"), made here from the bundle's
 * own records. Checked against the page's files of dfe2c8b4 (checks/brimstone_shapes_vs_page.ts there):
 *
 *   stim         Stim Beacon (Projectile_Sarge_E_SpeedStim, then GameObject_Sarge_E_SpeedStim where it stops). `who`: the bundle has no
 *                record of who is stimmed, so it is who of his team stands with a foot in the circle (6 m, and the body's 42 cm), and four
 *                seconds more after they leave, as the raw replay has it.
 *   incendiary   Incendiary (Projectile_Sarge_Q_Molotov, then Patch_Sarge_Q_Molotov). The floor the fire covers (the patch's own cells, which
 *                the bundle does not keep) is the 3D layer's to find on the map (brimstoneMap.js).
 *   skysmoke     Sky Smoke (GameObject_Sarge_4_Smoke, one each; the SmokeManager is the cast of up to three). Its spot is the ball's middle,
 *                65 cm over the floor.
 *   orbital      Orbital Strike (GameObject_Sarge_X_OrbitalStrike): when the beam lights and shuts is not in the bundle; it is always the same.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Brimstone stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, wayOf, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, type Row } from './omenShapes.ts'
import { fillFlight, samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  launch: number
  at: Vec3
}
export interface StimShape extends ShapeBase {
  kind: 'stim'
  landed: number
  /** Which way the beacon faces (Unreal degrees). */
  yaw: number
  /** The circle goes out; the beacon is gone. */
  end: number
  close: number
  track: TrackRow[]
  who: Array<{ who: string; from: number; to: number; path: KayoPath }>
}
export interface IncendiaryShape extends ShapeBase {
  kind: 'incendiary'
  landed: number
  end: number
  track: TrackRow[]
  /** [t, x, y, z] of each bounce. */
  bounces: KayoPath
}
export interface SkySmokeShape extends ShapeBase {
  kind: 'skysmoke'
  landed: number
  end: number
  close: number
}
export interface OrbitalShape extends ShapeBase {
  kind: 'orbital'
  yaw: number
  /** The beam lights; it starts to pinch shut. */
  beam: number
  shut: number
  close: number
}
export type BrimstoneShape = StimShape | IncendiaryShape | SkySmokeShape | OrbitalShape

/** Brimstone's timings (ms) and sizes (cm), from the game files and the raw replay of dfe2c8b4. */
export const BRIMSTONE_TIMES = {
  stimLife: 12008, stimClose: 13313, stimTail: 4000, stimReach: 642, stimUp: 250, stimBrush: 150,
  fireLife: 8005, fireGone: 8800,
  smokeFalls: 1000, smokeLife: 20250, smokeGone: 21700,
  beam: 2003, shut: 5258, strikeGone: 7360,
  longest: 2500,
} as const

const CLS = {
  puck: 'Projectile_Sarge_E_SpeedStim_C', beacon: 'GameObject_Sarge_E_SpeedStim_C',
  shell: 'Projectile_Sarge_Q_Molotov_Production_C', fire: 'Patch_Sarge_Q_Molotov_Production_C',
  smoke: 'GameObject_Sarge_4_Smoke_ProductionNEW_C', manager: 'GameObject_Sarge_4_SmokeManager_Production_C',
  strike: 'GameObject_Sarge_X_OrbitalStrike_Production_C',
} as const

/** What a thrown thing left where it stopped: the effect of class `cls` that starts as it ends; and when that was, and where (cm). */
function landedAs(bundle: ReplayBundle, e: ReplayEffect, cls: string, stop: number): { index: number; landed: number; spot: Vec3 } {
  const index = bundle.effects.findIndex(z => isA(z, cls) && z.owner === e.owner && z.z !== undefined && (e.pop ? Math.abs(z.start - e.pop[0]) <= 60 : z.start >= e.start && z.start <= e.start + BRIMSTONE_TIMES.longest))
  const left = index < 0 ? null : bundle.effects[index], rows = samplesOf(e, e.start, stop)
  return {
    index, landed: left?.start ?? e.pop?.[0] ?? Math.min(stop, e.end ?? e.start + BRIMSTONE_TIMES.longest),
    spot: left ? spotOf(left) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : rows[rows.length - 1]?.[1] ?? spotOf(e),
  }
}

/** The flight filled in from the throw itself to where it stopped, and its bounces. */
function thrown(e: ReplayEffect, landed: number, spot: Vec3): { track: TrackRow[]; bounces: KayoPath } {
  const samples = samplesOf(e, e.start, landed).filter(s => s[0] < landed), bounces: Array<[number, Vec3]> = []
  if (!samples.length || samples[0][0] > e.start) samples.unshift([e.start, spotOf(e), samples[0]?.[2] ?? [0, 0, 0]])
  const rows = track(fillFlight(samples, landed, spot, null, bounces))
  return { track: rows, bounces: bounces.map(([t, p]) => [Math.round(t), ...stagePoint(p)]) }
}

/** When one player is in the circle, each stay [from, to] in ms: between two samples, where the way crosses its edge. */
function staysOf(rows: Row[], at: Vec3, from: number, to: number): Array<[number, number]> {
  const out: Array<[number, number]> = [], R = BRIMSTONE_TIMES.stimReach
  let was: { t: number; d: number; ok: boolean } | null = null, open: number | null = null
  for (const [t, x, y, , alive, , z] of rows) {
    if (t < from - 300) continue
    const d = Math.hypot(x - at[0], y - at[1]), ok = alive === 1 && Math.abs((z as number) - at[2]) < BRIMSTONE_TIMES.stimUp, inside = ok && d < R
    const crossed = was && was.ok && ok && was.d !== d ? was.t + (t - was.t) * Math.min(Math.max((R - was.d) / (d - was.d), 0), 1) : t
    if (inside && open === null) open = Math.max(from, crossed)
    else if (!inside && open !== null) { if (crossed > from) out.push([open, Math.min(crossed, to)]); open = null }
    was = { t, d, ok }
    if (t > to) break
  }
  if (open !== null && open < to) out.push([open, to])
  // (a brush of the edge shorter than the game's own check is none)
  return out.filter(([a, b]) => b - a >= BRIMSTONE_TIMES.stimBrush && a < to)
}

function stimmed(bundle: ReplayBundle, owner: string | null, at: Vec3, from: number, to: number, stop: number): StimShape['who'] {
  const team = bundle.players.find(p => p.subject === owner)?.team, out: StimShape['who'] = []
  if (!team) return out
  for (const p of bundle.players) {
    if (p.team !== team) continue
    const rows = rowsOf(bundle, p.subject), holds: Array<[number, number]> = []
    for (const [a, b] of staysOf(rows, at, from, to)) {
      const until = Math.min(b + BRIMSTONE_TIMES.stimTail, stop), last = holds[holds.length - 1]
      if (last && a <= last[1] + 300) last[1] = until; else holds.push([a, until])
    }
    for (const [a, b] of holds) {
      const start = Math.round(a), end = Math.round(deathIn(bundle, p.subject, a, b) ?? b), path = wayOf(rows, start - 120, end + 120)
      if (path.length) out.push({ who: p.subject, from: start, to: end, path })
    }
  }
  return out.sort((a, b) => a.from - b.from)
}

function stimShape(bundle: ReplayBundle, index: number, stop: number): StimShape | null {
  const e = bundle.effects[index], { index: left, landed, spot } = landedAs(bundle, e, CLS.beacon, stop), beacon = left < 0 ? null : bundle.effects[left]
  if (landed <= e.start) return null
  const close = Math.min(beacon?.end ?? landed + BRIMSTONE_TIMES.stimClose, stop), end = Math.min(landed + BRIMSTONE_TIMES.stimLife, close), who = beacon ? stimmed(bundle, e.owner, spot, landed + 8, end, stop) : []
  return {
    kind: 'stim', effect: index, effects: beacon ? [index, left] : [index], from: e.start, until: close, side: sideOf(bundle, e.owner),
    launch: e.start, landed, at: stagePoint(spot), yaw: (beacon ?? e).rot?.[1] ?? 0, end, close, track: thrown(e, landed, spot).track, who,
  }
}

function incendiaryShape(bundle: ReplayBundle, index: number, stop: number): IncendiaryShape | null {
  const e = bundle.effects[index], { index: left, landed, spot } = landedAs(bundle, e, CLS.fire, stop)
  if (landed <= e.start) return null
  return {
    kind: 'incendiary', effect: index, effects: left < 0 ? [index] : [index, left], from: e.start, until: Math.min(stop, landed + BRIMSTONE_TIMES.fireGone), side: sideOf(bundle, e.owner),
    launch: e.start, landed, at: stagePoint(spot), end: Math.min(landed + BRIMSTONE_TIMES.fireLife, stop), ...thrown(e, landed, spot),
  }
}

/** Every Brimstone ability of the match the 3D layer can draw, in time order. */
export function brimstoneShapes(bundle: ReplayBundle): BrimstoneShape[] {
  const shapes: BrimstoneShape[] = [], T = BRIMSTONE_TIMES
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity), side = sideOf(bundle, e.owner), launch = e.start
    if (isA(e, CLS.puck)) { const s = stimShape(bundle, index, stop); if (s) shapes.push(s) }
    else if (isA(e, CLS.shell)) { const s = incendiaryShape(bundle, index, stop); if (s) shapes.push(s) }
    else if (isA(e, CLS.smoke)) {
      const manager = bundle.effects.findIndex(m => isA(m, CLS.manager) && m.owner === e.owner && Math.abs(m.start - launch) <= 60), close = Math.min(e.end ?? launch + T.smokeLife + 500, stop)
      shapes.push({ kind: 'skysmoke', effect: index, effects: manager < 0 ? [index] : [index, manager], from: launch, until: Math.min(stop, launch + T.smokeGone), side, launch, landed: launch + T.smokeFalls, at: stagePoint(spotOf(e)), end: Math.min(launch + T.smokeLife, close), close })
    } else if (isA(e, CLS.strike)) {
      shapes.push({ kind: 'orbital', effect: index, effects: [index], from: launch, until: Math.min(stop, launch + T.strikeGone), side, launch, at: stagePoint(spotOf(e)), yaw: e.rot?.[1] ?? 0, beam: launch + T.beam, shut: launch + T.shut, close: Math.min(e.end ?? launch + 9254, stop) })
    }
  })
  return shapes.sort((a, b) => a.from - b.from)
}
