/**
 * Unit tests for KAY/O's abilities in 3D out of a 0.9.x bundle (`npm test`): a FRAG/ment's charges and pulses, one cut by the round's
 * end, a FLASH/drive in the air, one a wall cut short, underhand, whom it blinds, a ZERO/point and whom its wave reaches (teammates,
 * the dead and the far left out), one shot, one the round cut, a NULL/cmd's pulses, one hold from two of them, down and raised, down
 * for good, one icon a player, the side, and bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import { kayoShapes, type FlashdriveShape, type FragmentShape, type NullcmdShape, type ZeropointShape } from './kayoShapes.ts'

const KAYO = 'aaaaaaaa-0000-0000-0000-000000000001'
const ME = 'bbbbbbbb-0000-0000-0000-000000000002'
const FOE = 'cccccccc-0000-0000-0000-000000000003'
const MATE = 'dddddddd-0000-0000-0000-000000000004'

const player = (subject: string, team: 'ALLY' | 'ENEMY'): ReplayPlayer =>
  ({ subject, agentId: null, team, teamName: null, isMe: subject === ME }) as unknown as ReplayPlayer
type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player standing at (x, y, z) cm from `from` to `to`, a sample every 100 ms. */
const standing = (x: number, y: number, z: number, from: number, to: number): Row[] => {
  const rows: Row[] = []
  for (let t = from; t <= to; t += 100) rows.push([t, x, y, 0, 1, null, z, 0])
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
/** KAY/O and MATE on the other team than the bundle's player (ME) and FOE. */
const bundleOf = (effects: ReplayEffect[], extra: Extra = {}) =>
  ({
    players: [player(KAYO, extra.team ?? 'ENEMY'), player(MATE, extra.team ?? 'ENEMY'), player(ME, 'ALLY'), player(FOE, 'ALLY')],
    effects, casts: [], kills: extra.kills ?? [], rounds: extra.rounds ?? [{ n: 1, buyStartMs: 0, startMs: 0, endMs: 100000 }], weapons: [],
    tracks: { hz: 10, fields: [], byPlayer: extra.byPlayer ?? {} },
    blinds: extra.blinds ?? {}, vitals: extra.vitals ?? {}, kits: {},
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, z: number, more: Record<string, unknown> = {}): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'Grenadier', cls, x, y, z, owner: KAYO, ...more }) as unknown as ReplayEffect
const near = (value: number, wanted: number, most: number, what = '') =>
  assert.ok(Math.abs(value - wanted) <= most, `${what} ${value}, wanted ${wanted} within ${most}`)

const frag = (end: number) => effect('Projectile_Grenadier_Q_SemtexBasic_C', 10000, end, 0, 0, 160, {
  flight: [[10000, 0, 0, 160, 1500, 0, 0], [10400, 600, 0, 100, 1500, 0, -300]], pop: [10500, 750, 0, 60],
})
const knife = (end: number | null = 25600): ReplayEffect[] => [
  effect('Projectile_Grenadier_E_SuppressionBlade_C', 10000, 10600, 0, 0, 160, { flight: [[10000, 0, 0, 160, 3000, 0, 0], [10500, 1500, 0, 100, 3000, 0, -300]] }),
  effect('Gameobject_Grenadier_E_SuppressionPulse_C', 10600, end, 1800, 0, 100, { rot: [0, 180, 0] }),
]
/** The ultimate from 10000, its five pulses from (0, 0). */
const ultimate = (more: ReplayEffect[] = []): ReplayEffect[] => [
  effect('Gameobject_Grenadier_X_UltPulseManager_C', 10000, 22745, 0, 0, 100),
  ...[0, 1, 2, 3, 4].map(i => effect('Gameobject_Grenadier_X_UltPulse_C', 10750 + i * 3000, 11750 + i * 3000, 0, 0, 100)), ...more,
]

