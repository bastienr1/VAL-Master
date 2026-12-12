/**
 * Phoenix's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "blaze", "hothands",
 * "curveball" and "runitback"), made here from the bundle's own records (reducer 0.9.0: heights, `flight`, `pop`,
 * the players' tracks with height, `vitals` and `blinds`). What the page reads and the bundle does not keep is found
 * from the game's own timings and the players, checked against the page's files of 2c2bf382 (10 Blazes, 13 Hot Hands,
 * 17 Curveballs, 4 Run it Backs; checks/phoenix_shapes_vs_page.ts there):
 *
 *   blaze      Blaze (GameObject_Phoenix_Q_FlameWallManager, its fireball Projectile_Phoenix_Q_FlameWall_ThroughWall
 *              beside it). The fireball flies straight, through walls (the page's straight() through its samples); the
 *              curtain builds when it ends. `points` is what the game marked on the floor, one each 1.25 m, [t, x, y, z]:
 *              the bundle keeps no height for them, so z is the floor the players walked there, under the fireball; the
 *              3D layer (phoenix.js), which has the map, sets it again from the stage's walked floor.
 *   hothands   Hot Hands (Projectile_Phoenix_4_Molotov, then Patch_Phoenix_MolotovFire). Thrown with the game's
 *              gravity (the page's fill()); it stops in the air and falls straight 1.5 s after the throw, or when he
 *              presses again (`drop`, null when it lands before): the first sample that no longer moves across, less
 *              its fall so far (50 m/s²). It bursts at its `pop`. The pool's outline (the patch's own cells, which the
 *              bundle does not keep) is the 3D layer's to find on the map.
 *   curveball  Curveball (Projectile_Phoenix_E_FlareCurve_Synced, _Right): its path is sent at the throw and the bundle
 *              keeps only its start, its turn and where it flashed (`pop`, about 0.6 s on). Every throw follows one
 *              curve (CURVE, from the page's 15 that met no wall) as he looked, mirrored for the right, as long as he
 *              was fast (5.22 m from standing still, 0.155 m more for each m/s forwards); a wall holds it at the wall,
 *              which the flash's spot shows. Within 8 cm of the page's free throws. `blinded` are the `blinds` that
 *              start with the flash.
 *   runitback  Run it Back (GameObject_Phoenix_X_ResTarget, the marker where he cast). He runs until `ended`: 10 s on
 *              ('timeout'), or he died ('death': no kill is recorded; his health is full again), both 1.01 s before the
 *              marker closes and he is back on it (`rise`); or the round was over first ('round', no `rise`).
 *
 * `healed`: when his own fire heals him (Blaze, Hot Hands). The game plays it 8 s from when he touches it, or until he
 * dies; the bundle has no record of it, so it is when he comes within 0.78 m of the curtain's line (from 720 ms after
 * the throw) or 4.8 m of the pool's middle (once the fire has run there), standing on that floor: all 9 of the page's
 * and no other, within 0.2 s. Two that overlap are one, held by the first; none while Run it Back burns on him.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player). Points are
 * on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's
 * middle, [t, x, y, z]. Times are the bundle's. A bundle from before 0.9.0 has no heights: it gives no shapes, and
 * Phoenix stays the 2D symbols on the floor. Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { deathIn, facingOf, floorFinder, omenPath, rowsOf, straight, trackAt, type Row } from './omenShapes.ts'
import { fillFlight, samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

export type PhoenixSide = 'ally' | 'enemy'
/** A player's middle over time, [t, x, y, z] on the stage's axes. */
export type PhoenixPath = Array<[number, number, number, number]>

