/**
 * Waylay's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.46): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "saturate", "lightspeed", "refract" and "convergentpaths"), made here from the
 * bundle's own records. Checked against the page's files of 80d407de (checks/waylay_shapes_vs_page.ts there):
 *
 *   saturate         Saturate (Projectile_Terra_C_TimeSlowGrenade, then its Explosion where it lands): a second after the throw it stops and
 *                    falls straight down; 0.6 s after it lands it bursts and slows everyone but her within 6 m.
 *   lightspeed       Lightspeed: no record of its own, so from her Q cast and her track: two dashes 0.49 s apart, or one if she stands still then.
 *   refract          Refract (GameObject_Terra_E_RewindTime_RewindTarget): her marker; `back` and `arrive` from the ball of light the others see
 *                    (Projectile_Terra_E_RewindTime_ForObservers), or how it ended without one.
 *   convergentpaths  Convergent Paths (GameObject_Terra_X_DelayedBeam_Beam): the strip and its three bands; `slowed`: who stands in a band as it
 *                    opens.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y = Unreal
 * x / 100, z = Unreal z / 100, metres); someone's `path` is their middle, [t, x, y, z] or [t, x, y, z, yaw]. Times are the bundle's. A bundle
 * from before 0.9.0 has no heights: it gives no shapes, and Waylay stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle } from '../../replayBundle.ts'
import { heldBy, turnedWay } from './breachShapes.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'
import type { TejoPath } from './tejoShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`; below 0 a cast's (-1 - index), for what has no effect. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  launch: number
  end: number
  /** Where she is and faces around the cast. */
  hand: TejoPath
}
export interface SaturateShape extends ShapeBase {
  kind: 'saturate'
  /** From when she has it in her hand: by the clock, the bundle does not say. */
  ready: number
  track: TrackRow[]
  /** When it stops in the air and falls, if it is still flying a second after the throw. */
  drop: number | null
  land: number
  at: Vec3
  burst: number
  slowed: KayoHold[]
}
export interface LightspeedShape extends ShapeBase {
  kind: 'lightspeed'
  ready: number
  second: number | null
  path: TejoPath
}
export interface RefractShape extends ShapeBase {
  kind: 'refract'
  at: Vec3
  yaw: number
  /** From when she flies back, and when she is there (or when the marker went). */
  back: number | null
  arrive: number
  how: 'rewind' | 'dead' | 'out'
  path: TejoPath
}
export interface ConvergentpathsShape extends ShapeBase {
  kind: 'convergentpaths'
  ready: number
  cast: number
  at: Vec3
  yaw: number
  opens: [number, number, number]
  slowed: Array<KayoHold & { band: number }>
  /** Her own speed: from when to when. */
  run: number
  over: number
}
export type WaylayShape = SaturateShape | LightspeedShape | RefractShape | ConvergentpathsShape

/** Waylay's timings (ms) and sizes (m), from the game files and the raw replay of 80d407de. */
export const WAYLAY_TIMES = {
  hands: 1500, after: 400,
  ballReady: 700, stops: 1001, falls: 6250, burst: 602, reach: 6, slow: 3000,
  dashReady: 1000, second: 487, force: 400, moves: 3, dashed: 700,
  mark: 9200,
  beamReady: 1700, cast: 600, bands: [1125, 1257, 1391], band: 2.25, long: 36, tall: 12.5, slowed: 6000, run: 993, runs: 7000,
} as const

const WAYLAY_ID = 'df1cb487-4902-002e-5c17-d28e83e78588'
const CLS = { ball: 'Projectile_Terra_C_TimeSlowGrenade_C', burst: 'GameObject_Terra_C_TimeSlowGrenade_Explosion_C', mark: 'GameObject_Terra_E_RewindTime_RewindTarget_C', light: 'Projectile_Terra_E_RewindTime_ForObservers_C', beam: 'GameObject_Terra_X_DelayedBeam_Beam_C' } as const
const RAD = Math.PI / 180

