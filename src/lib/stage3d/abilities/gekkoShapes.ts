/**
 * Gekko's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the
 * raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "moshpit", "dizzy", "wingman", "thrash" and "globule"), made here from the
 * bundle's own records. Checked against the page's files of 301cef9d (checks/gekko_shapes_vs_page.ts there):
 *
 *   moshpit  Projectile_Aggrobot_C_ExplodeyPatch until its `pop`, then its patch (Patch_Aggrobot_C_ExplodeyPatch) for 5 s: three waves of
 *            goo at 3.1, 3.2 and 3.3 s.
 *   dizzy    Projectile_E_Aggrobot_DiscTurret_PowerWave: she stops rising 0.6 s in. Each blast is a Projectile_Aggrobot_Zamboni_Rocket,
 *            it ends on the enemy it blinds, for 2 s. Her body falls (Projectile_E_Aggrobot_OrbSpawner). Last hit as she closes: shot.
 *   wingman  Pawn_Aggrobot_SeekerNade: planted (its globule is the "PlantSuccessful" one: the plant took the last 4.46 s), killed (last
 *            hit as he closes), out of time (5 s), else blown up, 0.6 s after he starts to clap.
 *   thrash   Pawn_Aggrobot_RollyPolly: killed (last hit), out of time, else she leaps 0.57 s before she closes and bursts 0.2 s before.
 *   globule  GameObject_Aggrobot_…Reclaim_Orb…: 20 s, or until Gekko took it back (1.5 s), died, or the round ended.
 *
 * What the bundle does not keep: the way Wingman and Thrash went (`track` empty: the drawing finds a way over the walked floor from where they
 * start to where they end), which spots the pool covers (the drawing floods the floor), who was blinded, concussed or held: the enemy a
 * blast ends on, those in Wingman's cone (15 m by 5 m, towards the nearest one) and those within Thrash's 5 m then.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Gekko stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  close: number
}
export interface MoshPitShape extends ShapeBase {
  kind: 'moshpit'
  launch: number
  landed: number
  at: Vec3
  blow: number | null
  waves: number[]
  track: TrackRow[]
}
export interface DizzyShape extends ShapeBase {
  kind: 'dizzy'
  launch: number
  bloom: number
  shot: boolean
  shots: Array<{ t: number; hit: number; from: Vec3; at: Vec3 }>
  blinds: KayoHold[]
  track: TrackRow[]
  fall: TrackRow[]
}
/** Someone who runs over the floor: from where (its floor), which way (degrees), to where, by when. */
interface Runner extends ShapeBase {
  open: number
  start: Vec3
  yaw: number
  stop: Vec3
  arrive: number
  /** Not in the bundle: made by the drawing, [t, x, y, z, and which way it goes]. */
  track: TrackRow[]
}
export interface WingmanShape extends Runner {
  kind: 'wingman'
  carrier: boolean
  active: number | null
  bounces: never[]
  windup: number | null
  blow: number | null
  turn: Vec3 | null
  hits: KayoHold[]
  plant: number | null
  defuse: number | null
  done: number | null
  end: 'blast' | 'planted' | 'killed' | 'timeout' | 'gone'
}
export interface ThrashShape extends Runner {
  kind: 'thrash'
  lunge: number | null
  blow: number | null
  at: Vec3
  held: KayoHold[]
  end: 'blast' | 'killed' | 'timeout' | 'gone'
}
export interface GlobuleShape extends ShapeBase {
  kind: 'globule'
  of: 'dizzy' | 'moshpit' | 'wingman' | 'planted' | 'thrash'
  open: number
  at: Vec3
  /** When Gekko started to take it back. */
  hold: number | null
  end: 'reclaimed' | 'expired' | 'died' | 'round'
}
export type GekkoShape = MoshPitShape | DizzyShape | WingmanShape | ThrashShape | GlobuleShape

