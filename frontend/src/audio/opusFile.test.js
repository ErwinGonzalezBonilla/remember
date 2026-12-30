import assert from 'node:assert/strict'
import test from 'node:test'
import { opusFrames, wavOf } from './opusFile.js'

const HEAD = [...'OpusHead'].map((c) => c.charCodeAt(0)).concat([1, 1, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0])
const list = (r) => ({ ...r, frames: r.frames.map((f) => [...f]) })

test('WebM como lo graba Chrome: tamaños desconocidos, varios bloques y el final cortado', () => {
  const unknown = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
  const block = (...data) => [0xa3, 0x80 | (4 + data.length), 0x81, 0, 0, 0x80, ...data]
  const entry = [0xd7, 0x81, 1, 0x63, 0xa2, 0x80 | HEAD.length, ...HEAD]
  const tracks = [0x16, 0x54, 0xae, 0x6b, 0x80 | (entry.length + 2), 0xae, 0x80 | entry.length, ...entry]
  const webm = [0x1a, 0x45, 0xdf, 0xa3, 0x83, 0x42, 0x86, 0x80, 0x18, 0x53, 0x80, 0x67, ...unknown, ...tracks,
    0x1f, 0x43, 0xb6, 0x75, ...unknown, 0xe7, 0x81, 0, ...block(1, 2, 3), ...block(4),
    0x1f, 0x43, 0xb6, 0x75, ...unknown, 0xe7, 0x81, 9, ...block(5, 6), 0xa3]
  assert.deepEqual(list(opusFrames(new Uint8Array(webm))), { channels: 1, preSkip: 312, frames: [[1, 2, 3], [4], [5, 6]] })
})

test('Ogg (WhatsApp): paquetes partidos entre páginas', () => {
  const page = (laces, data) => [0x4f, 0x67, 0x67, 0x53, ...Array(22).fill(0), laces.length, ...laces, ...data]
  const long = Array(300).fill(7)
  const ogg = [...page([HEAD.length], HEAD), ...page([2], [9, 9]), ...page([2, 255], [1, 2, ...long.slice(0, 255)]), ...page([45, 1], [...long.slice(255), 8])]
  assert.deepEqual(list(opusFrames(new Uint8Array(ogg))), { channels: 1, preSkip: 312, frames: [[1, 2], long, [8]] })
})

test('lo que no es Opus no se toca', () => {
  assert.equal(opusFrames(new Uint8Array([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70])), null)
  assert.equal(opusFrames(new Uint8Array(0)), null)
})

test('el WAV dice su duración', () => {
  const v = new DataView(wavOf([new Float32Array(12000), new Float32Array([2, -2])], 24000))
  assert.equal(v.getUint32(40, true), 24004)
  assert.equal(v.getUint32(28, true), 48000)
  assert.deepEqual([v.getInt16(24044, true), v.getInt16(24046, true)], [32767, -32767])
})
