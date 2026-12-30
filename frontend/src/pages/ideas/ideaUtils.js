import { formatDate } from '../../components/ui'

/** Categorías sugeridas (opcionales). El servidor acepta cualquier texto corto. */
export const CATEGORIES = ['Pensamiento', 'Experiencia', 'Aprendizaje', 'Enseñanza', 'Consejo', 'Otra']

/** "Solo para mí": la idea no va en ningún cofre (person_id vacío) y es siempre privada. */
export const NO_CHEST = 'none'

const LAST_KEY = 'rehomi_idea_person'
/** El último cofre en el que guardaste una idea (para preseleccionarlo), o null si fue "Solo para mí". */
export const lastPerson = {
  get: () => { try { return Number(localStorage.getItem(LAST_KEY)) || null } catch { return null } },
  set: (id) => { try { localStorage.setItem(LAST_KEY, String(id)) } catch { /* modo privado */ } },
}

const pad = (n) => String(n).padStart(2, '0')
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** "14:05" en la hora del móvil. */
export const timeText = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }

/** "Hoy", "Ayer" o "3 dic 2026". */
export function dayLabel(iso) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1)
  if (dayKey(d) === dayKey(today)) return 'Hoy'
  if (dayKey(d) === dayKey(yesterday)) return 'Ayer'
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
  if (!first) return idea?.category || ''
  return first.length > 60 ? `${first.slice(0, 57).trimEnd()}…` : first
}

/** Convertir en… → adónde lleva cada opción. */
export const CONVERT = [
  { key: 'text', icon: 'note', label: 'Nota', to: (id) => `/recuerdos/nuevo?tipo=text&idea=${id}` },
  { key: 'letter', icon: 'edit', label: 'Carta', to: (id) => `/capsulas/nueva?idea=${id}` },
  { key: 'photo', icon: 'camera', label: 'Foto', to: (id) => `/recuerdos/nuevo?tipo=photo&idea=${id}` },
  { key: 'video', icon: 'video', label: 'Video', to: (id) => `/recuerdos/nuevo?tipo=video&idea=${id}` },
  { key: 'audio', icon: 'mic', label: 'Audio', to: (id) => `/recuerdos/nuevo?tipo=audio&idea=${id}` },
  { key: 'capsule', icon: 'hourglass', label: 'Cápsula del tiempo', to: (id) => `/capsulas/nueva?idea=${id}` },
]

/** "Convertida en recuerdo" → enlace. */
export function convertedLink(idea) {
  if (!idea.converted_kind) return null
  return idea.converted_kind === 'memory'
    ? { to: `/recuerdo/${idea.converted_id}`, text: 'Convertida en recuerdo' }
    : { to: `/capsula/${idea.converted_id}`, text: 'Convertida en cápsula' }
}
