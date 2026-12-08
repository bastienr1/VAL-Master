/**
 * Settings → 3D packs → Maps (docs/plays-editor-v2.md §2.36): the 3D map packs kept
 * in this browser, one per map. A pack is the game's level geometry, so it is
 * imported from a file on this device and never uploaded; each browser keeps
 * its own. A map with a pack gets the Strategizer's 2D / 3D switch.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Box, Loader2, Trash2, Upload } from 'lucide-react'
import {
  importMapPack,
  listMapPacks,
  mapPacksSupported,
  mapPacksVersion,
  onMapPacksChange,
  removeMapPack,
  type MapPackInfo,
} from '../lib/stage3d/mapPacks'
import { packSizeText } from '../lib/stage3d/mapPackFormat'

const btn =
  'inline-flex items-center gap-2 px-4 py-2 bg-val-cyan/10 text-val-cyan border border-val-cyan/20 rounded-lg hover:bg-val-cyan/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium'

const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export default function MapPacksManager() {
  const version = useSyncExternalStore(onMapPacksChange, mapPacksVersion, () => 0)
  const [packs, setPacks] = useState<MapPackInfo[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const supported = mapPacksSupported()

  useEffect(() => {
    if (!supported) return
    let live = true
    listMapPacks()
      .then(list => live && setPacks(list))
      .catch(() => live && setPacks([]))
    return () => {
      live = false
    }
  }, [supported, version])

  if (!supported) {
    return <p className="text-xs text-text-secondary">This browser has no private storage for 3D packs. Chrome or Edge on a computer has.</p>
  }

  const add = async (file: File) => {
    setBusy('add')
    setMessage(null)
    try {
      const info = await importMapPack(file)
      setMessage({ ok: true, text: `${info.map} in 3D is kept in this browser (${packSizeText(info.size)}).` })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'The pack could not be kept.' })
    } finally {
      setBusy(null)
    }
  }

  const remove = async (pack: MapPackInfo) => {
    setBusy(pack.key)
    setMessage(null)
    try {
      await removeMapPack(pack.key)
      setMessage({ ok: true, text: `${pack.map} in 3D is gone from this browser.` })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      {packs === null ? (
        <p className="text-xs text-text-muted">Looking…</p>
      ) : packs.length === 0 ? (
        <p className="text-xs text-text-muted">No 3D maps in this browser yet.</p>
      ) : (
        <ul className="divide-y divide-bg-elevated rounded-lg border border-bg-elevated">
          {packs.map(pack => (
            <li key={pack.key} className="flex items-center gap-3 px-3 py-2">
              <Box className="w-4 h-4 text-val-cyan shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-text-primary">{pack.map}</p>
                <p className="text-[11px] text-text-secondary">
                  {[pack.patch && `patch ${pack.patch}`, pack.exported && `exported ${day(pack.exported)}`, packSizeText(pack.size)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove(pack)}
                disabled={busy !== null}
                className="inline-flex items-center gap-1 text-xs text-val-red hover:text-val-red/80 disabled:opacity-50"
                aria-label={`Remove ${pack.map} in 3D`}
              >
                {busy === pack.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} disabled={busy !== null} className={btn}>
          {busy === 'add' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          {busy === 'add' ? 'Keeping it…' : 'Add a map pack (.vmpack)'}
        </button>
        {message && <p className={`text-xs ${message.ok ? 'text-val-green' : 'text-val-red'}`}>{message.text}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept=".vmpack"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void add(file)
        }}
      />
    </div>
  )
}
