/**
 * Raze's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test
 * page's exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its Raze part),
 * made here from the bundle's own records (reducer 0.9.0: each effect's height, `flight`, `pop`,
 * `stuckRot`, `lastHit`, and the pawns' heights). The same rules, so the app and the page draw the same:
 *
 *   paint     Paint Shells: the grenade's flight to where it bursts (the spawner's spot), then each of its
 *             four bomblets' flight to where it goes off.
 *   satchel   Blast Pack: its flight to where it stuck (the explode indicator's spot), the way its face
 *             points out of what it stuck to, and when and where it went off.
 *   boombot   Boom Bot: its drive along the floor (the pawn's samples), and whether it went off or ran out.
 *   rocket    Showstopper: the rocket's line to where it hit.
 *
 * A flight is the replicated samples (about ten a second) filled in every 10 ms: between two samples a cubic
 * through both with their velocities; where the velocity jumps more than gravity explains (a bounce), the
 * two arcs followed to where they meet. Each row of a `track` is [t, x, y, z, along x, along y, along z]:
 * where it is and which way it moves, on the stage's axes (x = Unreal y / 100, y = Unreal x / 100,
 * z = Unreal z / 100, metres), as the page's.
 *
 * A bundle from before 0.9.0 has no flights or heights: it gives no shapes, and its abilities stay the 2D
 * symbols on the floor. Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'

export type Vec3 = [number, number, number]
/** [t, x, y, z, along x, along y, along z], on the stage's axes. */
export type TrackRow = [number, number, number, number, number, number, number]

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (its 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything (its blast's last spark included). */
  from: number
  until: number
}
export interface PaintShape extends ShapeBase {
  kind: 'paint'
  launch: number
  burst: number
  burstAt: Vec3
  track: TrackRow[]
  bomblets: Array<{ open: number; close: number; at: Vec3; track: TrackRow[] }>
}
export interface SatchelShape extends ShapeBase {
  kind: 'satchel'
  launch: number
  stuck: number
  at: Vec3
  /** Out of what it stuck to. */
  normal: Vec3
  blast: number
  blastAt: Vec3
  track: TrackRow[]
}
export interface BoomBotShape extends ShapeBase {
  kind: 'boombot'
  open: number
  close: number
  /** Went off (on a target, or shot), or ran out of time. */
  end: 'blast' | 'expired'
  endAt: Vec3
  track: TrackRow[]
}
export interface RocketShape extends ShapeBase {
  kind: 'rocket'
  launch: number
  hit: number
  hitAt: Vec3
  track: TrackRow[]
}
export type RazeShape = PaintShape | SatchelShape | BoomBotShape | RocketShape

/** How long each blast lasts after it goes off (s), as the page's PAINT_BLAST and RAZE_BLAST `ends`. */
export const RAZE_BLAST_ENDS = { shell: 1, bomblet: 0.8, satchel: 0.6, bot: 0.7, fizzle: 0.5, rocket: 1.4 } as const

const CLS = {
  shell: 'Projectile_Clay_4_Projectile_Primary_C',
  spawner: 'Projectile_Clay_4_Projectile_SecondarySpawner_C',
  bomblet: 'Projectile_Clay_4_Projectile_Secondary_C',
  satchel: 'Projectile_Clay_Q_Satchel_Arming_C',
  satchelBlast: 'GameObject_Clay_Q_Explosion_C',
  bot: 'Pawn_Clay_E_Boomba_C',
  rocket: 'Projectile_Clay_X_Rocket_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)

/** The ms between the points of a flight. */
const STEP = 10
/** A Boom Bot that lived this long and was not hit as it ended ran out of time. */
const BOT_LIFE_MS = 5000

export type Sample = [number, Vec3, Vec3]

/** An Unreal point (cm) on the stage's axes (m). */
export const stagePoint = (p: Readonly<Vec3>): Vec3 => [p[1] / 100, p[0] / 100, p[2] / 100]
export const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / n, v[1] / n, v[2] / n]
}
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const near2d = (a: Vec3, b: Vec3, metres: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= metres
const lerp = (a: number, b: number, f: number) => a + (b - a) * f

/** The track rows of a flight's points (Unreal cm and cm/s): where it is and which way it moves, on the stage's axes. */
export function track(points: Sample[]): TrackRow[] {
  return points.map(([t, p, v]) => [Math.round(t), ...stagePoint(p), ...unit([v[1], v[0], v[2]])] as TrackRow)
}

/** An effect's replicated samples, `[t, position, velocity]` (cm, cm/s), between two times. */
export function samplesOf(effect: ReplayEffect, from: number, to: number): Sample[] {
  return (effect.flight ?? [])
    .filter(row => row[0] >= from && row[0] <= to)
    .map(([t, x, y, z, vx, vy, vz]) => [t, [x, y, z], [vx, vy, vz]] as Sample)
}

/**
 * The flight every STEP ms, in Unreal cm (the exporter's flight()): a cubic through each pair of samples
 * with their velocities, and where the velocity jumps more than gravity explains (a bounce), the two arcs
 * to where they meet; then where it landed. Gravity is the samples' own, from those without a bounce.
 * Each bounce's time and spot (cm) is added to `bounces` when one is given (Sova's bolts flash there).
 */
export function fillFlight(samples: Sample[], landT: number, landAt: Vec3, landV: Vec3 | null, bounces?: Array<[number, Vec3]>): Sample[] {
  if (!samples.length) return []
  const gs: number[] = []
  for (let i = 0; i + 1 < samples.length; i++) {
    const [t0, , v0] = samples[i]
    const [t1, , v1] = samples[i + 1]
    const dt = (t1 - t0) / 1000
    if (dt > 0 && Math.abs(v1[0] - v0[0]) + Math.abs(v1[1] - v0[1]) < 1) gs.push((v1[2] - v0[2]) / dt)
  }
  const g = gs.length ? [...gs].sort((a, b) => a - b)[Math.floor(gs.length / 2)] : -980
  const arc = (p: Vec3, v: Vec3, dt: number): Vec3 => [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt + 0.5 * g * dt * dt]
  const vel = (v: Vec3, dt: number): Vec3 => [v[0], v[1], v[2] + g * dt]
  const hermite = (p0: Vec3, v0: Vec3, p1: Vec3, v1: Vec3, dt: number, s: number): Vec3 => {
    const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2
    return [0, 1, 2].map(k => h00 * p0[k] + h10 * dt * v0[k] + h01 * p1[k] + h11 * dt * v1[k]) as Vec3
  }

  const last = samples[samples.length - 1]
  const endV = landV ?? vel(last[2], (landT - last[0]) / 1000)
  const legs: Array<[Sample, Sample]> = []
  for (let i = 0; i + 1 < samples.length; i++) legs.push([samples[i], samples[i + 1]])
  legs.push([last, [landT, landAt, endV]])
  const points: Sample[] = []
  for (const [[t0, p0, v0], [t1, p1, v1]] of legs) {
    const dt = (t1 - t0) / 1000
    if (dt <= 0) continue
    const expect = vel(v0, dt)
    // Rolling or lying on the floor, the velocity has no fall in it: that is not a bounce.
    const rolling = Math.abs(v0[2]) < 60 && Math.abs(v1[2]) < 60 && Math.abs(p1[2] - p0[2]) < 10
    const bounced = dist(expect, v1) > 200 && !rolling
    let tau = 0
    if (bounced) {
      // Where the arc out of the first sample meets the arc back from the second.
      let best = Infinity
      for (let i = 1; i < 200; i++) {
        const s = (dt * i) / 200
        const d = dist(arc(p0, v0, s), arc(p1, v1, s - dt))
        if (d < best) {
          best = d
          tau = s
        }
      }
      bounces?.push([t0 + tau * 1000, arc(p0, v0, tau)])
    }
    for (let t = Math.ceil(t0 / STEP) * STEP; t < t1; t += STEP) {
      const s = (t - t0) / 1000
      let p: Vec3, v: Vec3
      if (bounced) {
        p = s <= tau ? arc(p0, v0, s) : arc(p1, v1, s - dt)
        v = s <= tau ? vel(v0, s) : vel(v1, s - dt)
      } else if (rolling) {
        p = hermite(p0, v0, p1, v1, dt, s / dt)
        v = [0, 1, 2].map(k => lerp(v0[k], v1[k], s / dt)) as Vec3
      } else {
        p = hermite(p0, v0, p1, v1, dt, s / dt)
        v = vel(v0, s)
      }
      points.push([t, p, v])
    }
  }
  points.push([landT, landAt, endV])
  return points
}

/** A straight cubic through each pair of samples (no gravity of its own: the rocket's), then its end. */
function smoothLine(legs: Sample[]): Sample[] {
  const points: Sample[] = []
  for (let i = 0; i + 1 < legs.length; i++) {
    const [t0, p0, v0] = legs[i]
    const [t1, p1, v1] = legs[i + 1]
    const d = (t1 - t0) / 1000
    if (d <= 0) continue
    for (let t = Math.ceil(t0 / STEP) * STEP; t < t1; t += STEP) {
      const f = (t - t0) / 1000 / d
      const h00 = 2 * f ** 3 - 3 * f ** 2 + 1, h10 = f ** 3 - 2 * f ** 2 + f, h01 = -2 * f ** 3 + 3 * f ** 2, h11 = f ** 3 - f ** 2
      points.push([t, [0, 1, 2].map(k => h00 * p0[k] + h10 * d * v0[k] + h01 * p1[k] + h11 * d * v1[k]) as Vec3, [0, 1, 2].map(k => lerp(v0[k], v1[k], f)) as Vec3])
    }
  }
  const end = legs[legs.length - 1]
  if (end) points.push(end)
  return points
}

const spawnOf = (effect: ReplayEffect): Vec3 | null => (effect.z === undefined ? null : [effect.x, effect.y, effect.z])

/** Paint Shells: the grenade, then its four bomblets (the exporter's "paint"). */
function paintShape(bundle: ReplayBundle, index: number, used: Set<number>): PaintShape | null {
  const shell = bundle.effects[index]
  if (shell.end === null) return null
  const samples = samplesOf(shell, shell.start, shell.end)
  if (!samples.length) return null
  const spawnerIndex = bundle.effects.findIndex(e => isA(e, CLS.spawner) && e.owner === shell.owner && Math.abs(e.start - shell.end!) <= 30)
  const spawner = spawnerIndex >= 0 ? spawnOf(bundle.effects[spawnerIndex]) : null
  const burstAtCm = spawner ?? samples[samples.length - 1][1]
  const burstAt = stagePoint(burstAtCm)
  const points = fillFlight(samples, shell.end, burstAtCm, [0, 0, 0])
  const effects = [index]
  if (spawnerIndex >= 0) effects.push(spawnerIndex)
  const candidates: number[] = []
  bundle.effects.forEach((e, i) => {
    if (!isA(e, CLS.bomblet) || used.has(i) || e.owner !== shell.owner || e.end === null || e.z === undefined) return
    const since = e.start - shell.end!
    if (since >= 0 && since <= 600 && near2d(stagePoint([e.x, e.y, e.z]), burstAt, 1)) candidates.push(i)
  })
  candidates.sort((a, b) => bundle.effects[a].start - bundle.effects[b].start)
  const bomblets: PaintShape['bomblets'] = []
  for (const i of candidates.slice(0, 4)) {
    const b = bundle.effects[i]
    const bs = samplesOf(b, b.start, b.end!)
    if (!bs.length) continue
    const rest = bs[bs.length - 1][1]
    const legs: Sample[] = [[b.start, [b.x, b.y, b.z!], bs[0][2]], ...bs.filter(s => s[0] > b.start)]
    bomblets.push({ open: b.start, close: b.end!, at: stagePoint(rest), track: track(fillFlight(legs, b.end!, rest, [0, 0, 0])) })
    effects.push(i)
    used.add(i)
  }
  return {
    kind: 'paint', effect: index, effects, from: shell.start,
    until: Math.max(shell.end + RAZE_BLAST_ENDS.shell * 1000, ...bomblets.map(b => b.close + RAZE_BLAST_ENDS.bomblet * 1000)),
    launch: shell.start, burst: shell.end, burstAt, track: track(points), bomblets,
  }
}

/** Blast Pack: thrown, stuck, set off (the exporter's "satchel"). */
function satchelShape(bundle: ReplayBundle, index: number): SatchelShape | null {
  const sat = bundle.effects[index]
  const spawn = spawnOf(sat)
  if (sat.end === null || !spawn) return null
  const samples = samplesOf(sat, sat.start, sat.end)
  const blastIndex = bundle.effects.findIndex(e => isA(e, CLS.satchelBlast) && e.owner === sat.owner && Math.abs(e.start - sat.end!) <= 30)
  const blast = blastIndex >= 0 ? bundle.effects[blastIndex] : null
  const blastSpot = blast ? spawnOf(blast) : null
  let when: number, atCm: Vec3
  if (sat.pop) {
    when = sat.pop[0]
    atCm = [sat.pop[1], sat.pop[2], sat.pop[3]]
  } else {
    atCm = blastSpot ?? (samples.length ? samples[samples.length - 1][1] : spawn)
    when = samples.length ? samples[samples.length - 1][0] : sat.start
  }
  const legs: Sample[] = [[sat.start, spawn, samples.length ? samples[0][2] : [0, 0, 0]], ...samples.filter(s => s[0] > sat.start && s[0] < when)]
  const points = fillFlight(legs, when, atCm, [0, 0, 0])
  // Its face points out of what it stuck to: the turn's X axis (pitch 90 = lying on the floor), checked
  // against the way it flew in (the turn is relative to what it stuck to, which may be turned itself).
  const rot = sat.stuckRot
  const p = rot ? (rot[0] * Math.PI) / 180 : Math.PI / 2
  const y = rot ? (rot[1] * Math.PI) / 180 : 0
  let n: Vec3 = [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), Math.sin(p)]
  const vIn = legs[legs.length - 1][2]
  if (n[0] * vIn[0] + n[1] * vIn[1] + n[2] * vIn[2] > 0) {
    const flat = Math.hypot(vIn[0], vIn[1]) || 1
    n = Math.abs(vIn[2]) < flat ? [-vIn[0] / flat, -vIn[1] / flat, 0] : [0, 0, 1]
  }
  const goes = blast ? blast.start : sat.end
  const effects = [index]
  if (blastIndex >= 0) effects.push(blastIndex)
  return {
    kind: 'satchel', effect: index, effects, from: sat.start, until: goes + RAZE_BLAST_ENDS.satchel * 1000,
    launch: sat.start, stuck: when, at: stagePoint(atCm), normal: [n[1], n[0], n[2]],
    blast: goes, blastAt: blastSpot ? stagePoint(blastSpot) : stagePoint(atCm), track: track(points),
  }
}

