/**
 * Types of the 3D map stage (`mapStage.js`, docs/plays-editor-v2.md §2.36).
 * The stage is plain JavaScript because three ships no types of its own.
 */

import type { PackScene } from './mapPackFormat'
import type { FaceRay } from './abilities/faceRay.js'

export type BoardKey = 'a' | 'b' | 'c' | 'd'
export type BlurMode = 'dof' | 'band' | 'off'

/** The 3D panel's switches, as the test page's panel had them. */
export interface StageSettings {
  /** Board look: a model's light and lens. */
  board: boolean
  /** Sky light: sun shadows and a blue sky. */
  skylight: boolean
  /** Time of day, 6 to 20 (hours); the game's own sun is `gameHour`. */
  sunTime: number
  /** 0 to 2. */
  sunStrength: number
  /** Walls sliced: -1.5 to 9.5 m over the cut in half metres; 10 = whole walls, roofs off; 10.5 = the whole level. */
  slice: number
  /** The town around at full height. */
  town: boolean
  /** Water around the map. */
  water: boolean
  ao: boolean
  /** 0 to 1.5. */
  aoAmount: number
  gi: boolean
  /** 0 to 2. */
  giAmount: number
  blur: BlurMode
  /** 0 to 2. */
  blurAmount: number
}

/** The opened pack's parts, as the stage reads them. */
export interface StagePack {
  scene: PackScene
  arrays: {
    position: Float32Array
    uv: Float32Array
    color1: Uint8Array
    color2: Uint8Array
    normal: Int8Array
    layers: Uint16Array
    index: Uint32Array
    cut: Float32Array
    ground: Float32Array
    solid: Uint8Array
  }
  images: {
    lit: HTMLImageElement
    albedo: HTMLImageElement
    big: HTMLImageElement
    small: HTMLImageElement
  }
}

export interface StageOptions {
  /** WebGL2 even where WebGPU runs. */
  webgl?: boolean
  /** Opens on a board angle (default 'd'), or on a view (0 Map … 2 3D) when `view` is given alone. */
  board?: BoardKey | null
  view?: number
  /** How far the boards are turned (degrees, held to `BOARD_STEP` steps). */
  spin?: number
  settings?: Partial<StageSettings>
  /** False skips the shader warm-up (seven frames). */
  warm?: boolean
  onStatus?(text: string): void
  onError?(error: unknown): void
}

/**
 * Where the canvas over the stage looks, in the stage's metres: the centre of
 * its view, the height it shows, and the quarter turns of its map (degrees).
 */
export interface StageFollow {
  x: number
  y: number
  height: number
  turn: number
}

export interface StagePose {
  view: number
  board: BoardKey | null
  gliding: boolean
  /** Turned or tilted by hand since the last view was picked. */
  turned: boolean
  /** How far the boards are turned: 0 to 315 degrees in `BOARD_STEP` steps. */
  spin: number
  /** The point a right-drag turns round and the lens is on (m), or null: the view's centre and the ground there. */
  pivot: [number, number, number] | null
}

/**
 * A pivot: `at` holds its place on screen while the view turns round it; `focus` is where the lens focuses
 * (default `at`). A player's token stands at the floor's height and focuses on the ground under it.
 */
export interface StagePivot {
  at: [number, number, number]
  focus?: [number, number, number]
}

/** The camera as last placed (for checks): its target, angles, lens, frame, focus distance and pivot. */
export interface StageCamera {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  lens: number
  frame: number
  /** The lens's focus distance from the eye (m). */
  focus: number
  pivot: [number, number, number] | null
}

/**
 * What a layer draws with (`addLayer`). three's objects are `unknown` here: three ships no types, and
 * a layer is plain JavaScript like the stage.
 */
