// npm test (node --test): la zona horaria de las cápsulas.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openingText, yourTimeText, zoneName, zonedInstant, zonedParts } from './timezones.js'
import { useTestLanguage } from './i18n/testing.js'

await useTestLanguage('es')

const iso = (...a) => zonedInstant(...a).toISOString()

test('la hora elegida se convierte al instante exacto de esa zona, esté donde esté el móvil', () => {
  assert.equal(iso('2027-12-10', '09:00', 'Europe/Madrid'), '2027-12-10T08:00:00.000Z')      // invierno
  assert.equal(iso('2027-07-10', '09:00', 'Europe/Madrid'), '2027-07-10T07:00:00.000Z')      // verano
  assert.equal(iso('2027-12-10', '09:00', 'America/Bogota'), '2027-12-10T14:00:00.000Z')
  assert.equal(iso('2027-12-10', '00:15', 'Asia/Kolkata'), '2027-12-09T18:45:00.000Z')       // media hora y otro día
  assert.equal(iso('2028-02-29', '00:00', 'Pacific/Auckland'), '2028-02-28T11:00:00.000Z')
})

test('los días de cambio de hora también son exactos', () => {
  assert.equal(iso('2027-03-28', '01:30', 'Europe/Madrid'), '2027-03-28T00:30:00.000Z')
  assert.equal(iso('2027-03-28', '03:30', 'Europe/Madrid'), '2027-03-28T01:30:00.000Z')
  assert.equal(iso('2027-10-31', '09:00', 'Europe/Madrid'), '2027-10-31T08:00:00.000Z')
  // las 2:30 de ese día no existen: se abre a las 3:30, y así se muestra antes de sellar
  assert.match(openingText(zonedInstant('2027-03-28', '02:30', 'Europe/Madrid'), 'Europe/Madrid'), /a las 3:30, hora de Madrid$/)
})

test('ida y vuelta: al editar un borrador sale la misma hora', () => {
  for (const tz of ['Europe/Madrid', 'America/New_York', 'Asia/Kolkata', 'UTC']) {
    assert.deepEqual(zonedParts(zonedInstant('2027-12-10', '09:05', tz), tz), { date: '2027-12-10', time: '09:05' })
  }
  assert.ok(Number.isNaN(zonedInstant('', '09:00', 'Europe/Madrid').getTime()))
  assert.ok(Number.isNaN(zonedInstant('2027-12-10', '', 'Europe/Madrid').getTime()))
})

test('la confirmación dice la fecha, la hora y la zona', () => {
  assert.equal(openingText('2027-12-10T08:00:00Z', 'Europe/Madrid'), '10 de diciembre de 2027 a las 9:00, hora de Madrid')
  assert.equal(zoneName('America/Mexico_City'), 'hora de Ciudad de México')
  assert.equal(zoneName('America/Argentina/Buenos_Aires'), 'hora de Buenos Aires')
  assert.equal(zoneName('UTC'), 'hora UTC')
})

test('quien la recibe en otra zona ve también su hora', () => {
  assert.equal(yourTimeText('2027-12-10T08:00:00Z', 'Europe/Madrid', 'America/Bogota'), 'en tu zona, el 10 de diciembre de 2027 a las 3:00')
  assert.equal(yourTimeText('2027-12-10T08:00:00Z', 'Europe/Madrid', 'Europe/Paris'), '')
})
