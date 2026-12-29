/**
 * Miks's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.43): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "mpulse", "harmonize", "waveform" and "bassquake"), made here from the bundle's own
 * records. Checked against the page's files of 00931947 (checks/miks_shapes_vs_page.ts there):
 *
 *   mpulse     M-pulse (Projectile_Thumper_Heal or _Concuss, then GameObject_Thumper_Heal or _Concuss where it lands): it floats up and beats one,
 *              three and five seconds later. The bundle does not say who it heals or dazes: `healed` is every teammate below full health within
 *              5.5 m, as long as they are there; `dazed` every enemy within 5.25 m at a beat (a wall in between stops it, which is the 3D
 *              layer's to say).
 *   harmonize  Harmonize, from the cast itself: the bundle has no effect of it and not who it was for. `options`: each teammate near his aim,
 *              the closest to it first, with how long the stim then lasts (eight seconds, again from every kill by either of the two); the 3D
 *              layer takes the first one no wall hides (`pickOption`). With nobody near his aim it is his own.
 *   waveform   Waveform (GameObject_Iris_E_Smoke), 65 cm over the floor; `cut` when a new round took it.
 *   bassquake  Bassquake (GameObject_Iris_X_SonicWave): his place and turn from his own track, the blast 1.605 s after it opens; `deaf` is everyone
 *              in the wedge then but himself (his own team too), and but a Reyna in Dismiss.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); someone's `path` is their middle, [t, x, y, z] or [t, x, y, z, yaw]. Times are the bundle's. A
 * bundle from before 0.9.0 has no heights: it gives no shapes, and Miks stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt, type Row } from './omenShapes.ts'
import { stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'
import { holdOf, type TejoPath } from './tejoShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`; -1 - the cast's index in `bundle.casts` for Harmonize, which has none. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  launch: number
  end: number
}
export interface MpulseShape extends ShapeBase {
  kind: 'mpulse'
  heal: boolean
  landed: number
  track: TrackRow[]
  at: Vec3
  yaw: number
  beats: number[]
  healed: KayoHold[]
  /** Everyone in reach of a beat; the 3D layer leaves out who has a wall in between. */
  dazed: KayoHold[]
  how: 'done' | 'shot' | 'round'
}
export interface HarmonizeOption {
  stimmed: KayoHold[]
  again: number[]
  end: number
}
export interface HarmonizeShape extends ShapeBase, HarmonizeOption {
  kind: 'harmonize'
  own: boolean
  caster: [number, number, number, number]
  /** Who it may be for, the closest to his aim first; the shape itself is the first of them. */
  options: HarmonizeOption[]
}
export interface WaveformShape extends ShapeBase {
  kind: 'waveform'
  at: Vec3
  cut: boolean
}
export interface BassquakeShape extends ShapeBase {
  kind: 'bassquake'
  blast: number | null
  path: TejoPath
  deaf: KayoHold[]
}
export type MiksShape = MpulseShape | HarmonizeShape | WaveformShape | BassquakeShape

/** Miks's timings (ms) and sizes (m; the angles in degrees), from the game files and the raw replay of 00931947. */
export const MIKS_TIMES = {
  beats: [1002, 3003, 5004], runs: 5004, whole: 4950, reach: 5.5, tall: 4, gap: 450, daze: 2000, dazeReach: 5.25, landing: 80, flight: 6000, pulseTail: 2600,
  clap: -8, stim: 103, lasts: 8005, kill: 8, cone: 15, stimTail: 500,
  smoke: 18250, full: 18150, smokeTail: 300,
  hands: 1050, blast: 1605, deaf: 8003, half: 30, long: 40, dismiss: 2100, blastTail: 4600,
} as const

const CLS = { heal: 'Projectile_Thumper_Heal_C', daze: 'Projectile_Thumper_Concuss_C', healer: 'GameObject_Thumper_Heal_C', dazer: 'GameObject_Thumper_Concuss_C', smoke: 'GameObject_Iris_E_Smoke_C', wave: 'GameObject_Iris_X_SonicWave_C' } as const
const REYNA = 'a3bfb853-43b2-7238-a4f1-ad90e9e46bcc'
const RAD = Math.PI / 180
const round = Math.round
const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])
/** An angle between -180 and 180. */
const turn = (a: number) => (((a + 180) % 360) + 360) % 360 - 180
const teamOf = (bundle: ReplayBundle, who: string | null | undefined) => bundle.players.find(p => p.subject === who)?.team
const matesOf = (bundle: ReplayBundle, who: string) => bundle.players.filter(p => p.team === teamOf(bundle, who))

