/**
 * The canvas's side of the 3D floor (docs/plays-editor-v2.md §2.36): what the
 * Strategizer's canvas is handed while it lies on the 3D stage. Its own file
 * because it names DOM types, and `floorOverlay.ts` stays pure for the tests.
 */

import type { Point, ViewRect } from '../playScene'
import type { CanvasGeometry } from './floorOverlay'

/**
 * What the canvas needs while it lies on the 3D floor: no backdrop and no map
 * art (the stage shows the map), every pointer through the floor (`toView`),
 * the stage told where it looks, its svg tilted onto the floor (`svg`), and
 * its symbols drawn flat over it at their floor spots (`lift`).
 */
export interface FloorLayer {
  /** The view point under a client point, through the floor; null off it. */
  toView(clientX: number, clientY: number): Point | null
  /** The canvas's view box and map geometry, whenever they change (each move of a pan too). */
  onView(box: ViewRect, geometry: CanvasGeometry): void
  /** The canvas's svg, for the stage to lay on its floor; null when it goes. */
  svg(element: SVGSVGElement | null): void
  /**
   * The canvas's flat svg of symbols (same viewBox, untilted), for the stage
   * to hold the frame's `liftMatrix` on as `--m0` … `--m8`; null when it goes.
   */
  lift(element: SVGSVGElement | null): void
  /**
   * How the stage moves the canvas: a function that pans its view so its centre is at a view point (at the
   * same zoom; `commit` at a gesture's end), handed over by the canvas; null when it goes. The stage turns
   * round a pivot off the view's centre, or glides onto a point, through it, so 2D and 3D stay in step.
   */
  steer(centreOn: ((x: number, y: number, commit: boolean) => void) | null): void
}
