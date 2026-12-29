/**
 * Veto's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.41): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "crosscut", "chokehold", "interceptor" and "evolution"), made here from the
 * bundle's own records. Checked against the page's files of 0f3f6aa8 (checks/veto_shapes_vs_page.ts there):
 *
 *   crosscut      Crosscut (GameObject_Pine_4_UsableTeleport): the cone stands from the throw's start. A jump is his own track arriving on
 *                 it; he pressed 0.82 s before.
 *   chokehold     Chokehold: the pod (Projectile_Pine_Q_TrapGrenade), the trap it becomes (GameObject_Pine_Q_SeizeTrap) and the hold
 *                 (GameObject_Pine_Q_Tether_SphereExpansion, half a second after it was set off). `who`: every enemy the wave passes, and
 *                 Yoru's decoy, worked out from where they are (the bundle has no record of it).
 *   interceptor   Interceptor: the ball (Projectile_Pine_E_RadEaterSpawner) and the pod (Pawn_Pine_E_RadEater). The bundle does not say when
 *                 it was set to work, how it went or what it shot. It works for nine seconds; a charge comes back 30 s after a recall and
 *                 45 s after a run, which tells the two apart. What it shot is what stopped near it before its time (`cutShort`).
 *   evolution     Evolution, from his X cast to his death or the round's end; each healing from his vitals. The debuffs it kept off him are
 *                 not in the bundle.
 *
 * `off`: from when to when a device does nothing: from his death on (an Interceptor at work goes on), or while Tejo's pulse or KAY/O has him
 * suppressed. A wall in between keeps Tejo's pulse and the Chokehold's wave off someone: the 3D layer's to say from the map (vetoMap.js).
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is someone's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Veto stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, kayoShapes, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'
import { tejoShapes } from './tejoShapes.ts'
import { jumpTo } from './yoruShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`; -1 - the cast's index in `bundle.casts` for Evolution, which has none. */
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
type Spans = Array<[number, number]>
/** A time a device does nothing; `by`: the pulse that suppressed him, which a wall in between can still have kept off (vetoMap.js: offSpans). */
export interface VetoOff { from: number; to: number; by?: { at: Vec3; hold: KayoHold } }
interface VetoHeld { hold: KayoHold; at?: Vec3 }
export interface CrosscutShape extends ShapeBase {
  kind: 'crosscut'
  /** His middle as he throws, and when the cone comes up. */
  hand: Vec3
  shown: number
  at: Vec3
  yaw: number
  /** Each jump: pressed at `t`, there at `at`; his way before and after; whether the cone stays. */
  jumps: Array<{ t: number; at: number; path: KayoPath; to: Vec3; after: KayoPath; stays: boolean }>
  off: VetoOff[]
  how: 'used' | 'shot' | 'recalled' | 'round'
}
export interface ChokeholdShape extends ShapeBase {
  kind: 'chokehold'
  track: TrackRow[]
  land: number
  at: Vec3
  armed: number | null
  off: VetoOff[]
  /** When it was set off, when the wave starts. */
  wind: number | null
  hold: number | null
  /** Everyone in reach; the 3D layer leaves out who has a wall in between. */
  who: KayoHold[]
  how: 'held' | 'shot' | 'recalled' | 'round'
}
export interface InterceptorShape extends ShapeBase {
  kind: 'interceptor'
  out: Vec3
  /** When the ball stops and the pod is there. */
  up: number
  at: Vec3
  active: number | null
  off: VetoOff[]
  shots: Array<{ t: number; to: Vec3 }>
  how: 'timeout' | 'shot' | 'recalled' | 'round'
}
export interface EvolutionShape extends ShapeBase {
  kind: 'evolution'
  done: number
  /** [t, x, y, z, yaw (Unreal degrees)] */
  path: Array<[number, number, number, number, number]>
  heals: Spans
  blocks: number[]
  how: 'dead' | 'round'
}
export type VetoShape = CrosscutShape | ChokeholdShape | InterceptorShape | EvolutionShape

/** Veto's timings (ms) and sizes (m), from the game files and the raw replay of 0f3f6aa8. */
export const VETO_TIMES = {
  throwSpeed: 50, jump: 822, after: 1620, middle: 1, tail: 1200,
  armed: 1604, wind: 500, reach: 6.58, front: [[0, 0.05], [200, 0.785], [400, 0.95], [900, 1]], decoy: 0.5, holdTail: 1300,
  runs: 9003, before: 1100, cooldown: [28500, 31000], recall: 30000, long: 15000, sees: 25, podTail: 900,
  evolves: 996, healStep: 54,
  rearm: 1505, over: 300,
} as const

