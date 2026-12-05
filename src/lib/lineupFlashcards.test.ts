import test from 'node:test'
import assert from 'node:assert/strict'
import { answer, deckLineups, finished, flashcardsLink, parseDeckFilter, recipeParts, shuffled, startSession, summary, NO_FILTER } from './lineupFlashcards.ts'
import type { Lineup } from './lineupModel.ts'

type Row = Pick<Lineup, 'id' | 'map' | 'agent' | 'side' | 'slot' | 'purpose' | 'title'>
const row = (over: Partial<Row>): Row => ({ id: 'x', map: 'Abyss', agent: 'Sova', side: 'attack', slot: 'Ability1', purpose: null, title: 'T', ...over })

test('parseDeckFilter and flashcardsLink round trip', () => {
  const filter = parseDeckFilter(new URLSearchParams('map=Abyss&agent=Sova&side=attack&purpose=post-plant'))
  assert.deepEqual(filter, { map: 'Abyss', agent: 'Sova', side: 'attack', purpose: 'post-plant', id: null })
  assert.equal(flashcardsLink(filter), '/plays/lineups/flashcards?map=Abyss&agent=Sova&side=attack&purpose=post-plant')
  assert.deepEqual(parseDeckFilter(new URLSearchParams('side=middle&purpose=nope')), NO_FILTER)
  // One line-up alone: the rest is dropped from the address.
  assert.equal(flashcardsLink({ id: 'abc', map: 'Abyss' }), '/plays/lineups/flashcards?id=abc')
  assert.equal(flashcardsLink(), '/plays/lineups/flashcards')
})

test('deckLineups narrows and keeps the library order', () => {
  const rows = [
    row({ id: 'a', slot: 'Ability2', title: 'A' }),
    row({ id: 'b', slot: 'Ability1', title: 'Z', purpose: 'post-plant' }),
    row({ id: 'c', slot: 'Ability1', title: 'B', side: 'defense' }),
    row({ id: 'd', map: 'Ascent' }),
    row({ id: 'e', agent: 'Fade', slot: 'Ultimate' }),
  ]
  assert.deepEqual(deckLineups(rows, NO_FILTER).map(r => r.id), ['e', 'b', 'a', 'c', 'd'])
  assert.deepEqual(deckLineups(rows, { ...NO_FILTER, map: 'Abyss', side: 'attack' }).map(r => r.id), ['e', 'b', 'a'])
  assert.deepEqual(deckLineups(rows, { ...NO_FILTER, purpose: 'post-plant' }).map(r => r.id), ['b'])
  assert.deepEqual(deckLineups(rows, { ...NO_FILTER, map: 'Abyss', purpose: 'none' }).map(r => r.id), ['e', 'a', 'c'])
  assert.deepEqual(deckLineups(rows, { ...NO_FILTER, id: 'd', map: 'Abyss' }).map(r => r.id), ['d'])
})

test('shuffled keeps every card, and the same seed gives the same order', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  const one = shuffled(ids, 7)
  assert.deepEqual([...one].sort(), ids)
  assert.deepEqual(shuffled(ids, 7), one)
  assert.notDeepEqual(shuffled(ids, 8), shuffled(ids, 9))
})

test('a session: Again sends the card to the end, Knew it takes it out', () => {
  let s = startSession(['a', 'b', 'c'])
  s = answer(s, false) // a again
  assert.deepEqual(s.queue, ['b', 'c', 'a'])
  s = answer(s, true) // b
  s = answer(s, true) // c
  s = answer(s, false) // a again, alone: it stays
  assert.deepEqual(s.queue, ['a'])
  assert.deepEqual(s.missed, ['a'])
  s = answer(s, true)
  assert.equal(finished(s), true)
  assert.deepEqual(summary(s), { total: 3, firstTime: 2, missed: ['a'] })
  assert.equal(answer(s, true), s)
})

test('recipeParts shows every part, unwritten ones as null', () => {
  const parts = recipeParts({ stance: 'standing', movement: null, click: null, charge: 1, bounces: 0 })
  assert.deepEqual(parts, [
    { label: 'Stance', value: 'Standing' },
    { label: 'Movement', value: null },
    { label: 'Click', value: null },
    { label: 'Charge', value: '1 bar' },
    { label: 'Bounces', value: 'No bounce' },
  ])
})
