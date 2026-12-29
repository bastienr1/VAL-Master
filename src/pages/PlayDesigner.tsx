import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Crosshair } from 'lucide-react'
import PlayCanvas, { type PlayCanvasHandle, type PlayCanvasProps, type Tool } from '../components/PlayCanvas'
import AbilityPopover from '../components/play/AbilityPopover'
import AgentStrip, { type AgentRole } from '../components/play/AgentStrip'
import LineupGlance from '../components/play/LineupGlance'
import LineupPicker from '../components/play/LineupPicker'
import { SplitterHandle, useSplitter } from '../components/ColumnSplitter'
import StepDrawer from '../components/play/StepDrawer'
import EditorRail from '../components/play/EditorRail'
import EditorToolbar, { type PlayLayout } from '../components/play/EditorToolbar'
import PanelTabs from '../components/play/PanelTabs'
import PlaybookPanel from '../components/play/PlaybookPanel'
import { ReplayRoster } from '../components/play/ReplayPanels'
import { ReplayNoteCapture, ReplayNotesPanel, ReplayNotesUnavailable, ReplayQuickTag } from '../components/play/ReplayNotes'
import ReplayRoundPanel from '../components/play/ReplayRoundPanel'
import ReplayVodPlayer from '../components/play/ReplayVodPlayer'
import StrategizerBanner from '../components/play/StrategizerBanner'
import TheatreChrome from '../components/play/TheatreChrome'
import ToolRail from '../components/play/ToolRail'
import ZoneBar from '../components/play/ZoneBar'
import ReplayTransport, { type ReplayClock, type ReplayView } from '../components/play/ReplayTransport'
import { useGameContent, useGameContentNames } from '../hooks/useGameContent'
import { useMatchNotes } from '../hooks/useMatchNotes'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { stage3dSupported, useHasMapPack } from '../hooks/useMapPack'
import DimSwitch from '../components/play/DimSwitch'
import type { FloorLayer } from '../lib/stage3d/floorLayer'
import { razeShapes } from '../lib/stage3d/abilities/razeShapes'
import { sovaShapes } from '../lib/stage3d/abilities/sovaShapes'
import { cloveShapes } from '../lib/stage3d/abilities/cloveShapes'
import { cypherShapes } from '../lib/stage3d/abilities/cypherShapes'
import { reynaShapes } from '../lib/stage3d/abilities/reynaShapes'
import { chamberShapes } from '../lib/stage3d/abilities/chamberShapes'
import { meddleShapes } from '../lib/stage3d/abilities/meddleShapes'
import { fadeShapes } from '../lib/stage3d/abilities/fadeShapes'
import { omenShapes } from '../lib/stage3d/abilities/omenShapes'
import { phoenixShapes } from '../lib/stage3d/abilities/phoenixShapes'
import { kayoShapes } from '../lib/stage3d/abilities/kayoShapes'
import { deadlockShapes } from '../lib/stage3d/abilities/deadlockShapes'
import { devourShapes } from '../lib/stage3d/abilities/devourShapes'
import { killjoyShapes } from '../lib/stage3d/abilities/killjoyShapes'
import { gekkoShapes } from '../lib/stage3d/abilities/gekkoShapes'
import { hushShapes } from '../lib/stage3d/abilities/hushShapes'
import { yoruShapes } from '../lib/stage3d/abilities/yoruShapes'
import { sageShapes } from '../lib/stage3d/abilities/sageShapes'
import { jettShapes } from '../lib/stage3d/abilities/jettShapes'
import { brimstoneShapes } from '../lib/stage3d/abilities/brimstoneShapes'
import { neonShapes } from '../lib/stage3d/abilities/neonShapes'
import { tejoShapes } from '../lib/stage3d/abilities/tejoShapes'
import { vetoShapes } from '../lib/stage3d/abilities/vetoShapes'
import { skyeShapes } from '../lib/stage3d/abilities/skyeShapes'
import { miksShapes } from '../lib/stage3d/abilities/miksShapes'
import { vyseShapes } from '../lib/stage3d/abilities/vyseShapes'
import { breachShapes } from '../lib/stage3d/abilities/breachShapes'
import { waylayShapes } from '../lib/stage3d/abilities/waylayShapes'
import { parseCanvasSizes, type CanvasSizes } from '../lib/canvasSizes'
import { CANVAS_SKINS, canvasSkin, nextCanvasSkin, type CanvasSkinId } from '../lib/canvasSkins'
import type { GameAgent } from '../lib/gameContent'
import {
  controlShare,
  emptyGrid,
  instantControl,
  presencesOf,
  sigmaFor,
  simulateControl,
  type ControlGrid,
  type ControlShare,
} from '../lib/mapControl'
import { useMapMask, useSightGrid } from '../lib/mapMask'
import {
  copyStep,
  elementAt,
  emptyPlayDoc,
  newId,
  parsePlayDoc,
  PlayDocError,
  withElement,
  withoutElement,
  type AbilityElement,
  type AbilitySlot,
  type AgentElement,
  type PlayDoc,
  type PlayStep,
  type ReplayOrigin,
  type Team,
} from '../lib/playDoc'
import { canRedo, canUndo, historyOf, pushHistory, redoHistory, undoHistory, type History } from '../lib/playHistory'
import { sceneTurns, sceneViewport, viewToImage } from '../lib/playScene'
import { createPlay, deletePlay, getPlay, playsResource, updatePlay, type PlayInput } from '../lib/plays'
import { bestAngles } from '../lib/replayAngles'
import { isDeathmatchBundle, isDeathmatchRound, type ReplayBundle, type ReplayRound } from '../lib/replayBundle'
import {
  createFrameIds,
  formatRoundClock,
  frameStep,
  roundAt,
  roundSide,
  roundSpan,
  roundTicks,
  type FrameIds,
} from '../lib/replayFrame'
import { replayContext, replayRoundToPlay, type ReplayContext } from '../lib/replayMatches'
import { replayNoteMarks } from '../lib/replayNotes'
import { getReplayBundle } from '../lib/replays'
import { applyReplayTiming, replayAnchorMs, videoSecondsToReplayMs } from '../lib/replaySync'
import { savedAtOf } from '../lib/savedAgo'
import { addTask, removeTask, renameTask, toggleTask } from '../lib/stepTasks'
import { getReplayReview, type ReplayReview } from '../lib/replayVod'
import { fetchPlayerNames } from '../lib/replayNames'
import { originBack, parseReplayTime, parseStratPage } from '../lib/strategyLink'
import { EMPTY_CARD, isEmptyCard, parseStratCard, tagCounts, type StratCard } from '../lib/stratCard'
import { roundLinkBack, roundsOf } from '../lib/stratRecall'
import { stratRoundsResource } from '../lib/stratRounds'
import { boardLink, libraryLink, nearestCallout, parseLineColor, type Lineup } from '../lib/lineupModel'
import { ZONE_COLOR } from '../lib/calloutZones'
import { lineupCounts, lineupsForStrat, placeLineup } from '../lib/lineupRecall'
import { lineupsResource } from '../lib/lineups'
import { replayMatchesResource } from '../lib/replayMatches'
import { useResource } from '../hooks/useResource'
import type { ReplayPlay } from '../lib/replayToPlay'
import type { PlaySide } from '../lib/types'
import { formatTime } from '../lib/youtube'
import { readLayers, writeLayers, type LayerKey, type Layers } from '../lib/replayLayers'
import { frameMotion, pawnEffectIds, sightBlockers } from '../lib/replayMotion'
import { killMarks, type KillMark } from '../lib/replayKills'
import type { RosterPlayer } from '../lib/replayPanels'
import type { AgentMotion } from '../lib/replayMotion'
import { createValueStore, type ValueStore } from '../lib/valueStore'

/** The 3D map under the canvas (§2.36): three.js loads only when it is opened. */
const MapStage3D = lazy(() => import('../components/play/MapStage3D'))

/** A boolean kept per device; the fallback when storage is blocked or empty. */
function readFlag(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : raw === 'true'
  } catch {
    return fallback
  }
}

function readZoneColor(): string {
  try {
    return parseLineColor(localStorage.getItem(ZONE_COLOR_KEY)) ?? ZONE_COLOR
  } catch {
    return ZONE_COLOR
  }
}

/** What the right panel shows under the video while a replay plays. */
type ReplayTab = 'rounds' | 'notes'

const REPLAY_TAB_KEY = 'plays.replayTab'

function readReplayTab(): ReplayTab {
  try {
    return localStorage.getItem(REPLAY_TAB_KEY) === 'notes' ? 'notes' : 'rounds'
  } catch {
    return 'rounds'
  }
}

const LAYOUT_KEY = 'plays.layout'
/** The guide's column in the Study layout. */
const STUDY_PLAYBOOK_WIDTH = 'min(42vw, 760px)'

/** The layout picked on this device; Analyst is the base. */
function readLayout(): PlayLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'study' ? 'study' : 'analyst'
  } catch {
    return 'analyst'
  }
}

function writeLayout(layout: PlayLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout)
  } catch {
    /* a layout is not worth an error */
  }
}

const SIZES_KEY = 'plays.canvasSizes'

function readSizes(): CanvasSizes {
  try {
    return parseCanvasSizes(localStorage.getItem(SIZES_KEY))
  } catch {
    return parseCanvasSizes(null)
  }
}

function writeSizes(sizes: CanvasSizes) {
  try {
    localStorage.setItem(SIZES_KEY, JSON.stringify(sizes))
  } catch {
    /* a size is not worth an error */
  }
}

const SKIN_KEY = 'plays.canvasSkin'
/** 2D or 3D (§2.36), per device. */
const DIM_KEY = 'plays.dim'

/** The canvas skin picked on this device, else the default. */
function readSkin(): CanvasSkinId {
  try {
    return canvasSkin(localStorage.getItem(SKIN_KEY)).id
  } catch {
    return canvasSkin(null).id
  }
}

function writeSkin(skin: CanvasSkinId) {
  try {
    localStorage.setItem(SKIN_KEY, skin)
  } catch {
    /* a look is not worth an error */
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    /* a flag is not worth an error */
  }
}

const UNTITLED = 'Untitled strat'
const DEFAULT_SPEED_MS = 1800
const SAVED_FLASH_MS = 1500
const HINT_MS = 2500
const TITLE_MAX = 60
const MAX_STEPS = 10
const MAX_COMP = 5

/** The role filter's keys, 1 to 4. */
const ROLE_KEYS: AgentRole[] = ['Duelist', 'Initiator', 'Controller', 'Sentinel']

const TOOL_KEYS: Record<string, Tool> = { v: 'select', p: 'pen', a: 'arrow', t: 'text', g: 'zones', e: 'eraser' }
/** The Callout grid's colour (§2.40), kept per device. */
const ZONE_COLOR_KEY = 'plays.zoneColor'

/** Space let go within this toggles playback; held longer, it was the canvas' pan key. */
const SPACE_TAP_MS = 300

/** How often the replay's clock and scrubber follow the playing frame (§2.8). */
const CLOCK_MS = 50
/** What `,` and `.` move the replay by. */
const NUDGE_MS = 1000
/** A tick this close to a captured moment names it in the step's caption. */
const TICK_NEAR_MS = 2000
const TOAST_MS = 1500

/** What a new step at this index is called, per side, before falling back to "Step N". */
const STEP_NAMES: Record<PlaySide, string[]> = {
  attack: ['Setup', 'Execute', 'Post-plant'],
  defense: ['Setup', 'Hold', 'Retake'],
}

const card = 'bg-bg-card border border-bg-elevated rounded-xl p-4 space-y-3'
/** A panel that scrolls shows a thin bar in the panels' own grey, not the browser's light one. */
const thinScroll = '[scrollbar-width:thin] [scrollbar-color:var(--color-bg-elevated)_transparent]'
const errorBox = 'border border-val-red/25 bg-val-red/10 text-val-red text-sm rounded-md px-3 py-2'

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Inputs, text areas, selects and editable text keep their keys: the editor's shortcuts stay out. */
const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLInputElement ||
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement && target.isContentEditable)

/** The Playbook panel runs its own player: Space and the arrows there are its keys, not the editor's. */
const inPlaybookPanel = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[data-playbook-panel]') !== null

const PLAYBOOK_OPEN_KEY = 'plays.playbookOpen'

function readPlaybookOpen(): boolean {
  try {
    return window.localStorage.getItem(PLAYBOOK_OPEN_KEY) === 'true'
  } catch {
    // Private mode or blocked storage: the panel starts closed.
    return false
  }
}

