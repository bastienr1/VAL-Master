/**
 * Sova's Recon Bolt as the game runs it (docs/plays-editor-v2.md §2.35). Every
 * figure is read from the game files (13.10): the actor
 * `GameObject_Hunter_Q_SonarBolt` (InitialPingDelay 0.7 s, DelayBetweenPings
 * 1.6 s), the tuning table `AbilityTuning_Hunter_Q_RevealBolt` (MaxPulses 2)
 * and each wave, `GameObject_Hunter_Q_SonarPing` (MaxSonarRadius 30 m,
 * SonarSpreadTime 1.875 s). The replays agree: the bolt's actor lives 2.3 s,
 * its waves start 0.7 s and 2.3 s after it lands and live 1.87 s, and a
 * player is shown to the other team for 1.0 s from the moment a wave reaches
 * them.
 *
 * Pure and free of imports, so `node --test` can run it.
 */

export const RECON = {
  /** MaxSonarRadius: how far a wave reaches, world cm. */
  radiusCm: 3000,
  /** InitialPingDelay: it lands, then the first wave goes out. */
  firstPingMs: 700,
  /** DelayBetweenPings. */
  pingGapMs: 1600,
  /** MaxPulses. */
  pulses: 2,
  /** SonarSpreadTime: a wave takes this long to reach its full radius. */
  spreadMs: 1875,
  /** How long a wave shows a player, measured in the replays. */
  revealMs: 1000,
} as const

/** A spent wave fades out over this long. */
export const RECON_FADE_MS = 500
/** A revealed player's mark fades out over this long after the game stops showing them. */
export const RECON_REVEAL_FADE_MS = 600
/** How long there is something to draw: the last wave out to its end, and its fade. */
export const RECON_SHOWN_MS = RECON.firstPingMs + (RECON.pulses - 1) * RECON.pingGapMs + RECON.spreadMs + RECON_FADE_MS

/** When wave `i` goes out, ms after the bolt lands. */
export const reconPingMs = (i: number): number => RECON.firstPingMs + i * RECON.pingGapMs

export interface ReconWave {
  index: number
  /** Ms since this wave went out. */
  age: number
  /** How far it has spread, 0…1 of its radius. */
  front: number
  /** 1 while it spreads, falling to 0 over its fade. */
  strength: number
}

/** The waves to draw `ageMs` after the bolt landed (the start of its replay actor), oldest first. */
export function reconWaves(ageMs: number): ReconWave[] {
  const waves: ReconWave[] = []
  if (!(ageMs >= 0)) return waves
  for (let i = 0; i < RECON.pulses; i++) {
    const age = ageMs - reconPingMs(i)
    if (age < 0 || age >= RECON.spreadMs + RECON_FADE_MS) continue
    const front = Math.min(1, age / RECON.spreadMs)
    const strength = age <= RECON.spreadMs ? 1 : 1 - (age - RECON.spreadMs) / RECON_FADE_MS
    waves.push({ index: i, age, front, strength })
  }
  return waves
}

/** Whether the bolt itself is still in the wall: its actor's life. */
export const reconBoltUp = (ageMs: number): boolean => ageMs >= 0 && ageMs < reconPingMs(RECON.pulses - 1)

/** How strongly a revealed player's mark shows `ms` after the reveal began: whole while the game shows them, then fading. */
export function revealStrength(ms: number): number {
  if (!(ms >= 0)) return 0
  if (ms <= RECON.revealMs) return 1
  return Math.max(0, 1 - (ms - RECON.revealMs) / RECON_REVEAL_FADE_MS)
}

/** True for Sova's Recon Bolt: the E of the agent the game files call Hunter. */
export function isReconBolt(agent: string, slot: string | null): boolean {
  return slot === 'Ability2' && agent.trim().toLowerCase() === 'sova'
}
