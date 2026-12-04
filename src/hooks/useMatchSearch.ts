import { useState, useEffect, useCallback } from 'react'
import { DEATHMATCH_MODE } from '../lib/matchModes'
import { supabase } from '../lib/supabase'
import type { Match } from '../lib/types'

export function useMatchSearch() {
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        if (!cancelled) setLoading(false)
        return
      }

      // Competitive and Unrated: every pick leads to a match review, which a Deathmatch does not have.
      const { data, error } = await supabase
        .from('matches')
        .select('*')
        .eq('user_id', user.id)
        .neq('mode', DEATHMATCH_MODE)
        .order('match_date', { ascending: false })

      if (cancelled) return
      if (!error && data) setMatches(data)
      setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [])

  const filtered = useCallback((query: string): Match[] => {
    const q = query.trim().toLowerCase()
    if (!q) return matches
    return matches.filter(m => {
      const haystack = `${m.map} ${m.agent} ${m.score} ${m.mode ?? ''}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [matches])

  return { matches, filtered, loading }
}
