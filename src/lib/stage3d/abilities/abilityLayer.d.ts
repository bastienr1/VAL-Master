/**
 * Types of the ability layer (`abilityLayer.js`, docs/plays-editor-v2.md §2.39). The layer is plain
 * JavaScript like the stage, because three ships no types of its own.
 */

import type { OpenAbilityPack } from '../abilityPack'
import type { StageLayer, StageLayerKit } from '../mapStage.js'
import type { RazeShape } from './razeShapes'
import type { SovaShape } from './sovaShapes'
import type { CloveShape } from './cloveShapes'
import type { CypherShape } from './cypherShapes'
import type { ReynaShape } from './reynaShapes'
import type { ChamberShape } from './chamberShapes'
import type { MeddleShape } from './meddleShapes'
import type { FadeShape } from './fadeShapes'
import type { OmenShape } from './omenShapes'
import type { PhoenixShape } from './phoenixShapes'
import type { KayoShape } from './kayoShapes'
import type { DeadlockShape } from './deadlockShapes'
import type { DevourShape } from './devourShapes'
import type { KilljoyShape } from './killjoyShapes'
import type { GekkoShape } from './gekkoShapes'
import type { HushShape } from './hushShapes'
import type { YoruShape } from './yoruShapes'
import type { SageShape } from './sageShapes'
import type { JettShape } from './jettShapes'
import type { BrimstoneShape } from './brimstoneShapes'
import type { NeonShape } from './neonShapes'
import type { TejoShape } from './tejoShapes'
import type { VetoShape } from './vetoShapes'
import type { SkyeShape } from './skyeShapes'
import type { MiksShape } from './miksShapes'
import type { VyseShape } from './vyseShapes'
import type { BreachShape } from './breachShapes'
import type { WaylayShape } from './waylayShapes'

/** A shape the layer draws: one of an agent's abilities. */
export type AbilityShape = RazeShape | SovaShape | CloveShape | CypherShape | ReynaShape | ChamberShape | MeddleShape | FadeShape | OmenShape | PhoenixShape | KayoShape | DeadlockShape | DevourShape | KilljoyShape | GekkoShape | HushShape | YoruShape | SageShape | JettShape | BrimstoneShape | NeonShape | TejoShape | VetoShape | SkyeShape | MiksShape | VyseShape | BreachShape | WaylayShape

/** The pack's models and textures the layer draws with, loaded once. */
export interface LayerAssets {
  /** The shapes' kinds this pack can draw (an older pack lacks the agents added after it). */
  kinds: ReadonlySet<AbilityShape['kind']>
  dispose(): void
}

/** What the layer draws this frame: the replay's time (ms) and the shapes to look at then. */
export interface LayerFrame {
  t: number
  shapes: readonly AbilityShape[]
}

export function loadLayerAssets(pack: OpenAbilityPack): Promise<LayerAssets>
export function abilityLayer(assets: LayerAssets, source: () => LayerFrame | null): (kit: StageLayerKit) => StageLayer
