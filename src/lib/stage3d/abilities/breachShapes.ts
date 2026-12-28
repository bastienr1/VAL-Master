/**
 * Breach's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.45): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "aftershock", "flashpoint", "faultline" and "rollingthunder"), made here from the
 * bundle's own records. Checked against the page's files of 80d407de (checks/breach_shapes_vs_page.ts there):
 *
 *   aftershock      Aftershock (Projectile_Breach_4_FusionBlast, then GameObject_Breach_4_FusionBlast on the wall it went into). Where it comes
 *                   out on the other side is the map's to say (`throughWall`): until then `at` is where it went in. It bursts twice, by the clock.
 *   flashpoint      Flashpoint (Projectile_Breach_Q_ThroughWalls_Flash): where it stops is just past the far side; who it blinded is in the
 *                   bundle's blinds.
 *   faultline       Fault Line (GameObject_Breach_E_SweetSpotFissure). The bundle does not say how long he charged it: it is drawn at its full
 *                   48 m (`charge` null). `dazed`: everyone but him who stands in it as it goes off, 1.1 s after the cast.
 *   rollingthunder  Rolling Thunder (GameObject_Breach_X_Shockwave): eight slabs, one each 255 ms; `hits`: who stands in a slab as it goes up.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y = Unreal
 * x / 100, z = Unreal z / 100, metres); someone's `path` is their middle, [t, x, y, z] or [t, x, y, z, yaw]. Times are the bundle's. A bundle
 * from before 0.9.0 has no heights: it gives no shapes, and Breach stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { stagePoint, type Vec3 } from './razeShapes.ts'
import type { TejoPath } from './tejoShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  /** From when he has it in his hands: by the clock, the bundle does not say. */
  ready: number
  launch: number
  end: number
  /** Where he is and faces around the cast. */
  hand: TejoPath
}
interface ThrownShape extends ShapeBase {
  track: Array<[number, number, number, number]>
  /** Where it went into the wall, and where it came out: the map's to say (`throughWall`). */
  entry: Vec3
  at: Vec3
  /** The far side's face. */
  normal: Vec3
  way: Vec3
}
export interface AftershockShape extends ThrownShape {
  kind: 'aftershock'
  stuck: number
  /** The near side's face. */
  face: Vec3
  bursts: [number, number]
}
export interface FlashpointShape extends ThrownShape {
  kind: 'flashpoint'
  stop: number
  exit: Vec3
  pop: number | null
  blinded: KayoHold[]
}
export interface FaultlineShape extends ShapeBase {
  kind: 'faultline'
  held: number
  at: Vec3
  yaw: number
  charge: number | null
  long: number
  quake: number
  dazed: KayoHold[]
}
export interface RollingthunderShape extends ShapeBase {
  kind: 'rollingthunder'
  slam: number
  at: Vec3
  yaw: number
  hits: KayoHold[]
}
export type BreachShape = AftershockShape | FlashpointShape | FaultlineShape | RollingthunderShape

/** Breach's timings (ms) and sizes (m), from the game files and the raw replay of 80d407de. */
export const BREACH_TIMES = {
  hands: 1200, after: 400, tail: 400,
  blastReady: 950, burst: 2204, second: 2805, stays: 4300,
  flashReady: 1100, fuse: 500, last: 2250, past: 0.25, blind: 60,
  faultReady: 1800, held: 1000, quake: 1104, fades: 3000, daze: 2610, long: 48, half: 4, tall: 4.2,
  waveReady: 1713, slam: 603, first: 300, step: 255, slabs: 8, slab: 4, wide: 9, stun: 4006, wave: 5200, high: 4.5,
} as const

const CLS = { charge: 'Projectile_Breach_4_FusionBlast_C', blast: 'GameObject_Breach_4_FusionBlast_C', flash: 'Projectile_Breach_Q_ThroughWalls_Flash_C', fault: 'GameObject_Breach_E_SweetSpotFissure_C', wave: 'GameObject_Breach_X_Shockwave_C' } as const
const RAD = Math.PI / 180

