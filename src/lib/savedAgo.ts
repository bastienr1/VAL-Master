/**
 * How long ago a strat was last saved, for the editor's header
 * (docs/plays-editor-v2.md §2.33): "just now", "2m ago", "3h ago", then the
 * day. `at` and `now` are epoch milliseconds; a clock that reads earlier than
 * the save counts as now.
 */
export function savedAgo(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days}d ago`
}

/** A saved row's `updated_at` as epoch milliseconds, or null when it is missing or unreadable. */
export function savedAtOf(updatedAt: string | null | undefined): number | null {
  if (!updatedAt) return null
  const at = Date.parse(updatedAt)
  return Number.isFinite(at) ? at : null
}
