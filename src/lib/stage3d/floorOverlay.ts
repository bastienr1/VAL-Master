/**
 * The Strategizer's canvas laid on the 3D floor (docs/plays-editor-v2.md
 * §2.36). The canvas keeps drawing in its own 1000-unit view; the 3D stage
 * under it frames the same part of the map, and the canvas's svg gets one CSS
 * `matrix3d` that carries each of its points onto the floor where the stage
 * draws that spot (at the stage's floor height). Every gesture goes back
 * through the same matrix, so drawing and dragging work tilted as they do flat.
 *
 * Lines and areas lie on the floor that way. Symbols (agent tiles, names,
 * callouts, markers, badges, text) do not: a CSS 3D layer is drawn as a
 * picture and then stretched, so text on it goes soft as the view zooms or
 * leans. They are drawn on a second, flat svg over it instead, each at the
 * spot where the floor shows its point (`liftMatrix`), upright and sharp at
 * their screen size. Pure: no DOM, tested under `node --test`.
 */

import { VIEW_SIZE, type Point, type ViewRect } from '../playScene.ts'
import { turnPoint, type MapTransform, type QuarterTurns, type Viewport } from '../replayScene.ts'

/** A 3 x 3 matrix in rows: [a, b, c, d, e, f, g, h, i] maps (x, y) to ((ax + by + c) / w, (dx + ey + f) / w), w = gx + hy + i. */
export type Homography = [number, number, number, number, number, number, number, number, number]

/** The canvas's map geometry, as it reports it: the square of the minimap it shows and its quarter turns. */
export interface CanvasGeometry {
  view: Viewport
  turns: QuarterTurns
}

/** Image units (0..1 of the minimap picture) to the stage's metres (the 3D page's frame: x along u, y against v). */
export function imageToStage(t: MapTransform, u: number, v: number): Point {
  return [(u - t.xScalarToAdd) / (100 * t.xMultiplier), (v - t.yScalarToAdd) / (100 * t.yMultiplier)]
}

/**
 * A view point (the canvas's 1000-unit square, turned) to the stage's metres.
 * Not clamped to the picture, unlike `viewToImage`: a zoomed-out or panned view
 * reaches past the minimap's edge, and the floor goes on there.
 */
export function viewToStage(t: MapTransform, g: CanvasGeometry, x: number, y: number): Point {
  const [px, py] = turnPoint(x, y, VIEW_SIZE, ((4 - g.turns) % 4) as QuarterTurns)
  return imageToStage(t, (px / VIEW_SIZE) * g.view.size + g.view.u, (py / VIEW_SIZE) * g.view.size + g.view.v)
}

/** The stage's metres to a view point (the canvas's 1000-unit square, turned): the inverse of `viewToStage`, not clamped either. */
export function stageToView(t: MapTransform, g: CanvasGeometry, x: number, y: number): Point {
  const u = x * 100 * t.xMultiplier + t.xScalarToAdd
  const v = y * 100 * t.yMultiplier + t.yScalarToAdd
  return turnPoint(((u - g.view.u) / g.view.size) * VIEW_SIZE, ((v - g.view.v) / g.view.size) * VIEW_SIZE, VIEW_SIZE, g.turns)
}

/** How many metres one view unit is. */
export function metresPerViewUnit(t: MapTransform, g: CanvasGeometry): number {
  return g.view.size / VIEW_SIZE / (100 * Math.abs(t.xMultiplier))
}

/**
 * Where the stage should look to show what the canvas shows: the centre of its
 * view in metres, the height it shows in metres, and how far the map is turned
 * (degrees, the canvas turns it clockwise so the play's own spawn is at the bottom).
 */
export function followOf(t: MapTransform, g: CanvasGeometry, box: ViewRect) {
  const [x, y] = viewToStage(t, g, box.x + box.w / 2, box.y + box.h / 2)
  return { x, y, height: box.h * metresPerViewUnit(t, g), turn: g.turns * 90 }
}

/** The homography taking four points to four others (the unit-square method; null when degenerate). */
export function homography(from: readonly Point[], to: readonly Point[]): Homography | null {
  const a = squareTo(from)
  const b = squareTo(to)
  if (!a || !b) return null
  const inv = invert3(a)
  return inv ? multiply3(b, inv) : null
}

/** The homography taking the unit square (0,0) (1,0) (1,1) (0,1) to four points. */
function squareTo(q: readonly Point[]): Homography | null {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  const det = dx1 * dy2 - dx2 * dy1
  if (Math.abs(det) < 1e-12) return null
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
}

export function multiply3(m: Homography, n: Homography): Homography {
  const r = new Array(9).fill(0) as Homography
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += m[i * 3 + k] * n[k * 3 + j]
  return r
}

export function invert3(m: Homography): Homography | null {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-15) return null
  const s = 1 / det
  return [
    A * s, -(b * i - c * h) * s, (b * f - c * e) * s,
    B * s, (a * i - c * g) * s, -(a * f - c * d) * s,
    C * s, -(a * h - b * g) * s, (a * e - b * d) * s,
  ]
}

