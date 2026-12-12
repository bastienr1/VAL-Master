/**
 * Types of the callout grids' 3D layer (`zoneLayer.js`, docs/plays-editor-v2.md §2.40). Plain JavaScript
 * like the stage, because three ships no types of its own.
 */

import type { ZoneRoom } from '../calloutZones.ts'
import type { StageLayer, StageLayerKit } from './mapStage.js'

/** A callout's grid to show: its outline in the stage's metres. */
export interface StageZone {
  /** Names the outline: its geometry is kept by it. */
  key: string
  loops: [number, number][][]
  /** Its volumes, also in metres: what is over them is another callout's. */
  rooms: ZoneRoom[]
  /** `#rrggbb`. */
  color: string
  look: 'on' | 'hover'
}

/** `source` is asked each frame; the same array again means nothing changed. */
export function zoneLayer(source: () => readonly StageZone[]): (kit: StageLayerKit) => StageLayer
