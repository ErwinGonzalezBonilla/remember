import assert from 'node:assert/strict'
import test from 'node:test'
import { isCreate, keyFor, newKey, settle, signature } from './idempotency.js'

test('solo llevan clave las peticiones que crean algo', () => {
  for (const p of ['/api/memories', '/api/people/3/chat', '/api/people/3/collection', '/api/ideas', '/api/capsules/4/seal', '/api/capsules/4/items', '/api/uploads', '/api/memories/9/comments']) assert.ok(isCreate('POST', p), p)
  assert.ok(isCreate('PUT', '/api/memories/9/reaction'))
  assert.ok(!isCreate('GET', '/api/memories') && !isCreate('POST', '/api/auth/login') && !isCreate('POST', '/api/me/password'))
})

test('volver a intentar lo mismo reutiliza la clave; una acción nueva, no', () => {
  const sig = signature('POST', '/api/ideas', { text: 'hola' })
  const key = keyFor(sig)
  settle(sig, key, 0)                                     // sin conexión: no se sabe si se guardó
  assert.equal(keyFor(sig), key)
  settle(sig, key, 503)
  assert.equal(keyFor(sig), key)
  assert.notEqual(keyFor(signature('POST', '/api/ideas', { text: 'otra' })), key)
  settle(sig, key, 201)                                   // se guardó: escribir lo mismo otra vez es otra idea
  assert.notEqual(keyFor(sig), key)
})

test('la clave es un UUID, también sin HTTPS', () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  assert.match(newKey(), uuid)
  const { randomUUID } = crypto
  try { crypto.randomUUID = undefined; assert.match(newKey(), uuid) } finally { crypto.randomUUID = randomUUID }
})
