/**
 * Unit tests for Vyse's abilities in 3D out of a 0.9.x bundle (`npm test`): a trap that is used and hurts someone, one taken back and one a new
 * round ends, a Shear nobody crossed and one that was tripped with its line on a map, an Arc Rose used twice and who it blinded, one shot, the
 * wall its bolt went through, a Steel Garden and who it jams, bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { roseEntry, shearLine } from './vyseMap.js'
import { vyseShapes, type ArcroseShape, type RazorvineShape, type ShearShape, type SteelgardenShape } from './vyseShapes.ts'

const VYSE = 'aaaaaaaa-0000-0000-0000-000000000001', MATE = 'aaaaaaaa-0000-0000-0000-000000000004', FOE = 'bbbbbbbb-0000-0000-0000-000000000002', FAR = 'bbbbbbbb-0000-0000-0000-000000000003'
type Rows = Array<[number, number, number, number, number, number | null, number, number]>
/** Ten rows a second, at [x, y], looking along x. */
const stand = (x: number, y: number, to = 60000): Rows => Array.from({ length: to / 100 + 1 }, (_, i) => [i * 100, x, y, 0, 1, null, 200, 0])
const bundleOf = (more: Partial<Record<keyof ReplayBundle, unknown>>, byPlayer: Record<string, Rows> = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: VYSE, team: 'ENEMY', agentId: 'v' }, { subject: MATE, team: 'ENEMY', agentId: null }, { subject: FOE, team: 'ALLY', agentId: 'y' }, { subject: FAR, team: 'ALLY', agentId: 'z' }],
    effects: [], casts: [], kills: [], weapons: [], rounds: [{ n: 1, buyStartMs: 0, barrierMs: 5000 }, { n: 2, buyStartMs: 100000, barrierMs: 130000 }],
    tracks: { hz: 10, fields: [], byPlayer: { [VYSE]: stand(0, 0), ...byPlayer } }, blinds: {}, vitals: {}, kits: {}, pawns: { items: [] }, ...more,
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, more: object = {}): ReplayEffect => ({ start, end, kind: 'other', agent: 'Nox', cls, x, y, z: 100, owner: VYSE, ...more }) as unknown as ReplayEffect
const BALL = 'Projectile_Nox_BarbedWire_C', TRAP = 'GameObject_Nox_BarbedWire_C', VINES = 'Patch_Nox_BarbedWire_C', LINE = 'GameObject_Nox_WallTrap_C', WALL = 'GameObject_Nox_Wall_C', ROSE = 'GameObject_Nox_StealthingTrap_Flash_2_C', PULSE = 'Gameobject_Nox_DisarmPulse_C'

test('Razorvine: thrown, armed, seen by an enemy close by, used, and who its vines hurt', () => {
  const effects = [effect(BALL, 9500, 10000, 0, 0, { flight: [[9500, 0, 0, 200, 2000, 0, 0]], pop: [10000, 1000, 0, 100] }), effect(TRAP, 10000, 20000, 1000, 0, { rot: [0, 90, 0] }), effect(VINES, 20000, 26504, 1000, 0)]
  const vitals = { [FOE]: [[1000, 100, 50], [21000, 97, 43], [21500, 60, 43]], [FAR]: [[1000, 100, 0], [21000, 90, 0]] }
  const [s] = vyseShapes(bundleOf({ effects, vitals }, { [FOE]: stand(1300, 0), [FAR]: stand(3000, 0) })) as RazorvineShape[]
  assert.deepEqual([s.kind, s.side, s.launch, s.landed, s.armed, s.off, s.used, s.open, s.fade, s.close, s.end, s.how, s.yaw, s.effects], ['razorvine', 'enemy', 9500, 10000, 10555, null, 19797, 20000, 26004, 26504, 20000, 'used', 90, [1, 0, 2]])
  assert.deepEqual(s.hurt.map(h => [h.who, h.t]), [[FOE, 21000]])
  assert.deepEqual(s.seen, [[10600, 20100]])
  assert.deepEqual(s.track[s.track.length - 1].slice(0, 4), [10000, 0, 10, 1])
})

test('a trap taken back, one that was shot, one a new round ended with her dead', () => {
  const kits = { [VYSE]: { C: [[0, 2], [6000, 1], [20000, 2]] } }
  const all = vyseShapes(bundleOf({ effects: [effect(TRAP, 10000, 20000, 0, 0), effect(TRAP, 11000, 30000, 0, 0), effect(TRAP, 12000, 99900, 0, 0)], kits, kills: [{ t: 40000, round: 1, killer: FOE, victim: VYSE }] })) as RazorvineShape[]
  assert.deepEqual(all.map(s => [s.how, s.off, s.used, s.hurt.length]), [['recalled', null, null, 0], ['destroyed', null, null, 0], ['round', 40008, null, 0]])
})

