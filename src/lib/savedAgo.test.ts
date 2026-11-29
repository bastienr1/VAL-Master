import test from 'node:test'
import assert from 'node:assert/strict'
import { savedAgo, savedAtOf } from './savedAgo.ts'

const MIN = 60_000
const HOUR = 60 * MIN

test('savedAgo reads as a person would say it', () => {
  const at = 1_800_000_000_000
  assert.equal(savedAgo(at, at), 'just now')
  assert.equal(savedAgo(at, at + 59_000), 'just now')
  assert.equal(savedAgo(at, at + MIN), '1m ago')
  assert.equal(savedAgo(at, at + 2 * MIN + 30_000), '2m ago')
  assert.equal(savedAgo(at, at + 59 * MIN), '59m ago')
  assert.equal(savedAgo(at, at + HOUR), '1h ago')
  assert.equal(savedAgo(at, at + 23 * HOUR), '23h ago')
  assert.equal(savedAgo(at, at + 24 * HOUR), 'yesterday')
  assert.equal(savedAgo(at, at + 72 * HOUR), '3d ago')
})

test('savedAgo treats a clock behind the save as now', () => {
  assert.equal(savedAgo(1000, 0), 'just now')
})

test('savedAtOf reads a timestamp and refuses anything else', () => {
  assert.equal(savedAtOf('2026-11-29T10:00:00.000Z'), Date.UTC(2026, 10, 29, 10))
  assert.equal(savedAtOf(null), null)
  assert.equal(savedAtOf(undefined), null)
  assert.equal(savedAtOf(''), null)
  assert.equal(savedAtOf('not a date'), null)
})
