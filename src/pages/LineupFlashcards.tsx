import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Image as ImageIcon, RotateCcw, Shuffle } from 'lucide-react'
import EmptyLine from '../components/EmptyLine'
import LineupsHeader from '../components/lineups/LineupsHeader'
import PurposeChips from '../components/PurposeChips'
import AgentIcon from '../components/play/AgentIcon'
import { useGameContent } from '../hooks/useGameContent'
import { useResource } from '../hooks/useResource'
import { SLOT_KEYS } from '../lib/agentAbilities'
import {
  answer,
  deckLineups,
  finished,
  flashcardsLink,
  parseDeckFilter,
  recipeParts,
  shuffled,
  startSession,
  summary,
  type DeckFilter,
  type Session,
} from '../lib/lineupFlashcards'
import { IMAGE_SLOT_LABELS, PURPOSE_LABELS, boardLink, imageColumn, libraryLink, type Lineup, type LineupImageSlot, type LineupSide } from '../lib/lineupModel'
import { lineupImageUrl, lineupsResource } from '../lib/lineups'

const SIDE_LABELS: Record<LineupSide, string> = { attack: 'Attack', defense: 'Defense' }
const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`

const select = 'bg-bg-card border border-bg-elevated rounded-lg px-2.5 py-1.5 text-sm text-text-primary outline-none focus:border-val-cyan/60'
const chip = (on: boolean) =>
  `px-2.5 py-1 rounded-md text-xs border transition-colors ${
    on ? 'bg-val-cyan/15 text-val-cyan border-val-cyan/40' : 'bg-bg-card text-text-secondary border-bg-elevated hover:border-val-cyan/30 hover:text-text-primary'
  }`
const button = 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors'

/** The ability as the registry names it, with its key and icon. */
interface AbilityInfo {
  name: string
  icon: string | null
  key: string
}

/** Typing in a field is not a card shortcut. */
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** A line-up's picture for one slot, or a dashed box saying it is missing. `zoom` opens it full size. */
function Picture({ lineup, slot, zoom = true, className = '' }: { lineup: Lineup; slot: LineupImageSlot; zoom?: boolean; className?: string }) {
  const path = lineup[imageColumn(slot)]
  const { title, hint } = IMAGE_SLOT_LABELS[slot]
  if (!path) {
    return (
      <div className={`w-full aspect-video rounded-lg border border-dashed border-bg-elevated bg-bg-primary/40 flex flex-col items-center justify-center gap-1 text-text-muted ${className}`}>
        <ImageIcon className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
        <span className="text-[11px]">No {title} picture</span>
      </div>
    )
  }
  const img = <img src={lineupImageUrl(path)} alt={`${title}: ${hint}`} className="w-full h-full object-cover" />
  return zoom ? (
    <a href={lineupImageUrl(path)} target="_blank" rel="noreferrer" title={`${title}: open full size`} className={`block aspect-video overflow-hidden rounded-lg border border-bg-elevated hover:border-val-cyan/50 transition-colors ${className}`}>
      {img}
    </a>
  ) : (
    <div className={`aspect-video overflow-hidden ${className}`}>{img}</div>
  )
}

/** The ability as a chip: its icon with the agent's, its name, its key. */
function AbilityChip({ lineup, ability, onImage = false }: { lineup: Lineup; ability: AbilityInfo; onImage?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-lg pl-1 pr-2.5 py-1 ${onImage ? 'bg-bg-primary/80 backdrop-blur-sm' : 'bg-bg-elevated/70'}`}>
      <span className={`relative shrink-0 rounded-md bg-bg-elevated flex items-center justify-center ${onImage ? 'w-11 h-11' : 'w-8 h-8'}`}>
        {ability.icon ? <img src={ability.icon} alt="" className={onImage ? 'w-7 h-7 object-contain' : 'w-5 h-5 object-contain'} /> : <span className="text-xs font-semibold text-text-secondary">{ability.key}</span>}
        <span className="absolute -bottom-1 -right-1">
          <AgentIcon name={lineup.agent} size={onImage ? 20 : 16} />
        </span>
      </span>
      <span className="leading-tight">
        <span className={`block font-heading font-bold text-val-cyan ${onImage ? 'text-lg' : 'text-sm'}`}>
          {ability.name} <span className="font-stats text-[11px] font-normal text-text-muted">{ability.key}</span>
        </span>
        <span className={`block text-text-muted ${onImage ? 'text-xs' : 'text-[11px]'}`}>{lineup.agent}</span>
      </span>
    </span>
  )
}