/** When something is on a player (his own fire healing him, a Curveball's flash in their eyes), and their way meanwhile. */
export interface PhoenixHold {
  who: string
  from: number
  to: number
  path: PhoenixPath
  /** [t, yaw in radians], for his own fire on him. */
  facing?: Array<[number, number]>
}
interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: PhoenixSide
}
export interface BlazeShape extends ShapeBase {
  kind: 'blaze'
  launch: number
  /** The fireball's end: the curtain opens. */
  build: number
  /** The curtain's actor's end, 2 s after it starts to sink. */
  close: number
  /** [t, x, y, z]: the floor under the fireball as it went by. */
  points: PhoenixPath
  track: TrackRow[]
  healed: PhoenixHold[]
}
export interface HotHandsShape extends ShapeBase {
  kind: 'hothands'
  launch: number
  drop: number | null
  landed: number
  /** The pool's middle, on the floor. */
  at: Vec3
  close: number
  track: TrackRow[]
  healed: PhoenixHold[]
}
export interface CurveballShape extends ShapeBase {
  kind: 'curveball'
  launch: number
  flash: number
  at: Vec3
  hand: 'left' | 'right'
  track: TrackRow[]
  blinded: PhoenixHold[]
}
export interface RunItBackShape extends ShapeBase {
  kind: 'runitback'
  who: string
  cast: number
  ended: number
  how: 'death' | 'timeout' | 'round'
  /** When he is back at the marker, or null. */
  rise: number | null
  close: number
  /** The marker, on the floor. */
  at: Vec3
  /** His middle as it ended. */
  endAt: Vec3 | null
  path: PhoenixPath
  /** [t, yaw in radians]. */
  facing: Array<[number, number]>
}
export type PhoenixShape = BlazeShape | HotHandsShape | CurveballShape | RunItBackShape

/** Phoenix's timings (ms) and sizes (m), from the game files and the page's files of 2c2bf382. */
export const PHOENIX_TIMES = {
  /** Blaze: the fireball's run; the curtain's actor's life after it, and how long before that ends it starts to sink. */
  blazeBuild: 674, blazeLife: 10010, blazeSink: 2000,
  /** Hot Hands: when it stops in the air; its fall from there (cm/s²); the patch's life; the pool's fire. */
  handsDrop: 1502, handsFall: 5019, poolLife: 7206, poolFire: 4900,
  /** Curveball: the flash; how long it blinds; the mark's tail after that. */
  flash: 600, blind: 1500, blindTail: 1000,
  /** Run it Back: its longest; from its end to his return; the return's look. */
  ultLife: 10000, ultBack: 1008, ultAfter: 1420,
  /** His own fire healing him: its length; how near the curtain's line and the pool's middle, how soon, how fast the pool spreads to him (m/s). */
  heal: 8000, healWall: 0.78, healWallFrom: 720, healPool: 4.8, healSpread: 5.2,
  /** An effect on a player stops this long after his death. */
  deathStop: 8,
} as const

/**
 * The Curveball's curve, every 25 ms: [forwards, to its side, up] as shares of how far forwards it goes. The median of
 * the page's 15 paths that met no wall.
 */
const CURVE_STEP = 25
const CURVE: ReadonlyArray<Readonly<Vec3>> = [
  [0, 0, 0], [0.0452, -0.0164, 0.0004], [0.1025, -0.0372, 0.0009], [0.18, -0.0657, 0.0016], [0.2571, -0.0905, 0.0022],
  [0.3329, -0.1105, 0.0025], [0.4087, -0.1221, 0.0026], [0.4841, -0.1252, 0.0026], [0.5588, -0.1185, 0.0027],
  [0.6327, -0.1031, 0.0031], [0.7053, -0.0789, 0.0037], [0.7691, -0.0465, 0.0047], [0.8242, -0.0065, 0.0061],
  [0.8701, 0.04, 0.0081], [0.9078, 0.091, 0.0108], [0.9379, 0.1452, 0.0142], [0.9605, 0.203, 0.0183],
  [0.9761, 0.2626, 0.023], [0.9867, 0.3172, 0.0277], [0.9927, 0.3687, 0.0324], [0.9953, 0.4178, 0.0373],
  [0.9971, 0.4655, 0.042], [0.9986, 0.5119, 0.0467], [0.9994, 0.5579, 0.0513], [1, 0.5921, 0.0541],
]
/** How far forwards it goes (cm): standing still, and more for each cm/s he runs forwards. Short of this share of it, a wall stopped it. */
const REACH = { still: 522.4, perSpeed: 0.155, free: 0.92 } as const

