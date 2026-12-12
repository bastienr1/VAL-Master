import { strict as assert } from 'node:assert'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { calloutZonesUrl, findZone, gridLines, insideLoops, parseCalloutZones, roomTop, spansAt, zoneAt, zoneGrid, zoneLabelPoint, type CalloutZone } from './calloutZones.ts'
import { GROUND_MAPS } from './mapGround.ts'
import { surfaceField, floorAlong, floorField, zoneMesh } from './stage3d/zoneMesh.ts'

type Point = [number, number]
const square = (x: number, y: number, s: number): Point[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]
const length = (lines: [Point, Point][]) => lines.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0)

test('a malformed zone is left out, the rest kept', () => {
  const good = { name: ' A Site ', m2: 10, loops: [square(0, 0, 1)] }
  assert.deepEqual(parseCalloutZones([good, null, { name: 'B' }, { ...good, loops: [[[0, 0], [1, 'x'], [1, 1]]] }]).map(z => z.name), ['A Site'])
  assert.deepEqual(parseCalloutZones('<!doctype html>'), [])
})

test('a hole is not part of its zone', () => {
  const ring = [square(0, 0, 10), square(4, 4, 2)]
  assert.equal(insideLoops(ring, 1, 1), true)
  assert.equal(insideLoops(ring, 5, 5), false)
  assert.equal(insideLoops(ring, 11, 5), false)
  assert.deepEqual(spansAt(ring, 1, 5), [[0, 4], [6, 10]])
})

test('of two callouts one above the other, the one at that height is picked, on the flat map the small one', () => {
  const zones: CalloutZone[] = [
    { name: 'A Site', m2: 100, loops: [square(0, 0, 10)], rooms: [[square(0, 0, 3), 4, 7.6], [square(3, 0, 10), 4, 25]] },
    { name: 'A Rafters', m2: 9, loops: [square(0, 0, 3)], rooms: [[square(0, 0, 3), 7.7, 25]] },
  ]
  assert.equal(zoneAt(zones, 1, 1)?.name, 'A Rafters')
  assert.equal(zoneAt(zones, 1, 1, 8.1)?.name, 'A Rafters')
  assert.equal(zoneAt(zones, 1, 1, 5)?.name, 'A Site')
  assert.equal(zoneAt(zones, 1, 1, -20)?.name, 'A Rafters')
  assert.equal(roomTop(zones[0].rooms, 1, 1), 7.6)
  assert.equal(roomTop(zones[0].rooms, 50, 1), Infinity)
  assert.equal(zoneAt(zones, 5, 5)?.name, 'A Site')
  assert.equal(zoneAt(zones, 50, 5), null)
  assert.equal(findZone(zones, 'a site')?.name, 'A Site')
})

test('grid lines stop at the outline and are counted from one origin', () => {
  const lines = gridLines([square(0, 0, 10)], [2.5, -2.5], [1, 0])
  assert.deepEqual([...new Set(lines.filter(([a, b]) => a[0] === b[0]).map(([a]) => a[0]))], [1, 3.5, 6, 8.5])
  for (const [a, b] of lines) for (const p of [a, b]) assert.ok(p.every(n => n >= 0 && n <= 10))
  assert.ok(length(gridLines([square(0, 0, 10), square(4, 4, 2)], [1.5, 1.5], [0, 0])) < length(gridLines([square(0, 0, 10)], [1.5, 1.5], [0, 0])))
})

test('every map has its callout areas: outlines in the picture, a grid, a place for the name', () => {
  const folder = new URL('../../public/callouts/', import.meta.url)
  assert.deepEqual(readdirSync(folder).sort(), Object.values(GROUND_MAPS).map(id => `${id}.json`).sort())
  for (const [map, id] of Object.entries(GROUND_MAPS)) {
    const zones = parseCalloutZones(JSON.parse(readFileSync(new URL(calloutZonesUrl(id).split('/').pop()!, folder), 'utf8')))
    assert.ok(zones.length >= 17, map)
    assert.equal(new Set(zones.map(z => z.name)).size, zones.length, map)
    for (const name of ['A Site', 'B Site', 'Attacker Side Spawn', 'Defender Side Spawn']) assert.ok(findZone(zones, name), `${map} ${name}`)
    for (const zone of zones) {
      for (const loop of zone.loops) for (const [u, v] of loop) assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, `${map} ${zone.name}`)
      assert.ok(zone.rooms.length > 0 && zone.rooms.every(([, low, top]) => top > low), `${map} ${zone.name} volumes`)
      const [u, v] = zoneLabelPoint(zone)
      assert.ok(insideLoops(zone.loops, u, v), `${map} ${zone.name} label`)
      const grid = zoneGrid(zone, { xMultiplier: 7e-5, yMultiplier: -7e-5, xScalarToAdd: 0.81, yScalarToAdd: 0.57 })
      if (zone.m2 > 30) assert.ok(grid.length > 2, `${map} ${zone.name} grid`)
    }
  }
})

