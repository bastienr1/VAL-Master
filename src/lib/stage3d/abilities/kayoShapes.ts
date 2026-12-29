/**
 * KAY/O's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "fragment", "flashdrive",
 * "zeropoint" and "nullcmd"), made here from the bundle's own records (reducer 0.9.0: heights, `flight`, `pop`, the
 * players' tracks with height, `vitals` and `blinds`). What the page reads and the bundle does not keep follows from
 * the game's own timings and the players, checked against the page's files of 2c2bf382 (10 FRAG/ments, 14
 * FLASH/drives, 27 ZERO/points, 3 NULL/cmds; checks/kayo_shapes_vs_page.ts there):
 *
 *   fragment    FRAG/ment (Projectile_Grenadier_Q_SemtexBasic). It bounces off walls and sticks to the first floor (its
 *               `pop`). From there it charges once a second and each charge goes off half-way: the bundle has neither, so
 *               they are the game's own times after it landed (FRAG_CHARGES, FRAG_PULSES), those before it closed.
 *   flashdrive  FLASH/drive (Projectile_C_Grenadier_Flash). It goes off at its `pop`, 1.6 s after an overhand throw (1.0 s
 *               underhand), or 0.8 s after the first thing it hits when that is sooner: that hit is its `fuse`. `blinded`
 *               are the `blinds` that start with the flash (the bundle leaves out the glances under 0.2 s).
 *   zeropoint   ZERO/point (Projectile_Grenadier_E_SuppressionBlade, then the knife, Gameobject_Grenadier_E_
 *               SuppressionPulse). The pulse goes 1.0 s after it sticks and the knife's actor stays 15 s; gone before the
 *               pulse, someone shot it (`shot`) or the round was over. The pulse runs 15 m in 0.36 s, through walls.
 *   nullcmd     NULL/cmd (Gameobject_Grenadier_X_UltPulseManager): each Gameobject_Grenadier_X_UltPulse is a pulse from where
 *               he stood, 42.5 m in 0.7 s. Killed while it runs he goes down (Gameobject_Grenadier_X_RechargeUsable stands
 *               there): raised when his health is full as that ends, after a teammate's 1.5 s hold.
 *
 * `suppressed`: the bundle has no record of it, so it is every enemy alive that a pulse reaches as it passes them: for 8 s
 * from the knife, for 4 s from each of the ultimate's pulses (one hold while the next comes in time), or until they die.
 * A player held by two at once wears one icon: the one that ends last (`hideAt`: when another takes over).
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player). Points are on
 * the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle,
 * [t, x, y, z]. Times are the bundle's. A bundle from before 0.9.0 has no heights: it gives no shapes, and KAY/O stays
 * the 2D symbols on the floor. Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { deathIn, rowsOf, trackAt, type Row } from './omenShapes.ts'
import { fillFlight, samplesOf, stagePoint, track, unit, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

export type KayoSide = 'ally' | 'enemy'
/** A player's middle over time, [t, x, y, z] on the stage's axes. */
export type KayoPath = Array<[number, number, number, number]>

