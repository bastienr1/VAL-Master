/**
 * Chamber's abilities in 3D, from the replay file (docs/plays-editor-v2.md §2.39): the shapes the 3D test page's
 * exporter makes from the raw replay (C:\Claude-tools\map-3d\export_abilities3d.py, its Chamber part:
 * "trademark", "slowzone", "anchor"), made here from the bundle's own records, so the app and the page draw the
 * same:
 *
 *   trademark  Trademark (GameObject_Deadeye_E_Trap): where it stands and its turn, from when to when; armed 2.0 s
 *              after it is put down (InitialArmTime); `gone` when it went before its round ended (picked up or
 *              broken: it goes in a flash).
 *   slowzone   the slow zone (Patch_Deadeye_E_Slow_Large, from a Trademark's dart or a kill with Tour De Force):
 *              its centre (about 1 m over the floor: the drawing finds the floor), from when to when; 6 m, spreading
 *              at 24 m/s, 6.0 s on, then 1.0 s fading.
 *   anchor     Rendezvous (GameObject_Deadeye_E_Teleporter_Tether): its foot (the actor 1.1 m over it) and turn,
 *              from when to when, its range (the replay's radius, 18 m), how it went (`broken` when it took a hit as
 *              it ended, `recalled` when it went before its round ended, `round` otherwise), and each teleport onto
 *              it: Chamber's middle before and after a jump of more than 3 m in one track sample, landing on it.
 *
 * The page reads how an anchor went from its two multicast events (MulticastRecallTeleport,
 * MulticastOnAnchorDestroyed), which the bundle does not keep: here a broken anchor is one that took damage as it
 * ended (`lastHit`). In the Ascent match that finds 3 of the page's 4 (one broken anchor took no hit the replay
 * kept, and shows as picked up). Each shape is the ally's or the enemy's (`side`), as the bundle's teams are
 * (relative to its player). Points are on the stage's axes (x = Unreal y / 100, y = Unreal x / 100, z = Unreal
 * z / 100); turns stay Unreal's [pitch, yaw, roll] in degrees. A bundle from before 0.9.0 gives no shapes.
 * Pure: tested under `node --test`.
 */

import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { stagePoint, type Vec3 } from './razeShapes.ts'

export type ChamberSide = 'ally' | 'enemy'
export type Turn = [number, number, number]

interface ShapeBase {
  /** The effect's index in `bundle.effects`. */
  effect: number
  /** Every effect the shape draws (its 2D symbols are not drawn while the 3D layer draws it). */
  effects: number[]
  from: number
  until: number
  side: ChamberSide
}
export interface TrademarkShape extends ShapeBase {
  kind: 'trademark'
  at: Vec3
  rot: Turn
  open: number
  armed: number
  close: number
  /** Went before its round ended (picked up or broken): it goes in a flash. */
  gone: boolean
}
export interface SlowZoneShape extends ShapeBase {
  kind: 'slowzone'
  at: Vec3
  open: number
  close: number
  /** How long it is on, then how long it fades (ms). */
  on: number
  fade: number
  /** How fast its edge spreads (m/s), and its radius (m). */
  spread: number
  radius: number
}
export interface Teleport {
  /** The first track sample after the jump. */
  t: number
  /** Chamber's middle before and after. */
  from: Vec3
  to: Vec3
}
export interface AnchorShape extends ShapeBase {
  kind: 'anchor'
  /** Its foot on the floor (the actor stands 1.1 m over it). */
  at: Vec3
  rot: Turn
  open: number
  close: number
  how: 'recalled' | 'broken' | 'round'
  /** How far Chamber can teleport to it from (m). */
  range: number
  teleports: Teleport[]
}
export type ChamberShape = TrademarkShape | SlowZoneShape | AnchorShape

/** The game's numbers the shapes carry (the 3D page's CHAMBER and Patch_Deadeye_E_Slow_Large). */
export const CHAMBER_TIMES = { armMs: 2000, goneMs: 450, recallMs: 350, slowOnMs: 6000, slowFadeMs: 1000, slowSpread: 24, slowRadius: 6, range: 18 } as const
/** How far the anchor's actor stands over its foot (cm). */
const ANCHOR_FOOT_CM = 110
/** A Trademark or an anchor gone this long before its round was decided went early (ms). */
const EARLY_MS = 1000
/** A jump onto the anchor: more than this far in one track sample (cm), at most this long (ms), landing this near it (cm). */
const JUMP = { cm: 300, ms: 400, near: 200 } as const

const CLS = {
  trap: 'GameObject_Deadeye_E_Trap_C',
  slow: 'Patch_Deadeye_E_Slow_Large_C',
  anchor: 'GameObject_Deadeye_E_Teleporter_Tether_C',
} as const
const isA = (thing: { cls: string }, cls: string) => thing.cls === cls || thing.cls.endsWith(`.${cls}`)

