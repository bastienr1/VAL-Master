/** Types of `deadlockMap.js`: what the map decides of Deadlock's abilities. */
import type { FaceRay } from './faceRay.js'
type V3 = [number, number, number]
export const ARM_WAYS: V3[]
export function armReach(cast: FaceRay, at: readonly number[], d: readonly number[]): number
export function barrierArms(cast: FaceRay, at: readonly number[], count: number): Array<{ at: V3; far: number }>
export function tubeLegs(cast: FaceRay, from: readonly number[], dir: readonly number[], total?: number): Array<[number, number, V3, V3]>
export const NET: { fine: number; reach: number; step: number; solid: number; under: number }
export function netFloor(
  ground: (x: number, y: number) => number | null,
  blocked: (x: number, y: number, over: number) => boolean,
  at: readonly number[],
  reach?: number, step?: number,
): { at(dx: number, dy: number): number | undefined; toEdge(dx: number, dy: number): number }
