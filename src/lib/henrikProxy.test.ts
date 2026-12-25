// The server function `api/henrik.ts`. Its test sits here because every file in api/ becomes a function.
import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { GET, henrikUrl, slimMatches } from '../../api/henrik.ts'

const ID = '270ddd52-0000-4000-8000-000000000000'
const KEY = 'test-secret-key'
const realFetch = globalThis.fetch
const realEnv = { ...process.env }
let calls: { url: string; headers: Headers }[] = []

/** Supabase answers `auth`; Henrik answers `henrik`. */
function serve(auth: number, henrik: () => Response) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, headers: new Headers(init?.headers) })
    return url.startsWith('https://db.test/') ? new Response('{}', { status: auth }) : henrik()
  }) as typeof fetch
}

const ask = (query: string, token: string | null = 'user-token') =>
  GET(new Request(`https://app.test/api/henrik?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }))
const henrikCalls = () => calls.filter(c => c.url.includes('henrikdev'))

beforeEach(() => {
  calls = []
  Object.assign(process.env, { HENRIK_API_KEY: KEY, VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon' })
  delete process.env.VITE_HENRIK_API_KEY
  console.error = () => {}
})
const realError = console.error
afterEach(() => {
  globalThis.fetch = realFetch
  process.env = { ...realEnv }
  console.error = realError
})

test('only the four known requests become a Henrik URL', () => {
  const url = (query: string) => henrikUrl(new URLSearchParams(query))
  assert.equal(url(`op=match&id=${ID}`), `https://api.henrikdev.xyz/valorant/v2/match/${ID}`)
  assert.equal(
    url('op=matches&region=ap&name=A%20b&tag=x%2Fy&mode=competitive&size=5'),
    'https://api.henrikdev.xyz/valorant/v3/matches/ap/A%20b/x%2Fy?mode=competitive&size=5',
  )
  assert.equal(url('op=account&name=A&tag=1'), 'https://api.henrikdev.xyz/valorant/v1/account/A/1')
  assert.equal(url('op=content'), 'https://api.henrikdev.xyz/valorant/v1/content')
  for (const bad of [
    '', 'op=other', 'op=match', 'op=match&id=../../v1/content', 'op=account&name=..&tag=1', 'op=account&name=A',
    'op=matches&region=xx&name=A&tag=1&mode=competitive&size=5',
    'op=matches&region=ap&name=A&tag=1&mode=a%26b&size=5',
    'op=matches&region=ap&name=A&tag=1&mode=competitive&size=50',
  ]) assert.equal(url(bad), null, bad)
})

test('a signed-out or refused caller never reaches Henrik', async () => {
  serve(401, () => Response.json({}))
  assert.equal((await ask('op=content', null)).status, 401)
  assert.equal((await ask('op=content')).status, 401)
  assert.equal(henrikCalls().length, 0)
})

test('Supabase being down is not reported as signed out', async () => {
  serve(503, () => Response.json({}))
  assert.equal((await ask('op=content')).status, 503)
  assert.equal(henrikCalls().length, 0)
})

test('a signed-in caller gets the match, and the key goes to Henrik alone', async () => {
  serve(200, () => Response.json({ data: { rounds: [1] } }))
  const res = await ask(`op=match&id=${ID}`)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { data: { rounds: [1] } })
  assert.equal(henrikCalls()[0].headers.get('authorization'), KEY)
  assert.equal(calls[0].headers.get('authorization'), 'Bearer user-token')
  assert.ok(!henrikCalls()[0].url.includes(KEY))
})

test('Henrik errors keep their status, except a refused key', async () => {
  for (const [from, to] of [[404, 404], [429, 429], [401, 502], [403, 502]]) {
    serve(200, () => new Response('nope', { status: from }))
    const res = await ask('op=content')
    assert.equal(res.status, to)
    assert.ok(!(await res.text()).includes(KEY))
  }
})

test('the old key name still works, and no key is a 500', async () => {
  serve(200, () => Response.json({}))
  delete process.env.HENRIK_API_KEY
  assert.equal((await ask('op=content')).status, 500)
  process.env.VITE_HENRIK_API_KEY = 'old'
  assert.equal((await ask('op=content')).status, 200)
})

test('slimMatches keeps what the sync reads and drops the rest', () => {
  const match = { metadata: { map: 'Bind' }, players: [1], teams: { red: {} }, rounds: ['big'], kills: ['big'] }
  assert.deepEqual(slimMatches({ status: 200, data: [match] }), {
    status: 200,
    data: [{ metadata: { map: 'Bind' }, players: [1], teams: { red: {} } }],
  })
  assert.deepEqual(slimMatches({ errors: [] }), { errors: [] })
})
