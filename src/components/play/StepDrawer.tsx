import { useState, type ComponentType, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, Crosshair, Film, ListChecks, Plus, Sparkles, Target, Users, X } from 'lucide-react'
import { MAX_TASKS, TASK_LENGTH, type AbilityElement, type AbilitySlot, type AgentElement, type PlayStep } from '../../lib/playDoc'
import { UTILITY_STYLE } from '../../lib/playScene'
import type { ReplayBundle } from '../../lib/replayBundle'
import type { ReplayPlay } from '../../lib/replayToPlay'
import type { PlaySide } from '../../lib/types'
import type { StratCard } from '../../lib/stratCard'
import { canAddTask, taskProgress } from '../../lib/stepTasks'
import AgentIcon from './AgentIcon'
import PanelTabs from './PanelTabs'
import ReplayPicker from './ReplayPicker'
import StratCardPanel from './StratCardPanel'

interface StepDrawerProps {
  /** True while nothing is drawn on any step: the Plan tab says how to start. */
  isEmpty: boolean
  /** The editor's map: the replay picker lists its matches first. */
  map: string
  /** A round of one of the user's replays, converted: replaces the play. */
  onLoadReplay(play: ReplayPlay): void
  /** A whole match of the user's replays, opened in the replay mode (§2.8). */
  onPlayReplay(bundle: ReplayBundle, matchId: string): void

  side: PlaySide
  step: PlayStep | null
  stepIndex: number
  stepCount: number
  /** The step before or after, from the header's arrows. */
  onPickStep(index: number): void
  /** Hides the panel; the header's Step button brings it back. */
  onClose(): void
  selectedId: string | null
  onSelect(id: string): void
  onCaption(caption: string): void
  onNote(elementId: string, note: string): void
  /** Makes this agent the step's spike carrier, or takes the spike off them. */
  onSpike(elementId: string): void
  onRemoveElement(elementId: string): void
  /** The registry's name for an agent's ability, or null when it does not know it. */
  abilityName(agent: string, slot: AbilitySlot | null): string | null
  /** The registry's icon for an agent's ability, when it has one. */
  abilityIcon(agent: string, slot: AbilitySlot | null): string | undefined
  /** The callout a placed ability lands at or nearest to, when the map can say. */
  placeOf(ability: AbilityElement): string | null
  /** The step's checklist (§2.33). */
  onAddTask(text: string): void
  onToggleTask(id: string): void
  onRenameTask(id: string, text: string): void
  onRemoveTask(id: string): void
  /** The play's strat card (§2.30), on the Notes tab. */
  card: StratCard
  onCard(card: StratCard, key?: string): void
  /** Tags used on the user's other plays, most used first. */
  tagPool: string[]
  /** The rounds the strat is marked as seen on (§2.31). */
  seenIn: { to: string; label: string; title: string }[]
  seenProblem: string | null
}

type Tab = 'plan' | 'notes'

const TABS = [
  { key: 'plan', label: 'Plan' },
  { key: 'notes', label: 'Notes' },
] as const

const field = 'bg-bg-primary border border-bg-elevated rounded-lg text-sm focus:border-val-cyan outline-none'
const box = 'rounded-xl border border-bg-elevated bg-bg-primary/40 p-3 space-y-2.5'
const arrow =
  'shrink-0 w-7 h-7 flex items-center justify-center rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-elevated/60 transition-colors disabled:opacity-25 disabled:pointer-events-none'

/** A Plan section's title: its icon, its name, and what follows on the right (a count, a progress). */
function Heading({ Icon, children, right }: { Icon: ComponentType<{ className?: string }>; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="w-4 h-4 shrink-0 text-val-cyan" />
      <h3 className="min-w-0 flex-1 font-heading font-semibold text-base leading-none">{children}</h3>
      {right}
    </div>
  )
}

/**
 * The right-hand panel (docs/plays-editor-v2.md §2.4, laid out as §2.33): the
 * step's name between the arrows that walk the steps, then two tabs. **Plan**
 * is the step: its objective (the caption), the utility placed on it, each
 * ally's note and the spike, and its checklist. **Notes** is the strat: its
 * card (§2.30) and the way in from a replay. Map and side live in the left
 * panel.
 */
