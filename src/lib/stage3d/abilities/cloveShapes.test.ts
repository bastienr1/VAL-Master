/**
 * Unit tests for Clove's 3D shapes out of a 0.9.0 bundle (`npm test`): a small hand-made bundle with a
 * Ruse cast alive by the player's Clove, Ruses cast after death (no owner in the replay: whose is told by
 * who is dead then, and by the nearest E cast when both are), and one from a bundle without heights.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayCast, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import type { Vec3 } from './razeShapes.ts'
import { RUSE_LIFE_MS, cloveShapes } from './cloveShapes.ts'

const CLOVE = 'aaaaaaaa-0000-0000-0000-000000000001'
const FOE_CLOVE = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE = 'cccccccc-0000-0000-0000-000000000003'
const ALIVE = 'GameObject_Smonk_NewSmoke_C'
const DEAD = 'GameObject_Smonk_NewSmoke_PDS_C'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === CLOVE }) as unknown as ReplayPlayer
const smoke = (cls: string, start: number, at: Vec3 | [number, number], owner: string | null): ReplayEffect => ({
  start, end: start + (cls === DEAD ? 7000 : 15000), kind: 'ability', agent: 'Smonk', cls,
  x: at[0], y: at[1], ...(at.length === 3 ? { z: at[2] } : {}), owner,
})
const cast = (t: number, player: string, slot = 'E'): ReplayCast => ({ t, round: 1, player, slot, x: null, y: null })
const kill = (t: number, victim: string): ReplayKill => ({ t, round: 1, killer: FOE, victim }) as unknown as ReplayKill
// Two rounds: from 0 and from 100 s.
const bundleOf = (effects: ReplayEffect[], casts: ReplayCast[] = [], kills: ReplayKill[] = []) =>
  ({
    players: [player(CLOVE, 'ALLY'), player(FOE_CLOVE, 'ENEMY'), player(FOE, 'ENEMY')], effects, casts, kills,
    rounds: [{ buyStartMs: 0 }, { buyStartMs: 100000 }],
  }) as unknown as ReplayBundle

test('Ruse cast alive: its centre on the stage axes, its life from its actor, its owner\'s side', () => {
  const [ruse, ...rest] = cloveShapes(bundleOf([smoke(ALIVE, 40000, [1200, -3400, 165], CLOVE)]))
  assert.equal(rest.length, 0)
  assert.equal(ruse.kind, 'ruse')
  assert.equal(ruse.cast, 'alive')
  assert.equal(ruse.side, 'ally')
  assert.deepEqual(ruse.centre, [-34, 12, 1.65])
  assert.deepEqual(ruse.effects, [0])
  assert.equal(ruse.open, 40000)
  assert.equal(ruse.from, 40000)
  assert.equal(ruse.until, 40000 + RUSE_LIFE_MS.alive)
  assert.equal(ruse.close, 55000)
})

const twoCloves = [smoke(ALIVE, 10000, [0, 0, 100], CLOVE), smoke(ALIVE, 12000, [500, 0, 100], FOE_CLOVE)]
const theirCasts = [cast(10400, CLOVE), cast(12500, FOE_CLOVE)]

test('Ruse cast after death: no owner in the replay, so the Clove who is dead then', () => {
  // As in 2de69be2 round 1: the living Clove casts 0.15 s from it, the dead one 0.79 s.
  const bundle = bundleOf(
    [...twoCloves, smoke(DEAD, 170000, [900, 900, 120], null)],
    [...theirCasts, cast(170150, CLOVE), cast(170790, FOE_CLOVE)],
    [kill(95000, CLOVE), kill(165000, FOE_CLOVE)],   // the ally Clove's death in the round before does not count
  )
  const ruses = cloveShapes(bundle)
  assert.equal(ruses.length, 3)
  const dead = ruses[2]
  assert.equal(dead.cast, 'dead')
  assert.equal(dead.side, 'enemy')
  assert.equal(dead.until, 170000 + RUSE_LIFE_MS.dead)
})

test('Ruse cast after death with both Cloves dead: the one whose E cast is nearest', () => {
  const bundle = bundleOf(
    [...twoCloves, smoke(DEAD, 160000, [900, 900, 120], null)],
    [
      ...theirCasts,
      cast(159000, CLOVE),           // 1.0 s before: the farther one
      cast(160520, FOE_CLOVE),       // 0.52 s after: hers
      cast(160100, FOE, 'E'),        // not a Clove
      cast(160050, CLOVE, 'Q'),      // not her Ruse
    ],
    [kill(140000, CLOVE), kill(150000, FOE_CLOVE), kill(170000, FOE)],
  )
  assert.equal(cloveShapes(bundle)[2].side, 'enemy')
})

test('Ruse cast after death with no death or cast to go by: the only Clove of the match, else the ally look', () => {
  const one = cloveShapes(bundleOf([smoke(ALIVE, 10000, [0, 0, 100], FOE_CLOVE), smoke(DEAD, 60000, [0, 0, 100], null)]))
  assert.equal(one[1].side, 'enemy')
  const two = cloveShapes(bundleOf([...twoCloves, smoke(DEAD, 60000, [0, 0, 100], null)]))
  assert.equal(two[2].side, 'ally')
  const none = cloveShapes(bundleOf([smoke(DEAD, 60000, [0, 0, 100], null)], [cast(60300, FOE_CLOVE)], [kill(50000, FOE_CLOVE)]))
  assert.equal(none[0].side, 'ally', 'someone with no Ruse of her own is not a Clove')
})

test('A bundle without heights (before 0.9.0) gives no Ruse', () => {
  assert.deepEqual(cloveShapes(bundleOf([smoke(ALIVE, 40000, [1200, -3400], CLOVE)])), [])
})
