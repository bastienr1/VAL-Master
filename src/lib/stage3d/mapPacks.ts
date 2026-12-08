/**
 * The 3D map packs on this device (docs/plays-editor-v2.md §2.36): kept in the
 * browser's own private storage (OPFS, `maps3d/<map>.vmpack`), imported from
 * a file in Settings → 3D packs, never uploaded. A map whose pack is here gets
 * the Strategizer's 2D/3D switch.
 */

import {
  PACK_PREFIX_BYTES,
  packHeaderLength,
  packKey,
  parsePackHeader,
  type PackHeader,
  type PackPartName,
} from './mapPackFormat'

const FOLDER = 'maps3d'
const SUFFIX = '.vmpack'

export interface MapPackInfo {
  /** The map's name in lower case: the file's name and how a map finds its pack. */
  key: string
  map: string
  patch: string
  exported: string
  made: string
  /** The file's size in bytes. */
  size: number
}

export interface OpenMapPack {
  info: MapPackInfo
  header: PackHeader
  /** One part as it was before packing (gzip opened). */
  bytes(name: PackPartName): Promise<ArrayBuffer>
  /** One part as stored, for pictures. */
  blob(name: PackPartName): Blob
}

/** True where the browser has the private storage the packs live in. */
export function mapPacksSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
}

async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(FOLDER, { create: true })
}

/** The header of a pack file, checked: throws a sentence the page can show. */
async function readHeader(file: Blob): Promise<PackHeader> {
  const prefix = new Uint8Array(await file.slice(0, PACK_PREFIX_BYTES).arrayBuffer())
  const length = packHeaderLength(prefix)
  const json = await file.slice(PACK_PREFIX_BYTES, PACK_PREFIX_BYTES + length).text()
  return parsePackHeader(json, file.size)
}

const infoOf = (header: PackHeader, size: number): MapPackInfo => ({
  key: packKey(header.map),
  map: header.map,
  patch: header.patch ?? '',
  exported: header.exported ?? '',
  made: header.made ?? '',
  size,
})

// ── Who is listening ─────────────────────────────────────────────────────────

const listeners = new Set<() => void>()
let version = 0
function bump() {
  version++
  for (const listener of listeners) listener()
}
// The site's other tabs hear a change too: a pack added in Settings opened
// beside the Strategizer gives that Strategizer its switch. Opened on first
// use, so importing this module opens nothing.
let channel: BroadcastChannel | null | undefined
function otherTabs(): BroadcastChannel | null {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('val-master.maps3d')
    channel?.addEventListener('message', bump)
  }
  return channel
}
/** Calls `listener` whenever a pack is added or removed, in this tab or another; returns the unsubscribe. */
export function onMapPacksChange(listener: () => void): () => void {
  otherTabs()
  listeners.add(listener)
  return () => listeners.delete(listener)
}
/** Bumped on every change, for `useSyncExternalStore`. */
export const mapPacksVersion = () => version
function changed() {
  bump()
  otherTabs()?.postMessage('changed')
}

// ── The packs ────────────────────────────────────────────────────────────────

/** Every pack on this device, by map name. */
export async function listMapPacks(): Promise<MapPackInfo[]> {
  if (!mapPacksSupported()) return []
  const dir = await folder()
  const packs: MapPackInfo[] = []
  // The folder's async iterator is in lib "DOM.AsyncIterable", which the app's tsconfig leaves out.
  const entries = (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()
  for await (const [name, handle] of entries) {
    if (handle.kind !== 'file' || !name.endsWith(SUFFIX)) continue
    try {
      const file = await (handle as FileSystemFileHandle).getFile()
      packs.push(infoOf(await readHeader(file), file.size))
    } catch {
      // A broken file is left for Remove to clear; it is not listed as a pack.
    }
  }
  return packs.sort((a, b) => a.map.localeCompare(b.map))
}

/**
 * Keeps a pack file on this device, in place of the map's pack before it.
 * Checks it first, so a wrong file never replaces a good pack.
 */
export async function importMapPack(file: File): Promise<MapPackInfo> {
  if (!mapPacksSupported()) throw new Error('This browser has no private storage for 3D maps.')
  const header = await readHeader(file)
  const key = packKey(header.map)
  const dir = await folder()
  const handle = await dir.getFileHandle(key + SUFFIX, { create: true })
  const writable = await handle.createWritable()
  // pipeTo closes the writable, which is when the new file replaces the old one.
  await file.stream().pipeTo(writable)
  // Ask the browser not to clear it under storage pressure; it says no quietly where it won't.
  await navigator.storage.persist?.().catch(() => false)
  changed()
  return infoOf(header, file.size)
}

/** Removes a map's pack from this device. */
export async function removeMapPack(key: string): Promise<void> {
  const dir = await folder()
  await dir.removeEntry(key + SUFFIX).catch(() => undefined)
  changed()
}

/** The pack for a map, opened; null when this device has none (or it is broken). */
export async function openMapPack(map: string): Promise<OpenMapPack | null> {
  if (!mapPacksSupported()) return null
  let file: File
  try {
    const dir = await folder()
    file = await (await dir.getFileHandle(packKey(map) + SUFFIX)).getFile()
  } catch {
    return null
  }
  const header = await readHeader(file)
  const part = (name: PackPartName) => {
    const entry = header.files[name]
    return file.slice(entry.offset, entry.offset + entry.length)
  }
  return {
    info: infoOf(header, file.size),
    header,
    blob: part,
    async bytes(name) {
      const entry = header.files[name]
      const stored = part(name)
      if (entry.encoding === 'raw') return stored.arrayBuffer()
      return new Response(stored.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    },
  }
}

/** Whether a map has a pack on this device (reads only the folder). */
export async function hasMapPack(map: string): Promise<boolean> {
  if (!mapPacksSupported()) return false
  try {
    const dir = await folder()
    await dir.getFileHandle(packKey(map) + SUFFIX)
    return true
  } catch {
    return false
  }
}