/** A player blinded by his flash or suppressed by his pulses, and their way meanwhile. */
export interface KayoHold {
  who: string
  from: number
  to: number
  path: KayoPath
}
export interface KayoSuppressed extends KayoHold {
  /** Each pulse that caught them: the time left runs again from the last. */
  hits: number[]
  /** From when another suppression's icon stands on them instead, or null. */
  hideAt: number | null
}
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
export interface FragmentShape extends ShapeBase {
  kind: 'fragment'
  launch: number
  landed: number
  close: number
  at: Vec3
  charges: number[]
  pulses: number[]
  track: TrackRow[]
}
export interface FlashdriveShape extends ShapeBase {
  kind: 'flashdrive'
  launch: number
  flash: number
  at: Vec3
  /** The hit that cut its fuse short: when, where, and the way out of what it hit. */
  fuse: { t: number; at: Vec3; out: Vec3 } | null
  blinded: KayoHold[]
  track: TrackRow[]
}
export interface ZeropointShape extends ShapeBase {
  kind: 'zeropoint'
  launch: number
  stuck: number
  at: Vec3
  /** The knife's turn (pitch, yaw, roll, degrees): its x points out of the surface. */
  rot: Vec3
  /** When its pulse goes, or null when it never did. */
  pulse: number | null
  shot: number | null
  close: number
  suppressed: KayoSuppressed[]
  track: TrackRow[]
}
export interface NullcmdShape extends ShapeBase {
  kind: 'nullcmd'
  who: string | null
  cast: number
  close: number
  /** When his body stops glowing. */
  ended: number
  pulses: Array<{ t: number; at: Vec3 }>
  suppressed: KayoSuppressed[]
  /** Killed while it ran: when and where he went down, when that ended, when he was raised (null: he was not), and the hold that raised him ([t, seconds]). */
  down: { t: number; at: Vec3; end: number; raised: number | null; hold: Array<[number, number]> } | null
  path: KayoPath
}
export type KayoShape = FragmentShape | FlashdriveShape | ZeropointShape | NullcmdShape

/** KAY/O's timings (ms) and sizes (m), from the game files and the page's files of 2c2bf382. */
export const KAYO_TIMES = {
  /** FLASH/drive: its fuse overhand and underhand; after a hit; the mark's tail once a blind ends; the longest blind. */
  fuse: 1600, fuseUnder: 1000, fuseHit: 804, blindTail: 1000, blindMost: 2300,
  /** ZERO/point: the pulse after it sticks; its run (m, ms); how long it holds; how long the knife's actor stays. */
  pulse: 1000, wave: 15, waveMs: 360, held: 8001, knife: 15000,
  /** NULL/cmd: a pulse's run (m, ms); how long each holds; how long his body glows; the hold that raises him. */
  cmdReach: 42.5, cmdMs: 700, cmdHeld: 4002, lit: 13213, hold: 1495,
  /** A player's body is reached this much before their middle (m), and an effect on them stops this long after their death. */
  body: 0.35, deathStop: 8,
} as const
/** FRAG/ment's charges and pulses after it landed (ms). */
const FRAG_CHARGES = [0, 1000, 2002, 3003], FRAG_PULSES = [492, 1501, 2503, 3503]

const KAYO = {
  frag: 'Projectile_Grenadier_Q_SemtexBasic_C',
  blade: 'Projectile_Grenadier_E_SuppressionBlade_C',
  knife: 'Gameobject_Grenadier_E_SuppressionPulse_C',
  boss: 'Gameobject_Grenadier_X_UltPulseManager_C',
  wave: 'Gameobject_Grenadier_X_UltPulse_C',
  usable: 'Gameobject_Grenadier_X_RechargeUsable_C',
} as const
/** His flash: the overhand throw's class, and the underhand's. */
const FLASH = /(^|\.)Projectile_C_Grenadier_Flash(_\w+)?_C$/
export const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)
export const spotOf = (e: ReplayEffect): Vec3 => [e.x, e.y, e.z as number]

export const sideOf = (bundle: ReplayBundle, subject: string | null): KayoSide =>
  bundle.players.find(p => p.subject === subject)?.team === 'ENEMY' ? 'enemy' : 'ally'
/** When the round that holds `t` gives way to the next (its actors go then). */
export const roundEnd = (bundle: ReplayBundle, t: number) => bundle.rounds.find(r => r.buyStartMs > t)?.buyStartMs ?? Infinity

/** A player's middle while alive, [t, x, y, z] on the stage's axes, from `from` to `to`. */
export function wayOf(rows: Row[], from: number, to: number): KayoPath {
  const path: KayoPath = []
  for (const [t, x, y, , alive, , z] of rows) if (alive === 1 && t >= from && t <= to) path.push([t, ...stagePoint([x, y, z as number])])
  return path
}

