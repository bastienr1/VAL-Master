/**
 * Unit tests for Hush's abilities in 3D out of a 0.9.x bundle (`npm test`): a Flow with her landing, a Displacement with its corner, who it
 * drags in and who runs into whom, a Flashbulb turned, thrown plain, held and cut short, a Suspension that lifts and one that misses, and
 * bundles that give none.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect, ReplayKill, ReplayPlayer } from '../../replayBundle.ts'
import { hushShapes, landing, type DisplacementShape, type FlashbulbShape, type FlowShape, type SuspensionShape } from './hushShapes.ts'

const HU = 'aaaaaaaa-0000-0000-0000-000000000001', FOE = 'bbbbbbbb-0000-0000-0000-000000000002', MATE = 'cccccccc-0000-0000-0000-000000000003'

type Row = [number, number, number, number, 0 | 1, number | null, number, number]
/** A player's track: where they are (cm) at each 100 ms from 0 to 60 s, dead from `died`. */
const way = (at: (t: number) => [number, number, number], died = Infinity): Row[] => Array.from({ length: 601 }, (_, i): Row => { const t = i * 100, [x, y, z] = at(t); return [t, x, y, 0, t < died ? 1 : 0, null, z, 0] })
const stand = (x: number, y: number, z = 200, died?: number) => way(() => [x, y, z], died)
interface Extra { me?: Row[]; foe?: Row[]; mate?: Row[]; kills?: Array<Partial<ReplayKill>>; blinds?: Record<string, Array<[number, number]>>; team?: string }
const bundleOf = (effects: ReplayEffect[], { me = stand(0, 0), foe = stand(9000, 9000), mate = stand(-9000, 9000), kills = [], blinds = {}, team = 'ALLY' }: Extra = {}) =>
  ({
    match: { durationMs: 200000 },
    players: [{ subject: HU, team }, { subject: FOE, team: team === 'ALLY' ? 'ENEMY' : 'ALLY' }, { subject: MATE, team }] as unknown as ReplayPlayer[],
    effects, casts: [], kills, weapons: [], rounds: [{ n: 1, buyStartMs: 0 }, { n: 2, buyStartMs: 50000 }], spike: { carriers: [], plants: [], defuses: [] },
    tracks: { hz: 10, fields: [], byPlayer: { [HU]: me, [FOE]: foe, [MATE]: mate } }, blinds, vitals: {}, kits: {},
  }) as unknown as ReplayBundle
const effect = (cls: string, start: number, end: number | null, x: number, y: number, z: number | undefined, more: Partial<ReplayEffect> = {}): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'Paprika', cls, x, y, z, owner: HU, rot: [0, 90, 0], ...more }) as unknown as ReplayEffect
const first = <T>(effects: ReplayEffect[], extra?: Extra) => hushShapes(bundleOf(effects, extra))[0] as unknown as T
const round = (v: number[] | null) => v?.map(n => Math.round(n * 10) / 10)

/** A ball thrown along x at 10 m/s from 3 m up, turned at 10.4 s towards y at 35 m/s, stopped at 10.8 s: 4 m on, 14 m to the side. */
const FALL = -756, arcAt = (ms: number) => { const s = ms / 1000; return [10000 + ms, 1000 * s, 0, 300 + FALL * s * s / 2, 1000, 0, FALL * s] as [number, number, number, number, number, number, number] }
const cornerZ = arcAt(400)[3], BENT = [arcAt(0), arcAt(100), arcAt(200), arcAt(300), [10500, 400, 350, cornerZ, 0, 3500, 0], [10600, 400, 700, cornerZ, 0, 3500, 0]] as unknown as ReplayEffect['flight']
const bent = (cls: string, end: number) => effect(cls, 10000, end, 0, 0, 300, { flight: BENT, pop: [10800, 400, 1400, cornerZ] })
const pull = bent('Projectile_Paprika_E_RedirectPull_C', 10800), area = effect('GameObject_Paprika_E_RedirectPullArea_C', 10800, 12105, 400, 1400, cornerZ)

test('a Flow: cast 0.7 s before she is thrown, up to where her fall ends', () => {
  // She climbs for half a second, falls for 0.4 s, then walks.
  const me = way(t => [t < 10000 ? 0 : (t - 10000), 0, t < 10000 || t > 10900 ? 200 : t <= 10500 ? 200 + (t - 10000) / 5 : 300 - (t - 10500) / 4])
  const s = first<FlowShape>([effect('GameObject_Paprika_4_PullBlast_C', 10000, 12500, 700, 0, 105, { rot: [350, 30, 0] })], { me })
  assert.deepEqual([s.kind, s.cast, s.open, s.at, s.yaw, s.pitch, s.side], ['flow', 9296, 10000, [0, 7, 1.05], 30, -10, 'ally'])
  assert.ok(Math.abs(s.landed - 10900) <= 100, `${s.landed}`)
  assert.equal(landing(stand(0, 0) as never, 10000), 11250)
  assert.equal(first<FlowShape>([effect('GameObject_Paprika_4_PullBlast_C', 10000, 12500, 700, 0, 105)], { me, kills: [{ victim: HU, t: 10300 }] }).landed, 10300)
})

