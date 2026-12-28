import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle } from '../../replayBundle.ts'
import { deadlockShapes, DEADLOCK_TIMES as T, type AnnihilationShape, type BarrierShape, type FissureShape, type GravnetShape, type SensorShape } from './deadlockShapes.ts'
import { ARM_WAYS, barrierArms, netFloor, tubeLegs } from './deadlockMap.js'
import { rayCaster } from './faceRay.js'

/** A match with one round, her team against ours, everyone standing still where they are put (cm). */
function match(effects: Array<Record<string, unknown>>, where: Record<string, [number, number, number]> = {}, kills: Array<{ t: number; victim: string }> = []): ReplayBundle {
  const died = (who: string) => kills.find(k => k.victim === who)?.t ?? Infinity
  const stand = (who: string, [x, y, z]: [number, number, number]) => Array.from({ length: 401 }, (_, i) => [i * 100, x, y, 90, i * 100 < died(who) ? 1 : 0, 0, z, 0])
  const at = { her: [0, 0, 100], one: [9000, 9000, 100], two: [-9000, 9000, 100], ...where } as Record<string, [number, number, number]>
  return {
    players: [{ subject: 'her', team: 'ENEMY', agent: 'Cable' }, { subject: 'one', team: 'ALLY' }, { subject: 'two', team: 'ALLY' }],
    rounds: [{ n: 1, buyStartMs: 0, endMs: 35000 }, { n: 2, buyStartMs: 42000, endMs: 90000 }],
    tracks: { byPlayer: Object.fromEntries(Object.entries(at).map(([who, p]) => [who, stand(who, p)])) },
    kills, casts: [],
    effects: effects.map(e => ({ kind: 'other', agent: 'Cable', owner: 'her', end: null, x: 0, y: 0, z: 100, ...e })),
  } as unknown as ReplayBundle
}
const near = (a: number[], b: number[], within = 0.02) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= within, `${a} is not ${b}`))

test('GravNet: the throw, the patch, and who is netted until they pull it off', () => {
  const [g] = deadlockShapes(match([
    { cls: 'Projectile_Cable_4_NetToss_C', start: 1000, end: 2000, flight: [[1000, 0, 0, 150, 1000, 0, 300]] },
    { cls: 'Patch_Cable_4_NetToss_C', start: 2000, end: 5100, x: 1000, z: 10 },
    { cls: 'GameObject_Cable_4_RemovableNet_C', start: 2315, end: 4000, target: 'one', x: 1200 },
    { cls: 'GameObject_Cable_4_RemovableNet_C', start: 9000, end: 9500, target: 'two' },
  ], { one: [1200, 0, 100] })) as GravnetShape[]
  assert.equal(g.landed, 2000); assert.equal(g.close, 5100); assert.equal(g.side, 'enemy')
  near(g.at, [0, 10, 0.1])
  assert.deepEqual(g.netted.map(n => [n.who, n.from, n.to]), [['one', 2315, 4000]])
  assert.deepEqual(g.effects, [0, 1, 2])
})

test('Sonic Sensor: triggered, shot, switched off by her death, picked up, or left at the round’s end', () => {
  const S = 'GameObject_StealthingTrap_SoundSensor_C', put = (x: number, more: object) => ({ cls: S, start: 1000, x, ...more })
  const list = deadlockShapes(match([
    put(0, { end: 9508 }), { cls: 'GameObject_SoundSensor_SweetSpotFissure_C', start: 9000, end: 14500 },
    put(1000, { end: 8000, lastHit: 8000 }), put(2000, { end: 40000 }), put(3000, { end: 7000 }),
  ], {}, [{ t: 20000, victim: 'her' }])).filter(s => s.kind === 'sensor') as SensorShape[]
  assert.deepEqual(list.map(s => s.end), ['triggered', 'shot', 'off', 'picked'])
  assert.equal(list[0].trigger, 9000); assert.equal(list[2].off, 20000 + T.deathStop); assert.equal(list[0].armed, 1000 + T.armed)
  const [left] = deadlockShapes(match([put(0, { end: 40000 })])) as SensorShape[]
  assert.equal(left.end, 'round')
})

test('its eruption concusses the enemies in front of it, until they die', () => {
  // Unreal yaw 0 looks along +x: the stage's +y.
  const [f] = deadlockShapes(match([{ cls: 'GameObject_SoundSensor_SweetSpotFissure_C', start: 3000, end: 8500, rot: [0, 0, 0] }],
    { one: [500, 300, 100], two: [500, 600, 100] }, [{ t: 4000, victim: 'one' }])) as FissureShape[]
  assert.equal(f.erupt, 3500)
  assert.deepEqual(f.concussed.map(c => [c.who, c.from, c.to]), [['one', 3500, 4008]])
  const [behind] = deadlockShapes(match([{ cls: 'GameObject_SoundSensor_SweetSpotFissure_C', start: 3000, end: 8500, rot: [0, 180, 0] }], { one: [500, 300, 100] })) as FissureShape[]
  assert.equal(behind.concussed.length, 0)
})

