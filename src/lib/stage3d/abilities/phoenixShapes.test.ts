/**
 * Unit tests for Phoenix's abilities in 3D out of a 0.9.x bundle (`npm test`): a Blaze (its fireball, the floor under
 * its line, his fire healing him and a death that cuts it), a Hot Hands that drops and one that lands first, two fires
 * on him at once, a free Curveball, one a wall stopped and the right one, whom it blinds, a Run it Back that ended by a
 * death, by its time and by the round, the side, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import {
  PHOENIX_TIMES, phoenixShapes, type BlazeShape, type CurveballShape, type HotHandsShape, type RunItBackShape,
} from './phoenixShapes.ts'

const PHOENIX = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE = 'cccccccc-0000-0000-0000-000000000003'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === ME }) as unknown as ReplayPlayer
type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player standing at (x, y, z) cm from `from` to `to`, looking at `yaw`, a sample every 100 ms. */
const standing = (x: number, y: number, z: number, from: number, to: number, yaw = 0): Row[] => {
  const rows: Row[] = []
  for (let t = from; t <= to; t += 100) rows.push([t, x, y, yaw, 1, null, z, 0])
  return rows
}

interface Extra {
  byPlayer?: Record<string, Row[]>
  kills?: Array<Partial<ReplayKill>>
  blinds?: Record<string, Array<[number, number]>>
  vitals?: Record<string, Array<[number, number, number]>>
  rounds?: Array<{ n: number; buyStartMs: number; endMs: number }>
  team?: 'ALLY' | 'ENEMY'
}
/** Phoenix on the other team than the bundle's player (ME); FOE on ME's. */
const bundleOf = (effects: ReplayEffect[], extra: Extra = {}) =>
  ({
    players: [player(PHOENIX, extra.team ?? 'ENEMY'), player(ME, 'ALLY'), player(FOE, 'ALLY')],
    effects, casts: [], kills: extra.kills ?? [], rounds: extra.rounds ?? [{ n: 1, buyStartMs: 0, startMs: 0, endMs: 100000 }], weapons: [],
    tracks: { hz: 10, fields: [], byPlayer: extra.byPlayer ?? {} },
    blinds: extra.blinds ?? {}, vitals: extra.vitals ?? {}, kits: {},
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, z: number, more: Record<string, unknown> = {}): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'Phoenix', cls, x, y, z, owner: PHOENIX, ...more }) as unknown as ReplayEffect
const near = (value: number, wanted: number, most: number, what = '') =>
  assert.ok(Math.abs(value - wanted) <= most, `${what} ${value}, wanted ${wanted} within ${most}`)

/** A Blaze thrown at 10000 along x from (0, 0), 1.6 m up at 25 m/s; its curtain opens at 10674 and is gone at 20684. */
const blaze = (): ReplayEffect[] => [
  effect('GameObject_Phoenix_Q_FlameWallManager_Production_C', 10000, 20684, 0, 0, 160, {
    points: Array.from({ length: 13 }, (_, i) => [10000 + i * 50, i * 125, 0]),
  }),
  effect('Projectile_Phoenix_Q_FlameWall_ThroughWall_C', 10000, 10674, 0, 0, 160, {
    flight: [[10000, 0, 0, 160, 2500, 0, 0], [10400, 1000, 0, 160, 2500, 0, 0]],
  }),
]

test('Blaze: the curtain opens where its fireball ends, its line on the floor the players walked', () => {
  // FOE walked beside its line, his middle 198 cm up: the floor there is 1 m up.
  const [g] = phoenixShapes(bundleOf(blaze(), { byPlayer: { [FOE]: standing(500, 40, 198, 0, 9000) } })) as BlazeShape[]
  assert.equal(g.kind, 'blaze')
  assert.equal(g.side, 'enemy')
  assert.deepEqual(g.effects, [0, 1])
  assert.equal(g.launch, 10000)
  assert.equal(g.build, 10674)
  assert.equal(g.close, 20684)
  assert.equal(g.points.length, 13)
  // The stage's axes: x = Unreal y, y = Unreal x.
  assert.deepEqual(g.points[4].slice(0, 3), [10200, 0, 5])
  near(g.points[4][3], 1, 0.05, 'the floor under the line')
  // The fireball at 25 m/s.
  const at = g.track.find(r => r[0] === 10400) as number[]
  near(at[2], 10, 0.05, 'the fireball')
  assert.deepEqual(g.healed, [])
  const [mine] = phoenixShapes(bundleOf(blaze(), { team: 'ALLY' }))
  assert.equal(mine.side, 'ally')
})