const VETO = '92eeef5d-43b5-1d4a-8d03-b3927a09034b'
const CLS = {
  beacon: 'GameObject_Pine_4_UsableTeleport_C', nade: /Projectile_Pine_Q_TrapGrenade/, trap: 'GameObject_Pine_Q_SeizeTrap_C', hold: 'GameObject_Pine_Q_Tether_SphereExpansion_C',
  ball: 'Projectile_Pine_E_RadEaterSpawner_C', pod: 'Pawn_Pine_E_RadEater_C', decoy: /Pawn_Stealth_4_Decoy/, leer: 'GameObject_Vampire_4_NearsightAOE_Source_C',
} as const
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const teamOf = (bundle: ReplayBundle, who: string | null | undefined) => bundle.players.find(p => p.subject === who)?.team

/** When his devices did nothing: from his death on, or while he was suppressed (`longer`: what they take to be ready again). */
function offOf(bundle: ReplayBundle, owner: string | null, held: VetoHeld[], from: number, end: number, longer = 0): VetoOff[] {
  const off: VetoOff[] = held.filter(h => h.hold.who === owner && h.hold.to + longer > from && h.hold.from < end).map(({ hold, at }) => ({ from: Math.max(hold.from, from), to: Math.min(hold.to + longer, end), ...(at ? { by: { at, hold } } : {}) }))
  const dead = owner ? deathIn(bundle, owner, from, end) : null
  if (dead !== null) off.push({ from: Math.round(dead), to: end })
  return off.sort((a, b) => a.from - b.from)
}
/** Everyone Tejo's pulse and KAY/O's suppressed. */
function heldOf(bundle: ReplayBundle): VetoHeld[] {
  return [
    ...tejoShapes(bundle).flatMap(s => (s.kind === 'stealthdrone' ? s.suppressed.map(hold => ({ hold, at: s.at })) : [])),
    ...kayoShapes(bundle).flatMap(s => (s.kind === 'zeropoint' || s.kind === 'nullcmd' ? s.suppressed.map(hold => ({ hold })) : [])),
  ]
}
const wasHit = (e: ReplayEffect, end: number) => e.lastHit != null && Math.abs(e.lastHit - end) <= 60

function crosscutShape(bundle: ReplayBundle, index: number, stop: number, held: VetoHeld[]): CrosscutShape {
  const e = bundle.effects[index], T = VETO_TIMES, at = stagePoint(spotOf(e)), end = e.end ?? stop, rows = e.owner ? rowsOf(bundle, e.owner) : [], thrown = trackAt(rows, e.start)
  const hand = thrown ? stagePoint(thrown.p) : at, to: Vec3 = [at[0], at[1], at[2] + T.middle], jumps: CrosscutShape['jumps'] = []
  for (let from = e.start; ;) {
    const j = jumpTo(rows, to, from, end)
    if (!j) break
    // (the cone is gone 1.62 s after he pressed, to the millisecond; the track has ten rows a second)
    let t = Math.round((j.a[0] + j.b[0]) / 2 - T.jump)
    if (Math.abs(end - T.after - t) <= 200) t = end - T.after
    jumps.push({ t, at: t + T.jump, path: wayOf(rows, t - 60, j.a[0]), to, after: wayOf(rows, j.b[0], j.b[0] + 1700), stays: end > t + 1750 })
    from = j.b[0] + 1
  }
  const last = jumps[jumps.length - 1]
  return {
    kind: 'crosscut', effect: index, effects: [index], from: e.start, until: end + T.tail, side: sideOf(bundle, e.owner), launch: e.start, end, hand, shown: Math.round(e.start + Math.max(55, far(hand, at) / T.throwSpeed * 1000)), at, yaw: e.rot?.[1] ?? 0, jumps,
    off: offOf(bundle, e.owner, held, e.start, end), how: wasHit(e, end) ? 'shot' : last && !last.stays ? 'used' : end < stop - T.over ? 'recalled' : 'round',
  }
}

/** When the wave is at `d` metres from the trap (ms after it starts), or null past its reach. */
function waveAt(d: number): number | null {
  const F = VETO_TIMES.front, k = d / VETO_TIMES.reach
  if (k > 1) return null
  for (let i = 1; i < F.length; i++) if (k <= F[i][1]) return k <= F[i - 1][1] ? F[i - 1][0] : F[i - 1][0] + (F[i][0] - F[i - 1][0]) * (k - F[i - 1][1]) / (F[i][1] - F[i - 1][1])
  return null
}
/** Whether a charge of `slot` came back to its owner in [from, to]. */
const refilled = (bundle: ReplayBundle, owner: string | null, slot: 'Q' | 'E', from: number, to: number) => {
  const kit = (owner && bundle.kits?.[owner]?.[slot]) || []
  return kit.some(([t, n], i) => t >= from && t <= to && n > (kit[i - 1]?.[1] ?? 0) && !bundle.rounds.some(r => Math.abs(r.buyStartMs - t) <= 500))
}