export function applyHomography(m: Homography, x: number, y: number): Point | null {
  const w = m[6] * x + m[7] * y + m[8]
  if (!(Math.abs(w) > 1e-12)) return null
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}

/**
 * The svg px under a stage px, through the overlay's `inverse`; null where the
 * stage shows no floor there (above the horizon, where the inverse answers
 * with a point behind the camera: its w has the other sign from the svg's
 * centre's, which is in view). `matrix` is the overlay, `width` x `height` the svg.
 */
export function floorUnder(matrix: Homography, inverse: Homography, width: number, height: number, x: number, y: number): Point | null {
  const p = applyHomography(inverse, x, y)
  if (!p) return null
  const w = (q: Point) => matrix[6] * q[0] + matrix[7] * q[1] + matrix[8]
  return w(p) * w([width / 2, height / 2]) > 0 ? p : null
}

/** The CSS `matrix3d` of a homography of the plane (CSS lists the 4 x 4 matrix column by column). */
export function cssMatrix3d(m: Homography): string {
  const [a, b, c, d, e, f, g, h, i] = m.map(v => v / m[8])
  const n = (v: number) => (Math.abs(v) < 1e-12 ? 0 : Number(v.toPrecision(10)))
  return `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].map(n).join(',')})`
}

/**
 * The flat layer's homography for a frame: a view point to the spot where the
 * floor shows it, in the view units of an untilted svg with the same viewBox
 * (`box` over `width` x `height` px, as the tilted svg). `matrix` is the
 * overlay's (svg px to stage px). Scaled so w is 1 at the view's centre, so a
 * point with w <= 0 is behind the camera.
 */
export function liftMatrix(matrix: Homography, box: ViewRect, width: number, height: number): Homography | null {
  if (!(width > 0 && height > 0 && box.w > 0 && box.h > 0)) return null
  const sx = width / box.w
  const sy = height / box.h
  const toPx: Homography = [sx, 0, -box.x * sx, 0, sy, -box.y * sy, 0, 0, 1]
  const toView: Homography = [1 / sx, 0, box.x, 0, 1 / sy, box.y, 0, 0, 1]
  const m = multiply3(toView, multiply3(matrix, toPx))
  const w = m[6] * (box.x + box.w / 2) + m[7] * (box.y + box.h / 2) + m[8]
  if (!(Math.abs(w) > 1e-12)) return null
  return m.map(v => v / w) as Homography
}

/** The CSS custom properties a lifted symbol's transform reads (`LIFT_TRANSFORM`): the frame's `liftMatrix`, entry by entry. */
export function liftVars(m: Homography): [string, string][] {
  return m.map((v, i) => [`--m${i}`, String(Number(v.toPrecision(12)) + 0)])
}

/** The identity: a symbol sits at its own view point until the stage's first frame. */
export const LIFT_IDENTITY: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1]

const row = (a: number, b: number, c: number) => `(var(--m${a}) * var(--ax) + var(--m${b}) * var(--ay) + var(--m${c}))`

/**
 * A lifted symbol's CSS transform: its anchor (`--ax`, `--ay`, view units)
 * through the frame's homography, which the layer holds as `--m0` … `--m8`.
 * Behind the camera (w <= 0) it shrinks to nothing rather than show mirrored.
 */
export const LIFT_TRANSFORM =
  `translate(calc(${row(0, 1, 2)} / ${row(6, 7, 8)} * 1px), calc(${row(3, 4, 5)} / ${row(6, 7, 8)} * 1px)) ` +
  `scale(clamp(0, ${row(6, 7, 8)} * 1000000, 1))`

/**
 * The overlay for one frame: the svg's box (`width` x `height` px, showing
 * `box` of the view) onto the stage, given where the stage draws four floor
 * points. `project` maps the stage's metres at the floor height to the
 * stage's canvas px; the svg and the stage's canvas share one box.
 */
export function overlayFor(
  t: MapTransform,
  g: CanvasGeometry,
  box: ViewRect,
  width: number,
  height: number,
  project: (x: number, y: number) => Point | null,
): { matrix: Homography; css: string } | null {
  if (!(width > 0 && height > 0 && box.w > 0 && box.h > 0)) return null
  // Four points inside the view, so none is behind a wide lens's camera.
  const corners: Point[] = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.75, 0.75],
    [0.25, 0.75],
  ]
  const svgPx: Point[] = corners.map(([fx, fy]) => [fx * width, fy * height])
  const stagePx: Point[] = []
  for (const [fx, fy] of corners) {
    const [x, y] = viewToStage(t, g, box.x + fx * box.w, box.y + fy * box.h)
    const at = project(x, y)
    if (!at) return null
    stagePx.push(at)
  }
  const matrix = homography(svgPx, stagePx)
  if (!matrix) return null
  return { matrix, css: cssMatrix3d(matrix) }
}
