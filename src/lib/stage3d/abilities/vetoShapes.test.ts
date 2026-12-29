/**
 * Unit tests for Veto's abilities in 3D out of a 0.9.x bundle (`npm test`): a cone he jumps to, one shot, a trap that holds who has no wall in
 * between, one that was recalled, an Interceptor's run with what it shot, a recalled one, Evolution with a healing, devices off while he is
 * suppressed or dead, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { vetoShapes, type ChokeholdShape, type CrosscutShape, type EvolutionShape, type InterceptorShape } from './vetoShapes.ts'
import { caught, offSpans } from './vetoMap.js'

const VETO = 'aaaaaaaa-0000-0000-0000-000000000001', FOE = 'bbbbbbbb-0000-0000-0000-000000000002', OTHER = 'bbbbbbbb-0000-0000-0000-000000000003'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second, at [x, y] as `at` says. */
const rows = (from: number, to: number, at: (t: number) => [number, number], dead = Infinity): Rows => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => { const t = from + i * 100; return [t, ...at(t), 0, t < dead ? 1 : 0, null, 190, 0] })
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: VETO, team: 'ALLY', agentId: '92eeef5d-43b5-1d4a-8d03-b3927a09034b' }, { subject: FOE, team: 'ENEMY', agentId: 'x' }, { subject: OTHER, team: 'ENEMY', agentId: 'y' }], effects: [], casts: [], kills: [], weapons: [],
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Pine', cls, x, y, z: 100, owner: VETO, ...more }) as unknown as ReplayEffect
const kill = (t: number, victim: string) => ({ t, round: 1, killer: victim === VETO ? FOE : VETO, victim })
const BEACON = 'GameObject_Pine_4_UsableTeleport_C', NADE = 'Projectile_Pine_Q_TrapGrenade_C', TRAP = 'GameObject_Pine_Q_SeizeTrap_C', HOLD = 'GameObject_Pine_Q_Tether_SphereExpansion_C', BALL = 'Projectile_Pine_E_RadEaterSpawner_C', POD = 'Pawn_Pine_E_RadEater_C'

test('a cone he jumps to: when he pressed, his way before, gone after', () => {
  const b = bundleOf({ effects: [effect(BEACON, 10000, 21620, 1000, 0, { rot: [0, 90, 0] })] }, { [VETO]: rows(9000, 30000, t => (t < 20850 ? [0, 0] : [1000, 0])) })
  const [s] = vetoShapes(b) as CrosscutShape[]
  assert.deepEqual([s.kind, s.side, s.effects, s.how, s.yaw, s.shown, s.end], ['crosscut', 'ally', [0], 'used', 90, 10201, 21620])
  assert.deepEqual(s.jumps.map(j => [j.t, j.at, j.stays, j.to]), [[20000, 20822, false, [0, 10, 2]]])
  assert.ok(s.jumps[0].path.every(r => r[2] === 0) && s.jumps[0].after.every(r => r[2] === 10))
})

test('a cone that was shot, one that stands until the round ends, off from his death', () => {
  const got = vetoShapes(bundleOf({ effects: [effect(BEACON, 10000, 15000, 1000, 0, { lastHit: 15000 }), effect(BEACON, 20000, 100000, 1000, 0)], kills: [kill(50000, VETO)] }, { [VETO]: rows(9000, 50000, () => [0, 0]) })) as CrosscutShape[]
  assert.deepEqual(got.map(s => [s.how, s.jumps.length, s.off]), [['shot', 0, []], ['round', 0, [{ from: 50000, to: 100000 }]]])
})