export interface StageLayerKit {
  /** The scene the map is drawn in. */
  scene: unknown
  /** The depth pre-pass's scene: a solid piece's black twin goes here, so the AO and the blur see it. */
  pre: unknown
  camera: unknown
  renderer: unknown
  /** The sun's direction (a TSL uniform of a vec3), for lighting a model as the map is lit. */
  sun: unknown
  /** The page's untone (a TSL function): the linear colour that shows as a display colour. */
  untone: unknown
  /** How many times its size something `metres` big is drawn at `at` to be at least `px` on screen, at most `most`. */
  grown(metres: number, px: number, at: [number, number, number], most: number): number
  /** The height the canvas is laid at (m). */
  floor: number
  /**
   * A Recon Bolt's wave, drawn by the map this frame where it cuts the walls and floors (up to three a
   * frame; two bolts' sights at once): `key` names the bolt, `at` the wave's centre, `r` its radius (m),
   * `tint` its colour, `strength` 0 to 1, `eye` where its sight is seen from.
   */
  sonar(wave: { key: string; at: number[]; r: number; tint: number[]; strength: number; eye: number[] }): void
  /** How far the view is tilted off straight down: 0 is the minimap from above, 1 tilted (from 25° off). */
  tilt(): number
  /** The height of the cut map under a point of the stage (m). */
  cutAt(x: number, y: number): number
  /** The slicer: how high the walls are cut (m), and whether the whole map shows (from 9.95) or everything (10.45). */
  slice: { raise(): number; whole(): boolean; all(): boolean }
  /**
   * The map's face nearest a point within `reach` m: the point on it, its normal turned towards `towards`,
   * and how far; null when none is that near. A scan over the map's triangles: keep the answer.
   */
  nearestFace(p: number[], reach: number, towards: number[]): { at: number[]; n: number[]; d: number } | null
  /** The height of the highest face straight under (x, y), at most `z` and no more than `depth` m below it (default 2), or null. */
  floorUnder(x: number, y: number, z: number, depth?: number): number | null
  /** The walked floor under a point (m), from the pack's ground grid; null off the map or off the playable floor. */
  ground(x: number, y: number): number | null
  /**
   * The map's surface seen from above (m) within a box (x0, y0, x1, y1), walls and roofs cut away and nothing over
   * `top`: the floor of one storey, for the callout grids (§2.40). Reads the triangles once per call.
   */
  surfaceUnder(box: readonly [number, number, number, number], top: (x: number, y: number) => number): (x: number, y: number) => number | null
  /**
   * Whether something solid stands on the walked floor at a point, from `over` m up (a wall, a crate, a low wall), from the
   * pack's solid layers; true too where no floor is walked. Phoenix's Hot Hands ends its fire there.
   */
  blocked(x: number, y: number, over: number): boolean
  /**
   * The drawn floor round a point, on a grid of `step` m out to `reach` m: at each node the highest face of the map no more
   * than `most` m over the height `walked(i, j)` gives there (undefined where nothing is wanted), else that height. The first
   * call sorts the map's triangles (about 0.1 s): make one while the layer loads, with a reach of 0. Keep the answer.
   */
  drawnFloor(
    x: number, y: number, reach: number, step: number, walked: (i: number, j: number) => number | undefined, most: number,
  ): (i: number, j: number) => number | undefined
  /**
   * A ray against the map's own faces: how far along `dir` from `from` the nearest is, within `most` m, and its normal. Deadlock's
   * barrier nodes and the way of her Annihilation. The first call sorts the map's triangles, as drawnFloor's does.
   */
  ray: FaceRay
  /**
   * Fade's Nightfall stain over the map's surfaces: its pass, made once from its textures (three's textures: the henna,
   * the zone and border masks, the leading edge, the cells and the flow map).
   */
  stainPass(maps: { henna: unknown; zone: unknown; border: unknown; lead: unknown; cells: unknown; flow: unknown }): void
  /**
   * A stain this frame (up to two): Fade's point `at`, `fx` her forward (x, y), `front` how far ahead it has run (m),
   * `alpha` and `dissolve` (0 to 1), the front's colour `edge` lit by `lit`, the henna's `line` flowing `flow` m, the ink's `deep`.
   */
  stain(s: {
    at: number[]; fx: number[]; front: number; alpha: number; dissolve: number; edge: number[]; lit: number; line: number[]; flow: number; deep: number[]
  }): void
  /** The rings and waves over the map's surfaces: their pass, made once from its pattern (three's texture: rows of triangles). */
  marksPass(pattern: unknown): void
  /**
   * One this frame (up to eight): where a ball (`sphere` 1) or an upright cylinder of radius `r` (m) round `at` meets the map's surfaces,
   * in display colour `tint`: a line `width` m wide, a trail of `trail` m behind it, a faint `fill`, the pattern (`web`, 0 to 1), only
   * within `high` m above and below `at`.
   */
  mark(m: {
    at: number[]; r: number; tint: number[]; alpha: number; width?: number; trail?: number; fill?: number; web?: number; sphere?: 0 | 1; high?: number
  }): void
}

