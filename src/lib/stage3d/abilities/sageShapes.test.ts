/**
 * Unit tests for Sage's abilities in 3D out of a 0.9.x bundle (`npm test`): a wall that wears out, one with a block shot away and one the
 * round took, a Slow Orb with a bounce and one that never opened, the ice over a floor with a wall and a step, a heal the bundle has late,
 * a revival, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { iceCells } from './sageMap.js'
import { healedFrom, sageShapes, type BarrierShape, type HealShape, type ReviveShape, type SlowfieldShape } from './sageShapes.ts'

const SAGE = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'cccccccc-0000-0000-0000-000000000003', FOE = 'bbbbbbbb-0000-0000-0000-000000000002'
const GUN = 0, HEAL = 1, REVIVE = 2, WEAPONS = ['AssaultRifle_AK_C', 'Ability_Thorne_Q_Heal_Production_New_C', 'Ability_Thorne_X_Resurrect_Production_C'].map(cls => ({ cls, name: '' }))
type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player's track, every 100 ms from 0 to 120 s: at (x, y) cm, alive when `lives` says so, holding `held`. */
const way = (x: number, y: number, held: (t: number) => number = () => GUN, lives: (t: number) => boolean = () => true): Row[] => Array.from({ length: 1201 }, (_, i): Row => [i * 100, x, y, 90, lives(i * 100) ? 1 : 0, held(i * 100), 200, 0])
interface Extra { me?: Row[]; mate?: Row[]; casts?: unknown[]; vitals?: Record<string, unknown[]>; kills?: unknown[]; team?: string }
const bundleOf = (effects: ReplayEffect[], { me = way(0, 0), mate = way(500, 0), casts = [], vitals = {}, kills = [], team = 'ALLY' }: Extra = {}) =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: SAGE, team }, { subject: MATE, team }, { subject: FOE, team: team === 'ALLY' ? 'ENEMY' : 'ALLY' }], effects, casts, kills, weapons: WEAPONS,
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer: { [SAGE]: me, [MATE]: mate, [FOE]: way(9000, 0) } }, blinds: {}, vitals, kits: {}, pawns: { items: [] },
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: Partial<ReplayEffect> = {}): ReplayEffect => ({ start, end, kind: 'wall', agent: 'Thorne', cls, x, y, z: 100, owner: SAGE, rot: [0, 90, 0], ...more }) as unknown as ReplayEffect
const first = <T>(effects: ReplayEffect[], extra?: Extra) => sageShapes(bundleOf(effects, extra))[0] as unknown as T

const WALL = 'GameObject_Thorne_E_Wall_Fortifying_C', BLOCK = 'GameObject_Thorne_E_Wall_Segment_Fortifying_C', ORB = 'Projectile_Thorne_4_SlowFIeld_Production_C', FIELD = 'Patch_Thorne_4_SlowField_Production_C'
/** A wall along x at `from`, its four blocks' actors gone at `ends`. */
const wall = (from: number, ends: Array<number | null>, hits: Array<number | undefined> = []) => [effect(WALL, from, ends[0], 0, 0), ...ends.map((end, i) => effect(BLOCK, from, end, 390 - 260 * i, 0, hits[i] === undefined ? {} : { lastHit: hits[i] }))]

test('a wall that wears out: 600 to 193 in five seconds, broken at the 40th', () => {
  const s = first<BarrierShape>(wall(10000, [51004, 51004, 51004, 51004]))
  assert.deepEqual([s.kind, s.side, s.effects.length, s.blocks.length], ['barrier', 'ally', 5, 4])
  for (const b of s.blocks) assert.deepEqual([b.broke, b.close, b.fortify], [50004, 50004, 12004])
  const life = s.blocks[0].life
  assert.deepEqual([life.length, life[0], life[16][1]], [17, [45006, 576.1], 193])
  // From one end to the other, along the wall.
  assert.deepEqual(s.blocks.map(b => Math.round(b.at[1] * 10) / 10), [3.9, 1.3, -1.3, -3.9])
})

test('a block shot away, one shot before it was fortified, and those the round took', () => {
  const s = first<BarrierShape>(wall(80000, [99900, 86278, 82998, 99900], [undefined, 85285, 82002, 90000]), { team: 'ENEMY' })
  assert.equal(s.side, 'enemy')
  assert.deepEqual(s.blocks.map(b => b.broke), [null, 85285, 82002, null])
  assert.deepEqual(s.blocks.map(b => b.fortify), [82004, 82004, null, 82004])
  assert.deepEqual([s.blocks[0].close, s.close, s.until], [99900, 99900, 99900])
  assert.equal(first<BarrierShape>([effect(WALL, 1000, 5000, 0, 0)]), undefined)
})