test('Barrier Mesh: its nodes in the game’s order, each with its own end', () => {
  const node = 'GameObject_CableJam_CableDeployer_Precomputed_C'
  const [b] = deadlockShapes(match([
    { cls: 'Projectile_CableJam_InAir_C', start: 1000, end: 2000 }, { cls: 'GameObject_CableJamRoot_C', start: 2000, end: 32000 },
    { cls: node, start: 2000, end: 6000, lastHit: 6000 }, { cls: node, start: 2000, end: 32000, lastHit: 9000 }, { cls: node, start: 2000, end: 32000, x: 900 },
  ])) as BarrierShape[]
  assert.deepEqual(b.nodes, [{ end: 6000, shot: true }, { end: 32000, shot: false }])
  assert.equal(b.shot, false)
})

test('Annihilation: missed after 1.5 s; caught: who stands in the ball, until they die', () => {
  const tube = { cls: 'GameObject_FishingHook_EndOfTrajectoryWarning_C', start: 1000, z: -100000 }
  const [miss] = deadlockShapes(match([{ ...tube, end: 3490 }])) as AnnihilationShape[]
  assert.equal(miss.missed, 1000 + T.missed); assert.equal(miss.caught, null)
  near(miss.at, [0, 0, 1 + T.eyes]); near(miss.aim, [1, 0, 0])
  const [hit] = deadlockShapes(match([{ ...tube, end: 9500 },
    { cls: 'GameObject_FishingHook_CageSphere_C', start: 1800, end: 9500, x: 1000 }, { cls: 'GameObject_MotherNode_C', start: 1800, end: 10500, z: 176, rot: [0, 0, 0] }],
  { one: [1100, 0, 100] }, [{ t: 9000, victim: 'one' }])) as AnnihilationShape[]
  assert.equal(hit.caught?.who, 'one'); assert.equal(hit.caught?.end, 9008); assert.equal(hit.caught?.killed, true); assert.equal(hit.caught?.knot, 10500)
  near(hit.at, [0, 0, 1.76]); near(hit.aim, [0, 1, 0]); assert.equal(hit.missed, null)
})

test('a bundle without heights gives no shapes', () => {
  assert.deepEqual(deadlockShapes(match([{ cls: 'Projectile_Cable_4_NetToss_C', start: 0, end: 900, z: undefined }])), [])
})

/** A square room: the floor at 0 and a wall 3 m off on +x, 5 m high; open the other ways. */
const room = (() => {
  const pos = [-50, -50, 0, 50, -50, 0, 50, 50, 0, -50, 50, 0, 3, -50, 0, 3, 50, 0, 3, 50, 5, 3, -50, 5], idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]
  return rayCaster(pos, idx, (_xa, _xb, _ya, _yb, visit) => [0, 3, 6, 9].forEach(visit))
})()

test('the ray finds the nearest face and its side', () => {
  const hit = room([0, 0, 1], [1, 0, 0], 10)
  assert.ok(hit); near([hit.t], [3]); near(hit.n, [-1, 0, 0])
  assert.equal(room([0, 0, 1], [-1, 0, 0], 10), null)
  assert.equal(room([0, 0, 1], [1, 0, 0], 2), null)
})

test('the barrier’s nodes: to the wall less their size, 10 m in the open, on the floor; with two, the ways with room', () => {
  const arms = barrierArms(room, [0, 0, 0.57], 4)
  near(arms.map(a => a.far), [(3 - 0.25) * Math.SQRT2, (3 - 0.25) * Math.SQRT2, 10, 10], 0.03)
  for (const a of arms) near([a.at[2]], [0.025])
  const two = barrierArms(room, [0, 0, 0.57], 2)
  near(two[0].at.slice(0, 2), [ARM_WAYS[2][0] * 10, ARM_WAYS[2][1] * 10]); near(two[1].at.slice(0, 2), [ARM_WAYS[3][0] * 10, ARM_WAYS[3][1] * 10])
})

test('the tube: 40 m with one bounce, or straight', () => {
  const legs = tubeLegs(room, [0, 0, 1], [Math.SQRT1_2, Math.SQRT1_2, 0])
  assert.equal(legs.length, 2)
  near(legs[0][3], [3, 3, 1]); near([legs[1][1]], [40])
  assert.ok(legs[1][3][0] < 0 && legs[1][3][1] > 20)
  assert.equal(tubeLegs(room, [0, 0, 1], [-1, 0, 0]).length, 1)
})

test('the net’s floor stops at a wall and a drop, and is the whole disc under another floor', () => {
  const ground = (x: number) => (x > 2 ? 3 : 0.1), floor = netFloor(ground, (_x, y) => y > 1, [0, 0, 0])
  assert.ok(floor.at(-5, 0) !== undefined); assert.equal(floor.at(2.5, 0), undefined); assert.equal(floor.at(0, 1.5), undefined)
  assert.ok(floor.toEdge(1.5, 0) < 0.7 && floor.toEdge(-3, -2) > 1)
  const under = netFloor(() => 6, () => true, [0, 0, 0])
  assert.ok(under.at(4, 4) !== undefined)
})
