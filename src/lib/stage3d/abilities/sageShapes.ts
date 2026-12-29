/**
 * Sage's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "barrier", "slowfield", "heal" and "revive"), made here from the bundle's own
 * records. Checked against the page's files of 301cef9d (checks/sage_shapes_vs_page.ts there):
 *
 *   barrier    GameObject_Thorne_E_Wall_Fortifying and its four segments, each with its own end. A segment's actor goes a second after it
 *              breaks; one still up when the round makes way was never broken.
 *   slowfield  Projectile_Thorne_4_SlowFIeld: its flight and its bounces; Patch_Thorne_4_SlowField: where the ice starts. Which squares it
 *              crawls over is the floor's to say (sageMap.js, as the layer draws it).
 *   heal       Healing Orb has no actor: her E cast, and the life that rises by three every 0.15 s says who, and when it began.
 *   revive     Resurrection has none either: her X cast, and the teammate whose track comes alive with it.
 *
 * What the bundle does not keep: how much each shot took off a block. A block shows the wear of its last five seconds, which is the same for
 * every wall, and bursts when it did; it does not show the cracks of the shots before.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Sage stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, wayOf, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, type Row } from './omenShapes.ts'
import { fillFlight, samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`; a heal and a revival have none: -1 minus their cast's index. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
}
export interface SageBlock {
  at: Vec3
  yaw: number
  /** When it turned to its full 600 life, or null when it broke before. */
  fortify: number | null
  broke: number | null
  close: number
  /** What it had left, [t, life], where that is known: the wear from its 35th second on. */
  life: Array<[number, number]>
}
export interface BarrierShape extends ShapeBase {
  kind: 'barrier'
  open: number
  at: Vec3
  yaw: number
  close: number
  blocks: SageBlock[]
}
export interface SlowfieldShape extends ShapeBase {
  kind: 'slowfield'
  launch: number
  landed: number
  at: Vec3
  /** The ice's grid, turned to a quarter (degrees), or null when it never opened. */
  axes: number | null
  /** Each bounce: when, and where. */
  bounces: Array<[number, number, number, number]>
  track: TrackRow[]
  /** The squares, filled in by the layer: none when the ice never opened. */
  cells: Array<[number, number, number, number]> | null
}
export interface HealShape extends ShapeBase {
  kind: 'heal'
  equip: number
  cast: number
  self: boolean
  who: string
  to: number
  path: KayoPath
  /** Her own way while she has it up: where, and which way she looks. */
  hand: TrackRow[]
}
export interface ReviveShape extends ShapeBase {
  kind: 'revive'
  equip: number
  cast: number
  who: string
  at: Vec3
  yaw: number
  /** When they can act again. */
  free: number
  held: number
  hand: TrackRow[]
}
export type SageShape = BarrierShape | SlowfieldShape | HealShape | ReviveShape

/** Sage's timings (ms), from the game files and the page's files of 301cef9d. */
export const SAGE_TIMES = {
  /** A block: its full life at; it wears from, every, by; it breaks at; its actor goes so long after it broke; the burst. */
  fortify: 2004, wear: 35006, every: 304.75, by: 23.94, life: 40000, lingers: 993, burst: 1300,
  /** The ice: how long the field is there after the landing. */
  field: 7030,
  /** Healing: from the cast to the first three points; how long; what is drawn after. */
  first: 157, heals: 5005, healed: 5400,
  /** Resurrection: they can act; her hands are down; all of it. */
  free: 3303, held: 1016, revived: 3700,
} as const

const CLS = {
  wall: 'GameObject_Thorne_E_Wall_Fortifying_C', block: 'GameObject_Thorne_E_Wall_Segment_Fortifying_C', orb: 'Projectile_Thorne_4_SlowFIeld_Production_C',
  field: 'Patch_Thorne_4_SlowField_Production_C', heal: /(^|\.)Ability_Thorne_Q_Heal_Production/, revive: /(^|\.)Ability_Thorne_X_Resurrect/,
} as const

const facing = (yaw: number): Vec3 => [Math.sin(yaw * Math.PI / 180), Math.cos(yaw * Math.PI / 180), 0]
const handOf = (rows: Row[], from: number, to: number) => rows.filter(r => r[4] === 1 && r[0] >= from && r[0] <= to).map((r): TrackRow => [r[0], ...stagePoint([r[1], r[2], r[6] as number]), ...facing(r[3])])

