/**
 * Skye's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.42): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "regrowth", "trailblazer", "guidinglight" and "seeker"), made here from the
 * bundle's own records. Checked against the page's files of 00931947 (checks/skye_shapes_vs_page.ts there):
 *
 *   regrowth      Regrowth (GameObject_Guide_4_Heal_AOE): it starts as she presses and goes with her; it stands about 0.23 s longer than she
 *                 heals. One that is gone within 0.6 s was taken out and never pressed. `healed`: teammates in reach whose health rose.
 *   trailblazer   Trailblazer (Pawn_Guide_Q_PossessableScout; its way and turn are in the bundle's pawns). The leap is where it suddenly goes
 *                 faster than it can run. It bursts at the leap's end, is shot, runs out after six seconds, or is let go. `dazed`: every enemy
 *                 within the burst's 3.5 m (the bundle has no record of it); a wall in between stops it, which is the 3D layer's to say from
 *                 the map (tejoMap.js: inSight).
 *   guidinglight  Guiding Light (Projectile_Guide_E_HawkFlash), charged after 0.75 s; the flash comes 0.3 s after the hawk's end
 *                 (GameObject_Guide_E_HawkFlash_FlashSource). `blinded` is the bundle's own.
 *   seeker        Seekers, one shape each (Pawn_Guide_X_Pack; the way from the bundle's pawns). It sees who it is after where it
 *                 hesitates and then goes from 6.5 to 7.5 m/s.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); someone's `path` is their middle, [t, x, y, z] or [t, x, y, z, yaw]. Times are the bundle's. A
 * bundle from before 0.9.0 has no heights: it gives no shapes, and Skye stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'
import { holdOf, pawnWay, rounded, type TejoPath } from './tejoShapes.ts'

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
  end: number
}
/** Skye as she casts: her middle and her turn (Unreal degrees). */
type Caster = [number, number, number, number]
export interface RegrowthShape extends ShapeBase {
  kind: 'regrowth'
  equip: number
  path: TejoPath
  healed: KayoHold[]
}
export interface TrailblazerShape extends ShapeBase {
  kind: 'trailblazer'
  summon: number
  caster: Caster | null
  path: TejoPath
  leap: number | null
  hits: number[]
  at: Vec3
  /** Everyone in reach; the 3D layer leaves out who has a wall in between. */
  dazed: KayoHold[]
  how: 'burst' | 'shot' | 'timeout' | 'left'
}
export interface GuidinglightShape extends ShapeBase {
  kind: 'guidinglight'
  caster: Caster | null
  track: TrackRow[]
  charged: number | null
  at: Vec3
  flash: number | null
  blinded: KayoHold[]
  shut: number
}
export interface SeekerShape extends ShapeBase {
  kind: 'seeker'
  /** The first of the three, which draws the cast at Skye. */
  first: boolean
  summon: number
  caster: Caster | null
  path: TejoPath
  /** When it sees who it is after, or null: it never did. */
  sees: number | null
  at: Vec3
  how: 'caught' | 'shot' | 'lost' | 'round'
  caught: KayoHold[]
}
export type SkyeShape = RegrowthShape | TrailblazerShape | GuidinglightShape | SeekerShape

/** Skye's timings (ms) and sizes (m), from the game files and the raw replay of 00931947. */
export const SKYE_TIMES = {
  equip: 500, pressed: 600, stands: 230, reach: 18, healTail: 1100, gap: 400,
  summon: 187, leaps: 850, run: 745, leap: 1990, leapMost: 900, runs: 6000, daze: 4000, dazeReach: 3.5, body: 0.2, wolfTail: 1700,
  charged: 750, flash: 305, shut: 1500, least: 100, hawkTail: 1500,
  raise: 265, apart: 600, nearsight: 3000, touch: 2, seekerTail: 1500, quick: 7.2, slow: 5.3, opens: 900, stays: 300, lingers: 243, over: 300,
} as const

