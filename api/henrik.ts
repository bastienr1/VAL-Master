/**
 * GET /api/henrik — the only place the HenrikDev key is used (docs/henrik-proxy.md).
 *
 * The browser asks this function by operation, never by URL, with the signed-in
 * user's Supabase token; the key stays on the server. A Vercel Function in
 * production, the same handler behind Vite's dev and preview servers
 * (vite.config.ts). It imports nothing, so both can load it as it is.
 *
 *   ?op=match&id=<match uuid>
 *   ?op=matches&region=&name=&tag=&mode=&size=
 *   ?op=account&name=&tag=
 *   ?op=content
 */

const HENRIK = 'https://api.henrikdev.xyz/valorant'
const REGIONS = new Set(['na', 'eu', 'ap', 'kr', 'latam', 'br'])
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

/** A Riot name or tag as one path segment; null when it is empty, too long or would climb the path. */
function segment(value: string | null): string | null {
  const text = value?.trim() ?? ''
  if (!text || text.length > 32 || text === '.' || text === '..') return null
  return encodeURIComponent(text)
}

/** The Henrik URL an allowed request stands for; null for anything else. */
export function henrikUrl(query: URLSearchParams): string | null {
  const name = segment(query.get('name'))
  const tag = segment(query.get('tag'))
  switch (query.get('op')) {
    case 'match': {
      const id = query.get('id') ?? ''
      return UUID.test(id) ? `${HENRIK}/v2/match/${id}` : null
    }
    case 'matches': {
      const region = query.get('region') ?? ''
      const mode = query.get('mode') ?? ''
      const size = Number(query.get('size'))
      if (!name || !tag || !REGIONS.has(region) || !/^[a-z]{1,20}$/.test(mode)) return null
      if (!Number.isInteger(size) || size < 1 || size > 10) return null
      return `${HENRIK}/v3/matches/${region}/${name}/${tag}?mode=${mode}&size=${size}`
    }
    case 'account':
      return name && tag ? `${HENRIK}/v1/account/${name}/${tag}` : null
    case 'content':
      return `${HENRIK}/v1/content`
    default:
      return null
  }
}

/**
 * What the sync reads of each match. A whole match is over 1 MB and Vercel
 * refuses a response above 4.5 MB, so five of them would not get through.
 */
export function slimMatches(body: unknown): unknown {
  const { status, data } = (body ?? {}) as { status?: unknown; data?: unknown }
  if (!Array.isArray(data)) return body
  return {
    status,
    data: data.map(match => {
      const { metadata, players, teams } = (match ?? {}) as Record<string, unknown>
      return { metadata, players, teams }
    }),
  }
}

async function isSignedIn(request: Request, url: string, anonKey: string): Promise<boolean> {
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer \S+$/.test(authorization)) return false
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: anonKey },
    signal: AbortSignal.timeout(8_000),
  })
  await res.body?.cancel()
  // Supabase being down is not the same as the user being signed out.
  if (res.status >= 500) throw new Error(`Supabase Auth answered ${res.status}`)
  return res.ok
}

export async function GET(request: Request): Promise<Response> {
  const env = process.env
  // The old name is read until it is removed from the environment. Nothing in src/ reads it, so it is not bundled.
  const key = (env.HENRIK_API_KEY || env.VITE_HENRIK_API_KEY)?.trim()
  const supabaseUrl = env.VITE_SUPABASE_URL?.trim()
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!key || !supabaseUrl || !anonKey) {
    console.error('[api/henrik] HENRIK_API_KEY, VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is not set')
    return reply(500, { error: 'The match service is not configured.' })
  }

  try {
    if (!(await isSignedIn(request, supabaseUrl, anonKey))) return reply(401, { error: 'Sign in first.' })
  } catch (err) {
    console.error('[api/henrik] could not check the sign-in', err)
    return reply(503, { error: 'Could not check the sign-in.' })
  }

  const query = new URL(request.url).searchParams
  const url = henrikUrl(query)
  if (!url) return reply(400, { error: 'Unknown or incomplete request.' })

  try {
    const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(40_000) })
    if (!res.ok) {
      console.error(`[api/henrik] ${query.get('op')} answered ${res.status}`)
      await res.body?.cancel()
      // Henrik refusing our key must not read as the user being signed out.
      const status = res.status === 401 || res.status === 403 ? 502 : res.status
      return reply(status, { error: `Henrik answered ${res.status}.` })
    }
    const body: unknown = await res.json()
    return reply(200, query.get('op') === 'matches' ? slimMatches(body) : body)
  } catch (err) {
    console.error('[api/henrik] request failed', err)
    return reply(502, { error: 'Could not reach Henrik.' })
  }
}
