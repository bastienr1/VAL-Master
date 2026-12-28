/** Types of `vetoMap.js`: what the map decides of Veto's Chokehold and of when his devices were off. */
type Ray = (from: number[], dir: number[], most: number) => { t: number } | null
interface Hold { from: number; path: ReadonlyArray<readonly number[]> }
export function caught<T extends Hold>(ray: Ray, at: readonly number[], who: readonly T[]): T[]
export function offSpans(ray: Ray, off: ReadonlyArray<{ from: number; to: number; by?: { at: readonly number[]; hold: Hold } }>): Array<[number, number]>
