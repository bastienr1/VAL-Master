/**
 * Omen's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "darkcover", "paranoia",
 * "step" and "shadows"), made here from the bundle's own records (reducer 0.9.0: heights, `flight`, the players'
 * tracks with height, yaw and weapon, `kills`, `casts` and `kits`). The page reads most of Omen from the effects
 * the replay names (FXC_Wraith_...) and the movement table; the bundle keeps neither, so the moments they mark are
 * found from the actors, the casts, his track and the game's own timings, checked against the page's files of
 * 2c2bf382 (36 Dark Covers, 7 Paranoias, 17 Steps) and 1ff100de (21, 6, 8 and both of his ultimates):
 *
 *   darkcover  Dark Cover (Projectile_Wraith_4_Smoke, then Zone_Wraith_4_Smoke). The orb flies straight (its samples
 *              filled in every 10 ms, a cubic through each pair with their velocities, as the page's straight()) to
 *              where it stops, hovers there, and the smoke opens on it: the zone's start is `open`, and the stop
 *              (the page's MulticastStopProjectile, not in the bundle) is 993 ms before it (992 to 998 on the page).
 *              The orb goes at its own end (`gone`, 500 ms after the open); the smoke ends at the zone's end (16 s).
 *              The zone's one height is where it opened (the orb's stop: the page's `at`, within 0.5 cm). The game's
 *              FloatToGround then sinks it to 65 cm over the floor; the page reads that from the zone's movement,
 *              which the bundle does not keep, so `fall` is rebuilt: the floor is the players' feet under the spot
 *              (their middles 98 cm lower, every alive sample of the match within 1.5 m, widened to 6 m when
 *              there are too few; the highest 10 cm band that holds at least 3 of them and 15 % of the fullest
 *              band, its median), and the sink is the page's own curve (all 6699 moving rows: still for 440 ms
 *              after the open, then 2.45 m/s² up to 2.49 m/s; within 2.4 cm of every row), one row each 1 cm.
 *              Its rest is 0.65 m over that floor (never above where it opened). On flat floor this is the page's
 *              rest to the centimetre; on stairs and slopes the game's trace finds a floor under the players' (the
 *              collision they walk on), up to 0.46 m lower, and the smoke here stops that much high. The 3D layer
 *              (omen.js), which has the map, sets the rest again from the stage's walked floor under the spot
 *              (`groundRest` over it, with this sink): the page's 57 smokes within 0.9 cm (median), 0.12 m at most.
 *   paranoia   Paranoia (Projectile_Wraith_Q_NearsightMissile; its TrajectoryWarning rides with it). Its straight
 *              flight (20 m/s, the page's straight() through its samples, ending at the last), from its start to its
 *              end (1.5 s). The bundle's `blinds` keep flashes only: who it Nearsighted is found by geometry. A player
 *              is hit when their middle comes within 4.25 m of the missile's middle (its line carried on from its
 *              last sample), ahead of it (one behind it as it is fired is not), alive, from then (`from`) until 2 s
 *              after they last were that near (`to`), or 8 ms after their death. Every player but Omen counts: the
 *              page's hits include one of his own team (1ff100de round 7). On the page's files this finds every hit
 *              and no other (11 of 11), `from` within 30 ms and `to` within 80 ms (4.18 m was a hit, 4.31 m not).
 *   step       Shrouded Step: no actor. Its C cast (`casts`) comes 8 ms before the depart (once it came with the
 *              arrival instead); he comes up at the destination 711 ms after the depart, which his track shows as a
 *              jump of more than 1.5 m between two samples: the cast is taken as the depart's when that jump spans
 *              cast + 8 + 711, else as the arrival's when it spans the cast. `to` is the sample after the jump (he
 *              stands still there for a moment: the page's destination to the centimetre across, his middle 98 cm
 *              over it), `feet` his track at the depart, 98 cm under his middle. The destination's turn (`yaw`) is
 *              his view's yaw at the depart turned round (it faces him; within 2° of the page's). Its mark lasts
 *              1.5 s (`destEnd`). `equip` is when he took it in hand: his track's weapon turning to
 *              Ability_Wraith_E_ShortTeleport, 45 ms before that sample (the page's within 100 ms), the last such
 *              turn in the 3 s before the depart, else null. With no jump the Step was cut (no `arrive`): killed
 *              then, the Depart ends 8 ms after his death; else he lost it from his hands (a suppression), the first
 *              sample with another weapon less 45 ms; neither, `departEnd` is null. A cut Step's destination is a
 *              guess (`guessed`): its full reach (14.95 m, where 16 of the 23 that arrived went) the way he looked,
 *              on the floor the players walked there (as Dark Cover's), else at his feet's height; the page's two
 *              were 0.12 and 0.04 m from it.
 *   shadows    From the Shadows: no actor. His ultimate points drop to nothing (`kits`, key X) at the depart (the
 *              X cast is not always then: once 1005 ms after); he swaps for the shade (`swap`, and the Depart's end)
 *              1513 ms later, which his track shows as the jump to where he arrives (`to`, 98 cm under his middle
 *              there), and comes back 2.5 s after (`swapEnd`: the page's 2494 and 2504). The map's mark (the page's
 *              Intention_Wraith_X actor) stands from the depart for 3.5 s, turned as he looked at the depart; the
 *              bundle has no actor for it, so its spot is where he arrives (the page's is 0.7 m from there). An
 *              ultimate with no jump (he died, or it was broken) gives no shape. `equip` is as the Step's, with
 *              Ability_Wraith_X_GlobalTeleport, in the 4 s before.
 *
 * A Step's or ultimate's `effect` is minus one minus its cast's index, a key only, and its `effects` are none: no
 * actor of the bundle stands for it, so no effect's 2D symbol is hidden for it; the cast's own symbol riding on
 * Omen (his 'self' slots, 1.5 s, keyed by the cast and not by an effect) stays drawn beside it, as Sova's Hunter's
 * Fury's does. Their `path` is his middle every 25 ms (as the page's spans: from 700 ms before the depart to 900 ms
 * after the arrival or the mark's end; the ultimate's from 400 ms before the equip to 5.1 s after the depart), held
 * across the jump: his own movement up to the arrival (carried on from his last sample, at most 150 ms), then the
 * destination. `facing` is his track's yaw at each sample, in radians, with no jump over a turn, so a straight line
 * between two rows turns the short way as the page's playerAt does; forward is [sin, cos, 0]. `deadAt` is when he
 * died inside the shape's life, else null.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player). Points are
 * on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's
 * middle, [t, x, y, z]. Times are the bundle's. A bundle from before 0.9.0 has no heights: it gives no shapes, and
 * Omen stays the 2D symbols on the floor. Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect, ReplayTrackSample } from '../../replayBundle.ts'
import { stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

export type OmenSide = 'ally' | 'enemy'
/** A player's middle over time, [t, x, y, z] on the stage's axes. */
export type OmenPath = Array<[number, number, number, number]>

