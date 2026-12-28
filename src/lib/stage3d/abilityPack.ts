/**
 * The abilities pack on this device (vault spec 2026-12-09-Plays-3D-Abilities-in-the-App, step A3):
 * the game's own ability models and textures, kept in the browser's own private storage (OPFS,
 * `abilities3d/abilities.vmpack`), imported from a file in Settings → 3D packs, never uploaded. One
 * pack at a time: a newer one replaces it. Without it the 3D stage keeps the app's own looks.
 */

import { PACK_PREFIX_BYTES, packHeaderLength } from './mapPackFormat'
import { mapPacksSupported } from './mapPacks'
import { parseAbilityPackHeader, type AbilityModelPartName, type AbilityPackHeader } from './abilityPackFormat'

const FOLDER = 'abilities3d'
const FILE = 'abilities.vmpack'

export interface AbilityPackInfo {
  patch: string
  exported: string
  made: string
  /** The abilities done in 3D when it was made. */
  abilities: string[]
  models: number
  textures: number
  /** The file's size in bytes. */
  size: number
}

export interface OpenAbilityPack {
  info: AbilityPackInfo
  header: AbilityPackHeader
  /** One of a model's arrays as it was before packing (gzip opened); null when the model has none. */
  modelPart(model: string, part: AbilityModelPartName | 'rig'): Promise<ArrayBuffer | null>
  /** A texture's PNG by what the effects code uses it for (`roles`), with whether it repeats there; null when unknown. */
  role(name: string): { png: Blob; repeat: boolean; srgb: boolean } | null
}

/** True where the browser has the private storage the pack lives in (the map packs' own). */
export const abilityPackSupported = mapPacksSupported

async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(FOLDER, { create: true })
}

/** The header of a pack file, checked: throws a sentence the page can show. */
async function readHeader(file: Blob): Promise<AbilityPackHeader> {
  const prefix = new Uint8Array(await file.slice(0, PACK_PREFIX_BYTES).arrayBuffer())
  const length = packHeaderLength(prefix, 'abilities pack')
  const json = await file.slice(PACK_PREFIX_BYTES, PACK_PREFIX_BYTES + length).text()
  return parseAbilityPackHeader(json, file.size)
}

const infoOf = (header: AbilityPackHeader, size: number): AbilityPackInfo => ({
  patch: header.patch ?? '',
  exported: header.exported ?? '',
  made: header.made ?? '',
  abilities: header.abilities,
  models: Object.keys(header.models).length,
  textures: Object.keys(header.textures).length,
  size,
})

// ── Who is listening ─────────────────────────────────────────────────────────

const listeners = new Set<() => void>()
let version = 0
function bump() {
  version++
  for (const listener of listeners) listener()
}
// The site's other tabs hear a change too. Opened on first use, so importing this module opens nothing.
let channel: BroadcastChannel | null | undefined
function otherTabs(): BroadcastChannel | null {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('val-master.abilities3d')
    channel?.addEventListener('message', bump)
  }
  return channel
}
/** Calls `listener` whenever the pack is added or removed, in this tab or another; returns the unsubscribe. */
export function onAbilityPackChange(listener: () => void): () => void {
  otherTabs()
  listeners.add(listener)
  return () => listeners.delete(listener)
}
/** Bumped on every change, for `useSyncExternalStore`. */
export const abilityPackVersion = () => version
function changed() {
  bump()
  otherTabs()?.postMessage('changed')
}

// ── The pack ─────────────────────────────────────────────────────────────────

async function stored(): Promise<File | null> {
  if (!abilityPackSupported()) return null
  try {
    return await (await (await folder()).getFileHandle(FILE)).getFile()
  } catch {
    return null
  }
}

/** The pack on this device; null when there is none or it is broken (Remove clears a broken one). */
export async function getAbilityPackInfo(): Promise<AbilityPackInfo | null> {
  const file = await stored()
  if (!file) return null
  try {
    return infoOf(await readHeader(file), file.size)
  } catch {
    return null
  }
}

/** Whether a file is kept, readable or not: lets Settings offer Remove for a broken one. */
export async function hasAbilityPackFile(): Promise<boolean> {
  return (await stored()) !== null
}

/**
 * Keeps a pack file on this device, in place of the one before it. Checks it first, so a wrong file
 * never replaces a good pack.
 */
export async function importAbilityPack(file: File): Promise<AbilityPackInfo> {
  if (!abilityPackSupported()) throw new Error('This browser has no private storage for 3D packs.')
  const header = await readHeader(file)
  const handle = await (await folder()).getFileHandle(FILE, { create: true })
  const writable = await handle.createWritable()
  // pipeTo closes the writable, which is when the new file replaces the old one.
  await file.stream().pipeTo(writable)
  // Ask the browser not to clear it under storage pressure; it says no quietly where it won't.
  await navigator.storage.persist?.().catch(() => false)
  changed()
  return infoOf(header, file.size)
}

/** Removes the pack from this device. */
export async function removeAbilityPack(): Promise<void> {
  if (!abilityPackSupported()) return
  await (await folder()).removeEntry(FILE).catch(() => undefined)
  changed()
}

/** The pack, opened; null when this device has none. Throws when the kept file is broken. */
export async function openAbilityPack(): Promise<OpenAbilityPack | null> {
  const file = await stored()
  if (!file) return null
  const header = await readHeader(file)
  const slice = (name: string) => {
    const entry = header.files[name]
    return file.slice(entry.offset, entry.offset + entry.length)
  }
  return {
    info: infoOf(header, file.size),
    header,
    async modelPart(model, part) {
      const name = part === 'rig' ? header.models[model]?.rig?.part : header.models[model]?.parts[part]
      if (!name) return null
      const entry = header.files[name]
      const bytes = slice(name)
      if (entry.encoding === 'raw') return bytes.arrayBuffer()
      return new Response(bytes.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    },
    role(name) {
      const role = header.roles[name]
      const tex = role && header.textures[role.texture]
      if (!tex) return null
      return { png: new Blob([slice(tex.part)], { type: 'image/png' }), repeat: role.repeat, srgb: tex.srgb }
    },
  }
}
