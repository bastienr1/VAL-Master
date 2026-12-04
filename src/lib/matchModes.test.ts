/**
 * Unit tests for the match modes (`npm test`).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEATHMATCH_MODE,
  NOT_COMPETITIVE,
  UNRATED_MODE,
  deathmatchPlacement,
  isDeathmatchMode,
  isUnratedMode,
  matchCategory,
  ordinal,
  placementLabel,
  queueTag,
} from './matchModes.ts'

test('a Deathmatch is known whatever its case or spacing', () => {
  assert.equal(isDeathmatchMode(DEATHMATCH_MODE), true)
  assert.equal(isDeathmatchMode(' deathmatch '), true)
  assert.equal(isDeathmatchMode('DEATHMATCH'), true)
  assert.equal(isDeathmatchMode('Competitive'), false)
  assert.equal(isDeathmatchMode('Team Deathmatch'), false)
  assert.equal(isDeathmatchMode(''), false)
  assert.equal(isDeathmatchMode(null), false)
  assert.equal(isDeathmatchMode(undefined), false)
})

test('an Unrated match is known whatever its case or spacing', () => {
  assert.equal(isUnratedMode(UNRATED_MODE), true)
  assert.equal(isUnratedMode(' unrated '), true)
  assert.equal(isUnratedMode('UNRATED'), true)
  assert.equal(isUnratedMode('Competitive'), false)
  assert.equal(isUnratedMode('Deathmatch'), false)
  assert.equal(isUnratedMode(''), false)
  assert.equal(isUnratedMode(null), false)
  assert.equal(isUnratedMode(undefined), false)
})

test('everything that is neither a Deathmatch nor Unrated is competitive', () => {
  assert.equal(matchCategory('Deathmatch'), 'deathmatch')
  assert.equal(matchCategory('Unrated'), 'unrated')
  assert.equal(matchCategory('unrated'), 'unrated')
  assert.equal(matchCategory('Competitive'), 'competitive')
  assert.equal(matchCategory(null), 'competitive')
  assert.equal(matchCategory(undefined), 'competitive')
})

test('only an Unrated match carries a queue word', () => {
  assert.equal(queueTag('Unrated'), 'Unrated')
  assert.equal(queueTag('unrated'), 'Unrated')
  assert.equal(queueTag('Competitive'), null)
  assert.equal(queueTag('Deathmatch'), null)
  assert.equal(queueTag(null), null)
})

test('a competitive reader leaves out Deathmatch and Unrated by their stored names', () => {
  assert.equal(NOT_COMPETITIVE, '("Deathmatch","Unrated")')
})

test('a placement reads from the "1/12" score, nothing else', () => {
  assert.deepEqual(deathmatchPlacement('1/12'), { place: 1, players: 12 })
  assert.deepEqual(deathmatchPlacement(' 7 / 12 '), { place: 7, players: 12 })
  assert.equal(deathmatchPlacement('13-7'), null)
  assert.equal(deathmatchPlacement('13 - 7'), null)
  assert.equal(deathmatchPlacement('0/12'), null)
  assert.equal(deathmatchPlacement('13/12'), null)
  assert.equal(deathmatchPlacement(''), null)
})

test('ordinals take st, nd, rd and th, the teens th', () => {
  assert.deepEqual([1, 2, 3, 4, 10, 11, 12, 13, 14, 21, 22, 23, 101, 111, 112].map(ordinal), [
    '1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '14th', '21st', '22nd', '23rd', '101st', '111th', '112th',
  ])
})

test('a placement label reads "1st of 12"', () => {
  assert.equal(placementLabel('1/12'), '1st of 12')
  assert.equal(placementLabel('11/12'), '11th of 12')
  assert.equal(placementLabel('13 - 7'), null)
})
