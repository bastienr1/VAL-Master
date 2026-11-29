import { useEffect, useRef, useState } from 'react'
import { Copy, EllipsisVertical, Eraser, Pause, Play, Plus, Trash2, X } from 'lucide-react'
import ArtSlot from '../ArtSlot'
import PicturePicker from '../lineups/PicturePicker'
import { mapSlotKey } from '../../lib/artSlots'
import type { GameMap } from '../../lib/gameContent'
import type { PlayStep } from '../../lib/playDoc'
import type { PlaySide } from '../../lib/types'

interface EditorRailProps {
  mapNames: string[]
  map: string
  onMap(map: string): void
  /** The registry's map of that name, for its thumbnail; undefined when it does not know it. */
  mapOf(name: string): GameMap | undefined
  side: PlaySide
  onSide(side: PlaySide): void
  steps: PlayStep[]
  stepIndex: number
  onPickStep(index: number): void
  /** A new step after that one, starting from its positions. */
  onAddStep(index: number): void
  /** Already confirmed by the rail when the step had elements. */
  onRemoveStep(index: number): void
  playing: boolean
  onTogglePlay(): void
  speedMs: number
  onSpeed(ms: number): void
  /** The active step's name, as typed. */
  onStepName(name: string): void
  /** Everything drawn on that step, off. */
  onClearStep(index: number): void
  /** Already confirmed by the rail. */
  onClearAll(): void
  /** Hides the panel; the header's button brings it back. */
  onClose(): void
}

/** Most steps a play holds (docs/plays-editor-v2.md §3). */
const MAX_STEPS = 10
const SPEED_MIN = 500
const SPEED_MAX = 3000
/** The step menu's width, px: it is placed by hand, beside its button. */
const MENU_WIDTH = 184
/** Room the menu needs under its button before it is moved up, px. */
const MENU_HEIGHT = 190

const SIDES: { value: PlaySide; label: string; on: string }[] = [
  { value: 'attack', label: 'Attack', on: 'bg-val-red/20 text-text-primary ring-1 ring-inset ring-val-red/70' },
  { value: 'defense', label: 'Defense', on: 'bg-val-cyan/15 text-text-primary ring-1 ring-inset ring-val-cyan/70' },
]

const panel = 'bg-bg-card border border-bg-elevated rounded-xl'
const label = 'text-[11px] uppercase tracking-wider font-semibold text-text-secondary'
const menuItem =
  'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left text-text-secondary hover:text-text-primary hover:bg-bg-elevated/70 transition-colors disabled:opacity-35 disabled:pointer-events-none'

/**
 * The editor's left panel (docs/plays-editor-v2.md §2.1, laid out as §2.33):
 * the map with its picture and the side on one card; on another the steps,
 * as numbered chips with playback and as a list of names. Each step's ⋮ menu
 * holds what is done to a step: add one after it, remove it, clear it, or
 * clear the whole strat. Under `lg` the cards sit above the canvas.
 */
