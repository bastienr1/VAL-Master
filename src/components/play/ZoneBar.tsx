import { Trash2 } from 'lucide-react'
import { LINE_COLORS, parseLineColor } from '../../lib/lineupModel'

interface ZoneBarProps {
  /** The colour the next callout is filled with, `#RRGGBB`. */
  color: string
  onColor(color: string): void
  /** How many callouts have a grid on what is shown. */
  count: number
  onClear(): void
  /** A replay is playing: nothing can be picked until it is paused. */
  locked: boolean
  className?: string
}

/**
 * The Callout grid tool's colours, a column beside the tool rail
 * (docs/plays-editor-v2.md §2.40): nine swatches, the system's picker for any
 * other, and a button that takes every grid of the step off.
 */
export default function ZoneBar({ color, onColor, count, onClear, locked, className = '' }: ZoneBarProps) {
  const custom = !LINE_COLORS.some(c => c.value === color)
  const ring = (on: boolean) => (on ? 'border-text-primary scale-110' : 'border-bg-elevated hover:scale-110')
  return (
    <div
      role="group"
      aria-label="Callout grid"
      title={locked ? 'Pause the replay to pick callouts' : 'Click a callout to fill it; click it again to clear it'}
      className={`flex flex-col items-center gap-1.5 p-1.5 rounded-xl border border-bg-elevated bg-bg-secondary/90 backdrop-blur-sm ${locked ? 'opacity-50' : ''} ${className}`}
    >
      {LINE_COLORS.map(c => (
        <button
          key={c.value}
          type="button"
          aria-label={c.name}
          aria-pressed={color === c.value}
          title={c.name}
          onClick={() => onColor(c.value)}
          style={{ backgroundColor: c.value }}
          className={`w-5 h-5 rounded-full border-2 transition-transform ${ring(color === c.value)}`}
        />
      ))}
      <label
        title="Another colour"
        className={`relative w-5 h-5 rounded-full border-2 overflow-hidden cursor-pointer transition-transform ${ring(custom)}`}
        style={{ background: custom ? color : 'conic-gradient(#FF4655, #FFCA3A, #7CFF6B, #2EE6C5, #3DA5FF, #B28DFF, #FF6BD6, #FF4655)' }}
      >
        <input
          type="color"
          aria-label="Another colour"
          value={color}
          onChange={e => {
            const picked = parseLineColor(e.target.value)
            if (picked) onColor(picked)
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </label>
      <span aria-hidden="true" className="w-5 h-px bg-bg-elevated" />
      <button
        type="button"
        onClick={onClear}
        disabled={count === 0 || locked}
        aria-label="Clear every callout grid"
        title="Clear every callout grid"
        className="w-7 h-7 rounded-lg flex items-center justify-center text-text-secondary hover:text-val-red disabled:opacity-30 disabled:pointer-events-none transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
