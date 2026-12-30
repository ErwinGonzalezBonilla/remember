// npm test (node --test): los idiomas tienen los mismos textos, las pantallas piden los suyos y no queda nada escrito a mano.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import babelTraverse from '@babel/traverse'
import { formatDate, timeAgo } from '../dates.js'
import { formatList, formatNumber, i18n, t } from './index.js'
import { LANGUAGES, isLanguage, matchLanguage } from './languages.js'
import { files, languages, texts, useTestLanguage } from './testing.js'

const traverse = babelTraverse.default || babelTraverse
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const NAMES = files('es')

/** Todos los textos de un archivo como [ruta, texto], también los de dentro de listas y objetos (preguntas, ayuda, legal). */
function flat(value, path = '') {
  if (typeof value === 'string') return [[path, value]]
  return Object.entries(value).flatMap(([k, v]) => flat(v, path ? `${path}/${k}` : k))
}
/** Lo que no puede cambiar al traducir: {{valores}} y <0>etiquetas</0>. */
const marks = (s) => [...new Set(s.match(/\{\{\w+\}\}|<\/?\d+\/?>/g))].sort()

test('cada idioma de la lista tiene su carpeta con los mismos archivos', () => {
  assert.deepEqual(languages().sort(), LANGUAGES.map((l) => l.code).sort())
  languages().forEach((lng) => assert.deepEqual(files(lng), NAMES, lng))
})

test('es y en tienen exactamente las mismas claves, con los mismos valores y etiquetas dentro', () => {
  for (const { code } of LANGUAGES) {
    for (const ns of NAMES) {
      const es = flat(texts('es', ns))
      const other = new Map(flat(texts(code, ns)))
      assert.deepEqual([...other.keys()].sort(), es.map(([k]) => k).sort(), `${code}/${ns}.json`)
      for (const [k, text] of es) {
        assert.ok(other.get(k).trim(), `${code}/${ns}:${k} está vacío`)
        // "una foto" puede no llevar el número que sí lleva "3 fotos"
        const skip = /_(one|zero)$/.test(k) ? ['{{count}}'] : []
        const clean = (s) => marks(s).filter((m) => !skip.includes(m))
        assert.deepEqual(clean(other.get(k)), clean(text), `${code}/${ns}:${k}`)
      }
    }
  }
})

test('en inglés no queda nada en español', () => {
  for (const ns of NAMES) {
    for (const [k, text] of flat(texts('en', ns))) {
      if (!k.startsWith('ciudad-')) assert.doesNotMatch(text, /[¿¡ñáéíóú«»]|\b(el|los|las|una|tu|para|con|que)\b/i, `en/${ns}:${k}`)
    }
  }
})

/* ---------- El código ---------- */

const walkDir = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (
  e.isDirectory() ? walkDir(resolve(dir, e.name)) : /\.jsx?$/.test(e.name) ? [resolve(dir, e.name)] : []))
const CODE = walkDir(SRC).filter((f) => !/\.test\.js$|testing\.js$/.test(f))
const parsed = new Map()
const ast = (f) => {
  if (!parsed.has(f)) parsed.set(f, parse(readFileSync(f, 'utf8'), { sourceType: 'module', plugins: ['jsx'] }))
  return parsed.get(f)
}
const short = (f) => relative(SRC, f).replaceAll('\\', '/')

/** Las claves `archivo:clave` de un módulo. Las que se montan (`comun:ciudad-${x}`) acaban en "*". */
function keysOf(f) {
  const out = new Set()
  const add = (s, partial) => {
    const m = s.match(/^([a-z]+):([\w-]*)$/)
    if (m && NAMES.includes(m[1]) && (m[2] || partial)) out.add(s + (partial ? '*' : ''))
  }
  traverse(ast(f), {
    StringLiteral(p) { add(p.node.value, p.parent.type === 'BinaryExpression' && p.parent.operator === '+' && p.key === 'left' && !/^(t|tree)$/.test(p.parent.callee?.name)) },
    TemplateLiteral(p) { add(p.node.quasis[0].value.cooked, p.node.expressions.length > 0) },
  })
  return out
}

test('todas las claves que usa el código existen y no sobra ninguna', () => {
  const real = new Set(NAMES.flatMap((ns) => Object.keys(texts('es', ns)).map((k) => `${ns}:${k}`)))
  const base = (k) => k.replace(/_(zero|one|other|many)$/, '')
  const bases = new Set([...real].map(base))
  const used = new Set(CODE.flatMap((f) => [...keysOf(f)]))
  const missing = [...used].filter((k) => (k.endsWith('*') ? ![...bases].some((b) => b.startsWith(k.slice(0, -1))) : !bases.has(k) && !real.has(k)))
  assert.deepEqual(missing, [])
  const prefixes = [...used].filter((k) => k.endsWith('*')).map((k) => k.slice(0, -1))
  assert.deepEqual([...bases].filter((k) => !used.has(k) && !prefixes.some((p) => k.startsWith(p))), [])
})

