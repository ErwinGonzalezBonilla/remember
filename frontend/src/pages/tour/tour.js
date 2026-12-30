/*
 * Guía del cofre (Manual Maestro, pantallas 13 a 25): qué pasos hay, en qué pantalla REAL va cada uno y cuándo se ve.
 * El paso va en la dirección (?guia=fotos): así se puede recargar, volver atrás y no se pierde el sitio.
 * Sin React: se prueba con npm test (tour.test.js).
 */
const chest = (sub) => (id) => `/personas/${id}${sub}`

/** `target`: el botón principal de esa pantalla, que la tarjeta nunca debe tapar. */
export const STEPS = [
  { key: 'fotos', path: chest('/fotos'), icon: 'image', target: '.empty .btn-primary',
    title: 'Fotos',
    text: () => 'Tus fotos se ordenan solas en una cuadrícula por mes o por año, con los momentos destacados arriba. Toca una para verla en grande y leer su historia.' },
  { key: 'videos', path: chest('/videos'), icon: 'video', target: '.empty .btn-primary',
    title: 'Videos',
    text: () => 'Aquí están solo los videos, con su miniatura, su título y su mes. Toca uno para abrirlo y pulsa ▶ para reproducirlo.' },
  { key: 'audios', path: chest('/audios'), icon: 'mic', target: '.empty .btn-primary',
    title: 'Notas de voz',
    text: (name) => `Graba tu voz para ${name} con el botón +, guárdala con un título y escúchala con ▶. Solo te pediremos el micrófono cuando empieces a grabar.` },
  { key: 'notas', path: chest('/notas'), icon: 'doc', target: '.empty .btn-primary',
    title: 'Cartas y notas',
    text: (name) => `Escribe en el Diario o abre una carta para leerla. Un borrador de carta solo lo ves tú; lo que guardas en el cofre también lo verá ${name} cuando su cuenta esté conectada con la tuya.` },
  { key: 'capsulas', path: chest('/capsulas'), icon: 'hourglass', target: '.capsule-hero .btn',
    title: 'Cápsulas del tiempo',
    text: () => 'Aquí ves las cápsulas enviadas y las recibidas, si están selladas o abiertas y cuándo se abren. Cada cápsula va a una sola persona.' },
  { key: 'capsula-nueva', path: (id) => `/capsulas/nueva?persona=${id}`, icon: 'edit',
    title: 'Crear una cápsula',
    text: () => 'Elige para quién es, escribe tu mensaje, añade fotos, videos o audios y fija el día y la hora en que se abrirá, en tu zona horaria. Una vez sellada no se puede cambiar.' },
  { key: 'capsula-abierta', path: chest('/capsulas'), icon: 'gift', target: '.capsule-hero .btn', example: true,
    title: 'Así se ve una cápsula abierta',
    text: () => 'Cuando llega el día, se abre con todo lo que lleva dentro y podéis reaccionar y comentar. Solo la ven quien la envía y quien la recibe.' },
  { key: 'ideas', path: chest('/ideas'), icon: 'bulb', target: '.empty .btn-primary',
    title: 'Ideas',
    text: () => 'Guarda con + un pensamiento para usarlo más adelante. Una idea no se comparte sola: es privada hasta que tú decidas compartirla.' },
  { key: 'calendario', path: chest('/calendario'), icon: 'calendar',
    title: 'Calendario',
    text: (name) => `El mes con los recuerdos, las cápsulas y las fechas especiales de ${name}, y de nadie más. Toca un día para ver lo que hay o anotar una fecha.` },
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
      title: `El cofre de ${name}`,
      text: `Es el cofre de un menor de edad. Su acceso solo podrá habilitarse cuando ${name} cumpla los requisitos de edad de su país y se complete el proceso correspondiente. Hasta entonces, lo cuidas tú.`,
    }
  }
  return { minor: false, title: `Ya conoces el cofre de ${name}`, text: 'Empieza cuando quieras: cada recuerdo que guardes tendrá aquí su sitio.' }
}

// ---------- Volver a verla desde Ayuda y soporte (dura lo que la pestaña) ----------
const KEY = 'rehomi_guia'
let memory = false   // por si el navegador no deja usar sessionStorage
export const replay = {
  get() { try { return memory || sessionStorage.getItem(KEY) === '1' } catch { return memory } },
  start() { memory = true; try { sessionStorage.setItem(KEY, '1') } catch { /* modo privado */ } },
  stop() { memory = false; try { sessionStorage.removeItem(KEY) } catch { /* modo privado */ } },
}
