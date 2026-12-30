import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { t } from '../../i18n/index.js'
import { useTestLanguage } from '../../i18n/testing.js'
import { benefits, PLANS, PURCHASES_ENABLED } from './premiumPlan.js'

await useTestLanguage('es')
const page = readFileSync(new URL('./Premium.jsx', import.meta.url), 'utf8')

test('Premium enseña los precios acordados', () => {
  assert.deepEqual(PLANS.map((p) => `${p.price}/${p.per}`), ['5,99 $/mes', '49,99 $/año'])
  assert.equal(benefits().length, 13)
  assert.match(page, /premium:precios-provisionales/)
  assert.equal(t('premium:precios-provisionales'), 'Precios provisionales')
})

test('Premium no deja comprar: botón desactivado, sin acción y sin llamadas', () => {
  assert.equal(PURCHASES_ENABLED, false)
  const button = page.match(/<button[^]*?<\/button>/g)
  assert.equal(button.length, 1)
  assert.match(button[0], /disabled/)
  assert.match(button[0], /premium:actualizar-a-premium/)
  assert.match(page, /premium:proximamente/)
  assert.doesNotMatch(page, /onClick|onSubmit|fetch\(|api\(|href=/)
})
