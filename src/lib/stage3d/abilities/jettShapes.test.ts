/**
 * Unit tests for Jett's Cloudburst in 3D out of a 0.9.x bundle (`npm test`): a ball bent on its way with its smoke, one of the other team
 * the round's end cuts short, one without its zone, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { jettShapes } from './jettShapes.ts'

const JETT = 'aaaaaaaa-0000-0000-0000-000000000001', FOE = 'bbbbbbbb-0000-0000-0000-000000000002'
const BALL = 'Projectile_Wushu_4_Smoke_C', ZONE = 'GameObject_Wushu_4_SmokeZone_C'
const bundleOf = (effects: ReplayEffect[], team = 'ALLY') =>
  ({
    match: { durationMs: 200000 }, players: [{ subject: JETT, team }, { subject: FOE, team: team === 'ALLY' ? 'ENEMY' : 'ALLY' }], effects, casts: [], kills: [], weapons: [],
    rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], tracks: { hz: 10, fields: [], byPlayer: {} }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] },
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: Partial<ReplayEffect> = {}): ReplayEffect => ({ start, end, kind: 'smoke', agent: 'Wushu', cls, x, y, z: 100, owner: JETT, ...more }) as unknown as ReplayEffect
// It flies along x, then she bends it to y.
const flight = [[10005, 0, 0, 200, 3000, 0, 0], [10100, 300, 0, 200, 3000, 0, 0], [10200, 600, 0, 190, 2100, 2100, -100], [10300, 700, 300, 180, 0, 3000, -100]] as unknown as ReplayEffect['flight']

test('a ball bent on its way, and its smoke where the zone is', () => {
  const [s] = jettShapes(bundleOf([effect(BALL, 10000, 13400, 0, 0, { flight, pop: [10400, 700, 600, 170] as never }), effect(ZONE, 10400, 13395, 700, 540)]))
  assert.deepEqual([s.kind, s.side, s.effects, s.from, s.launch, s.landed, s.close, s.until], ['cloudburst', 'ally', [0, 1], 10000, 10000, 10400, 13395, 13820])
  assert.deepEqual(s.at, [5.4, 7, 1])
  // From the throw itself, each sample as it is: the bend is in them.
  assert.deepEqual(s.track.map(r => r[0]), [10000, 10005, 10100, 10200, 10300])
  assert.deepEqual(s.track[4].slice(1, 4), [3, 7, 1.8])
})

test('the other team, cut short by the round; one whose zone is not there', () => {
  const [late] = jettShapes(bundleOf([effect(BALL, 98000, 99000, 0, 0, { flight: [], pop: [98500, 300, 0, 100] as never }), effect(ZONE, 98500, 100000, 300, 0)], 'ENEMY'))
  assert.deepEqual([late.side, late.until, late.track.length], ['enemy', 100000, 1])
  const [alone] = jettShapes(bundleOf([effect(BALL, 10000, 10900, 0, 0, { flight, pop: [10400, 700, 600, 170] as never })]))
  assert.deepEqual([alone.effects, alone.at, alone.close], [[0], [6, 7, 1.7], 13400])
})

test('no heights, no throw: no shapes', () => {
  assert.deepEqual(jettShapes(bundleOf([effect(BALL, 10000, 13400, 0, 0, { z: undefined, pop: [10400, 0, 0, 0] as never })])), [])
  assert.deepEqual(jettShapes(bundleOf([effect(ZONE, 10400, 13395, 0, 0)])), [])
})
