/**
 * Killjoy's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the
 * raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "nanoswarm", "turret", "alarmbot" and "lockdown"), made here from the
 * bundle's own records. Checked against the page's files of 301cef9d (checks/killjoy_shapes_vs_page.ts there):
 *
 *   nanoswarm  the grenade (Projectile_Killjoy_4_RemoteBees_MultiDetonate): it lands at its `pop` and hides 1 s later; set off, its zone
 *              (GameObject_Killjoy_4_BeeSwarm_Damage) opens on that spot 0.4 s after she pulls it (`pulled`), for 5.5 s.
 *   turret     Pawn_Killjoy_E_Turret: placed, it sweeps from 2 s on. Last hit as it closes: destroyed; closed before the round is over
 *              without: called back, 1.2 s before.
 *   alarmbot   Pawn_Killjoy_Q_StealthAlarmbot: placed, hidden from 1.7 s on. Closed before the round is over: destroyed (last hit then),
 *              burst (an enemy within 8 m of it, and it was on) or called back.
 *   lockdown   GameObject_Killjoy_X_Bomb: 13 s, then its wave (GameObject_Killjoy_X_Shockwave). Closed without one: destroyed.
 *
 * `off`: what switches her devices off, the turret and the alarmbot by all three, a Nanoswarm not yet set off by the last two: she is more
 * than 40 m away for 2 s (back in reach they take 2 s to wake, `waking`), she is suppressed (KAY/O's, from kayoShapes.ts), she dies.
 *
 * What the bundle does not keep: the turret's alarms, aim and shots (`alarms`, `shots` and `aim` stay empty: it is drawn sweeping where
 * it was placed), and the alarmbot's run: a straight line to who it burst on. Who a burst reached (2.6 m, double damage for 4 s) and who
 * a wave reached (32.5 m, held for 8 s) are the enemies alive there then.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Killjoy stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, kayoShapes, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

/** Switched off: from when, when it starts to wake (null: at once, or never), when it is on again (null: never). */
export interface KilljoyOff {
  off: number
  waking: number | null
  on: number | null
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
  at: Vec3
  close: number
}
export interface NanoswarmShape extends ShapeBase {
  kind: 'nanoswarm'
  launch: number
  landed: number
  hides: number
  pulled: number | null
  swarm: number | null
  swarmEnd: number | null
  off: KilljoyOff[]
  destroyed: boolean
  track: TrackRow[]
}
export interface TurretShape extends ShapeBase {
  kind: 'turret'
  open: number
  yaw: number
  /** Not in the bundle: always empty. */
  alarms: Array<[number, number]>
  sweeps: Array<[number, number]>
  /** Not in the bundle: always empty. */
  shots: never[]
  off: KilljoyOff[]
  hurt: number[]
  recall: number | null
  end: 'destroyed' | 'recalled' | 'round'
  /** Not in the bundle: always empty (it looks where it was placed). */
  aim: never[]
}
export interface AlarmbotShape extends ShapeBase {
  kind: 'alarmbot'
  open: number
  yaw: number
  hides: Array<[number, number]>
  seen: number | null
  leap: number | null
  burst: number | null
  /** The floor under its burst. */
  burstAt: Vec3 | null
  off: KilljoyOff[]
  recall: number | null
  end: 'burst' | 'destroyed' | 'recalled' | 'round'
  /** Its run, [t, x, y, z, and which way it goes]. */
  run: TrackRow[]
  vulnerable: KayoHold[]
}
export interface LockdownShape extends ShapeBase {
  kind: 'lockdown'
  open: number
  yaw: number
  windup: number
  wave: number | null
  destroyed: number | null
  held: KayoHold[]
}
export type KilljoyShape = NanoswarmShape | TurretShape | AlarmbotShape | LockdownShape

