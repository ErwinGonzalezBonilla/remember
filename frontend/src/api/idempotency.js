/*
 * Una clave por acción (cabecera Idempotency-Key): si la respuesta se pierde y se repite la petición, el servidor
 * devuelve lo que ya creó. Las mismas rutas que backend/app/idempotency.py: solo ellas se pueden repetir sin riesgo.
 */
const CREATES = {
  POST: /^\/api\/(uploads|people(\/\d+\/(chat|collection|photo))?|memories(\/\d+\/(media|comments))?|ideas(\/\d+\/(share|unshare|converted))?|capsules(\/\d+\/(items|cover|seal|seen|comments))?|connect\/requests(\/\d+\/(accept|reject))?)$/,
  PUT: /^\/api\/(memories|capsules)\/\d+\/reaction$/,
}
export const isCreate = (method, path) => Boolean(CREATES[method]?.test(path.split('?')[0]))

export function newKey() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))       // sin HTTPS (pruebas en la red local) no hay randomUUID
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** No se sabe si llegó a guardarse (sin conexión, tiempo agotado, fallo del servidor): se repite con la misma clave. */
export const uncertain = (status) => status === 0 || status >= 500

const KEEP = 24 * 60 * 60 * 1000
const pending = new Map()     // lo que se pidió → { key, at }: peticiones que fallaron sin saber si se guardaron

/** Qué se está pidiendo: con esto, volver a tocar "Guardar" con lo mismo es repetir la misma acción. */
export const signature = (method, path, body, form) =>
  JSON.stringify([method, path, form ? [...form].map(([k, v]) => [k, typeof v === 'string' ? v : [v.name, v.size, v.lastModified]]) : body ?? null])

export function keyFor(sig) {
  const old = pending.get(sig)
  if (old && Date.now() - old.at < KEEP) return old.key
  return newKey()
}
export function settle(sig, key, status) {
  if (uncertain(status)) pending.set(sig, { key, at: pending.get(sig)?.at ?? Date.now() })
  else pending.delete(sig)
}
