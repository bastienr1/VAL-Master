/**
 * Cypher's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test
 * page's exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its Cypher part:
 * "tripwire", "cagetrap", "cage", "camera", "hat"), made here from the bundle's own records, so the app and
 * the page draw the same:
 *
 *   tripwire  Trapwire: its two anchors (GameObject_Gumshoe_4_TripWire and its _SecondWire, set within 50 ms),
 *             each with the actor's turn (its +X runs along the wire).
 *   cagetrap  Cyber Cage, thrown: the device's flight to where it lies (GameObject_Gumshoe_Q_CageTrap), until
 *             when, and when Cypher set it off (the cage that went up over it).
 *   cage      the cage itself (Zone_Gumshoe_Q_Cage): where, from when to when, its radius (RuntimeRadius).
 *   camera    Spycam: where it is stuck and its turn, where Cypher looks through it (the pawn's samples), when
 *             he does (`possessed`), and its darts: each one's flight and the enemy it stuck to, riding that
 *             enemy's track for as long as it stays on.
 *   hat       Neural Theft: the corpse it sits on, where Cypher threw it from (his middle), how long it flies
 *             (15 m/s), its two pings, and each enemy of Cypher alive at a ping where they stood (the icons).
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player).
 * Points are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100); turns stay
 * Unreal's [pitch, yaw, roll] in degrees, as the page keeps them. A bundle from before 0.9.0 gives no shapes.
 * Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { fillFlight, samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

export type CypherSide = 'ally' | 'enemy'
export type Turn = [number, number, number]

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (its 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  from: number
  until: number
  side: CypherSide
}
export interface TripwireShape extends ShapeBase {
  kind: 'tripwire'
  open: number
  /** Null when it stood until the round ended. */
  close: number | null
  anchors: Array<{ at: Vec3; rot: Turn }>
}
export interface CageTrapShape extends ShapeBase {
  kind: 'cagetrap'
  launch: number
  landed: number
  at: Vec3
  /** When the device on the floor was gone (null: still there as the round ended). */
  gone: number | null
  /** When its cage went up, if Cypher set it off. */
  activated: number | null
  track: TrackRow[]
}
export interface CageShape extends ShapeBase {
  kind: 'cage'
  at: Vec3
  open: number
  close: number
  /** Metres. */
  radius: number
}
export interface CameraDart {
  launch: number
  /** Where it left the camera. */
  from: Vec3
  hit: number
  at: Vec3
  rot: Turn
  close: number
  /** Stuck to an enemy: it rides their `path` at `offset` from their middle. */
  onEnemy: boolean
  offset?: Vec3
  path?: Array<[number, number, number, number]>
}
export interface CameraShape extends ShapeBase {
  kind: 'camera'
  at: Vec3
  rot: Turn
  open: number
  close: number
  /** [t, yaw, pitch] (degrees, pitch up positive): where Cypher looks through it, a row when it turns. */
  look: Array<[number, number, number]>
  /** When he looked through it, `[from, to]`, `to` null while still on. */
  watched: Array<[number, number | null]>
  darts: CameraDart[]
}
export interface HatShape extends ShapeBase {
  kind: 'hat'
  /** The corpse's middle, as the hat's actor appeared. */
  at: Vec3
  rot: Turn
  open: number
  close: number
  /** Cypher's middle as he threw it (null when his track has no height). */
  thrower: Vec3 | null
  /** How long it flies to the body (ms). */
  flight: number
  pings: number[]
  /** Each enemy of Cypher alive at a ping, where their feet were: [ping, x, y, z]. */
  icons: Array<[number, number, number, number]>
}
export type CypherShape = TripwireShape | CageTrapShape | CageShape | CameraShape | HatShape

/** The cage's life when the replay never closed it: up 0.35 s, standing 6.4 s, folding 0.5 s (ms). */
const CAGE_LIFE_MS = 7250
/** Neural Theft: Initial Start Delay 1.0 s + Reveal Delay 2.0 s, then Reping Delay 2.0 s; each icon 3 s. */
export const HAT = { firstPing: 3000, reping: 2000, iconMs: 3000, speed: 1500, life: 7000 } as const
/** The feet below the track's height (the capsule's middle), as the page's scene has it (eyeCm). */
const FEET_BELOW_MIDDLE_CM = 93.3

