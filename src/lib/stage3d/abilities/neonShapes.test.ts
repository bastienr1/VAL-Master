/**
 * Unit tests for Neon's abilities in 3D out of a 0.9.x bundle (`npm test`): a lane with who its walls blind and its points on the map, a bolt
 * with two circles and who they concuss, runs and a slide, an Overdrive with a beam, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { neonShapes, type FastLaneShape, type HighGearShape, type OverdriveShape, type RelayBoltShape } from './neonShapes.ts'
import { aimWay, lanePoints } from './neonMap.js'

const NEON = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000002', FOE = 'bbbbbbbb-0000-0000-0000-000000000003', AGENT = 'bb2a4828-46eb-8cd1-e765-15848195d751'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second: where at each second, [x, y], what is held, alive. */
const rows = (from: number, to: number, at: (s: number) => [number, number], held: (s: number) => number | null = () => null, dead = Infinity): Rows =>
  Array.from({ length: (to - from) / 100 + 1 }, (_, i) => { const t = from + i * 100, [x, y] = at(i / 10); return [t, x, y, 0, t < dead ? 1 : 0, held(i / 10), 190, 0] })
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: NEON, team: 'ALLY', agentId: AGENT }, { subject: MATE, team: 'ALLY', agentId: 'x' }, { subject: FOE, team: 'ENEMY', agentId: 'y' }], effects: [], casts: [], kills: [],
    weapons: [{ cls: 'Ability_Sprinter_E_Sprint_Production_C' }, { cls: 'Gun_Sprinter_X_HeavyLightningGun_Production_C' }],
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Sprinter', cls, x, y, z: 270, owner: NEON, ...more }) as unknown as ReplayEffect

test('a lane: its length in steps of 1.25 m, its times, and who walks through a wall', () => {
  // The mate crosses it 5 m on, from y = -4 m to 4 m at 1 m/s: in the walls (1.75 m to each side, 85 cm thick each way) twice.
  const b = bundleOf({
    effects: [
      effect('GameObject_Sprinter_4_Tunnel_C', 10000, 16716, 0, 0, { rot: [5, 0, 0] }), effect('Projectile_Neon_C_Tunnel_C', 10000, 10200, 100, 0, { rot: [5, 0, 0], pop: [10200, 2080, 0, 500] }),
      effect('Projectile_Neon_C_Tunnel_Cosmetic_C', 10000, 10400, 50, 0, { flight: [[10000, 50, 0, 270, 5000, 0, 0], [10390, 2000, 0, 270, 5000, 0, 0]] }),
    ],
  }, { [MATE]: rows(10000, 20000, s => [500, -400 + s * 100]) })
  const [s] = neonShapes(b) as FastLaneShape[]
  assert.deepEqual([s.kind, s.side, s.effects, s.length, s.built, s.stands, s.end, s.close, s.ballEnd], ['fastlane', 'ally', [0, 1, 2], 20, 10200, 10600, 14600, 16716, 10400])
  assert.deepEqual(s.blinded.map(h => h.who), [MATE])
  assert.ok(Math.abs(s.blinded[0].from - 11410) <= 20 && Math.abs(s.blinded[0].to - 13100) <= 20, JSON.stringify(s.blinded.map(h => [h.from, h.to])))
})

test("the lane's points: on the floor, over a gap, to where it ends", () => {
  const p = lanePoints((_x, y) => (y > 11 ? null : y > 4 && y < 6 ? null : y > 6 ? 2 : 1), [0, 0, 2.7], 0, 20)
  assert.deepEqual([p.length, p[4], p[p.length - 1]], [9, [0, 5, 1], [0, 10, 2]])
  assert.ok(aimWay(90, 0)[0] > 0.999 && aimWay(0, 90)[2] > 0.999)
})

test('a bolt with two hits: the circles, and who the second one concusses', () => {
  const b = bundleOf({
    effects: [
      effect('Projectile_Sprinter_4_GroundStrike_C', 30000, 30600, 0, 0, { flight: [[30000, 0, 0, 270, 4000, 0, 0], [30400, 1600, 0, 230, -2000, 0, 0]], pop: [30600, 1200, 0, 230] }),
      effect('GameObject_Sprinter_Q_ElectricSphere_C', 30400, 31400, 1600, 0, { z: 100 }), effect('GameObject_Sprinter_Q_ElectricSphere_C', 30600, 31600, 1200, 0, { z: 100 }),
    ],
    kills: [{ t: 32600, round: 1, killer: NEON, victim: FOE }],
  }, { [FOE]: rows(30000, 32600, () => [1000, 300]), [MATE]: rows(30000, 36000, () => [1200, 600]) })
  const s = neonShapes(b)[0] as RelayBoltShape
  assert.deepEqual([s.kind, s.effects, s.landed, s.hits.map(h => [h.t, h.blast])], ['relaybolt', [0, 1, 2], 30600, [[30400, 31400], [30600, 31600]]])
  assert.deepEqual(s.hits[1].who.map(h => [h.who, h.from, h.to]), [[FOE, 31600, 32600]])
})

test('a run that ends in a slide, and one that does not', () => {
  // 9 m/s for two seconds, a slide, still, then a run seen by what she holds.
  const track = rows(40000, 50000, s => [s < 2 ? s * 900 : 1800 + Math.min(s - 2, 0.6) * 1100, 0], s => (s > 6 && s < 7.5 ? 0 : null))
  const got = (neonShapes(bundleOf({ kits: { [NEON]: { E: [[0, 1], [42000, 0], [42617, 1]] } } }, { [NEON]: track })) as HighGearShape[]).map(s => [s.kind, s.launch, s.end, s.slide, s.close])
  assert.deepEqual(got, [['highgear', 40000, 42000, 42000, 42617], ['highgear', 46000, 47400, null, 47400]])
})

test('an Overdrive: as long as the gun is hers, a beam where it hits', () => {
  const her = rows(60000, 72000, () => [0, 0], s => (s <= 8 ? 1 : null)), foe = rows(60000, 72000, () => [1000, 0])
  const b = bundleOf({ casts: [{ t: 60000, round: 1, player: NEON, slot: 'X', x: 0, y: 0 }], vitals: { [FOE]: [[60500, 90, 0], [63000, 72, 0], [63100, 54, 0], [66000, 36, 0]] } }, { [NEON]: her, [FOE]: foe })
  const s = neonShapes(b)[0] as OverdriveShape
  assert.deepEqual([s.kind, s.effect, s.end, s.hits.map(h => h[0]), s.beams.map(x => [x.from, x.to])], ['overdrive', -1, 68060, [63000, 63100, 66000], [[62950, 63350], [65950, 66250]]])
  assert.ok(s.beams[0].aims.some(a => a[6] !== null && Math.abs(a[6] - 9.7) < 0.1) && s.beams[0].aims.some(a => a[6] === null))
})

test('no heights: no shapes', () => {
  assert.deepEqual(neonShapes(bundleOf({ effects: [effect('GameObject_Sprinter_4_Tunnel_C', 10000, 16716, 0, 0, { z: undefined, rot: [0, 0, 0] })] })), [])
})
