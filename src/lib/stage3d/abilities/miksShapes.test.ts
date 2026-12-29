/**
 * Unit tests for Miks's abilities in 3D out of a 0.9.x bundle (`npm test`): a speaker that heals who is hurt and near, one that dazes, one that
 * was shot, a Harmonize for the teammate he looks at (renewed by a kill, cut by a death), one behind a wall, one for himself, a smoke, a
 * Bassquake and who it deafens, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { miksShapes, pickOption, type BassquakeShape, type HarmonizeShape, type MpulseShape, type WaveformShape } from './miksShapes.ts'

const MIKS = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000004', OTHER = 'aaaaaaaa-0000-0000-0000-000000000005', FOE = 'bbbbbbbb-0000-0000-0000-000000000002', REYNA = 'bbbbbbbb-0000-0000-0000-000000000003'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second, at [x, y], looking along x. */
const stand = (x: number, y: number, to = 60000): Rows => Array.from({ length: to / 100 + 1 }, (_, i) => [i * 100, x, y, 0, 1, null, 200, 0])
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: MIKS, team: 'ALLY', agentId: 'm' }, { subject: MATE, team: 'ALLY', agentId: 'x' }, { subject: OTHER, team: 'ALLY', agentId: null }, { subject: FOE, team: 'ENEMY', agentId: 'y' }, { subject: REYNA, team: 'ENEMY', agentId: 'a3bfb853-43b2-7238-a4f1-ad90e9e46bcc' }],
    effects: [], casts: [], kills: [], weapons: [], rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }],
    tracks: { hz: 10, fields: [], byPlayer: { [MIKS]: stand(0, 0), ...byPlayer } }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Iris', cls, x, y, z: 100, owner: MIKS, ...more }) as unknown as ReplayEffect
const HEAL = 'Projectile_Thumper_Heal_C', HEALER = 'GameObject_Thumper_Heal_C', DAZER = 'GameObject_Thumper_Concuss_C', SMOKE = 'GameObject_Iris_E_Smoke_C', WAVE = 'GameObject_Iris_X_SonicWave_C'
/** Miks's smoke, which says whose the Q casts are. */
const his = effect(SMOKE, 1000, 19250, 9000, 9000)
const cast = (t: number) => ({ t, round: 1, player: MIKS, slot: 'Q', x: 0, y: 0 })

test('a healing speaker: its flight, its three beats, who near it is hurt', () => {
  const vitals = { [MATE]: [[9000, 60, 0]], [OTHER]: [[9000, 40, 0]], [FOE]: [[9000, 40, 0]] }
  const b = bundleOf({ effects: [effect(HEAL, 9500, 10000, 0, 0, { flight: [[9500, 0, 0, 200, 2900, 0, 0]] }), effect(HEALER, 10000, 15004, 1000, 0, { rot: [0, 90, 0] })], vitals }, { [MATE]: stand(1200, 0), [OTHER]: stand(2000, 0), [FOE]: stand(1000, 100) })
  const [s] = miksShapes(b) as MpulseShape[]
  assert.deepEqual([s.kind, s.heal, s.launch, s.landed, s.end, s.how, s.yaw, s.effects], ['mpulse', true, 9500, 10000, 15004, 'done', 90, [1, 0]])
  assert.deepEqual(s.beats, [11002, 13003, 15004])
  assert.deepEqual(s.healed.map(h => [h.who, h.from, h.to]), [[MATE, 10000, 15004]])
  assert.deepEqual(s.track[s.track.length - 1].slice(0, 4), [10000, 0, 10, 1])
})

test('someone whole is not healed until they are hurt', () => {
  const b = bundleOf({ effects: [effect(HEALER, 10000, 15004, 1000, 0)], vitals: { [MATE]: [[12500, 70, 0]] } }, { [MATE]: stand(1200, 0), [OTHER]: stand(1100, 0) })
  assert.deepEqual((miksShapes(b)[0] as MpulseShape).healed.map(h => [h.who, h.from, h.to]), [[MATE, 12500, 15004]])
})

