/** Types of `gekkoMap.js`: what the map decides of Gekko's abilities. */
type Ground = (x: number, y: number) => number | null
type Blocked = (x: number, y: number, over: number) => boolean
type Row = [number, number, number, number, number, number, number]
export const WAY: { cell: number; round: number; step: number; solid: number; wide: number }
export function clearWay(ground: Ground, blocked: Blocked, a: readonly number[], b: readonly number[], wide?: number): boolean
export function findWay(ground: Ground, blocked: Blocked, a: readonly number[], b: readonly number[]): Array<[number, number]>
export function runTrack(
  ground: Ground, blocked: Blocked,
  g: { open: number; close: number; arrive: number; yaw: number; start: readonly number[]; stop: readonly number[] }, low: number,
): Row[]
export function gooSpots(floor: { at(dx: number, dy: number): number | undefined }, at: readonly number[]): Array<[number, number, number, number]>
