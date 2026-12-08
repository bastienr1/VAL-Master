/**
 * The Strategizer's 2D / 3D switch (docs/plays-editor-v2.md §2.36). Where this
 * browser has the map's pack, 3D opens the stage. Where it has none yet, 3D
 * shows dimmed and opens a note under it: what a pack is, a button that keeps
 * one from this device right here (and opens 3D when it is this map's), and
 * Settings → 3D packs in a new tab, so the strat open here stays as it is.
 */

import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Loader2, Upload } from 'lucide-react'
import { importMapPack } from '../../lib/stage3d/mapPacks'
import { packKey } from '../../lib/stage3d/mapPackFormat'

interface Props {
  /** The map shown, by name. */
  map: string
  /** This browser has the map's pack. */
  ready: boolean
  /** Opens the map in 3D. */
  on3d: () => void
  /** Where the switch sits; it must give it a position (absolute or relative). */
  className?: string
}

const chip = 'h-7 px-2 rounded-md text-[11px] font-semibold transition-colors'

export default function DimSwitch({ map, ready, on3d, className = '' }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const noteOpen = open && !ready

  // A press anywhere else, or Escape, closes the note.
  useEffect(() => {
    if (!noteOpen) return
    const press = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', press)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', press)
      document.removeEventListener('keydown', key)
    }
  }, [noteOpen])

  const add = async (file: File) => {
    setBusy(true)
    setMessage(null)
    try {
      const info = await importMapPack(file)
      if (packKey(info.map) === packKey(map)) {
        setOpen(false)
        on3d()
      } else {
        setMessage({ error: false, text: `That pack is ${info.map}'s, now kept in this browser too. ${map} needs its own.` })
      }
    } catch (e) {
      setMessage({ error: true, text: e instanceof Error ? e.message : 'The pack could not be kept.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    // The note hangs under the switch: the root is its box, so it needs a position (`relative` unless `className` places it).
    <div ref={root} className={className || 'relative'}>
      <div role="group" aria-label="2D or 3D" className="flex rounded-lg border border-bg-elevated bg-bg-secondary/90 p-0.5">
        <button type="button" aria-pressed className={`${chip} bg-val-cyan text-bg-primary`}>
          2D
        </button>
        {ready ? (
          <button
            type="button"
            onClick={on3d}
            title="The map in 3D, from this device"
            className={`${chip} text-text-secondary hover:text-val-cyan`}
          >
            3D
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            aria-expanded={noteOpen}
            aria-haspopup="dialog"
            title={`${map} in 3D needs its pack in this browser`}
            className={`${chip} ${noteOpen ? 'text-val-cyan' : 'text-text-muted hover:text-text-secondary'}`}
          >
            3D
          </button>
        )}
      </div>
      {noteOpen && (
        <div
          role="dialog"
          aria-label={`${map} in 3D`}
          className="absolute right-0 top-full mt-2 w-72 space-y-2.5 rounded-xl border border-bg-elevated bg-bg-secondary p-3 shadow-xl shadow-black/40"
        >
          <p className="text-sm font-semibold text-text-primary">{map} in 3D</p>
          <p className="text-xs leading-relaxed text-text-secondary">
            This browser has no 3D pack for {map} yet. A pack is the map&apos;s level (a .vmpack file made with
            pack_map.py); it stays in this browser and nothing is uploaded.
          </p>
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg border border-val-cyan/20 bg-val-cyan/10 px-3 py-1.5 text-xs font-medium text-val-cyan transition-colors hover:bg-val-cyan/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {busy ? 'Keeping it…' : 'Add a map pack (.vmpack)'}
          </button>
          {message && <p className={`text-xs ${message.error ? 'text-val-red' : 'text-text-secondary'}`}>{message.text}</p>}
          <a
            href="/settings#maps-3d"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-val-cyan hover:underline"
          >
            Settings → 3D packs <ExternalLink className="h-3 w-3" />
          </a>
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
      )}
    </div>
  )
}
