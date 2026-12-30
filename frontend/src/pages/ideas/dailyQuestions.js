/**
 * "Idea para hoy": una pregunta al día sobre recuerdos, familia, aprendizajes y deseos.
 * Se elige por la fecha (el número de día desde el 1 de enero de 1970, en la hora del móvil), así que todo el mundo
 * ve la misma pregunta el mismo día y cambia a medianoche. Para añadir preguntas, ponlas al final de la lista "hoy" de src/locales/<idioma>/preguntas.json, en todos los idiomas: si se
 * insertan en medio, cambia la pregunta de los días siguientes.
 */
import { tree } from '../../i18n/index.js'

export const questions = () => tree('preguntas:hoy')

/** La pregunta del día, igual para todo el mundo ese día. */
export function questionOfDay(date = new Date()) {
  const days = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
  const list = questions()
  return list[((days % list.length) + list.length) % list.length]
}
