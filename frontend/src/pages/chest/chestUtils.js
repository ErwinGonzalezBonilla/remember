import { parseDay } from '../../components/ui'
import { t } from '../../i18n/index.js'

export const firstName = (name = '') => name.split(' ')[0]
/** Día del recuerdo: cuándo ocurrió o, si no se sabe, cuándo se guardó. */
export const memoryDate = (m) => (m.happened_on ? parseDay(m.happened_on) : new Date(m.created_at))

/** Momentos destacados: hitos y recuerdos marcados con estrella, del más reciente al más antiguo. */
export const highlights = (memories = []) => memories.filter((m) => m.milestone || m.starred)

/** Hoy en el móvil (AAAA-MM-DD), para que "hoy" y "mañana" de las recomendaciones cuadren con su hora. */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const GENERAL = [
  (n) => t('cofre:que-recuerdo-con-te-saca-una-sonrisa', { n }), (n) => t('cofre:que-te-gustaria-decirle-a-hoy', { n }),
  (n) => t('cofre:que-has-aprendido-de', { n }), (n) => t('cofre:que-momento-con-quieres-guardar-para', { n }),
]
/**
 * "Pregunta de hoy" del cofre: la que ya eligen las recomendaciones para vuestra relación (cambia cada día y no
 * repite las respondidas) o, si hoy no hay ninguna, una general.
 */
export function chestQuestion(recs, name, date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
  return recs?.find((r) => r.question)?.question || GENERAL[day % GENERAL.length](name)
}

/** "Mi nota de hoy": lo último que escribiste hoy en el diario de ese cofre. */
export const noteOfToday = (memories = [], userId, today = localDay()) =>
  memories.find((m) => m.kind === 'text' && m.author_id === userId && localDay(memoryDate(m)) === today)

/** Las recomendaciones del cofre (reglas en el servidor: backend/app/recommendations.py). */
export const recommendationsUrl = (id) => `/api/people/${id}/recommendations?hoy=${localDay()}`