/** Tailwind's `lg`: the editor is a grid with side columns from here up, stacked below. */
const LG_QUERY = '(min-width: 64rem)'
/** The canvas column never gets narrower than this while a side panel is dragged. */
const CANVAS_MIN_PX = 420
/** How far apart, in image units, a new agent is set down from one already there. */
const PLACE_CLEAR = 0.04

/** The rendered width of the editor grid's column marked `data-plays-column={name}`; 0 when hidden. */
function columnWidth(grid: HTMLElement, name: 'rail' | 'playbook' | 'drawer'): number {
  const el = grid.querySelector(`:scope > [data-plays-column="${name}"]`)
  return el ? el.getBoundingClientRect().width : 0
}

function persistPlaybookOpen(open: boolean) {
  try {
    window.localStorage.setItem(PLAYBOOK_OPEN_KEY, String(open))
  } catch {
    /* ignore — a panel's open state is not worth an error */
  }
}

const snapshotOf = (s: { title: string; map: string; side: PlaySide; doc: PlayDoc }) =>
  JSON.stringify({ ...s, comp: s.doc.comp })

const hasElements = (doc: PlayDoc) => doc.steps.some(s => s.elements.length > 0)

/** The doc with at least one step: the canvas always draws one. */
function ensureStep(doc: PlayDoc, side: PlaySide): PlayDoc {
  if (doc.steps.length > 0) return doc
  return { ...doc, steps: [{ id: newId(), name: STEP_NAMES[side][0], caption: '', elements: [] }] }
}

/**
 * The comp without the allies no step shows any more, so deleting an agent
 * everywhere frees its comp slot. Called only after something was removed:
 * a comp agent not on the map is not dropped by a drag.
 */
function pruneComp(doc: PlayDoc): PlayDoc {
  const comp = doc.comp.filter(name =>
    doc.steps.some(s => s.elements.some(e => e.kind === 'agent' && e.team === 'ally' && sameName(e.agent, name))),
  )
  return comp.length === doc.comp.length ? doc : { ...doc, comp }
}

/** True when an element of `before` is missing from `after`. */
const lostElements = (before: PlayStep, after: PlayStep) =>
  before.elements.some(e => !after.elements.some(n => n.id === e.id))

/** The untouched blank play of this side: switching side swaps it for the other side's. */
function isPristine(doc: PlayDoc, side: PlaySide): boolean {
  if (hasElements(doc) || doc.comp.length > 0 || doc.summary || doc.assumptions.length > 0) return false
  const blank = emptyPlayDoc([], side)
  return (
    doc.steps.length === blank.steps.length &&
    doc.steps.every((s, i) => s.name === blank.steps[i].name && s.caption === blank.steps[i].caption)
  )
}

// ── Replay mode (§2.8) ──────────────────────────────────────────────────────

/** A match open in the replay mode, with what its frames are built from, made once per bundle. */
interface OpenReplay extends ReplayContext {
  matchId: string
  bundle: ReplayBundle
  /** Stable element ids per player, effect and plant, so the canvas keys them across frames. */
  ids: FrameIds
  /** A player's agent name, for the ticks and the captions. */
  nameOf(subject: string): string
  /** Who played each subject (Riot name), filled in when Henrik answers; empty until then or on failure. */
  players: Map<string, string>
}

/** The paused frame once edited, and whether this version of it is already a step. */
interface LiveFrame {
  step: PlayStep
  captured: boolean
}

/** What the frame store holds: the replay's frame and its map-control grid (§2.9), null with the overlay off. */
interface ReplayFrame {
  step: PlayStep
  control: ControlGrid | null
}

/**
 * The replay's map-control grid (§2.9): one per round, simulated up to
 * `simulatedTo`. A new match, round or mask, or a time before `simulatedTo`
 * (a backwards scrub, a jump), starts it over from the round's buy start.
 */
interface ReplayControl {
  bundle: ReplayBundle
  roundN: number
  grid: ControlGrid
  simulatedTo: number
}

/**
 * The replay's grid at `t` inside `round`, advanced in place from where it was
 * left (or started over, see `ReplayControl`). Started over from the buy start,
 * it is a few hundred 0.03 ms ticks at most: cheap enough for one frame.
 */
function advanceControl(
  held: { current: ReplayControl | null },
  open: OpenReplay,
  round: ReplayRound,
  t: number,
  mask: Uint8Array,
): ControlGrid {
  let at = held.current
  if (!at || at.bundle !== open.bundle || at.roundN !== round.n || at.grid.mask !== mask || t < at.simulatedTo) {
    // From the scrubber's start, like `controlTimeline`, so the readout and the track agree.
    at = { bundle: open.bundle, roundN: round.n, grid: emptyGrid(mask), simulatedTo: roundSpan(open.bundle, round).start }
    held.current = at
  }
  simulateControl(open.bundle, round, at.simulatedTo, t, at.grid, open.transform)
  at.simulatedTo = t
  return at.grid
}

/** Round 1, where a match opens. */
const firstRound = (bundle: ReplayBundle): ReplayRound => bundle.rounds.find(r => r.n === 1) ?? bundle.rounds[0]

/** A round's barrier drop: where a jump to the round lands. */
const barrierOf = (bundle: ReplayBundle, round: ReplayRound): number =>
  roundTicks(bundle, round).find(t => t.kind === 'barrier')?.t ?? roundSpan(bundle, round).start

/** The round's side and how it went, for a caption no tick explains: "attack, won by elimination". A Deathmatch has neither (§2.19). */
function roundFacts(round: ReplayRound): string {
  if (isDeathmatchRound(round)) return 'deathmatch'
  const result = round.winner === 'ALLY' ? 'won' : round.winner === 'ENEMY' ? 'lost' : null
  const how = round.how ? round.how.replace(/_/g, ' ').toLowerCase() : null
  return result ? `${roundSide(round)}, ${result}${how ? ` by ${how}` : ''}` : roundSide(round)
}

/**
 * A captured frame's allies joined to the comp while it has room. One left
 * over is dropped from the step: a saved play with an ally outside the comp
 * would not open again.
 */
/** Strategy mode's two steps (§2.29): the match as it was, and the strat drawn on a copy of it. */
const STRAT_FIRST = 'What happened'
const STRAT_PLAN = 'The plan'

function fitComp(comp: string[], step: PlayStep): { comp: string[]; step: PlayStep } {
  const next = [...comp]
  const inComp = (name: string) => next.some(c => sameName(c, name))
  for (const e of step.elements) {
    if (e.kind === 'agent' && e.team === 'ally' && !inComp(e.agent) && next.length < MAX_COMP) next.push(e.agent)
  }
  const elements = step.elements.filter(e => e.kind !== 'agent' || e.team !== 'ally' || inComp(e.agent))
  return { comp: next, step: elements.length === step.elements.length ? step : { ...step, elements } }
}

const noSubscribe = () => () => {}

/**
 * The canvas, fed from the frame store when one is given: a playing replay
 * renders this and the canvas each animation frame and leaves the rest of the
 * editor alone (§2.8). The store's map-control grid goes with its frame
 * (§2.9). `edited`, the paused frame once changed, is drawn over the store's
 * frame, which still lends it the grid: the edits are what-ifs over the
 * space really held. Without a store, or before its first frame, it draws the
 * step and the grid it is given. The page keeps one of these mounted in both
 * views, so the canvas keeps its zoom across them.
 */
function FrameCanvas({
  frames,
  edited,
  step,
  control,
  motionAt,
  killsAt,
  ref,
  ...props
}: Omit<PlayCanvasProps, 'motion' | 'kills'> & {
  frames: ValueStore<ReplayFrame | null> | null
  edited?: PlayStep | null
  /** A replay's view cones and trails at a replay time, when any layer asks for them. */
  motionAt?: ((t: number, shown: PlayStep) => ReadonlyMap<string, AgentMotion>) | null
  /** Who has killed whom by a replay time. */
  killsAt?: ((t: number) => KillMark[]) | null
  ref?: Ref<PlayCanvasHandle>
}) {
  const frame = useSyncExternalStore(frames?.subscribe ?? noSubscribe, () => frames?.get() ?? null)
  const replayMs = frame?.step.replayMs
  const shown = edited ?? frame?.step ?? step
  const motion = useMemo(
    () => (motionAt && replayMs !== undefined && shown ? motionAt(replayMs, shown) : null),
    [motionAt, replayMs, shown],
  )
  const kills = useMemo(() => (killsAt && replayMs !== undefined ? killsAt(replayMs) : null), [killsAt, replayMs])
  return <PlayCanvas ref={ref} {...props} motion={motion} kills={kills} step={shown} control={frame ? frame.control : control} />
}

/**
 * `/plays/new` and `/plays/:id`. A play created here keeps its editor: the URL
 * becomes `/plays/:id` but the state, the step shown and the "Saved" flash
 * stay. Any other change of route mounts a fresh editor.
 */
export default function PlayDesigner() {
  const { id } = useParams()
  const [createdId, setCreatedId] = useState<string | null>(null)
  const loadId = id && id !== createdId ? id : undefined
  return <Designer key={loadId ?? 'new'} loadId={loadId} onCreated={setCreatedId} />
}

/** `failed` is a load error: the editor stays closed so a blank state cannot be saved over the play. */
type LoadState = 'loading' | 'ready' | 'missing' | 'failed'

/**
 * The v2 editor (docs/plays-editor-v2.md §2.5, laid out as §2.33): a banner
 * and the header bar on top; under them the map in the middle with its tools
 * as a column on its left edge, the map, side and steps in the panel on the
 * left, the step's plan and the strat's notes in the panel on the right, and
 * the strip at the bottom that places agents and their abilities.
 * Every change of the play goes through `commitWith`, which keeps the undo stack.
 */
