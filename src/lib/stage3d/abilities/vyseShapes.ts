/**
 * Vyse's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.44): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "razorvine", "shear", "arcrose" and "steelgarden"), made here from the bundle's own
 * records. Checked against the page's files of f3818694 (checks/vyse_shapes_vs_page.ts there):
 *
 *   razorvine    Razorvine (Projectile_Nox_BarbedWire, the trap GameObject_Nox_BarbedWire where it lands, Patch_Nox_BarbedWire when she uses it).
 *                The bundle has no list of the floor cells the vines cover: the 3D layer works them out on the map (`vineCells`). `hurt`: each
 *                time someone in reach loses the vines' ten points at once.
 *   shear        Shear (GameObject_Nox_WallTrap at the wall she aimed at, GameObject_Nox_Wall once an enemy crossed the line). Where the line
 *                ends is the map's (`shearLine`): the bundle has the point she hit, not the wall on the other side.
 *   arcrose      Arc Rose (GameObject_Nox_StealthingTrap_Flash). The bundle has no flash of its own: she used it when her charge went while the
 *                rose was still there; who it blinded is in the bundle's blinds. `hides`: when it turns invisible, by the clock.
 *   steelgarden  Steel Garden (Gameobject_Nox_DisarmPulse): the middle is where she stands 0.4 s after the cast; `jammed` is every enemy within
 *                28 m of it as it goes off, 4.4 s later.
 *
 * `seen`: when an enemy is close enough for a hidden trap to show itself. `off`: from her death on her devices do nothing. Each shape is the
 * ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z =
 * Unreal z / 100, metres); someone's `path` is their middle, [t, x, y, z] or [t, x, y, z, yaw]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Vyse stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { flightOf, isA, roundEnd, sideOf, spotOf, wayOf, type KayoHold, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt } from './omenShapes.ts'
import { stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'
import type { TejoPath } from './tejoShapes.ts'

export type VyseSpans = Array<[number, number]>
/** Someone whose gun is jammed: with the way they face, for the vines round it. */
export interface VyseJam {
  who: string
  from: number
  to: number
  path: TejoPath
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
  launch: number
  end: number
}
export interface RazorvineShape extends ShapeBase {
  kind: 'razorvine'
  landed: number
  track: TrackRow[]
  at: Vec3
  yaw: number
  armed: number | null
  off: number | null
  used: number | null
  open: number | null
  fade: number | null
  close: number | null
  hurt: Array<{ who: string; t: number; path: KayoHold['path'] }>
  seen: VyseSpans
  how: 'used' | 'recalled' | 'destroyed' | 'round'
}
export interface ShearShape extends ShapeBase {
  kind: 'shear'
  hand: Vec3 | null
  /** The point on the wall she aimed at. */
  hit: Vec3
  /** The line's two feet: until the map has said (`shearLine`), both under or at that point. */
  at: Vec3
  far: Vec3
  /** The way the line runs when the wall itself says so (degrees, Unreal's); else the map's to say. */
  yaw: number | null
  armed: number | null
  off: number | null
  trip: number | null
  wall: number | null
  solid: number | null
  gone: number | null
  how: 'tripped' | 'recalled' | 'round'
}
export interface ArcroseShape extends ShapeBase {
  kind: 'arcrose'
  hand: Vec3 | null
  /** Where the bolt went into a wall to come out on the other side: the map's to say (`roseEntry`). */
  entry: Vec3 | null
  at: Vec3
  normal: Vec3
  live: number
  hides: number[]
  uses: Array<{ t: number; pop: number | null; blinded: KayoHold[] }>
  off: number | null
  seen: VyseSpans
  how: 'recalled' | 'destroyed' | 'round'
}
export interface SteelgardenShape extends ShapeBase {
  kind: 'steelgarden'
  at: Vec3
  yaw: number
  path: TejoPath
  centre: Vec3
  blow: number | null
  jammed: VyseJam[]
}
export type VyseShape = RazorvineShape | ShearShape | ArcroseShape | SteelgardenShape

/** Vyse's timings (ms) and sizes (m), from the game files and the raw replay of f3818694. */
export const VYSE_TIMES = {
  eye: 0.76, over: 300, tail: 800, dead: 8,
  armed: 555, press: 203, fade: 6004, patch: 6504, vines: 6.3, tall: 2.5, hurt: 10, trapSeen: 3.5, trapQuiet: 600, flight: 5000,
  line: 2003, trip: 8, solid: 407,
  live: 205, hides: 1625, again: 5108, flash: 500, blind: 60, roseSeen: 10, roseQuiet: 2000, recall: 20000, broken: 21000,
  hands: 800, middle: 400, blow: 4409, jam: 8000, reach: 28,
} as const

