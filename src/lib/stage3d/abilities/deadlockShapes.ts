/**
 * Deadlock's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter
 * makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "gravnet", "sensor", "fissure",
 * "barriermesh" and "annihilation"), made here from the bundle's own records (reducer 0.9.0). Checked against the page's
 * files of 2c2bf382 (17 GravNets, 26 sensors, 12 eruptions, 16 barriers, 2 ultimates; checks/deadlock_shapes_vs_page.ts):
 *
 *   gravnet       GravNet (Projectile_Cable_4_NetToss, then Patch_Cable_4_NetToss where it lands). Who is caught has a
 *                 GameObject_Cable_4_RemovableNet with them as `target`, up until they pull it off or die.
 *   sensor        Sonic Sensor (GameObject_StealthingTrap_SoundSensor). An eruption at its own spot is its trigger; `lastHit`
 *                 as it goes says it was shot; her death switches it off where it stands; else she picked it up.
 *   fissure       Its eruption (GameObject_SoundSensor_SweetSpotFissure), 0.5 s after it is heard. The bundle does not say
 *                 who is concussed: every enemy alive in the 9 by 9 m in front as it goes, for 2.6 s or until they die.
 *   barriermesh   Barrier Mesh (Projectile_CableJam_InAir, GameObject_CableJamRoot, and its CableDeployers, one a node). The
 *                 bundle has each node's end, not its place: the map gives that (deadlockMap.js), in the nodes' order.
 *   annihilation  Annihilation (GameObject_FishingHook_EndOfTrajectoryWarning while the tube is up). Its way follows from
 *                 her eyes and aim (GameObject_MotherNode has both once it caught someone) and the map; who is caught is
 *                 who stands where GameObject_FishingHook_CageSphere opens.
 *
 * Each shape is the ally's or the enemy's (`side`). Points are on the stage's axes (x = Unreal y / 100, y = Unreal x /
 * 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from
 * before 0.9.0 has no heights: no shapes. Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, wayOf, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, facingOf, rowsOf, trackAt } from './omenShapes.ts'
import { stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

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
/** A player held by her, and their way meanwhile. */
export interface DeadlockHold {
  who: string
  from: number
  to: number
  path: KayoPath
}
export interface GravnetShape extends ShapeBase {
  kind: 'gravnet'
  launch: number
  landed: number | null
  close: number
  at: Vec3
  netted: DeadlockHold[]
  track: TrackRow[]
}
export interface SensorShape extends ShapeBase {
  kind: 'sensor'
  open: number
  /** From when it listens, or null when it never did. */
  armed: number | null
  trigger: number | null
  off: number | null
  close: number
  end: 'triggered' | 'shot' | 'picked' | 'off' | 'round'
  at: Vec3
  yaw: number
}
export interface FissureShape extends ShapeBase {
  kind: 'fissure'
  open: number
  erupt: number
  close: number
  at: Vec3
  yaw: number
  concussed: DeadlockHold[]
}
export interface BarrierShape extends ShapeBase {
  kind: 'barriermesh'
  launch: number
  landed: number | null
  close: number
  shot: boolean
  at: Vec3
  /** Its nodes, in the game's order: when each goes, and whether it was shot. */
  nodes: Array<{ end: number; shot: boolean }>
  track: TrackRow[]
}
export interface AnnihilationShape extends ShapeBase {
  kind: 'annihilation'
  cast: number
  hook: number
  /** Metres a second. */
  speed: number
  missed: number | null
  close: number
  /** Her eyes and her aim at the cast. */
  at: Vec3
  aim: Vec3
  caught: { who: string | null; t: number; end: number; killed: boolean; knot: number; path: KayoPath; /** Their yaw, degrees. */ turn: Array<[number, number]> } | null
}
export type DeadlockShape = GravnetShape | SensorShape | FissureShape | BarrierShape | AnnihilationShape

/** Her timings (ms) and sizes (m), from the game files and the page's files of 2c2bf382. */
export const DEADLOCK_TIMES = {
  /** GravNet's patch after it lands. */
  net: 3100,
  /** Sonic Sensor: it listens this long after it is placed; it erupts this long after it hears; the concussion. */
  armed: 1705, erupt: 500, concussed: 2607, deep: 9, half: 4.5, high: 4,
  /** Barrier Mesh: its walls, its hardening, its life after it lands. */
  solid: 1000, fort: 3005, barrier: 30000,
  /** Annihilation: the hook leaves; it has missed; its speed (m/s); her eyes over her middle (m). */
  hook: 500, missed: 1494, speed: 82.5, eyes: 0.76,
  /** An effect on a player stops this long after their death; hers on her sensors too. */
  deathStop: 8,
} as const

