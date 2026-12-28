/**
 * Hush's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "flow", "displacement", "flashbulb" and "suspension"), made here from the
 * bundle's own records. Checked against the page's files of 301cef9d (checks/hush_shapes_vs_page.ts there):
 *
 *   flow          GameObject_Paprika_4_PullBlast: it opens as she is thrown at the anchor, 0.7 s after the cast; her own way until she lands.
 *   displacement  Projectile_Paprika_E_RedirectPull until its `pop`, then its area (GameObject_Paprika_E_RedirectPullArea): everyone within
 *                 6 m, her own team too, is dragged to its middle 0.8 s later, for half a second.
 *   flashbulb     Projectile_Paprika_Q_RedirectFlash (…_Underhand: held in her hand, it leaves it 0.3 s before it stops): half a second of
 *                 wind-up at its `pop`, the flash, and who the bundle says it blinded.
 *   suspension    Projectile_Paprika_X_FullBendPop, the ball she steers, then its zone (GameObject_Paprika_X_LevitateZone): who hangs in
 *                 the air for four seconds, read from their own height.
 *
 * What the bundle does not keep, worked out here: the redirect (from there the ball flies straight at 35 m/s: the moment its arc meets that
 * line), when she lands (her fall ends), who runs into someone on the way in and so is concussed (two dragged at once meet in the middle).
 * Not here at all: guns on the floor that her ultimate lifts, and someone concussed by a wall on the way in.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Hush stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt, type Row } from './omenShapes.ts'
import { fillFlight, samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
}
export interface FlowShape extends ShapeBase {
  kind: 'flow'
  cast: number
  open: number
  at: Vec3
  yaw: number
  pitch: number
  landed: number
  path: KayoPath
}
/** A ball that turns once: when, and where its corner is. */
interface Bent extends ShapeBase {
  launch: number
  redirect: number | null
  corner: Vec3 | null
  landed: number
  at: Vec3
  /** [t, x, y, z] on the stage. */
  bounces: Array<[number, number, number, number]>
  hand: KayoPath
  track: TrackRow[]
}
export interface HushPull extends KayoHold {
  /** When something stopped them on the way in. */
  blocked: number[]
  /** From when to when they are concussed for it. */
  daze: [number, number] | null
}
export interface DisplacementShape extends Bent {
  kind: 'displacement'
  opened: boolean
  close: number
  pulls: HushPull[]
}
export interface FlashbulbShape extends Bent {
  kind: 'flashbulb'
  held: boolean
  blow: number | null
  blinded: KayoHold[]
}
export interface SuspensionShape extends ShapeBase {
  kind: 'suspension'
  launch: number
  landed: number
  opened: boolean
  at: Vec3
  close: number
  lifted: Array<KayoHold & { died: number | null }>
  /** The bundle has none: always empty. */
  guns: KayoHold[]
  track: TrackRow[]
}
export type HushShape = FlowShape | DisplacementShape | FlashbulbShape | SuspensionShape

/** Hush's timings (ms) and sizes (m), from the game files and the page's files of 301cef9d. */
export const HUSH_TIMES = {
  /** Flow: from the cast to her throw; how long she flies when her way does not tell. */
  wait: 704, flies: 1250,
  /** The straight leg of a ball she turned (cm/s), how much its samples may differ from it, and how late it starts (ms). */
  straight: 3500, near: 40, tick: 8,
  /** Displacement: in her hand before the throw; from its opening to the drag; how long that is; its reach, to a player's middle; two dragged this near each other run into each other (m); the concuss. */
  inHand: 805, pull: 804, drag: 500, radius: 6.3, meet: 1.7, daze: 1700,
  /** Flashbulb: the wind-up; the held one's flight; a glance this short is not drawn. */
  windup: 500, held: 304, glance: 100,
  /** Suspension: its reach; how long it holds; who rose this much half a second in hangs in it (m). */
  dome: 7, lift: 4000, rose: 1,
} as const

