/*
 * La fecha en que se hizo una foto o un video, leída en el móvil antes de subirlo, y quitar de lo que se sube el
 * lugar donde se hizo. Fotos: EXIF (exifr, que se carga solo cuando hace falta). Videos: la cabecera MP4/MOV.
 */
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** "AAAA-MM-DD" si es un día que existe y no es futuro; si no, null (cámaras sin hora puesta: 0000:00:00…). */
export function validDay(y, m, d, now = new Date()) {
  const t = new Date(y, m - 1, d)
  if (y < 1900 || t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return null
  const day = iso(y, m, d)
  return day <= iso(now.getFullYear(), now.getMonth() + 1, now.getDate()) ? day : null
}

/** El día en que se hizo, o null si el archivo no lo dice (lo que llega por WhatsApp). Nunca falla. */
export async function takenOn(file) {
  try {
    if (/^video\//.test(file.type)) return await videoDay(file)
    if (!/^image\/(jpeg|hei[cf])/.test(file.type)) return null
    const { default: exifr } = await import('exifr/dist/lite.esm.mjs')
    // Solo esa etiqueta (con `pick`, la versión ligera de exifr falla)
    const tags = await exifr.parse(file, { exif: ['DateTimeOriginal'], ifd0: false, gps: false, reviveValues: false }).catch(() => null)
    // exifr no entiende todas las HEIC: entonces se busca el EXIF directamente
    const text = tags?.DateTimeOriginal || (/hei[cf]$/.test(file.type) ? exifDate(new Uint8Array(await file.arrayBuffer())) : '')
    const m = /^(\d{4})\D(\d\d)\D(\d\d)/.exec(text || '')
    return m && validDay(+m[1], +m[2], +m[3])
  } catch { return null }
}

/** La más antigua de varias (las que no tienen fecha no cuentan), o null. */
export const oldest = (days) => days.filter(Boolean).sort()[0] || null

const MOOV_MAX = 32 * 1024 * 1024
const latin = new TextDecoder('latin1')

/** La cabecera "moov" de un MP4/MOV, saltando de caja en caja sin leer el video. { at, bytes } o null. */
async function moovOf(file) {
  for (let at = 0, i = 0; at + 8 <= file.size && i < 100; i += 1) {
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer())
    let size = v.getUint32(0)
    const name = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7))
    if (size === 1 && v.byteLength === 16) size = Number(v.getBigUint64(8))
    else if (size === 0) size = file.size - at
    if (size < 8) return null
    if (name === 'moov') return size > MOOV_MAX ? null : { at, bytes: new Uint8Array(await file.slice(at, at + size).arrayBuffer()) }
    at += size
  }
  return null
}

const EPOCH_1904 = 2082844800     // segundos entre 1904 (MP4) y 1970