/** One block: broken when its actor went before the round made way, a second before that (its last hit, when that is what broke it). */
function blockOf(e: ReplayEffect, stop: number): SageBlock {
  const T = SAGE_TIMES, end = e.end ?? Infinity, hit = e.lastHit ?? null, worn = e.start + T.life
  const broke = end >= stop - 400 ? (worn < Math.min(stop, end) ? worn : null) : hit !== null && Math.abs(end - hit - T.lingers) < 60 ? hit : end - (Math.abs(end - worn - 1000) < 60 ? 1000 : T.lingers)
  const close = broke ?? Math.min(end, stop), life: Array<[number, number]> = []
  for (let k = 0, t = e.start + T.wear; k < 17 && t < close; k++, t = e.start + T.wear + k * T.every) life.push([Math.round(t), Math.round((600 - T.by * (k + 1)) * 10) / 10])
  return { at: stagePoint(spotOf(e)), yaw: e.rot?.[1] ?? 0, fortify: close > e.start + T.fortify ? e.start + T.fortify : null, broke, close, life }
}

/** Barrier Orb, from the wall and the segments put down with it. */
function barrierShape(bundle: ReplayBundle, index: number): BarrierShape | null {
  const e = bundle.effects[index], stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity), at = stagePoint(spotOf(e)), yaw = e.rot?.[1] ?? 0, a = yaw * Math.PI / 180
  const parts = bundle.effects.map((b, i) => ({ b, i })).filter(({ b }) => isA(b, CLS.block) && b.owner === e.owner && b.z !== undefined && Math.abs(b.start - e.start) <= 60 && Math.hypot(b.x - e.x, b.y - e.y) < 700)
  if (!parts.length) return null
  // Along the wall, from one end to the other.
  const along = (b: ReplayEffect) => (b.x - e.x) * -Math.sin(a) + (b.y - e.y) * Math.cos(a)
  parts.sort((p, q) => along(p.b) - along(q.b))
  const blocks = parts.map(({ b }) => blockOf(b, stop)), close = Math.max(...blocks.map(b => b.close))
  return { kind: 'barrier', effect: index, effects: [index, ...parts.map(p => p.i)], from: e.start, until: Math.min(stop, Math.max(...blocks.map(b => (b.broke === null ? b.close : b.broke + SAGE_TIMES.burst)))), side: sideOf(bundle, e.owner), open: e.start, at, yaw, close, blocks }
}

/** Slow Orb, from the thrown one and the field it opened. */
function slowfieldShape(bundle: ReplayBundle, index: number): SlowfieldShape | null {
  const e = bundle.effects[index], stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity), landed = e.pop?.[0] ?? e.end ?? Math.min(stop, e.start + 2500)
  if (landed <= e.start) return null
  const patch = bundle.effects.findIndex(p => isA(p, CLS.field) && p.owner === e.owner && p.z !== undefined && Math.abs(p.start - landed) <= 100), field = patch < 0 ? null : bundle.effects[patch]
  const samples = samplesOf(e, e.start, landed).filter(s => s[0] < landed); if (!samples.length || samples[0][0] > e.start) samples.unshift([e.start, spotOf(e), samples[0]?.[2] ?? [0, 0, 0]])
  const spot = field ? spotOf(field) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] as Vec3 : samples[samples.length - 1][1], hits: Array<[number, Vec3]> = []
  const rows = track(fillFlight(samples, landed, spot, null, hits))
  // (the flight is filled in on whole 10 ms: from the throw itself, too)
  if (rows.length && rows[0][0] > e.start) rows.unshift([e.start, ...(rows[0].slice(1) as [number, number, number, number, number, number])])
  return {
    kind: 'slowfield', effect: index, effects: field ? [index, patch] : [index], from: e.start, until: Math.min(stop, field ? (field.end ?? landed + SAGE_TIMES.field) + 420 : landed + 1300), side: sideOf(bundle, e.owner), launch: e.start, landed,
    at: stagePoint(spot), axes: field ? ((Math.round((field.rot?.[1] ?? 0) / 90) * 90) % 360 + 360) % 360 : null, bounces: hits.map(([t, p]) => [Math.round(t), ...stagePoint(p)]), track: rows, cells: field ? null : [],
  }
}

/** Since when, up to `at`, she held what `what` names; null when she did not. */
function heldSince(bundle: ReplayBundle, rows: Row[], what: RegExp, at: number): number | null {
  const has = (r: Row) => r[5] !== null && what.test(bundle.weapons[r[5]]?.cls ?? '')
  let i = rows.length - 1; while (i >= 0 && rows[i][0] > at) i--
  if (i < 0 || !has(rows[i])) return null
  while (i > 0 && has(rows[i - 1]) && rows[i][0] - rows[i - 1][0] < 500) i--
  return rows[i][0] - 50
}

