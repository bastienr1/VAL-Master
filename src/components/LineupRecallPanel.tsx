import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, ChevronRight, Eye, EyeOff, Layers } from 'lucide-react'
import AgentIcon from './play/AgentIcon'
import { useGameContent } from '../hooks/useGameContent'
import { useResource } from '../hooks/useResource'
import { flashcardsLink } from '../lib/lineupFlashcards'
import { LINEUP_PURPOSES, PURPOSE_LABELS, boardLink, libraryLink, lineupsStep, recipeLine, type LineupPurpose } from '../lib/lineupModel'
import { agentsOf, lineupsForStrat, purposesOf } from '../lib/lineupRecall'
import { lineupsResource } from '../lib/lineups'
import type { PlayStep } from '../lib/playDoc'
import type { ReplayRound } from '../lib/replayBundle'
import { roundSide } from '../lib/replayFrame'

interface LineupRecallPanelProps {
  round: ReplayRound
  /** The map's display name and Riot id, as line-ups store them. */
  mapName: string
  mapUuid: string | null
  /** Your team's agents in this match, yours first: listed first among the agents. */
  allies: string[]
  /** The agent you played, picked first when you have line-ups for them. */
  mine: string | null
  /** Draws the line-ups shown over the round (null clears them). Absent where the map cannot. */
  onOverlay?: (step: PlayStep | null) => void
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const chip = (on: boolean) =>
  `text-[10px] px-1.5 py-0.5 rounded border transition-colors whitespace-nowrap ${
    on ? 'bg-val-cyan/15 text-val-cyan border-val-cyan/30' : 'text-text-secondary border-bg-elevated hover:text-text-primary'
  }`

/**
 * Line-ups under the review's or the report's map, beside the strats
 * (docs/plays-editor-v2.md §2.34): your line-ups for this map and the side of
 * the round on screen, filtered by agent (yours first) and purpose. **Show**
 * draws one over the round, where you stand and where it lands; several can
 * be shown at once.
 */
export default function LineupRecallPanel({ round, mapName, mapUuid, allies, mine, onOverlay }: LineupRecallPanelProps) {
  const [open, setOpen] = useState(false)
  /** undefined: not picked yet, so yours when you have line-ups for them. */
  const [agent, setAgent] = useState<string | null | undefined>(undefined)
  const [purpose, setPurpose] = useState<LineupPurpose | null>(null)
  const [shownIds, setShownIds] = useState<string[]>([])
  const { registry } = useGameContent()
  const { data, error } = useResource(lineupsResource)

  const side = roundSide(round)
  const candidates = lineupsForStrat(data?.rows ?? [], { map: mapName, mapUuid, side }, allies)
  const agents = agentsOf(candidates)
  const fallback = mine && agents.some(a => same(a.agent, mine)) ? mine : null
  const picked = agent === undefined ? fallback : agent && agents.some(a => same(a.agent, agent)) ? agent : null
  const ofAgent = picked ? candidates.filter(row => same(row.agent, picked)) : candidates
  const purposes = purposesOf(ofAgent, LINEUP_PURPOSES)
  const pickedPurpose = purpose && purposes.some(p => p.purpose === purpose) ? purpose : null
  const items = pickedPurpose ? ofAgent.filter(row => row.purpose === pickedPurpose) : ofAgent

  // The ones shown that are still for this map and side (the round can change sides).
  const shown = candidates.filter(row => shownIds.includes(row.id))
  const shownKey = shown.map(row => `${row.id}:${row.updated_at}`).join(',')
  const overlay = useMemo(() => (shown.length > 0 ? lineupsStep(shown) : null),
    // Rebuilt when which line-ups are shown, or one of them, changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shownKey])
  useEffect(() => {
    onOverlay?.(overlay)
  }, [onOverlay, overlay])
  useEffect(() => () => onOverlay?.(null), [onOverlay])

  const abilityIcon = (name: string, slot: string) =>
    registry?.agents.byName.get(name.trim().toLowerCase())?.abilities.find(a => a.slot === slot)?.icon ?? undefined
  const toggle = (id: string) => setShownIds(ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]))
  const problem = data?.tableMissing ? 'The line-ups table is not in the database yet.' : error

