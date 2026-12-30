import { newKey } from '../../api/idempotency.js'
import { personBody } from './flow.js'
import { t } from '../../i18n/index.js'

/** El recuerdo tenía un archivo, pero ya no está en este dispositivo: hay que elegirlo otra vez. */
export class MissingFileError extends Error {}

const DELAYS = [1000, 3000]   // esperas entre los reintentos automáticos
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })
/** Sin conexión, demasiadas peticiones o un fallo del servidor: merece la pena repetir. Un 4xx, no. */
const temporary = (e) => e.status === 0 || e.status === 429 || e.status >= 500

async function retry(fn, delays, onRetry) {
  for (let i = 0; ; i += 1) {
    try { return await fn() } catch (e) {
      if (!temporary(e) || i >= delays.length) throw e
      onRetry()
      await sleep(delays[i])
    }
  }
}

/**
 * Sube el borrador con la cuenta recién creada: 1) crea la persona, 2) sube el archivo, 3) guarda el recuerdo.
 * Después de cada parte llama a `save(cambios)`: si algo falla o se cierra la app, al repetir sigue donde estaba,
 * sin duplicar la persona ni el recuerdo ni volver a subir el archivo.
 * `onProgress({ phase: 'person' | 'upload' | 'memory', pct, retrying })`.
 */
export async function syncDraft({ state, file, api, uploadFile, videoPoster, save, onProgress = () => {}, delays = DELAYS }) {
  let draft = state
  const put = (patch) => { draft = { ...draft, ...patch }; save(patch) }
  const putMemory = (patch) => put({ memory: { ...draft.memory, ...patch } })
  const step = (phase, fn) => {
    onProgress({ phase })
    return retry(fn, delays, () => onProgress({ phase, retrying: true }))
  }

  if (!draft.personId) {
    const body = personBody(draft)
    // La clave se guarda con el borrador: si se cierra la app a medias, al volver se repite la misma acción
    if (!draft.personKey) put({ personKey: newKey() })
    const person = await step('person', async () => {
      // ¿Se creó en un intento anterior y no llegó la respuesta?
      const mine = await api('/api/people')
      return mine.find((p) => p.name === body.name && p.relation === body.relation)
        || api('/api/people', { method: 'POST', body, key: draft.personKey, retry: false })
    })
    put({ personId: person.id })
  }

  const m = draft.memory
  if (!m?.confirmed || m.saved) return draft

  if (m.kind !== 'text' && !m.key) {
    if (!file) throw new MissingFileError(t('registro:el-archivo-de-tu-recuerdo-ya-no-esta'))
    const key = await step('upload', () => uploadFile(file, m.kind, (pct) => onProgress({ phase: 'upload', pct })))
    putMemory({ key })
    if (m.kind === 'video') {
      // Miniatura: si falla, el video se guarda igual
      try {
        const poster = await videoPoster(file)
        if (poster) putMemory({ posterKey: await uploadFile(poster, 'photo') })
      } catch { /* sin miniatura */ }
    }
  }

  const { kind, title, description, happened_on: day, key, posterKey } = draft.memory
  try {
    await step('memory', async () => {
      if (draft.memory.tried) {
        const list = await api(`/api/memories?person_id=${draft.personId}`)
        if (list.some((x) => x.kind === kind && x.title === title.trim())) return
      }
      putMemory({ tried: true, actionKey: draft.memory.actionKey || newKey() })
      const fd = new FormData()
      fd.append('kind', kind)
      fd.append('title', title.trim())
      if (description?.trim()) fd.append('description', description.trim())
      if (day) fd.append('happened_on', day)
      fd.append('person_ids', String(draft.personId))
      if (kind === 'audio') fd.append('media_key', key)
      else if (kind !== 'text') fd.append('media_keys', JSON.stringify([{ key, kind, ...(posterKey ? { poster_key: posterKey } : {}) }]))
      await api('/api/memories', { method: 'POST', form: fd, key: draft.memory.actionKey, retry: false })
    })
  } catch (e) {
    // El servidor no quiere ese archivo: al reintentar se sube de nuevo
    if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) putMemory({ key: null, posterKey: null, actionKey: null })
    throw e
  }
  putMemory({ saved: true })
  return draft
}
