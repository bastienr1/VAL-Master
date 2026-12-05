import { useEffect, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Image as ImageIcon, MapPin, RotateCcw, Shuffle } from 'lucide-react'
import EmptyLine from '../components/EmptyLine'
import LineupsHeader from '../components/lineups/LineupsHeader'
import PurposeChips from '../components/PurposeChips'
import AgentIcon from '../components/play/AgentIcon'
import { useGameContent } from '../hooks/useGameContent'
import { useResource } from '../hooks/useResource'
import { agentColor } from '../lib/gameContent'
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

/** The ability as the registry names it, with its key and icon, and its agent's art and colour. */
interface AbilityInfo {
  name: string
  icon: string | null
  key: string
  /** The agent's full portrait, behind the card. */
  portrait: string | null
  /** The agent's colour (#rrggbb): frames, tabs, slashes. */
  color: string
}

/** Typing in a field is not a card shortcut. */
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/**
 * The agent's colour made vivid for the card: the game's backdrop colours are
 * dark (Sova's #355285), the card wants them bright, as in the mockup.
 */
function vivid(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const s = 0.85
  const l = 0.56
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs((h % 2) - 1))
  const m = l - c / 2
  const [r1, g1, b1] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x]
  return '#' + [r1, g1, b1].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')
}

/** Dark text on a light agent colour (Killjoy's yellow), white on the rest. */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#0A0E17' : '#FFFFFF'
}

/** A slanted frame in the agent's colour, as on the card's pictures. */
function Frame({ slant = 5, className = '', children }: { slant?: number; className?: string; children: ReactNode }) {
  const clipPath = `polygon(${slant}% 0, 100% 0, ${100 - slant}% 100%, 0 100%)`
  return (
    <div className={`relative ${className}`} style={{ clipPath, background: 'linear-gradient(135deg, var(--agent), color-mix(in srgb, var(--agent) 25%, transparent))' }}>
      <div className="absolute inset-[2px] overflow-hidden bg-bg-primary" style={{ clipPath }}>
        {children}
      </div>
    </div>
  )
}

/** A slanted label in the agent's colour: "Question", "Answer", "01". */
function Tab({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`inline-block -skew-x-12 ${className}`} style={{ background: 'linear-gradient(90deg, var(--agent), color-mix(in srgb, var(--agent) 70%, #0A0E17))', color: 'var(--agent-ink)' }}>
      <span className="inline-block skew-x-12 font-display italic font-extrabold">{children}</span>
    </span>
  )
}

/** A line-up's picture inside a frame, or "No X picture"; `zoom` opens it full size. */
function FramedPicture({ lineup, slot, zoom, slant, className = '' }: { lineup: Lineup; slot: LineupImageSlot; zoom: boolean; slant?: number; className?: string }) {
  const path = lineup[imageColumn(slot)]
  const { title, hint } = IMAGE_SLOT_LABELS[slot]
  return (
    <Frame slant={slant} className={className}>
      {!path ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-text-muted">
          <ImageIcon className="w-6 h-6" strokeWidth={1.25} aria-hidden="true" />
          <span className="text-xs">No {title} picture</span>
        </div>
      ) : zoom ? (
        <a href={lineupImageUrl(path)} target="_blank" rel="noreferrer" title={`${title}: open full size`} className="block w-full h-full">
          <img src={lineupImageUrl(path)} alt={`${title}: ${hint}`} className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300" />
        </a>
      ) : (
        <img src={lineupImageUrl(path)} alt={`${title}: ${hint}`} className="w-full h-full object-cover" />
      )}
    </Frame>
  )
}

/** One step of the answer: its picture, then "01 Stand here" under it. */
function Shot({ lineup, slot, n, label, extra, zoom }: { lineup: Lineup; slot: LineupImageSlot; n: number; label: string; extra?: string | null; zoom: boolean }) {
  return (
    <figure className="min-w-0">
      <FramedPicture lineup={lineup} slot={slot} zoom={zoom} slant={7} className="aspect-video" />
      <figcaption className="relative -mt-3 flex flex-wrap items-center gap-x-3 min-w-0">
        <Tab className="px-3 py-0.5 text-base sm:text-lg">{String(n).padStart(2, '0')}</Tab>
        <span className="mt-3 text-[10px] sm:text-xs uppercase tracking-[0.15em] sm:tracking-[0.35em] text-text-primary whitespace-nowrap">{label}</span>
        {extra && <span className="basis-full sm:basis-auto mt-1 sm:mt-3 text-sm font-semibold text-[color:var(--agent)] truncate">{extra}</span>}
      </figcaption>
    </figure>
  )
}