/** A thrown thing's flight to where it ended, every 10 ms (cm). */
export function flightOf(e: ReplayEffect, stop: number, end: Vec3): Sample[] {
  const samples = samplesOf(e, e.start, stop).filter(s => s[0] < stop)
  if (!samples.length || samples[0][0] > e.start) samples.unshift([e.start, spotOf(e), samples[0]?.[2] ?? [0, 0, 0]])
  return fillFlight(samples, stop, end, null)
}

/** FRAG/ment: the exporter's "fragment". */
function fragmentShape(bundle: ReplayBundle, index: number): FragmentShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined || e.end === null) return null
  const landed = e.pop?.[0] ?? e.end - 3503
  const spot: Vec3 | undefined = e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : samplesOf(e, e.start, e.end).pop()?.[1]
  if (!spot || landed <= e.start) return null
  const close = e.end
  const pulses = FRAG_PULSES.map(ms => landed + ms).filter(t => t <= close + 60)
  return {
    kind: 'fragment', effect: index, effects: [index], from: e.start, until: Math.max(close, ...pulses.map(t => t + 1500)),
    side: sideOf(bundle, e.owner), launch: e.start, landed, close, at: stagePoint(spot),
    charges: FRAG_CHARGES.map(ms => landed + ms).filter(t => t < close), pulses, track: track(flightOf(e, landed, spot)),
  }
}

/**
 * The first thing his flash hit at about `wanted` (ms, within 60): when, where (cm) and the way out of its surface (stage axes). A
 * bounce turns the flight about the surface and slows it to 0.4, so the surface faces along the turn. Looked for here, not in
 * fillFlight's bounces: a flat throw off a wall looks like rolling to it.
 */
function hitAt(samples: Sample[], wanted: number): { t: number; at: Vec3; out: Vec3 } | null {
  const G = -750, step = (p: Vec3, v: Vec3, s: number): Vec3 => [p[0] + v[0] * s, p[1] + v[1] * s, p[2] + v[2] * s + (G * s * s) / 2]
  for (let i = 0; i + 1 < samples.length; i++) {
    const [t0, p0, v0] = samples[i], [t1, p1, v1] = samples[i + 1], dt = (t1 - t0) / 1000
    if (dt <= 0 || wanted < t0 - 60 || wanted > t1 + 60 || Math.hypot(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2] - G * dt) < 200) continue
    let best = Infinity, s = 0
    for (let k = 0; k <= 200; k++) {
      const a = step(p0, v0, (dt * k) / 200), b = step(p1, v1, (dt * k) / 200 - dt), d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      if (d < best) { best = d; s = (dt * k) / 200 }
    }
    const t = t0 + s * 1000
    if (Math.abs(t - wanted) > 60) continue
    const into = unit([v0[0], v0[1], v0[2] + G * s]), away = unit([v1[0], v1[1], v1[2] + G * (s - dt)])
    return { t: Math.round(t), at: step(p0, v0, s), out: unit([away[1] - into[1], away[0] - into[0], away[2] - into[2]]) }
  }
  return null
}

/** FLASH/drive: the exporter's "flashdrive". */
function flashdriveShape(bundle: ReplayBundle, index: number): FlashdriveShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined) return null
  const T = KAYO_TIMES, launch = e.start, whole = /Underhand/.test(e.cls) ? T.fuseUnder : T.fuse
  const flash = e.pop?.[0] ?? launch + whole
  if (e.end !== null && e.end < flash) return null
  const spot: Vec3 | undefined = e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : samplesOf(e, launch, flash).pop()?.[1]
  if (!spot) return null
  const hit = flash - launch < whole - 20 ? hitAt(samplesOf(e, launch, flash), flash - T.fuseHit) : null
  const blinded: KayoHold[] = []
  for (const [who, spells] of Object.entries(bundle.blinds ?? {})) {
    for (const [from, to] of spells) {
      if (Math.abs(from - flash) > 60 || to - from > T.blindMost) continue
      const died = deathIn(bundle, who, from, to), end = died === null ? to : Math.min(to, died + T.deathStop)
      blinded.push({ who, from, to: end, path: wayOf(rowsOf(bundle, who), from - 100, end + T.blindTail + 100) })
    }
  }
  blinded.sort((p, q) => p.from - q.from || (p.who < q.who ? -1 : 1))
  return {
    kind: 'flashdrive', effect: index, effects: [index], from: launch, until: Math.max(flash + 650, ...blinded.map(h => h.to + T.blindTail)),
    side: sideOf(bundle, e.owner), launch, flash, at: stagePoint(spot),
    fuse: hit && { ...hit, at: stagePoint(hit.at) }, blinded, track: track(flightOf(e, flash, spot)),
  }
}