/** A player Paranoia Nearsighted, and their way meanwhile. */
export interface OmenHit {
  who: string
  from: number
  to: number
  path: OmenPath
}

interface ShapeBase {
  /** The main effect's index in `bundle.effects` (a Step or an ultimate: minus one minus its cast's index). */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: OmenSide
}
export interface DarkCoverShape extends ShapeBase {
  kind: 'darkcover'
  launch: number
  /** The orb stops, then hovers; the orb's end; the smoke's open and close. */
  stop: number
  gone: number
  open: number
  close: number
  /** Where the smoke opens (the orb's stop). */
  at: Vec3
  /** [t, z]: the smoke's height as it sinks to the floor (empty when it opened low enough). */
  fall: Array<[number, number]>
  track: TrackRow[]
}
export interface ParanoiaShape extends ShapeBase {
  kind: 'paranoia'
  launch: number
  close: number
  track: TrackRow[]
  hits: OmenHit[]
}
export interface StepShape extends ShapeBase {
  kind: 'step'
  equip: number | null
  depart: number
  /** The Depart's end: the arrival, or when it was cut (null when the bundle cannot tell). */
  departEnd: number | null
  /** His feet where he leaves. */
  feet: Vec3
  /** The destination on the floor. A cut Step's is a guess (`guessed`): the bundle never shows it. */
  to: Vec3
  guessed: boolean
  /** The destination's turn (Unreal yaw, degrees, 0 to 360). */
  yaw: number
  destEnd: number
  arrive: number | null
  path: OmenPath
  /** [t, yaw in radians]. */
  facing: Array<[number, number]>
  deadAt: number | null
}
export interface ShadowsMark {
  at: Vec3
  /** [pitch, yaw, roll], degrees. */
  rot: [number, number, number]
  open: number
  close: number
}
export interface ShadowsShape extends ShapeBase {
  kind: 'shadows'
  equip: number | null
  depart: number
  departEnd: number
  feet: Vec3
  to: Vec3
  mark: ShadowsMark | null
  swap: number
  swapEnd: number
  path: OmenPath
  facing: Array<[number, number]>
  deadAt: number | null
}
export type OmenShape = DarkCoverShape | ParanoiaShape | StepShape | ShadowsShape

