import { mediaUrl } from '../api/client'
import Icon from '../components/Icon'
import { useAudio } from './useAudio'
import { t } from '../i18n/index.js'

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * Reproductor pequeño (chat, ideas, vistas previas): ▶, posición y tiempo. `from` es la ruta de la API de la que
 * salió el enlace, para pedir otro si caduca; `seconds`, lo que dura si ya se sabe.
 */
export default function AudioClip({ src, from, label = t('comun:nota-de-voz'), className = '', seconds = null, preload = 'metadata' }) {
  const { playing, loading, time, duration, known, error, toggle, seek, audioProps } = useAudio(src, { from, preload })
  const total = known ? duration : seconds
  const started = playing || time > 0
  return (
    <div className={`clip ${className}`} role="group" aria-label={label} onClick={(e) => e.stopPropagation()}>
      <audio {...audioProps} />
      <button type="button" className={`clip-play ${loading ? 'is-loading' : ''}`} onClick={toggle} aria-busy={loading || undefined}
        aria-label={playing || loading ? t('comun:pausar') : t('comun:escuchar')}>
        <Icon name={playing || loading ? 'pause' : 'play'} size={16} filled />
      </button>
      <input type="range" className="clip-range" min={0} max={known ? duration : 1} step={0.1} value={known ? time : 0} disabled={!known}
        onChange={(e) => seek(e.target.value)} aria-label={t('comun:posicion')} aria-valuetext={clock(time)} />
      <span className="clip-time">{started || !total ? clock(time) : clock(total)}</span>
      {error && (
        <small className="clip-error" role="alert">
          {error} {/Descárgalo/.test(error) && <a href={mediaUrl(src)} target="_blank" rel="noopener noreferrer">{t('comun:descargar')}</a>}
        </small>
      )}
    </div>
  )
}
