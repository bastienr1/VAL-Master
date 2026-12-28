/**
 * Neon's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's exporter makes from the raw
 * replay (C:\Claude-tools\map-3d\export_abilities3d.py, its "fastlane", "relaybolt", "highgear" and "overdrive"), made here from the bundle's
 * own records. Checked against the page's files of dfe2c8b4 (checks/neon_shapes_vs_page.ts there):
 *
 *   fastlane    Fast Lane (GameObject_Sprinter_4_Tunnel; Projectile_Neon_C_Tunnel builds it unseen, ..._Cosmetic is the ball that is seen).
 *               The lane runs from her feet along the throw's yaw to where the builder stops, in steps of 1.25 m; the points on the floor are
 *               the 3D layer's to find on the map (neonMap.js). `blinded`: who stands in a wall (85 cm to each side of it), worked out from
 *               where they are; the bundle has no record of it.
 *   relaybolt   Relay Bolt (Projectile_Sprinter_4_GroundStrike) and its two circles (GameObject_Sprinter_Q_ElectricSphere: from the hit to
 *               the blast). `who`: everyone within the blast's 5 m and their own body, worked out too.
 *   highgear    High Gear: no actor. A run is what she has in her hands (Ability_Sprinter_E_Sprint) or a speed only it gives; a slide is her
 *               E charge going.
 *   overdrive   Overdrive: from her X cast for as long as its gun is hers. The bundle does not say when the beam is on: it is drawn where it
 *               hits someone (their health, with her aim on them), so a beam that hits nobody is not there.
 *
 * Each shape is the ally's or the enemy's (`side`), as the bundle's teams are. Points are on the stage's axes (x = Unreal y / 100, y =
 * Unreal x / 100, z = Unreal z / 100, metres); a `path` is a player's middle, [t, x, y, z]. Times are the bundle's. A bundle from before
 * 0.9.0 has no heights: it gives no shapes, and Neon stays the 2D symbols. Pure: tested under `node --test`.
 */

import type { ReplayBundle } from '../../replayBundle.ts'
import { isA, roundEnd, sideOf, spotOf, wayOf, type KayoPath, type KayoSide } from './kayoShapes.ts'
import { deathIn, rowsOf, trackAt, type Row } from './omenShapes.ts'
import { fillFlight, samplesOf, stagePoint, track, type TrackRow, type Vec3 } from './razeShapes.ts'

interface ShapeBase {
  /** The main effect's index in `bundle.effects`; -1 - the cast's index, or -1000000 - its number, for what has no effect. */
  effect: number
  /** Every effect the shape draws (their 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  /** From when to when it draws anything. */
  from: number
  until: number
  side: KayoSide
  launch: number
  at: Vec3
}
export interface NeonHold { who: string; from: number; to: number; path: KayoPath }
export interface FastLaneShape extends ShapeBase {
  kind: 'fastlane'
  /** Which way it runs (Unreal degrees) and how far (m), before the map cuts it. */
  yaw: number
  length: number
  /** The walls begin, stand, go, are gone. */
  built: number
  stands: number
  end: number
  close: number
  ball: KayoPath
  ballEnd: number
  blinded: NeonHold[]
}
export interface RelayBoltShape extends ShapeBase {
  kind: 'relaybolt'
  landed: number
  hits: Array<{ t: number; hit: Vec3; at: Vec3; blast: number; who: NeonHold[] }>
  track: TrackRow[]
}
export interface HighGearShape extends ShapeBase {
  kind: 'highgear'
  end: number
  close: number
  path: KayoPath
  slide: number | null
}
/** Her eyes and aim: [t, x, y, z, yaw, pitch], and how far the beam runs where it hits someone (else null: to the map). */
export type NeonAim = [number, number, number, number, number, number, number | null]
export interface OverdriveShape extends ShapeBase {
  kind: 'overdrive'
  end: number
  path: KayoPath
  beams: Array<{ from: number; to: number; aims: NeonAim[] }>
  hits: Array<[number, string, Vec3]>
}
export type NeonShape = FastLaneShape | RelayBoltShape | HighGearShape | OverdriveShape

/** Neon's timings (ms), sizes (cm) and speeds (cm/s), from the game files and the raw replay of dfe2c8b4. */
export const NEON_TIMES = {
  step: 125, stands: 400, laneEnd: 4400, laneGone: 6516, blindFrom: 450, blindTo: 4609, wall: 175, band: 85,
  circle: 1000, blastTail: 2700, reach: 542, concussed: 2600,
  running: 800, sliding: 617, tail: 1100, pause: 450,
  ready: 1000, longest: 30000, beamLead: 50, beamTail: 250, beamGap: 700, aim: 10, eye: 69,
} as const

