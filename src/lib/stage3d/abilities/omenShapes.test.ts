/**
 * Unit tests for Omen's abilities in 3D out of a 0.9.x bundle (`npm test`): a Dark Cover (its stop, its smoke's
 * spot and its sink to the floor), a Paranoia's hits (a foe, his own teammate, not one behind it, cut by a death),
 * a Shrouded Step cast at its depart and one cast at its arrival, two cut Steps (killed, and suppressed), From the
 * Shadows from his ultimate points, the side, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayCast, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import {
  OMEN_TIMES, omenShapes, sinkOf, type DarkCoverShape, type ParanoiaShape, type ShadowsShape, type StepShape,
} from './omenShapes.ts'

const OMEN = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE = 'cccccccc-0000-0000-0000-000000000003'
const MATE = 'dddddddd-0000-0000-0000-000000000004'
const OMEN_AGENT = '8e253930-4c05-31dd-1b6c-968525494517'
/** The weapons' list: 0 a rifle, 1 Shrouded Step in hand, 2 From the Shadows in hand. */
const RIFLE = 0, STEP = 1, ULT = 2

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: subject === OMEN ? OMEN_AGENT : null, team, teamName: null, isMe: subject === ME }) as unknown as ReplayPlayer
type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player standing at (x, y, z) cm from `from` to `to`, looking at `yaw`, a sample every 100 ms. */
const standing = (x: number, y: number, z: number, from: number, to: number, yaw = 0, weapon: number | null = RIFLE): Row[] => {
  const rows: Row[] = []
  for (let t = from; t <= to; t += 100) rows.push([t, x, y, yaw, 1, weapon, z, 0])
  return rows
}
/** His weapon from `t` on. */
const holding = (rows: Row[], t: number, weapon: number) => rows.map(r => (r[0] >= t ? ([...r.slice(0, 5), weapon, ...r.slice(6)] as Row) : r))
/** He moves to (x, y, z) from `t` on (a teleport). */
const movedAt = (rows: Row[], t: number, x: number, y: number, z: number) => rows.map(r => (r[0] >= t ? ([r[0], x, y, ...r.slice(3, 6), z, r[7]] as Row) : r))

interface Extra {
  byPlayer?: Record<string, Row[]>
  casts?: Array<Partial<ReplayCast>>
  kills?: Array<Partial<ReplayKill>>
  kits?: Record<string, unknown>
  omenTeam?: 'ALLY' | 'ENEMY'
}
/** Omen on the other team than the bundle's player (ME), with MATE; FOE on ME's. */
const bundleOf = (effects: ReplayEffect[], extra: Extra = {}) =>
  ({
    players: [player(OMEN, extra.omenTeam ?? 'ENEMY'), player(ME, 'ALLY'), player(FOE, 'ALLY'), player(MATE, extra.omenTeam ?? 'ENEMY')],
    effects, casts: extra.casts ?? [], kills: extra.kills ?? [], rounds: [{ n: 1, startMs: 0, endMs: 100000 }],
    weapons: [
      { cls: 'AssaultRifle_AK_C', name: 'Vandal', cat: 'rifle' },
      { cls: 'Ability_Wraith_E_ShortTeleport_C', name: null, cat: null },
      { cls: 'Ability_Wraith_X_GlobalTeleport_C', name: null, cat: null },
    ],
    tracks: { hz: 10, fields: [], byPlayer: extra.byPlayer ?? {} },
    kits: extra.kits ?? {},
  }) as unknown as ReplayBundle

/** A Dark Cover orb thrown at 10000 along x (10 m/s), its smoke opening at 12000 at (1000, 0, 400) for 16 s. */
const darkCover = (): ReplayEffect[] => [
  ({ start: 10000, end: 12500, kind: 'smoke', agent: 'Wraith', cls: 'Projectile_Wraith_4_Smoke_C', x: 0, y: 0, z: 400, owner: OMEN,
    flight: [[10000, 0, 0, 400, 1000, 0, 0], [10500, 500, 0, 400, 1000, 0, 0]] }) as unknown as ReplayEffect,
  ({ start: 12000, end: 28000, kind: 'smoke', agent: 'Wraith', cls: 'Zone_Wraith_4_Smoke_C', x: 1000, y: 0, z: 400, owner: OMEN }) as unknown as ReplayEffect,
]