const CABLE = {
  toss: 'Projectile_Cable_4_NetToss_C', patch: 'Patch_Cable_4_NetToss_C', net: 'GameObject_Cable_4_RemovableNet_C',
  sensor: 'GameObject_StealthingTrap_SoundSensor_C', fissure: 'GameObject_SoundSensor_SweetSpotFissure_C',
  jam: 'Projectile_CableJam_InAir_C', root: 'GameObject_CableJamRoot_C', node: 'GameObject_CableJam_CableDeployer_Precomputed_C',
  tube: 'GameObject_FishingHook_EndOfTrajectoryWarning_C', bounce: 'GameObject_FishingHook_BouncingTrajectoryWarning_C', spline: 'GameObject_Spline_C',
  cage: 'GameObject_FishingHook_CageSphere_C', knot: 'GameObject_MotherNode_C',
} as const
const apart = (a: ReplayEffect, b: ReplayEffect) => Math.hypot(a.x - b.x, a.y - b.y)
/** When the round that holds `t` takes everything with it: as the next one starts, or the usual 7 s after the last one is won. */
function goneBy(bundle: ReplayBundle, t: number): number {
  const next = roundEnd(bundle, t), last = bundle.rounds[bundle.rounds.length - 1]
  return Number.isFinite(next) ? next : Math.max(last?.endMs ?? t + 30000, t) + 7000
}
/** Whether what goes at `end` went to a bullet: its last hit is that moment's. */
const shotAt = (e: ReplayEffect, end: number) => e.lastHit != null && Math.abs(e.lastHit - end) <= 60
/** What `thrown` becomes where it stops: the owner's next `cls`, opened as it closed. */
function becomes(bundle: ReplayBundle, thrown: ReplayEffect, cls: string): number {
  const stop = thrown.end ?? Infinity
  return bundle.effects.findIndex(e => isA(e, cls) && e.owner === thrown.owner && e.z !== undefined && Math.abs(e.start - stop) <= 60)
}

function gravnetShape(bundle: ReplayBundle, index: number): GravnetShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined) return null
  const p = becomes(bundle, e, CABLE.patch), patch = p < 0 ? null : bundle.effects[p], landed = patch?.start ?? null
  const stop = landed ?? e.end
  if (stop === null || stop <= e.start) return null
  const spot: Vec3 = patch ? spotOf(patch) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : spotOf(e)
  const over = goneBy(bundle, stop), close = patch ? patch.end ?? Math.min(stop + DEADLOCK_TIMES.net, over) : stop
  const effects = p < 0 ? [index] : [index, p], netted: DeadlockHold[] = []
  if (landed !== null) bundle.effects.forEach((n, i) => {
    if (!isA(n, CABLE.net) || n.owner !== e.owner || n.start < landed || n.start > close) return
    effects.push(i)
    if (!n.target) return
    const to = n.end ?? over
    netted.push({ who: n.target, from: n.start, to, path: wayOf(rowsOf(bundle, n.target), n.start - 100, to + 400) })
  })
  return {
    kind: 'gravnet', effect: index, effects, from: e.start, until: Math.max(stop + 2500, ...netted.map(n => n.to + 300)), side: sideOf(bundle, e.owner),
    launch: e.start, landed, close, at: stagePoint(spot), netted, track: track(flightOf(e, stop, spot)),
  }
}