/** A step of the answer: a number and what it is. */
function Step({ n, title, extra }: { n: number; title: string; extra?: string | null }) {
  return (
    <div className="h-6 flex items-center gap-2">
      <span className="w-5 h-5 rounded-full bg-val-cyan/15 text-val-cyan font-stats text-[11px] flex items-center justify-center">{n}</span>
      <span className="text-[11px] uppercase tracking-widest text-text-secondary">{title}</span>
      {extra && <span className="text-sm font-semibold text-text-primary truncate">{extra}</span>}
    </div>
  )
}

/**
 * One line-up as a card. The front is where it lands: the Result picture
 * filling the card, the ability and the place over it, the name at its foot.
 * The back is how to get it there, in order: 1 where to stand, 2 where to
 * aim, 3 how to throw it (an unwritten part says so), then the note.
 */
function Flashcard({ lineup, ability, flipped, onFlip }: { lineup: Lineup; ability: AbilityInfo; flipped: boolean; onFlip(): void }) {
  const place = `${lineup.map} · ${SIDE_LABELS[lineup.side]}`
  const purpose = lineup.purpose ? PURPOSE_LABELS[lineup.purpose] : null
  const hasResult = !!lineup.result_image

  if (!flipped) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onFlip}
        onKeyDown={e => {
          if (e.key === 'Enter') onFlip()
        }}
        aria-label={`${lineup.title}, ${ability.name}: show where to stand and aim`}
        className="group w-full cursor-pointer overflow-hidden rounded-2xl border border-bg-elevated bg-bg-card hover:border-val-cyan/40 transition-colors outline-none focus-visible:border-val-cyan"
      >
        <div className="relative aspect-[4/3] sm:aspect-video bg-bg-primary">
          {hasResult ? (
            <img src={lineupImageUrl(lineup.result_image as string)} alt="Result: where it lands" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]" />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-text-muted">
              <ImageIcon className="w-7 h-7" strokeWidth={1.25} aria-hidden="true" />
              <span className="text-xs">No Result picture</span>
            </div>
          )}
          {/* Scrims so the chips and the name read on any picture. */}
          <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-bg-primary/70 to-transparent" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-bg-card via-bg-card/70 to-transparent" aria-hidden="true" />

          <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2">
            <AbilityChip lineup={lineup} ability={ability} onImage />
            <div className="flex flex-col items-end gap-1">
              <span className="px-2 py-0.5 rounded-md bg-bg-primary/80 backdrop-blur-sm text-[11px] text-text-secondary">{place}</span>
              {purpose && <span className="px-2 py-0.5 rounded-md bg-val-red/80 text-[11px] font-semibold text-white">{purpose}</span>}
            </div>
          </div>

          <div className="absolute inset-x-0 bottom-0 px-4 sm:px-5 pb-4">
            <div className="text-[10px] uppercase tracking-[0.2em] text-val-cyan">Lands here</div>
            <h2 className="font-display italic font-extrabold uppercase text-2xl sm:text-4xl leading-none tracking-wide text-text-primary drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]">{lineup.title}</h2>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-t border-bg-elevated">
          <p className="text-sm sm:text-base text-text-secondary">Where do you stand, and where do you aim?</p>
          <span className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-val-cyan/10 text-val-cyan border border-val-cyan/25 text-sm font-semibold group-hover:bg-val-cyan/20 transition-colors">
            Show <kbd className="font-stats text-[11px] opacity-70">Space</kbd>
          </span>
        </div>
      </div>
    )
  }

  const parts = recipeParts(lineup)
  return (
    <div className="overflow-hidden rounded-2xl border border-val-cyan/30 bg-bg-card">
      {/* The question again, small: what was on the front. */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-bg-elevated bg-bg-primary/30">
        {hasResult && <Picture lineup={lineup} slot="result" zoom={false} className="w-24 shrink-0 rounded-md border border-bg-elevated" />}
        <div className="min-w-[9rem] flex-1">
          <h2 className="font-heading font-bold text-lg leading-tight line-clamp-2">{lineup.title}</h2>
          <div className="text-xs text-text-muted truncate">
            {place}
            {purpose ? ` · ${purpose}` : ''}
          </div>
        </div>
        <AbilityChip lineup={lineup} ability={ability} />
      </div>

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <figure className="space-y-1.5">
            <Step n={1} title="Stand" extra={lineup.stand_callout} />
            <Picture lineup={lineup} slot="stand" />
          </figure>
          <figure className="space-y-1.5">
            <Step n={2} title="Aim" />
            <Picture lineup={lineup} slot="aim" />
          </figure>
        </div>

        <div className="space-y-1.5">
          <Step n={3} title="Throw" />
          <div className="flex flex-wrap gap-1.5">
            {parts.map(part => (
              <span
                key={part.label}
                className={`inline-flex items-baseline gap-1.5 rounded-md px-2.5 py-1.5 text-sm border ${
                  part.value ? 'border-val-cyan/30 bg-val-cyan/10' : 'border-dashed border-bg-elevated'
                }`}
              >
                <span className="text-[11px] text-text-muted">{part.label}</span>
                <span className={part.value ? 'font-semibold text-val-cyan' : 'italic text-text-muted'}>{part.value ?? 'not written'}</span>
              </span>
            ))}
          </div>
        </div>

        {lineup.note && <p className="rounded-lg bg-bg-primary/50 border-l-2 border-val-cyan/50 px-3 py-2 text-sm text-text-secondary whitespace-pre-line">{lineup.note}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-4 px-4 py-2.5 border-t border-bg-elevated text-xs">
        {lineup.video_url && (
          <a href={lineup.video_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-text-secondary hover:text-val-cyan">
            Watch the clip <ArrowUpRight className="w-3 h-3" />
          </a>
        )}
        <Link to={boardLink({ id: lineup.id })} className="inline-flex items-center gap-1 text-text-secondary hover:text-val-cyan">
          Open on the board <ArrowUpRight className="w-3 h-3" />
        </Link>
      </div>
    </div>
  )
}

/**
 * One run through the deck: the card on top, flipped with Space or a click,
 * then "Knew it" (→) or "Again" (←). Ends on how it went, with the cards
 * that took more than one go.
 */
function DeckRun({ deck, order, abilityOf, onAgain }: {
  deck: Lineup[]
  /** The ids in the order to show them. */
  order: string[]
  abilityOf(lineup: Lineup): AbilityInfo
  /** Start again: on every card, or only on these. */
  onAgain(only: string[] | null): void
}) {
  const [session, setSession] = useState<Session>(() => startSession(order))
  const [flipped, setFlipped] = useState(false)
  const byId = new Map(deck.map(l => [l.id, l] as const))
  const shown = byId.get(session.queue[0] ?? '')

  const respond = (knew: boolean) => {
    setSession(s => answer(s, knew))
    setFlipped(false)
  }

  useEffect(() => {
    if (finished(session)) return
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      if (!flipped && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setFlipped(true)
      } else if (flipped && (e.key === 'ArrowRight' || e.key.toLowerCase() === 'k')) {
        e.preventDefault()
        setSession(s => answer(s, true))
        setFlipped(false)
      } else if (flipped && (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a')) {
        e.preventDefault()
        setSession(s => answer(s, false))
        setFlipped(false)
      } else if (flipped && e.key === ' ') {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flipped, session])

  if (finished(session) || !shown) {
    const { total, firstTime, missed } = summary(session)
    const missedLineups = missed.map(id => byId.get(id)).filter((l): l is Lineup => !!l)
    return (
      <div className="rounded-2xl border border-bg-elevated bg-bg-card p-6 sm:p-10 text-center space-y-5">
        <div className="mx-auto w-12 h-12 rounded-full bg-val-cyan/15 text-val-cyan flex items-center justify-center">
          <Check className="w-6 h-6" />
        </div>
        <div>
          <h2 className="font-display italic font-extrabold uppercase text-3xl tracking-wide">Deck done</h2>
          <p className="mt-1 text-text-secondary">
            {cards(total)} · <span className="text-val-cyan font-semibold">{firstTime}</span> knew it first time
          </p>
        </div>
        {missedLineups.length > 0 && (
          <div className="max-w-md mx-auto text-left space-y-1.5">
            <div className="text-[10px] uppercase tracking-widest text-text-secondary">Took more than one go</div>
            <ul className="space-y-1">
              {missedLineups.map(l => (
                <li key={l.id} className="flex items-center gap-2 rounded-lg bg-bg-primary/60 border border-bg-elevated px-2.5 py-1.5">
                  <AgentIcon name={l.agent} size={20} />
                  {abilityOf(l).icon && <img src={abilityOf(l).icon ?? ''} alt="" className="w-5 h-5 object-contain" />}
                  <span className="min-w-0 flex-1 text-sm truncate">{l.title}</span>
                  <Link to={boardLink({ id: l.id })} className="shrink-0 inline-flex items-center gap-1 text-xs text-text-secondary hover:text-val-cyan">
                    Board <ArrowUpRight className="w-3 h-3" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={() => onAgain(null)} className={`${button} bg-val-cyan/10 text-val-cyan border-val-cyan/25 hover:bg-val-cyan/20`}>
            <RotateCcw className="w-4 h-4" /> Go again
          </button>
          {missedLineups.length > 0 && (
            <button type="button" onClick={() => onAgain(missed)} className={`${button} bg-bg-card text-text-primary border-bg-elevated hover:border-val-cyan/40`}>
              Only the {missedLineups.length} missed
            </button>
          )}
        </div>
      </div>
    )
  }

  const done = session.known.length
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs text-text-muted">
        <div className="flex-1 h-1.5 rounded-full bg-bg-elevated overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={session.total} aria-valuenow={done} aria-label="Cards known">
          <div className="h-full bg-val-cyan transition-[width] duration-300" style={{ width: `${(done / Math.max(1, session.total)) * 100}%` }} />
        </div>
        <span className="font-stats whitespace-nowrap">
          {done} / {session.total}
        </span>
        {session.missed.includes(shown.id) && <span className="text-val-yellow whitespace-nowrap">Again</span>}
      </div>

      <Flashcard key={shown.id + session.queue.length} lineup={shown} ability={abilityOf(shown)} flipped={flipped} onFlip={() => setFlipped(true)} />

      {flipped && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => respond(false)} className={`${button} bg-bg-card text-val-yellow border-val-yellow/30 hover:bg-val-yellow/10`}>
            <ArrowLeft className="w-4 h-4" /> Again
          </button>
          <button type="button" onClick={() => respond(true)} className={`${button} bg-val-cyan/10 text-val-cyan border-val-cyan/30 hover:bg-val-cyan/20`}>
            Knew it <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
      <p className="text-center text-[11px] text-text-muted">
        {flipped ? '← Again · → Knew it' : 'Space or a click shows the answer'}
      </p>
    </div>
  )
}

/**
 * `/plays/lineups/flashcards`: the line-ups as a refresher deck
 * (docs/lineups-flashcards.md). The address holds the deck (map, agent,
 * side, purpose, or one line-up by id), so the library and a line-up's card
 * open it in place. Nothing is stored: a run lasts as long as the page.
 */
export default function LineupFlashcards() {
  const { registry } = useGameContent()
  const [params, setParams] = useSearchParams()
  const { data, error, loading } = useResource(lineupsResource)
  const rows = data?.rows ?? []
  const filter = parseDeckFilter(params)

  const [shuffle, setShuffle] = useState(true)
  // Each run its own shuffle, and possibly only the cards missed last time.
  const [run, setRun] = useState(() => ({ n: 0, seed: Math.floor(Math.random() * 2 ** 31), only: null as string[] | null }))

  const setFilter = (next: Partial<DeckFilter>) => {
    const merged = { ...filter, ...next, id: null }
    setParams(new URLSearchParams(flashcardsLink(merged).split('?')[1] ?? ''), { replace: true })
  }

  const maps = [...new Set(rows.map(r => r.map))].sort((a, b) => a.localeCompare(b))
  const onMap = rows.filter(r => !filter.map || r.map === filter.map)
  const agents = [...new Set(onMap.map(r => r.agent))].sort((a, b) => a.localeCompare(b))
  const placed = deckLineups(rows, { ...filter, purpose: null })
  const deck = deckLineups(rows, filter)
  const ids = (run.only ? deck.filter(l => run.only?.includes(l.id)) : deck).map(l => l.id)
  const order = shuffle ? shuffled(ids, run.seed) : ids
  const single = filter.id ? deck[0] ?? null : null

  const abilityOf = (lineup: Lineup): AbilityInfo => {
    const found = registry?.agents.byName.get(lineup.agent.trim().toLowerCase())?.abilities.find(a => a.slot === lineup.slot)
    return { name: found?.name ?? lineup.slot, icon: found?.icon ?? null, key: SLOT_KEYS[lineup.slot] }
  }

  return (
    <div className="max-w-[1600px] mx-auto space-y-6">
      <LineupsHeader
        back={{ to: '/plays', label: '← Strategizer' }}
        active="flashcards"
        links={{ library: libraryLink({ map: filter.map, agent: filter.agent, side: filter.side, purpose: filter.purpose }) }}
        right={<span className="text-text-secondary text-sm">A refresher: how each line-up is thrown</span>}
      />

      {data?.tableMissing && (
        <div className="border border-val-yellow/30 bg-val-yellow/10 text-sm rounded-md px-3 py-2">
          The line-ups table is not in the database yet. Run <code className="font-stats">supabase/migrations/20261124_lineups.sql</code> in the Supabase SQL editor, then reload.
        </div>
      )}
      {error && <div className="border border-val-red/25 bg-val-red/10 text-val-red text-sm rounded-md px-3 py-2">{error}</div>}

      <div className="max-w-3xl mx-auto space-y-4">
        {single ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-text-secondary">
              One line-up: <span className="text-text-primary font-medium">{single.title}</span>
            </span>
            <Link to={flashcardsLink({ map: single.map, side: single.side })} className="text-val-cyan hover:underline">
              All of {single.map} {SIDE_LABELS[single.side].toLowerCase()}
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5" role="search" aria-label="Which line-ups">
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Map" value={filter.map ?? ''} onChange={e => setFilter({ map: e.target.value || null, agent: null })} className={select}>
                <option value="">All maps</option>
                {maps.map(m => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select aria-label="Agent" value={filter.agent ?? ''} onChange={e => setFilter({ agent: e.target.value || null })} className={select}>
                <option value="">All agents</option>
                {agents.map(a => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <div role="group" aria-label="Side" className="flex gap-1">
                {([null, 'attack', 'defense'] as const).map(side => (
                  <button key={side ?? 'both'} type="button" aria-pressed={filter.side === side} onClick={() => setFilter({ side })} className={chip(filter.side === side)}>
                    {side ? SIDE_LABELS[side] : 'Both sides'}
                  </button>
                ))}
              </div>
              <button type="button" aria-pressed={shuffle} onClick={() => setShuffle(s => !s)} title="Shuffle the deck, or keep the library's order" className={`${chip(shuffle)} inline-flex items-center gap-1.5 ml-auto`}>
                <Shuffle className="w-3.5 h-3.5" /> Shuffle
              </button>
            </div>
            {placed.some(r => r.purpose) && <PurposeChips rows={placed} value={filter.purpose} onPick={purpose => setFilter({ purpose })} />}
            <div className="text-xs text-text-muted">{cards(deck.length)}</div>
          </div>
        )}

        {loading && !data ? (
          <div className="h-80 rounded-2xl bg-bg-card border border-bg-elevated animate-pulse" aria-hidden="true" />
        ) : deck.length === 0 ? (
          <EmptyLine>
            <p>{rows.length === 0 ? 'No line-up yet: make one on the board, and it becomes a card here.' : 'No line-up matches these filters.'}</p>
            {rows.length > 0 && !filter.id && (
              <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} className="mt-3 text-sm text-val-cyan hover:underline">
                Clear the filters
              </button>
            )}
          </EmptyLine>
        ) : (
          <DeckRun
            key={`${order.join(',')}|${run.n}`}
            deck={deck}
            order={order}
            abilityOf={abilityOf}
            onAgain={only => setRun(r => ({ n: r.n + 1, seed: (r.seed * 1103515245 + 12345) % 2 ** 31, only }))}
          />
        )}
      </div>
    </div>
  )
}
