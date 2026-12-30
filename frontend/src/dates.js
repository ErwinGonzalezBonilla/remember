/**
 * Fechas de toda la app en UN solo sitio, con el formato que cada persona elige en Ajustes → Formato de fecha
 * (se guarda en el servidor: user.date_format). AuthContext llama a setDateFormat() al cargar el usuario.
 *
 *                     DD/MM/AAAA (por defecto)     MM/DD/AAAA                 AAAA-MM-DD
 * formatDate          27 nov 2026                  nov 27, 2026               2026-11-27
 *   { year: false }   27 nov                       nov 27                     11-27
 * formatLongDate      27 de noviembre de 2026      noviembre 27, 2026         2026-11-27
 *   { weekday }       viernes 27 de noviembre…     viernes, noviembre 27…     viernes 2026-11-27
 * formatDayMonth      27 de noviembre              noviembre 27               11-27
 * formatMonthYear     nov 2026                     nov 2026                   2026-11
 * formatNumeric       27/11/2026                   11/27/2026                 2026-11-27
 * formatDateTime      27 de noviembre de 2026 a las 09:00 (con el orden de cada formato)
 *
 * Los meses, los días y el orden de las palabras salen del idioma elegido (src/locales/<idioma>/comun.json).
 * En inglés: 27 Nov 2026 · Nov 27, 2026 · 27 November 2026 at 09:00.
 *
 * Los títulos de mes del calendario y de los grupos ("Noviembre 2026") y lo relativo ("Hoy", "Ayer") no cambian.
 */
import { t, tree } from './i18n/index.js'

export const DATE_FORMATS = ['DD/MM/AAAA', 'MM/DD/AAAA', 'AAAA-MM-DD']
const DEFAULT = 'DD/MM/AAAA'
let format = DEFAULT

export function setDateFormat(value) { format = DATE_FORMATS.includes(value) ? value : DEFAULT }
export const getDateFormat = () => format

export const monthLong = (i) => tree('comun:meses')[i]
export const monthShort = (i) => tree('comun:meses-cortos')[i]
export const weekday = (i) => tree('comun:dias-semana')[i]
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)
/** "Noviembre 2026": títulos del calendario y de los grupos. */
export const monthTitle = (d) => `${capital(monthLong(d.getMonth()))} ${d.getFullYear()}`

/** "Hoy" o "Ayer"; null si es otro día. */
export function todayOrYesterday(value, now = new Date()) {
  const d = toDate(value)
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000)
  return days === 0 ? t('comun:hoy') : days === 1 ? t('comun:ayer') : null
}

/** "ahora", "hace 5 min", "hace 3 h", "ayer", "hace 3 días". */
export function timeAgo(value, now = Date.now()) {
  const s = Math.max(0, (now - toDate(value)) / 1000)
  if (s < 60) return t('comun:ahora')
  if (s < 3600) return t('comun:hace-min', { n: Math.floor(s / 60) })
  if (s < 86400) return t('comun:hace-h', { n: Math.floor(s / 3600) })
  const d = Math.floor(s / 86400)
  return d === 1 ? t('comun:ayer-min') : t('comun:hace-dias', { count: d })
}

/** Cómo se enseña cada formato en Ajustes ("DD/MM/AAAA" es también lo que se guarda). */
export const formatLabel = (f) => f.replaceAll('A', t('comun:letra-ano'))

const pad = (n) => String(n).padStart(2, '0')

/** "YYYY-MM-DD" se lee en hora local (no en UTC) para que no cambie el día. */
export function parseDay(iso) {
  if (!iso) return null
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Date, "YYYY-MM-DD" o fecha y hora ISO → Date (o null). */
export function toDate(value) {
  if (!value) return null
  if (value instanceof Date) return value
  return value.length > 10 ? new Date(value) : parseDay(value)
}

const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function formatDate(value, { year = true } = {}) {
  const d = toDate(value)
  if (!d) return ''
  const day = d.getDate(); const mon = monthShort(d.getMonth()); const y = d.getFullYear()
  if (format === 'AAAA-MM-DD') return year ? iso(d) : `${pad(d.getMonth() + 1)}-${pad(day)}`
  if (format === 'MM/DD/AAAA') return year ? `${mon} ${day}, ${y}` : `${mon} ${day}`
  return year ? `${day} ${mon} ${y}` : `${day} ${mon}`
}

export function formatLongDate(value, { weekday: withWeekday = false, year = true } = {}) {
  const d = toDate(value)
  if (!d) return ''
  const wd = withWeekday ? weekday(d.getDay()) : ''
  const day = d.getDate(); const mon = monthLong(d.getMonth()); const y = d.getFullYear()
  let text
  if (format === 'AAAA-MM-DD') text = year ? iso(d) : `${pad(d.getMonth() + 1)}-${pad(day)}`
  else if (format === 'MM/DD/AAAA') text = year ? `${mon} ${day}, ${y}` : `${mon} ${day}`
  else text = year ? t('comun:fecha-larga-dma', { day, mon, y }) : t('comun:fecha-larga-dm', { day, mon })
  if (!wd) return text
  return format === 'MM/DD/AAAA' ? `${wd}, ${text}` : `${wd} ${text}`
}

export const formatDayMonth = (value) => formatLongDate(value, { year: false })

export function formatMonthYear(value) {
  const d = toDate(value)
  if (!d) return ''
  return format === 'AAAA-MM-DD' ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}` : `${monthShort(d.getMonth())} ${d.getFullYear()}`
}

export function formatNumeric(value) {
  const d = toDate(value)
  if (!d) return ''
  const dd = pad(d.getDate()); const mm = pad(d.getMonth() + 1); const y = d.getFullYear()
  if (format === 'AAAA-MM-DD') return `${y}-${mm}-${dd}`
  if (format === 'MM/DD/AAAA') return `${mm}/${dd}/${y}`
  return `${dd}/${mm}/${y}`
}

/** "27 de noviembre de 2026 a las 09:00" (con `padHour: false`, "a las 9:00"). */
export function formatDateTime(value, { padHour = true } = {}) {
  const d = toDate(value)
  if (!d) return ''
  const h = padHour ? pad(d.getHours()) : d.getHours()
  return t('comun:fecha-y-hora', { date: formatLongDate(d), time: `${h}:${pad(d.getMinutes())}` })
}

/** Ejemplo para el selector de Ajustes: cómo se verá hoy cada formato. */
export function formatExample(value, date = new Date()) {
  const prev = format
  setDateFormat(value)
  const out = formatNumeric(date)
  format = prev
  return out
}