async function videoDay(file) {
  const moov = await moovOf(file)
  if (!moov) return null
  const text = latin.decode(moov.bytes)
  // iPhone: la fecha original, con su hora local (sobrevive cuando el iPhone convierte el video al elegirlo)
  if (text.includes('com.apple.quicktime.creationdate')) {
    const m = /(\d{4})-(\d\d)-(\d\d)T\d\d:\d\d:\d\d/.exec(text)
    if (m) return validDay(+m[1], +m[2], +m[3])
  }
  const i = text.indexOf('mvhd')
  if (i < 0) return null
  const v = new DataView(moov.bytes.buffer, i + 4)
  const seconds = v.getUint8(0) === 1 ? Number(v.getBigUint64(4)) : v.getUint32(4)
  if (seconds <= EPOCH_1904) return null          // sin fecha
  const d = new Date((seconds - EPOCH_1904) * 1000)
  return validDay(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

/** El mismo archivo sin la ubicación (GPS). No cambia nada más: ni la imagen, ni la orientación, ni la fecha. */
export async function withoutLocation(file) {
  try {
    if (/^video\/(mp4|quicktime)/.test(file.type)) {
      const moov = await moovOf(file)
      if (!moov || !clearVideoPlace(moov.bytes)) return file
      return copy(file, [file.slice(0, moov.at), moov.bytes, file.slice(moov.at + moov.bytes.length)])
    }
    if (!/^image\/(jpeg|hei[cf]|webp)/.test(file.type)) return file
    const bytes = new Uint8Array(await file.arrayBuffer())
    return clearGps(bytes) ? copy(file, [bytes]) : file
  } catch { return file }
}
const copy = (file, parts) => new File(parts, file.name, { type: file.type, lastModified: file.lastModified })

/** "+40.4168-003.7038+650.000/" (formato de los móviles) → espacios, sin mover ni un byte. */
export function clearVideoPlace(bytes) {
  let found = false
  for (const m of latin.decode(bytes).matchAll(/[+-]\d{2}\.\d+[+-]\d{3}\.\d+(?:[+-]\d+(?:\.\d+)?)?/g)) {
    bytes.fill(0x20, m.index, m.index + m[0].length)
    found = true
  }
  return found
}

const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]    // bytes de cada tipo de dato EXIF

/** Pone a cero el bloque GPS del EXIF (JPEG, HEIC, WebP). Los demás datos se quedan donde estaban. */
export function clearGps(bytes) {
  let found = false
  for (const [t, little] of tiffs(bytes)) found = clearTiff(t, little) || found
  return found
}

/** "2021:06:05 10:00:00" (DateTimeOriginal) del primer EXIF que lo tenga, o null. */
export function exifDate(bytes) {
  for (const [t, little] of tiffs(bytes)) {
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength)
    const find = (ifd, tag) => {
      if (ifd < 8 || ifd + 2 > t.length) return null
      const count = v.getUint16(ifd, little)
      if (count > 200 || ifd + 2 + count * 12 > t.length) return null
      for (let e = ifd + 2; e < ifd + 2 + count * 12; e += 12) if (v.getUint16(e, little) === tag) return v.getUint32(e + 8, little)
      return null
    }
    const exif = find(v.getUint32(4, little), 0x8769)
    const at = exif && find(exif, 0x9003)
    if (at && at + 19 <= t.length) return latin.decode(t.subarray(at, at + 19))
  }
  return null
}

/** Cada bloque que empieza como un EXIF: [bytes, little endian]. "II*\0" es Intel; "MM\0*", Motorola. */
function* tiffs(bytes) {
  for (let i = bytes.indexOf(0x49); i >= 0 && i + 8 < bytes.length; i = bytes.indexOf(0x49, i + 1)) {   // "II*\0": Intel
    if (bytes[i + 1] === 0x49 && bytes[i + 2] === 0x2a && bytes[i + 3] === 0) yield [bytes.subarray(i), true]
  }
  for (let i = bytes.indexOf(0x4d); i >= 0 && i + 8 < bytes.length; i = bytes.indexOf(0x4d, i + 1)) {   // "MM\0*": Motorola
    if (bytes[i + 1] === 0x4d && bytes[i + 2] === 0 && bytes[i + 3] === 0x2a) yield [bytes.subarray(i), false]
  }
}

function clearTiff(t, little) {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength)
  const inside = (at, n) => at >= 8 && n >= 0 && at + n <= t.length
  const ifd = v.getUint32(4, little)
  if (!inside(ifd, 2)) return false
  const count = v.getUint16(ifd, little)
  if (count > 200 || !inside(ifd + 2, count * 12)) return false
  for (let k = 0; k < count; k += 1) {
    const entry = ifd + 2 + k * 12
    if (v.getUint16(entry, little) !== 0x8825) continue                     // GPSInfo
    const gps = v.getUint32(entry + 8, little)
    if (!inside(gps, 2)) return false
    const n = v.getUint16(gps, little)
    if (!n || n > 64 || !inside(gps + 2, n * 12)) return false
    for (let j = 0; j < n; j += 1) {
      const e = gps + 2 + j * 12
      const size = (SIZES[v.getUint16(e + 2, little)] || 0) * v.getUint32(e + 4, little)
      const at = v.getUint32(e + 8, little)
      if (size > 4 && inside(at, size)) t.fill(0, at, at + size)             // coordenadas, hora…
    }
    t.fill(0, gps, gps + 2 + n * 12)                                         // queda un bloque GPS vacío
    return true
  }
  return false
}
