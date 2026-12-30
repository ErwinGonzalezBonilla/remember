import { Link, useNavigate } from 'react-router-dom'
import { mediaUrl, thumb } from '../../api/client'
import { useAudio } from '../../audio/useAudio'
import Icon from '../../components/Icon'
import IOSMenu from '../../components/IOSMenu'
import { AppShell, EmptyState, ErrorBox, Spinner, formatDate, parseDay } from '../../components/ui'
import { useApi } from '../../hooks'
import { downloadItem } from '../memories/share'
import { useChestPerson } from './ChestPages'
import { ChestBar, Fold, PeriodSwitch, groupByPeriod, usePeriod } from './chestKit'
import { memoryDate } from './chestUtils'
import { t } from '../../i18n/index.js'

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
      <ChestBar title={photo ? t('cofre:fotos-con', { name }) : t('cofre:videos-con', { name })} addTo={createTo}
        addLabel={photo ? t('cofre:guardar-una-foto-con', { name }) : t('cofre:guardar-un-video-con', { name })} />
      <PeriodSwitch value={period} onChange={setPeriod} />
      <ErrorBox error={error} />
      {!items && !error && <Spinner />}
      {items && !items.length && (
        <EmptyState icon={photo ? 'camera' : 'video'} title={photo ? t('cofre:aun-no-hay-fotos') : t('cofre:aun-no-hay-videos')}
          text={photo ? t('cofre:las-fotos-de-los-recuerdos-que', { name }) : t('cofre:los-videos-de-los-recuerdos-que', { name })}
          action={<Link to={createTo} className="btn btn-primary">{photo ? t('cofre:guardar-una-foto') : t('cofre:guardar-un-video')}</Link>} />
      )}
      {highlights.length > 0 && (
        <Fold tone="highlight" title={t('cofre:momentos-destacados')} count={highlights.length}>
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

const TONES = ['tone-teal', 'tone-coral', 'tone-lavender']

/** Un audio de la lista. Al tocar otro, este se pausa y luego sigue por donde iba (ver audio/useAudio.js). */
function AudioRow({ m, index }) {
  const navigate = useNavigate()
  const { playing, loading, known, duration, error, toggle, audioProps } = useAudio(m.media_url, { from: `/api/memories/${m.id}` })
  const on = playing || loading
  const date = formatDate(m.happened_on || m.created_at)
  return (
    <li className="audio-row">
      <span className={`audio-wave ${TONES[index % TONES.length]}`} aria-hidden="true"><Icon name="wave" size={24} /></span>
      <Link to={`/recuerdo/${m.id}`} className="audio-text">
        <strong>{m.title}</strong>
        <small><Icon name="calendar" size={14} /> {date}{known && <> · {clock(duration)}</>}</small>
      </Link>
      <audio {...audioProps} />
      <button type="button" className={`audio-play ${on ? 'on' : ''} ${loading ? 'is-loading' : ''}`} onClick={toggle} aria-busy={loading || undefined}
        aria-label={on ? t('cofre:pausar', { title: m.title }) : t('cofre:escuchar', { title: m.title })}>
        <Icon name={on ? 'pause' : 'play'} size={18} filled />
      </button>
      <IOSMenu align="right" label={t('cofre:opciones-de', { title: m.title })} items={[
        { label: t('cofre:ver-el-recuerdo'), icon: 'chevron', onSelect: () => navigate(`/recuerdo/${m.id}`) },
        { label: t('cofre:descargar'), icon: 'download', onSelect: () => downloadItem({ url: m.media_url, kind: 'audio' }, m, 0) },
      ]}>
        {(props) => <button type="button" className="icon-btn audio-more" aria-label={t('cofre:mas-opciones-de', { title: m.title })} {...props}><Icon name="more" /></button>}
      </IOSMenu>
      {error && <small className="clip-error" role="alert">{error}</small>}
    </li>
  )
}

/** "Audios con {nombre}": destacados arriba y la lista por mes o por año. */
export function ChestAudios() {
  const { id, name, gate } = useChestPerson()
  const [period, setPeriod] = usePeriod()
  const { data: audios, error } = useApi(`/api/memories?person_id=${id}&kind=audio`)
  if (gate) return gate
  const createTo = `/recuerdos/nuevo?persona=${id}&tipo=audio`
  const highlights = audios?.filter(isHighlight) || []
  const groups = audios ? groupByPeriod(audios, memoryDate, period) : []
  const row = (m, i) => <AudioRow key={m.id} m={m} index={i} />
  return (
    <AppShell>
      <ChestBar title={t('cofre:audios-con', { name })} addTo={createTo} addLabel={t('cofre:grabar-un-audio-para', { name })} />
      <PeriodSwitch value={period} onChange={setPeriod} />
      <ErrorBox error={error} />
      {!audios && !error && <Spinner />}
      {audios && !audios.length && (
        <EmptyState icon="mic" title={t('cofre:aun-no-hay-audios')}
          text={t('cofre:tu-voz-contando-una-historia-una', { name })}
          action={<Link to={createTo} className="btn btn-primary">{t('cofre:grabar-un-audio')}</Link>} />
      )}
      {highlights.length > 0 && (
        <Fold tone="highlight" icon="mic" title={t('cofre:audios-destacados')} count={highlights.length}>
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