test('FRAG/ment: four charges a second apart from where it landed, a pulse half-way through each', () => {
  const [g] = kayoShapes(bundleOf([frag(14003)])) as FragmentShape[]
  assert.equal(g.kind, 'fragment')
  assert.equal(g.side, 'enemy')
  assert.equal(g.landed, 10500)
  // The stage's axes: x = Unreal y, y = Unreal x, metres.
  assert.deepEqual(g.at, [0, 7.5, 0.6])
  assert.deepEqual(g.charges, [10500, 11500, 12502, 13503])
  assert.deepEqual(g.pulses, [10992, 12001, 13003, 14003])
  assert.ok(g.until > 15000)
  assert.equal(kayoShapes(bundleOf([frag(14003)], { team: 'ALLY' }))[0].side, 'ally')
})

test('FRAG/ment: what the round cut short stops there', () => {
  const [g] = kayoShapes(bundleOf([frag(12100)])) as FragmentShape[]
  assert.deepEqual(g.charges, [10500, 11500])
  assert.deepEqual(g.pulses, [10992, 12001])
})

test('FLASH/drive: in the air its fuse is whole, and it marks whom it blinded until they die', () => {
  const flash = effect('Projectile_C_Grenadier_Flash_C', 10000, 13855, 0, 0, 160, {
    flight: [[10000, 0, 0, 160, 1000, 0, 500], [10800, 800, 0, 320, 1000, 0, -100]], pop: [11605, 1605, 0, 0],
  })
  const [g] = kayoShapes(bundleOf([flash], {
    byPlayer: { [FOE]: standing(2000, 0, 100, 9000, 15000), [ME]: standing(2000, 300, 100, 9000, 15000) },
    blinds: { [FOE]: [[5000, 6000], [11605, 13800]], [ME]: [[11605, 13000]], [MATE]: [[11605, 16000]] },
    kills: [{ t: 12500, victim: FOE }],
  })) as FlashdriveShape[]
  assert.equal(g.flash, 11605)
  assert.equal(g.fuse, null)
  // MATE's 4.4 s is another agent's blind.
  assert.deepEqual(g.blinded.map(b => [b.who, b.from, b.to]), [[ME, 11605, 13000], [FOE, 11605, 12508]])
  assert.ok(g.blinded[0].path.length > 10)
})

test('FLASH/drive: a wall cuts its fuse; the way out of the wall comes from the bounce', () => {
  // Flying along x at 10 m/s, back at 4 m/s from the wall at x = 500 at +500 ms; it goes off 0.8 s later.
  const flash = effect('Projectile_C_Grenadier_Flash_C', 10000, 13555, 0, 0, 160, {
    flight: [[10000, 0, 0, 160, 1000, 0, 0], [10460, 460, 0, 160, 1000, 0, 0], [10560, 476, 0, 160, -400, 0, 0], [11000, 300, 0, 160, -400, 0, 0]], pop: [11304, 180, 0, 100],
  })
  const [g] = kayoShapes(bundleOf([flash])) as FlashdriveShape[]
  assert.ok(g.fuse)
  near(g.fuse.t, 10500, 5, 'the hit')
  near(g.fuse.at[1], 5, 0.05, 'the wall')
  near(g.fuse.out[1], -1, 0.05, 'out of the wall')
})

test('FLASH/drive: underhand its whole fuse is 1 s', () => {
  const [g] = kayoShapes(bundleOf([effect('Projectile_C_Grenadier_Flash_Underhand_C', 10000, 13250, 0, 0, 160, {
    flight: [[10000, 0, 0, 160, 500, 0, 0], [10900, 450, 0, 60, 500, 0, -300]], pop: [11000, 500, 0, 40],
  })])) as FlashdriveShape[]
  assert.equal(g.flash, 11000)
  assert.equal(g.fuse, null)
})

test('ZERO/point: the wave reaches the enemies within 15 m as it passes, for 8 s', () => {
  const [g] = kayoShapes(bundleOf(knife(), {
    byPlayer: {
      [FOE]: standing(1800, 750, 100, 9000, 30000), [ME]: standing(1800, 1700, 100, 9000, 30000), [MATE]: standing(1800, 100, 100, 9000, 30000),
    },
  })) as ZeropointShape[]
  assert.equal(g.stuck, 10600)
  assert.equal(g.pulse, 11600)
  assert.equal(g.shot, null)
  assert.deepEqual(g.rot, [0, 180, 0])
  // FOE at 7.5 m; ME at 17 m and KAY/O's own MATE are not reached.
  assert.deepEqual(g.suppressed.map(h => h.who), [FOE])
  near(g.suppressed[0].from - 11600, 172, 12, 'when it passes')
  near(g.suppressed[0].to - g.suppressed[0].from, 8001, 0)
})