/** The stretches in which someone stands in reach of the speaker and is not at full health. */
function healedBy(bundle: ReplayBundle, who: string, at: Vec3, from: number, to: number): KayoHold[] {
  const T = MIKS_TIMES, rows = rowsOf(bundle, who), vitals = bundle.vitals?.[who] ?? [], held: KayoHold[] = [], stays: Array<[number, number]> = []
  for (const [t, x, y, , alive, , z] of rows) {
    if (t < from - 100 || t > to + 100 || alive !== 1) continue
    const p = stagePoint([x, y, z as number])
    if (flat(p, at) > T.reach || Math.abs(p[2] - at[2] - 1) > T.tall) continue
    const last = stays[stays.length - 1]
    if (last && t - last[1] <= T.gap) last[1] = t; else stays.push([t, t])
  }
  for (const [a, b] of stays) {
    const start = Math.max(a - from < 100 ? from : a, from), stop = Math.min(to - b < 110 ? to : b, to)
    // (whole, they are not healed: it starts with the first wound)
    let hp = 100
    for (const [t, v] of vitals) { if (t > start) break; if (v !== null) hp = v }
    const hurt = hp < 100 ? start : vitals.find(([t, v]) => t > start && t < stop && v !== null && v < 100)?.[0]
    if (hurt === undefined || stop - hurt < 100) continue
    const end = round(deathIn(bundle, who, hurt, stop) ?? stop)
    held.push({ who, from: hurt, to: end, path: wayOf(rows, hurt - 100, end + 600) })
  }
  return held
}