const CLS = {
  flow: 'GameObject_Paprika_4_PullBlast_C',
  ball: 'Projectile_Paprika_E_RedirectPull_C', ballHeld: 'Projectile_Paprika_E_RedirectPull_Underhand_C', area: 'GameObject_Paprika_E_RedirectPullArea_C',
  flash: 'Projectile_Paprika_Q_RedirectFlash_C', flashHeld: 'Projectile_Paprika_Q_RedirectFlash_Underhand_C',
  bend: 'Projectile_Paprika_X_FullBendPop_C', zone: 'GameObject_Paprika_X_LevitateZone_C',
} as const

const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const GRAVITY = -756

/** When she lands after `open`: her fall ends (her height stops dropping), or the usual flight. */
export function landing(rows: Row[], open: number): number {
  const way = rows.filter(r => r[0] >= open - 120 && r[0] <= open + 2200)
  for (let i = 2; i + 1 < way.length; i++) {
    const [a, b, c] = [way[i - 1], way[i], way[i + 1]], za = a[6] as number, zb = b[6] as number, zc = c[6] as number
    if (b[0] < open + 350 || za - zb < 12 || zb - zc > 10) continue
    // Between the two samples: where the fall, as fast as the last whole step or faster, reaches the floor.
    const before = way[i - 2], speed = Math.max(((before[6] as number) - za) / (a[0] - before[0]), 0) + 0.075
    return Math.round(Math.min(b[0], a[0] + (za - zb) / speed))
  }
  return open + HUSH_TIMES.flies
}

/**
 * The way of a ball she can turn once, to `at` (cm) at `landed`: its arc with the bounces, the corner, then a straight line at 35 m/s. The
 * corner is where the arc comes nearest to that line, or, turned after its last sample, where that speed just gets it there.
 */
export function bentFlight(e: ReplayEffect, landed: number, at: Vec3): { redirect: number | null; corner: Vec3 | null; bounces: Array<[number, Vec3]>; points: Sample[] } {
  const T = HUSH_TIMES, all = samplesOf(e, e.start, landed - 1), first = all.findIndex(s => Math.abs(Math.hypot(...s[2]) - T.straight) <= T.near)
  const pre = first < 0 ? [...all] : all.slice(0, first), post = first < 0 ? null : all[first], bounces: Array<[number, Vec3]> = []
  if (!pre.length || pre[0][0] > e.start) pre.unshift([e.start, spotOf(e), pre[0]?.[2] ?? [0, 0, 0]])
  const [t0, p0, v0] = pre[pre.length - 1]
  const arc = (t: number): Vec3 => { const s = (t - t0) / 1000; return [p0[0] + v0[0] * s, p0[1] + v0[1] * s, p0[2] + v0[2] * s + GRAVITY * s * s / 2] }
  let redirect: number | null = null, corner: Vec3 | null = null
  if (post) {
    let best = Infinity
    for (let t = t0; t <= post[0]; t++) {
      const s = (post[0] - t) / 1000, line: Vec3 = [post[1][0] - post[2][0] * s, post[1][1] - post[2][1] * s, post[1][2] - post[2][2] * s], d = far(arc(t), line)
      if (d < best) { best = d; redirect = t; corner = line }
    }
    // The straight leg starts a tick after the turn (8 ms in every throw of 301cef9d).
    const late = Math.min(T.tick, post[0] - (redirect as number)) / 1000
    redirect = (redirect as number) + late * 1000
    corner = [0, 1, 2].map(k => (corner as Vec3)[k] + post[2][k] * late) as Vec3
  } else if (far(arc(landed), at) > 60) {
    let best = 120
    for (let t = t0; t < landed - 10; t++) {
      const d = Math.abs(far(arc(t), at) - T.straight * (landed - t) / 1000)
      if (d < best) { best = d; redirect = t; corner = arc(t) }
    }
  }
  if (redirect === null || !corner) return { redirect: null, corner: null, bounces, points: fillFlight(pre, landed, at, null, bounces) }
  const points = fillFlight(pre, redirect, corner, null, bounces), long = Math.max(landed - redirect, 1), v = [0, 1, 2].map(k => (at[k] - corner[k]) / long * 1000) as Vec3
  for (let t = Math.ceil((redirect + 1) / 10) * 10; t < landed; t += 10) points.push([t, [0, 1, 2].map(k => corner[k] + (at[k] - corner[k]) * (t - redirect) / long) as Vec3, v])
  points.push([landed, at, v])
  return { redirect, corner, bounces, points }
}

