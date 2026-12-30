/*
 * Saca los paquetes Opus de una grabación WebM (Chrome, Android, Firefox) u Ogg (notas de voz de WhatsApp) para
 * poder decodificarla donde el navegador no sabe abrir esos archivos (iPhone). Sin dependencias: se prueba con npm test.
 */

/** { channels, preSkip, frames: [Uint8Array] } o null si no es una grabación Opus que se entienda. */
export function opusFrames(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const start = String.fromCharCode(...b.subarray(0, 4))
  const found = start === '\x1aE\xdf\xa3' ? fromWebm(b) : start === 'OggS' ? fromOgg(b) : null
  return found?.frames.length ? found : null
}

/** "OpusHead": versión, canales y cuántas muestras del principio sobran. */
function readHead(h) {
  if (!h || h.length < 12 || String.fromCharCode(...h.subarray(0, 8)) !== 'OpusHead') return null
  return { channels: h[9] === 1 ? 1 : 2, preSkip: h[10] | (h[11] << 8) }
}

// Cajas de WebM en las que hay que entrar; las demás se saltan
const INSIDE = new Set([0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0])   // Segment, Tracks, TrackEntry, Cluster, BlockGroup
const CODEC_PRIVATE = 0x63a2
const BLOCKS = new Set([0xa3, 0xa1])   // SimpleBlock, Block

function fromWebm(b) {
  let head = null
  const frames = []
  let at = 0
  const number = (keepMarker) => {      // entero de longitud variable: los ceros del principio dicen cuántos bytes ocupa
    const first = b[at]
    const size = first ? Math.clz32(first) - 23 : 9
    if (size > 8 || at + size > b.length) return null
    let value = keepMarker ? first : first & (0xff >> size)
    for (let i = 1; i < size; i += 1) value = value * 256 + b[at + i]
    at += size
    return value
  }
  while (at < b.length) {
    const id = number(true)
    const size = id === null ? null : number(false)
    if (size === null) break            // grabación cortada: vale lo leído hasta aquí
    if (INSIDE.has(id)) continue        // su tamaño puede ser "desconocido": se sigue leyendo lo de dentro
    const data = b.subarray(at, at + size)
    if (id === CODEC_PRIVATE) head ||= readHead(data)
    else if (BLOCKS.has(id)) {
      const skip = (Math.clz32(data[0]) - 23) + 3        // pista, tiempo (2) y opciones (1)
      if (data.length > skip && !(data[skip - 1] & 0x06)) frames.push(data.subarray(skip))
    }
    at += size
  }
  return head && { ...head, frames }
}

function fromOgg(b) {
  const packets = []
  let rest = []
  for (let at = 0; at + 27 <= b.length && b[at] === 0x4f && b[at + 1] === 0x67;) {
    const count = b[at + 26]
    let data = at + 27 + count
    let from = data
    for (let i = 0; i < count; i += 1) {
      const lace = b[at + 27 + i]
      data += lace
      if (lace < 255) {                 // aquí termina un paquete (puede venir de la página anterior)
        packets.push(join([...rest, b.subarray(from, data)]))
        rest = []
        from = data
      }
    }
    if (from < data) rest.push(b.subarray(from, data))
    at = data
  }
  const head = readHead(packets[0])
  return head && { ...head, frames: packets.slice(2).filter((p) => p.length) }   // el segundo son las etiquetas
}

function join(parts) {
  if (parts.length === 1) return parts[0]
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return all
}

/** WAV mono de 16 bits: lo reproduce cualquier navegador, con su duración y pudiendo saltar. */
export function wavOf(chunks, sampleRate) {
  const samples = chunks.reduce((n, c) => n + c.length, 0)
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, samples * 2, true)
  let at = 44
  for (const c of chunks) for (let i = 0; i < c.length; i += 1, at += 2) view.setInt16(at, Math.max(-1, Math.min(1, c[i])) * 32767, true)
  return view.buffer
}
