import { useEffect, useRef } from 'react'
import { ApiError } from '../../api/client'
import Icon from '../../components/Icon'
import { compressImage, kindOf, tooBig, uploadFile, videoPoster, withMime } from '../../media'
import { takenOn } from '../../takenOn'
import { overall } from './memoryDraft'
import { t } from '../../i18n/index.js'

/** Fotos y videos por recuerdo (igual que el servidor). */
export const ALBUM_MAX = 20
export const ALBUM_ACCEPT = 'image/*,video/*'

let nextId = 0

/**
 * Prepara los archivos elegidos para el álbum: reduce las fotos y comprueba el tamaño.
 * `room` es cuántos caben todavía. Devuelve { items, error }.
 */
export async function prepareFiles(fileList, room) {
  const files = [...(fileList || [])].map(withMime).filter((f) => /^(image|video)\//.test(f.type))
  const errors = []
  if (files.length > room) {
    errors.push(room > 0
      ? t('recuerdos:un-recuerdo-puede-tener-como-mucho', { max: ALBUM_MAX, room })
      : t('recuerdos:un-recuerdo-puede-tener-como-mucho-2', { max: ALBUM_MAX }))
  }
  const items = []
  for (const raw of files.slice(0, Math.max(0, room))) {
    const kind = kindOf(raw)
    const day = await takenOn(raw)      // del original: al reducir la foto se pierde
    const file = kind === 'photo' ? await compressImage(raw) : raw
    const big = tooBig(file, kind)
    if (big) { errors.push(`${raw.name}: ${big}`); continue }
    items.push({ id: `n${++nextId}`, file, kind, day, preview: URL.createObjectURL(file), key: null, posterKey: undefined })
  }
  return { items, error: errors.join(' ') }
}

/** Libera las vistas previas al salir de la pantalla (al quitar uno, se libera en `onRemove`). */
export function useRevokeOnUnmount(items) {
  const ref = useRef(items)
  ref.current = items
  useEffect(() => () => ref.current.forEach((it) => it.preview && URL.revokeObjectURL(it.preview)), [])
}

/**
 * Sube uno detrás de otro los archivos que aún no tienen clave (así, al reintentar, no se repiten
 * los que ya terminaron). Guarda la clave en cada elemento y devuelve la lista para `media_keys`.
 * onProgress(texto, total): el texto del archivo que va y el progreso de todos juntos (0-100).
 */
export async function uploadAlbum(items, onProgress, onItemDone, signal) {
  const total = items.length
  for (let i = 0; i < total; i++) {
    const it = items[i]
    if (it.key) continue
    const label = (pct) => t('recuerdos:subiendo-de', { n: i + 1, total }) + (pct == null ? '' : ` ${pct} %`)
    onProgress(label(), overall(i, total))
    try {
      it.key = await uploadFile(it.file, it.kind, (pct) => onProgress(label(pct), overall(i, total, pct)), signal)
    } catch (e) {
      it.failed = true
      onItemDone?.()
      throw new ApiError(total > 1 ? t('recuerdos:no-se-pudo-subir-el-archivo', { n: i + 1, message: e.message }) : t('recuerdos:no-se-pudo-subir-el-archivo-2', { message: e.message }), e.status)
    }
    it.failed = false
    onItemDone?.()
  }
  for (const it of items) {
    if (it.kind !== 'video' || it.posterKey !== undefined) continue
    // Miniatura (fotograma del segundo 0,5): si falla, el video se guarda igual
    try {
      const poster = await videoPoster(it.file)
      it.posterKey = poster ? await uploadFile(poster, 'photo') : null
    } catch { it.posterKey = null }
  }
  return items.map((it) => ({ key: it.key, kind: it.kind, ...(it.posterKey ? { poster_key: it.posterKey } : {}) }))
}

/** Tira de miniaturas: ✕ para quitar y ◀ ▶ para cambiar el orden. La primera es la portada. */
export function AlbumStrip({ items, onRemove, onMove, disabled }) {
  if (!items.length) return null
  return (
    <div className="album-strip-wrap">
      <ol className="album-strip" aria-label={t('recuerdos:fotos-y-videos-del-recuerdo')}>
        {items.map((it, i) => (
          <li key={it.id} className={`album-thumb ${it.failed ? 'failed' : ''}`}>
            {it.kind === 'video'
              ? <video src={`${it.preview}#t=0.1`} muted playsInline preload="metadata" />
              : <img src={it.preview} alt="" />}
            {it.kind === 'video' && <span className="album-thumb-kind"><Icon name="play" size={14} filled /></span>}
            {i === 0 && <span className="album-cover-tag">{t('recuerdos:portada')}</span>}
            {it.key && <span className="album-thumb-done" aria-label={t('recuerdos:subido')}><Icon name="check" size={12} /></span>}
            <button type="button" className="album-thumb-x" onClick={() => onRemove(it.id)} disabled={disabled}
              aria-label={it.kind === 'video' ? t('recuerdos:quitar-el-video', { n: i + 1 }) : t('recuerdos:quitar-la-foto', { n: i + 1 })}>
              <Icon name="x" size={14} />
            </button>
            <span className="album-thumb-move">
              <button type="button" onClick={() => onMove(i, -1)} disabled={disabled || i === 0} aria-label={t('recuerdos:mover-a-la-izquierda', { n: i + 1 })}>◀</button>
              <button type="button" onClick={() => onMove(i, 1)} disabled={disabled || i === items.length - 1} aria-label={t('recuerdos:mover-a-la-derecha', { n: i + 1 })}>▶</button>
            </span>
          </li>
        ))}
      </ol>
      <small className="hint">{t('recuerdos:la-primera-es-la-portada-de', { total: items.length, max: ALBUM_MAX })}</small>
    </div>
  )
}

/** Mueve el elemento `i` una posición (-1 izquierda, 1 derecha). */
export function moveItem(list, i, dir) {
  const j = i + dir
  if (j < 0 || j >= list.length) return list
  const next = [...list]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}
