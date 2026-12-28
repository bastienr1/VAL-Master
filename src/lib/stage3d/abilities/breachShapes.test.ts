/**
 * Unit tests for Breach's abilities in 3D out of a 0.9.x bundle (`npm test`): an Aftershock and the wall it goes through, a Flashpoint and who
 * it blinded, a Fault Line and who stands in it, a Rolling Thunder that catches people slab after slab, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { farSide, throughWall } from './breachMap.js'
import { breachShapes, type AftershockShape, type FaultlineShape, type FlashpointShape, type RollingthunderShape } from './breachShapes.ts'

const BREACH = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000004', FOE = 'bbbbbbbb-0000-0000-0000-000000000002', FAR = 'bbbbbbbb-0000-0000-0000-000000000003'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second, at [x, y], looking along x, on a floor at 100. */
const stand = (x: number, y: number, z = 200, to = 60000): Rows => Array.from({ length: to / 100 + 1 }, (_, i) => [i * 100, x, y, 0, 1, null, z, 0])
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: BREACH, team: 'ALLY', agentId: 'v' }, { subject: MATE, team: 'ALLY', agentId: null }, { subject: FOE, team: 'ENEMY', agentId: 'y' }, { subject: FAR, team: 'ENEMY', agentId: 'z' }],
    effects: [], casts: [], kills: [], weapons: [], rounds: [{ n: 1, buyStartMs: 0, barrierMs: 5000 }, { n: 2, buyStartMs: 100000, barrierMs: 130000 }],
    tracks: { hz: 10, fields: [], byPlayer: { [BREACH]: stand(0, 0), ...byPlayer } }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Breach', cls, x, y, z: 100, owner: BREACH, ...more }) as unknown as ReplayEffect
const CHARGE = 'Projectile_Breach_4_FusionBlast_C', BLAST = 'GameObject_Breach_4_FusionBlast_C', FLASH = 'Projectile_Breach_Q_ThroughWalls_Flash_C', FAULT = 'GameObject_Breach_E_SweetSpotFissure_C', WAVE = 'GameObject_Breach_X_Shockwave_C'
const round = (p: readonly number[]) => p.map(v => Math.round(v * 100) / 100 + 0)

/** A wall across y from 5 to 7 with a face inside it at 6, on a floor at 1. */
const wall = {
  ray: (from: readonly number[], dir: readonly number[], most: number) => [5, 6, 7].map(y => ({ t: (y - from[1]) / dir[1], n: [0, dir[1] > 0 ? -1 : 1, 0] })).filter(h => h.t > 0.02 && h.t <= most).sort((a, b) => a.t - b.t)[0] ?? null,
  ground: () => 1,
  blocked: (_x: number, y: number) => y > 5 && y < 7,
}

test('Aftershock: thrown, on the wall, its two bursts, and the far side the map gives', () => {
  const effects = [effect(CHARGE, 10000, 10400, 0, 0, { z: 180, flight: [[10000, 0, 0, 180, 5000, 0, 0]], pop: [10100, 500, 0, 180] }), effect(BLAST, 10100, 14400, 500, 0, { z: 180 })]
  const [s] = breachShapes(bundleOf({ effects })) as AftershockShape[]
  assert.deepEqual([s.kind, s.side, s.launch, s.stuck, s.bursts, s.end, s.effects, round(s.way), s.entry, s.at], ['aftershock', 'ally', 10000, 10100, [12304, 12905], 14400, [0, 1], [0, 1, 0], [0, 5, 1.8], [0, 5, 1.8]])
  assert.equal(s.hand[0].length, 5)
  throughWall(wall, s)
  assert.deepEqual([s.at, s.normal, s.face].map(round), [[0, 7, 1.8], [0, 1, 0], [0, -1, 0]])
})

test('a wall with nothing walked behind it has no far side', () => {
  assert.equal(farSide({ ...wall, ground: () => null }, [0, 5, 1.8], [0, 1, 0]), null)
})

test('Flashpoint: where it went in, half a second on the far side, who it blinded', () => {
  const effects = [effect(FLASH, 10000, 12891, 0, 0, { z: 180, flight: [[10000, 0, 0, 180, 4800, 0, 0]], pop: [10650, 725, 0, 180] })], blinds = { [FOE]: [[10660, 12900], [20000, 21000]], [FAR]: [[10800, 11000]] }
  const [s] = breachShapes(bundleOf({ effects, blinds }, { [FOE]: stand(1500, 0) })) as FlashpointShape[]
  assert.deepEqual([s.stop, s.pop, s.end, s.exit, s.at, s.blinded.map(b => [b.who, b.from, b.to])], [10150, 10650, 12900, [0, 7, 1.8], [0, 7.25, 1.8], [[FOE, 10660, 12900]]])
  throughWall(wall, s)
  assert.deepEqual([s.entry, s.normal].map(round), [[0, 5, 1.8], [0, 1, 0]])
})

test('Fault Line: whoever stands in it as it goes off, his own team too, one dies dazed', () => {
  const [s] = breachShapes(bundleOf({ effects: [effect(FAULT, 10000, 16105, 800, 0, { rot: [0, 0, 0] })], kills: [{ t: 12000, round: 1, killer: BREACH, victim: FOE }] }, { [MATE]: stand(2000, -390), [FOE]: stand(5500, 100, 450), [FAR]: stand(2000, 420) })) as FaultlineShape[]
  assert.deepEqual([s.quake, s.long, s.charge, s.end, s.yaw, s.dazed.map(h => [h.who, h.from, h.to])], [11104, 48, null, 14104, 0, [[MATE, 11104, 13714], [FOE, 11104, 12000]]])
})

test('Rolling Thunder: slab after slab, each player once', () => {
  const [s] = breachShapes(bundleOf({ effects: [effect(WAVE, 10000, 16856, 800, 0, { rot: [0, 90, 0] })] }, { [MATE]: stand(800, 3300), [FOE]: stand(1600, 100), [FAR]: stand(0, 2300) })) as RollingthunderShape[]
  assert.deepEqual([s.ready, s.slam, s.end, s.hits.map(h => [h.who, h.from, h.to])], [8287, 9397, 16856, [[FOE, 10558, 14564], [FAR, 11833, 15839]]])
})

test('a bundle without heights, or without Breach, gives nothing', () => {
  assert.deepEqual(breachShapes(bundleOf({ effects: [effect(FAULT, 10000, 16000, 0, 0, { z: undefined })] })), [])
  assert.deepEqual(breachShapes(bundleOf({ effects: [effect('GameObject_Nox_Wall_C', 10000, 16000, 0, 0)] })), [])
})