test('ZERO/point: a suppression ends with a death, and the dead are not reached', () => {
  const run = (t: number) => kayoShapes(bundleOf(knife(), {
    byPlayer: { [FOE]: [...standing(1800, 750, 100, 9000, t), [t + 1, 1800, 750, 0, 0, null, 100, 0]] }, kills: [{ t, victim: FOE }],
  }))[0] as ZeropointShape
  assert.equal(run(13000).suppressed[0].to, 13008)
  assert.deepEqual(run(11000).suppressed, [])
})

test('ZERO/point: gone before its pulse it was shot, unless the round ended', () => {
  const [shot] = kayoShapes(bundleOf(knife(11200))) as ZeropointShape[]
  assert.equal(shot.pulse, null)
  assert.equal(shot.shot, 11200)
  const rounds = [{ n: 1, buyStartMs: 0, endMs: 9000 }, { n: 2, buyStartMs: 11200, endMs: 100000 }]
  const [cut] = kayoShapes(bundleOf(knife(11200), { rounds })) as ZeropointShape[]
  assert.equal(cut.shot, null)
  assert.equal(cut.pulse, null)
})

test('NULL/cmd: five pulses; whoever each reaches stays suppressed from the first to 4 s after the last', () => {
  const [g] = kayoShapes(bundleOf(ultimate(), { byPlayer: { [FOE]: standing(0, 2100, 900, 9000, 40000), [KAYO]: standing(0, 0, 100, 9000, 40000) } })) as NullcmdShape[]
  assert.equal(g.kind, 'nullcmd')
  assert.deepEqual(g.effects, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(g.pulses.map(p => p.t), [10750, 13750, 16750, 19750, 22750])
  assert.equal(g.down, null)
  // The pulse is measured across only: FOE stands 8 m higher.
  assert.equal(g.suppressed.length, 1)
  assert.equal(g.suppressed[0].hits.length, 5)
  near(g.suppressed[0].from, 11090, 20)
  near(g.suppressed[0].to, 22750 + 340 + 4002, 20)
})

test('NULL/cmd: killed he goes down; full health again as that ends is a raise after a 1.5 s hold', () => {
  const usable = effect('Gameobject_Grenadier_X_RechargeUsable_C', 15000, 19500, 200, 0, 100)
  const [up] = kayoShapes(bundleOf(ultimate([usable]), { vitals: { [KAYO]: [[15000, 0, 0], [19500, 100, 0]] } })) as NullcmdShape[]
  assert.equal(up.down?.t, 15000)
  assert.deepEqual(up.down?.at, [0, 2, 1])
  assert.equal(up.down?.raised, 19500)
  near(up.down?.hold[0][0] ?? 0, 18005, 1)
  assert.equal(up.ended, 15000)
  assert.ok(up.effects.includes(6))
  const [lost] = kayoShapes(bundleOf(ultimate([usable]), { vitals: { [KAYO]: [[15000, 0, 0]] } })) as NullcmdShape[]
  assert.equal(lost.down?.raised, null)
  assert.deepEqual(lost.down?.hold, [])
})

test('One icon a player: of two suppressions at once, the one that ends last', () => {
  const shapes = kayoShapes(bundleOf([...ultimate(), ...knife()], { byPlayer: { [FOE]: standing(1800, 0, 100, 9000, 40000) } }))
  const zero = shapes.find(s => s.kind === 'zeropoint') as ZeropointShape, cmd = shapes.find(s => s.kind === 'nullcmd') as NullcmdShape
  assert.equal(cmd.suppressed[0].hideAt, null)
  assert.equal(zero.suppressed[0].hideAt, zero.suppressed[0].from)
})

test('Nothing without heights, or for a blade that never became a knife', () => {
  const old = frag(14003) as unknown as Record<string, unknown>
  delete old.z
  assert.deepEqual(kayoShapes(bundleOf([old as unknown as ReplayEffect])), [])
  assert.deepEqual(kayoShapes(bundleOf(knife().slice(0, 1))), [])
  assert.deepEqual(kayoShapes(bundleOf([])), [])
})
