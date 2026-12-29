/**
 * Unit tests for Gekko's abilities in 3D out of a 0.9.x bundle (`npm test`): a Mosh Pit, a Dizzy with a blast that blinds, one shot, Wingman
 * planting, defusing, blown up, out of time and killed, Thrash bursting and killed, each way a globule ends, actors left open by the
 * round's end, bundles that give none; and what the map decides: a way round a wall, the runner's track, the goo's spots.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import { gekkoShapes, type DizzyShape, type GlobuleShape, type MoshPitShape, type ThrashShape, type WingmanShape } from './gekkoShapes.ts'
import { clearWay, findWay, gooSpots, runTrack } from './gekkoMap.js'
import { netFloor } from './deadlockMap.js'

const GK = 'aaaaaaaa-0000-0000-0000-000000000001'
const FOE = 'bbbbbbbb-0000-0000-0000-000000000002'

type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player standing at `[x, y, z]` (cm), a sample every 100 ms from 0 to 100 s, dead from `died`. */
const stand = (x: number, y: number, z = 190, died = Infinity): Row[] => Array.from({ length: 1001 }, (_, i): Row => [i * 100, x, y, 0, i * 100 < died ? 1 : 0, null, z, 0])
interface Extra { foe?: Row[]; kills?: Array<Partial<ReplayKill>>; defuses?: number[]; team?: string }
const bundleOf = (effects: ReplayEffect[], { foe = stand(9000, 9000), kills = [], defuses = [], team = 'ALLY' }: Extra = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: GK, team }, { subject: FOE, team: team === 'ALLY' ? 'ENEMY' : 'ALLY' }] as unknown as ReplayPlayer[],
    effects, casts: [], kills, weapons: [], rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }], spike: { carriers: [], plants: [], defuses: defuses.map(t => ({ t, round: 1, player: GK })) },
    tracks: { hz: 10, fields: [], byPlayer: { [GK]: stand(0, 0), [FOE]: foe } }, blinds: {}, vitals: {}, kits: {},
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, z: number | undefined, more: Partial<ReplayEffect> = {}): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'AggroBot', cls, x, y, z, owner: GK, rot: [0, 90, 0], ...more }) as unknown as ReplayEffect
const wing = (end: number | null, more: Partial<ReplayEffect> = {}) => effect('Pawn_Aggrobot_SeekerNade_C', 10000, end, 0, 0, 200, more)
const thrash = (end: number, more: Partial<ReplayEffect> = {}) => effect('Pawn_Aggrobot_RollyPolly_C', 10000, end, 0, 0, 200, more)
const orb = (of: string, start: number, end: number | null, y = 1000) => effect(`GameObject_Aggrobot_${of}_C`, start, end, 0, y, 185)
const first = <T>(effects: ReplayEffect[], extra?: Extra) => gekkoShapes(bundleOf(effects, extra))[0] as unknown as T

test('a Mosh Pit: its flight, its patch and its three waves', () => {
  const s = first<MoshPitShape>([
    effect('Projectile_Aggrobot_C_ExplodeyPatch_C', 10000, 11000, 0, 0, 200, { flight: [[10000, 0, 0, 200, 1000, 0, 0], [10500, 500, 0, 150, 1000, 0, -300]], pop: [11000, 1000, 0, 100] }),
    effect('Patch_Aggrobot_C_ExplodeyPatch_C', 11000, 16003, 1000, 0, 100),
  ])
  assert.deepEqual([s.kind, s.landed, s.close, s.blow, s.waves], ['moshpit', 11000, 16003, 14000, [14102, 14204, 14306]])
  assert.deepEqual([s.effects, s.at, s.until], [[0, 1], [0, 10, 1], 15500])
})

