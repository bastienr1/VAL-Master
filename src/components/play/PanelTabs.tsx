interface PanelTabsProps<T extends string> {
  /** What the tabs choose between, for a screen reader. */
  label: string
  tabs: readonly { key: T; label: string }[]
  value: T
  onPick(key: T): void
}

/**
 * A side panel's tabs (docs/plays-editor-v2.md §2.33), in the look of the
 * Line-ups pages' own: the chosen one underlined in red on a red wash.
 */
export default function PanelTabs<T extends string>({ label, tabs, value, onPick }: PanelTabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="flex border-b border-bg-elevated">
      {tabs.map(tab => {
        const on = tab.key === value
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(tab.key)}
            className={`flex-1 -mb-px px-3 py-2 rounded-t-lg border-b-2 font-heading font-semibold text-base transition-colors ${
              on ? 'border-val-red bg-val-red/10 text-text-primary' : 'border-transparent text-text-muted hover:text-text-secondary'
            }`}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}