/** Killjoy's timings (ms) and sizes (m), from the game files and the page's files of 301cef9d. */
export const KILLJOY_TIMES = {
  /** Nanoswarm: it hides this long after it lands; pulled this long before its zone; the collapse. */
  hides: 1000, pull: 400, collapse: 1000,
  /** Turret: its first sweep, its sweep once it is on again; how long it takes to be called back. */
  sweep: 2000, sweepAgain: 1500, recall: 1195,
  /** Alarmbot: hidden from here, and again once it is on; its leap before the burst; how near a burst's enemy is; its reach; the double damage. */
  botHides: 1698, botAgain: 1501, leap: 656, senses: 8, reach: 2.6, vulnerable: 4000,
  /** Lockdown: it winds up; the wave's reach; how long it holds. */
  windup: 10005, wave: 32.5, held: 8000,
  /** Her reach over the turret and the alarmbot (m), how long out of it they stay on, how long they take to wake. */
  leash: 40, lost: 1980, wake: 2000,
  /** A round's actors close a little before the next one's buy phase. */
  roundTail: 400,
} as const

const CLS = {
  grenade: 'Projectile_Killjoy_4_RemoteBees_MultiDetonate_C',
  zone: 'GameObject_Killjoy_4_BeeSwarm_Damage_C',
  turret: 'Pawn_Killjoy_E_Turret_C',
  alarmbot: 'Pawn_Killjoy_Q_StealthAlarmbot_C',
  bomb: 'GameObject_Killjoy_X_Bomb_C',
  wave: 'GameObject_Killjoy_X_Shockwave_C',
} as const
/** A player's feet below the middle their track keeps, and a pawn's origin above the floor (m). */
const FEET = 0.903, BOT = 0.3

