/**
 * Fade's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "haunt", "seize",
 * "prowler" and "nightfall"), made here from the bundle's own records (reducer 0.9.0: heights, `flight`, the
 * pawns' samples, `blinds`, `allReveals`, the players' tracks). The page reads most of Fade from the effects the
 * replay names (FXC_...); the bundle keeps the actors, so the moments they mark are found from the actors and
 * the game's own timings, checked against the page's files of 2c2bf382 (all 24 Haunts, 14 Seizes, 29 Prowlers,
 * 2 Nightfalls):
 *
 *   haunt      Haunt (Projectile_E_BountyHunter_Divebomb): its flight to the floor; the eye
 *              (GameObject_BountyHunter_E_LoSReveal_Source_Reactivate) opens 492 ms after it lands (the portal),
 *              3.32 m above the floor, and looks for 1.5 s: shorter, it was shot. Pressed again in flight, it
 *              drops: its sideways speed goes to nothing and it falls (gravity ×9), the drop's time from the
 *              first sample after it. Who it showed: `allReveals` from the Haunt while it looked (the game holds
 *              each 0.7 s after; the shape's `to` is without it); each gets the Terror Trail for 12 s.
 *   seize      Seize (Projectile_Q_BountyHunter_TetherGrenade_SphereExpansion): its flight (and drop) to where it
 *              lands; the zone (GameObject_Q_BountyHunter_Tether_SphereExpansion) grows 0.7 s, and with no one in
 *              it ends at +891 ms; with someone, it holds 5.2 s. Who it held: the other team's living players
 *              within its scan (6.58 m) as it finished growing, else the nearest.
 *   prowler    Prowler (Pawn_BountyHunter_4_WolfHound): its run from the pawn's samples (ten a second, filled in
 *              every 10 ms through a curve). Shot, its last hit (`lastHit`) is its end; else, ended within 2.5 m
 *              of one of the other team, it bit them (148 ms before its end, its leap 602 ms before that), and
 *              they are nearsighted 2.75 s (the bundle's `blinds` keep flashes only); else it ran out.
 *   nightfall  Nightfall (GameObject_BountyHunter_X_WaveForm): where it starts and its turn; ten boxes 4 m deep,
 *              20 m wide and ±9 m high go off one after another along it (from 425 ms, every 325 ms); each of the
 *              other team inside one as it goes off is hit, with a Terror Trail for 8 s.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are (relative to its player). Points
 * are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal z / 100, metres); a `path` is a
 * player's middle, [t, x, y, z]. A bundle from before 0.9.0 has no flights or heights: it gives no shapes, and
 * Fade stays the 2D symbols on the floor. Pure: no DOM, tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { fillFlight, samplesOf, stagePoint, track, type Sample, type TrackRow, type Vec3 } from './razeShapes.ts'

export type FadeSide = 'ally' | 'enemy'
/** A player's middle over time, [t, x, y, z] on the stage's axes. */
export type FadePath = Array<[number, number, number, number]>

/** One of the other team that an ability of Fade's showed, held or hit, and their way meanwhile. */
export interface FadeMark {
  who: string
  from: number
  to: number
  path: FadePath
}

interface ShapeBase {
  /** The main effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: FadeSide
}
export interface HauntShape extends ShapeBase {
  kind: 'haunt'
  launch: number
  /** When Fade dropped it in flight, or null. */
  drop: number | null
  /** When it reached the floor (the portal), the eye's opening, and the eye's end. */
  landed: number
  up: number
  close: number
  how: 'timeout' | 'shot' | 'round'
  floor: Vec3
  eye: Vec3
  revealed: FadeMark[]
  trails: FadeMark[]
  track: TrackRow[]
  samples: number
}
export interface SeizeShape extends ShapeBase {
  kind: 'seize'
  launch: number
  drop: number | null
  landed: number
  at: Vec3
  /** The zone's end: +891 ms with no one caught, else when the chains go. */
  close: number
  caught: FadeMark[]
  track: TrackRow[]
  samples: number
}
export interface ProwlerShape extends ShapeBase {
  kind: 'prowler'
  open: number
  close: number
  how: 'bite' | 'shot' | 'gone'
  leap: number | null
  bite: number | null
  end: Vec3
  /** The enemy it bit, nearsighted for 2.75 s. */
  blind: FadeMark | null
  track: TrackRow[]
}
export interface NightfallShape extends ShapeBase {
  kind: 'nightfall'
  at: Vec3
  rot: [number, number, number]
  open: number
  close: number
  hits: FadeMark[]
}
export type FadeShape = HauntShape | SeizeShape | ProwlerShape | NightfallShape