export default function StepDrawer(props: StepDrawerProps) {
  const { step, stepIndex, stepCount, selectedId, side } = props
  const [tab, setTab] = useState<Tab>('plan')
  /** The replay picker, opened from its button over a play with something drawn. */
  const [replayOpen, setReplayOpen] = useState(false)
  const [typedTask, setTypedTask] = useState('')
  const showReplay = props.isEmpty || replayOpen
  const allies = (step?.elements ?? []).filter((e): e is AgentElement => e.kind === 'agent' && e.team === 'ally')
  const abilities = (step?.elements ?? []).filter((e): e is AbilityElement => e.kind === 'ability')
  const tasks = step?.tasks ?? []
  const progress = taskProgress(step)

  const abilityText = (a: AbilityElement) =>
    a.label || props.abilityName(a.agent, a.slot) || UTILITY_STYLE[a.shape].label

  const addTask = () => {
    if (!typedTask.trim()) return
    props.onAddTask(typedTask)
    setTypedTask('')
  }

  return (
    <div className="w-full">
      <div className="sticky top-0 z-10 bg-bg-card rounded-t-xl">
        <div className="flex items-center gap-1 px-2 pt-2.5 pb-2">
          <button
            type="button"
            onClick={() => props.onPickStep(stepIndex - 1)}
            disabled={stepIndex <= 0}
            aria-label="Previous step"
            title="Previous step (←)"
            className={arrow}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h2 className="min-w-0 flex-1 font-heading font-bold text-xl leading-none truncate" title={step?.name}>
            <span className="inline-block pb-1.5 border-b-2 border-val-red">
              {stepIndex + 1}. {step?.name || `Step ${stepIndex + 1}`}
            </span>
          </h2>
          <button
            type="button"
            onClick={() => props.onPickStep(stepIndex + 1)}
            disabled={stepIndex >= stepCount - 1}
            aria-label="Next step"
            title="Next step (→)"
            className={arrow}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button type="button" onClick={props.onClose} aria-label="Hide the step panel" title="Hide this panel" className={arrow}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <PanelTabs<Tab> label="Step panel" tabs={TABS} value={tab} onPick={setTab} />
      </div>

      {tab === 'plan' && (
        <div className="p-3 space-y-3">
          {props.isEmpty && (
            <div className="rounded-xl border border-dashed border-bg-elevated px-3 py-3 text-sm text-text-muted space-y-2">
              <p>Pick agents from the strip below to place them on the map, or start from one of your matches.</p>
              <button
                type="button"
                onClick={() => {
                  setReplayOpen(true)
                  setTab('notes')
                }}
                className="inline-flex items-center gap-1.5 text-val-cyan hover:underline"
              >
                <Film className="w-4 h-4" />
                From a replay
              </button>
            </div>
          )}

          {step && (
            <>
              <section className={box} aria-label="Objective">
                <Heading Icon={Target}>Objective</Heading>
                <textarea
                  rows={3}
                  value={step.caption}
                  onChange={e => props.onCaption(e.target.value)}
                  placeholder="What this step is about, and what has to be true before it starts."
                  aria-label="Step caption"
                  className={`${field} p-2.5 w-full`}
                />
              </section>

              <section className="space-y-2" aria-label="Utility">
                <Heading Icon={Sparkles}>Utility ({abilities.length})</Heading>
                {abilities.length > 0 ? (
                  <ul className="space-y-1">
                    {abilities.map(a => {
                      const icon = props.abilityIcon(a.agent, a.slot)
                      const on = selectedId === a.id
                      // A line-up's own label already says where it lands.
                      const place = a.label ? null : props.placeOf(a)
                      return (
                        <li
                          key={a.id}
                          className={`flex items-center gap-2.5 p-1.5 rounded-lg border transition-colors ${
                            on ? 'bg-val-cyan/10 border-val-cyan/70 ring-1 ring-val-cyan/30' : 'bg-bg-primary/40 border-bg-elevated hover:border-val-cyan/30'
                          }`}
                        >
                          <AgentIcon name={a.agent} size={28} />
                          <span className="shrink-0 w-5 h-5 flex items-center justify-center">
                            {icon ? <img src={icon} alt="" className="w-5 h-5 object-contain" /> : null}
                          </span>
                          <button
                            type="button"
                            onClick={() => props.onSelect(a.id)}
                            aria-current={on}
                            className="min-w-0 flex-1 text-left text-sm text-text-secondary hover:text-text-primary truncate"
                            title={`${abilityText(a)}: select it on the map`}
                          >
                            {abilityText(a)}
                            {place && <span className="text-text-muted"> · {place}</span>}
                          </button>
                          {a.lineup && <Crosshair className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-label="From one of your line-ups" />}
                          <button
                            type="button"
                            onClick={() => props.onRemoveElement(a.id)}
                            aria-label={`Remove ${abilityText(a)}`}
                            title="Remove"
                            className="shrink-0 p-1 rounded text-text-muted hover:text-val-red transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-xs text-text-muted">None on this step yet. Select an agent on the map to place their abilities.</p>
                )}
              </section>

              <section className="space-y-2" aria-label="Agents">
                <Heading Icon={Users}>Agents ({allies.length})</Heading>
                {allies.length > 0 ? (
                  <ul className="space-y-1.5">
                    {allies.map(a => (
                      <li key={a.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => props.onSelect(a.id)}
                          title={`Select ${a.agent} on the map`}
                          className={`shrink-0 rounded-full ${selectedId === a.id ? 'ring-2 ring-val-cyan' : ''}`}
                        >
                          <AgentIcon name={a.agent} size={28} />
                        </button>
                        <input
                          value={a.note ?? ''}
                          onChange={e => props.onNote(a.id, e.target.value)}
                          placeholder={`${a.agent}: what they do`}
                          aria-label={`${a.agent} note`}
                          className={`${field} px-2 py-1.5 min-w-0 flex-1 text-xs`}
                        />
                        {side === 'attack' && (
                          <button
                            type="button"
                            onClick={() => props.onSpike(a.id)}
                            aria-pressed={Boolean(a.spike)}
                            aria-label={`${a.agent} carries the spike`}
                            title={a.spike ? 'Spike carrier' : 'Give the spike'}
                            className="shrink-0 p-1"
                          >
                            <span className={`block w-2.5 h-2.5 rounded-full ${a.spike ? 'bg-val-yellow' : 'border border-text-muted/60'}`} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-text-muted">No ally on this step yet. Pick agents from the strip below.</p>
                )}
              </section>

              <section className="space-y-2" aria-label="Tasks">
                <Heading Icon={ListChecks} right={progress && <span className="font-stats text-[11px] text-text-muted">{progress}</span>}>
                  Tasks
                </Heading>
                {tasks.length > 0 && (
                  <ul className="divide-y divide-bg-elevated/70">
                    {tasks.map(task => (
                      <li key={task.id} className="group flex items-center gap-2.5 py-1.5">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={task.done}
                          aria-label={task.text || 'Task'}
                          onClick={() => props.onToggleTask(task.id)}
                          className={`shrink-0 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                            task.done ? 'bg-val-cyan border-val-cyan text-bg-primary' : 'border-text-muted/60 hover:border-val-cyan'
                          }`}
                        >
                          {task.done && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                        </button>
                        <input
                          value={task.text}
                          maxLength={TASK_LENGTH}
                          onChange={e => props.onRenameTask(task.id, e.target.value)}
                          onBlur={() => {
                            if (!task.text.trim()) props.onRemoveTask(task.id)
                          }}
                          aria-label="Task"
                          className={`min-w-0 flex-1 bg-transparent text-sm outline-none border-b border-transparent focus:border-val-cyan/60 ${
                            task.done ? 'text-text-muted line-through' : 'text-text-primary'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => props.onRemoveTask(task.id)}
                          aria-label={`Remove the task ${task.text}`}
                          title="Remove"
                          className="shrink-0 p-1 rounded text-text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-val-red transition"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {canAddTask(step) ? (
                  <div className="flex items-center gap-2">
                    <Plus className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
                    <input
                      value={typedTask}
                      maxLength={TASK_LENGTH}
                      onChange={e => setTypedTask(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addTask()
                        }
                      }}
                      onBlur={addTask}
                      placeholder={tasks.length === 0 ? 'Add a task: Take A Main safely…' : 'Add a task'}
                      aria-label="Add a task"
                      className={`${field} px-2 py-1.5 min-w-0 flex-1 text-xs`}
                    />
                  </div>
                ) : (
                  <p className="text-[11px] text-text-muted">A step holds at most {MAX_TASKS} tasks.</p>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {tab === 'notes' && (
        <div>
          <StratCardPanel card={props.card} onCard={props.onCard} tagPool={props.tagPool} seenIn={props.seenIn} seenProblem={props.seenProblem} />
          <section className="p-4 space-y-3" aria-label="From a replay">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] uppercase tracking-widest text-text-secondary">From a replay</div>
              {showReplay && !props.isEmpty && (
                <button
                  type="button"
                  onClick={() => setReplayOpen(false)}
                  aria-label="Close the replay picker"
                  title="Close"
                  className="p-0.5 rounded text-text-muted hover:text-text-primary"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {showReplay ? (
              <ReplayPicker
                currentMap={props.map}
                hasElements={!props.isEmpty}
                onLoad={play => {
                  setReplayOpen(false)
                  setTab('plan')
                  props.onLoadReplay(play)
                }}
                onPlay={(bundle, matchId) => {
                  setReplayOpen(false)
                  props.onPlayReplay(bundle, matchId)
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setReplayOpen(true)}
                title="Replace the steps with a round of one of your replays, or play a whole match on the board"
                className="inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-val-cyan transition-colors"
              >
                <Film className="w-4 h-4" />
                Pick one of your matches
              </button>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
