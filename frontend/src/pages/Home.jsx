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
    return { to: `/capsula/${ready[0].id}`, ready: true, title: `¡Tu cápsula de ${ready[0].author_name.split(' ')[0]} ya se abrió!`,
      text: `«${ready[0].title}» · Toca para verla` }
  }
  if (ready.length) return { to: '/capsulas', ready: true, title: `¡Tienes ${ready.length} cápsulas abiertas sin ver!`, text: 'Ya llegó su día. Toca para verlas' }
  const waiting = received.filter((c) => c.status === 'sealed').sort((a, b) => new Date(a.open_at) - new Date(b.open_at))
  if (waiting.length) {
    return { to: '/capsulas', title: 'Cápsulas del tiempo',
      text: `${waiting.length === 1 ? 'Tienes 1 esperándote: se abre' : `Tienes ${waiting.length} esperándote: la próxima se abre`} ${remainingText(waiting[0].open_at)}` }
  }
  return { to: '/capsulas', title: 'Cápsulas del tiempo', text: 'Deja una carta o un video que se abra en una fecha especial.' }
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
          <h1 className="display">Guarda lo que importa. <span className="heart-hand" aria-hidden="true">♡</span></h1>
        </div>
        <div className="home-actions">
          <Link to="/avisos" className="icon-btn bell" aria-label={pending ? `Notificaciones: ${pending} ${pending === 1 ? 'nueva' : 'nuevas'}` : 'Notificaciones'}>
            <Icon name="bell" />
            {pending > 0 && <span className="bell-badge">{pending > 9 ? '9+' : pending}</span>}
          </Link>
          <Link to="/perfil" aria-label="Tu perfil"><Avatar name={user.full_name} src={user.avatar_url} /></Link>
        </div>
      </header>

      <section className="card people-card" aria-labelledby="inicio-personas">
        <SectionHead id="inicio-personas" icon="users" title="Tus personas" to="/personas" link="Ver todas" />
        <div className="stories">
          <Link to="/personas/nueva" className="story">
            <span className="add-circle"><Icon name="plus" /></span>
            <span>Añadir</span>
          </Link>
          {people?.map((p) => (
            <Link key={p.id} to={`/personas/${p.id}`} className="story">
              <Avatar name={p.name} src={p.photo_url} size={58} />
              <span>{p.name.split(' ')[0]}</span>
              <small>{relationText(p)}{!p.is_linked && <Icon name="lock" size={11} stroke={2.4} />}</small>
              {!p.is_linked && <span className="sr-only">Sin conectar: solo lo ves tú</span>}
            </Link>
          ))}
        </div>
      </section>

      <ErrorBox error={error || memoriesError} />

      {question && (
        <button type="button" className="chest-question" onClick={() => openIdea({ question })} aria-haspopup="dialog">
          <span className="chest-question-icon" aria-hidden="true"><Icon name="bulb" size={34} /></span>
          <span className="chest-question-text"><strong>Pregunta de hoy</strong><span>{question}</span></span>
          <span className="chest-question-go" aria-hidden="true"><Icon name="chevron" size={20} /></span>
        </button>
      )}

      <Link to={capsule.to} className={`home-capsule ${capsule.ready ? 'is-ready' : ''}`}>
        <Jar className="home-capsule-illus" />
        <span className="chest-question-text"><strong>{capsule.title}</strong><span>{capsule.text}</span></span>
        <span className="chest-question-go" aria-hidden="true"><Icon name={capsule.ready ? 'gift' : 'chevron'} size={20} /></span>
      </Link>

      <section className="home-memories" aria-labelledby="inicio-recuerdos">
        <SectionHead id="inicio-recuerdos" icon="image" title="Tus recuerdos" to={memories?.length ? '/recuerdos' : null} link="Ver todo" />
        {loading && !memories && <Spinner />}
        {memories && !memories.length && (
          <Link to="/recuerdos/nuevo" className="first-memory">
            <span className="hl-icon"><Icon name="sparkle" size={22} /></span>
            <span>
              <strong>Guarda tu primer recuerdo</strong>
              <span className="muted">Una foto de hoy, un audio, una nota… Puede ser con alguien, aunque aún no tenga cuenta, o solo para ti.</span>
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