const PHOENIX = {
  wall: 'GameObject_Phoenix_Q_FlameWallManager_Production_C',
  ball: 'Projectile_Phoenix_Q_FlameWall_ThroughWall_C',
  hands: 'Projectile_Phoenix_4_Molotov_Production_C',
  pool: 'Patch_Phoenix_MolotovFire_C',
  flare: 'Projectile_Phoenix_E_FlareCurve_Synced_C',
  flareRight: 'Projectile_Phoenix_E_FlareCurve_Synced_Right_C',
  marker: 'GameObject_Phoenix_X_ResTarget_Production_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)
const DEG = Math.PI / 180
const STEP = 10
const round4 = (v: number) => Math.round(v * 1e4) / 1e4
/** A point's height over the floor it may be healed on (m), either way. */
const SAME_FLOOR = 1.2
/** His feet under his middle (m). */
const FEET_BELOW = 0.98

const sideOf = (bundle: ReplayBundle, subject: string | null): PhoenixSide =>
  bundle.players.find(p => p.subject === subject)?.team === 'ENEMY' ? 'enemy' : 'ally'

/** The index of the effect of class `cls` by the same owner that starts nearest `t`, within `most` ms; -1 for none. */
function beside(bundle: ReplayBundle, of: ReplayEffect, cls: string, t: number, most: number): number {
  let best = -1, gap = most
  bundle.effects.forEach((e, i) => {
    if (isA(e, cls) && e.owner === of.owner && Math.abs(e.start - t) <= gap) { best = i; gap = Math.abs(e.start - t) }
  })
  return best
}

/** A player's middle while alive, [t, x, y, z] on the stage's axes, from `from` to `to`. */
function wayOf(rows: Row[], from: number, to: number): PhoenixPath {
  const path: PhoenixPath = []
  for (const [t, x, y, , alive, , z] of rows) if (alive === 1 && t >= from && t <= to) path.push([t, ...stagePoint([x, y, z as number])])
  return path
}

/** His own fire healing him, from the first moment `touching` is true in [from, to]. */
function healedBy(bundle: ReplayBundle, subject: string | null, from: number, to: number, touching: (p: Vec3, t: number) => boolean): PhoenixHold[] {
  if (!subject) return []
  const rows = rowsOf(bundle, subject)
  for (let t = from; t <= to; t += 20) {
    const now = trackAt(rows, t)
    if (!now?.alive || !touching(stagePoint(now.p), t)) continue
    let end = t + PHOENIX_TIMES.heal
    const died = deathIn(bundle, subject, t, end)
    if (died !== null) end = Math.min(end, died + PHOENIX_TIMES.deathStop)
    return [{ who: subject, from: t, to: end, path: wayOf(rows, t - 100, end + 600), facing: facingOf(rows, t - 100, end + 600) }]
  }
  return []
}

/** How far a point is from the stretch `a` to `b`, across (m). */
function toStretch(x: number, y: number, a: PhoenixPath[number], b: PhoenixPath[number]): number {
  const dx = b[1] - a[1], dy = b[2] - a[2]
  const f = Math.min(1, Math.max(0, ((x - a[1]) * dx + (y - a[2]) * dy) / (dx * dx + dy * dy || 1e-9)))
  return Math.hypot(x - a[1] - dx * f, y - a[2] - dy * f)
}

/** Blaze: the exporter's "blaze", from the wall, its fireball and the floor the players walked under it. */
function blazeShape(bundle: ReplayBundle, index: number, floorAt: () => ReturnType<typeof floorFinder>): BlazeShape | null {
  const wall = bundle.effects[index]
  if (wall.z === undefined) return null
  const T = PHOENIX_TIMES
  const ballIndex = beside(bundle, wall, PHOENIX.ball, wall.start, 60)
  const ball = ballIndex >= 0 ? bundle.effects[ballIndex] : null
  const launch = wall.start, build = ball?.end ?? launch + T.blazeBuild, close = wall.end ?? build + T.blazeLife
  const rows = ball ? straight(ball, build) : []
  /** The fireball's height as it went by (cm), so the floor is the one under it. */
  const over = (t: number) => {
    let z = wall.z as number + 200
    for (const r of rows) { if (r[0] > t) break; z = r[3] * 100 }
    return z
  }
  const points: PhoenixPath = []
  for (const [t, x, y] of wall.points ?? []) {
    const floor = floorAt()(x, y, over(t)) ?? (points.length ? points[points.length - 1][3] * 100 : (wall.z as number))
    points.push([t, ...stagePoint([x, y, floor])])
  }
  const healed = points.length > 1 ? healedBy(bundle, wall.owner, launch + T.healWallFrom, close - T.blazeSink, p => {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      // A fireball that went through a building left a gap: no curtain there.
      if (Math.hypot(b[1] - a[1], b[2] - a[2]) > 2.6) continue
      if (toStretch(p[0], p[1], a, b) <= T.healWall && Math.abs(p[2] - FEET_BELOW - a[3]) <= SAME_FLOOR) return true
    }
    return false
  }) : []
  return {
    kind: 'blaze', effect: index, effects: ballIndex >= 0 ? [index, ballIndex] : [index], from: launch,
    until: Math.max(close - T.blazeSink + 1400, ...healed.map(h => h.to + 500)), side: sideOf(bundle, wall.owner),
    launch, build, close, points, track: rows, healed,
  }
}