/** Omen's timings (ms) and sizes (m), from the game files and the page's files of 2c2bf382 and 1ff100de. */
export const OMEN_TIMES = {
  /** Dark Cover: the stop before the open; the orb's end after it (when it has none); the smoke's life. */
  darkCoverHover: 993, darkCoverOrb: 500, darkCoverLife: 16000,
  /** The sink: still this long after the open, then this acceleration (m/s²) up to this speed (m/s), to this far over the floor (m). */
  sinkStill: 440, sinkAccel: 2.45, sinkSpeed: 2.49, sinkRest: 0.65,
  /** Where it rests over the stage's walked floor (its ground field, m): fitted on the page's 57 smokes of both matches. */
  groundRest: 0.54,
  /** Paranoia: its life; who comes within this of its middle (m) is Nearsighted, until this long after. */
  paranoiaLife: 1500, paranoiaReach: 4.25, nearsight: 2000,
  /** Shrouded Step: the cast before the depart; the arrival after it; the destination's mark. */
  stepCast: 8, stepArrive: 711, stepMark: 1500, stepBefore: 900, stepAfter: 3200,
  /** How far a cut Step's destination is guessed (m): its reach, where 16 of the 23 that arrived went. */
  stepReach: 14.95,
  /** From the Shadows: the swap after the depart; the shade's time; the mark's. */
  shadowsSwap: 1513, shadowsShade: 2500, shadowsMark: 3500, shadowsBefore: 1700, shadowsAfter: 1600,
  /** The equip: this long before the first sample with the ability in hand. An effect on a player stops this long after his death. */
  equipLead: 45, deathStop: 8,
  /** His feet under his middle (m). */
  feetBelow: 0.98,
} as const

const OMEN_AGENT = '8e253930-4c05-31dd-1b6c-968525494517'
const CLS = {
  orb: 'Projectile_Wraith_4_Smoke_C',
  zone: 'Zone_Wraith_4_Smoke_C',
  missile: 'Projectile_Wraith_Q_NearsightMissile_C',
  warning: 'GameObject_Wraith_Q_NearsightMissile_TrajectoryWarning_C',
  stepWeapon: 'Ability_Wraith_E_ShortTeleport_C',
  ultWeapon: 'Ability_Wraith_X_GlobalTeleport_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)
const DEG = Math.PI / 180
const round3 = (v: number) => Math.round(v * 1e3) / 1e3
const round4 = (v: number) => Math.round(v * 1e4) / 1e4
/** A turn in (-180, 180]. */
const turnOf = (deg: number) => ((((deg % 360) + 540) % 360) - 180)
/** A jump in his track: more than this far between two samples (cm) at most this far apart (ms), this near the moment it is looked for (ms). */
const JUMP = { cm: 150, ms: 300, near: 60 } as const
/** The floor under a smoke: the players' feet this near (cm, widened up to `most`), in bands this high, the highest with this many (and this share of the fullest). */
const FLOOR = { cell: 150, near: 150, most: 600, band: 10, least: 3, share: 0.15 } as const
const STEP_PATH_MS = 25

const sideOf = (bundle: ReplayBundle, subject: string | null): OmenSide =>
  bundle.players.find(p => p.subject === subject)?.team === 'ENEMY' ? 'enemy' : 'ally'

export type Row = ReplayTrackSample
/** A track's rows that carry a height (reducer 0.9.0), in time order. */
export const rowsOf = (bundle: ReplayBundle, subject: string): Row[] => (bundle.tracks.byPlayer[subject] ?? []).filter(r => r[6] !== undefined)

/** Where a player's middle is at `t` (cm, Unreal axes), their yaw (the short way between two rows) and whether alive; null off their track. */
export function trackAt(rows: Row[], t: number): { p: Vec3; yaw: number; alive: boolean } | null {
  if (!rows.length || t < rows[0][0] || t > rows[rows.length - 1][0]) return null
  let lo = 0, hi = rows.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid }
  const a = rows[lo], b = rows[hi]
  if (b[0] - a[0] > 1000) return null
  const f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0
  const za = a[6] as number, zb = b[6] as number
  return {
    p: [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, za + (zb - za) * f],
    yaw: a[3] + turnOf(b[3] - a[3]) * f,
    alive: a[4] === 1 && (f === 0 || b[4] === 1),
  }
}

