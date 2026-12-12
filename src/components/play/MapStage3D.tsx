/**
 * The 3D map under the Strategizer's canvas (docs/plays-editor-v2.md §2.36).
 *
 * Loads the map's pack from this device (`mapPacks.ts`), runs the 3D stage
 * (`mapStage.js`, three.js) on a canvas filling the map's box, and hands the
 * page a `FloorLayer` that lays the Strategizer's svg on the stage's floor
 * (`floorOverlay.ts`): the canvas keeps its zoom, pan, tools and replay, and
 * the stage frames the same part of the map at the angle picked here.
 *
 * The bar in the map's top-right corner is the test page's panel: the 2D / 3D
 * switch, the views (Map, Isometric, 3D and the slider between them), the four
 * board angles with their 45° turn, and under the gear every look switch (board
 * look, sky light, time of day, sun strength, walls sliced, town, water, AO, GI,
 * blur). Right-drag turns and tilts the free views round the point pressed (a
 * player's token, or the map's surface under the pointer); a double-click or C
 * glides the view onto that point, and the lens focuses on it (else on the ground
 * at the view's centre). Left out on purpose:
 * the page's own replay (pawns at height, aim beams, its round picker and
 * timeline): the Strategizer's replay mode draws its players on this floor.
 *
 * Loaded lazily (three.js stays out of the 2D pages). Kept mounted, paused,
 * while the page is on 2D, so switching back is instant.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Box, Loader2, RotateCcw, RotateCw, Settings2 } from 'lucide-react'
import { openMapPack } from '../../lib/stage3d/mapPacks'
import { abilityPackVersion, onAbilityPackChange, openAbilityPack } from '../../lib/stage3d/abilityPack'
import { abilityLayer, loadLayerAssets, type AbilityShape, type LayerFrame } from '../../lib/stage3d/abilities/abilityLayer.js'
import {
  BOARD_STEP,
  BOARDS,
  boardSpin,
  createMapStage,
  type BoardKey,
  type MapStage,
  type StagePack,
  type StagePivot,
  type StageSettings,
} from '../../lib/stage3d/mapStage.js'
import {
  floorUnder,
  followOf,
  imageToStage,
  invert3,
  liftMatrix,
  liftVars,
  overlayFor,
  stageToView,
  viewToStage,
  type CanvasGeometry,
  type Homography,
} from '../../lib/stage3d/floorOverlay'
import type { FloorLayer } from '../../lib/stage3d/floorLayer'
import { floorAlong } from '../../lib/stage3d/zoneMesh'
import { zoneLayer, type StageZone } from '../../lib/stage3d/zoneLayer.js'
import type { Point, ViewRect } from '../../lib/playScene'
import type { GameMap } from '../../lib/gameContent'

const LOOK_KEY = 'plays.3d.look'
const PANEL_KEY = 'plays.3d.panel'
const NO_ZONES: readonly StageZone[] = []
/** How far over and under the middle of the walked floors a line of sight is followed to the floor it meets (m). */
const GROUND_REACH = 12

interface SavedLook {
  settings?: Partial<StageSettings>
  board?: BoardKey | null
  view?: number
  /** How far the boards are turned (degrees, in 45° steps). */
  spin?: number
}

function readLook(): SavedLook {
  try {
    const raw = localStorage.getItem(LOOK_KEY)
    return raw ? (JSON.parse(raw) as SavedLook) : {}
  } catch {
    return {}
  }
}

const loadImage = (blob: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('A picture in the map pack could not be read.'))
    }
    img.src = url
  })

/** The page's labels, word for word. */
function sliceText(v: number): string {
  if (v >= 10.45) return 'nothing: the whole level, roofs on'
  if (v >= 9.95) return 'nowhere: whole walls, roofs off'
  return `${(2.2 + v).toFixed(1)} to ${(3.2 + v).toFixed(1)} m above the floor`
}
function sunText(h: number, gameHour: number): string {
  const e = Math.round(62 * Math.sin((Math.PI * (h - 6)) / 14))
  const hh = Math.floor(h)
  const mm = Math.round((h - hh) * 60) % 60
  return `${hh}:${String(mm).padStart(2, '0')}, sun ${Math.max(e, 0)}° up${Math.abs(h - gameHour) < 0.06 ? ", the game's sun" : ''}`
}
const pct = (v: number) => `${Math.round(v * 100)}%`