/** When a Hot Hands stopped in the air: the first sample that no longer moves across, less its fall so far; null when it had landed. */
function dropOf(samples: Sample[], launch: number, landed: number): number | null {
  const across = (v: Vec3) => Math.abs(v[0]) + Math.abs(v[1])
  for (let i = 1; i < samples.length; i++) {
    const [t, , v] = samples[i]
    if (across(v) < 1 && across(samples[i - 1][2]) > 50) return Math.max(samples[i - 1][0], Math.round(t + (v[2] / PHOENIX_TIMES.handsFall) * 1000))
  }
  // It stops after 1.5 s in any case: near the floor it lands before a sample shows it.
  return landed - launch > PHOENIX_TIMES.handsDrop ? launch + PHOENIX_TIMES.handsDrop : null
}

/** Hot Hands: the exporter's "hothands", from the throw and the patch where it burst. */
function hotHandsShape(bundle: ReplayBundle, index: number): HotHandsShape | null {
  const thrown = bundle.effects[index]
  if (thrown.z === undefined || (thrown.end === null && !thrown.pop)) return null
  const T = PHOENIX_TIMES
  const launch = thrown.start, landed = thrown.pop?.[0] ?? (thrown.end as number)
  const poolIndex = beside(bundle, thrown, PHOENIX.pool, thrown.end ?? landed, 60)
  const pool = poolIndex >= 0 ? bundle.effects[poolIndex] : null
  const samples = samplesOf(thrown, launch, landed)
  const burst: Vec3 = thrown.pop ? [thrown.pop[1], thrown.pop[2], thrown.pop[3]]
    : pool?.z !== undefined ? [pool.x, pool.y, pool.z] : samples.length ? samples[samples.length - 1][1] : [thrown.x, thrown.y, thrown.z]
  const at = stagePoint(pool?.z !== undefined ? [pool.x, pool.y, pool.z] : burst)
  if (!samples.length || samples[0][0] > launch) samples.unshift([launch, [thrown.x, thrown.y, thrown.z], samples[0]?.[2] ?? [0, 0, 0]])
  const drop = dropOf(samples, launch, landed)
  let points: Sample[]
  if (drop !== null && drop < landed) {
    const falling = samples.find(s => s[0] >= drop)
    const g = T.handsFall, gone = ((falling?.[0] ?? landed) - drop) / 1000
    const top = (falling ? falling[1][2] : burst[2]) + 0.5 * g * gone * gone
    // Where it stops: over where it lands.
    const hang: Vec3 = [burst[0], burst[1], top]
    points = fillFlight(samples.filter(s => s[0] < drop), drop, hang, null)
    const last = points[points.length - 1]
    if (last) points[points.length - 1] = [drop, hang, last[2]]
    for (let t = Math.ceil((drop + 1) / STEP) * STEP; t < landed; t += STEP) {
      const s = (t - drop) / 1000
      points.push([t, [burst[0], burst[1], Math.max(burst[2], top - 0.5 * g * s * s)], [0, 0, -g * s]])
    }
    points.push([landed, burst, [0, 0, -(g * (landed - drop)) / 1000]])
  } else points = fillFlight(samples.filter(s => s[0] < landed), landed, burst, null)
  const healed = healedBy(bundle, thrown.owner, landed + 240, landed + T.poolFire, (p, t) => {
    const d = Math.hypot(p[0] - at[0], p[1] - at[1])
    return d <= T.healPool && t - landed >= (d / T.healSpread) * 1000 && Math.abs(p[2] - FEET_BELOW - at[2]) <= SAME_FLOOR
  })
  const close = pool?.end ?? landed + T.poolLife
  return {
    kind: 'hothands', effect: index, effects: poolIndex >= 0 ? [index, poolIndex] : [index], from: launch,
    until: Math.max(landed + 6300, close, ...healed.map(h => h.to + 500)), side: sideOf(bundle, thrown.owner),
    launch, drop: drop !== null && drop < landed ? drop : null, landed, at, close, track: track(points), healed,
  }
}

