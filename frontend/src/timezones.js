/*
 * Zonas horarias de las cápsulas. La hora de apertura se escribe en la zona de quien crea la cápsula y se guarda
 * con ella: aquí se convierte a un instante exacto y se vuelve a escribir igual desde cualquier otro sitio.
 * Sin React: se prueba con npm test (timezones.test.js).
 */
import { formatLongDate } from './dates.js'
import { exists, t } from './i18n/index.js'

const FALLBACK = 'Europe/Madrid'
export function localZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK } catch { return FALLBACK }
}

/** "Europe/Madrid" → "hora de Madrid" */
export function zoneName(tz) {
  if (!tz.includes('/') || tz.startsWith('Etc/')) return t('comun:hora-zona', { zone: tz.replace(/^Etc\//, '') })
  const city = tz.split('/').at(-1)
  // Las ciudades que cambian de nombre, en comun.json. La misma lista está en backend/app/i18n
  const key = `comun:ciudad-${city.replaceAll('_', '-')}`
  return t('comun:hora-de-ciudad', { city: exists(key) ? t(key) : city.replaceAll('_', ' ') })
}

const two = (n) => String(n).padStart(2, '0')

/** El día y la hora de reloj de un instante en esa zona: { date: "2027-12-10", time: "09:00" }. */
export function zonedParts(instant, tz) {
  const d = new Date(instant)
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(d).map((x) => [x.type, x.value]))
    return { date: `${p.year.padStart(4, '0')}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
  } catch {   // una zona que este navegador no conoce: la del dispositivo
    return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` }
  }
}

const asUtc = ({ date, time }) => Date.parse(`${date}T${time}:00Z`)

/**
 * "2027-12-10" + "09:00" en esa zona → el instante exacto (Date), con su horario de verano o de invierno.
 * Una hora que no existe (al adelantar el reloj) pasa a la siguiente que sí. Fecha no válida si falta algo.
 */
export function zonedInstant(date, time, tz) {
  const wall = asUtc({ date, time })
  if (Number.isNaN(wall)) return new Date(NaN)
  const offset = (ms) => asUtc(zonedParts(ms, tz)) - ms
  const first = wall - offset(wall)
  return new Date(wall - offset(first))
}

/** "10 de diciembre de 2027 a las 9:00, hora de Madrid": como lo escribió quien creó la cápsula. */
export function openingText(instant, tz) {
  const { date, time } = zonedParts(instant, tz)
  return t('comun:fecha-hora-zona', { date: formatLongDate(date), time: time.replace(/^0/, ''), zone: zoneName(tz) })
}

/** Si quien mira está en otra zona con otra hora: "en tu zona, el 10 de diciembre de 2027 a las 3:00". Si no, "". */
export function yourTimeText(instant, tz, here = localZone()) {
  const a = zonedParts(instant, tz)
  const b = zonedParts(instant, here)
  if (a.date === b.date && a.time === b.time) return ''
  return t('comun:en-tu-zona', { date: formatLongDate(b.date), time: b.time.replace(/^0/, '') })
}