/** A player's middle from their track: [t, x, y, z] on the stage's axes, from `from` to `to`. */
function pathOf(bundle: ReplayBundle, subject: string, from: number, to: number): OmenPath {
  const path: OmenPath = []
  for (const [t, x, y, , , , z] of bundle.tracks.byPlayer[subject] ?? []) {
    if (z === undefined || t < from || t > to) continue
    path.push([t, ...stagePoint([x, y, z])])
  }
  return path
}

/** When `subject` died in [from, to], or null. */
export const deathIn = (bundle: ReplayBundle, subject: string, from: number, to: number): number | null =>
  bundle.kills.find(k => k.victim === subject && k.t >= from && k.t <= to)?.t ?? null

/**
 * A projectile that flies without gravity (Omen's orb and Paranoia), every 10 ms up to `until`, as the page's
 * straight(): a cubic through its samples with their velocities; past the last sample at or before `until`, the
 * first one after it (where it stopped), at `until`, or `end` when given (Dark Cover's: where its smoke opens).
 */
export function straight(effect: ReplayEffect, until: number, end?: Vec3): TrackRow[] {
  const samples: Sample[] = (effect.flight ?? [])
    .filter(r => r[0] >= effect.start && r[0] <= until + 200)
    .map(([t, x, y, z, vx, vy, vz]) => [t, [x, y, z], [vx, vy, vz]] as Sample)
  if (!samples.length) return []
  const legs = samples.filter(s => s[0] <= until)
  if (!legs.length) legs.push(samples[0])
  const last = samples.find(s => s[0] >= until) ?? samples[samples.length - 1]
  if (end) legs.push([until, end, last[2]])
  else if (last !== legs[legs.length - 1]) legs.push([until, last[1], last[2]])
  const points: Sample[] = []
  for (let i = 0; i + 1 < legs.length; i++) {
    const [t0, p0, v0] = legs[i], [t1, p1, v1] = legs[i + 1]
    const dt = (t1 - t0) / 1000
    if (dt <= 0) continue
    for (let t = Math.ceil(t0 / 10) * 10; t < t1; t += 10) {
      const s = (t - t0) / 1000 / dt
      const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2
      points.push([t,
        [0, 1, 2].map(k => h00 * p0[k] + h10 * dt * v0[k] + h01 * p1[k] + h11 * dt * v1[k]) as Vec3,
        [0, 1, 2].map(k => v0[k] + (v1[k] - v0[k]) * s) as Vec3])
    }
  }
  points.push(legs[legs.length - 1])
  return track(points)
}

/** Where a straight projectile's middle is at `t` (cm): its last sample before, carried on at its speed. */
function flyingAt(effect: ReplayEffect, t: number): { p: Vec3; v: Vec3 } | null {
  const flight = effect.flight ?? []
  if (!flight.length) return null
  let row = flight[0]
  for (const r of flight) { if (r[0] > t) break; row = r }
  const dt = (t - row[0]) / 1000
  return { p: [row[1] + row[4] * dt, row[2] + row[5] * dt, row[3] + row[6] * dt], v: [row[4], row[5], row[6]] }
}

/** The players' feet over the match (cm, Unreal axes), in cells across the map: where the floor is under a smoke. */
export function floorFinder(bundle: ReplayBundle): (x: number, y: number, top: number) => number | null {
  const grid = new Map<string, number[]>()
  const below = OMEN_TIMES.feetBelow * 100
  for (const rows of Object.values(bundle.tracks.byPlayer)) {
    for (const [, x, y, , alive, , z] of rows) {
      if (alive !== 1 || z === undefined) continue
      const key = `${Math.floor(x / FLOOR.cell)},${Math.floor(y / FLOOR.cell)}`
      let cell = grid.get(key)
      if (!cell) grid.set(key, (cell = []))
      cell.push(x, y, z - below)
    }
  }
  return (x, y, top) => {
    let feet: number[] = []
    for (let near: number = FLOOR.near; near <= FLOOR.most; near *= 2) {
      feet = []
      const reach = Math.ceil(near / FLOOR.cell), cx = Math.floor(x / FLOOR.cell), cy = Math.floor(y / FLOOR.cell)
      for (let i = cx - reach; i <= cx + reach; i++) {
        for (let j = cy - reach; j <= cy + reach; j++) {
          const cell = grid.get(`${i},${j}`)
          if (!cell) continue
          for (let k = 0; k < cell.length; k += 3) {
            if (cell[k + 2] <= top + 20 && Math.hypot(cell[k] - x, cell[k + 1] - y) <= near) feet.push(cell[k + 2])
          }
        }
      }
      if (feet.length >= FLOOR.least) break
    }
    if (feet.length < FLOOR.least) return null
    const bands = new Map<number, number>()
    for (const f of feet) { const b = Math.round(f / FLOOR.band); bands.set(b, (bands.get(b) ?? 0) + 1) }
    const fullest = Math.max(...bands.values())
    let top2 = -Infinity
    for (const [b, n] of bands) if (n >= Math.max(FLOOR.least, FLOOR.share * fullest) && b > top2) top2 = b
    const near = feet.filter(f => Math.abs(f / FLOOR.band - top2) <= 1).sort((a, b) => a - b)
    return near[Math.floor(near.length / 2)]
  }
}

