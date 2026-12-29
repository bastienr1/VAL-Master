/** Types of `brimstoneMap.js`: what the map decides of Brimstone's Incendiary. */
export const FIRE: { reach: number; square: number; step: number }
export function fireCells(floor: { at(dx: number, dy: number): number | undefined }, at: readonly number[], reach?: number): Array<[number, Array<[number, number, number]>]>
