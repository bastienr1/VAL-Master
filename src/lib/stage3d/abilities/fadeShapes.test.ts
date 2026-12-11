/**
 * Unit tests for Fade's abilities in 3D out of a 0.9.x bundle (`npm test`): a Haunt (its landing, eye, end and drop,
 * who it showed), a Seize that fizzles and one that holds, a Prowler that bites, one shot and one that runs out,
 * Nightfall's hits, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayPawn, ReplayPlayer } from '../../replayBundle.ts'
import { FADE_TIMES, fadeShapes, type HauntShape, type NightfallShape, type ProwlerShape, type SeizeShape } from './fadeShapes.ts'

const FADE = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE = 'cccccccc-0000-0000-0000-000000000003'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === ME }) as unknown as ReplayPlayer
/** A player standing at (x, y, z) cm from `from` to `to`, a sample every 100 ms. */
const standing = (x: number, y: number, z: number, from: number, to: number) => {
  const rows = []
  for (let t = from; t <= to; t += 100) rows.push([t, x, y, 0, 1, null, z, 0])
  return rows
}
interface Extra {
  pawns?: ReplayPawn[]
  byPlayer?: Record<string, unknown[]>
  blinds?: Record<string, Array<[number, number]>>
  allReveals?: Record<string, Array<[number, number, string]>>
}
/** Fade on the other team than the bundle's player (ME); FOE on ME's. */
const bundleOf = (effects: ReplayEffect[], extra: Extra = {}) =>
  ({
    players: [player(FADE, 'ENEMY'), player(ME, 'ALLY'), player(FOE, 'ALLY')],
    effects, casts: [], kills: [], rounds: [{ n: 1, startMs: 0, endMs: 100000 }],
    pawns: { fields: [], items: extra.pawns ?? [] },
    tracks: { hz: 10, byPlayer: extra.byPlayer ?? {} },
    blinds: extra.blinds ?? {}, allReveals: extra.allReveals ?? {},
  }) as unknown as ReplayBundle

/** A Haunt thrown at 10000 along x (20 m/s, falling), its eye opening at `up` for `life` ms. */
const haunt = (flight: Array<[number, number, number, number, number, number, number]>, end: number): ReplayEffect =>
  ({ start: 10000, end, kind: 'reveal', agent: 'BountyHunter', cls: 'Projectile_E_BountyHunter_Divebomb_C', x: 0, y: 0, z: 300, owner: FADE, flight }) as unknown as ReplayEffect
const eye = (up: number, life: number): ReplayEffect =>
  ({ start: up, end: up + life, kind: 'reveal', agent: 'BountyHunter', cls: 'GameObject_BountyHunter_E_LoSReveal_Source_Reactivate_C', x: 2000, y: 0, z: 432, owner: FADE }) as unknown as ReplayEffect
const FLIGHT: Array<[number, number, number, number, number, number, number]> = [
  [10000, 0, 0, 300, 2000, 0, 100], [10500, 1000, 0, 300, 2000, 0, -100], [11000, 2000, 0, 200, 2000, 0, -300],
]

test('Haunt: it lands 492 ms before its eye, the floor 3.32 m under the eye; the eye looking 1.5 s timed out', () => {
  const [g] = fadeShapes(bundleOf([haunt(FLIGHT, 11000), eye(11492, 1500)])) as HauntShape[]
  assert.equal(g.kind, 'haunt')
  assert.equal(g.side, 'enemy')
  assert.equal(g.landed, 11000)
  assert.equal(g.up, 11492)
  assert.equal(g.close, 12992)
  assert.equal(g.how, 'timeout')
  assert.deepEqual(g.eye, [0, 20, 4.32])
  assert.deepEqual(g.floor.map(v => +v.toFixed(2)), [0, 20, 1])
  assert.equal(g.drop, null)
  assert.deepEqual(g.effects, [0, 1])
  // Its flight ends on the floor, as it lands.
  const last = g.track[g.track.length - 1]
  assert.equal(last[0], 11000)
  assert.deepEqual(last.slice(1, 4).map(v => +v.toFixed(2)), [0, 20, 1])
})

