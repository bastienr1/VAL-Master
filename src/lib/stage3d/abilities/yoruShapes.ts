/**
 * Yoru's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "fakeout", "blindside", "gatecrash" and "drift"), made here from the bundle's
 * own records. Checked against the page's files of 301cef9d (checks/yoru_shapes_vs_page.ts there):
 *
 *   fakeout    Pawn_Stealth_4_Decoy_V2: the way it ran (the bundle's `pawns`), the shot that cracks it (`lastHit`), the flash 0.6 s after
 *              it and who the bundle says it blinded; left alone it falls apart after ten seconds. GameObject_Stealth_DecoySpawner before
 *              it: placed first, sent later.
 *   blindside  Projectile_Stealth_Q_BounceFlash: its flight, the bounce (it leaves at 0.3 of its speed), the flash 0.6 s after it.
 *   gatecrash  Pawn_Stealth_E_TeleporterMoving_FakeTP (…Stationary…: put down): the way it ran; then Yoru's own track says how it ended:
 *              he is there from one sample to the next (the jump), he died, its twenty seconds were up, or it was the fake one.
 *   drift      Dimensional Drift has no actor: his X cast, his own track, and the mask in his hands from his weapon.
 *
 * What the bundle does not keep, worked out here: the moment of the jump (0.47 s before the tether goes), when he comes out of the drift
 * (0.8 s before he holds a weapon again).
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres), the middle of who or what stands there; a `path` is a player's, [t, x, y, z]. Times are the
 * bundle's. A bundle from before 0.9.0 has no heights: it gives no shapes, and Yoru stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt, type Row } from './omenShapes.ts'
import { samplesOf, stagePoint, unit, type TrackRow, type Vec3 } from './razeShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`; a drift has none: -1 minus its cast's index. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
}
export interface FakeoutShape extends ShapeBase {
  kind: 'fakeout'
  open: number
  at: Vec3
  /** When its puddle was put down, if it was not sent at once. */
  placed: number | null
  crack: number | null
  flash: number | null
  gone: number
  end: 'flash' | 'timeout' | 'gone'
  blinded: KayoHold[]
  track: TrackRow[]
}
export interface BlindsideShape extends ShapeBase {
  kind: 'blindside'
  launch: number
  bounce: number | null
  hit: Vec3 | null
  /** Away from what it bounced off. */
  away: Vec3
  at: Vec3
  blow: number | null
  close: number
  blinded: KayoHold[]
  track: TrackRow[]
}
export interface GatecrashShape extends ShapeBase {
  kind: 'gatecrash'
  open: number
  close: number
  still: boolean
  end: 'jump' | 'fake' | 'timeout' | 'death' | 'gone'
  /** From when it stays where it is. */
  rests: number
  at: Vec3
  fake: number | null
  start: number | null
  jump: number | null
  to: Vec3 | null
  /** Where he stands (`from` is when it starts to draw). */
  leaves: Vec3 | null
  path: KayoPath
  track: TrackRow[]
}
export interface DriftShape extends ShapeBase {
  kind: 'drift'
  equip: number
  cast: number
  hidden: number
  to: number
  track: TrackRow[]
}
export type YoruShape = FakeoutShape | BlindsideShape | GatecrashShape | DriftShape

/** Yoru's timings (ms), from the game files and the page's files of 301cef9d. */
export const YORU_TIMES = {
  /** Fakeout: from the shot to the flash; how long it runs alone; the puddle it leaves. */
  crack: 601, runs: 10000, puddle: 4200,
  /** Blindside: from the bounce to the flash. A glance this short is not drawn. */
  float: 601, glance: 100,
  /** Gatecrash: how long it stays; the jump before it goes, and its wind-up; how near it he lands (m); the fake one's crack. */
  stays: 20000, jumped: 469, windup: 524, near: 3.5, web: 30400,
  /** Dimensional Drift: from the cast until he is hidden; at most; from the way out until he holds a weapon; the mask before the cast. */
  hides: 950, most: 10950, unequip: 850, mask: 900,
} as const

const CLS = {
  decoy: 'Pawn_Stealth_4_Decoy_V2_C', spawner: 'GameObject_Stealth_DecoySpawner_C', flash: 'Projectile_Stealth_Q_BounceFlash_C',
  tether: 'Pawn_Stealth_E_TeleporterMoving_FakeTP_C', still: 'Pawn_Stealth_E_TeleporterStationary_FakeTP_C', drift: 'Ability_Stealth_X_Cloak_Equip_C',
} as const

const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const facing = (yaw: number): Vec3 => [Math.sin(yaw * Math.PI / 180), Math.cos(yaw * Math.PI / 180), 0]

