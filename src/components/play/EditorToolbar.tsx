import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Check,
  CloudCheck,
  Ellipsis,
  Film,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Loader2,
  Maximize2,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  UserRound,
} from 'lucide-react'
import type { CanvasSkinId } from '../../lib/canvasSkins'
import type { PlaySide } from '../../lib/types'
import type { CanvasSizes } from '../../lib/canvasSizes'
import { savedAgo } from '../../lib/savedAgo'
import SizePicker from './SizePicker'
import SkinPicker from './SkinPicker'

export type PlayLayout = 'analyst' | 'study'

interface EditorToolbarProps {
  /** The page's layout (§2.12), and Theatre mode on top of it. */
  layout: PlayLayout
  onLayout(layout: PlayLayout): void
  onTheatre(): void
  title: string
  onTitle(title: string): void
  map: string
  side: PlaySide
  /** The left panel (map, side, steps), and its button (§2.33). */
  railOpen: boolean
  onToggleRail(): void
  canUndo: boolean
  canRedo: boolean
  onUndo(): void
  onRedo(): void
  showCallouts: boolean
  onToggleCallouts(): void
  /** Names under the agent tiles: the players' on a replay, else the agents'. */
  showNames: boolean
  onToggleNames(): void
  /** What each agent has left: given while a replay is open. */
  showKit?: boolean
  onToggleKit?(): void
  /** The map-control overlay (§2.9): who holds which part of the map. */
  showControl: boolean
  onToggleControl(): void
  /** Callout text and agent icon sizes (§2.13). */
  sizes: CanvasSizes
  onSizes(sizes: CanvasSizes): void
  /** The canvas skin (§2.11). */
  skin: CanvasSkinId
  onSkin(skin: CanvasSkinId): void
  playbookOpen: boolean
  onTogglePlaybook(): void
  drawerOpen: boolean
  onToggleDrawer(): void
  /** What the right panel holds now: "Step", or "Rounds" while a replay plays. */
  drawerLabel: string
  /** Given for a play built from a match replay while its replay is not open: **Open replay** (§2.8). */
  onOpenReplay?: () => void
  /** The replay's bundle is loading. */
  openingReplay?: boolean
  /** A strat started from a review or a report (§2.29): the link back to that moment. */
  origin?: { to: string; label: string; title: string } | null
  /** Unsaved changes: leaving by the origin link asks first, and the header says so. */
  unsaved?: boolean
  /** When the strat was last saved (epoch ms); null for one never saved. */
  savedAt: number | null
  canSave: boolean
  saving: boolean
  /** True for the moment after a save, to show "Saved". */
  savedFlash: boolean
  onSave(): void
  /** Absent for a play never saved. Resolves false when the delete failed (the page shows why). */
  onDelete?: () => Promise<boolean>
}

const SIDE_CHIPS: Record<PlaySide, { label: string; className: string }> = {
  attack: { label: 'Attack', className: 'text-val-red bg-val-red/10 border-val-red/30' },
  defense: { label: 'Defense', className: 'text-val-cyan bg-val-cyan/10 border-val-cyan/30' },
}

const chip = 'text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap'

const iconButton =
  'p-1.5 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-elevated/60 transition-colors disabled:opacity-30 disabled:pointer-events-none'

const toggle = (on: boolean) =>
  `relative flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border transition-colors ${
    on
      ? 'bg-val-cyan/15 text-val-cyan border-val-cyan/25'
      : 'text-text-secondary border-transparent hover:text-text-primary hover:bg-bg-elevated/60'
  }`

const rule = <span aria-hidden="true" className="w-px h-5 bg-bg-elevated mx-1" />

/** How often "Saved 2m ago" is counted again. */
const AGO_TICK_MS = 30_000

/**
 * Where the strat's save stands, beside its name: a write on its way, changes
 * not saved yet, or how long ago the last save was. Saving is still the Save
 * button's doing; this only says where things are.
 */