/** Every enemy of `owner` alive that a wave from `at` reaches as it passes them, [who, when]. `across`: measured across only. */
function caughtBy(bundle: ReplayBundle, owner: string | null, at: Vec3, t: number, reach: number, ms: number, across: boolean): Array<[string, number]> {
  const team = bundle.players.find(p => p.subject === owner)?.team, out: Array<[string, number]> = []
  if (!team) return out
  for (const p of bundle.players) {
    if (p.team === team) continue
    const rows = rowsOf(bundle, p.subject)
    for (let s = 0; s <= ms; s += 10) {
      const now = trackAt(rows, t + s)
      if (!now?.alive) break
      const q = stagePoint(now.p), d = Math.hypot(q[0] - at[0], q[1] - at[1], across ? 0 : q[2] - at[2]) - KAYO_TIMES.body
      if (d <= (reach * s) / ms) { out.push([p.subject, t + s]); break }
    }
  }
  return out
}

/** Their holds, `lasts` ms from each hit, one while the next comes in time, cut by their death. */
function holdsOf(bundle: ReplayBundle, hits: Array<[string, number]>, lasts: number, over: number): KayoSuppressed[] {
  const holds: KayoSuppressed[] = []
  for (const [who, t] of [...hits].sort((a, b) => a[1] - b[1])) {
    const on = holds.find(h => h.who === who && t <= h.to)
    if (on) { on.hits.push(t); on.to = t + lasts }
    else holds.push({ who, from: t, to: t + lasts, hits: [t], hideAt: null, path: [] })
  }
  for (const h of holds) {
    const died = deathIn(bundle, h.who, h.from, h.to)
    h.to = Math.min(h.to, over, died === null ? Infinity : died + KAYO_TIMES.deathStop)
    h.path = wayOf(rowsOf(bundle, h.who), h.from - 100, h.to + 350)
  }
  return holds
}

/** ZERO/point: the exporter's "zeropoint", from the blade and the knife it became. */
function zeropointShape(bundle: ReplayBundle, index: number): ZeropointShape | null {
  const blade = bundle.effects[index]
  if (blade.z === undefined || blade.end === null) return null
  const T = KAYO_TIMES
  const k = bundle.effects.findIndex(e => isA(e, KAYO.knife) && e.owner === blade.owner && e.z !== undefined && Math.abs(e.start - (blade.end as number)) <= 60)
  if (k < 0) return null
  const knife = bundle.effects[k], stuck = knife.start, over = roundEnd(bundle, stuck), close = knife.end ?? Math.min(stuck + T.knife, over)
  const pulse = close >= stuck + T.pulse ? stuck + T.pulse : null
  const at = stagePoint(spotOf(knife))
  const suppressed = pulse === null ? [] : holdsOf(bundle, caughtBy(bundle, blade.owner, at, pulse, T.wave, T.waveMs, false), T.held, over)
  return {
    kind: 'zeropoint', effect: index, effects: [index, k], from: blade.start,
    until: Math.max(pulse === null ? close + 1400 : pulse + 1300, ...suppressed.map(h => h.to + 250)), side: sideOf(bundle, blade.owner),
    launch: blade.start, stuck, at, rot: [knife.rot?.[0] ?? 0, knife.rot?.[1] ?? 0, knife.rot?.[2] ?? 0], pulse,
    shot: pulse === null && close < over - 60 ? close : null, close, suppressed, track: track(flightOf(blade, stuck, spotOf(knife))),
  }
}

