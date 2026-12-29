/**
 * Unit tests for Skye's abilities in 3D out of a 0.9.x bundle (`npm test`): a zone that heals, one never pressed, a wolf that leaps and dazes,
 * one shot, one let go, a hawk that charges and blinds, one that never charges, seekers that see, catch, are shot or lose their target, bundles
 * that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { skyeShapes, type GuidinglightShape, type RegrowthShape, type SeekerShape, type TrailblazerShape } from './skyeShapes.ts'

const SKYE = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000004', FOE = 'bbbbbbbb-0000-0000-0000-000000000002'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second, at [x, y] as `at` says. */
const rows = (from: number, to: number, at: (t: number) => [number, number]): Rows => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => { const t = from + i * 100; return [t, ...at(t), 0, 1, null, 190, 0] })
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: SKYE, team: 'ALLY', agentId: 's' }, { subject: MATE, team: 'ALLY', agentId: 'x' }, { subject: FOE, team: 'ENEMY', agentId: 'y' }], effects: [], casts: [], kills: [], weapons: [],
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer: { [SKYE]: rows(0, 60000, () => [0, 0]), ...byPlayer } }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Guide', cls, x, y, z: 100, owner: SKYE, ...more }) as unknown as ReplayEffect
/** A pawn along x, as far (cm) as `x` says at each tenth of a second. */
const pawn = (cls: string, from: number, to: number, x: (ms: number) => number) => ({ cls, owner: SKYE, from, to, samples: Array.from({ length: Math.floor((to - from) / 100) + 1 }, (_, i) => [from + i * 100, x(i * 100), 0, 0, 100, 0]) })
const HEAL = 'GameObject_Guide_4_Heal_AOE_C', WOLF = 'Pawn_Guide_Q_PossessableScout_C', HAWK = 'Projectile_Guide_E_HawkFlash_C', FLASH = 'GameObject_Guide_E_HawkFlash_FlashSource_C', PACK = 'Pawn_Guide_X_Pack_C'

test('a zone that heals a teammate in reach; one taken out and never pressed is none', () => {
  const vitals = { [MATE]: [[9000, 60, 0], ...Array.from({ length: 19 }, (_, i) => [10050 + i * 100, 62 + i * 2, 0])], [FOE]: [[9000, 50, 0], [10500, 60, 0]] }
  const got = skyeShapes(bundleOf({ effects: [effect(HEAL, 5000, 5344, 0, 0), effect(HEAL, 10000, 12230, 0, 0)], vitals }, { [MATE]: rows(0, 60000, () => [1000, 0]), [FOE]: rows(0, 60000, () => [500, 0]) })) as RegrowthShape[]
  assert.deepEqual(got.map(s => [s.kind, s.side, s.launch, s.equip, s.end]), [['regrowth', 'ally', 10000, 9500, 12000]])
  assert.deepEqual(got[0].healed.map(h => [h.who, h.from, h.to]), [[MATE, 10000, 12000]])
  assert.ok(got[0].path.every(r => r.length === 5))
})

test('someone too far away is not healed by it', () => {
  const vitals = { [MATE]: [[9000, 60, 0], [10050, 61, 0], [11000, 80, 0]] }
  assert.deepEqual((skyeShapes(bundleOf({ effects: [effect(HEAL, 10000, 12230, 0, 0)], vitals }, { [MATE]: rows(0, 60000, () => [2500, 0]) }))[0] as RegrowthShape).healed, [])
})

test('a wolf that leaps: when, and who is in reach of its burst', () => {
  const run = (ms: number) => Math.min(ms, 2000) * 0.745 + Math.max(0, ms - 2000) * 1.99
  const b = bundleOf({ effects: [effect(WOLF, 10000, 12400, 0, 0)], pawns: { items: [pawn(WOLF, 10000, 12400, run)] } }, { [FOE]: rows(0, 60000, () => [run(2400) + 100, 0]), [MATE]: rows(0, 60000, () => [run(2400), 0]) })
  const [s] = skyeShapes(b) as TrailblazerShape[]
  assert.deepEqual([s.kind, s.how, s.launch, s.summon, s.end, s.leap], ['trailblazer', 'burst', 10000, 9813, 12400, 12000])
  assert.deepEqual(s.dazed.map(h => [h.who, h.from]), [[FOE, 12400]])
  assert.ok(s.dazed[0].to - s.dazed[0].from === 4000)
})

