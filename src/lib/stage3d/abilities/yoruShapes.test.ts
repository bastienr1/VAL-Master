/**
 * Unit tests for Yoru's abilities in 3D out of a 0.9.x bundle (`npm test`): a Fakeout shot, left alone and placed first, a Blindside that
 * bounces and one that does not, a Gatecrash jumped to, faked, run out and lost with him, a Dimensional Drift cast at once and one the
 * bundle has as he hides, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import { jumpTo, yoruShapes, type BlindsideShape, type DriftShape, type FakeoutShape, type GatecrashShape } from './yoruShapes.ts'

const YO = 'aaaaaaaa-0000-0000-0000-000000000001', FOE = 'bbbbbbbb-0000-0000-0000-000000000002'
const GUN = 0, MASK = 1, WEAPONS = [{ cls: 'AssaultRifle_AK_C', name: 'Vandal' }, { cls: 'Ability_Stealth_X_Cloak_Equip_C', name: '' }]

type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player's track: where they are (cm) at each 100 ms from 0 to 60 s, dead from `died`, holding `held`. */
const way = (at: (t: number) => [number, number, number], died = Infinity, held: (t: number) => number = () => GUN): Row[] =>
  Array.from({ length: 601 }, (_, i): Row => { const t = i * 100, [x, y, z] = at(t); return [t, x, y, 0, t < died ? 1 : 0, held(t), z, 0] })
interface Extra { me?: Row[]; pawns?: unknown[]; casts?: unknown[]; kills?: Array<Partial<ReplayKill>>; blinds?: Record<string, Array<[number, number]>>; team?: string }
const bundleOf = (effects: ReplayEffect[], { me = way(() => [0, 0, 200]), pawns = [], casts = [], kills = [], blinds = {}, team = 'ALLY' }: Extra = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: YO, team }, { subject: FOE, team: team === 'ALLY' ? 'ENEMY' : 'ALLY' }] as unknown as ReplayPlayer[],
    effects, casts, kills, weapons: WEAPONS, rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 50000 }], spike: { carriers: [], plants: [], defuses: [] },
    tracks: { hz: 10, fields: [], byPlayer: { [YO]: me, [FOE]: way(() => [9000, 9000, 200]) } }, blinds, vitals: {}, kits: {}, pawns: { items: pawns },
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, z: number | undefined, more: Partial<ReplayEffect> = {}): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'Stealth', cls, x, y, z, owner: YO, rot: [0, 90, 0], ...more }) as unknown as ReplayEffect
const first = <T>(effects: ReplayEffect[], extra?: Extra) => yoruShapes(bundleOf(effects, extra))[0] as unknown as T
const round = (v: number[] | null) => v?.map(n => Math.round(n * 100) / 100)

const DECOY = 'Pawn_Stealth_4_Decoy_V2_C', TETHER = 'Pawn_Stealth_E_TeleporterMoving_FakeTP_C', FLASH = 'Projectile_Stealth_Q_BounceFlash_C'
/** One of his pawns running along y at 6.75 m/s until `stop`. */
const runs = (cls: string, from: number, to: number, stop = Infinity) => ({ cls, owner: YO, from: from + 20, to, samples: Array.from({ length: Math.floor((to - from - 20) / 100) + 1 }, (_, i) => { const t = from + 20 + i * 100; return [t, 0, 0.675 * (Math.min(t, stop) - from), 90, 190, 0] }) })

test('a Fakeout shot: cracks, flashes 0.6 s later, blinds who the bundle says', () => {
  const s = first<FakeoutShape>([effect(DECOY, 10000, 13640, 0, 0, 190, { lastHit: 13000 })], { pawns: [runs(DECOY, 10000, 13640)], blinds: { [FOE]: [[13601, 15600], [20000, 21000]] } })
  assert.deepEqual([s.kind, s.crack, s.flash, s.gone, s.end, s.placed, s.side], ['fakeout', 13000, 13601, 13601, 'flash', null, 'ally'])
  assert.deepEqual(s.blinded.map(b => [b.who, b.from, b.to]), [[FOE, 13601, 15600]])
  assert.ok(s.until > 15600 && s.track.every(r => r[0] <= 13640))
  assert.deepEqual(round(s.track[0].slice(4) as number[]), [1, 0, 0])
})

test('a Fakeout left alone falls apart after ten seconds; one placed first draws its puddle from there', () => {
  const s = first<FakeoutShape>([effect('GameObject_Stealth_DecoySpawner_C', 5000, 10010, 0, 0, 100), effect(DECOY, 10000, 24000, 0, 0, 190)], { pawns: [runs(DECOY, 10000, 24000)] })
  assert.deepEqual([s.placed, s.from, s.gone, s.end, s.flash, s.effects], [5000, 5000, 20000, 'timeout', null, [1, 0]])
  assert.equal(first<FakeoutShape>([effect(DECOY, 45000, 50000, 0, 0, 190)]).end, 'gone')
})

