/**
 * Unit tests for Cypher's 3D shapes out of a 0.9.0 bundle (`npm test`): a small hand-made bundle with a
 * Trapwire and its second anchor, a Cyber Cage thrown and set off, a Spycam with a look and a dart on an
 * enemy, a Neural Theft with the enemies it shows, and a bundle without heights.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayPlayer, ReplayTrackSample } from '../../replayBundle.ts'
import type { Vec3 } from './razeShapes.ts'
import { HAT, cypherShapes } from './cypherShapes.ts'

const CYPHER = 'aaaaaaaa-0000-0000-0000-000000000001'
const MATE = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE = 'cccccccc-0000-0000-0000-000000000003'
const FOE_DEAD = 'dddddddd-0000-0000-0000-000000000004'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === CYPHER }) as unknown as ReplayPlayer
const effect = (cls: string, start: number, end: number | null, at: Vec3 | [number, number], owner: string | null, extra: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start, end, kind: 'other', agent: 'Gumshoe', cls, x: at[0], y: at[1], ...(at.length === 3 ? { z: at[2] } : {}), owner, ...extra,
})
/** A track standing still at (x, y), its middle at z cm, alive or not, every 100 ms from `from` to `to`. */
const still = (from: number, to: number, x: number, y: number, z: number, alive: 0 | 1 = 1): ReplayTrackSample[] =>
  Array.from({ length: Math.floor((to - from) / 100) + 1 }, (_, i) => [from + i * 100, x, y, 90, alive, null, z, 0])
const bundleOf = (effects: ReplayEffect[], extra: Record<string, unknown> = {}) =>
  ({
    players: [player(CYPHER, 'ALLY'), player(MATE, 'ALLY'), player(FOE, 'ENEMY'), player(FOE_DEAD, 'ENEMY')],
    effects, casts: [], kills: [], rounds: [{ buyStartMs: 0 }, { buyStartMs: 100000 }],
    tracks: { byPlayer: {} }, pawns: { fields: [], items: [] }, ...extra,
  }) as unknown as ReplayBundle

test('Trapwire: both anchors on the stage axes with their turns, standing to the round\'s end when never closed', () => {
  const [wire, ...rest] = cypherShapes(bundleOf([
    effect('GameObject_Gumshoe_4_TripWire_C', 24117, null, [-707, -7077, 136], CYPHER, { rot: [1.9, 141.8, 0] }),
    effect('GameObject_Gumshoe_4_TripWire_SecondWire_C', 24117, null, [-1568, -6405, 172], CYPHER, { rot: [1.9, 141.8, 0] }),
  ]))
  assert.equal(rest.length, 0)
  assert.equal(wire.kind, 'tripwire')
  if (wire.kind !== 'tripwire') return
  assert.deepEqual(wire.anchors, [{ at: [-70.77, -7.07, 1.36], rot: [1.9, 141.8, 0] }, { at: [-64.05, -15.68, 1.72], rot: [1.9, 141.8, 0] }])
  assert.deepEqual(wire.effects, [0, 1])
  assert.equal(wire.close, null)
  assert.equal(wire.until, 100000)
  assert.equal(wire.side, 'ally')
})

test('Cyber Cage thrown: its flight to where the device lies, set off by the cage over it; the cage with its radius', () => {
  const shapes = cypherShapes(bundleOf([
    effect('Projectile_Gumshoe_Q_CageTrap_C', 28800, 30000, [-448, -8072, 448], FOE, {
      flight: [[28800, -448, -8072, 448, -741, 1345, 1268], [29400, -893, -7265, 1032, -741, 1345, 680]],
    }),
    effect('GameObject_Gumshoe_Q_CageTrap_C', 30000, 50000, [-1406, -6395, 620], FOE),
    effect('Zone_Gumshoe_Q_Cage_C', 50100, 57350, [-1400, -6390, 620], FOE, { radius: 345 }),
  ]))
  const trap = shapes.find(s => s.kind === 'cagetrap'), cage = shapes.find(s => s.kind === 'cage')
  assert.ok(trap && trap.kind === 'cagetrap' && cage && cage.kind === 'cage')
  assert.equal(trap.side, 'enemy')
  assert.deepEqual(trap.at, [-63.95, -14.06, 6.2])
  assert.equal(trap.landed, 30000)
  assert.equal(trap.activated, 50100)
  assert.equal(trap.until, 50000)
  assert.deepEqual(trap.track[0].slice(0, 4), [28800, -80.72, -4.48, 4.48])
  assert.deepEqual(trap.track[trap.track.length - 1].slice(0, 4), [30000, -63.95, -14.06, 6.2])
  assert.equal(cage.radius, 3.45)
  assert.deepEqual([cage.open, cage.close], [50100, 57350])
})

