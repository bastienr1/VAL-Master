/**
 * Unit tests for laying the Strategizer's canvas on the 3D floor (`npm test`).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { imageToView, VIEW_SIZE, type Point } from '../playScene.ts'
import type { MapTransform } from '../replayScene.ts'
import {
  applyHomography,
  cssMatrix3d,
  floorUnder,
  followOf,
  homography,
  imageToStage,
  invert3,
  LIFT_IDENTITY,
  LIFT_TRANSFORM,
  liftMatrix,
  liftVars,
  metresPerViewUnit,
  multiply3,
  overlayFor,
  stageToView,
  viewToStage,
  type Homography,
  type CanvasGeometry,
} from './floorOverlay.ts'

// Ascent's minimap placement.
const ASCENT: MapTransform = { xMultiplier: 7e-5, yMultiplier: -7e-5, xScalarToAdd: 0.813895, yScalarToAdd: 0.573242 }
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`)
const nearPoint = (a: Point | null, b: Point, eps = 1e-6) => {
  assert.ok(a)
  near(a[0], b[0], eps)
  near(a[1], b[1], eps)
}

test('image units go to the 3D page\'s metres and back through the transform', () => {
  const [x, y] = imageToStage(ASCENT, 0.5, 0.5)
  // u = x * 100 * xMul + xAdd
  near(x * 100 * ASCENT.xMultiplier + ASCENT.xScalarToAdd, 0.5)
  near(y * 100 * ASCENT.yMultiplier + ASCENT.yScalarToAdd, 0.5)
})

test('a view point reaches the floor on every quarter turn, past the picture\'s edge too', () => {
  const view = { u: 0.1, v: 0.2, size: 0.6 }
  for (const turns of [0, 1, 2, 3] as const) {
    const g: CanvasGeometry = { view, turns }
    for (const [u, v] of [
      [0.3, 0.4],
      [0.65, 0.75],
      [-0.1, 1.2],
    ]) {
      const [vx, vy] = imageToView(view, u, v, turns)
      nearPoint(viewToStage(ASCENT, g, vx, vy), imageToStage(ASCENT, u, v), 1e-6)
    }
  }
})

test('stageToView undoes viewToStage on every quarter turn, off the picture too (the stage steering the canvas)', () => {
  const view = { u: 0.1, v: 0.2, size: 0.6 }
  for (const turns of [0, 1, 2, 3] as const) {
    const g: CanvasGeometry = { view, turns }
    for (const p of [
      [120, 830],
      [500, 500],
      [-140, 1210],
    ] as Point[]) {
      const [x, y] = viewToStage(ASCENT, g, p[0], p[1])
      nearPoint(stageToView(ASCENT, g, x, y), p, 1e-6)
    }
    // The Trademark on Ascent's B site, through the view and back.
    nearPoint(viewToStage(ASCENT, g, ...stageToView(ASCENT, g, -46.55, -23.06)), [-46.55, -23.06], 1e-9)
  }
})

test('follow: the centre of the shown box, its height in metres and the turn in degrees', () => {
  const g: CanvasGeometry = { view: { u: 0, v: 0, size: 1 }, turns: 1 }
  const f = followOf(ASCENT, g, { x: 0, y: 0, w: VIEW_SIZE, h: VIEW_SIZE })
  nearPoint([f.x, f.y], imageToStage(ASCENT, 0.5, 0.5))
  // The whole minimap is 1 / (100 * 7e-5) = 142.86 m across.
  near(f.height, 1 / (100 * 7e-5), 1e-9)
  near(metresPerViewUnit(ASCENT, g) * VIEW_SIZE, f.height, 1e-9)
  assert.equal(f.turn, 90)
})

test('homography: four points onto four others, and back through its inverse', () => {
  const from: Point[] = [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ]
  const to: Point[] = [
    [50, 80],
    [370, 60],
    [420, 290],
    [10, 310],
  ]
  const m = homography(from, to)
  assert.ok(m)
  from.forEach((p, i) => nearPoint(applyHomography(m, p[0], p[1]), to[i], 1e-6))
  const inv = invert3(m)
  assert.ok(inv)
  to.forEach((p, i) => nearPoint(applyHomography(inv, p[0], p[1]), from[i], 1e-6))
  const id = multiply3(m, inv).map(v => v / multiply3(m, inv)[8])
  ;[1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => near(id[i], v, 1e-9))
})

test('homography: none from a degenerate square', () => {
  assert.equal(
    homography(
      [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
    ),
    null,
  )
})

test('matrix3d lists the plane\'s homography column by column', () => {
  const m = homography(
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [
      [10, 20],
      [12, 20],
      [12, 23],
      [10, 23],
    ],
  )
  assert.ok(m)
  // Scale 2, 3 and move 10, 20: no perspective.
  assert.equal(cssMatrix3d(m), 'matrix3d(2,0,0,0,0,3,0,0,0,0,1,0,10,20,0,1)')
})

test('the Map view straight from above is the identity: the canvas stays as it is', () => {
  const g: CanvasGeometry = { view: { u: 0.05, v: 0.1, size: 0.8 }, turns: 0 }
  const box = { x: 100, y: 150, w: 600, h: 450 }
  const width = 800
  const height = 600
  // A camera that shows exactly the box: stage px = svg px.
  const project = (x: number, y: number): Point => {
    const u = x * 100 * ASCENT.xMultiplier + ASCENT.xScalarToAdd
    const v = y * 100 * ASCENT.yMultiplier + ASCENT.yScalarToAdd
    const [vx, vy] = imageToView(g.view, u, v, g.turns)
    return [((vx - box.x) / box.w) * width, ((vy - box.y) / box.h) * height]
  }
  const o = overlayFor(ASCENT, g, box, width, height, project)
  assert.ok(o)
  assert.equal(o.css, 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)')
  // The flat layer's symbols stay where they are.
  liftMatrix(o.matrix, box, width, height)?.forEach((v, i) => near(v, LIFT_IDENTITY[i], 1e-9))
})

/** Works out `LIFT_TRANSFORM` as CSS would, for one anchor: the translate and the scale. */
function evalLift(m: Homography, x: number, y: number): [number, number, number] {
  const vars = new Map([...liftVars(m), ['--ax', String(x)], ['--ay', String(y)]])
  const num = (expr: string) => {
    const filled = expr.replace(/var\((--\w+)\)/g, (_, name: string) => `(${vars.get(name)})`)
    assert.match(filled, /^[\d\s.()+\-*/e]+$/, filled)
    return Number(new Function(`return ${filled}`)())
  }
  const head = 'translate(calc('
  assert.ok(LIFT_TRANSFORM.startsWith(head))
  const [tx, rest] = LIFT_TRANSFORM.slice(head.length).split(' * 1px), calc(')
  const [ty, tail] = rest.split(' * 1px)) scale(clamp(0, ')
  assert.ok(tail.endsWith(', 1))'))
  const scale = Math.min(1, Math.max(0, num(tail.slice(0, -', 1))'.length))))
  return [num(tx), num(ty), scale]
}