test('Blaze heals him 8 s from when he touches its curtain, or until he dies; nobody else', () => {
  const floor = standing(500, 300, 198, 0, 9000)
  // He stands 1 m off the line, and walks into it at 13000.
  const him = standing(500, 100, 198, 9000, 30000).map(r => (r[0] >= 13000 ? ([r[0], 500, 20, ...r.slice(3)] as Row) : r))
  const byPlayer = { [PHOENIX]: him, [FOE]: [...floor, ...standing(700, 10, 198, 9100, 30000)] }
  const [g] = phoenixShapes(bundleOf(blaze(), { byPlayer })) as BlazeShape[]
  assert.equal(g.healed.length, 1)
  const [h] = g.healed
  assert.equal(h.who, PHOENIX)
  near(h.from, 13000, 100, 'from')
  assert.equal(h.to - h.from, PHOENIX_TIMES.heal)
  assert.ok(h.facing?.length)
  assert.equal(g.until, h.to + 500)
  const [cut] = phoenixShapes(bundleOf(blaze(), { byPlayer, kills: [{ t: 15000, victim: PHOENIX, killer: ME }] })) as BlazeShape[]
  assert.equal(cut.healed[0].to, 15000 + PHOENIX_TIMES.deathStop)
})

/** A Hot Hands thrown at 30000 along x at 8 m/s that stops at 31502 over (1200, 0) and bursts at 32000 on the floor (1 m up). */
const hands = (start = 30000): ReplayEffect[] => {
  const drop = start + PHOENIX_TIMES.handsDrop, g = PHOENIX_TIMES.handsFall, landed = start + 2000
  const top = 100 + 0.5 * g * ((landed - drop) / 1000) ** 2, sample = drop + 98, s = (sample - drop) / 1000
  return [
    effect('Projectile_Phoenix_4_Molotov_Production_C', start, landed, 0, 0, 200, {
      flight: [[start, 0, 0, 200, 800, 0, 900], [start + 1400, 1120, 0, 750, 800, 0, -100], [sample, 1200, 0, top - 0.5 * g * s * s, 0, 0, -g * s]],
      pop: [landed, 1200, 0, 100],
    }),
    effect('Patch_Phoenix_MolotovFire_C', landed, landed + 7206, 1200, 0, 100),
  ]
}

test('Hot Hands: it stops in the air 1.5 s after the throw and falls straight to where it bursts', () => {
  const [g] = phoenixShapes(bundleOf(hands())) as HotHandsShape[]
  assert.equal(g.kind, 'hothands')
  assert.deepEqual(g.effects, [0, 1])
  assert.equal(g.launch, 30000)
  near(g.drop as number, 31502, 1, 'the drop')
  assert.equal(g.landed, 32000)
  assert.equal(g.close, 39206)
  assert.deepEqual(g.at, [0, 12, 1])
  // Straight down from there, and on the floor as it bursts.
  const fall = g.track.filter(r => r[0] >= (g.drop as number))
  for (const r of fall) assert.deepEqual([r[1], r[2]], [0, 12])
  for (let i = 1; i < fall.length; i++) assert.ok(fall[i][3] <= fall[i - 1][3])
  assert.deepEqual(g.track[g.track.length - 1].slice(0, 4), [32000, 0, 12, 1])
})