/** When a device switched off and on again between `from` and `to`. `leash`: whether her distance counts. */
function offTimes(bundle: ReplayBundle, e: ReplayEffect, to: number, leash: boolean, suppressed: Array<[number, number]>): KilljoyOff[] {
  const T = KILLJOY_TIMES, out: KilljoyOff[] = [], who = e.owner
  if (!who) return out
  const died = deathIn(bundle, who, e.start, to), last = Math.min(to, died ?? Infinity)
  for (const [from, until] of suppressed) if (from > e.start && from < last) out.push({ off: from, waking: null, on: until < last ? until : null })
  if (leash) {
    let away: number | null = null, open: KilljoyOff | null = null
    for (const [t, x, y, , alive] of rowsOf(bundle, who)) {
      if (t < e.start) continue
      if (t > last || alive !== 1) break
      const far = Math.hypot(x - e.x, y - e.y) / 100 > T.leash
      if (open?.on != null && t >= open.on) open = null
      if (open) {
        // Out of reach again while it wakes: it stays off.
        if (far) { open.waking = null; open.on = null } else if (open.waking === null) { open.waking = t; open.on = t + T.wake }
        continue
      }
      if (away !== null && t - away >= T.lost) {
        open = { off: away + T.lost, waking: far ? null : t, on: far ? null : t + T.wake }
        out.push(open); away = null
      } else if (!far) away = null
      else away ??= t
    }
  }
  out.sort((a, b) => a.off - b.off)
  // One inside another is the same silence: the first, for as long as the longest.
  const merged: KilljoyOff[] = []
  for (const o of out) {
    const p = merged[merged.length - 1]
    if (!p || (p.on !== null && o.off >= p.on)) merged.push({ ...o })
    else if (p.on !== null && (o.on === null || o.on > p.on)) { p.waking = o.waking; p.on = o.on }
  }
  for (const o of merged) if (o.on !== null && o.on >= last) o.on = null
  if (died !== null && !(merged.length && merged[merged.length - 1].on === null)) merged.push({ off: died + 8, waking: null, on: null })
  return merged
}
/** The stretches from `first` to `to` that it is on, starting `again` after each time it comes back. */
function onTimes(first: number, to: number, off: KilljoyOff[], again: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let from: number | null = first
  for (const o of off) {
    if (from !== null && o.off > from) out.push([from, Math.min(o.off, to)])
    from = o.on === null ? null : Math.max(first, o.on + again)
  }
  if (from !== null && to > from) out.push([from, to])
  return out
}
/** Her enemies alive at `t`, with where they stand on the stage. */
function enemiesAt(bundle: ReplayBundle, owner: string | null, t: number): Array<{ who: string; p: Vec3 }> {
  const team = bundle.players.find(p => p.subject === owner)?.team
  if (!team) return []
  return bundle.players.flatMap(p => {
    const now = p.team === team ? null : trackAt(rowsOf(bundle, p.subject), t)
    return now?.alive ? [{ who: p.subject, p: stagePoint(now.p) }] : []
  })
}
/** Something on a player for `ms` from `from`, or until they die, with their way meanwhile. */
function holdOn(bundle: ReplayBundle, who: string, from: number, ms: number): KayoHold {
  const died = deathIn(bundle, who, from, from + ms), to = died ?? from + ms
  return { who, from, to, path: wayOf(rowsOf(bundle, who), from - 100, to + 300) }
}
const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Every Nanoswarm, Turret, Alarmbot and Lockdown of the match the 3D layer can draw, in time order. */
export function killjoyShapes(bundle: ReplayBundle): KilljoyShape[] {
  const T = KILLJOY_TIMES, shapes: KilljoyShape[] = [], used = new Set<number>()
  if (!bundle.effects.some(e => e.z !== undefined && /_Killjoy_/.test(e.cls))) return shapes
  // Who KAY/O silenced, and when: only looked for in a match with her in it.
  const silenced = new Map<string, Array<[number, number]>>()
  for (const s of kayoShapes(bundle)) if (s.kind === 'zeropoint' || s.kind === 'nullcmd') for (const h of s.suppressed) silenced.set(h.who, [...(silenced.get(h.who) ?? []), [h.from, h.to]])
  const over = (t: number) => Math.min(roundEnd(bundle, t), bundle.match?.durationMs ?? Infinity)
  const pair = (cls: string, e: ReplayEffect, from: number, most: number, spot: readonly number[]) => bundle.effects
    .map((z, index) => ({ z, index }))
    .filter(({ z, index }) => isA(z, cls) && !used.has(index) && z.owner === e.owner && z.start >= from && z.start <= most && Math.hypot(z.x - spot[0], z.y - spot[1]) < 40)
    .sort((a, b) => a.z.start - b.z.start)[0]
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Killjoy_/.test(e.cls)) return
    const stop = over(e.start), close = Math.min(e.end ?? stop, stop)
    if (!Number.isFinite(close)) return
    const base = { effect: index, from: e.start, side: sideOf(bundle, e.owner), close }, yaw = e.rot?.[1] ?? 0, at = stagePoint(spotOf(e))
    const toRound = close >= stop - T.roundTail, hit = e.lastHit !== undefined && e.lastHit >= close - 60, quiet = silenced.get(e.owner ?? '') ?? []
    if (isA(e, CLS.grenade)) {
      if (!e.pop) return
      const [landed, x, y, z] = e.pop, zone = pair(CLS.zone, e, landed, close + 100, [x, y])
      if (zone) used.add(zone.index)
      const swarm = zone?.z.start ?? null, pulled = swarm === null ? null : Math.max(landed, swarm - T.pull), swarmEnd = zone ? Math.min(zone.z.end ?? stop, stop) : null
      const destroyed = swarm === null && hit
      shapes.push({
        ...base, kind: 'nanoswarm', effects: zone ? [index, zone.index] : [index], at: stagePoint([x, y, z]), launch: e.start, landed, hides: landed + T.hides, pulled, swarm, swarmEnd,
        off: offTimes(bundle, e, pulled ?? close, false, quiet).filter(o => o.off > landed), destroyed, track: track(flightOf(e, landed, [x, y, z])),
        until: Math.min(stop, Math.max(close + (destroyed ? T.collapse : 0), (swarmEnd ?? 0) + (zone ? T.collapse : 0))),
      })
    } else if (isA(e, CLS.turret)) {
      const off = offTimes(bundle, e, close, true, quiet), end = hit ? 'destroyed' : toRound ? 'round' : 'recalled', recall = end === 'recalled' ? Math.max(e.start, close - T.recall) : null
      shapes.push({
        ...base, kind: 'turret', effects: [index], at, open: e.start, yaw, off, end, recall, alarms: [], shots: [], aim: [], hurt: e.lastHit === undefined ? [] : [e.lastHit],
        sweeps: onTimes(e.start + T.sweep, recall ?? close, off, T.sweepAgain), until: Math.min(stop, close + 1200),
      })
    } else if (isA(e, CLS.alarmbot)) {
      const off = offTimes(bundle, e, close, true, quiet), on = !off.some(o => o.off <= close && (o.on === null || o.on > close))
      const foes = hit || toRound || !on ? [] : enemiesAt(bundle, e.owner, close).map(f => ({ ...f, d: apart(f.p, at) })).filter(f => f.d <= T.senses).sort((a, b) => a.d - b.d)
      let burstAt: Vec3 | null = null, seen: number | null = null, leap: number | null = null, run: TrackRow[] = [], vulnerable: KayoHold[] = []
      if (foes.length) {
        // It stops a leap short of them; from a standstill about 0.1 s before the leap, more the further it ran.
        const q = foes[0].p, far = Math.hypot(q[0] - at[0], q[1] - at[1]), go = Math.max(0, far - 1.5) / (far || 1), drop = q[2] - FEET - (at[2] - BOT)
        const spot: Vec3 = [at[0] + (q[0] - at[0]) * go, at[1] + (q[1] - at[1]) * go, at[2] + drop * go], way: Vec3 = far > 0.01 ? [(q[0] - at[0]) / far, (q[1] - at[1]) / far, 0] : [0, 0, 0]
        leap = Math.max(e.start, close - T.leap)
        seen = Math.max(e.start, close - T.leap - 100 - Math.round(400 * Math.sqrt(far * go)))
        burstAt = [spot[0], spot[1], spot[2] - BOT]
        run = [[seen, ...at, ...way], [Math.min(leap, seen + 200), ...at, ...way], [leap, ...spot, ...way], [close, ...spot, ...way]]
        const floor = burstAt
        vulnerable = foes.length ? enemiesAt(bundle, e.owner, close).filter(f => Math.hypot(f.p[0] - floor[0], f.p[1] - floor[1]) <= T.reach && Math.abs(f.p[2] - FEET - floor[2]) < 3).map(f => holdOn(bundle, f.who, close, T.vulnerable)) : []
      }
      const end = hit ? 'destroyed' : toRound ? 'round' : burstAt ? 'burst' : 'recalled'
      shapes.push({
        ...base, kind: 'alarmbot', effects: [index], at, open: e.start, yaw, off, end, seen, leap, burst: burstAt ? close : null, burstAt, recall: end === 'recalled' ? close : null, run, vulnerable,
        hides: onTimes(e.start + T.botHides, seen ?? close, off, T.botAgain), until: Math.min(stop, Math.max(close + 1200, ...vulnerable.map(v => v.to + 200))),
      })
    } else if (isA(e, CLS.bomb)) {
      const shock = pair(CLS.wave, e, e.start + 12000, close + 100, [e.x, e.y]), wave = shock?.z.start ?? null
      const destroyed = wave === null && !toRound ? Math.max(e.start, close - 1000) : null
      const held = wave === null ? [] : enemiesAt(bundle, e.owner, wave).filter(f => apart(f.p, at) <= T.wave).map(f => holdOn(bundle, f.who, wave, T.held))
      if (shock) used.add(shock.index)
      shapes.push({
        ...base, kind: 'lockdown', effects: shock ? [index, shock.index] : [index], at, open: e.start, yaw, windup: e.start + T.windup, wave, destroyed, held,
        until: Math.min(stop, Math.max(close + 1200, ...held.map(h => h.to + 250))),
      })
    }
  })
  return shapes.sort((a, b) => a.from - b.from)
}
