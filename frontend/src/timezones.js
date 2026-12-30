/*
 * Zonas horarias de las cápsulas. La hora de apertura se escribe en la zona de quien crea la cápsula y se guarda
 * con ella: aquí se convierte a un instante exacto y se vuelve a escribir igual desde cualquier otro sitio.
 * Sin React: se prueba con npm test (timezones.test.js).
 */
import { formatLongDate } from './dates.js'

const FALLBACK = 'Europe/Madrid'
export function localZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK } catch { return FALLBACK }
}

/** Ciudades cuyo nombre en español no es el de la zona. La misma lista está en backend/app/routers/capsules.py */
const CITIES = {
  Mexico_City: 'Ciudad de México', New_York: 'Nueva York', Los_Angeles: 'Los Ángeles', London: 'Londres',
  Bogota: 'Bogotá', Panama: 'Panamá', Sao_Paulo: 'São Paulo', Asuncion: 'Asunción', Havana: 'La Habana',
  Paris: 'París', Rome: 'Roma', Berlin: 'Berlín', Brussels: 'Bruselas', Lisbon: 'Lisboa',
  Zurich: 'Zúrich', Canary: 'Canarias', Santo_Domingo: 'Santo Domingo', Costa_Rica: 'Costa Rica',
  Tokyo: 'Tokio', Moscow: 'Moscú', Athens: 'Atenas', Cairo: 'El Cairo', Warsaw: 'Varsovia', Copenhagen: 'Copenhague',
  Stockholm: 'Estocolmo', Vienna: 'Viena', Prague: 'Praga', Istanbul: 'Estambul', Cancun: 'Cancún',
}

/** "Europe/Madrid" → "hora de Madrid" */
export function zoneName(tz) {
  if (!tz.includes('/') || tz.startsWith('Etc/')) return `hora ${tz.replace(/^Etc\//, '')}`
  const city = tz.split('/').at(-1)
  return `hora de ${CITIES[city] || city.replaceAll('_', ' ')}`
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
  return `${formatLongDate(date)} a las ${time.replace(/^0/, '')}, ${zoneName(tz)}`
}

/** Si quien mira está en otra zona con otra hora: "en tu zona, el 10 de diciembre de 2027 a las 3:00". Si no, "". */
export function yourTimeText(instant, tz, here = localZone()) {
  const a = zonedParts(instant, tz)
  const b = zonedParts(instant, here)
  if (a.date === b.date && a.time === b.time) return ''
  return `en tu zona, el ${formatLongDate(b.date)} a las ${b.time.replace(/^0/, '')}`
}
