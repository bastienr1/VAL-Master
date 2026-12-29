/**
 * The abilities pack's file format (`abilities.vmpack`, written by VAL-Master-Replays
 * `mapbake/pack_abilities.py`): the game's own ability models and textures in one file, in the map
 * pack's container (`mapPackFormat.ts`: "VMPACK1\n", the header's length, the JSON header, the parts),
 * with its own kind (vault spec 2026-12-09-Plays-3D-Abilities-in-the-App, step A3).
 *
 * A model is the exporter's model.json (sections, materials, bones) and its arrays: `ref` (xyz, cm,
 * Unreal's axes), `uv`, `indices` and, when skinned, `bone` (each vertex's main bone). A texture is a
 * PNG; `roles` names each by what the effects code uses it for (bowDF, cyCircuit...), so the code
 * never holds a file's hash.
 *
 * The pack is the game's own files: it is kept on the device (`abilityPack.ts`) and never uploaded.
 * Pure: no DOM, so the header checks run under `node --test`.
 */

import { PACK_PREFIX_BYTES, type PackPart } from './mapPackFormat.ts'

export const ABILITY_PACK_KIND = 'val-master-abilities-pack'
export const ABILITY_PACK_FORMAT = 1

export interface AbilityModelSection {
  /** Index into `materials`. */
  material: number
  /** First index (not triangle) of the section. */
  first: number
  triangles: number
}

export interface AbilityModelBone {
  name: string
  parent: number
  /** Where it stands, relative to its parent (cm). */
  at: [number, number, number]
}

/** One movement of a rig: how many frames over how many seconds, and where its first lies in the rig's array (in floats). */
export interface AbilityRigClip {
  frames: number
  fps: number
  first: number
  seconds: number
}
/**
 * A model that moves by its bones (Killjoy's devices): for each clip, each frame and each of the `used` bones 12 floats, the bone's
 * 3 × 3 matrix (row by row) and then its place (cm), so a vertex of that bone goes to L · v + t. Kept beside `parts`, where an app from
 * before it does not look.
 */
export interface AbilityRig {
  bones: string[]
  /** The bones the vertices follow, by index in `bones`: the order in the array. */
  used: number[]
  clips: Record<string, AbilityRigClip>
  /** The array (f32): a name in the header's `files`. */
  part: string
}

/** A model's arrays; `pose.<name>` is a baked pose (the Prowler's run, leap, bite): every vertex's place per frame, f32 × 3. */
export type AbilityModelPartName = 'ref' | 'uv' | 'indices' | 'bone' | `pose.${string}`

export interface AbilityModel {
  /** The game's path of the mesh. */
  mesh: string
  verts: number
  indices: number
  sections: AbilityModelSection[]
  /** The game's paths of its materials, by section `material`. */
  materials: string[]
  bones?: AbilityModelBone[]
  animations?: unknown[]
  rig?: AbilityRig
  /** Where each array lies: a name in the header's `files`. `bone` only on a skinned model, `pose.<name>` only on a posed one. */
  parts: Partial<Record<AbilityModelPartName, string>> & { ref: string; uv: string; indices: string }
}

export interface AbilityTexture {
  /** The game's path; null for a picture the 3D page made itself (the Ruse's stripes, the Shock Bolt's sparks). */
  game: string | null
  width: number
  height: number
  srgb: boolean
  /** Whether the game repeats it (TA_Wrap). */
  repeat: boolean
  /** Its PNG: a name in the header's `files`. */
  part: string
}

export interface AbilityPackHeader {
  kind: typeof ABILITY_PACK_KIND
  format: number
  /** The game patch the files were exported from, when known; '' otherwise. */
  patch: string
  /** When the newest model or texture was exported (ISO, local time). */
  exported: string
  /** When the pack was made (ISO, local time). */
  made: string
  /** The abilities done in 3D when it was made, e.g. 'raze-q'. */
  abilities: string[]
  models: Record<string, AbilityModel>
  textures: Record<string, AbilityTexture>
  /** By what the effects code uses it for: the texture, and whether it repeats there. */
  roles: Record<string, { texture: string; repeat: boolean }>
  files: Record<string, PackPart>
}

