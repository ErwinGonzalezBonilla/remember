import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BENEFITS, PLANS, PURCHASES_ENABLED } from './premiumPlan.js'

const page = readFileSync(new URL('./Premium.jsx', import.meta.url), 'utf8')

test('Premium enseña los precios acordados', () => {
  assert.deepEqual(PLANS.map((p) => `${p.price}/${p.per}`), ['5,99 $/mes', '49,99 $/año'])
  assert.equal(BENEFITS.length, 13)
  assert.match(page, /Precios provisionales/)
})

test('Premium no deja comprar: botón desactivado, sin acción y sin llamadas', () => {
  assert.equal(PURCHASES_ENABLED, false)
  const button = page.match(/<button[^]*?<\/button>/g)
  assert.equal(button.length, 1)
  assert.match(button[0], /disabled/)
  assert.match(button[0], /Actualizar a Premium/)
  assert.match(page, /Próximamente/)
  assert.doesNotMatch(page, /onClick|onSubmit|fetch\(|api\(|href=/)
})