/** Everyone alive but her whose middle is `inside` at `t`. */
function caught(bundle: ReplayBundle, owner: string | null | undefined, t: number, inside: (q: Vec3) => boolean): string[] {
  return bundle.players.filter(p => {
    const s = p.subject === owner ? null : trackAt(rowsOf(bundle, p.subject), t)
    return !!s?.alive && inside(stagePoint(s.p))
  }).map(p => p.subject)
}

function saturateShape(bundle: ReplayBundle, index: number, stop: number): SaturateShape | null {
  const e = bundle.effects[index], T = WAYLAY_TIMES
  let b = -1
  bundle.effects.forEach((x, i) => { if (isA(x, CLS.burst) && x.owner === e.owner && x.start > e.start && x.start - e.start < 6000 && (b < 0 || x.start < bundle.effects[b].start)) b = i })
  if (b < 0 || bundle.effects[b].start >= stop) return null
  const launch = e.start, land = bundle.effects[b].start, spot = spotOf(bundle.effects[b]), at = stagePoint(spot), burst = land + T.burst, drop = land > launch + T.stops ? launch + T.stops : null
  let way: Sample[]
  if (drop === null) way = flightOf(e, land, spot)
  else {
    // In the air to where it stops (over where it lands), then straight down, faster and faster.
    const rows = (e.flight ?? []).filter(r => r[0] <= drop), last = rows[rows.length - 1], s = last ? (drop - last[0]) / 1000 : 0, top: Vec3 = [spot[0], spot[1], last ? last[3] + last[6] * s : spotOf(e)[2]]
    way = flightOf({ ...e, flight: rows }, drop, top)
    for (let t = drop + 16; t < land; t += 16) { const f = (t - drop) / 1000; way.push([t, [top[0], top[1], Math.max(spot[2], top[2] - T.falls / 2 * f * f)], [0, 0, -T.falls * f]]) }
    way.push([land, spot, [0, 0, -T.falls * (land - drop) / 1000]])
  }
  const slowed = burst < stop ? caught(bundle, e.owner, burst, q => Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]) <= T.reach).map(who => heldBy(bundle, who, burst, T.slow, stop)) : [], end = Math.min(burst + 1000, stop)
  return {
    kind: 'saturate', effect: index, effects: [index, b], from: launch - T.ballReady, until: Math.max(end, ...slowed.map(h => h.to + 350)), side: sideOf(bundle, e.owner), ready: launch - T.ballReady, launch, end, hand: turnedWay(bundle, e.owner, launch - T.hands, launch + T.after),
    track: track(way), drop, land, at, burst, slowed,
  }
}

function lightspeedShape(bundle: ReplayBundle, index: number, stop: number): LightspeedShape | null {
  const c = bundle.casts[index], T = WAYLAY_TIMES, launch = c.t, rows = rowsOf(bundle, c.player), dead = deathIn(bundle, c.player, launch, launch + T.second + T.dashed) ?? Infinity
  const a = trackAt(rows, launch + T.second), b = trackAt(rows, launch + T.second + T.force), moved = a && b ? Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]) / 100 : 0
  const second = moved > T.moves && launch + T.second < Math.min(dead, stop) ? launch + T.second : null, last = second ?? launch, end = Math.min(last + 1100, stop), path = turnedWay(bundle, c.player, launch - 160, Math.min(last + T.dashed, dead, stop))
  return path.length < 2 ? null : {
    kind: 'lightspeed', effect: -1 - index, effects: [], from: launch - T.dashReady, until: end, side: sideOf(bundle, c.player), ready: launch - T.dashReady, launch, second, end, hand: turnedWay(bundle, c.player, launch - T.hands, launch + 100), path,
  }
}