const CLS = {
  heal: 'GameObject_Guide_4_Heal_AOE_C', wolf: 'Pawn_Guide_Q_PossessableScout_C', hawk: 'Projectile_Guide_E_HawkFlash_C', flash: 'GameObject_Guide_E_HawkFlash_FlashSource_C', pack: 'Pawn_Guide_X_Pack_C',
} as const
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const wasHit = (e: ReplayEffect, end: number) => e.lastHit != null && Math.abs(e.lastHit - end) <= 60
const teamOf = (bundle: ReplayBundle, who: string | null | undefined) => bundle.players.find(p => p.subject === who)?.team
const foesOf = (bundle: ReplayBundle, who: string | null | undefined) => bundle.players.filter(p => p.team !== teamOf(bundle, who))

function casterAt(bundle: ReplayBundle, owner: string | null, t: number): Caster | null {
  const q = owner ? trackAt(rowsOf(bundle, owner), t) : null
  return q ? [...stagePoint(q.p), q.yaw] : null
}

function regrowthShape(bundle: ReplayBundle, index: number, stop: number): RegrowthShape | null {
  const e = bundle.effects[index], T = SKYE_TIMES, close = Math.min(e.end ?? stop, stop)
  if (!e.owner || close - e.start < T.pressed) return null
  const end = close - T.stands, rows = rowsOf(bundle, e.owner), path: TejoPath = []
  for (const [t, x, y, yaw, , , z] of rows) if (t >= e.start - T.equip - 100 && t <= end + T.healTail) path.push([t, ...stagePoint([x, y, z as number]), yaw])
  if (path.length < 2) return null
  const healed: KayoHold[] = []
  for (const p of bundle.players) {
    if (p.team !== teamOf(bundle, e.owner) || p.subject === e.owner) continue
    let from = 0, to = 0, was: number | null = null
    for (const [t, hp] of bundle.vitals?.[p.subject] ?? []) {
      if (t > close) break
      if (t >= e.start - 20 && was !== null && hp !== null && hp > was && hp - was <= 12) { if (!from) from = t - e.start < 200 ? e.start : t; to = t }
      was = hp
    }
    const me = from ? trackAt(rowsOf(bundle, p.subject), from) : null, she = from ? trackAt(rows, from) : null
    if (me && she && far(stagePoint(me.p), stagePoint(she.p)) <= T.reach + 1) { if (end - to < T.gap) to = end; healed.push({ who: p.subject, from, to, path: wayOf(rowsOf(bundle, p.subject), from - 100, to + 1000) }) }
  }
  return { kind: 'regrowth', effect: index, effects: [index], from: e.start - T.equip, until: end + T.healTail, side: sideOf(bundle, e.owner), launch: e.start, end, equip: e.start - T.equip, path, healed }
}

/** When it leapt: where its way first goes faster than a wolf can run, or null. */
function leapOf(way: TejoPath, end: number): number | null {
  const T = SKYE_TIMES
  for (let i = 1; i < way.length; i++) {
    const a = way[i - 1], b = way[i], ms = b[0] - a[0]
    if (b[0] < end - T.leapMost || ms <= 0) continue
    const speed = Math.hypot(b[1] - a[1], b[2] - a[2]) / ms * 1e5
    if (speed > T.leaps) return Math.round(b[0] - ms * Math.min(1, (speed - T.run) / (T.leap - T.run)))
  }
  return null
}

/** A way whose last sample is up to a tenth of a second before the end, carried on as it went. */
function carryOn(way: TejoPath, end: number) {
  const a = way[way.length - 2], b = way[way.length - 1], f = b[0] > a[0] ? Math.min(end - b[0], 100) / (b[0] - a[0]) : 0
  if (f > 0.05) way.push([end, b[1] + (b[1] - a[1]) * f, b[2] + (b[2] - a[2]) * f, b[3] + (b[3] - a[3]) * f, b[4]])
}

