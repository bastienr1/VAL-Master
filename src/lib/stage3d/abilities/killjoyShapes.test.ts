/**
 * Unit tests for Killjoy's abilities in 3D out of a 0.9.x bundle (`npm test`): a Nanoswarm set off, one never set off and one shot, a
 * Turret destroyed, called back and left to the round's end, an Alarmbot that bursts, is shot or is called back, what switches devices off
 * (her reach, her death), a Lockdown's wave with whom it holds, one destroyed, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import { killjoyShapes, type AlarmbotShape, type LockdownShape, type NanoswarmShape, type TurretShape } from './killjoyShapes.ts'

const KJ = 'aaaaaaaa-0000-0000-0000-000000000001'
const FOE = 'bbbbbbbb-0000-0000-0000-000000000002'

type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player at `where(t)` (cm), a sample every 100 ms from 0 to 100 s, dead from `died`. */
const walk = (where: (t: number) => [number, number, number], died = Infinity): Row[] =>
  Array.from({ length: 1001 }, (_, i): Row => { const t = i * 100, [x, y, z] = where(t); return [t, x, y, 0, t < died ? 1 : 0, null, z, 0] })
interface Extra { kj?: Row[]; foe?: Row[]; kills?: Array<Partial<ReplayKill>> }
const bundleOf = (effects: ReplayEffect[], { kj = walk(() => [0, 0, 190]), foe = walk(() => [9000, 9000, 190]), kills = [] }: Extra = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: KJ, team: 'ALLY' }, { subject: FOE, team: 'ENEMY' }] as unknown as ReplayPlayer[],
    effects, casts: [], kills, weapons: [], rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 100000 }],
    tracks: { hz: 10, fields: [], byPlayer: { [KJ]: kj, [FOE]: foe } }, blinds: {}, vitals: {}, kits: {},
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, z: number | undefined, more: Partial<ReplayEffect> = {}): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'Killjoy', cls, x, y, z, owner: KJ, rot: [0, 90, 0], ...more }) as unknown as ReplayEffect

const grenade = (end: number, more: Partial<ReplayEffect> = {}) => effect('Projectile_Killjoy_4_RemoteBees_MultiDetonate_C', 10000, end, 0, 0, 200, {
  flight: [[10000, 0, 0, 200, 1000, 0, 0], [10500, 500, 0, 150, 1000, 0, -300]], pop: [11000, 1000, 0, 100], ...more,
})
const zone = (start: number, end: number, x = 1000) => effect('GameObject_Killjoy_4_BeeSwarm_Damage_C', start, end, x, 0, 150)
const turret = (end: number, more: Partial<ReplayEffect> = {}) => effect('Pawn_Killjoy_E_Turret_C', 10000, end, 0, 0, 150, more)
const bot = (end: number, more: Partial<ReplayEffect> = {}) => effect('Pawn_Killjoy_Q_StealthAlarmbot_C', 10000, end, 0, 0, 130, more)
const one = <T>(effects: ReplayEffect[], extra?: Extra) => { const all = killjoyShapes(bundleOf(effects, extra)); assert.equal(all.length, 1); return all[0] as unknown as T }

test('a Nanoswarm set off: its flight, its pull and its zone', () => {
  const s = one<NanoswarmShape>([grenade(22000), zone(20600, 26100)])
  assert.deepEqual([s.landed, s.hides, s.pulled, s.swarm, s.swarmEnd, s.close], [11000, 12000, 20200, 20600, 26100, 22000])
  assert.deepEqual(s.effects, [0, 1])
  assert.deepEqual(s.at, [0, 10, 1])
  assert.equal(s.until, 27100)
  assert.deepEqual(s.track.at(-1)!.slice(1, 4), [0, 10, 1])
})

test('one never set off, one shot, and a zone somewhere else', () => {
  const s = one<NanoswarmShape>([grenade(99800)])
  assert.deepEqual([s.swarm, s.pulled, s.destroyed, s.off.length], [null, null, false, 0])
  assert.equal(one<NanoswarmShape>([grenade(30000, { lastHit: 30000 })]).destroyed, true)
  assert.equal(killjoyShapes(bundleOf([grenade(22000), zone(20600, 26100, 3000)]))[0].effects.length, 1)
})