test('a trap: armed, set off, who it holds and who a wall keeps', () => {
  const b = bundleOf({
    effects: [effect(NADE, 10000, 11000, 0, 0, { flight: [[10000, 0, 0, 100, 1000, 0, 0]], pop: [11000, 1000, 0, 100] }), effect(TRAP, 11010, 20000, 1000, 0), effect(HOLD, 20000, 24500, 1000, 0)],
    kills: [kill(22000, FOE)],
  }, { [FOE]: rows(15000, 22000, () => [1000, 300]), [OTHER]: rows(15000, 30000, () => [1000, 900]) })
  const [s] = vetoShapes(b) as ChokeholdShape[]
  assert.deepEqual([s.kind, s.how, s.effects, s.land, s.armed, s.wind, s.hold, s.end, s.at], ['chokehold', 'held', [0, 1, 2], 11000, 12604, 19500, 20000, 24500, [0, 10, 1]])
  // 3 m away while the wave goes 6.58 m; until their death. The other one is out of reach.
  assert.deepEqual(s.who.map(h => [h.who, h.to]), [[FOE, 22000]])
  assert.ok(s.who[0].from > 20060 && s.who[0].from < 20200)
  assert.equal(caught(() => null, s.at, s.who).length, 1)
  assert.equal(caught(() => ({ t: 1 }), s.at, s.who).length, 0)
})

test('a trap recalled gives its charge back; without, it was shot', () => {
  const effects = [effect(NADE, 10000, 11000, 0, 0, { pop: [11000, 1000, 0, 100] }), effect(TRAP, 11000, 20000, 1000, 0)]
  assert.equal(vetoShapes(bundleOf({ effects, kits: { [VETO]: { Q: [[9000, 1], [10000, 0], [20005, 1]] } } }))[0].how, 'recalled')
  assert.equal(vetoShapes(bundleOf({ effects }))[0].how, 'shot')
})

test('an Interceptor that ran: at work for nine seconds, what it shot', () => {
  const nade = (start: number, end: number, popped: boolean) => effect('Projectile_X_C', start, end, 1000, 500, { owner: FOE, ...(popped ? { pop: [end, 1000, 500, 100] } : {}) })
  const effects = [effect(BALL, 10000, 10300, 0, 0), effect(POD, 10300, 21000, 1000, 0), nade(1000, 2000, true), nade(3000, 4000, true), nade(5000, 6000, true), nade(6000, 7000, true), nade(7000, 8000, true), nade(14000, 15000, false)]
  const [s] = vetoShapes(bundleOf({ effects })) as InterceptorShape[]
  assert.deepEqual([s.kind, s.how, s.up, s.active, s.end, s.effects], ['interceptor', 'timeout', 10300, 11997, 21000, [0, 1]])
  assert.deepEqual(s.shots, [{ t: 15000, to: [5, 10, 1] }])
  // Its charge back 30 s later: it was recalled.
  const [r] = vetoShapes(bundleOf({ effects, kits: { [VETO]: { E: [[9000, 1], [10000, 0], [51000, 1]] } } })) as InterceptorShape[]
  assert.deepEqual([r.how, r.active, r.shots.length], ['recalled', null, 0])
})

test('Evolution: from the cast to his death, each healing', () => {
  const b = bundleOf({ casts: [{ t: 10000, round: 1, player: VETO, slot: 'X', x: 0, y: 0 }], vitals: { [VETO]: [[9000, 100, 0], [12000, 60, 0], [14000, 62, 0], [14050, 64, 0], [14100, 66, 0], [20000, 0, 0]] }, kills: [kill(20000, VETO)] }, { [VETO]: rows(9000, 20000, () => [0, 0], 20000) })
  const [s] = vetoShapes(b) as EvolutionShape[]
  assert.deepEqual([s.kind, s.effect, s.done, s.end, s.how, s.heals], ['evolution', -1, 10996, 20000, 'dead', [[13946, 14100]]])
})

test('off spans: joined, and not for a pulse a wall kept off him', () => {
  const by = { at: [0, 0, 1], hold: { from: 100, path: [[100, 0, 8, 1]] } }
  assert.deepEqual(offSpans(() => null, [{ from: 100, to: 8100, by }, { from: 5000, to: 9000 }]), [[100, 9000]])
  assert.deepEqual(offSpans(() => ({ t: 2 }), [{ from: 100, to: 8100, by }, { from: 9000, to: 9500 }]), [[9000, 9500]])
})

test('an old bundle without heights gives nothing', () => {
  assert.deepEqual(vetoShapes(bundleOf({ effects: [{ ...effect(BEACON, 10000, 12000, 0, 0), z: undefined }], casts: [{ t: 10000, round: 1, player: VETO, slot: 'X', x: 0, y: 0 }] })), [])
})
