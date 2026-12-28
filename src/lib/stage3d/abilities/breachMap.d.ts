/** Types of `breachMap.js`: what the map decides of Breach's Aftershock and Flashpoint. */
import type { AftershockShape, FlashpointShape } from './breachShapes.ts'
interface MapParts {
  ray: (from: readonly number[], dir: readonly number[], most: number) => { t: number; n: readonly number[] } | null
  ground: (x: number, y: number) => number | null
  blocked: (x: number, y: number, over: number) => boolean
}
export const WALL: { most: number; past: number }
export function farSide(stage: MapParts, entry: readonly number[], way: readonly number[]): { at: number[]; n: number[] } | null
export function throughWall(stage: MapParts, shape: AftershockShape | FlashpointShape): void