test('Dark Cover: it stops 993 ms before its smoke opens; the smoke sinks to 65 cm over the floor the players walk', () => {
  // ME walked there, his middle 198 cm up: his feet (and the floor) 1 m up.
  const byPlayer = { [ME]: standing(1050, 30, 198, 0, 9000) }
  const [g] = omenShapes(bundleOf(darkCover(), { byPlayer })) as DarkCoverShape[]
  assert.equal(g.kind, 'darkcover')
  assert.equal(g.side, 'enemy')
  assert.deepEqual(g.effects, [0, 1])
  assert.equal(g.launch, 10000)
  assert.equal(g.stop, 12000 - OMEN_TIMES.darkCoverHover)
  assert.equal(g.open, 12000)
  assert.equal(g.gone, 12500)
  assert.equal(g.close, 28000)
  assert.deepEqual(g.at, [0, 10, 4])
  // Its flight ends where the smoke opens, at the stop.
  const last = g.track[g.track.length - 1]
  assert.equal(last[0], g.stop)
  assert.deepEqual(last.slice(1, 4), [0, 10, 4])
  // Still for 440 ms, then down to 1.65 m, never back up.
  assert.deepEqual(g.fall[0], [12000, 4])
  assert.ok(g.fall[1][0] > 12000 + OMEN_TIMES.sinkStill)
  assert.equal(g.fall[g.fall.length - 1][1], 1.65)
  for (let i = 1; i < g.fall.length; i++) assert.ok(g.fall[i][1] < g.fall[i - 1][1])
  // With no one ever near, it stays where it opened; and on the ally's side when Omen is.
  const [alone] = omenShapes(bundleOf(darkCover(), { omenTeam: 'ALLY' })) as DarkCoverShape[]
  assert.deepEqual(alone.fall, [])
  assert.equal(alone.side, 'ally')
})

test('The sink (the 3D layer sets its rest again from the map): still 440 ms, then down to the rest, 1 cm a row', () => {
  const fall = sinkOf(1000, 10, 6.5)
  assert.deepEqual(fall[0], [1000, 10])
  assert.ok(fall[1][0] > 1000 + OMEN_TIMES.sinkStill)
  assert.deepEqual(fall[fall.length - 1].slice(1), [6.5])
  // 3.5 m: 1.27 m speeding up to 2.49 m/s in 1.02 s, the rest at that speed, 1.91 s in all.
  assert.ok(Math.abs(fall[fall.length - 1][0] - (1000 + 440 + 1910)) < 15)
  for (let i = 1; i < fall.length; i++) assert.ok(fall[i - 1][1] - fall[i][1] <= 0.03)
  assert.deepEqual(sinkOf(1000, 10, 10), [])
})

/** A Paranoia fired at 20000 along x at 20 m/s, 1.5 m up, for 1.5 s; its warning beside it. */
const paranoia = (): ReplayEffect[] => [
  ({ start: 20000, end: 21500, kind: 'blind', agent: 'Wraith', cls: 'Projectile_Wraith_Q_NearsightMissile_C', x: 0, y: 0, z: 150, owner: OMEN,
    flight: [[20000, 0, 0, 150, 2000, 0, 0], [21300, 2600, 0, 150, 2000, 0, 0]] }) as unknown as ReplayEffect,
  ({ start: 20000, end: 21500, kind: 'blind', agent: 'Wraith', cls: 'GameObject_Wraith_Q_NearsightMissile_TrajectoryWarning_C', x: 0, y: 0, z: 150, owner: OMEN }) as unknown as ReplayEffect,
]

