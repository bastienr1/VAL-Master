/**
 * Which kind of match a `matches` row is (docs/plays-editor-v2.md §2.19).
 *
 * Every row used to be a competitive match, and most readers still want only
 * those: they filter on `mode` with `NOT_COMPETITIVE`. A Deathmatch row keeps
 * the competitive columns but means something else by them: `result` is 'W'
 * for first place, `score` is "<placement>/<players>", and the round counts,
 * ACS, KPR and DPR are 0.
 *
 * An Unrated row means what a competitive one does, column for column. It is
 * kept apart all the same (§2.19a): Home's numbers, the Playbook counts and
 * the competitive lists are about ranked play, and an Unrated match has a list
 * of its own beside them.
 *
 * Pure, no imports, so `node --test` can check it.
 */

/** `matches.mode` of a free-for-all Deathmatch. */
export const DEATHMATCH_MODE = 'Deathmatch'

/** `matches.mode` of an Unrated match, as Henrik names the queue. */
export const UNRATED_MODE = 'Unrated'

/**
 * The modes a competitive reader leaves out, as a PostgREST `in` list:
 * `.not('mode', 'in', NOT_COMPETITIVE)`.
 */
export const NOT_COMPETITIVE = `("${DEATHMATCH_MODE}","${UNRATED_MODE}")`

/** The queues Load Latest pulls from Henrik, by Henrik's `mode` parameter. */
export const SYNCED_QUEUES = ['competitive', 'unrated'] as const

export type MatchCategory = 'competitive' | 'unrated' | 'deathmatch'

export function isDeathmatchMode(mode: string | null | undefined): boolean {
  return typeof mode === 'string' && mode.trim().toLowerCase() === DEATHMATCH_MODE.toLowerCase()
}

export function isUnratedMode(mode: string | null | undefined): boolean {
  return typeof mode === 'string' && mode.trim().toLowerCase() === UNRATED_MODE.toLowerCase()
}

/** Anything neither a Deathmatch nor Unrated counts as competitive, a row with no mode included. */
export function matchCategory(mode: string | null | undefined): MatchCategory {
  if (isDeathmatchMode(mode)) return 'deathmatch'
  return isUnratedMode(mode) ? 'unrated' : 'competitive'
}

/** The word a match carries wherever it is shown outside its own list: "Unrated", or null for a competitive match. */
export function queueTag(mode: string | null | undefined): string | null {
  return isUnratedMode(mode) ? UNRATED_MODE : null
}

/** A Deathmatch row's score, "1/12": where the player placed, of how many. Null for any other form. */
export function deathmatchPlacement(score: string): { place: number; players: number } | null {
  const parts = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(score ?? '')
  if (!parts) return null
  const place = Number(parts[1])
  const players = Number(parts[2])
  if (place < 1 || players < 1 || place > players) return null
  return { place, players }
}

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st. */
export function ordinal(n: number): string {
  const tens = Math.abs(n) % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[Math.abs(n) % 10] ?? 'th'
  return `${n}${suffix}`
}

/** "1st of 12" for a Deathmatch score; null when the score is not a placement. */
export function placementLabel(score: string): string | null {
  const placement = deathmatchPlacement(score)
  return placement ? `${ordinal(placement.place)} of ${placement.players}` : null
}