const CLS = {
  lane: 'GameObject_Sprinter_4_Tunnel_C', builder: 'Projectile_Neon_C_Tunnel_C', ball: 'Projectile_Neon_C_Tunnel_Cosmetic_C',
  bolt: 'Projectile_Sprinter_4_GroundStrike_C', circle: 'GameObject_Sprinter_Q_ElectricSphere_C',
  sprint: 'Ability_Sprinter_E_Sprint_Production_C', gun: 'Gun_Sprinter_X_HeavyLightningGun_Production_C',
} as const
const NEON_AGENT = 'bb2a4828-46eb-8cd1-e765-15848195d751'
const RAD = Math.PI / 180

/** Who stands in one of the two walls, each stay: 85 cm to each side of it, while it blinds. */
function inWalls(bundle: ReplayBundle, at: Vec3, yaw: number, length: number, from: number, to: number): NeonHold[] {
  const c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD), T = NEON_TIMES, out: NeonHold[] = []
  if (to <= from) return out
  for (const p of bundle.players) {
    const rows = rowsOf(bundle, p.subject)
    let open: number | null = null
    const shut = (t: number) => { if (open !== null && t - open >= 60) out.push({ who: p.subject, from: Math.round(open), to: Math.round(t), path: wayOf(rows, open - 120, t + 400) }); open = null }
    for (let t = from; t <= to; t += 20) {
      const q = trackAt(rows, t), dx = q ? q.p[0] - at[0] : 0, dy = q ? q.p[1] - at[1] : 0, along = dx * c + dy * s, off = Math.abs(dy * c - dx * s)
      const inside = !!q?.alive && along > -30 && along < length * 100 + 30 && Math.abs(off - T.wall) < T.band && q.p[2] - at[2] < 700
      if (inside) open ??= t
      else shut(t)
    }
    shut(to)
  }
  return out.sort((a, b) => a.from - b.from)
}

function fastLaneShape(bundle: ReplayBundle, index: number, stop: number): FastLaneShape | null {
  const e = bundle.effects[index], T = NEON_TIMES, near = (cls: string) => bundle.effects.findIndex(x => isA(x, cls) && x.owner === e.owner && Math.abs(x.start - e.start) <= 60)
  const b = near(CLS.builder), o = near(CLS.ball), builder = bundle.effects[b], ball = bundle.effects[o]
  if (!builder || e.rot === undefined) return null
  const last = builder.pop ?? builder.flight?.[builder.flight.length - 1]
  if (!last) return null
  const built = builder.pop?.[0] ?? builder.end ?? last[0], length = Math.floor(Math.hypot(last[1] - e.x, last[2] - e.y) / T.step) * T.step / 100
  if (length < 1) return null
  const ballEnd = ball?.end ?? built, close = Math.min(e.end ?? built + T.laneGone, stop), spot = spotOf(e)
  return {
    kind: 'fastlane', effect: index, effects: [index, b, ...(o < 0 ? [] : [o])], from: e.start, until: close, side: sideOf(bundle, e.owner), launch: e.start, at: stagePoint(spot),
    yaw: e.rot[1], length, built, stands: built + T.stands, end: built + T.laneEnd, close,
    ball: ball ? [[ball.start, ...stagePoint(spotOf(ball))], ...samplesOf(ball, ball.start + 1, ballEnd).map(([t, p]) => [t, ...stagePoint(p)] as KayoPath[number])] : [], ballEnd,
    blinded: inWalls(bundle, spot, e.rot[1], length, built + T.blindFrom, Math.min(built + T.blindTo, close)),
  }
}

/** Everyone the blast reaches: how long, unless they die first. */
function concussedAt(bundle: ReplayBundle, at: Vec3, t: number, stop: number): NeonHold[] {
  const T = NEON_TIMES
  return t >= stop ? [] : bundle.players.flatMap(p => {
    const rows = rowsOf(bundle, p.subject), q = trackAt(rows, t)
    if (!q?.alive || Math.hypot(q.p[0] - at[0], q.p[1] - at[1]) > T.reach || Math.abs(q.p[2] - at[2] - 90) > 400) return []
    const end = Math.min(t + T.concussed, stop), to = Math.round(deathIn(bundle, p.subject, t, end) ?? end)
    return [{ who: p.subject, from: t, to, path: wayOf(rows, t - 100, to + 100) }]
  })
}