function SaveState({ saving, unsaved, savedAt }: { saving: boolean; unsaved: boolean; savedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), AGO_TICK_MS)
    return () => clearInterval(timer)
  }, [])

  const base = 'hidden sm:inline-flex items-center gap-1.5 shrink-0 text-[11px] whitespace-nowrap'
  if (saving) {
    return (
      <span role="status" className={`${base} text-text-secondary`}>
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        Saving…
      </span>
    )
  }
  if (unsaved) {
    return (
      <span role="status" className={`${base} text-val-yellow`} title="Press Save to keep these changes">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-val-yellow" />
        {savedAt === null ? 'Not saved yet' : 'Unsaved changes'}
      </span>
    )
  }
  if (savedAt === null) return null
  return (
    <span role="status" className={`${base} text-text-secondary`}>
      <CloudCheck className="w-3.5 h-3.5 text-val-green" aria-hidden="true" />
      Saved {savedAgo(savedAt, now)}
    </span>
  )
}

/**
 * The editor's header bar (docs/plays-editor-v2.md §2.5, laid out as §2.33):
 * back link, the left panel's button, the editable title, map and side at a
 * glance, where the save stands, undo / redo, the layouts and Theatre, Open
 * replay for a play built from a match replay (§2.8), the Callouts, Names,
 * Control (§2.9), Size and Skin (§2.11) toggles, the Playbook (§2.6) and Step
 * panels, Save, and Delete behind an overflow menu for a saved play. It wraps
 * onto a second line when the window is too narrow for one.
 */