/** The smoke's sink (the page's own curve), from `open` at `z0` down to `rest` (m): [t, z] each time it has gone 1 cm on. */
export function sinkOf(open: number, z0: number, rest: number): Array<[number, number]> {
  if (rest >= z0 - 0.005) return []
  const { sinkStill, sinkAccel: a, sinkSpeed: v } = OMEN_TIMES
  const s1 = v / a, d1 = 0.5 * a * s1 * s1
  const dropAt = (ms: number) => { const s = Math.max(0, ms - sinkStill) / 1000; return s <= s1 ? 0.5 * a * s * s : d1 + v * (s - s1) }
  const depth = z0 - rest
  const s = depth <= d1 ? Math.sqrt((2 * depth) / a) : s1 + (depth - d1) / v
  const end = open + sinkStill + Math.round(s * 1000)
  const fall: Array<[number, number]> = [[open, round3(z0)]]
  let shown = z0
  for (let t = open + sinkStill + 10; t < end; t += 10) {
    const z = z0 - dropAt(t - open)
    if (shown - z >= 0.01) { fall.push([t, round3(z)]); shown = z }
  }
  fall.push([end, round3(rest)])
  return fall
}

/** Dark Cover: the exporter's "darkcover", from the orb, its zone and the floor under it. */
function darkCoverShape(bundle: ReplayBundle, index: number, floorAt: () => ReturnType<typeof floorFinder>, zones: Set<number>): DarkCoverShape | null {
  const orb = bundle.effects[index]
  if (orb.z === undefined || !orb.flight?.length) return null
  // Its smoke: his zone opening 500 ms before the orb's end (with two in the air, not the other's), else his first after it.
  const ends = orb.end ?? Infinity
  const offBy = (e: ReplayEffect) => (typeof orb.end === 'number' ? Math.abs(e.start - (orb.end - OMEN_TIMES.darkCoverOrb)) : e.start - orb.start)
  let zoneIndex = -1
  bundle.effects.forEach((e, i) => {
    if (!isA(e, CLS.zone) || zones.has(i) || e.owner !== orb.owner || e.z === undefined || e.start < orb.start || e.start > ends + 50) return
    if (zoneIndex < 0 || offBy(e) < offBy(bundle.effects[zoneIndex])) zoneIndex = i
  })
  if (zoneIndex < 0) return null
  zones.add(zoneIndex)
  const zone = bundle.effects[zoneIndex]
  const open = zone.start, close = zone.end ?? open + OMEN_TIMES.darkCoverLife
  const stop = Math.max(orb.start, open - OMEN_TIMES.darkCoverHover)
  const gone = orb.end ?? open + OMEN_TIMES.darkCoverOrb
  const z0 = (zone.z as number) / 100
  const floor = floorAt()(zone.x, zone.y, zone.z as number)
  const fall = floor === null ? [] : sinkOf(open, z0, Math.min(z0, floor / 100 + OMEN_TIMES.sinkRest))
  return {
    kind: 'darkcover', effect: index, effects: [index, zoneIndex], from: orb.start, until: Math.max(close, gone), side: sideOf(bundle, orb.owner),
    launch: orb.start, stop, gone, open, close, at: stagePoint([zone.x, zone.y, zone.z as number]), fall, track: straight(orb, stop, [zone.x, zone.y, zone.z as number]),
  }
}