/** A 3D layer drawn with the map: updated each frame once the camera is placed, before the draw. */
export interface StageLayer {
  update(): void
  dispose(): void
}

export interface MapStage {
  readonly backend: 'WebGPU' | 'WebGL2'
  /** The hour whose sun is the game's own. */
  readonly gameHour: number
  /** The height the canvas is laid at (m): the middle of the walked floors. */
  readonly floor: number
  /** The map stands in a sea, so the water switch draws one (false: never any water). */
  readonly sea: boolean
  readonly transform: PackScene['transform']
  readonly triangles: number
  readonly settings: StageSettings
  /** Resolves once every shader has been compiled. */
  readonly ready: Promise<void>
  set(partial: Partial<StageSettings>): void
  pose(): StagePose
  /** Glide to a view: 0 Map, 1 Isometric, 2 3D, or anything between. */
  goTo(view: number): void
  /** Glide to a fixed board angle; null leaves the boards for the current view. */
  setBoard(key: BoardKey | null): void
  /** Put the camera between the views at once (the panel's slider). */
  setBlend(view: number): void
  /** Turns the board by so many `BOARD_STEP` steps (+ the camera goes round anticlockwise, the board seems to turn clockwise); returns the spin. */
  turnBoard(steps: number): number
  /**
   * Turn and tilt by a drag of so many pixels (not on a board angle): round the view's centre, or round `about`
   * (m), which then keeps its place on screen; the view's centre moves through `steer`.
   */
  turn(dx: number, dy: number, about?: [number, number, number] | null): void
  /** The map's surface under a point of the stage's canvas (CSS px), as drawn (the slicer's cut away), or null. */
  pick(x: number, y: number): [number, number, number] | null
  /** The walked floor under a point (m), or null off it. */
  ground(x: number, y: number): number | null
  /** The map's surface seen from above (m), walls and roofs cut away: what a pointer is over (§2.40). Null where there is none. */
  surface(x: number, y: number): number | null
  /** Sets the pivot (null: none). A pan of the canvas, or a new view, clears it. */
  setPivot(pivot: StagePivot | null): void
  /** Glides the view's centre so `pivot.at` is in the middle of the screen, and makes it the pivot. */
  frameOn(pivot: StagePivot): void
  /** Ends a gesture that steered the canvas (a right-drag): the canvas commits where it is. */
  settle(): void
  /**
   * How the stage moves the view's centre (m): the canvas pans there (`done` at a gesture's end). Returns false
   * when it could not, and the stage moves its own centre. Null: the stage moves its own.
   */
  steer(to: ((x: number, y: number, done: boolean) => boolean | void) | null): void
  follow(next: Partial<StageFollow>): void
  /** A point of the map (m) on the stage's canvas (CSS px), or null behind the camera. */
  project(x: number, y: number, z: number): [number, number] | null
  /** The camera as last placed. */
  camera(): StageCamera
  /** The stage's canvas size (CSS px), as last measured. */
  size(): [number, number]
  /** Measures the canvas again. */
  resize(): void
  /** Called every frame once the camera is placed, before the draw; returns the unsubscribe. */
  onFrame(listener: () => void): () => void
  /** Adds a 3D layer, made from the stage's kit; returns its removal (which disposes it). */
  addLayer(make: (kit: StageLayerKit) => StageLayer): () => void
  fps(): number
  pause(): void
  resume(): void
  dispose(): void
}

export const BOARDS: Record<BoardKey, { name: string; yaw: number; pitch: number }>
/** One step of a board turn (degrees). */
export const BOARD_STEP: number
/** A board turn held to whole steps, 0 to 315. */
export function boardSpin(deg: unknown): number
export function gameHourOf(sun: [number, number, number]): number
export function createMapStage(canvas: HTMLCanvasElement, pack: StagePack, options?: StageOptions): Promise<MapStage>