const CLS = {
  ball: 'Projectile_Nox_BarbedWire_C', trap: 'GameObject_Nox_BarbedWire_C', vines: 'Patch_Nox_BarbedWire_C', line: 'GameObject_Nox_WallTrap_C', wall: 'GameObject_Nox_Wall_C',
  rose: 'GameObject_Nox_StealthingTrap_Flash_2_C', pulse: 'Gameobject_Nox_DisarmPulse_C',
} as const
const RAD = Math.PI / 180
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const foesOf = (bundle: ReplayBundle, who: string | null | undefined) => { const team = bundle.players.find(p => p.subject === who)?.team; return team ? bundle.players.filter(p => p.team !== team) : [] }
const deadAt = (bundle: ReplayBundle, who: string | null | undefined, from: number, to: number) => (who ? deathIn(bundle, who, from, to) : null)
/** Someone's way with where they face. */
function turnedWay(bundle: ReplayBundle, who: string, from: number, to: number): TejoPath {
  return rowsOf(bundle, who).filter(r => r[0] >= from && r[0] <= to).map(([t, x, y, yaw, , , z]) => [t, ...stagePoint([x, y, z as number]), yaw])
}
/** Where her eyes were: the bolts start there. */
function handAt(bundle: ReplayBundle, who: string | null | undefined, t: number): Vec3 | null {
  const p = who ? trackAt(rowsOf(bundle, who), t) : null, q = p && stagePoint(p.p)
  return q && [q[0], q[1], q[2] + VYSE_TIMES.eye]
}

/** When an enemy of hers is within `metres` of what she hid. */
function spotted(bundle: ReplayBundle, owner: string | null | undefined, at: Vec3, from: number, to: number, metres: number): VyseSpans {
  const near: VyseSpans = [], spans: VyseSpans = []
  for (const p of foesOf(bundle, owner)) for (const [t, x, y, , alive, , z] of rowsOf(bundle, p.subject)) if (t >= from && t <= to && alive === 1 && far(stagePoint([x, y, z as number]), at) <= metres) near.push([t, t + 100])
  for (const [a, b] of near.sort((p, q) => p[0] - q[0])) {
    const last = spans[spans.length - 1]
    if (last && a - last[1] <= 700) last[1] = Math.max(last[1], b); else spans.push([a, b])
  }
  return spans
}
/** Her charges of `slot` that came back in [from, to], a new round's own left out. */
const backIn = (bundle: ReplayBundle, owner: string | null | undefined, slot: string, from: number, to: number) => {
  const kit = (owner && (bundle.kits as Record<string, Record<string, Array<[number, number]>>> | undefined)?.[owner]?.[slot]) || []
  return kit.some(([t, n], i) => t >= from && t <= to && n > (kit[i - 1]?.[1] ?? 0) && !bundle.rounds.some(r => Math.abs(r.buyStartMs - t) <= 500))
}
/** Whether `t` is before the round's barriers drop: she can only have taken a device back then. */
const inBuy = (bundle: ReplayBundle, t: number) => bundle.rounds.some(r => r.buyStartMs <= t && t < (r.barrierMs ?? 0))

/** Each time the vines hurt someone: ten points gone at once (fewer when that kills), of a player in reach. */
function hurtBy(bundle: ReplayBundle, at: Vec3, from: number, to: number): RazorvineShape['hurt'] {
  const T = VYSE_TIMES, hurt: RazorvineShape['hurt'] = []
  for (const { subject: who } of bundle.players) {
    let last: number | null = null
    for (const [t, hp, shield] of bundle.vitals?.[who] ?? []) {
      const sum = hp === null ? null : hp + (shield ?? 0)
      if (t > from && t < to && sum !== null && last !== null && (last - sum === T.hurt || (hp === 0 && last > 0 && last < T.hurt))) {
        const p = trackAt(rowsOf(bundle, who), t), q = p && stagePoint(p.p)
        if (q && Math.hypot(q[0] - at[0], q[1] - at[1]) <= T.vines && Math.abs(q[2] - at[2] - 1) < T.tall) hurt.push({ who, t, path: wayOf(rowsOf(bundle, who), t - 100, t + 600) })
      }
      if (sum !== null) last = sum
    }
  }
  return hurt.sort((a, b) => a.t - b.t)
}