/** Someone's way with where they face. */
export function turnedWay(bundle: ReplayBundle, who: string | null | undefined, from: number, to: number): TejoPath {
  return who ? rowsOf(bundle, who).filter(r => r[0] >= from && r[0] <= to).map(([t, x, y, yaw, , , z]) => [t, ...stagePoint([x, y, z as number]), yaw]) : []
}
/** The way he threw it: its first speed, or the way it points. */
function thrown(e: ReplayEffect): Vec3 {
  const v = e.flight?.[0], far = v ? Math.hypot(v[4], v[5], v[6]) : 0
  if (v && far > 100) return [v[5] / far, v[4] / far, v[6] / far]
  const pitch = (e.rot?.[0] ?? 0) * RAD, yaw = (e.rot?.[1] ?? 0) * RAD
  return [Math.cos(pitch) * Math.sin(yaw), Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch)]
}
/** Someone who is held from `from` for `lasts`, or until they die or the round ends. */
export function heldBy(bundle: ReplayBundle, who: string, from: number, lasts: number, stop: number): KayoHold {
  const last = Math.min(from + lasts, stop), to = Math.round(deathIn(bundle, who, from, last) ?? last)
  return { who, from, to, path: wayOf(rowsOf(bundle, who), from - 100, to + 350) }
}
/** Everyone alive but him inside a strip of floor at `t`: from `a` to `b` along it, `half` to each side, `tall` up or down. */
function inStrip(bundle: ReplayBundle, owner: string | null | undefined, at: Vec3, yaw: number, t: number, a: number, b: number, half: number, tall: number): string[] {
  const dx = Math.sin(yaw * RAD), dy = Math.cos(yaw * RAD)
  return bundle.players.filter(p => {
    if (p.subject === owner) return false
    const s = trackAt(rowsOf(bundle, p.subject), t); if (!s?.alive) return false
    const q = stagePoint(s.p), x = q[0] - at[0], y = q[1] - at[1], along = x * dx + y * dy
    return along >= a && along < b && Math.abs(y * dx - x * dy) <= half && Math.abs(q[2] - 1 - at[2]) <= tall
  }).map(p => p.subject)
}

function aftershockShape(bundle: ReplayBundle, index: number, stop: number): AftershockShape {
  const e = bundle.effects[index], T = BREACH_TIMES
  let b = -1
  bundle.effects.forEach((x, i) => { if (isA(x, CLS.blast) && x.owner === e.owner && x.start >= e.start && x.start - e.start < 1500 && (b < 0 || x.start < bundle.effects[b].start)) b = i })
  const blast = b < 0 ? null : bundle.effects[b], launch = e.start, entry = stagePoint(blast ? spotOf(blast) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : spotOf(e)), stuck = blast?.start ?? e.pop?.[0] ?? launch, way = thrown(e)
  const end = Math.min(blast?.end ?? stuck + T.stays, stop), back: Vec3 = [-way[0], -way[1], -way[2]]
  return {
    kind: 'aftershock', effect: index, effects: b < 0 ? [index] : [index, b], from: launch - T.blastReady, until: end, side: sideOf(bundle, e.owner), ready: launch - T.blastReady, launch, end, hand: turnedWay(bundle, e.owner, launch - T.hands, launch + T.after),
    track: [[launch, ...stagePoint(spotOf(e))], [Math.max(stuck, launch + 1), ...entry]], entry, at: entry, normal: way, face: back, way, stuck, bursts: [stuck + T.burst, stuck + T.second],
  }
}

