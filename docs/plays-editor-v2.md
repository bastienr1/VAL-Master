# Plays editor v2 — canvas first, Valoplant style

> Status: built on `feature/plays-designer` (2026-11-04); section 7 has the verified status. Supersedes the
> page layout and the document shape of `plays-designer.md` sections 4, 6, 7
> and 8a; what that file says about data (3), the composer (5) and the index (8)
> still holds unless this file says otherwise. Every build task reads this file;
> its brief says which sections it owns.

## 1. What changes and why

The first designer put the brief and cards first and the map second. The user
wants the opposite, the way Valoplant works: the map fills the screen, you place
agents from a strip of portraits and their real abilities from a popover, you
draw on it, and the play is a sequence of steps you walk through. The written
brief and the Claude composer stay, in a drawer on the right.

What was studied on valoplant.gg (2026-11-04): a left rail with map + side,
"Sequence" steps 1–10 with a play button and speed, "Delete" (everything / this
step / by kind), "Tools" (pen, eraser, text, image, markers), a bottom strip of
agent portraits with a role filter (keys 1–4) and an Ally/Enemy switch; clicking
a portrait places the agent and opens its abilities; clicking an ability then
the map places it as a shape in the agent's colour; a step keeps what the
previous step had; the map art is teal lines on navy.

## 2. Layout

Full height under the app header (`h-[calc(100vh-57px)]`, the header is 57 px),
a grid of three columns and a bottom row:

```
┌──────────┬────────────────────────────────────┬──────────┐
│ rail     │ canvas                             │ drawer   │
│ 112 px   │ fills the rest, square map centred │ 0/360 px │
│          │                                    │          │
├──────────┴────────────────────────────────────┴──────────┤
│ agent strip, 64 px                                       │
└──────────────────────────────────────────────────────────┘
```

Above the grid, one 44 px toolbar: back link, title input, map + side chips,
undo / redo, "Step" toggle (opens the drawer), Save, delete menu.

Under `lg` the rail becomes a horizontal row above the canvas, the drawer a
full-width sheet below it, the strip stays at the bottom.

### 2.1 Rail (`src/components/play/EditorRail.tsx`)

Top to bottom, all labels `text-[10px] uppercase tracking-widest text-text-secondary`:

- Map select + side toggle (ATK red / DEF cyan), compact.
- **Steps**: a 5-column grid of numbered buttons, the active one filled
  `bg-val-cyan text-bg-primary`, then a dashed `+` (cap 10). Under them a
  ▶/⏸ button and a speed slider (0.5 s – 3 s per step, default 1.8 s), and the
  active step's name as an inline-editable input (`Setup`, `Execute`…).
  Right-click or a small × on a step removes it (confirm when it has elements).
- **Tools**: a 4-column grid of icon buttons, active one filled cyan:
  Select (V), Pen (P), Arrow (A), Text (T), Callout grid (G, §2.40), Eraser (E), then markers Spike,
  Enemy (?), Pin. Hover title shows the name and key.
- **Clear**: "This step" and "Everything" (confirm).

### 2.2 Canvas (`src/components/PlayCanvas.tsx`)

Replaces `PlayMinimap.tsx` (delete it and its exports; `playScene.ts` is
rewritten for v2, see section 4). The svg fills the whole middle column; the
map lives in a 1000-unit square cropped to its callouts and turned by
`sceneTurns` as before, and the viewBox is a rectangle with the column's aspect
(`viewBoxFor`): at 100% the square fits on the shorter side, centred on the
longer one; zoomed in, the view is clamped inside the square so the map runs
edge to edge and panning reveals the rest.

**The square holds the whole playable area** (2026-11-30). A callout is the
middle of its place, not its edge, so the square that held every callout and
6 % around them left the ends of some places out: on Sunset 8 m of A Elbow and
10 m at the back of the defenders' spawn, and a few metres on Fracture, Haven,
Corrode, Bind and Split. `calloutViewport` now also takes the map's `extent`,
the box of its playable outline in image units (`src/lib/mapExtents.ts`, by
map uuid), and holds it with 2 % to spare; `sceneViewport` passes it for the
map it is given (`SceneMap.uuid`). The 13 outlines are read from the game's
own minimap pictures (13.10), which share the framing of valorant-api's
display icons. A map with no outline listed is framed by its callouts alone.
Maps are drawn at 90 to 100 % of the size they had. Nothing saved depends on
the square: positions are callouts or image units.

Map art: the Riot `displayIcon` drawn through an SVG filter that turns its grey
walls teal on the navy backdrop (`#0B1220`): `feColorMatrix` mapping luminance
to about `#2BB3C9`, then the image at opacity 0.85. Callout labels `#5B8A98`,
22 px, with the dark halo; a "Callouts" toggle in the toolbar.

**Names** (2026-11-08): a "Names" toggle beside "Callouts" (on by default,
remembered per device as `plays.showNames`) puts a small name under every agent
tile, at screen size like the tile: the player's Riot name (without the tag)
on agents from a match replay, the agent's name otherwise; enemies' in light
red. The name is left out while the agent's hover or selection card is shown,
and on a canvas too small for labels. Replay bundles name players only by
PUUID, so `replayNames.ts` asks Henrik's `v2/match/{id}` (the endpoint
`matchSync.ts` uses) once per match, keeps the PUUID → name map per device
(`plays.names.<matchId>`), and `frameStep` writes it on the agent as
`player`, which captured steps and saved strats keep. Without a Henrik key or
an answer, the agents' names are shown.

Elements per step (section 3), drawn bottom to top: pen strokes, abilities,
arrows, agent move paths, markers, text, agents, selection. Agents are
**square** portrait tiles (44 px, `rx 6`, `#1A1F2E` fill, 3 px ring: ally
`#53CADC`, enemy `#FF4655`, spike carrier `#FFCA3A`), the registry
`displayIcon` clipped inside; a 3-letter disc fallback. Abilities: shape by
`shape` (section 4) in the agent's first gradient colour at 0.35 alpha with a
1.5 px ring in the same colour at 0.9, the ability's `displayIcon` 18 px at the
centre when the registry has it; `from` draws a dashed line. Pen: polyline
through the points, `stroke-linejoin round`, 5 px, in the element's colour
(default white). Arrow: 6 px with the arrowhead marker. Text: 24 px white with
halo. Markers as before (spike triangle, red `?` ring, pin = `MapPin` shape in
`#FFCA3A`).

Props:

```ts
interface PlayCanvasProps {
  map: GameMap
  side: PlaySide
  step: PlayStep
  /** The previous step, when any: its agents are drawn as faint ghosts so a move reads. */
  previous: PlayStep | null
  tool: Tool                               // 'select' | 'pen' | 'arrow' | 'text' | 'zones' | 'eraser' | 'spike' | 'enemy' | 'pin'
  /** An ability waiting for a click on the map (from the strip popover). */
  pending: { agent: string; slot: AbilitySlot } | null
  selectedId: string | null
  showCallouts: boolean
  animate: boolean                         // false while scrubbing fast
  onSelect(id: string | null): void
  /** Every edit of the step goes through here, as a new step object. */
  onChange(step: PlayStep): void
  /** Pen/arrow/text/marker/ability placements call this with the new element appended. */
  onPendingDone(): void
  onUnresolved?(names: string[]): void
}
```

Interaction with the select tool: click an element to select it; drag moves it
(agents, abilities, markers, text: `at`; arrows: both ends by their handle,
or the whole arrow by its body; pen: the whole stroke). Delete / Backspace
removes the selection (the page handles the key, the canvas only reports
selection). Pen: pointerdown–move–up draws; points sampled every 6 px, stored
as `u/v`. Arrow: drag from → to. Text: click places an element with text
"Text" selected, and the page shows an inline input over it (the canvas
renders the text; editing is in the page's floating input positioned by
`onSelect`'s element bounds, or simplest: the canvas renders a
`<foreignObject>` input while the text element is selected and the tool is
select or text). Eraser: click removes the element. Spike / Enemy / Pin: click
places. Pending ability: click places `{kind:'ability', agent, slot, shape,
radius}` at the click, then `onPendingDone()`.

Agents moved between steps animate (`transform` transition 450 ms) keyed by
element id; everything else is redrawn. A ghost of the previous step's agent
positions at 0.25 opacity when `previous` is given and the position differs.

Every element gets a stable id (`crypto.randomUUID()` or a short random
string); copying a step keeps ids so the animation and the ghost line up.

#### Zoom and pan

The canvas zooms from 1× to 6×. The wheel over the map zooms about the
pointer (the page must not scroll); `+` / `-` / `0` keys and a small overlay
at the canvas' top-right (−, the percentage, +, and a reset button that
appears when zoomed) do the same about the centre. When zoomed, dragging the
empty map with the Select tool pans, as does a middle-button drag or a drag
with Space held under any tool; the view is clamped to the map. Zoom is view
state only (never saved; reset when the map changes).

**Constant-size markers** (2026-11-08): things with a real size on the map
keep scaling with the zoom: utility areas, wall extents, the map control
overlay, the map art. Everything symbolic stays the same size on screen at any
zoom: agent tiles and their rings, ability badges and key tags, markers,
labels (callouts, agents, abilities, text elements), the widths of throw
arcs, arrows, pen strokes and wall lines, arrowheads, selection rings,
handles, ghosts. Implemented as a factor `k = 1 / zoom` applied to those
sizes; the crowd spread of coincident agents uses `k` too, so stacked agents
stay readable when zoomed. At 100 % nothing changes. The label-hiding rule
uses the rendered width as before (labels no longer grow, so they no longer
need the zoom in that rule).

### 2.3 Agent strip (`src/components/play/AgentStrip.tsx`)

A row of 40 px portrait tiles (`displayIcon`, gradient backdrop, `rx 4`) for
every registry agent, sorted by role then name, with on the left the role
filter chips All / Duelist / Initiator / Controller / Sentinel (keys 1–4 when
no input is focused) and on the right the Ally / Enemy switch. A tile whose
agent is already on the map in this step is ringed (cyan or red by team);
clicking it selects that agent on the map and opens the ability popover;
clicking an unplaced tile places the agent at the map centre (`u/v` of the
viewport centre), adds it to `comp` when ally and the comp has room, selects
it and opens the popover. Hover shows the name.

Ability popover (`src/components/play/AbilityPopover.tsx`): floats above the
strip, centred under the canvas: four 40 px buttons (C, Q, E, X in Riot order
Grenade → Ability1 → Ability2 → Ultimate… use the registry's own order) with
the ability icon and the key letter, a title with agent · ability name on
hover, and a dim count of how many of that ability are already placed this
step. Clicking one sets `pending` (the button stays lit until the map is
clicked or Escape).

### 2.4 Drawer (`src/components/play/BriefDrawer.tsx`)

360 px, `bg-bg-card border-l border-bg-elevated`, scrollable, closed by default
on a saved play that has elements, open on a new play. Sections:

1. **From a replay** picker and **Start blank** while the play has no elements
   (the template strip that stood here was removed on 2026-11-08).
2. A **From a replay** link once the play has something drawn. (The brief and
   Compose were removed on 2026-11-08, see section 5.)
3. **This step**: caption textarea; a list of the ally agents on the map this
   step with their note input and the spike dot; the abilities placed this step
   with a remove ×.
4. **Assumptions** when any.

### 2.5 Toolbar and page (`src/pages/PlayDesigner.tsx`)

Rewritten around v2. State: `doc` (v2), `stepIndex`, `tool`, `pending`,
`selectedId`, `team` (ally/enemy for placement), `drawerOpen`, `showCallouts`,
`playing`, `speedMs`, plus the load/save/compose state that exists today.
History: an undo stack of docs (cap 50) pushed on every committed change
(`commit(next)`), Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z). Keys: V P A T E for
tools, Escape clears pending and selection, Delete removes the selection,
← → change step, Space toggles playback, 1–4 role filter; all ignored inside
inputs. Adding a step copies the active step (ids kept) and names it from the
side's default sequence when the index has one (attack: Setup, Execute,
Post-plant; defense: Setup, Hold, Retake), else `Step N`.

Save writes `play` as v2. Loading a v1 row runs `migratePlayDoc` (section 3).

### 2.6 Playbook panel (`src/components/play/PlaybookPanel.tsx`)

A second side panel, on the left between the rail and the canvas, so a play
can be drawn while watching the vault guide for that map. Toggled by a
"Playbook" button in the toolbar next to Step; closed by default, the choice
remembered in `localStorage` (`plays.playbookOpen`). 400 px on `lg`
(`bg-bg-card border-r border-bg-elevated`, scrollable); under `lg` a
full-width block above the canvas. The grid becomes
`lg:grid-cols-[112px_auto_minmax(0,1fr)_auto]` (rail, playbook, canvas, drawer),
the strip row spanning all four.

Top to bottom:

1. Header "Playbook" and a `<select>` of the signed-in user's playbooks for the
   current map (`usePlaybooks({ map })`), labelled by `name` with the side in
   brackets when set; the pick is remembered per map in `localStorage`
   (`plays.playbook.<map>`), default the newest. With none: "No playbook for
   {map} yet. Import one from the vault on the Playbook page." with a link to
   `/playbook`.
2. The video: a 16:9 box mounting `useYouTubePlayer(extractYouTubeId(video_url))`;
   when `embedBlocked`, a "Watch on YouTube ↗" row instead; when the playbook
   has no `video_url`, a muted line.
3. A transport row: play/pause, −5 s, +5 s, `formatTime(currentTime)` /
   `formatTime(duration)`, and "Open in Playbook ↗" to
   `/playbook/<slug>?chapter=<active chapter number>`.
4. The chapters: `PlaybookChapterList` with `usePlaybookChapters(playbook.id)`,
   `activeChapterId` = the chapter whose `[start_seconds, end_seconds)` holds
   `currentTime` (the innermost when nested), `onChapterSelect` → seek to its
   start, `onMomentSelect` → seek to the moment, `activeSeconds = currentTime`,
   `totalSeconds = video_duration_seconds`.

Keyboard: the page's shortcuts (Space, arrows, letters) must not fire while the
focus is inside the panel (`data-playbook-panel` on its root; the key handler
ignores targets inside it), so Space on the player's buttons does not also
toggle the step playback.

### 2.7 From a replay

The list of matches filters by agent, map and win or loss (`replayFilters.ts`; the dropdowns offer only what has a replay, a draw is neither), and its rows are the home page's Recent Matches rows.

A round of one of the user's own matches, taken from the attached minimap
bundle (`match_replays` + the `replays` bucket, see `src/lib/replayBundle.ts`),
becomes the starting play: "I played this comp; load the round and edit it
into the next strategy."

**Conversion** (`src/lib/replayToPlay.ts`, pure, tested):
`roundToPlay(bundle, roundNumber, lookup, transform)` where `lookup` maps an
agent UUID to `{ name, abilities: { slot, name }[] } | null` (built from the
registry by the caller) and `transform` is the map transform. It returns
`{ doc: PlayDoc, side: PlaySide, mapUuid, title, brief }`:

- Snapshot times, in replay ms, become the steps: barrier drop (`barrierMs`,
  else `buyStartMs + 30 s`) → "Barrier drop"; the first kill of the round
  after it → "First contact"; the plant → "Plant"; the round end (`endMs`,
  else the last kill, else barrier + 100 s) → "End". Times closer than 4 s to
  the previous one are dropped; at least barrier and end remain. Captions give
  the time since the barrier ("0:12 after barrier").
- Per step, every player present and alive at that time (`playerStateAt`,
  `isPresentAt`, `isAliveAt` from `replayScene.ts`) is an `agent` element:
  name from `lookup` (else "Agent"), `team` ally for `ALLY`, enemy for
  `ENEMY`, `at` as image units (`worldToImage`, clamped to 0..1), `moveTo` the
  position at the next step's time when alive then and moved more than 2 % of
  the image, `spike: true` for the carrier at that time (`spike.carriers`).
  Element ids are stable per player across steps (one id per subject) so the
  editor animates them.
- Casts (`bundle.casts`) with a position, between the previous step's time
  and this one, become `ability` elements: `slot` from the key letter
  (C → Grenade, Q → Ability1, E → Ability2, X → Ultimate; '?n' → null),
  `shape` and `radius` from `abilityShape(agent, slot)`, `label` the ability
  name from `lookup`. Area effects (`bundle.effects`) active at the step time
  that no cast within 3 s and 300 cm explains become `ability` elements with
  `slot: null`, shape by kind (`smoke`, `wall`, `trap`, `slow`,
  `damage_zone` → molly, `recon`; else other) and the owner's agent name.
  Both teams' abilities are kept: the enemy's utility is the intel.
- A plant at or before the step time → a `spike` marker at its position with
  the site letter as label.
- `comp` = the ally agents' names in player order (max 5); `side` from the
  round's `side` (`attacker` → attack), attack when unknown.
- `title` "Round N · <Map> · <recorded date>", `summary` "Round N from the
  replay: <winner> won by <how>", `brief` two lines describing the round so
  a recompose has context.

