import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { Jar } from '../components/Illustrations'
import Logo from '../components/Logo'
import { useToast } from '../components/Toast'
import { relationText, AppShell, Avatar, ErrorBox, Spinner, greeting } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useApi } from '../hooks'
import { isReady, remainingText } from './capsules/capsuleUtils'
import { questionOfDay } from './ideas/dailyQuestions'
import { useQuickIdea } from './ideas/QuickIdea'
import { MemoryThumb } from './memories/MemoryCard'
import { t } from '../i18n/index.js'

/** Título de una sección del inicio, con su icono y el enlace a verlo todo. */
function SectionHead({ id, icon, title, to, link }) {
  return (
    <div className="section-head home-section-head">
      <h2 id={id}><Icon name={icon} size={22} /> {title}</h2>
      {to && <Link to={to} className="home-more" aria-label={`${link}: ${title}`}>{link} <Icon name="chevron" size={16} /></Link>}
    </div>
  )
}

/** Lo que dice la tarjeta de cápsulas: primero si hay una abierta sin ver; luego, las que esperan. */
function capsuleCard(received) {
  const ready = received.filter((c) => isReady(c))
  if (ready.length === 1) {
    return { to: `/capsula/${ready[0].id}`, ready: true, title: t('inicio:tu-capsula-de-ya-se-abrio', { name: ready[0].author_name.split(' ')[0] }),
      text: t('inicio:toca-para-verla', { title: ready[0].title }) }
  }
  if (ready.length) return { to: '/capsulas', ready: true, title: t('inicio:capsulas-abiertas', { count: ready.length }), text: t('inicio:ya-llego-su-dia-toca-para-verlas') }
  const waiting = received.filter((c) => c.status === 'sealed').sort((a, b) => new Date(a.open_at) - new Date(b.open_at))
  if (waiting.length) {
    return { to: '/capsulas', title: t('inicio:capsulas-del-tiempo'),
      text: t('inicio:capsulas-esperando', { count: waiting.length, when: remainingText(waiting[0].open_at) }) }
  }
  return { to: '/capsulas', title: t('inicio:capsulas-del-tiempo'), text: t('inicio:deja-una-carta-o-un-video-que-se-abra') }
}

/**
 * Inicio (Manual Maestro, pantalla 26): tus personas, la pregunta de hoy, las cápsulas y tus recuerdos.
 * Lo demás vive en su sitio: solicitudes, avisos y completar el perfil en Avisos (la campana los cuenta);
 * las próximas fechas y "Un día como hoy", en Calendario.
 */
export default function Home() {
  const { user } = useAuth()
  const [toast, showToast] = useToast()
  const [ideaSheet, openIdea] = useQuickIdea(showToast)
  const { data: people, error } = useApi('/api/people')
  const { data: memories, loading, error: memoriesError } = useApi('/api/memories?limit=6')
  const { data: requests } = useApi('/api/connect/requests')
  const { data: capsules } = useApi('/api/capsules')
  const { data: notices } = useApi('/api/notifications')
  const pending = (notices?.unread || 0) + (requests ? requests.incoming.length + requests.opened.length : 0)
  const question = user.daily_questions !== false ? questionOfDay() : null
  const capsule = capsuleCard(capsules?.received || [])

  return (
    <AppShell>
      <header className="home-head band band-hero">
        <div>
          <Logo size={30} tagline={false} className="logo-inline" onDark />
          <p className="muted">{greeting()}, {user.full_name.split(' ')[0]}</p>
          <h1 className="display">{t('inicio:guarda-lo-que-importa')} <span className="heart-hand" aria-hidden="true">♡</span></h1>
        </div>
        <div className="home-actions">
          <Link to="/avisos" className="icon-btn bell" aria-label={pending ? t('inicio:notificaciones-nuevas', { count: pending }) : t('inicio:notificaciones')}>
            <Icon name="bell" />
            {pending > 0 && <span className="bell-badge">{pending > 9 ? '9+' : pending}</span>}
          </Link>
          <Link to="/perfil" aria-label={t('inicio:tu-perfil')}><Avatar name={user.full_name} src={user.avatar_url} /></Link>
        </div>
      </header>

      <section className="card people-card" aria-labelledby="inicio-personas">
        <SectionHead id="inicio-personas" icon="users" title={t('inicio:tus-personas')} to="/personas" link={t('inicio:ver-todas')} />
        <div className="stories">
          <Link to="/personas/nueva" className="story">
            <span className="add-circle"><Icon name="plus" /></span>
            <span>{t('inicio:anadir')}</span>
          </Link>
          {people?.map((p) => (
            <Link key={p.id} to={`/personas/${p.id}`} className="story">
              <Avatar name={p.name} src={p.photo_url} size={58} />
              <span>{p.name.split(' ')[0]}</span>
              <small>{relationText(p)}{!p.is_linked && <Icon name="lock" size={11} stroke={2.4} />}</small>
              {!p.is_linked && <span className="sr-only">{t('inicio:sin-conectar-solo-lo-ves-tu')}</span>}
            </Link>
          ))}
        </div>
      </section>

      <ErrorBox error={error || memoriesError} />

      {question && (
        <button type="button" className="chest-question" onClick={() => openIdea({ question })} aria-haspopup="dialog">
          <span className="chest-question-icon" aria-hidden="true"><Icon name="bulb" size={34} /></span>
          <span className="chest-question-text"><strong>{t('inicio:pregunta-de-hoy')}</strong><span>{question}</span></span>
          <span className="chest-question-go" aria-hidden="true"><Icon name="chevron" size={20} /></span>
        </button>
      )}

      <Link to={capsule.to} className={`home-capsule ${capsule.ready ? 'is-ready' : ''}`}>
        <Jar className="home-capsule-illus" />
        <span className="chest-question-text"><strong>{capsule.title}</strong><span>{capsule.text}</span></span>
        <span className="chest-question-go" aria-hidden="true"><Icon name={capsule.ready ? 'gift' : 'chevron'} size={20} /></span>
      </Link>

      <section className="home-memories" aria-labelledby="inicio-recuerdos">
        <SectionHead id="inicio-recuerdos" icon="image" title={t('inicio:tus-recuerdos')} to={memories?.length ? '/recuerdos' : null} link={t('inicio:ver-todo')} />
        {loading && !memories && <Spinner />}
        {memories && !memories.length && (
          <Link to="/recuerdos/nuevo" className="first-memory">
            <span className="hl-icon"><Icon name="sparkle" size={22} /></span>
            <span>
              <strong>{t('inicio:guarda-tu-primer-recuerdo')}</strong>
              <span className="muted">{t('inicio:una-foto-de-hoy-un-audio-una-nota')}</span>
            </span>
          </Link>
        )}
        {memories?.length > 0 && (
          <div className="thumb-row home-grid">
            {memories.map((m) => (
              <span key={m.id} className="home-thumb">
                <MemoryThumb memory={m} />
                <span className="home-kind" aria-hidden="true">
                  <Icon name={{ photo: 'image', video: 'play', audio: 'mic', text: 'note' }[m.kind]} size={13} filled={m.kind === 'video'} />
                </span>
              </span>
            ))}
          </div>
        )}
      </section>

      {ideaSheet}
      {toast}
    </AppShell>
  )
}