/** Boom Bot: its drive (the exporter's "boombot"), from the pawn the bundle keeps for it. */
function boomBotShape(bundle: ReplayBundle, index: number): BoomBotShape | null {
  const bot = bundle.effects[index]
  if (bot.end === null) return null
  let pawn = null
  for (const p of bundle.pawns.items) {
    if (!isA(p, CLS.bot) || p.owner !== bot.owner || p.to < bot.start || p.from > bot.end) continue
    if (!pawn || Math.abs(p.from - bot.start) < Math.abs(pawn.from - bot.start)) pawn = p
  }
  if (!pawn) return null
  const rows: TrackRow[] = []
  for (const [t, x, y, yaw, z] of pawn.samples) {
    if (z === undefined || t < bot.start || t > bot.end) continue
    if (rows.length && rows[rows.length - 1][0] >= t) continue
    const a = (yaw * Math.PI) / 180
    rows.push([t, ...stagePoint([x, y, z]), Math.sin(a), Math.cos(a), 0])
  }
  if (!rows.length) return null
  const life = bot.end - bot.start
  const hitAsItEnded = bot.lastHit !== undefined && Math.abs(bot.lastHit - bot.end) < 30
  const end = life >= BOT_LIFE_MS && !hitAsItEnded ? 'expired' : 'blast'
  // The bundle keeps a pawn every 100 ms or so. One that ran out drives on to its last instant: carried on
  // at its last speed (at most 150 ms) it ends where the game had it, not up to half a metre short. One
  // that went off had reached its target: its last sample stands.
  const lastRow = rows[rows.length - 1], before = rows[rows.length - 2]
  const gap = bot.end - lastRow[0]
  if (end === 'expired' && before && gap > 0 && gap <= 150 && lastRow[0] > before[0]) {
    const f = gap / (lastRow[0] - before[0])
    rows.push([bot.end, ...([1, 2, 3].map(k => lastRow[k] + (lastRow[k] - before[k]) * f) as Vec3), lastRow[4], lastRow[5], lastRow[6]])
  }
  const last = rows[rows.length - 1]
  return {
    kind: 'boombot', effect: index, effects: [index], from: bot.start,
    until: bot.end + (end === 'blast' ? RAZE_BLAST_ENDS.bot : RAZE_BLAST_ENDS.fizzle) * 1000,
    open: bot.start, close: bot.end, end, endAt: [last[1], last[2], last[3]], track: rows,
  }
}