test('cada llamada da todos los valores que espera su texto', () => {
  const all = Object.fromEntries(NAMES.flatMap((ns) => Object.entries(texts('es', ns)).map(([k, v]) => [`${ns}:${k}`, v])))
  const problems = []
  const compare = (f, line, key, values) => {
    for (const [k, text] of Object.entries(all)) {
      if (typeof text !== 'string' || (k !== key && k.replace(/_(zero|one|other|many)$/, '') !== key)) continue
      const missing = marks(text).filter((m) => m.startsWith('{')).map((m) => m.slice(2, -2)).filter((m) => !values.includes(m))
      if (missing.length) problems.push(`${short(f)}:${line} ${k} necesita ${missing.join(', ')}`)
    }
  }
  const names = (node) => {
    if (!node) return []
    if (node.type !== 'ObjectExpression' || node.properties.some((x) => x.type !== 'ObjectProperty')) return null   // no se sabe
    return node.properties.map((x) => x.key.name || x.key.value)
  }
  const keys = (node) => (node?.type === 'ConditionalExpression' ? [...keys(node.consequent), ...keys(node.alternate)]
    : node?.type === 'StringLiteral' ? [node.value] : [])
  for (const f of CODE) {
    traverse(ast(f), {
      CallExpression({ node }) {
        if (node.callee.name !== 't') return
        const values = names(node.arguments[1])
        if (values) keys(node.arguments[0]).forEach((k) => compare(f, node.loc.start.line, k, values))
      },
      JSXOpeningElement({ node }) {
        if (node.name.name !== 'Rich') return
        const attr = (n) => { const a = node.attributes.find((x) => x.name?.name === n)?.value; return a?.expression || a }
        const values = names(attr('v'))
        if (values) keys(attr('k')).forEach((k) => compare(f, node.loc.start.line, k, values))
      },
    })
  }
  assert.deepEqual(problems, [])
})

/** Los archivos de textos que usa un módulo y todo lo que importa (los import() perezosos se cuentan aparte). */
function neededBy(f, seen = new Set()) {
  if (seen.has(f)) return seen
  seen.add(f)
  for (const node of ast(f).program.body) {
    const from = node.source?.value
    if (!from?.startsWith('.')) continue
    const path = resolve(dirname(f), from)
    const hit = ['', '.js', '.jsx'].map((x) => path + x).find((x) => /\.jsx?$/.test(x) && existsSync(x) && statSync(x).isFile())
    if (hit) neededBy(hit, seen)
  }
  return seen
}
const namesNeeded = (f) => new Set([...neededBy(f)].flatMap((x) => [...keysOf(x)].map((k) => k.split(':')[0])))