/** The ability, said plainly: its icon in a ring with the agent's, its name and key, the agent. */
function AbilityBlock({ lineup, ability }: { lineup: Lineup; ability: AbilityInfo }) {
  return (
    <div className="flex items-center gap-4">
      <span
        className="relative shrink-0 w-16 h-16 rounded-full border-2 flex items-center justify-center"
        style={{ borderColor: 'var(--agent)', background: 'radial-gradient(circle, color-mix(in srgb, var(--agent) 30%, transparent), transparent 70%)' }}
      >
        {ability.icon ? <img src={ability.icon} alt="" className="w-9 h-9 object-contain" /> : <span className="font-stats text-lg">{ability.key}</span>}
        <span className="absolute -bottom-1 -right-2">
          <AgentIcon name={lineup.agent} size={28} />
        </span>
      </span>
      <span className="leading-tight min-w-0">
        <span className="block font-heading font-bold text-2xl sm:text-3xl text-text-primary">
          {ability.name} <span className="font-normal text-text-muted">({ability.key})</span>
        </span>
        <span className="block text-lg text-text-secondary">{lineup.agent}</span>
      </span>
    </div>
  )
}

/**
 * One line-up as a card, after Bastien's mockup, in the app's own fonts: the question on the left
 * (the name, "Where do you stand, and where do you aim?"), where it lands in
 * a slanted frame on the right, the agent's art and colour behind. Under it
 * the Answer: the ability always shown, then 01 Stand here and 02 Aim here,
 * blurred until revealed, with how to throw it and the note.
 */