/** A Curveball's path (cm, Unreal axes) from where it left his hand to where it flashed, every 10 ms. */
function curveOf(start: Vec3, rot: readonly number[], right: boolean, speed: number, flies: number, flashed: Vec3 | null): Sample[] {
  const yaw = (rot[1] ?? 0) * DEG, pitch = (rot[0] ?? 0) * DEG, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  const hand = right ? 1 : -1
  const fwd: Vec3 = [cp * cy, cp * sy, sp], across: Vec3 = [-sy * hand, cy * hand, 0], up: Vec3 = [-sp * cy, -sp * sy, cp]
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const shape = (t: number): Vec3 => {
    const f = Math.min(Math.max(t / CURVE_STEP, 0), CURVE.length - 1), i = Math.min(Math.floor(f), CURVE.length - 2), k = f - i
    return [0, 1, 2].map(n => CURVE[i][n] + (CURVE[i + 1][n] - CURVE[i][n]) * k) as Vec3
  }
  const last = shape(flies), reach = REACH.still + REACH.perSpeed * speed
  const spot = flashed ? ([0, 1, 2].map(n => flashed[n] - start[n]) as Vec3) : null
  const to: Vec3 = spot ? [dot(spot, fwd), dot(spot, across), dot(spot, up)] : [last[0] * reach, last[1] * reach, last[2] * reach]
  /** Along one axis: as far as it went when it went about as far as it would, else as it would have gone, held where the wall held it. */
  const along = (n: 0 | 1) => {
    const own = to[n] / last[n], free = own >= reach * REACH.free && own <= reach * 1.12
    return { size: free ? own : reach, most: free ? Infinity : to[n] }
  }
  const axes = [along(0), along(1)]
  const at = (t: number): Vec3 => {
    const s = shape(t)
    return [Math.min(s[0] * axes[0].size, axes[0].most), Math.min(s[1] * axes[1].size, axes[1].most), s[2] * reach]
  }
  const end = at(flies), off: Vec3 = [to[0] - end[0], to[1] - end[1], to[2] - end[2]]
  const points: Sample[] = []
  const put = (t: number) => {
    const p = at(t), k = (t / flies) ** 2, local = p.map((v, n) => v + off[n] * k) as Vec3
    const before = at(Math.max(0, t - 5)), after = at(Math.min(flies, t + 5))
    const way = after.map((v, n) => v - before[n]) as Vec3
    const world = (v: Vec3): Vec3 => [0, 1, 2].map(n => v[0] * fwd[n] + v[1] * across[n] + v[2] * up[n]) as Vec3
    const w = world(local)
    points.push([t, [start[0] + w[0], start[1] + w[1], start[2] + w[2]], world(way)])
  }
  for (let t = 0; t < flies; t += STEP) put(t)
  put(flies)
  return points
}