function chokeholdShape(bundle: ReplayBundle, index: number, stop: number, held: VetoHeld[]): ChokeholdShape | null {
  const e = bundle.effects[index], T = VETO_TIMES, land = e.pop?.[0] ?? e.end
  if (land === null || land === undefined || land <= e.start) return null
  const i = bundle.effects.findIndex(x => isA(x, CLS.trap) && x.owner === e.owner && x.z !== undefined && Math.abs(x.start - land) <= 120), trap = bundle.effects[i]
  const spot: Vec3 | undefined = trap ? spotOf(trap) : e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : samplesOf(e, e.start, land).pop()?.[1]
  if (!spot) return null
  const at = stagePoint(spot), base = { kind: 'chokehold' as const, effect: index, from: e.start, side: sideOf(bundle, e.owner), launch: e.start, track: track(flightOf(e, land, spot)), land, at }
  if (!trap) return { ...base, effects: [index], until: land + 420, end: land, armed: null, off: [], wind: null, hold: null, who: [], how: 'round' }
  const end = trap.end ?? stop, h = bundle.effects.findIndex(x => isA(x, CLS.hold) && x.owner === e.owner && Math.abs(x.start - end) <= 60 && Math.hypot(x.x - trap.x, x.y - trap.y) < 60), hold = bundle.effects[h]
  const off = offOf(bundle, e.owner, held, land, end, T.rearm), armed = land + T.armed, who: KayoHold[] = [], over = hold ? Math.min(hold.end ?? hold.start + 4505, stop) : end
  if (hold) {
    const team = teamOf(bundle, e.owner), add = (id: string, way: KayoPath, reach = 0) => {
      const near = way.filter(r => r[0] >= hold.start - 60 && r[0] <= hold.start + 900).find(r => { const ms = waveAt(Math.max(0, far(r.slice(1), at) - reach)); return ms !== null && r[0] + 50 >= hold.start + ms })
      if (!near) return
      const from = Math.round(Math.max(hold.start + (waveAt(Math.max(0, far(near.slice(1), at) - reach)) ?? 0), hold.start + 60)), to = Math.round(deathIn(bundle, id, from, over) ?? over)
      who.push({ who: id, from, to, path: way.filter(r => r[0] >= from - 100 && r[0] <= to + 350) })
    }
    for (const p of bundle.players) if (p.team !== team) add(p.subject, wayOf(rowsOf(bundle, p.subject), hold.start - 200, over + 350))
    bundle.pawns?.items.forEach((p, n) => {
      if (CLS.decoy.test(p.cls) && teamOf(bundle, p.owner) !== team && p.from <= hold.start + 400 && p.to >= hold.start) add(`decoy-${n}`, p.samples.filter(s => s[4] !== undefined).map(([t, x, y, , z]) => [t, ...stagePoint([x, y, z as number])]))
    })
    who.sort((a, b) => a.from - b.from)
  }
  const how: ChokeholdShape['how'] = hold ? 'held' : end >= stop - T.over ? 'round' : wasHit(trap, end) || !refilled(bundle, e.owner, 'Q', end - 300, end + 300) ? 'shot' : 'recalled'
  return {
    ...base, effects: [index, i, ...(hold ? [h] : [])], until: over + T.holdTail, end: over, armed: armed < end - (hold || how !== 'recalled' ? 0 : 400) ? armed : null, off, wind: hold ? hold.start - T.wind : null, hold: hold ? hold.start : null, who,
    how,
  }
}

/** Where a thrown thing was as it ended: from its last sample, straight on. */
function lastSpot(e: ReplayEffect, end: number): Vec3 {
  const r = e.flight?.[e.flight.length - 1]
  if (!r) return stagePoint(spotOf(e))
  const s = Math.min(Math.max(end - r[0], 0), 200) / 1000
  return stagePoint([r[1] + r[4] * s, r[2] + r[5] * s, r[3] + r[6] * s - 372 * s * s])
}
/** The effects that stopped before their time with nobody's shot in them: thrown things of a class that otherwise always bursts, a Leer gone early. */
function cutShort(bundle: ReplayBundle): ReplayEffect[] {
  const bursts = new Map<string, [number, number]>()
  for (const e of bundle.effects) if (e.end !== null && /^Projectile_/.test(e.cls)) { const n = bursts.get(e.cls) ?? [0, 0]; n[e.pop ? 0 : 1]++; bursts.set(e.cls, n) }
  return bundle.effects.filter(e => {
    if (e.end === null || e.z === undefined || (e.lastHit != null && e.end - e.lastHit < 200)) return false
    if (isA(e, CLS.leer)) return e.end - e.start < 1900
    const n = bursts.get(e.cls)
    return !!n && !e.pop && n[0] >= 3 && n[0] > n[1] * 4
  })
}