function Flashcard({ lineup, ability, revealed, onReveal, position }: {
  lineup: Lineup
  ability: AbilityInfo
  revealed: boolean
  onReveal(): void
  position: { n: number; total: number; again: boolean }
}) {
  const purpose = lineup.purpose ? PURPOSE_LABELS[lineup.purpose] : null
  const parts = recipeParts(lineup)
  const style = { '--agent': ability.color, '--agent-ink': inkOn(ability.color) } as CSSProperties
  const asButton = revealed
    ? {}
    : {
        role: 'button',
        tabIndex: 0,
        onClick: onReveal,
        onKeyDown: (e: ReactKeyboardEvent) => {
          if (e.key === 'Enter') onReveal()
        },
        'aria-label': `${lineup.title}, ${ability.name}: show where to stand and aim`,
      }

  return (
    <article
      {...asButton}
      style={style}
      className={`group relative overflow-hidden rounded-2xl border bg-[#0b0f1a] outline-none transition-colors ${
        revealed ? 'border-[color:color-mix(in_srgb,var(--agent)_45%,transparent)]' : 'cursor-pointer border-bg-elevated hover:border-[color:color-mix(in_srgb,var(--agent)_45%,transparent)] focus-visible:border-[color:var(--agent)]'
      }`}
    >
      {/* The agent behind: two slashes in their colour and their portrait, top right. */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute -right-[10%] -top-[10%] h-[85%] w-[38%] -skew-x-[24deg] opacity-30" style={{ background: 'linear-gradient(180deg, var(--agent), transparent 85%)' }} />
        <div className="absolute right-[34%] -top-[5%] h-[45%] w-[7%] -skew-x-[24deg] opacity-60" style={{ background: 'linear-gradient(180deg, var(--agent), transparent)' }} />
        <div className="absolute -right-[4%] bottom-0 h-[55%] w-[9%] -skew-x-[24deg] opacity-25" style={{ background: 'linear-gradient(0deg, var(--agent), transparent)' }} />
        {ability.portrait && (
          <img
            src={ability.portrait}
            alt=""
            className="absolute top-0 right-[-14%] w-[72%] max-w-[900px] opacity-60 [mask-image:linear-gradient(to_bottom,black_22%,transparent_42%)]"
          />
        )}
      </div>

      <div className="relative p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Where, and which card of the deck. */}
        <div className="flex items-center justify-between gap-3">
          <span className="hidden sm:inline text-xs uppercase tracking-[0.45em] text-text-secondary">Line-up flashcard</span>
          <div className="ml-auto flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-bg-primary/70 backdrop-blur-sm px-3 py-1 text-xs sm:text-sm text-text-secondary">
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              {lineup.map} · {SIDE_LABELS[lineup.side]}
            </span>
            <span className="rounded-full border border-white/10 bg-bg-primary/70 backdrop-blur-sm px-3 py-1 font-stats text-xs sm:text-sm text-text-primary whitespace-nowrap">
              {position.n} / {position.total}
            </span>
            {position.again && <span className="text-xs text-val-yellow">Again</span>}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end">
          {/* The question. */}
          <div className="space-y-5 min-w-0 lg:self-stretch lg:flex lg:flex-col lg:justify-between">
            <div className="hidden lg:block">
              <div className="font-display italic font-extrabold uppercase text-6xl xl:text-7xl leading-none tracking-wide text-text-primary">Line-up</div>
              <div className="mt-2 flex items-center gap-4 text-xs uppercase tracking-[0.6em] text-text-secondary">
                Flashcard <span className="h-px w-10" style={{ background: 'var(--agent)' }} />
              </div>
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Tab className="px-5 py-1 text-sm uppercase tracking-[0.35em]">Question</Tab>
                {purpose && <span className="rounded-md bg-val-red/80 px-2 py-0.5 text-[11px] font-semibold text-white">{purpose}</span>}
              </div>
              <h2 className="font-display italic font-extrabold uppercase text-4xl sm:text-5xl leading-none tracking-wide text-text-primary [text-wrap:balance]">{lineup.title}</h2>
              <p className="flex items-center gap-3 text-base sm:text-lg text-text-primary">
                <span className="h-px w-8 bg-text-muted" aria-hidden="true" />
                Where do you stand, and where do you aim?
              </p>
            </div>
          </div>

          {/* Where it lands, under the agent's portrait. */}
          <div className="relative lg:pt-24">
            <FramedPicture lineup={lineup} slot="result" zoom={revealed} slant={6} className="aspect-video" />
            <span className="pointer-events-none absolute bottom-3 left-[8%] rounded bg-bg-primary/75 backdrop-blur-sm px-2 py-0.5 text-[10px] uppercase tracking-[0.3em] text-text-primary">Lands here</span>
          </div>
        </div>

        {/* The answer. */}
        <section aria-label="Answer">
          <Tab className="relative z-10 ml-4 px-6 py-1 text-sm uppercase tracking-[0.35em]">Answer</Tab>
          <div className="-mt-3 rounded-xl border border-[color:color-mix(in_srgb,var(--agent)_35%,transparent)] bg-bg-primary/75 backdrop-blur-sm px-4 pt-6 pb-4 sm:px-6">
            <div className="grid gap-5 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
              <div className="md:pr-6 md:border-r md:border-white/10">
                <AbilityBlock lineup={lineup} ability={ability} />
              </div>
              <div className="relative">
                <div className={`grid grid-cols-2 gap-3 sm:gap-6 transition-[filter,opacity] duration-300 ${revealed ? '' : 'blur-xl opacity-40 select-none'}`} aria-hidden={!revealed}>
                  <Shot lineup={lineup} slot="stand" n={1} label="Stand here" extra={lineup.stand_callout} zoom={revealed} />
                  <Shot lineup={lineup} slot="aim" n={2} label="Aim here" zoom={revealed} />
                </div>
                {!revealed && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors border-[color:color-mix(in_srgb,var(--agent)_45%,transparent)] bg-bg-primary/80 text-text-primary group-hover:bg-bg-primary">
                      Show the answer <kbd className="font-stats text-[11px] opacity-70">Space</kbd>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {revealed && (
              <div className="mt-5 pt-4 border-t border-white/10 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Tab className="px-3 py-0.5 text-base">03</Tab>
                  <span className="mr-2 text-[10px] sm:text-xs uppercase tracking-[0.35em] text-text-primary">Throw</span>
                  {parts.map(part => (
                    <span
                      key={part.label}
                      className={`inline-flex items-baseline gap-1.5 rounded-md px-2.5 py-1 text-sm border ${
                        part.value ? 'border-[color:color-mix(in_srgb,var(--agent)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--agent)_12%,transparent)]' : 'border-dashed border-white/15'
                      }`}
                    >
                      <span className="text-[11px] text-text-muted">{part.label}</span>
                      <span className={part.value ? 'font-semibold text-text-primary' : 'italic text-text-muted'}>{part.value ?? 'not written'}</span>
                    </span>
                  ))}
                </div>
                {lineup.note && <p className="rounded-lg bg-white/[0.03] border-l-2 border-[color:var(--agent)] px-3 py-2 text-sm text-text-secondary whitespace-pre-line">{lineup.note}</p>}
                <div className="flex flex-wrap items-center justify-end gap-4 text-xs">
                  {lineup.video_url && (
                    <a href={lineup.video_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-text-secondary hover:text-text-primary">
                      Watch the clip <ArrowUpRight className="w-3 h-3" />
                    </a>
                  )}
                  <Link to={boardLink({ id: lineup.id })} className="inline-flex items-center gap-1 text-text-secondary hover:text-text-primary">
                    Open on the board <ArrowUpRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </article>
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
      <div className="h-1 rounded-full bg-bg-elevated overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={session.total} aria-valuenow={done} aria-label="Cards known">
        <div className="h-full transition-[width] duration-300" style={{ width: `${(done / Math.max(1, session.total)) * 100}%`, background: abilityOf(shown).color }} />
      </div>

      <Flashcard
        key={shown.id + session.queue.length}
        lineup={shown}
        ability={abilityOf(shown)}
        revealed={flipped}
        onReveal={() => setFlipped(true)}
        position={{ n: Math.min(done + 1, session.total), total: session.total, again: session.missed.includes(shown.id) }}
      />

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
    const agent = registry?.agents.byName.get(lineup.agent.trim().toLowerCase())
    const found = agent?.abilities.find(a => a.slot === lineup.slot)
    return { name: found?.name ?? lineup.slot, icon: found?.icon ?? null, key: SLOT_KEYS[lineup.slot], portrait: agent?.fullPortrait ?? null, color: vivid(agentColor(agent)) }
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

      <div className="max-w-6xl mx-auto space-y-4">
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