/** Paranoia: the exporter's "paranoia", its flight, and who it Nearsighted found from the players' tracks. */
function paranoiaShape(bundle: ReplayBundle, index: number): ParanoiaShape | null {
  const missile = bundle.effects[index]
  if (missile.z === undefined || !missile.flight?.length) return null
  const close = missile.end ?? missile.start + OMEN_TIMES.paranoiaLife
  const warning = bundle.effects.findIndex(e => isA(e, CLS.warning) && e.owner === missile.owner && Math.abs(e.start - missile.start) <= 30)
  const reach = OMEN_TIMES.paranoiaReach * 100
  const hits: OmenHit[] = []
  for (const { subject } of bundle.players) {
    if (subject === missile.owner) continue
    const rows = rowsOf(bundle, subject)
    let first: number | null = null, last = 0
    for (let t = missile.start; t <= close; t += 10) {
      const m = flyingAt(missile, t), them = trackAt(rows, t)
      if (!m || !them?.alive) continue
      const d: Vec3 = [them.p[0] - m.p[0], them.p[1] - m.p[1], them.p[2] - m.p[2]]
      if (Math.hypot(d[0], d[1], d[2]) > reach) continue
      // It takes them as it comes on them (not one behind it as it is fired), and holds them until it has gone by.
      if (first === null && d[0] * m.v[0] + d[1] * m.v[1] + d[2] * m.v[2] < 0) continue
      first ??= t
      last = t
    }
    if (first === null) continue
    let to = last + OMEN_TIMES.nearsight
    const died = deathIn(bundle, subject, first, to)
    if (died !== null) to = Math.min(to, died + OMEN_TIMES.deathStop)
    hits.push({ who: subject, from: first, to, path: pathOf(bundle, subject, first - 100, to + 100) })
  }
  hits.sort((a, b) => a.from - b.from)
  return {
    kind: 'paranoia', effect: index, effects: warning >= 0 ? [index, warning] : [index], from: missile.start,
    until: Math.max(missile.start + OMEN_TIMES.paranoiaLife, close, ...hits.map(h => h.to)), side: sideOf(bundle, missile.owner),
    launch: missile.start, close, track: straight(missile, close), hits,
  }
}

/** Two samples of his track around `t` (within JUMP.near) more than JUMP.cm apart: a teleport, or null. */
function jumpAround(rows: Row[], t: number, used: Set<number>): { a: Row; b: Row } | null {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i]
    if (b[0] < t - JUMP.near) continue
    if (a[0] >= t + JUMP.near) break
    if (used.has(b[0]) || b[0] - a[0] > JUMP.ms || a[4] !== 1 || b[4] !== 1) continue
    if (Math.hypot(b[1] - a[1], b[2] - a[2]) > JUMP.cm) return { a, b }
  }
  return null
}

/** When he took an ability in hand: the last time his track's weapon turned to it in [from, to], less the lead; or null. */
function equipOf(bundle: ReplayBundle, rows: Row[], weaponCls: string, from: number, to: number): number | null {
  const weapon = bundle.weapons.findIndex(w => w.cls === weaponCls)
  if (weapon < 0) return null
  let equip: number | null = null
  for (let i = 1; i < rows.length; i++) {
    const [t, , , , , w] = rows[i]
    if (t > to + OMEN_TIMES.equipLead) break
    if (w !== weapon || rows[i - 1][5] === weapon) continue
    const at = Math.max(rows[i - 1][0] + 1, t - OMEN_TIMES.equipLead)
    if (at >= from && at <= to) equip = at
  }
  return equip
}

/**
 * His middle every 25 ms from `from` to `to` (stage axes); across a teleport from `jump.a` to `jump.b`, his own
 * movement up to `at` (carried on from his last sample, at most 150 ms) and the destination from then.
 */
export function omenPath(rows: Row[], from: number, to: number, jump: { a: Row; b: Row; at: number } | null): OmenPath {
  const path: OmenPath = []
  const before = jump ? rows[rows.indexOf(jump.a) - 1] : undefined
  for (let t = from; t <= to; t += STEP_PATH_MS) {
    let p: Vec3 | null = null
    if (jump && t > jump.a[0] && t < jump.b[0]) {
      const { a, b } = jump
      if (t >= jump.at) p = [b[1], b[2], b[6] as number]
      else {
        const f = before && a[0] > before[0] ? Math.min(t - a[0], 150) / (a[0] - before[0]) : 0
        p = before ? [a[1] + (a[1] - before[1]) * f, a[2] + (a[2] - before[2]) * f, (a[6] as number) + ((a[6] as number) - (before[6] as number)) * f] : [a[1], a[2], a[6] as number]
      }
    } else p = trackAt(rows, t)?.p ?? null
    if (p) path.push([t, ...(stagePoint(p).map(round4) as Vec3)])
  }
  return path
}

