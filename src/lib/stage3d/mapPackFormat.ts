/**
 * The 3D map pack's file format (`<map>.vmpack`, written by VAL-Master-Replays
 * `mapbake/pack_map.py`): one file per map holding what the 3D stage draws,
 * the level's mesh split into one array per attribute, the slicer's grids and
 * the pictures (docs/plays-editor-v2.md §2.36).
 *
 *     bytes 0-7    "VMPACK1\n"
 *     bytes 8-11   the header's length (uint32, little-endian)
 *     then         the header, JSON in UTF-8
 *     then         the parts, each at the offset its header entry gives
 *
 * The pack is the game's level geometry: it is kept on the device in the
 * browser's own storage (`mapPacks.ts`) and never uploaded. Pure: no DOM, so
 * the header checks run under `node --test`.
 */

export const PACK_MAGIC = 'VMPACK1\n'
/** Magic plus the header length. */
export const PACK_PREFIX_BYTES = 12
export const PACK_FORMAT = 1

export type PackPartType = 'f32' | 'u8' | 'i8' | 'u16' | 'u32' | 'webp' | 'png'

export interface PackPart {
  /** Where the part starts in the file. */
  offset: number
  /** Its length in the file. */
  length: number
  /** Its length once opened. */
  bytes: number
  encoding: 'gzip' | 'raw'
  type: PackPartType
}

/** The level as `export_web3d.py` describes it (`scene.json`), as far as the app reads it. */
export interface PackScene {
  map: string
  /** Whether the map stands in a sea the stage draws round it; packs made before it was written have one. */
  sea?: boolean
  vertices: number
  triangles: number
  transform: { xMultiplier: number; yMultiplier: number; xScalarToAdd: number; yScalarToAdd: number }
  grid: number
  outside: number
  lowestCut: number
  bands: number[]
  slices: number[]
  /** `base`, since 2026-12-08: the layer that marks the land under the level (a floor for looks under roofs). */
  solid: { file: string; layers: number; lids: number; base?: number }
  sun: [number, number, number]
  big: { file: string; count: number; columns: number; tile: number }
  small: { file: string; count: number; columns: number; tile: number }
  blends?: [number, number, number, number][]
}

export interface PackHeader {
  kind: 'val-master-map-pack'
  format: number
  map: string
  /** The game patch the level was exported from, when known; '' otherwise. */
  patch: string
  /** When the level was exported from the game files (ISO, local time). */
  exported: string
  /** When the pack was made (ISO, local time). */
  made: string
  scene: PackScene
  files: Record<string, PackPart>
}

/** The parts the stage needs, every one of them. */
export const PACK_PARTS = [
  'position',
  'uv',
  'color1',
  'color2',
  'normal',
  'layers',
  'index',
  'cut',
  'ground',
  'solid',
  'lit',
  'albedo',
  'big',
  'small',
] as const
export type PackPartName = (typeof PACK_PARTS)[number]

/** The key a map's pack is kept under: its name in lower case. */
export const packKey = (map: string) => map.trim().toLowerCase()

/**
 * The header's length from the file's first 12 bytes; throws when they are not a pack's. `what` names
 * the pack in the message (the abilities pack shares the container, `abilityPackFormat.ts`).
 */
export function packHeaderLength(prefix: Uint8Array, what = 'map pack'): number {
  if (prefix.length < PACK_PREFIX_BYTES) throw new Error(`Not ${article(what)}: the file is too short.`)
  const magic = new TextDecoder().decode(prefix.subarray(0, 8))
  if (magic !== PACK_MAGIC) throw new Error(`Not ${article(what)} (.vmpack): it does not start as one.`)
  const length = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength).getUint32(8, true)
  if (length < 2 || length > 64 * 1024 * 1024) throw new Error(`Not ${article(what)}: its header has no sensible length.`)
  return length
}

const article = (what: string) => (/^[aeiou]/i.test(what) ? `an ${what}` : `a ${what}`)

/**
 * The header from its JSON, checked against the file's size: every part the
 * stage needs is there and lies inside the file.
 */
export function parsePackHeader(json: string, fileSize: number): PackHeader {
  let header: PackHeader
  try {
    header = JSON.parse(json) as PackHeader
  } catch {
    throw new Error('Not a map pack: its header is not JSON.')
  }
  if ((header as { kind?: unknown } | null)?.kind === 'val-master-abilities-pack') {
    throw new Error('This is the abilities pack: add it under Abilities.')
  }
  if (header?.kind !== 'val-master-map-pack') throw new Error('Not a VAL Master map pack.')
  if (header.format !== PACK_FORMAT) {
    throw new Error(`This pack is format ${header.format}; the app reads format ${PACK_FORMAT}. Make it again with pack_map.py.`)
  }
  if (!header.map || !header.scene || !header.files) throw new Error('The pack has no map, scene or parts.')
  const { vertices, triangles, grid } = header.scene
  if (!(vertices > 0 && triangles > 0 && grid > 0)) throw new Error('The pack has no mesh.')
  for (const name of PACK_PARTS) {
    const part = header.files[name]
    if (!part) throw new Error(`The pack has no ${name}.`)
    if (!(part.offset >= PACK_PREFIX_BYTES && part.length >= 0 && part.offset + part.length <= fileSize)) {
      throw new Error(`The pack's ${name} lies outside the file: it was cut short.`)
    }
  }
  const expect: Partial<Record<PackPartName, number>> = {
    position: vertices * 3 * 4,
    uv: vertices * 2 * 4,
    color1: vertices * 4,
    color2: vertices * 4,
    normal: vertices * 4,
    layers: vertices * 2 * 2,
    index: triangles * 3 * 4,
    cut: grid * grid * 4,
    ground: grid * grid * 4,
    solid: grid * grid * header.scene.solid.layers,
  }
  for (const [name, bytes] of Object.entries(expect)) {
    if (header.files[name].bytes !== bytes) throw new Error(`The pack's ${name} has the wrong size for its mesh.`)
  }
  const { base, layers } = header.scene.solid
  if (base !== undefined && !(Number.isInteger(base) && base >= 0 && base < layers)) {
    throw new Error("The pack's base is not one of its solid layers. Make it again with pack_map.py.")
  }
  return header
}

/** "Ascent · 13.11 · 102 MB" style size text. */
export function packSizeText(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
}
