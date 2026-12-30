// npm test (node --test): Nuevo recuerdo, la confirmación de descarte, el progreso y los reintentos.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canRetry, hasChanges, onBack, overall } from './memoryDraft.js'
import { useTestLanguage } from '../../i18n/testing.js'

await useTestLanguage('es')

const start = { form: { title: '', description: '', location: '', happened_on: '2026-12-30', milestone: '' }, tagged: [3] }
const now = (changes = {}) => ({ form: { ...start.form, ...changes.form }, tagged: changes.tagged || [3], album: changes.album || [],
  file: changes.file || null, recording: changes.recording || false })
const back = (state, saving = false) => onBack({ dirty: hasChanges(state, start), saving })

test('sin tocar nada se sale sin preguntar, aunque la persona y la fecha vinieran puestas', () => {
  assert.equal(back(now()), 'leave')
  assert.equal(back(now({ form: { title: '   ' } })), 'leave')
})

test('con algo escrito o elegido se pregunta antes de descartar', () => {
  for (const [what, state] of Object.entries({
    'título': now({ form: { title: 'Playa' } }), 'descripción': now({ form: { description: 'x' } }), lugar: now({ form: { location: 'Cádiz' } }),
    fecha: now({ form: { happened_on: '2020-01-01' } }), momento: now({ form: { milestone: 'Viaje' } }),
    foto: now({ album: [{ id: 'n1' }] }), 'nota de voz': now({ file: {} }), 'grabación a medias': now({ recording: true }),
    'otra persona': now({ tagged: [3, 4] }), 'persona cambiada': now({ tagged: [4] }), 'persona quitada': now({ tagged: [] }),
  })) assert.equal(back(state), 'ask', what)
})

test('borrar lo escrito vuelve a dejar salir', () => {
  assert.equal(back(now({ form: { title: 'Playa' } })), 'ask')
  assert.equal(back(now({ form: { title: '' } })), 'leave')
})

test('lo que trae una idea convertida no cuenta hasta que se cambia', () => {
  const idea = { form: { ...start.form, title: 'De mi idea', description: 'Texto' }, tagged: [] }
  const same = { form: { ...idea.form }, tagged: [], album: [], file: null, recording: false }
  assert.equal(hasChanges(same, idea), false)
  assert.equal(hasChanges({ ...same, form: { ...same.form, description: 'Otro texto' } }, idea), true)
})

test('mientras el servidor guarda no se puede descartar a medias', () => {
  assert.equal(back(now({ form: { title: 'Playa' } }), true), 'stay')
})

test('la barra avanza con todos los archivos y nunca retrocede', () => {
  const steps = [overall(0, 3), overall(0, 3, 50), overall(0, 3, 100), overall(1, 3), overall(2, 3, 50), overall(2, 3, 100)]
  assert.deepEqual(steps, [0, 17, 33, 33, 83, 100])
})

test('«Reintentar» solo sale cuando sirve de algo', () => {
  for (const status of [0, 403, 408, 429, 500, 503, undefined]) assert.equal(canRetry({ status }), true, String(status))
  for (const status of [413, 415, 422]) assert.equal(canRetry({ status }), false, String(status))
})