export default function EditorRail(props: EditorRailProps) {
  const { map, mapNames, side, steps, stepIndex, playing, speedMs } = props
  // A saved play on a map the registry no longer lists keeps its own name in the picker.
  const options = map && !mapNames.includes(map) ? [map, ...mapNames] : mapNames
  /** The step whose menu is open, and where its button put it. */
  const [menu, setMenu] = useState<{ index: number; top: number; left: number } | null>(null)
  const menuBox = useRef<HTMLDivElement>(null)

  // A press outside, Escape, a scroll or a resize closes the menu: it is placed by hand and would be left behind.
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      if (menuBox.current?.contains(target) || target?.closest('[data-step-menu-button]')) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [menu])

  const removeStep = (index: number) => {
    const step = steps[index]
    if (!step || steps.length <= 1) return
    if (step.elements.length > 0 && !window.confirm(`Remove step ${index + 1} (${step.name}) and what is drawn on it?`)) return
    props.onRemoveStep(index)
  }

  const clearAll = () => {
    if (window.confirm('Clear everything drawn on every step?')) props.onClearAll()
  }

  /** Beside the button, as far right as the window allows, and above it when the window ends first. */
  const toggleMenu = (index: number, button: HTMLElement) => {
    if (menu?.index === index) {
      setMenu(null)
      return
    }
    const at = button.getBoundingClientRect()
    setMenu({
      index,
      left: Math.max(8, Math.min(at.right + 8, window.innerWidth - MENU_WIDTH - 8)),
      top: Math.max(8, Math.min(at.top, window.innerHeight - MENU_HEIGHT - 8)),
    })
  }

  /** A menu choice: the menu closes, then the choice runs (a confirm box would otherwise sit over an open menu). */
  const choose = (run: () => void) => () => {
    setMenu(null)
    run()
  }

  const menuStep = menu ? steps[menu.index] : undefined

  return (
    <div className="flex flex-col gap-2 p-2 lg:p-0 lg:h-full lg:overflow-y-auto [scrollbar-width:thin] [scrollbar-color:var(--color-bg-elevated)_transparent]">
      <section className={`${panel} relative p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 lg:block lg:space-y-3`} aria-label="Map and side">
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Hide this panel"
          title="Hide this panel"
          className="absolute top-2 right-2 p-0.5 rounded text-text-muted hover:text-text-primary transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
        <PicturePicker
          label="Map"
          value={map}
          onPick={props.onMap}
          options={options.map(name => {
            const known = props.mapOf(name)
            return {
              value: name,
              label: name,
              picture: known ? (
                <ArtSlot slotKey={mapSlotKey(known.uuid)} apiDefault={known.listViewIconTall} scrim="bottom" defaultOverlay={0} className="w-full h-full" />
              ) : (
                <span className="w-full h-full flex items-center justify-center text-[10px] text-text-muted">{name.slice(0, 2)}</span>
              ),
            }
          })}
        />
        <div>
          <div className={`${label} mb-1`}>Side</div>
          <div role="group" aria-label="Side" className="grid grid-cols-2 gap-1 rounded-lg border border-bg-elevated bg-bg-primary p-0.5">
            {SIDES.map(s => (
              <button
                key={s.value}
                type="button"
                onClick={() => props.onSide(s.value)}
                aria-pressed={side === s.value}
                className={`py-1.5 rounded-md font-heading font-semibold text-base leading-tight transition-colors ${
                  side === s.value ? s.on : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className={`${panel} p-3 space-y-2.5`} aria-label="Steps">
        <div className="flex items-center gap-2">
          <div className={`${label} flex-1`}>Steps</div>
          <input
            type="range"
            min={SPEED_MIN}
            max={SPEED_MAX}
            step={100}
            value={speedMs}
            onChange={e => props.onSpeed(Number(e.target.value))}
            aria-label="Seconds per step"
            title={`${(speedMs / 1000).toFixed(1)} s per step`}
            className="w-16 accent-val-cyan"
          />
          <button
            type="button"
            onClick={props.onTogglePlay}
            disabled={steps.length < 2}
            aria-label={playing ? 'Pause' : 'Play the steps'}
            title={playing ? 'Pause (Space)' : 'Play the steps (Space)'}
            className={`shrink-0 w-7 h-7 rounded-md flex items-center justify-center border transition-colors disabled:opacity-30 disabled:pointer-events-none ${
              playing ? 'bg-val-cyan/15 text-val-cyan border-val-cyan/40' : 'border-bg-elevated text-text-secondary hover:text-val-cyan hover:border-val-cyan/40'
            }`}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="grid grid-cols-6 gap-1">
          {steps.map((step, i) => (
            <div key={step.id} className="relative group">
              <button
                type="button"
                onClick={() => props.onPickStep(i)}
                onContextMenu={e => {
                  e.preventDefault()
                  removeStep(i)
                }}
                aria-current={i === stepIndex ? 'step' : undefined}
                aria-label={`Step ${i + 1}: ${step.name}`}
                title={step.name}
                className={`w-full h-7 rounded-md font-stats text-xs font-semibold tabular-nums transition-colors ${
                  i === stepIndex
                    ? 'bg-val-cyan text-bg-primary'
                    : 'bg-bg-elevated/60 text-text-secondary hover:text-text-primary hover:bg-bg-elevated'
                }`}
              >
                {i + 1}
              </button>
              {i !== stepIndex && steps.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeStep(i)}
                  aria-label={`Remove step ${i + 1}`}
                  title={`Remove step ${i + 1}`}
                  className="absolute -top-1 -right-1 hidden group-hover:flex items-center justify-center w-3.5 h-3.5 rounded-full bg-bg-primary border border-bg-elevated text-text-muted hover:text-val-red"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          ))}
          {steps.length < MAX_STEPS && (
            <button
              type="button"
              onClick={() => props.onAddStep(stepIndex)}
              aria-label="Add a step"
              title="Add a step (copies this one)"
              className="h-7 rounded-md border border-dashed border-bg-elevated text-text-muted hover:text-val-cyan hover:border-val-cyan/50 flex items-center justify-center transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <ol className="space-y-1 max-h-44 overflow-y-auto lg:max-h-none lg:overflow-visible [scrollbar-width:thin] [scrollbar-color:var(--color-bg-elevated)_transparent]">
          {steps.map((step, i) => {
            const on = i === stepIndex
            return (
              <li
                key={step.id}
                className={`flex items-center rounded-lg border transition-colors ${
                  on ? 'bg-val-cyan/10 border-val-cyan/70 ring-1 ring-val-cyan/30' : 'bg-bg-primary/40 border-bg-elevated hover:border-val-cyan/30'
                }`}
              >
                {on ? (
                  <label className="min-w-0 flex-1 flex items-center gap-1.5 pl-2.5 py-1.5">
                    <span className="shrink-0 font-stats text-xs text-val-cyan tabular-nums">{i + 1}.</span>
                    <input
                      value={step.name}
                      onChange={e => props.onStepName(e.target.value)}
                      aria-label="Step name"
                      placeholder={`Step ${i + 1}`}
                      className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none border-b border-transparent focus:border-val-cyan/60 placeholder:text-text-muted"
                    />
                  </label>
                ) : (
                  <button type="button" onClick={() => props.onPickStep(i)} className="min-w-0 flex-1 flex items-center gap-1.5 pl-2.5 py-1.5 text-left">
                    <span className="shrink-0 font-stats text-xs text-text-muted tabular-nums">{i + 1}.</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-text-secondary">{step.name || `Step ${i + 1}`}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-step-menu-button
                  onClick={e => toggleMenu(i, e.currentTarget)}
                  aria-label={`Step ${i + 1} menu`}
                  aria-haspopup="menu"
                  aria-expanded={menu?.index === i}
                  title="Add after, remove, clear"
                  className={`shrink-0 w-7 h-8 flex items-center justify-center rounded-md transition-colors ${
                    menu?.index === i ? 'text-val-cyan' : on ? 'text-text-secondary hover:text-text-primary' : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  <EllipsisVertical className="w-4 h-4" />
                </button>
              </li>
            )
          })}
        </ol>

        {steps.length < MAX_STEPS && (
          <button
            type="button"
            onClick={() => props.onAddStep(stepIndex)}
            title="Add a step (copies this one)"
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-dashed border-bg-elevated text-sm text-text-muted hover:text-val-cyan hover:border-val-cyan/50 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add step
          </button>
        )}
      </section>

      {menu && menuStep && (
        <div
          ref={menuBox}
          role="menu"
          aria-label={`Step ${menu.index + 1}: ${menuStep.name}`}
          style={{ top: menu.top, left: menu.left, width: MENU_WIDTH }}
          className="fixed z-40 rounded-xl border border-bg-elevated bg-bg-card shadow-xl p-1.5"
        >
          <div className={`${label} px-2 pt-1 pb-1`}>Step {menu.index + 1}</div>
          <button
            type="button"
            role="menuitem"
            disabled={steps.length >= MAX_STEPS}
            onClick={choose(() => props.onAddStep(menu.index))}
            title="A new step after this one, starting from its positions"
            className={menuItem}
          >
            <Copy className="w-4 h-4" />
            Add a step after
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={steps.length <= 1}
            onClick={choose(() => removeStep(menu.index))}
            className={`${menuItem} hover:text-val-red`}
          >
            <Trash2 className="w-4 h-4" />
            Remove step
          </button>
          <div className={`${label} px-2 pt-2.5 pb-1 mt-1 border-t border-bg-elevated`}>Clear</div>
          <button
            type="button"
            role="menuitem"
            disabled={menuStep.elements.length === 0}
            onClick={choose(() => props.onClearStep(menu.index))}
            title="Take everything drawn off this step"
            className={menuItem}
          >
            <Eraser className="w-4 h-4" />
            This step
          </button>
          <button type="button" role="menuitem" onClick={choose(clearAll)} title="Take everything drawn off every step" className={`${menuItem} hover:text-val-red`}>
            <Eraser className="w-4 h-4" />
            Everything
          </button>
        </div>
      )}
    </div>
  )
}
