/**
 * Tejo's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.40): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "stealthdrone", "delivery", "salvo" and "armageddon"), made here from the
 * bundle's own records. Checked against the page's files of 0f3f6aa8 (checks/tejo_shapes_vs_page.ts there):
 *
 *   stealthdrone  Stealth Drone (Pawn_Cashew_4_Spider; its way and turn are in the bundle's pawns). It ends in a pulse
 *                 (GameObject_Cashew_4_SonarPing), or without one: out of time after 6.3 s, sooner it was shot. `suppressed`: every enemy
 *                 the front passes within 16 m, for 8 s, worked out from where they are (the bundle has no record of it); a wall in between
 *                 stops it, which is the 3D layer's to say from the map (tejoMap.js: inSight).
 *   delivery      Special Delivery (Projectile_Cashew_Q_ShellShockGrenade, ..._Bounce the other throw): the blast is its end, it sticks
 *                 0.9 s before. `who`: everyone within the blast's 5.25 m, worked out too.
 *   salvo         Guided Salvo, one shape a rocket: its marker (GameObject_Cashew_E_MapMissileMarker, ..._SecondRocket) stands from the
 *                 launch to the landing, where the mortar (GameObject_Cashew_E_AirStrikeMortar) starts; its way is the pawn's
 *                 (AIPawn_Cashew_E_SeekingTargetMissile). The three blasts come at fixed times after it.
 *   armageddon    Armageddon (GameObject_Cashew_X_SegmentManager: where it starts and which way): 16 steps of 2 m, each with four blasts at
 *                 fixed times. The heights of the steps whose GameObject_Cashew_X_Segment the bundle has; the rest (null) are the 3D
 *                 layer's to find on the map (tejoMap.js).
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a victim's `path` is their middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Tejo stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle } from '../../replayBundle.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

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
/** A pawn's middle and turn over time: [t, x, y, z, yaw (Unreal degrees)]. */
export type TejoPath = Array<[number, number, number, number, number]>
export interface StealthDroneShape extends ShapeBase {
  kind: 'stealthdrone'
  /** When he sets it off (null: he did not), when it ends, and how. */
  set: number | null
  end: number
  how: 'pulse' | 'shot' | 'timeout'
  path: TejoPath
  /** Everyone in reach; the 3D layer leaves out who has a wall in between. */
  suppressed: KayoHold[]
}
export interface DeliveryShape extends ShapeBase {
  kind: 'delivery'
  stuck: number
  blast: number
  /** The other throw, which goes on after its first touch. */
  bounce: boolean
  bounces: Array<[number, number, number, number]>
  track: TrackRow[]
  who: KayoHold[]
}
export interface SalvoShape extends ShapeBase {
  kind: 'salvo'
  second: boolean
  /** It turns down for good, it is in the floor, the last of it is gone. */
  slam: number
  landed: number
  close: number
  path: TejoPath
  blasts: number[]
}
export interface ArmageddonShape extends ShapeBase {
  kind: 'armageddon'
  yaw: number
  close: number
  steps: Array<{ z: number | null; blasts: number[] }>
}
export type TejoShape = StealthDroneShape | DeliveryShape | SalvoShape | ArmageddonShape

/** Tejo's timings (ms) and sizes (m), from the game files and the raw replay of 0f3f6aa8. */
export const TEJO_TIMES = {
  hop: 405, pulse: 665, reach: 16, held: 8003, body: 0.65, runs: 6200, tail: 1100,
  stuck: 906, concussed: 2600, blastReach: 5.25, blastTail: 1000,
  slam: 148, blasts: [1254, 2058, 2863], gone: 3700,
  first: 2753, step: 250.2, strip: 8300,
} as const

