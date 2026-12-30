// npm test (node --test): el orden del registro, lo que se puede omitir y la subida del borrador.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ageOn, nextStep, orderFor, ownedBy, prevStep, skipStep, startStep } from './flow.js'
import { clearDraft, loadDraft, saveFile, saveState } from './draft.js'
import { MissingFileError, syncDraft } from './syncDraft.js'
import { useTestLanguage } from '../../i18n/testing.js'

await useTestLanguage('es')

const lia = { choice: 'hijo', person: { name: 'Lía', birth: '2024-03-01' }, birth: '1990-05-17' }

test('el registro sigue el orden del Manual Maestro', () => {
  const seen = ['welcome']
  while (seen.at(-1) !== 'account') seen.push(nextStep(seen.at(-1), lia, false))
  assert.deepEqual(seen, ['welcome', 'choice', 'space', 'name', 'memory', 'about', 'premium', 'benefits', 'age', 'account'])
  assert.equal(startStep({ ...lia, step: 'account', email: 'a@x.com' }, true), 'sync')
  assert.equal(nextStep('sync', lia, true), 'profile')
})

test('Omitir solo salta las informativas y el primer recuerdo', () => {
  assert.equal(skipStep('space', lia, false), 'name')
  assert.equal(skipStep('memory', lia, false), 'about')
  assert.equal(skipStep('about', lia, false), 'premium')
  assert.equal(skipStep('premium', lia, false), 'age')
  assert.equal(skipStep('benefits', lia, false), 'age')
  for (const s of ['welcome', 'choice', 'name', 'age', 'account', 'sync']) assert.equal(skipStep(s, lia, false), s)
})

test('retoma en el mismo paso, sin saltarse lo obligatorio', () => {
  for (const step of orderFor({}, false)) assert.equal(startStep({ ...lia, step }, false), step)
  assert.equal(startStep({}, false), 'welcome')
  assert.equal(startStep({ step: 'about' }, false), 'choice')
  assert.equal(startStep({ step: 'about', choice: 'hijo' }, false), 'name')
  assert.equal(startStep({ ...lia, birth: '', step: 'account' }, false), 'age')
  assert.equal(startStep({ ...lia, userId: 7, step: 'sync' }, false), 'resume')
  assert.equal(startStep({ ...lia, userId: 7, step: 'sync' }, true), 'sync')
  assert.equal(startStep({ ...lia, userId: 7, step: 'memory', personId: 3 }, true), 'memory')
  assert.equal(startStep({ ...lia, userId: 7, step: 'profile', personId: 3 }, true), 'profile')
  assert.equal(startStep({ userId: 7 }, true), 'choice')
  assert.equal(prevStep('profile', lia, true), null)
  assert.equal(prevStep('choice', lia, true), null)
})

test('con una invitación no se crea ningún cofre', () => {
  const inv = { next: '/invitacion/ABCD2345' }
  assert.equal(startStep(inv, false), 'age')
  assert.equal(nextStep('age', inv, false), 'account')
  assert.equal(startStep({ ...inv, step: 'account', email: 'a@x.com' }, true), 'profile')
})

test('el borrador es solo de su cuenta', () => {
  const user = { id: 7, email: 'ana@x.com' }
  assert.equal(ownedBy({ userId: 7 }, user), true)
  assert.equal(ownedBy({ userId: 8, email: 'ana@x.com' }, user), false)
  assert.equal(ownedBy({ email: 'Ana@x.com' }, user), true)
  assert.equal(ownedBy({ ...lia }, user), false)
})

test('la edad se cuenta por años cumplidos', () => {
  const today = new Date(2026, 11, 30)
  assert.equal(ageOn('2008-12-30', today), 18)
  assert.equal(ageOn('2008-12-31', today), 17)
})

test('sin IndexedDB el borrador queda en memoria, y nunca con la contraseña', async () => {
  assert.equal(await saveState({ ...lia, password: 'Secreta123' }), false)
  assert.equal(await saveFile(new File(['x'], 'a.jpg', { type: 'image/jpeg' })), false)
  const d = await loadDraft()
  assert.equal(d.state.person.name, 'Lía')
  assert.equal('password' in d.state, false)
  assert.equal(d.file.name, 'a.jpg')
  await clearDraft()
  assert.deepEqual(await loadDraft(), { state: {}, file: null })
})

