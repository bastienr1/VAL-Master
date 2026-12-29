/** Types of `faceRay.js`: rays against the map's own faces. */
export type FaceRay = (from: readonly number[], dir: readonly number[], most: number) => { t: number; n: [number, number, number] } | null
export function rayCaster(
  pos: ArrayLike<number>, idx: ArrayLike<number>,
  near: (xa: number, xb: number, ya: number, yb: number, visit: (face: number) => void) => void,
): FaceRay
