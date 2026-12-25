import { supabase } from './supabase'

/**
 * Henrik through our own server (`api/henrik.ts`), which holds the key. Needs a
 * signed-in user; a signed-out caller gets the function's 401.
 */
async function henrikFetch(query: Record<string, string>): Promise<Response> {
  const { data: { session } } = await supabase.auth.getSession()
  return fetch(`/api/henrik?${new URLSearchParams(query)}`, {
    headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
  })
}

/** One match in full (Henrik v2). */
export const henrikMatch = (id: string) => henrikFetch({ op: 'match', id })

/** A player's latest matches (Henrik v3), each with its metadata, players and teams only. */
export const henrikMatches = (player: { region: string; name: string; tag: string }, mode: string, size: number) =>
  henrikFetch({ op: 'matches', region: player.region, name: player.name, tag: player.tag, mode, size: String(size) })

/** A Riot account by name and tag (Henrik v1). */
export const henrikAccount = (name: string, tag: string) => henrikFetch({ op: 'account', name, tag })

/** Map and agent identities (Henrik v1). */
export const henrikContent = () => henrikFetch({ op: 'content' })