/** Bytes per vertex (ref, uv, bone) or per index (indices) of each model array. */
const PART_SIZE: Record<'ref' | 'uv' | 'indices' | 'bone', [number, 'verts' | 'indices']> = {
  ref: [12, 'verts'],
  uv: [8, 'verts'],
  indices: [4, 'indices'],
  bone: [1, 'verts'],
}

/**
 * The header from its JSON, checked against the file's size: every model's arrays and every texture
 * lie inside the file, the arrays fit their model, and every role names a texture.
 */
export function parseAbilityPackHeader(json: string, fileSize: number): AbilityPackHeader {
  let header: AbilityPackHeader
  try {
    header = JSON.parse(json) as AbilityPackHeader
  } catch {
    throw new Error('Not an abilities pack: its header is not JSON.')
  }
  const kind = (header as { kind?: unknown } | null)?.kind
  if (kind === 'val-master-map-pack') {
    throw new Error(`This is a map pack (${(header as unknown as { map?: string }).map ?? 'a map'}): add it under Maps.`)
  }
  if (kind !== ABILITY_PACK_KIND) throw new Error('Not a VAL Master abilities pack.')
  if (header.format !== ABILITY_PACK_FORMAT) {
    throw new Error(
      `This pack is format ${header.format}; the app reads format ${ABILITY_PACK_FORMAT}. Make it again with pack_abilities.py.`,
    )
  }
  if (!header.models || !header.textures || !header.roles || !header.files || !Array.isArray(header.abilities)) {
    throw new Error('The pack has no models, textures or parts.')
  }
  const inside = (name: string, what: string) => {
    const part = header.files[name]
    if (!part) throw new Error(`The pack has no ${what}.`)
    if (!(part.offset >= PACK_PREFIX_BYTES && part.length >= 0 && part.offset + part.length <= fileSize)) {
      throw new Error(`The pack's ${what} lies outside the file: it was cut short.`)
    }
    return part
  }
  for (const [name, model] of Object.entries(header.models)) {
    if (!model.parts?.ref || !model.parts.uv || !model.parts.indices) throw new Error(`The pack's ${name} model has no mesh.`)
    for (const [partName, key] of Object.entries(model.parts) as Array<[AbilityModelPartName, string]>) {
      const part = inside(key, `${name} ${partName}`)
      if (partName.startsWith('pose.')) {
        const frame = model.verts * 12
        if (!(part.bytes > 0 && part.bytes % frame === 0)) throw new Error(`The pack's ${name} ${partName} has the wrong size for its model.`)
        continue
      }
      const [size, per] = PART_SIZE[partName as keyof typeof PART_SIZE] ?? [0, 'verts']
      if (part.bytes !== model[per] * size) throw new Error(`The pack's ${name} ${partName} has the wrong size for its model.`)
    }
    if (model.rig) {
      const { used, clips, part } = model.rig, floats = inside(part, `${name} rig`).bytes / 4
      for (const [clip, c] of Object.entries(clips)) {
        if (!(c.frames > 0 && c.first >= 0 && c.first + c.frames * used.length * 12 <= floats)) throw new Error(`The pack's ${name} ${clip} movement lies outside its rig.`)
      }
    }
    const triangles = model.sections.reduce((sum, s) => sum + s.triangles, 0)
    if (triangles * 3 > model.indices) throw new Error(`The pack's ${name} model has more triangles than indices.`)
  }
  for (const [name, tex] of Object.entries(header.textures)) inside(tex.part, `${name} texture`)
  for (const [role, { texture }] of Object.entries(header.roles)) {
    if (!header.textures[texture]) throw new Error(`The pack's ${role} names a texture it does not hold.`)
  }
  return header
}

/** "11 abilities" style count. */
export const abilityCountText = (n: number) => `${n} ${n === 1 ? 'ability' : 'abilities'}`