test('a Blindside: the bounce, away from the wall, the flash 0.6 s on', () => {
  // Along y at 30 m/s into a wall at y = 9 m; back at 0.3 of its speed.
  const flight = [[10000, 0, 0, 200, 0, 3000, 0], [10290, 0, 870, 200, 0, 3000, 0], [10300, 0, 890, 200, 0, -900, 0], [10900, 0, 350, 200, 0, -900, 0]] as unknown as ReplayEffect['flight']
  const s = first<BlindsideShape>([effect(FLASH, 10000, 10950, 0, 0, 200, { flight })], { blinds: { [FOE]: [[10901, 12000], [10905, 10960]] } })
  assert.deepEqual([s.bounce, s.blow, s.close], [10300, 10901, 10901])
  assert.deepEqual([round(s.hit), round(s.away)?.map(Math.abs)], [[8.9, 0, 2], [1, 0, 0]])
  assert.ok(s.away[0] < 0 && Math.abs(s.at[0] - 3.49) < 0.02, `${s.away} ${s.at}`)
  assert.equal(s.blinded.length, 1)
  const plain = first<BlindsideShape>([effect(FLASH, 10000, 10250, 0, 0, 200, { flight: [flight![0]] as never })])
  assert.deepEqual([plain.bounce, plain.hit, plain.blow, plain.close], [null, null, null, 10250])
})

test('a Gatecrash he jumps to: from where he stood to the tether, 0.47 s before it goes', () => {
  const me = way(t => t < 15550 ? [5000, 5000, 200] : [0, 1350, 200])
  const s = first<GatecrashShape>([effect(TETHER, 10000, 16000, 0, 0, 190)], { me, pawns: [runs(TETHER, 10000, 16000, 12000)] })
  assert.deepEqual([s.end, s.jump, s.start, s.fake], ['jump', 15531, 15007, null])
  assert.deepEqual([round(s.leaves), round(s.to)], [[50, 50, 2], [13.5, 0, 2]])
  assert.ok(Math.abs(s.rests - 12020) <= 100, `${s.rests}`)
  assert.equal(jumpTo(me as never, [40, 40, 2], 15000, 16000), null)
})

test('a Gatecrash faked keeps its crack; run out, or lost with him, it does not', () => {
  const fake = first<GatecrashShape>([effect(TETHER, 10000, 14000, 0, 0, 190)])
  assert.deepEqual([fake.end, fake.fake, fake.until, fake.jump, fake.leaves], ['fake', 14000, 44400, null, null])
  assert.equal(first<GatecrashShape>([effect(TETHER, 10000, 30050, 0, 0, 190)]).end, 'timeout')
  assert.equal(first<GatecrashShape>([effect(TETHER, 10000, 14000, 0, 0, 190)], { me: way(() => [0, 0, 200], 13900), kills: [{ victim: YO, t: 13900 }] }).end, 'death')
  assert.equal(first<GatecrashShape>([effect('Pawn_Stealth_E_TeleporterStationary_FakeTP_C', 45000, 49950, 0, 0, 190)]).end, 'gone')
  assert.equal(first<GatecrashShape>([effect(TETHER, 10000, 14000, 0, 0, 190)], { team: 'ENEMY' }).side, 'enemy')
})

test('a Dimensional Drift: hidden 0.95 s after the cast, out before he holds a weapon again', () => {
  const held = (t: number) => t >= 9000 && t < 18000 ? MASK : GUN, casts = [{ t: 10000, round: 1, player: YO, slot: 'X', x: 0, y: 0 }]
  const s = first<DriftShape>([], { casts, me: way(t => [t / 10, 0, 200], Infinity, held) })
  assert.deepEqual([s.kind, s.effect, s.equip, s.cast, s.hidden, s.to], ['drift', -1, 8950, 10000, 10950, 17100])
  // He already runs at 9 m/s when the bundle has the cast: that is the moment he hides.
  assert.equal(first<DriftShape>([], { casts, me: way(t => [t * 0.9, 0, 200], Infinity, held) }).hidden, 10000)
  assert.equal(first<DriftShape>([], { casts, me: way(() => [0, 0, 200], 14000, held), kills: [{ victim: YO, t: 14000 }] }).to, 14000)
})

test('no heights, or someone else\'s ultimate: no shapes', () => {
  assert.deepEqual(yoruShapes(bundleOf([effect(DECOY, 10000, 13000, 0, 0, undefined)])), [])
  assert.deepEqual(yoruShapes(bundleOf([], { casts: [{ t: 10000, round: 1, player: FOE, slot: 'X', x: 0, y: 0 }] })), [])
})