/** Inputs, text areas, selects and editable text keep their keys (as the page's own shortcuts do). */
const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLInputElement ||
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement && target.isContentEditable)

/** A symbol's anchor on the canvas's flat layer (view units), from the element pressed up to `box`: a player's token, a marker. */
function anchorUnder(target: EventTarget | null, box: Element): [number, number] | null {
  for (let el = target instanceof Element ? target : null; el && el !== box; el = el.parentElement) {
    const style = (el as HTMLElement | SVGElement).style
    if (!style) continue
    const ax = parseFloat(style.getPropertyValue('--ax'))
    const ay = parseFloat(style.getPropertyValue('--ay'))
    if (Number.isFinite(ax) && Number.isFinite(ay)) return [ax, ay]
  }
  return null
}

export interface MapStage3DProps {
  map: GameMap
  /** False while the page shows 2D: the stage pauses and hands no floor. */
  active: boolean
  /** The floor the canvas lies on; null until the stage has compiled, and while 2D. */
  onFloor(floor: FloorLayer | null): void
  /** The 2D / 3D switch's other half. */
  onLeave(): void
  /** In Theatre the bar drops under Theatre's own. */
  theatre?: boolean
  /** A double-click on the map centres the view on the point (the select tool, a playing replay): not while drawing. */
  frameOnDoubleClick?: boolean
  /**
   * The replay's abilities to draw with the game's models (§2.39): the shapes, and the replay's time
   * (ms) read each frame. Null outside the replay view.
   */
  abilities?: { shapes: readonly AbilityShape[]; time(): number } | null
  /**
   * Which shapes' kinds the ability layer draws (the abilities pack is on this device and the stage is up;
   * an older pack lacks the agents added after it), or null while it draws none.
   */
  onAbilities?(kinds: ReadonlySet<string> | null): void
}