/** A room: walls at x = 10 and x = 0 (metres), the floor at 1. */
const room = (from: readonly number[], dir: readonly number[], most: number) => {
  const hits = [[1, 10, [-1, 0, 0]], [-1, 0, [1, 0, 0]]].flatMap(([way, at, n]) => (dir[0] * (way as number) > 1e-6 ? [{ t: ((at as number) - from[0]) / dir[0], n: n as number[] }] : []))
  if (dir[2] < -1e-6) hits.push({ t: (1 - from[2]) / dir[2], n: [0, 0, 1] })
  return hits.filter(h => h.t >= 0 && h.t <= most).sort((a, b) => a.t - b.t)[0] ?? null
}

test('Shear nobody crossed: the map gives its line', () => {
  const [s] = vyseShapes(bundleOf({ effects: [effect(LINE, 10000, 99900, 500, 5, { z: 250 })] })) as ShearShape[]
  assert.deepEqual([s.armed, s.trip, s.wall, s.how, s.yaw, s.hand], [12003, null, null, 'round', null, [0, 0, 2.76]])
  shearLine(room, s)
  assert.deepEqual([s.at, s.far].map(p => p.map(v => Math.round(v * 100) / 100)), [[0, 5, 1], [10, 5, 1]])
})

test('Shear crossed by an enemy: the wall, and the way it says it runs', () => {
  const [s] = vyseShapes(bundleOf({ effects: [effect(LINE, 10000, 20400, 500, 5, { z: 250 }), effect(WALL, 20000, 26410, 500, 0, { rot: [0, 180, 0] })] })) as ShearShape[]
  assert.deepEqual([s.trip, s.wall, s.solid, s.gone, s.how, s.yaw, s.at, s.effects], [19992, 20000, 20407, 26410, 'tripped', 90, [0, 5, 1], [0, 1]])
  shearLine(room, s)
  assert.deepEqual(s.far.map(v => Math.round(v * 100) / 100), [10, 5, 1])
})

test('Arc Rose: used before it hid and again later, who it blinded', () => {
  const kits = { [VYSE]: { E: [[0, 1], [11000, 0], [31000, 1], [40000, 0]] } }, blinds = { [FOE]: [[11500, 13500], [40100, 40300]], [FAR]: [[40510, 41000]] }
  const [s] = vyseShapes(bundleOf({ effects: [effect(ROSE, 10000, 99900, 1000, 0, { rot: [0, 180, 0] })], kits, blinds }, { [FOE]: stand(3000, 0), [FAR]: stand(3000, 0) })) as ArcroseShape[]
  assert.deepEqual([s.live, s.hides, s.how, s.normal.map(Math.round).map(v => v + 0)], [10205, [16108], 'round', [0, -1, 0]])
  assert.deepEqual(s.uses.map(u => [u.t, u.pop, u.blinded.map(b => [b.who, b.from, b.to])]), [[11000, 11500, [[FOE, 11500, 13500]]], [40000, 40500, [[FAR, 40510, 41000]]]])
})

test('Arc Rose shot while it winds up, and one she took back', () => {
  const shot = { [VYSE]: { E: [[0, 1], [11000, 0], [65300, 1]] } }, back = { [VYSE]: { E: [[0, 1], [20000, 0], [40000, 1]] } }
  const of = (end: number, kits: object) => (vyseShapes(bundleOf({ effects: [effect(ROSE, 10000, end, 1000, 0)], kits })) as ArcroseShape[])[0]
  assert.deepEqual([of(11300, shot)].map(s => [s.how, s.uses.map(u => u.pop), s.hides]), [['destroyed', [null], []]])
  assert.deepEqual([of(20000, back)].map(s => [s.how, s.uses, s.hides]), [['recalled', [], [11830]]])
})

test('where its bolt went into a wall', () => {
  assert.deepEqual(roseEntry(room, [5, 0, 2], [15, 0, 2]), [10, 0, 2])
  assert.equal(roseEntry(room, [5, 0, 2], [10, 0, 2]), null)
  assert.equal(roseEntry(room, null, [10, 0, 2]), null)
})

test('Steel Garden: from where she stands, every enemy within 28 m, one of whom dies', () => {
  const [s] = vyseShapes(bundleOf({ effects: [effect(PULSE, 10000, 25000, 5, 5)], kills: [{ t: 16000, round: 1, killer: VYSE, victim: FOE }] }, { [MATE]: stand(500, 0), [FOE]: stand(2000, 0), [FAR]: stand(3100, 0) })) as SteelgardenShape[]
  assert.deepEqual([s.centre, s.blow, s.end, s.jammed.map(j => [j.who, j.from, j.to])], [[0, 0, 1], 14409, 14609, [[FOE, 14409, 16000]]])
  assert.equal(s.jammed[0].path[0].length, 5)
})

test('a bundle without heights, or without Vyse, gives nothing', () => {
  assert.deepEqual(vyseShapes(bundleOf({ effects: [effect(TRAP, 10000, 20000, 0, 0, { z: undefined })] })), [])
  assert.deepEqual(vyseShapes(bundleOf({ effects: [effect('GameObject_Pine_Q_SeizeTrap_C', 10000, 20000, 0, 0)] })), [])
})