/** His yaw at each sample from `from` to `to`, in radians, with no jump over a turn. */
export function facingOf(rows: Row[], from: number, to: number): Array<[number, number]> {
  const facing: Array<[number, number]> = []
  let yaw = 0, raw = 0
  for (const r of rows) {
    if (r[0] < from || r[0] > to) continue
    yaw = facing.length ? yaw + turnOf(r[3] - raw) : r[3]
    raw = r[3]
    facing.push([r[0], round4(yaw * DEG)])
  }
  return facing
}

const feetAt = (p: Vec3): Vec3 => { const s = stagePoint(p); return [round4(s[0]), round4(s[1]), round4(s[2] - OMEN_TIMES.feetBelow)] }
const yaw360 = (deg: number) => round3(((deg % 360) + 360) % 360)

/** Shrouded Step: the exporter's "step", from his C cast and his track (the jump, his weapon, his death). */
function stepShape(bundle: ReplayBundle, castIndex: number, used: Set<number>, floorAt: () => ReturnType<typeof floorFinder>): StepShape | null {
  const cast = bundle.casts[castIndex]
  const rows = rowsOf(bundle, cast.player)
  if (!rows.length) return null
  const T = OMEN_TIMES
  // The cast is the depart's (8 ms before it) when the arrival 711 ms on is a jump; else the arrival's when it is.
  let depart = cast.t + T.stepCast, jump = jumpAround(rows, depart + T.stepArrive, used)
  if (!jump) {
    const atCast = jumpAround(rows, cast.t, used)
    if (atCast) { jump = atCast; depart = cast.t - T.stepArrive }
  }
  const now = trackAt(rows, depart)
  if (!now) return null
  let arrive: number | null = null, departEnd: number | null = null, to: Vec3
  if (jump) {
    used.add(jump.b[0])
    arrive = depart + T.stepArrive
    departEnd = arrive
    to = feetAt([jump.b[1], jump.b[2], jump.b[6] as number])
  } else {
    // Cut: killed (the Depart ends 8 ms after his death), else the Step left his hands (suppressed).
    const died = deathIn(bundle, cast.player, depart, depart + T.stepArrive)
    if (died !== null) departEnd = died + T.deathStop
    else {
      const weapon = bundle.weapons.findIndex(w => w.cls === CLS.stepWeapon)
      for (let i = 1; weapon >= 0 && i < rows.length; i++) {
        const [t, , , , alive, w] = rows[i]
        if (t <= depart) continue
        if (t > depart + T.stepArrive) break
        if (alive === 1 && w !== weapon && w !== null) { departEnd = Math.max(rows[i - 1][0] + 1, depart, t - T.equipLead); break }
      }
    }
    // Where it would have gone: its full reach the way he looked, on the floor the players walked there (else at his feet's height).
    const yaw = now.yaw * DEG, reach = T.stepReach * 100, feet = now.p[2] - T.feetBelow * 100
    const x = now.p[0] + Math.cos(yaw) * reach, y = now.p[1] + Math.sin(yaw) * reach
    const floor = floorAt()(x, y, feet + 150)
    to = feetAt([x, y, (floor !== null && Math.abs(floor - feet) <= 300 ? floor : feet) + T.feetBelow * 100])
  }
  const equip = equipOf(bundle, rows, CLS.stepWeapon, depart - 3000, depart)
  const from = Math.max(depart - T.stepBefore, equip ?? depart - 530), until = depart + T.stepAfter
  const pathEnd = (arrive ?? depart + T.stepMark) + 900
  return {
    kind: 'step', effect: -1 - castIndex, effects: [], from, until, side: sideOf(bundle, cast.player),
    equip, depart, departEnd, feet: feetAt(now.p), to, guessed: arrive === null, yaw: yaw360(now.yaw + 180), destEnd: depart + T.stepMark, arrive,
    path: omenPath(rows, depart - 700, pathEnd, jump && arrive !== null ? { ...jump, at: arrive } : null),
    facing: facingOf(rows, Math.min(equip ?? depart, depart - 700) - 200, pathEnd + 200),
    deadAt: deathIn(bundle, cast.player, from, until),
  }
}

