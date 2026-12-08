/**
 * Unit tests for Raze's 3D shapes out of a 0.9.0 bundle (`npm test`): a small hand-made bundle with a
 * Paint Shells throw, two Blast Packs, three Boom Bots and a Showstopper, and the flight filler on a bounce.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayPawn } from '../../replayBundle.ts'
import { alongTrack, fillFlight, razeShapes, stagePoint, type Vec3 } from './razeShapes.ts'

const ME = 'aaaaaaaa-0000-0000-0000-000000000001'
const FOE = 'bbbbbbbb-0000-0000-0000-000000000002'
const G = -980

const effect = (cls: string, start: number, end: number | null, at: Vec3, more: Partial<ReplayEffect> = {}): ReplayEffect => ({
  start, end, kind: 'ability', agent: 'raze', cls, x: at[0], y: at[1], z: at[2], owner: ME, ...more,
})
const bundleOf = (effects: ReplayEffect[], pawns: ReplayPawn[] = []) =>
  ({ effects, pawns: { fields: ['t', 'x', 'y', 'yaw', 'z', 'pitch'], items: pawns } }) as unknown as ReplayBundle
const close = (actual: number, expected: number, within: number, what: string) =>
  assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not within ${within} of ${expected}`)

// A grenade thrown from (0, 0, 100) cm at (1000, 0, 300) cm/s under the game's gravity.
const shellAt = (s: number): Vec3 => [1000 * s, 0, 100 + 300 * s + 0.5 * G * s * s]
const shellV = (s: number): Vec3 => [1000, 0, 300 + G * s]
const flightRow = (t: number, p: Vec3, v: Vec3) => [t, ...p, ...v] as [number, number, number, number, number, number, number]

function paintBundle() {
  const shell = effect('Projectile_Clay_4_Projectile_Primary_C', 1000, 1300, shellAt(0), {
    flight: [0, 0.1, 0.2].map(s => flightRow(1000 + s * 1000, shellAt(s), shellV(s))),
  })
  const burst = shellAt(0.3)
  const spawner = effect('Projectile_Clay_4_Projectile_SecondarySpawner_C', 1305, 1320, burst)
  const bomblet = (start: number, dx: number, owner = ME) => {
    const from: Vec3 = [burst[0] + dx, burst[1], burst[2]]
    return effect('Projectile_Clay_4_Projectile_Secondary_C', start, start + 550, from, {
      owner,
      flight: [flightRow(start, from, [200, 0, 400]), flightRow(start + 100, [from[0] + 20, from[1], from[2] + 35], [200, 0, 302])],
    })
  }
  return bundleOf([
    shell, spawner,
    bomblet(1360, 30), bomblet(1350, -20),
    bomblet(1355, 10, FOE),   // another Raze's
    bomblet(1355, 600),       // 6 m away
  ])
}

test('Paint Shells: the grenade flies to the spawner and its own bomblets follow', () => {
  const [paint, ...rest] = razeShapes(paintBundle())
  assert.equal(paint.kind, 'paint')
  if (paint.kind !== 'paint') return
  assert.equal(rest.length, 0)
  assert.deepEqual(paint.burstAt, stagePoint(shellAt(0.3)))
  assert.equal(paint.launch, 1000)
  assert.equal(paint.burst, 1300)
  // A row every 10 ms, then the burst.
  assert.equal(paint.track.length, 31)
  assert.equal(paint.track[0][0], 1000)
  assert.equal(paint.track.at(-1)![0], 1300)
  // Between two samples the cubic is the arc itself.
  const mid = alongTrack(paint.track, 1050)!
  const want = stagePoint(shellAt(0.05))
  for (const k of [0, 1, 2]) close(mid.p[k], want[k], 1e-6, `along the arc, axis ${k}`)
  assert.ok(mid.d[1] > 0.9, 'it moves along Unreal x, the stage y')
  // Its bomblets: the two of the same Raze near the burst, in time order.
  assert.deepEqual(paint.bomblets.map(b => b.open), [1350, 1360])
  assert.deepEqual([...paint.effects].sort((a, b) => a - b), [0, 1, 2, 3])
  assert.equal(paint.from, 1000)
  assert.equal(paint.until, 1360 + 550 + 800)
})

test('a bounce: the two arcs meet at the floor, not a cubic through it', () => {
  // Dropped from 49 cm with no fall speed at t = 0, at 100 cm/s along x; it hits the floor at ~316 ms and
  // comes back up as fast as it hit.
  const hit = Math.sqrt((2 * 49) / -G)
  const at = (s: number): [Vec3, Vec3] =>
    s <= hit
      ? [[100 * s, 0, 49 + 0.5 * G * s * s], [100, 0, G * s]]
      : [[100 * s, 0, -G * hit * (s - hit) + 0.5 * G * (s - hit) ** 2], [100, 0, -G * hit + G * (s - hit)]]
  const samples = [-0.2, -0.1, 0, 0.4].map(s => [1000 + s * 1000, ...at(s)] as [number, Vec3, Vec3])
  const points = fillFlight(samples, 1500, at(0.5)[0], null)
  const lowest = points.reduce((a, b) => (b[1][2] < a[1][2] ? b : a))
  close(lowest[1][2], 0, 2, 'lowest point (cm)')
  close(lowest[0], 1000 + hit * 1000, 15, 'when it hits (ms)')
  for (const [t, p] of points.filter(([t]) => t >= 1000 && t <= 1300)) close(p[2], at((t - 1000) / 1000)[0][2], 0.5, `height at ${t}`)
  assert.equal(points.at(-1)![0], 1500)
})

function satchelBundle() {
  const flying: NonNullable<ReplayEffect['flight']> = [flightRow(5000, [0, 0, 150], [1000, 0, 0]), flightRow(5100, [100, 0, 150], [1000, 0, 0])]
  return bundleOf([
    // Into a wall facing -x: its stuck turn says +x, which faces the way it flew in, so it is turned round.
    effect('Projectile_Clay_Q_Satchel_Arming_C', 5000, 6500, [0, 0, 150], { flight: flying, pop: [5200, 200, 0, 150], stuckRot: [0, 0, 0] }),
    effect('GameObject_Clay_Q_Explosion_C', 6510, 6600, [205, 0, 150]),
    // Onto the floor, lying flat; nothing records its blast, and it has no pop: it stays at its last sample.
    effect('Projectile_Clay_Q_Satchel_Arming_C', 8000, 9000, [0, 500, 300], {
      flight: [flightRow(8000, [0, 500, 300], [500, 0, -500]), flightRow(8100, [50, 500, 250], [500, 0, -500])],
      stuckRot: [90, 0, 0],
    }),
  ])
}

test('Blast Pack: stuck where the replay has it, facing out of the wall, and its blast', () => {
  const [wall, floor] = razeShapes(satchelBundle())
  assert.equal(wall.kind, 'satchel')
  if (wall.kind !== 'satchel' || floor.kind !== 'satchel') return assert.fail('two satchels')
  assert.equal(wall.stuck, 5200)
  assert.deepEqual(wall.at, [0, 2, 1.5])
  close(wall.normal[0], 0, 1e-9, 'normal stage x')
  assert.equal(wall.normal[1], -1)
  close(wall.normal[2], 0, 1e-9, 'normal stage z')
  assert.equal(wall.blast, 6510)
  assert.deepEqual(wall.blastAt, [0, 2.05, 1.5])
  assert.deepEqual(wall.effects, [0, 1])
  assert.equal(wall.until, 6510 + 600)
  assert.equal(wall.track.at(-1)![0], 5200)

  assert.equal(floor.stuck, 8100)
  assert.deepEqual(floor.at, stagePoint([50, 500, 250]))
  close(floor.normal[2], 1, 1e-9, 'lying flat, it faces up')
  assert.equal(floor.blast, 9000)
  assert.deepEqual(floor.blastAt, floor.at)
})

function botBundle() {
  const drive = (from: number, to: number, owner = ME): ReplayPawn => {
    const samples: ReplayPawn['samples'] = []
    for (let t = from; t < to; t += 100) samples.push([t, 0, ((t - from) / 1000) * 500, 90, 40, 0])
    return { cls: 'Pawn_Clay_E_Boomba_C', owner, from, to, samples }
  }
  const bot = (start: number, end: number, more: Partial<ReplayEffect> = {}) => effect('Pawn_Clay_E_Boomba_C', start, end, [0, 0, 40], more)
  return bundleOf(
    [bot(10000, 15200), bot(20000, 25200, { lastHit: 25190 }), bot(30000, 33000)],
    [drive(10000, 15200, FOE), drive(10000, 15200), drive(20000, 25200), drive(30000, 33000)],
  )
}

test('Boom Bot: its own pawn, run out of time or gone off', () => {
  const [expired, shot, early] = razeShapes(botBundle())
  if (expired.kind !== 'boombot' || shot.kind !== 'boombot' || early.kind !== 'boombot') return assert.fail('three bots')
  assert.equal(expired.end, 'expired')
  // Carried on to its last instant at its last speed: 5 m/s along Unreal y, the stage x.
  assert.equal(expired.track.at(-1)![0], 15200)
  close(expired.endAt[0], 26, 1e-9, 'where it ran out')
  close(expired.track[0][4], 1, 1e-12, 'facing along the stage x')
  close(expired.track[0][5], 0, 1e-12, 'not along the stage y')
  assert.equal(expired.until, 15200 + 500)

  assert.equal(shot.end, 'blast')
  assert.equal(shot.track.at(-1)![0], 25100)
  close(shot.endAt[0], 25.5, 1e-9, 'where it went off')
  assert.equal(shot.until, 25200 + 700)

  assert.equal(early.end, 'blast')
})

test('Showstopper: along its samples to the hit, carried on from the last one', () => {
  const flight: NonNullable<ReplayEffect['flight']> = []
  for (let t = 20000; t <= 20400; t += 100) flight.push(flightRow(t, [2000 * ((t - 20000) / 1000), 0, 200], [2000, 0, 0]))
  const [rocket] = razeShapes(bundleOf([effect('/Game/Characters/Clay/X/Projectile_Clay_X_Rocket.Projectile_Clay_X_Rocket_C', 20000, 20450, [0, 0, 200], { flight })]))
  if (rocket.kind !== 'rocket') return assert.fail('a rocket')
  assert.deepEqual(rocket.hitAt, [0, 9, 2])
  assert.equal(rocket.track.at(-1)![0], 20450)
  close(alongTrack(rocket.track, 20250)!.p[1], 5, 1e-9, 'halfway')
  assert.equal(rocket.until, 20450 + 1400)
})

test('a bundle from before 0.9.0 gives no shapes', () => {
  const old = paintBundle()
  for (const e of old.effects) {
    delete e.z
    delete e.flight
  }
  assert.deepEqual(razeShapes(old), [])
  const bots = botBundle()
  for (const p of bots.pawns.items) p.samples = p.samples.map(([t, x, y, yaw]): ReplayPawn['samples'][number] => [t, x, y, yaw])
  assert.deepEqual(razeShapes(bots), [])
})

test('alongTrack: nothing before the first row, the last row after the end', () => {
  const rows = [[0, 0, 0, 0, 1, 0, 0], [100, 1, 0, 0, 0, 1, 0]] as Parameters<typeof alongTrack>[0]
  assert.equal(alongTrack(rows, -1), null)
  const half = alongTrack(rows, 50)!
  assert.deepEqual(half.p, [0.5, 0, 0])
  close(half.d[0], Math.SQRT1_2, 1e-12, 'turning')
  assert.deepEqual(alongTrack(rows, 500)!.p, [1, 0, 0])
})
