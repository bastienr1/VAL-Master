/**
 * Sova's Recon Bolt on the plays board (docs/plays-editor-v2.md §2.34): its
 * two sonar waves sweeping out from where it stuck, as the game shows them.
 * Each wave spreads to 30 m over 1.875 s and lights only what the bolt can
 * see: `sight` is its line of sight, cut by the map's walls. Behind the front
 * the ground carries the game's scan lines, brightest right behind it; the
 * walls the wave has reached glow along their edge. Drawn about the origin,
 * inside the ability's own `<g>`.
 */

import { RECON, reconBoltUp, reconWaves } from '../lib/reconBolt'

interface ReconScanProps {
  /** Unique on the page: the ability's element id. */
  id: string
  /** The reach, viewBox units (the ability's own `r`). */
  r: number
  /** Ms since it stuck (its replay actor's start). */
  age: number
  /** Its line of sight about the origin, viewBox units, out to `r` at most; null: the whole disc. */
  sight: ReadonlyArray<readonly [number, number]> | null
  /** Thrown by the other team: the game draws its scan red. */
  enemy: boolean
  /** ViewBox units per screen pixel, for line widths. */
  k: number
}

/** The game's scan colour (image of the sonar lines on walls), and its red for an enemy's. */
const ALLY = { ink: '#3FD9FF', hot: '#E6FBFF' }
const ENEMY = { ink: '#FF4B5C', hot: '#FFE3E6' }
/** The scan lines' spacing on the ground, world m. */
const GRID_M = 1.2
/** How deep the bright band behind the front is, world m. */
const BAND_M = 5

/** Two wall points further apart than this, world m, are a shadow's edge, not a wall. */
const WALL_GAP_M = 4

/**
 * The walls in a line of sight: the edges between two neighbouring rays that
 * both stopped short of the reach, close together. An edge where a ray slips
 * past a corner is the edge of a shadow, and stays dark.
 */
function wallPath(sight: ReadonlyArray<readonly [number, number]>, r: number, gap: number): string {
  const hit = sight.map(([x, y]) => Math.hypot(x, y) < r * 0.995)
  const parts: string[] = []
  for (let i = 0; i < sight.length; i++) {
    const j = (i + 1) % sight.length
    const [ax, ay] = sight[i]
    const [bx, by] = sight[j]
    if (hit[i] && hit[j] && Math.hypot(bx - ax, by - ay) <= gap) parts.push(`M${ax.toFixed(1)} ${ay.toFixed(1)}L${bx.toFixed(1)} ${by.toFixed(1)}`)
  }
  return parts.join('')
}

const points = (polygon: ReadonlyArray<readonly [number, number]>) => polygon.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

export function ReconScan({ id, r, age, sight, enemy, k }: ReconScanProps) {
  const { ink, hot } = enemy ? ENEMY : ALLY
  const key = id.replace(/[^A-Za-z0-9_-]/g, '_')
  const m = r / (RECON.radiusCm / 100)
  const cell = GRID_M * m
  const waves = reconWaves(age)
  const boltUp = reconBoltUp(age)
  const sightId = `recon-sight-${key}`
  const gridId = `recon-grid-${key}`
  // The bolt pulses as each wave leaves it.
  const walls = sight ? wallPath(sight, r, WALL_GAP_M * m) : ''
  const kick = waves.length ? Math.max(0, 1 - waves[waves.length - 1].age / 350) : 0

  return (
    <g pointerEvents="none">
      <defs>
        {sight && (
          <clipPath id={sightId}>
            <polygon points={points(sight)} />
          </clipPath>
        )}
        <pattern id={gridId} width={cell} height={cell} patternUnits="userSpaceOnUse">
          <path d={`M ${cell} 0 L 0 0 0 ${cell}`} fill="none" stroke={ink} strokeWidth={Math.max(0.6 * k, cell * 0.06)} />
        </pattern>
        {waves.map(wave => {
          const reach = Math.max(r * wave.front, 0.001)
          const inner = Math.max(0, 1 - (BAND_M * m) / reach)
          return (
            <g key={wave.index}>
              <radialGradient id={`${gridId}-band-${wave.index}`} gradientUnits="userSpaceOnUse" cx={0} cy={0} r={reach}>
                <stop offset={0} stopColor="#fff" stopOpacity={0.12} />
                <stop offset={inner} stopColor="#fff" stopOpacity={0.22} />
                <stop offset={1} stopColor="#fff" stopOpacity={1} />
              </radialGradient>
              <mask id={`${gridId}-mask-${wave.index}`} maskUnits="userSpaceOnUse" x={-reach} y={-reach} width={reach * 2} height={reach * 2}>
                <circle r={reach} fill={`url(#${gridId}-band-${wave.index})`} />
              </mask>
              <clipPath id={`${gridId}-disc-${wave.index}`}>
                <circle r={reach} />
              </clipPath>
            </g>
          )
        })}
      </defs>

      {waves.map(wave => {
        const reach = r * wave.front
        return (
          <g key={wave.index} opacity={wave.strength}>
            <g clipPath={sight ? `url(#${sightId})` : undefined}>
              {/* The ground it has swept, the scan lines on it, and its front. */}
              <circle r={reach} fill={ink} fillOpacity={0.08} />
              <circle r={reach} fill={`url(#${gridId})`} mask={`url(#${gridId}-mask-${wave.index})`} opacity={0.85} />
              <circle r={reach} fill="none" stroke={ink} strokeOpacity={0.55} strokeWidth={5 * k} />
              <circle r={reach} fill="none" stroke={hot} strokeWidth={1.4 * k} />
            </g>
            {/* The walls the wave has reached, lit along their edge. */}
            {sight && (
              <g clipPath={`url(#${gridId}-disc-${wave.index})`}>
                <path d={walls} fill="none" stroke={ink} strokeOpacity={0.5} strokeWidth={4 * k} strokeLinejoin="round" strokeLinecap="round" />
                <path d={walls} fill="none" stroke={hot} strokeOpacity={0.9} strokeWidth={1.2 * k} strokeLinejoin="round" strokeLinecap="round" />
              </g>
            )}
          </g>
        )
      })}

      {boltUp && (
        // The bolt in the wall: a bright point with its own small ring.
        <g>
          <circle r={(7 + 6 * kick) * k} fill={ink} fillOpacity={0.25 + 0.35 * kick} />
          <circle r={4 * k} fill={hot} stroke={ink} strokeWidth={1.6 * k} />
        </g>
      )}
    </g>
  )
}