test("a Dizzy: her blast ends on the enemy it blinds; her body falls; a last hit means she was shot", () => {
  const dizzy = (more: Partial<ReplayEffect> = {}) => effect('Projectile_E_Aggrobot_DiscTurret_PowerWave_C', 10000, 12000, 0, 0, 300, { flight: [[10000, 0, 0, 300, 100, 0, 500], [11900, 190, 0, 900, 100, 0, 0]], ...more })
  const rocket = effect('Projectile_Aggrobot_Zamboni_Rocket_C', 11000, 11100, 100, 0, 800, { flight: [[11000, 100, 0, 800, 9000, 0, -6000], [11050, 550, 0, 500, 9000, 0, -6000]] })
  const body = effect('Projectile_E_Aggrobot_OrbSpawner_C', 12000, 13000, 200, 0, 900, { flight: [[12000, 200, 0, 900, 0, 0, 0]], pop: [13000, 200, 0, 100] })
  const s = first<DizzyShape>([dizzy(), rocket, body], { foe: stand(1000, 0, 200) })
  assert.deepEqual([s.bloom, s.shot, s.effects, s.shots.length], [10589, false, [0, 1, 2], 1])
  assert.deepEqual(s.shots[0].at.map(v => Math.round(v * 100) / 100), [0, 10, 2])
  assert.deepEqual([s.blinds[0].who, s.blinds[0].from, s.blinds[0].to], [FOE, 11100, 13100])
  assert.deepEqual(s.fall.at(-1)!.slice(1, 4), [0, 2, 1])
  assert.equal(first<DizzyShape>([dizzy(), rocket]).blinds.length, 0)
  assert.equal(first<DizzyShape>([dizzy({ lastHit: 11990 })]).shot, true)
})

test('Wingman plants or defuses: four seconds or seven before it is done', () => {
  const effects = [wing(16500), orb('Reclaim_Orb_SeekerNadePlantSuccessful', 16500, 36500)], s = first<WingmanShape>(effects)
  assert.deepEqual([s.end, s.done, s.plant, s.defuse, s.arrive, s.carrier], ['planted', 16039, 12035, null, 12035, true])
  assert.deepEqual(s.stop.map(v => Math.round(v * 100) / 100), [10, 0, 1.02])
  const d = first<WingmanShape>([wing(19500), effects[1] && orb('Reclaim_Orb_SeekerNadePlantSuccessful', 19500, 36500)], { defuses: [19050] })
  assert.deepEqual([d.defuse, d.plant, d.carrier], [12039, null, false])
})

test('Wingman blows up at the enemy before him, runs out of time, or is killed', () => {
  const s = first<WingmanShape>([wing(12100), orb('Reclaim_Orb_SeekerNade', 12100, 32100)], { foe: stand(0, 1800) })
  assert.deepEqual([s.end, s.blow, s.windup, s.turn?.[1], s.hits.length, s.hits[0].to], ['blast', 12100, 11498, 90, 1, 14700])
  assert.equal(first<WingmanShape>([wing(12100), orb('Reclaim_Orb_SeekerNade', 12100, 32100)]).hits.length, 0)
  assert.equal(first<WingmanShape>([wing(15008), orb('Reclaim_Orb_SeekerNade', 15008, 32100)]).end, 'timeout')
  assert.equal(first<WingmanShape>([wing(12100, { lastHit: 12095 }), orb('Reclaim_Orb_SeekerNade', 12100, 32100)]).end, 'killed')
})

test('Thrash bursts 0.2 s before she closes and holds who is within 5 m, until their death', () => {
  const effects = [thrash(13600), orb('X_Reclaim_Orb', 13600, 33600)], s = first<ThrashShape>(effects, { foe: stand(300, 1000), kills: [{ victim: FOE, t: 15000 }] })
  assert.deepEqual([s.end, s.blow, s.lunge, s.held.length, s.held[0].to], ['blast', 13404, 13041, 1, 15000])
  assert.equal(first<ThrashShape>(effects, { foe: stand(600, 1000) }).held.length, 0)
  assert.equal(first<ThrashShape>([thrash(13600, { lastHit: 13600 }), effects[1]]).end, 'killed')
})