/** From the Shadows: the exporter's "shadows", from his X cast, his ultimate points and his track. */
function shadowsShape(bundle: ReplayBundle, castIndex: number, used: Set<number>): ShadowsShape | null {
  const cast = bundle.casts[castIndex]
  const rows = rowsOf(bundle, cast.player)
  if (!rows.length) return null
  const T = OMEN_TIMES
  // The depart: his ultimate points dropping to nothing about then.
  let depart: number | null = null
  const points = bundle.kits?.[cast.player]?.X ?? []
  for (let i = 1; i < points.length; i++) {
    const [t, n] = points[i]
    if (n === 0 && points[i - 1][1] > 0 && t >= cast.t - 2000 && t <= cast.t + 500 && (depart === null || Math.abs(t - cast.t) < Math.abs(depart - cast.t))) depart = t
  }
  let jump = depart !== null ? jumpAround(rows, depart + T.shadowsSwap, used) : null
  if (!jump) {
    // No points to go by: the first jump after the cast, the cast its depart when it fits.
    for (let i = 1; i < rows.length && !jump; i++) {
      const b = rows[i]
      if (b[0] < cast.t || b[0] > cast.t + T.shadowsSwap + 300) continue
      jump = jumpAround(rows, b[0], used)
    }
    if (!jump) return null
    const fits = cast.t + T.shadowsSwap > jump.a[0] && cast.t + T.shadowsSwap <= jump.b[0] + 10
    depart = fits ? cast.t : Math.round((jump.a[0] + jump.b[0]) / 2) - T.shadowsSwap
  }
  if (depart === null) return null
  used.add(jump.b[0])
  const now = trackAt(rows, depart)
  if (!now) return null
  const swap = depart + T.shadowsSwap, swapEnd = swap + T.shadowsShade
  const equip = equipOf(bundle, rows, CLS.ultWeapon, depart - 4000, depart)
  const from = equip ?? depart - T.shadowsBefore, until = swapEnd + T.shadowsAfter
  const arrival: Vec3 = [jump.b[1], jump.b[2], jump.b[6] as number]
  const pathEnd = depart + T.shadowsMark + 1600
  return {
    kind: 'shadows', effect: -1 - castIndex, effects: [], from, until, side: sideOf(bundle, cast.player),
    equip, depart, departEnd: swap, feet: feetAt(now.p), to: feetAt(arrival),
    mark: { at: stagePoint(arrival).map(round4) as Vec3, rot: [0, yaw360(now.yaw), 0], open: depart, close: depart + T.shadowsMark },
    swap, swapEnd,
    path: omenPath(rows, (equip ?? depart) - 400, pathEnd, { ...jump, at: swap }),
    facing: facingOf(rows, (equip ?? depart) - 500, pathEnd + 200),
    deadAt: deathIn(bundle, cast.player, from, until),
  }
}

/** Every Dark Cover, Paranoia, Shrouded Step and From the Shadows of the match the 3D layer can draw, in time order. */
export function omenShapes(bundle: ReplayBundle): OmenShape[] {
  const shapes: OmenShape[] = []
  let floors: ReturnType<typeof floorFinder> | null = null
  const floorAt = () => (floors ??= floorFinder(bundle))
  const zones = new Set<number>()
  bundle.effects.forEach((e, index) => {
    const shape = isA(e, CLS.orb) ? darkCoverShape(bundle, index, floorAt, zones) : isA(e, CLS.missile) ? paranoiaShape(bundle, index) : null
    if (shape) shapes.push(shape)
  })
  // Omen: his agent, or whoever owns one of his actors.
  const omens = new Set(bundle.players.filter(p => p.agentId === OMEN_AGENT).map(p => p.subject))
  for (const e of bundle.effects) if (e.owner && /Wraith/.test(e.cls)) omens.add(e.owner)
  const used = new Map<string, Set<number>>()
  const order = bundle.casts.map((_, i) => i).filter(i => omens.has(bundle.casts[i].player)).sort((a, b) => bundle.casts[a].t - bundle.casts[b].t)
  for (const i of order) {
    const cast = bundle.casts[i]
    let jumps = used.get(cast.player)
    if (!jumps) used.set(cast.player, (jumps = new Set()))
    const shape = cast.slot === 'C' ? stepShape(bundle, i, jumps, floorAt) : cast.slot === 'X' ? shadowsShape(bundle, i, jumps) : null
    if (shape) shapes.push(shape)
  }
  return shapes.sort((a, b) => a.from - b.from)
}