function flashpointShape(bundle: ReplayBundle, index: number, stop: number): FlashpointShape {
  const e = bundle.effects[index], T = BREACH_TIMES, launch = e.start, way = thrown(e), rows = e.flight ?? [], lastRow = rows[rows.length - 1], spot = e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : lastRow ? [lastRow[1], lastRow[2], lastRow[3]] : spotOf(e)
  const at = stagePoint(spot as [number, number, number]), pop = e.pop && e.pop[0] <= stop ? e.pop[0] : null, start = stagePoint(spotOf(e)), flown = Math.round(Math.hypot(at[0] - start[0], at[1] - start[1], at[2] - start[2]) / 48 * 1000)
  const halt = Math.max(launch + 1, e.pop ? e.pop[0] - T.fuse : launch + flown), end = Math.min((pop ?? halt) + T.last, stop), exit: Vec3 = [at[0] - way[0] * T.past, at[1] - way[1] * T.past, at[2] - way[2] * T.past]
  const blinded = pop === null ? [] : Object.entries(bundle.blinds ?? {}).flatMap(([who, spans]) => spans.filter(([from]) => Math.abs(from - pop) <= T.blind).map(([from, to]) => ({ who, from, to, path: wayOf(rowsOf(bundle, who), from - 100, to + 350) })))
  return {
    kind: 'flashpoint', effect: index, effects: [index], from: launch - T.flashReady, until: Math.max(end + 200, ...blinded.map(h => h.to + 350)), side: sideOf(bundle, e.owner), ready: launch - T.flashReady, launch, end, hand: turnedWay(bundle, e.owner, launch - T.hands, launch + T.after),
    track: [[launch, ...start], [halt, ...at]], entry: exit, exit, at, normal: way, way, stop: halt, pop, blinded,
  }
}

function faultlineShape(bundle: ReplayBundle, index: number, stop: number): FaultlineShape {
  const e = bundle.effects[index], T = BREACH_TIMES, launch = e.start, at = stagePoint(spotOf(e)), yaw = e.rot?.[1] ?? 0, quake = launch + T.quake
  const dazed = quake < stop ? inStrip(bundle, e.owner, at, yaw, quake, -0.4, T.long, T.half, T.tall).map(who => heldBy(bundle, who, quake, T.daze, stop)) : [], end = Math.min(quake + T.fades, stop)
  return {
    kind: 'faultline', effect: index, effects: [index], from: launch - T.faultReady, until: Math.max(end, ...dazed.map(h => h.to + 350)), side: sideOf(bundle, e.owner), ready: launch - T.faultReady, held: launch - T.held, launch, end, hand: turnedWay(bundle, e.owner, launch - T.hands, launch + T.after),
    at, yaw, charge: null, long: T.long, quake, dazed,
  }
}

function rollingthunderShape(bundle: ReplayBundle, index: number, stop: number): RollingthunderShape {
  const e = bundle.effects[index], T = BREACH_TIMES, launch = e.start, at = stagePoint(spotOf(e)), yaw = e.rot?.[1] ?? 0, hits: KayoHold[] = []
  for (let n = 0; n < T.slabs; n++) {
    const t = launch + T.first + T.step * (n + 1) + 3; if (t >= stop) break
    for (const who of inStrip(bundle, e.owner, at, yaw, t, n * T.slab, (n + 1) * T.slab, T.wide, T.high)) if (!hits.some(h => h.who === who)) hits.push(heldBy(bundle, who, t, T.stun, stop))
  }
  const end = Math.min(e.end ?? launch + 6856, stop)
  return {
    kind: 'rollingthunder', effect: index, effects: [index], from: launch - T.waveReady, until: Math.max(launch + T.wave, ...hits.map(h => h.to + 350)), side: sideOf(bundle, e.owner), ready: launch - T.waveReady, slam: launch - T.slam, launch, end,
    hand: turnedWay(bundle, e.owner, launch - T.waveReady, launch + T.after), at, yaw, hits,
  }
}

/** Every Breach ability of the match the 3D layer can draw, in time order. */
export function breachShapes(bundle: ReplayBundle): BreachShape[] {
  const shapes: BreachShape[] = []
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Breach_/.test(e.cls)) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity)
    if (isA(e, CLS.charge)) shapes.push(aftershockShape(bundle, index, stop))
    else if (isA(e, CLS.flash)) shapes.push(flashpointShape(bundle, index, stop))
    else if (isA(e, CLS.fault)) shapes.push(faultlineShape(bundle, index, stop))
    else if (isA(e, CLS.wave)) shapes.push(rollingthunderShape(bundle, index, stop))
  })
  return shapes.sort((a, b) => a.from - b.from)
}