test('Haunt: an eye shot early ends shot; dropped in flight, the drop is found from its fall', () => {
  // Dropped: its sideways speed gone at 10600, falling 670 cm/s then (ninefold gravity: about 100 ms after the drop).
  const dropped: Array<[number, number, number, number, number, number, number]> = [
    [10000, 0, 0, 300, 2000, 0, 100], [10400, 800, 0, 320, 2000, 0, -100], [10600, 1150, 0, 300, 0, 0, -670], [10700, 1150, 0, 230, 0, 0, -1340],
  ]
  const [g] = fadeShapes(bundleOf([haunt(dropped, 10800), eye(11292, 456)])) as HauntShape[]
  assert.equal(g.how, 'shot')
  assert.equal(g.drop, 10500)
})

test('Haunt: who it showed from allReveals (without the game\'s 0.7 s hold), each with a 12 s Terror Trail', () => {
  const byPlayer = { [FOE]: standing(2500, 300, 100, 9000, 30000) }
  const allReveals: Record<string, Array<[number, number, string]>> = { [FOE]: [[11830, 13700, 'haunt']], [ME]: [[11830, 13700, 'recon']] }
  const [g] = fadeShapes(bundleOf([haunt(FLIGHT, 11000), eye(11492, 1500)], { byPlayer, allReveals })) as HauntShape[]
  assert.equal(g.revealed.length, 1)
  assert.equal(g.revealed[0].who, FOE)
  assert.equal(g.revealed[0].from, 11830)
  assert.equal(g.revealed[0].to, 13700 - FADE_TIMES.hauntTail)
  assert.equal(g.trails[0].to, 11830 + FADE_TIMES.hauntTrail)
  assert.ok(g.revealed[0].path.length > 0)
  assert.deepEqual(g.revealed[0].path[0].slice(1), [3, 25, 1])
})

/** A Seize thrown at 20000, landing at 21000 at (1000, 0, 100) where its zone opens for `life` ms. */
const seize = (life: number): ReplayEffect[] => [
  ({ start: 20000, end: 21000, kind: 'damage_zone', agent: 'BountyHunter', cls: 'Projectile_Q_BountyHunter_TetherGrenade_SphereExpansion_C', x: 0, y: 0, z: 200, owner: FADE,
    flight: [[20000, 0, 0, 200, 1000, 0, 0], [20500, 500, 0, 180, 1000, 0, -100]] }) as unknown as ReplayEffect,
  ({ start: 21000, end: 21000 + life, kind: 'damage_zone', agent: 'BountyHunter', cls: 'GameObject_Q_BountyHunter_Tether_SphereExpansion_C', x: 1000, y: 0, z: 100, owner: FADE }) as unknown as ReplayEffect,
]

test('Seize: a zone gone at +891 ms caught no one; one that holds caught who was in its scan', () => {
  const byPlayer = { [FOE]: standing(1300, 200, 190, 19000, 30000), [ME]: standing(3000, 0, 190, 19000, 30000) }
  const [fizzle] = fadeShapes(bundleOf(seize(891), { byPlayer })) as SeizeShape[]
  assert.equal(fizzle.kind, 'seize')
  assert.deepEqual(fizzle.caught, [])
  assert.equal(fizzle.close, 21000 + FADE_TIMES.seizeFizzle)
  assert.deepEqual(fizzle.at, [0, 10, 1])
  const [held] = fadeShapes(bundleOf(seize(5204), { byPlayer })) as SeizeShape[]
  assert.equal(held.caught.length, 1)
  assert.equal(held.caught[0].who, FOE)
  assert.equal(held.close, 26204)
  assert.equal(held.caught[0].from, 21000 + FADE_TIMES.seizeFizzle)
})

