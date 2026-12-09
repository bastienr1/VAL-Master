/**
 * Sova's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test
 * page's exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its Sova part:
 * "bolt", "recon", "drone", "fury"), made here from the bundle's own records, so the app and the page
 * draw the same:
 *
 *   bolt    Shock Bolt: its flight every 10 ms with its bounces, to where it lands (its blast's spot).
 *   recon   Recon Bolt: its flight with its bounces, where it stuck and which way out of the surface (the
 *           SonarBolt's turn: its +X), and each ping, whose wave the map draws (SONAR, in mapStage.js).
 *   drone   Owl Drone: its path and where Sova looks through it (the pawn's samples), how it ended, and its
 *           dart on the enemy it hit, riding that enemy's track, with the dart's two pings.
 *   fury    Hunter's Fury: each shot's charge and fire (reducer 0.9.1: the cast's `shots`), with Sova's eyes
 *           and aim through the use (his track's height and pitch).
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player).
 * Tracks and points are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100).
 * A Hunter's Fury has no effect of its own: its `effect` is minus one minus its cast's index, a key only.
 * A bundle from before 0.9.0 gives no shapes; before 0.9.1, no Hunter's Fury. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { fillFlight, samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

export type SovaSide = 'ally' | 'enemy'

interface ShapeBase {
  /** The main effect's index in `bundle.effects` (a Hunter's Fury: minus one minus its cast's index). */
  effect: number
  /** Every effect the shape draws (its 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  from: number
  until: number
  side: SovaSide
}
/** [t, x, y, z]: a bounce's time and spot. */
export type Bounce = [number, number, number, number]
export interface BoltShape extends ShapeBase {
  kind: 'bolt'
  launch: number
  landed: number
  /** When its blast's actor closed. */
  gone: number
  blast: Vec3
  bounces: Bounce[]
  track: TrackRow[]
}
export interface ReconShape extends ShapeBase {
  kind: 'recon'
  launch: number
  stuck: number
  at: Vec3
  /** Out of the surface it stuck to. */
  normal: Vec3
  /** When the bolt was gone (its second ping, or shot). */
  gone: number
  pings: Array<{ t: number; at: Vec3; close: number | null }>
  bounces: Bounce[]
  track: TrackRow[]
}
export interface DroneDart {
  hit: number
  /** Where the drone was as it shot. */
  from: Vec3
  at: Vec3
  close: number
  /** Stuck to an enemy: it rides their `path` at `offset` from their middle. */
  onEnemy: boolean
  pings: number[]
  offset?: Vec3
  path?: Array<[number, number, number, number]>
}
export interface DroneShape extends ShapeBase {
  kind: 'drone'
  open: number
  close: number
  end: 'expired' | 'destroyed'
  track: TrackRow[]
  /** [t, yaw, pitch] (degrees, pitch up positive): where Sova looks through it. */
  look: Array<[number, number, number]>
  darts: DroneDart[]
}
export interface FuryShape extends ShapeBase {
  kind: 'fury'
  /** The cast (nothing is drawn before the first charge). */
  open: number
  close: number
  shots: Array<{ charge: number; fire: number }>
  /** [t, eye x, eye y, eye z, yaw, pitch]: Sova's eyes and aim. */
  aim: Array<[number, number, number, number, number, number]>
}
export type SovaShape = BoltShape | ReconShape | DroneShape | FuryShape

/** The page's numbers for how long each lasts after its last event (ms). */
export const SOVA_ENDS = {
  /** Shock Bolt: armed 0.4 s where it lands, then its blast 0.45 s (SHOCK). */
  shock: 850,
  /** A Recon Bolt's wave: 30 m in 1.875 s (RECON.waveMs). */
  wave: 1875,
  /** Without its close in the replay, a stuck Recon Bolt is gone 2.4 s after it stuck. */
  reconLife: 2400,
  /** The Owl Drone's burst when it ends: shot down, or ran out. */
  destroyed: 450,
  expired: 350,
  /** Hunter's Fury: each beam fades in 1.0 s (FURY.beamMs). */
  beam: 1000,
} as const
/** The drone's dart: first ping 1.6 s after it hits, then 1.2 s later, two in all (InitialPingDelay, DelayBetweenPings, TotalPings). */
const DART = { first: 1600, again: 1200, pings: 2, life: 7000 }
/** A drone that lived this long ran out of time (7 s); shorter, it was shot down. */
const DRONE_LIFE_MS = 6900
/** Sova's eyes over the middle of his body, as the track's height is (93.3 cm over the feet). */
const EYE_ABOVE_MIDDLE = 0.69

