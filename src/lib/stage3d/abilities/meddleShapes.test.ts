/**
 * Unit tests for Clove's Meddle in 3D out of a 0.9.x bundle (`npm test`): the enemy's Meddle of 2c2bf382 round 7
 * (its projectile and burst as the bundle keeps them), one without `pop`, an ally's, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayPlayer } from '../../replayBundle.ts'
import { MEDDLE_TIMES, meddleShapes } from './meddleShapes.ts'

const CLOVE = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === ME }) as unknown as ReplayPlayer
const bundleOf = (effects: ReplayEffect[], cloveTeam: 'ALLY' | 'ENEMY' = 'ENEMY') =>
  ({ players: [player(CLOVE, cloveTeam), player(ME, 'ALLY')], effects, casts: [], kills: [], rounds: [] }) as unknown as ReplayBundle

/** 2c2bf382 round 7: thrown at 759415, lying at 760346 where the explode indicator was, burst at 760846. */
const nade = (extra: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start: 759415, end: 760846, kind: 'damage_zone', agent: 'Smonk', cls: 'Projectile_Smonk_DecayNade_C', x: -201, y: -1252, z: 770,
  owner: CLOVE, rot: [4.6, 84.8, 0],
  flight: [
    [759415, -201, -1252, 770, 208, 2274, 224], [759502, -183, -1054, 785, 208, 2274, 126], [759604, -162, -823, 792, 208, 2274, 12],
    [759697, -142, -610, 789, 208, 2274, -93], [759799, -121, -379, 773, 208, 2274, -208], [759893, -102, -166, 749, 208, 2274, -313],
    [760002, -79, 82, 708, 208, 2274, -436], [760104, -58, 313, 658, 208, 2274, -550], [760205, -37, 544, 596, 208, 2274, -664],
    [760307, -16, 775, 523, 208, 2274, -779], [760346, -8, 854, 496, 0, 0, 0],
  ],
  pop: [760346, -8, 854, 496],
  ...extra,
}) as ReplayEffect
const burst = (extra: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start: 760846, end: 770847, kind: 'damage_zone', agent: 'Smonk', cls: 'GameObject_Smonk_Q_DecayExplosion_C', x: -8, y: 854, z: 496,
  owner: CLOVE, ...extra,
}) as ReplayEffect

test('Meddle: its flight to where it lies (the explode indicator), the burst as the projectile closes, the enemy\'s', () => {
  const shapes = meddleShapes(bundleOf([nade(), burst()]))
  assert.equal(shapes.length, 1)
  const [g] = shapes
  assert.equal(g.kind, 'meddle')
  assert.equal(g.side, 'enemy')
  assert.deepEqual(g.effects, [0, 1])
  assert.equal(g.launch, 759415)
  assert.equal(g.landed, 760346)
  assert.deepEqual(g.at, [8.54, -0.08, 4.96])
  assert.equal(g.burst, 760846)
  assert.equal(g.gone, 770847)
  assert.equal(g.from, 759415)
  assert.equal(g.until, 760846 + MEDDLE_TIMES.burstLookMs)
  assert.equal(g.samples, 11)
  // The track runs every 10 ms (on the 10 ms grid) from the throw, where the projectile appeared, to where it lies.
  const first = g.track[0], last = g.track[g.track.length - 1]
  assert.equal(first[0], 759420)
  assert.ok(Math.hypot(first[1] + 12.52, first[2] + 2.01, first[3] - 7.7) < 0.15, 'starts where it appeared')
  assert.deepEqual(last.slice(0, 4), [760346, 8.54, -0.08, 4.96])
  assert.ok(g.track.every((row, i) => i === 0 || row[0] > g.track[i - 1][0]), 'in time order')
  assert.ok(g.track.length > 90 && g.track.length < 96)
  // It rises, then falls to where it lies: its highest point is over its start, under 8.1 m.
  const top = Math.max(...g.track.map(row => row[3]))
  assert.ok(top > 7.7 && top < 8.1, `top ${top}`)
})

test('Meddle: without `pop` it lies at the burst\'s spot from 0.5 s before the burst; without a burst at its last sample', () => {
  const [g] = meddleShapes(bundleOf([nade({ pop: undefined }), burst()]))
  assert.equal(g.landed, 760846 - MEDDLE_TIMES.fuseMs)
  assert.deepEqual(g.at, [8.54, -0.08, 4.96])
  const [alone] = meddleShapes(bundleOf([nade({ pop: undefined })]))
  assert.deepEqual(alone.effects, [0])
  assert.deepEqual(alone.at, [8.54, -0.08, 4.96])
  assert.equal(alone.gone, 760846 + MEDDLE_TIMES.decayMs)
})

test('Meddle: an ally\'s; a burst of another Clove or long after is not its own', () => {
  const [g] = meddleShapes(bundleOf([nade(), burst({ owner: ME }), burst({ start: 770000 })], 'ALLY'))
  assert.equal(g.side, 'ally')
  assert.deepEqual(g.effects, [0])
})

test('Meddle: none from a bundle without heights (before 0.9.0), nor from a projectile that never closed', () => {
  assert.deepEqual(meddleShapes(bundleOf([nade({ z: undefined, flight: undefined, pop: undefined }), burst({ z: undefined })])), [])
  assert.deepEqual(meddleShapes(bundleOf([nade({ end: null })])), [])
})