function relayBoltShape(bundle: ReplayBundle, index: number, stop: number): RelayBoltShape | null {
  const e = bundle.effects[index], T = NEON_TIMES, landed = e.pop?.[0] ?? e.end
  if (landed === null || landed <= e.start) return null
  const circles = bundle.effects.flatMap((z, i) => (isA(z, CLS.circle) && z.owner === e.owner && z.z !== undefined && z.start >= e.start && z.start <= landed + 60 ? [i] : [])).slice(0, 2)
  const samples = samplesOf(e, e.start, landed).filter(s => s[0] < landed), end: Vec3 | undefined = e.pop ? [e.pop[1], e.pop[2], e.pop[3]] : samples[samples.length - 1]?.[1]
  if (!end) return null
  if (!samples.length || samples[0][0] > e.start) samples.unshift([e.start, spotOf(e), samples[0]?.[2] ?? [0, 0, 0]])
  const way = track(fillFlight(samples, landed, end, null))
  const hits = circles.map(i => {
    const z = bundle.effects[i], spot = spotOf(z), blast = Math.min(z.end ?? z.start + T.circle, z.start + T.circle + 60), near = way.reduce((a, r) => (Math.abs(r[0] - z.start) < Math.abs(a[0] - z.start) ? r : a))
    return { t: z.start, hit: near.slice(1, 4) as Vec3, at: stagePoint(spot), blast, who: concussedAt(bundle, spot, blast, stop) }
  })
  return {
    kind: 'relaybolt', effect: index, effects: [index, ...circles], from: e.start, until: Math.min(stop, Math.max(landed, ...hits.map(h => h.blast + T.blastTail))), side: sideOf(bundle, e.owner),
    launch: e.start, at: hits[0]?.at ?? stagePoint(end), landed, hits, track: way,
  }
}

/** Her runs: [from, to] of each, from what she holds and how fast she is; and the slides, which end one. */
function runsOf(bundle: ReplayBundle, who: string, rows: Row[]): Array<{ from: number; to: number; slide: number | null }> {
  const T = NEON_TIMES, sprint = new Set(bundle.weapons.flatMap((w, i) => (isA(w, CLS.sprint) ? [i] : []))), kit = bundle.kits?.[who]?.E ?? [], slides: number[] = [], out: Array<{ from: number; to: number; slide: number | null }> = []
  kit.forEach(([t, n], i) => { if (i && n < kit[i - 1][1] && trackAt(rows, t)?.alive) slides.push(t) })
  let open: number | null = null, held = 0
  const shut = (to: number) => {
    const last = out[out.length - 1]
    // (slowed for a moment by a corner or a throw: still the same run, unless a slide ended it)
    if (open !== null && last && open - last.to <= T.pause && !slides.some(t => t >= last.to - 200 && t <= (open as number) + 100)) last.to = Math.round(to)
    else if (open !== null && to - open >= 90) out.push({ from: Math.round(open), to: Math.round(to), slide: null })
    open = null
  }
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i], ms = b[0] - a[0], far = Math.hypot(b[1] - a[1], b[2] - a[2]), fast = far / Math.max(ms, 1) * 1000, sliding = slides.some(t => b[0] > t && a[0] < t + T.sliding)
    // (faster than 25 m/s is no run: a teleport, a new round)
    const runs = b[4] === 1 && ms <= 400 && fast < 2500 && !sliding && ((b[5] !== null && sprint.has(b[5])) || fast > T.running)
    if (runs) { if (open === null) open = a[0]; held = b[0] } else shut(held)
  }
  shut(held)
  for (const t of slides) {
    const run = out.filter(r => r.from < t && r.to > t - 320 && r.slide === null).pop()
    if (run) { run.to = t; run.slide = t } else out.push({ from: t - 100, to: t, slide: t })
  }
  return out.sort((a, b) => a.from - b.from)
}