/** When a healing of three points every 0.15 s began in [from, to] in someone's vitals, or null. */
export function healedFrom(rows: ReadonlyArray<readonly [number, number, ...unknown[]]>, from: number, to: number): number | null {
  const up = (i: number) => i > 0 && rows[i][1] > rows[i - 1][1] && rows[i][1] - rows[i - 1][1] <= 4
  for (let i = 1; i < rows.length && rows[i][0] <= to; i++) {
    if (rows[i][0] < from || !up(i) || (up(i - 1) && rows[i][0] - rows[i - 1][0] < 300)) continue
    if (rows[i][1] >= 100 || (i + 1 < rows.length && up(i + 1) && rows[i + 1][0] - rows[i][0] < 300)) return rows[i][0]
  }
  return null
}

/** Healing Orb, from her E cast: the bundle has it as she casts it or up to 0.7 s later, so the first points say when. */
function healShape(bundle: ReplayBundle, index: number): HealShape | null {
  const T = SAGE_TIMES, c = bundle.casts[index], team = bundle.players.find(p => p.subject === c.player)?.team, stop = roundEnd(bundle, c.t)
  let who: string | null = null, first = Infinity
  for (const p of bundle.players) {
    const t = p.team === team ? healedFrom(bundle.vitals?.[p.subject] ?? [], c.t - 700, c.t + 1000) : null
    if (t !== null && Math.abs(t - T.first - c.t) < Math.abs(first - T.first - c.t)) { who = p.subject; first = t }
  }
  if (!who) return null
  const cast = Math.min(c.t, first - T.first), own = rowsOf(bundle, c.player), equip = heldSince(bundle, own, CLS.heal, cast) ?? cast - 500, to = Math.min(cast + T.heals, stop, deathIn(bundle, who, cast, cast + T.heals) ?? Infinity)
  const path = wayOf(rowsOf(bundle, who), cast - 150, to + 200)
  return path.length < 2 ? null : { kind: 'heal', effect: -1 - index, effects: [], from: equip, until: Math.min(stop, cast + T.healed), side: sideOf(bundle, c.player), equip, cast, self: who === c.player, who, to, path, hand: handOf(own, equip - 150, cast + 1800) }
}

/** Resurrection, from her X cast: the teammate who was dead and comes alive with it. */
function reviveShape(bundle: ReplayBundle, index: number): ReviveShape | null {
  const T = SAGE_TIMES, c = bundle.casts[index], team = bundle.players.find(p => p.subject === c.player)?.team, stop = roundEnd(bundle, c.t)
  for (const p of bundle.players) {
    if (p.team !== team || p.subject === c.player) continue
    const rows = rowsOf(bundle, p.subject), i = rows.findIndex(r => r[0] >= c.t - 250 && r[4] === 1)
    if (i < 1 || rows[i][0] > c.t + 600 || (rows[i - 1][4] === 1 && rows[i][0] - rows[i - 1][0] < 1000)) continue
    const r = rows[i], own = rowsOf(bundle, c.player), equip = heldSince(bundle, own, CLS.revive, c.t) ?? c.t - 916
    return {
      kind: 'revive', effect: -1 - index, effects: [], from: equip, until: Math.min(stop, c.t + T.revived), side: sideOf(bundle, c.player), equip, cast: c.t, who: p.subject, at: stagePoint([r[1], r[2], r[6] as number]), yaw: r[3],
      free: c.t + T.free, held: c.t + T.held, hand: handOf(own, equip - 150, c.t + 1800),
    }
  }
  return null
}

/** Every Barrier Orb, Slow Orb, Healing Orb and Resurrection of the match the 3D layer can draw, in time order. */
export function sageShapes(bundle: ReplayBundle): SageShape[] {
  const shapes: Array<SageShape | null> = bundle.effects.map((e, i) => (e.z === undefined ? null : isA(e, CLS.wall) ? barrierShape(bundle, i) : isA(e, CLS.orb) ? slowfieldShape(bundle, i) : null))
  const hers = new Set((['heal', 'revive'] as const).flatMap(k => (bundle.weapons ?? []).flatMap((w, i) => (CLS[k].test(w.cls) ? [i] : []))))
  bundle.casts.forEach((c, i) => {
    if ((c.slot !== 'E' && c.slot !== 'X') || !hers.size) return
    const what = c.slot === 'E' ? CLS.heal : CLS.revive
    // Hers: she holds it as she casts (the bundle's row may be as it leaves her hands).
    if (!rowsOf(bundle, c.player).some(r => Math.abs(r[0] - c.t) < 1500 && r[5] !== null && what.test(bundle.weapons[r[5]]?.cls ?? ''))) return
    shapes.push(c.slot === 'E' ? healShape(bundle, i) : reviveShape(bundle, i))
  })
  return shapes.filter((s): s is SageShape => s !== null).sort((a, b) => a.from - b.from)
}
