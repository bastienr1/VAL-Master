import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EXTENT_MAPS, mapExtent } from './mapExtents.ts'
import { GROUND_MAPS } from './mapGround.ts'
import { calloutViewport } from './playDoc.ts'

const SUNSET = '92584fbe-486a-b1b2-9faa-39b0f486b498'

test('every map with a baked ground has its outline, and each is a box inside the image', () => {
  assert.equal(EXTENT_MAPS.length, 13)
  for (const uuid of Object.values(GROUND_MAPS)) assert.ok(mapExtent(uuid), uuid)
  for (const uuid of EXTENT_MAPS) {
    const [u0, v0, u1, v1] = mapExtent(uuid)!
    assert.ok(0 <= u0 && u0 < u1 && u1 <= 1, `${uuid} u`)
    assert.ok(0 <= v0 && v0 < v1 && v1 <= 1, `${uuid} v`)
    // A map fills most of its picture.
    assert.ok(u1 - u0 > 0.75 && v1 - v0 > 0.75, `${uuid} size`)
  }
})

test('an outline is found whatever the case of the uuid, and a map without one has none', () => {
  assert.deepEqual(mapExtent(SUNSET.toUpperCase()), mapExtent(SUNSET))
  assert.equal(mapExtent('not-a-map'), null)
  assert.equal(mapExtent(null), null)
  assert.equal(mapExtent(undefined), null)
})

test('Sunset is shown whole: A Elbow and the back of the defenders’ spawn were outside its callouts’ square', () => {
  // valorant-api's transform and the callouts that set the old square: its outermost on each side.
  const transform = { xMultiplier: 0.000078, yMultiplier: -0.000078, xScalarToAdd: 0.5, yScalarToAdd: 0.515625 }
  const at = (u: number, v: number) => ({ x: (v - transform.yScalarToAdd) / transform.yMultiplier, y: (u - transform.xScalarToAdd) / transform.xMultiplier })
  const callouts = [
    { name: 'B Site', superRegion: 'B', region: 'Site', ...at(0.044, 0.5) },
    { name: 'A Elbow', superRegion: 'A', region: 'Elbow', ...at(0.828, 0.5) },
    { name: 'Defender Side Spawn', superRegion: 'Defender Side', region: 'Spawn', ...at(0.4, 0.219) },
    { name: 'Attacker Side Spawn', superRegion: 'Attacker Side', region: 'Spawn', ...at(0.4, 0.986) },
  ]
  // Where players stand at the end of A Elbow, and at the back of the defenders' spawn.
  const elbow = 0.965
  const spawn = 0.018
  const before = calloutViewport(callouts, transform)
  assert.ok(before.u + before.size < elbow, 'the callouts alone leave the end of Elbow out')
  assert.ok(before.v > spawn, 'and the back of the spawn')
  const after = calloutViewport(callouts, transform, undefined, mapExtent(SUNSET))
  assert.ok(after.u <= 0.048 && after.u + after.size >= elbow)
  assert.ok(after.v <= spawn && after.v + after.size >= 0.982)
})