/** Every Flow, Displacement, Flashbulb and Suspension of the match the 3D layer can draw, in time order. */
export function hushShapes(bundle: ReplayBundle): HushShape[] {
  const T = HUSH_TIMES, shapes: HushShape[] = []
  const hers = bundle.effects.map((e, index) => ({ e, index })).filter(({ e }) => e.z !== undefined && /_Paprika_/.test(e.cls))
  if (!hers.length) return shapes
  const over = (t: number) => Math.min(roundEnd(bundle, t), bundle.match?.durationMs ?? Infinity)
  const after = (cls: string, owner: string | null, t: number) => hers.find(({ e }) => isA(e, cls) && e.owner === owner && Math.abs(e.start - t) <= 60)
  const alive = (t: number) => bundle.players.flatMap(p => { const rows = rowsOf(bundle, p.subject), now = trackAt(rows, t); return now?.alive ? [{ who: p.subject, rows, p: stagePoint(now.p) }] : [] })
  for (const { e, index } of hers) {
    const stop = over(e.start), base = { effect: index, side: sideOf(bundle, e.owner) }, own = e.owner ? rowsOf(bundle, e.owner) : []
    if (isA(e, CLS.flow)) {
      const dead = e.owner ? deathIn(bundle, e.owner, e.start, e.start + 2200) : null, landed = Math.min(landing(own, e.start), dead ?? Infinity)
      shapes.push({
        ...base, kind: 'flow', effects: [index], from: e.start - T.wait, until: Math.min(stop, Math.max(e.start + 420, landed + 500)), cast: e.start - T.wait, open: e.start, at: stagePoint(spotOf(e)),
        yaw: e.rot?.[1] ?? 0, pitch: ((e.rot?.[0] ?? 0) + 540) % 360 - 180, landed, path: wayOf(own, e.start - T.wait - 100, landed + 300),
      })
      continue
    }
    if (!e.pop) continue
    const [landed, x, y, z] = e.pop
    if (isA(e, CLS.ball) || isA(e, CLS.ballHeld)) {
      const area = after(CLS.area, e.owner, landed), end: Vec3 = area ? spotOf(area.e) : [x, y, z], { redirect, corner, bounces, points } = bentFlight(e, landed, end), at = stagePoint(end), from = landed + T.pull
      const caught = area ? alive(from).filter(p => far(p.p, at) <= T.radius) : []
      const pulls = caught.map(({ who, rows }): HushPull => {
        const to = deathIn(bundle, who, from, from + T.drag) ?? from + T.drag
        // The first moment another one dragged in is right beside them.
        let hit: number | null = null
        for (let t = from + 50; t <= to && hit === null; t += 25) {
          const me = trackAt(rows, t)
          if (me && caught.some(o => { const it = o.who === who ? null : trackAt(o.rows, t); return it?.alive && far(stagePoint(it.p), stagePoint(me.p)) < T.meet })) hit = t
        }
        const daze: [number, number] | null = hit === null ? null : [hit, deathIn(bundle, who, hit, hit + T.daze) ?? hit + T.daze]
        return { who, from, to, blocked: hit === null ? [] : [hit], daze, path: wayOf(rows, from - 100, (daze?.[1] ?? to) + 300) }
      })
      shapes.push({
        ...base, kind: 'displacement', effects: area ? [index, area.index] : [index], from: e.start - T.inHand, until: Math.min(stop, Math.max(landed + 2800, ...pulls.map(p => (p.daze?.[1] ?? p.to) + 300))), launch: e.start,
        redirect, corner: corner && stagePoint(corner), landed, at, bounces: bounces.map(([t, p]) => [Math.round(t), ...stagePoint(p)]), hand: wayOf(own, e.start - T.inHand - 100, e.start + 50), track: track(points),
        opened: area !== undefined, close: area?.e.end ?? landed + 1305, pulls,
      })
    } else if (isA(e, CLS.flash) || isA(e, CLS.flashHeld)) {
      const held = isA(e, CLS.flashHeld), end: Vec3 = [x, y, z], at = stagePoint(end), launch = held ? Math.max(e.start, landed - T.held) : e.start
      // She may die, or the round end, before it goes off.
      const gone = e.end !== null && e.end > e.start && e.end < landed + T.windup - 40, blow = gone || landed + T.windup > stop ? null : landed + T.windup
      let flight: ReturnType<typeof bentFlight>
      if (held) {
        // It leaves her hand: 45 cm before her, 40 cm over her middle.
        const me = e.owner ? trackAt(own, launch) : null, p = me?.p ?? spotOf(e), d = Math.hypot(end[0] - p[0], end[1] - p[1]) || 1, hand: Vec3 = me ? [p[0] + (end[0] - p[0]) / d * 45, p[1] + (end[1] - p[1]) / d * 45, p[2] + 40] : p
        const long = Math.max(landed - launch, 1), v = [0, 1, 2].map(k => (end[k] - hand[k]) / long * 1000) as Vec3
        flight = { redirect: null, corner: null, bounces: [], points: [[launch, hand, v], [landed, end, v]] }
      } else flight = bentFlight(e, landed, end)
      const blinded = blow === null ? [] : Object.entries(bundle.blinds ?? {}).flatMap(([who, spans]) => spans.filter(([a, b]) => a >= blow - 60 && a <= blow + 120 && b - a > T.glance).map(([a, b]): KayoHold => {
        const to = deathIn(bundle, who, a, b) ?? b
        return { who, from: a, to, path: wayOf(rowsOf(bundle, who), a - 100, to + 300) }
      }))
      shapes.push({
        ...base, kind: 'flashbulb', effects: [index], from: e.start, until: Math.min(stop, Math.max((blow ?? landed) + 600, ...blinded.map(b => b.to + 250))), launch, held, redirect: flight.redirect, corner: flight.corner && stagePoint(flight.corner),
        landed, at, blow, blinded, bounces: flight.bounces.map(([t, p]) => [Math.round(t), ...stagePoint(p)]), hand: held ? wayOf(own, e.start, launch + 50) : [], track: track(flight.points),
      })
    } else if (isA(e, CLS.bend)) {
      const zone = after(CLS.zone, e.owner, landed), end: Vec3 = zone ? spotOf(zone.e) : [x, y, z], at = stagePoint(end), samples = samplesOf(e, e.start, landed - 8)
      if (!samples.length || samples[0][0] > e.start) samples.unshift([e.start, spotOf(e), samples[0]?.[2] ?? [0, 0, 0]])
      const lifted = !zone ? [] : alive(landed).filter(p => far(p.p, at) <= T.dome + 1.5).flatMap(({ who, rows, p }) => {
        const died = deathIn(bundle, who, landed, landed + T.lift), up = trackAt(rows, landed + 500)
        return up && stagePoint(up.p)[2] - p[2] >= T.rose ? [{ who, from: landed, to: died ?? landed + T.lift, path: wayOf(rows, landed - 100, landed + T.lift + 700), died }] : []
      })
      shapes.push({
        ...base, kind: 'suspension', effects: zone ? [index, zone.index] : [index], from: e.start, until: Math.min(stop, landed + 5900), launch: e.start, landed, opened: zone !== undefined, at, close: zone ? landed + 4600 : landed, lifted, guns: [],
        track: track([...samples, [landed, end, samples[samples.length - 1][2]]]),
      })
    }
  }
  return shapes.sort((a, b) => a.from - b.from)
}