const CLS = {
  bolt: 'Projectile_Hunter_4_ExplosiveBolt_C',
  blast: 'GameObject_Hunter_4_ExplosiveBolt_Explosion_C',
  shot: 'Projectile_Hunter_Q_RevealBolt_C',
  sonar: 'GameObject_Hunter_Q_SonarBolt_C',
  ping: 'GameObject_Hunter_Q_SonarPing_C',
  drone: 'Pawn_Hunter_E_Drone_C',
  dart: 'GameObject_Hunter_E_Drone_RevealDart_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)
const DEG = Math.PI / 180
const spawnOf = (effect: ReplayEffect): Vec3 | null => (effect.z === undefined ? null : [effect.x, effect.y, effect.z])
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const signedPitch = (p: number) => ((((p + 180) % 360) + 360) % 360) - 180
const round4 = (v: number) => Math.round(v * 1e4) / 1e4
const bouncesOf = (list: Array<[number, Vec3]>): Bounce[] => list.map(([t, p]) => [Math.round(t), ...stagePoint(p)] as Bounce)

function sideOf(bundle: ReplayBundle, subject: string | null): SovaSide {
  return bundle.players.find(p => p.subject === subject)?.team === 'ENEMY' ? 'enemy' : 'ally'
}

/** Shock Bolt: flown, bounced, landed where its blast is (the exporter's "bolt"). */
function boltShape(bundle: ReplayBundle, index: number): BoltShape | null {
  const bolt = bundle.effects[index]
  if (bolt.end === null) return null
  const blastIndex = bundle.effects.findIndex(e => isA(e, CLS.blast) && e.owner === bolt.owner && Math.abs(e.start - bolt.end!) <= 30)
  const blast = blastIndex >= 0 ? bundle.effects[blastIndex] : null
  const at = blast ? spawnOf(blast) : null
  if (!blast || !at) return null
  const samples = samplesOf(bolt, bolt.start, bolt.end)
  if (!samples.length) return null
  const bounces: Array<[number, Vec3]> = []
  const points = fillFlight(samples, blast.start, at, null, bounces)
  return {
    kind: 'bolt', side: sideOf(bundle, bolt.owner), effect: index, effects: [index, blastIndex],
    from: bolt.start, until: blast.start + SOVA_ENDS.shock,
    launch: bolt.start, landed: blast.start, gone: blast.end ?? blast.start + SOVA_ENDS.shock, blast: stagePoint(at),
    bounces: bouncesOf(bounces), track: track(points),
  }
}

/** Recon Bolt: flown, stuck, pinged (the exporter's "recon"). */
function reconShape(bundle: ReplayBundle, index: number, used: Set<number>): ReconShape | null {
  const shot = bundle.effects[index]
  const limit = (shot.end ?? shot.start + 8000) + 50
  let sonarIndex = -1
  bundle.effects.forEach((e, i) => {
    if (!isA(e, CLS.sonar) || used.has(i) || e.owner !== shot.owner || e.start < shot.start || e.start > limit) return
    if (sonarIndex < 0 || e.start < bundle.effects[sonarIndex].start) sonarIndex = i
  })
  if (sonarIndex < 0) return null
  const sonar = bundle.effects[sonarIndex]
  const atCm = spawnOf(sonar)
  if (!atCm) return null
  const samples = samplesOf(shot, shot.start, sonar.start).filter(s => s[0] < sonar.start)
  if (!samples.length) return null
  used.add(sonarIndex)
  const bounces: Array<[number, Vec3]> = []
  const points = fillFlight(samples, sonar.start, atCm, null, bounces)
  // Its +X out of the surface: the actor's turn (pitch, yaw), swapped to the stage's axes.
  const p = (sonar.rot?.[0] ?? 0) * DEG, y = (sonar.rot?.[1] ?? 0) * DEG
  const n: Vec3 = [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), Math.sin(p)]
  const gone = sonar.end ?? sonar.start + SOVA_ENDS.reconLife
  const at = stagePoint(atCm)
  const effects = [index, sonarIndex]
  const pings: ReconShape['pings'] = []
  bundle.effects.forEach((e, i) => {
    const spot = spawnOf(e)
    if (!isA(e, CLS.ping) || !spot || e.start < sonar.start || e.start > gone + 50 || dist(stagePoint(spot), at) >= 1) return
    pings.push({ t: e.start, at: stagePoint(spot), close: e.end })
    effects.push(i)
  })
  pings.sort((a, b) => a.t - b.t)
  const lastPing = pings.length ? pings[pings.length - 1].t : sonar.start
  return {
    kind: 'recon', side: sideOf(bundle, shot.owner), effect: index, effects,
    from: shot.start, until: Math.max(gone, lastPing + SOVA_ENDS.wave),
    launch: shot.start, stuck: sonar.start, at, normal: [round4(n[1]), round4(n[0]), round4(n[2])], gone, pings,
    bounces: bouncesOf(bounces), track: track(points),
  }
}

/** Where a player's middle is, from their track: [t, x, y, z] on the stage's axes, from `from` to `to`. */
function pathOf(bundle: ReplayBundle, subject: string, from: number, to: number): Array<[number, number, number, number]> {
  const path: Array<[number, number, number, number]> = []
  for (const row of bundle.tracks.byPlayer[subject] ?? []) {
    const [t, x, y, , , , z] = row
    if (z === undefined || t < from || t > to) continue
    path.push([t, ...stagePoint([x, y, z])])
  }
  return path
}
const nearestRow = <R extends readonly number[]>(rows: readonly R[], t: number): R =>
  rows.reduce((best, row) => (Math.abs(row[0] - t) < Math.abs(best[0] - t) ? row : best), rows[0])