test('a Slow Orb: thrown, bounced off a wall, the ice turned to a quarter; one that never opened', () => {
  const flight = [[10000, 0, 0, 300, 2000, 0, 0], [10100, 200, 0, 294, 2000, 0, -113], [10200, 320, 0, 277, -700, 0, -100], [10300, 250, 0, 261, -700, 0, -213]] as unknown as ReplayEffect['flight']
  const s = first<SlowfieldShape>([effect(ORB, 10000, 10400, 0, 0, { flight, pop: [10400, 180, 0, 100] as never }), effect(FIELD, 10400, 17430, 180, 0, { rot: [0, 189.1, 0] })])
  assert.deepEqual([s.launch, s.landed, s.axes, s.effects, s.cells, s.bounces.length], [10000, 10400, 180, [0, 1], null, 1])
  assert.deepEqual(s.track[s.track.length - 1].slice(0, 4), [10400, 0, 1.8, 1])
  assert.equal(first<SlowfieldShape>([effect(ORB, 9993, 10400, 0, 0, { flight })]).track[0][0], 9993)
  assert.equal(first<SlowfieldShape>([effect(ORB, 10000, 10400, 0, 0, { flight }), effect(FIELD, 10400, 17000, 0, 0, { rot: [0, -20, 0] })]).axes, 0)
  const none = first<SlowfieldShape>([effect(ORB, 10000, 10400, 0, 0, { flight })])
  assert.deepEqual([none.axes, none.cells, none.effects], [null, [], [0]])
})

test('the ice: a diamond on open floor, round a wall, up a step of a metre but not of two, flat under a bridge', () => {
  const free = () => false, plain = iceCells(() => 1, free, [0, 0, 1], 0)
  assert.equal(plain.length, 15)
  assert.deepEqual(plain.map(c => c[3]), [500, 750, 750, 750, 750, 854, 854, 854, 854, 1000, 1000, 1000, 1000, 1104, 1104])
  const walled = iceCells(() => 1, x => x > 0.9, [0, 0, 1], 90)
  assert.ok(walled.length === 15 && walled.every(c => c[0] < 0.9))
  assert.ok(iceCells(x => (x > 1 ? 2 : 1), free, [0, 0, 1], 0).some(c => c[2] === 2))
  assert.ok(iceCells(x => (x > 1 ? 3 : 1), free, [0, 0, 1], 0).every(c => c[2] === 1))
  assert.ok(iceCells(() => 5, () => true, [0, 0, 1], 0).every(c => c[2] === 1))
  assert.equal(iceCells(() => 1, (x, y) => Math.hypot(x, y) > 0.5, [0, 0, 1], 0).length, 1)
})

/** Vitals that rise by three every 150 ms from `t`. */
const rising = (t: number, from: number, n: number) => [[0, 100, 0], [t - 2000, from, 0], ...Array.from({ length: n }, (_, i) => [t + i * 150, from + 3 * (i + 1), 0])]

test('a heal: who the life says, from when it began though the bundle has the cast late, until they die', () => {
  const me = way(0, 0, t => (t >= 19000 && t < 20600 ? HEAL : GUN)), casts = [{ t: 20711, round: 1, player: SAGE, slot: 'E' }]
  const s = first<HealShape>([], { me, casts, vitals: { [MATE]: rising(20157, 40, 12), [FOE]: rising(20700, 10, 9) }, kills: [{ t: 23000, round: 1, victim: MATE }] })
  assert.deepEqual([s.kind, s.who, s.self, s.cast, s.equip, s.to, s.effect, s.effects.length], ['heal', MATE, false, 20000, 18950, 23000, -1, 0])
  assert.ok(s.path.length > 20 && s.hand[0].length === 7)
  const own = first<HealShape>([], { me, casts, vitals: { [SAGE]: rising(20868, 91, 3) } })
  assert.deepEqual([own.self, own.cast, own.to], [true, 20711, 25716])
  // Nobody's life rises, or she held something else: nothing to draw.
  assert.equal(sageShapes(bundleOf([], { me, casts })).length, 0)
  assert.equal(sageShapes(bundleOf([], { casts, vitals: { [MATE]: rising(20157, 40, 12) } })).length, 0)
  assert.equal(healedFrom([[0, 50], [1000, 100]], 0, 2000), null)
})

test('a revival: the teammate who comes alive with her cast', () => {
  const me = way(0, 0, t => (t >= 29200 && t < 31000 ? REVIVE : GUN)), mate = way(700, 300, () => GUN, t => t < 15000 || t >= 30100)
  const casts = [{ t: 30000, round: 1, player: SAGE, slot: 'X' }], s = first<ReviveShape>([], { me, mate, casts })
  assert.deepEqual([s.kind, s.who, s.at, s.yaw, s.equip, s.free, s.held, s.until], ['revive', MATE, [3, 7, 2], 90, 29150, 33303, 31016, 33700])
  assert.equal(sageShapes(bundleOf([], { me, casts })).length, 0)
})

test('a bundle without heights gives no shapes', () => {
  assert.equal(sageShapes(bundleOf(wall(10000, [51004, 51004, 51004, 51004]).map(e => ({ ...e, z: undefined }) as unknown as ReplayEffect))).length, 0)
})
