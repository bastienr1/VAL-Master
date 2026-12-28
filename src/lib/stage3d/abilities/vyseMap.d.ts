/** Types of `vyseMap.js`: what the map decides of Vyse's Razorvine, Shear and Arc Rose. */
import type { ShearShape } from './vyseShapes.ts'
type Ray = (from: readonly number[], dir: readonly number[], most: number) => { t: number; n: readonly number[] } | null
export const VINES: { reach: number; step: number }
export const LINE: { most: number; near: number }
export function vineCells(floor: { at(dx: number, dy: number): number | undefined }, at: readonly number[]): Array<[number, Array<[number, number, number]>]>
export function shearLine(ray: Ray, shape: ShearShape): void
export function roseEntry(ray: Ray, hand: readonly number[] | null, at: readonly number[]): [number, number, number] | null