test('the floor between walked spots is the nearest one', () => {
  const height = floorField(0, 0, 4, 4, (x, y) => (x < 1 && y < 1 ? 2 : null))
  assert.equal(height(3.9, 3.9), 2)
  assert.equal(floorField(0, 0, 1, 1, () => null)(0.5, 0.5), 0)
})

test('the surface is the highest flat face under the cut, walls left out', () => {
  // A 4 m floor at 1 m, a roof over it at 5 m, and a wall standing in the middle.
  const position = [0, 0, 1, 4, 0, 1, 4, 4, 1, 0, 4, 1, 0, 0, 5, 4, 0, 5, 4, 4, 5, 0, 4, 5, 2, 0, 1, 2, 4, 1, 2.01, 4, 3]
  const index = [0, 1, 2, 0, 3, 2, 4, 5, 6, 4, 6, 7, 8, 9, 10]
  const under = surfaceField(position, index, () => 3)
  for (const [x, y] of [[1, 1], [2, 2], [3, 1], [1, 3]]) assert.ok(Math.abs(under(x, y)! - 1) < 1e-5)
  assert.equal(surfaceField(position, index, () => 9)(1, 1), 5)
  assert.equal(under(9, 9), null)
  const boxed = surfaceField(position, index, () => 3, [1, 1, 3, 3])
  assert.ok(Math.abs(boxed(2, 2)! - 1) < 1e-5)
  assert.equal(boxed(0.5, 0.5), null)
})

test('a ledge someone jumped on is not floor, a platform and a ramp are', () => {
  const ledge = floorField(0, 0, 12, 12, (x, y) => (Math.abs(x - 6) < 0.8 && Math.abs(y - 6) < 0.8 ? 3 : 0))
  assert.equal(ledge(6, 6), 0)
  assert.equal(floorField(0, 0, 12, 12, x => (x > 6 ? 2 : 0))(9, 6), 2)
  const ramp = floorField(0, 0, 12, 12, x => x * 0.5)
  for (const x of [0, 6, 11.9]) assert.ok(Math.abs(ramp(x, 6) - x * 0.5) < 0.01)
})

test('the 3D grid follows a ramp and stays inside its zone', () => {
  const mesh = zoneMesh([square(0, 0, 10)], 2.5, x => x / 5)
  const { position, side, index } = mesh.lines
  assert.equal(position.length, side.length)
  assert.ok(Math.max(...index) < position.length / 3)
  for (let i = 0; i < position.length; i += 3) {
    assert.ok(Math.abs(position[i + 2] - 0.08 - position[i] / 5) < 0.06, `${position[i]} ${position[i + 2]}`)
    // With the widest line drawn the corners are still in it, but for the grid lines' ends on the outline.
    assert.ok(position[i] + side[i] * 0.06 > -0.04 && position[i] + side[i] * 0.06 < 10.04)
  }
  let area = 0
  const f = mesh.fill
  for (let i = 0; i < f.index.length; i += 3) {
    const [a, b, c] = [f.index[i] * 3, f.index[i + 1] * 3, f.index[i + 2] * 3]
    area += Math.abs((f.position[b] - f.position[a]) * (f.position[c + 1] - f.position[a + 1]) - (f.position[c] - f.position[a]) * (f.position[b + 1] - f.position[a + 1])) / 2
  }
  assert.ok(Math.abs(area - 100) < 0.5, String(area))
})

test('the pointer lands on the raised floor it points at, not the one behind it', () => {
  // A platform 2 m up from x = 5 on, seen at 45 degrees from the low side.
  const ground = (x: number) => (x >= 5 ? 2 : 0)
  const hit = floorAlong([-4, 0], [8, 0], 10, -2, ground)
  assert.ok(hit && Math.abs(hit.at[0] - 5) < 0.2, String(hit))
  assert.equal(floorAlong([0, 0], [1, 0], 10, -2, () => null), null)
})