/** Gekko's timings (ms) and sizes (m), from the game files and the page's files of 301cef9d. */
export const GEKKO_TIMES = {
  /** Mosh Pit: it goes off this long after it lands, its three waves, how long the last goo is in the air. */
  blow: 3000, waves: [3102, 3204, 3306], pool: 4500,
  /** Dizzy: she stops rising; how near its player a blast ends (m); how long it blinds. */
  bloom: 589, blind: 1.8, blinded: 2000,
  /** Wingman: how long he hunts; he wakes; the clap before the blast; the plant and the defuse until done; done until he is gone; his cone; the concuss. */
  hunt: 4950, active: 602, clap: 602, plant: 4004, defuse: 7000, done: 461, reach: 15, half: 2.5, concuss: 2600,
  /** Thrash: how long she is steered at most; the leap before the burst; the burst before she closes; its reach; how long it holds. */
  steer: 5900, leap: 363, burst: 196, radius: 5, held: 6000,
  /** A globule: how long it stays, how long he holds to take it back. */
  stays: 19900, hold: 1500,
  /** A round's actors close a little before the next one's buy phase. */
  roundTail: 400,
} as const

const CLS = {
  mosh: 'Projectile_Aggrobot_C_ExplodeyPatch_C',
  patch: 'Patch_Aggrobot_C_ExplodeyPatch_C',
  dizzy: 'Projectile_E_Aggrobot_DiscTurret_PowerWave_C',
  rocket: 'Projectile_Aggrobot_Zamboni_Rocket_C',
  body: 'Projectile_E_Aggrobot_OrbSpawner_C',
  wingman: 'Pawn_Aggrobot_SeekerNade_C',
  thrash: 'Pawn_Aggrobot_RollyPolly_C',
} as const
const GLOBULES: Record<string, GlobuleShape['of']> = {
  GameObject_Aggrobot_Reclaim_Orb_Turret_C: 'dizzy',
  GameObject_Aggrobot_Reclaim_Orb_ExplodeyPatch_C: 'moshpit',
  GameObject_Aggrobot_Reclaim_Orb_SeekerNade_C: 'wingman',
  GameObject_Aggrobot_Reclaim_Orb_SeekerNadePlantSuccessful_C: 'planted',
  GameObject_Aggrobot_X_Reclaim_Orb_C: 'thrash',
}
const globuleOf = (cls: string) => GLOBULES[cls.slice(cls.lastIndexOf('.') + 1)]
/** A globule hangs this far over the floor it leaves its creature on (m); a pawn's origin when it appears. */
const HANGS = 0.83, APPEARS = 0.98

/** A player for `ms` from `from`, or until they die, with their way meanwhile. */
function holdOn(bundle: ReplayBundle, who: string, from: number, ms: number): KayoHold {
  const to = deathIn(bundle, who, from, from + ms) ?? from + ms
  return { who, from, to, path: wayOf(rowsOf(bundle, who), from - 100, to + 300) }
}
/** His enemies alive at `t`, with where they stand on the stage. */
function enemiesAt(bundle: ReplayBundle, owner: string | null, t: number): Array<{ who: string; p: Vec3 }> {
  const team = bundle.players.find(p => p.subject === owner)?.team
  if (!team) return []
  return bundle.players.flatMap(p => {
    const now = p.team === team ? null : trackAt(rowsOf(bundle, p.subject), t)
    return now?.alive ? [{ who: p.subject, p: stagePoint(now.p) }] : []
  })
}