/** Servidor de mentira: guarda lo que recibe y falla cuando se le pide. */
function fakeServer() {
  const s = { people: [], memories: [], uploads: 0, log: [], fail: {} }
  const boom = (what, after = false) => {
    const f = s.fail[what]
    if (!f?.length || Boolean(f[0].after) !== after) return
    const { status } = f.shift()
    throw Object.assign(new Error(`falla ${what}`), { status })
  }
  s.keys = []
  s.api = async (path, { method = 'GET', body, form, key } = {}) => {
    if (method === 'GET') return path.startsWith('/api/people') ? s.people : s.memories
    const what = path === '/api/people' ? 'person' : 'memory'
    s.keys.push(key)
    boom(what)
    const row = { id: 10 + s.people.length + s.memories.length, ...(body || Object.fromEntries(form)) }
    s[what === 'person' ? 'people' : 'memories'].push(row)
    s.log.push(what)
    boom(what, true)   // se guardó, pero la respuesta no llega
    return row
  }
  s.uploadFile = async (file, kind, onPct) => { boom('upload'); s.uploads += 1; onPct?.(50); s.log.push('upload'); return `k${s.uploads}` }
  s.videoPoster = async () => null
  return s
}
const photo = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
const withPhoto = { ...lia, memory: { kind: 'photo', title: 'Hola', happened_on: '2026-12-30', confirmed: true } }

function runner(server, state, file) {
  const r = { state, progress: [] }
  r.run = () => syncDraft({ ...server, state: r.state, file, delays: [0, 0],
    save: (p) => { r.state = { ...r.state, ...p } }, onProgress: (p) => r.progress.push(p) })
  return r
}

test('al crear la cuenta se suben en orden la persona, el archivo y el recuerdo', async () => {
  const s = fakeServer()
  const r = runner(s, withPhoto, photo)
  await r.run()
  assert.deepEqual(s.log, ['person', 'upload', 'memory'])
  assert.deepEqual(s.people[0], { id: 10, name: 'Lía', relation: 'hijo/a', nickname: null, birth_date: '2024-03-01' })
  assert.equal(s.memories[0].person_ids, '10')
  assert.deepEqual(JSON.parse(s.memories[0].media_keys), [{ key: 'k1', kind: 'photo' }])
  assert.equal(r.state.memory.saved, true)
  assert.ok(r.progress.some((p) => p.phase === 'upload' && p.pct === 50))
  await r.run()   // repetir no hace nada
  assert.deepEqual(s.log, ['person', 'upload', 'memory'])
})

test('sin primer recuerdo (omitido o sin confirmar) solo se crea la persona', async () => {
  for (const memory of [undefined, { ...withPhoto.memory, confirmed: false }]) {
    const s = fakeServer()
    await runner(s, { ...lia, memory }, photo).run()
    assert.deepEqual(s.log, ['person'])
  }
})

test('un corte pasajero se reintenta solo', async () => {
  const s = fakeServer()
  s.fail = { person: [{ status: 0 }], upload: [{ status: 503 }, { status: 0 }] }
  const r = runner(s, withPhoto, photo)
  await r.run()
  assert.deepEqual(s.log, ['person', 'upload', 'memory'])
  assert.ok(r.progress.some((p) => p.retrying))
})

test('si falla del todo, el borrador no se pierde y al reintentar no se repite nada', async () => {
  const s = fakeServer()
  s.fail = { memory: [{ status: 0 }, { status: 0 }, { status: 0 }] }
  const r = runner(s, withPhoto, photo)
  await assert.rejects(r.run())
  assert.equal(r.state.memory.title, 'Hola')
  assert.equal(r.state.personId, 10)
  await r.run()
  assert.deepEqual(s.log, ['person', 'upload', 'memory'])
  assert.equal(new Set(s.keys).size, 2)   // una clave para la persona y otra para el recuerdo, también al reintentar
})

test('si se guardó pero no llegó la respuesta, no se duplica', async () => {
  const s = fakeServer()
  s.fail = { person: [{ status: 0, after: true }], memory: [{ status: 0, after: true }] }
  await runner(s, withPhoto, photo).run()
  assert.equal(s.people.length, 1)
  assert.equal(s.memories.length, 1)
})

test('un archivo que el servidor rechaza no se reintenta solo, y el que ya no está se avisa', async () => {
  const s = fakeServer()
  s.fail = { memory: [{ status: 422 }] }
  const r = runner(s, withPhoto, photo)
  await assert.rejects(r.run(), { status: 422 })
  assert.equal(r.state.memory.key, null)
  await assert.rejects(runner(fakeServer(), withPhoto, null).run(), MissingFileError)
})