test('a tilted floor: the overlay carries svg px onto the stage, and the flat layer puts each symbol on its spot', () => {
  const g: CanvasGeometry = { view: { u: 0, v: 0, size: 1 }, turns: 2 }
  const box = { x: 120, y: 80, w: 600, h: 466.67 }
  const width = 900
  const height = 700
  // A made-up perspective camera over the floor.
  const camera: Homography = [3, 0.4, 450, -0.2, 1.4, 300, 0.0004, 0.002, 1]
  const project = (x: number, y: number) => applyHomography(camera, x, y)
  const o = overlayFor(ASCENT, g, box, width, height, project)
  assert.ok(o)
  const lift = liftMatrix(o.matrix, box, width, height)
  assert.ok(lift)
  // w is 1 at the view's centre.
  near(lift[6] * (box.x + box.w / 2) + lift[7] * (box.y + box.h / 2) + lift[8], 1, 1e-9)
  for (const [fx, fy] of [
    [0.1, 0.2],
    [0.5, 0.5],
    [0.9, 0.6],
  ]) {
    const [vx, vy] = [box.x + fx * box.w, box.y + fy * box.h]
    const want = project(...viewToStage(ASCENT, g, vx, vy))!
    nearPoint(applyHomography(o.matrix, fx * width, fy * height), want, 1e-6)
    // The flat svg shows the same box untilted: its view units back to px land on the stage's spot.
    const at = applyHomography(lift, vx, vy)
    assert.ok(at)
    nearPoint([((at[0] - box.x) / box.w) * width, ((at[1] - box.y) / box.h) * height], want, 1e-6)
    // And the CSS the symbols wear says the same.
    const [tx, ty, scale] = evalLift(lift, vx, vy)
    nearPoint([tx, ty], at, 1e-6)
    assert.equal(scale, 1)
  }
})

test('the flat layer: its custom properties, and nothing shown from behind the camera', () => {
  assert.deepEqual(liftVars(LIFT_IDENTITY), [
    ['--m0', '1'], ['--m1', '0'], ['--m2', '0'],
    ['--m3', '0'], ['--m4', '1'], ['--m5', '0'],
    ['--m6', '0'], ['--m7', '0'], ['--m8', '1'],
  ])
  assert.deepEqual(evalLift(LIFT_IDENTITY, 250, 640), [250, 640, 1])
  // A lens that sees y past 1000 behind it: w = 1 - y / 1000.
  const lens: Homography = [1, 0, 0, 0, 1, 0, 0, -0.001, 1]
  assert.equal(evalLift(lens, 300, 400)[2], 1)
  assert.equal(evalLift(lens, 300, 1200)[2], 0)
  assert.equal(liftMatrix(LIFT_IDENTITY, { x: 0, y: 0, w: 0, h: 10 }, 100, 100), null)
})

test('floorUnder: back through the inverse on the floor, nothing over the horizon', () => {
  // A lens whose floor runs off to a horizon at y = 1000 (w = 1 - y / 1000), over a 600 x 600 svg.
  const lens: Homography = [1, 0, 0, 0, 1, 0, 0, -0.001, 1]
  const inverse = invert3(lens)
  assert.ok(inverse)
  const seen = applyHomography(lens, 300, 400)!
  nearPoint(floorUnder(lens, inverse, 600, 600, ...seen), [300, 400], 1e-9)
  // Past the horizon the inverse would answer with a point behind the camera.
  const behind = applyHomography(lens, 300, 1200)!
  assert.ok(applyHomography(inverse, ...behind))
  assert.equal(floorUnder(lens, inverse, 600, 600, ...behind), null)
})
