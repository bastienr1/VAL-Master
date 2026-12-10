/**
 * Unit tests for Chamber's 3D shapes out of a 0.9.0 bundle (`npm test`): a small hand-made bundle with
 * Trademarks (standing to the round's end, and gone early), a slow zone, Rendezvous anchors (broken, picked up,
 * standing) with Chamber's teleports in his track, and a bundle without heights.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayPlayer, ReplayTrackSample } from '../../replayBundle.ts'
import type { Vec3 } from './razeShapes.ts'
import { CHAMBER_TIMES, chamberShapes } from './chamberShapes.ts'

const CHAMBER = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === ME }) as unknown as ReplayPlayer
const effect = (cls: string, start: number, end: number | null, at: Vec3 | [number, number], extra: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start, end, kind: 'other', agent: 'Deadeye', cls, x: at[0], y: at[1], ...(at.length === 3 ? { z: at[2] } : {}), owner: CHAMBER, ...extra,
})
/** Round 1 is decided at 90 s and round 2 starts at 100 s; the replay ends at 195 s. */
const bundleOf = (effects: ReplayEffect[], track: ReplayTrackSample[] = []) =>
  ({
    match: { durationMs: 195000 },
    players: [player(CHAMBER, 'ENEMY'), player(ME, 'ALLY')],
    effects, casts: [], kills: [],
    rounds: [{ n: 1, buyStartMs: 0, endMs: 90000 }, { n: 2, buyStartMs: 100000, endMs: 190000 }],
    tracks: { byPlayer: { [CHAMBER]: track } }, pawns: { fields: [], items: [] },
  }) as unknown as ReplayBundle
/** Chamber walking along x at y, his middle at z cm, every 100 ms from `from` to `to`. */
const walk = (from: number, to: number, x0: number, y: number, z: number): ReplayTrackSample[] =>
  Array.from({ length: Math.floor((to - from) / 100) + 1 }, (_, i) => [from + i * 100, x0 + i * 5, y, 90, 1, 14, z, 0])

test('Trademark: on the stage axes with its turn, armed 2 s after, standing to the round\'s end', () => {
  const [mark, ...rest] = chamberShapes(bundleOf([
    effect('GameObject_Deadeye_E_Trap_C', 16262, 97000, [-2305, -4655, 100], { kind: 'trap', rot: [0, 312.4, 0] }),
  ]))
  assert.equal(rest.length, 0)
  assert.equal(mark.kind, 'trademark')
  if (mark.kind !== 'trademark') return
  assert.equal(mark.side, 'enemy')
  assert.deepEqual(mark.at, [-46.55, -23.05, 1])
  assert.deepEqual(mark.rot, [0, 312.4, 0])
  assert.equal(mark.armed, 16262 + CHAMBER_TIMES.armMs)
  assert.equal(mark.gone, false)
  assert.equal(mark.close, 97000)
  assert.equal(mark.until, 97000)
})

test('Trademark: gone in a flash when it went before its round was decided; standing to the next round, or the replay\'s end, when never closed', () => {
  const [early, open, last] = chamberShapes(bundleOf([
    effect('GameObject_Deadeye_E_Trap_C', 10000, 52000, [0, 0, 100]),
    effect('GameObject_Deadeye_E_Trap_C', 20000, null, [500, 0, 100]),
    effect('GameObject_Deadeye_E_Trap_C', 150000, null, [900, 0, 100]),
  ]))
  if (early.kind !== 'trademark' || open.kind !== 'trademark' || last.kind !== 'trademark') return assert.fail('three Trademarks')
  assert.equal(early.gone, true)
  assert.equal(early.until, 52000 + CHAMBER_TIMES.goneMs)
  assert.equal(open.gone, false)
  assert.equal(open.close, 100000)
  assert.equal(last.gone, false)
  assert.equal(last.close, 195000)
})

test('Slow zone: its centre, 6 m, spreading at 24 m/s, 6 s on and 1 s fading', () => {
  const [zone] = chamberShapes(bundleOf([effect('Patch_Deadeye_E_Slow_Large_C', 50371, 57373, [1312, -5669, 300], { kind: 'slow' })]))
  if (zone.kind !== 'slowzone') return assert.fail('a slow zone')
  assert.deepEqual(zone.at, [-56.69, 13.12, 3])
  assert.equal(zone.open, 50371)
  assert.equal(zone.close, 57373)
  assert.deepEqual([zone.on, zone.fade, zone.spread, zone.radius], [6000, 1000, 24, 6])
})

test('Rendezvous: its foot 1.1 m under the actor, its range from the radius, and each teleport onto it', () => {
  // Chamber walks at x 1000..., then jumps 17 m onto the anchor at (2700, 0) at 58.0 s.
  const track = [...walk(57000, 57900, 1000, 0, 300), [58000, 2700, 10, 90, 1, 14, 512, 0], ...walk(58100, 59000, 2700, 10, 512)] as ReplayTrackSample[]
  const [anchor] = chamberShapes(bundleOf([
    effect('GameObject_Deadeye_E_Teleporter_Tether_C', 39770, 97000, [2700, 0, 512], { rot: [0, 101.9, 0], radius: 1800 }),
  ], track))
  if (anchor.kind !== 'anchor') return assert.fail('an anchor')
  assert.deepEqual(anchor.at, [0, 27, 4.02])
  assert.equal(anchor.range, 18)
  assert.equal(anchor.how, 'round')
  assert.equal(anchor.teleports.length, 1)
  assert.deepEqual(anchor.teleports[0], { t: 58000, from: [0, 10.45, 3], to: [0.1, 27, 5.12] })
})

test('Rendezvous: broken when it took a hit as it ended, picked up when it went early, no teleport for a jump elsewhere or a dead Chamber', () => {
  const track = [
    [30000, 0, 0, 0, 1, 14, 300, 0], [30100, 900, 0, 0, 1, 14, 300, 0],   // a jump, but not onto an anchor
    [31000, 3000, 0, 0, 0, null, 300, 0], [31100, 5000, 0, 0, 0, null, 300, 0],   // dead: his body is moved
  ] as ReplayTrackSample[]
  const [broken, recalled] = chamberShapes(bundleOf([
    effect('GameObject_Deadeye_E_Teleporter_Tether_C', 20000, 40000, [5000, 0, 400], { lastHit: 39990, radius: 1800 }),
    effect('GameObject_Deadeye_E_Teleporter_Tether_C', 25000, 60000, [2000, 0, 400], { radius: 1800 }),
  ], track))
  if (broken.kind !== 'anchor' || recalled.kind !== 'anchor') return assert.fail('two anchors')
  assert.equal(broken.how, 'broken')
  assert.equal(broken.until, 40000 + CHAMBER_TIMES.goneMs)
  assert.equal(recalled.how, 'recalled')
  assert.equal(recalled.until, 60000 + CHAMBER_TIMES.recallMs)
  assert.equal(broken.teleports.length, 0)
  assert.equal(recalled.teleports.length, 0)
})

test('A bundle without heights gives no shapes: Chamber stays the 2D symbols', () => {
  assert.equal(chamberShapes(bundleOf([
    effect('GameObject_Deadeye_E_Trap_C', 16262, 97000, [-2305, -4655]),
    effect('Patch_Deadeye_E_Slow_Large_C', 50371, 57373, [1312, -5669]),
    effect('GameObject_Deadeye_E_Teleporter_Tether_C', 39770, 97000, [2700, 0]),
  ])).length, 0)
})
