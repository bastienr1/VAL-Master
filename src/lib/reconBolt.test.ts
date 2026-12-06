import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RECON, RECON_SHOWN_MS, isReconBolt, reconBoltUp, reconPingMs, reconWaves, revealStrength } from './reconBolt.ts'

test('the figures are the game files’', () => {
  assert.deepEqual([RECON.radiusCm, RECON.firstPingMs, RECON.pingGapMs, RECON.pulses, RECON.spreadMs], [3000, 700, 1600, 2, 1875])
  // The replays: waves 0.7 s and 2.3 s after it lands; the bolt's actor lives 2.3 s.
  assert.deepEqual([reconPingMs(0), reconPingMs(1)], [700, 2300])
  assert.ok(reconBoltUp(2299) && !reconBoltUp(2300))
  assert.equal(RECON_SHOWN_MS, 2300 + 1875 + 500)
})

test('each wave spreads to its full reach in 1.875 s, then fades', () => {
  assert.deepEqual(reconWaves(600), [])
  const first = reconWaves(700 + 937.5)
  assert.equal(first.length, 1)
  assert.equal(first[0].index, 0)
  assert.equal(first[0].front, 0.5)
  assert.equal(first[0].strength, 1)
  // Both waves at once: the first fading, the second just out.
  const both = reconWaves(3000)
  assert.deepEqual(both.map(w => w.index), [0, 1])
  assert.equal(both[0].front, 1)
  assert.ok(both[0].strength > 0 && both[0].strength < 1)
  assert.equal(both[1].age, 700)
  assert.deepEqual(reconWaves(RECON_SHOWN_MS), [])
})

test('a revealed player’s mark is whole while the game shows them, then fades', () => {
  assert.equal(revealStrength(500), 1)
  assert.equal(revealStrength(1300), 0.5)
  assert.equal(revealStrength(2000), 0)
})

test('only Sova’s E is a Recon Bolt', () => {
  assert.ok(isReconBolt('Sova', 'Ability2'))
  assert.ok(!isReconBolt('Sova', 'Ability1'))
  assert.ok(!isReconBolt('Fade', 'Ability2'))
})