/** Fade's timings (ms) and sizes (m), from the game files and the page's files of 2c2bf382. */
export const FADE_TIMES = {
  hauntRise: 492, hauntLook: 1500, hauntEyeUp: 3.32, hauntTrail: 12000, hauntTail: 700,
  seizeFizzle: 891, seizeGrow: 700, seizeScan: 6.58, seizeHold: 5204,
  prowlerBite: 148, prowlerLeap: 750, prowlerReach: 2.5, nearsight: 2750, prowlerEnd: 1300,
  nightfallFirst: 425, nightfallStep: 325, nightfallZones: 10, nightfallDepth: 4, nightfallHalfWide: 10, nightfallHalfHigh: 9,
  nightfallTrail: 8000, nightfallStain: 5200,
} as const

const CLS = {
  haunt: 'Projectile_E_BountyHunter_Divebomb_C',
  eye: 'GameObject_BountyHunter_E_LoSReveal_Source_Reactivate_C',
  seize: 'Projectile_Q_BountyHunter_TetherGrenade_SphereExpansion_C',
  zone: 'GameObject_Q_BountyHunter_Tether_SphereExpansion_C',
  prowler: 'Pawn_BountyHunter_4_WolfHound_C',
  nightfall: 'GameObject_BountyHunter_X_WaveForm_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)
const DEG = Math.PI / 180
const round4 = (v: number) => Math.round(v * 1e4) / 1e4

const sideOf = (bundle: ReplayBundle, owner: string | null): FadeSide =>
  bundle.players.find(p => p.subject === owner)?.team === 'ENEMY' ? 'enemy' : 'ally'
/** The players of the other team than `owner`'s. */
const othersOf = (bundle: ReplayBundle, owner: string | null) => {
  const team = bundle.players.find(p => p.subject === owner)?.team
  return bundle.players.filter(p => p.subject !== owner && p.team !== team).map(p => p.subject)
}

/** Where a player's middle is, from their track: [t, x, y, z] on the stage's axes, from `from` to `to`. */
function pathOf(bundle: ReplayBundle, subject: string, from: number, to: number): FadePath {
  const path: FadePath = []
  for (const row of bundle.tracks.byPlayer[subject] ?? []) {
    const [t, x, y, , , , z] = row
    if (z === undefined || t < from || t > to) continue
    path.push([t, ...stagePoint([x, y, z])])
  }
  return path
}
/** A player's middle at `t` (cm, Unreal axes) and whether they are alive then, or null with no track there. */
function playerAt(bundle: ReplayBundle, subject: string, t: number): { p: Vec3; alive: boolean } | null {
  const rows = bundle.tracks.byPlayer[subject]
  if (!rows?.length || t < rows[0][0] || t > rows[rows.length - 1][0]) return null
  let lo = 0, hi = rows.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid }
  const a = rows[lo], b = rows[hi]
  if (a[6] === undefined || b[6] === undefined) return null
  if (b[0] - a[0] > 1000) return null
  const f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0
  return { p: [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[6] + (b[6] - a[6]) * f], alive: a[4] === 1 && b[4] === 1 }
}

/**
 * When Fade dropped a thrown orb (Haunt, Seize), or null: the first sample with no sideways speed after one
 * with it, before it landed. From there it falls from rest, so its fall speed then gives the drop's time; the
 * fall's own gravity comes from the next sample.
 */
function dropOf(samples: Sample[], landed: number): number | null {
  for (let i = 1; i < samples.length; i++) {
    const [t, , v] = samples[i], [t0, , v0] = samples[i - 1]
    if (t > landed) break
    if (Math.hypot(v[0], v[1]) >= 1 || Math.hypot(v0[0], v0[1]) < 50) continue
    // Dropped just over the floor, it has bounced up again by the next sample: the drop was soon after the last.
    if (v[2] > 0) return Math.min(t0 + 10, t)
    const next = samples[i + 1]
    let fall = 6700   // cm/s² once dropped: about nine times its flight's gravity
    if (next && next[0] > t && Math.hypot(next[2][0], next[2][1]) < 1 && next[2][2] < v[2]) fall = (v[2] - next[2][2]) / ((next[0] - t) / 1000)
    const drop = t + (v[2] / fall) * 1000
    return Math.round(Math.min(Math.max(drop, t0), t))
  }
  return null
}

/**
 * A thrown orb's flight to `landed`, ending at `landAt` (cm): its samples filled in every 10 ms. Dropped, its last
 * sample is where it first meets the floor (the replay records the bounce), and it lies there: a Seize's zone is
 * set lower than that, so with `onFloor` the orb ends at its last sample's height when that is above `landAt`.
 */