/** Owl Drone: its flight and look, how it ended, and its dart (the exporter's "drone"). */
function droneShape(bundle: ReplayBundle, index: number, used: Set<number>): DroneShape | null {
  const drone = bundle.effects[index]
  if (drone.end === null) return null
  let pawn = null
  for (const p of bundle.pawns.items) {
    if (!isA(p, CLS.drone) || p.owner !== drone.owner || p.to < drone.start || p.from > drone.end) continue
    if (!pawn || Math.abs(p.from - drone.start) < Math.abs(pawn.from - drone.start)) pawn = p
  }
  if (!pawn) return null
  const rows: TrackRow[] = []
  const look: DroneShape['look'] = []
  for (const [t, x, y, yaw, z, pitch] of pawn.samples) {
    if (z === undefined || t < drone.start || t > drone.end) continue
    if (rows.length && rows[rows.length - 1][0] >= t) continue
    const a = yaw * DEG
    rows.push([t, ...stagePoint([x, y, z]), round4(Math.sin(a)), round4(Math.cos(a)), 0])
    look.push([t, ((yaw % 360) + 360) % 360, signedPitch(pitch ?? 0)])
  }
  if (!rows.length) return null
  const side = sideOf(bundle, drone.owner)
  const effects = [index]
  const darts: DroneDart[] = []
  // The dart names no owner in the replay (its Instigator is the drone): it is this drone's when it hit
  // while the drone flew, and stuck to one of the other team.
  bundle.effects.forEach((e, i) => {
    const spot = spawnOf(e)
    if (!isA(e, CLS.dart) || used.has(i) || !spot || e.start < drone.start || e.start > drone.end! + 100) return
    if (e.target && sideOf(bundle, e.target) === side) return
    used.add(i)
    effects.push(i)
    const hit = e.start, at = stagePoint(spot), close = e.end ?? hit + DART.life
    const src = nearestRow(rows, hit)
    const dart: DroneDart = {
      hit, from: [src[1], src[2], src[3]], at, close, onEnemy: false,
      pings: Array.from({ length: DART.pings }, (_, k) => hit + DART.first + k * DART.again).filter(t => t < close),
    }
    const path = e.target ? pathOf(bundle, e.target, hit - 100, close + 100) : []
    if (path.length > 1) {
      const first = nearestRow(path, hit)
      if (dist([first[1], first[2], first[3]], at) < 1.5) {
        dart.onEnemy = true
        dart.offset = [round4(at[0] - first[1]), round4(at[1] - first[2]), round4(at[2] - first[3])]
        dart.path = path
      }
    }
    darts.push(dart)
  })
  const end = drone.end - drone.start >= DRONE_LIFE_MS ? 'expired' : 'destroyed'
  return {
    kind: 'drone', side, effect: index, effects, from: drone.start,
    until: Math.max(drone.end + SOVA_ENDS[end], ...darts.map(d => d.close)),
    open: drone.start, close: drone.end, end, track: rows, look, darts,
  }
}

/** Hunter's Fury: each shot, with Sova's eyes and aim (the exporter's "fury"); from reducer 0.9.1. */
function furyShape(bundle: ReplayBundle, castIndex: number): FuryShape | null {
  const cast = bundle.casts[castIndex]
  const shots = cast.shots
  if (!shots?.length) return null
  const open = shots[0][0], close = shots[shots.length - 1][1]
  const aim: FuryShape['aim'] = []
  for (const row of bundle.tracks.byPlayer[cast.player] ?? []) {
    const [t, x, y, yaw, , , z, pitch] = row
    if (z === undefined || t < open - 200 || t > close + 200) continue
    const [px, py, pz] = stagePoint([x, y, z])
    aim.push([t, px, py, round4(pz + EYE_ABOVE_MIDDLE), ((yaw % 360) + 360) % 360, signedPitch(pitch ?? 0)])
  }
  if (!aim.length) return null
  return {
    kind: 'fury', side: sideOf(bundle, cast.player), effect: -1 - castIndex, effects: [],
    from: open, until: close + SOVA_ENDS.beam, open: cast.t, close,
    shots: shots.map(([charge, fire]) => ({ charge, fire })), aim,
  }
}

/** Every Sova ability of the match the 3D layer can draw, in time order. */
export function sovaShapes(bundle: ReplayBundle): SovaShape[] {
  const shapes: SovaShape[] = []
  const usedSonars = new Set<number>(), usedDarts = new Set<number>()
  bundle.effects.forEach((effect, index) => {
    let shape: SovaShape | null = null
    if (isA(effect, CLS.bolt)) shape = boltShape(bundle, index)
    else if (isA(effect, CLS.shot)) shape = reconShape(bundle, index, usedSonars)
    else if (isA(effect, CLS.drone)) shape = droneShape(bundle, index, usedDarts)
    if (shape) shapes.push(shape)
  })
  bundle.casts.forEach((cast, i) => {
    if (cast.slot !== 'X') return
    const shape = furyShape(bundle, i)
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