function interceptorShape(bundle: ReplayBundle, index: number, stop: number, held: VetoHeld[], cut: ReplayEffect[]): InterceptorShape | null {
  const e = bundle.effects[index], T = VETO_TIMES, p = bundle.effects.findIndex(x => isA(x, CLS.pod) && x.owner === e.owner && x.z !== undefined && Math.abs(x.start - (e.end ?? e.start + 300)) <= 120), pod = bundle.effects[p]
  if (!pod) return null
  const up = pod.start, end = pod.end ?? stop, at = stagePoint(spotOf(pod)), team = teamOf(bundle, e.owner), hit = wasHit(pod, end), round = end >= stop - T.over
  // How it went: a charge back at once or after 30 s is a recall, after 45 s a full run. When the next round began first, only its life tells.
  const back = !hit && !round && (refilled(bundle, e.owner, 'E', end - 300, end + 1000) || refilled(bundle, e.owner, 'E', end + T.cooldown[0], end + T.cooldown[1]) || (end - up > T.long && bundle.rounds.some(r => r.buyStartMs > end && r.buyStartMs < end + T.recall)))
  const full = !hit && !round && !back && end - up >= T.runs
  // What it can have shot: in reach while it works. When that began is known for a full run; else its first shot tells.
  const near = cut.filter(x => (x.end as number) > (full ? end - T.runs : up) && (x.end as number) <= end + 60 && x.owner && teamOf(bundle, x.owner) !== team && far(lastSpot(x, x.end as number), at) <= T.sees).sort((a, b) => (a.end as number) - (b.end as number))
  const active = full ? end - T.runs : !back && near.length ? Math.max(up + 500, (near[0].end as number) - T.before) : null
  const shots = active === null ? [] : near.filter(x => (x.end as number) >= active).map(x => ({ t: x.end as number, to: lastSpot(x, x.end as number) }))
  return {
    kind: 'interceptor', effect: index, effects: [index, p], from: e.start, until: end + T.podTail, side: sideOf(bundle, e.owner), launch: e.start, end, out: stagePoint(spotOf(e)), up, at, active, off: offOf(bundle, e.owner, held, up, end).filter(o => active === null || o.from < active).map(o => (active === null ? o : { ...o, to: Math.min(o.to, active) })), shots,
    how: hit ? 'shot' : round ? 'round' : back ? 'recalled' : full ? 'timeout' : 'shot',
  }
}

function evolutionShape(bundle: ReplayBundle, index: number, stop: number): EvolutionShape {
  const c = bundle.casts[index], T = VETO_TIMES, dead = deathIn(bundle, c.player, c.t, stop), end = Math.round(dead ?? stop), heals: Spans = []
  let hp: number | null = null
  for (const [t, now] of bundle.vitals?.[c.player] ?? []) {
    if (t > c.t && t < end && hp !== null && now !== null && now > hp) {
      const last = heals[heals.length - 1]
      if (last && t - last[1] < 400) last[1] = t
      else heals.push([t - T.healStep, t])
    }
    hp = now
  }
  const path: EvolutionShape['path'] = []
  for (const [t, x, y, yaw, alive, , z] of rowsOf(bundle, c.player)) if (alive === 1 && t >= c.t - 100 && t <= end + 100) path.push([t, ...stagePoint([x, y, z as number]), yaw])
  return { kind: 'evolution', effect: -1 - index, effects: [], from: c.t, until: end + (dead === null ? 0 : T.tail), side: sideOf(bundle, c.player), launch: c.t, done: c.t + T.evolves, end, path, heals, blocks: [], how: dead === null ? 'round' : 'dead' }
}

/** Every Veto ability of the match the 3D layer can draw, in time order. */
export function vetoShapes(bundle: ReplayBundle): VetoShape[] {
  const shapes: VetoShape[] = [], stopOf = (t: number) => Math.min(roundEnd(bundle, t), bundle.match?.durationMs ?? Infinity)
  let cut: ReplayEffect[] | null = null, held: VetoHeld[] | null = null
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Pine_/.test(e.cls)) return
    const stop = stopOf(e.start), out = (held ??= heldOf(bundle))
    const s = isA(e, CLS.beacon) ? crosscutShape(bundle, index, stop, out) : CLS.nade.test(e.cls) ? chokeholdShape(bundle, index, stop, out) : isA(e, CLS.ball) ? interceptorShape(bundle, index, stop, out, (cut ??= cutShort(bundle))) : null
    if (s) shapes.push(s)
  })
  // (Evolution has no effect of its own: only where the match has heights)
  bundle.casts.forEach((c, index) => {
    if (c.slot !== 'X' || bundle.players.find(p => p.subject === c.player)?.agentId?.toLowerCase() !== VETO || !rowsOf(bundle, c.player).length) return
    shapes.push(evolutionShape(bundle, index, stopOf(c.t)))
  })
  return shapes.sort((a, b) => a.from - b.from)
}