function sensorShape(bundle: ReplayBundle, index: number): SensorShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined) return null
  const T = DEADLOCK_TIMES, over = goneBy(bundle, e.start), close = e.end ?? over
  const heard = bundle.effects.find(f => isA(f, CABLE.fissure) && f.owner === e.owner && apart(f, e) < 60 && f.start > e.start && f.start <= close + 60)
  // Still up when the round is won: the round took it.
  const played = bundle.rounds.find(r => e.start >= r.buyStartMs && e.start < (r.endMs ?? Infinity))?.endMs ?? over
  const trigger = heard?.start ?? null, died = e.owner ? deathIn(bundle, e.owner, e.start, close) : null
  const off = died !== null && died + T.deathStop < close ? died + T.deathStop : null
  const end = trigger !== null ? 'triggered' : shotAt(e, close) ? 'shot' : off !== null ? 'off' : close >= played ? 'round' : 'picked'
  return {
    kind: 'sensor', effect: index, effects: [index], from: e.start, until: Math.max(close, trigger === null ? 0 : trigger + 352) + 700, side: sideOf(bundle, e.owner),
    open: e.start, armed: close > e.start + T.armed ? e.start + T.armed : null, trigger, off, close, end, at: stagePoint(spotOf(e)), yaw: e.rot?.[1] ?? 0,
  }
}

function fissureShape(bundle: ReplayBundle, index: number): FissureShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined) return null
  const T = DEADLOCK_TIMES, erupt = e.start + T.erupt, over = goneBy(bundle, e.start), close = e.end ?? over
  const at = stagePoint(spotOf(e)), yaw = e.rot?.[1] ?? 0, a = (yaw * Math.PI) / 180, out = [Math.sin(a), Math.cos(a)]
  const team = bundle.players.find(p => p.subject === e.owner)?.team, concussed: DeadlockHold[] = []
  if (team && erupt < over) for (const p of bundle.players) {
    if (p.team === team) continue
    const rows = rowsOf(bundle, p.subject), now = trackAt(rows, erupt)
    if (!now?.alive) continue
    const q = stagePoint(now.p), dx = q[0] - at[0], dy = q[1] - at[1], deep = dx * out[0] + dy * out[1], wide = dx * out[1] - dy * out[0]
    if (deep < 0 || deep > T.deep || Math.abs(wide) > T.half || Math.abs(q[2] - at[2]) > T.high) continue
    const died = deathIn(bundle, p.subject, erupt, erupt + T.concussed), to = Math.min(erupt + T.concussed, over, died === null ? Infinity : died + T.deathStop)
    concussed.push({ who: p.subject, from: erupt, to, path: wayOf(rows, erupt - 100, to + 100) })
  }
  return {
    kind: 'fissure', effect: index, effects: [index], from: e.start, until: Math.max(erupt + 750, ...concussed.map(c => c.to)), side: sideOf(bundle, e.owner),
    open: e.start, erupt, close, at, yaw, concussed,
  }
}

function barrierShape(bundle: ReplayBundle, index: number): BarrierShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined) return null
  const r = becomes(bundle, e, CABLE.root), root = r < 0 ? null : bundle.effects[r], landed = root?.start ?? null
  const stop = landed ?? e.end
  if (stop === null || stop <= e.start) return null
  const spot: Vec3 = root ? spotOf(root) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : spotOf(e)
  const over = goneBy(bundle, stop), close = root ? root.end ?? Math.min(stop + DEADLOCK_TIMES.barrier, over) : stop
  const effects = r < 0 ? [index] : [index, r], nodes: BarrierShape['nodes'] = []
  if (root) bundle.effects.forEach((n, i) => {
    if (!isA(n, CABLE.node) || n.owner !== e.owner || Math.abs(n.start - root.start) > 120 || apart(n, root) > 60) return
    const end = n.end ?? close
    effects.push(i); nodes.push({ end, shot: n.end !== null && shotAt(n, end) })
  })
  return {
    kind: 'barriermesh', effect: index, effects, from: e.start, until: Math.max(close, ...nodes.map(n => n.end)) + 1000, side: sideOf(bundle, e.owner),
    launch: e.start, landed, close, shot: root !== null && root.end !== null && shotAt(root, close), at: stagePoint(spot), nodes: nodes.slice(0, 4),
    track: track(flightOf(e, stop, spot)),
  }
}