function trailblazerShape(bundle: ReplayBundle, index: number, stop: number): TrailblazerShape | null {
  const e = bundle.effects[index], T = SKYE_TIMES, end = Math.min(e.end ?? stop, stop), way = pawnWay(bundle, /PossessableScout/, e.owner, e.start, end), life = end - e.start
  if (way.length < 2) return null
  const leap = leapOf(way, end)
  if (leap !== null) carryOn(way, end)
  const path = rounded(way), last = path[path.length - 1], at: Vec3 = [last[1], last[2], last[3]]
  const how = wasHit(e, end) ? 'shot' : life >= T.runs ? 'timeout' : leap !== null ? 'burst' : 'left'
  const dazed = how !== 'burst' ? [] : foesOf(bundle, e.owner).flatMap(p => {
    const q = trackAt(rowsOf(bundle, p.subject), end), d = q?.alive ? Math.max(0, far(stagePoint(q.p), at) - T.body) / T.dazeReach : 2
    // (whole within a third of the reach, two thirds of it at the edge)
    return d > 1 || end >= stop ? [] : [holdOf(bundle, p.subject, end, Math.round(T.daze * (1 - Math.max(0, d * 1.5 - 0.5) / 3)), stop)]
  })
  return {
    kind: 'trailblazer', effect: index, effects: [index], from: e.start - T.summon, until: Math.max(end + T.wolfTail, ...dazed.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch: e.start, end,
    summon: e.start - T.summon, caster: casterAt(bundle, e.owner, e.start - T.summon), path, leap, hits: e.lastHit != null && e.lastHit < end ? [e.lastHit] : [], at, dazed, how,
  }
}

function guidinglightShape(bundle: ReplayBundle, index: number, stop: number): GuidinglightShape | null {
  const e = bundle.effects[index], T = SKYE_TIMES, end = Math.min(e.end ?? stop, stop)
  // (stuck on a wall, its flight ends there and it waits)
  const flown = e.pop ? Math.min(e.pop[0], end) : end, spot: Vec3 | undefined = e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : samplesOf(e, e.start, end).pop()?.[1]
  if (!spot || end <= e.start) return null
  const way = track(flightOf(e, flown, spot)), at = stagePoint(spot), last = way[way.length - 1]
  if (last[0] < end - 1) way.push([Math.round(end), ...at, last[4], last[5], last[6]])
  const f = bundle.effects.findIndex(x => isA(x, CLS.flash) && x.owner === e.owner && Math.abs(x.start - end) <= 60), flash = f >= 0 && end + T.flash < stop ? end + T.flash : null, blinded: KayoHold[] = []
  if (flash !== null) for (const p of bundle.players) {
    const b = (bundle.blinds?.[p.subject] ?? []).find(([from, to]) => Math.abs(from - flash) <= 80 && to - from >= T.least)
    if (!b) continue
    const to = Math.round(deathIn(bundle, p.subject, b[0], b[1]) ?? b[1])
    blinded.push({ who: p.subject, from: b[0], to, path: wayOf(rowsOf(bundle, p.subject), b[0] - 100, to + 350) })
  }
  const shut = (flash ?? end) + T.shut
  return {
    kind: 'guidinglight', effect: index, effects: [index, ...(f < 0 ? [] : [f])], from: e.start, until: Math.max(shut + T.hawkTail, ...blinded.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch: e.start, end, caster: casterAt(bundle, e.owner, e.start),
    track: way, charged: end - e.start >= T.charged - 5 ? e.start + T.charged : null, at, flash, blinded, shut,
  }
}

function seekerShape(bundle: ReplayBundle, index: number, stop: number): SeekerShape | null {
  const e = bundle.effects[index], T = SKYE_TIMES, close = Math.min(e.end ?? stop, stop), foes = foesOf(bundle, e.owner)
  const pack = bundle.effects.filter(x => isA(x, CLS.pack) && x.owner === e.owner && Math.abs(x.start - e.start) <= T.apart), one = Math.min(...pack.map(x => x.start)), first = e.start === one
  // (three pawns within a quarter of a second: each its own, by when it came)
  // (one that was shot, or that caught someone, stays a quarter of a second longer in the file)
  const shot = e.lastHit != null && close - e.lastHit <= T.stays, died = foes.some(p => deathIn(bundle, p.subject, close - 250, close + 120) !== null)
  const end = shot ? e.lastHit as number : close >= stop - T.over || died ? close : Math.max(close - T.lingers, e.start + 100), way = seekerWay(bundle, e, end)
  if (way.length < 2) return null
  const path = rounded(way), last = path[path.length - 1], at: Vec3 = [last[1], last[2], last[3]]
  const near = foes.flatMap(p => { const q = trackAt(rowsOf(bundle, p.subject), end - 100) ?? trackAt(rowsOf(bundle, p.subject), end - 400); return q ? [{ who: p.subject, d: far(stagePoint(q.p), at) }] : [] }).sort((a, b) => a.d - b.d)[0]
  const how: SeekerShape['how'] = shot ? 'shot' : close >= stop - T.over ? 'round' : near && near.d <= T.touch && !died ? 'caught' : 'lost'
  const caught = how === 'caught' && near ? [holdOf(bundle, near.who, end, T.nearsight, stop)] : []
  return {
    kind: 'seeker', effect: index, effects: [index], from: first ? one - T.raise : e.start, until: Math.max(end + T.seekerTail, ...caught.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch: e.start, end, first, summon: one - T.raise,
    caster: casterAt(bundle, e.owner, one - T.raise), path, sees: seesAt(way), at, how, caught,
  }
}
/** When it sees its target: it hesitates for a moment, then goes faster than it swims without one. The start of that moment, or null. */
function seesAt(way: TejoPath): number | null {
  const T = SKYE_TIMES, speed = way.slice(1).map((b, i) => (b[0] > way[i][0] ? far(b.slice(1), way[i].slice(1)) / (b[0] - way[i][0]) * 1000 : 0))
  for (let i = 1; i < speed.length; i++) {
    if (speed[i] < T.quick) continue
    let k = i - 1
    while (k > 0 && i - k < 5 && speed[k] >= T.slow) k--
    if (speed[k] >= T.slow || way[k][0] - way[0][0] < T.opens) continue
    while (k > 0 && speed[k - 1] < T.slow) k--
    return Math.round(way[k][0])
  }
  return null
}
/** The way of one seeker: the pawn that came when its effect did. */
function seekerWay(bundle: ReplayBundle, e: ReplayEffect, end: number): TejoPath {
  let best: TejoPath = [], off = 60
  for (const p of bundle.pawns?.items ?? []) {
    if (!/_Guide_X_Pack/.test(p.cls) || p.owner !== e.owner || Math.abs(p.from - e.start) >= off) continue
    off = Math.abs(p.from - e.start)
    best = p.samples.filter(s => s[0] >= e.start && s[0] <= end && s[4] !== undefined).map(([t, x, y, yaw, z]) => [t, ...stagePoint([x, y, z as number]), yaw])
  }
  if (best.length && best[0][0] > e.start) best.unshift([e.start, ...stagePoint(spotOf(e)), best[0][4]])
  return best
}

/** Every Skye ability of the match the 3D layer can draw, in time order. */
export function skyeShapes(bundle: ReplayBundle): SkyeShape[] {
  const shapes: SkyeShape[] = []
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Guide_/.test(e.cls)) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity)
    const s = isA(e, CLS.heal) ? regrowthShape(bundle, index, stop) : isA(e, CLS.wolf) ? trailblazerShape(bundle, index, stop) : isA(e, CLS.hawk) ? guidinglightShape(bundle, index, stop) : isA(e, CLS.pack) ? seekerShape(bundle, index, stop) : null
    if (s) shapes.push(s)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
