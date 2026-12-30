import { api, ApiError, BASE } from './api/client'
import { withoutLocation } from './takenOn'
import { formatNumber, t } from './i18n/index.js'

/** Máximo por archivo. El móvil sube directamente al almacén, sin pasar por el servidor. */
export const LIMITS_MB = { photo: 25, audio: 50, video: 300 }
const LABEL = { get photo() { return t('errores:las-fotos') }, get audio() { return t('errores:las-notas-de-voz') }, get video() { return t('errores:los-videos') } }
const VERB = { get photo() { return t('errores:subiendo-foto') }, get audio() { return t('errores:subiendo-nota-de-voz') }, get video() { return t('errores:subiendo-video') } }

/**
 * Formatos de audio por extensión. iPhone (app Archivos / iCloud Drive) a veces entrega el archivo
 * sin tipo o con uno raro: entonces lo deducimos de la extensión. Las notas de voz de WhatsApp son .opus.
 */
const EXT_TYPE = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  opus: 'audio/ogg', ogg: 'audio/ogg', oga: 'audio/ogg', weba: 'audio/webm',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif',
}
/** Nombres alternativos que usan algunos navegadores → el tipo que guarda el servidor. */
const TYPE_ALIAS = {
  'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/mp3': 'audio/mpeg', 'audio/x-mp3': 'audio/mpeg',
  'audio/mpeg3': 'audio/mpeg', 'audio/x-mpeg': 'audio/mpeg', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav', 'audio/x-aac': 'audio/aac', 'audio/aacp': 'audio/aac', 'audio/opus': 'audio/ogg',
}

/**
 * `accept` del selector de audios. Con extensiones explícitas el iPhone deja elegir en Archivos
 * (iCloud Drive y "En mi iPhone") los .m4a, .mp3, .wav y las notas de voz .opus de WhatsApp,
 * que con solo "audio/*" aparecen en gris.
 */
export const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.opus,.ogg,.oga,.weba'

/**
 * Devuelve el mismo archivo con un tipo MIME fiable (deducido de la extensión si hace falta).
 * No toca el contenido: se sube y se guarda el archivo original.
 */
export function withMime(file) {
  if (!file) return file
  const ext = (file.name || '').split('.').pop().toLowerCase()
  let type = (file.type || '').split(';')[0].trim().toLowerCase()
  type = TYPE_ALIAS[type] || type
  if (!type || type === 'application/octet-stream' || (ext === 'opus' && !type.startsWith('audio/'))) type = EXT_TYPE[ext] || type
  if (type === file.type) return file
  return new File([file], file.name, { type, lastModified: file.lastModified })
}

/** photo | video | audio según el tipo del archivo (o su extensión). */
export function kindOf(file) {
  const type = withMime(file)?.type || ''
  if (type.startsWith('video/')) return 'video'
  if (type.startsWith('audio/')) return 'audio'
  return 'photo'
}

const COMPRESSIBLE = ['image/jpeg', 'image/png', 'image/webp']

/**
 * Reduce las fotos en el navegador antes de subirlas (máx. 1920 px, JPEG 85 %).
 * Una foto de móvil de 6–10 MB queda en ~0,5–1 MB, sin pérdida visible.
 * Si el navegador no puede (p. ej. HEIC en Chrome), devuelve el archivo original.
 */
export async function compressImage(file, maxSide = 1920, quality = 0.85) {
  if (!file || !COMPRESSIBLE.includes(file.type)) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** Comprueba el tamaño; devuelve un mensaje de error o null. */
export function tooBig(file, kind = kindOf(file)) {
  const max = LIMITS_MB[kind]
  if (file.size <= max * 1024 * 1024) return null
  return t('errores:el-archivo-pesa-mb-el-maximo-para-es', { size: formatNumber(file.size / 1024 / 1024, 1), what: LABEL[kind], max })
}

/** "Subiendo video… 45 %" */
export function progressText(kind, pct) {
  return pct == null ? VERB[kind] : `${VERB[kind]} ${pct} %`
}

/**
 * Sube un archivo directamente al almacén y devuelve su clave (para enviarla como media_key).
 * 1) Pide permiso a /api/uploads  2) PUT del archivo a la URL firmada, con progreso.
 * Las fotos y los videos se suben sin la ubicación (GPS) que les pone el móvil.
 * `signal` (AbortController) corta la subida si se descarta lo que se estaba guardando.
 */
export async function uploadFile(original, kind = kindOf(original), onProgress, signal) {
  const done = uploaded.get(original)
  if (done?.kind === kind) return done.key
  const key = await send(await withoutLocation(withMime(original)), kind, onProgress, signal)
  uploaded.set(original, { kind, key })
  return key
}

/** Lo ya subido desde esta pantalla: al reintentar no se sube otra vez y la petición es exactamente la misma. */
const uploaded = new WeakMap()

async function send(file, kind, onProgress, signal) {
  const up = await api('/api/uploads', { method: 'POST', body: { kind, content_type: file.type, size: file.size } })
  const url = up.upload_url.startsWith('/') ? `${BASE}${up.upload_url}` : up.upload_url
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const cancelled = () => reject(new ApiError(t('errores:subida-cancelada'), 0))
    if (signal?.aborted) { cancelled(); return }
    signal?.addEventListener('abort', () => { xhr.abort(); cancelled() }, { once: true })
    xhr.open('PUT', url)
    Object.entries(up.headers || {}).forEach(([k, v]) => xhr.setRequestHeader(k, v))
    if (onProgress) {
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))) }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        let key = up.key
        try { key = JSON.parse(xhr.responseText).key || key } catch { /* R2 no devuelve JSON */ }
        onProgress?.(100)
        return key ? resolve(key) : reject(new ApiError(t('errores:no-se-pudo-guardar-el-archivo'), xhr.status))
      }
      let detail = ''
      try { detail = JSON.parse(xhr.responseText).detail } catch { /* sin detalle */ }
      reject(new ApiError(typeof detail === 'string' && detail ? detail : t('errores:no-se-pudo-subir-el-archivo-intentalo'), xhr.status))
    }
    xhr.onerror = () => reject(new ApiError(t('errores:se-corto-la-conexion-al-subir-el'), 0))
    xhr.send(file)
  })
}

/**
 * Miniatura de un video: el fotograma del segundo 0,5 como JPEG (lado mayor 720 px).
 * Devuelve null si el navegador no puede leer el video (p. ej. algunos .mov en Chrome).
 */
export function videoPoster(file, maxSide = 720, at = 0.5) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    let done = false
    const finish = (result) => {
      if (done) return
      done = true
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      video.load()
      resolve(result)
    }
    const timer = setTimeout(() => finish(null), 10000)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onerror = () => finish(null)
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(at, Math.max(0, (video.duration || 1) / 2))
    }
    video.onseeked = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight))
        if (!video.videoWidth) return finish(null)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        canvas.toBlob((blob) => finish(blob ? new File([blob], 'miniatura.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.82)
      } catch {
        finish(null)
      }
    }
    video.src = url
  })
}
