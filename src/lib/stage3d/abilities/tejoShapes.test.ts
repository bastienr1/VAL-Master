/**
 * Unit tests for Tejo's abilities in 3D out of a 0.9.x bundle (`npm test`): a drone set off with who its pulse reaches and who a wall keeps from
 * it, one shot and one out of time, a grenade that bounces with who it concusses, a rocket, a strip with its steps' heights, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { tejoShapes, type ArmageddonShape, type DeliveryShape, type SalvoShape, type StealthDroneShape } from './tejoShapes.ts'
import { inSight, stepHeights } from './tejoMap.js'

const TEJO = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000002', FOE = 'bbbbbbbb-0000-0000-0000-000000000003'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second, standing at [x, y]. */
const stands = (from: number, to: number, x: number, y: number, dead = Infinity): Rows => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => { const t = from + i * 100; return [t, x, y, 0, t < dead ? 1 : 0, null, 190, 0] })
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: TEJO, team: 'ALLY', agentId: 't' }, { subject: MATE, team: 'ALLY', agentId: 'x' }, { subject: FOE, team: 'ENEMY', agentId: 'y' }], effects: [], casts: [], kills: [], weapons: [],
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Cashew', cls, x, y, z: 200, owner: TEJO, ...more }) as unknown as ReplayEffect

test('a drone set off: its way, its pulse, who it reaches', () => {
  const b = bundleOf({
    effects: [effect('Pawn_Cashew_4_Spider_LockOn_C', 10000, 14000, 0, 0, { rot: [0, 90, 0] }), effect('GameObject_Cashew_4_SonarPing_C', 14000, 19700, 1000, 0)],
    pawns: { items: [{ cls: 'Pawn_Cashew_4_Spider_LockOn_C', owner: TEJO, from: 10050, to: 13950, samples: [[10050, 0, 0, 90, 200, 0], [13950, 1000, 0, 90, 200, 0]] }] },
    kills: [{ t: 16000, round: 1, killer: TEJO, victim: FOE }],
  }, { [FOE]: stands(10000, 16000, 1000, 800), [MATE]: stands(10000, 30000, 1000, 100) })
  const [s] = tejoShapes(b) as StealthDroneShape[]
  assert.deepEqual([s.kind, s.side, s.effects, s.set, s.end, s.how, s.at], ['stealthdrone', 'ally', [0, 1], 13595, 14000, 'pulse', [0, 10, 2]])
  assert.deepEqual([s.path[0], s.path.length], [[10000, 0, 0, 2, 90], 3])
  // 8 m away less the 65 cm it reaches ahead, at 16 m in 665 ms; until their death.
  assert.deepEqual(s.suppressed.map(h => [h.who, h.from, h.to]), [[FOE, 14310, 16000]])
})

test('a wall in between keeps the pulse off', () => {
  const hold = { from: 100, path: [[100, 0, 10, 2]] }
  assert.equal(inSight(() => null, [0, 0, 2], hold), true)
  assert.equal(inSight(() => ({ t: 5 }), [0, 0, 2], hold), false)
  // Only their middle is hidden: the head is enough.
  assert.equal(inSight((_from, dir) => (dir[2] > 0 ? null : { t: 5 }), [0, 0, 2], hold), true)
})

test('a drone that was shot, and one out of time', () => {
  const got = tejoShapes(bundleOf({ effects: [effect('Pawn_Cashew_4_Spider_LockOn_C', 10000, 12300, 0, 0), effect('Pawn_Cashew_4_Spider_LockOn_C', 20000, 26303, 0, 0)] })) as StealthDroneShape[]
  assert.deepEqual(got.map(s => [s.how, s.set, s.end, s.suppressed.length]), [['shot', null, 12300, 0], ['timeout', null, 26303, 0]])
})

test('a grenade that bounces: where it sticks, its blast, who it concusses', () => {
  const b = bundleOf({
    effects: [effect('Projectile_Cashew_Q_ShellShockGrenade_Bounce_C', 30000, 31506, 0, 0, { flight: [[30000, 0, 0, 200, 4000, 0, 0], [30400, 1600, 0, 200, -2000, 0, 0]], pop: [30600, 1200, 0, 200] })],
  }, { [FOE]: stands(30000, 40000, 1200, 500), [MATE]: stands(30000, 40000, 1200, 700) })
  const [s] = tejoShapes(b) as DeliveryShape[]
  assert.deepEqual([s.kind, s.bounce, s.stuck, s.blast, s.at, s.bounces.length], ['delivery', true, 30600, 31506, [0, 12, 2], 1])
  assert.deepEqual(s.who.map(h => [h.who, h.from, h.to]), [[FOE, 31506, 34106]])
})

test('a rocket: its way from the pawn, the landing, three blasts', () => {
  const b = bundleOf({
    effects: [effect('GameObject_Cashew_E_MapMissileMarker_SecondRocket_C', 40000, 41500, 2000, 0), effect('GameObject_Cashew_E_AirStrikeMortar_C', 41500, 44360, 2000, 0)],
    pawns: { items: [{ cls: 'AIPawn_Cashew_E_SeekingTargetMissile_C', owner: TEJO, from: 40030, to: 41330, samples: [[40030, 0, 0, 0, 400, 90], [40700, 1000, 0, 0, 600, 0], [41330, 2000, 0, 0, 500, -90]] }] },
  })
  const [s] = tejoShapes(b) as SalvoShape[]
  assert.deepEqual([s.kind, s.second, s.effects, s.landed, s.close, s.blasts], ['salvo', true, [0, 1], 41500, 45200, [42754, 43558, 44363]])
  assert.deepEqual([s.path[0].slice(0, 4), s.path[s.path.length - 1].slice(0, 4)], [[40000, 0, 0, 4], [41330, 0, 20, 5]])
  // (with no pawn in the file it still flies)
  assert.ok((tejoShapes(bundleOf({ effects: b.effects.slice(0, 1) }))[0] as SalvoShape).path.length > 10)
})

test("a strip: its steps, and the map's heights where the file has none", () => {
  const b = bundleOf({ effects: [effect('GameObject_Cashew_X_SegmentManager_C', 50000, 58000, 0, 0, { rot: [0, 0, 0] }), effect('GameObject_Cashew_X_Segment_C', 52250, 57000, 300, 0, { z: 150 })] })
  const [s] = tejoShapes(b) as ArmageddonShape[]
  assert.deepEqual([s.kind, s.effects, s.steps.length, s.steps[0].z, s.steps[1].z, s.steps[0].blasts[0], s.steps[15].blasts[3]], ['armageddon', [0, 1], 16, null, 1.5, 52753, 57257])
  const z = stepHeights((_x, y) => (y > 9 ? 9 : y > 6 ? 1.2 : 1.7), s.at, s.yaw, s.steps)
  assert.deepEqual(z.slice(0, 6), [1.7, 1.5, 1.7, 1.2, 1.2, 1.2])
})

test('no heights, no shapes', () => {
  assert.deepEqual(tejoShapes(bundleOf({ effects: [effect('Pawn_Cashew_4_Spider_LockOn_C', 10000, 12300, 0, 0, { z: undefined })] })), [])
})