test('cada pantalla declara todos los archivos de textos que usa', () => {
  const app = readFileSync(resolve(SRC, 'App.jsx'), 'utf8')
  const load = readFileSync(resolve(SRC, 'i18n/load.js'), 'utf8')
  const core = load.match(/CORE = \[(.*?)\]/)[1].match(/\w+/g)
  const file = {}
  for (const [, names, path] of app.matchAll(/^import (.+?) from '(\.\/pages\/[^']+)'/gm)) names.match(/\w+/g).forEach((n) => { file[n] = path })
  for (const [, name, path] of app.matchAll(/const (\w+) = lazy\(\(\) => import\('([^']+)'\)/g)) file[name] = path
  let checked = 0
  const problems = []
  for (const line of app.split('\n').filter((l) => /<Route path|<ChestTour/.test(l))) {
    for (const [, name] of line.matchAll(/<(\w+)/g)) {
      if (!file[name]) continue
      const declared = [...core, ...(line.match(/ ns="([^"]*)"/)?.[1].split(' ') || [])]
      const missing = [...namesNeeded(resolve(SRC, `${file[name]}.jsx`))].filter((ns) => !declared.includes(ns))
      if (missing.length) problems.push(`${name}: añade a su ruta en App.jsx ns="… ${missing.join(' ')}"`)
      checked += 1
    }
  }
  assert.deepEqual(problems, [])
  assert.ok(checked > 40)
  // Lo que se pinta fuera de las rutas solo puede usar los textos comunes
  for (const f of ['main.jsx', 'components/ui.jsx', 'components/UpdateBanner.jsx', 'context/AuthContext.jsx']) {
    const inApp = [...namesNeeded(resolve(SRC, f))].filter((ns) => !core.includes(ns))
    if (f !== 'main.jsx') assert.deepEqual(inApp, [], f)
  }
  const launcher = readFileSync(resolve(SRC, 'pages/ideas/IdeaLauncher.jsx'), 'utf8').match(/ns="([^"]*)"/)[1].split(' ')
  assert.deepEqual([...namesNeeded(resolve(SRC, 'pages/ideas/IdeaLauncher.jsx'))].filter((ns) => !core.includes(ns) && !launcher.includes(ns)), [])
})

/* ---------- Texto escrito a mano ---------- */

const LETTERS = /\p{L}{2}/u
const VISIBLE_ATTR = /^(alt|title|placeholder|label|text|subtitle|hint|badge|confirm|empty|aria-(label|description|roledescription|valuetext|placeholder))$/
/** Lo que se escribe igual en todos los idiomas: marcas, ejemplos y formatos. */
const SAME = [/^Rehomi( (Premium|Free))?$/i, /^@$/, /^nombre@email\.com$/, /^(MB|GB|KB|QR|PIN|px)$/, /^felixflores$/, /^K7QM-3XPA$/, /^https:\/\/…$/,
  /^(Enter|Escape|Tab|Home|End)$/, /^Bearer $/, /^Notification$/]   // teclas y valores técnicos
/** main.jsx: el aviso de cuando no se han podido bajar los textos, en los dos idiomas. languages.js: el nombre de cada uno. */
const EXCEPT = new Set(['main.jsx', 'i18n/languages.js', 'dates.js'])
const same = (s) => SAME.some((r) => r.test(s) || r.test(s.trim()))
/** ¿Parece una frase para personas y no un valor técnico? */
const sentence = (s) => /[áéíóúñü¿¡«»]|\p{L}…/iu.test(s) || /^\p{Lu}\p{Ll}+[.!?:]?$/u.test(s.trim()) || /^\p{Lu}\p{Ll}+( \p{L}+)+/u.test(s.trim()) || (/ /.test(s.trim()) && / (de|la|el|en|un|una|tu|con|para|y|que|no|los|las|por|al|del|su|se|es|the|of|your|to|and) /i.test(` ${s} `))

function handwritten(f) {
  const found = []
  const add = (p, s) => found.push(`${short(f)}:${p.node.loc.start.line} ${s.trim().slice(0, 60)}`)
  const attr = (p) => { const n = p.findParent((x) => x.isJSXAttribute())?.node.name.name; return typeof n === 'string' ? n : null }
  const check = (p, s) => {
    const name = attr(p)
    if (!LETTERS.test(s) || same(s)) return
    if (p.parent.type === 'JSXAttribute' && VISIBLE_ATTR.test(name)) { add(p, s); return }
    if (/^(className|style|d|points|viewBox|to|href|src|key)$/.test(name || '')) return
    if (sentence(s)) add(p, s)
  }
  traverse(ast(f), {
    JSXText(p) { if (LETTERS.test(p.node.value) && !same(p.node.value)) add(p, p.node.value) },
    StringLiteral(p) {
      if (/^(Import|Export)/.test(p.parent.type) || (p.key === 'key' && !p.parent.computed)) return   // los valores guardados van de clave
      if (p.findParent((x) => x.isCallExpression() && /^console$/.test(x.node.callee.object?.name))) return
      check(p, p.node.value)
    },
    TemplateElement(p) { check(p, p.node.value.cooked) },
  })
  return found
}

test('no queda texto visible escrito a mano en los componentes', () => {
  assert.deepEqual(CODE.filter((f) => !EXCEPT.has(short(f))).flatMap(handwritten), [])
})

test('el detector encuentra textos escritos a mano', () => {
  const probe = (code) => { parsed.set('probe', parse(code, { sourceType: 'module', plugins: ['jsx'] })); return handwritten('probe').length }
  assert.equal(probe('const a = <p>Hola</p>'), 1)
  assert.equal(probe('const a = <input placeholder="Nombre" aria-label="Cerrar" />'), 2)
  assert.equal(probe('const e = new Error("No se pudo guardar")'), 1)
  assert.equal(probe('const e = { text: "Cerrar" }'), 1)
  assert.equal(probe('const e = `Quedan ${n} para el día`'), 2)   // cada trozo
  assert.equal(probe("const a = <p className=\"a b\">{t('comun:x')} · Rehomi</p>"), 1)   // junto a la marca también se ve
  assert.equal(probe("const a = <p className=\"card\">{t('comun:x')}</p>"), 0)
})

/* ---------- En marcha ---------- */

test('el idioma del móvil: español si es español, y si no, inglés', () => {
  assert.equal(matchLanguage('es-MX'), 'es')
  assert.equal(matchLanguage('en-GB'), 'en')
  assert.equal(matchLanguage('fr-FR'), 'en')
  assert.equal(matchLanguage(undefined), 'en')
  assert.equal(isLanguage('fr'), false)
})

test('fechas, números y listas cambian con el idioma', async () => {
  const days = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d }
  await useTestLanguage('es')
  assert.equal(formatNumber(1234.5, 1).replace('.', ''), '1234,5')
  assert.equal(formatList(['Ana', 'Beto', 'Lía']), 'Ana, Beto y Lía')
  const es = [timeAgo(days(3).toISOString()), formatDate('2026-03-05')]
  await useTestLanguage('en')
  assert.equal(formatNumber(1234.5, 1), '1,234.5')
  assert.equal(i18n.language, 'en')
  const en = [timeAgo(days(3).toISOString()), formatDate('2026-03-05')]
  assert.deepEqual(es, ['hace 3 días', '5 mar 2026'])
  assert.deepEqual(en, ['3 days ago', '5 Mar 2026'])
  assert.equal(t('comun:cerrar'), 'Close')
})
