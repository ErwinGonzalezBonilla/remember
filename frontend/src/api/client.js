import { isCreate, keyFor, settle, signature } from './idempotency'
import { language, t } from '../i18n/index.js'

export const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const TOKEN_KEY = 'rehomi_token'
// Nombre anterior de la app: se migra la sesión guardada para que nadie tenga que volver a entrar.
const OLD_TOKEN_KEY = 'remember_token'

export const tokenStore = {
  get: () => {
    try {
      const old = localStorage.getItem(OLD_TOKEN_KEY)
      if (old) { localStorage.setItem(TOKEN_KEY, old); localStorage.removeItem(OLD_TOKEN_KEY) }
      return localStorage.getItem(TOKEN_KEY)
    } catch { return null }
  },
  // Otra sesión (u otra cuenta): lo guardado en caché ya no vale
  set: (t) => { cache.clear(); try { localStorage.setItem(TOKEN_KEY, t) } catch { /* modo privado */ } },
  clear: () => { cache.clear(); try { localStorage.removeItem(TOKEN_KEY) } catch { /* modo privado */ } },
}

export class ApiError extends Error {
  constructor(message, status, field) {
    super(message)
    this.status = status
    this.field = field
  }
}

let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

/**
 * Caché de lecturas (stale-while-revalidate): cada pantalla muestra al momento lo último que recibió y se refresca
 * por detrás (ver useApi en hooks.js). En memoria y en sessionStorage, que se borra al cerrar la pestaña o la sesión.
 * Después de cada POST/PUT/PATCH/DELETE se invalida lo afectado: se borra y las pantallas abiertas que lo usan se
 * refrescan solas.
 */
const SS_PREFIX = 'rehomi_c:'
const SS_MAX_AGE = 60 * 60 * 1000      // más antiguo no se muestra (además, las URLs firmadas de los archivos caducan)
const SS_MAX_CHARS = 300_000           // listas muy grandes: solo en memoria
const memory = new Map()               // path → { data, at }
const listeners = new Map()            // path → Set(fn): pantallas abiertas con ese path

export const cache = {
  get(path) {
    const hit = memory.get(path)
    if (hit && Date.now() - hit.at <= SS_MAX_AGE) return hit.data
    memory.delete(path)
    try {
      const raw = sessionStorage.getItem(SS_PREFIX + path)
      if (!raw) return undefined
      const entry = JSON.parse(raw)
      if (Date.now() - entry.at > SS_MAX_AGE) { sessionStorage.removeItem(SS_PREFIX + path); return undefined }
      memory.set(path, entry)
      return entry.data
    } catch { return undefined }
  },
  set(path, data) {
    const entry = { data, at: Date.now() }
    memory.set(path, entry)
    try {
      const raw = JSON.stringify(entry)
      if (raw.length <= SS_MAX_CHARS) sessionStorage.setItem(SS_PREFIX + path, raw)
      else sessionStorage.removeItem(SS_PREFIX + path)
    } catch { /* lleno o en modo privado: basta con la memoria */ }
  },
  /** Cambia lo guardado sin pedirlo al servidor (UI optimista, p. ej. avisos leídos). */
  update(path, fn) {
    const current = cache.get(path)
    if (current !== undefined) cache.set(path, fn(current))
  },
  /** Borra lo que cumpla `match(path)` y avisa a las pantallas abiertas para que se refresquen. */
  invalidate(match) {
    const keys = new Set(memory.keys())
    try {
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i)
        if (k?.startsWith(SS_PREFIX)) keys.add(k.slice(SS_PREFIX.length))
      }
    } catch { /* sin sessionStorage */ }
    for (const k of keys) {
      if (!match(k)) continue
      memory.delete(k)
      try { sessionStorage.removeItem(SS_PREFIX + k) } catch { /* nada */ }
    }
    for (const [k, fns] of listeners) if (match(k)) fns.forEach((fn) => fn())
  },
  subscribe(path, fn) {
    if (!listeners.has(path)) listeners.set(path, new Set())
    listeners.get(path).add(fn)
    return () => { listeners.get(path)?.delete(fn) }
  },
  clear() {
    memory.clear()
    try {
      const keys = []
      for (let i = 0; i < sessionStorage.length; i += 1) keys.push(sessionStorage.key(i))
      keys.filter((k) => k?.startsWith(SS_PREFIX)).forEach((k) => sessionStorage.removeItem(k))
    } catch { /* nada */ }
  },
}