function Designer({ loadId, onCreated }: { loadId: string | undefined; onCreated(id: string): void }) {
  const navigate = useNavigate()
  const { registry, status: registryStatus } = useGameContent()
  const { mapNames } = useGameContentNames()
  // `/plays/new?replay=<match id>` (the replay mode, at
  // `&round=7`'s barrier when given; `&mode=steps` imports that round's snapshots instead;
  // `&t=<replay ms>&strat=review|report` is strategy mode, §2.29, at that moment of the round),
  // read once: applied when the map (the registry, for a replay) is known, then cleared.
  const [searchParams, setSearchParams] = useSearchParams()
  const [deepLink] = useState(() => ({
    replay: searchParams.get('replay'),
    round: searchParams.get('round'),
    mode: searchParams.get('mode'),
    t: searchParams.get('t'),
    strat: searchParams.get('strat'),
  }))
  const deepLinked = useRef(false)

  const [load, setLoad] = useState<LoadState>(loadId ? 'loading' : 'ready')
  const [savedId, setSavedId] = useState<string | null>(loadId ?? null)
  const [title, setTitle] = useState(UNTITLED)
  // '' until picked or loaded: a new play falls back to the registry's first map.
  const [mapPick, setMapPick] = useState('')
  const [side, setSide] = useState<PlaySide>('attack')
  const [history, setHistory] = useState<History<PlayDoc>>(() => historyOf(emptyPlayDoc([], 'attack')))
  /** What was last saved; null for a play never saved, which counts as unsaved. */
  const [snapshot, setSnapshot] = useState<string | null>(null)

  const [stepIndex, setStepIndex] = useState(0)
  const [tool, setTool] = useState<Tool>('select')
  const [zoneColor, setZoneColorState] = useState(readZoneColor)
  const setZoneColor = (next: string) => {
    setZoneColorState(next)
    try {
      localStorage.setItem(ZONE_COLOR_KEY, next)
    } catch {
      // Storage blocked: the colour holds for this visit.
    }
  }
  const [pending, setPending] = useState<{ agent: string; slot: AbilitySlot } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [team, setTeam] = useState<Team>('ally')
  const [role, setRole] = useState<AgentRole | null>(null)
  /** The agent whose ability popover is open. */
  const [popoverAgent, setPopoverAgent] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(!loadId)
  // The left panel (map, side, steps) can be put away (§2.33); remembered per device.
  const [railOpen, setRailOpenState] = useState(() => readFlag('plays.railOpen', true))
  const setRailOpen = (next: boolean) => {
    writeFlag('plays.railOpen', next)
    setRailOpenState(next)
  }
  const [playbookOpen, setPlaybookOpen] = useState(readPlaybookOpen)
  // The page's layout (§2.12), remembered per device; Theatre goes over it, for the visit only.
  const [layout, setLayoutState] = useState<PlayLayout>(readLayout)
  const setLayout = (next: PlayLayout) => {
    writeLayout(next)
    setLayoutState(next)
  }
  const [theatre, setTheatre] = useState(false)
  // The map in 3D (§2.36), where this device has its pack; the choice is remembered per device.
  const [dim, setDimState] = useState<'2d' | '3d'>(() => (localStorage.getItem(DIM_KEY) === '3d' ? '3d' : '2d'))
  const chooseDim = (next: '2d' | '3d') => {
    localStorage.setItem(DIM_KEY, next)
    setDimState(next)
  }
  const [floor3d, setFloor3d] = useState<FloorLayer | null>(null)
  const study = layout === 'study' && !theatre
  const showPlaybook = !theatre && (study || playbookOpen)
  const showDrawer = !theatre && !study && drawerOpen
  // The replay map's layers, the same choice as the VOD review's.
  const [layers, setLayers] = useState<Layers>(readLayers)
  const toggleLayer = (key: LayerKey) =>
    setLayers(prev => {
      const next = { ...prev, [key]: !prev[key] }
      writeLayers(next)
      return next
    })
  // On by default, saved plays included: the callout names are how a play is read. Remembered per device.
  const [showCallouts, setShowCalloutsState] = useState(() => readFlag('plays.showCallouts', true))
  const setShowCallouts = (next: boolean | ((prev: boolean) => boolean)) =>
    setShowCalloutsState(prev => {
      const value = typeof next === 'function' ? next(prev) : next
      writeFlag('plays.showCallouts', value)
      return value
    })
  // The map-control overlay (§2.9), on by default and remembered per device like the callouts.
  const [showControl, setShowControlState] = useState(() => readFlag('plays.showControl', true))
  const toggleControl = () =>
    setShowControlState(prev => {
      writeFlag('plays.showControl', !prev)
      return !prev
    })
  // Names under the agent tiles, on by default and remembered per device like the callouts.
  const [showNames, setShowNamesState] = useState(() => readFlag('plays.showNames', true))
  // What each agent has left, on a replay: on by default, remembered per device.
  const [showKit, setShowKitState] = useState(() => readFlag('plays.showKit', true))
  const toggleKit = () =>
    setShowKitState(prev => {
      writeFlag('plays.showKit', !prev)
      return !prev
    })
  const toggleNames = () =>
    setShowNamesState(prev => {
      writeFlag('plays.showNames', !prev)
      return !prev
    })
  // The canvas skin (§2.11), remembered per device.
  const [skinId, setSkinIdState] = useState<CanvasSkinId>(readSkin)
  const setSkinId = (next: CanvasSkinId) => {
    writeSkin(next)
    setSkinIdState(next)
  }
  const skin = canvasSkin(skinId)
  // Callout text and agent icon sizes (§2.13), remembered per device.
  const [sizes, setSizesState] = useState<CanvasSizes>(readSizes)
  const setSizes = (next: CanvasSizes) => {
    writeSizes(next)
    setSizesState(next)
  }
  const [playing, setPlaying] = useState(false)
  const [speedMs, setSpeedMs] = useState(DEFAULT_SPEED_MS)
  /** False while an arrow key is held down: the steps flick by without the walk animation. */
  const [animate, setAnimate] = useState(true)
  const [unresolved, setUnresolved] = useState<string[]>([])
  const [hint, setHint] = useState<string | null>(null)

  // Replay mode (§2.8). The replay time lives in `replayMsRef`; the page renders when the
  // mode, the view or the playing state changes, never per frame.
  const [replay, setReplay] = useState<OpenReplay | null>(null)
  /**
   * The match the play was built from (`doc.replay`): kept after Exit, so it saves and reopens.
   * A strat started from a review (§2.29) keeps its round, moment and page with it, for its back link.
   */
  const [replayLink, setReplayLink] = useState<ReplayOrigin | null>(null)
  /** A strategy link's start (§2.29), waiting for its replay to open. */
  const pendingStrat = useRef<ReplayOrigin | null>(null)
  const [replayPlaying, setReplayPlaying] = useState(false)
  const [replaySpeed, setReplaySpeed] = useState(1)
  const [live, setLive] = useState<LiveFrame | null>(null)
  const [view, setView] = useState<ReplayView>('replay')
  const [openingReplay, setOpeningReplay] = useState(false)
  /** "Step captured", over the canvas for a moment. */
  const [toast, setToast] = useState<string | null>(null)
  /** The line-up picker over the map (§2.32). */
  const [lineupsOpen, setLineupsOpen] = useState(false)

  const [replayTab, setReplayTabState] = useState<ReplayTab>(readReplayTab)
  const setReplayTab = (next: ReplayTab) => {
    setReplayTabState(next)
    try {
      localStorage.setItem(REPLAY_TAB_KEY, next)
    } catch {
      /* a tab is not worth an error */
    }
  }
  /** G: a tag on this moment, with no note. */
  const [quickTagOpen, setQuickTagOpen] = useState(false)
  const replayMatchId = replay?.matchId
  const [loadedReview, setLoadedReview] = useState<{ matchId: string; review: ReplayReview | null } | null>(null)
  useEffect(() => {
    if (!replayMatchId) return
    let cancelled = false
    getReplayReview(replayMatchId)
      .catch(() => null)
      .then(review => {
        if (!cancelled) setLoadedReview({ matchId: replayMatchId, review })
      })
    return () => {
      cancelled = true
    }
  }, [replayMatchId])
  const reviewKnown = loadedReview !== null && loadedReview.matchId === replayMatchId
  const replayReview = reviewKnown ? loadedReview.review : null
  // The match's own notes, the VOD review's rows: taken on either page, they are on both.
  const notes = useMatchNotes(replayMatchId, replayReview?.id)
  const replayBundle = replay?.bundle
  /** The review, once its notes can be placed on the replay's clock. */
  const notedReview = useMemo(() => {
    if (!replayReview || replayReview.barrierOffset === null || !replayBundle || replayAnchorMs(replayBundle) === null) return null
    return { ...replayReview, barrierOffset: replayReview.barrierOffset }
  }, [replayReview, replayBundle])
  const noteRounds = useMemo(
    () => (replayBundle ? applyReplayTiming([], replayBundle, id => (id ? registry?.agents.byId.get(id)?.name ?? null : null)) : []),
    [replayBundle, registry],
  )
  const noteMarks = useMemo(
    () => (replayBundle && notedReview ? replayNoteMarks(replayBundle, notedReview.barrierOffset, notes.comments, notes.moments, notes.reviewTags) : []),
    [replayBundle, notedReview, notes.comments, notes.moments, notes.reviewTags],
  )

  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  /** When the strat was last saved (epoch ms), for the header's "Saved 2m ago"; null for one never saved. */
  const [savedAt, setSavedAt] = useState<number | null>(null)

  /** The canvas keeps its own zoom: the page's `+` / `-` / `0` keys and the strip's placement ask it. */
  const canvas = useRef<PlayCanvasHandle>(null)
  /** When Space went down (event time), until its keyup decides whether it was a tap. */
  const spaceDownAt = useRef<number | null>(null)

  /** The replay time, ms: the loop advances it, every replay action reads it. */
  const replayMsRef = useRef(0)
  /**
   * The round shown, set by every jump. Kept rather than read back from the
   * time: a round without an end runs to the next one's buy start, which
   * `roundAt` already counts as the next round.
   */
  const replayRoundRef = useRef<ReplayRound | null>(null)
  /** Bumped by every jump of the replay time: a frame loop started before it stops. */
  const replayEpoch = useRef(0)
  /** The replay's frame and its control grid, each animation frame while it plays: only the canvas reads it. */
  const [frames] = useState(() => createValueStore<ReplayFrame | null>(null))
  /** The replay time, round and control share a few times a second while it plays, and on every jump: only the transport reads it. */
  const [clock] = useState(() => createValueStore<ReplayClock | null>(null))
  /** The replay's map-control grid, advanced by the frame loop and every jump (§2.9). */
  const replayControl = useRef<ReplayControl | null>(null)

  // Resizable side panels (lg and up). Each panel's room is the grid less the rail and the
  // other panel when it is open: the grid has no flex-grow for the hook to read, and its
  // agent strip spans every column. A closed panel or a stacked layout is not re-clamped.
  const isLg = useMediaQuery(LG_QUERY)
  const editorGrid = useRef<HTMLDivElement>(null)
  const playbookRoom = useCallback(() => {
    const grid = editorGrid.current
    if (!grid || !isLg || !showPlaybook) return Number.POSITIVE_INFINITY
    return grid.clientWidth - columnWidth(grid, 'rail') - (showDrawer ? columnWidth(grid, 'drawer') : 0)
  }, [isLg, showPlaybook, showDrawer])
  const drawerRoom = useCallback(() => {
    const grid = editorGrid.current
    if (!grid || !isLg || !showDrawer) return Number.POSITIVE_INFINITY
    return grid.clientWidth - columnWidth(grid, 'rail') - (showPlaybook ? columnWidth(grid, 'playbook') : 0)
  }, [isLg, showPlaybook, showDrawer])
  const playbookSplit = useSplitter({
    initialWidth: 400,
    minWidth: 280,
    maxWidth: 900,
    storageKey: 'plays.playbookWidth',
    side: 'left',
    minOtherSide: CANVAS_MIN_PX,
    available: playbookRoom,
    label: 'Resize the playbook panel',
  })
  const drawerSplit = useSplitter({
    initialWidth: 360,
    minWidth: 280,
    maxWidth: 720,
    storageKey: 'plays.drawerWidth',
    side: 'right',
    minOtherSide: CANVAS_MIN_PX,
    available: drawerRoom,
    label: 'Resize the step panel',
  })
  const playbookSized = isLg && showPlaybook && !study
  const drawerSized = isLg && showDrawer

  const doc = history.present
  // Tags on the user's plays, offered on the strat card (§2.30); this play's own included, which is harmless.
  const { data: allPlays } = useResource(playsResource)
  const tagPool = tagCounts((allPlays ?? []).map(p => parseStratCard(p.play?.card))).map(t => t.tag)
  // The rounds this strat is marked as seen on (§2.31), named by their matches.
  const { data: stratLinks, error: stratLinksError } = useResource(stratRoundsResource)
  const { data: replayMatches } = useResource(replayMatchesResource)
  // The user's line-ups, to add to a step (§2.32).
  const { data: lineupState, error: lineupsError, loading: lineupsLoading } = useResource(lineupsResource)
  const map = mapPick || (loadId ? '' : (mapNames[0] ?? ''))
  const gameMap = map ? registry?.maps.byName.get(map.trim().toLowerCase()) : undefined
  const mapDrawable = Boolean(gameMap?.transform && gameMap.callouts.length > 0)
  // undefined until this browser has looked, so the switch never shows "no pack" first.
  const hasPack = useHasMapPack(gameMap?.name)
  const can3d = stage3dSupported()
  const pack3d = can3d && hasPack === true
  const show3d = dim === '3d' && pack3d && mapDrawable
  // The stage, once opened on a map, stays mounted (paused while 2D) so switching back is instant.
  const [stageMap, setStageMap] = useState<string | null>(null)
  if (show3d && gameMap && stageMap !== gameMap.name) setStageMap(gameMap.name)
  const stageMounted = Boolean(gameMap && pack3d && stageMap === gameMap.name)
  const registryAgents = useMemo(() => (registry ? [...registry.agents.byId.values()] : []), [registry])
  const agentByName = (name: string): GameAgent | undefined => registry?.agents.byName.get(name.trim().toLowerCase())

  const stepCount = doc.steps.length
  const stepAt = Math.min(stepIndex, Math.max(0, stepCount - 1))
  const step: PlayStep | undefined = doc.steps[stepAt]
  const previous = stepAt > 0 ? doc.steps[stepAt - 1] : null
  const isPlaying = playing && stepCount > 1
  const empty = !hasElements(doc)
  /** The canvas shows the replay rather than a step of the play. */
  const inReplay = replay !== null && view === 'replay'

  /** A Deathmatch's best angles, for the Rounds panel (§2.29): the player's kills by spot and facing. */
  const replayAngles = useMemo(() => {
    if (!replay || !isDeathmatchBundle(replay.bundle)) return []
    const me = replay.bundle.players.find(p => p.isMe)
    return me ? bestAngles(replay.bundle, me.subject, gameMap?.callouts ?? []) : []
  }, [replay, gameMap])

  /** The map's playable cells, for the control overlay (§2.9); null while it loads. */
  const mask = useMapMask(gameMap)
  /** On a designed or captured step, the overlay is the steady state of its agents; the replay view's comes with its frame. */
  const stepControl = useMemo(() => {
    const transform = gameMap?.transform
    if (!showControl || inReplay || !mask || !step || !gameMap || !transform) return null
    return instantControl(mask, presencesOf(step, gameMap.callouts, transform), sigmaFor(transform))
  }, [showControl, inReplay, mask, step, gameMap])
  /**
   * The mask a replay's overlay runs on: the map's, with the overlay on, once
   * the map shown is the replay's own (opening a match switches the map, and
   * its mask loads after).
   */
  const controlMaskFor = (open: OpenReplay | null): Uint8Array | null => {
    if (!showControl || !mask || !open) return null
    const own = open.bundle.match.mapUuid ? registry?.maps.byId.get(open.bundle.match.mapUuid) : undefined
    return own && own !== gameMap ? null : mask
  }
  const replayMask = controlMaskFor(replay)
  const pawnIds = useMemo(() => (replay ? pawnEffectIds(replay.bundle, replay.ids) : null), [replay])
  const { cones: coneLayer, trails: trailLayer, utility: utilityLayer, pawns: pawnLayer } = layers
  // Loaded for every replay: view cones use it, and a Recon Bolt lights only what it can see (§2.35).
  const sight = useSightGrid(replay ? gameMap : null)
  // The replay's abilities the 3D stage draws with the game's models (§2.39): Raze's, Sova's, Clove's Ruse and Meddle, Cypher's, Reyna's Leer and Chamber's. Shown by
  // the same layers as their 2D symbols; while the stage draws them (their kinds are in the pack on this
  // device), their symbols stay off the floor.
  const [kinds3d, setKinds3d] = useState<ReadonlySet<string> | null>(null)
  const shapes3d = useMemo(
    () => (replay ? [...razeShapes(replay.bundle), ...sovaShapes(replay.bundle), ...cloveShapes(replay.bundle), ...cypherShapes(replay.bundle), ...reynaShapes(replay.bundle), ...chamberShapes(replay.bundle), ...meddleShapes(replay.bundle), ...fadeShapes(replay.bundle), ...omenShapes(replay.bundle), ...phoenixShapes(replay.bundle), ...kayoShapes(replay.bundle), ...deadlockShapes(replay.bundle), ...devourShapes(replay.bundle), ...killjoyShapes(replay.bundle), ...gekkoShapes(replay.bundle), ...hushShapes(replay.bundle), ...yoruShapes(replay.bundle), ...sageShapes(replay.bundle), ...jettShapes(replay.bundle), ...brimstoneShapes(replay.bundle), ...neonShapes(replay.bundle), ...tejoShapes(replay.bundle), ...vetoShapes(replay.bundle), ...skyeShapes(replay.bundle), ...miksShapes(replay.bundle), ...vyseShapes(replay.bundle), ...breachShapes(replay.bundle), ...waylayShapes(replay.bundle)].sort((a, b) => a.from - b.from) : null),
    [replay],
  )
  const drawn3d = useMemo(() => {
    if (!replay || !shapes3d || !show3d || !kinds3d) return null
    const drawn = new Set<string>()
    for (const shape of shapes3d) {
      if (!kinds3d.has(shape.kind)) continue
      for (const index of shape.effects) drawn.add(replay.ids.forEffect(index))
    }
    return drawn
  }, [replay, shapes3d, show3d, kinds3d])
  const layerShows = useCallback((id: string) => (pawnIds?.has(id) ? pawnLayer : utilityLayer), [pawnIds, pawnLayer, utilityLayer])
  const abilities3d = useMemo(
    () =>
      replay && shapes3d
        ? { shapes: shapes3d.filter(shape => layerShows(replay.ids.forEffect(shape.effect))), time: () => replayMsRef.current }
        : null,
    [replay, shapes3d, layerShows],
  )
  const abilityVisible = useCallback((id: string) => !drawn3d?.has(id) && layerShows(id), [drawn3d, layerShows])
  const motionAt = useMemo(
    () =>
      replay && (coneLayer || trailLayer)
        ? (t: number, shown: PlayStep) =>
            frameMotion(replay.bundle, t, replay.transform, replay.ids, {
              cones: coneLayer,
              trails: trailLayer,
              sight,
              blockers: coneLayer ? sightBlockers(shown, replay.transform) : null,
            })
        : null,
    [replay, coneLayer, trailLayer, sight],
  )

  const killsAt = useMemo(
    () =>
      replay
        ? (t: number) => killMarks(replay.bundle, t, roundAt(replay.bundle, t), replay.transform, replay.ids, replay.lookup, s => replay.players.get(s))
        : null,
    [replay],
  )

  /** What Save writes: the doc, with the match it was built from. */
  const savedDoc: PlayDoc = replayLink ? { ...doc, replay: replayLink } : doc
  const dirty = snapshotOf({ title, map, side, doc: savedDoc }) !== snapshot

  // ── History ───────────────────────────────────────────────────────────────

  /** Every change of the play: pushed on the undo stack. A key coalesces a run of typing into one step. */
  const commitWith = (fn: (d: PlayDoc) => PlayDoc, key: string | null = null) =>
    setHistory(h => pushHistory(h, fn(h.present), key))

  const commit = (next: PlayDoc) => commitWith(() => next)

  /** The strat card (§2.30): kept on the doc while it holds something, dropped when cleared. */
  const setCard = (card: StratCard, key?: string) =>
    commitWith(d => {
      if (!isEmptyCard(card)) return { ...d, card }
      const next = { ...d }
      delete next.card
      return next
    }, key ?? null)

  /** The active step through `fn`, by id so playback moving on cannot hit the wrong one. */
  const editStep = (fn: (s: PlayStep) => PlayStep, key: string | null = null, prune = false) => {
    const stepId = step?.id
    commitWith(d => {
      const next = { ...d, steps: d.steps.map(s => (s.id === stepId ? fn(s) : s)) }
      return prune ? pruneComp(next) : next
    }, key)
  }

  const undo = () => {
    setHistory(undoHistory)
    setSelectedId(null)
    setPending(null)
  }

  const redo = () => {
    setHistory(redoHistory)
    setSelectedId(null)
    setPending(null)
  }

  // ── Loading ───────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!loadId) return
    let cancelled = false
    getPlay(loadId)
      .then(play => {
        if (cancelled) return
        if (!play) {
          setLoad('missing')
          return
        }
        let parsed: PlayDoc | null = null
        if (play.play != null) {
          try {
            parsed = parsePlayDoc(play.play)
          } catch (e) {
            if (!(e instanceof PlayDocError)) throw e
            // Shown, and the doc left blank.
            setError(e.message)
          }
        }
        const loaded = ensureStep(parsed ?? emptyPlayDoc([], play.side), play.side)
        setTitle(play.title)
        setMapPick(play.map)
        setSide(play.side)
        setHistory(historyOf(loaded))
        setReplayLink(loaded.replay ?? null)
        // A play with something drawn opens on the map; an empty one on its panel.
        setDrawerOpen(!hasElements(loaded))
        setSnapshot(snapshotOf({ title: play.title, map: play.map, side: play.side, doc: loaded }))
        setSavedAt(savedAtOf(play.updated_at))
        setLoad('ready')
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setError(messageOf(e))
        setLoad('failed')
      })
    return () => {
      cancelled = true
    }
  }, [loadId])

  // Playback loops through the steps until paused or a step is picked.
  useEffect(() => {
    if (!isPlaying) return
    const timer = setInterval(() => setStepIndex(i => (Math.min(i, stepCount - 1) + 1) % stepCount), speedMs)
    return () => clearInterval(timer)
  }, [isPlaying, stepCount, speedMs])

  useEffect(() => {
    if (!savedFlash) return
    const timer = setTimeout(() => setSavedFlash(false), SAVED_FLASH_MS)
    return () => clearTimeout(timer)
  }, [savedFlash])

  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(null), HINT_MS)
    return () => clearTimeout(timer)
  }, [hint])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  // The replay plays: wall time × speed, a frame per animation frame into the canvas' store
  // with the control grid advanced to it (§2.9), the clock and the share every 50 ms, until
  // the end of the round shown, where it pauses.
  useEffect(() => {
    if (!replay || !replayPlaying) return
    const { bundle, lookup, transform, ids } = replay
    const playerOf = (subject: string) => replay.players.get(subject)
    const round = replayRoundRef.current ?? roundAt(bundle, replayMsRef.current)
    const { end } = roundSpan(bundle, round)
    const epoch = replayEpoch.current
    let raf = 0
    let last: number | null = null
    let clockAt = Number.NEGATIVE_INFINITY
    let share: ControlShare | null = clock.get()?.share ?? null
    const tick = (now: number) => {
      if (replayEpoch.current !== epoch) return
      const t = Math.min(end, replayMsRef.current + (last === null ? 0 : (now - last) * replaySpeed))
      last = now
      replayMsRef.current = t
      const control = replayMask ? advanceControl(replayControl, replay, round, t, replayMask) : null
      frames.set({ step: frameStep(bundle, t, lookup, transform, ids, round, playerOf), control })
      const over = t >= end
      if (over || now - clockAt >= CLOCK_MS) {
        share = control ? controlShare(control) : null
        clock.set({ ms: t, round, share })
        clockAt = now
      }
      if (over) setReplayPlaying(false)
      else raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      // Paused: the clock shows the very frame the canvas holds.
      if (replayEpoch.current === epoch) clock.set({ ms: replayMsRef.current, round, share })
    }
  }, [replay, replayPlaying, replaySpeed, replayMask, frames, clock])

  // Paused, the overlay follows the toggle and the mask (which loads after the replay opens)
  // on the frame shown; an edited frame keeps it, drawn as of the replay time.
  useEffect(() => {
    if (!replay || replayPlaying) return
    const shown = frames.get()
    if (!shown) return
    const t = replayMsRef.current
    const round = replayRoundRef.current ?? roundAt(replay.bundle, t)
    const control = replayMask ? advanceControl(replayControl, replay, round, t, replayMask) : null
    if (control === shown.control) return
    frames.set({ step: shown.step, control })
    clock.set({ ms: t, round, share: control ? controlShare(control) : null })
  }, [replay, replayPlaying, replayMask, frames, clock])

  // ── Steps ─────────────────────────────────────────────────────────────────

  /** A step from the rail or the arrows; with a replay open it pauses it and shows the step. */
  const pickStep = (i: number) => {
    setPlaying(false)
    setStepIndex(Math.max(0, Math.min(stepCount - 1, i)))
    if (replay) {
      setReplayPlaying(false)
      setView('steps')
    }
  }

  /** A copy of that step, the active one unless told (ids kept, so agents walk), right after it. */
  const addStep = (after: number = stepAt) => {
    const source = doc.steps[after]
    if (!source || stepCount >= MAX_STEPS) return
    const at = after + 1
    const added = copyStep(source, STEP_NAMES[side][at] ?? `Step ${at + 1}`)
    commitWith(d => ({ ...d, steps: [...d.steps.slice(0, at), added, ...d.steps.slice(at)] }))
    setPlaying(false)
    setStepIndex(at)
  }

  /** The Study layout's button: a new step after this one, named after the guide's chapter. */
  const newStepAtChapter = (title: string, seconds: number) => {
    if (!step || stepCount >= MAX_STEPS) {
      setToast(`A strat holds at most ${MAX_STEPS} steps`)
      return
    }
    const at = stepAt + 1
    const added = { ...copyStep(step, truncate(title, 40)), caption: `Guide ${formatTime(seconds)}: ${title}` }
    commitWith(d => ({ ...d, steps: [...d.steps.slice(0, at), added, ...d.steps.slice(at)] }))
    setPlaying(false)
    setStepIndex(at)
  }

  const removeStep = (i: number) => {
    if (stepCount <= 1) return
    const stepId = doc.steps[i]?.id
    commitWith(d => pruneComp({ ...d, steps: d.steps.filter(s => s.id !== stepId) }))
    setPlaying(false)
    setStepIndex(i < stepAt ? stepAt - 1 : Math.min(stepAt, stepCount - 2))
  }

  /** Everything drawn on that step, off: any step's menu asks, not only the active one's. */
  const clearStep = (index: number = stepAt) => {
    const stepId = doc.steps[index]?.id
    if (!stepId) return
    commitWith(d => pruneComp({ ...d, steps: d.steps.map(s => (s.id === stepId ? { ...s, elements: [] } : s)) }))
    if (index !== stepAt) return
    setSelectedId(null)
    setPending(null)
  }

  const clearAll = () => {
    commitWith(d => pruneComp({ ...d, steps: d.steps.map(s => ({ ...s, elements: [] })) }))
    setSelectedId(null)
    setPending(null)
  }

  // ── Map edits ─────────────────────────────────────────────────────────────

  const onCanvasChange = (next: PlayStep) => {
    commitWith(d => {
      const before = d.steps.find(s => s.id === next.id)
      if (!before) return d
      const changed = { ...d, steps: d.steps.map(s => (s.id === next.id ? next : s)) }
      return lostElements(before, next) ? pruneComp(changed) : changed
    })
  }

  /** What the canvas shows: the active step, or in the replay view the edited frame, else the frame. */
  const shownStep = (): PlayStep | undefined => (inReplay ? (live?.step ?? frames.get()?.step) : step)

  /**
   * An edit of the paused replay frame. The first copies the frame into the
   * live frame with a step id of its own and its replay time; the next ones
   * edit that copy. Not on the undo stack: Capture is what enters the play.
   */
  const onFrameChange = (next: PlayStep) => {
    const t = replayMsRef.current
    setLive(l => ({ step: l ? next : { ...next, id: newId(), replayMs: t }, captured: false }))
  }

  /** An edit of what the canvas shows: the active step through history, or the paused frame. None while a replay plays. */
  const editShown = (fn: (s: PlayStep) => PlayStep, prune = false) => {
    if (!inReplay) {
      editStep(fn, null, prune)
      return
    }
    const base = replayPlaying ? undefined : shownStep()
    if (base) onFrameChange(fn(base))
  }

  /** From the drawer's list, which is the active step's. */
  const removeElement = (id: string) => {
    editStep(s => withoutElement(s, id), null, true)
    if (selectedId === id) setSelectedId(null)
  }

  /** Delete / Backspace: the selection off what the canvas shows, the paused replay frame included. */
  const removeShown = (id: string) => {
    if (inReplay && replayPlaying) return
    editShown(s => withoutElement(s, id), true)
    if (selectedId === id) setSelectedId(null)
  }

  /** Selecting an agent on the map opens its abilities; clicking empty map closes them unless one is armed. */
  const onCanvasSelect = (id: string | null) => {
    setSelectedId(id)
    const shown = shownStep()
    const el = id && shown ? elementAt(shown, id) : null
    if (el?.kind === 'agent') setPopoverAgent(el.agent)
    else if (id === null && !pending) setPopoverAgent(null)
  }

  const chooseTool = (next: Tool) => {
    setTool(next)
    setPending(null)
  }

  /**
   * A tile of the strip: an agent already on the map for the current team is
   * selected; otherwise it is placed at the middle of the view, joining the
   * comp when it is an ally. A sixth ally is refused, not placed: a saved play
   * with an ally outside the comp would not open again. On a paused replay
   * frame the agent joins the frame, and the comp when the frame is captured.
   */
  // ── Line-ups (§2.32) ──────────────────────────────────────────────────────

  /**
   * Adds a line-up to the step: its throw, linked back to it, and that
   * agent's ally sent to where they stand (moved, or added while the comp has
   * room). The throw is selected, so its card shows.
   */
  const addLineup = (lineup: Lineup) => {
    if (!step || inReplay) return
    const stepId = step.id
    const ids = { ability: newId(), agent: newId() }
    const placed = placeLineup(step, doc.comp, lineup, ids)
    commitWith(d => {
      const at = d.steps.find(s => s.id === stepId)
      if (!at) return d
      const next = placeLineup(at, d.comp, lineup, ids)
      return { ...d, comp: next.comp, steps: d.steps.map(s => (s.id === stepId ? next.step : s)) }
    })
    setSelectedId(placed.ability.id)
    setPending(null)
    setPopoverAgent(null)
    setToast(placed.agent === 'moved' ? `${lineup.agent} moved to where they stand` : placed.agent === 'added' ? `${lineup.agent} added where they stand` : 'Comp is full: only the throw was added')
  }

  const pickAgent = (agent: GameAgent) => {
    const shown = shownStep()
    if (!shown || !gameMap || (inReplay && replayPlaying)) return
    const existing = shown.elements.find(
      (e): e is AgentElement => e.kind === 'agent' && e.team === team && sameName(e.agent, agent.name),
    )
    if (existing) {
      setSelectedId(existing.id)
      setPopoverAgent(existing.agent)
      return
    }
    const compName = doc.comp.find(name => sameName(name, agent.name))
    if (!inReplay && team === 'ally' && !compName && doc.comp.length >= MAX_COMP) {
      setHint('Comp is full')
      return
    }
    // The middle of what the canvas shows, zoomed or not; the map's centre before it is mounted.
    const centre =
      canvas.current?.visibleCentre() ?? viewToImage(sceneViewport(gameMap), 500, 500, sceneTurns(gameMap, side))
    // Set down clear of agents already there: the map shows positions exactly, so a stack would hide one.
    const taken = shown.elements.filter((e): e is AgentElement => e.kind === 'agent')
    const isFree = (u: number) => !taken.some(e => e.at.u !== undefined && e.at.v !== undefined && Math.hypot(e.at.u - u, e.at.v - centre.v) < PLACE_CLEAR)
    let freeU = centre.u
    while (!isFree(freeU) && freeU < 1 - PLACE_CLEAR) freeU += PLACE_CLEAR
    const el: AgentElement = {
      kind: 'agent',
      id: newId(),
      agent: compName ?? agent.name,
      team,
      at: { u: freeU, v: centre.v },
    }
    if (inReplay) {
      onFrameChange(withElement(shown, el))
    } else {
      const joins = team === 'ally' && !compName
      const stepId = shown.id
      commitWith(d => ({
        ...d,
        comp: joins ? [...d.comp, agent.name] : d.comp,
        steps: d.steps.map(s => (s.id === stepId ? withElement(s, el) : s)),
      }))
    }
    setSelectedId(el.id)
    setPopoverAgent(el.agent)
    setPending(null)
  }

  // ── Drawer edits ──────────────────────────────────────────────────────────

  const setNote = (id: string, note: string) =>
    editStep(s => {
      const el = elementAt(s, id)
      return el?.kind === 'agent' ? withElement(s, { ...el, note: note || undefined }) : s
    }, `note:${step?.id}:${id}`)

  /** One spike carrier per step: giving it to one ally takes it from the others. */
  const toggleSpike = (id: string) =>
    editStep(s => ({
      ...s,
      elements: s.elements.map(e => {
        if (e.kind !== 'agent' || e.team !== 'ally') return e
        if (e.id === id) return { ...e, spike: e.spike ? undefined : true }
        return e.spike ? { ...e, spike: undefined } : e
      }),
    }))

  const abilityName = (agent: string, slot: AbilitySlot | null) =>
    slot ? (agentByName(agent)?.abilities.find(a => a.slot === slot)?.name ?? null) : null

  // ── View ─────────────────────────────────────────────────────────────────

  const resetView = () => {
    setStepIndex(0)
    setSelectedId(null)
    setPending(null)
    setPlaying(false)
  }

  const changeSide = (next: PlaySide) => {
    if (next === side) return
    // On the doc as it is by then: a replay jump can capture a step just before it turns the side.
    commitWith(d => (isPristine(d, side) ? emptyPlayDoc([], next) : d))
    setSide(next)
  }

  /**
   * A round of a replay, converted (§2.7): its map when the registry knows it,
   * its side, its steps as one undo step, its title.
   */
  const loadReplayPlay = (play: ReplayPlay) => {
    const mapName = play.mapUuid ? registry?.maps.byId.get(play.mapUuid)?.name : undefined
    if (mapName) setMapPick(mapName)
    setSide(play.side)
    commit(ensureStep(play.doc, play.side))
    resetView()
    setTitle(truncate(play.title, TITLE_MAX) || UNTITLED)
  }

  // ── Replay mode (§2.8) ────────────────────────────────────────────────────

  const currentRound = (open: OpenReplay) => replayRoundRef.current ?? roundAt(open.bundle, replayMsRef.current)

  /**
   * The replay at `t`, held inside `round` (by default the round of `t`): the
   * frame into the canvas' store, the clock, and the round's side through the
   * rail's own setter, so the map turns with it. A frame loop still running
   * stops here.
   */
  const showReplayAt = (open: OpenReplay, t: number, round: ReplayRound = roundAt(open.bundle, t)) => {
    const span = roundSpan(open.bundle, round)
    const at = Math.max(span.start, Math.min(span.end, t))
    replayEpoch.current += 1
    replayMsRef.current = at
    replayRoundRef.current = round
    const openMask = controlMaskFor(open)
    const control = openMask ? advanceControl(replayControl, open, round, at, openMask) : null
    frames.set({ step: frameStep(open.bundle, at, open.lookup, open.transform, open.ids, round, s => open.players.get(s)), control })
    clock.set({ ms: at, round, share: control ? controlShare(control) : null })
    changeSide(roundSide(round))
  }

  /**
   * The frame shown as a strat step: named by its round clock, captioned by the
   * nearest tick within 2 s (else the round's side and outcome).
   */
  const stepFromFrame = (open: OpenReplay, source: PlayStep): PlayStep => {
    const t = source.replayMs ?? replayMsRef.current
    const round = currentRound(open)
    const name = formatRoundClock(round, t)
    const near = roundTicks(open.bundle, round, open.nameOf)
      .filter(tick => Math.abs(tick.t - t) <= TICK_NEAR_MS)
      .sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0]
    return {
      ...source,
      // A throw caught mid-air is kept as thrown: the strat shows where it lands, not the frame.
      // A strat shows intent, not a frame: a throw in flight is kept landed, and no time-left ring.
      elements: source.elements.filter(el => el.kind !== 'marker' || el.type !== 'orb').map(el => {
        if (el.kind === 'agent') {
          const agent = { ...el }
          delete agent.kit
          delete agent.hp
          delete agent.armor
          delete agent.blind
          delete agent.revealed
          return agent
        }
        if (el.kind !== 'ability') return el
        const landed = { ...el }
        delete landed.progress
        delete landed.life
        delete landed.seconds
        delete landed.age
        delete landed.family
        delete landed.trail
        delete landed.flyer
        delete landed.course
        delete landed.reach
        return landed
      }),
      id: newId(),
      name,
      caption: `${name} · ${near?.label ?? roundFacts(round)}`,
      replayMs: t,
    }
  }

  /**
   * The frame shown, edited or not, as a new step after the active one: named
   * by its round clock, captioned by the nearest tick within 2 s (else the
   * round's side and outcome), its allies joined to the comp, one undo step,
   * selected in the rail. Into an untouched blank play it replaces the blank
   * steps instead of landing among them. False when the play is full.
   */
  const capture = (source: PlayStep | null = live?.step ?? frames.get()?.step ?? null): boolean => {
    if (!replay || !source) return false
    const pristine = isPristine(doc, side)
    if (!pristine && stepCount >= MAX_STEPS) return false
    const fitted = fitComp(pristine ? [] : doc.comp, stepFromFrame(replay, source))
    const at = pristine ? 0 : stepAt + 1
    const steps = pristine ? [fitted.step] : [...doc.steps.slice(0, at), fitted.step, ...doc.steps.slice(at)]
    commit({ ...doc, comp: fitted.comp, steps })
    setStepIndex(at)
    setPlaying(false)
    setLive(l => (l && l.step === source ? { ...l, captured: true } : l))
    return true
  }

  /** Before the replay time moves: an edited frame not captured yet becomes a step (with a toast), then the live frame goes. */
  const settleLive = () => {
    if (live && !live.captured) setToast(capture(live.step) ? 'Step captured' : 'The strat is full: the edit was not captured')
    setLive(null)
  }

  /** Opens a match in the replay mode at `t`, paused, on its map. The error line says why when its positions cannot be placed. */
  const enterReplay = (matchId: string, bundle: ReplayBundle, t: number) => {
    if (!registry) return
    let context: ReplayContext
    try {
      context = replayContext(bundle, registry)
    } catch (e) {
      setError(messageOf(e))
      return
    }
    if (replay) settleLive()
    const agentOf = new Map(bundle.players.map(p => [p.subject, p.agentId]))
    const open: OpenReplay = {
      ...context,
      matchId,
      bundle,
      ids: createFrameIds(),
      nameOf: subject => context.lookup(agentOf.get(subject) ?? null)?.name ?? 'Agent',
      players: new Map(),
    }
    // The players' names come from Henrik: every later frame carries them, and the
    // frame on screen (edited or not) gets them when they land.
    void fetchPlayerNames(matchId, import.meta.env.VITE_HENRIK_API_KEY).then(names => {
      if (names.size === 0) return
      const byId = new Map<string, string>()
      for (const [subject, name] of names) {
        open.players.set(subject, name)
        byId.set(open.ids.forSubject(subject), name)
      }
      const named = (shown: PlayStep): PlayStep => ({
        ...shown,
        elements: shown.elements.map(el => (el.kind === 'agent' && !el.player && byId.has(el.id) ? { ...el, player: byId.get(el.id) } : el)),
      })
      const shown = frames.get()
      if (shown) frames.set({ ...shown, step: named(shown.step) })
      setLive(prev => (prev ? { ...prev, step: named(prev.step) } : prev))
    })
    const mapName = bundle.match.mapUuid ? registry.maps.byId.get(bundle.match.mapUuid)?.name : undefined
    if (mapName) setMapPick(mapName)
    // A strat started from a match is named after it until the user renames it.
    if (title === UNTITLED) setTitle(truncate(`${mapName ?? 'Match'} · ${bundle.match.recordedAt.slice(0, 10)} · from replay`, TITLE_MAX))
    setReplay(open)
    setReplayLink(prev => (prev?.matchId === matchId ? prev : { matchId }))
    setDrawerOpen(true)
    setReplayPlaying(false)
    setPlaying(false)
    setLive(null)
    setView('replay')
    setSelectedId(null)
    setPending(null)
    showReplayAt(open, t)
  }

  /** **Play match** from the picker: round 1's barrier drop. */
  const playMatch = (bundle: ReplayBundle, matchId: string) => enterReplay(matchId, bundle, barrierOf(bundle, firstRound(bundle)))

  /** **Open replay** on a play built from one: at the active step's moment, else round 1's barrier drop. */
  const openReplay = () => {
    if (!replayLink || openingReplay) return
    const matchId = replayLink.matchId
    const at = step?.replayMs
    setOpeningReplay(true)
    getReplayBundle(matchId)
      .then(bundle => {
        if (!bundle) throw new Error('The match this strat came from has no replay attached any more.')
        enterReplay(matchId, bundle, at ?? barrierOf(bundle, firstRound(bundle)))
      })
      .catch((e: unknown) => setError(messageOf(e)))
      .finally(() => setOpeningReplay(false))
  }

  /** Exit keeps the captured steps and drops the live frame. */
  const exitReplay = () => {
    replayEpoch.current += 1
    replayRoundRef.current = null
    replayControl.current = null
    clock.set(null)
    setReplay(null)
    setReplayPlaying(false)
    setLive(null)
    setView('replay')
    setSelectedId(null)
    frames.set(null)
  }

  const playReplay = () => {
    if (!replay) return
    settleLive()
    setView('replay')
    setPlaying(false)
    const round = currentRound(replay)
    const span = roundSpan(replay.bundle, round)
    // At the round's end, play starts it over, the way a video player does.
    if (replayMsRef.current >= span.end) showReplayAt(replay, span.start, round)
    setReplayPlaying(true)
  }

  const toggleReplay = () => (replayPlaying ? setReplayPlaying(false) : playReplay())

  /** The replay at `t`, paused, in the replay view: the scrubber, a nudge, a round chip, Back to replay. */
  const seekReplay = (t: number, round?: ReplayRound) => {
    if (!replay) return
    settleLive()
    setReplayPlaying(false)
    setPlaying(false)
    setView('replay')
    showReplayAt(replay, t, round)
  }

  const jumpToRound = (n: number) => {
    const round = replay?.bundle.rounds.find(r => r.n === n)
    if (replay && round) seekReplay(barrierOf(replay.bundle, round), round)
  }

  /** A note's video second, on the replay. */
  const seekToNote = (seconds: number) => {
    if (replay && notedReview) seekReplay(videoSecondsToReplayMs(replay.bundle, notedReview.barrierOffset, seconds))
  }

  /** T: the replay holds still and the review's editor opens on this moment. */
  const takeNote = () => {
    setReplayPlaying(false)
    setReplayTab('notes')
    setDrawerOpen(true)
    if (notedReview) notes.beginNote()
    else setToast('Notes need this match’s video, synced on its review page')
  }

  /** G: a tag on this moment, with no note. */
  const quickTag = () => {
    setReplayPlaying(false)
    if (notedReview) setQuickTagOpen(true)
    else setToast('Tags need this match’s video, synced on its review page')
  }

  const nudgeReplay = (ms: number) => {
    if (replay) seekReplay(replayMsRef.current + ms, currentRound(replay))
  }

  /** From the steps view: the replay at the active step's moment when it has one, else where it was. */
  const backToReplay = () => {
    if (step?.replayMs !== undefined) seekReplay(step.replayMs)
    else setView('replay')
  }

  /**
   * Strategy mode (§2.29), once its replay is open: the frame the review was
   * paused on becomes step 1, "What happened", with the enemies kept where
   * they were (seen, drawn faded), and a copy of it step 2, "The plan", open
   * in the steps view to draw on. It waits for the players' names, so the strat
   * keeps who was where. Guarded by the ref, not by a dependency list.
   */
  useEffect(() => {
    const origin = pendingStrat.current
    if (!replay || !origin || replay.matchId !== origin.matchId) return
    pendingStrat.current = null
    const open = replay
    void fetchPlayerNames(open.matchId, import.meta.env.VITE_HENRIK_API_KEY).then(() => {
      const source = frames.get()?.step
      if (!source) return
      const shot = stepFromFrame(open, source)
      const elements = shot.elements.map(el => (el.kind === 'agent' && el.team === 'enemy' ? { ...el, seen: true } : el))
      const fitted = fitComp([], { ...shot, name: STRAT_FIRST, elements })
      const plan = copyStep(fitted.step, STRAT_PLAN)
      commitWith(d => ({ ...d, comp: fitted.comp, steps: [fitted.step, plan] }))
      setStepIndex(1)
      setPlaying(false)
      setReplayPlaying(false)
      setLive(null)
      setView('steps')
    })
  })

  useEffect(() => {
    if (deepLinked.current || loadId !== undefined || !registry || !empty || !deepLink.replay) return
    deepLinked.current = true
    const matchId = deepLink.replay
    const said = deepLink.round
    const round = said === null ? null : Number(said)
    const snapshots = deepLink.mode === 'steps'
    // Cleared at once, so a reload does not load the match over the user's work.
    setSearchParams({}, { replace: true })
    const bundleLoad =
      round !== null && !(Number.isInteger(round) && round >= 1)
        ? Promise.reject(new Error('The replay link names no round.'))
        : getReplayBundle(matchId)
    bundleLoad
      .then(bundle => {
        if (!bundle) throw new Error('That match has no replay attached.')
        // A Deathmatch is one round with nothing to import as steps: it always opens in the
        // replay mode at its start, whatever `&round` or `&mode=steps` say (§2.19).
        if (isDeathmatchBundle(bundle)) {
          enterReplay(matchId, bundle, barrierOf(bundle, firstRound(bundle)))
          return
        }
        if (snapshots && round === null) throw new Error('The replay link names no round.')
        const picked = round === null ? firstRound(bundle) : bundle.rounds.find(r => r.n === round)
        if (!picked) throw new Error(`The replay has no round ${round}.`)
        // `&mode=steps` is the §2.7 snapshot import; otherwise the replay mode at the round's barrier, paused,
        // or at `&t` when it falls in the round; `&strat` makes that moment a strat's start (§2.29).
        if (snapshots) {
          loadReplayPlay(replayRoundToPlay(bundle, picked.n, registry))
          return
        }
        const span = roundSpan(bundle, picked)
        const asked = parseReplayTime(deepLink.t)
        const at = asked !== null && asked >= span.start && asked <= span.end ? asked : barrierOf(bundle, picked)
        const page = parseStratPage(deepLink.strat)
        enterReplay(matchId, bundle, at)
        if (page) {
          const origin: ReplayOrigin = { matchId, round: picked.n, ms: at, page }
          pendingStrat.current = origin
          setReplayLink(origin)
          const mapName = bundle.match.mapUuid ? registry.maps.byId.get(bundle.match.mapUuid)?.name : undefined
          setTitle(truncate(`${mapName ?? 'Match'} · ${formatRoundClock(picked, at)} · strat`, TITLE_MAX))
        }
      })
      .catch((e: unknown) => setError(messageOf(e)))
  })

  // ── Save, delete ──────────────────────────────────────────────────────────

  const save = async () => {
    if (!dirty || saving || !map) return
    const savedTitle = title.trim() || UNTITLED
    const input: PlayInput = {
      title: savedTitle,
      map,
      map_uuid: gameMap?.uuid ?? null,
      side,
      comp: doc.comp,
      brief: '',
      play: savedDoc,
      composed_with: null,
    }
    setSaving(true)
    setError(null)
    try {
      if (savedId) {
        await updatePlay(savedId, input)
      } else {
        const created = await createPlay(input)
        setSavedId(created.id)
        onCreated(created.id)
        navigate(`/plays/${created.id}`, { replace: true })
      }
      setTitle(savedTitle)
      setMapPick(map)
      setSnapshot(snapshotOf({ title: savedTitle, map, side, doc: savedDoc }))
      setSavedAt(Date.now())
      setSavedFlash(true)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setSaving(false)
    }
  }

  /** False when the delete failed; the error line says why. */
  const remove = async (): Promise<boolean> => {
    if (!savedId) return false
    setError(null)
    try {
      await deletePlay(savedId)
      navigate('/plays')
      return true
    } catch (e) {
      setError(messageOf(e))
      return false
    }
  }

  // ── Keys ──────────────────────────────────────────────────────────────────

  // Re-bound every render so the handlers see the current play.
  useEffect(() => {
    if (load !== 'ready') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target) || inPlaybookPanel(e.target)) return
      const key = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (e.altKey) return
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault()
          undo()
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault()
          redo()
        }
        return
      }
      if (e.altKey) return
      if (e.key === 'Escape') {
        if (notes.captureOpen || quickTagOpen) {
          notes.closeCapture()
          setQuickTagOpen(false)
          return
        }
        if (theatre && !selectedId && !pending && !popoverAgent) setTheatre(false)
        setPending(null)
        setSelectedId(null)
        setPopoverAgent(null)
        setLineupsOpen(false)
      } else if (key === 'f') {
        setTheatre(t => !t)
      } else if (key === 'k') {
        const next = nextCanvasSkin(skinId, e.shiftKey ? -1 : 1)
        setSkinId(next)
        setToast(`Skin: ${CANVAS_SKINS[next].name}`)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selectedId) return
        e.preventDefault()
        removeShown(selectedId)
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        if (e.repeat) setAnimate(false)
        pickStep(stepAt + (e.key === 'ArrowLeft' ? -1 : 1))
      } else if (e.key === ' ') {
        // Also keeps a focused button from being clicked by the same key.
        e.preventDefault()
        // Playback waits for the keyup: Space held is the canvas' pan key.
        if (!e.repeat) spaceDownAt.current = e.timeStamp
      } else if (e.key === '+' || e.key === '=') {
        canvas.current?.zoomIn()
      } else if (e.key === '-') {
        canvas.current?.zoomOut()
      } else if (e.key === '0') {
        canvas.current?.resetZoom()
      } else if ((e.key === ',' || e.key === '.') && replay) {
        e.preventDefault()
        nudgeReplay(e.key === ',' ? -NUDGE_MS : NUDGE_MS)
      } else if (inReplay && !e.shiftKey && key === 't') {
        // The review's key. The Text tool is still on the rail.
        e.preventDefault()
        takeNote()
      } else if (inReplay && !e.shiftKey && key === 'g') {
        e.preventDefault()
        quickTag()
      } else if (!e.shiftKey && TOOL_KEYS[key]) {
        chooseTool(TOOL_KEYS[key])
      } else if (key.length === 1 && key >= '1' && key <= '4') {
        const picked = ROLE_KEYS[Number(key) - 1]
        setRole(r => (r === picked ? null : picked))
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        setAnimate(true)
      } else if (e.key === ' ') {
        const downAt = spaceDownAt.current
        spaceDownAt.current = null
        if (downAt === null || isEditable(e.target) || inPlaybookPanel(e.target)) return
        e.preventDefault()
        if (e.timeStamp - downAt >= SPACE_TAP_MS) return
        // In the replay view Space plays the match, not the step walk.
        if (replay && view === 'replay') toggleReplay()
        else if (stepCount > 1) setPlaying(p => !p)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  })

  // ── Render ────────────────────────────────────────────────────────────────

  const placed = useMemo(() => {
    const byAgent = new Map<string, Team[]>()
    for (const e of step?.elements ?? []) {
      if (e.kind !== 'agent') continue
      const key = e.agent.toLowerCase()
      byAgent.set(key, [...(byAgent.get(key) ?? []), e.team])
    }
    return byAgent
  }, [step])

  const popoverGameAgent = popoverAgent ? agentByName(popoverAgent) : undefined
  const abilityIcon = (agent: string, slot: AbilitySlot | null) =>
    slot ? (agentByName(agent)?.abilities.find(a => a.slot === slot)?.icon ?? undefined) : undefined
  /** Where a placed ability lands, for the panel's Utility list: its callout, or the one nearest the spot it was dragged to. */
  const placeOf = (ability: AbilityElement): string | null => {
    const { u, v, callout } = ability.at
    if (u === undefined || v === undefined || !gameMap?.transform) return callout ?? null
    return nearestCallout({ u, v }, gameMap.callouts, gameMap.transform)?.name ?? callout ?? null
  }
  // Line-ups (§2.32): the strat's map and side, the comp's agents first; the one behind the selected throw.
  const stratLineups = lineupsForStrat(lineupState?.rows ?? [], { map, mapUuid: gameMap?.uuid ?? null, side }, doc.comp)
  const lineupsProblem = lineupState?.tableMissing
    ? 'Line-ups need the lineups table: run supabase/migrations/20261124_lineups.sql.'
    : lineupsError
  const sideLabel = side === 'attack' ? 'attack' : 'defense'
  const selectedThrow = !inReplay && step && selectedId ? step.elements.find(e => e.id === selectedId) : undefined
  const selectedLineupId = selectedThrow?.kind === 'ability' ? selectedThrow.lineup : undefined
  const selectedLineup = selectedLineupId ? (lineupState?.rows.find(l => l.id === selectedLineupId) ?? null) : null
  const abilityCounts: Partial<Record<AbilitySlot, number>> = {}
  if (popoverAgent && step) {
    for (const e of step.elements) {
      if (e.kind === 'ability' && e.slot && sameName(e.agent, popoverAgent)) {
        abilityCounts[e.slot] = (abilityCounts[e.slot] ?? 0) + 1
      }
    }
  }

  if (load === 'loading') {
    return (
      <div className="-mx-4 -my-6 h-[calc(100vh-57px)] flex flex-col" aria-hidden="true">
        <div className="h-11 border-b border-bg-elevated bg-bg-secondary" />
        <div className="flex-1 min-h-0 flex items-center justify-center p-6">
          <div className="h-full aspect-square max-w-full rounded-xl bg-bg-card animate-pulse" />
        </div>
      </div>
    )
  }

  if (load === 'missing' || load === 'failed') {
    return (
      <div className="max-w-6xl mx-auto">
        <div className={card}>
          {load === 'missing' ? (
            <p className="text-sm text-text-secondary">This strat does not exist or is not yours.</p>
          ) : (
            <div className={errorBox}>Couldn't load this strat: {error}</div>
          )}
          <Link to="/plays" className="inline-flex items-center gap-1.5 text-sm text-val-cyan hover:underline">
            <ArrowLeft className="w-4 h-4" />
            Back to plays
          </Link>
        </div>
      </div>
    )
  }

  /** The match's players for the roster; read each render, as the Riot names land after the bundle. */
  const rosterPlayers = (): RosterPlayer[] =>
    replay
      ? replay.bundle.players.map(p => {
          const playerName = replay.players.get(p.subject)
          return {
            subject: p.subject,
            elementId: replay.ids.forSubject(p.subject),
            agent: replay.nameOf(p.subject),
            team: p.team === 'ALLY' ? ('ally' as const) : ('enemy' as const),
            ...(playerName ? { playerName } : {}),
          }
        })
      : []

  const transport = replay ? (
    <ReplayTransport
      floating={theatre}
      showRounds={!(inReplay && showDrawer && replayTab === 'rounds')}
      allyColor={skin.ally}
      enemyColor={skin.enemy}
      bundle={replay.bundle}
      clock={clock}
      nameOf={replay.nameOf}
      playing={replayPlaying}
      onTogglePlay={toggleReplay}
      speed={replaySpeed}
      onSpeed={setReplaySpeed}
      onSeek={ms => seekReplay(ms, currentRound(replay))}
      onRound={jumpToRound}
      controlMask={replayMask}
      transform={replay.transform}
      canCapture={isPristine(doc, side) || stepCount < MAX_STEPS}
      onCapture={() => capture()}
      marks={noteMarks}
      onNote={takeNote}
      view={view}
      onBackToReplay={backToReplay}
      onExit={exitReplay}
    />
  ) : null

  return (
    // The app's main column pads its pages; the editor takes the whole area under the 57 px header.
    // Theatre mode covers the app's own header and sidebar as well.
    <div className={theatre ? 'fixed inset-0 z-50 flex flex-col bg-bg-primary' : '-mx-4 -my-6 h-[calc(100vh-57px)] flex flex-col bg-bg-primary'}>
      {!theatre && (
      <div className="shrink-0 px-2 pt-2 space-y-2">
      {/* A short window keeps its height for the map. */}
      <div className="[@media(max-height:820px)]:hidden">
        <StrategizerBanner />
      </div>
      <EditorToolbar
        layout={layout}
        onLayout={setLayout}
        onTheatre={() => setTheatre(true)}
        title={title}
        onTitle={setTitle}
        map={map}
        side={side}
        railOpen={railOpen}
        onToggleRail={() => setRailOpen(!railOpen)}
        canUndo={canUndo(history)}
        canRedo={canRedo(history)}
        onUndo={undo}
        onRedo={redo}
        showCallouts={showCallouts}
        onToggleCallouts={() => setShowCallouts(s => !s)}
        showNames={showNames}
        onToggleNames={toggleNames}
        showKit={showKit}
        onToggleKit={inReplay ? toggleKit : undefined}
        showControl={showControl}
        onToggleControl={toggleControl}
        sizes={sizes}
        onSizes={setSizes}
        skin={skinId}
        onSkin={setSkinId}
        playbookOpen={playbookOpen}
        onTogglePlaybook={() => {
          persistPlaybookOpen(!playbookOpen)
          setPlaybookOpen(!playbookOpen)
        }}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen(o => !o)}
        drawerLabel={inReplay ? (replayTab === 'notes' ? 'Notes' : 'Rounds') : 'Step'}
        onOpenReplay={replayLink && !replay && registry ? openReplay : undefined}
        origin={originBack(replayLink)}
        unsaved={dirty}
        savedAt={savedAt}
        openingReplay={openingReplay}
        canSave={dirty && Boolean(map)}
        saving={saving}
        savedFlash={savedFlash}
        onSave={save}
        onDelete={savedId ? remove : undefined}
      />
      </div>
      )}

      {error && (
        <div className="shrink-0 mx-2 mt-2 rounded-md border border-val-red/25 bg-val-red/10 text-val-red text-sm px-3 py-1.5">{error}</div>
      )}

      {/* Every column is a card with 4 px around it, inside 4 px of the grid's own: 8 px between cards and at the edges. */}
      <div
        ref={editorGrid}
        className={`flex-1 min-h-0 flex flex-col overflow-y-auto lg:overflow-hidden lg:grid lg:grid-cols-[auto_auto_minmax(0,1fr)_auto] lg:grid-rows-[minmax(0,1fr)_auto] ${thinScroll} ${theatre ? '' : 'lg:p-1'}`}
      >
        <aside
          data-plays-column="rail"
          className={`shrink-0 min-h-0 lg:row-start-1 lg:col-start-1 ${theatre || (!railOpen && !(inReplay && !study)) ? 'hidden' : 'lg:flex lg:gap-2 lg:p-1'}`}
        >
          {railOpen && (
          <div className="lg:w-[248px] lg:shrink-0 lg:h-full">
          <EditorRail
            mapNames={mapNames}
            map={map}
            onMap={setMapPick}
            mapOf={name => registry?.maps.byName.get(name.trim().toLowerCase())}
            side={side}
            onSide={changeSide}
            steps={doc.steps}
            stepIndex={stepAt}
            onPickStep={pickStep}
            onAddStep={addStep}
            onRemoveStep={removeStep}
            playing={isPlaying}
            onTogglePlay={() => {
              if (replay) {
                setReplayPlaying(false)
                setView('steps')
              }
              setPlaying(p => !p)
            }}
            speedMs={speedMs}
            onSpeed={setSpeedMs}
            onStepName={name => editStep(s => ({ ...s, name }), `name:${step?.id}`)}
            onClearStep={clearStep}
            onClearAll={clearAll}
            onClose={() => setRailOpen(false)}
          />
          </div>
          )}
          {inReplay && !study && (
            <div className={`hidden lg:block lg:w-52 lg:shrink-0 rounded-xl border border-bg-elevated bg-bg-secondary lg:overflow-y-auto ${thinScroll}`}>
              <ReplayRoster frames={frames} players={rosterPlayers} skin={skin} />
            </div>
          )}
        </aside>

        {/* Rail, playbook, canvas, drawer (§2.6). Under lg a block between the rail and the canvas. */}
        {/* On lg its width is the splitter's (written during a drag, committed on release); the column is auto. */}
        <aside
          ref={playbookSplit.panelProps.ref}
          style={isLg && study ? { width: STUDY_PLAYBOOK_WIDTH } : playbookSized ? playbookSplit.panelProps.style : undefined}
          data-plays-column="playbook"
          className={`shrink-0 min-h-0 lg:row-start-1 lg:col-start-2 ${showPlaybook ? 'block px-2 pb-2 lg:p-1' : 'hidden'}`}
        >
          <div className={`h-full rounded-xl border border-bg-elevated bg-bg-card lg:overflow-y-auto lg:overflow-x-hidden ${thinScroll}`}>
            {/* Keyed by map: a new map starts the panel's hooks fresh instead of showing the last map's rows. */}
            {showPlaybook && map && <PlaybookPanel key={map} map={map} onNewStep={study ? newStepAtChapter : undefined} />}
          </div>
        </aside>

        {/* The canvas fills the column inside its padding and measures itself. */}
        <div className={`shrink-0 h-[70vh] lg:h-auto min-h-0 min-w-0 lg:row-start-1 lg:col-start-3 ${theatre ? '' : 'px-2 pb-2 lg:p-1'}`}>
        <div
          style={{ backgroundColor: skin.back }}
          className={`relative h-full w-full p-3 flex items-center justify-center overflow-hidden ${theatre ? '' : 'rounded-xl border border-bg-elevated'}`}
        >
          {!registry && registryStatus === 'loading' ? (
            <div className="absolute inset-3 rounded-xl bg-bg-card animate-pulse" aria-hidden="true" />
          ) : gameMap && mapDrawable && step ? (
            // Out of Theatre the map starts right of the tool column, so a tool never sits on it.
            <div className={`absolute ${theatre ? 'inset-x-0 top-0 bottom-20' : 'inset-y-3 right-3 left-14'}`}>
              {stageMounted && gameMap && (
                <Suspense fallback={null}>
                  <MapStage3D
                    key={gameMap.name}
                    map={gameMap}
                    active={show3d}
                    onFloor={setFloor3d}
                    onLeave={() => chooseDim('2d')}
                    theatre={theatre}
                    frameOnDoubleClick={tool === 'select' || (inReplay && replayPlaying)}
                    abilities={inReplay ? abilities3d : null}
                    onAbilities={setKinds3d}
                  />
                </Suspense>
              )}
              {/* In the replay view: the frame from its store (the edited copy once paused and
                  changed), no ghosts, no walk, read-only while the match plays. */}
              <FrameCanvas
                ref={canvas}
                frames={inReplay ? frames : null}
                edited={inReplay ? live?.step : null}
                control={stepControl}
                motionAt={inReplay ? motionAt : null}
                sight={inReplay ? sight : null}
                killsAt={inReplay ? killsAt : null}
                abilityVisible={inReplay ? abilityVisible : undefined}
                map={gameMap}
                side={inReplay && !layers.flip ? 'attack' : side}
                step={step}
                previous={inReplay ? null : previous}
                tool={tool}
                zoneColor={zoneColor}
                pending={pending}
                selectedId={selectedId}
                showCallouts={showCallouts}
                showNames={showNames}
                showKit={inReplay && showKit}
                sizes={sizes}
                skin={skinId}
                animate={inReplay ? false : animate}
                zoomAt="bottom"
                floor={show3d ? floor3d : null}
                onSelect={onCanvasSelect}
                onChange={inReplay ? (replayPlaying ? undefined : onFrameChange) : onCanvasChange}
                onPendingDone={() => setPending(null)}
                onUnresolved={setUnresolved}
              />
              {/* The 2D / 3D switch wherever this browser can run 3D: with the map's pack 3D opens it,
                  without one it says how to add it. In 3D the stage's own bar has the switch. */}
              {hasPack !== undefined && can3d && mapDrawable && !show3d && (
                <DimSwitch
                  key={gameMap.name}
                  map={gameMap.name}
                  ready={hasPack}
                  on3d={() => chooseDim('3d')}
                  className={`absolute right-2 ${theatre ? 'top-16' : 'top-2'} z-20`}
                />
              )}
              {toast && (
                <div className={`absolute ${theatre ? 'top-16' : 'top-2'} left-1/2 -translate-x-1/2 pointer-events-none`}>
                  <span
                    role="status"
                    className="inline-block whitespace-nowrap rounded-full border border-val-cyan/25 bg-bg-primary/85 px-3 py-1 text-[11px] font-medium text-val-cyan"
                  >
                    {toast}
                  </span>
                </div>
              )}
              {unresolved.length > 0 && (
                <div className="absolute top-2 left-2 right-2 pointer-events-none">
                  <span className="inline-block max-w-full truncate rounded-md bg-bg-primary/85 px-2 py-1 text-[11px] text-val-yellow">
                    Not on this map: {unresolved.join(', ')}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="max-w-sm rounded-xl border border-bg-elevated bg-bg-card p-6 text-center text-sm text-text-muted">
              This map’s minimap data is not available right now.
            </div>
          )}

          {/* Over the map's corner, in every layout: the Study and Theatre layouts have no right panel. */}
          {inReplay && replay && notedReview && (notes.captureOpen || quickTagOpen) && (
            <div className={`${theatre ? 'fixed right-3 top-16 z-[60]' : 'absolute right-3 bottom-3 z-20'} w-[min(400px,calc(100%-24px))] max-h-[calc(100%-24px)] overflow-y-auto`}>
              {quickTagOpen && (
                <ReplayQuickTag
                  notes={notes}
                  matchId={replay.matchId}
                  review={notedReview}
                  clock={clock}
                  bundle={replay.bundle}
                  onClose={() => setQuickTagOpen(false)}
                />
              )}
              <ReplayNoteCapture
                notes={notes}
                matchId={replay.matchId}
                review={notedReview}
                rounds={noteRounds}
                clock={clock}
                bundle={replay.bundle}
                paused={!replayPlaying}
              />
            </div>
          )}

          {/* The tools, a column on the map's left edge (§2.33); Theatre mode has its own. */}
          {!theatre && gameMap && mapDrawable && step && (
            <ToolRail tool={tool} onTool={chooseTool} inReplay={inReplay} className="absolute left-2 top-1/2 -translate-y-1/2 z-10" />
          )}

          {/* The Callout grid's colours, beside the tools (§2.40). */}
          {tool === 'zones' && gameMap && mapDrawable && step && (
            <ZoneBar
              color={zoneColor}
              onColor={setZoneColor}
              count={(shownStep()?.elements ?? []).filter(e => e.kind === 'zone').length}
              onClear={() => editShown(s => ({ ...s, elements: s.elements.filter(e => e.kind !== 'zone') }))}
              locked={inReplay && replayPlaying}
              className={`absolute top-1/2 -translate-y-1/2 z-20 ${theatre ? 'left-[3.75rem]' : 'left-14'}`}
            />
          )}

          {!inReplay && !theatre && selectedThrow?.kind === 'ability' && selectedLineupId && (
            <div className={`absolute left-14 z-10 ${unresolved.length > 0 ? 'top-12' : 'top-3'}`}>
              <LineupGlance
                lineup={selectedLineup}
                label={selectedThrow.label ?? 'Line-up'}
                loading={lineupsLoading}
                abilityIcon={abilityIcon(selectedThrow.agent, selectedThrow.slot)}
                onClose={() => setSelectedId(null)}
              />
            </div>
          )}

          {/* Left of the zoom column in the map's corner. */}
          {!inReplay && !theatre && lineupsOpen && map && (
            <div className="absolute bottom-3 right-16 z-20">
              <LineupPicker
                rows={stratLineups}
                loading={lineupsLoading}
                problem={lineupsProblem}
                where={`${map} ${sideLabel}`}
                counts={lineupCounts(step ?? null)}
                abilityIcon={abilityIcon}
                onAdd={addLineup}
                onClose={() => setLineupsOpen(false)}
                libraryHref={libraryLink({ map })}
                boardHref={boardLink({ map, side, fresh: true })}
              />
            </div>
          )}

          {popoverGameAgent && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10">
              <AbilityPopover
                agent={popoverGameAgent}
                counts={abilityCounts}
                pendingSlot={pending && sameName(pending.agent, popoverGameAgent.name) ? pending.slot : null}
                onPick={slot => setPending(slot ? { agent: popoverGameAgent.name, slot } : null)}
                onClose={() => {
                  setPopoverAgent(null)
                  setPending(null)
                }}
              />
            </div>
          )}
        </div>
        </div>

        {theatre && (
          <div className="fixed inset-0 z-[55] pointer-events-none">
            <TheatreChrome
              title={title}
              onExit={() => setTheatre(false)}
              showCallouts={showCallouts}
              onToggleCallouts={() => setShowCallouts(s => !s)}
              showNames={showNames}
              onToggleNames={toggleNames}
              showKit={showKit}
              onToggleKit={inReplay ? toggleKit : undefined}
              showControl={showControl}
              onToggleControl={toggleControl}
              sizes={sizes}
              onSizes={setSizes}
              skin={skinId}
              onSkin={setSkinId}
              canSave={dirty && Boolean(map)}
              saving={saving}
              onSave={save}
              tool={tool}
              onTool={chooseTool}
              inReplay={inReplay}
              steps={replay ? null : doc.steps.map(st => ({ id: st.id, name: st.name }))}
              stepIndex={stepAt}
              onPickStep={pickStep}
            />
          </div>
        )}

        {/* The splitters share their panel's grid cell, laid over its inner edge: they neither
            scroll with the panel's content nor take a column of their own. Painted after the
            canvas so the half of the grip over the canvas column stays on top. */}
        {playbookSized && (
          <div className="relative z-10 flex row-start-1 col-start-2 justify-self-end translate-x-1/2">
            <SplitterHandle {...playbookSplit.dragHandlers} />
          </div>
        )}
        {drawerSized && (
          <div className="relative z-10 flex row-start-1 col-start-4 justify-self-start -translate-x-1/2">
            <SplitterHandle {...drawerSplit.dragHandlers} />
          </div>
        )}

        <aside
          ref={drawerSplit.panelProps.ref}
          style={drawerSized ? drawerSplit.panelProps.style : undefined}
          data-plays-column="drawer"
          className={`min-h-0 lg:row-start-1 lg:col-start-4 ${showDrawer ? 'block px-2 pb-2 lg:p-1' : 'hidden'}`}
        >
          <div className={`h-full rounded-xl border border-bg-elevated bg-bg-card lg:overflow-y-auto lg:overflow-x-hidden ${thinScroll}`}>
          {showDrawer && inReplay && replay && (
            <ReplayVodPlayer
              matchId={replay.matchId}
              bundle={replay.bundle}
              clock={clock}
              playing={replayPlaying}
              speed={replaySpeed}
              onTogglePlay={toggleReplay}
              onSeek={ms => seekReplay(ms)}
            />
          )}
          {showDrawer && inReplay && replay && (
            <div className="pt-1">
              <PanelTabs<ReplayTab>
                label="Replay panel"
                tabs={[
                  { key: 'rounds', label: 'Rounds' },
                  { key: 'notes', label: notes.comments.length > 0 ? `Notes · ${notes.comments.length}` : 'Notes' },
                ]}
                value={replayTab}
                onPick={setReplayTab}
              />
            </div>
          )}
          {showDrawer && inReplay && replay && replayTab === 'notes' && reviewKnown && (
            notedReview ? (
              <ReplayNotesPanel
                notes={notes}
                review={notedReview}
                rounds={noteRounds}
                clock={clock}
                onSeek={seekToNote}
                onEdit={comment => {
                  setReplayPlaying(false)
                  notes.beginEdit(comment)
                }}
              />
            ) : (
              <ReplayNotesUnavailable matchId={replay.matchId} hasReview={replayReview !== null} />
            )
          )}
          {showDrawer && inReplay && replay && replayTab === 'rounds' && (
            <ReplayRoundPanel
              bundle={replay.bundle}
              clock={clock}
              nameOf={replay.nameOf}
              layers={layers}
              onToggleLayer={toggleLayer}
              onRound={jumpToRound}
              onSeek={(ms, round) => seekReplay(ms, round)}
              angles={replayAngles}
            />
          )}
          {showDrawer && !inReplay && (
            <StepDrawer
              isEmpty={empty}
              map={map}
              onLoadReplay={loadReplayPlay}
              onPlayReplay={playMatch}
              side={side}
              step={step ?? null}
              stepIndex={stepAt}
              stepCount={stepCount}
              onPickStep={pickStep}
              onClose={() => setDrawerOpen(false)}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onCaption={caption => editStep(s => ({ ...s, caption }), `caption:${step?.id}`)}
              onNote={setNote}
              onSpike={toggleSpike}
              onRemoveElement={removeElement}
              abilityName={abilityName}
              abilityIcon={abilityIcon}
              placeOf={placeOf}
              onAddTask={text => {
                const id = newId()
                editStep(s => addTask(s, text, id))
              }}
              onToggleTask={id => editStep(s => toggleTask(s, id))}
              onRenameTask={(id, text) => editStep(s => renameTask(s, id, text), `task:${step?.id}:${id}`)}
              onRemoveTask={id => editStep(s => removeTask(s, id))}
              card={doc.card ?? EMPTY_CARD}
              onCard={setCard}
              tagPool={tagPool}
              seenIn={
                savedId
                  ? roundsOf(stratLinks ?? [], savedId).map(l => roundLinkBack(l, (replayMatches ?? []).find(m => m.matchId === l.match_id) ?? null))
                  : []
              }
              seenProblem={stratLinksError}
            />
          )}
          </div>
        </aside>

        {theatre && transport && (
          <div className="fixed left-1/2 -translate-x-1/2 bottom-3 z-[60] w-[min(1180px,calc(100vw-24px))] rounded-xl border border-bg-elevated bg-bg-secondary/95 backdrop-blur-sm">
            {transport}
          </div>
        )}
        <div
          className={`sticky bottom-0 z-20 shrink-0 lg:static lg:row-start-2 lg:col-start-1 lg:col-span-4 ${
            theatre ? 'hidden' : 'px-2 pb-2 pt-1 space-y-2 bg-bg-primary lg:bg-transparent lg:p-1'
          }`}
        >
          {!theatre && transport}
          {!inReplay && (
          <div className="lg:h-16">
          <AgentStrip
            agents={registryAgents}
            role={role}
            onRole={setRole}
            team={team}
            onTeam={setTeam}
            placed={placed}
            activeAgent={popoverAgent}
            onPick={pickAgent}
            hint={hint}
            enabled={Boolean(gameMap && mapDrawable) && !(inReplay && replayPlaying)}
            extra={
              <button
                type="button"
                onClick={() => setLineupsOpen(o => !o)}
                disabled={!gameMap || !mapDrawable}
                aria-pressed={lineupsOpen}
                title={`Your line-ups for ${map || 'this map'} ${sideLabel}: add one to this step`}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                  lineupsOpen ? 'border-val-cyan/50 bg-val-cyan/15 text-val-cyan' : 'border-bg-elevated text-text-secondary hover:text-val-cyan hover:border-val-cyan/40'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                Line-ups
                {stratLineups.length > 0 && <span className="font-stats text-text-muted">{stratLineups.length}</span>}
              </button>
            }
          />
          </div>
          )}
        </div>
      </div>
    </div>
  )
}