/** A Prowler from 30000 to `close`, running along x at 10 m/s (a sample every 100 ms), facing its run. */
const prowler = (close: number, lastHit?: number): { effect: ReplayEffect; pawn: ReplayPawn } => {
  const samples = []
  for (let t = 30000; t <= close; t += 100) samples.push([t, (t - 30000), 0, 0, 100, 0])
  return {
    effect: ({ start: 30000, end: close, kind: 'blind', agent: 'BountyHunter', cls: 'Pawn_BountyHunter_4_WolfHound_C', x: 0, y: 0, z: 100, owner: FADE,
      ...(lastHit !== undefined ? { lastHit } : {}) }) as unknown as ReplayEffect,
    pawn: { cls: 'Pawn_BountyHunter_4_WolfHound_C', owner: FADE, from: 30000, to: close, samples } as unknown as ReplayPawn,
  }
}

test('Prowler: ended by an enemy, it bit them (148 ms before its end, its leap 750 ms before); its run faces its yaw', () => {
  const { effect, pawn } = prowler(32500)
  const byPlayer = { [FOE]: standing(2600, 50, 100, 29000, 40000) }
  const [g] = fadeShapes(bundleOf([effect], { pawns: [pawn], byPlayer })) as ProwlerShape[]
  assert.equal(g.kind, 'prowler')
  assert.equal(g.how, 'bite')
  assert.equal(g.bite, 32500 - 148)
  assert.equal(g.leap, 32500 - 750)
  assert.equal(g.blind?.who, FOE)
  assert.equal(g.blind?.to, 32352 + FADE_TIMES.nearsight)
  assert.equal(g.track[0][0], 30000)
  assert.equal(g.track[1][0], 30010)
  assert.deepEqual(g.track[5].slice(4), [0, 1, 0])
  assert.deepEqual(g.end, [0, 25, 1])
})

test('Prowler: its last hit at its end was shot; far from anyone it ran out', () => {
  const shot = prowler(31200, 31200)
  const byPlayer = { [FOE]: standing(1300, 0, 100, 29000, 40000) }
  const [a] = fadeShapes(bundleOf([shot.effect], { pawns: [shot.pawn], byPlayer })) as ProwlerShape[]
  assert.equal(a.how, 'shot')
  assert.equal(a.blind, null)
  const ran = prowler(32500)
  const [b] = fadeShapes(bundleOf([ran.effect], { pawns: [ran.pawn], byPlayer: { [FOE]: standing(9000, 900, 100, 29000, 40000) } })) as ProwlerShape[]
  assert.equal(b.how, 'gone')
  assert.equal(b.leap, null)
})

test('Nightfall: who stands in a zone of its lane as it goes off is hit, with an 8 s trail', () => {
  const wave = ({ start: 50000, end: 55000, kind: 'damage_zone', agent: 'BountyHunter', cls: 'GameObject_BountyHunter_X_WaveForm_C', x: 0, y: 0, z: 100,
    owner: FADE, rot: [0, 0, 0] }) as unknown as ReplayEffect
  // FOE 10 m ahead (zone 2: 8 to 12 m), ME 5 m to the side but 15 m across (outside the lane).
  const byPlayer = { [FOE]: standing(1000, 300, 190, 49000, 60000), [ME]: standing(500, 1500, 190, 49000, 60000) }
  const [g] = fadeShapes(bundleOf([wave], { byPlayer })) as NightfallShape[]
  assert.equal(g.kind, 'nightfall')
  assert.deepEqual(g.at, [0, 0, 1])
  assert.equal(g.hits.length, 1)
  assert.equal(g.hits[0].who, FOE)
  assert.equal(g.hits[0].from, 50000 + FADE_TIMES.nightfallFirst + 2 * FADE_TIMES.nightfallStep)
  assert.equal(g.hits[0].to, g.hits[0].from + FADE_TIMES.nightfallTrail)
})

test('a bundle from before 0.9.0 (no heights) or without Fade gives no shapes', () => {
  const old = haunt(FLIGHT, 11000)
  delete (old as { z?: number }).z
  assert.deepEqual(fadeShapes(bundleOf([old, eye(11492, 1500)])), [])
  assert.deepEqual(fadeShapes(bundleOf([])), [])
})
