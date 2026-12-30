// npm test (node --test): el recorrido de la guía del cofre.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { END, START, STEPS, activeStep, endingFor, nextKey, prevKey, replay, stepNumber, tourUrl } from './tour.js'
import { useTestLanguage } from '../../i18n/testing.js'

await useTestLanguage('es')

const at = (url, flags = { pending: true }) => {
  const [pathname, search = ''] = url.split('?')
  return activeStep({ pathname, search: search && `?${search}`, ...flags })
}

test('recorre las secciones en el orden del Manual Maestro y vuelve atrás', () => {
  const seen = [START]
  while (nextKey(seen.at(-1))) seen.push(nextKey(seen.at(-1)))
  assert.deepEqual(seen, ['inicio', 'fotos', 'videos', 'audios', 'notas', 'capsulas', 'capsula-nueva', 'capsula-abierta',
    'ideas', 'calendario', 'final'])
  const back = [END]
  while (prevKey(back.at(-1))) back.push(prevKey(back.at(-1)))
  assert.deepEqual(back, seen.toReversed())
  assert.equal(stepNumber('fotos'), 1)
  assert.equal(stepNumber('calendario'), STEPS.length)
  assert.equal(stepNumber(START), 0)
  assert.equal(stepNumber(END), 0)
})

test('cada paso está en la pantalla real del cofre de esa persona', () => {
  assert.equal(tourUrl(START, 7), '/personas/7?guia=inicio')
  assert.equal(tourUrl('fotos', 7), '/personas/7/fotos?guia=fotos')
  assert.equal(tourUrl('capsula-nueva', 7), '/capsulas/nueva?persona=7&guia=capsula-nueva')
  for (const key of [START, ...STEPS.map((s) => s.key), END]) assert.deepEqual(at(tourUrl(key, 7)), { id: '7', key })
})

test('tras el registro empieza al entrar en el cofre, y solo ahí', () => {
  assert.deepEqual(at('/personas/7'), { id: '7', key: START })
  for (const url of ['/', '/personas', '/personas/7/fotos', '/personas/7/editar', '/personas/nueva', '/capsulas/nueva', '/ajustes']) {
    assert.equal(at(url), null, url)
  }
  assert.equal(at('/personas/7/videos?guia=fotos'), null)
  assert.equal(at('/personas/7?guia=loquesea').key, START)
})

test('las cuentas antiguas nunca la ven, salvo que la abran desde Ayuda', () => {
  for (const key of [START, 'fotos', END]) assert.equal(at(tourUrl(key, 7), { pending: false, replay: false }), null)
  assert.equal(at('/personas/7', { pending: false }), null)
  assert.deepEqual(at(tourUrl(START, 7), { pending: false, replay: true }), { id: '7', key: START })
  // al volver a verla no salta sola en los demás cofres
  assert.equal(at('/personas/8', { pending: false, replay: true }), null)
  replay.start(); assert.equal(replay.get(), true)
  replay.stop(); assert.equal(replay.get(), false)
})

test('el aviso del final solo sale en el cofre de un menor y no dice ninguna edad', () => {
  const kid = endingFor({ is_minor: true }, 'Lía')
  assert.equal(kid.minor, true)
  assert.match(kid.text, /requisitos de edad de su país/)
  assert.doesNotMatch(kid.title + kid.text, /\d/)
  const mum = endingFor({ is_minor: false }, 'Ana')
  assert.equal(mum.minor, false)
  assert.equal(mum.title, 'Ya conoces el cofre de Ana')
  assert.doesNotMatch(mum.text, /menor|edad/)
})

test('los textos nombran a la persona y explican lo del manual', () => {
  const all = Object.fromEntries(STEPS.map((s) => [s.key, s.text('Lía')]))
  assert.match(all.audios, /Lía/)
  assert.match(all.audios, /micrófono cuando empieces a grabar/)
  assert.match(all.capsulas, /una sola persona/)
  assert.match(all.ideas, /no se comparte sola/)
  assert.deepEqual(STEPS.filter((s) => s.example).map((s) => s.key), ['capsula-abierta'])
})