function mpulseShape(bundle: ReplayBundle, index: number, stop: number): MpulseShape | null {
  const e = bundle.effects[index], T = MIKS_TIMES, heal = isA(e, CLS.healer), landed = e.start, close = Math.min(e.end ?? landed + T.runs, stop)
  const shot = e.lastHit != null && close - e.lastHit < 300 && close - landed < T.whole, end = shot ? (e.lastHit as number) : close, at = stagePoint(spotOf(e))
  let b = -1
  bundle.effects.forEach((x, i) => { if (isA(x, heal ? CLS.heal : CLS.daze) && x.owner === e.owner && x.z !== undefined && x.start <= landed && landed - x.start < T.flight && Math.abs((x.end ?? landed) - landed) <= T.landing && (b < 0 || x.start > bundle.effects[b].start)) b = i })
  const ball: ReplayEffect | null = b < 0 ? null : bundle.effects[b], launch = ball ? ball.start : landed, beats = T.beats.map(ms => landed + ms).filter(t => t <= end + 20)
  const healed = heal && e.owner ? matesOf(bundle, e.owner).flatMap(p => healedBy(bundle, p.subject, at, landed, end)) : []
  const dazed = heal ? [] : beats.flatMap(t => bundle.players.filter(p => p.team !== teamOf(bundle, e.owner)).flatMap(p => {
    const q = trackAt(rowsOf(bundle, p.subject), t), v = q?.alive ? stagePoint(q.p) : null
    return v && Math.hypot(v[0] - at[0], v[1] - at[1], v[2] - at[2] - 1.13) <= T.dazeReach ? [holdOf(bundle, p.subject, t, T.daze, stop)] : []
  }))
  return {
    kind: 'mpulse', effect: index, effects: b < 0 ? [index] : [index, b], from: launch, until: Math.max(end + T.pulseTail, ...dazed.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch, end, heal, landed,
    track: ball && landed - launch > 20 ? track(flightOf(ball, landed, spotOf(e))) : [], at, yaw: e.rot?.[1] ?? 0, beats, healed, dazed, how: shot ? 'shot' : close - landed >= T.whole ? 'done' : 'round',
  }
}

/** How long a stim on these players lasts: eight seconds, again from every kill by one of them while it is on them. */
function stimOn(bundle: ReplayBundle, who: string[], launch: number, stop: number): HarmonizeOption {
  const T = MIKS_TIMES, start = launch + T.stim, again: number[] = [], dead = who.map(p => deathIn(bundle, p, launch, stop) ?? Infinity)
  let end = start + T.lasts
  for (const k of [...bundle.kills].sort((a, b) => a.t - b.t)) {
    const i = who.indexOf(k.killer ?? '')
    if (i < 0 || k.t <= start || k.t >= Math.min(end, stop, dead[i]) || !k.victim || teamOf(bundle, k.victim) === teamOf(bundle, k.killer)) continue
    again.push(k.t + T.kill)
    end = k.t + T.kill + T.lasts
  }
  const stimmed = who.map((p, i) => { const to = round(Math.min(end, stop, dead[i])); return { who: p, from: start, to, path: wayOf(rowsOf(bundle, p), start - 100, to + 400) } })
  return { stimmed, again, end: Math.max(...stimmed.map(h => h.to)) }
}

function harmonizeShape(bundle: ReplayBundle, castIndex: number, stop: number): HarmonizeShape | null {
  const c = bundle.casts[castIndex], T = MIKS_TIMES, launch = c.t + T.clap, me = trackAt(rowsOf(bundle, c.player), launch), pitch = pitchAt(rowsOf(bundle, c.player), launch)
  if (!me) return null
  const near = matesOf(bundle, c.player).flatMap(p => {
    const q = p.subject === c.player ? null : trackAt(rowsOf(bundle, p.subject), launch)
    if (!q?.alive) return []
    const d = [0, 1, 2].map(k => q.p[k] - me.p[k]), far = Math.hypot(...d) || 1, off = Math.hypot(turn(Math.atan2(d[1], d[0]) / RAD - me.yaw) * Math.cos(pitch * RAD), Math.asin(d[2] / far) / RAD - pitch)
    return off <= T.cone ? [{ who: p.subject, off }] : []
  }).sort((a, b) => a.off - b.off)
  const options = [...near.map(n => [n.who, c.player]), [c.player]].map(who => stimOn(bundle, who, launch, stop)), end = Math.max(...options.map(o => o.end))
  return { kind: 'harmonize', effect: -1 - castIndex, effects: [], from: launch, until: end + T.stimTail, side: sideOf(bundle, c.player), launch, own: !near.length, caster: [...stagePoint(me.p), me.yaw], options, ...options[0] }
}
/** How far up someone looks (degrees), at the sample before `t`. */
function pitchAt(rows: Row[], t: number): number {
  let at = 0
  for (const r of rows) { if (r[0] > t) break; at = r[7] ?? 0 }
  return turn(at)
}
/** The one it was for: the first of its options whose teammate `seen` says he can see, else himself. */
export function pickOption(shape: HarmonizeShape, seen: (hold: KayoHold) => boolean) {
  const o = shape.options.find(x => x.stimmed.length < 2 || seen(x.stimmed[0])) ?? shape.options[shape.options.length - 1]
  shape.stimmed = o.stimmed; shape.again = o.again; shape.end = o.end; shape.own = o.stimmed.length < 2
}

function waveformShape(bundle: ReplayBundle, index: number, stop: number): WaveformShape {
  const e = bundle.effects[index], T = MIKS_TIMES, end = Math.min(e.end ?? e.start + T.smoke, stop + 1000)
  return { kind: 'waveform', effect: index, effects: [index], from: e.start, until: end + T.smokeTail, side: sideOf(bundle, e.owner), launch: e.start, end, at: stagePoint(spotOf(e)), cut: end - e.start < T.full }
}

function bassquakeShape(bundle: ReplayBundle, index: number, stop: number): BassquakeShape | null {
  const e = bundle.effects[index], T = MIKS_TIMES, end = Math.min(e.end ?? e.start + 9609, stop)
  if (!e.owner) return null
  const rows = rowsOf(bundle, e.owner), when = e.start + T.blast, blast = end >= when && deathIn(bundle, e.owner, e.start, when) === null ? when : null, last = (blast ?? end) + 300, path: TejoPath = []
  for (const [t, x, y, yaw, , , z] of rows) if (t >= e.start - T.hands && t <= last) path.push([t, ...stagePoint([x, y, z as number]), yaw])
  if (path.length < 2) return null
  const deaf: KayoHold[] = [], me = blast === null ? null : trackAt(rows, blast)
  if (me && blast !== null) for (const p of bundle.players) {
    const q = p.subject === e.owner ? null : trackAt(rowsOf(bundle, p.subject), blast)
    if (!q?.alive || flat(q.p, me.p) > T.long * 100 || Math.abs(turn(Math.atan2(q.p[1] - me.p[1], q.p[0] - me.p[0]) / RAD - me.yaw)) > T.half) continue
    if (p.agentId === REYNA && bundle.casts.some(c => c.player === p.subject && c.slot === 'E' && c.t <= blast && blast - c.t < T.dismiss)) continue
    deaf.push(holdOf(bundle, p.subject, blast, T.deaf, stop))
  }
  return { kind: 'bassquake', effect: index, effects: [index], from: e.start - T.hands, until: Math.max(end + T.stimTail, (blast ?? end) + T.blastTail, ...deaf.map(h => h.to + 350)), side: sideOf(bundle, e.owner), launch: e.start, end, blast, path, deaf }
}

/** Every Miks ability of the match the 3D layer can draw, in time order. */
export function miksShapes(bundle: ReplayBundle): MiksShape[] {
  const shapes: MiksShape[] = [], his = new Set<string>()
  const stopAt = (t: number) => Math.min(roundEnd(bundle, t), bundle.match?.durationMs ?? Infinity)
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_(Thumper|Iris)_/.test(e.cls)) return
    if (e.owner) his.add(e.owner)
    const s = isA(e, CLS.healer) || isA(e, CLS.dazer) ? mpulseShape(bundle, index, stopAt(e.start)) : isA(e, CLS.smoke) ? waveformShape(bundle, index, stopAt(e.start)) : isA(e, CLS.wave) ? bassquakeShape(bundle, index, stopAt(e.start)) : null
    if (s) shapes.push(s)
  })
  bundle.casts.forEach((c, i) => {
    if (c.slot !== 'Q' || !his.has(c.player)) return
    const s = harmonizeShape(bundle, i, stopAt(c.t))
    if (s) shapes.push(s)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