/** The way one of his pawns went, up to `until`, from the bundle's `pawns`; where its actor opened when they do not have it. */
function pawnWay(bundle: ReplayBundle, e: ReplayEffect, until: number): TrackRow[] {
  const pawn = bundle.pawns?.items.find(p => p.cls === e.cls && p.owner === e.owner && Math.abs(p.from - e.start) <= 400)
  const rows = (pawn?.samples ?? []).filter(s => s[4] !== undefined && s[0] <= until).map((s): TrackRow => [s[0], ...stagePoint([s[1], s[2], s[4] as number]), ...facing(s[3])])
  if (!rows.length || rows[0][0] > e.start) rows.unshift([e.start, ...(rows[0] ? rows[0].slice(1, 4) as Vec3 : stagePoint(spotOf(e))), ...facing(e.rot?.[1] ?? 0)])
  return rows
}
const placeOf = (r: TrackRow) => r.slice(1, 4) as Vec3

/** Who the bundle says a flash at `t` blinded, and their way meanwhile. */
function blindedBy(bundle: ReplayBundle, t: number): KayoHold[] {
  return Object.entries(bundle.blinds ?? {}).flatMap(([who, spans]) => spans.filter(([a, b]) => a >= t - 60 && a <= t + 120 && b - a > YORU_TIMES.glance).map(([a, b]): KayoHold => {
    const to = deathIn(bundle, who, a, b) ?? b
    return { who, from: a, to, path: wayOf(rowsOf(bundle, who), a - 100, to + 300) }
  }))
}

/** The sample he is somewhere else in, near `at` (stage) in [from, to]: from one row to the next, further than anyone runs. */
export function jumpTo(rows: Row[], at: Vec3, from: number, to: number): { a: Row; b: Row } | null {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i]
    if (b[0] < from) continue
    if (b[0] > to) break
    const pa = stagePoint([a[1], a[2], a[6] as number]), pb = stagePoint([b[1], b[2], b[6] as number]), long = far(pa, pb)
    if (b[0] - a[0] <= 400 && long > 1.5 && long / (b[0] - a[0]) * 1000 > 18 && far(pb, at) <= YORU_TIMES.near) return { a, b }
  }
  return null
}

/** Dimensional Drift, from his X cast: the bundle has it as he casts or, equipped slowly, as he hides; his speed says which. */
function driftShape(bundle: ReplayBundle, index: number): DriftShape | null {
  const T = YORU_TIMES, c = bundle.casts[index], mask = bundle.weapons.findIndex(w => isA(w, CLS.drift)), rows = rowsOf(bundle, c.player)
  if (mask < 0) return null
  const near = rows.findIndex(r => r[0] >= c.t - 60)
  if (near < 1) return null
  const speed = (i: number) => Math.hypot(rows[i][1] - rows[i - 1][1], rows[i][2] - rows[i - 1][2]) / Math.max(1, rows[i][0] - rows[i - 1][0]) * 10
  let quick = 0, first = near, last = near
  for (let i = near; i > 0 && rows[i][0] > c.t - 450; i--) if (speed(i) > 7.2) quick++
  // The mask is in his hands from its first row to its last.
  while (first > 0 && rows[first - 1][5] === mask) first--
  while (last + 1 < rows.length && rows[last + 1][5] === mask && rows[last + 1][4] === 1) last++
  if (rows[near][5] !== mask) first = last = near
  const cast = quick >= 2 ? c.t - T.hides : c.t, stop = roundEnd(bundle, c.t), died = deathIn(bundle, c.player, cast, cast + T.most)
  // A weapon again: he came out. A row in which he is dead says nothing of that: his death ends it.
  const back = rows[last + 1]?.[4] === 1 ? (rows[last][0] + rows[last + 1][0]) / 2 - T.unequip : Infinity, to = Math.min(stop, died ?? Infinity, cast + T.most, Math.max(back, cast + T.hides + 200))
  const equip = rows[near][5] === mask ? Math.max(rows[first][0] - 50, cast - 3000) : cast - T.mask
  const track = rows.filter(r => r[4] === 1 && r[0] >= equip - 100 && r[0] <= to + 1000).map((r): TrackRow => [r[0], ...stagePoint([r[1], r[2], r[6] as number]), ...facing(r[3])])
  return track.length < 2 ? null : { kind: 'drift', effect: -1 - index, effects: [], from: equip, until: Math.min(stop, to + 900), side: sideOf(bundle, c.player), equip, cast, hidden: cast + T.hides, to, track }
}