export default function MapStage3D({
  map,
  active,
  onFloor,
  onLeave,
  theatre = false,
  frameOnDoubleClick = true,
  abilities = null,
  onAbilities,
}: MapStage3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<MapStage | null>(null)
  const [stage, setStage] = useState<MapStage | null>(null)
  const [status, setStatus] = useState<string | null>('Opening the 3D map…')
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [saved] = useState(readLook)
  const [look, setLook] = useState<StageSettings | null>(null)
  const [pose, setPose] = useState<{ view: number; board: BoardKey | null; turned: boolean; spin: number }>({
    view: saved.view ?? 0,
    board: saved.board === undefined ? 'd' : saved.board,
    turned: false,
    spin: boardSpin(saved.spin),
  })
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) === 'open')
  const [fps, setFps] = useState(0)

  // What the canvas shows, its two svgs, and the overlay's inverse: read by the floor's callbacks between renders.
  const viewRef = useRef<{ box: ViewRect; g: CanvasGeometry } | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const liftRef = useRef<SVGSVGElement | null>(null)
  const inverseRef = useRef<{ matrix: Homography; inverse: Homography; width: number; height: number } | null>(null)
  const cssRef = useRef('')
  // The flat layer's last matrix, as custom properties and as one key to compare frames by.
  const varsRef = useRef<{ key: string; vars: [string, string][] } | null>(null)
  const liftedRef = useRef('')
  // The canvas's pan, for the stage to move the view when it turns round a pivot or glides onto a point.
  const steerRef = useRef<((x: number, y: number, commit: boolean) => void) | null>(null)
  const transform = map.transform

  // ── The stage ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let built: MapStage | null = null
    const urls: string[] = []
    // A new map is a new stage: the page keys this component by the map's name.
    ;(async () => {
      const pack = await openMapPack(map.name)
      if (!pack) throw new Error(`There is no 3D map of ${map.name} on this device: Settings → 3D packs.`)
      const t = pack.header.scene.transform
      if (
        transform &&
        (Math.abs(t.xMultiplier - transform.xMultiplier) > 1e-9 ||
          Math.abs(t.yMultiplier - transform.yMultiplier) > 1e-9 ||
          Math.abs(t.xScalarToAdd - transform.xScalarToAdd) > 1e-6 ||
          Math.abs(t.yScalarToAdd - transform.yScalarToAdd) > 1e-6)
      ) {
        throw new Error(`This 3D map's placement differs from the app's ${map.name}: make the pack again.`)
      }
      setStatus(`Reading the 3D map (${Math.round(pack.info.size / 1e6)} MB)…`)
      const names = ['position', 'uv', 'color1', 'color2', 'normal', 'layers', 'index', 'cut', 'ground', 'solid'] as const
      const parts = await Promise.all(names.map(n => pack.bytes(n)))
      const part = (n: (typeof names)[number]) => parts[names.indexOf(n)]
      const pictures = await Promise.all((['lit', 'albedo', 'big', 'small'] as const).map(n => loadImage(pack.blob(n))))
      for (const img of pictures) urls.push(img.src)
      if (cancelled) return
      const stagePack: StagePack = {
        scene: pack.header.scene,
        arrays: {
          position: new Float32Array(part('position')),
          uv: new Float32Array(part('uv')),
          color1: new Uint8Array(part('color1')),
          color2: new Uint8Array(part('color2')),
          normal: new Int8Array(part('normal')),
          layers: new Uint16Array(part('layers')),
          index: new Uint32Array(part('index')),
          cut: new Float32Array(part('cut')),
          ground: new Float32Array(part('ground')),
          solid: new Uint8Array(part('solid')),
        },
        images: { lit: pictures[0], albedo: pictures[1], big: pictures[2], small: pictures[3] },
      }
      built = await createMapStage(canvas, stagePack, {
        settings: saved.settings,
        board: saved.board === undefined ? 'd' : saved.board,
        view: saved.view,
        spin: saved.spin,
        onStatus: text => !cancelled && setStatus(text),
        onError: e => !cancelled && setError(e instanceof Error ? e.message : String(e)),
      })
      if (cancelled) {
        built.dispose()
        return
      }
      stageRef.current = built
      setStage(built)
      setLook({ ...built.settings })
      await built.ready
      if (cancelled) return
      for (const url of urls) URL.revokeObjectURL(url)
      urls.length = 0
      setStatus(null)
      setReady(true)
    })().catch(e => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : String(e))
        setStatus(null)
      }
    })
    return () => {
      cancelled = true
      for (const url of urls) URL.revokeObjectURL(url)
      stageRef.current = null
      setStage(null)
      built?.dispose()
    }
  }, [map.name, transform, saved])

  // Paused while the page shows 2D.
  useEffect(() => {
    if (!stage) return
    if (active) stage.resume()
    else stage.pause()
  }, [stage, active])

  // The stage's canvas follows the map box's size.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !stage) return
    const observer = new ResizeObserver(() => stage.resize())
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [stage])

  // The stage moves the view through the canvas: metres to the canvas's view point, then its own pan.
  useEffect(() => {
    if (!stage || !transform) return
    stage.steer((x, y, done) => {
      const shown = viewRef.current
      const centreOn = steerRef.current
      if (!shown || !centreOn) return false
      const [vx, vy] = stageToView(transform, shown.g, x, y)
      centreOn(vx, vy, done)
      return true
    })
    return () => stage.steer(null)
  }, [stage, transform])

  // ── The abilities (§2.39) ────────────────────────────────────────────────
  // With the abilities pack on this device, the replay's abilities are drawn by the stage with the game's
  // own models, at their heights; the page then leaves their 2D symbols off the floor. Read each frame.
  const abilitiesRef = useRef(abilities)
  const onAbilitiesRef = useRef(onAbilities)
  useEffect(() => {
    abilitiesRef.current = abilities
    onAbilitiesRef.current = onAbilities
  })
  const abilityPack = useSyncExternalStore(onAbilityPackChange, abilityPackVersion)
  useEffect(() => {
    if (!stage) return
    let cancelled = false
    let remove: (() => void) | null = null
    let assets: { dispose(): void } | null = null
    const source = (): LayerFrame | null => {
      const now = abilitiesRef.current
      return now ? { t: now.time(), shapes: now.shapes } : null
    }
    ;(async () => {
      const pack = await openAbilityPack()
      if (!pack || cancelled) return
      const loaded = await loadLayerAssets(pack)
      if (cancelled) {
        loaded.dispose()
        return
      }
      assets = loaded
      remove = stage.addLayer(abilityLayer(loaded, source))
      onAbilitiesRef.current?.(loaded.kinds)
    })().catch(e => {
      // Without a usable pack the abilities stay the 2D symbols on the floor.
      console.warn('The abilities pack could not be used:', e)
    })
    return () => {
      cancelled = true
      if (remove) onAbilitiesRef.current?.(null)
      remove?.()
      assets?.dispose()
    }
  }, [stage, abilityPack])

  // ── The callout grids (§2.40) ────────────────────────────────────────────
  // The canvas hands the picked callouts over (`floor.zones`), and the stage lays their grids on the map's own floor.
  const zonesRef = useRef<readonly StageZone[]>(NO_ZONES)
  useEffect(() => (stage ? stage.addLayer(zoneLayer(() => zonesRef.current)) : undefined), [stage])

  // ── The floor ─────────────────────────────────────────────────────────────
  // Each frame, once the camera is placed: the svg laid on the floor, and the flat layer's symbols moved to their floor spots.
  useEffect(() => {
    if (!stage || !transform) return
    return stage.onFrame(() => {
      const shown = viewRef.current
      const svg = svgRef.current
      if (!shown || !svg) return
      const [w, h] = stage.size()
      const o = overlayFor(transform, shown.g, shown.box, w, h, (x, y) => stage.project(x, y, stage.floor))
      if (!o) return
      const inverse = invert3(o.matrix)
      inverseRef.current = inverse ? { matrix: o.matrix, inverse, width: w, height: h } : null
      if (o.css !== cssRef.current) {
        svg.style.transformOrigin = '0 0'
        svg.style.transform = o.css
        cssRef.current = o.css
      }
      const lift = liftMatrix(o.matrix, shown.box, w, h)
      if (lift) {
        const vars = liftVars(lift)
        const key = vars.map(([, v]) => v).join(',')
        if (key !== varsRef.current?.key) varsRef.current = { key, vars }
        const flat = liftRef.current
        if (flat && liftedRef.current !== key) {
          for (const [name, value] of vars) flat.style.setProperty(name, value)
          liftedRef.current = key
        }
      }
    })
  }, [stage, transform])

  const floor = useMemo<FloorLayer>(
    () => ({
      toView(clientX: number, clientY: number): Point | null {
        const overlay = inverseRef.current
        const shown = viewRef.current
        const canvas = canvasRef.current
        if (!overlay || !shown || !canvas) return null
        const rect = canvas.getBoundingClientRect()
        // The whole floor takes presses (the canvas's catcher); the sky over the horizon none.
        const p = floorUnder(overlay.matrix, overlay.inverse, overlay.width, overlay.height, clientX - rect.left, clientY - rect.top)
        if (!p || !(rect.width > 0 && rect.height > 0)) return null
        return [shown.box.x + (p[0] / rect.width) * shown.box.w, shown.box.y + (p[1] / rect.height) * shown.box.h]
      },
      toGround(clientX: number, clientY: number) {
        const current = stageRef.current
        const shown = viewRef.current
        const canvas = canvasRef.current
        if (!current || !shown || !canvas || !transform) return null
        const rect = canvas.getBoundingClientRect()
        const [w, h] = current.size()
        // Where the line of sight passes a height: that height's own overlay, read backwards.
        const at = (z: number): Point | null => {
          const o = overlayFor(transform, shown.g, shown.box, w, h, (x, y) => current.project(x, y, z))
          const inverse = o && invert3(o.matrix)
          const p = inverse && floorUnder(o.matrix, inverse, w, h, clientX - rect.left, clientY - rect.top)
          return p ? viewToStage(transform, shown.g, shown.box.x + (p[0] / w) * shown.box.w, shown.box.y + (p[1] / h) * shown.box.h) : null
        }
        const [high, low] = [current.floor + GROUND_REACH, current.floor - GROUND_REACH]
        const [from, to] = [at(high), at(low)]
        const hit = from && to && floorAlong(from, to, high, low, current.surface)
        const spot = hit?.at ?? at(current.floor)
        return spot ? { at: stageToView(transform, shown.g, spot[0], spot[1]), height: hit?.height ?? null } : null
      },
      zones(marks) {
        zonesRef.current =
          marks && transform
            ? marks.map(m => ({
                key: m.callout,
                loops: m.loops.map(loop => loop.map(([u, v]) => imageToStage(transform, u, v))),
                rooms: m.rooms.map(([outline, low, top]) => [outline.map(([u, v]) => imageToStage(transform, u, v)), low, top]),
                color: m.color,
                look: m.look,
              }))
            : NO_ZONES
      },
      onView(box: ViewRect, g: CanvasGeometry) {
        viewRef.current = { box: { ...box }, g }
        const current = stageRef.current
        if (current && transform) current.follow(followOf(transform, g, box))
      },
      svg(element: SVGSVGElement | null) {
        const before = svgRef.current
        if (before && before !== element) {
          before.style.transform = ''
          before.style.transformOrigin = ''
        }
        svgRef.current = element
        cssRef.current = ''
      },
      lift(element: SVGSVGElement | null) {
        liftRef.current = element
        liftedRef.current = ''
        // At once, from the last frame: a still stage may not draw another soon.
        const last = varsRef.current
        if (element && last) {
          for (const [name, value] of last.vars) element.style.setProperty(name, value)
          liftedRef.current = last.key
        }
      },
      steer(centreOn) {
        steerRef.current = centreOn
      },
    }),
    [transform],
  )
  const live = active && ready && !error
  useEffect(() => {
    onFloor(live ? floor : null)
  }, [live, floor, onFloor])
  // Leaving: the canvas stands flat again.
  useEffect(() => () => onFloor(null), [onFloor])

  // ── Turning: a right-drag on the map, in the free views, round the point pressed ──
  // The pivot is what the press is on: a player's token (players are not 3D yet: the token's spot at the
  // floor's height, the lens on the ground under it), else the map's surface under the pointer, else none
  // (round the view's centre, as before). A double-click, or C over the map, glides the view onto it.
  const frameOnDoubleClickRef = useRef(frameOnDoubleClick)
  useEffect(() => {
    frameOnDoubleClickRef.current = frameOnDoubleClick
  })
  useEffect(() => {
    const box = canvasRef.current?.parentElement
    const canvas = canvasRef.current
    if (!box || !canvas || !stage || !live) return
    const pivotUnder = (clientX: number, clientY: number, target: EventTarget | null): StagePivot | null => {
      const shown = viewRef.current
      const anchor = anchorUnder(target, box)
      if (anchor && shown && transform) {
        const [x, y] = viewToStage(transform, shown.g, anchor[0], anchor[1])
        return { at: [x, y, stage.floor], focus: [x, y, stage.ground(x, y) ?? stage.floor] }
      }
      const rect = canvas.getBoundingClientRect()
      const at = stage.pick(clientX - rect.left, clientY - rect.top)
      return at ? { at } : null
    }
    let last: Point | null = null
    let about: StagePivot | null = null
    const move = (e: PointerEvent) => {
      if (!last) return
      stage.turn(e.clientX - last[0], e.clientY - last[1], about?.at)
      last = [e.clientX, e.clientY]
    }
    const up = () => {
      if (last) stage.settle()
      last = null
      about = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setPose(p => ({ ...p, turned: stage.pose().turned }))
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 2) return
      // Before the canvas sees it: a right press is the stage's, never an edit.
      e.stopPropagation()
      e.preventDefault()
      if (stage.pose().board) return
      about = pivotUnder(e.clientX, e.clientY, e.target)
      stage.setPivot(about)
      last = [e.clientX, e.clientY]
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    }
    const menu = (e: MouseEvent) => e.preventDefault()
    const frame = (e: MouseEvent) => {
      if (!frameOnDoubleClickRef.current) return
      const at = pivotUnder(e.clientX, e.clientY, e.target)
      if (at) stage.frameOn(at)
    }
    // C frames what is under the pointer, wherever it was last over the map.
    let pointer: Point | null = null
    const hover = (e: PointerEvent) => {
      pointer = [e.clientX, e.clientY]
    }
    const leave = () => {
      pointer = null
    }
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return
      if (e.key.toLowerCase() !== 'c' || !pointer) return
      const at = pivotUnder(pointer[0], pointer[1], document.elementFromPoint(pointer[0], pointer[1]))
      if (!at) return
      e.preventDefault()
      stage.frameOn(at)
    }
    box.addEventListener('pointerdown', down, true)
    box.addEventListener('contextmenu', menu)
    box.addEventListener('dblclick', frame)
    box.addEventListener('pointermove', hover)
    box.addEventListener('pointerleave', leave)
    window.addEventListener('keydown', key)
    return () => {
      up()
      box.removeEventListener('pointerdown', down, true)
      box.removeEventListener('contextmenu', menu)
      box.removeEventListener('dblclick', frame)
      box.removeEventListener('pointermove', hover)
      box.removeEventListener('pointerleave', leave)
      window.removeEventListener('keydown', key)
    }
  }, [stage, live, transform])

  // The fps line, once a second while the panel is open.
  useEffect(() => {
    if (!stage || !panelOpen || !live) return
    const id = window.setInterval(() => setFps(stage.fps()), 1000)
    return () => window.clearInterval(id)
  }, [stage, panelOpen, live])

  // ── The panel ─────────────────────────────────────────────────────────────
  const saveLook = (next: SavedLook) => {
    const current = readLook()
    localStorage.setItem(LOOK_KEY, JSON.stringify({ ...current, ...next }))
  }
  const set = (partial: Partial<StageSettings>) => {
    if (!stage) return
    stage.set(partial)
    const next = { ...stage.settings }
    setLook(next)
    saveLook({ settings: next })
  }
  const goTo = (v: number) => {
    stage?.goTo(v)
    setPose(p => ({ ...p, view: v, board: null, turned: false }))
    saveLook({ view: v, board: null })
  }
  const setBoard = (key: BoardKey) => {
    stage?.setBoard(key)
    setPose(p => ({ ...p, board: key, turned: false }))
    saveLook({ board: key })
  }
  /** Turns the board on the table: +1 a step anticlockwise, -1 clockwise; the turn is kept with the board. */
  const turnBoard = (steps: number) => {
    if (!stage || !stage.pose().board) return
    const spin = stage.turnBoard(steps)
    setPose(p => ({ ...p, spin }))
    saveLook({ spin })
  }
  const turnBoardRef = useRef(turnBoard)
  useEffect(() => {
    turnBoardRef.current = turnBoard
  })
  // [ and ] turn the board, while the 3D map is up.
  useEffect(() => {
    if (!live) return
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return
      if (e.key !== '[' && e.key !== ']') return
      e.preventDefault()
      turnBoardRef.current(e.key === '[' ? 1 : -1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [live])
  const blend = (v: number) => {
    stage?.setBlend(v)
    setPose(p => ({ ...p, view: v, board: null, turned: false }))
    saveLook({ view: v, board: null })
  }
  const togglePanel = () => {
    localStorage.setItem(PANEL_KEY, panelOpen ? 'closed' : 'open')
    setPanelOpen(!panelOpen)
  }

  const chip = 'h-7 px-2 rounded-md text-[11px] font-semibold transition-colors'
  const on = 'bg-val-cyan text-bg-primary'
  const off = 'text-text-secondary hover:text-val-cyan'
  const viewOn = (v: number) => !pose.board && !pose.turned && Math.abs(pose.view - v) < 0.02
  const row = 'flex items-center gap-2 text-[11px] text-text-secondary'
  const range = 'w-full accent-val-cyan'
  const boxStyle: CSSProperties = { visibility: active ? 'visible' : 'hidden' }

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full block"
        style={boxStyle}
        aria-label={`${map.name} in 3D`}
      />

      {active && (
        <div className={`absolute right-2 ${theatre ? 'top-16' : 'top-2'} z-20 flex flex-col items-end gap-1.5 pointer-events-none`}>
          <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-bg-elevated bg-bg-secondary/90 p-0.5 backdrop-blur-sm">
            <div role="group" aria-label="2D or 3D" className="flex">
              <button type="button" className={`${chip} ${off}`} onClick={onLeave} title="The flat map">
                2D
              </button>
              <button type="button" className={`${chip} ${on}`} aria-pressed title="The 3D map">
                3D
              </button>
            </div>
            {stage && (
              <>
                <span className="mx-0.5 h-5 w-px bg-bg-elevated" aria-hidden="true" />
                <div role="group" aria-label="View" className="flex">
                  {(['Map', 'Isometric', '3D'] as const).map((name, v) => (
                    <button key={name} type="button" className={`${chip} ${viewOn(v) ? on : off}`} onClick={() => goTo(v)}>
                      {name}
                    </button>
                  ))}
                </div>
                <span className="mx-0.5 h-5 w-px bg-bg-elevated" aria-hidden="true" />
                <div role="group" aria-label="Fixed board angle" className="flex">
                  {(Object.keys(BOARDS) as BoardKey[]).map(key => (
                    <button
                      key={key}
                      type="button"
                      className={`${chip} w-7 px-0 ${pose.board === key ? on : off}`}
                      title={`Board ${key.toUpperCase()}: ${BOARDS[key].name}`}
                      onClick={() => setBoard(key)}
                    >
                      {key.toUpperCase()}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="Turn the board" className="flex">
                  <button
                    type="button"
                    className={`${chip} w-7 px-0 ${off} disabled:opacity-35 disabled:hover:text-text-secondary`}
                    onClick={() => turnBoard(1)}
                    disabled={!pose.board}
                    title={pose.board ? `Turn the board ${BOARD_STEP}° anticlockwise ([)` : 'Pick a board angle to turn it; right-drag turns the free views'}
                    aria-label={`Turn the board ${BOARD_STEP}° anticlockwise`}
                  >
                    <RotateCcw className="mx-auto w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className={`${chip} w-7 px-0 ${off} disabled:opacity-35 disabled:hover:text-text-secondary`}
                    onClick={() => turnBoard(-1)}
                    disabled={!pose.board}
                    title={pose.board ? `Turn the board ${BOARD_STEP}° clockwise (])` : 'Pick a board angle to turn it; right-drag turns the free views'}
                    aria-label={`Turn the board ${BOARD_STEP}° clockwise`}
                  >
                    <RotateCw className="mx-auto w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  className={`${chip} ${panelOpen ? 'text-val-cyan' : off}`}
                  onClick={togglePanel}
                  aria-expanded={panelOpen}
                  title="The 3D look"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          {(status || error) && (
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-md border border-bg-elevated bg-bg-primary/90 px-2 py-1 text-[11px] text-text-secondary max-w-[320px]">
              {error ? (
                <span className="text-val-yellow">{error}</span>
              ) : (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-val-cyan" />
                  {status}
                </>
              )}
            </div>
          )}

          {stage && look && panelOpen && (
            <div className="pointer-events-auto w-[300px] max-h-[calc(100vh-200px)] overflow-y-auto rounded-xl border border-bg-elevated bg-bg-secondary/95 p-3 space-y-2.5 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                  <Box className="w-3.5 h-3.5 text-val-cyan" />
                  {map.name} in 3D
                </span>
                <span className="font-stats text-[10px] text-text-muted tabular-nums">
                  {stage.backend} · {fps ? `${Math.round(fps)} fps` : '…'}
                </span>
              </div>
              <label className="block space-y-1">
                <span className={row}>From map to 3D</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.001}
                  value={pose.board ? 0 : pose.view}
                  onChange={e => blend(+e.target.value)}
                  className={range}
                  aria-label="From map to 3D"
                />
              </label>
              {pose.board && (
                <p className="text-[11px] text-text-muted">
                  Board {pose.board.toUpperCase()}: {BOARDS[pose.board].name}
                  {pose.spin ? `, turned ${pose.spin > 180 ? `${360 - pose.spin}° clockwise` : `${pose.spin}° anticlockwise`}` : ''}
                </p>
              )}
              <label className={row}>
                <input type="checkbox" checked={look.board} onChange={e => set({ board: e.target.checked })} />
                Board look: a model's light and lens
              </label>
              <label className={row}>
                <input type="checkbox" checked={look.skylight} onChange={e => set({ skylight: e.target.checked })} />
                Sky light: sun shadows and a blue sky
              </label>
              <label className="block space-y-1">
                <span className={row}>
                  Time of day <span className="text-text-primary">{sunText(look.sunTime, stage.gameHour)}</span>
                </span>
                <input type="range" min={6} max={20} step={0.05} value={look.sunTime} onChange={e => set({ sunTime: +e.target.value })} className={range} />
              </label>
              <label className="block space-y-1">
                <span className={row}>
                  Sun strength <span className="text-text-primary">{pct(look.sunStrength)}</span>
                </span>
                <input type="range" min={0} max={2} step={0.05} value={look.sunStrength} onChange={e => set({ sunStrength: +e.target.value })} className={range} />
              </label>
              <label className="block space-y-1">
                <span className={row}>
                  Walls sliced <span className="text-text-primary">{sliceText(look.slice)}</span>
                </span>
                <input type="range" min={-1.5} max={10.5} step={0.5} value={look.slice} onChange={e => set({ slice: +e.target.value })} className={range} />
              </label>
              <label className={row}>
                <input type="checkbox" checked={look.town} onChange={e => set({ town: e.target.checked })} />
                Show the town around at full height
              </label>
              <label className={row} title={stage && !stage.sea ? 'This map has no sea' : undefined}>
                <input
                  type="checkbox"
                  checked={look.water && stage?.sea !== false}
                  disabled={stage?.sea === false}
                  onChange={e => set({ water: e.target.checked })}
                />
                Water around the map
              </label>
              <div className="space-y-1">
                <label className={row}>
                  <input type="checkbox" checked={look.ao} onChange={e => set({ ao: e.target.checked })} />
                  Ambient occlusion (GTAO) <span className="text-text-primary">{pct(look.aoAmount)}</span>
                </label>
                <input type="range" min={0} max={1.5} step={0.05} value={look.aoAmount} onChange={e => set({ aoAmount: +e.target.value })} className={range} aria-label="Ambient occlusion strength" />
              </div>
              <div className="space-y-1">
                <label className={row}>
                  <input type="checkbox" checked={look.gi} onChange={e => set({ gi: e.target.checked })} />
                  Global illumination (SSGI) <span className="text-text-primary">{pct(look.giAmount)}</span>
                </label>
                <input type="range" min={0} max={2} step={0.05} value={look.giAmount} onChange={e => set({ giAmount: +e.target.value })} className={range} aria-label="Global illumination strength" />
              </div>
              <div className="space-y-1">
                <label className={row}>
                  Blur
                  <select
                    value={look.blur}
                    onChange={e => set({ blur: e.target.value as StageSettings['blur'] })}
                    className="min-w-0 flex-1 rounded-md border border-bg-elevated bg-bg-elevated px-1.5 py-0.5 text-[11px] text-text-primary"
                    title="Depth of field focuses on the pivot (the point you turned round or framed), else on the ground under the view's centre"
                  >
                    <option value="dof">Depth of field: at the pivot</option>
                    <option value="band">Tilt-shift band (the proof's finish)</option>
                    <option value="off">None</option>
                  </select>
                  <span className="text-text-primary">{pct(look.blurAmount)}</span>
                </label>
                <input type="range" min={0} max={2} step={0.05} value={look.blurAmount} onChange={e => set({ blurAmount: +e.target.value })} className={range} aria-label="Blur strength" />
              </div>
              <p className="text-[11px] text-text-muted">
                Right-drag turns and tilts the Map, Isometric and 3D views round the point you press (a player, or the map under the pointer);
                double-click or C glides the view onto it. A board angle turns in {BOARD_STEP}° steps (the turn buttons, or [ and ]). The drawings lie
                at the middle height of the floors ({stage.floor.toFixed(1)} m).
              </p>
            </div>
          )}
        </div>
      )}
    </>
  )
}