/** Curveball: the exporter's "curveball", from its start, its turn, his speed and where it flashed. */
function curveballShape(bundle: ReplayBundle, index: number): CurveballShape | null {
  const flare = bundle.effects[index]
  if (flare.z === undefined) return null
  const T = PHOENIX_TIMES
  const launch = flare.start, flash = flare.pop?.[0] ?? (flare.end !== null && flare.end - launch < T.flash + 100 ? flare.end : launch + T.flash)
  const rows = flare.owner ? rowsOf(bundle, flare.owner) : []
  // How fast he ran the way it goes, over the throw.
  const i = rows.findIndex(r => r[0] > launch), a = rows[i - 1], b = rows[i]
  let speed = 0
  if (a && b && b[0] - a[0] < 400) {
    const yaw = (flare.rot?.[1] ?? 0) * DEG, pitch = (flare.rot?.[0] ?? 0) * DEG, s = 1000 / (b[0] - a[0])
    speed = ((b[1] - a[1]) * Math.cos(yaw) + (b[2] - a[2]) * Math.sin(yaw)) * Math.cos(pitch) * s + ((b[6] as number) - (a[6] as number)) * Math.sin(pitch) * s
    if (Math.abs(speed) > 900) speed = 0
  }
  const flashed: Vec3 | null = flare.pop ? [flare.pop[1], flare.pop[2], flare.pop[3]] : null
  const right = isA(flare, PHOENIX.flareRight)
  const points = curveOf([flare.x, flare.y, flare.z], flare.rot ?? [0, 0, 0], right, speed, Math.max(flash - launch, 1), flashed)
    .map(([t, p, v]) => [launch + t, p, v] as Sample)
  const blinded: PhoenixHold[] = []
  for (const [who, spells] of Object.entries(bundle.blinds ?? {})) {
    for (const [from, to] of spells) {
      if (Math.abs(from - flash) > 60 || to - from > T.blind + 60) continue
      const died = deathIn(bundle, who, from, to), end = died === null ? to : Math.min(to, died + T.deathStop)
      blinded.push({ who, from, to: end, path: wayOf(rowsOf(bundle, who), from - 100, end + T.blindTail + 100) })
    }
  }
  blinded.sort((p, q) => p.from - q.from || (p.who < q.who ? -1 : 1))
  return {
    kind: 'curveball', effect: index, effects: [index], from: launch, until: Math.max(flash + 500, ...blinded.map(h => h.to + T.blindTail)),
    side: sideOf(bundle, flare.owner), launch, flash, at: stagePoint(flashed ?? points[points.length - 1][1]), hand: right ? 'right' : 'left',
    track: track(points), blinded,
  }
}