test('a Turret destroyed, called back, left to the end of the round', () => {
  const hit = one<TurretShape>([turret(20000, { lastHit: 20000 })])
  assert.deepEqual([hit.end, hit.recall, hit.sweeps, hit.yaw], ['destroyed', null, [[12000, 20000]], 90])
  const back = one<TurretShape>([turret(20000)])
  assert.deepEqual([back.end, back.recall], ['recalled', 18805])
  assert.equal(one<TurretShape>([turret(99850)]).end, 'round')
  assert.equal(one<TurretShape>([turret(null as unknown as number)]).close, 100000)
})

test('out of her reach for 2 s a device switches off, and wakes for 2 s once she is back', () => {
  const kj = walk(t => [t >= 20000 && t < 30000 ? 4500 : t >= 40000 && t < 41000 ? 4500 : 0, 0, 190])
  const s = one<TurretShape>([turret(99850)], { kj })
  assert.deepEqual(s.off, [{ off: 21980, waking: 30000, on: 32000 }])
  assert.deepEqual(s.sweeps, [[12000, 21980], [33500, 99850]])
})

test('leaving again while it wakes keeps it off', () => {
  const kj = walk(t => [t >= 20000 && !(t >= 30000 && t < 31000) ? 4500 : 0, 0, 190])
  assert.deepEqual(one<TurretShape>([turret(99850)], { kj }).off, [{ off: 21980, waking: null, on: null }])
})

test('her death switches all of them off, a Nanoswarm out of reach stays ready', () => {
  const died = { kj: walk(() => [6000, 0, 190], 40000), kills: [{ t: 40000, victim: KJ, killer: FOE }] }
  assert.deepEqual(one<NanoswarmShape>([grenade(99850)], died).off, [{ off: 40008, waking: null, on: null }])
  const b = one<AlarmbotShape>([bot(99850)], { ...died, kj: walk(() => [0, 0, 190], 40000) })
  assert.deepEqual([b.off, b.hides, b.end], [[{ off: 40008, waking: null, on: null }], [[11698, 40008]], 'round'])
})

test('an Alarmbot bursts on the enemy it ran to, and they take double damage', () => {
  const s = one<AlarmbotShape>([bot(30000)], { foe: walk(() => [500, 0, 190.3]) })
  assert.deepEqual([s.end, s.burst, s.leap, s.recall], ['burst', 30000, 29344, null])
  assert.ok(s.seen! < s.leap! && s.hides[0][1] === s.seen)
  assert.ok(Math.abs(s.burstAt![1] - 3.5) < 1e-9 && Math.abs(s.burstAt![2] - 1) < 1e-9)
  assert.deepEqual(s.run[0].slice(4), [0, 1, 0])
  assert.deepEqual(s.vulnerable.map(v => [v.who, v.from, v.to]), [[FOE, 30000, 34000]])
})

test('an Alarmbot shot, and one called back with nobody near', () => {
  assert.equal(one<AlarmbotShape>([bot(30000, { lastHit: 30000 })], { foe: walk(() => [500, 0, 190]) }).end, 'destroyed')
  const s = one<AlarmbotShape>([bot(30000)])
  assert.deepEqual([s.end, s.recall, s.burstAt, s.run], ['recalled', 30000, null, []])
})

test("a Lockdown's wave holds the enemies inside until 8 s later or their death; without a wave it was destroyed", () => {
  const bomb = (end: number) => effect('GameObject_Killjoy_X_Bomb_C', 10000, end, 0, 0, 100), wave = effect('GameObject_Killjoy_X_Shockwave_C', 23000, 31000, 0, 0, 100)
  const s = one<LockdownShape>([bomb(24000), wave], { foe: walk(() => [3000, 0, 190]), kills: [{ t: 25000, victim: FOE, killer: KJ }] })
  assert.deepEqual([s.wave, s.destroyed, s.effects], [23000, null, [0, 1]])
  assert.deepEqual(s.held.map(h => [h.who, h.from, h.to]), [[FOE, 23000, 25000]])
  assert.equal(one<LockdownShape>([bomb(24000), wave], { foe: walk(() => [3400, 0, 190]) }).held.length, 0)
  const gone = one<LockdownShape>([bomb(18000)])
  assert.deepEqual([gone.wave, gone.destroyed, gone.held], [null, 17000, []])
})

test('the side is her team; no heights, no shapes', () => {
  assert.equal(killjoyShapes(bundleOf([turret(20000)]))[0].side, 'ally')
  assert.deepEqual(killjoyShapes(bundleOf([effect('Pawn_Killjoy_E_Turret_C', 10000, 20000, 0, 0, undefined)])), [])
})