const CLS = {
  wire: 'GameObject_Gumshoe_4_TripWire_C',
  secondWire: 'GameObject_Gumshoe_4_TripWire_SecondWire_C',
  shot: 'Projectile_Gumshoe_Q_CageTrap_C',
  trap: 'GameObject_Gumshoe_Q_CageTrap_C',
  zone: 'Zone_Gumshoe_Q_Cage_C',
  camera: 'Pawn_Gumshoe_E_PossessableCamera_C',
  dartShot: 'Projectile_Gumshoe_E_CameraTrackingDart_C',
  dartTag: 'GameObject_RemovableObject_GumshoeTrackingDart_C',
  hat: 'GameObject_Gumshoe_X_InterrogateHat_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)
const spawnOf = (effect: ReplayEffect): Vec3 | null => (effect.z === undefined ? null : [effect.x, effect.y, effect.z])
const turnOf = (effect: ReplayEffect): Turn => (effect.rot ? [...effect.rot] : [0, 0, 0])
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1])
const signedPitch = (p: number) => ((((p + 180) % 360) + 360) % 360) - 180
const round4 = (v: number) => Math.round(v * 1e4) / 1e4
const sameOwner = (a: ReplayEffect, b: ReplayEffect) => !a.owner || !b.owner || a.owner === b.owner

function teamOf(bundle: ReplayBundle, subject: string | null): string | null {
  return bundle.players.find(p => p.subject === subject)?.team ?? null
}
function sideOf(bundle: ReplayBundle, subject: string | null): CypherSide {
  return teamOf(bundle, subject) === 'ENEMY' ? 'enemy' : 'ally'
}
/** When the round that holds `t` ends (the next round's buy phase), or never. */
function roundEndAfter(bundle: ReplayBundle, t: number): number {
  let end = Infinity
  for (const r of bundle.rounds ?? []) if (r.buyStartMs > t && r.buyStartMs < end) end = r.buyStartMs
  return end
}

/** Trapwire: its two anchors (the exporter's "tripwire"). */
function tripwireShape(bundle: ReplayBundle, index: number, used: Set<number>): TripwireShape | null {
  const wire = bundle.effects[index]
  const at = spawnOf(wire)
  if (!at) return null
  let secondIndex = -1
  bundle.effects.forEach((e, i) => {
    if (secondIndex >= 0 || used.has(i) || !isA(e, CLS.secondWire) || !sameOwner(e, wire) || Math.abs(e.start - wire.start) >= 50) return
    secondIndex = i
  })
  const anchors: TripwireShape['anchors'] = [{ at: stagePoint(at), rot: turnOf(wire) }]
  const effects = [index]
  const second = secondIndex >= 0 ? bundle.effects[secondIndex] : null
  const secondAt = second ? spawnOf(second) : null
  if (second && secondAt) {
    used.add(secondIndex)
    anchors.push({ at: stagePoint(secondAt), rot: turnOf(second) })
    effects.push(secondIndex)
  }
  return {
    kind: 'tripwire', side: sideOf(bundle, wire.owner), effect: index, effects,
    from: wire.start, until: wire.end ?? roundEndAfter(bundle, wire.start),
    open: wire.start, close: wire.end, anchors,
  }
}

