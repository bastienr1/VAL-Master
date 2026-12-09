/**
 * Unit tests for Sova's 3D shapes out of a 0.9.0 / 0.9.1 bundle (`npm test`): a small hand-made bundle
 * with a Shock Bolt that bounces, a Recon Bolt with its two pings, an Owl Drone with its dart on an
 * enemy, and a Hunter's Fury with its shots (and one without, as an older bundle has it).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayCast, ReplayEffect, ReplayPawn, ReplayPlayer, ReplayTrackSample } from '../../replayBundle.ts'
import { fillFlight, stagePoint, type Vec3 } from './razeShapes.ts'
import { SOVA_ENDS, sovaShapes } from './sovaShapes.ts'

const SOVA = 'aaaaaaaa-0000-0000-0000-000000000001'
const FOE = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE_SOVA = 'cccccccc-0000-0000-0000-000000000003'
const G = -980

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === SOVA }) as unknown as ReplayPlayer
const effect = (cls: string, start: number, end: number | null, at: Vec3, more: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start, end, kind: 'ability', agent: 'Hunter', cls, x: at[0], y: at[1], z: at[2], owner: SOVA, ...more,
})
const flightRow = (t: number, p: Vec3, v: Vec3) => [t, ...p, ...v] as [number, number, number, number, number, number, number]
const bundleOf = (parts: { effects?: ReplayEffect[]; pawns?: ReplayPawn[]; casts?: ReplayCast[]; tracks?: Record<string, ReplayTrackSample[]> }) =>
  ({
    players: [player(SOVA, 'ALLY'), player(FOE, 'ENEMY'), player(FOE_SOVA, 'ENEMY')],
    effects: parts.effects ?? [],
    casts: parts.casts ?? [],
    pawns: { fields: ['t', 'x', 'y', 'yaw', 'z', 'pitch'], items: parts.pawns ?? [] },
    tracks: { byPlayer: parts.tracks ?? {} },
  }) as unknown as ReplayBundle
const close = (actual: number, expected: number, within: number, what: string) =>
  assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not within ${within} of ${expected}`)

// A bolt fired from (0, 0, 150) cm at (2000, 0, 200) cm/s under the game's gravity.
const boltAt = (s: number): Vec3 => [2000 * s, 0, 150 + 200 * s + 0.5 * G * s * s]
const boltV = (s: number): Vec3 => [2000, 0, 200 + G * s]

test('Shock Bolt: it flies to its blast, and a bounce is found where the two arcs meet', () => {
  // Off a wall at x = 1000 cm (s = 0.5): it comes back along -x.
  const wall = 0.5
  const back = (s: number): [Vec3, Vec3] => {
    const p = boltAt(s), v = boltV(s)
    return s <= wall ? [p, v] : [[2000 * wall - 2000 * (s - wall), 0, p[2]], [-2000, 0, v[2]]]
  }
  const flight = [0, 0.2, 0.4, 0.6, 0.8].map(s => flightRow(1000 + s * 1000, ...back(s)))
  const landAt = back(0.9)[0]
  const bundle = bundleOf({
    effects: [
      effect('Projectile_Hunter_4_ExplosiveBolt_C', 1000, 1900, boltAt(0), { flight }),
      effect('GameObject_Hunter_4_ExplosiveBolt_Explosion_C', 1905, 2900, landAt),
      effect('GameObject_Hunter_4_ExplosiveBolt_Explosion_C', 1905, 2900, landAt, { owner: FOE_SOVA }),   // another Sova's
    ],
  })
  const [bolt, ...rest] = sovaShapes(bundle)
  assert.equal(rest.length, 0)
  assert.equal(bolt.kind, 'bolt')
  if (bolt.kind !== 'bolt') return
  assert.equal(bolt.side, 'ally')
  assert.deepEqual(bolt.effects, [0, 1])
  assert.deepEqual(bolt.blast, stagePoint(landAt))
  assert.equal(bolt.landed, 1905)
  assert.equal(bolt.until, 1905 + SOVA_ENDS.shock)
  assert.equal(bolt.bounces.length, 1)
  close(bolt.bounces[0][0], 1500, 10, 'the bounce time')
  close(bolt.bounces[0][2], 10, 0.3, 'the bounce on the wall (stage y = Unreal x / 100)')
})

test('Recon Bolt: stuck where the SonarBolt is, out of the surface by its turn, with its pings', () => {
  const stuckAt: Vec3 = [1200, 300, 250]
  const bundle = bundleOf({
    effects: [
      effect('Projectile_Hunter_Q_RevealBolt_C', 5000, 5600, boltAt(0), {
        owner: FOE_SOVA, flight: [flightRow(5000, boltAt(0), boltV(0)), flightRow(5300, boltAt(0.3), boltV(0.3))],
      }),
      // Its turn: yaw 90 (+X along Unreal y), so out of the surface along the stage's x.
      effect('GameObject_Hunter_Q_SonarBolt_C', 5600, 8000, stuckAt, { owner: FOE_SOVA, rot: [0, 90, 0] }),
      effect('GameObject_Hunter_Q_SonarPing_C', 6600, 6700, stuckAt, { owner: null }),
      effect('GameObject_Hunter_Q_SonarPing_C', 7800, 7900, stuckAt, { owner: null }),
      effect('GameObject_Hunter_Q_SonarPing_C', 7000, 7100, [0, 0, 0], { owner: null }),   // another bolt's
    ],
  })
  const [recon, ...rest] = sovaShapes(bundle)
  assert.equal(rest.length, 0)
  assert.equal(recon.kind, 'recon')
  if (recon.kind !== 'recon') return
  assert.equal(recon.side, 'enemy')
  assert.deepEqual(recon.at, stagePoint(stuckAt))
  for (const [k, want] of [1, 0, 0].entries()) close(recon.normal[k], want, 1e-4, `normal axis ${k}`)
  assert.deepEqual(recon.pings.map(p => p.t), [6600, 7800])
  assert.deepEqual(recon.effects, [0, 1, 2, 3])
  assert.equal(recon.stuck, 5600)
  assert.equal(recon.gone, 8000)
  assert.equal(recon.until, 7800 + SOVA_ENDS.wave)
  assert.equal(recon.track.at(-1)![0], 5600)
})

test('Owl Drone: its path and look from the pawn, its dart riding the enemy it hit', () => {
  const pawn: ReplayPawn = {
    cls: 'Pawn_Hunter_E_Drone_C', owner: SOVA, from: 10000, to: 13000,
    samples: [0, 100, 200, 300].map(k => [10000 + k * 10, 1000 + k, 0, 90, 300, k === 0 ? 350 : -20] as ReplayPawn['samples'][number]),
  }
  const enemyTrack: ReplayTrackSample[] = [10900, 11000, 11500, 12000, 14000].map(t => [t, 2000 + (t - 11000) / 10, 500, 0, 1, 100, 140, 0])
  const dartAt: Vec3 = [2000, 500, 170]
  const bundle = bundleOf({
    effects: [
      effect('Pawn_Hunter_E_Drone_C', 10000, 13000, [1000, 0, 300]),
      effect('GameObject_Hunter_E_Drone_RevealDart_C', 11000, 14000, dartAt, { owner: null, target: FOE }),
      effect('GameObject_Hunter_E_Drone_RevealDart_C', 11200, 14000, dartAt, { owner: null, target: SOVA }),   // the other team's dart, on Sova
    ],
    pawns: [pawn],
    tracks: { [FOE]: enemyTrack },
  })
  const [drone, ...rest] = sovaShapes(bundle)
  assert.equal(rest.length, 0)
  assert.equal(drone.kind, 'drone')
  if (drone.kind !== 'drone') return
  assert.equal(drone.side, 'ally')
  assert.equal(drone.end, 'destroyed')   // 3 s, short of its 7
  assert.equal(drone.track.length, 4)
  assert.deepEqual(drone.track[0].slice(0, 4), [10000, 0, 10, 3])
  close(drone.track[0][4], 1, 1e-4, 'yaw 90 faces the stage x')
  assert.deepEqual(drone.look.map(l => l[2]), [-10, -20, -20, -20])
  assert.equal(drone.darts.length, 1)
  const [dart] = drone.darts
  assert.equal(dart.onEnemy, true)
  assert.deepEqual(dart.pings, [12600, 13800])
  assert.deepEqual(dart.offset, [0, 0, 0.3])
  assert.deepEqual(dart.from, [0, 11, 3])   // where the drone was at 11 s
  assert.deepEqual(drone.effects, [0, 1])
  assert.equal(drone.until, 14000)
})

test("Hunter's Fury: each shot, out of Sova's eyes; none from a bundle before 0.9.1", () => {
  const track: ReplayTrackSample[] = [20000, 21000, 22000, 23000, 24000].map(t => [t, 100, 200, 450, 1, 100, 140, 370])
  const casts: ReplayCast[] = [
    { t: 19500, round: 3, player: FOE_SOVA, slot: 'X', x: 100, y: 200, shots: [[20000, 21000], [22000, 23000]] },
    { t: 30000, round: 4, player: FOE_SOVA, slot: 'X', x: 100, y: 200 },   // an older bundle: no shots
    { t: 19000, round: 3, player: FOE_SOVA, slot: 'Q', x: 100, y: 200 },
  ]
  const shapes = sovaShapes(bundleOf({ casts, tracks: { [FOE_SOVA]: track } }))
  assert.equal(shapes.length, 1)
  const [fury] = shapes
  assert.equal(fury.kind, 'fury')
  if (fury.kind !== 'fury') return
  assert.equal(fury.side, 'enemy')
  assert.equal(fury.effect, -1)
  assert.deepEqual(fury.shots, [{ charge: 20000, fire: 21000 }, { charge: 22000, fire: 23000 }])
  assert.equal(fury.open, 19500)
  assert.equal(fury.from, 20000)
  assert.equal(fury.until, 23000 + SOVA_ENDS.beam)
  assert.deepEqual(fury.aim[0], [20000, 2, 1, 2.09, 90, 10])
})

test('the flight filler hands its bounces out only when asked', () => {
  const samples = [0, 0.2].map(s => [1000 + s * 1000, boltAt(s), boltV(s)] as [number, Vec3, Vec3])
  const bounces: Array<[number, Vec3]> = []
  fillFlight(samples, 1300, boltAt(0.3), null, bounces)
  assert.equal(bounces.length, 0)
})
