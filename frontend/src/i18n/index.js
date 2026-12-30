/*
 * Los textos de la app en el idioma elegido (i18next). Aquí no se carga ningún archivo ni hay nada de React, así que
 * también funciona en npm test; los archivos los trae load.js.
 *
 *   t('capsulas:n-fotos', { count: 3 })   → "3 fotos" / "3 photos"      (archivo:clave, en src/locales/<idioma>/)
 *   tree('comun:meses')                   → una lista o un objeto del JSON
 *   <Rich k="…" v={{…}} c={[<b />]} />    → textos con negritas o enlaces dentro (Rich.jsx)
 *
 * t() se llama al pintar, nunca al cargar un módulo: si no, el texto se quedaría en el idioma del principio. Las
 * constantes con textos usan getters (`get label() { return t(…) }`) o funciones.
 */
import i18next from 'i18next'
import { FALLBACK, LANGUAGES } from './languages.js'

export const i18n = i18next.createInstance()
i18n.init({
  resources: {},
  lng: FALLBACK,
  fallbackLng: false,          // cada idioma tiene todas las claves (lo comprueba npm test)
  keySeparator: false,         // las claves son planas
  initAsync: false,
  interpolation: { escapeValue: false },   // React ya escapa
})

export const t = (key, values) => i18n.t(key, values)
export const tree = (key) => i18n.t(key, { returnObjects: true })
export const exists = (key) => i18n.exists(key)
export const language = () => i18n.language
const locale = () => LANGUAGES.find((l) => l.code === i18n.language)?.locale

/** 1234.5 → "1234,5" / "1,234.5" */
export const formatNumber = (n, digits = 0) => n.toLocaleString(locale(), { maximumFractionDigits: digits })

/** ['Ana', 'Beto', 'Lía'] → "Ana, Beto y Lía" / "Ana, Beto, and Lía" */
export const formatList = (items) => new Intl.ListFormat(locale()).format(items)

/** El texto de un valor guardado en la cuenta (que va en español) si es uno de los de la app; si no, lo que escribió. */
export const known = (labels, value) => (value && Object.hasOwn(labels, value) ? labels[value] : value)