/** Cyber Cage, thrown: flown, landed, lying there until it goes up or is gone (the exporter's "cagetrap"). */
function cageTrapShape(bundle: ReplayBundle, index: number): CageTrapShape | null {
  const shot = bundle.effects[index]
  const startCm = spawnOf(shot)
  if (shot.end === null || !startCm) return null
  const trapIndex = bundle.effects.findIndex(e => isA(e, CLS.trap) && sameOwner(e, shot) && Math.abs(e.start - shot.end!) <= 60)
  const trap = trapIndex >= 0 ? bundle.effects[trapIndex] : null
  const atCm = trap ? spawnOf(trap) : null
  if (!trap || !atCm) return null
  const samples = samplesOf(shot, shot.start, shot.end)
  // The flight starts where the projectile appeared, with its first sample's speed, as the exporter's legs do.
  const legs: Sample[] = [[shot.start, startCm, samples[0]?.[2] ?? [0, 0, 0]], ...samples.filter(s => s[0] > shot.start && s[0] < trap.start)]
  const points = fillFlight(legs, trap.start, atCm, [0, 0, 0])
  const at = stagePoint(atCm)
  const effects = [index, trapIndex]
  let activated: number | null = null
  if (trap.end !== null) {
    bundle.effects.forEach(e => {
      const spot = spawnOf(e)
      if (activated !== null || !isA(e, CLS.zone) || !spot || flat(stagePoint(spot), at) > 0.3) return
      const d = e.start - trap.end!
      if (d >= -50 && d <= 400) activated = e.start
    })
  }
  return {
    kind: 'cagetrap', side: sideOf(bundle, shot.owner), effect: index, effects,
    from: shot.start, until: trap.end ?? activated ?? roundEndAfter(bundle, shot.start),
    launch: shot.start, landed: trap.start, at, gone: trap.end, activated, track: track(points),
  }
}

