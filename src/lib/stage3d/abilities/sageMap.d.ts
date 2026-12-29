/** Types of `sageMap.js`: what the map decides of Sage's Slow Orb. */
export const ICE: { cell: number; most: number; reach: number; up: number; down: number; solid: number; step: number; start: number; pace: number }
export function iceCells(
  ground: (x: number, y: number) => number | null,
  blocked: (x: number, y: number, over: number) => boolean,
  at: readonly number[],
  axes: number,
): Array<[number, number, number, number]>
