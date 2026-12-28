/**
 * Unit tests for Reyna's Devour in 3D out of a 0.9.x bundle (`npm test`): an orb drained, one that ran out, one her Dismiss took, two up
 * at once, her ultimate's own drain, and the bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayCast, ReplayEffect, ReplayPlayer } from '../../replayBundle.ts'
import { devourShapes } from './devourShapes.ts'

const REYNA = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'

const orb = (start: number, end: number, x = 1000, y = 0, extra: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start, end, kind: 'device', agent: 'Vampire', cls: 'GameObject_Vampire_Q_Heal_HealPool_High_C', x, y, z: 500, owner: REYNA, rot: [0, 0, 0], ...extra,
}) as unknown as ReplayEffect
const cast = (t: number, slot = 'Q', player = REYNA): ReplayCast => ({ t, round: 1, player, slot, x: 0, y: 0 })
/** She stands still at the origin, looking along +X, from 0 to 20 s. */
const bundleOf = (effects: ReplayEffect[], casts: ReplayCast[] = [], team: 'ALLY' | 'ENEMY' = 'ENEMY') => ({
  players: [{ subject: REYNA, team, isMe: false }, { subject: ME, team: 'ALLY', isMe: true }] as unknown as ReplayPlayer[],
  tracks: { hz: 8, fields: [], byPlayer: { [REYNA]: Array.from({ length: 161 }, (_, i) => [i * 125, 0, 0, 0, 1, 0, 600, 0]) } },
  effects, casts, kills: [], rounds: [{ n: 1, buyStartMs: 0 }],
}) as unknown as ReplayBundle

test('an orb she drains: from her cast to its end, with her way', () => {
  const [s] = devourShapes(bundleOf([orb(5000, 8900)], [cast(5900)]))
  assert.equal(s.use, 5900)
  assert.equal(s.expired, false)
  assert.equal(s.auto, false)
  assert.equal(s.side, 'enemy')
  assert.deepEqual(s.at, [0, 10, 5])
  assert.deepEqual([s.from, s.until], [5000, 9900])
  assert.deepEqual(s.effects, [0])
  assert.ok(s.path[0][0] >= 5700 && s.path[0][0] <= 5900 && s.path.at(-1)![0] >= 8900)
  assert.deepEqual(s.path[0].slice(1), [0, 0, 6])
})

test('one nobody used runs out at 3 s; one gone sooner was taken by her Dismiss', () => {
  const [out, taken] = devourShapes(bundleOf([orb(5000, 8003), orb(9000, 9700)], [cast(9700, 'E')], 'ALLY'))
  assert.deepEqual([out.use, out.expired, out.side], [null, true, 'ally'])
  assert.deepEqual([taken.use, taken.expired], [null, false])
  assert.deepEqual(out.path, [])
})

test('of two up at the cast she drains the one she looks at', () => {
  const two = devourShapes(bundleOf([orb(5000, 8000, -1000), orb(5200, 8900)], [cast(5900)]))
  assert.deepEqual(two.map(s => s.use), [null, 5900])
})

test("another player's cast, and one outside its time, drain nothing", () => {
  assert.equal(devourShapes(bundleOf([orb(5000, 8003)], [cast(5900, 'Q', ME), cast(4000), cast(8500)]))[0].use, null)
})

test("her ultimate's own drain starts by itself", () => {
  const [s] = devourShapes(bundleOf([orb(5000, 7500, 1000, 0, { cls: 'GameObject_Vampire_Q_Heal_HealPool_AutoActivate_C' })]))
  assert.deepEqual([s.auto, s.use, s.expired], [true, 5000, false])
  assert.ok(s.path.length > 10)
})

test('no heights, no shapes', () => {
  assert.deepEqual(devourShapes(bundleOf([orb(5000, 8000, 0, 0, { z: undefined })])), [])
})