function flightOf(orb: ReplayEffect, landed: number, landAt: Vec3, onFloor = false): { rows: TrackRow[]; samples: number } {
  const samples = samplesOf(orb, orb.start, orb.end ?? landed)
  const spawn: Vec3 = [orb.x, orb.y, orb.z ?? 0]
  const legs: Sample[] = [[orb.start, spawn, samples.length ? samples[0][2] : [0, 0, 0]], ...samples.filter(s => s[0] > orb.start && s[0] < landed)]
  const last = legs[legs.length - 1]
  let end = landAt
  if (onFloor && legs.length > 1 && Math.hypot(last[2][0], last[2][1]) < 1 && landed - last[0] < 200 && last[1][2] > landAt[2]) end = [landAt[0], landAt[1], last[1][2]]
  return { rows: track(fillFlight(legs, landed, end, [0, 0, 0])), samples: samples.length }
}

/** Haunt: the exporter's "haunt", from the projectile, the eye's actor and `allReveals`. */
function hauntShape(bundle: ReplayBundle, index: number): HauntShape | null {
  const orb = bundle.effects[index]
  if (orb.end === null || orb.z === undefined) return null
  let eyeIndex = -1
  bundle.effects.forEach((e, i) => {
    if (!isA(e, CLS.eye) || e.owner !== orb.owner || e.z === undefined || e.start < orb.start || e.start > (orb.end ?? 0) + 600) return
    if (eyeIndex < 0 || Math.abs(e.start - (orb.end ?? 0)) < Math.abs(bundle.effects[eyeIndex].start - (orb.end ?? 0))) eyeIndex = i
  })
  if (eyeIndex < 0) return null
  const eyeActor = bundle.effects[eyeIndex]
  const up = eyeActor.start, landed = Math.max(orb.start, up - FADE_TIMES.hauntRise)
  const eyeCm: Vec3 = [eyeActor.x, eyeActor.y, eyeActor.z ?? 0], floorCm: Vec3 = [eyeCm[0], eyeCm[1], eyeCm[2] - FADE_TIMES.hauntEyeUp * 100]
  const close = eyeActor.end ?? roundEndAfter(bundle, up)
  const how = eyeActor.end === null ? 'round' : close - up >= FADE_TIMES.hauntLook - 10 ? 'timeout' : 'shot'
  const samples = samplesOf(orb, orb.start, orb.end)
  const { rows, samples: n } = flightOf(orb, landed, floorCm)
  const revealed: FadeMark[] = [], trails: FadeMark[] = []
  for (const who of othersOf(bundle, orb.owner)) {
    for (const [start, end, source] of bundle.allReveals?.[who] ?? []) {
      // The eye shows them from about 336 ms after it opens.
      if (source !== 'haunt' || start < up + 250 || start > close + 150) continue
      const to = Math.max(start, end - FADE_TIMES.hauntTail)
      revealed.push({ who, from: start, to, path: pathOf(bundle, who, start - 100, to + FADE_TIMES.hauntTail + 200) })
      trails.push({ who, from: start, to: start + FADE_TIMES.hauntTrail, path: pathOf(bundle, who, start - 100, start + FADE_TIMES.hauntTrail + 1100) })
      break
    }
  }
  const until = Math.max(close + 800, landed + 500 + 4000, ...trails.map(r => r.to + 1000), ...revealed.map(r => r.to + FADE_TIMES.hauntTail))
  return {
    kind: 'haunt', effect: index, effects: [index, eyeIndex], from: orb.start, until, side: sideOf(bundle, orb.owner),
    launch: orb.start, drop: dropOf(samples, landed), landed, up, close, how, floor: stagePoint(floorCm), eye: stagePoint(eyeCm),
    revealed, trails, track: rows, samples: n,
  }
}

