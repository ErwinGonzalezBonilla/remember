import { parseDay } from '../../components/ui'

export const firstName = (name = '') => name.split(' ')[0]
/** Día del recuerdo: cuándo ocurrió o, si no se sabe, cuándo se guardó. */
export const memoryDate = (m) => (m.happened_on ? parseDay(m.happened_on) : new Date(m.created_at))

/** Momentos destacados: hitos y recuerdos marcados con estrella, del más reciente al más antiguo. */
export const highlights = (memories = []) => memories.filter((m) => m.milestone || m.starred)

/** Hoy en el móvil (AAAA-MM-DD), para que "hoy" y "mañana" de las recomendaciones cuadren con su hora. */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Las recomendaciones del cofre (reglas en el servidor: backend/app/recommendations.py). */
export const recommendationsUrl = (id) => `/api/people/${id}/recommendations?hoy=${localDay()}`
