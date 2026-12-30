/*
 * El recorrido del registro nuevo (Manual Maestro, pantallas 1 a 12), sin nada de React para poder probarlo.
 *
 *   Sin sesión (/registro):    welcome → choice → space → name → memory → about → premium → benefits → age → account
 *   Con sesión (/bienvenida):  sync (sube el borrador) → profile → el cofre de esa persona
 *
 * Si la cuenta ya existe pero en este móvil no hay borrador (p. ej. se terminó en otro), con sesión también se
 * puede elegir a la persona: choice → space → name → memory → sync → profile.
 * Quien llega con una invitación no crea ningún cofre: age → account → profile → aceptar la invitación.
 */
import { t } from '../../i18n/index.js'


/** Opciones de "¿Con quién quieres compartir tu historia?" → la relación que ya usan las personas (Person.relation). */
export const CHOICES = [
  { key: 'hijo', get label() { return t('comun:relacion-hijo') }, relation: 'hijo/a', icon: 'baby' },
  { key: 'pareja', get label() { return t('registro:pareja') }, relation: 'pareja', icon: 'heart' },
  { key: 'padres', get label() { return t('registro:madre-o-padre') }, relation: 'padre/madre', icon: 'users' },
  { key: 'hermanos', get label() { return t('comun:relacion-hermano') }, relation: 'hermano/a', icon: 'family' },
  { key: 'amistad', get label() { return t('registro:amistad') }, relation: 'amistad', icon: 'friends' },
  { key: 'otro', get label() { return t('registro:otro-vinculo') }, relation: 'otro', icon: 'more' },
]

/** Los cuatro pasos numerados de la maqueta ("Paso 1 de 4"). El resto no lleva contador. */
export const COUNTED = ['choice', 'space', 'name', 'memory']

export const isInvite = (next) => typeof next === 'string' && next.startsWith('/invitacion/')

/** ¿Ya se sabe con quién y cómo se llama? Es lo mínimo para crear el cofre. */
export const hasPerson = (d) => CHOICES.some((c) => c.key === d.choice) && Boolean(d.person?.name?.trim())

export function orderFor(draft, session) {
  const invited = isInvite(draft.next)
  if (!session) {
    return invited ? ['age', 'account']
      : ['welcome', 'choice', 'space', 'name', 'memory', 'about', 'premium', 'benefits', 'age', 'account']
  }
  // Con invitación solo se crea un cofre si ya lo había empezado antes de abrirla
  if (invited) return hasPerson(draft) ? ['sync', 'profile'] : ['profile']
  return ['choice', 'space', 'name', 'memory', 'sync', 'profile']
}

export function nextStep(step, draft, session) {
  const order = orderFor(draft, session)
  return order[Math.min(order.length - 1, order.indexOf(step) + 1)]
}

/** El paso anterior, o null si desde aquí no se puede volver (la cuenta ya está creada). */
export function prevStep(step, draft, session) {
  if (step === 'sync' || step === 'profile') return null
  const order = orderFor(draft, session)
  return order[order.indexOf(step) - 1] || null
}

/** "Omitir": solo las informativas y el primer recuerdo. En los demás pasos no hace nada (devuelve el mismo). */
export function skipStep(step, draft, session) {
  if (step === 'premium') return 'age'          // "Ahora no": tampoco se enseña el detalle de Premium
  if (['space', 'memory', 'about', 'benefits'].includes(step)) return nextStep(step, draft, session)
  return step
}

/** ¿Este borrador es de la cuenta que ha entrado? (o se hizo sin sesión con su mismo correo) */
export function ownedBy(draft, user) {
  if (draft.userId) return draft.userId === user.id
  return Boolean(draft.email) && draft.email.trim().toLowerCase() === user.email.toLowerCase()
}

/** Por dónde se sigue al abrir la app con este borrador. */
export function startStep(draft, session) {
  const order = orderFor(draft, session)
  if (!session) {
    if (draft.userId) return 'resume'           // la cuenta ya se creó: hay que entrar para terminar
    if (!order.includes(draft.step)) return order[0]
    // Nunca se llega a un paso saltándose lo obligatorio
    if (draft.step === 'account' && !draft.birth) return 'age'
    if (!isInvite(draft.next) && order.indexOf(draft.step) > order.indexOf('name') && !hasPerson(draft)) return draft.choice ? 'name' : 'choice'
    return draft.step
  }
  if (order.includes(draft.step) && draft.userId) {
    if (draft.step === 'sync' && !hasPerson(draft)) return order[0]
    if (draft.step === 'profile' && !draft.personId && !isInvite(draft.next)) return hasPerson(draft) ? 'sync' : 'choice'
    return draft.step
  }
  // Recién creada la cuenta: se sube lo que se eligió antes
  if (hasPerson(draft) && !draft.personId) return 'sync'
  return draft.personId ? 'profile' : order[0]
}

/** Lo que se envía a POST /api/people. */
export function personBody(draft) {
  const p = draft.person || {}
  return {
    name: p.name.trim(), relation: CHOICES.find((c) => c.key === draft.choice).relation,
    nickname: (p.nickname || '').trim() || null, birth_date: p.birth || null,
  }
}

/** Años cumplidos el día de hoy con una fecha "AAAA-MM-DD". */
export function ageOn(iso, today = new Date()) {
  const [y, m, d] = iso.split('-').map(Number)
  return today.getFullYear() - y - ((today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) ? 1 : 0)
}

export function todayIso(t = new Date()) {
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
