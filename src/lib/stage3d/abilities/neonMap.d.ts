/** Types of `neonMap.js`: what the map decides of Neon's Fast Lane and Overdrive. */
export function lanePoints(ground: (x: number, y: number) => number | null, at: readonly number[], yaw: number, length: number): Array<[number, number, number]>
export function aimWay(yaw: number, pitch: number): [number, number, number]
