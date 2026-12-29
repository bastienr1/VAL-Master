/**
 * Unit tests for Brimstone's abilities in 3D out of a 0.9.x bundle (`npm test`): a beacon with who it stims, a shell with a bounce and its
 * fire, a cast of two smokes, a strike the round cuts short, bundles that give none, and the fire's cells on a floor with a wall.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { brimstoneShapes, type IncendiaryShape, type StimShape } from './brimstoneShapes.ts'
import { FIRE, fireCells } from './brimstoneMap.js'
import { netFloor } from './deadlockMap.js'

const BRIM = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000002', FOE = 'bbbbbbbb-0000-0000-0000-000000000003'
const row = (t: number, x: number, alive = 1) => [t, x, 0, 0, alive, 0, 190]
/** The mate walks in from 10 m at 5 m/s, stands 2 m away, walks out again; the enemy stands in it. */
const walk = Array.from({ length: 121 }, (_, i) => { const t = 10000 + i * 100, s = i / 10; return row(t, Math.max(1000 - 500 * s, 200) + Math.max(0, s - 5) * 500) })
const still = Array.from({ length: 121 }, (_, i) => row(10000 + i * 100, 100))
const bundleOf = (effects: ReplayEffect[], team = 'ALLY', kills: unknown[] = []) =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: BRIM, team }, { subject: MATE, team }, { subject: FOE, team: team === 'ALLY' ? 'ENEMY' : 'ALLY' }], effects, casts: [], kills, weapons: [],
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer: { [MATE]: walk, [FOE]: still } }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] },
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: Partial<ReplayEffect> = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Sarge', cls, x, y, z: 100, owner: BRIM, ...more }) as unknown as ReplayEffect
const PUCK = 'Projectile_Sarge_E_SpeedStim_C', BEACON = 'GameObject_Sarge_E_SpeedStim_C', SHELL = 'Projectile_Sarge_Q_Molotov_Production_C', PATCH = 'Patch_Sarge_Q_Molotov_Production_C'
const SMOKE = 'GameObject_Sarge_4_Smoke_ProductionNEW_C', MANAGER = 'GameObject_Sarge_4_SmokeManager_Production_C', STRIKE = 'GameObject_Sarge_X_OrbitalStrike_Production_C'

test('a beacon, and who of his team it stims: from the edge, four seconds past leaving', () => {
  const b = bundleOf([effect(PUCK, 9500, 10000, -600, 0, { pop: [10000, 0, 0, 100] as never, flight: [[9500, -600, 0, 150, 1200, 0, 100]] as never }), effect(BEACON, 10000, 23313, 0, 0, { rot: [0, 133.6, 0] as never })])
  const [s] = brimstoneShapes(b) as StimShape[]
  assert.deepEqual([s.kind, s.side, s.effects, s.from, s.landed, s.end, s.close, s.until, s.yaw], ['stim', 'ally', [0, 1], 9500, 10000, 22008, 23313, 23313, 133.6])
  assert.deepEqual(s.at, [0, 0, 1])
  // In at 6.42 m, 0.716 s on; out again on the way back at 5.884 s. The enemy in the middle of it gets nothing.
  assert.deepEqual(s.who.map(w => [w.who, w.from, w.to]), [[MATE, 10716, 19884]])
  assert.equal(s.who[0].path[0][3], 1.9)
})

test('a shell with a bounce, and its fire', () => {
  const flight = [[5000, 0, 0, 200, 1000, 0, 0], [5100, 100, 0, 194, 1000, 0, -113], [5300, 200, 100, 120, 0, 1000, 100], [5400, 200, 200, 124, 0, 1000, -13]] as unknown as ReplayEffect['flight']
  const [s] = brimstoneShapes(bundleOf([effect(SHELL, 5000, 5500, 0, 0, { z: 200, flight, pop: [5500, 200, 300, 100] as never }), effect(PATCH, 5500, 16500, 200, 300)], 'ENEMY')) as IncendiaryShape[]
  assert.deepEqual([s.kind, s.side, s.effects, s.landed, s.end, s.until], ['incendiary', 'enemy', [0, 1], 5500, 13505, 14300])
  assert.deepEqual(s.at, [3, 2, 1])
  assert.equal(s.bounces.length, 1)
  assert.equal(s.track[0][0], 5000)
})

test('two smokes of one cast, and a strike the round cuts short', () => {
  const [a, b, x] = brimstoneShapes(bundleOf([effect(MANAGER, 30000, 60000, 0, 0), effect(SMOKE, 30000, 50750, 0, 0, { z: 170 }), effect(SMOKE, 30000, 50750, 900, 0, { z: 170 }), effect(STRIKE, 95000, 104254, 500, 500, { rot: [0, 90, 0] as never })]))
  assert.deepEqual([a.kind, a.effects, a.kind === 'skysmoke' && a.landed, a.kind === 'skysmoke' && a.end, a.until], ['skysmoke', [1, 0], 31000, 50250, 51700])
  assert.deepEqual([b.effects, b.at], [[2, 0], [0, 9, 1.7]])
  assert.deepEqual([x.kind, x.kind === 'orbital' && [x.beam, x.shut, x.close], x.until], ['orbital', [97003, 100258, 100000], 100000])
})

test('no heights, no throw: no shapes', () => {
  assert.deepEqual(brimstoneShapes(bundleOf([effect(SMOKE, 30000, 50750, 0, 0, { z: undefined }), effect(PUCK, 10000, 10500, 0, 0, { z: undefined })])), [])
  assert.deepEqual(brimstoneShapes(bundleOf([effect(BEACON, 10000, 23313, 0, 0), effect(PATCH, 10000, 21000, 0, 0)])), [])
})

test('the fire covers the floor to 4.15 m, not past a wall', () => {
  const cells = fireCells(netFloor(() => 1.1, () => false, [10, 20, 1], FIRE.reach, FIRE.step), [10, 20, 1]), corners = cells.flatMap(c => c[1])
  assert.ok(cells.length >= 24 && corners.every(p => Math.abs(p[2] - 1) < 1e-6 && Math.hypot(p[0] - 10, p[1] - 20) < 6))
  const half = fireCells(netFloor(() => 1.1, x => x > 11, [10, 20, 1], FIRE.reach, FIRE.step), [10, 20, 1])
  assert.ok(half.length < cells.length && half.flatMap(c => c[1]).every(p => p[0] < 11.2))
})
