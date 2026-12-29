/** Types of `tejoMap.js`: what the map decides of Tejo's Stealth Drone and Armageddon. */
export function inSight(ray: (from: number[], dir: number[], most: number) => { t: number } | null, at: readonly number[], hold: { from: number; path: ReadonlyArray<readonly number[]> }): boolean
export function stepHeights(ground: (x: number, y: number) => number | null, at: readonly number[], yaw: number, steps: ReadonlyArray<{ z: number | null }>): number[]
