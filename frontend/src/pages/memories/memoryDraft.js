/*
 * Nuevo recuerdo: qué cuenta como "algo escrito o elegido" (para confirmar antes de descartarlo), el progreso de la
 * subida y qué errores se arreglan reintentando. Sin React: se prueba con npm test (memoryDraft.test.js).
 */

/**
 * ¿Hay algo que se perdería al salir? `start` es como se abrió el formulario (la persona, la fecha o la idea que ya
 * venían puestas no cuentan: no las ha escrito nadie aquí).
 */
export function hasChanges({ form, tagged, album, file, recording }, start) {
  if (album.length || file || recording) return true
  if (Object.keys(form).some((k) => (form[k] || '').trim() !== (start.form[k] || '').trim())) return true
  return tagged.length !== start.tagged.length || tagged.some((id) => !start.tagged.includes(id))
}

/**
 * Qué hacer al tocar Volver (el botón de la pantalla o el del móvil):
 * 'leave' salir · 'ask' preguntar "¿Descartar este recuerdo?" · 'stay' ya se está guardando en el servidor.
 */
export function onBack({ dirty, saving }) {
  if (saving) return 'stay'
  return dirty ? 'ask' : 'leave'
}

/** Progreso total (0-100) al subir el archivo `i` de `total` (desde 0), que va por `pct`. */
export const overall = (i, total, pct = 0) => Math.round(((i + (pct || 0) / 100) / total) * 100)

/** Con estos errores hay que cambiar algo (archivo, título…): reintentar tal cual volvería a fallar. */
const NO_RETRY = [400, 404, 413, 415, 422]
export const canRetry = (err) => !NO_RETRY.includes(err?.status)
