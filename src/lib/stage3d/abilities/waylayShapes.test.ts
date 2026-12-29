/**
 * Unit tests for Waylay's abilities in 3D out of a 0.9.x bundle (`npm test`): a Saturate that lands and one that stops in the air first, a
 * Lightspeed of two dashes and of one, a Refract gone back, died on and run out, Convergent Paths band by band, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { waylayShapes, type ConvergentpathsShape, type LightspeedShape, type RefractShape, type SaturateShape } from './waylayShapes.ts'

const HER = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000004', FOE = 'bbbbbbbb-0000-0000-0000-000000000002', FAR = 'bbbbbbbb-0000-0000-0000-000000000003'
const WAYLAY = 'df1cb487-4902-002e-5c17-d28e83e78588'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second on a floor at 100, where `at` says. */
const go = (at: (t: number) => [number, number], z = 200, to = 60000): Rows => Array.from({ length: to / 100 + 1 }, (_, i) => [i * 100, ...at(i * 100), 0, 1, null, z, 0])
const stand = (x: number, y: number, z = 200) => go(() => [x, y], z)
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: HER, team: 'ENEMY', agentId: WAYLAY }, { subject: MATE, team: 'ENEMY', agentId: null }, { subject: FOE, team: 'ALLY', agentId: 'y' }, { subject: FAR, team: 'ALLY', agentId: 'z' }],
    effects: [], casts: [], kills: [], weapons: [], rounds: [{ n: 1, buyStartMs: 0, barrierMs: 5000 }, { n: 2, buyStartMs: 100000, barrierMs: 130000 }],
    tracks: { hz: 10, fields: [], byPlayer: { [HER]: stand(0, 0), ...byPlayer } }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Terra', cls, x, y, z: 100, owner: HER, ...more }) as unknown as ReplayEffect
const BALL = 'Projectile_Terra_C_TimeSlowGrenade_C', BURST = 'GameObject_Terra_C_TimeSlowGrenade_Explosion_C', MARK = 'GameObject_Terra_E_RewindTime_RewindTarget_C', LIGHT = 'Projectile_Terra_E_RewindTime_ForObservers_C', BEAM = 'GameObject_Terra_X_DelayedBeam_Beam_C'

test('Saturate: it lands within a second, bursts, slows whoever is within 6 m but her', () => {
  const effects = [effect(BALL, 10000, 10500, 0, 0, { z: 200, flight: [[10000, 0, 0, 200, 2000, 0, 0]] }), effect(BURST, 10500, 20500, 1000, 0)]
  const [s] = waylayShapes(bundleOf({ effects, kills: [{ t: 12000, round: 1, killer: HER, victim: FOE }] }, { [HER]: stand(1000, 0), [MATE]: stand(1000, 500), [FOE]: stand(500, 0), [FAR]: stand(1700, 0) })) as SaturateShape[]
  assert.deepEqual([s.kind, s.side, s.launch, s.land, s.drop, s.burst, s.end, s.at, s.effects], ['saturate', 'enemy', 10000, 10500, null, 11102, 12102, [0, 10, 1], [0, 1]])
  assert.deepEqual(s.slowed.map(h => [h.who, h.from, h.to]), [[MATE, 11102, 14102], [FOE, 11102, 12000]])
  assert.deepEqual(s.track[s.track.length - 1].slice(0, 4), [10500, 0, 10, 1])
})

test('Saturate: a second after the throw it stops and falls straight down', () => {
  const effects = [effect(BALL, 10000, 11300, 0, 0, { z: 400, flight: [[10000, 0, 0, 400, 2000, 0, 0], [10900, 1800, 0, 400, 2000, 0, 0], [11100, 2002, 0, 370, 0, 0, -600]] }), effect(BURST, 11300, 21300, 2002, 0)]
  const [s] = waylayShapes(bundleOf({ effects })) as SaturateShape[]
  assert.equal(s.drop, 11001)
  const after = s.track.filter(r => r[0] >= 11001)
  assert.ok(after.length > 10 && after.every(r => Math.abs(r[2] - 20.02) < 0.01), 'straight down')
  assert.ok(after.every((r, i) => !i || r[3] <= after[i - 1][3]), 'never up')
  assert.equal(after[0][3], 4)
})

test('Lightspeed: two dashes, or one when she stands still after the first', () => {
  const two = go(t => [t < 10000 ? 0 : Math.min((t - 10000) * 2, 1800), 0]), one = go(t => [t < 10000 ? 0 : Math.min((t - 10000) * 2, 800), 0]), casts = [{ t: 10000, round: 1, player: HER, slot: 'Q', x: 0, y: 0 }, { t: 20000, round: 1, player: FOE, slot: 'Q', x: 0, y: 0 }]
  const [a, ...more] = waylayShapes(bundleOf({ casts }, { [HER]: two })) as LightspeedShape[], [b] = waylayShapes(bundleOf({ casts }, { [HER]: one })) as LightspeedShape[]
  assert.equal(more.length, 0)
  assert.deepEqual([a.kind, a.effect, a.effects, a.launch, a.second, a.end], ['lightspeed', -1, [], 10000, 10487, 11587])
  assert.deepEqual([b.second, b.end], [null, 11100])
})

test('Refract: back to her marker, died on, run out', () => {
  const mark = effect(MARK, 10000, 15000, 300, 400, { rot: [0, 90, 0] }), light = effect(LIGHT, 14000, 15000, 2000, 0)
  const [a] = waylayShapes(bundleOf({ effects: [mark, light] })) as RefractShape[], [b] = waylayShapes(bundleOf({ effects: [mark], kills: [{ t: 15000, round: 1, killer: FOE, victim: HER }] })) as RefractShape[], [c] = waylayShapes(bundleOf({ effects: [{ ...mark, end: 19200 }] })) as RefractShape[]
  assert.deepEqual([a.how, a.back, a.arrive, a.end, a.at, a.yaw, a.effects], ['rewind', 14000, 15000, 16600, [4, 3, 1], 90, [0, 1]])
  assert.ok(a.path[0][0] < 14000 && a.path[a.path.length - 1][0] >= 15000)
  assert.deepEqual([b.how, b.back, b.path, b.end], ['dead', null, [], 15900])
  assert.deepEqual([c.how, c.arrive], ['out', 19200])
})

test('Convergent Paths: band after band outwards, each player once, not beyond the strip', () => {
  const [s] = waylayShapes(bundleOf({ effects: [effect(BEAM, 10000, 13000, 0, 0, { rot: [0, 0, 0] })] }, { [MATE]: stand(2000, 100), [FOE]: stand(3000, -500), [FAR]: stand(2000, 700) })) as ConvergentpathsShape[]
  assert.deepEqual([s.cast, s.opens, s.run, s.over, s.end], [9400, [11125, 11257, 11391], 10993, 17993, 17993])
  assert.deepEqual(s.slowed.map(h => [h.who, h.band, h.from, h.to]), [[MATE, 0, 11125, 17125], [FOE, 2, 11391, 17391]])
})

test('a bundle without heights, or without Waylay, gives nothing', () => {
  assert.deepEqual(waylayShapes(bundleOf({ effects: [effect(MARK, 10000, 15000, 0, 0, { z: undefined })] })), [])
  assert.deepEqual(waylayShapes(bundleOf({ effects: [effect('GameObject_Breach_X_Shockwave_C', 10000, 16000, 0, 0)] })), [])
})