/** Every Mosh Pit, Dizzy, Wingman, Thrash and globule of the match the 3D layer can draw, in time order. */
export function gekkoShapes(bundle: ReplayBundle): GekkoShape[] {
  const T = GEKKO_TIMES, shapes: GekkoShape[] = []
  const his = bundle.effects.map((e, index) => ({ e, index })).filter(({ e }) => e.z !== undefined && /_Aggrobot_/.test(e.cls))
  if (!his.length) return shapes
  const over = (t: number) => Math.min(roundEnd(bundle, t), bundle.match?.durationMs ?? Infinity)
  // An actor still open when its round goes ends with it (its end is then missing, or earlier than its start).
  const closeOf = (e: ReplayEffect) => { const stop = over(e.start); return e.end !== null && e.end > e.start ? Math.min(e.end, stop) : stop }
  const near = (cls: string, owner: string | null, from: number, to: number) => his.filter(({ e }) => isA(e, cls) && e.owner === owner && e.start >= from && e.start <= to).sort((a, b) => a.e.start - b.e.start)
  const globuleAfter = (owner: string | null, t: number, of: Array<GlobuleShape['of']>) => his.find(({ e }) => e.owner === owner && of.includes(globuleOf(e.cls)) && Math.abs(e.start - t) <= 60)
  for (const { e, index } of his) {
    const close = closeOf(e), stop = over(e.start), of = globuleOf(e.cls)
    if (!Number.isFinite(close)) continue
    const base = { effect: index, from: e.start, side: sideOf(bundle, e.owner), close }, hit = e.lastHit !== undefined && e.lastHit >= close - 60, toRound = close >= stop - T.roundTail
    if (isA(e, CLS.mosh)) {
      if (!e.pop) continue
      const [landed, x, y, z] = e.pop, patch = near(CLS.patch, e.owner, landed - 60, landed + 60)[0], end = patch ? closeOf(patch.e) : landed
      const at = stagePoint(patch ? spotOf(patch.e) : [x, y, z]), until = (t: number) => (patch && t <= end ? t : null)
      shapes.push({
        ...base, kind: 'moshpit', effects: patch ? [index, patch.index] : [index], close: end, launch: e.start, landed, at, blow: until(landed + T.blow), waves: T.waves.map(w => landed + w).filter(t => until(t) !== null),
        track: track(flightOf(e, landed, [x, y, z])), until: Math.min(stop, patch ? landed + T.pool : landed + 1200),
      })
    } else if (isA(e, CLS.dizzy)) {
      const last = samplesOf(e, e.start, close).pop()?.[1] ?? spotOf(e), rockets = near(CLS.rocket, e.owner, e.start, close + 60), body = near(CLS.body, e.owner, close - 60, close + 60)[0]
      const shots = rockets.map(({ e: r }) => {
        const hitT = closeOf(r), end = samplesOf(r, r.start, hitT).pop()
        // Its last sample, carried on to when it ended.
        const s = end ? (hitT - end[0]) / 1000 : 0, to: Vec3 = end ? [end[1][0] + end[2][0] * s, end[1][1] + end[2][1] * s, end[1][2] + end[2][2] * s] : spotOf(r)
        return { t: r.start, hit: hitT, from: stagePoint(spotOf(r)), at: stagePoint(to) }
      })
      // Who each blast reached: the bundle's blinds leave Dizzy's out, but it always ends on its player (1.7 m from their middle at most).
      const blinds = shots.flatMap(shot => {
        const foe = enemiesAt(bundle, e.owner, shot.hit).map(f => ({ ...f, d: Math.hypot(f.p[0] - shot.at[0], f.p[1] - shot.at[1], f.p[2] - shot.at[2]) })).sort((p, q) => p.d - q.d)[0]
        return foe && foe.d <= T.blind ? [holdOn(bundle, foe.who, shot.hit, T.blinded)] : []
      })
      const fallen = body?.e.pop, fall = body && fallen ? track(flightOf(body.e, fallen[0], [fallen[1], fallen[2], fallen[3]])) : []
      shapes.push({
        ...base, kind: 'dizzy', effects: [index, ...rockets.map(r => r.index), ...(body ? [body.index] : [])], launch: e.start, bloom: e.start + T.bloom, shot: hit, shots, blinds,
        track: track(flightOf(e, close, last)), fall, until: Math.min(stop, Math.max(close + 700, fallen?.[0] ?? 0, ...shots.map(s => s.hit + 1000), ...blinds.map(b => b.to + 250))),
      })
    } else if (isA(e, CLS.wingman)) {
      const orb = globuleAfter(e.owner, close, ['wingman', 'planted']), start = stagePoint(spotOf(e)), stopAt: Vec3 = orb ? stagePoint(spotOf(orb.e)) : [...start]
      start[2] -= APPEARS
      if (orb) stopAt[2] -= HANGS; else stopAt[2] = start[2]
      const planted = orb !== undefined && globuleOf(orb.e.cls) === 'planted', done = planted ? close - T.done : null
      const defused = done !== null && bundle.spike.defuses.some(d => Math.abs(d.t - done) < 700)
      const busy = done === null ? null : Math.max(e.start, done - (defused ? T.defuse : T.plant)), lived = close - e.start
      const end = planted ? 'planted' : hit ? 'killed' : !orb || toRound ? 'gone' : lived >= T.hunt ? 'timeout' : 'blast'
      const blow = end === 'blast' ? close : null, windup = blow === null ? null : Math.max(e.start, blow - T.clap)
      let turn: Vec3 | null = null, hits: KayoHold[] = []
      if (blow !== null) {
        const foes = enemiesAt(bundle, e.owner, blow).map(f => ({ ...f, dx: f.p[0] - stopAt[0], dy: f.p[1] - stopAt[1], dz: f.p[2] - stopAt[2] })).map(f => ({ ...f, d: Math.hypot(f.dx, f.dy) })).filter(f => f.d <= T.reach + 0.5 && Math.abs(f.dz) < 4).sort((a, b) => a.d - b.d)
        const [wx, wy] = foes.length ? [foes[0].dx / (foes[0].d || 1), foes[0].dy / (foes[0].d || 1)] : [Math.sin((e.rot?.[1] ?? 0) * Math.PI / 180), Math.cos((e.rot?.[1] ?? 0) * Math.PI / 180)]
        turn = [0, Math.atan2(wx, wy) * 180 / Math.PI, 0]
        hits = foes.filter(f => f.dx * wx + f.dy * wy > 0 && Math.abs(f.dx * wy - f.dy * wx) <= T.half).map(f => holdOn(bundle, f.who, blow, T.concuss))
      }
      shapes.push({
        ...base, kind: 'wingman', effects: [index], open: e.start, start, yaw: e.rot?.[1] ?? 0, stop: stopAt, arrive: busy ?? windup ?? close, track: [], carrier: planted && !defused, active: planted ? null : e.start + T.active,
        bounces: [], windup, blow, turn, hits, plant: defused ? null : busy, defuse: defused ? busy : null, done, end, until: Math.min(stop, Math.max(close + 1300, ...hits.map(h => h.to + 100))),
      })
    } else if (isA(e, CLS.thrash)) {
      const orb = globuleAfter(e.owner, close, ['thrash']), start = stagePoint(spotOf(e)), stopAt: Vec3 = orb ? stagePoint(spotOf(orb.e)) : [...start]
      start[2] -= APPEARS
      if (orb) stopAt[2] -= HANGS; else stopAt[2] = start[2]
      const end = hit ? 'killed' : !orb || toRound ? 'gone' : close - e.start >= T.steer ? 'timeout' : 'blast', blow = end === 'blast' ? Math.max(e.start, close - T.burst) : null
      const at: Vec3 = [stopAt[0], stopAt[1], stopAt[2] + 1.39]
      const held = blow === null ? [] : enemiesAt(bundle, e.owner, blow).filter(f => Math.hypot(f.p[0] - at[0], f.p[1] - at[1], f.p[2] - at[2]) <= T.radius).map(f => holdOn(bundle, f.who, blow, T.held))
      shapes.push({
        ...base, kind: 'thrash', effects: [index], open: e.start, start, yaw: e.rot?.[1] ?? 0, stop: stopAt, arrive: blow ?? close, track: [], lunge: blow === null ? null : Math.max(e.start, blow - T.leap), blow, at, held, end,
        until: Math.min(stop, Math.max(close + 1000, ...held.map(h => h.to + 250))),
      })
    } else if (of) {
      const lived = close - e.start, died = e.owner ? deathIn(bundle, e.owner, close - 200, close + 100) : null
      const end = lived >= T.stays ? 'expired' : toRound ? 'round' : died !== null || lived < T.hold ? 'died' : 'reclaimed'
      shapes.push({ ...base, kind: 'globule', effects: [index], of, open: e.start, at: stagePoint(spotOf(e)), hold: end === 'reclaimed' ? close - T.hold : null, end, until: Math.min(stop, close + 700) })
    }
  }
  return shapes.sort((a, b) => a.from - b.from)
}