test('Paranoia: whoever comes within 4.25 m ahead of it is hit, his own teammate too, until 2 s after or their death', () => {
  const byPlayer = {
    [OMEN]: standing(0, 0, 150, 19000, 30000),
    [FOE]: standing(1500, 300, 150, 19000, 30000),
    [MATE]: standing(3000, 0, 150, 19000, 30000),
    // Right behind it as it is fired: not hit.
    [ME]: standing(-300, 0, 150, 19000, 30000),
  }
  const [g] = omenShapes(bundleOf(paranoia(), { byPlayer, kills: [{ t: 21500, victim: FOE, killer: ME }] })) as ParanoiaShape[]
  assert.equal(g.kind, 'paranoia')
  assert.deepEqual(g.effects, [0, 1])
  assert.equal(g.launch, 20000)
  assert.equal(g.close, 21500)
  assert.deepEqual(g.hits.map(h => h.who), [FOE, MATE])
  // FOE: from 3 m short of him (4.25 m off its line) to 3 m past, then killed.
  assert.equal(g.hits[0].from, 20600)
  assert.equal(g.hits[0].to, 21500 + OMEN_TIMES.deathStop)
  assert.equal(g.hits[1].from, 21290)
  assert.equal(g.hits[1].to, 21500 + OMEN_TIMES.nearsight)
  assert.deepEqual(g.hits[0].path[0].slice(1), [3, 15, 1.5])
  // Its flight: every 10 ms at 20 m/s.
  assert.deepEqual(g.track[50].slice(0, 4), [20500, 0, 10, 1.5])
})

/** Omen at (0, 0, 200) looking along +y (yaw 90) from 29000, the Step in hand from 29600, at (1000, 0, 200) from 30800. */
const stepper = () => movedAt(holding(standing(0, 0, 200, 29000, 33000, 90), 29600, STEP), 30800, 1000, 0, 200)

test('Shrouded Step: cast 8 ms before the depart, he comes up 711 ms later where his track jumps', () => {
  const casts = [{ t: 30000, round: 1, player: OMEN, slot: 'C', x: 0, y: 0 }]
  const [g] = omenShapes(bundleOf([], { byPlayer: { [OMEN]: stepper() }, casts })) as StepShape[]
  assert.equal(g.kind, 'step')
  assert.equal(g.effect, -1)
  assert.deepEqual(g.effects, [])
  assert.equal(g.side, 'enemy')
  assert.equal(g.depart, 30008)
  assert.equal(g.arrive, 30008 + OMEN_TIMES.stepArrive)
  assert.equal(g.departEnd, g.arrive)
  assert.equal(g.destEnd, 30008 + OMEN_TIMES.stepMark)
  assert.equal(g.equip, 29600 - OMEN_TIMES.equipLead)
  // From when he took it in hand (no earlier than 900 ms before the depart).
  assert.equal(g.from, g.equip)
  assert.equal(g.until, 30008 + OMEN_TIMES.stepAfter)
  assert.deepEqual(g.feet, [0, 0, 1.02])
  assert.deepEqual(g.to, [0, 10, 1.02])
  assert.equal(g.guessed, false)
  // The destination faces him: his yaw turned round.
  assert.equal(g.yaw, 270)
  assert.equal(g.deadAt, null)
  // His way holds where he was up to the arrival, then the destination.
  const at = (t: number) => g.path.find(r => r[0] === t)?.slice(1)
  assert.deepEqual(at(30708), [0, 0, 2])
  assert.deepEqual(at(30733), [0, 10, 2])
  assert.ok(Math.abs(g.facing[0][1] - Math.PI / 2) < 1e-3)
})

test('Shrouded Step: a cast that came with the arrival puts the depart 711 ms before it', () => {
  const casts = [{ t: 30790, round: 1, player: OMEN, slot: 'C', x: 0, y: 0 }]
  const [g] = omenShapes(bundleOf([], { byPlayer: { [OMEN]: stepper() }, casts })) as StepShape[]
  assert.equal(g.arrive, 30790)
  assert.equal(g.depart, 30790 - OMEN_TIMES.stepArrive)
  assert.deepEqual(g.to, [0, 10, 1.02])
})

