/**
 * Settings → 3D packs → Abilities (vault spec 2026-12-09-Plays-3D-Abilities-in-the-App, step A3):
 * the abilities pack kept in this browser, the game's own ability models and textures. Like a map
 * pack it is imported from a file on this device and never uploaded; one at a time, a newer one
 * replaces it. Without it, 3D keeps the app's own looks for the abilities.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Loader2, Sparkles, Trash2, Upload } from 'lucide-react'
import {
  abilityPackSupported,
  abilityPackVersion,
  getAbilityPackInfo,
  hasAbilityPackFile,
  importAbilityPack,
  onAbilityPackChange,
  removeAbilityPack,
  type AbilityPackInfo,
} from '../lib/stage3d/abilityPack'
import { abilityCountText } from '../lib/stage3d/abilityPackFormat'
import { packSizeText } from '../lib/stage3d/mapPackFormat'

const btn =
  'inline-flex items-center gap-2 px-4 py-2 bg-val-cyan/10 text-val-cyan border border-val-cyan/20 rounded-lg hover:bg-val-cyan/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium'

const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** The agents a pack's ability ids ('raze-q') cover, by name. */
const AGENT_NAMES: Record<string, string> = { kayo: 'KAY/O' }
function agentsText(abilities: string[]): string {
  const names = [...new Set(abilities.map(id => id.split('-')[0]))]
    .map(agent => AGENT_NAMES[agent] ?? agent.charAt(0).toUpperCase() + agent.slice(1))
    .sort((a, b) => a.localeCompare(b))
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

type Kept = { info: AbilityPackInfo } | { broken: true } | null

export default function AbilityPackManager() {
  const version = useSyncExternalStore(onAbilityPackChange, abilityPackVersion, () => 0)
  const [kept, setKept] = useState<Kept | undefined>(undefined)
  const [busy, setBusy] = useState<'add' | 'remove' | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const supported = abilityPackSupported()

  useEffect(() => {
    if (!supported) return
    let live = true
    ;(async () => {
      const info = await getAbilityPackInfo()
      const next: Kept = info ? { info } : (await hasAbilityPackFile()) ? { broken: true } : null
      if (live) setKept(next)
    })().catch(() => live && setKept(null))
    return () => {
      live = false
    }
  }, [supported, version])

  // Settings → 3D packs already says, above, when this browser has no private storage.
  if (!supported) return null

  const add = async (file: File) => {
    setBusy('add')
    setMessage(null)
    try {
      const info = await importAbilityPack(file)
      setMessage({ ok: true, text: `${abilityCountText(info.abilities.length)} in 3D are kept in this browser (${packSizeText(info.size)}).` })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'The pack could not be kept.' })
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    setBusy('remove')
    setMessage(null)
    try {
      await removeAbilityPack()
      setMessage({ ok: true, text: 'The abilities pack is gone from this browser.' })
    } finally {
      setBusy(null)
    }
  }

  const removeButton = (
    <button
      type="button"
      onClick={remove}
      disabled={busy !== null}
      className="inline-flex items-center gap-1 text-xs text-val-red hover:text-val-red/80 disabled:opacity-50"
      aria-label="Remove the abilities pack"
    >
      {busy === 'remove' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
      Remove
    </button>
  )

  return (
    <div className="space-y-3">
      {kept === undefined ? (
        <p className="text-xs text-text-muted">Looking…</p>
      ) : kept === null ? (
        <p className="text-xs text-text-muted">No abilities pack in this browser yet. Without it, 3D shows the app&apos;s own looks.</p>
      ) : 'broken' in kept ? (
        <div className="flex items-center gap-3 rounded-lg border border-bg-elevated px-3 py-2">
          <Sparkles className="w-4 h-4 text-val-red shrink-0" />
          <p className="min-w-0 flex-1 text-xs text-val-red">The abilities pack kept here cannot be read. Remove it, then add it again.</p>
          {removeButton}
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-bg-elevated px-3 py-2">
          <Sparkles className="w-4 h-4 text-val-cyan shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-text-primary">
              {abilityCountText(kept.info.abilities.length)}
              {kept.info.abilities.length > 0 && <span className="font-normal text-text-secondary"> · {agentsText(kept.info.abilities)}</span>}
            </p>
            <p className="text-[11px] text-text-secondary">
              {[
                `${kept.info.models} models, ${kept.info.textures} textures`,
                kept.info.patch && `patch ${kept.info.patch}`,
                kept.info.exported && `exported ${day(kept.info.exported)}`,
                packSizeText(kept.info.size),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {removeButton}
        </div>
      )}
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} disabled={busy !== null} className={btn}>
          {busy === 'add' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          {busy === 'add' ? 'Keeping it…' : kept && 'info' in kept ? 'Replace the abilities pack' : 'Add the abilities pack (.vmpack)'}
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