/** Seize: the exporter's "seize", from the projectile, the zone's actor and the players' tracks. */
function seizeShape(bundle: ReplayBundle, index: number): SeizeShape | null {
  const orb = bundle.effects[index]
  if (orb.end === null || orb.z === undefined) return null
  let zoneIndex = -1
  bundle.effects.forEach((e, i) => {
    if (!isA(e, CLS.zone) || e.owner !== orb.owner || e.z === undefined || Math.abs(e.start - (orb.end ?? 0)) > 60) return
    if (zoneIndex < 0 || Math.abs(e.start - (orb.end ?? 0)) < Math.abs(bundle.effects[zoneIndex].start - (orb.end ?? 0))) zoneIndex = i
  })
  const zone = zoneIndex >= 0 ? bundle.effects[zoneIndex] : null
  const landed = zone ? zone.start : orb.end
  const atCm: Vec3 = zone ? [zone.x, zone.y, zone.z ?? 0] : (() => {
    const s = samplesOf(orb, orb.start, orb.end)
    return s.length ? s[s.length - 1][1] : [orb.x, orb.y, orb.z ?? 0]
  })()
  const zoneEnd = zone?.end ?? landed + FADE_TIMES.seizeFizzle
  const held = zoneEnd - landed > FADE_TIMES.seizeFizzle + 300
  const caught: FadeMark[] = []
  if (held) {
    const at = landed + FADE_TIMES.seizeGrow
    const near: Array<{ who: string; d: number }> = []
    for (const who of othersOf(bundle, orb.owner)) {
      const now = playerAt(bundle, who, at)
      if (!now || !now.alive) continue
      near.push({ who, d: Math.hypot(now.p[0] - atCm[0], now.p[1] - atCm[1]) / 100 + (Math.abs(now.p[2] - atCm[2]) > 400 ? 99 : 0) })
    }
    near.sort((a, b) => a.d - b.d)
    const inside = near.filter(n => n.d <= FADE_TIMES.seizeScan)
    for (const { who } of inside.length ? inside : near.slice(0, 1).filter(n => n.d < 12)) {
      caught.push({ who, from: landed + FADE_TIMES.seizeFizzle, to: zoneEnd, path: pathOf(bundle, who, at - 100, zoneEnd + 400) })
    }
  }
  const close = held ? zoneEnd : landed + FADE_TIMES.seizeFizzle
  const samples = samplesOf(orb, orb.start, orb.end)
  const { rows, samples: n } = flightOf(orb, landed, atCm, true)
  const effects = [index]
  if (zoneIndex >= 0) effects.push(zoneIndex)
  return {
    kind: 'seize', effect: index, effects, from: orb.start, until: Math.max(close + 900, landed + 1600), side: sideOf(bundle, orb.owner),
    launch: orb.start, drop: dropOf(samples, landed), landed, at: stagePoint(atCm), close, caught, track: rows, samples: n,
  }
}

/** The pawn's run every 10 ms through its samples (a centripetal curve), facing its yaw (as the page does: it faces where Fade drives it, even stopped). */
function runOf(points: Array<[number, Vec3, number]>): TrackRow[] {
  const rows: TrackRow[] = []
  if (!points.length) return rows
  const at = (i: number) => points[Math.min(Math.max(i, 0), points.length - 1)]
  const knot = (a: Vec3, b: Vec3) => Math.max(Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])), 1e-3)
  const pointAt = (i: number, s: number): Vec3 => {
    const p0 = at(i - 1)[1], p1 = at(i)[1], p2 = at(i + 1)[1], p3 = at(i + 2)[1]
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3), u = t1 + (t2 - t1) * s
    const mix = (a: Vec3, b: Vec3, ta: number, tb: number): Vec3 => {
      const f = tb > ta ? (u - ta) / (tb - ta) : 0
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
    }
    const a1 = mix(p0, p1, 0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3)
    return mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2)
  }
  const push = (t: number, p: Vec3, yaw: number) => {
    const s = stagePoint(p)
    rows.push([t, s[0], s[1], s[2], round4(Math.sin(yaw * DEG)), round4(Math.cos(yaw * DEG)), 0])
  }
  for (let i = 0; i + 1 < points.length; i++) {
    const [t0, , yaw0] = points[i], [t1, , yaw1] = points[i + 1]
    if (t1 <= t0) continue
    const turn = ((yaw1 - yaw0 + 540) % 360) - 180
    for (let t = t0; t < t1; t += 10) {
      const s = (t - t0) / (t1 - t0)
      push(t, pointAt(i, s), yaw0 + turn * s)
    }
  }
  const last = points[points.length - 1]
  push(last[0], last[1], last[2])
  return rows
}