/** Qué lecturas cambian con una escritura en `path`. */
export function affectedBy(path) {
  const p = path.split('?')[0]
  const starts = (...prefixes) => (k) => prefixes.some((x) => k.startsWith(x))
  if (/^\/api\/(uploads|push)/.test(p)) return () => false
  const m = p.match(/^\/api\/people\/(\d+)\/(chat|collection)$/)
  if (m) return starts(`/api/people/${m[1]}/${m[2]}`, '/api/chat')
  if (p.startsWith('/api/collection')) return (k) => /^\/api\/people\/\d+\/collection$/.test(k)   // editar o borrar un enlace
  if (p.startsWith('/api/chat')) return starts('/api/people/', '/api/chat')   // borrar un mensaje
  // El cofre (contadores, recuerdos de la persona, recomendaciones), pero no su chat, colección ni ideas
  const notChat = (k) => !/^\/api\/people\/\d+\/(chat|collection|ideas)/.test(k)
  if (/^\/api\/(memories|comments)/.test(p)) return (k) => starts('/api/memories', '/api/notifications')(k) || (k.startsWith('/api/people') && notChat(k))
  if (p.startsWith('/api/capsules')) return (k) => k.startsWith('/api/capsules') || (k.startsWith('/api/people') && notChat(k))
  if (p.startsWith('/api/ideas')) return (k) => k.startsWith('/api/ideas') || /^\/api\/people\/\d+\/ideas/.test(k)
  if (p.startsWith('/api/notifications')) return starts('/api/notifications')
  if (p.startsWith('/api/connect')) return starts('/api/connect', '/api/people', '/api/memories', '/api/capsules', '/api/ideas')
  if (p.startsWith('/api/people')) return starts('/api/people', '/api/memories', '/api/capsules', '/api/ideas', '/api/chat')
  if (p.startsWith('/api/me')) return starts('/api/me', '/api/people')
  return starts('/api/')
}

const RETRY_MS = [1000, 3000]   // esperas entre los reintentos automáticos
const RETRY_STATUS = [0, 502, 503, 504]
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })

/**
 * Pide algo a la API. Lo que crea algo lleva una clave de idempotencia, la misma en todos los reintentos: los
 * automáticos (cortes de red) y los que haga la persona volviendo a tocar el botón con lo mismo.
 * `key`: la clave de la acción, si quien llama ya tiene una (chat, registro). `retry: false`: sin reintentos automáticos.
 */
export async function api(path, options = {}) {
  const { method = 'GET', body, form, key, retry = true } = options
  if (!isCreate(method, path)) return request(path, options)
  const sig = key ? null : signature(method, path, body, form)
  const idempotencyKey = key || keyFor(sig)
  for (let i = 0; ; i += 1) {
    try {
      const data = await request(path, options, idempotencyKey)
      if (sig) settle(sig, idempotencyKey, 200)
      return data
    } catch (e) {
      if (retry && i < RETRY_MS.length && RETRY_STATUS.includes(e.status) && navigator.onLine !== false) {
        await sleep(RETRY_MS[i])
        continue
      }
      if (sig) settle(sig, idempotencyKey, e.status)
      throw e
    }
  }
}

async function request(path, { method = 'GET', body, form, invalidate = true, raw = false } = {}, idempotencyKey) {
  const headers = { 'Accept-Language': language() }
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  let payload
  if (form) payload = form // FormData: el navegador pone el Content-Type con boundary
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: payload })
  } catch {
    throw new ApiError(t('errores:no-hay-conexion-con-el-servidor'), 0)
  }

  if (res.status === 204) return null
  if (raw && res.ok) return res.arrayBuffer()
  const data = await res.json().catch(() => ({}))
  if (res.status === 413 && typeof data.detail !== 'string') {
    throw new ApiError(t('errores:el-archivo-es-demasiado-grande-para'), 413)
  }
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized()
    const detail = typeof data.detail === 'string' ? data.detail : t('errores:algo-salio-mal-intentalo-de-nuevo')
    throw new ApiError(detail, res.status, data.field)
  }
  if (method !== 'GET' && invalidate) cache.invalidate(affectedBy(path))
  return data
}

export const mediaUrl = (url) => (!url ? null : /^(https?|blob|data):/.test(url) ? url : `${BASE}${url}`)

/**
 * Versión pequeña de una imagen para listas y miniaturas. Solo Cloudinary transforma en la URL
 * (ancho máximo, calidad y formato automáticos); R2 y Vercel Blob no tienen transformaciones: se usa la original.
 */
export function thumb(url, width = 400) {
  const full = mediaUrl(url)
  if (!full || !full.includes('res.cloudinary.com/') || !full.includes('/image/upload/')) return full
  return full.replace('/image/upload/', `/image/upload/c_limit,w_${Math.round(width)},q_auto,f_auto/`)
}