test('a globule: taken back, run out, gone with Gekko or with the round', () => {
  const s = first<GlobuleShape>([orb('Reclaim_Orb_Turret', 20000, 25000)])
  assert.deepEqual([s.of, s.end, s.hold], ['dizzy', 'reclaimed', 23500])
  assert.equal(first<GlobuleShape>([orb('Reclaim_Orb_ExplodeyPatch', 20000, 40002)]).end, 'expired')
  assert.equal(first<GlobuleShape>([orb('Reclaim_Orb_Turret', 20000, 25000)], { kills: [{ victim: GK, t: 24990 }] }).end, 'died')
  const open = first<GlobuleShape>([orb('Reclaim_Orb_SeekerNade', 90000, null)])
  assert.deepEqual([open.end, open.close], ['round', 100000])
  // An end before its start: the actor never closed.
  assert.equal(first<GlobuleShape>([orb('Reclaim_Orb_SeekerNade', 90000, 0)]).close, 100000)
})

test('the side is his team; no heights, no shapes', () => {
  assert.equal(first<GlobuleShape>([orb('Reclaim_Orb_Turret', 20000, 25000)], { team: 'ENEMY' }).side, 'enemy')
  assert.deepEqual(gekkoShapes(bundleOf([effect('Pawn_Aggrobot_SeekerNade_C', 1000, 2000, 0, 0, undefined)])), [])
})

/** A floor at 1 m, 40 m square, with a wall across it at x 4.5 to 5.5 that ends at y 6. */
const ground = (x: number, y: number) => (Math.abs(x) < 20 && Math.abs(y) < 20 ? 1 : null), blocked = (x: number, y: number) => x > 4.5 && x < 5.5 && y < 6

test('a way round a wall, straight where nothing stands in it', () => {
  assert.deepEqual(findWay(ground, blocked, [0, 0, 1], [3, 0, 1]), [[0, 0], [3, 0]])
  const way = findWay(ground, blocked, [0, 0, 1], [10, 0, 1])
  assert.ok(way.length > 2 && way.some(([, y]) => y >= 6))
  for (let i = 1; i < way.length; i++) for (let k = 0; k <= 50; k++) assert.ok(!blocked(way[i - 1][0] + (way[i][0] - way[i - 1][0]) * k / 50, way[i - 1][1] + (way[i][1] - way[i - 1][1]) * k / 50))
  assert.equal(clearWay(ground, blocked, [0, 0], [10, 0]), false)
  // Shut in, or under another floor: straight.
  assert.equal(findWay(ground, (x: number) => x > 4.5 && x < 5.5, [0, 0, 1], [10, 0, 1]).length, 2)
  assert.equal(findWay(ground, blocked, [0, 0, -4], [10, 0, 1]).length, 2)
})

test("the runner's track: from his start to his end, there when he arrives, over the floor", () => {
  const rows = runTrack(ground, blocked, { open: 1000, close: 4000, arrive: 3000, yaw: 90, start: [0, 0, 1], stop: [10, 0, 1] }, 0.57)
  assert.deepEqual([rows[0][0], rows[0][1], rows.at(-1)![0], rows.at(-1)![1]], [1000, 0, 4000, 10])
  assert.ok(rows.every(r => Math.abs(r[3] - 1.57) < 1e-6 && Math.abs(Math.hypot(r[4], r[5]) - 1) < 1e-6))
  assert.ok(Math.abs(rows.find(r => r[0] >= 3000)![1] - 10) < 1e-6)
  const still = runTrack(ground, blocked, { open: 0, close: 100, arrive: 100, yaw: 90, start: [0, 0, 1], stop: [0, 0, 1] }, 0)
  assert.ok(still.every(r => r.every(Number.isFinite)))
})

test("the goo's spots: the middle first, none past a wall or its reach", () => {
  const spots = gooSpots(netFloor(ground, (x: number) => x > 2, [0, 0, 1], 5.7), [0, 0, 1])
  assert.ok(spots.length > 15 && spots.every(([, x, y]) => x < 2 && Math.hypot(x, y) <= 5.7))
  assert.equal(Math.min(...spots.map(s => s[0])), 118)
})