/** Showstopper: the rocket along its line to where it hit (the exporter's "rocket"). */
function rocketShape(bundle: ReplayBundle, index: number): RocketShape | null {
  const rocket = bundle.effects[index]
  if (rocket.end === null) return null
  const samples = samplesOf(rocket, rocket.start, rocket.end)
  if (!samples.length) return null
  const [tLast, pLast, vLast] = samples[samples.length - 1]
  const dt = (rocket.end - tLast) / 1000
  const hit: Vec3 = [pLast[0] + vLast[0] * dt, pLast[1] + vLast[1] * dt, pLast[2] + vLast[2] * dt]
  const points = smoothLine([...samples, [rocket.end, hit, vLast]])
  return {
    kind: 'rocket', effect: index, effects: [index], from: rocket.start, until: rocket.end + RAZE_BLAST_ENDS.rocket * 1000,
    launch: rocket.start, hit: rocket.end, hitAt: stagePoint(hit), track: track(points),
  }
}

/** Every Raze ability of the match the 3D layer can draw, in time order. */
export function razeShapes(bundle: ReplayBundle): RazeShape[] {
  const shapes: RazeShape[] = []
  const used = new Set<number>()
  bundle.effects.forEach((effect, index) => {
    let shape: RazeShape | null = null
    if (isA(effect, CLS.shell)) shape = paintShape(bundle, index, used)
    else if (isA(effect, CLS.satchel)) shape = satchelShape(bundle, index)
    else if (isA(effect, CLS.bot)) shape = boomBotShape(bundle, index)
    else if (isA(effect, CLS.rocket)) shape = rocketShape(bundle, index)
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}

/** Where a tracked thing is at `t` and which way it moves; null before its first row (the page's boltAt). */
export function alongTrack(rows: readonly TrackRow[], t: number): { p: Vec3; d: Vec3 } | null {
  if (!rows.length || t < rows[0][0]) return null
  let lo = 0, hi = rows.length - 1
  if (t >= rows[hi][0]) return { p: [rows[hi][1], rows[hi][2], rows[hi][3]], d: [rows[hi][4], rows[hi][5], rows[hi][6]] }
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1
    if (rows[mid][0] <= t) lo = mid
    else hi = mid
  }
  const a = rows[lo], b = rows[lo + 1], f = (t - a[0]) / (b[0] - a[0])
  return {
    p: [lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3], b[3], f)],
    d: unit([lerp(a[4], b[4], f), lerp(a[5], b[5], f), lerp(a[6], b[6], f)]),
  }
}