test('a dazing speaker that was shot after its first beat', () => {
  const b = bundleOf({ effects: [effect(DAZER, 10000, 12100, 1000, 0, { lastHit: 12000 })] }, { [FOE]: stand(1300, 0), [MATE]: stand(1000, 0), [REYNA]: stand(1800, 0) })
  const [s] = miksShapes(b) as MpulseShape[]
  assert.deepEqual([s.heal, s.how, s.end, s.beats, s.track], [false, 'shot', 12000, [11002], []])
  assert.deepEqual(s.dazed.map(h => [h.who, h.from, h.to]), [[FOE, 11002, 13002]])
})

test('Harmonize: the teammate closest to his aim, again from a kill by either', () => {
  const kills = [{ t: 15000, round: 1, killer: MATE, victim: FOE }, { t: 40000, round: 1, killer: MIKS, victim: REYNA }]
  const s = miksShapes(bundleOf({ effects: [his], casts: [cast(10000)], kills }, { [MATE]: stand(2000, 50), [OTHER]: stand(2000, 400) })).find(x => x.kind === 'harmonize') as HarmonizeShape
  assert.deepEqual([s.effect, s.own, s.launch, s.again, s.end], [-1, false, 9992, [15008], 23013])
  assert.deepEqual(s.stimmed.map(h => [h.who, h.from, h.to]), [[MATE, 10095, 23013], [MIKS, 10095, 23013]])
  assert.deepEqual(s.options.map(o => o.stimmed[0].who), [MATE, OTHER, MIKS])
  // (a wall in front of the first one: it was the second's)
  pickOption(s, h => h.who !== MATE)
  assert.deepEqual([s.own, s.stimmed[0].who, s.again, s.end], [false, OTHER, [], 18100])
})

test('Harmonize with nobody near his aim is his own; a death ends it for the one who died', () => {
  const alone = miksShapes(bundleOf({ effects: [his], casts: [cast(10000)] }, { [MATE]: stand(-2000, 0) })).find(x => x.kind === 'harmonize') as HarmonizeShape
  assert.deepEqual([alone.own, alone.stimmed.map(h => h.who), alone.end], [true, [MIKS], 18100])
  const both = miksShapes(bundleOf({ effects: [his], casts: [cast(10000)], kills: [{ t: 13000, round: 1, killer: FOE, victim: MATE }] }, { [MATE]: stand(2000, 0) })).find(x => x.kind === 'harmonize') as HarmonizeShape
  assert.deepEqual(both.stimmed.map(h => h.to), [13000, 18100])
})

test('a smoke, and one a new round cut', () => {
  const [a, b] = miksShapes(bundleOf({ effects: [effect(SMOKE, 10000, 28250, 500, 700), effect(SMOKE, 95000, 100500, 0, 0)] })) as WaveformShape[]
  assert.deepEqual([a.kind, a.end, a.cut, a.at], ['waveform', 28250, false, [7, 5, 1]])
  assert.equal(b.cut, true)
})

test('Bassquake deafens everyone in the wedge, his own team too, but not a Reyna in Dismiss', () => {
  const b = bundleOf({ effects: [effect(WAVE, 10000, 19609, 0, 0)], casts: [{ t: 11000, round: 1, player: REYNA, slot: 'E', x: 0, y: 0 }] }, { [FOE]: stand(3000, 1000), [MATE]: stand(500, 0), [OTHER]: stand(500, 900), [REYNA]: stand(1000, 0) })
  const [s] = miksShapes(b) as BassquakeShape[]
  assert.deepEqual([s.kind, s.blast, s.end], ['bassquake', 11605, 19609])
  assert.deepEqual(s.deaf.map(h => [h.who, h.from, h.to]), [[MATE, 11605, 19608], [FOE, 11605, 19608]])
})

test('one that Miks did not live to clap has no blast', () => {
  const [s] = miksShapes(bundleOf({ effects: [effect(WAVE, 10000, 10900, 0, 0)], kills: [{ t: 10800, round: 1, killer: FOE, victim: MIKS }] }, { [FOE]: stand(1000, 0) })) as BassquakeShape[]
  assert.deepEqual([s.blast, s.deaf], [null, []])
})

test('a bundle without heights, and one without Miks, give none', () => {
  assert.deepEqual(miksShapes(bundleOf({ effects: [effect(SMOKE, 10000, 28250, 0, 0, { z: undefined })], casts: [cast(9000)] })), [])
  assert.deepEqual(miksShapes(bundleOf({ casts: [cast(9000)] })), [])
})
