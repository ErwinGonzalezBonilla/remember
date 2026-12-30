import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { mediaUrl, thumb } from '../../api/client'
import Icon from '../../components/Icon'
import IOSMenu from '../../components/IOSMenu'
import { AppShell, EmptyState, ErrorBox, Spinner, formatDate, parseDay } from '../../components/ui'
import { useApi } from '../../hooks'
import { downloadItem } from '../memories/share'
import { useChestPerson } from './ChestPages'
import { ChestBar, Fold, PeriodSwitch, groupByPeriod, usePeriod } from './chestKit'
import { memoryDate } from './chestUtils'

const isHighlight = (it) => it.starred || !!it.milestone

/** Una foto o un video de la cuadrícula, con su título encima (y ▶ en los videos). */
function MediaTile({ it, photo }) {
  return (
    <Link to={`/recuerdo/${it.memory_id}`} className="media-tile" aria-label={`${it.title}, ${formatDate(it.happened_on)}`}>
      {photo || it.poster_url
        ? <img src={thumb(photo ? it.url : it.poster_url, 360)} alt="" loading="lazy" decoding="async" />
        : <video src={`${mediaUrl(it.url)}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" />}
      {!photo && <span className="chest-play small" aria-hidden="true"><Icon name="play" size={16} filled /></span>}
      <span className="media-tile-title" aria-hidden="true">{it.title}</span>
    </Link>
  )
}

/**
 * "Fotos con {nombre}" y "Videos con {nombre}": arriba los momentos destacados (plegable) y debajo la cuadrícula
 * agrupada por mes o por año, con cada grupo plegable.
 */
export function ChestGallery({ kind }) {
  const { id, name, gate } = useChestPerson()
  const [period, setPeriod] = usePeriod()
  const { data: items, error } = useApi(`/api/memories/media?person_id=${id}&kind=${kind}`)
  if (gate) return gate
  const photo = kind === 'photo'
  const createTo = `/recuerdos/nuevo?persona=${id}&tipo=${kind}`
  const highlights = items?.filter(isHighlight) || []
  const groups = items ? groupByPeriod(items, (it) => parseDay(it.happened_on), period) : []
  return (
    <AppShell>
      <ChestBar title={photo ? `Fotos con ${name}` : `Videos con ${name}`} addTo={createTo}
        addLabel={photo ? `Guardar una foto con ${name}` : `Guardar un video con ${name}`} />
      <PeriodSwitch value={period} onChange={setPeriod} />
      <ErrorBox error={error} />
      {!items && !error && <Spinner />}
      {items && !items.length && (
        <EmptyState icon={photo ? 'camera' : 'video'} title={photo ? 'Aún no hay fotos' : 'Aún no hay videos'}
          text={`${photo ? 'Las fotos' : 'Los videos'} de los recuerdos que compartís con ${name} aparecerán aquí.`}
          action={<Link to={createTo} className="btn btn-primary">{photo ? 'Guardar una foto' : 'Guardar un video'}</Link>} />
      )}
      {highlights.length > 0 && (
        <Fold tone="highlight" title="Momentos destacados" count={highlights.length}>
          <ul className="media-strip">
            {highlights.map((it, i) => <li key={`${it.memory_id}-${it.position}-${i}`}><MediaTile it={it} photo={photo} /></li>)}
          </ul>
        </Fold>
      )}
      {groups.map((g) => (
        <Fold key={g.key} title={g.label}>
          <ul className="media-grid">
            {g.items.map((it, i) => <li key={`${it.memory_id}-${it.position}-${i}`}><MediaTile it={it} photo={photo} /></li>)}
          </ul>
        </Fold>
      ))}
    </AppShell>
  )
}

/** "1:05" */
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Duración de un audio leyendo solo sus metadatos. null mientras no se sabe (o si el archivo no la da). */
function useDuration(url) {
  const [seconds, setSeconds] = useState(null)
  useEffect(() => {
    if (!url) return undefined
    const a = new Audio()
    a.preload = 'metadata'
    const done = () => { if (Number.isFinite(a.duration) && a.duration > 0) setSeconds(a.duration) }
    a.addEventListener('loadedmetadata', done)
    a.src = mediaUrl(url)
    return () => { a.removeEventListener('loadedmetadata', done); a.src = '' }
  }, [url])
  return seconds
}

/** Un único reproductor para toda la lista: al tocar otro audio se para el anterior. */
function usePlayer() {
  const audio = useRef(null)
  const [playing, setPlaying] = useState(null)
  useEffect(() => () => { audio.current?.pause() }, [])
  function toggle(m) {
    if (!audio.current) {
      audio.current = new Audio()
      audio.current.addEventListener('ended', () => setPlaying(null))
      audio.current.addEventListener('pause', () => setPlaying((p) => (audio.current.ended ? null : p)))
    }
    const a = audio.current
    if (playing === m.id) { a.pause(); setPlaying(null); return }
    a.src = mediaUrl(m.media_url)
    a.play().then(() => setPlaying(m.id)).catch(() => setPlaying(null))
  }
  return [playing, toggle]
}

const TONES = ['tone-teal', 'tone-coral', 'tone-lavender']

function AudioRow({ m, index, playing, onToggle }) {
  const navigate = useNavigate()
  const seconds = useDuration(m.media_url)
  const date = formatDate(m.happened_on || m.created_at)
  return (
    <li className="audio-row">
      <span className={`audio-wave ${TONES[index % TONES.length]}`} aria-hidden="true"><Icon name="wave" size={24} /></span>
      <Link to={`/recuerdo/${m.id}`} className="audio-text">
        <strong>{m.title}</strong>
        <small><Icon name="calendar" size={14} /> {date}{seconds != null && <> · {clock(seconds)}</>}</small>
      </Link>
      <button type="button" className={`audio-play ${playing ? 'on' : ''}`} onClick={() => onToggle(m)}
        aria-label={playing ? `Pausar «${m.title}»` : `Escuchar «${m.title}»`}>
        <Icon name={playing ? 'pause' : 'play'} size={18} filled />
      </button>
      <IOSMenu align="right" label={`Opciones de «${m.title}»`} items={[
        { label: 'Ver el recuerdo', icon: 'chevron', onSelect: () => navigate(`/recuerdo/${m.id}`) },
        { label: 'Descargar', icon: 'download', onSelect: () => downloadItem({ url: m.media_url, kind: 'audio' }, m, 0) },
      ]}>
        {(props) => <button type="button" className="icon-btn audio-more" aria-label={`Más opciones de «${m.title}»`} {...props}><Icon name="more" /></button>}
      </IOSMenu>
    </li>
  )
}

/** "Audios con {nombre}": destacados arriba y la lista por mes o por año. */
export function ChestAudios() {
  const { id, name, gate } = useChestPerson()
  const [period, setPeriod] = usePeriod()
  const [playing, toggle] = usePlayer()
  const { data: audios, error } = useApi(`/api/memories?person_id=${id}&kind=audio`)
  if (gate) return gate
  const createTo = `/recuerdos/nuevo?persona=${id}&tipo=audio`
  const highlights = audios?.filter(isHighlight) || []
  const groups = audios ? groupByPeriod(audios, memoryDate, period) : []
  const row = (m, i) => <AudioRow key={m.id} m={m} index={i} playing={playing === m.id} onToggle={toggle} />
  return (
    <AppShell>
      <ChestBar title={`Audios con ${name}`} addTo={createTo} addLabel={`Grabar un audio para ${name}`} />
      <PeriodSwitch value={period} onChange={setPeriod} />
      <ErrorBox error={error} />
      {!audios && !error && <Spinner />}
      {audios && !audios.length && (
        <EmptyState icon="mic" title="Aún no hay audios"
          text={`Tu voz contando una historia, una canción o unas palabras para ${name}.`}
          action={<Link to={createTo} className="btn btn-primary">Grabar un audio</Link>} />
      )}
      {highlights.length > 0 && (
        <Fold tone="highlight" icon="mic" title="Audios destacados" count={highlights.length}>
          <ul className="audio-list in-highlight">{highlights.map(row)}</ul>
        </Fold>
      )}
      {groups.map((g) => (
        <Fold key={g.key} title={g.label}>
          <ul className="audio-list">{g.items.map(row)}</ul>
        </Fold>
      ))}
    </AppShell>
  )
}