/** The way a turn (degrees) looks, on the stage's axes. */
function aimOf(pitch: number, yaw: number): Vec3 {
  const p = (pitch * Math.PI) / 180, y = (yaw * Math.PI) / 180
  return [Math.cos(p) * Math.sin(y), Math.cos(p) * Math.cos(y), Math.sin(p)]
}
/** Her eyes and aim at `t` from her track: between its two samples, the turn the short way round. */
function eyesAt(bundle: ReplayBundle, who: string, t: number): { at: Vec3; aim: Vec3 } | null {
  const rows = rowsOf(bundle, who), i = rows.findIndex(r => r[0] > t), a = rows[i < 0 ? rows.length - 1 : Math.max(i - 1, 0)], b = rows[i < 0 ? rows.length - 1 : i]
  if (!a || !b) return null
  const k = b[0] > a[0] ? Math.min(Math.max((t - a[0]) / (b[0] - a[0]), 0), 1) : 0, mid = (p: number, q: number) => p + (q - p) * k
  const at = stagePoint([mid(a[1], b[1]), mid(a[2], b[2]), mid(a[6] as number, b[6] as number)])
  const turn = ((((b[3] - a[3]) % 360) + 540) % 360) - 180
  return { at: [at[0], at[1], at[2] + DEADLOCK_TIMES.eyes], aim: aimOf(mid(a[7] ?? 0, b[7] ?? 0), a[3] + turn * k) }
}

function annihilationShape(bundle: ReplayBundle, index: number): AnnihilationShape | null {
  const e = bundle.effects[index], who = e.owner
  if (e.z === undefined || !who) return null
  const T = DEADLOCK_TIMES, cast = e.start, over = goneBy(bundle, cast), close = e.end ?? over, effects = [index]
  let cage: ReplayEffect | null = null, knot: ReplayEffect | null = null
  bundle.effects.forEach((f, i) => {
    if (f.owner !== who || f.z === undefined) return
    if ((isA(f, CABLE.bounce) || isA(f, CABLE.spline)) && Math.abs(f.start - cast) <= 60) effects.push(i)
    else if (f.start < cast || f.start > close + 60) return
    else if (isA(f, CABLE.cage) && !cage) { cage = f; effects.push(i) }
    else if (isA(f, CABLE.knot) && !knot) { knot = f; effects.push(i) }
  })
  const node = knot as ReplayEffect | null, ball = cage as ReplayEffect | null
  const own = node?.rot ? { at: stagePoint(spotOf(node)), aim: aimOf(node.rot[0], node.rot[1]) } : eyesAt(bundle, who, cast)
  if (!own) return null
  let caught: AnnihilationShape['caught'] = null
  if (ball) {
    const t = ball.start, last = ball.end ?? close, team = bundle.players.find(p => p.subject === who)?.team
    let held: string | null = null, near = 4
    for (const p of bundle.players) {
      const now = p.team === team ? null : trackAt(rowsOf(bundle, p.subject), t)
      if (!now?.alive) continue
      const q = stagePoint(now.p), c = stagePoint(spotOf(ball)), d = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2])
      if (d < near) { near = d; held = p.subject }
    }
    if (held) {
      const died = deathIn(bundle, held, t, last + 60), end = died === null ? last : Math.min(died + T.deathStop, last), rows = rowsOf(bundle, held)
      caught = { who: held, t, end, killed: died !== null, knot: node?.end ?? Math.min(last + 1000, over), path: wayOf(rows, t - 160, end + 200), turn: facingOf(rows, t - 100, end + 100).map(([at, yaw]): [number, number] => [at, (yaw * 180) / Math.PI]) }
    } else {
      caught = { who: null, t, end: last, killed: false, knot: node?.end ?? Math.min(last + 1000, over), path: [[t, ...stagePoint(spotOf(ball))]], turn: [] }
    }
  }
  const missed = caught ? null : Math.min(cast + T.missed, close)
  return {
    kind: 'annihilation', effect: index, effects, from: cast, until: caught ? Math.max(caught.end + 1000, caught.knot + 300) : (missed as number) + 500,
    side: sideOf(bundle, who), cast, hook: cast + T.hook, speed: T.speed, missed, close, at: own.at, aim: own.aim, caught,
  }
}

/** Every Deadlock ability of the match the 3D layer can draw, in time order. */
export function deadlockShapes(bundle: ReplayBundle): DeadlockShape[] {
  const shapes: DeadlockShape[] = []
  bundle.effects.forEach((e, index) => {
    const shape = isA(e, CABLE.toss) ? gravnetShape(bundle, index)
      : isA(e, CABLE.sensor) ? sensorShape(bundle, index)
        : isA(e, CABLE.fissure) ? fissureShape(bundle, index)
          : isA(e, CABLE.jam) ? barrierShape(bundle, index)
            : isA(e, CABLE.tube) ? annihilationShape(bundle, index) : null
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