function razorvineShape(bundle: ReplayBundle, index: number, stop: number): RazorvineShape {
  const e = bundle.effects[index], T = VYSE_TIMES, landed = e.start, end = Math.min(e.end ?? stop, stop), at = stagePoint(spotOf(e))
  let b = -1
  bundle.effects.forEach((x, i) => { if (isA(x, CLS.ball) && x.owner === e.owner && x.z !== undefined && x.start < landed && landed - x.start < T.flight && x.pop && Math.abs(x.pop[0] - landed) <= 60 && (b < 0 || x.start > bundle.effects[b].start)) b = i })
  const p = bundle.effects.findIndex(x => isA(x, CLS.vines) && x.owner === e.owner && Math.abs(x.start - end) <= 60 && Math.hypot(x.x - e.x, x.y - e.y) < 50)
  const ball: ReplayEffect | null = b < 0 ? null : bundle.effects[b], patch = p < 0 ? null : bundle.effects[p], launch = ball ? ball.start : landed, open = patch ? patch.start : null
  const close = patch ? Math.min(patch.end ?? patch.start + T.patch, stop) : null, dead = deadAt(bundle, e.owner, launch, end), armed = landed + T.armed
  return {
    kind: 'razorvine', effect: index, effects: [index, ...(b < 0 ? [] : [b]), ...(p < 0 ? [] : [p])], from: launch, until: Math.max(end, close ?? 0) + T.tail, side: sideOf(bundle, e.owner), launch, end, landed,
    track: ball ? track(flightOf(ball, landed, spotOf(e))) : [], at, yaw: e.rot?.[1] ?? 0, armed: armed < end ? armed : null, off: dead === null ? null : Math.round(dead) + T.dead,
    used: open === null ? null : open - T.press, open, fade: open === null ? null : open + T.fade, close, hurt: open === null || close === null ? [] : hurtBy(bundle, at, open, close),
    seen: spotted(bundle, e.owner, at, landed + T.trapQuiet, end, T.trapSeen),
    how: patch ? 'used' : end >= stop - T.over ? 'round' : inBuy(bundle, end) || backIn(bundle, e.owner, 'C', end - 300, end + 300) ? 'recalled' : 'destroyed',
  }
}

function shearShape(bundle: ReplayBundle, index: number, stop: number): ShearShape {
  const e = bundle.effects[index], T = VYSE_TIMES, end = Math.min(e.end ?? stop, stop), hit = stagePoint(spotOf(e))
  const w = bundle.effects.findIndex(x => isA(x, CLS.wall) && x.owner === e.owner && x.start > e.start && x.start <= end + 60 && Math.hypot(x.x - e.x, x.y - e.y) < 60)
  const wall = w < 0 ? null : bundle.effects[w], at = wall ? stagePoint(spotOf(wall)) : hit, armed = e.start + T.line, dead = deadAt(bundle, e.owner, e.start, end), gone = wall ? Math.min(wall.end ?? wall.start + 6410, stop) : null
  return {
    kind: 'shear', effect: index, effects: w < 0 ? [index] : [index, w], from: e.start, until: Math.max(end, gone ?? 0) + T.tail, side: sideOf(bundle, e.owner), launch: e.start, end, hand: handAt(bundle, e.owner, e.start), hit, at, far: at,
    yaw: wall?.rot ? (wall.rot[1] ?? 0) - 90 : null, armed: armed < end ? armed : null, off: dead === null ? null : Math.round(dead), trip: wall ? wall.start - T.trip : null, wall: wall ? wall.start : null, solid: wall ? wall.start + T.solid : null, gone,
    how: wall ? 'tripped' : end >= stop - T.over ? 'round' : 'recalled',
  }
}

