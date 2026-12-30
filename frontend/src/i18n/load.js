/*
 * Trae los archivos de textos por partes: cada src/locales/<idioma>/<pantalla>.json es un trozo aparte que solo se
 * descarga en el idioma elegido y cuando hace falta. Al abrir la app, los comunes; cada ruta pide los suyos (Texts.jsx)
 * y, con la sesión iniciada, el resto se adelanta en un rato libre.
 */
import { useSyncExternalStore } from 'react'
import { cache } from '../api/client'
import { i18n, language } from './index.js'
import { isLanguage, matchLanguage } from './languages.js'

const KEY = 'rehomi_idioma'
export const CORE = ['comun', 'errores']
const files = import.meta.glob('../locales/*/*.json', { import: 'default' })
const ALL = [...new Set(Object.keys(files).map((f) => f.match(/([^/]+)\.json$/)[1]))]

const pending = new Map()
const load = (lng, ns) => {
  if (i18n.hasResourceBundle(lng, ns)) return null
  const id = `${lng}/${ns}`
  if (!pending.has(id)) {
    pending.set(id, files[`../locales/${id}.json`]()
      .then((texts) => { i18n.addResourceBundle(lng, ns, texts) })
      .finally(() => pending.delete(id)))
  }
  return pending.get(id)
}

export const hasTexts = (names) => names.every((ns) => i18n.hasResourceBundle(language(), ns))
export const loadTexts = (names, lng = language()) => Promise.all(names.map((ns) => load(lng, ns)))

let wanted = null   // el último idioma pedido: si se cambia dos veces seguidas, gana el último

/** Cambia el idioma al momento, sin recargar: primero trae los textos que ya se están usando y después repinta todo. */
export async function changeLanguage(lng) {
  if (!isLanguage(lng)) return
  wanted = lng
  if (lng !== language()) {
    await loadTexts([...new Set([...CORE, ...ALL.filter((ns) => i18n.hasResourceBundle(language(), ns))])], lng)
    if (wanted !== lng) return
    await i18n.changeLanguage(lng)
    cache.invalidate(() => true)   // las recomendaciones y otros textos vienen del servidor en el idioma de antes
  }
  document.documentElement.lang = lng
  try { localStorage.setItem(KEY, lng) } catch { /* modo privado */ }
}

/** Antes de pintar nada: el idioma guardado en este móvil o, la primera vez, el del navegador. */
export async function startLanguage() {
  let saved = null
  try { saved = localStorage.getItem(KEY) } catch { /* modo privado */ }
  const lng = isLanguage(saved) ? saved : matchLanguage(navigator.language)
  await loadTexts(CORE, lng)
  await i18n.changeLanguage(lng)
  document.documentElement.lang = lng
}

/** El resto de textos, en un rato libre: así las pantallas siguientes se abren sin esperar. */
export function preloadTexts() {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500))
  idle(() => { loadTexts(ALL).catch(() => { /* se pedirán al abrir cada pantalla */ }) })
}

const subscribe = (fn) => { i18n.on('languageChanged', fn); return () => i18n.off('languageChanged', fn) }
/** El idioma actual; quien lo usa se vuelve a pintar al cambiarlo. */
export const useLanguage = () => useSyncExternalStore(subscribe, language)