export default function EditorToolbar(props: EditorToolbarProps) {
  const { title, map, side, saving, savedFlash, onDelete, drawerOpen } = props
  const sideChip = SIDE_CHIPS[side]

  return (
    <div className="min-h-12 flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 rounded-xl border border-bg-elevated bg-bg-card min-w-0">
      <div className="flex items-center gap-2 min-w-0 flex-1 basis-64">
        <Link
          to="/plays"
          aria-label="Back to the Strategizer"
          title="Back to the Strategizer"
          className="text-text-secondary hover:text-val-cyan transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <button
          type="button"
          onClick={props.onToggleRail}
          aria-pressed={props.railOpen}
          aria-label={props.railOpen ? 'Hide the map and steps panel' : 'Show the map and steps panel'}
          title={props.railOpen ? 'Hide the map and steps panel' : 'Show the map and steps panel'}
          className={`${iconButton} shrink-0 ${props.railOpen ? 'text-val-cyan' : ''}`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <input
          value={title}
          onChange={e => props.onTitle(e.target.value)}
          onFocus={e => e.target.select()}
          aria-label="Strat title"
          className="font-heading text-lg font-bold bg-transparent border-b border-transparent focus:border-val-cyan outline-none min-w-0 flex-1 max-w-md truncate"
        />
        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
          {map && <span className={`${chip} text-text-secondary bg-bg-elevated/60 border-bg-elevated`}>{map}</span>}
          <span className={`${chip} ${sideChip.className}`}>{sideChip.label}</span>
        </div>
        <SaveState saving={saving} unsaved={props.unsaved === true} savedAt={props.savedAt} />
        {props.origin && (
          <Link
            to={props.origin.to}
            title={props.origin.title}
            onClick={e => {
              if (props.unsaved && !window.confirm('Leave this strat without saving it?')) e.preventDefault()
            }}
            className="flex items-center gap-1 shrink-0 px-2 py-1 rounded-md text-xs font-medium text-val-cyan border border-val-cyan/25 bg-val-cyan/10 hover:bg-val-cyan/20 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {props.origin.label}
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1 ml-auto">
        <button type="button" onClick={props.onUndo} disabled={!props.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" className={iconButton}>
          <Undo2 className="w-4 h-4" />
        </button>
        <button type="button" onClick={props.onRedo} disabled={!props.canRedo} aria-label="Redo" title="Redo (Ctrl+Y)" className={iconButton}>
          <Redo2 className="w-4 h-4" />
        </button>
        {rule}
        <div role="group" aria-label="Layout" className="flex items-center gap-0.5">
          <button type="button" onClick={() => props.onLayout('analyst')} aria-pressed={props.layout === 'analyst'} aria-label="Analyst layout" title="Analyst layout" className={toggle(props.layout === 'analyst')}>
            <LayoutDashboard className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => props.onLayout('study')} aria-pressed={props.layout === 'study'} aria-label="Study layout" title="Study layout: the guide beside the board" className={toggle(props.layout === 'study')}>
            <GraduationCap className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={props.onTheatre} aria-label="Theatre mode" title="Theatre mode (F)" className={toggle(false)}>
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        {rule}
        {props.onOpenReplay && (
          <button
            type="button"
            onClick={props.onOpenReplay}
            disabled={props.openingReplay}
            title="Open the match this strat was captured from"
            className={`${toggle(false)} disabled:opacity-50 disabled:pointer-events-none`}
          >
            {props.openingReplay ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">Open replay</span>
          </button>
        )}
        <button
          type="button"
          onClick={props.onToggleCallouts}
          aria-pressed={props.showCallouts}
          title="Show callout names"
          className={toggle(props.showCallouts)}
        >
          <Tag className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Callouts</span>
        </button>
        <button
          type="button"
          onClick={props.onToggleNames}
          aria-pressed={props.showNames}
          title="Show player names under the agents"
          className={toggle(props.showNames)}
        >
          <UserRound className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Names</span>
        </button>
        {props.onToggleKit && (
          <button
            type="button"
            onClick={props.onToggleKit}
            aria-pressed={props.showKit === true}
            title="Show what each agent has left: dim when spent, a glow when it comes back"
            className={toggle(props.showKit === true)}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Abilities</span>
          </button>
        )}
        <button
          type="button"
          onClick={props.onToggleControl}
          aria-pressed={props.showControl}
          title="Show who holds which part of the map"
          className={toggle(props.showControl)}
        >
          <Layers className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Control</span>
        </button>
        <SizePicker sizes={props.sizes} onSizes={props.onSizes} buttonClass={toggle(false)} />
        <SkinPicker skin={props.skin} onPick={props.onSkin} buttonClass={toggle(false)} />
        {props.layout === 'analyst' && (
          <>
            {rule}
            <button
              type="button"
              onClick={props.onTogglePlaybook}
              aria-pressed={props.playbookOpen}
              title={props.playbookOpen ? 'Hide the playbook' : 'Show the playbook'}
              className={toggle(props.playbookOpen)}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Playbook</span>
            </button>
            <button
              type="button"
              onClick={props.onToggleDrawer}
              aria-pressed={drawerOpen}
              title={`${drawerOpen ? 'Hide' : 'Show'} the ${props.drawerLabel.toLowerCase()} panel`}
              className={toggle(drawerOpen)}
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span>{props.drawerLabel}</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={props.onSave}
          disabled={!props.canSave || saving}
          className="ml-1 flex items-center gap-1.5 px-3 py-1 bg-val-cyan/10 text-val-cyan border border-val-cyan/50 rounded-lg hover:bg-val-cyan/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {savedFlash && !saving ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          <span className="font-heading font-bold text-base leading-tight">{saving ? 'Saving…' : savedFlash ? 'Saved' : 'Save'}</span>
        </button>
        {onDelete && <OverflowMenu onDelete={onDelete} />}
      </div>
    </div>
  )
}

/** "…" with Delete inside; the delete asks once more before it runs. */
function OverflowMenu({ onDelete }: { onDelete(): Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // A click anywhere else closes the menu.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) {
        setOpen(false)
        setConfirming(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const confirmDelete = async () => {
    setDeleting(true)
    // On success the page navigates away; only a failure comes back here.
    if (!(await onDelete())) {
      setDeleting(false)
      setConfirming(false)
      setOpen(false)
    }
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen(o => !o)
          setConfirming(false)
        }}
        aria-label="More"
        aria-expanded={open}
        title="More"
        className={iconButton}
      >
        <Ellipsis className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 w-52 rounded-xl border border-bg-elevated bg-bg-card shadow-xl p-1">
          {confirming ? (
            <div className="px-2 py-1.5 space-y-2">
              <p className="text-sm text-text-secondary">Delete this strat?</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={deleting}
                  className="px-2 py-1 rounded-md text-xs text-val-red border border-val-red/25 bg-val-red/10 hover:bg-val-red/20 disabled:opacity-40"
                >
                  {deleting ? 'Deleting…' : 'Yes, delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={deleting}
                  className="px-2 py-1 rounded-md text-xs text-text-muted hover:text-text-secondary"
                >
                  No
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-text-secondary hover:text-val-red hover:bg-bg-elevated/60 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Delete strat
            </button>
          )}
        </div>
      )}
    </div>
  )
}
