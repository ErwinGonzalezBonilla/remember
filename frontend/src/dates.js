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
 * Los títulos de mes del calendario y de los grupos ("Noviembre 2026") y lo relativo ("Hoy", "Ayer") no cambian.
 */
export const DATE_FORMATS = ['DD/MM/AAAA', 'MM/DD/AAAA', 'AAAA-MM-DD']
const DEFAULT = 'DD/MM/AAAA'
let format = DEFAULT

export function setDateFormat(value) { format = DATE_FORMATS.includes(value) ? value : DEFAULT }
export const getDateFormat = () => format

export const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre',
  'octubre', 'noviembre', 'diciembre']
export const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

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
  const day = d.getDate(); const mon = MONTHS_SHORT[d.getMonth()]; const y = d.getFullYear()
  if (format === 'AAAA-MM-DD') return year ? iso(d) : `${pad(d.getMonth() + 1)}-${pad(day)}`
  if (format === 'MM/DD/AAAA') return year ? `${mon} ${day}, ${y}` : `${mon} ${day}`
  return year ? `${day} ${mon} ${y}` : `${day} ${mon}`
}

export function formatLongDate(value, { weekday = false, year = true } = {}) {
  const d = toDate(value)
  if (!d) return ''
  const wd = weekday ? WEEKDAYS[d.getDay()] : ''
  const day = d.getDate(); const mon = MONTHS_LONG[d.getMonth()]; const y = d.getFullYear()
  let text
  if (format === 'AAAA-MM-DD') text = year ? iso(d) : `${pad(d.getMonth() + 1)}-${pad(day)}`
  else if (format === 'MM/DD/AAAA') text = year ? `${mon} ${day}, ${y}` : `${mon} ${day}`
  else text = year ? `${day} de ${mon} de ${y}` : `${day} de ${mon}`
  if (!wd) return text
  return format === 'MM/DD/AAAA' ? `${wd}, ${text}` : `${wd} ${text}`
}

export const formatDayMonth = (value) => formatLongDate(value, { year: false })

export function formatMonthYear(value) {
  const d = toDate(value)
  if (!d) return ''
  return format === 'AAAA-MM-DD' ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}` : `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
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
  return `${formatLongDate(d)} a las ${h}:${pad(d.getMinutes())}`
}

/** Ejemplo para el selector de Ajustes: cómo se verá hoy cada formato. */
export function formatExample(value, date = new Date()) {
  const prev = format
  setDateFormat(value)
  const out = formatNumeric(date)
  format = prev
  return out
}