function arcroseShape(bundle: ReplayBundle, index: number, stop: number): ArcroseShape {
  const e = bundle.effects[index], T = VYSE_TIMES, end = Math.min(e.end ?? stop, stop), at = stagePoint(spotOf(e)), live = e.start + T.live, pitch = (e.rot?.[0] ?? 0) * RAD, yaw = (e.rot?.[1] ?? 0) * RAD
  const kit = (e.owner && bundle.kits?.[e.owner]?.E) || [], uses: ArcroseShape['uses'] = [], rounds = bundle.rounds.map(r => r.buyStartMs)
  kit.forEach(([t, n], i) => {
    if (i === 0 || n >= kit[i - 1][1] || t <= e.start || t >= end - 30) return
    const pop = t + T.flash
    uses.push({
      t, pop: pop <= end ? pop : null,
      blinded: pop > end ? [] : Object.entries(bundle.blinds ?? {}).flatMap(([who, spans]) => spans.filter(([from]) => Math.abs(from - pop) <= T.blind).map(([from, to]) => ({ who, from, to, path: wayOf(rowsOf(bundle, who), from - 100, to + 350) }))),
    })
  })
  // It hides 1.6 s after it is placed; used before that, five seconds after that use. Once it hides, later uses show it and it hides again by itself.
  const first = uses.length && uses[0].t < live + T.hides ? uses[0].t + T.again : live + T.hides, dead = deadAt(bundle, e.owner, e.start, end)
  // (a charge is back 20 s after she took it back, 45 s after it was shot; a new round gives it sooner)
  const next = rounds.find(r => r > end) ?? Infinity, last = uses[uses.length - 1]
  const recalled = inBuy(bundle, end) || backIn(bundle, e.owner, 'E', end + T.recall - 600, Math.min(end + T.recall + 600, next)) || (!!last && end - last.t < T.recall && dead === null && next > last.t + T.recall + 1000 && backIn(bundle, e.owner, 'E', last.t + T.recall + 1000, end + T.recall + 600))
  return {
    kind: 'arcrose', effect: index, effects: [index], from: e.start, until: end + T.tail, side: sideOf(bundle, e.owner), launch: e.start, end, hand: handAt(bundle, e.owner, e.start), entry: null, at,
    normal: [Math.cos(pitch) * Math.sin(yaw), Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch)], live, hides: first < end && (dead === null || first < dead) ? [first] : [], uses, off: dead === null ? null : Math.round(dead) + T.dead,
    seen: spotted(bundle, e.owner, at, e.start + T.roseQuiet, end, T.roseSeen), how: end >= stop - T.over ? 'round' : recalled ? 'recalled' : 'destroyed',
  }
}

function steelgardenShape(bundle: ReplayBundle, index: number, stop: number): SteelgardenShape {
  const e = bundle.effects[index], T = VYSE_TIMES, launch = e.start, at = stagePoint(spotOf(e)), her = e.owner ? trackAt(rowsOf(bundle, e.owner), launch + T.middle) : null, mid = her ? stagePoint(her.p) : at, centre: Vec3 = [mid[0], mid[1], mid[2] - 1]
  const when = launch + T.blow, blow = when < Math.min(e.end ?? Infinity, stop) ? when : null, jammed: VyseJam[] = []
  if (blow !== null) for (const p of foesOf(bundle, e.owner)) {
    const q = trackAt(rowsOf(bundle, p.subject), blow)
    if (!q?.alive || far(stagePoint(q.p), centre) > T.reach) continue
    const to = Math.round(deathIn(bundle, p.subject, blow, Math.min(blow + T.jam, stop)) ?? Math.min(blow + T.jam, stop))
    jammed.push({ who: p.subject, from: blow, to, path: turnedWay(bundle, p.subject, blow - 100, to + 350) })
  }
  const end = (blow ?? when) + 200
  return {
    kind: 'steelgarden', effect: index, effects: [index], from: launch - T.hands, until: Math.max(end + 1500, ...jammed.map(j => j.to + 400)), side: sideOf(bundle, e.owner), launch, end, at, yaw: e.rot?.[1] ?? 0,
    path: e.owner ? turnedWay(bundle, e.owner, launch - T.hands, launch + T.hands) : [], centre, blow, jammed,
  }
}

/** Every Vyse ability of the match the 3D layer can draw, in time order. */
export function vyseShapes(bundle: ReplayBundle): VyseShape[] {
  const shapes: VyseShape[] = []
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined || !/_Nox_/.test(e.cls)) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity)
    if (isA(e, CLS.trap)) shapes.push(razorvineShape(bundle, index, stop))
    else if (isA(e, CLS.line)) shapes.push(shearShape(bundle, index, stop))
    else if (isA(e, CLS.rose)) shapes.push(arcroseShape(bundle, index, stop))
    else if (isA(e, CLS.pulse)) shapes.push(steelgardenShape(bundle, index, stop))
  })
  return shapes.sort((a, b) => a.from - b.from)
}