function overdriveShape(bundle: ReplayBundle, index: number): OverdriveShape | null {
  const T = NEON_TIMES, c = bundle.casts[index], rows = rowsOf(bundle, c.player), gun = bundle.weapons.findIndex(w => isA(w, CLS.gun)), stop = roundEnd(bundle, c.t), start = trackAt(rows, c.t)
  if (!start || gun < 0) return null
  const held = rows.filter(r => r[5] === gun && r[4] === 1 && r[0] >= c.t - 300 && r[0] < Math.min(c.t + T.longest, stop))
  if (!held.length) return null
  const end = Math.round(Math.min(deathIn(bundle, c.player, c.t, held[held.length - 1][0] + 200) ?? held[held.length - 1][0] + 60, stop)), team = bundle.players.find(p => p.subject === c.player)?.team
  const eyeOf = (t: number): { eye: Vec3; yaw: number; pitch: number } | null => {
    const i = rows.findIndex(r => r[0] >= t), b = rows[i], a = rows[i - 1]
    if (!a || !b || b[0] - a[0] > 400) return null
    const f = (t - a[0]) / Math.max(b[0] - a[0], 1), mix = (k: 1 | 2 | 6) => (a[k] as number) + ((b[k] as number) - (a[k] as number)) * f, turn = ((b[3] - a[3] + 540) % 360 + 360) % 360 - 180
    return { eye: [mix(1), mix(2), mix(6) + T.eye], yaw: a[3] + turn * f, pitch: (a[7] ?? 0) + ((b[7] ?? 0) - (a[7] ?? 0)) * f }
  }
  // Whose health went while she had the gun up and her aim on them.
  const hits: OverdriveShape['hits'] = [], fars: number[] = []
  for (const p of bundle.players) {
    if (p.team === team) continue
    const life = bundle.vitals?.[p.subject] ?? [], theirs = rowsOf(bundle, p.subject)
    for (let i = 0; i < life.length; i++) {
      const [t, hp, armour] = life[i], was = i ? life[i - 1][1] + life[i - 1][2] : 100
      if (t < c.t + T.ready || t > end + 30 || hp + armour >= was || !held.some(r => Math.abs(r[0] - t) <= 150)) continue
      const me = eyeOf(Math.min(t, end - 1)), them = trackAt(theirs, t - 20)
      if (!me || !them) continue
      const to: Vec3 = [them.p[0] - me.eye[0], them.p[1] - me.eye[1], them.p[2] + 40 - me.eye[2]], far = Math.hypot(...to)
      const d: Vec3 = [Math.cos(me.yaw * RAD) * Math.cos(me.pitch * RAD), Math.sin(me.yaw * RAD) * Math.cos(me.pitch * RAD), Math.sin(me.pitch * RAD)]
      const off = Math.acos(Math.min(1, (to[0] * d[0] + to[1] * d[1] + to[2] * d[2]) / Math.max(far, 1))) / RAD
      if (far > 6000 || off > Math.max(T.aim, Math.atan2(90, far) / RAD)) continue
      const along = Math.max(30, far - 30)
      hits.push([t, p.subject, stagePoint([me.eye[0] + d[0] * along, me.eye[1] + d[1] * along, me.eye[2] + d[2] * along])]); fars.push(along / 100)
    }
  }
  const order = hits.map((_, i) => i).sort((a, b) => hits[a][0] - hits[b][0]), beams: OverdriveShape['beams'] = []
  for (const i of order) {
    const from = Math.max(hits[i][0] - T.beamLead, c.t + T.ready), to = Math.min(hits[i][0] + T.beamTail, end), last = beams[beams.length - 1]
    if (last && from - last.to <= T.beamGap - T.beamTail) last.to = to; else if (to > from) beams.push({ from, to, aims: [] })
  }
  for (const b of beams) for (let t = b.from - 30; t <= b.to + 30; t += 30) {
    const me = eyeOf(t), hit = order.find(i => Math.abs(hits[i][0] - t) <= 60)
    if (me) b.aims.push([Math.round(t), ...stagePoint(me.eye), me.yaw, me.pitch, hit === undefined ? null : fars[hit]])
  }
  return {
    kind: 'overdrive', effect: -1 - index, effects: [], from: c.t, until: end + 200, side: sideOf(bundle, c.player), launch: c.t, at: stagePoint(start.p), end,
    path: wayOf(rows, c.t - 150, end + 150), beams, hits: order.map(i => hits[i]),
  }
}

/** Every Neon ability of the match the 3D layer can draw, in time order. */
export function neonShapes(bundle: ReplayBundle): NeonShape[] {
  const shapes: NeonShape[] = [], T = NEON_TIMES
  bundle.effects.forEach((e, index) => {
    if (e.z === undefined) return
    const stop = Math.min(roundEnd(bundle, e.start), bundle.match?.durationMs ?? Infinity), s = isA(e, CLS.lane) ? fastLaneShape(bundle, index, stop) : isA(e, CLS.bolt) ? relayBoltShape(bundle, index, stop) : null
    if (s) shapes.push(s)
  })
  let n = 0
  for (const p of bundle.players) {
    if (p.agentId !== NEON_AGENT) continue
    const rows = rowsOf(bundle, p.subject)
    for (const r of runsOf(bundle, p.subject, rows)) {
      const stop = roundEnd(bundle, r.from), dead = deathIn(bundle, p.subject, r.from, r.to), end = Math.min(dead ?? r.to, stop), close = Math.min(r.slide === null ? end : deathIn(bundle, p.subject, r.slide, r.slide + T.sliding) ?? r.slide + T.sliding, stop), path = wayOf(rows, r.from - 150, close + 150)
      if (path.length < 2 || end <= r.from) continue
      shapes.push({ kind: 'highgear', effect: -1000000 - n++, effects: [], from: r.from, until: Math.min(close + T.tail, stop), side: sideOf(bundle, p.subject), launch: r.from, at: path[0].slice(1) as Vec3, end, close, path, slide: r.slide })
    }
  }
  bundle.casts.forEach((c, index) => {
    if (c.slot !== 'X' || bundle.players.find(p => p.subject === c.player)?.agentId !== NEON_AGENT) return
    const s = overdriveShape(bundle, index)
    if (s) shapes.push(s)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