function refractShape(bundle: ReplayBundle, index: number, stop: number): RefractShape {
  const e = bundle.effects[index], T = WAYLAY_TIMES, launch = e.start, arrive = Math.min(e.end ?? launch + T.mark, stop), at = stagePoint(spotOf(e)), own = [index]
  const l = bundle.effects.findIndex(x => isA(x, CLS.light) && x.owner === e.owner && x.start > launch && x.start < arrive), back = l < 0 ? null : bundle.effects[l].start
  if (l >= 0) own.push(l)
  const how = back !== null ? 'rewind' : e.owner && deathIn(bundle, e.owner, launch, arrive + 60) !== null ? 'dead' : 'out', end = Math.min(arrive + (how === 'rewind' ? 1600 : 900), stop)
  return {
    kind: 'refract', effect: index, effects: own, from: launch, until: end, side: sideOf(bundle, e.owner), launch, end, hand: turnedWay(bundle, e.owner, launch - 100, arrive + (how === 'rewind' ? 1000 : 100)),
    at, yaw: e.rot?.[1] ?? 0, back, arrive, how, path: back === null ? [] : turnedWay(bundle, e.owner, back - 200, arrive + 100),
  }
}

function convergentpathsShape(bundle: ReplayBundle, index: number, stop: number): ConvergentpathsShape {
  const e = bundle.effects[index], T = WAYLAY_TIMES, launch = e.start, at = stagePoint(spotOf(e)), yaw = e.rot?.[1] ?? 0, dx = Math.sin(yaw * RAD), dy = Math.cos(yaw * RAD), slowed: ConvergentpathsShape['slowed'] = []
  const opens = T.bands.map(b => launch + b) as [number, number, number]
  opens.forEach((t, band) => {
    if (t >= stop) return
    for (const who of caught(bundle, e.owner, t, q => {
      const x = q[0] - at[0], y = q[1] - at[1], along = x * dx + y * dy, off = Math.abs(x * dy - y * dx)
      return along >= 0 && along <= T.long && off >= band * T.band && off <= (band + 1) * T.band && Math.abs(q[2] - at[2]) <= T.tall
    })) if (!slowed.some(h => h.who === who)) slowed.push({ ...heldBy(bundle, who, t, T.slowed, stop), band })
  })
  const run = launch + T.run, last = Math.min(run + T.runs, stop), over = Math.round((e.owner ? deathIn(bundle, e.owner, run, last) : null) ?? last), end = Math.min(Math.max(over, launch + 3000), stop)
  return {
    kind: 'convergentpaths', effect: index, effects: [index], from: launch - T.beamReady, until: Math.max(end, ...slowed.map(h => h.to + 350)), side: sideOf(bundle, e.owner), ready: launch - T.beamReady, cast: launch - T.cast, launch, end,
    hand: turnedWay(bundle, e.owner, launch - T.beamReady - 100, over), at, yaw, opens, slowed, run, over,
  }
}

/** Every Waylay ability of the match the 3D layer can draw, in time order. */
export function waylayShapes(bundle: ReplayBundle): WaylayShape[] {
  const shapes: Array<WaylayShape | null> = [], stopAt = (t: number) => Math.min(roundEnd(bundle, t), bundle.match?.durationMs ?? Infinity)
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Terra_/.test(e.cls)) return
    if (isA(e, CLS.ball)) shapes.push(saturateShape(bundle, index, stopAt(e.start)))
    else if (isA(e, CLS.mark)) shapes.push(refractShape(bundle, index, stopAt(e.start)))
    else if (isA(e, CLS.beam)) shapes.push(convergentpathsShape(bundle, index, stopAt(e.start)))
  })
  const her = new Set(bundle.players.filter(p => p.agentId?.toLowerCase() === WAYLAY_ID).map(p => p.subject))
  bundle.casts.forEach((c, index) => { if (c.slot === 'Q' && her.has(c.player)) shapes.push(lightspeedShape(bundle, index, stopAt(c.t))) })
  return shapes.filter(s => s !== null).sort((a, b) => a.from - b.from)
}