test('Spycam: its look a row when it turns, when it was watched, and its dart riding the enemy it stuck to', () => {
  const pawn = {
    cls: 'Pawn_Gumshoe_E_PossessableCamera_C', owner: CYPHER, from: 33150, to: 60000,
    samples: [[33150, -1184, -6509, 270, 995, -45], [33250, -1184, -6509, 270, 995, -45], [33350, -1184, -6509, 270.1, 995, -45],
      [33450, -1184, -6509, 300, 995, 315], [33550, -1184, -6509, -20, 995, 10]],
  }
  const [cam] = cypherShapes(bundleOf([
    effect('Pawn_Gumshoe_E_PossessableCamera_C', 33127, 60000, [-1184, -6509, 995], CYPHER, { rot: [315, 270, 0], possessed: [[38000, 45000], [50000, null]] }),
    effect('Projectile_Gumshoe_E_CameraTrackingDart_C', 40000, 40050, [-1287, -6538, 890], null),
    effect('GameObject_RemovableObject_GumshoeTrackingDart_C', 40050, 43000, [-1914, -6661, 190], CYPHER, { rot: [39, 42.7, 0], target: FOE }),
    // Another camera's dart, far from this one: not its.
    effect('Projectile_Gumshoe_E_CameraTrackingDart_C', 41000, 41050, [3000, 3000, 890], null),
  ], {
    pawns: { fields: [], items: [pawn] },
    tracks: { byPlayer: { [FOE]: still(39000, 44000, -1904, -6661, 150) } },
  }))
  assert.ok(cam && cam.kind === 'camera')
  assert.deepEqual(cam.look, [[33150, 270, -45], [33450, 300, -45], [33550, 340, 10]])
  assert.deepEqual(cam.watched, [[38000, 45000], [50000, null]])
  assert.equal(cam.darts.length, 1)
  const [dart] = cam.darts
  assert.deepEqual(dart.from, [-65.38, -12.87, 8.9])
  assert.equal(dart.onEnemy, true)
  assert.deepEqual(dart.offset, [0, -0.1, 0.4])
  assert.deepEqual(cam.effects, [0, 1, 2])
  assert.equal(cam.until, 60000)
})

test('Neural Theft: thrown from Cypher\'s middle, its pings, each enemy alive at a ping where their feet were', () => {
  const [hat] = cypherShapes(bundleOf([
    effect('GameObject_Gumshoe_X_InterrogateHat_C', 61000, 68000, [5250, -6734, 580], CYPHER, { rot: [0, 92.9, 0] }),
  ], {
    tracks: {
      byPlayer: {
        [CYPHER]: still(60000, 62000, 4050, -6734, 580),
        [FOE]: still(60000, 70000, 1000, 2000, 293.3),
        [FOE_DEAD]: still(60000, 70000, 0, 0, 100, 0),
        [MATE]: still(60000, 70000, 500, 500, 100),
      },
    },
  }))
  assert.ok(hat && hat.kind === 'hat')
  assert.deepEqual(hat.thrower, [-67.34, 40.5, 5.8])
  assert.equal(hat.flight, 800)   // 12 m at 15 m/s
  assert.deepEqual(hat.pings, [61000 + HAT.firstPing, 61000 + HAT.firstPing + HAT.reping])
  // The living enemy only, at each ping; not the dead one, not Cypher's teammate.
  assert.deepEqual(hat.icons, [[64000, 20, 10, 2], [66000, 20, 10, 2]])
  assert.equal(hat.until, 66000 + HAT.iconMs)
})

test('A bundle without heights (before 0.9.0) gives no Cypher shapes', () => {
  assert.deepEqual(cypherShapes(bundleOf([
    effect('GameObject_Gumshoe_4_TripWire_C', 24117, null, [-707, -7077], CYPHER),
    effect('Zone_Gumshoe_Q_Cage_C', 50100, 57350, [-1400, -6390], FOE, { radius: 345 }),
    effect('GameObject_Gumshoe_X_InterrogateHat_C', 61000, 68000, [5250, -6734], CYPHER),
  ])), [])
})