/** The cage: up, standing, folding (the exporter's "cage"). */
function cageShape(bundle: ReplayBundle, index: number): CageShape | null {
  const zone = bundle.effects[index]
  const at = spawnOf(zone)
  if (!at) return null
  const close = zone.end ?? zone.start + CAGE_LIFE_MS
  return {
    kind: 'cage', side: sideOf(bundle, zone.owner), effect: index, effects: [index],
    from: zone.start, until: close, at: stagePoint(at), open: zone.start, close, radius: round4((zone.radius ?? 345) / 100),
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

/** Spycam: stuck, turned where Cypher looks, watched, and its darts (the exporter's "camera"). */
function cameraShape(bundle: ReplayBundle, index: number, usedShots: Set<number>, usedTags: Set<number>): CameraShape | null {
  const cam = bundle.effects[index]
  const atCm = spawnOf(cam)
  if (!atCm) return null
  let pawn = null
  for (const p of bundle.pawns.items) {
    if (!isA(p, CLS.camera) || p.owner !== cam.owner || p.to < cam.start || (cam.end !== null && p.from > cam.end)) continue
    if (!pawn || Math.abs(p.from - cam.start) < Math.abs(pawn.from - cam.start)) pawn = p
  }
  // Never closed: it stands until the round ends, as its 2D symbol does (the page stops at the cast's last sample).
  const close = cam.end ?? roundEndAfter(bundle, cam.start)
  // Where Cypher looks through it: a row when it turns (0.2° or more), or at least every second.
  const look: CameraShape['look'] = []
  for (const [t, , , yaw, , pitch] of pawn?.samples ?? []) {
    if (t < cam.start || t > close) continue
    const y = Math.round((((yaw % 360) + 360) % 360) * 100) / 100, p = Math.round(signedPitch(pitch ?? 0) * 100) / 100
    const last = look[look.length - 1]
    if (last && Math.abs(((y - last[1] + 180) % 360 + 360) % 360 - 180) < 0.2 && Math.abs(p - last[2]) < 0.2 && t - last[0] < 1000) continue
    look.push([t, y, p])
  }
  const at = stagePoint(atCm)
  const effects = [index]
  const darts: CameraDart[] = []
  // A dart names no owner in the replay: it is this camera's when it left from it (within 2.5 m) while it stood.
  bundle.effects.forEach((d, i) => {
    const fromCm = spawnOf(d)
    if (!isA(d, CLS.dartShot) || usedShots.has(i) || !fromCm || d.start < cam.start || d.start > close) return
    const from = stagePoint(fromCm)
    if (dist(from, at) >= 2.5) return
    const tagIndex = bundle.effects.findIndex((e, j) => isA(e, CLS.dartTag) && !usedTags.has(j) && e.start - d.start >= 0 && e.start - d.start <= 400)
    const tag = tagIndex >= 0 ? bundle.effects[tagIndex] : null
    const tagAt = tag ? spawnOf(tag) : null
    if (!tag || !tagAt) return
    usedShots.add(i); usedTags.add(tagIndex)
    effects.push(i, tagIndex)
    const hitAt = stagePoint(tagAt), tagClose = tag.end ?? tag.start + 500
    const dart: CameraDart = { launch: d.start, from, hit: tag.start, at: hitAt, rot: turnOf(tag), close: tagClose, onEnemy: false }
    const path = tag.target ? pathOf(bundle, tag.target, tag.start - 100, tagClose + 100) : []
    if (path.length > 1) {
      const first = nearestRow(path, tag.start)
      if (dist([first[1], first[2], first[3]], hitAt) < 1.5) {
        dart.onEnemy = true
        dart.offset = [round4(hitAt[0] - first[1]), round4(hitAt[1] - first[2]), round4(hitAt[2] - first[3])]
        dart.path = path
      }
    }
    darts.push(dart)
  })
  return {
    kind: 'camera', side: sideOf(bundle, cam.owner), effect: index, effects,
    from: cam.start, until: Math.max(close, ...darts.map(d => d.close)),
    at, rot: turnOf(cam), open: cam.start, close, look, watched: cam.possessed ?? [], darts,
  }
}

/** Neural Theft: the hat's flight to the body, its pings, the enemies shown (the exporter's "hat"). */
function hatShape(bundle: ReplayBundle, index: number): HatShape | null {
  const hat = bundle.effects[index]
  const atCm = spawnOf(hat)
  if (!atCm) return null
  const at = stagePoint(atCm)
  let thrower: Vec3 | null = null
  const rows = (hat.owner ? bundle.tracks.byPlayer[hat.owner] ?? [] : []).filter(r => r[6] !== undefined)
  if (rows.length) {
    let r = rows[0]
    for (const row of rows) if (Math.abs(row[0] - hat.start) < Math.abs(r[0] - hat.start)) r = row
    thrower = stagePoint([r[1], r[2], r[6]!])
  }
  const flight = thrower ? Math.round(dist(thrower, at) * 100 / HAT.speed * 1000) : 600
  const pings = [hat.start + HAT.firstPing, hat.start + HAT.firstPing + HAT.reping]
  const close = hat.end ?? hat.start + HAT.life
  // Each enemy of Cypher alive at a ping, where they stood (between their two samples round it).
  const team = teamOf(bundle, hat.owner)
  const icons: HatShape['icons'] = []
  for (const ping of pings) {
    for (const player of bundle.players) {
      if (player.team === team) continue
      const samples = bundle.tracks.byPlayer[player.subject] ?? []
      let lo = -1
      for (let i = 0; i < samples.length && samples[i][0] <= ping; i++) lo = i
      if (lo < 0) continue
      const a = samples[lo], b = samples[Math.min(lo + 1, samples.length - 1)]
      if (a[4] !== 1 || a[6] === undefined || b[6] === undefined) continue
      const f = b[0] > a[0] ? Math.min(1, Math.max(0, (ping - a[0]) / (b[0] - a[0]))) : 0
      const [x, y, z] = stagePoint([a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[6] + (b[6] - a[6]) * f - FEET_BELOW_MIDDLE_CM])
      icons.push([ping, round4(x), round4(y), round4(z)])
    }
  }
  return {
    kind: 'hat', side: sideOf(bundle, hat.owner), effect: index, effects: [index],
    from: hat.start, until: Math.max(close, ...pings.map(p => p + HAT.iconMs)),
    at, rot: turnOf(hat), open: hat.start, close, thrower, flight, pings, icons,
  }
}

/** Every Cypher ability of the match the 3D layer can draw, in time order. */
export function cypherShapes(bundle: ReplayBundle): CypherShape[] {
  const shapes: CypherShape[] = []
  const usedWires = new Set<number>(), usedShots = new Set<number>(), usedTags = new Set<number>()
  bundle.effects.forEach((effect, index) => {
    let shape: CypherShape | null = null
    if (isA(effect, CLS.wire)) shape = tripwireShape(bundle, index, usedWires)
    else if (isA(effect, CLS.shot)) shape = cageTrapShape(bundle, index)
    else if (isA(effect, CLS.zone)) shape = cageShape(bundle, index)
    else if (isA(effect, CLS.camera)) shape = cameraShape(bundle, index, usedShots, usedTags)
    else if (isA(effect, CLS.hat)) shape = hatShape(bundle, index)
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