/** Run it Back: the exporter's "runitback", from the marker, his track and his health. */
function runItBackShape(bundle: ReplayBundle, index: number): RunItBackShape | null {
  const marker = bundle.effects[index]
  if (marker.z === undefined || !marker.owner) return null
  const T = PHOENIX_TIMES, who = marker.owner, rows = rowsOf(bundle, who)
  if (!rows.length) return null
  const cast = marker.start
  const round = bundle.rounds.find(r => r.buyStartMs > cast)
  const close = marker.end ?? Math.min(cast + T.ultLife + T.ultBack, round?.buyStartMs ?? Infinity)
  // Back: he stands on the marker just after it closes.
  const back = trackAt(rows, Math.min(close + 220, rows[rows.length - 1][0]))
  const home = !!back?.alive && Math.hypot(back.p[0] - marker.x, back.p[1] - marker.y) <= 150 && close - cast < T.ultLife + T.ultBack + 500
  /** When his health was full again within `near` ms of `t` (the game fills it as the ultimate ends). */
  const filledBy = (t: number, near: number) => {
    const rowsOfHealth = bundle.vitals?.[who] ?? []
    for (let i = 1; i < rowsOfHealth.length; i++) {
      const [at, hp] = rowsOfHealth[i]
      if (Math.abs(at - t) <= near && hp === 100 && rowsOfHealth[i - 1][1] < 100) return at
    }
    return null
  }
  let ended: number, how: RunItBackShape['how']
  if (home) {
    ended = filledBy(close - T.ultBack, 40) ?? close - T.ultBack
    how = ended - cast >= T.ultLife - 40 ? 'timeout' : 'death'
  } else if (close - cast > T.ultLife) {
    // It ran out, and the next round came before he was back.
    ended = cast + T.ultLife
    how = 'timeout'
  } else {
    ended = close
    how = 'round'
  }
  ended = Math.max(ended, cast)
  const rise = home ? close : null
  const last = trackAt(rows, ended)
  const pathEnd = (rise ?? close) + 2000
  // His jump to the marker, held to the moment it happens.
  const after = rise === null ? -1 : rows.findIndex(r => r[0] >= rise && Math.hypot(r[1] - marker.x, r[2] - marker.y) <= 150)
  const jump = rise !== null && after > 0 ? { a: rows[after - 1], b: rows[after], at: rise } : null
  return {
    kind: 'runitback', effect: index, effects: [index], from: cast,
    until: Math.max(close + 100, rise === null ? ended + 1200 : rise + T.ultAfter), side: sideOf(bundle, who),
    who, cast, ended, how, rise, close, at: stagePoint([marker.x, marker.y, marker.z]),
    endAt: last ? (stagePoint(last.p).map(round4) as Vec3) : null,
    path: omenPath(rows, cast - 300, pathEnd, jump), facing: facingOf(rows, cast - 400, pathEnd + 200),
  }
}

/** Two fires on him at once are one: the first goes on to the end of the later one. And none while Run it Back burns on him. */
function oneFireAtATime(shapes: PhoenixShape[]): void {
  const ults = shapes.filter((s): s is RunItBackShape => s.kind === 'runitback')
  const last = new Map<string, { hold: PhoenixHold; shape: PhoenixShape }>()
  for (const s of shapes) {
    if (s.kind !== 'blaze' && s.kind !== 'hothands') continue
    s.healed = s.healed.filter(h => {
      for (const u of ults) {
        if (u.who !== h.who) continue
        const on = u.cast + 350, off = (u.rise ?? u.close) + 800
        if (h.from >= on && h.from < off) h.from = off
        else if (h.from < on && h.to > on) h.to = on
      }
      if (h.to <= h.from) return false
      const before = last.get(h.who)
      if (before && h.from <= before.hold.to) {
        const { hold, shape } = before
        if (h.to > hold.to) {
          const end = hold.path[hold.path.length - 1]?.[0] ?? -Infinity
          hold.path.push(...h.path.filter(r => r[0] > end))
          hold.facing = [...(hold.facing ?? []), ...(h.facing ?? []).filter(r => r[0] > (hold.facing?.[hold.facing.length - 1]?.[0] ?? -Infinity))]
          hold.to = h.to
          shape.until = Math.max(shape.until, h.to + 500)
        }
        return false
      }
      last.set(h.who, { hold: h, shape: s })
      return true
    })
  }
}

/** Every Phoenix ability of the match the 3D layer can draw, in time order. */
export function phoenixShapes(bundle: ReplayBundle): PhoenixShape[] {
  const shapes: PhoenixShape[] = []
  let floors: ReturnType<typeof floorFinder> | null = null
  const floorAt = () => (floors ??= floorFinder(bundle))
  bundle.effects.forEach((e, index) => {
    const shape = isA(e, PHOENIX.wall) ? blazeShape(bundle, index, floorAt)
      : isA(e, PHOENIX.hands) ? hotHandsShape(bundle, index)
        : isA(e, PHOENIX.flare) || isA(e, PHOENIX.flareRight) ? curveballShape(bundle, index)
          : isA(e, PHOENIX.marker) ? runItBackShape(bundle, index) : null
    if (shape) shapes.push(shape)
  })
  shapes.sort((a, b) => a.from - b.from)
  oneFireAtATime(shapes)
  return shapes
}