const CLS = {
  drone: /Pawn_Cashew_4_Spider/, ping: 'GameObject_Cashew_4_SonarPing_C', nade: /Projectile_Cashew_Q_ShellShockGrenade/, marker: /GameObject_Cashew_E_MapMissileMarker/,
  rocket: /AIPawn_Cashew_E_SeekingTargetMissile/, mortar: 'GameObject_Cashew_E_AirStrikeMortar_C', strike: 'GameObject_Cashew_X_SegmentManager_C', segment: 'GameObject_Cashew_X_Segment_C',
} as const
const RAD = Math.PI / 180
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** The way of the pawn an effect is, from the bundle's pawns: [t, x, y, z, yaw], in time order. */
export function pawnWay(bundle: ReplayBundle, cls: RegExp, owner: string | null, from: number, to: number): TejoPath {
  let best: TejoPath = [], off = 400
  for (const p of bundle.pawns?.items ?? []) {
    if (!cls.test(p.cls) || p.owner !== owner || Math.abs(p.from - from) >= off) continue
    off = Math.abs(p.from - from)
    best = p.samples.filter(s => s[0] >= from && s[0] <= to && s[4] !== undefined).map(([t, x, y, yaw, z]) => [t, ...stagePoint([x, y, z as number]), yaw])
  }
  return best
}
/** A way with samples a tenth of a second apart, rounded through them every 20 ms (each leg as fast at its ends as its neighbours let it be). */
export function rounded(way: TejoPath): TejoPath {
  const out: TejoPath = []
  const speed = (i: number, k: 1 | 2 | 3) => { const a = way[Math.max(i - 1, 0)], b = way[Math.min(i + 1, way.length - 1)]; return b[0] > a[0] ? (b[k] - a[k]) / (b[0] - a[0]) : 0 }
  for (let i = 0; i + 1 < way.length; i++) {
    const a = way[i], b = way[i + 1], ms = b[0] - a[0], turn = ((b[4] - a[4] + 540) % 360 + 360) % 360 - 180
    for (let t = 0; t < ms; t += 20) {
      const f = t / ms, g = 1 - f
      const at = ([1, 2, 3] as const).map(k => a[k] * (1 + 2 * f) * g * g + speed(i, k) * ms * f * g * g + b[k] * f * f * (3 - 2 * f) - speed(i + 1, k) * ms * f * f * g)
      out.push([a[0] + t, at[0], at[1], at[2], a[4] + turn * f])
    }
  }
  if (way.length) out.push(way[way.length - 1])
  return out
}

/** A stay of someone's, cut by their death and the round's end. */
export function holdOf(bundle: ReplayBundle, who: string, from: number, lasts: number, stop: number): KayoHold {
  const end = Math.min(from + lasts, stop), to = Math.round(deathIn(bundle, who, from, end) ?? end)
  return { who, from, to, path: wayOf(rowsOf(bundle, who), from - 100, to + 350) }
}

