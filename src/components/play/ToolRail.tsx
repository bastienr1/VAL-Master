import type { Tool } from '../PlayCanvas'
import { TOOLS, toolTitle } from './tools'

interface ToolRailProps {
  tool: Tool
  onTool(tool: Tool): void
  /** A replay is on screen: T and G are its notes', so Text and Callout grid have no key. */
  inReplay: boolean
  className?: string
}

/** Where the drawing tools end and the markers (spike, enemy, pin) begin: a rule is drawn before this one. */
const FIRST_MARKER: Tool = 'spike'

/**
 * The canvas tools as a column over the map's left edge
 * (docs/plays-editor-v2.md §2.33), in the editor and in Theatre mode alike:
 * select, pen, arrow, text, callout grid and eraser, then the markers.
 */
export default function ToolRail({ tool, onTool, inReplay, className = '' }: ToolRailProps) {
  return (
    <nav aria-label="Tools" className={`flex flex-col gap-0.5 p-1 rounded-xl border border-bg-elevated bg-bg-secondary/90 backdrop-blur-sm ${className}`}>
      {TOOLS.map(({ tool: t, name, key, Icon }) => (
        <div key={t} className="contents">
          {t === FIRST_MARKER && <span aria-hidden="true" className="mx-1.5 my-0.5 h-px bg-bg-elevated" />}
          <button
            type="button"
            onClick={() => onTool(t)}
            aria-pressed={tool === t}
            aria-label={name}
            title={toolTitle(name, key, inReplay)}
            className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
              tool === t ? 'bg-val-cyan text-bg-primary' : 'text-text-secondary hover:text-text-primary hover:bg-bg-elevated/60'
            }`}
          >
            <Icon className="w-4 h-4" />
          </button>
        </div>
      ))}
    </nav>
  )
}