test('Hot Hands that lands before 1.5 s never stops in the air', () => {
  const [thrown, pool] = hands()
  const short = { ...thrown, end: 30900, flight: [[30000, 0, 0, 200, 800, 0, 0]], pop: [30900, 720, 0, 100] } as unknown as ReplayEffect
  const [g] = phoenixShapes(bundleOf([short, { ...pool, start: 30900, end: 38106, x: 720 } as unknown as ReplayEffect])) as HotHandsShape[]
  assert.equal(g.drop, null)
  assert.equal(g.landed, 30900)
  assert.deepEqual(g.track[g.track.length - 1].slice(0, 4), [30900, 0, 7.2, 1])
})

test('two fires on him at once are one, held by the first to the end of the second', () => {
  // He stands 1 m from the middle of both pools, the second bursting 3 s after the first.
  const effects = [...hands(30000), ...hands(33000)]
  const shapes = phoenixShapes(bundleOf(effects, { byPlayer: { [PHOENIX]: standing(1100, 0, 198, 29000, 60000) } })) as HotHandsShape[]
  assert.deepEqual(shapes.map(s => s.healed.length), [1, 0])
  const [h] = shapes[0].healed
  near(h.from, 32240, 20, 'from')
  near(h.to, 35240 + PHOENIX_TIMES.heal, 20, 'to')
  assert.equal(shapes[0].until, h.to + 500)
  // His way and his facing run on, each time once.
  for (const list of [h.path, h.facing ?? []]) for (let i = 1; i < list.length; i++) assert.ok(list[i][0] > list[i - 1][0])
  assert.ok(h.path[h.path.length - 1][0] >= h.to)
  // On another floor, 4 m up, his fire does not reach him.
  const above = phoenixShapes(bundleOf(effects, { byPlayer: { [PHOENIX]: standing(1100, 0, 598, 29000, 60000) } })) as HotHandsShape[]
  assert.deepEqual(above.map(s => s.healed), [[], []])
})

const FLARE = 'Projectile_Phoenix_E_FlareCurve_Synced_C', RIGHT = 'Projectile_Phoenix_E_FlareCurve_Synced_Right_C'

test('Curveball: 5.2 m forwards and 3.1 m to its side from standing still, the right one mirrored', () => {
  const [left] = phoenixShapes(bundleOf([effect(FLARE, 40000, 40600, 0, 0, 160, { rot: [0, 0, 0] })])) as CurveballShape[]
  const [right] = phoenixShapes(bundleOf([effect(RIGHT, 40000, 40600, 0, 0, 160, { rot: [0, 0, 0] })])) as CurveballShape[]
  assert.equal(left.kind, 'curveball')
  assert.equal(left.hand, 'left')
  assert.equal(right.hand, 'right')
  assert.equal(left.flash, 40600)
  near(left.at[1], 5.224, 0.01, 'forwards')
  near(Math.abs(left.at[0]), 3.093, 0.01, 'to its side')
  near(left.at[0], -right.at[0], 1e-6, 'mirrored')
  // It leaves his hand at the throw and goes the other way first.
  assert.deepEqual(left.track[0].slice(0, 4), [40000, 0, 0, 1.6])
  const early = left.track.find(r => r[0] === 40170) as number[]
  assert.ok(Math.sign(early[1]) === -Math.sign(left.at[0]))
})

test('Curveball a wall stopped: held at the wall, up to where it flashed', () => {
  // A wall 3 m ahead.
  const [g] = phoenixShapes(bundleOf([effect(FLARE, 40000, 40600, 0, 0, 160, { rot: [0, 0, 0], pop: [40600, 300, -280, 185] })])) as CurveballShape[]
  assert.deepEqual(g.at, [-2.8, 3, 1.85])
  const last = g.track[g.track.length - 1]
  for (const [k, v] of [[1, -2.8], [2, 3], [3, 1.85]]) near(last[k], v, 1e-3, 'its end')
  for (const r of g.track) assert.ok(r[2] <= 3.02, `through the wall: ${r[2]}`)
})

