import { formatDate, todayOrYesterday } from '../../dates'
import { t } from '../../i18n/index.js'

/** Categorías sugeridas (opcionales). Se guarda la clave, en español; `categoryLabel` la enseña en el idioma elegido.
 * El servidor acepta cualquier texto corto. */
const CATEGORY_LABELS = {
  Pensamiento: () => t('ideas:categoria-pensamiento'), Experiencia: () => t('ideas:categoria-experiencia'),
  Aprendizaje: () => t('ideas:categoria-aprendizaje'), Enseñanza: () => t('ideas:categoria-ensenanza'),
  Consejo: () => t('ideas:categoria-consejo'), Otra: () => t('ideas:categoria-otra'),
}
export const CATEGORIES = Object.keys(CATEGORY_LABELS)
export const categoryLabel = (c) => (Object.hasOwn(CATEGORY_LABELS, c) ? CATEGORY_LABELS[c]() : c)

/** "Solo para mí": la idea no va en ningún cofre (person_id vacío) y es siempre privada. */
export const NO_CHEST = 'none'

const LAST_KEY = 'rehomi_idea_person'
/** El último cofre en el que guardaste una idea (para preseleccionarlo), o null si fue "Solo para mí". */
export const lastPerson = {
  get: () => { try { return Number(localStorage.getItem(LAST_KEY)) || null } catch { return null } },
  set: (id) => { try { localStorage.setItem(LAST_KEY, String(id)) } catch { /* modo privado */ } },
}

const pad = (n) => String(n).padStart(2, '0')

/** "14:05" en la hora del móvil. */
export const timeText = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }

/** "Hoy", "Ayer" o "3 dic 2026". */
export function dayLabel(iso) {
  const d = new Date(iso)
  const today = new Date()
  const near = todayOrYesterday(d)
  if (near) return near
  return formatDate(d, { year: d.getFullYear() !== today.getFullYear() })
}

/** Fecha relativa con la hora: "Hoy · 10:05", "Ayer · 22:53", "25 nov · 19:40" (con el año si no es este). */
export const whenText = (iso) => `${dayLabel(iso)} · ${timeText(iso)}`


/** "1:05" */
export const duration = (s) => (s == null ? '' : `${Math.floor(s / 60)}:${pad(s % 60)}`)

/** Las referencias, una por línea; las que son enlaces se pueden abrir. */
export function referenceLines(text) {
  return (text || '').split('\n').map((l) => l.trim()).filter(Boolean)
    .map((line) => ({ line, href: /^https?:\/\/\S+$/i.test(line) ? line : null }))
}

/** Título sugerido al convertir una idea: su primera línea, corta. */
export function titleFrom(idea) {
  const first = (idea?.text || '').split('\n')[0].trim()
  if (!first) return idea?.category ? categoryLabel(idea.category) : ''
  return first.length > 60 ? `${first.slice(0, 57).trimEnd()}…` : first
}

/** Convertir en… → adónde lleva cada opción. */
export const CONVERT = [
  { key: 'text', icon: 'note', get label() { return t('ideas:nota') }, to: (id) => `/recuerdos/nuevo?tipo=text&idea=${id}` },
  { key: 'letter', icon: 'edit', get label() { return t('ideas:carta') }, to: (id) => `/capsulas/nueva?idea=${id}` },
  { key: 'photo', icon: 'camera', get label() { return t('ideas:foto') }, to: (id) => `/recuerdos/nuevo?tipo=photo&idea=${id}` },
  { key: 'video', icon: 'video', get label() { return t('ideas:video') }, to: (id) => `/recuerdos/nuevo?tipo=video&idea=${id}` },
  { key: 'audio', icon: 'mic', get label() { return t('ideas:audio') }, to: (id) => `/recuerdos/nuevo?tipo=audio&idea=${id}` },
  { key: 'capsule', icon: 'hourglass', get label() { return t('ideas:capsula-del-tiempo') }, to: (id) => `/capsulas/nueva?idea=${id}` },
]

/** "Convertida en recuerdo" → enlace. */
export function convertedLink(idea) {
  if (!idea.converted_kind) return null
  return idea.converted_kind === 'memory'
    ? { to: `/recuerdo/${idea.converted_id}`, text: t('ideas:convertida-en-recuerdo') }
    : { to: `/capsula/${idea.converted_id}`, text: t('ideas:convertida-en-capsula') }
}
