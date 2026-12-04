import { supabase } from './supabase'
import { fetchRecentMatches } from './henrik'
import { SYNCED_QUEUES } from './matchModes'
import type { PlayerConfig } from './profile'

/** Fired on window after a sync writes new rows, so open pages can reload. */
export const MATCHES_SYNCED_EVENT = 'val-master:matches-synced'

/**
 * Pulls the player's latest competitive and Unrated matches from Henrik and
 * upserts them. Lifted out of Match Library so the top-nav Load Latest button
 * can run it from any page.
 *
 * One request per queue. A queue that fails does not cost the other its
 * matches; the sync only fails when every queue did.
 */
export async function loadLatestMatches(player: PlayerConfig): Promise<void> {
  const fetched = await Promise.allSettled(SYNCED_QUEUES.map(queue => fetchRecentMatches(player, 5, queue)))
  const failed = fetched.filter(queue => queue.status === 'rejected')
  if (failed.length === fetched.length) throw failed[0].reason
  for (const queue of failed) console.warn('[loadLatest] one queue failed to sync', queue.reason)
  const results = fetched.flatMap(queue => (queue.status === 'fulfilled' ? queue.value : []))
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  for (const r of results) {
    await supabase
      .from('matches')
      .upsert({ ...r.match, user_id: user.id }, { onConflict: 'match_id' })
  }
  window.dispatchEvent(new Event(MATCHES_SYNCED_EVENT))
}