test('Shrouded Step cut: killed, the Depart ends 8 ms after his death; suppressed, when the Step left his hands', () => {
  const casts = [{ t: 40000, round: 1, player: OMEN, slot: 'C', x: 0, y: 0 }]
  // Killed 218 ms after the depart: no jump, no arrival.
  const dying = holding(standing(0, 0, 200, 39000, 40200), 39500, STEP)
  const [killed] = omenShapes(bundleOf([], { byPlayer: { [OMEN]: dying }, casts, kills: [{ t: 40226, victim: OMEN, killer: ME }] })) as StepShape[]
  assert.equal(killed.depart, 40008)
  assert.equal(killed.arrive, null)
  assert.equal(killed.departEnd, 40226 + OMEN_TIMES.deathStop)
  assert.equal(killed.deadAt, 40226)
  // Its destination guessed at its full reach the way he looked (yaw 0: along x), at his feet's height.
  assert.equal(killed.guessed, true)
  assert.deepEqual(killed.to, [0, OMEN_TIMES.stepReach, 1.02])
  // Suppressed: alive, the rifle back in hand at the sample of 40100.
  const suppressed = holding(holding(standing(0, 0, 200, 39000, 42000), 39500, STEP), 40100, RIFLE)
  const [cut] = omenShapes(bundleOf([], { byPlayer: { [OMEN]: suppressed }, casts })) as StepShape[]
  assert.equal(cut.arrive, null)
  assert.equal(cut.departEnd, 40100 - OMEN_TIMES.equipLead)
  assert.ok((cut.departEnd as number) - cut.depart < 650)
  assert.equal(cut.deadAt, null)
})

test('From the Shadows: the depart when his ultimate points go, the swap 1513 ms on where his track jumps', () => {
  // The X cast came 1005 ms after the depart; the points dropped at 60000.
  const casts = [{ t: 61005, round: 1, player: OMEN, slot: 'X', x: 0, y: 0 }]
  const kits = { [OMEN]: { C: [], Q: [], E: [], X: [[0, 0], [50000, 7], [60000, 0]] } }
  const rows = movedAt(holding(standing(0, 0, 200, 57000, 68000, 45), 58300, ULT), 61600, 5000, 2000, 300)
  const [g] = omenShapes(bundleOf([], { byPlayer: { [OMEN]: rows }, casts, kits })) as ShadowsShape[]
  assert.equal(g.kind, 'shadows')
  assert.equal(g.effect, -1)
  assert.equal(g.depart, 60000)
  assert.equal(g.swap, 60000 + OMEN_TIMES.shadowsSwap)
  assert.equal(g.departEnd, g.swap)
  assert.equal(g.swapEnd, g.swap + OMEN_TIMES.shadowsShade)
  assert.equal(g.equip, 58300 - OMEN_TIMES.equipLead)
  assert.equal(g.from, g.equip)
  assert.deepEqual(g.feet, [0, 0, 1.02])
  assert.deepEqual(g.to, [20, 50, 2.02])
  assert.deepEqual(g.mark, { at: [20, 50, 3], rot: [0, 45, 0], open: 60000, close: 60000 + OMEN_TIMES.shadowsMark })
  // No jump (he never went): no shape.
  const stayed = holding(standing(0, 0, 200, 57000, 68000), 58300, ULT)
  assert.deepEqual(omenShapes(bundleOf([], { byPlayer: { [OMEN]: stayed }, casts, kits })), [])
})

test('a bundle from before 0.9.0 (no heights) or without Omen gives no shapes', () => {
  const old = darkCover().map(e => ({ ...e, z: undefined }) as unknown as ReplayEffect)
  const flat = { [OMEN]: standing(0, 0, 200, 29000, 33000).map(r => r.slice(0, 6) as unknown as Row) }
  const casts = [{ t: 30000, round: 1, player: OMEN, slot: 'C', x: 0, y: 0 }]
  assert.deepEqual(omenShapes(bundleOf([...old, ...paranoia().map(e => ({ ...e, z: undefined }) as unknown as ReplayEffect)], { byPlayer: flat, casts })), [])
  assert.deepEqual(omenShapes(bundleOf([])), [])
})
