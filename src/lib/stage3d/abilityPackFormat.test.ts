/**
 * Unit tests for reading the abilities pack's header (`npm test`).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { abilityCountText, parseAbilityPackHeader, type AbilityPackHeader } from './abilityPackFormat.ts'
import { PACK_MAGIC, PACK_PREFIX_BYTES, packHeaderLength } from './mapPackFormat.ts'

const SIZE = 10_000

function header(): AbilityPackHeader {
  return {
    kind: 'val-master-abilities-pack',
    format: 1,
    patch: '',
    exported: '2026-12-08T19:35:00',
    made: '2026-12-09T10:00:00',
    abilities: ['cypher-e', 'raze-q'],
    models: {
      'cypher-camera': {
        mesh: '/Game/Characters/Gumshoe/S0/Ability_Q/1P/Models/AB_Gumshoe_S0_Q_Skelmesh',
        verts: 10,
        indices: 12,
        sections: [{ material: 0, first: 0, triangles: 4 }],
        materials: ['/Game/Characters/Gumshoe/S0/Ability_X/1P/Materials/AB_Gumshoe_S0_MI'],
        bones: [{ name: 'Root', parent: -1, at: [0, 0, 0] }],
        animations: [],
        parts: {
          ref: 'model/cypher-camera/ref',
          uv: 'model/cypher-camera/uv',
          indices: 'model/cypher-camera/indices',
          bone: 'model/cypher-camera/bone',
        },
      },
    },
    textures: {
      '03c899d12263cf5d': { game: '/Game/Circuitry_3', width: 256, height: 256, srgb: true, repeat: true, part: 'tex/03c899d12263cf5d' },
      'ruse-lut': { game: null, width: 64, height: 1, srgb: true, repeat: true, part: 'tex/ruse-lut' },
    },
    roles: {
      cyCircuit: { texture: '03c899d12263cf5d', repeat: true },
      lut: { texture: 'ruse-lut', repeat: false },
    },
    files: {
      'model/cypher-camera/ref': { offset: 100, length: 60, bytes: 120, encoding: 'gzip', type: 'f32' },
      'model/cypher-camera/uv': { offset: 160, length: 50, bytes: 80, encoding: 'gzip', type: 'f32' },
      'model/cypher-camera/indices': { offset: 210, length: 30, bytes: 48, encoding: 'gzip', type: 'u32' },
      'model/cypher-camera/bone': { offset: 240, length: 10, bytes: 10, encoding: 'gzip', type: 'u8' },
      'tex/03c899d12263cf5d': { offset: 250, length: 500, bytes: 500, encoding: 'raw', type: 'png' },
      'tex/ruse-lut': { offset: 750, length: 80, bytes: 80, encoding: 'raw', type: 'png' },
    },
  }
}
const json = (h: unknown) => JSON.stringify(h)

test('a good abilities pack header reads', () => {
  const read = parseAbilityPackHeader(json(header()), SIZE)
  assert.deepEqual(read.abilities, ['cypher-e', 'raze-q'])
  assert.equal(read.models['cypher-camera'].parts.bone, 'model/cypher-camera/bone')
  assert.equal(read.roles.lut.repeat, false)
})

test('a map pack offered as the abilities pack says where it goes', () => {
  assert.throws(() => parseAbilityPackHeader(json({ kind: 'val-master-map-pack', map: 'Ascent' }), SIZE), /map pack \(Ascent\): add it under Maps/)
  assert.throws(() => parseAbilityPackHeader(json({ ...header(), kind: 'other' }), SIZE), /Not a VAL Master abilities pack/)
  assert.throws(() => parseAbilityPackHeader('{not json', SIZE), /not JSON/)
})

test('another format asks for the pack to be made again', () => {
  assert.throws(() => parseAbilityPackHeader(json({ ...header(), format: 2 }), SIZE), /format 2.*pack_abilities\.py/)
})

test('a model array of the wrong size, or past the end of the file, is refused', () => {
  const small = header()
  small.files['model/cypher-camera/uv'].bytes = 79
  assert.throws(() => parseAbilityPackHeader(json(small), SIZE), /cypher-camera uv has the wrong size/)
  assert.throws(() => parseAbilityPackHeader(json(header()), 700), /lies outside the file: it was cut short/)
  const lost = header()
  delete (lost.files as Record<string, unknown>)['model/cypher-camera/indices']
  assert.throws(() => parseAbilityPackHeader(json(lost), SIZE), /has no cypher-camera indices/)
})

test('a baked pose reads when it holds whole frames, and is refused otherwise', () => {
  const posed = header()
  posed.models['cypher-camera'].parts['pose.run'] = 'model/cypher-camera/pose.run'
  posed.files['model/cypher-camera/pose.run'] = { offset: 830, length: 200, bytes: 360, encoding: 'gzip', type: 'f32' }
  assert.equal(parseAbilityPackHeader(json(posed), SIZE).models['cypher-camera'].parts['pose.run'], 'model/cypher-camera/pose.run')
  posed.files['model/cypher-camera/pose.run'].bytes = 350
  assert.throws(() => parseAbilityPackHeader(json(posed), SIZE), /cypher-camera pose.run has the wrong size/)
  posed.files['model/cypher-camera/pose.run'].bytes = 0
  assert.throws(() => parseAbilityPackHeader(json(posed), SIZE), /cypher-camera pose.run has the wrong size/)
})

test('a rig reads when each of its movements lies inside its array, and is refused otherwise', () => {
  const rigged = header() as ReturnType<typeof header> & { models: Record<string, { rig?: unknown }> }
  const clip = { frames: 3, fps: 30, first: 24, seconds: 0.07 }
  rigged.models['cypher-camera'].rig = { bones: ['Root', 'Head'], used: [0, 1], clips: { deploy: clip }, part: 'model/cypher-camera/rig' }
  ;(rigged.files as Record<string, unknown>)['model/cypher-camera/rig'] = { offset: 830, length: 200, bytes: (24 + 72) * 4, encoding: 'gzip', type: 'f32' }
  assert.equal(parseAbilityPackHeader(json(rigged), SIZE).models['cypher-camera'].rig?.clips.deploy.frames, 3)
  clip.frames = 4
  assert.throws(() => parseAbilityPackHeader(json(rigged), SIZE), /cypher-camera deploy movement lies outside its rig/)
})

test('a model whose sections hold more triangles than its indices is refused', () => {
  const h = header()
  h.models['cypher-camera'].sections = [{ material: 0, first: 0, triangles: 5 }]
  assert.throws(() => parseAbilityPackHeader(json(h), SIZE), /more triangles than indices/)
})

test('a role naming a texture the pack does not hold is refused', () => {
  const h = header()
  h.roles.cyStar = { texture: '5e986a10bff1765f', repeat: false }
  assert.throws(() => parseAbilityPackHeader(json(h), SIZE), /cyStar names a texture it does not hold/)
})

test('the container check names the abilities pack', () => {
  const prefix = new Uint8Array(PACK_PREFIX_BYTES)
  prefix.set(new TextEncoder().encode('PK\u0003\u0004....'))
  assert.throws(() => packHeaderLength(prefix, 'abilities pack'), /Not an abilities pack \(\.vmpack\)/)
  const good = new Uint8Array(PACK_PREFIX_BYTES)
  good.set(new TextEncoder().encode(PACK_MAGIC))
  new DataView(good.buffer).setUint32(8, 44_317, true)
  assert.equal(packHeaderLength(good, 'abilities pack'), 44_317)
  assert.throws(() => packHeaderLength(new Uint8Array(4)), /Not a map pack: the file is too short/)
})

test('ability counts read as words', () => {
  assert.equal(abilityCountText(1), '1 ability')
  assert.equal(abilityCountText(11), '11 abilities')
})