test('a wolf that was shot, one let go, one that ran out', () => {
  const how = (life: number, more: object = {}) => (skyeShapes(bundleOf({ effects: [effect(WOLF, 10000, 10000 + life, 0, 0, more)], pawns: { items: [pawn(WOLF, 10000, 10000 + life, ms => ms * 0.745)] } }))[0] as TrailblazerShape).how
  assert.deepEqual([how(2000, { lastHit: 12000 }), how(3000), how(6100)], ['shot', 'left', 'timeout'])
})

test('a hawk: charged after three quarters of a second, its flash, who it blinds until they die', () => {
  const flight = Array.from({ length: 11 }, (_, i) => [10000 + i * 100, i * 180, 0, 200, 1800, 0, 0])
  const b = bundleOf({ effects: [effect(HAWK, 10000, 11000, 0, 0, { flight }), effect(FLASH, 11000, 13000, 1800, 0)], blinds: { [FOE]: [[11305, 13555]], [MATE]: [[11305, 11350]] }, kills: [{ t: 12000, round: 1, killer: SKYE, victim: FOE }] }, { [FOE]: rows(0, 60000, () => [2500, 0]), [MATE]: rows(0, 60000, () => [0, 0]) })
  const [s] = skyeShapes(b) as GuidinglightShape[]
  assert.deepEqual([s.kind, s.effects, s.charged, s.end, s.flash, s.shut], ['guidinglight', [0, 1], 10750, 11000, 11305, 12805])
  assert.deepEqual(s.blinded.map(h => [h.who, h.from, h.to]), [[FOE, 11305, 12000]])
  assert.deepEqual(s.track[s.track.length - 1].slice(0, 4), [11000, 0, 18, 2])
})

test('a hawk set off early never charges; without its flash it only ends', () => {
  const flight = [[10000, 0, 0, 200, 1800, 0, 0], [10400, 720, 0, 200, 1800, 0, 0]]
  const [s] = skyeShapes(bundleOf({ effects: [effect(HAWK, 10000, 10400, 0, 0, { flight })] })) as GuidinglightShape[]
  assert.deepEqual([s.charged, s.flash, s.blinded], [null, null, []])
})

test('seekers: the cast drawn once, one that catches, one shot, one whose target died', () => {
  // (it hesitates for two tenths of a second as it sees its target)
  const swim = (ms: number) => Math.min(ms, 1000) * 0.65 + Math.min(Math.max(0, ms - 1000), 200) * 0.3 + Math.max(0, ms - 1200) * 0.747
  const effects = [effect(PACK, 10000, 12243, 0, 0), effect(PACK, 10105, 12243, 0, 0, { lastHit: 12000 }), effect(PACK, 10210, 15000, 0, 0)]
  const pawns = { items: effects.map(e => pawn(PACK, e.start, e.end as number, swim)) }
  const got = skyeShapes(bundleOf({ effects, pawns, kills: [{ t: 14990, round: 1, killer: SKYE, victim: FOE }] }, { [FOE]: rows(0, 14900, () => [swim(2000), 0]) })) as SeekerShape[]
  assert.deepEqual(got.map(s => [s.launch, s.first, s.summon, s.how, s.end]), [[10000, true, 9735, 'caught', 12000], [10105, false, 9735, 'shot', 12000], [10210, false, 9735, 'lost', 15000]])
  assert.deepEqual(got[0].caught.map(h => [h.who, h.from]), [[FOE, 12000]])
  assert.equal(got[0].sees, 11000)
})

test('no heights, no shapes', () => {
  const flat = effect(HAWK, 10000, 11000, 0, 0)
  delete (flat as { z?: number }).z
  assert.deepEqual(skyeShapes(bundleOf({ effects: [flat] })), [])
})
