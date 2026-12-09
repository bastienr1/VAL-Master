/**
 * Unit tests for Reyna's 3D Leer out of a 0.9.0 bundle (`npm test`): a small hand-made bundle with an eye
 * thrown and born where it stops, one whose source is missing, a source that is another Reyna's, and one
 * from a bundle without heights.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayBundle, ReplayEffect } from '../../replayBundle.ts'
import { LEER_DEATH_MS, LEER_LIFE_MS, reynaShapes } from './reynaShapes.ts'

const REYNA = 'aaaaaaaa-0000-0000-0000-000000000001'
const FOE_REYNA = 'bbbbbbbb-0000-0000-0000-000000000002'
const EYE = 'Projectile_Vampire_4_NearsightAoE_C'
const SOURCE = 'GameObject_Vampire_4_NearsightAOE_Source_C'

/** An eye thrown along +x at 2100 cm/s from (1000, 2000, 500), sampled every 100 ms. */
const eye = (start: number, end: number | null, owner = REYNA, heights = true): ReplayEffect =>
  ({
    start, end, kind: 'other', agent: 'Vampire', cls: EYE, x: 1000, y: 2000, owner,
    ...(heights ? { z: 500, flight: [0, 100, 200, 300, 400].map(ms => [start + ms, 1000 + 2.1 * ms, 2000, 500, 2100, 0, 0]) } : {}),
  }) as unknown as ReplayEffect
const source = (start: number, end: number | null, owner = REYNA): ReplayEffect =>
  ({ start, end, kind: 'other', agent: 'Vampire', cls: SOURCE, x: 2100, y: 2000, z: 520, owner }) as unknown as ReplayEffect
const bundleOf = (effects: ReplayEffect[]) => ({ effects }) as unknown as ReplayBundle

test('Leer born where it stops: hangs at its source on the stage axes, for the source\'s life', () => {
  const [leer, ...rest] = reynaShapes(bundleOf([eye(40000, 40524), source(40524, 42524)]))
  assert.equal(rest.length, 0)
  assert.equal(leer.kind, 'leer')
  assert.deepEqual(leer.effects, [0, 1])
  assert.equal(leer.launch, 40000)
  assert.equal(leer.open, 40524)
  assert.equal(leer.close, 42524)
  assert.equal(leer.from, 40000)
  assert.equal(leer.until, 42524 + LEER_DEATH_MS)
  assert.deepEqual(leer.at, [20, 21, 5.2])
})

test('Leer\'s flight: every 10 ms through its samples, flying along +Unreal x (the stage\'s y), ending still where it hangs', () => {
  const [leer] = reynaShapes(bundleOf([eye(40000, 40524), source(40524, 42524)]))
  const rows = leer.track
  assert.equal(rows[0][0], 40000)
  assert.deepEqual(rows[0].slice(1, 4), [20, 10, 5])
  assert.deepEqual(rows[0].slice(4), [0, 1, 0])
  for (let i = 1; i < rows.length - 1; i++) assert.equal(rows[i][0] - rows[i - 1][0], 10)
  // At each sample it is where the sample says.
  const at200 = rows.find(r => r[0] === 40200)!
  assert.ok(Math.abs(at200[2] - 14.2) < 1e-9)
  const last = rows[rows.length - 1]
  assert.equal(last[0], 40524)
  assert.deepEqual(last.slice(1, 4), [20, 21, 5.2])
})

test('Leer without its source hangs where its flight ended, for the game\'s 2 s', () => {
  const [leer] = reynaShapes(bundleOf([eye(40000, 40524)]))
  assert.deepEqual(leer.effects, [0])
  assert.equal(leer.open, 40524)
  assert.equal(leer.close, 40524 + LEER_LIFE_MS)
  assert.deepEqual(leer.at, [20, 18.4, 5])
})

test('a source that is another Reyna\'s, or born at another time, is not this eye\'s', () => {
  const shapes = reynaShapes(bundleOf([eye(40000, 40524), source(40524, 42524, FOE_REYNA), source(41000, 43000)]))
  assert.equal(shapes.length, 1)
  assert.deepEqual(shapes[0].effects, [0])
  assert.equal(shapes[0].close, 40524 + LEER_LIFE_MS)
})

test('no shape from a bundle without heights, or an eye the replay never closed', () => {
  assert.deepEqual(reynaShapes(bundleOf([eye(40000, 40524, REYNA, false), source(40524, 42524)])), [])
  assert.deepEqual(reynaShapes(bundleOf([eye(40000, null)])), [])
})