/** Every Fakeout, Blindside, Gatecrash and Dimensional Drift of the match the 3D layer can draw, in time order. */
export function yoruShapes(bundle: ReplayBundle): YoruShape[] {
  const T = YORU_TIMES, shapes: YoruShape[] = []
  const his = bundle.effects.map((e, index) => ({ e, index })).filter(({ e }) => e.z !== undefined && /_Stealth_(4_Decoy|DecoySpawner|Q_Bounce|E_Teleporter)/.test(e.cls))
  for (const { e, index } of his) {
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity), close = e.end ?? stop, base = { effect: index, side: sideOf(bundle, e.owner) }
    if (isA(e, CLS.decoy)) {
      const crack = e.lastHit ?? null, late = crack === null ? null : crack + T.crack, flash = late !== null && late <= close + 60 ? late : null
      const gone = flash ?? Math.min(close, e.start + T.runs), end = flash !== null ? 'flash' : close >= e.start + T.runs - 60 ? 'timeout' : 'gone'
      const spawner = his.find(({ e: s }) => isA(s, CLS.spawner) && s.owner === e.owner && s.end !== null && Math.abs(s.end - e.start) <= 100), placed = spawner ? spawner.e.start : null
      const track = pawnWay(bundle, e, gone + 20), blinded = flash === null ? [] : blindedBy(bundle, flash)
      shapes.push({
        ...base, kind: 'fakeout', effects: spawner ? [index, spawner.index] : [index], from: placed ?? e.start, until: Math.min(stop, Math.max(gone + (end === 'timeout' ? T.puddle : 1000), ...blinded.map(b => b.to + 250))),
        open: e.start, at: placeOf(track[0]), placed, crack, flash, gone, end, blinded, track,
      })
    } else if (isA(e, CLS.flash)) {
      const samples = samplesOf(e, e.start, close), fast = (v: Vec3) => Math.hypot(...v)
      if (!samples.length) continue
      const i = samples.findIndex((s, n) => n > 0 && fast(s[2]) < 0.6 * fast(samples[n - 1][2])), bounce = i < 0 ? null : samples[i][0], blow = bounce !== null && bounce + T.float <= Math.min(close, stop) ? bounce + T.float : null, over = blow ?? close
      if (samples[0][0] > e.start) samples.unshift([e.start, [0, 1, 2].map(k => samples[0][1][k] - samples[0][2][k] * (samples[0][0] - e.start) / 1000) as Vec3, samples[0][2]])
      const rows = samples.filter(s => s[0] <= over).map((s): TrackRow => [s[0], ...stagePoint(s[1]), ...unit(stagePoint(s[2]))]), tail = samples.filter(s => s[0] <= over).at(-1) as (typeof samples)[number]
      if (tail[0] < over) rows.push([over, ...stagePoint([0, 1, 2].map(k => tail[1][k] + tail[2][k] * (over - tail[0]) / 1000) as Vec3), ...unit(stagePoint(tail[2]))])
      const n = bounce === null ? 0 : samples.findIndex(s => s[0] === bounce), blinded = blow === null ? [] : blindedBy(bundle, blow)
      shapes.push({
        ...base, kind: 'blindside', effects: [index], from: e.start, until: Math.min(stop, Math.max(over + 1000, ...blinded.map(b => b.to + 250))), launch: e.start, bounce, hit: n ? stagePoint(samples[n][1]) : null,
        away: n ? unit(stagePoint([0, 1, 2].map(k => samples[n][2][k] / 0.3 - samples[n - 1][2][k]) as Vec3)) : [0, 0, 1], at: placeOf(rows[rows.length - 1]), blow, close: over, blinded, track: rows,
      })
    } else if (isA(e, CLS.tether) || isA(e, CLS.still)) {
      const track = pawnWay(bundle, e, close), at = placeOf(track[track.length - 1]), own = e.owner ? rowsOf(bundle, e.owner) : [], leap = jumpTo(own, at, Math.max(e.start, close - 900), close + 200)
      const died = e.owner ? deathIn(bundle, e.owner, close - 400, close + 100) : null
      const end = leap ? 'jump' : died !== null ? 'death' : close - e.start >= T.stays - 100 ? 'timeout' : close >= stop - 300 || !e.owner || !trackAt(own, close)?.alive ? 'gone' : 'fake'
      const jump = leap ? Math.min(Math.max(close - T.jumped, leap.a[0] + 1), leap.b[0]) : null, start = jump === null ? null : jump - T.windup
      let rests = track.length - 1; while (rests > 0 && far(placeOf(track[rests - 1]), at) < 0.05) rests--
      const path = leap && start !== null ? wayOf(own, start - 100, leap.a[0]) : []
      if (path.length && jump !== null) path.push([Math.max(jump - 1, path[path.length - 1][0] + 1), ...(path[path.length - 1].slice(1) as Vec3)])
      const ends = end === 'jump' && jump === null ? 'gone' : end
      shapes.push({
        ...base, kind: 'gatecrash', effects: [index], from: e.start, until: Math.min(stop, ends === 'fake' ? close + T.web : Math.max(close, jump ?? 0) + (ends === 'gone' ? 0 : 2000)), open: e.start, close, still: isA(e, CLS.still), end: ends,
        rests: track[rests][0], at, fake: ends === 'fake' ? close : null, start, jump, to: leap ? stagePoint([leap.b[1], leap.b[2], leap.b[6] as number]) : null, leaves: path.length ? path[path.length - 1].slice(1) as Vec3 : null, path, track,
      })
    }
  }
  bundle.casts.forEach((c, i) => {
    if (c.slot !== 'X' || !bundle.weapons.some(w => isA(w, CLS.drift)) || !rowsOf(bundle, c.player).some(r => Math.abs(r[0] - c.t) < 1500 && r[5] !== null && isA(bundle.weapons[r[5]] ?? { cls: '' }, CLS.drift))) return
    const s = driftShape(bundle, i)
    if (s) shapes.push(s)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