/** Prowler: the exporter's "prowler", from the pawn's samples and the bitten enemy's nearsight (`blinds`). */
function prowlerShape(bundle: ReplayBundle, index: number): ProwlerShape | null {
  const e = bundle.effects[index]
  let pawn = null
  for (const p of bundle.pawns.items) {
    if (!isA(p, CLS.prowler) || p.owner !== e.owner || p.to < e.start || p.from > (e.end ?? Infinity)) continue
    if (!pawn || Math.abs(p.from - e.start) < Math.abs(pawn.from - e.start)) pawn = p
  }
  if (!pawn) return null
  const close = e.end ?? pawn.to
  const points: Array<[number, Vec3, number]> = []
  for (const [t, x, y, yaw, z] of pawn.samples) {
    if (z === undefined || t > close) continue
    if (points.length && points[points.length - 1][0] >= t) continue
    points.push([t, [x, y, z], yaw])
  }
  if (points.length < 2) return null
  const rows = runOf(points)
  const endCm = points[points.length - 1][1]
  // Shot: its last hit is its end. Else the bite: the nearest of the other team alive within reach as it bit.
  const shot = e.lastHit !== undefined && Math.abs(e.lastHit - close) <= 30
  let blind: FadeMark | null = null
  if (!shot) {
    const bit = close - FADE_TIMES.prowlerBite
    let bestD: number = FADE_TIMES.prowlerReach
    for (const who of othersOf(bundle, e.owner)) {
      const now = playerAt(bundle, who, bit)
      if (!now || !now.alive || Math.abs(now.p[2] - endCm[2]) > 200) continue
      const d = Math.hypot(now.p[0] - endCm[0], now.p[1] - endCm[1]) / 100
      if (d <= bestD) {
        bestD = d
        blind = { who, from: bit, to: bit + FADE_TIMES.nearsight, path: pathOf(bundle, who, bit - 100, bit + FADE_TIMES.nearsight + 900) }
      }
    }
  }
  const bite = blind ? blind.from : null
  return {
    kind: 'prowler', effect: index, effects: [index], from: e.start,
    until: close + FADE_TIMES.prowlerEnd + (blind ? FADE_TIMES.nearsight + 850 : 0), side: sideOf(bundle, e.owner),
    open: e.start, close, how: shot ? 'shot' : blind ? 'bite' : 'gone', leap: bite !== null ? close - FADE_TIMES.prowlerLeap : null, bite,
    end: stagePoint(endCm), blind, track: rows,
  }
}

/** Nightfall: the exporter's "nightfall", its hits found from the players' tracks as each of its boxes goes off. */
function nightfallShape(bundle: ReplayBundle, index: number): NightfallShape | null {
  const e = bundle.effects[index]
  if (e.z === undefined) return null
  const rot: [number, number, number] = e.rot ?? [0, 0, 0]
  const yaw = rot[1] * DEG, fwd = [Math.cos(yaw), Math.sin(yaw)], across = [-Math.sin(yaw), Math.cos(yaw)]
  const T = FADE_TIMES
  const hits: FadeMark[] = []
  for (const who of othersOf(bundle, e.owner)) {
    for (let k = 0; k < T.nightfallZones; k++) {
      const t = e.start + T.nightfallFirst + T.nightfallStep * k
      const now = playerAt(bundle, who, t)
      if (!now || !now.alive) continue
      const dx = now.p[0] - e.x, dy = now.p[1] - e.y, along = (dx * fwd[0] + dy * fwd[1]) / 100, side = (dx * across[0] + dy * across[1]) / 100
      if (along < T.nightfallDepth * k || along >= T.nightfallDepth * (k + 1) || Math.abs(side) > T.nightfallHalfWide || Math.abs(now.p[2] - e.z) / 100 > T.nightfallHalfHigh) continue
      hits.push({ who, from: t, to: t + T.nightfallTrail, path: pathOf(bundle, who, t - 100, t + T.nightfallTrail + 1100) })
      break
    }
  }
  const close = e.end ?? e.start + T.nightfallStain
  return {
    kind: 'nightfall', effect: index, effects: [index], from: e.start,
    until: Math.max(e.start + T.nightfallStain + 200, ...hits.map(h => h.to + 1000)), side: sideOf(bundle, e.owner),
    at: stagePoint([e.x, e.y, e.z]), rot, open: e.start, close, hits,
  }
}

/** The end of the round `t` falls in, or `t` + 100 s with no round there. */
function roundEndAfter(bundle: ReplayBundle, t: number): number {
  const end = bundle.rounds.find(r => r.endMs !== null && r.endMs >= t)?.endMs
  return end ?? t + 100000
}

/** Every Haunt, Seize, Prowler and Nightfall of the match the 3D layer can draw, in time order. */
export function fadeShapes(bundle: ReplayBundle): FadeShape[] {
  const shapes: FadeShape[] = []
  bundle.effects.forEach((e, index) => {
    const shape = isA(e, CLS.haunt) ? hauntShape(bundle, index)
      : isA(e, CLS.seize) ? seizeShape(bundle, index)
        : isA(e, CLS.prowler) ? prowlerShape(bundle, index)
          : isA(e, CLS.nightfall) ? nightfallShape(bundle, index)
            : null
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