function stealthDroneShape(bundle: ReplayBundle, index: number, stop: number): StealthDroneShape {
  const e = bundle.effects[index], T = TEJO_TIMES, last = e.end ?? Math.min(e.start + 6600, stop)
  const p = bundle.effects.findIndex(x => isA(x, CLS.ping) && x.owner === e.owner && x.z !== undefined && Math.abs(x.start - last) <= 80), ping = bundle.effects[p]
  const end = ping ? ping.start : last, way = pawnWay(bundle, CLS.drone, e.owner, e.start, end), first: TejoPath[number] = [e.start, ...stagePoint(spotOf(e)), way[0]?.[4] ?? e.rot?.[1] ?? 0]
  const path: TejoPath = way[0]?.[0] === e.start ? way : [first, ...way], at = ping ? stagePoint(spotOf(ping)) : path[path.length - 1].slice(1, 4) as Vec3
  const suppressed: KayoHold[] = [], team = bundle.players.find(x => x.subject === e.owner)?.team
  if (ping) for (const x of bundle.players) {
    if (x.team === team) continue
    const rows = rowsOf(bundle, x.subject)
    for (let ms = 0; ms <= T.pulse; ms += 10) {
      const q = trackAt(rows, end + ms)
      if (!q?.alive) break
      // (reached a little before the front is at their middle)
      if (far(stagePoint(q.p), at) - T.body > T.reach * ms / T.pulse) continue
      if (end + ms < stop) suppressed.push(holdOf(bundle, x.subject, end + ms, T.held, stop))
      break
    }
  }
  return {
    kind: 'stealthdrone', effect: index, effects: [index, ...(ping ? [p] : [])], from: e.start, until: Math.max(end + T.tail, ...suppressed.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch: e.start, at,
    set: ping ? end - T.hop : null, end, how: ping ? 'pulse' : end - e.start >= T.runs ? 'timeout' : 'shot', path, suppressed,
  }
}

function deliveryShape(bundle: ReplayBundle, index: number, stop: number): DeliveryShape | null {
  const e = bundle.effects[index], T = TEJO_TIMES, blast = e.end ?? (e.pop ? e.pop[0] + T.stuck : e.start + 1600), stuck = e.pop && e.pop[0] < blast - 700 ? e.pop[0] : blast - T.stuck
  if (stuck <= e.start || blast > stop + 200) return null
  const last: Vec3 | undefined = e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : samplesOf(e, e.start, stuck).pop()?.[1]
  if (!last) return null
  const at = stagePoint(last), bounce = /_Bounce/.test(e.cls), points = flightOf(e, stuck, last)
  const who = bundle.players.flatMap(p => {
    const q = trackAt(rowsOf(bundle, p.subject), blast)
    return q?.alive && far(stagePoint(q.p), at) <= T.blastReach ? [holdOf(bundle, p.subject, blast, T.concussed, stop)] : []
  })
  return {
    kind: 'delivery', effect: index, effects: [index], from: e.start, until: Math.max(blast + T.blastTail, ...who.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch: e.start, at, stuck, blast, bounce,
    bounces: bounce ? bouncesOf(points, stuck) : [], track: track(points), who,
  }
}
/** Where a flight's way breaks: its bounces, [t, x, y, z]. */
function bouncesOf(points: Sample[], stuck: number): DeliveryShape['bounces'] {
  const out: DeliveryShape['bounces'] = []
  for (let i = 1; i < points.length; i++) {
    const [t, p, v] = points[i], u = points[i - 1][2], n = Math.hypot(...u) * Math.hypot(...v)
    if (t < stuck - 40 && n > 0 && (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / n < 0.9 && t - (out[out.length - 1]?.[0] ?? -1e9) > 60) out.push([Math.round(t), ...stagePoint(p)])
  }
  return out
}

function salvoShape(bundle: ReplayBundle, index: number, stop: number): SalvoShape | null {
  const e = bundle.effects[index], T = TEJO_TIMES, spot = spotOf(e), landed = e.end ?? e.start + 1800
  if (landed <= e.start || e.start >= stop) return null
  const m = bundle.effects.findIndex(x => isA(x, CLS.mortar) && x.owner === e.owner && Math.abs(x.start - landed) <= 120 && Math.hypot(x.x - e.x, x.y - e.y) < 200), slam = landed - T.slam, at = stagePoint(spot)
  let way = pawnWay(bundle, CLS.rocket, e.owner, e.start, slam)
  if (way.length < 2) {
    // No way of its own in the file: up from him and over.
    const from = e.owner ? trackAt(rowsOf(bundle, e.owner), e.start) : null, a = from ? stagePoint(from.p) : at
    way = [[e.start, a[0], a[1], a[2] + 1, 0], [e.start + 250, a[0], a[1], a[2] + 4, 0], [slam, at[0], at[1], at[2] + 3, 0]]
  }
  if (way[0][0] > e.start) way.unshift([e.start, way[0][1], way[0][2], way[0][3], way[0][4]])
  const path = rounded(way), close = Math.min(landed + T.gone, stop)
  return {
    kind: 'salvo', effect: index, effects: [index, ...(m < 0 ? [] : [m])], from: e.start, until: close, side: sideOf(bundle, e.owner), launch: e.start, at, second: /SecondRocket/.test(e.cls), slam: Math.max(slam, path[path.length - 1][0]), landed, close, path,
    blasts: T.blasts.map(ms => landed + ms).filter(t => t < stop),
  }
}

function armageddonShape(bundle: ReplayBundle, index: number, stop: number): ArmageddonShape | null {
  const e = bundle.effects[index], T = TEJO_TIMES
  if (e.rot === undefined) return null
  const yaw = e.rot[1], c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD), effects = [index]
  const steps: ArmageddonShape['steps'] = Array.from({ length: 16 }, (_, n) => ({ z: null, blasts: [0, 1, 2, 3].map(m => Math.round(e.start + T.first + (n + m) * T.step)).filter(t => t < stop) }))
  bundle.effects.forEach((x, i) => {
    if (!isA(x, CLS.segment) || x.owner !== e.owner || x.start < e.start || x.start > e.start + 8000) return
    effects.push(i)
    const n = Math.round((((x.x - e.x) * c + (x.y - e.y) * s) / 100 - 1) / 2)
    if (n >= 0 && n < 16 && x.z !== undefined) steps[n].z ??= x.z / 100
  })
  return { kind: 'armageddon', effect: index, effects, from: e.start, until: Math.min(e.start + T.strip, stop), side: sideOf(bundle, e.owner), launch: e.start, at: stagePoint(spotOf(e)), yaw, close: Math.min(e.end ?? e.start + 8000, stop), steps }
}

/** Every Tejo ability of the match the 3D layer can draw, in time order. */
export function tejoShapes(bundle: ReplayBundle): TejoShape[] {
  const shapes: TejoShape[] = []
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Cashew_/.test(e.cls)) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity)
    const s = CLS.drone.test(e.cls) ? stealthDroneShape(bundle, index, stop) : CLS.nade.test(e.cls) ? deliveryShape(bundle, index, stop) : CLS.marker.test(e.cls) ? salvoShape(bundle, index, stop) : isA(e, CLS.strike) ? armageddonShape(bundle, index, stop) : null
    if (s) shapes.push(s)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