**Editor** (`src/components/play/ReplayPicker.tsx`, at the top of the Step
drawer while the play is empty, also reachable when the play has elements through a "From a
replay" link that confirms replacing): a list of the user's matches that have
a replay (`match_replays` rows for the signed-in user joined client-side with
`matches` by `match_id`: map, agent, result, score, date; newest first; the
current map first), then after a pick the bundle loads (`getReplayBundle`)
and a round grid appears (one button per round: number, ATK/DEF, a win or loss
dot), then **Load round** applies: map and side set from the bundle, the doc
replaced, title and brief filled, drawer stays open. Deep link
`/plays/new?replay=<matchId>&round=<n>` does the same on arrival.

**Review page**: the replay minimap's HUD on the VOD workstation gets an
"Open in Plays" link to that deep link for the round it is showing.

### 2.8 Replay mode

Loading a whole match and watching it in the editor, pausing to change what
the agents do, and keeping the moments that matter as the steps of a strat.
The per-round snapshot import (2.7) stays as "Load round"; this is "Play
match".

**Frame** (`src/lib/replayFrame.ts`, pure, tested; `replayToPlay.ts` is
refactored to build its snapshots from it):
`frameStep(bundle, t, lookup, transform, ids): PlayStep` is the state of the
match at replay time `t` as a step: every present, alive player as an `agent`
element (ally / enemy, image units, spike carrier flagged), no `moveTo`;
area effects active at `t` as `ability` elements (`slot` from a cast of the
same owner within 3 s and 300 cm, else null), casts of the last 2.5 s with a
position as `ability` elements too (flashes and the like have no lasting
effect); the plant of the current round at or before `t` as a `spike` marker.
`ids` is a stable id table per subject, effect and plant, so the canvas can
key markers across frames. Also `roundSpan(round): { start, end }` (buy start
to `endMs`, else the next round's buy start, else `barrierMs + 120 s`),
`roundSide(round): PlaySide` and `formatRoundClock(round, t)` ("R3 · 0:13",
seconds since the barrier, negative during the buy).

**Document**: `PlayStep` gains optional `replayMs?: number` (kept by
`parsePlayDoc` when finite and ≥ 0) and `PlayDoc` gains optional
`replay?: { matchId: string }`, so a saved strat can reopen its match.

**Editor state**: `replay: { matchId, bundle } | null`, `replayMs`,
`replayPlaying`, `replaySpeed` (0.25–4, default 1), `liveStep: PlayStep | null`
(the paused frame once edited), `view: 'replay' | 'steps'`.

**Transport** (`src/components/play/ReplayTransport.tsx`), a 56 px bar between
the toolbar and the canvas while a replay is loaded: round chips (number,
ATK/DEF, win dot; click = jump to that round's barrier drop, paused), a
scrubber spanning the current round (`roundSpan`) with the barrier, kills and
the plant as ticks, play/pause, speed menu, the clock from `formatRoundClock`,
**Capture step**, and **Exit replay**.

**Behaviour**:
- Playing: a `requestAnimationFrame` loop advances `replayMs` by wall time ×
  speed, computes `frameStep` and hands it to the canvas with `animate=false`
  and no `onChange` (read-only while moving). Crossing into the next round
  updates `side` (and so the map's orientation) from `roundSide`.
- Paused: the frame is editable. The first `onChange` copies it into
  `liveStep` with a fresh step id and `replayMs`; further edits go there.
  **Capture step** appends `liveStep` (or the untouched frame) to `doc.steps`
  after the active step, named `formatRoundClock`, caption from the round's
  facts ("R3 · 0:13 · first contact"), and selects it in the rail. Pressing
  play with an uncaptured edited `liveStep` captures it first (a one-line
  toast "Step captured"). Scrubbing or jumping discards an unedited frame
  silently.
- The rail's steps are the captured moments; clicking one pauses the replay
  and shows that step (`view: 'steps'`); a "Back to replay" button in the
  transport (shown in that view) returns to `view: 'replay'` at the step's
  `replayMs` when it has one.
- Save writes the doc as usual with `replay: { matchId }`; a saved strat
  whose doc has `replay` shows an **Open replay** button in the toolbar that
  loads the bundle and enters replay mode at the active step's `replayMs`
  (else round 1's barrier), paused.
- Exit replay keeps the captured steps and drops the live frame.
- Space in replay mode toggles the replay, not the step walk; ← → step
  through captured steps as before, `,` / `.` nudge the replay by 1 s.

**Picker and links**: `ReplayPicker` gets a **Play match** button at the
match level (loads the bundle, enters replay mode at round 1's barrier,
paused) beside the round grid's Load round. `/plays/new?replay=<matchId>`
opens replay mode at round 1; with `&round=<n>` at that round's barrier drop,
paused; `&mode=steps` keeps the 2.7 snapshot import. The review page's "Open
in Plays" link uses the replay form.

### 2.9 Map control

The map colours by who holds the space: your team's ground in cyan, the
enemy's in red, contested ground neutral. In replay mode it follows the match
live with memory, so space taken stays yours until the enemy walks it;
on a designed step it is computed from the agents on the map. A readout gives
each team's share of the playable map, and the replay scrubber's track is
coloured by who held more space at each second of the round.

**Grid** (`src/lib/mapControl.ts`, pure, tested):

```ts
export const CONTROL_N = 96                      // cells per side over the whole minimap image
export interface ControlGrid { n: number; values: Float32Array; mask: Uint8Array }   // values −1 (enemy) … +1 (ally), row-major [v][u]; mask 1 = playable
export interface ControlShare { ally: number; enemy: number; claimed: number; contested: number }  // ally/enemy are fractions of the claimed cells (|v| ≥ 0.25); claimed and contested are fractions of the playable cells
export interface Presence { u: number; v: number; team: 'ally' | 'enemy' }
export function emptyGrid(mask: Uint8Array): ControlGrid
export function influence(presences: Presence[], cellU: number, cellV: number, sigma: number): number   // Σ team × exp(−(d/σ)²), d in image units
export function stepControl(grid: ControlGrid, presences: Presence[], dtMs: number): void   // in place: each playable cell moves toward sign(influence)·min(1,|influence|) with time constant 2.5 s when the influence is stronger than 0.05, else decays toward 0 with time constant 25 s
export function instantControl(mask: Uint8Array, presences: Presence[]): ControlGrid     // no memory: the steady state of one frame, for designed steps
export function controlShare(grid: ControlGrid): ControlShare
export function sigmaFor(transform: MapTransform): number     // 1400 world cm in image units: 1400 · |xMultiplier|
export function presencesOf(step: PlayStep, callouts, transform): Presence[]   // the alive agent elements of a step, through resolvePos
```

Replay use: `simulateControl(bundle, round, fromMs, toMs, grid, transform)` advances a
grid tick by tick (100 ms) using the alive, present players at each tick
(`playerStateAt` / `isPresentAt` / `isAliveAt`); a control timeline per round,
`controlTimeline(bundle, round, mask, transform): { t: number; share: ControlShare }[]`
at 1 s steps from the barrier to the end, for the scrubber and a summary line
("Your team held 54 % of the map on average; the enemy 31 %").

**Mask** (`src/lib/mapMask.ts`, browser): the playable cells come from the
Riot minimap image: draw it on a 96×96 offscreen canvas (`crossOrigin
'anonymous'`), a cell is playable when its alpha is above 40. Cached per map
UUID. When the image taints the canvas (no CORS), every cell is playable and a
console warning says so.

**Rendering** (`PlayCanvas`): an optional prop `control?: ControlGrid | null`.
The grid is painted to a 96×96 canvas (cyan `#53CADC` for positive, red
`#FF4655` for negative, alpha `0.42·|v|`, nothing for masked-out cells) and
shown as an `<image>` over the map square, under the elements and above the
map art, with smooth scaling so cells read as soft regions; it is re-painted
only when the grid's `version` counter changes (add `version: number` to
`ControlGrid`, bumped by `stepControl` / `instantControl`).

**Editor**: a "Control" toggle next to "Callouts" in the toolbar (remembered,
default on). In replay mode the loop keeps one grid per round: on each
animation frame it advances the simulation to `replayMs` (and from the round
start again after a backwards scrub); the transport shows the share readout
("You 54 % · Enemy 31 %") and the scrubber track is a gradient from the
timeline (cyan where you held more, red where they did, grey when even). On a
designed or captured step the overlay is `instantControl` of that step's
agents. Captured steps carry no control data; it is recomputed.

### 2.10 Utility v2: throws, real sizes, badges

The utility layer draws what each ability is and where it went.

**What the replay records** (measured over 68 bundles, 2026-11-08): a thrown
ability is two effect actors. A `Projectile_*` spawns in the thrower's hand
(median 15–25 cm from the cast) and lives for the flight (Sage slow 1.2 s,
Brimstone molly 1.4 s, Jett smoke 2.5 s); the landing actor (`Patch_*`,
`Zone_*`, or a `GameObject_*`) starts when it ends, 5–33 m away. Class names
differ between the two (`Projectile_Phoenix_4_Molotov…` lands as
`Patch_Phoenix_MolotovFire…`), so they pair by owner and time. Sage's wall is
4 `Wall_Segment` actors. There are 68 effect classes in all; vrfkit's `kind`
is coarse (Breach's flash is a "wall", Chamber's ult gun a "damage_zone").

**Every ability, reducer 0.2.0** (2026-11-08): those 68 classes were only what
vrfkit's `extract_active_effects.py` keeps, classes whose path names a smoke, a
wall, a trap, fire, a drone… Sova's `ExplosiveBolt` and `SonarBolt`, Raze's
grenades, KAY/O's knife, Fade's Haunt and Seize, Skye's hawk, Reyna's Leer
and more matched none of those words, so their casts showed only as a badge on
the thrower. `scripts/replay/vrf_to_minimap.py` (reducer 0.2.0) now also adds
every `Projectile_` / `GameObject_` / `Zone_` / `Patch_` / `Pawn_` actor under
`/Game/Characters/<agent>/` from the export's actor table (open paired with the
next close, owner by `Instigator`, `kind` "other"), leaving the rest of the
bundle byte-identical. The 68 bundles were rebuilt (all pass Gate 2; the old
ones are kept in `<VAL_REPLAY_HOME>\backup-reducer-0.1.0`): 216 classes, all
labelled. A throw pairs only with a landing labelled with the same key, so a
Breach flash no longer takes his Aftershock's blast. Measured with the app's
own pairing over every cast: Sova's Shock Bolt lands 328 of 328, Recon Bolt 424
of 427, Raze's Paint Shells 499 of 500, Fade's Haunt 762 of 767, KAY/O's
ZERO/point 193 of 193, Reyna's Leer 777 of 777. Still drawn as a badge on the
thrower, because the replay records no actor where they end: flashes that pop
in the air (KAY/O, Breach, Phoenix, Omen's Paranoia, Yoru, Hush), KAY/O's frag,
Raze's rocket, Iso's Undercut, and self-casts (dashes, Reyna, Neon, Chamber's
guns). The app's bundles in Storage update on the next Match Library visit with
the replay folder linked (each rebuilt bundle is larger, which triggers the
re-attach).

**Walls, flights and time left, reducer 0.3.0** (2026-11-08): effects may carry
`points` and `track`, both `[t, x, y]` rows inside the effect's life.
`points` are what a wall's manager adds as the wall forms: Harbor's High Tide
(`MulticastAddAnchor`, 8–16 points over ~1.6 s), Viper's Toxic Screen and
Phoenix's Blaze (`MulticastAddSmokeScreenPoint`). `track` is a projectile's or
a pawn's replicated movement, a sample per 100 ms at most and the last one
kept. Over the 68 rebuilt bundles: 70 of 70 High Tides, 58 of 58 Toxic
Screens and 240 of 240 Blazes have their shape; 12,405 of 15,163 projectiles
have a track. Neon's tunnel points are an RPC vrfkit does not decode, so Fast
Lane is drawn along its runner's track (`traces` in the class table: the
cosmetic runner covers the lane's 24–35 m in ~0.4 s).

On the board: a wall is the part of its line already built, the badge halfway
along it, growing point by point, until the wall closes. A projectile with no
landing actor (a flash that pops in the air, a missile) rides its own track,
then shows where it ended for 1 s. A pawn (a drone, a bot) stands where its
track has it. Every replay utility with an end carries `life` (1…0) and the
badge draws it as a ring in the utility's colour, emptying clockwise from the
top; a captured step keeps neither `life` nor `progress`.

**Class table** (`src/lib/utilityClasses.ts`, pure, tested): every effect class
seen in the bundles, hand-labelled:

```ts
export type EffectRole = 'projectile' | 'landing' | 'placed' | 'pawn' | 'ignore'
export interface EffectClassInfo { role: EffectRole; shape: UtilityKind; radius?: number; slot?: AbilitySlot; line?: boolean }
export function classInfo(cls: string, kind?: string): EffectClassInfo   // table first, then a prefix fallback
```

Fallback by prefix: `Projectile_` projectile, `Patch_` / `Zone_` landing,
`GameObject_` placed, `Pawn_` pawn, `UltPointOrb` and `Gun_` ignore; shape from
vrfkit's kind. `line: true` marks wall segments.

**Frame rules** (`frameStep` in `src/lib/replayFrame.ts`):
- A projectile is never drawn as an area. While it is in flight it pairs with
  its landing (same owner; a landing that starts between 50 ms after the
  projectile spawned and 1500 ms after it ends; the nearest gap wins; a landing
  pairs once. Omen's smokes land ~0.5 s and Jett's ~1.5 s before their
  projectile closes, hence the start-while-alive rule) and becomes an
  `ability` at the **landing** with `from` = the hand and
  `progress` = elapsed / flight (0…1). Without a landing it is not drawn.
- A landing or placed effect is an `ability` at its position for its lifetime;
  for 3 s after it landed it keeps `from` (the hand), then the arc is dropped.
- Wall segments of one owner and class starting within 500 ms are one
  `ability` with `path` (the points ordered along the wall) and the badge at
  the middle.
- Pawns as today; `ignore` classes are skipped.
- Casts with no effect (flashes, dashes) stay a badge at the caster for 2.5 s.
- The slot comes from the table when known, else from the cast as today.

**Document** (`src/lib/playDoc.ts`): `AbilityElement` gains `progress?: number`
(kept when in [0, 1]) and `path?: PlayPos[]` (kept when ≥ 2 points). `from`
always means "thrown from"; a wall's extent is its `path`.

**Drawing** (`PlayCanvas`):
- Colour says what the ability does (`UTILITY_COLORS`: molly orange, smoke
  violet, slow blue, flash yellow, stun purple, recon cyan, trap amber, wall ice
  blue, drone grey, ult pink); the agents' API colours are dark backdrop tones
  and came out pale. Areas at their real in-game radius (valorant.fandom.com,
  checked 2026-11-08), fill 0.30 (smoke 0.38), ring 0.85; above 15 m (map-wide
  ultimates) a faint 0.06 fill.
- **Badge**: a disc of radius 13 (viewBox units) in the ability's colour with
  a 2-unit ring in the thrower's team colour (cyan ally, red enemy), the official ability glyph (valorant-api
  `displayIcon`, white) at 18 units inside, and the key letter (C Q E X) on a
  small dark tag at its top-right; no tag when the slot is unknown. It
  replaces the dark disc with an icon.
- **Throw arc**: a quadratic curve from `from` to `at`, bowed 18 % of its
  length to the left of travel, dashed, 2 units, the ability's colour, arrowhead
  at the landing. With `progress`: the arc at 0.55 opacity, the badge on the
  curve at that fraction, no area yet.
- **Walls with `path`**: a 7-unit round polyline, badge at the middle.
- Hover or selection shows the ability's name under the badge.
- **Designed plays**: placing an ability whose agent stands on the map more
  than 3 m from the click sets `from` to that agent's position; a selected
  ability with `from` shows a handle there that drags it.

### 2.11 Canvas skins

Eight looks for the canvas (`src/lib/canvasSkins.ts`, pure, tested): Graphite
(the default), Teal (the original look), Blueprint (light), Radar, Sand,
High contrast, World lit and World unlit. A skin is about 25 colours: the void around the map, the map
art's two tints, callouts, teams, the spike, tiles, name and label colours,
selection ink, the hover card, and the 11 utility colours.

The map art needs nothing per skin. `skinMapMatrix` turns its floor and wall
colours into the `feColorMatrix` that follows the luminance and gamma passes:
grey 0 becomes the floor, grey 1 the wall. A drawing stored in white is shown
in the skin's ink (`skinDrawColor`), so it stays visible on the light skin
without changing the saved play. The map-control overlay and the replay
transport's track and share dots use the skin's team colours.

The two World skins are the only ones with art of their own. On a map that
has a baked ground (`src/lib/mapGround.ts`: the level's own floor textures seen
straight down with the roofs removed, framed on the same world rectangle as the
Riot art) the canvas draws that picture first, dimmed (`ground.opacity`), then
the Riot art through `skinLinesMatrix`, which keeps only its wall lines in the
skin's wall colour (`ground.lines`). On a map with no bake they tint the Riot
art like any other skin.

A ground comes in two looks, one file each
(`public/maps/ground/<map uuid>-<look>.webp`), and the two skins differ only by
which one they show (`ground.look`):

- **World lit** (`lit`): lit by the level's own sun, sky and lamps, so each
  room keeps the warm or cool mood it has in the game, with real shadows.
- **World unlit** (`unlit`): one even light with no room lighting, so every
  floor shows its plain colour and nothing sits in shadow.

The 13 standard maps have a bake (2026-11-21): Abyss, Ascent, Bind, Breeze,
Corrode, Fracture, Haven, Icebox, Lotus, Pearl, Split, Summit and Sunset. The
Team Deathmatch maps have no minimap transform, so no bake. The pictures are
made outside the app, by the scripts in `VAL_REPLAY_HOME/mapbake`
(`run_map.py <Map>`), and a map is added by copying its two files and listing
it in `GROUND_MAPS`.

The toolbar's **Skin** button opens a menu with each skin's colours; **K**
cycles forward and **Shift K** back, with a toast naming the skin. The choice
is per device (`plays.canvasSkin`) and is not part of a play. An unknown stored
value falls back on the default.

### 2.12 Page layouts

Picked in the toolbar and remembered per device (`plays.layout`).

**Analyst** is the base. With a replay open: the rail, a roster of both teams
(who is alive, Riot names, the spike carrier), the map, the VOD review's replay
panel on the right (`ReplayRoundPanel.tsx`: the round and score, the layer
toggles, every round to jump to, the round's kills, each jumping to 2 s before
it), and the transport along the bottom, which leaves the round chips to the
panel while it is open. The layers are the VOD review's own choice
(`replayLayers.ts`): View and Trails are drawn from the tracks
(`replayMotion.ts`). A view cone is 49 sight lines across its 48 degrees, each
running until a wall or the edge of the map stops it (`sightGrid.ts`: the
1024 px minimap, transparent or bright-outlined pixels block). While the walls
are not loaded, or cannot be read, cones reach 9 m. Boxes outlined in the art
block like walls. Landed smokes and walls with a line (High Tide, Toxic Screen,
Blaze, Fast Lane, Sage's wall) stop sight too, read from the frame as drawn, so
an edited frame counts (`sightBlockers`, `clipRay`); from inside a smoke, sight
stops at its edge. Then Utility and Pawns hide abilities without taking them out
of the step, so an edit or a capture keeps them, and My side off keeps
attackers at the bottom. The agent strip is hidden while the replay
view is on and comes back in the steps view. With no replay it is the rail, the
map, the Step panel and the agent strip. The roster reads the frame store
(`replayPanels.ts`, pure, tested), so a playing match does not re-render the
page. Utility that never closed counts down to the end of the round.

The match's VOD sits at the top of that panel (`ReplayVodPlayer.tsx`), the same
video and barrier-drop sync as the review page. The replay is the master: the
video plays and pauses with it, at its speed up to 2x, and is moved when it
drifts (`vodFollow.ts`: over 0.6 s while running, at most once a second; 0.15 s
when still). At 4x it waits and catches up when paused. A click on it is the
replay's play button; sound is off until its speaker is pressed, remembered per
device. A video not synced yet shows YouTube's own controls and a link to the
review page; a match with no video says so.

**Study** puts the guide beside the board: the Playbook panel at
`min(42vw, 760px)`, the Step panel and the roster hidden. **New step at this
chapter** adds a step named after the chapter playing, with the guide's time
as its caption.

**Theatre** goes over either one, for the visit only: **F** toggles it, **Esc**
leaves it when nothing is selected. The map fills the window, the app's header
and sidebar included, with floating title, view toggles, tool dock, and the
transport (or step buttons when no replay is open).

### 2.13 Exact positions and sizes

An agent's tile is centred exactly on its position. Nothing moves tiles apart
any more: the crowd spread that pushed agents closer than a tile onto a circle
was removed on 2026-11-08, because it displaced players by up to 26 units and
made them snap as they came near each other. Agents that really stand together
now overlap. A new agent placed from the strip is set down clear of those
already there, in its stored position.

The toolbar's **Size** menu (`SizePicker.tsx`, `canvasSizes.ts`, per device as
`plays.canvasSizes`): callout text S / M / L / XL (15, 18, 22, 28 units; L is
the earlier size), **Fixed on screen** or **Grow with map** when zooming; player
names with the same two choices, S / M / L / XL (13, 16, 20, 26 units; L is the
earlier size); and agent icons S / M / L (26, 34, 44 units; M is the default, L the earlier size).

### 2.14 How abilities are drawn

Replaces the per-shape drawing and the badge riding the arc of §2.10.

**Where.** The token sits where the ability takes effect, from the first frame
of its throw. Only a small comet travels from the hand, along the real track.
Nothing is ever drawn at the hand: the old fallback that drew a cast no effect
"explained" put a ghost there for every ability landing over 3 m away (97% of
Brimstone's smokes, every Clove smoke, 99% of Curveballs).

**Families** (`abilityLook` in `agentAbilities.ts`, one per key for all 30
agents; a phase with its own behaviour overrides it in `utilityClasses.ts`):

| Family | What it is | Area | Clock |
| --- | --- | --- | --- |
| cloud | blocks sight | dense disc, true radius | ring + seconds |
| zone | acts on who is in it | light disc, true radius | ring + seconds |
| wall | a line | its real line, built as it was | ring + seconds |
| burst | goes off once | shock ring out to its reach | the ring is the clock |
| wave | sweeps along the aim | strip swept so far, token on the front | fades as it ends |
| reveal | shows enemies | pulses | ring |
| scout | sent somewhere | none: token where it is now, its trail | ring |
| device | waits | none: square token, a wire's line | none |
| self | acts on the agent | none: small token riding the agent | shown 1.5 s |

**Duration** is the replay's own, except bursts and waves (their actors linger
for seconds after the effect is over: 1.2 s and 2 s by default) and eight abilities
with a figure in the catalogue (Gravity Well, Aftershock, Orbital Strike, Meddle,
Seize, FRAG/ment, Paint Shells, Leer: `ms`).

**Colour** is the agent's (`agentInk`, hand-picked: valorant-api's gradient is a
dark portrait backdrop), darkened on a light skin. The team is the token's ring.
The token is one object for every ability: dark disc, white glyph, no key tag.

**Data.** Pawns move in `bundle.pawns`, joined to their effects by start time and
place (3,345 of 3,346). Bundles from before reducer 0.3.0 hold area effects only;
their casts ride on the agent until the bundle is re-attached. Curveball and
Flashbulb fly a precalculated path and send no movement; reducer 0.5.0 gives them a
track from the throw to the game's own `IndicatorLocation`, where they go off.

Ultimate orbs are map markers from `UltPointOrb_C`, up from the barrier until picked
up. Reyna's soul orbs are devices on the key that spends them.

### 2.15 What each agent has left

During a replay a strip above each agent's tile shows their abilities, C Q E X
(`kitOf` in `PlayCanvas.tsx`, the **Abilities** toggle, `plays.showKit`). White
with a charge left, dim when spent, pips for more than one charge. When a charge
comes back during a round (a cooldown, a kill reset, a picked-up device) or the
ultimate is ready, it glows in the agent's colour for 1.5 s. Buying in the buy
phase does not glow.

The numbers are the game's own (reducer 0.4.0, `bundle.kits`, read by
`replayKit.ts`): `AuthResourceAmount` on each `Ability_` controller, through three
components (Equipment Charge, Signature Ability Resource for kill resets, Ammo for
Headhunter), and `NumUltimatePoints`. The key of each controller is a table in
the reducer, `ABILITY_KEYS`, because neither its folder nor its name says (Raze's
Boom Bot is `Ability_E` and on C). The ultimate's cost is the points held when a
cast of it took them to zero, else `ULT_POINTS`, the most any player of that agent
held. Soul orbs show on both of Reyna's Q and E. Vyse's Shear has no record, so
it has no icon. Bundles from before 0.4.0 have no strip.

### 2.16 Who killed whom

From `bundle.kills`, read by `replayKills.ts` and kept out of the frame so a
captured step holds none of it. A kill plays like a hit in a top-down game: a tracer in the killer's team
colour reaches the victim in 90 ms and closes up by 520 ms, with a muzzle flash where
the killer stood. On the victim, a crimson blast for 850 ms: bloom, shock rings, two
blades slashing a cross and shards flying away from the shot. A ring stays on the
killer's tile for 2.2 s. Where the victim fell stays a mark for the round: their
portrait gone grey and a red cross, fainter after 3 s. A feed under the zoom control names them, the
weapon or ability between, for 7 s, at most five rows. A death nobody dealt
(Clove's ult running out) has a mark and a feed row, and no line.

### 2.17 Pops and flashes

A burst going off on a replay frame is a white-hot bloom in the agent's colour, a
shock ring out to its true reach and ten sparks off the ring. Gradients and stacked
rings with `screen` blending, no SVG filters: they run every frame.

An agent who is flashed has their portrait washed white, a white glow around the
tile and a small crossed-out eye at its corner. It eases off as the flash runs out
and is gone when they can see. The windows are `bundle.blinds` (reducer 0.6.0): the
game's own `BlindManagerComponent.LongestActiveBlindDuration` on each body, and
for Paranoia and Leer, which it does not cover, the targets the cast statistics
name as nearsighted. Under 0.2 s (a flash barely caught at the screen's edge) is
left out. Bundles from before 0.6.0 show no hint.

### 2.17 Health and armour

During a replay two slim bars sit left of each agent's tile, filling from the bottom:
health next to it (green, amber at 50 and under, red at 25 and under; full at 100,
overheal counted in the number and clipped at the top), armour outside it in pale
blue, full at 50, and gone when there is none. The hover label gives the numbers.

From `bundle.vitals` (reducer 0.7.0, `[t, health, armour]`), the game's own results:
each `LifeResult` a damage, heal, overheal decay or round-start reset reports for the
body's `HealthDamageSection`, `OverhealDamageSection` and armour item section. A
bought armour item starts full (Light 25, Heavy 50, Regen 25, confirmed against
every first hit) and follows its owner through `Owner`, close and `SetLife`.

### 2.18 Notes on a replay

The VOD review's notes, on the replay: the same `vod_comments`, `moment_tags`
and `round_screenshots` rows, through the same `NotesPanel` and `CapturePanel`,
loaded by one hook (`src/hooks/useMatchNotes.ts`) that both pages use. A note
taken on either page is on the other. No migration.

- **Where.** A Rounds / Notes tab under the video in the right panel. The
  editor floats over the map's bottom-right corner (top-right in Theatre), so
  it also works in the layouts with no right panel.
- **Keys.** T takes a note and G drops a tag with no note, the review's keys,
  and both pause the match. In the replay view T is no longer the Text tool's
  key; the tool stays on the rail. Everywhere else T is still Text.
- **Time.** Notes keep the review's video seconds, converted with the barrier
  drop (`replayMsToVideoSeconds` and back). A dot over the scrubber marks each
  note and each quick tag of the round shown, and goes to it.
- **Round.** A new note takes the round on screen (`knownRound`), so one
  written in a round's buy phase belongs to that round. The review resolves it
  from the time, which gives the round before.
- **A match that cannot take notes.** Notes need a review (`vod_comments` hangs
  off `vod_reviews`, which requires a video) with its barrier drop marked. Until
  then the tab says which is missing and links to the review page.

### 2.19 Deathmatch replays

A free-for-all Deathmatch can be listed and played in the replay mode without
mixing into the competitive data. No migration: it is a `matches` row with
`mode = 'Deathmatch'` and a bundle built from the match record.

- **The row.** `result` 'W' for first place, else 'L'; `score` the placement,
  "1/12"; round counts, ACS, KPR and DPR 0; kills, deaths, assists, K/D, KDA,
  headshots, map, agent and date real. `src/lib/matchModes.ts` is the one place
  that knows the modes: `DEATHMATCH_MODE`, `isDeathmatchMode`, `matchCategory`,
  `deathmatchPlacement("1/12")`, `ordinal`, `placementLabel` ("1st of 12").
- **Competitive stays competitive.** Every reader that counts or lists matches as
  competitive filters `.neq('mode', DEATHMATCH_MODE)` in its query: Home and the
  Map Hub (`homeData.ts`), the Match Library's list, the match search
  (`useMatchSearch.ts`: the search panel and the top bar's search), the
  playbook's Match Context card and the playbook index's per-map counts. Readers keyed by one `match_id` (the review
  page, `replayVod.ts`, the Dashboard's debrief join, the content backfill) are
  unchanged, and so is the replay folder's library list: a Deathmatch bundle
  attaches like any other.
- **The bundle.** Schema 1 with `match.mode: 'deathmatch'` (`isDeathmatchBundle`).
  Twelve players, the owner the one `ALLY`; one round `{ n: 1, buyStartMs: 0,
  barrierMs, endMs: durationMs, side: null, how: 'deathmatch' }`
  (`isDeathmatchRound`) holding every kill; 10 Hz tracks where a player's dead
  rows are followed, at once or after a gap, by rows from where they respawn.
  No casts, effects, spike, pawns, kits, vitals or blinds: those layers simply
  have nothing to draw. Positions between kills are interpolated, so they are
  approximate.
- **Picker** (§2.7). With at least one Deathmatch replay a Competitive /
  Deathmatch toggle heads the list (`replayFilters.ts`: `category`, competitive
  by default; the agent and map dropdowns offer the category's own). A
  Deathmatch row shows the placement where the score is (cyan when first) and
  kills/deaths as K/D; the Win / Loss buttons are hidden. A Deathmatch picked
  has **Play match** only, no round grid and no **Load round**, and a line on
  where its positions come from.
- **Match Library.** Deathmatches are loaded by a query of their own, so they
  never take a place among the latest 50 or enter the counts and filters. With
  at least one, a Competitive / Deathmatch toggle under the title switches to a
  plain list: map, placement, agent, kills / deaths, date. A row with replay
  data opens `/plays/new?replay=<match_id>`; one without says "No replay data
  yet".
- **Replay mode** (§2.8). The match opens at the barrier of its one round and
  plays to the end. The round reads "DM" wherever a round is named
  (`roundLabel`, `formatRoundClock`: "DM · 4:05", the time since the timer
  started): no round chips, no side, no score, no won / lost text, and the Rounds
  panel has no round grid; its ~250 kills scroll in a box of their own. Every
  player is drawn, two on the same agent included (a competitive frame keeps one
  per agent and team). A death mark fades out by 5 s (`DEATHMATCH_MARK_MS`;
  whole for the first 3 s, then fading), and kills past their feed time are
  not listed at all. A trail starts at the current life (`lifeStart`), never
  running from where a player fell to where they respawned. Map control runs
  as usual with the one ally against the lobby. `&mode=steps` and `&round` are
  ignored for a Deathmatch: the link opens the replay mode. A captured step's
  caption ends in "deathmatch" where a competitive one gives the side and result.

### 2.19a Unrated matches

Unrated matches are synced and reviewed like competitive ones, and kept out of
the competitive numbers. No migration: an Unrated match is a `matches` row with
`mode = 'Unrated'`, the name Henrik gives the queue, and every column means
what it does on a competitive row.

- **Sync.** Load Latest asks Henrik for both queues (`SYNCED_QUEUES`: the last
  five of each, one request per queue; one queue failing does not cost the
  other its matches). The Debrief's "last match" is the later of the two.
- **Competitive stays competitive.** The readers of §2.19 now filter
  `.not('mode', 'in', NOT_COMPETITIVE)`, which leaves out Deathmatch and
  Unrated: Home and the Map Hub, the Match Library's competitive list, the
  Match Context card and the playbook index's per-map counts. The match report's
  trend already compares within one `mode`, so an Unrated report trends against
  Unrated reports only.
- **Match Library.** A Competitive / Unrated / Deathmatch toggle under the
  title, each pill shown while its category has a match. The Unrated view is
  the competitive page over the Unrated matches (their own query, latest 50):
  the same counts, filters, act recap and cards. Home's filtered links open the
  competitive view.
- **Review and report.** Unchanged, by `match_id`. The recap header reads
  "Unrated" beside the date (`queueTag`); a competitive match carries no word.
- **Search.** The match search lists Unrated matches too, each marked
  "Unrated", and "unrated" is a search word.
- **Picker** (§2.7). An Unrated pill joins the toggle when an Unrated match has
  a replay; inside it the list, the filters and Win / Loss work as in the
  competitive one.
- **Not checked yet.** An Unrated 12-12 ends in one sudden-death round, not
  overtime; `roundSides.ts` reads round 25 as the first overtime round. No
  13-12 Unrated match was at hand to check the sides of that round against.

### 2.20 Deathmatch: the video, and the best angles

Two additions to a Deathmatch's replay panel (§2.19), both in the right-hand
drawer. No migration.

- **Linking the video.** A Deathmatch has no review page, so its video is linked
  where it is watched. With no video, the top of the drawer is a form: a YouTube
  link and **Link video** (`linkReplayVod` in `replayVod.ts`). It writes what the
  review page writes: the match's `vod_reviews` row (`youtube_url`, upserted on
  `match_id, user_id`, with `barrier_drop_offset` reset to null) and
  `matches.youtube_url`. A link that is not a YouTube one is refused before
  anything is written. A competitive match is unchanged: its video is still
  linked and synced on the review page.
- **Syncing it.** Unsynced, the video has YouTube's own controls. The player
  pauses it on a moment they can find on the map, puts the replay on the same
  moment and presses **Sync here**: `barrierOffsetAt(bundle, replayMs,
  videoSeconds)` (`replaySync.ts`) is the `barrier_drop_offset` that makes the two
  agree, saved with `setReplayVodOffset`. **Replay to my first kill** puts the
  replay on the player's first kill, a moment easy to find in a recording. Once
  synced the video follows the replay as in §2.12, and four buttons replace the
  help: **Video −0.5 s** and **Video +0.5 s** (the offset moved by half a second),
  **Sync again** (the offset back to null) and **Change video** (the form again).
  The offset may be negative: a recording that starts after the timer did.
  The unsynced state is a yellow notice saying that jumps do not move the
  video yet, with the three steps numbered. The video component is keyed on
  the video and on whether it follows, so setting or dropping the sync remounts
  it: `useYouTubePlayer` fixes the player's controls when it is made, and a
  player being remade is not ready for the follow's seeks.
- **Best angles** (`src/lib/replayAngles.ts`, pure, tested). `bestAngles(bundle,
  subject, callouts)` groups the player's kills as the vault's `dm_pathing.py`
  does, so the two lists agree: kills within 350 units of a common centre are one
  spot; a spot whose kills look more than 45° apart is split by facing; an angle
  ranks by kills, then fewer deaths within 500 units, then more held kills. A kill
  is *held* when the player moved slower than 120 units a second since the kill
  event before it (the only moments a Deathmatch bundle knows a position, read
  from the track row on the 100 ms grid nearest that event), *unknown* when that
  event is more than 4 s old or the player was not alive at it. The facing is the
  track's yaw at the kill, the line to the victim when the track has nothing
  there. An angle is named by the callout nearest the spot and the one nearest
  its victims.
- **The list.** In the Rounds panel, above the kills, **Best angles · your
  kills** lists the angles of two kills or more (`ReplayRoundPanel`, prop
  `angles`, computed in `PlayDesigner`): rank, "C Waterfall → C Site", "5 kills
  · 5 held", then one chip per kill with its time on the DM clock, cyan when
  held, and the deaths near the spot in red. The row jumps to 2 s before the
  angle's first kill, a chip to 2 s before its own; the chip of the moment shown
  is ringed. With the video synced, a jump moves the video too.

### 2.21 Clove's smoke, as in the game

Clove's Ruse is drawn as the game's own smoke seen from straight above, at the
game's size and on the game's clock, in place of the plain circle of §2.14. It
is the first ability with a look of its own; every other smoke is unchanged.

- **The figures** (`src/lib/ruseSmoke.ts`, pure, tested) are read from the game
  files (13.10): `GameObject_Smonk_NewSmoke`, its child `_PDS` (cast after
  death) and their parent `GameObject_NewSmokeZone_Parent`. Announced for 1.0 s,
  forms over 0.75 s, stays 13.5 s (5.5 s after death) counted from the end of
  the announcement, warns for its last 1.5 s, contracts over 0.5 s. So its
  actor lives 15.0 s (7.0 s), which is what the replays record. It blocks sight
  to 3.98 m (the table's radius for Ruse is now 398) from 0.255 s into the
  forming until 0.4 s into the contract; the shell that is seen is 4.10 m.
- **The clock.** A replay frame's ability carries `age`, the ms since it took
  effect, and a Ruse cast after death carries `variant: 'afterDeath'` from its
  class (`utilityClasses.ts`). `ruseState(age, cast)` is the whole picture at
  that moment, so a paused or scrubbed replay shows the smoke as it was. A
  captured step drops `age` and keeps `variant`.
- **Whose it is.** The replay records a Ruse cast after death with no owner
  (its caster is dead). Its class names the agent (`agentName: 'clove'`), and
  the frame takes that when a player of the match has that agent, so the smoke
  gets Clove's token and look instead of nobody's.
- **The picture** (`src/lib/ruseSmokeGl.ts`, `src/components/RuseSmoke.tsx`).
  The game's sphere, wrapped as the game wraps it, with its stripe texture,
  smoke texture and colour ramps (`src/assets/ruse`) drifting at the material's
  speeds: one turn in 20 s, flowing out from the centre. Alive: wide white
  stripes over a pink, lavender and ice-blue cover. After death: blue-violet
  stripes over dark indigo. One WebGL context draws every smoke; each is copied
  into its own canvas inside a `foreignObject`, under the agents like any area.
  How the layers mix is rebuilt by eye from in-game pictures, because the
  cooked materials hold the textures and numbers but not the node graph.
- **The phases.** Announced: a small orb, the footprint dashed, two ripples out
  to it. Forming: it dissolves in from the centre through a magenta-to-blue and
  an orange edge, a tenth too big, and settles. Ending: the game's cyan
  triangles flicker round its edge. Contracting: it is eaten away in wisps.
- **In a strat** a placed Ruse has no clock: it is whole and only drifts, and
  stands still under `prefers-reduced-motion`.
- **Without WebGL**, or until the textures are in, it is the plain circle.

### 2.22 Sova's Shock Bolt, as in the game

Sova's Shock Bolt arms and goes off as the game draws it, seen from straight
above, in place of the plain burst of §2.14. Its flight is §2.26.

- **The figures** (`src/lib/shockDart.ts`, pure, tested) are read from the game
  files (13.10): the tuning table `AbilityTuning_Hunter_4_BoltExplosive` and
  the actor `GameObject_Hunter_4_ExplosiveBolt_Explosion`. Damage 75 inside
  1.5 m, down to 30 at 4.0 m, where it ends. It lands, waits 0.4 s, then goes
  off; the blast is seen for about 0.45 s. Its actor stays 4.0 s, which is what
  the replays record, with nothing to see after the blast: the catalogue gives
  Sova's Q `timed('burst', 850)`, so the board drops it when the blast is over
  (it was the default 1.2 s, counted from the landing).
- **The clock** is the ability's `age` (§2.21): ms since the explosion's actor
  appeared, which is the moment the dart lands. `shockState(age)` is the whole
  picture at that moment; the lightning of one dart is seeded from its element
  id, so a paused frame does not flicker.
- **The picture** (`src/lib/shockDartPaint.ts`, `src/components/ShockDart.tsx`),
  from the two effects' own emitters with their sizes and lifetimes, on a 2D
  canvas drawn additively. Arming (`Hunter_4_AOE_Radius_VFX`): a ball showing
  the reach, a swelling core, a spark growing from 1 m to 4 m, and a dashed
  ring at the full-damage radius. Blast (`Hunter_4_AOE_Revised_Vfx`): a white
  flash, two glowing balls, the 4.03 m ball from 0.1 s for 0.2 s, three arms of
  lightning for 0.325 s, the spark for 0.4 s, the shell at its edge. The spark
  and the arms are the game's sprite sheets (`src/assets/shock`). In the game
  the arms stand 4.5 m tall on the ball; from above they are laid from the
  centre to its edge.
- **Whose it is.** The game draws an enemy's in red (the `_FOE_` effects,
  colour 10, 0.2, 0.1) and an ally's in blue (0.1, 1, 10). A replay ability now
  carries `team`, the side of its owner, so two Sovas, one a side, each keep
  their colour; the ring of every ability's token uses it too, where it was
  the first agent of that name. Without it (a strat) the agent's element of
  that name decides, as before.
- **Where it is drawn.** On a replay, over the agents with the board's other
  pops (`popLayer`), blended the same way, so a smoke or a tile does not hide
  it. In a strat, where it has no clock, it is an area like any other: armed,
  its reach showing, its spark crackling, still under `prefers-reduced-motion`.
- **Until the sprites are in** a placed one is the plain dashed burst.

### 2.23 The other controllers' smokes, as in the game

Astra's Nebula, Brimstone's Sky Smoke, Harbor's Cove, Miks's Waveform, Omen's
Dark Cover and Viper's Poison Cloud are drawn as the game draws them, seen from
straight above, the way Ruse is (§2.21). Each was first built as a prototype
page in the vault (`VAL-Master-Plays/prototypes/<name>/`) from the game files
(13.10), checked against in-game pictures, then ported here.

- **One module set per smoke.** A pure, tested timeline (`src/lib/<name>.ts`:
  the figures with their sources, `<name>State(ageMs)`, an idle state for a
  smoke placed in a strat, and the board test `isX(agent, slot)`), a painter
  (`src/lib/<name>Gl.ts`) and a component (`src/components/<Name>.tsx`) with
  Ruse's contract: `r` the sight-blocking radius, `age`, `enemy`, `k`, `still`,
  `fallback`. The painters share `src/lib/smokeGl.ts`: one WebGL context per
  smoke kind, textures in `src/assets/<name>`, each smoke copied into its own
  2D canvas; where WebGL is missing the board's plain circle stays.
- **Sizes.** The board's radius for each is now the sphere that blocks sight
  in the game files: Nebula 4.70 m (was 4.75), Sky Smoke 4.10 m (was 4.15),
  Cove 4.60 m, Waveform 3.98 m (was 4.72, which matched nothing), Dark Cover
  4.10 m, Poison Cloud 4.68 m (was 4.50). The shell that is seen is drawn at its
  own size about it (4.10 to 4.78 m).
- **Clocks, all matching the replays' actor lives:** Nebula 15.5 s and its
  Dissipate fake 2.25 s; Sky Smoke 20.75 s; Cove 20.25 s; Waveform 18.25 s;
  Dark Cover 16.0 s; Poison Cloud one actor per time Viper turns it on, from
  4.25 s (the shortest toggle) to 14.25 s (a full tank). Its fall is placed
  1.75 s before the actor's end, read from the element's `age` and `life`.
- **Variants.** `GameObject_Rift_E_SmokeZone_Fake_C` carries the new variant
  `dissipate`. Most Astra smokes are recorded with no owner, so both Rift
  smoke classes name `astra` (`agentName`, as Ruse's after-death class does).
  Cove's shield is not drawn: the replays record no separate shield actor.
- **Whose it is.** Enemy treatments are the game's: Nebula's gold rim turns
  red, Waveform's pattern red-orange, Sky Smoke's tint red, Poison Cloud's
  veins orange-red; Cove and Dark Cover change little (the files change only
  sand and outro).
- **Agent ids.** Some bundles write a newer agent's id in capitals; the replay
  lookup now also tries it lower-cased, so those agents (Miks among them) get
  their name, portrait and abilities.

### 2.24 A game-look smoke has no token

The seven smokes drawn as the game draws them (Ruse §2.21; Nebula, Sky Smoke,
Cove, Waveform, Dark Cover, Poison Cloud §2.23) say what they are, so the token
of §2.14 is no longer drawn on them (`hasGameLook` in `PlayCanvas.tsx`: a
`cloud` that `gameSmoke` has a look for, and since §2.25 a `zone` that
`gameMolly` has one for). Every other ability keeps its token.

- **The clock** (`gameClockOf`) is the token's own, moved: the time-left ring
  goes round the cloud at 1.1 × its sight radius (`GAME_RING_REACH`, clear of
  the rim and of the end telegraphs, which reach 1.08), 3 px wide on screen
  whatever the zoom, in the agent's colour over the same dark backing; the
  seconds stand at the smoke's centre in the token's type. Ring and seconds are
  the helpers the token uses (`lifeRing`, `secondsLeft`), and they read the same
  `life` and `seconds` of the replay frame, so the ring drains over the actor's
  real life.
- **In flight** there is the dashed landing circle and the comet, no token.
- **In a strat**, where a smoke has no clock, there is the smoke alone.
- **Selected** on a replay frame, the dashed selection circle sits outside the
  time ring.
- **Not kept:** the team colour the token's ring gave (the smokes that have an
  enemy treatment show it themselves, §2.23), and the glyph where WebGL is
  missing: the plain circle then has its ring and seconds only.

### 2.25 Two mollies, as in the game

Brimstone's Incendiary and Phoenix's Hot Hands are drawn as the game draws
their fire, seen from straight above, built the way the smokes were (§2.23):
a prototype page in the vault (`VAL-Master-Plays/prototypes/incendiary` and
`hot-hands`) from the game files (13.10), checked against in-game pictures,
then ported here. Every other `zone` is still the plain disc of §2.14.

- **One module set per molly**, with the smokes' contract: a pure, tested
  timeline (`src/lib/incendiary.ts`, `src/lib/hotHands.ts`: the figures with
  their sources, `<name>State(ageMs)`, an idle state for one placed in a strat,
  the board test `isIncendiary` / `isHotHands`), a painter on the shared
  `smokeGl.ts` (`<name>Gl.ts`, textures in `src/assets/incendiary` and
  `src/assets/hothands`) and a component (`Incendiary.tsx`, `HotHands.tsx`:
  `r`, `age`, `enemy`, `k`, `still`, `fallback`). `gameMolly` in
  `PlayCanvas.tsx` picks them.
- **Sizes.** `r` is the radius the fire hurts in (`ClampedRadius`): Incendiary
  4.50 m, Hot Hands 4.75 m (the table had 4.50). The fire is drawn as the full
  circle; in the game it stops at walls and ledges.
- **Clocks.** The patch actor's life is the animation's clock, `age`: the fire
  spreads at 6 m/s (Incendiary after 0.2 s, whole by 0.95 s; Hot Hands whole
  by 0.79 s), burns, then dies out while the actor lingers. Incendiary: burn
  8.0 s, actor 11.0 s. Hot Hands: burn 4.2 s, actor 7.2 s. Both match the
  replays' actor lives.
- **The countdown counts the burn, not the actor.** These have no token
  (§2.24); their ring and seconds come from `incendiaryClock(age)` /
  `hotHandsClock(age)`: full at the landing, empty when the fire stops
  hurting (8.0 s, 4.2 s), then gone, while the dying fire stays drawn for the
  actor's last 3 s. The plain disc counted the actor's 11.0 s and 7.2 s.
- **Whose it is.** The enemy treatments are the files' `_FOE` ones (a redder
  flame; Incendiary's edge line thinner).
- **In a strat** a placed molly is whole and burning, still under
  `prefers-reduced-motion`.

### 2.26 The Shock Bolt's flight, as in the game

On a replay Sova's Shock Bolt flies as lightning, in place of the dashed way
and the dot every other thrown thing has (§2.14): the ribbon it leaves behind,
the loops of lightning round it, the bolt, and a flash where it bounces. The
prototype page (`VAL-Master-Plays/prototypes/shock-dart`) drew these along a
made-up throw; here they follow the bolt's real track.

- **The track with its times.** A flying ability, and one that has just
  landed, carries `course`: the projectile's whole track and its landing, each
  point with how long ago it was passed (ms, negative for what is still
  ahead). `trail` and `flyer` are unchanged and are what every other ability
  is drawn from. `course` is a replay frame's, dropped from a captured frame.
- **Bounces** (`shockWay` in `src/lib/shockDart.ts`, pure, tested). A replay
  samples a bolt every 0.1 to 0.2 s, so a bounce falls between two samples and
  the line from one to the next cuts the corner. Where the track turns twice
  in a row, by more than 25° each, the wall is where the line it came in on
  meets the line it left on, and that corner is put back into the way with its
  time. A single turn is a bounce at the sample. The whole track is used, the
  part still ahead too, so the way does not jump as the replay plays. A bounce
  off the floor does not turn the track seen from above and is not found.
- **The picture** (`paintShockFlight` in `src/lib/shockDartPaint.ts`,
  `ShockFlight` in `src/components/ShockDart.tsx`), on a 2D canvas 20 m either
  side of the bolt. `Hunter_4_TeslaTrail_VFX`: a ribbon that lives 0.4 s,
  redrawn jagged 25 times a second, in three strokes. Two loops of lightning
  behind the bolt (`Lightning_3`) and its glow. `Hunter_4_Ricochet` at a
  bounce: a soft flash 5 m across and 5 to 7 branches into the room
  (`LightningSimple_1x4_TEX`), gone in 0.45 s. Blue for an ally's, red for an
  enemy's (§2.22). Seeded from the element id and the time since the throw, so
  a paused frame does not flicker; one held shape under
  `prefers-reduced-motion`.
- **Sized up to be seen.** The ribbon is 20 cm wide and the bolt 66 cm long: a
  hair on a map. The bolt, its ribbon and its loops are drawn so the bolt is
  at least 16 px long on screen, up to 4 times their size; zoomed in they are
  the game's size. The flash at a bounce is always the game's size.
- **After it lands** the ribbon and the last flash die away on their own
  clocks (0.4 s, 0.45 s) while the bolt arms (§2.22); the dashed way a landing
  keeps for a second is not drawn for it.
- **Unchanged:** the dashed circle where it will land and its token. Until the
  sprites are in, the dashed way and the dot.

### 2.27 A throw that bends, and the pin that stands for an agent

Made for line-ups (`/plays/lineups`, `src/pages/Lineups.tsx`), which draw each
line-up on this board as an ability thrown from where you stand; a play's
thrown ability can use the same.

- **Bends.** An ability with `from` may carry `via`, the points where its
  throw bounces or bends on the way to `at` (at most 6), and `curved`: false,
  the line goes straight from point to point, so a bounce is a corner; true,
  it is one smooth curve through them (a Catmull-Rom spline, `throwLine` in
  `src/lib/playScene.ts`). With neither, the throw is the bowed arc of §2.10.
- **Its colour.** `lineColor` (`#RRGGBB`) colours the throw's line and its
  arrowhead; not given, they are the ability's own colour, as before. A stored
  white is the skin's ink, like a drawing's (§2.11). The line-up card offers
  nine swatches, the ability's colour and the system's picker.
- **Editing them.** On a selected ability the select tool shows a `+` halfway
  along every stretch of the line: pressing it puts a bend there and the same
  press drags it on. A bend is dragged like the hand; two presses on it within
  0.4 s take it out. Dragging the ability moves its landing alone.
- **The flight along the line**, on the line-ups page only (the board's
  `flyThrows`, off by default, so a play's throw stays a line). A placed Shock
  Bolt with a throw flies its line as the game draws it (§2.26), over and
  over: at 30 m/s, the median of the replays, keeping 55 % of its speed through
  each corner sharper than 25°, then 1.4 s of rest (`shockThrow`,
  `ShockThrow`). Every corner of a straight line flashes as a bounce; a curved
  line has none. Not under `prefers-reduced-motion`.
- **A pin that stands for an agent.** A `pin` marker with `agent` is drawn as a
  pin with that agent's icon in its head and a dot at its tip: the tip is the
  exact place, which a tile centred on the point does not show. Line-ups use
  it for where to stand; it drags like any marker.

### 2.28 Fade's Prowler, as in the game

On a replay Fade's Prowler runs its real way as the game draws it: its head,
its tail, its whiskers and its ink, in place of the scout's token and dashed
way (§2.14). It is the first ability drawn from the game's 3D model. A
prototype page in the vault (`VAL-Master-Plays/prototypes/prowler`) settled
the look with Bastien before any of it was built here (2026-11-25).

- **The head is a sprite rendered from the game's model.** The game's Prowler
  is a head only (`AB_BountyHunter_S0_4_TrailCreature_Skelmesh`: two jaws,
  ears, neck fins, 1.23 m long, scaled 1.5 by its pawn); the body behind it is
  effects. The model, its idle loop (57 frames, 1.87 s) and its textures are
  read from the game files (13.10) and rendered in Blender
  (`VAL-Master-Replays\models\render_model.py`, with the exporter's `skel`
  mode) into two sheets, `src/assets/prowler/ally.webp` and `enemy.webp`: 16
  headings by 12 frames, 192 px tiles 3 m across.
- **Tilted, not top-down.** Seen from straight above the Prowler is a blue
  arrowhead: its jaws open up and down. The sheets are taken from 50° above
  the ground, from the bottom of the map, so running down the map it shows
  its face and running up it shows its back. Between two headings the nearest
  picture is turned the last few degrees.
- **Its colours.** The head's own textures at a third of their brightness
  under little light (Bastien asked for a darker, moodier head), with the
  masks its material reads: red eye slits (`EyeColorAlly`, `EyesColor`), the
  red inside its mouth, the blend towards its tail. Along its outline the
  light of the material's own tints: `Fresnel Ally Tint` (0.42, 0.61, 0.62)
  for yours, `Fresnel Enemy Tint` (1, 0.025, 0) for the enemy's. The tail and
  the ink take their colours from the game's tables, `Fade_Lut` and
  `Fade_Foe_LUT`: navy for yours, red for the enemy's. Whose it is comes from
  the ability's `team` (§2.22).
- **Its real way.** A scout that moves now carries `course` (§2.26): its
  whole way with how long ago each point was passed. The replay keeps a point
  every 0.15 s; `prowlerAt` (`src/lib/prowler.ts`, pure, tested) lays a smooth
  curve through them, or the tail would have a corner at every point. Its age
  is the time since the first point; the tail is never longer than the run so
  far, so it grows out of the place it was sent from.
- **What hangs on it** (`src/lib/prowlerPaint.ts`, 2D canvas), from its pawn
  `Pawn_BountyHunter_4_WolfHound` and its particle systems `BH_Cat_TailVFX`
  and `BH_Cat_Wisker`: the hard tail with its dark red core line and the
  near-black ribbon along its top (0.35 s); four red whiskers from the jaws
  (0.2 s, a glow at each root); ink droplets, 25 a second, living 1.5 to 3 s,
  5 to 15 cm, carried at 50 to 120 % of its speed with a drag of 0 to 2,
  shaped by `BH_Trail_InkdropFlipbook`; smoke round the tail.
- **With volume.** The game's effects are 3D and a map is flat, and drawn
  flat they looked stuck to the floor. They are drawn from where the head's
  picture was taken: the tail is a tube lit from above with a dark underside
  and the head's rim light on its far edge, the game's smoke texture
  (`BH_SmokeTexture`) streams along it, head and tail fly 85 cm over the
  floor and throw a soft shadow on it, and the smoke is puffs with a lit
  side, some behind the tube, some in front, the youngest over the back of
  the head. The head's back is see-through over its last 0.9 m, so the tail,
  which starts under it, shows through; right behind the head the effects are
  foreshortened as the head is, then settle flat on the map.
- **By how far the board is zoomed** (`prowlerLook`). At the board's 100 % a
  1.85 m head is about 14 px long: it is drawn at least 30 px, and the widths
  of its effects with it. Zoomed out there is no smoke and no ink, and the
  tail covers half as much of its way again (about 9 m) and keeps its width
  further back: asked for by Bastien at that size. From 30 px of real head
  length to 70 px the smoke and ink come in and the tail returns to its 6 m.
- **A reading, not the game's figures:** the tail's shape and length (the
  tail meshes are bent by a compiled shader; its colours are read), how high
  it flies, the light, the shadow, and how dark the head is. Not drawn: the
  ink swirls, the bite, the spawn and the death.
- **In a strat** a placed Prowler is the token it was: it has no way to run.
  Until its pictures are in, and where they fail, a replay's is the token and
  the dashed way. Under `prefers-reduced-motion` nothing weaves or loops.

### 2.29 Strategy mode: a strat from the round being reviewed

Asked for on 2026-11-28: "When I am reviewing a match, I'd like to be able to
switch to strategy mode, so I can work on strategizing based on the existing
positions of teammates in a real match." Step 1 of three; the strat cards
(tags, a "When you see…" line, a library) and the recall on other rounds come
after it.

**Entry.** The review's and the report's map HUD has **Strategize** in place
of "Open in Plays ↗". It reads the replay time the map last drew (the minimap's
frame loop keeps it in a ref) and opens
`/plays/new?replay=<match>&round=<n>&t=<replay ms>&strat=review|report`
(`strategizeHref`, `src/lib/strategyLink.ts`).

**The editor.** The replay mode (§2.8) opens at `&t` when it falls inside the
round's span, else at the round's barrier as before. With `&strat`, once the
replay is open and the players' names are in (the same cached Henrik call):

- Step 1, **What happened**: the frame, captured as Capture step does it
  (`stepFromFrame`, split out of `capture`), captioned with the round clock and
  the nearest tick. Its enemies carry `seen: true`.
- Step 2, **The plan**: a copy of step 1, selected, in the steps view, to draw
  on. The replay stays loaded: Back to replay and the transport work as before.
- The title is `<Map> · R9 · 0:06 · strat` until renamed.

**Seen agents.** `AgentElement.seen` (kept by `parsePlayDoc` only when `true`;
`PlacedAgent.seen`) is an enemy kept where the match had it: drawn at 0.5
opacity, its label ends "where the match had them". It is a normal agent
otherwise: it can be moved or removed.

**What a strat keeps.** `PlayDoc.replay` is a `ReplayOrigin`:
`{ matchId, round?, ms?, page? }`. `round` (a whole number from 1), `ms`
(finite, at least 0) and `page` (`review` or `report`) are kept when sound and
dropped otherwise; a play from the replay picker still saves `{ matchId }`.

**The way back.** A play whose origin has a page and a time shows a cyan
**← R9 review** (or report) chip after the side chip (`originBack`). It links to
`/review/<match>?at=<ms>` or `/report/<match>?at=<ms>`; with unsaved changes it
asks "Leave this strat without saving it?" first. The review reads `?at` once
the bundle and the sync are known: it opens the Map tab and seeks the video to
that replay time. The report's stage opens there paused (`startAt`): the clock
seeks; the video seeks once the player is ready, then pauses, since a seek
starts a video that never played.

**Checked** (2026-11-28, signed in, Bind 14-12): Strategize at R9 0:06 on the
review → Plays with both steps, five faded enemies with their names, the title
and the chip; the chip asked before leaving, then returned to the review's Map
tab at 15:33 (paused at 15:32). The report at `?at=` opened on round 9, paused,
and its Strategize carried the same time with `strat=report`. Not checked: a
save (it would write to the real account); the parser test covers the round
trip.

### 2.30 Strat cards: tags, "When you see…", the teammate read, and the library

Step 2 of strategy mode (§2.29), asked for on 2026-11-28: a strat "becomes a
card/bookmark I can recall anytime when I see a pattern". No database change:
the card lives in the play document.

**The card** (`src/lib/stratCard.ts`, pure, tested): `PlayDoc.card?:
StratCard` = `{ tags, when, read }`.

- `tags`: the situations, the user's own words. Up to 8, each up to 32
  characters, spaces collapsed, unique ignoring case.
- `when`: "When you see…", the pattern that should bring the strat to mind
  (200 characters).
- `read`: what a teammate tends to do (500 characters).
- `parsePlayDoc` keeps the card only when it holds something, and drops bad
  parts rather than the play. The editor removes `card` from the doc when it is
  cleared.

**In the editor**: `StratCardPanel` sits at the top of the right panel once
something is drawn, above "This step".

- Tags are chips with a remove button.
- The tag box adds on Enter, comma or blur. Backspace in an empty box takes the
  last tag off.
- Under the box, up to six suggestions: the user's own tags, most used across
  their plays first (`tagCounts` over `playsResource`), then the starter tags
  (Default, Execute, Retake, Post-plant, Mid control, Lurk, Eco, Anti-eco).
  Both lists are filtered by what is typed, without the card's own tags.
- Two text boxes, "When you see…" and "Teammate read". Each one's typing is one
  undo step (`card:when`, `card:read` keys).

**The library** (`/plays`):

- Filters, kept in the address so a filtered view can be linked:
  - a map menu (`?map=`);
  - Both / Attack / Defense (`?side=`);
  - tag chips with counts (`?tag=`, repeated).
- Picked tags must all be on a play (AND).
- The chips count the plays on the picked map and side, so a chip never leads
  to an empty page. A picked tag the map or side no longer has stays, at 0, so
  it can be taken off.
- A count ("2 of 5") and Clear filters; "No play matches these filters." when
  nothing does.
- Each card shows:
  - the "When you see…" line in place of the summary;
  - up to three tags and "+n";
  - for a strat from a review, the round link (`R9 review ↗`, `originBack`).
    The whole card is one link, with the round link above it.

**Checked** (2026-11-28, signed in): on a fresh strat from Bind R9, a
suggested tag, a typed one, a repeat refused ignoring case, and both lines
filled (not saved). The library, with sample cards put into the plays the
browser received (nothing written to the database):

- the chips and counts;
- Retake → 2;
- Retake + Post-plant → 1;
- Defense → 0 and the empty line, with Retake kept at 0;
- Clear → 5;
- the round link and the card each take their own click.

Not checked: a saved card read back from the database. The parser test covers
it.

### 2.31 Strat recall: Strats under the review's map, drawn over the round, "Seen here"

Step 3 of strategy mode (§2.29, §2.30): bring a strat back up on any round,
compare it with what happens, and let it collect the rounds where its pattern
came up.

**The panel** (`StratRecallPanel`): under the map HUD of the review's Map tab
and the report (`ReplayMinimap.recallPage`), above the round's kills. It is
folded by default; its header reads "Strats · Bind attack 1".

- **What it lists** (`recallStrats`, `src/lib/stratRecall.ts`, pure, tested):
  - the user's plays on the same map (by Riot id, else by name) and the side the
    owner played this round;
  - only those carrying every picked tag, when tags are picked (the chips count
    the candidates).
- **Order:** marked seen on this round, then started from this round (`made
  here`), then from this match (`this match`), then the most rounds seen, then
  the latest edited.
- **On each row:**
  - the title, which opens the play;
  - the badges;
  - "n rounds";
  - the "When you see…" line and the tags;
  - **Show / Hide** and **Seen here**.

**Show** draws the strat over the round as it plays. It uses the last step,
which in a two-step strat is "The plan"; step chips pick another.

- `PlayCanvas.overlay`: the step is built as its own scene, with ids prefixed
  `recall:`. Its abilities, arrows, moves and agents are drawn inside the same
  transformed svg, at 0.55 opacity, untouchable, under the round's own agents.
  It follows the zoom and the pan.
- To share their rendering, the arrows, moves and agent tiles became functions
  of a list (`arrowsOf`, `pathsOf`, `tilesOf`).
- Agents kept as seen in another match (§2.29) are left out (`recallOverlay`).
- The overlay travels as `ReplayStage.setOverlay`, held by `usePlaysStage`. It
  stays across rounds until hidden, and is cleared when the panel goes. A map
  without the Plays stage (the old canvas) disables Show.

**Seen here** writes a `strat_rounds` row: the play, the match, the round, the
replay time on screen and the page (migration `20261128_strat_rounds.sql`).

- The table is owner-only, and an insert has to name one of the owner's plays.
- A row is unique per (play, match, round); deleting the play deletes its rows.
- Pressing Seen here again removes the row.
- While the table is missing, the panel, the editor's card and the library say
  so (`MISSING_TABLE`) and Seen here is disabled.

**Where it shows:**
- **Editor:** the strat card gains **Seen in**: each round as a link to its page
  at its moment, named by its match ("Bind · Nov 17 · R9", `roundLinkBack`, from
  `replayMatchesResource`).
- **Library:** each card shows "n rounds".

**Checked** (2026-11-28, signed in, Bind 14-12, round 9, before the
migration):
- **The panel:** it listed the Bind attack strat as "this match" and showed the
  missing-table line.
- **Show:** drew 22 elements in a "Recalled strat" group at 0.55 opacity, step 3
  "End" by default. Step chip 1 redrew it, Hide removed it, Show brought it back.
- **The report:** the same panel, and no overlay left over from the review.
- **The editor:** the card's Seen in showed the missing-table line.

Not checked: a real Seen here (needs the table).

### 2.32 The Strategizer: the name, and line-ups in a strat

**The name.** Plays is called the Strategizer on screen: the page title, the
Improve card, the Playbook's link, the line-up library's back link and the
editor's back button. What it holds is called a strat ("New strat", "Untitled
strat", "Delete this strat?"). The addresses stay under `/plays`, and the
table and the code keep their names; `/strategizer` leads to `/plays`.

**Line-ups in a strat.** The agent strip gains a **Line-ups** button (with the
count for the strat's map and side). It opens `LineupPicker` over the map's
bottom-right corner:

- **What it lists** (`lineupsForStrat`, `src/lib/lineupRecall.ts`, pure,
  tested): the user's line-ups on the strat's map (by Riot id when both carry
  one, else by name) and side. The comp's agents come first, in the comp's
  order, then the others by name; within an agent, by title.
- **Purpose chips** narrow it, when more than one purpose is present.
- **Each row:** the agent, the ability's icon, the title, the purpose and the
  recipe line. A tick and a count show the ones already on the step.
- It stays open, so several can be added; Escape or × closes it.
- No line-ups there: a link to the board to make one. A link to the library
  sits at the foot.

**Adding one** (`placeLineup`) adds the throw to the step and sends that agent
there:

- **The throw:** `lineupElement` (the board's own drawing), with a new id and
  `lineup` set to the line-up's id. The strat keeps its own copy of the points,
  so editing or deleting the line-up later does not move the strat.
- **The agent:** the ally of that agent already on the step is moved to where
  they stand (their move arrow is kept). Without one, an ally is added there,
  joining the comp while it has room. With a full comp, only the throw is
  added.
- A toast says which happened, and the throw is selected.

**The card** (`LineupGlance`): selecting a throw that came from a line-up
shows it over the map's top-left corner. It holds:

- the title, the purpose and the callouts;
- the three pictures, each opening full size;
- "How to throw it" (the recipe line) and the note;
- the clip, and **Open line-up ↗** to its card on the board.

It is read only; a line-up gone from the library says so, and the throw stays.

**Where the line-ups come from.** `lineupsResource` (`src/lib/lineups.ts`) is
a shared, cached list, invalidated by every write there. A recalled strat
(§2.31) draws its line-up throws like any other ability.

**Document:** `AbilityElement.lineup?: string`, read when it is a non-empty
string.

**Checked** (2026-11-28, signed in, a new Abyss attack strat, not saved):
- **The picker:** listed the 9 Sova line-ups with Execute, Post-plant,
  Retake, Info and Other chips.
- **The first line-up** ("A Bridge from A Main") added Sova where they stand,
  with the toast "Sova added where they stand" and the throw selected.
- **The second** ("A Site from A Main") moved that Sova instead of adding a
  second one ("Sova moved to where they stand").
- **The card** showed its three pictures, loaded, and the recipe.
- **The rename:** `/strategizer` led to `/plays`, titled Strategizer with
  "New strat".
- No console errors.

### 2.33 The Strategizer's layout: banner, panels as cards, the tool column, Plan and Notes, tasks

The editor laid out after Bastien's mockup (2026-11-29), in the look of the
Line-ups pages (§2.27): every panel is a rounded card (`bg-bg-card`, a
`bg-elevated` border, `rounded-xl`) with 8 px between them, headings in
Rajdhani, tabs underlined in red. Nothing was removed; what moved is listed
here. One new feature came with it: a checklist per step.

**Banner** (`StrategizerBanner`). "STRATEGIZER / DUAL MODE CANVAS", one line
under it and the tagline on the right. Its picture is the art slot
`strategizer.hero` ("Strategizer banner" in the home art manager), with the
app's gradient until one is set. Hidden in Theatre mode and when the window
is under 820 px tall, so the map keeps its height.

**Header bar** (`EditorToolbar`). The same controls in the mockup's order, on
one card that wraps onto a second line when the window is narrow:

- back, the left panel's button, the title, the map and side chips;
- where the save stands: "Not saved yet", "Unsaved changes", "Saving…" or
  "Saved 2m ago" (`savedAgo`, `src/lib/savedAgo.ts`, counted again every
  30 s). Saving is still the **Save** button's doing;
- undo and redo; the Analyst and Study layouts and Theatre (§2.12);
- Open replay, Callouts, Names, Abilities (on a replay), Control, Size, Skin;
- Playbook and Step (the panels), Save, and "…" with Delete strat.

**Left panel** (`EditorRail`, 248 px). Two cards:

- **Map and side.** The map is the Line-ups picture picker, with the map's
  card picture; the side is Attack / Defense in words. × hides the panel
  (remembered per device, `plays.railOpen`); the header's button brings it
  back.
- **Steps.** The numbered chips and + as before, the play button and the
  speed slider in the card's title row, then every step as a row with its
  name. The active row's name is a field: typing renames the step. "+ Add
  step" closes the list.
- **A step's ⋮ menu** opens beside its button, over the map: **Add a step
  after** (a copy of that step, as + does for the active one), **Remove
  step**, and under **Clear**: **This step** and **Everything**. The rail's
  old Clear block is gone. Remove and Everything ask first, as before. A
  press outside, Escape, a scroll or a resize closes the menu.

**Tool column** (`ToolRail`). The tools left the rail for a column over the
map's left edge: select, pen, arrow, text, callout grid, eraser, then spike, enemy and pin
under a rule. The same component is Theatre mode's column. The map starts
right of it, so a tool never sits on the map.

**Zoom** (`PlayCanvas.zoomAt="bottom"`). In the Strategizer the zoom controls
are a column in the map's bottom right corner: fit, +, −, the percentage.
The Line-ups board keeps its row at the top right. The line-up picker opens
left of the column.

**Right panel** (`StepDrawer`). The step's number and name between ‹ and ›
(the same as the arrow keys), × to hide the panel, then two tabs
(`PanelTabs`):

- **Plan**, the step:
  - **Objective**: the step's caption.
  - **Utility (n)**: the abilities placed, each with the agent, the
    ability's icon, its name and where it lands ("Dark Cover · A Site", the
    callout or the one nearest the spot); a crosshair marks one that came
    from a line-up. A press selects it on the map; × removes it.
  - **Agents (n)**: each ally's note and the spike, as before.
  - **Tasks**: the step's checklist (below).
  - An empty strat says how to start, with **From a replay** leading to the
    Notes tab's picker.
- **Notes**, the strat: the strat card (§2.30: tags, "When you see…",
  Teammate read, Seen in) and **From a replay** (§2.7, §2.8).

On a replay the panel is the video, Rounds and Notes as before (§2.12,
§2.18), with the same tabs' look.

**Tasks** (`src/lib/stepTasks.ts`, pure, tested). A step holds up to 12
tasks of at most 120 characters, each ticked or not:

- Enter in "Add a task" adds one; a press on its box ticks it; its text is
  a field; × removes it, and so does leaving its text empty.
- The heading shows "1 of 3".
- Every change is an undo step, and is saved with the strat.
- A step added from another starts without tasks: they were the old step's.

**Agent strip.** A card; Allies / Enemy with an eye, in the team's colour.
The role filter shows from `lg` up; on a phone the tiles take a row of their
own above the Line-ups button and the switch.

**Replay mode.** The roster is a card beside the left panel (and stays when
the panel is hidden); the transport is a card at the foot.

**Document:** `PlayStep.tasks?: { id, text, done }[]`, absent when the step
has none (`parseTasks`: lines with text, ids made unique, at most 12).
`copyStep` leaves them behind. No migration: the play is stored as JSON.

**Checked** (2026-11-29, signed out, on a harness that mounts the editor
inside an outline of the app's shell, with a replay bundle read from disk):

- **Steps view, 1600 × 950:** three agents placed and dragged, two smokes
  and a Recon Bolt placed (the Utility rows named A Site, A Tower and A
  Main), an arrow drawn, step 1 renamed in its row, three tasks added and
  one ticked ("1 of 3").
- **The step menu:** opened beside its button; This step cleared the step
  and Ctrl+Z brought it back.
- **Notes tab:** the strat card and the replay picker's button.
- **Theatre (F):** the same tool column, zoom in the bottom right corner.
- **Replay mode:** a Lotus match opened at round 3, played, paused, and a
  frame captured as a step named by its round clock.
- **768 px and 375 px wide:** the cards stack above the map, the header
  wraps, nothing overflows sideways.
- **Signed in** (the same day): a new Abyss attack strat with two agents, a
  smoke and two tasks, one ticked, was saved ("Saved just now", the address
  became `/plays/<id>`) and reopened with its tasks, the tick and the
  Utility row; no console error and no failed request. The test strat was
  then deleted from "…" > Delete strat, and was gone from the library.
- Not checked: the Strategizer banner with a picture set.


### 2.34 Line-up pickers: on a match, and by agent in the Strategizer

Asked 2026-12-06: "a Lineup Selector in the match review and strategizer,
similar to the Strat picker … filter based on agent and maps."

**On a match** (`LineupRecallPanel`, under the review's and the report's
map, below the Strats panel of §2.31, folded the same way):
- your line-ups for the match's map (by Riot id, else name) and the side of
  the round on screen, so it follows the half; your team's agents first,
  yours first among them (`lineupsForStrat` with the match's allies as the
  comp);
- agent chips when the line-ups are for more than one agent: All, then each
  agent with its count (`agentsOf`); yours is picked when you have line-ups
  for it; agents not on your team this match are dimmer;
- the library's purpose chips, for the agent picked;
- each line-up: agent and ability icons, title, purpose and recipe, **Show**
  (draws it over the round: the throw, where it lands, the pin where you
  stand) and its flashcard; several can be shown, "showing n" in the header,
  **Hide all**; links to the library and the flashcards for this map and side.

The strat and the line-ups shown share the stage's one overlay: the minimap
keeps both and draws them as one step. The recall group of `PlayCanvas`
now draws the line-ups' stand pins (`recall:stand:…`) besides abilities,
arrows, paths and tiles, faded like a recalled strat.

**In the Strategizer** (`LineupPicker`, §2.32): agent chips above the
purpose chips, the same as on a match; All by default.

Checked 2026-12-06 on Bastien's Abyss Sova match (13–10): the panel listed
his 9 Abyss attack line-ups, Show drew two over round 1 with their pins, Hide
all cleared them; the Strategizer's picker on "A Main Execute" unchanged with
one agent. No map and side has line-ups for two agents yet, so the agent
chips are covered by `agentsOf`'s test only.

### 2.35 Sova's Recon Bolt, as in the game

On a replay Sova's Recon Bolt sweeps its two sonar waves as the game shows
them, in place of the plain dashed reveal of §2.14, and every enemy a wave
finds is marked on their tile for as long as the game showed them (Bastien,
2026-12-06, with two pictures from the game: the scanned enemies' outlines and
the scan lines on the walls).

- **The figures** (`src/lib/reconBolt.ts`, pure, tested), from the game files
  (13.10): `GameObject_Hunter_Q_SonarBolt` (InitialPingDelay 0.7 s,
  DelayBetweenPings 1.6 s), `AbilityTuning_Hunter_Q_RevealBolt` (MaxPulses 2)
  and each wave, `GameObject_Hunter_Q_SonarPing` (MaxSonarRadius 30 m,
  SonarSpreadTime 1.875 s). The replays agree: the bolt's actor lives 2.3 s,
  its waves start 0.7 s and 2.3 s after it lands and live 1.87 s. The
  catalogue gives Sova's E a 30 m reach and `timed('reveal', 4675)`: shown
  until the second wave has spread and faded, after its actor ends.
- **The scan** (`src/components/ReconScan.tsx`, SVG). Each wave spreads from
  the bolt at an even speed and lights only what the bolt can see: 360 rays
  cast on the map's sight grid (§2.12), cached while the bolt stays put. The
  ground it has swept carries the game's cyan scan lines (a 1.2 m grid),
  brightest in the 5 m behind the front; the front is a bright ring; the walls
  it has reached glow along their edge (only where two neighbouring rays both
  stopped at a wall, so the edge of a shadow stays dark). Red for an enemy's,
  as the Shock Bolt (§2.22). The bolt is a bright point while its actor
  lives, pulsing as each wave leaves. It has no token and no clock: the waves
  are its clock (§2.24). In a strat it is the plain dashed reveal.
- **Walls only.** The sight grid is the minimap's wall lines: smokes, height
  and doors are not taken into account for the scan's shape. Whom it showed
  does not depend on that (next point).
- **Whom it showed, from the game.** Reducer 0.8.0 writes `bundle.reveals`:
  by player, the [start, end] of each time a Recon wave showed them to the
  other team. The game sends every body of a team the list of enemy bodies it
  is shown (`ShooterCharacterVisionComponent.VisibleCharacterOverrides`).
  It is sent as a change, not whole: the list's new length, then only the
  entries that changed, each as its 1-based position, two bytes, the body's
  net guid and a 0, ended by a 0 position, all packed ints. The reducer keeps
  the list of every receiving body and applies each change; reading a change
  as the whole list gave reveals of a few ms that never happened. The list
  also carries what cameras, darts and other reveals show, so a reveal is
  kept only when it starts within 0.6 s of the moment a wave of the same team
  reaches that player (30 m in 1.875 s), and is cut at 1.25 s (a player shown
  longer is being shown by something else as well). On Ascent 2de69be2 that is
  20 reveals from 71 waves, nearly all within 0.12 s of the wave's arrival;
  across the 43 rebuilt matches, 248 reveals, all but two between 0.9 and
  1.26 s (the two were shown for about 0.1 s). A frame carries `revealed` on the agent: ms since the wave found
  them, while it is drawn (the reveal, then 0.6 s of fade).
- **Only whom the game showed.** A player is marked only when the replay
  says the game showed them: being inside the wave's reach and line of sight
  is not enough (heights, smokes and the game's own checks decide, and the
  map's wall lines know none of them). A bundle from before reducer 0.8.0 has
  no record, so on it nobody is marked; the waves are still drawn. Rebuilding
  it (`npm run replay:ingest -- --all --force`, then the linked replay
  folder in the Match Library) adds the record.
- **The mark on a tile** (`revealGlow` in `PlayCanvas.tsx`): the game's
  outline of a revealed enemy round the tile, a hot amber core (`#FFC23D`)
  in a magenta edge (`#FF3D8B`), and a ring leaving the tile in the first
  0.55 s. Whole while the game shows them, fading over 0.6 s after.
- **Where the sight grid comes from.** It is loaded for every replay now, not
  only with view cones on; both replay canvases (the review's and the
  Strategizer's) pass it as `sight`. A canvas without one draws the scan as a
  full disc.

**Checked** on a throwaway page drawing frames of Ascent 2de69be2 (round 3,
t = 304.9 to 307.7 s): both waves, the wall glow, the first and second reveal
of the same enemy, with the rebuilt bundle; the old one marks nobody.
Not checked in the signed-in app, nor with a bundle rebuilt by `ingest.py`.

### 2.36 The Strategizer in 3D: map packs, the stage, the canvas on the floor

Asked 2026-12-07: "Can we implement to Val Master Strategizer", after the 3D
Ascent page (`C:\Claude-tools\map-3d\index.html`, three.js) and its proposal
(vault `VAL-Master-Plays/2026-12-07-Plays-3D-Ascent-Proposal.md`).

- **Map packs, on the device only.** A map's 3D level is one file,
  `<map>.vmpack`, made by `VAL-Master-Replays/mapbake/pack_map.py` from the
  3D page's export (Ascent: 102 MB, 2.86 M triangles). Format
  (`src/lib/stage3d/mapPackFormat.ts`, pure, tested): `"VMPACK1\n"`, the
  header's length (uint32 LE), the header (JSON: kind, format 1, map, patch,
  exported, made, the scene, and per part its offset, length, opened size,
  gzip or raw, type), then the parts: position, uv, color1, color2, normal,
  layers, index, cut, ground, solid (gzip) and the lit, albedo, big and small
  pictures (WebP). The header is checked against the file and the mesh's
  sizes before anything is kept.
- **Kept in the browser** (`src/lib/stage3d/mapPacks.ts`): the origin's
  private storage (OPFS) under `maps3d/<map>.vmpack`, imported in
  **Settings → 3D maps** (`MapPacksManager`: the list with map, patch, export
  date and size, Remove, and "Add a map pack (.vmpack)"). It is the game's
  level, so it is never uploaded and never committed (`*.vmpack` is in
  `.gitignore`); each browser keeps its own. The import asks the browser to
  keep the storage (`navigator.storage.persist()`). Parts are opened with
  `DecompressionStream('gzip')`.
- **The 2D / 3D switch** (`src/components/play/DimSwitch.tsx`). Shown in the
  map's top-right corner (under Theatre's bar in Theatre) on every map when
  the browser has OPFS and WebGPU or WebGL2 (`stage3dSupported`), once
  `useHasMapPack` has looked (it answers undefined until then, so the switch
  never shows "no pack" first). The choice is kept (`plays.dim`).
- **A map without its pack.** 3D shows dimmed ("Ascent in 3D needs its pack
  in this browser") and opens a note under it: what a pack is (the map's
  level, a .vmpack made with `pack_map.py`, kept in this browser, nothing
  uploaded), "Add a map pack (.vmpack)" right there, and **Settings → 3D
  maps** (`/settings#maps-3d`) in a new tab, so the strat open here, saved or
  not, stays. A pack for this map opens 3D at once; another map's is kept and
  the note says so ("That pack is Ascent's, now kept in this browser too.
  Abyss needs its own."). Escape or a press elsewhere closes the note.
- **Other tabs hear it.** `mapPacks.ts` tells the site's other tabs of every
  add and remove (`BroadcastChannel('val-master.maps3d')`, opened on first
  use), so a pack added in Settings beside the Strategizer gives that
  Strategizer its 3D at once.
- **The stage** (`src/lib/stage3d/mapStage.js`, typed by `mapStage.d.ts`;
  plain JS because three ships no types): the 3D page ported whole except its
  own replay. WebGPU (512 texture layers) or WebGL2; the baked map, the
  game's colours, the sky light with the sun's and the sky's shadows, the
  time of day, sun strength, walls sliced, the town, water and shore, GTAO,
  SSGI, the lens blur and the band blur, seven warm-up frames so no view stops
  to compile. `createMapStage(canvas, pack, options)` gives `goTo` (Map,
  Isometric, 3D and between), `setBoard` (A to D, D by default), `turn`,
  `follow`, `project`, `onFrame`, `pause`/`resume`, `dispose`.
- **A sea only where the map has one.** The pack's scene says `sea` (written
  by `export_web3d.py`: on for Ascent, off for other maps unless `--sea on`).
  Without one the stage never draws water and the panel's Water switch is
  greyed out (`stage.sea`). Packs made before the key keep their sea.
  `src/components/play/MapStage3D.tsx` loads it lazily: three.js stays out of
  the 2D pages. It stays mounted and paused while the page shows 2D, so the
  way back to 3D is instant; it is keyed by the map's name.
- **A floor under the land (2026-12-08).** Tilted, the eye could look under
  a roof's edge, past the step between two roofs, into a shell with no wall
  on that side, and see the sky or the sea's foam: white jagged strips on
  Corrode's roofs, gaps on Ascent's. `export_web3d.py` now closes the
  closed-in holes in the caps and lids, and writes one more solid layer, the
  base: the land under the level. The scene's `solid` says
  `{ layers: 25, lids: 23, base: 24 }`; `parsePackHeader` refuses a base that
  is not one of the solid layers. The stage draws the base as a sheet just
  over the sea (the sea's height + 5 cm): the minimap in shade (× 0.6, a
  little soft, never darker than the cut stone × 0.3), in the air's haze like
  the rest; the sea still shows round the level and in its canals. Packs
  made before it have no base and draw none; re-add the pack to get it.
- **The canvas on the floor** (`src/lib/stage3d/floorOverlay.ts`, pure,
  tested). The Strategizer's canvas keeps drawing in its own 1000-unit view.
  The stage follows it: the centre and height of the box it shows (in the
  3D page's metres, through the map's transform) and its quarter turns. Each
  frame the stage places four points of that box on its floor; the homography
  from the svg's pixels to those becomes one CSS `matrix3d` on the svg, so
  lines and areas lie on the floor. Every pointer goes back through the
  inverse (`FloorLayer.toView`, `src/lib/stage3d/floorLayer.ts`), so drawing,
  dragging, zoom and pan work tilted as they do flat. On the floor the canvas
  draws no backdrop and no map art: the stage is the map. The Map view
  straight from above is the identity: the canvas is as in 2D.
- **Symbols on a flat layer.** A CSS 3D transform draws the svg as a picture
  and stretches it, so text and tiles on the tilted svg went soft as the view
  zoomed or leaned. Symbols are drawn on a second svg instead, untilted, over
  the tilted one, with the same viewBox: agent tiles and names, callouts,
  ability badges and a game-look area's seconds, markers, texts, ghosts, the
  recalled strat's tiles, kill marks, the selection outline of an agent,
  marker or text, the hover labels and the inline text editor. Each sits
  where the floor shows its anchor: the layer holds the frame's homography
  (view units to view units, `liftMatrix`) as `--m0` … `--m8`, set by the
  stage once per frame, and each symbol carries its anchor as `--ax`, `--ay`
  in a CSS transform that divides by w (`LIFT_TRANSFORM`); behind the camera
  it shrinks to nothing. React draws nothing per frame. The anchor is a
  registered number, so a step's move eases the anchor (the path follows the
  floor) while the camera's moves are never late. Lines and areas (pens,
  arrows, paths, ability areas, pops, tracers, a game-look area's time ring,
  an ability's selection ring and handles) stay on the floor. The symbols
  reach the layer through React portals into its slots (`LIFT_SLOTS`, bottom
  to top), so presses on them go to the canvas's own handlers; an ability's
  badge holds the ability's id for that.
- **Presses on the whole floor.** The tilted svg takes presses only on its
  own box as the floor shows it, a slanted patch (a diamond at board D, a
  band in the free 3D view). Over the floor a transparent catcher fills the
  canvas under it and takes the rest, through the same handlers, so a pan,
  a drawing or a click starts anywhere on the floor. `floorUnder` turns a
  screen point back into the svg's px and answers nothing over the horizon,
  where the inverse would give a point behind the camera.
- **The stage hears the live camera.** The canvas tells the stage its view
  box from `cameraRef` (the camera as it is now), keyed on the scene's
  viewport by value. Before, it sent the last committed camera, keyed on the
  viewport object: a playing round rebuilds the scene every frame, and a pan
  commits only when it ends, so each frame pulled the 3D camera back to where
  the pan began and the map shook.
- **Pans reach the whole map over the floor.** In 2D the camera keeps its
  view box on the map square (centred where the box is wider than the map),
  so nothing pans at zoom 1 and, zoomed in, the box stops at the map's edge.
  Over the 3D floor the screen shows far more than the box, so that rule
  stopped a pan well before the map's edge, and at zoom 1 a press on the
  empty floor only cleared the selection. There `clampCamera(…, free)` holds
  only the box's centre on the map, at any zoom: a pan goes on until the
  map's edge reaches the middle of the view, and the empty floor pans at
  zoom 1 too (the cursor shows a hand). `HOME` (a new map, Fit the map,
  Reset zoom) is still the map fitted and centred (`placed` reads it so).
  Leaving 3D the camera is held to the 2D bounds again, so a pan there does
  not start out of them. Fit the map is enabled while a zoom-1 view is
  panned off its fitted place.
- **The bar and the panel** (the 3D page's panel, every control):
  2D | 3D, Map, Isometric, 3D, the four board angles, the two board turns
  (45° each way, 2026-12-10), and under the gear the backend and fps, "From
  map to 3D" (the slider between the views), Board look, Sky light, Time of
  day, Sun strength, Walls sliced, Town, Water, AO and its amount, GI and its
  amount, Blur (lens, band, off) and its amount. Right-drag turns and tilts
  the free views (not the boards) round the point pressed. Kept in
  `plays.3d.look` (with the board's turn) and `plays.3d.panel`.
- **Left out on purpose:** the 3D page's own replay (pawns at height, aim
  beams, its round picker, Play, speed, timeline, clock, tiles, the follow,
  sight and utility switches). The Strategizer's replay mode draws its
  players on the floor instead.
- **Limit:** the canvas lies on one plane, the middle of the walked floors
  (Ascent 3.07 m). Floors from -0.8 to 6.4 m sit off it, up to about 2 m on
  screen at board D; lifting each symbol to its own floor is a later step.
  The pack is 102 MB with gzip; meshopt would make it about 35 MB.
- **Limit:** symbols keep their 2D size on screen everywhere; in the free 3D
  view they do not grow toward the camera as the floor does. Over the 3D
  floor they draw above every line and area (in 2D the callouts are under
  them).
- **Clipped with `overflow: clip`.** On the floor the tilted svg reaches far
  past its box. `PlayCanvas`'s root clips it with `overflow: clip`, not
  `hidden`: with `hidden` the map's box became scrollable (15,260 px wide)
  and slid the canvas 200 px off the stage.

**Checked** 2026-12-07 in headless Chrome (WebGPU) on the app's own modules:
the pack imported through `importMapPack`, the stage built (1.4 s), warmed up
(3.8 s) and ran at 136 fps at 1280 x 800; the views, board A and D, and a
quarter turn. The minimap laid through `overlayFor` sits on the 3D walls on
the Map view, board D, board D turned, Isometric zoomed in and 3D zoomed in
and turned twice. `npm test` 748 pass, `tsc -b` and ESLint clean.

**Checked signed in** the same day (dev server, Bastien's account, a new
unsaved strat on Ascent): the switch shows on Ascent only; 3D opens on board D
with the callouts upright on their spots; an agent dragged through the tilted
floor lands where it is let go (A Site, 1 px off); an arrow drawn on board D
runs B Site → Mid Link and is in the same place in 2D; wheel zoom to 212 %
keeps the 3D camera on the canvas; the 3D view, right-drag (yaw -52 → -16°,
pitch 30 → 39°, no edit made), the Map view (the strat as in 2D over the 3D
map), board B; the panel with every control (WebGPU, 144 fps); Settings → 3D
maps listing Ascent (exported 6 Dec, 102 MB). No console errors from the 3D.

**Checked, the flat layer** the same day, in headless Chrome on the real
`PlayCanvas` and `MapStage3D` mounted on their own (the routes need a
sign-in), zoomed to 244 %: every symbol on screen sits within 0.3 px of where
the tilted floor puts its anchor, on board D, in the free 3D view and halfway
through a glide to board A; names and callouts are sharp. A real press on an
agent's tile hits the flat layer; dragged 90 px it lands under the pointer
(0 px off) and is selected with its outline; a click selects a text; a press on
the empty floor reaches the tilted svg and clears the selection; hovering an
ability's badge shows its label; back in 2D there is no flat layer and the
canvas is as before. `npm test` 748 pass, `tsc -b` and ESLint clean.

**Checked, pans while a round plays** the same day, on the same headless
mount, with a new step every frame as the replay's frame store gives: before
the fix a 3D pan at board D went back to its start 24 times in 49 frames
(its track: 0 → 20 → 0 → 49 → 0 → 59…); after it, every frame goes forward, both ways
at board D, from a corner outside the svg's patch, and from the lower half of
the free 3D view; 2D pans are smooth both ways. Every point of the canvas
takes presses in Isometric, board D and the free 3D view. `npm test`
749 pass, `tsc -b` and ESLint clean.

**Checked, pans to the map's edges** the same day, on the same headless
mount with an empty strat: on board D at fit zoom, where a press only
cleared the selection before, a pan reaches all four edges of the map (the
view's centre from 500, 500 to 0 and 1000 on both axes); the same zoomed in
to 244 %, and in the free 3D view at fit zoom. Fit the map then centres the
whole map again and greys out. Back to 2D from a view panned off the map,
the view is held inside it again (its centre from 2, 771 to 410, 744, the
box's edge on the map's) and 2D pans stop at the map's edge as before; at
zoom 1 in 2D nothing pans. `npm test` 751 pass, `tsc -b` clean, ESLint clean
on the changed files.

**Checked, 3D without a pack** on 2026-12-07 (after PR 96 went live and the
switch could not be found there: the pack added on the dev server stays with
that address). Signed in on the dev server, a new unsaved strat: on Abyss
the dimmed 3D opens the note at the top right, Escape and a press on the
step panel close it, and its link is `/settings#maps-3d` in a new tab; on
Ascent (pack kept) the plain 3D button, and 3D opens as before. Headless on
a fresh profile, the note's input given the real 102 MB pack: from Abyss it
shows "Keeping it…", keeps it and says Abyss needs its own; Ascent then has
the plain button; with the pack removed, adding it from Ascent's note opens
3D and closes the note; a change posted from another tab's channel reaches
this one. `npm test` 751 pass, `tsc -b` and ESLint clean on the changed files.

**The camera, like a board on a table (2026-12-10).** Three changes on
`feature/camera-pivot`. *Board turns:* two buttons after the A–D chips (and
the `[` and `]` keys while 3D is up) turn a board 45° anticlockwise or
clockwise round the view's centre; the glide takes 0.7 s a step and the
projection stays parallel, so the drawings stay on the floor. The turn is
kept in `plays.3d.look` as `spin` (0, 45 … 315) beside the board, and the
panel's board line says it ("turned 90° clockwise"). A turned board is
framed by the larger of its own and its turned fit, so board D does not pump
its zoom and B / C widen only when turned onto a corner. *Pivot orbit:* in
Map, Isometric and 3D a right-drag turns round the point pressed, not the
view's centre: on a player's or a marker's token the pivot is the token's
spot at the floor's height, elsewhere `stage.pick` casts a ray through the
map's triangles (the shader's cuts and slices applied, about 80 ms on
Ascent) and takes what it hits. Double-click on the map or a token (the
select tool, or a playing replay; not while drawing), or C over the pointer,
glides the view to centre that point and makes it the pivot. The stage moves
the canvas's own pan to do it (`FloorLayer.steer` → `PlayCanvas.applyCamera`),
so the 2D layer and the 3D stay in step; a pan by hand, a board or a view
change drops the pivot. *Focus at the pivot:* the depth of field focuses on
the pivot, and with none on the ground under the view's centre (four steps
down the centre ray onto `groundAt`), eased over 180 ms as the view pans. It
used to focus on the canvas's floor plane, so low ground blurred up close:
Ascent's B site is 1.9 m under that plane. Boards are left as they were.

**Checked** 2026-12-10 in headless Chrome (WebGPU) in a throwaway profile on
the app's own stage, before (the stage as on main) and after, on Ascent with
Chamber's Trademark from match 2de69be2, round 11: the 4 m close-up that was
a blur is sharp on the Trademark and the cobbles, and the canvas's closest
zoom sharpens the far side of B; whole-map views (board D, 3D, Isometric)
differ from before in 0.1–0.2 % of pixels (the water and the sky move). Board
D turned in five steps (yaw 45 → -135°, the frame's size unchanged) and back;
an orbit of 120° and a tilt round a picked roof corner keeps it on the same
pixel at every step; a framed Trademark lands in the screen's middle. The
real `MapStage3D` mounted alone shows the two buttons after D, turns 90° in
two presses and saves `{"spin":270}`. `npm test` 796 pass, `tsc -b` and
ESLint clean on the changed files.

### 2.37 Replay data for 3D: heights, real flights and every reveal (reducer 0.9.0)

Step A1 of the vault spec `2026-12-09-Plays-3D-Abilities-in-the-App`. The
3D proof page (outside the app) reads the raw export for what the bundle did
not keep; reducer 0.9.0 writes it into the bundle so the app can draw a
replay's abilities at their real height. Nothing in the app reads it yet:
the 3D replay comes with the abilities pack and the effects layer.

- **Players and pawns.** Each track row gains `z` (cm, the capsule's middle)
  and `pitch` (degrees, up positive) after `weapon`; pawn rows gain the same
  after `yaw`. The first six values are where they were, so every reader
  that indexes them is unchanged (`ReplayTrackSample` types the two as
  optional: an older bundle stops at `weapon`).
- **Effects.** Every effect gains `z` and, when turned, `rot` ([pitch, yaw,
  roll], where its actor appeared). Projectiles gain `flight`, every
  replicated sample as `[t, x, y, z, vx, vy, vz]` (rows vrfkit leaves
  unread, as on Cypher's Cyber Cage, are read by the reducer). Where the
  game sends them: `radius` (a zone's, cm), `pop` and `stuckRot` (where a
  thrown thing stuck, `[t, x, y, z]`, and its turn on what it stuck to),
  `possessed` (when a camera or a drone was looked through, `[from, to]`),
  `target` (the player a dart stuck to) and `lastHit` (when it last took
  damage: a Boom Bot shot down, not run out). A Blast Pack set off before it
  stuck has no `pop`.
- **Every reveal.** `allReveals`, by player: each `[start, end, source]`
  the game showed them to the other team, from the same vision lists as
  §2.35. Source `recon` (the Recon reveals of §2.35, same starts), `dart`
  (a Spycam dart on them), `drone` (an Owl Drone dart on them), `theft`
  (a Neural Theft of the other team, 8 s), `haunt` (a Haunt eye of the other
  team on), `cage` (a Cyber Cage of the other team going up around them,
  1 s), `trapwire` (a Trapwire of the other team they crossed: within
  1.5 m of the line between its two ends and 3 m of its height, from 0.5 s
  before the reveal to 0.3 s after, while the wire is up), `self` (a blip
  of 0.2 s or less at their own cast: Chamber's Rendezvous), or null. `reveals` stays the Recon Bolt's only, so the 2D
  tracker is unchanged.
- **Size.** Ascent 2de69be2: 1.23 to 1.44 MB gzipped (gate 2's limit is
  3 MB). Lotus 00931947: 1.85 MB.

**Checked** on 2026-12-09 against the 3D page's own files for 2de69be2
(which read the raw export): every smoke's height (80), all 60 Trapwire
anchors (height and turn), the flight sample count of every Shock Bolt (19),
Paint Shell (29), Leer (25), Blast Pack (19), Showstopper rocket (4) and
Cyber Cage throw (14), the 16 stuck Blast Packs' spot and turn and the 3 set
off before they stuck, 7 cage radii, 21 Spycams' looked-through spans, 11 darts'
targets, 19 Boom Bot ends and 3 Neural Theft heights all match. The page's
61 reveal starts are the file's 61; `reveals` and every other section are
the 0.8.0 file's, value for value, and the first six values of every track
row unchanged. Sources on 2de69be2: 20 recon, 18 dart, 9 theft, 5 self,
4 drone, 2 cage, 3 null; on Lotus 00931947: 12 theft, 11 haunt, 6 dart,
2 cage, 3 null. Gate 2 passes on both (11/11, 24/24). `npm test` 754
pass, `tsc -b` and ESLint clean on the changed files.

**Rebuilt** on 2026-12-09 (`npm run replay:ingest -- --all --force`, the
0.8.0 files kept in `VAL-Master-Replays\backup-reducer-0.8.0`): 82 of the
84 saved replays converted and passed gate 2 with every check; the same two
as before were skipped (1682b7b4, a kill spot 53 cm off Henrik's at p95;
3fb27b9e, 98 of 100 kills in order), and 3fb27b9e keeps its 0.7.0 file. All
58,638 effects have a height; the largest file is 2.45 MB (0.05 to 0.45 MB
more per match). 2,655 reveals: 607 dart, 426 theft, 414 haunt, 385 recon,
293 self, 175 drone, 19 cage, 336 null. Of the null ones, 298 last about
1 s and 233 of those come while a Trapwire of the other team is up, 156 of
them with the player within 1 m of the wire: Trapwire trips, the
`trapwire` source added below. The live app reads 0.9.0 files as before
(every reader indexes the rows' first six values).

**Re-attached** the same day: 44 of the 47 attached matches had a new file
(the other three are the two Deathmatch files and 3fb27b9e). That Chrome had
no replay folder linked on the live site, so each went in through the
match's own Replace input in the review, which runs `attachReplayBundle`
(parse, match check, Storage upsert, `match_replays` row). Afterwards all 44
rows' `size_bytes` and their Storage objects equal the local files, and a
fresh load of 2de69be2 in the review and the match report reads the new
file with no console errors.

**The `trapwire` source**, added the same day. A Trapwire is two actors,
`GameObject_Gumshoe_4_TripWire_C` and its `..._SecondWire_C`, set at the
same moment by the same player. Across the 82 matches, 199 of the 336
reveals with no source start with the player within 1.5 m (seen from above)
of a live wire of the other team, measured on their samples from 0.5 s
before the reveal to 0.3 s after; the next nearest was 3.5 m off, and
nearly all 199 last about 1 s. The height check (3 m from the wire's height
at that point along it) keeps a wire set up a wall. `self` is tested before
`trapwire`, so 0.1 s blips at a player's own cast near a wire stay `self`.
Totals now: 607 dart, 426 theft, 414 haunt, 385 recon, 293 self,
199 trapwire, 175 drone, 19 cage, 137 null; 2de69be2 has 2 trapwire and
1 null, Lotus 00931947 3 trapwire and none.

The same change makes the converter give the same file for the same replay:
the height and pitch now break ties when two samples of a player share a
100 ms step, time, packet, place and turn. Before, about 1,000 of 11.5
million track rows (and 95 pawn rows) could take the other sample, up to
59 cm apart in height; place and turn never differed. Rebuilt again (82 of
84, the same two skipped, 3fb27b9e's file put back; the previous files in
`VAL-Master-Replays\backup-reducer-0.9.0-before-trapwire`) and re-attached
the same way: 43 replaced, 2cb1e56e byte for byte unchanged. All 47 rows
and stored files equal the local files.

**Reducer 0.9.1** (2026-12-09, for Sova in §2.39). A cast of Hunter's Fury
gains `shots`: each shot's `[charge, fire]` (ms). The laser
(`Ability_Hunter_X_LaserMulti`, its instigator Sova's body) steps through
`CurrentState` as it is used; a shot charges exactly 1.0 s and then fires,
so the state followed by another one 1.0 s later most often is the charge,
and the states it holds as a round starts are its idle ones. Read the same
way as the 3D page's exporter: on 2de69be2 the three casts give the page's
nine shots to the millisecond (rounds 5, 7 and 10). Other casts are
unchanged, and a bundle before 0.9.1 simply draws no Hunter's Fury in 3D.
Rebuilt and re-attached 2026-12-09 on Bastien's OK: 82 of 84 saved
replays (the same two skipped, 3fb27b9e's 0.7.0 file kept), each equal to
its 0.9.0 file apart from the version and the new `shots`; 64 of the 69
Hunter's Fury casts have shots, 169 in all. The other five fired none: in
two Sova died within 2 s of raising it, in one the round ended 4 s later,
in two he raised it and never fired. The 0.9.0 files are in
`VAL-Master-Replays\backup-reducer-0.9.0`. All 47 rows and stored files
equal the local files (size and checksum).

### 2.38 The abilities pack: the game's ability models on the device

Step A3 of the vault spec `2026-12-09-Plays-3D-Abilities-in-the-App`. The
3D proof page draws the game's own models for the abilities done in 3D
(Raze, Cypher, Sova's Shock Bolt, Clove's Ruse, Reyna's Leer); the app gets
them the way it gets a map: one file, kept in the browser, never uploaded.
Nothing draws them yet: the effects layer comes next.

- **One file**, `abilities.vmpack`, made by
  `VAL-Master-Replays/mapbake/pack_abilities.py` from the page's
  `abilities3d/` (the exporter's skel and static modes). The map pack's
  container (§2.36, `"VMPACK1\n"`, the header's length, the JSON header, the
  parts) with its own kind, `val-master-abilities-pack`, format 1. The
  header: patch, exported, made, `abilities` (the ids done in 3D in the
  tracker's `status3d.json`, e.g. `raze-q`), `models` (each model.json as the
  exporter wrote it: sections, materials, bones, plus where its `ref`, `uv`,
  `indices` and, when skinned, `bone` arrays lie), `textures` (each PNG's
  game path, size, sRGB and whether it repeats), `roles` and `files`. Model
  arrays are gzipped; the PNGs are stored as they are (lossless, as the page
  uses them). The pack of 2026-12-09: 16.5 MB, 27 models, 60 textures, 33
  roles, 11 abilities.
- **Roles, not hashes.** `roles` is the page's texture table (`bowDF`,
  `trapMRAE`, `cyCircuit`, `cyStar`...): what the effects code uses a texture
  for, the texture it is and whether it repeats there. App code asks for a
  role (`pack.role('cyCircuit')`), never for a file.
- **Format** (`src/lib/stage3d/abilityPackFormat.ts`, pure, tested): every
  model array and texture lies inside the file, each array is the size its
  model says (ref 12 bytes a vertex, uv 8, bone 1, indices 4 an index), a
  model's sections hold no more triangles than its indices, and every role
  names a texture the pack holds. A map pack offered here says "This is a map
  pack (Ascent): add it under Maps"; the abilities pack offered as a map pack
  says to add it under Abilities. `packHeaderLength` names the kind of pack
  in its messages.
- **Kept in the browser** (`src/lib/stage3d/abilityPack.ts`): OPFS
  `abilities3d/abilities.vmpack`, one at a time (a newer one replaces it;
  a file that does not check out never replaces a good one), with the map
  packs' change signal (its own channel, `val-master.abilities3d`).
  `openAbilityPack()` gives `modelPart(model, part)` (gzip opened) and
  `role(name)` (the PNG, whether it repeats, sRGB).
- **Settings → 3D packs** (was "3D maps"; the anchor stays `#maps-3d`): the
  card's description covers both, then **Maps** (`MapPacksManager`, as
  before) and **Abilities** (`AbilityPackManager`): the count and the agents
  ("11 abilities · Clove, Cypher, Raze, Reyna and Sova"), models and textures,
  patch, export date, size, Remove; "Add the abilities pack (.vmpack)", or
  "Replace the abilities pack" when one is kept; a kept file that cannot be
  read says so and offers Remove. The 3D switch's note and the stage's error
  now point to Settings → 3D packs.

**Checked** on 2026-12-09 in the dev server (signed out, the storage module
and the two rows mounted in the page): the real pack imports (16,544,435
bytes), reads back the same, tells listeners once; the Spycam's `ref` opens
to 57,228 bytes with the source file's first vertex, its `bone` to 4,769
bytes, the arrow has none; `cyCircuit` decodes as a 512 x 512 picture that
repeats, `cyStar` does not repeat, an unknown role gives null. The Ascent
map pack is refused with "add it under Maps" (through the row's own file
input too), the abilities pack as a map pack with "add it under Abilities",
a pack cut at 5 MB as cut short, a 5-byte file as too short; the kept pack
stays after each refusal; Remove clears it and the row shows the empty
state. In mapbake, all 145 parts open to their source files byte for byte.
`npm test` 760 pass, `tsc -b` clean, ESLint clean on the changed files
(`Settings.tsx` keeps main's one `set-state-in-effect` error, in code this
branch does not touch).

### 2.39 The ability layer: the game's abilities on the 3D stage, Raze, Sova, Clove, Cypher, Reyna, Chamber, Clove's Meddle, Fade, Omen, Phoenix, KAY/O, Deadlock, Reyna's Devour, Killjoy, Gekko, Hush, Yoru, Sage, Jett, Brimstone, Neon, Tejo, Veto, Skye, Miks, Vyse, Breach, then
Waylay

Step A4 of the vault spec `2026-12-09-Plays-3D-Abilities-in-the-App`. In a
replay seen in 3D, Raze's four abilities are drawn as the 3D test page draws
them: the game's own models out of the abilities pack (§2.38), the effects
round them rebuilt from the game's numbers, at the heights the replay file
gives (reducer 0.9.0). While the layer draws an ability, its 2D symbol on
the floor is not drawn; the 2D view is unchanged. Sova came second, Clove's
Ruse third, Cypher fourth, Reyna's Leer fifth, Chamber sixth, Clove's
Meddle seventh, Fade eighth, Omen ninth, Phoenix tenth, KAY/O eleventh, Deadlock twelfth, Reyna's Devour thirteenth, Killjoy fourteenth, Gekko fifteenth, Hush sixteenth, Yoru seventeenth, Sage eighteenth, Jett nineteenth, Brimstone twentieth, Neon twenty-first, Tejo twenty-second, Veto twenty-third, Skye twenty-fourth, Miks twenty-fifth, Vyse twenty-sixth, Breach twenty-seventh and Waylay twenty-eighth (at the end of this section); each next agent follows the same way; players at their heights are
step A2.

- **Shapes** (`src/lib/stage3d/abilities/razeShapes.ts`, pure, tested): the
  page exporter's Raze part, made from the bundle's own records, so the app
  and the page draw the same. Paint Shells: the grenade's `flight` filled
  every 10 ms (a cubic between samples, the two arcs to where they meet at a
  bounce) to the spawner's spot, then its own bomblets (same owner, up to
  four, 0 to 600 ms after the burst, within 1 m). Blast Pack: its flight to
  the explode indicator's spot (`pop`), its face out of what it stuck to
  (`stuckRot`, turned round when it faces the way it flew in), its blast (the
  explosion within 30 ms, or its end). Boom Bot: the pawn's samples at their
  heights; ran out (lived 5 s and was not hit as it ended, carried on at its
  last speed to its last instant) or went off. Showstopper: its samples, then
  on from the last one to the hit. Each shape lists every effect it draws.
  A bundle from before 0.9.0 gives no shapes.
- **The stage's layers** (`mapStage.js`): `stage.addLayer(make)` hands
  `make` the stage's kit (scene, the depth pre-pass, camera, renderer, sun,
  `untone`, `grown`, floor height) and calls its `update()` each frame after
  the frame listeners; the returned function removes it, and the stage
  disposes its layers with itself.
- **The effects kit** (`fx.js`): the page's pools (taken, placed and put
  away each frame), materials and eye-facing helpers. A game model has a
  black twin in the pre-pass, so the AO and the depth of field see it;
  overlays are transparent and write no depth.
- **Raze** (`raze.js`): the page's Paint Shells, Blast Pack, Boom Bot and
  Showstopper with their numbers, unchanged; the sparks and puffs are seeded
  by the effect's index (the page seeds by its own ability ids, so they fall
  differently there).
- **Assets** (`assets.js`): the models from the pack's parts, the textures
  from its PNGs, as the page loads them; `abilityLayer.js` loads them once per
  opened pack and draws the shapes `source()` gives at its time, each on its
  own: one that throws is left out from then on (said once in the console)
  and the replay goes on, where an error out of `update()` would stop the
  stage's loop.
- **In the Strategizer**: `PlayDesigner` makes the shapes from the replay's
  bundle and hands `MapStage3D` the ones whose layer is on (Boom Bots with
  the pawns' toggle, the rest with the utility toggle) and the replay's
  clock. `MapStage3D` opens the pack once the stage is up and adds the
  layer; once it draws, those shapes' effects (`replay.ids.forEffect`) are
  hidden from the flat layer. No pack, a pack that cannot be read or a
  bundle before 0.9.0: the 2D symbols stay, and a failure only warns in the
  console.

**Checked** on 2026-12-09. The shapes against the page's files for the
Ascent 13–5 match (2de69be2): all 71 match (29 Paint Shells, 19 Blast
Packs, 19 Boom Bots, 4 Showstoppers), the worst 0.21 m off for a grenade,
0.16 m for a satchel with the same faces, 0.35 m along a Boom Bot's drive
and 0.27 m at its end, 0.13 m for a rocket. In the dev server, the replay
in 3D beside the page at the same camera and moments: the grenade in flight
with its blink and trail, its burst and bomblets, the Blast Pack stuck on
the box and its blast, a Boom Bot with its scan and a Showstopper in flight
show the same models in the same places and colours (puffs placed by their
seeds). Raze's ability badges are off the floor in 3D at six moments of four
rounds and back in 2D. The first Paint Shell adds no stall to the frame
time (measured with the browser pane hidden). `npm test` 769 pass,
`tsc -b` clean, ESLint clean on the changed files.

**Sova, the second agent** (2026-12-09, branch `feature/sova-3d`). His
four abilities come the same way: the page's draw code, its numbers
unchanged, over shapes made from the bundle.

- **Shapes** (`sovaShapes.ts`, pure, 5 tests). Shock Bolt (`bolt`): its
  flight filled every 10 ms with its bounces (where the two arcs meet,
  `fillFlight` now hands them out), to its blast's spot. Recon Bolt
  (`recon`): its flight with its bounces, where it stuck and which way out
  of the surface (the SonarBolt's turn, its +X), each ping from the
  SonarPing objects. Owl Drone (`drone`): the pawn's samples for its path
  and where Sova looks through it (yaw, signed pitch), how it ended
  (destroyed or ran out), and its dart: matched by time while the drone
  flies, left out on the drone's own side, riding the enemy's track when it
  stuck within 1.5 m of it, with its two pings. Hunter's Fury (`fury`): the
  cast's `shots` (reducer 0.9.1, §2.37), with Sova's eyes 0.69 m above his
  track's middle and his aim within 200 ms; it has no effect of its own, so
  its `effect` is minus one minus its cast's index, a key only. Each shape
  has a `side`, the owner's team in the bundle.
- **Sova** (`sova.js`): the page's Shock Bolt, Recon Bolt, Owl Drone with
  its dart, and Hunter's Fury with its charge, telegraph and beam; the
  enemy's in the game's FOE colours.
- **The Recon wave on the map** (`mapStage.js`, `kit.sonar(wave)`): the map's
  own shader draws each wave where it cuts walls and floors, with the grid
  scrolling over the surfaces it passed, up to three at once. It is
  brighter where the bolt sees: a distance cube (768 a side, half float)
  rendered from the bolt with the map's geometry, kept per bolt. The layer
  hands the waves each frame; the stage applies them after the layers.
- **The effects kit** gains a cylinder and a sphere, a glowing ball, the
  Shock Bolt's lightning arms, and ribbons (a trail, a beam) that each own
  their geometry.
- **A pack from before Sova**: `loadLayerAssets` loads Raze's parts (needed)
  and Sova's (optional) on their own and says which kinds it can draw
  (`kinds`). Without Sova's, his abilities keep their 2D symbols and the
  console says so once; Raze draws as before. `MapStage3D` hands the kinds
  up (`onAbilities`), and `PlayDesigner` takes off the floor only the
  symbols of kinds the layer draws.

**Checked** on 2026-12-09, the same match. The shapes against the page's
files: all 68 (19 Shock Bolts, 39 Recon Bolts, 7 Owl Drones, 3 Hunter's
Fury), the worst 0.007 m off for a Recon Bolt where it stuck and 0.25 m
along its flight, 0.22 m along a Shock Bolt's flight, 0.08 m along a
drone's path with its look within 6.7° (yaw) and 1.1° (pitch), 0.004 m for
a dart, a Fury's shots to the millisecond, its eyes within 0.14 m and its
aim within 0.9°. In the dev server with the 0.9.1 file (given to the tab
only, nothing stored), the replay in 3D beside the page at the same camera
and moments (12 shots): the Recon Bolt in flight, stuck, its enemy red wave
over the roofs and walls and an ally's blue one; the drone flying, close
and its dart; the Fury's charge, an enemy beam and an ally's; the Shock
Bolt in flight and its blast: the same models, places and colours. Every
Sova shape drawn every 40 ms over its life, and the whole match every
100 ms with every Raze and Sova shape up: no warnings. With the pack from
before Sova, the console says Sova is not in it and Raze still draws.
`npm test` 774 pass, `tsc -b` clean, ESLint clean on the changed files.

**Clove's Ruse, the third** (2026-12-09, branch `feature/clove-3d`). The
page's Ruse (passed 2026-12-08): the game's sphere (SMO_E_Smoke-Outer-100_SM
from the pack, roles `stripes`, `pack` and `lut`, already in it since A3) with
the Ruse prototype's shader, unchanged.

- **Shapes** (`cloveShapes.ts`, pure, 5 tests). One `ruse` per smoke actor
  (`GameObject_Smonk_NewSmoke_C`, or its `_PDS_C` child for one cast after
  Clove's death): its centre at the actor's height, its `open` (the smoke's
  clock starts there) and `close`, and `cast` (`alive` or `dead`). Its life
  is the game's: 1.0 s coming in, 13.5 s up (5.5 s after death), 0.5 s
  going. A Ruse cast after death has no owner in the replay: its Clove (a
  player who owns a Ruse cast alive) is the one dead when it appears (died
  this round, before it); when both are, the one whose E cast is nearest,
  within 1.5 s. Over Bastien's 44 matches 226 of 253 such smokes have one
  Clove dead then and 27 both; the nearest cast alone gets one wrong (in
  2de69be2 round 1 the living Clove cast 0.15 s from the dead one's Ruse).
  The page gives these no team and draws them in the ally's colours; here
  they take their Clove's side.
- **Clove** (`clove.js`): the page's `ruseState` (coming in as a small
  growing ball, forming in from the top a little too big, up, going out in
  wisps) and `ruseMaterial` (the cover from SMO_SmokeBombPack01 and the
  pack's LUT, the scrolling stripes, the dark cover after death, the enemy's
  red), drawn solid and cut where it is not yet there, with a twin in the
  depth pre-pass cut the same way. Tilted, the ball is where the replay puts
  it, 4.10 m across; straight down it lies flat on the map where the walls
  are cut, as the 2D look, as on the page.
- **The stage's kit** gains `tilt()` (0 straight down, 1 from 25° off),
  `cutAt(x, y)` (the cut map's height under a point, from the pack's cut
  grid, as the page's) and the slicer (`slice.raise()`, `whole()`, `all()`).
- **A pack without Clove's** parts: her Ruse keeps its 2D symbol and the
  console says so once, as for Sova.

**Checked** on 2026-12-09, the same match. The shapes against the page's
files: all 80 Ruses of the 18 rounds pair up, the worst 0.007 m off, each
round's time offset the page's own (round 2 143 274 ms, round 4 340 484,
round 6 552 761). In the dev server, the replay in 3D beside the page at the
same camera, moments and settings (walls cut at 2.5 m, the town off): a Ruse
coming in, forming, up and going out, the two up at once in round 1 at 74 s,
and both straight down: the same sphere, stripes, colours, size and place.
The one difference is meant: the after-death Ruse there is the enemy Clove's
in the app and in ally colours on the page. No 2D Ruse symbol under the 3D
one; Reyna's Leer keeps its 2D symbol until she comes. `npm test` 779 pass,
`tsc -b` clean, ESLint clean on the changed files.

**Cypher, the fourth** (2026-12-09, branch `feature/cypher-3d`). The page's
Trapwire, Cyber Cage, Spycam and Neural Theft (passed 2026-12-08): the game's
models from the pack (`trap`, `cypher-cage`, `cypher-camera` with its bones,
`cypher-dart`, `cypher-hat`, `cypher-vfx-Cylinder`) and their textures (roles
`trapDF`, `trapMRAE`, `cyTpDF`, `cyTpMRAE`, `cyScan`, `cyNoise`, `cyCircuit`,
`cyIcon`, `cyShaft`, `cyStar`, `branch`), all in the pack since A3.

- **Shapes** (`cypherShapes.ts`, pure, 5 tests), the page exporter's Cypher
  part from the bundle's own records:
  - `tripwire`: both anchors (the wire and its `_SecondWire_C`, within
    50 ms) with their turns, standing to the round's end when the replay
    never closes it;
  - `cagetrap`: the thrown device's flight (the first leg from its spawn,
    filled as Raze's), where it lies, when a cage within 0.3 m sets it off;
  - `cage`: the zone with its radius (`RuntimeRadius`, 3.45 m when the
    replay has none), 7.25 s unless it ends sooner;
  - `camera`: the Spycam, where its pawn looks (a row when it turns by more
    than 0.2° or after a second), when Cypher watches through it, and its
    darts (each shot within 2.5 m of it, its tag 0 to 0.4 s after; on an
    enemy when their path is within 1.5 m, then it rides them at the offset
    it stuck);
  - `hat`: thrown from Cypher's middle at 15 m/s, its pings at 3 s and
    5 s, and at each ping every living enemy of Cypher's team where their
    feet were.
- **Cypher** (`cypher.js`): the page's draw and materials, unchanged: the
  devices with their cyan lights, the beam (deep blue, the enemy's red), the
  cage's walls (the static shell round the grey core, the circuit on the
  floor, the glow, the sparks, the glitch before it folds; straight down a
  ring at the cut), the device solid for 0.7 s and then in its stealth look,
  the Spycam on the wall nearest it with its head turned to the look, its red
  light and view cone while watched, the darts' beam and pings, the hat's
  flight, light and sparks, and the enemy icons.
- **The stage's kit** gains `nearestFace(p, reach, towards)` (the map's face
  nearest a point, for the Spycam's wall) and `floorUnder(x, y, z)` (the
  floor under a point, for the cage and the hat); the effects kit gains
  `hasPool`, so Cypher adds the sparks' sheet only when Sova did not; Raze's
  trail (`streamerBehind`) is passed to Cypher for the thrown cage.
- **A pack without Cypher's** parts: his abilities keep their 2D symbols and
  the console says so once.

**Checked** on 2026-12-09, the same match. The shapes against the page's
files: all 75 pair up (30 Trapwires, 14 cage throws, 7 cages, 21 Spycams,
3 Neural Thefts), places within 0.008 m and turns within 0.05°, times equal
(the hat's flight within 7 ms, the thrower within 0.10 m, the thrown cage
within 0.15 m). Three differences come from the sampling, not the code: a
Spycam's look can be up to 27° off in the middle of a fast turn (the
bundle's pawn rows are 0.1 s apart, the page's finer), a dart's place on its
enemy up to 0.34 m, the icons up to 0.49 m (the clocks 56 ms apart). One is
meant: a Spycam the replay never closes stands to the round's end, as its 2D
symbol does. In the dev server, the replay in 3D beside the page at the same
camera, moments and settings (walls cut at 2.2 m): the Trapwire, the cage
thrown, rising, up, from above, straight down and glitching, the Spycam
watched, a dart's beam and ping, the hat flying and on the body, and the
enemies at the ping: the same models, colours, sizes and places
(`VAL-Master-Plays/screenshots/2026-12-09-cypher-app-vs-page.jpg`). Every
Cypher shape of the saved matches (3,344 in 50 files) drawn every 40 ms
over its life with a stand-in for the stage and the effects kit, tilted and
straight down, with and without a wall or floor found: no throw, no
position, size or colour that is not a number; no console errors in the dev
server. `npm test` 784 pass, `tsc -b` clean, ESLint clean on the changed files.

**Reyna's Leer, the fifth** (2026-12-09, branch `feature/reyna-3d`). The
page's Leer (passed 2026-12-08): the game's eye (`leer-eyeglobe`) and its
textures (roles `tear`, `tar90`), all in the pack since A3.

- **Shapes** (`reynaShapes.ts`, pure, 5 tests), the page exporter's `leer`
  from the bundle's own records: the eye's flight
  (`Projectile_Vampire_4_NearsightAoE_C`: a cubic through its spawn and each
  sample with their velocities, every 10 ms, no gravity, ending still where it
  hangs), then where it hangs and from when to when (its
  `GameObject_Vampire_4_NearsightAOE_Source_C`, the same Reyna's, born within
  30 ms of the eye's end). Without a source it hangs where the flight ended for
  the game's 2 s. The eye looks the same to both teams, so a Leer has no side.
- **Reyna** (`reyna.js`): the page's draw and eye material, unchanged: thrown,
  the small eye with its glow and the tar behind it; born, the two swirls
  closing in, the flashes and the shockwave, the eye swelling in and staring
  at the camera, pulsing; gone, two dark poofs and a pink flash. The effect
  runs at 1.75 times the game's clock, as on the page. The tar and swirls are
  Raze's streamer (`streamerBehind` and the `streamer` pool), the poofs her
  `puff` pool: Raze is always there when the pack is used.
- **A pack without Reyna's** parts: Leer keeps its 2D symbol and the console
  says so once.

**Checked** on 2026-12-09, the same match. The shapes against the page's
files: all 25 Leers pair up, hanging within 0.008 m of the page with the same
open and close times; the flights within 0.016 m wherever both have a point
(each file starts its 10 ms grid on its own clock, so the first point can be
up to 9 ms apart). In the dev server, the replay in 3D beside the page at the
same camera, moments and settings (walls cut at 2.2 m, round 1): the throw,
the swirls, the second flash and shockwave, the eye from the side and from
above, and its death: the same eye, colours, sizes and places; the swirls'
starting angle and the poofs' turn are random on each side
(`VAL-Master-Plays/screenshots/2026-12-09-reyna-app-vs-page.jpg`). Every Leer
of the saved matches (1,035 in 61 files) drawn every 40 ms over its life
with a stand-in for the effects kit: no throw, no position, size or colour
that is not a number; no console errors in the dev server. `npm test` 789
pass, `tsc -b` clean, ESLint clean on the changed files.

**Chamber, the sixth** (2026-12-10, branch `feature/chamber-3d`). The
page's Trademark, Rendezvous and slow zone (his look passed 2026-12-10):
the game's Trademark with its Rotator and Eye, the anchor and its sleeve
(`chamber-trap`, `chamber-trap-rotator`, `chamber-trap-eye`,
`chamber-anchor`, `chamber-sleeve`, all in the pack since A3) and seven new
roles in the pack: `chTrapDF`, `chTrapMRAE`, `chAnchorDF`, `chAnchorMRAE`,
`chMark` (DE_TP_MarkerGround), `chOrganic` and `chCircuit`
(Deadeye_SlowPatch). The pack is now 19.0 MB, 50 models, 75 textures, 44
roles, 17 abilities; it has to be added again under Settings → 3D packs.
No reducer change: reducer 0.9.1 already keeps all Chamber needs.

- **Shapes** (`chamberShapes.ts`, pure, 6 tests), the page exporter's
  Chamber part from the bundle's own records. `trademark`
  (`GameObject_Deadeye_E_Trap_C`): where it stands, its turn, armed 2.0 s
  after it is put down, and `gone` when it went before its round ended.
  `slowzone` (`Patch_Deadeye_E_Slow_Large_C`): 6 m, spreading at 24 m/s,
  6.0 s on, 1.0 s fading. `anchor`
  (`GameObject_Deadeye_E_Teleporter_Tether_C`): its foot (1.1 m under the
  actor), its turn, its range (the replay's radius, 18 m), how it went, and
  each teleport onto it (a jump of more than 3 m within 400 ms in Chamber's
  track, landing within 2 m of it). How an anchor went: `broken` when it
  took a hit as it ended (`lastHit`), `recalled` when it went before its
  round ended, `round` otherwise. The page reads this from two multicast
  events the bundle does not keep, so in the Ascent match one broken anchor
  of four (round 10, no hit kept) shows as picked up. An effect with no end
  in the file stands to the next round's start, or after the last round to
  the replay's end (`match.durationMs`).
- **Chamber** (`chamber.js`): the page's draws and its three materials
  (the slow zone, the floor rings, the sleeve's shell), unchanged.
  Trademark: forming, armed with a flash, its head turning to and fro, its
  lights in the team colour and a faint 10 m ring for what it sees; gone in
  a flash. The slow zone: the organic cloud and circuit spreading from the
  centre, the decal's ring and the perimeter, then fading. Rendezvous:
  rising on its emblem, its 18 m range ring, each teleport's departure
  flash, an arc to the anchor and the arrival rings and glow; picked up it
  sinks, broken it bursts. The arc uses the kit's `beam` ribbon (24 steps;
  the page used 32). The sparks are Sova's `spark` sheet; Chamber makes the
  pool himself when Sova's parts are missing.
- **A pack without Chamber's** parts: his abilities keep their 2D symbols
  and the console says so once.

**Checked** on 2026-12-10, the same match. The shapes against the page's
files: all 37 pair up (15 Trademarks, 5 slow zones, 17 anchors), within
0.007 m, with the same open times; the ends are equal except the last
round's Trademark, which stood to the end: it goes at the replay's end here
(73.5 s into round 18), 2.5 s before the page's (its raw replay runs a
little longer). The 6 teleports pair up within 93 ms (the track's 10 Hz),
and 16 of 17 anchors go the same way (round 10's, above). In the dev
server, the app's own stage, ability layer and packs (imported by the app's
own code into a throwaway browser profile, signed out) beside the page at
the same match time, eye and direction (walls cut at 2.2 m), 21 moments of
rounds 5, 8, 9, 11 and 12: the Trademark armed, turned, gone and its sight
ring, the slow zone spreading, on, up close and fading, the anchor rising,
standing, its range, a teleport leaving, the arc, arriving and after, the
anchor picked up and broken: the same models, colours, sizes and places
(`VAL-Master-Plays/screenshots/2026-12-10-chamber-app-vs-page.jpg`). The
page also draws players (Chamber's figure over the anchor as he arrives);
the app has none yet (step A2). The stage's camera aims and focuses at one
height for the whole map (§2.36), so lower ground is out of focus up close:
Ascent's B site lies 1.9 m under it, and its Trademark close-ups were
compared with the blur off on both sides (they match); the page's low side
shot over B site cannot be framed in the app at all. Every Chamber shape of
the saved matches (1,382 in 32 files) drawn every 40 ms over its life with
a stand-in for the stage and the effects kit: no throw, no position, size or
colour that is not a number; no errors in the dev server. `npm test` 795
pass, `tsc -b` clean, ESLint clean on the changed files.

**Clove's Meddle, the seventh** (2026-12-10, branch `feature/meddle-3d`). The
page's Meddle (his look passed 2026-12-10), the first ability on Corrode
(match 2c2bf382). Six new models in the pack (`meddle-orb`, `meddle-half`,
`meddle-dome-inner`, `meddle-spike`, `meddle-butterfly`, drawn, and
`meddle-orb-inner`, exported but drawn by neither side) and 14 new roles: the
colour rows `mdBubbleLut`, `mdLut`, `mdBeltLut` and `mdSmokeLut` (read without
mipmaps, as the page does), the belt's layers `mdTop` and `mdSwirl`, the waves
`mdWaves` and `mdHud`, the ground ring `mdDecal`, the smoke and flash sheets
`mdSmoke` and `mdImpact`, the sparkles `mdSparkle`, and the noises `mdNoise`
and `mdDissolve`. The pack is now 20.9 MB, 56 models, 92 textures, 58 roles;
it has to be added again under Settings → 3D packs. No reducer change:
reducer 0.9.1 already keeps the projectile's height, `flight` and `pop`.

- **Shapes** (`meddleShapes.ts`, pure, 4 tests), the page exporter's Meddle
  part from the bundle's own records. `meddle`
  (`Projectile_Smonk_DecayNade_C`): its flight, bounces included, filled every
  10 ms by Raze's `fillFlight` to where it lies (the explode indicator's spot
  and time, `pop`); it lies there 0.5 s (FuseTimer) and bursts as the
  projectile closes; `gone` when its burst's actor
  (`GameObject_Smonk_Q_DecayExplosion_C`, the same owner, starting within
  30 ms of the burst) closes, 10 s on. Without `pop` it lies at the burst's
  spot (or its last sample) from 0.5 s before the burst. Its side is the
  thrower's team. Both records belong to the shape, so neither 2D symbol is
  drawn while the layer draws it, as on the page: the burst's look lasts
  2.6 s, and the game draws nothing there after it (the decay is on the
  players).
- **Meddle** (`meddle.js`): the page's draws, its ten materials (the orb, the
  belt, the ribbon, the dome, its inside, the ground ring, the smoke, the
  butterflies, the sparkles, the spikes) and its floor ring, unchanged. In
  flight: the orb and its belt, the 0.45 s ribbon (the enemy's half-way to
  red) and the bloom in its first second. On the floor: the orb and belt
  swelling, five spikes, the bloom and the violet disc. The burst: the flash,
  the blue bloom, the dark disc, the dome dissolving with its inside tinted,
  the spiky ring, the smoke, ten sparkles and 26 butterflies. The flash is a
  new sheet in the kit (`SHEETS.mdImpact`, 3 × 2, its shape in alpha). The
  ribbon starts at the track's first row, on the 10 ms grid (up to 9 ms after
  the throw).
- **A pack without Meddle's** parts: Meddle keeps its 2D symbols, the
  console says so once, and Clove's Ruse still draws (each set of parts is
  loaded on its own).

**Checked** on 2026-12-10, Corrode 2c2bf382. The shapes against the page's
files: all 6 pair up (rounds 5, 6, 7, 9, 14 and 19, all the enemy's), lying
within 0.007 m of the page's spot, with the landing, burst and end times equal
and the same samples. In the dev server, the app's own stage, ability layer
and packs (imported by the app's own code into a throwaway browser profile,
signed out) beside the page at the same match time, eye and direction, 16
moments of rounds 5, 7, 14 and 19: in flight and its whole arc, lying, the
disc spreading, the flash, the dome, the dome from above, the smoke, the
butterflies and the last of them, at the board's distance, round 19's burst,
round 14 lying and bursting, and round 5's inside Clove's own Ruse: the same
models, colours, sizes and places
(`VAL-Master-Plays/screenshots/2026-12-10-meddle-app-vs-page.jpg`). Sparkles
and butterflies fall in other places, as each side seeds them its own way.
The page's flight close-up has the orb out of focus; with the blur off on
both sides the two are the same. Its close-up of the orb lying (1.1 m under
the stage's aim height, 6.1 m on Corrode) cannot be framed in the app, so
that moment was taken from 60° above on both. Every Meddle of the saved
matches (350 in 50 files) drawn every 40 ms over its life with a stand-in for
the effects kit: no throw, no position, size or colour that is not a number;
no errors in the dev server. `npm test` 800 pass, `tsc -b` clean, ESLint
clean on the changed files.

**Fade, the eighth** (2026-12-11, branch `feature/meddle-3d`, beside
Meddle). The page's Haunt, Seize, Prowler and Nightfall (his look passed at
the second take, 2026-12-11), on Corrode (match 2c2bf382) like Meddle. 39
new models in the pack (37 drawn; `fade-seize-ink-attach` and
`fade-seize-radial-cylinder` exported but drawn by neither side) and 36 new
roles (`fd*`: the colour rows `fdLut` and `fdFoeLut`, read without mipmaps,
the noises, masks and sheets, the stain's six textures, the Prowler's
textures). A model part is new: `pose.<name>`, a baked animation (float32,
frames × vertices × 3), the Prowler's run (57 frames), leap (11) and bite
(15); the pack's reader takes one only when it holds whole frames of the
model, and `loadAbilityAssets` hands them over as `models[name].poses`. The
pack is now 43.5 MB, 95 models, 198 textures, 94 roles, 22 abilities; it has
to be added again under Settings → 3D packs. No reducer change: everything
is worked out from a 0.9.1 file.

- **Shapes** (`fadeShapes.ts`, pure, 8 tests), from the bundle's own records.
  `haunt` (`…_Divebomb_C`): the flight filled every 10 ms to where it
  landed, 492 ms before its eye actor (`…_LoSReveal_Source_Reactivate_C`, the
  same owner, the one starting nearest the orb's end) comes up; the floor
  3.32 m under the eye; `shot` when the eye closes before 1.49 s, else
  `timeout` (or `round` when it never closes); dropped in flight when its
  sideways speed falls away (the drop from its fall, or 10 ms on when it
  bounced); who it saw from `allReveals` (`haunt`, starting 250 ms after the
  eye at the earliest, without the game's 0.7 s hold), each with a 12 s
  Terror Trail. `seize` (`…_TetherGrenade_SphereExpansion_C`): its zone
  (`Tether_SphereExpansion`) opens within 60 ms of the orb's end; held when
  the zone outlives the 891 ms fizzle by 300 ms; caught: the other team alive
  within 6.58 m of it 0.7 s after it lands (else the nearest within 12 m),
  from the fizzle time to the zone's end; a dropped Seize lands at the height
  its flight ended (the zone actor sits under the floor). `prowler`
  (`…_WolfHound_C` pawn): its path from the pawn's samples, a centripetal
  Catmull-Rom every 10 ms facing its own yaw; `shot` when its last hit is
  within 30 ms of its end, else `bite` when someone of the other team stands
  within 2.5 m (and 2 m of height) 148 ms before the end (the leap 750 ms
  before), else `gone`; the bitten enemy's Nearsight 2.75 s. `nightfall`
  (`X_WaveForm`): where Fade cast it and her aim; each enemy alive in one of
  its ten 4 m zones (±10 m across, ±9 m of height) as that zone goes off,
  425 ms after the cast and 325 ms apart, with an 8 s Terror Trail.
- **Fade** (`fade.js`): the page's draws, its 17 materials and the
  reveal's, and its pools, unchanged, the page's globals swapped for the
  effects kit's by a script
  (`C:\Claude-tools\map-3d\checks\gen_fade_app.py`), then the app's glue.
  The Prowler is its own copy of the creature per mesh, its positions and
  normals posed each frame from the baked run, leap and bite; its tail a tube
  of its own with a twin in the pre-pass. The Haunt's mark is the page's
  reveal shell (as Recon's), drawn by Fade's layer; the app's tokens only
  show Recon's reveals. The kit gains `preBlack` (the solid pieces' twins)
  and nine sheets (`SHEETS.fd*`).
- **Nightfall's stain** is a pass of the stage's own (`mapStage.js`): the
  map's mesh again, and a sheet over each cap following it, each with a twin
  in the pre-pass, made once when Fade's layer asks (`layerKit.stainPass`)
  and drawn only while a stain is on (`layerKit.stain`, two at once). In its
  48 × 20 m box: the zone mask as far as the zones have burst, the henna laid
  on each surface from the side it faces and flowing along the lane, the
  glowing front, the rim, and the cells it dissolves by; what the map's pass
  cuts away (above the cut, the cut-out leaves) it leaves too. The kit also
  gains `ground` (the walked floor, for the Prowler's shadow and the geysers).
- **A pack without Fade's** parts: Fade keeps her 2D symbols, the console
  says so once, and the other agents still draw.

**Checked** on 2026-12-11, Corrode 2c2bf382. The shapes against the page's
files: all 69 pair up (24 Haunts, 14 Seizes, 29 Prowlers, 2 Nightfalls).
Haunts land within 11 ms, their eyes and floors within 0.007 m, flights
within 0.16 m, reveals within 5 ms; Seizes land and end on the page's times,
within 0.007 m, the caught enemy within 0.03 m (four flights end up to 1 m
off in their last 50 ms, a bounce off a wall after the last sample, and one
drop 32 ms before landing is missed); Prowlers end, bite and blind within
1 ms and leap within 5 ms, their run within 0.10 m and 2.9° for 95 % of it;
Nightfall's spot within 0.005 m, its aim within 0.04°, its hits within 1 ms.
In the dev server, the app's own stage, ability layer and packs (imported by
the app's own code into a throwaway browser profile, signed out) beside the
page at the same match time, eye and direction, blur off on both, 24 moments
of rounds 1, 3, 5, 6, 8, 14 and 20: the Haunt in flight, landed, its root,
the head, shot, the marks and a time-out; the Seize in flight, its burst, the
zone, held, the tether and a fizzle; the Prowler's spawn, run, tail, bite,
end and Nearsight; Nightfall's start, zones, geysers, walls and round 20's:
the same models, colours, sizes and places
(`VAL-Master-Plays/screenshots/2026-12-11-fade-*-app-vs-page.jpg`, one sheet
per ability). The page also draws players and the other agents' abilities;
this check drew Fade's alone. Every Fade cast of the saved matches (2,687 in
52 of 85 files) drawn every 40 ms over its life with a stand-in for the stage
and the effects kit: no throw, no position, size or colour that is not a
number, every pool used but the beam's (the page's too). `npm test` 809
pass, `tsc -b` clean, ESLint clean, the production build clean.

**Omen, the ninth** (2026-12-11, branch `feature/omen-3d`, on top of
`feature/meddle-3d`). The page's Dark Cover, Paranoia, Shrouded Step and From
the Shadows (his look passed at the first take, 2026-12-11), on Corrode: match
2c2bf382 (Omen on his team) and 1ff100de (Omen against him, with both of his
ultimates). 33 new models in the pack (22 drawn; the other 11 exported but
drawn by neither side: the Dark Cover's and the Step's ash, Paranoia's cast
orb and reversed tendril, the Step's and the ultimate's air splits, the
ultimate's orb overlays and arm casts) and 30 new roles (`om*`: the cells,
the twist, the scroll and ball masks, the tail masks, the strip, the warning
triangles, the tendril and its mask, the power and eye masks, and twelve
sheets). The pack is now 49.6 MB, 128 models, 288 textures, 124 roles, 26
abilities; it has to be added again under Settings → 3D packs. No reducer
change: everything is worked out from a 0.9.1 file.

- **Shapes** (`omenShapes.ts`, pure, 8 tests), from the bundle's own records.
  The page reads most of Omen from the replay's effects and movement table,
  which the bundle does not keep, so their moments are found from the actors,
  the casts, his track and the game's own timings. `darkcover`
  (`Projectile_Wraith_4_Smoke`, then `Zone_Wraith_4_Smoke`): the orb's flight
  to where it stops, 993 ms before the zone opens; the orb gone 500 ms after
  the open; the smoke's 16 s; its sink (`fall`, made by `sinkOf`): still for
  440 ms, then 2.45 m/s² up to 2.49 m/s (the page's own curve, within 2.4 cm
  of its 6,699 rows), to 0.65 m over the players' feet under the spot.
  `paranoia` (`…_NearsightMissile`): its straight 1.5 s flight; who it
  Nearsighted is found by geometry (the bundle's `blinds` keep flashes only):
  each player but Omen whose middle comes within 4.25 m of the missile's,
  ahead of it, until 2 s after. `step` (no actor): the C cast 8 ms before the
  depart, the arrival 711 ms later as the jump in his track, the destination
  turned to face him, its mark for 1.5 s, the equip from his weapon turning to
  the Step; with no jump the Step was cut (killed or suppressed) and its
  destination is guessed at its 14.95 m reach the way he looked (`guessed`).
  `shadows` (no actor): his ultimate points dropping to nothing at the depart,
  the swap for the shade 1,513 ms later (the jump to where he arrives), back
  2.5 s after; the map's mark at the arrival for 3.5 s. A Step's or ultimate's
  shape hides no 2D symbol (no actor stands for it); the cast's own symbol on
  Omen stays, as Hunter's Fury's does.
- **Omen** (`omen.js`): the page's draws, materials and pools, unchanged, the
  page's globals swapped for the effects kit's by a script
  (`C:\Claude-tools\map-3d\checks\gen_omen_app.py`), then the app's glue. The
  shade, which the page draws in his pawn's place, is the page's own code,
  drawn from the shape (his path and facing) from the swap to its end, not
  once he is dead. The page's tint of his pawn (hidden through the Step,
  darkened before the ultimate's swap) is left out: the app's player figures
  are the stage's and stay as they are. A cut Step's puff at the depart draws
  only while he is alive. The kit gains twelve sheets (`SHEETS.om*`); the
  layer hands the stage to Omen.
- **Dark Cover's rest from the map.** On stairs and slopes the game's trace
  finds a floor under the players' feet, up to 0.46 m lower, so the shape's
  own rest stands high there. Omen's layer sets it again from the stage's
  walked floor under the spot (`stage.ground`, plus `OMEN_TIMES.groundRest`,
  0.54 m, with the same sink), worked out once per shape without writing into
  it: the page's 57 smokes within 0.9 cm (median), 7 cm for 90 % and 0.12 m at
  most (from the players' feet: 3 cm, 35 cm, 0.46 m; from the floor traced
  down under the spot: four smokes 3.5 to 5.2 m off, on roofs).
- **A pack without Omen's** parts: Omen keeps his 2D symbols, the console says
  so once, and the other agents still draw.

**Checked** on 2026-12-11, Corrode 2c2bf382 and 1ff100de. The shapes against
the page's files (`C:\Claude-tools\map-3d\checks\omen_shapes_vs_page.ts`): all
97 pair up (57 Dark Covers, 13 Paranoias, 25 Steps, 2 ultimates). Dark Covers
on the page's times (the stop within 5 ms), their spot within 0.008 m, flights
within 0.24 m; Paranoia's flights within 0.005 m, its hits the page's 11, the
same players, starting within 29 ms and ending within 76 ms; Steps depart
within 1 ms, arrive within 4 ms and end their depart within 13 ms, their feet
within 0.06 m, destinations within 0.12 m and turned within 2.04°, paths within
0.26 m (one equip 2.27 s off, the page's own error: round 18 of 2c2bf382); the
ultimates within 5 ms, the feet within 0.006 m, the arrival within 0.07 m, the
mark 0.75 m off (the arrival is used). In the dev server, the app's own stage,
ability layer and packs (imported by the app's own code into a throwaway
browser profile, signed out) beside the page at the same match time, eye and
direction, blur off on both, 35 moments of rounds 1, 2, 3, 5, 7, 8, 11, 13, 15
and 19: Dark Cover in flight, hovering, forming, open, sinking, landed, its end
warning, its outro, from above and the other team's; Paranoia's cast, flight,
hit, Nearsight, end, from above and the other team's; the Step's aim, sink,
mark, rise, after, a short one, a cut one and the other team's; the ultimate's
orb in hand, the darkening, the vanish, the shade, the swap, the arrival, from
above and round 7's: the same models, colours, sizes and places, the shade
included (`VAL-Master-Plays/screenshots/2026-12-11-omen-*-app-vs-page.jpg`, one
sheet per ability); no error, 117 to 136 frames a second. The page also draws
players and the other agents' abilities; this check drew Omen's alone. Every
Omen cast of the saved matches (1,097 in 25 of 85 files: 738 Dark Covers, 172
Paranoias, 153 Steps, 34 ultimates) drawn every 40 ms over its life with a
stand-in for the stage and the effects kit: no throw, no position, size or
colour that is not a number, every pool used but `omGlowTex` (the page's too).
`npm test` 817 pass, `tsc -b` clean, ESLint clean, the production build clean.

**Phoenix, the tenth** (2026-12-12, branch `feature/phoenix-3d`, from main
1c5b7d9). The page's Blaze, Hot Hands, Curveball and Run it Back (his look
passed at the first take, 2026-12-12), on Corrode, match 2c2bf382, Phoenix on
the other team. Seven new models in the pack (four drawn: the Curveball's orb
and shell, the two fire rings of his return) and 35 new roles (`px*`: the
flame sheets, the stars, the curtain's smoke and cracks, the pool's lines,
cells and flames, the comet). The pack is now 59.5 MB, 135 models, 357
textures, 159 roles, 30 abilities; it has to be added again under Settings →
3D packs. No reducer change: everything is worked out from a 0.9.x file.

- **Shapes** (`phoenixShapes.ts`, pure, 12 tests), from the bundle's own
  records. `blaze` (the wall manager and its fireball): the fireball straight,
  the curtain from its end, one point each 1.25 m (the bundle keeps no height
  for them), sinking 2 s before the actor ends. `hothands` (the throw and its
  patch): it stops in the air 1.5 s after the throw or when he presses again,
  falls straight (50 m/s²) and bursts at its `pop`. `curveball`: the bundle
  keeps only the start, the turn and where it flashed, so its path is the one
  curve every throw follows (`CURVE`, the median of the page's 15 that met no
  wall), longer as he runs faster, mirrored for the right, held where a wall
  held it; whom it blinded from `blinds`. `runitback` (the marker): it ran
  out, he was killed (no kill is recorded: his health is full again 1.01 s
  before the marker closes) or the round was over first. `healed`, on Blaze
  and Hot Hands: his own fire on him for 8 s from when he touches it, found
  from his track (within 0.78 m of the curtain's line, or 4.8 m of the pool's
  middle, on that floor); two at once are one, none while Run it Back burns.
- **Phoenix** (`phoenix.js`): the page's draws, materials and pools, the
  page's globals swapped for the effects kit's by a script
  (`C:\Claude-tools\map-3d\checks\gen_phoenix_app.py`: run it again after a
  change to the page's Phoenix). His own sheets are loaded by his file, so the
  kit does not grow. The fire on his body is drawn on the size of the page's
  player cylinder, from the shape's path and facing: the app has no player in
  3D yet (A2), so it burns round an empty place over his symbol.
- **The fire's floor from the map.** The page reads the patch's own cells; the
  bundle does not keep them. The fire runs over the stage's walked floor from
  the burst, 10 cm a step, up to 4.4 m out, half a metre up or down at most,
  not where something stands from 30 cm up (`layerKit.blocked`, new: the
  slicer's solid layers). Against the page's 13 pools it covers the same floor
  to 95 % (91 to 98). The game lays its cells 9.85 cm under that grid (median
  of all of them), so the fire does too, and is raised to the drawn floor where
  that is higher (`layerKit.drawnFloor`, new: up to 30 cm, as the shop floor and
  rug of Ascent's B Market, where a third of a pool was hidden). The stage sorts
  the map's triangles by 8 m squares for it, once while the layer loads, so a
  landing costs no long frame.
- **Blaze's points** sit 10 cm under the walked floor, as the game marks them,
  or at the shape's own height where that floor is over the fireball.
- **A pack without Phoenix's** parts: Phoenix keeps his 2D symbols, the
  console says so once, and the other agents still draw.

**Checked** on 2026-12-12, Corrode 2c2bf382. The shapes against the page's
files (`C:\Claude-tools\map-3d\checks\phoenix_shapes_vs_page.ts`): all 44 pair
up (10 Blazes, 13 Hot Hands, 17 Curveballs, 4 Run it Backs), every time within
1 ms, every place within 0.013 m. The Curveball's path is within 0.04 m
(median), 0.48 m at most at a wall; Run it Back's within 0.09 m; the healing
the page's 9, starting and ending within 78 ms. In a Hot Hands' last 0.1 s the
page holds the ball at its last sample, up to 1.6 m short, where the app flies
it on to the burst. One 39 ms blind of a player who died is not in the bundle.
The app also draws two Curveballs of round 18 thrown after the round was won,
which the page's file leaves out. In the dev server, the app's own stage,
ability layer and packs (imported by the app's own code into a throwaway
browser profile, signed out) beside the page at the same match time, eye and
direction, blur off on both, 40 moments of rounds 1, 4, 6, 8, 12, 14, 18, 20
and 21, five of them in the ally's look: the same models, colours, sizes and
places (`VAL-Master-Plays/screenshots/2026-12-12-phoenix-*-app-vs-page.jpg`,
one sheet per ability); no error. Every Phoenix life of that match and of the
Ascent match 68ef7e49 played through at 8 times the speed: no error, 8 to 9 ms
a frame (median), the first use of an effect up to 0.23 s once. Every Phoenix
cast of the saved matches (1,298 in 33 of 85 files: 285 Blazes, 314 Hot Hands,
595 Curveballs, 104 Run it Backs) drawn every 40 ms over its life with a
stand-in for the stage and the effects kit: no throw, no position, size or
colour that is not a number, every pool used. `npm test` 829 pass, `tsc`
clean, ESLint clean, the production build clean.

**KAY/O, the eleventh** (2026-12-28, branch `feature/kayo-3d`, from main
7ab6be6). The page's FRAG/ment, FLASH/drive, ZERO/point and NULL/cmd, on
Corrode, match 2c2bf382, KAY/O on the other team. His look on the page has not
been reviewed yet (the 3D tracker says "to be reviewed"). His models, textures
and roles (`ky*`) are in the pack: now 66.9 MB, 168 models, 396 textures, 178
roles; it has to be added again under Settings → 3D packs. No reducer change:
everything is worked out from a 0.9.x file.

- **Shapes** (`kayoShapes.ts`, pure, tested), from the bundle's own records.
  `fragment`: it sticks at its `pop`; from there four charges a second apart,
  each going off half-way, at the game's own times, those before it closed.
  `flashdrive`: it goes off at its `pop`, 1.6 s after an overhand throw, 1.0 s
  underhand; sooner means it hit something, and that hit is worked out from the
  flight (0.8 s before the flash; his grenades leave a surface as a mirror
  would, at 0.4 of their speed, so the bounce gives the way out of it).
  `zeropoint`: the pulse 1.0 s after the knife sticks; gone before that, it was
  shot, unless the round was over. `nullcmd`: each pulse from where he stood;
  killed while it runs he goes down, and he was raised when his health is full
  as that ends.
- **Who is suppressed** is not in the bundle. It is every enemy alive that a
  pulse reaches as it passes them: 15 m in 0.36 s from the knife, for 8 s; 42.5
  m across in 0.7 s from the ultimate, for 4 s after each pulse; until they die.
  A player held by both wears one icon, the one that ends last.
- **KAY/O** (`kayo.js`): the page's draws, materials and pools, made by a script
  (`C:\Claude-tools\map-3d\checks\gen_kayo_app.py`: run it again after a
  change to the page's KAY/O). The soft light, ring and blind mark are
  Phoenix's, his own when Phoenix is not in the pack. His body in the ultimate
  is drawn on the size of the page's player cylinder, as Phoenix's fire is.
- **Marks on the map's surfaces** (`layerKit.marksPass` and `layerKit.mark`,
  new in `mapStage.js`): the rings the pulses cut in floors and walls are drawn
  on the map's own surface, in their own pass after the stains. It is made only
  for a layer that asks for it, and its shaders are built as the layer loads:
  the first knife took a 1 s frame before that, 0.14 s since.
- **A pack without KAY/O's** parts: KAY/O keeps his 2D symbols, the console
  says so once, and the other agents still draw.

**Checked** on 2026-12-28, Corrode 2c2bf382. The shapes against the page's
files (`C:\Claude-tools\map-3d\checks\kayo_shapes_vs_page.ts`): all 54 pair up
(10 FRAG/ments, 14 FLASH/drives, 27 ZERO/points, 3 NULL/cmds), launches,
landings and flashes to the millisecond, charges and pulses within 8 ms, places
within 0.015 m, the same players suppressed, starting and ending within 27 ms.
The bundle leaves out ten glancing blinds of 26 to 156 ms. In the dev server,
the app's own stage, ability layer and packs (imported by the app's own code
into a throwaway browser profile, signed out) beside the page at the same match
time, eye and direction, 38 moments: the same models, colours, sizes and places
(`VAL-Master-Plays/screenshots/2026-12-28-kayo-*-app-vs-page.jpg`; other
agents' smokes hide him in some of the page's pictures; the random spreads of
lightning and shards differ); no error. Every life of that match played through
in both teams' looks: no error, 8 to 12 ms a frame (median). The shapes of
every saved match (522 in 15 of 85 files: 80 FRAG/ments, 164 FLASH/drives, 251
ZERO/points, 27 NULL/cmds): no throw, no number missing. `npm test` 852 pass,
`tsc` clean, ESLint clean, the production build clean. Not seen beside the
page: a knife shot before its pulse (the match has none).

**Deadlock, the twelfth** (2026-12-28, branch `feature/deadlock-3d`, on top of
KAY/O's `feature/kayo-3d`: merge that one first). The page's GravNet, Sonic
Sensor, Barrier Mesh and Annihilation, on Corrode, match 2c2bf382, Deadlock on
the other team. Her look on the page has not been reviewed yet (the 3D tracker
says "to be reviewed"). Her models, textures and roles (`dl*`) are in the pack:
66.9 MB, 168 models, 396 textures, 199 roles; it has to be added again under
Settings → 3D packs. No reducer change.

- **Shapes** (`deadlockShapes.ts`, pure, tested), from the bundle's own records.
  `gravnet`: the throw, the patch, and each player netted until they pull it
  off. `sensor`: placed, armed, then how it ends: triggered, shot, switched off
  by her death, picked up, or still there when the round is won. `fissure`: its
  eruption 0.5 s after it hears someone, and the enemies standing in its 9 x 9
  m then, who are concussed (the bundle does not say who). `barriermesh`: the
  throw, the root and its nodes, each with its own end. `annihilation`: the
  shot, missed after 1.5 s, or who it caught (the enemy in the ball), their
  way back, the end.
- **What the map decides** (`deadlockMap.js`, `faceRay.js`, pure, tested): the
  bundle has no place for a barrier's nodes, the ultimate's bounce or the net's
  floor. They are worked out once per ability from the map itself: a node is a
  25 cm ball flying level to a wall, a ramp or 10 m; the shot runs 40 m with one
  bounce; the net covers the floor reached from its middle to 6.1 m.
  `layerKit.ray`, new in `mapStage.js`, is the ray against the map's faces; it
  looks only at the squares it crosses.
- **Deadlock** (`deadlock.js`): the page's draws, materials and pools, made by a
  script (`C:\Claude-tools\map-3d\checks\gen_deadlock_app.py`: run it again
  after a change to the page's Deadlock). The soft lights, ring and ribbon are
  Phoenix's and KAY/O's, her own when they are not in the pack. The net is blue
  for both teams, as in the game; the rest has the team's colour.
- **Not the same as the page**: the caught player's figure still stands inside
  the cocoon, where the page hides it (the figures are the stage's own).
- **A pack without Deadlock's** parts: she keeps her 2D symbols, the console
  says so once, and the other agents still draw.

**Checked** on 2026-12-28, Corrode 2c2bf382. The shapes against the page's
files (`C:\Claude-tools\map-3d\checks\deadlock_shapes_vs_page.ts`): all 73
pair up (26 sensors, 12 eruptions, 17 nets, 16 barriers, 2 ultimates), times
within 2 ms (arming within 58 ms), places within 8 mm, the same 12 players
concussed. Worked out from the map: the 52 nodes stand 5 mm off (median, worst
37 cm); one hangs 1.8 m over the floor in the game, on something the map's model
does not have, and stands on the floor here. The net's floor differs by 4 % of
its area (median; 27 % at one low wall the game's net crosses). The ultimate's
turn is up to 1.3 m off, its aim being in whole degrees in the bundle. In the
dev server, the app's own stage, ability layer and packs beside the page at the
same match time, eye and direction, 39 moments: the same models, colours, sizes
and places (`VAL-Master-Plays/screenshots/2026-12-28-deadlock-*-app-vs-page.jpg`;
the loose cables, sparks and rocks are spread differently); no error. Every life
of that match played through: no error, 8 ms a frame (median), the longest frame
0.15 s, the first time a piece is drawn. Seven moments in the ally look: no
error. The shapes of every saved match (396 in 8 of 85 files: 62 nets, 181 sensors, 42 eruptions, 92 barriers, 19 ultimates): no throw, no number missing.
`npm test` 862 pass, `tsc` clean, ESLint clean, the production build clean.

**Reyna's Devour, the thirteenth** (2026-12-28, branch
`feature/reyna-devour-3d`, on top of Deadlock's `feature/deadlock-3d`). The
page's soul orb and its drain, on Corrode, match 2c2bf382, a Reyna on each team.
Its look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). Its own module beside her Leer, so an older pack still draws Leer;
the pack is now 68.1 MB, 174 models, 399 textures, 205 roles, to be added again.
No reducer change.

- **Shapes** (`devourShapes.ts`, pure, tested): each orb from its record; her Q
  cast while it is up starts the drain (of two orbs up, the one she looks at).
  Never used, it ran out at 3 s, or her Dismiss took it. Her ultimate's own
  drain (`HealPool_AutoActivate`) has no orb and starts by itself.
- **The draw** (`devour.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_devour_app.py`): violet for her team, red
  for the other, as the game's `_FOE` systems.

**Checked** on 2026-12-28. Against the page's files
(`checks\devour_shapes_vs_page.ts` there): all 28 orbs pair up, births, uses and
ends equal, places within 1 cm, her way within 0.8 m (the bundle samples it
less often). The app's stage beside the page at 19 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-devour-app-vs-page.jpg`; the streaks
turn differently). All 28 played through: no error, 15 ms a frame (median). The
saved matches (1,215 in 60 of 85 files): no throw, no number missing. `npm test` 868 pass,
`tsc`, ESLint and the production build clean.

**Killjoy, the fourteenth** (2026-12-28, branch `feature/killjoy-3d`, on top of
`feature/reyna-devour-3d`). The page's Nanoswarm, Turret, Alarmbot and Lockdown,
on Summit, match 301cef9d, Killjoy on the viewer's team. Their look on the page
has not been reviewed yet (the 3D tracker says "to be reviewed"). The pack is
now 76.8 MB, 181 models, 436 textures, 231 roles, to be added again. No reducer
change.

- **Movements in the pack**: her devices move by their bones. A model can carry a
  `rig` (`abilityPackFormat.ts`: each bone's way through each movement, 0.2 MB
  for all four) beside its `parts`, where an app from before it does not look, so
  the new pack still opens there. `killjoy.js` poses the mesh each frame.
- **Shapes** (`killjoyShapes.ts`, pure, tested). A Nanoswarm's zone is paired to
  its grenade by place. What switches her devices off: more than 40 m away for
  2 s (2 s to wake once she is back), KAY/O's suppression, her death. How each
  ended: last hit as it closed (destroyed), with the round, or called back; an
  Alarmbot that closes with an enemy within 8 m burst. A Lockdown without its
  wave was destroyed; its wave holds the enemies within 32.5 m for 8 s.
- **Not in the bundle, so not in the app**: the Turret's alarms, aim and shots
  (it only sweeps), and the Alarmbot's real run (a straight line to its target).
  The 3D page has them from the raw replay.
- **The draw** (`killjoy.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_killjoy_app.py`): blue, violet and teal for
  her team, red for the other.

**Checked** on 2026-12-28. Against the page's files
(`checks\killjoy_shapes_vs_page.ts` there): all 92 devices pair up, starts and
ends equal, places within 1 cm, switched off and on within 0.1 s. Four end
differently: an Alarmbot that burst on something other than an enemy player and
one destroyed without a hit read as called back, a Turret called back as the
round ended reads as the round's, one grenade was switched off after it was set
off. The app's stage beside the page at 25 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-killjoy-*-app-vs-page.jpg`). All 92
played through: no error, 18 ms a frame (median). The 85 saved match files
(1,650 devices): no throw, no number missing. `npm test` 879 pass, `tsc`, ESLint
on the changed files and the production build clean.

**Gekko, the fifteenth** (2026-12-28, branch `feature/gekko-3d`, on top of
`feature/killjoy-3d`). The page's Mosh Pit, Dizzy, Wingman, Thrash and the
globules they leave, on Summit, match 301cef9d, Gekko on the viewer's team. Their
look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 86.3 MB, 188 models, 499 textures, 296 roles, to be
added again. No reducer change.

- **Shapes** (`gekkoShapes.ts`, pure, tested). Dizzy with each of her blasts and
  her falling body, Mosh Pit with its patch, each globule by the creature it
  holds. How Wingman ended: planted or defused (his globule's own class), killed
  (last hit), out of time, else blown up.
- **Worked out, not in the bundle** (`gekkoMap.js`, pure, tested): the way
  Wingman and Thrash went (the shortest way over the walked floor from where they
  start to where they end, at one speed; the real one is not known), and the
  spots the goo covers (the floor within 5.7 m that connects to where Mosh
  lands). Who was blinded, concussed or held is read from who stood there: the
  enemy a blast ends on, those in the 15 m cone towards the nearest enemy, those
  within Thrash's 5 m with no wall between.
- **The draw** (`gekko.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_gekko_app.py`): each creature in its own
  colours, blue marks for his team, red for the other.
- **The stage's `floorUnder`** looks at the triangles of one 8 m square instead of
  the whole map: 0.6 ms instead of 71, the same answer at 260 of 260 places. It
  had made every Dizzy stutter for 0.4 s; the other agents gain from it too.

**Checked** on 2026-12-28. Against the page's files
(`checks\gekko_shapes_vs_page.ts` there): all 86 pair up, starts and ends equal,
timings within 14 ms but for one blast (55 ms); Wingman ends within 0.6 m. Who
his cone caught differs in two of three blasts by one player (before walls are
looked at). The app's stage beside the page at 55 moments: the same look, but for
where Wingman and Thrash are on their way
(`VAL-Master-Plays/screenshots/2026-12-28-gekko-*-app-vs-page.jpg`), 15 of them
in the other team's look too. All 86 played through: no error, 7.7 ms a frame
(median). No route on Summit goes through a wall. The 85 saved match files (1,176
shapes in 18 matches): no throw, no number missing. `npm test` 889 pass, `tsc`,
ESLint on the changed files and the production build clean.

**Hush, the sixteenth** (2026-12-28, branch `feature/hush-3d`, on top of
`feature/gekko-3d`). The page's Flow, Displacement, Flashbulb and Suspension, on
Summit, match 301cef9d, Hush on the other team. Their look on the page has not
been reviewed yet (the 3D tracker says "to be reviewed"). The pack is now 90.8
MB, 195 models, 518 textures, 320 roles, to be added again. No reducer change.

- **Shapes** (`hushShapes.ts`, pure, tested). Flow with where she lands, both
  thrown pieces with the corner where she turns them, Suspension with who hangs in
  the air and until when. Who a flash blinded comes from the bundle; glances under
  0.1 s are left out.
- **Worked out, not in the bundle.** The corner: where the thrown arc meets the
  straight leg. Who a Displacement drags in: everyone alive within 6.3 m of its
  middle with no wall between. Who it concusses: two dragged in at once that run
  into each other. Someone concussed by a wall on the way in is not known.
- **Not there at all:** guns on the floor that her ultimate lifts. An ultimate
  that caught guns only is drawn as a miss.
- **The draw** (`hush.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_hush_app.py`): magenta and violet for his
  team, red for the other.

**Checked** on 2026-12-28. Against the page's files
(`checks\hush_shapes_vs_page.ts` there): all 36 pair up, places within 7 mm,
corners within 7 cm, timings within 3 ms (her Flow: her way within 0.5 m, her
landing within 23 ms). Three differences in who: round 21 has
one player dragged in that the replay does not (before walls are looked at), round
22 misses one concuss of half a second, round 12 misses one of two bounces. The
app's stage beside the page at 30 moments in red: the same look but for one
unusable camera and two brief beads in her hand
(`VAL-Master-Plays/screenshots/2026-12-28-hush-*-app-vs-page.jpg`); 8 of them in
his team's look too. All 36 played through: no error, 8.3 ms a frame (median). The
85 saved match files (228 shapes in 7 matches): no throw, no number missing. `npm
test` 897 pass, `tsc` and ESLint on the changed files clean.

**Yoru, the seventeenth** (2026-12-28, branch `feature/yoru-3d`, on top of
`feature/hush-3d`). The page's Fakeout, Blindside, Gatecrash and Dimensional
Drift, on Summit, match 301cef9d, Yoru on the other team. Their look on the page
has not been reviewed yet (the 3D tracker says "to be reviewed"). The pack is now
96.6 MB, 209 models, 533 textures, 335 roles, to be added again. No reducer
change.

- **Shapes** (`yoruShapes.ts`, pure, tested). Fakeout with its own run, the shot
  that cracks it, the flash 0.6 s later and who it blinds; Blindside with its
  bounce and flash; Gatecrash with how it ended (jumped to, faked, run out, lost
  with him); Dimensional Drift from his cast to where he comes out.
- **Worked out, not in the bundle.** The jump: his own track is somewhere else from
  one sample to the next, beside the tether; its moment is 0.47 s before the tether
  goes. The drift has no effect of its own (`effect` is -1 minus the cast's index,
  as Omen's): its start and end come from what he holds.
- **A choice, not the game's.** The decoy is a man of black liquid for both teams.
  In the game enemies see a plain Yoru; here that would hide which one is real.
- **His run** is 15 frames for 26,314 vertices. The pack keeps them as whole
  numbers in one `pose.frames` part (3.8 MB, not 9.5): `yoRun` in `yoru.js` reads
  its bytes, they are not the f32 a pose usually is.
- **The draw** (`yoru.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_yoru_app.py`): blue for his team, red for
  the other. The page tints his cylinder while he jumps or drifts; the app's
  players are the stage's own, so that is left out.

**Checked** on 2026-12-28. Against the page's files
(`checks\yoru_shapes_vs_page.ts` there): all 49 pair up (15, 9, 22, 3), the three
jumps to the millisecond, places within 0.3 m on the way (median 5 mm; where he
jumps from up to 0.7 m, the replay has ten places a second), the end of a drift
within 57 ms. Glances under 0.2 s are on the page only (5). A blinded player who
dies stops being drawn as blinded here; the page goes on. The app's stage beside
the page at 35 moments in red, 8 of them in his team's look: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-yoru-*-app-vs-page.jpg`). All 49 played
through: no error, 11.4 ms a frame (median). The 85 saved match files (419 shapes
in 10 matches): no throw, no number missing. `npm test` 904 pass, `tsc` and ESLint
on the changed files clean.

**Sage, the eighteenth** (2026-12-28, branch `feature/sage-3d`, on top of
`feature/yoru-3d`). The page's Barrier Orb, Slow Orb, Healing Orb and
Resurrection, on Summit, match 301cef9d, Sage on the other team. Their look on
the page has not been reviewed yet (the 3D tracker says "to be reviewed"). The
pack is now 101.9 MB, 219 models, 559 textures, 361 roles, to be added again. No
reducer change.

- **Shapes** (`sageShapes.ts`, pure, tested). Each wall as its four blocks, each
  with its own end; the Slow Orb with its bounces; who was healed and who came
  back.
- **Worked out, not in the bundle.** A block broke a second before its actor went,
  unless the round took it. The ice's squares are a flood over the walked floor
  (`sageMap.js`: 2 m squares, 15 at most, up a step of 1.1 m, down 2.1). The heal
  has no effect: the life that rises by three every 0.15 s says who and when (the
  bundle has some E casts up to 0.7 s late). `effect` is -1 minus the cast's index
  for a heal and a revival, as Omen's.
- **Not there.** How much each shot took off a block is not in the bundle: a block
  shot at stays whole until it bursts. The wear of its last five seconds is drawn,
  it is the same for every wall.
- **The draw** (`sage.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_sage_app.py`): teal for her team, red in the
  ice for the other. The page hides who comes back while the crystal grows; the
  app's players are the stage's own, so that is left out.

**Checked** on 2026-12-28. Against the page's files
(`checks\sage_shapes_vs_page.ts` there): all 43 pair up (17, 15, 10, 1), 47 blocks
break within 2 ms, 217 of the 225 squares of ice are the game's (the others are
equally far ones it did not take), heals start within 1 ms. When the Healing Orb
came up in her hand is up to 0.5 s off. The app's stage beside the page at 24
moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-sage-*-app-vs-page.jpg`). All 43 played
through: no error, 8.3 ms a frame (median). The 85 saved match files (992 shapes
in 31 matches): no throw, no number missing. `npm test` 911 pass, `tsc` and
ESLint on the changed files clean.

**Jett, the nineteenth** (2026-12-28, branch `feature/jett-3d`, on top of
`feature/sage-3d`). The page's Cloudburst, on Summit, match 301cef9d,
Jett on your team; her other three have nothing to place on the map.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 102.0 MB, 222 models, 563 textures, 368
roles, to be added again. No reducer change.

- **Shapes** (`jettShapes.ts`, pure, tested). The ball from its own samples (every
  8 to 16 ms, so where she bent it is in them) until it stops; the smoke where the
  zone is, for its three seconds.
- **The draw** (`jett.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_jett_app.py`). From Jett on the generators share
  `gen_lib.py`, which works out what each agent uses of the page's helpers, and the
  comparison with the page's files is `shapes_vs_page.ts` there.

**Checked** on 2026-12-28. Against the page's files
(`checks\jett_shapes_vs_page.ts` there): all 6 pair up, times and places the same.
The app's stage beside the page at 16 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-jett-1-app-vs-page.jpg`). All 6 played
through: no error, 8.4 ms a frame (median). The 85 saved match files (583 shapes in
57 matches): no throw, no number missing. `npm test` 914 pass, `tsc` and ESLint on
the changed files clean.

**Brimstone, the twentieth** (2026-12-28, branch `feature/brimstone-3d`, on top of
`feature/jett-3d`). The page's Stim Beacon, Incendiary, Sky Smoke and
Orbital Strike, on Summit, match dfe2c8b4, Brimstone on your team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 107.0 MB, 226 models, 589 textures, 395
roles, to be added again. No reducer change.

- **Shapes** (`brimstoneShapes.ts`, pure, tested). Flights from their own samples,
  spots and times from the bundle. Who the beacon stims is not in the bundle: it is
  who of his team has a foot in the circle (6 m and the body's 42 cm), and four
  seconds more after they leave. The strike's beam lights 2.0 s after the cast and
  shuts 3.3 s later, always.
- **The fire's floor** (`brimstoneMap.js`). The bundle does not have the cells the
  fire covers: they are worked out on the walked floor from where the shell stops
  (`deadlockMap.js`'s `netFloor`, 4.15 m, no step over 35 cm).
- **The draw** (`brimstone.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_brimstone_app.py`). The strike's column is cut at
  22 m and fades to its top, and thins out seen from above, so the round stays readable.

**Checked** on 2026-12-28. Against the page's files
(`checks\brimstone_shapes_vs_page.ts` there): all 46 pair up, times the same, flights
within 3 cm, the five stims within 7 ms, the five fires on the same floor to 97 to
100 %. The app's stage beside the page at 31 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-brimstone-1-app-vs-page.jpg`, `-2-`). All 46
played through: no error, 8.5 ms a frame (median). The 85 saved match files (1,772
shapes in 26 matches): no throw, no number missing. `npm test` 919 pass, `tsc` and
ESLint on the changed files clean.

**Neon, the twenty-first** (2026-12-28, branch `feature/neon-3d`, on top of
`feature/brimstone-3d`). The page's Fast Lane, Relay Bolt, High Gear and
Overdrive, on Summit, match dfe2c8b4, Neon on the other team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 111.1 MB, 226 models, 604 textures, 412
roles, to be added again. No reducer change.

- **Shapes** (`neonShapes.ts`, pure, tested). The lane's start, yaw, length and times,
  the bolt's flight and its two circles come from the bundle. Worked out: who a wall
  blinds (85 cm to each side of it), who a blast concusses (5 m and their own body),
  the runs (what she holds, or a speed only High Gear gives) and the slides (her E
  charge going).
- **Overdrive's beam is inferred.** The bundle does not say when she fires: the beam is
  drawn where an enemy's health drops with her aim on them. A beam that hits nobody is
  not drawn.
- **The lane's floor** (`neonMap.js`). Its points, 1.25 m apart, are put on the walked
  floor and end where the floor does; the beam's end is found on the map.
- **The draw** (`neon.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_neon_app.py`). The walls are solid, as in the game.

**Checked** on 2026-12-28. Against the page's files
(`checks\neon_shapes_vs_page.ts` there): the five lanes, four bolts and the Overdrive
pair up, times the same, the lane's points within 10 cm, all seven blinds (they start up
to 0.23 s off), all three concussions, all seven beam hits; both beams within 50 ms. Of
115 runs 112 pair up (two of the others are before the round's start), every one of
their slides to the millisecond, their starts 58 ms off on average and 0.5 s at most.
The app's stage beside the page at 24 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-neon-1-app-vs-page.jpg`, `-2-`). All 123
played through: no error, 8.5 ms a frame (median). The 85 saved match files (2,905
shapes in 22 matches): no throw, no number missing. `npm test` 925 pass, `tsc` and
ESLint on the changed files clean.

**Tejo, the twenty-second** (2026-12-28, branch `feature/tejo-3d`, on top of
`feature/neon-3d`). The page's Stealth Drone, Special Delivery, Guided Salvo and
Armageddon, on Fracture, match 0f3f6aa8, Tejo on the player's own team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 114.4 MB, 235 models, 625 textures, 433
roles, to be added again. No reducer change.

- **Shapes** (`tejoShapes.ts`, pure, tested). The drone's and the rockets' ways come from
  the bundle's `pawns` (ten a second, rounded through), the grenade's from its flight, the
  strip's start and direction from its manager. The blasts of a rocket and of the strip's
  steps come at fixed times after the landing and the cast.
- **Who the pulse suppresses is worked out**: every enemy its front passes within 16 m,
  unless a wall is in between (`tejoMap.js`, `inSight`, asked of the map). The replay's own
  17 pulses say so: all nine players hit had a clear line, all seven in reach and not hit
  had none.
- **Who the grenade concusses is worked out too**: everyone within 5.25 m, his own team
  included. Walls are not asked: the match has no case that tells.
- **The strip's floor** (`tejoMap.js`, `stepHeights`). The bundle has the height of some of
  its 16 steps; the rest are the map's.
- **The draw** (`tejo.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_tejo_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\tejo_shapes_vs_page.ts` there): all 86 casts pair up (21 drones, 21 grenades, 42
rockets, 2 strikes); launches, landings and the grenade's blasts to the millisecond, the
rockets' and the strip's blasts within 11 ms; the drone's way within 0.37 m, a rocket's
within 0.78 m (0.11 m on average), the strip's steps within 0.12 m; all nine suppressions
and all six concussions the same. The app's stage beside the page at 24 moments: the same
look (`VAL-Master-Plays/screenshots/2026-12-28-tejo-1-app-vs-page.jpg`, `-2-`). All 86
played through: no error, 9.7 ms a frame (median). The 85 saved match files (304 shapes in
9 matches): no throw, no number missing. `npm test` 932 pass, `tsc` and ESLint on the
changed files clean.

**Veto, the twenty-third** (2026-12-28, branch `feature/veto-3d`, on top of
`feature/tejo-3d`). The page's Crosscut, Chokehold, Interceptor and Evolution, on
Fracture, match 0f3f6aa8, Veto on the other team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 118.8 MB, 260 models, 647 textures, 456
roles, to be added again. No reducer change.

- **Shapes** (`vetoShapes.ts`, pure, tested). The bundle has every cone, trap, hold and pod;
  it does not say when he jumped, when an Interceptor was set to work or what it shot, whom
  a Chokehold caught, or when his devices were off. All of that is worked out:
  - *a jump*: his own track arriving on the cone; he pressed 0.82 s before;
  - *an Interceptor's run*: nine seconds back from its end. A charge back after 30 s is a
    recall, after 45 s a run; when the next round started first, only its life tells;
  - *what it shot*: what stopped near it before its time with nobody's bullet in it. Five of
    the seven shots of the match; the other two left no trace in the bundle;
  - *Evolution's healing*: his vitals.
- **What the walls decide** (`vetoMap.js`). Whom the hold's wave caught, and whether Tejo's
  pulse reached him: who has a wall in between is not (`inSight`, asked of the map).
- **Not in the bundle, so not drawn**: the debuffs Evolution kept off him, and a trap's
  half second of spikes when it was shot in the middle of it.
- **The draw** (`veto.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_veto_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\veto_shapes_vs_page.ts` there): all 56 casts pair up (12 cones, 24 traps, 17 pods,
3 Evolutions), how each ended the same; throws, landings and holds to the millisecond, the
jumps within 51 ms, the five holds (Yoru's decoy too) within 38 ms, the times off within
30 ms, the pods' runs within 4 ms. The app's stage beside the page at 36 moments: the same
look but for the shot and the debuff the bundle lacks
(`VAL-Master-Plays/screenshots/2026-12-28-veto-1-app-vs-page.jpg`, `-2-`, `-3-`). All 56
played through: no error, 7.6 ms a frame (median). The 85 saved match files: no throw, no
number missing. `npm test` 940 pass, `tsc` and ESLint on the changed files clean.

**Skye, the twenty-fourth** (2026-12-28, branch `feature/skye-3d`, on top of
`feature/veto-3d`). The page's Regrowth, Trailblazer, Guiding Light and Seekers, on
Lotus, match 00931947, Skye on your team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 124.0 MB, 277 models, 662 textures, 476
roles, to be added again. No reducer change.

- **Shapes** (`skyeShapes.ts`, pure, tested). The bundle has every zone, wolf, hawk and
  seeker with its way. What it does not say is worked out:
  - *a zone she never pressed* is gone within 0.6 s: not drawn;
  - *who a zone heals*: teammates within its 18 m whose health rises while it stands;
  - *the wolf's leap*: where it goes faster than a wolf can run (7.45 m/s);
  - *who its burst dazes*: enemies within 3.5 m; the walls decide the rest (`inSight` of
    `tejoMap.js`, asked of the map);
  - *when a seeker sees its target*: it hesitates for a moment, then goes from 6.5 to
    7.5 m/s. How one ended: shot, its target died, or an enemy within 2 m (caught).
- **Not in the bundle, so not drawn**: the shots a wolf took before the last one.
- **By eye**: the hawk's wing beat and how it leans, the pulse of the seekers' petals. The
  game's own clips for those are packed in a way we cannot read.
- **The draw** (`skye.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_skye_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\skye_shapes_vs_page.ts` there): all 78 casts pair up (5 zones, 19 wolves, 45
hawks, 9 seekers), how each wolf and seeker ended the same; ends to the millisecond but for
the zones (within 73 ms), leaps within 30 ms, the same two dazes and four healings, 51 of
the 54 blinds (the other three lasted under 0.2 s and are not in the bundle), 7 of the 8
times a seeker saw its target within 0.24 s (the eighth saw it as it came out). The app's
stage beside the page at 24 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-skye-1-app-vs-page.jpg`, `-2-`). All 78 played
through: no error, 7.6 ms a frame (median). The 85 saved match files: no throw, no number
missing. `npm test` 948 pass, `tsc` and ESLint on the changed files clean.

**Miks, the twenty-fifth** (2026-12-28, branch `feature/miks-3d`, on top of
`feature/skye-3d`). The page's M-pulse, Harmonize, Waveform and Bassquake, on
Lotus, match 00931947, Miks on the other team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 126.1 MB, 287 models, 683 textures, 501
roles, to be added again. No reducer change.

- **Shapes** (`miksShapes.ts`, pure, tested). The bundle has every speaker, smoke and
  Bassquake; of Harmonize it only has the cast. What it does not say is worked out:
  - *who a speaker heals*: teammates below full health within 5.5 m, while they are there;
    *who it dazes*: enemies within 5.25 m at a beat with no wall in between;
  - *who Harmonize was for*: the teammate closest to his aim, within 15 degrees, that no
    wall hides (`pickOption`, with `inSight` of `tejoMap.js`); with nobody there, himself;
  - *how long it lasts*: eight seconds, again from every kill by either of the two, until
    one of them dies or the round ends;
  - *who Bassquake deafens*: everyone in the 60 degree, 40 m wedge at the clap, his own
    team too, but not a Reyna in Dismiss.
- **By eye**: how the smoke's bands and rims come together, the stim's flame (the game's
  is a flipbook), the spikes and ripples on the ground.
- **Ours, for the board**: the outline of the healing ground between beats is stronger than
  the game's; a ring at a stimmed player's feet shows how long is left; a short wave runs
  from Miks to who he stims.
- **The draw** (`miks.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_miks_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\miks_shapes_vs_page.ts` there): all 95 casts pair up (20 speakers, 19
Harmonizes, 54 smokes, 2 Bassquakes), smokes and speakers to the millisecond, beats within
9 ms; every Harmonize for the same player, the same five kills that renew it, ends within
9 ms; the same five deafened. Healing: 19 of 21 stretches (starts within 0.13 s, ends within
0.21 s); one player the bundle has at full health and one stretch of 0.35 s at the edge
are missed. Nobody was dazed by a speaker in this match, so that part is only unit tested.
The app's stage beside the page at 24 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-miks-1-app-vs-page.jpg`, `-2-`). All 95 played
through: no error, 7.6 ms a frame (median). The 85 saved match files: no throw, no number
missing. `npm test` 957 pass, `tsc` and ESLint on the changed files clean.

**Vyse, the twenty-sixth** (2026-12-28, branch `feature/vyse-3d`, on top of
`feature/miks-3d`). The page's Razorvine, Shear, Arc Rose and Steel Garden,
on Abyss, match f3818694, Vyse on the other team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 133.7 MB, 299 models, 701 textures, 522
roles, to be added again. No reducer change.

- **Shapes** (`vyseShapes.ts`, pure, tested). The bundle has every trap, line, wall, rose
  and Steel Garden. What it does not say is worked out:
  - *who the vines hurt*: a player in reach who loses exactly ten points at once;
  - *when Arc Rose was used*: her charge goes while the rose is still there; who it
    blinded is in the bundle's blinds;
  - *who Steel Garden jams*: every enemy within 28 m of where she stood 0.4 s after the
    cast, as it goes off 4.4 s after it;
  - *taken back or shot*: from when the charge came back.
- **The map** (`vyseMap.js`, tested): the floor the vines cover (`netFloor`, in the game's
  squares of 1.6 m, `fireCells` of `brimstoneMap.js`), where Shear's line ends
  (`shearLine`: straight away from the wall she hit, 12 m at most), where a rose's bolt
  went into a wall (`roseEntry`).
- **By eye**: where each vine stands, the flames, the steel's shine.
- **Ours, for the board**: traps and roses stay faintly visible while they are hidden, with
  a pulse when an enemy is near enough to see them; a ring at a jammed player's feet shows
  how long is left.
- **The draw** (`vyse.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_vyse_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\vyse_shapes_vs_page.ts` there): all 80 casts of rounds 1 to 22 pair up (28 traps,
23 Shears, 25 roses, 4 Steel Gardens); traps, walls and uses within 4 ms, the same end
for each, Shear's lines within 5 cm, the same four jammed, 13 bolts through a wall within
16 cm. The vines' floor: 97 of every 100 m² the page has, 3 % more in all. A rose far away
opens up to 0.19 s early. Left out: four blinds of under 0.06 s, which the bundle does not
have. One hit by the vines is in the bundle and not on the page.
The app's stage beside the page at 30 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-vyse-1-app-vs-page.jpg`, `-2-`, `-3-`). All 81
played through: no error, 7.8 ms a frame (median). The 85 saved match files: no throw, no
number missing. `npm test` 966 pass, `tsc` and ESLint on the changed files clean.

**Breach, the twenty-seventh** (2026-12-28, branch `feature/breach-3d`, on top of
`feature/vyse-3d`). The page's Aftershock, Flashpoint, Fault Line and Rolling Thunder,
on Sunset, match 80d407de, Breach on your team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 136.2 MB, 305 models, 713 textures, 540
roles, to be added again. No reducer change.

- **Shapes** (`breachShapes.ts`, pure, tested). The bundle has every throw, strip and
  wave. What it does not say is worked out:
  - *who is dazed or thrown up*: everyone alive but him, his own team too, who stands in
    the strip as it goes off (Fault Line 1.1 s after the cast, Rolling Thunder's slab by
    slab), at most about 4 m above or below it;
  - *who Flashpoint blinded*: the bundle's blinds that start with the flash;
  - *how long he had it in his hands*: by the clock.
- **Not in the bundle**: how long he charged Fault Line, so how far it runs. The app always
  draws its full 48 m. In this match one of the eleven was shorter (21 m).
- **The map** (`breachMap.js`, tested): where a throw goes into a wall and where it comes
  out, the first face with open walked floor behind it (`farSide`).
- **By eye**: where each jet, rock and bolt stands; how many jets a slab has.
- **Ours, for the board**: the outline of Aftershock's cylinder on the floor, the edge of an
  ally's Fault Line, a ring round Flashpoint's exit.
- **The draw** (`breach.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_breach_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\breach_shapes_vs_page.ts` there): all 29 casts pair up (7 Aftershocks, 10
Flashpoints, 11 Fault Lines, 1 Rolling Thunder); times within 7 ms, every wall's two sides
within 2 cm, the same 7 blinded, the same one thrown up, the same 14 dazed and one more: a
Waylay in the middle of her dash through the strip, whom the game left alone. The last
round's Aftershock ends 1.4 s early, with the match.
The app's stage beside the page at 36 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-breach-1-app-vs-page.jpg`, `-2-`, `-3-`). All 29
played through: no error, 7.6 ms a frame (median). The 85 saved match files: no throw, no
number missing. `npm test` 972 pass, `tsc` and ESLint on the changed files clean.

**Waylay, the twenty-eighth** (2026-12-28, branch `feature/waylay-3d`, on top of
`feature/breach-3d`). The page's Saturate, Lightspeed, Refract and Convergent Paths,
on Sunset, match 80d407de, Waylay on the other team.
The look on the page has not been reviewed yet (the 3D tracker says "to be
reviewed"). The pack is now 139.7 MB, 312 models, 732 textures, 559
roles, to be added again. No reducer change.

- **Shapes** (`waylayShapes.ts`, pure, tested). The bundle has every ball, marker and
  strip. What it does not say is worked out:
  - *Lightspeed* has no record of its own: her Q cast and her track give it. A second dash
    is drawn when she moves more than 3 m in the 0.4 s after it would start;
  - *who is slowed*: everyone alive but her, her own team too, within 6 m as Saturate
    bursts, or in a band of Convergent Paths as it opens;
  - *where Saturate stops in the air*: a second after the throw, if it has not landed;
  - *how long she had it in her hands*: by the clock.
- **The map**: only the floor under the burst and the strip (`stage.ground`), so she has no
  map file of her own.
- **By eye**: how many shards, claws and sparks; the ribbons are kept a little longer than
  the game's, so her way reads.
- **Ours, for the board**: the rim of Saturate's circle, the edge of the strip, the ring
  that runs down on Refract's marker and round a slowed player.
- **Not done**: her own figure stays up inside the ball of light while she flies back (the
  3D page hides it).
- **The draw** (`waylay.js`, made by
  `C:\Claude-tools\map-3d\checks\gen_waylay_app.py`).

**Checked** on 2026-12-28. Against the page's files
(`checks\waylay_shapes_vs_page.ts` there): all 24 casts pair up (5 Saturates, 8
Lightspeeds, 8 Refracts, 3 Convergent Paths); times within 8 ms, places within 1 cm, the
same 4 slowed by Saturate and the same 4 by Convergent Paths. Her way through a dash is
from ten rows a second: 8 cm off on average, 0.7 m at most.
The app's stage beside the page at 39 moments: the same look
(`VAL-Master-Plays/screenshots/2026-12-28-waylay-1-app-vs-page.jpg` to `-4-`). All 24
played through: no error, 7.6 ms a frame (median). The 85 saved match files: no throw, no
number missing. `npm test` 978 pass, `tsc` and ESLint on the changed files clean.

### 2.40 Callout grids

The Callout grid tool (key G, after Text in the rail) fills the floor of a
callout with a 2.5 m grid in a colour of your choice, as many callouts as
you like, in 2D and on the 3D map.

- **Using it**: the callout under the pointer shows its grid faintly and its
  name; a click keeps it. A click on a kept one takes it away, or gives it
  the chosen colour if that is another. The eraser removes one too, unless
  something lies over it. A drag pans as with any tool that does not draw.
  The colours (the nine line colours and the system picker) stand beside the
  rail while the tool is on (`ZoneBar.tsx`), with a button that clears the
  step's grids; the last colour is kept in `plays.zoneColor`. Select does
  not pick a grid up: it has no place of its own to move to. No key in a
  replay, where G and T are not tools.
- **In the document** (`playDoc.ts`): `{ kind: 'zone', id, callout, color }`,
  one per callout in a step. Only the name is kept, so a better outline
  reaches every saved strat. No migration.
- **The zones** (`public/callouts/<map uuid>.json`, 13 maps, 11 KB each on
  average; read by `calloutZones.ts`, fetched when first needed): the
  game's own callout volumes, the ones that name the spot under its minimap,
  cut to the playable floor of its minimap picture. Floor in no volume goes
  to the nearest callout, up to 6 m. Made by
  `VAL_REPLAY_HOME/mapbake/callout_zones.py`, outside the repo; after a patch
  that changes a map, run it again for that map.
- **One above the other** (Ascent's A Rafters over A Site): the outlines
  overlap, and each zone carries its volumes' heights (`rooms`). In 3D the
  pointer takes the callout on the storey it is over; on the flat map the
  smallest one.
- **The squares** are counted from the world's origin, so neighbours share
  one grid.
- **In 3D** the canvas draws none: `FloorLayer.zones` hands the marks to the
  stage, whose `zoneLayer.js` lays them on the map's own surface, ramps and
  platforms included (`zoneMesh.ts`: triangles only, tested). The surface is
  read from the map's triangles, the highest flat face under the slicer's cut
  and under the callout's own ceiling; the pack's walked heights know one
  storey only. What stands up less than 3 m wide is left out, so a line
  passes under a crate and not over it. Read once per callout, about 60 ms.
  `FloorLayer.toGround` finds the floor under the pointer the same way, as
  the canvas's one flat floor is off by metres on a ramp.
- Not drawn for a strat recalled over a replay, like pen lines.

## 3. Document v2 (`src/lib/playDoc.ts`)

```ts
export const PLAY_DOC_VERSION = 2
export type AbilitySlot = 'Grenade' | 'Ability1' | 'Ability2' | 'Ultimate'
export type Team = 'ally' | 'enemy'
export type PlayPos = { callout?: string; toward?: string; t?: number; u?: number; v?: number }  // unchanged

export interface AgentElement { kind: 'agent'; id: string; agent: string; team: Team; at: PlayPos; moveTo?: PlayPos; via?: PlayPos[]; note?: string; spike?: boolean }
export interface AbilityElement { kind: 'ability'; id: string; agent: string; slot: AbilitySlot | null; shape: UtilityKind; at: PlayPos; from?: PlayPos; radius?: number; label?: string }
export interface PenElement { kind: 'pen'; id: string; points: { u: number; v: number }[]; color: string }
export interface ArrowElement { kind: 'arrow'; id: string; from: PlayPos; to: PlayPos; color: string }
export interface TextElement { kind: 'text'; id: string; at: PlayPos; text: string; color: string }
export interface MarkerElement { kind: 'marker'; id: string; type: 'spike' | 'enemy' | 'pin'; at: PlayPos; label?: string }
export interface ZoneElement { kind: 'zone'; id: string; callout: string; color: string } // §2.40
export type PlayElement = AgentElement | AbilityElement | PenElement | ArrowElement | TextElement | MarkerElement | ZoneElement

export interface PlayStep { id: string; name: string; caption: string; elements: PlayElement[] }
export interface PlayDoc { version: 2; summary: string; comp: string[]; steps: PlayStep[]; assumptions: string[] }
```

`UtilityKind` stays (`smoke | flash | molly | recon | wall | trap | drone | stun | ult | other`):
it is the *shape*. `parsePlayDoc(raw)` accepts v1 and v2: a v1 document is
converted by `migratePlayDoc` (phases → steps; actors → agent elements, team
ally; utility → ability elements with `slot: null` and `shape: kind`; markers →
marker elements; ids generated) and then validated as v2. Validation rules
carry over: ally agents must be in `comp` (enemies need not), a step needs at
least one element or may be empty (a blank step is allowed now), ids unique
within a step (regenerate duplicates), colours default to `#FFFFFF`, pen
strokes with fewer than 2 points dropped, steps capped at 10, comp at 5.
`emptyPlayDoc(comp, side)` returns v2 with the side's three default steps, the
comp agents at spawn as ally agent elements. New helpers: `newId()`,
`copyStep(step, name)`, `elementAt(step, id)`, `withElement(step, el)`,
`withoutElement(step, id)`.

`resolvePos`, `findCallout`, `calloutViewport` unchanged.

Templates: removed on 2026-11-08 (see `plays-designer.md` 8a).

## 4. Abilities (`src/lib/agentAbilities.ts`, registry)

`GameAgent` gains `abilities: { slot: AbilitySlot; name: string; icon: string | null }[]`
from valorant-api `abilities[]` (skip `Passive`), empty from the Henrik
fallback. `agentColor(agent)` = first gradient stop as `#rrggbb`, or `#53CADC`.

`abilityShape(agentName, slot): { shape: UtilityKind; radius: number }` is a
hand-written table for the current pool (world cm). The slot is the one
valorant-api gives (its `slot` is the in-game key: Grenade = C, Ability1 = Q,
Ability2 = E, Ultimate = X), which is authoritative over the slot names in the
examples below; every ability of every playable agent has an entry. Examples: Omen Ability2 Dark
Cover → smoke 380; Omen Ability1 Paranoia → flash 120 (drawn as a stun/flash
burst); Brimstone Ability2 Sky Smoke → smoke 380; Viper Ability2 Toxic Screen →
wall; Viper Ability1 Poison Cloud → smoke 350; Sova Ability2 Recon Bolt →
recon 80; Sova Grenade Shock Bolt → molly 200; KAY/O Ability1 FLASH/drive →
flash 120; Killjoy Grenade Nanoswarm → molly 220; Killjoy Ability2 Alarmbot →
trap; Cypher trips → trap; Jett Ability2 Cloudburst → smoke 240; Phoenix
Ability1 Curveball → flash 120, Ability2 Hot Hands → molly 200, Grenade
Blaze → wall; Sage Grenade Barrier Orb → wall, Ability1 Slow Orb → slow (use
'other' radius 300 until a slow shape exists… add `'slow'` to UtilityKind,
drawn as a pale blue disc); Breach Grenade Aftershock → molly 150, Ability1
Flashpoint → flash, Ability2 Fault Line → stun 400; Skye Ability2 Guiding
Light → flash, Ability1 Trailblazer → drone; Fade Ability1 Seize → molly 300,
Ability2 Haunt → recon; Harbor Ability2 High Tide → wall, Ability1 Cove →
smoke 320; Astra Stars → smoke 320 / stun; Gekko Ability2 Wingman → drone,
Ability1 Dizzy → flash, Grenade Mosh Pit → molly 250; Deadlock Grenade
GravNet → slow 300, Ability1 Sonic Sensor → trap, Ability2 Barrier Mesh →
wall; Iso Grenade Contingency → wall, Ability1 Undercut → stun; Clove Ability2
Ruse → smoke 320, Ability1 Meddle → stun; Vyse Ability1 Shear → trap,
Ability2 Arc Rose → flash, Grenade Razorvine → slow 300; Tejo Ability2
Guided Salvo → molly 250, Ability1 Special Delivery → stun, Grenade Stealth
Drone → drone; Waylay Ability1 Saturate → stun, Ability2 Lightspeed → other;
Chamber Grenade Trademark → trap; Raze Grenade Boom Bot → drone, Ability1
Blast Pack → other, Ability2 Paint Shells → molly 200; Reyna Grenade Leer →
flash; Neon Ability1 Relay Bolt → stun, Grenade Fast Lane → wall; Yoru
Grenade Fakeout → drone, Ability1 Blindside → flash, Ability2 Gatecrash → other;
Hush and Veto, Miks: look them up on valorant-api (`abilities[].description`)
and pick the nearest shape; unknown pairs → `other` 120. Ultimates → `ult`
unless clearly an area (Brimstone Orbital Strike molly 450, Viper's Pit smoke
900, Sova Hunter's Fury wall, Breach Rolling Thunder stun 600, Killjoy Lockdown
stun 900, Astra Cosmic Divide wall, Harbor Reckoning stun 600, Fade Nightfall
stun 500, Skye Seekers drone, Cypher Neural Theft other).

## 5. Composer v2 (`supabase/functions/compose-play/index.ts`, `src/lib/composePlay.ts`)

> **Removed on 2026-11-08** at Bastien's request ("We don't need the feature
> to input text for generating play"): the brief box, Compose, Start blank, the
> assumptions list, `composePlay.ts`, `composeAbilities.ts`, `composeMerge.ts`
> and the `compose-play` function's source are gone. The `plays.brief` and
> `plays.composed_with` columns stay and are written empty. This section records
> what the composer was.

The function emits v2: `steps[].elements[]` of kinds `agent` (ally, at,
moveTo?, via?, note, spike?), `ability` (agent, slot, shape, at, from?,
label), `marker` (type spike/enemy/pin, at, label?) and `text` (sparingly,
for a call). The request adds `abilities: { agent: string; slot: AbilitySlot;
name: string; shape: UtilityKind }[]` for the comp (built client-side from the
registry + `abilityShape`) so the model names real abilities by slot; the
system prompt lists them under the comp and says to use `slot` + `shape` from
that list and never invent abilities. Element ids are assigned client-side
after parsing (the schema has no `id`). Everything else (auth, errors, model
call) is unchanged. `previous` is the v2 doc.

## 6. Build order

| # | Task | Tier | After |
|---|---|---|---|
| 1 | Document v2: types, parse + migrate, helpers, templates v2, playScene v2, tests | careful | — |
| 2 | Registry abilities + `agentAbilities.ts` table + tests | medium | — |
| 3 | PlayCanvas: rendering, tint, tools, drag, animation | heavy | 1, 2 |
| 4 | Editor shell: toolbar, rail, strip, popover, drawer, page, history, keys | careful | 1, 2 |
| 5 | Composer v2: function schema/prompt, client, redeploy | careful | 1, 2 |

Gates: `npm run build`, `npm test`, `npm run lint` at the 63 baseline, no new
dependencies. Task 4 builds against the `PlayCanvasProps` contract above; if
`PlayCanvas.tsx` is not there yet it creates a placeholder with that contract
that task 3 overwrites.

## 7. Status (2026-11-04)

Built and checked outside the login gate through a throwaway harness: the
full-height teal canvas with rail, strip and drawer; placing Omen from the
strip and his Dark Cover from the popover; pen strokes; adding a step and
undoing it; steps carrying forward. The canvas worker also exercised
select-drag, arrows with end handles, text editing, eraser, markers, ghosts
and the step walk in a harness. Ability colours are lifted toward white
(`liftColor` in the canvas) so dark agents' utility reads on navy.
`compose-play` version 5 is deployed with the v2 schema.

Verified in the signed-in app (2026-11-04): a real v2 compose of an Ascent A
split came back from `claude-opus-5-5` as Setup / Execute / Post-plant with
agents, abilities (Sova dart, Omen smokes, KAY/O flash, Killjoy alarmbot),
paths and assumptions, drawn on the canvas with the drawer notes filled;
saved, reloaded by id, and the earlier v1 play opened through the migration
with its three steps intact; both plays show on the index.

The Playbook panel (2.6) was checked the same day on the Ascent play: the two
imported Ascent guides in the select, the YouTube player mounted, 27 chapter
and moment rows with timestamps, a chapter click seeking the video, the canvas
keeping its size, no console errors.

Both side panels resize by a drag handle (the VOD workstation's splitter;
widths remembered per device, the canvas kept at 420 px or wider, each panel
re-clamped when the other opens), and the callout labels are on by default on
saved plays too, remembered per device, scaling down instead of hiding on a
narrow canvas. Checked in the signed-in app at 1400 px.

Zoom and pan (2.2) checked in the signed-in app: a wheel over the map zoomed
to 182% about the pointer without scrolling the page, a drag panned the view,
the 0 key reset it; Space held to pan no longer toggles playback.

The replay import (2.7) was tried on a real bundle in the signed-in app
(2026-11-06): the picker listed the 27 matches with a replay, Abyss first; the
Lotus match loaded its 26 rounds with sides; round 3 became "Round 3 · Lotus ·
2026-11-06" with Barrier drop, First contact ("0:13 after barrier. Chamber
killed Killjoy.") and End ("0:58 … The enemy won by elimination"), the map
switched to Lotus attack, allies at the bottom with their moves, enemies in
red, abilities drawn.

Replay mode (2.8) was tried on the same Lotus match in the signed-in app
(2026-11-06): the deep link opened round 3 paused at the barrier with both
teams on the map and the 26 round chips; Play advanced the clock, Pause froze
it, a dragged agent and Capture step made "R3 · 0:02" (caption "R3 · 0:02 ·
attack, lost by elimination"), a second capture at 0:06, Save created the
strat, and reopening it offered Open replay.

Map control (2.9) was checked on the same Lotus match (2026-11-07): the mask
came from the image pixels (3487 playable cells), the overlay painted your
team's ground cyan around B and the enemy's red across A with memory trails,
the readout gave "You 30 % · Enemy 70 % · 45 % of the map claimed" at R3 ·
0:14, and the scrubber track showed the enemy's red stretch on that lost
round. The toggle, the per-step overlay on designed steps and the average line
were exercised in a harness by the worker.

Utility v2 (2026-11-08): all 68 effect classes in the bundles labelled;
3266 of 3826 projectiles pair with their landing (85 %; Breach's flash has no
landing actor by design); Phoenix's molly lands a median 17.9 m from the hand,
Brimstone's 22.7 m; arcs, badges, wall lines and the designed-play throw
origin checked in a harness on Ascent, attack and defense. A step captured
mid-throw keeps the throw as landed. Checked in the signed-in app on the
Pearl match of 2026-05-22, round 1: Phoenix's Hot Hands flies along a faint
orange arc, lands as a 4.5 m fire at B Site with a red-ringed Q badge, and the
arc drops 3 s later.

Constant-size markers (2026-11-08): measured at 100 %, 300 % and 600 % in the
signed-in app on the same Pearl round 1, 0.5 s after the molly lands. The fire
grows with the map (51 px across at 100 %, 309 px at 600 %) while the Phoenix
tile stays 32 px and the Q badge 19 px, so the badge and arc sit on top of the
fire instead of being covered by tiles. At 100 % the 85 elements of the round
render identically to the previous commit.

Every ability (2026-11-08): the rebuilt Abyss bundle of 2026-11-02 attached
in the signed-in app; your Sova's round 1 Shock Bolt flies along its arc and
lands 29 m away at A Site as a 4 m blast, where before only a badge sat on
Sova.

VOD in the replay panel (2026-11-08): on the Abyss replay, paused at 60.06 s the
video stood 0.1 s from the barrier-drop sync; running at 1x it stayed within
0.05 s and at 2x within the 0.6 s tolerance; at 4x it waited; at round end it
paused with the replay. Measured with a timer in place of requestAnimationFrame,
which does not run in the hidden pane. A match not synced showed its note.

Smokes in the cones (2026-11-08): over 3136 sight lines across Abyss round 1, 768
ended exactly on a smoke's edge and none passed through a landed smoke or a
High Tide.

View cones (2026-11-08): on Abyss and Pearl replays each ray's reach varied from
12 to 421 map units with the walls in the way; about 3 ms per frame.

Player name sizes (2026-11-08): on the Abyss replay, names measured 13, 16, 20
and 26 px, centred under the tile; fixed stayed 20 px at 400 % zoom, grown 76 px.

Exact positions (2026-11-08): scrubbing Abyss round 1 from 62 s to 70 s in
100 ms steps, 640 samples, the only large step was Jett's 21 units per 100 ms,
which the raw track shows too. Tiles at 66 s matched the raw track within 2
units, the scrubber's 100 ms snap. Pairs closer than a tile stayed unmoved.
Callouts measured 15, 18, 21 and 28 px; fixed on zoom 28 px, grown 107 px; agent
tiles 22, 28 and 36 px.

Replay panel (2026-11-08): on the Abyss replay at 1600 x 1000, R1 showed
"attacker 0-0 +20.9 s" and its kills; View took the 8 cones off and on, Utility
the 7 abilities, Trails added 8 paths; My side off turned the map 180 degrees on
a defense round (R13); a kill row jumped to 2 s before it and a round cell to
its barrier.

Composer removed (2026-11-08): a new play shows no brief, Compose, Start blank
or assumptions; the replay flow and the Step tab work as before. The `plays`
table held no rows at the time, so no brief was lost.

Page layouts (2026-11-08): on the Abyss replay in the signed-in app at
1600 x 1000. Analyst listed 4 alive per team, the 2 dead as down, and 5 utility
rows by time left, the transport at the bottom. F opened Theatre (the map 1600
wide, no app header or rail), Esc left it. Study gave the guide 672 px and the
map 719 px, and a chapter made a step named after it. No console errors.

Canvas skins (2026-11-08): on the Abyss replay in the signed-in app, K
walked all six skins and wrapped, changing the backdrop, the map tint and the
toast; the menu lists the six with the active one checked and applies a pick;
a stored skin is applied on load; the map-control overlay repaints with the
skin; no console errors.

Walls (2026-11-08): the 0.3.0 Abyss bundle attached in the signed-in app;
round 1's High Tide had 4 of its 12 points at 62.6 s, all 12 from 64.5 s
along its curve from A Security through A Site, the ring at 97 %, 87 % and
17 % (78 s), and was gone after 81.3 s, when the wall closed.

Names (2026-11-08): on the same Pearl match in the signed-in app, all 10
players got their Riot names from Henrik (all 10 PUUIDs match, also checked
offline against a cached match); the toggle hid and restored the 10 names and
stored its state.

Notes (2026-11-09): on an Ascent replay in the signed-in app, the match's 6
review notes listed, the R3 note's dot and timestamp both went to R3 0:23. T in
R3's buy phase opened the editor at 4:31, R3; the saved row had 271 s and round
3. It was edited on the replay, read back on the review page and deleted there.
T also worked in Study and Theatre, G opened the tag picker, a match with no
review and one with no sync each named what was missing, and T on the review
page still opened its editor. No console errors.

Not yet verified: the phone layout, touch input and pinch zoom on a real
touch screen.