function sideOf(bundle: ReplayBundle, subject: string | null): ChamberSide {
  return bundle.players.find(p => p.subject === subject)?.team === 'ENEMY' ? 'enemy' : 'ally'
}
/** The round that holds `t`: when it was decided, and when the next one starts (Infinity for the last). */
function roundOf(bundle: ReplayBundle, t: number): { decided: number; next: number } {
  const rounds = [...(bundle.rounds ?? [])].sort((a, b) => a.buyStartMs - b.buyStartMs)
  let i = rounds.length - 1
  while (i > 0 && rounds[i].buyStartMs > t) i--
  const next = rounds[i + 1]?.buyStartMs ?? Infinity
  return { decided: rounds[i]?.endMs ?? next, next }
}
const turnOf = (e: ReplayEffect): Turn => (e.rot ? [e.rot[0], e.rot[1], e.rot[2]] : [0, 0, 0])
/** Where an effect ends: its own end, or its round's (the next round's start; the replay's end after the last round). */
const endOf = (bundle: ReplayBundle, e: ReplayEffect) => {
  if (e.end !== null) return e.end
  const { next } = roundOf(bundle, e.start)
  if (Number.isFinite(next)) return next
  const length = bundle.match?.durationMs
  return Number.isFinite(length) && length > e.start ? length : e.start + 120000
}
const wentEarly = (bundle: ReplayBundle, e: ReplayEffect) => e.end !== null && e.end < roundOf(bundle, e.start).decided - EARLY_MS

function trademarkShape(bundle: ReplayBundle, index: number): TrademarkShape | null {
  const trap = bundle.effects[index]
  if (trap.z === undefined) return null
  const close = endOf(bundle, trap), gone = wentEarly(bundle, trap)
  return {
    kind: 'trademark', side: sideOf(bundle, trap.owner), effect: index, effects: [index],
    from: trap.start, until: close + (gone ? CHAMBER_TIMES.goneMs : 0),
    at: stagePoint([trap.x, trap.y, trap.z]), rot: turnOf(trap),
    open: trap.start, armed: trap.start + CHAMBER_TIMES.armMs, close, gone,
  }
}

function slowZoneShape(bundle: ReplayBundle, index: number): SlowZoneShape | null {
  const zone = bundle.effects[index]
  if (zone.z === undefined) return null
  const close = zone.end ?? zone.start + CHAMBER_TIMES.slowOnMs + CHAMBER_TIMES.slowFadeMs
  return {
    kind: 'slowzone', side: sideOf(bundle, zone.owner), effect: index, effects: [index],
    from: zone.start, until: close, at: stagePoint([zone.x, zone.y, zone.z]), open: zone.start, close,
    on: CHAMBER_TIMES.slowOnMs, fade: CHAMBER_TIMES.slowFadeMs, spread: CHAMBER_TIMES.slowSpread, radius: CHAMBER_TIMES.slowRadius,
  }
}

/** Chamber's jumps onto the anchor while it stood, from his track (the page reads them from the movement table). */
function teleportsOnto(bundle: ReplayBundle, anchor: ReplayEffect, close: number): Teleport[] {
  const rows = anchor.owner ? bundle.tracks?.byPlayer?.[anchor.owner] ?? [] : []
  const out: Teleport[] = []
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i]
    if (b[0] < anchor.start || b[0] > close) continue
    if (b[0] - a[0] > JUMP.ms || !a[4] || !b[4] || a[6] === undefined || b[6] === undefined) continue
    if (Math.hypot(b[1] - a[1], b[2] - a[2]) <= JUMP.cm || Math.hypot(b[1] - anchor.x, b[2] - anchor.y) >= JUMP.near) continue
    out.push({ t: b[0], from: stagePoint([a[1], a[2], a[6]]), to: stagePoint([b[1], b[2], b[6]]) })
  }
  return out
}

function anchorShape(bundle: ReplayBundle, index: number): AnchorShape | null {
  const anchor = bundle.effects[index]
  if (anchor.z === undefined) return null
  const close = endOf(bundle, anchor)
  const how: AnchorShape['how'] =
    anchor.lastHit !== undefined && anchor.lastHit >= close - 100 ? 'broken' : wentEarly(bundle, anchor) ? 'recalled' : 'round'
  return {
    kind: 'anchor', side: sideOf(bundle, anchor.owner), effect: index, effects: [index],
    from: anchor.start, until: close + (how === 'broken' ? CHAMBER_TIMES.goneMs : how === 'recalled' ? CHAMBER_TIMES.recallMs : 0),
    at: stagePoint([anchor.x, anchor.y, anchor.z - ANCHOR_FOOT_CM]), rot: turnOf(anchor), open: anchor.start, close, how,
    range: anchor.radius ? anchor.radius / 100 : CHAMBER_TIMES.range,
    teleports: teleportsOnto(bundle, anchor, close),
  }
}

/** Every Trademark, slow zone and Rendezvous anchor of the match the 3D layer can draw, in time order. */
export function chamberShapes(bundle: ReplayBundle): ChamberShape[] {
  const shapes: ChamberShape[] = []
  bundle.effects.forEach((effect, index) => {
    let shape: ChamberShape | null = null
    if (isA(effect, CLS.trap)) shape = trademarkShape(bundle, index)
    else if (isA(effect, CLS.slow)) shape = slowZoneShape(bundle, index)
    else if (isA(effect, CLS.anchor)) shape = anchorShape(bundle, index)
    if (shape) shapes.push(shape)
  })
  return shapes.sort((a, b) => a.from - b.from)
}