test('Curveball: on every head it blinded with the flash, cut by a death', () => {
  const byPlayer = { [ME]: standing(900, 0, 198, 39000, 45000), [FOE]: standing(800, 0, 198, 39000, 45000) }
  const blinds: Record<string, Array<[number, number]>> = { [ME]: [[40600, 42100]], [FOE]: [[40602, 42102], [50000, 51500]] }
  const [g] = phoenixShapes(bundleOf([effect(FLARE, 40000, 40600, 0, 0, 160, { rot: [0, 0, 0] })], {
    byPlayer, blinds, kills: [{ t: 41000, victim: FOE, killer: PHOENIX }],
  })) as CurveballShape[]
  assert.deepEqual(g.blinded.map(h => [h.who, h.from, h.to]), [[ME, 40600, 42100], [FOE, 40602, 41000 + PHOENIX_TIMES.deathStop]])
  assert.equal(g.until, 42100 + PHOENIX_TIMES.blindTail)
})

const MARKER = 'GameObject_Phoenix_X_ResTarget_Production_C'
/** He casts at (0, 0) at 60000, runs to (2000, 0) at once, and is back on the marker at `back`. */
const runner = (back: number) => standing(0, 0, 198, 59000, 75000).map(r => (r[0] > 60000 && r[0] < back ? ([r[0], 2000, ...r.slice(2)] as Row) : r))

test('Run it Back: killed (his health full again) 1 s before the marker closes, and back on it', () => {
  const vitals: Record<string, Array<[number, number, number]>> = { [PHOENIX]: [[59000, 100, 50], [63200, 20, 0], [64008, 100, 0]] }
  const [g] = phoenixShapes(bundleOf([effect(MARKER, 60000, 65016, 0, 0, 100)], { byPlayer: { [PHOENIX]: runner(65016) }, vitals })) as RunItBackShape[]
  assert.equal(g.kind, 'runitback')
  assert.equal(g.who, PHOENIX)
  assert.equal(g.cast, 60000)
  assert.equal(g.ended, 64008)
  assert.equal(g.how, 'death')
  assert.equal(g.rise, 65016)
  assert.deepEqual(g.at, [0, 0, 1])
  assert.deepEqual(g.endAt, [0, 20, 1.98])
  // Out there up to the moment he is back.
  const at = (t: number) => g.path.filter(r => r[0] <= t).pop() as number[]
  assert.equal(at(65015)[2], 20)
  assert.equal(at(65100)[2], 0)
})

test('Run it Back: its 10 s ran out; or the round was over first, and he stays where he is', () => {
  const [out] = phoenixShapes(bundleOf([effect(MARKER, 60000, 71008, 0, 0, 100)], { byPlayer: { [PHOENIX]: runner(71008) } })) as RunItBackShape[]
  assert.equal(out.ended, 70000)
  assert.equal(out.how, 'timeout')
  assert.equal(out.rise, 71008)
  const [cut] = phoenixShapes(bundleOf([effect(MARKER, 60000, 63000, 0, 0, 100)], { byPlayer: { [PHOENIX]: runner(80000) } })) as RunItBackShape[]
  assert.equal(cut.ended, 63000)
  assert.equal(cut.how, 'round')
  assert.equal(cut.rise, null)
})

test('no healing fire on him while Run it Back burns on him', () => {
  const still = { [PHOENIX]: standing(1100, 0, 198, 29000, 60000) }
  // He casts it 1 s after his fire took him.
  const effects = [...hands(), effect(MARKER, 33240, 44248, 1100, 0, 100)]
  const shapes = phoenixShapes(bundleOf(effects, { byPlayer: still }))
  const fire = shapes.find(s => s.kind === 'hothands') as HotHandsShape
  near(fire.healed[0].from, 32240, 20, 'from')
  assert.equal(fire.healed[0].to, 33240 + 350)
})

test('a bundle from before 0.9.0 (no heights) or without Phoenix gives no shapes', () => {
  const old = [...blaze(), ...hands(), effect(FLARE, 40000, 40600, 0, 0, 160), effect(MARKER, 60000, 71008, 0, 0, 100)]
    .map(e => ({ ...e, z: undefined }) as unknown as ReplayEffect)
  assert.deepEqual(phoenixShapes(bundleOf(old)), [])
  assert.deepEqual(phoenixShapes(bundleOf([])), [])
})
