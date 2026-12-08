/**
 * Unit tests for reading a 3D map pack's header (`npm test`).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { PACK_MAGIC, PACK_PARTS, PACK_PREFIX_BYTES, packHeaderLength, packKey, packSizeText, parsePackHeader, type PackHeader } from './mapPackFormat.ts'

function prefix(length: number, magic = PACK_MAGIC): Uint8Array {
  const out = new Uint8Array(PACK_PREFIX_BYTES)
  out.set(new TextEncoder().encode(magic).subarray(0, 8))
  new DataView(out.buffer).setUint32(8, length, true)
  return out
}

function header(): PackHeader {
  const vertices = 10
  const triangles = 4
  const grid = 2
  const sizes: Record<string, number> = {
    position: vertices * 12,
    uv: vertices * 8,
    color1: vertices * 4,
    color2: vertices * 4,
    normal: vertices * 4,
    layers: vertices * 4,
    index: triangles * 12,
    cut: grid * grid * 4,
    ground: grid * grid * 4,
    solid: grid * grid * 3,
    lit: 50,
    albedo: 50,
    big: 50,
    small: 50,
  }
  let offset = 100
  const files: PackHeader['files'] = {}
  for (const name of PACK_PARTS) {
    files[name] = { offset, length: 20, bytes: sizes[name], encoding: 'gzip', type: 'u8' }
    offset += 20
  }
  return {
    kind: 'val-master-map-pack',
    format: 1,
    map: 'Ascent',
    patch: '',
    exported: '2026-12-01T10:00:00',
    made: '2026-12-07T10:00:00',
    scene: {
      map: 'Ascent',
      vertices,
      triangles,
      transform: { xMultiplier: 7e-5, yMultiplier: -7e-5, xScalarToAdd: 0.813895, yScalarToAdd: 0.573242 },
      grid,
      outside: 0,
      lowestCut: 0,
      bands: [],
      slices: [],
      solid: { file: 'solid.bin', layers: 3, lids: 0 },
      sun: [0, 0, 1],
      big: { file: 'big.webp', count: 1, columns: 1, tile: 64 },
      small: { file: 'small.webp', count: 1, columns: 1, tile: 64 },
    },
    files,
  }
}

const SIZE = 100 + PACK_PARTS.length * 20

test('the prefix: magic and header length', () => {
  assert.equal(packHeaderLength(prefix(1234)), 1234)
  assert.throws(() => packHeaderLength(prefix(1234, 'PK\u0003\u0004zzzz')), /does not start as one/)
  assert.throws(() => packHeaderLength(new Uint8Array(4)), /too short/)
  assert.throws(() => packHeaderLength(prefix(0)), /sensible length/)
})

test('a whole header reads', () => {
  const h = parsePackHeader(JSON.stringify(header()), SIZE)
  assert.equal(h.map, 'Ascent')
  assert.equal(h.files.index.bytes, 48)
})

test('a header is refused when it is not a pack, another format, or cut short', () => {
  assert.throws(() => parsePackHeader('{', SIZE), /not JSON/)
  assert.throws(() => parsePackHeader(JSON.stringify({ ...header(), kind: 'other' }), SIZE), /Not a VAL Master/)
  assert.throws(() => parsePackHeader(JSON.stringify({ ...header(), kind: 'val-master-abilities-pack' }), SIZE), /abilities pack: add it under Abilities/)
  assert.throws(() => parsePackHeader(JSON.stringify({ ...header(), format: 2 }), SIZE), /format 2/)
  assert.throws(() => parsePackHeader(JSON.stringify(header()), SIZE - 1), /cut short/)
  const missing = header()
  delete (missing.files as Record<string, unknown>).solid
  assert.throws(() => parsePackHeader(JSON.stringify(missing), SIZE), /no solid/)
  const wrong = header()
  wrong.files.position.bytes += 4
  assert.throws(() => parsePackHeader(JSON.stringify(wrong), SIZE), /position has the wrong size/)
})

test('the base layer: optional, and one of the solid layers when there', () => {
  const withBase = header()
  withBase.scene.solid = { ...withBase.scene.solid, base: 2 }
  assert.equal(parsePackHeader(JSON.stringify(withBase), SIZE).scene.solid.base, 2)
  assert.equal(parsePackHeader(JSON.stringify(header()), SIZE).scene.solid.base, undefined)
  const beyond = header()
  beyond.scene.solid = { ...beyond.scene.solid, base: 3 }
  assert.throws(() => parsePackHeader(JSON.stringify(beyond), SIZE), /base is not one of its solid layers/)
})

test('keys and sizes', () => {
  assert.equal(packKey(' Ascent '), 'ascent')
  assert.equal(packSizeText(102_000_000), '102 MB')
})