test('a Displacement: its arc, the corner, a straight line to where it opens', () => {
  const s = first<DisplacementShape>([pull, area])
  assert.deepEqual([s.kind, s.effects, s.landed, s.opened, s.close, s.from], ['displacement', [0, 1], 10800, true, 12105, 9195])
  assert.ok(Math.abs((s.redirect as number) - 10400) <= 10, `${s.redirect}`)
  assert.deepEqual(round(s.corner), [0.3, 4, 2.4])
  assert.deepEqual(round(s.track.at(-1)!.slice(1, 4)), [14, 4, 2.4])
  assert.equal(s.pulls.length, 0)
  for (let i = 1; i < s.track.length; i++) assert.ok(s.track[i][0] > s.track[i - 1][0])
})

test('a ball turned after its last sample still gets its corner; one left alone has none', () => {
  const late = first<DisplacementShape>([effect('Projectile_Paprika_E_RedirectPull_C', 10000, 10500, 0, 0, 300, { flight: [arcAt(0), arcAt(100), arcAt(200), arcAt(300), arcAt(400)] as never, pop: [10500, 450, 175, arcAt(450)[3]] })])
  assert.ok(Math.abs((late.redirect as number) - 10450) <= 10, `${late.redirect}`)
  const plain = first<DisplacementShape>([effect('Projectile_Paprika_E_RedirectPull_C', 10000, 10500, 0, 0, 300, { flight: [arcAt(0), arcAt(100), arcAt(200), arcAt(300), arcAt(400)] as never, pop: [10500, 500, 0, arcAt(500)[3]] })])
  assert.deepEqual([plain.redirect, plain.corner, plain.opened], [null, null, false])
})

test('who is within its reach is dragged in, her own team too; two at once run into each other', () => {
  const alone = first<DisplacementShape>([pull, area], { foe: stand(400, 1000) })
  assert.deepEqual(alone.pulls.map(p => [p.who, p.from, p.to, p.daze]), [[FOE, 11604, 12104, null]])
  const both = first<DisplacementShape>([pull, area], { foe: stand(400, 1300), mate: stand(400, 1420) })
  assert.deepEqual(both.pulls.map(p => [p.who, p.blocked.length, p.daze !== null]), [[FOE, 1, true], [MATE, 1, true]])
  assert.equal(first<DisplacementShape>([pull, area], { foe: stand(400, 600) }).pulls.length, 0)
  assert.equal(first<DisplacementShape>([pull, area], { foe: stand(400, 1000, 200, 11000) }).pulls.length, 0)
})

test('a Flashbulb: half a second of wind-up, then who the bundle says it blinded; a glance is not drawn', () => {
  const flash = bent('Projectile_Paprika_Q_RedirectFlash_C', 12700)
  const s = first<FlashbulbShape>([flash], { blinds: { [FOE]: [[11300, 12800]], [MATE]: [[11301, 11340], [30000, 31000]] } })
  assert.deepEqual([s.kind, s.held, s.launch, s.landed, s.blow], ['flashbulb', false, 10000, 10800, 11300])
  assert.deepEqual(s.blinded.map(b => [b.who, b.from, b.to]), [[FOE, 11300, 12800]])
  assert.equal(first<FlashbulbShape>([bent('Projectile_Paprika_Q_RedirectFlash_C', 11000)]).blow, null)
})

test('a held Flashbulb leaves her hand 0.3 s before it stops', () => {
  const s = first<FlashbulbShape>([effect('Projectile_Paprika_Q_RedirectFlash_Underhand_C', 10000, 14000, 0, 0, 200, { pop: [12000, 1000, 0, 200] })])
  assert.deepEqual([s.held, s.launch, s.redirect, s.blow], [true, 11696, null, 12500])
  assert.deepEqual(round(s.track[0].slice(1, 4)), [0, 0.5, 2.4])
  assert.ok(s.hand.length > 15)
})

test('a Suspension: who rises hangs for four seconds or until their death; who stays down does not', () => {
  const ball = effect('Projectile_Paprika_X_FullBendPop_C', 10000, 11000, 0, 0, 200, { flight: [[10000, 0, 0, 200, 1000, 0, 0], [10500, 500, 0, 200, 1000, 0, 0]], pop: [11000, 1000, 0, 100] }), zone = effect('GameObject_Paprika_X_LevitateZone_C', 11000, 18000, 1000, 0, 100)
  const up = way(t => [1200, 0, t < 11000 ? 200 : Math.min(425, 200 + (t - 11000) * 0.5)])
  const s = first<SuspensionShape>([ball, zone], { foe: up, mate: stand(1100, 0) })
  assert.deepEqual([s.kind, s.effects, s.landed, s.at, s.close], ['suspension', [0, 1], 11000, [0, 10, 1], 15600])
  assert.deepEqual(s.lifted.map(l => [l.who, l.from, l.to, l.died]), [[FOE, 11000, 15000, null]])
  assert.deepEqual(first<SuspensionShape>([ball, zone], { foe: up, kills: [{ victim: FOE, t: 13000 }] }).lifted.map(l => [l.to, l.died]), [[13000, 13000]])
  assert.deepEqual([first<SuspensionShape>([ball, zone]).lifted.length, first<SuspensionShape>([ball]).opened], [0, false])
})

test("the other team's, and bundles that give none", () => {
  assert.equal(first<DisplacementShape>([pull, area], { team: 'ENEMY' }).side, 'enemy')
  assert.deepEqual(hushShapes(bundleOf([])), [])
  assert.deepEqual(hushShapes(bundleOf([effect('GameObject_Paprika_4_PullBlast_C', 10000, 12500, 0, 0, undefined)])), [])
})