  return (
    <section className="bg-bg-card border border-bg-elevated rounded-lg px-3 py-2 space-y-2" aria-label="Line-ups for this round">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-1.5 text-[10px] text-text-muted uppercase tracking-wider hover:text-text-secondary"
      >
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        Line-ups · {mapName} {side}
        <span className="font-stats normal-case">{candidates.length}</span>
        {shown.length > 0 && (
          <span className="ml-auto normal-case text-val-cyan">
            showing {shown.length}
          </span>
        )}
      </button>

      {open && (
        <>
          {agents.length > 1 && (
            <div role="group" aria-label="Agent" className="flex flex-wrap gap-1">
              <button type="button" aria-pressed={picked === null} onClick={() => setAgent(null)} className={chip(picked === null)}>
                All
              </button>
              {agents.map(a => {
                const on = picked !== null && same(picked, a.agent)
                const inMatch = allies.some(name => same(name, a.agent))
                return (
                  <button
                    key={a.agent}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAgent(on ? null : a.agent)}
                    title={inMatch ? `${a.agent}: on your team this match` : a.agent}
                    className={`${chip(on)} inline-flex items-center gap-1 ${inMatch ? '' : 'opacity-70'}`}
                  >
                    <AgentIcon name={a.agent} size={14} />
                    {a.agent} <span className="font-stats text-text-muted">{a.count}</span>
                  </button>
                )
              })}
            </div>
          )}
          {purposes.length > 1 && (
            <div role="group" aria-label="Purpose" className="flex flex-wrap gap-1">
              {purposes.map(p => (
                <button key={p.purpose} type="button" aria-pressed={pickedPurpose === p.purpose} onClick={() => setPurpose(pickedPurpose === p.purpose ? null : p.purpose)} className={chip(pickedPurpose === p.purpose)}>
                  {PURPOSE_LABELS[p.purpose]} <span className="font-stats text-text-muted">{p.count}</span>
                </button>
              ))}
            </div>
          )}

          {problem ? (
            <p className="text-xs text-val-yellow">{problem}</p>
          ) : items.length === 0 ? (
            <p className="text-xs text-text-muted">
              {candidates.length === 0 ? `No line-up for ${mapName} on ${side} yet.` : 'No line-up for this agent and purpose.'}{' '}
              <Link to={boardLink({ map: mapName, side, fresh: true })} className="text-val-cyan hover:underline">
                Make one on the board
              </Link>
            </p>
          ) : (
            <ul className="space-y-1">
              {items.map(row => {
                const isShown = shownIds.includes(row.id)
                const icon = abilityIcon(row.agent, row.slot)
                const sub = [row.purpose ? PURPOSE_LABELS[row.purpose] : null, recipeLine(row) || null].filter(Boolean).join(' · ')
                return (
                  <li key={row.id} className={`flex items-center gap-2 rounded-md border px-2 py-1.5 ${isShown ? 'border-val-cyan/40 bg-val-cyan/5' : 'border-bg-elevated'}`}>
                    <AgentIcon name={row.agent} size={20} />
                    {icon ? <img src={icon} alt="" className="w-4 h-4 object-contain shrink-0" /> : <span className="w-4 shrink-0" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-text-primary truncate">{row.title}</span>
                      {sub && <span className="block text-[10px] text-text-muted truncate">{sub}</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggle(row.id)}
                      disabled={!onOverlay}
                      aria-pressed={isShown}
                      title={onOverlay ? (isShown ? 'Hide it from the map' : 'Draw where you stand and where it lands') : 'This map cannot draw a line-up over it'}
                      className={`${chip(isShown)} inline-flex items-center gap-1 shrink-0 disabled:opacity-40`}
                    >
                      {isShown ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      {isShown ? 'Hide' : 'Show'}
                    </button>
                    <Link to={flashcardsLink({ id: row.id })} title="Its flashcard: stand, aim, throw" aria-label={`${row.title}: flashcard`} className="shrink-0 p-0.5 text-text-muted hover:text-val-cyan">
                      <Layers className="w-3.5 h-3.5" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-3 text-[10px]">
            {shown.length > 0 && (
              <button type="button" onClick={() => setShownIds([])} className="text-text-secondary hover:text-text-primary">
                Hide all
              </button>
            )}
            <Link to={libraryLink({ map: mapName, side })} className="ml-auto inline-flex items-center gap-1 text-text-secondary hover:text-val-cyan">
              Library <ArrowUpRight className="w-3 h-3" />
            </Link>
            <Link to={flashcardsLink({ map: mapName, side, agent: picked })} className="inline-flex items-center gap-1 text-text-secondary hover:text-val-cyan">
              Flashcards <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </>
      )}
    </section>
  )
}