/** NULL/cmd: the exporter's "nullcmd", from its manager, its pulses, where he went down, and his health. */
function nullcmdShape(bundle: ReplayBundle, index: number): NullcmdShape | null {
  const boss = bundle.effects[index]
  if (boss.z === undefined) return null
  const T = KAYO_TIMES, cast = boss.start, who = boss.owner, over = roundEnd(bundle, cast), close = boss.end ?? Math.min(cast + 12745, over)
  const effects = [index], pulses: NullcmdShape['pulses'] = [], hits: Array<[string, number]> = []
  let usable: ReplayEffect | null = null
  bundle.effects.forEach((e, i) => {
    if (e.owner !== who || e.z === undefined || e.start < cast || e.start > close + 60) return
    if (isA(e, KAYO.wave)) {
      const at = stagePoint(spotOf(e))
      effects.push(i); pulses.push({ t: e.start, at }); hits.push(...caughtBy(bundle, who, at, e.start, T.cmdReach, T.cmdMs, true))
    } else if (isA(e, KAYO.usable) && !usable) { usable = e; effects.push(i) }
  })
  pulses.sort((a, b) => a.t - b.t)
  let down: NullcmdShape['down'] = null
  if (usable) {
    const u = usable as ReplayEffect, end = u.end ?? Math.min(u.start + 15000, over)
    // His health is full again as the usable goes: he was raised.
    const raised = who !== null && (bundle.vitals?.[who] ?? []).some(([t, hp]) => Math.abs(t - end) <= 60 && hp >= 100)
    const hold: Array<[number, number]> = []
    if (raised) for (let t = end - T.hold; t <= end; t += 65) hold.push([t, Math.round(t - (end - T.hold)) / 1000])
    down = { t: u.start, at: stagePoint(spotOf(u)), end, raised: raised ? end : null, hold }
  }
  const suppressed = holdsOf(bundle, hits, T.cmdHeld, over)
  const ended = Math.min(cast + T.lit, down?.t ?? Infinity, close - cast < 12600 ? close : Infinity)
  const last = Math.max(ended, close, down ? down.end + 1300 : 0)
  return {
    kind: 'nullcmd', effect: index, effects, from: cast, until: Math.max(last, ...pulses.map(p => p.t + T.cmdMs), ...suppressed.map(h => h.to + 250)),
    side: sideOf(bundle, who), who, cast, close, ended, pulses, suppressed, down, path: who ? wayOf(rowsOf(bundle, who), cast - 300, last + 300) : [],
  }
}

/** One icon a player: of two suppressions on them at once, the one that ends last. */
function oneIconEach(shapes: KayoShape[]): void {
  const holds = shapes.flatMap(s => (s.kind === 'zeropoint' || s.kind === 'nullcmd' ? s.suppressed : []))
  for (const a of holds) {
    for (const b of holds) {
      if (a === b || a.who !== b.who || b.to < a.to || (b.to === a.to && b.from >= a.from) || b.from >= a.to || b.to <= a.from) continue
      a.hideAt = Math.min(a.hideAt ?? Infinity, Math.max(a.from, b.from))
    }
  }
}

/** Every KAY/O ability of the match the 3D layer can draw, in time order. */
export function kayoShapes(bundle: ReplayBundle): KayoShape[] {
  const shapes: KayoShape[] = []
  bundle.effects.forEach((e, index) => {
    const shape = isA(e, KAYO.frag) ? fragmentShape(bundle, index)
      : FLASH.test(e.cls) ? flashdriveShape(bundle, index)
        : isA(e, KAYO.blade) ? zeropointShape(bundle, index)
          : isA(e, KAYO.boss) ? nullcmdShape(bundle, index) : null
    if (shape) shapes.push(shape)
  })
  shapes.sort((a, b) => a.from - b.from)
  oneIconEach(shapes)
  return shapes
}
