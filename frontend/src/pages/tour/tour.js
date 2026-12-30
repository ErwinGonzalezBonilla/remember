/*
 * Guía del cofre (Manual Maestro, pantallas 13 a 25): qué pasos hay, en qué pantalla REAL va cada uno y cuándo se ve.
 * El paso va en la dirección (?guia=fotos): así se puede recargar, volver atrás y no se pierde el sitio.
 * Sin React: se prueba con npm test (tour.test.js).
 */
import { t } from '../../i18n/index.js'

const chest = (sub) => (id) => `/personas/${id}${sub}`

/** `target`: el botón principal de esa pantalla, que la tarjeta nunca debe tapar. */
export const STEPS = [
  { key: 'fotos', path: chest('/fotos'), icon: 'image', target: '.empty .btn-primary',
    get title() { return t('guia:fotos') },
    text: () => t('guia:tus-fotos-se-ordenan-solas-en-una') },
  { key: 'videos', path: chest('/videos'), icon: 'video', target: '.empty .btn-primary',
    get title() { return t('guia:videos') },
    text: () => t('guia:aqui-estan-solo-los-videos-con-su') },
  { key: 'audios', path: chest('/audios'), icon: 'mic', target: '.empty .btn-primary',
    get title() { return t('guia:notas-de-voz') },
    text: (name) => t('guia:graba-tu-voz-para-con-el-boton', { name }) },
  { key: 'notas', path: chest('/notas'), icon: 'doc', target: '.empty .btn-primary',
    get title() { return t('guia:cartas-y-notas') },
    text: (name) => t('guia:escribe-en-el-diario-o-abre-una-carta', { name }) },
  { key: 'capsulas', path: chest('/capsulas'), icon: 'hourglass', target: '.capsule-hero .btn',
    get title() { return t('guia:capsulas-del-tiempo') },
    text: () => t('guia:aqui-ves-las-capsulas-enviadas-y-las') },
  { key: 'capsula-nueva', path: (id) => `/capsulas/nueva?persona=${id}`, icon: 'edit',
    get title() { return t('guia:crear-una-capsula') },
    text: () => t('guia:elige-para-quien-es-escribe-tu-mensaje') },
  { key: 'capsula-abierta', path: chest('/capsulas'), icon: 'gift', target: '.capsule-hero .btn', example: true,
    get title() { return t('guia:asi-se-ve-una-capsula-abierta') },
    text: () => t('guia:cuando-llega-el-dia-se-abre-con-todo') },
  { key: 'ideas', path: chest('/ideas'), icon: 'bulb', target: '.empty .btn-primary',
    get title() { return t('guia:ideas') },
    text: () => t('guia:guarda-con-un-pensamiento-para-usarlo') },
  { key: 'calendario', path: chest('/calendario'), icon: 'calendar',
    get title() { return t('guia:calendario') },
    text: (name) => t('guia:el-mes-con-los-recuerdos-las-capsulas', { name }) },
]
export const START = 'inicio'   // en el cofre, antes del primer paso
export const END = 'final'      // en el cofre, al terminar
const ORDER = [START, ...STEPS.map((s) => s.key), END]

/** En el cofre (inicio y final), el botón principal es el de guardar el primer recuerdo, si está vacío. */
export const targetOf = (key) => (key === START || key === END ? '.chest-first-btn' : stepOf(key)?.target)
export const stepOf = (key) => STEPS.find((s) => s.key === key)
/** "Paso X de N": solo cuentan las secciones (0 en el inicio y en el final). */
export const stepNumber = (key) => STEPS.findIndex((s) => s.key === key) + 1
export const nextKey = (key) => ORDER[ORDER.indexOf(key) + 1] ?? null
export const prevKey = (key) => ORDER[ORDER.indexOf(key) - 1] ?? null

/** La dirección de un paso en el cofre de esa persona. */
export function tourUrl(key, id) {
  const base = (stepOf(key)?.path || chest(''))(id)
  return `${base}${base.includes('?') ? '&' : '?'}guia=${key}`
}

/**
 * Qué paso toca en esta dirección, o null si no hay guía.
 * `pending`: user.onboarding_tour_pending · `replay`: se abrió desde Ayuda y soporte.
 * Sin ninguno de los dos nunca sale (cuentas antiguas), aunque la dirección lleve ?guia=.
 */
export function activeStep({ pathname, search = '', pending, replay }) {
  if (!pending && !replay) return null
  const params = new URLSearchParams(search)
  const key = params.get('guia')
  const id = pathname.match(/^\/personas\/(\d+)(?:\/|$)/)?.[1]
    || (pathname === '/capsulas/nueva' && /^\d+$/.test(params.get('persona') || '') ? params.get('persona') : null)
  if (!id) return null
  if (key && ORDER.includes(key)) return tourUrl(key, id).split('?')[0] === pathname ? { id, key } : null
  // Recién terminado el registro se entra al cofre sin ?guia: ahí empieza
  return pending && pathname === `/personas/${id}` ? { id, key: START } : null
}

/** El cierre: el aviso con candado solo en el cofre de un menor. */
export function endingFor(person, name) {
  if (person.is_minor) {
    return {
      minor: true,
      title: t('guia:el-cofre-de-2', { name }),
      text: t('guia:es-el-cofre-de-un-menor-de-edad-su', { name }),
    }
  }
  return { minor: false, title: t('guia:ya-conoces-el-cofre-de', { name }), text: t('guia:empieza-cuando-quieras-cada-recuerdo') }
}

// ---------- Volver a verla desde Ayuda y soporte (dura lo que la pestaña) ----------
const KEY = 'rehomi_guia'
let memory = false   // por si el navegador no deja usar sessionStorage
export const replay = {
  get() { try { return memory || sessionStorage.getItem(KEY) === '1' } catch { return memory } },
  start() { memory = true; try { sessionStorage.setItem(KEY, '1') } catch { /* modo privado */ } },
  stop() { memory = false; try { sessionStorage.removeItem(KEY) } catch { /* modo privado */ } },
}
