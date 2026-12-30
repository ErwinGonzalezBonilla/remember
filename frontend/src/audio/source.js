/* De dónde sale el sonido: enlaces que caducan y formatos que este navegador no abre. */
import { ApiError, api, mediaUrl } from '../api/client'
import { opusFrames, wavOf } from './opusFile'
import { t } from '../i18n/index.js'

/** La dirección de un archivo sin la firma: el mismo archivo tiene un enlace distinto cada hora. */
export const pathOf = (url) => (url || '').split('?')[0]
export const isLocal = (url) => /^(blob|data):/.test(url || '')

/** Busca en una respuesta de la API el enlace (recién firmado) del mismo archivo. */
export function findUrl(data, path) {
  if (typeof data === 'string') return pathOf(data) === path ? data : null
  if (!data || typeof data !== 'object') return null
  for (const v of Object.values(data)) {
    const hit = findUrl(v, path)
    if (hit) return hit
  }
  return null
}

/** Un enlace nuevo para ese archivo: se vuelve a pedir lo que lo contenía (`from`, p. ej. "/api/memories/12"). */
export const freshUrl = async (from, url) => findUrl(await api(from), pathOf(url))

const TYPES = {
  weba: 'audio/webm;codecs=opus', webm: 'audio/webm;codecs=opus', ogg: 'audio/ogg;codecs=opus',
  m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav',
}
const typeOf = (url) => TYPES[pathOf(url).split('.').pop().toLowerCase()]
const refuses = (type) => document.createElement('audio').canPlayType(type) === ''

/** Safari, y cualquier navegador del iPhone (todos usan el motor de Safari). */
export const isApple = () => /^Apple/.test(navigator.vendor || '')

/**
 * Ese formato no se abre directamente: hay que convertirlo. En Safari, WebM y Ogg se convierten siempre: según la
 * versión contesta que sí sabe y luego la grabación no suena, sin dar ningún error.
 */
export function cannotPlay(url) {
  const type = typeOf(url)
  if (!type || isLocal(url)) return false
  return refuses(type) || (isApple() && /webm|ogg/.test(type))
}

/** Si no se pudo convertir (p. ej. demasiado largo), ¿merece la pena probar el archivo tal cual? */
export const mightPlay = (url) => cannotPlay(url) && !refuses(typeOf(url))

const RATE = 24000          // de sobra para la voz: 5 minutos ocupan 14 MB en memoria
const BATCH = 500           // paquetes por tanda (10 s de audio): la pantalla no se queda parada
const converted = new Map() // archivo → blob: ya convertido, para volver a escucharlo al momento
const KEEP = 8

/** El audio convertido a WAV en el propio móvil. Lanza un error si no se puede leer o no se entiende. */
export async function convert(url) {
  const path = pathOf(url)
  if (converted.has(path)) return converted.get(path)
  const bytes = await read(url)
  const wav = await decodeOpus(bytes) || await decodeNative(bytes)
  const blobUrl = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))
  converted.set(path, blobUrl)
  if (converted.size > KEEP) {
    const [oldest, old] = converted.entries().next().value
    converted.delete(oldest)
    setTimeout(() => URL.revokeObjectURL(old), 10 * 60 * 1000)   // por si aún está puesto en algún reproductor
  }
  return blobUrl
}

async function read(url) {
  const full = mediaUrl(url)
  try {
    const res = await fetch(full, { credentials: 'omit' })
    if (res.ok) return await res.arrayBuffer()
    if (!/X-Amz-Signature=/.test(full)) throw new ApiError(t('errores:el-audio-no-esta-disponible'), res.status)
  } catch (e) {
    if (e instanceof ApiError || isLocal(url) || !/X-Amz-Signature=/.test(full)) throw e
  }
  // R2 no deja leerlo desde esta web (CORS): lo trae el servidor
  return api('/api/uploads/audio', { method: 'POST', body: { url: full }, invalidate: false, raw: true })
}

async function decodeOpus(bytes) {
  const file = opusFrames(new Uint8Array(bytes))
  if (!file) return null
  const { OpusDecoder } = await import('opus-decoder')
  const decoder = new OpusDecoder({ channels: file.channels, preSkip: file.preSkip, sampleRate: RATE })
  await decoder.ready
  const mono = []
  try {
    for (let i = 0; i < file.frames.length; i += BATCH) {
      const { channelData: [left, right] } = decoder.decodeFrames(file.frames.slice(i, i + BATCH))
      mono.push(right ? left.map((v, n) => (v + right[n]) / 2) : left.slice())
      await new Promise((r) => { setTimeout(r) })
    }
  } finally { decoder.free() }
  return mono.some((c) => c.length) ? wavOf(mono, RATE) : null
}

async function decodeNative(bytes) {
  const Context = window.OfflineAudioContext || window.webkitOfflineAudioContext
  const audio = await new Promise((ok, fail) => { new Context(1, 1, 44100).decodeAudioData(bytes, ok, fail)?.catch?.(fail) })
  return wavOf([audio.getChannelData(0)], audio.sampleRate)
}
