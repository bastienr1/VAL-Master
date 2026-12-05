/**
 * Line-up flashcards (docs/lineups-flashcards.md): a refresher deck. Each
 * line-up is one card: the front names it and asks how it is thrown, the back
 * shows its pictures, recipe and note. "Knew it" moves on; "Again" puts the
 * card back at the end of the deck. Nothing is stored: a session lasts as
 * long as the page.
 *
 * Pure, so `node --test` runs it.
 */

import {
  CLICK_LABELS,
  MOVEMENT_LABELS,
  STANCE_LABELS,
  parsePurposeFilter,
  type Lineup,
  type LineupSide,
  type PurposeFilter,
} from './lineupModel.ts'
import { SLOT_ORDER } from './agentAbilities.ts'

/** Which line-ups make the deck. Every field narrows; null is all. */
export interface DeckFilter {
  map: string | null
  agent: string | null
  side: LineupSide | null
  purpose: PurposeFilter | null
  /** One line-up alone, from its card on the board: the other fields are ignored. */
  id: string | null
}

export const NO_FILTER: DeckFilter = { map: null, agent: null, side: null, purpose: null, id: null }

const SIDES: readonly LineupSide[] = ['attack', 'defense']

/** The filter an address asks for. */
export function parseDeckFilter(params: { get(key: string): string | null }): DeckFilter {
  const text = (key: string) => params.get(key)?.trim() || null
  const side = text('side')
  return {
    map: text('map'),
    agent: text('agent'),
    side: SIDES.includes(side as LineupSide) ? (side as LineupSide) : null,
    purpose: parsePurposeFilter(params.get('purpose')),
    id: text('id'),
  }
}

/** The address of the deck for a filter. */
export function flashcardsLink(filter: Partial<DeckFilter> = {}): string {
  const query = new URLSearchParams()
  if (filter.id) query.set('id', filter.id)
  else {
    if (filter.map) query.set('map', filter.map)
    if (filter.agent) query.set('agent', filter.agent)
    if (filter.side) query.set('side', filter.side)
    if (filter.purpose) query.set('purpose', filter.purpose)
  }
  const text = query.toString()
  return `/plays/lineups/flashcards${text ? `?${text}` : ''}`
}

const slotRank = (slot: string) => {
  const i = (SLOT_ORDER as readonly string[]).indexOf(slot)
  return i === -1 ? SLOT_ORDER.length : i
}

/** The line-ups the filter keeps, in the library's order: map, agent, side, ability (C Q E X), title. */
export function deckLineups<T extends Pick<Lineup, 'id' | 'map' | 'agent' | 'side' | 'slot' | 'purpose' | 'title'>>(rows: readonly T[], filter: DeckFilter): T[] {
  if (filter.id) return rows.filter(row => row.id === filter.id)
  return rows
    .filter(row =>
      (!filter.map || row.map === filter.map) &&
      (!filter.agent || row.agent === filter.agent) &&
      (!filter.side || row.side === filter.side) &&
      (filter.purpose === null || (filter.purpose === 'none' ? row.purpose === null : row.purpose === filter.purpose)),
    )
    .sort(
      (a, b) =>
        a.map.localeCompare(b.map) ||
        a.agent.localeCompare(b.agent) ||
        SIDES.indexOf(a.side) - SIDES.indexOf(b.side) ||
        slotRank(a.slot) - slotRank(b.slot) ||
        a.title.localeCompare(b.title),
    )
}

/** A small seeded generator (mulberry32), so a shuffle can be tested. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `ids` shuffled by `seed` (Fisher–Yates). */
export function shuffled(ids: readonly string[], seed: number): string[] {
  const next = random(seed)
  const out = [...ids]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** A run through the deck. */
export interface Session {
  /** The cards still to go, the one shown first. */
  queue: string[]
  /** How many cards the deck started with. */
  total: number
  /** Answered "Again" at least once. */
  missed: string[]
  /** Answered "Knew it", in order. */
  known: string[]
}

export function startSession(ids: readonly string[]): Session {
  return { queue: [...ids], total: ids.length, missed: [], known: [] }
}

/**
 * The shown card answered: "Knew it" takes it out of the deck; "Again" puts
 * it back at the end (at once, when it is the last one left).
 */
export function answer(session: Session, knew: boolean): Session {
  const [shown, ...rest] = session.queue
  if (shown === undefined) return session
  if (knew) return { ...session, queue: rest, known: [...session.known, shown] }
  return {
    ...session,
    queue: [...rest, shown],
    missed: session.missed.includes(shown) ? session.missed : [...session.missed, shown],
  }
}

export const finished = (session: Session) => session.queue.length === 0

/** How the run went: known the first time, and the ones that took more than one go. */
export function summary(session: Session): { total: number; firstTime: number; missed: string[] } {
  return { total: session.total, firstTime: session.known.filter(id => !session.missed.includes(id)).length, missed: session.missed }
}

/** One part of the recipe on the back: what it is, and what it is for this line-up (null: not written). */
export interface RecipePart {
  label: string
  value: string | null
}

/** The recipe, part by part, every part shown so a missing one can be filled in on the board. */
export function recipeParts(lineup: Pick<Lineup, 'stance' | 'movement' | 'click' | 'charge' | 'bounces'>): RecipePart[] {
  return [
    { label: 'Stance', value: lineup.stance ? STANCE_LABELS[lineup.stance] : null },
    { label: 'Movement', value: lineup.movement ? MOVEMENT_LABELS[lineup.movement] : null },
    { label: 'Click', value: lineup.click ? CLICK_LABELS[lineup.click] : null },
    { label: 'Charge', value: lineup.charge === null ? null : `${lineup.charge} ${lineup.charge === 1 ? 'bar' : 'bars'}` },
    { label: 'Bounces', value: lineup.bounces === null ? null : lineup.bounces === 0 ? 'No bounce' : String(lineup.bounces) },
  ]
}
