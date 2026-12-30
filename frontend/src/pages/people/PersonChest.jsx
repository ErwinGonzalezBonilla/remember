import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import IOSMenu from '../../components/IOSMenu'
import Icon from '../../components/Icon'
import { useToast } from '../../components/Toast'
import { AppShell, Avatar, ErrorBox, Spinner, TopBar, formatDate, relationText } from '../../components/ui'
import { formatMonthYear } from '../../dates'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { chestQuestion, firstName, highlights, noteOfToday, recommendationsUrl } from '../chest/chestUtils'
import { useQuickIdea } from '../ideas/QuickIdea'
import { MemoryThumb } from '../memories/MemoryCard'
import { MilestoneBadge } from '../memories/Milestone'
import MinorChest from './MinorChest'

/** "Te llama «El orejón» 😂" o, sin apodo, "Dice que eres su primo/a". Vacío si no hay nada que contar. */
function seenAsLine(seen) {
  if (!seen) return ''
  if (seen.nickname) return `Te llama «${seen.nickname}»${seen.nickname_emoji ? ` ${seen.nickname_emoji}` : ''}`
  const rel = relationText(seen)
  return rel && !(seen.relation === 'otro' && !seen.relation_label) ? `Dice que eres su ${rel.toLowerCase()}` : ''
}

/** Los seis accesos del cofre (maqueta, pantalla 12). */
const actions = (id) => [
  { to: `/personas/${id}/fotos`, icon: 'image', label: 'Fotos' },
  { to: `/personas/${id}/videos`, icon: 'video', label: 'Videos' },
  { to: `/personas/${id}/audios`, icon: 'mic', label: 'Nota de voz' },
  { to: `/personas/${id}/notas`, icon: 'doc', label: 'Carta' },
  { to: `/personas/${id}/capsulas`, icon: 'clock', label: 'Cápsula de tiempo' },
  { to: `/personas/${id}/ideas`, icon: 'bulb', label: 'Ideas' },
]
/** Lo demás del cofre, en una fila más discreta. El chat lleva los mensajes sin leer. */
const extras = (id) => [
  { to: `/personas/${id}/calendario`, icon: 'calendar', label: 'Calendario' },
  { to: `/personas/${id}/chat`, icon: 'chat', label: 'Chat', key: 'chat' },
  { to: `/personas/${id}/coleccion`, icon: 'bookmark', label: 'Colección' },
  { to: `/personas/${id}/mapa`, icon: 'map', label: 'Mapa' },
]

function ChestHead({ person, id }) {
  const navigate = useNavigate()
  const name = firstName(person.name)
  const photo = person.photo_url || person.about?.avatar_url
  const face = <Avatar name={person.name} src={photo} size={120} />
  const menu = [
    { label: `Editar a ${name}`, icon: 'edit', onSelect: () => navigate(`/personas/${id}/editar`) },
    ...(person.is_linked ? [{ label: 'Ver su perfil', icon: 'user', onSelect: () => navigate(`/personas/${id}/perfil`) }] : []),
    { label: 'Todos los recuerdos', icon: 'timeline', onSelect: () => navigate(`/personas/${id}/recuerdos`) },
  ]
  return (
    <header className="chest-head">
      <div className="chest-head-bar">
        <BackButton />
        <IOSMenu items={menu} align="right" label={`Opciones del cofre de ${name}`} className="chest-menu">
          {(props) => <button type="button" className="chest-round" aria-label="Más opciones" {...props}><Icon name="more" size={20} /></button>}
        </IOSMenu>
      </div>
      <span className="chest-face">
        {person.is_linked
          ? <Link to={`/personas/${id}/perfil`} className="chest-face-link" aria-label={`Ver el perfil de ${name}`}>{face}</Link>
          : face}
        <Link to={`/personas/${id}/editar`} className="chest-face-edit" aria-label={`Editar a ${name}`}><Icon name="edit" size={18} /></Link>
      </span>
      <h1 className="chest-title">El cofre de {name}</h1>
      <p className="chest-sub">{relationText(person)}{person.since_year && ` · Desde ${person.since_year}`}</p>
      <p className="chest-private"><Icon name="lock" size={14} /> {person.is_linked ? 'Espacio privado compartido' : 'Espacio privado'}</p>
    </header>
  )
}

function BackButton() {
  const navigate = useNavigate()
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/personas', { replace: true }))
  return <button type="button" className="chest-round" onClick={back} aria-label="Volver"><Icon name="back" size={20} /></button>
}

/** Bloque vacío: qué irá aquí y el botón para crearlo. */
function EmptyBlock({ icon, title, text, to, cta, main }) {
  return (
    <div className="first-memory">
      <span className="hl-icon"><Icon name={icon} size={22} /></span>
      <div>
        <strong>{title}</strong>
        <p className="muted">{text}</p>
        <Link to={to} className={`btn ${main ? 'btn-primary' : 'btn-ghost'} chest-first-btn`}>{cta}</Link>
      </div>
    </div>
  )
}

/** La pregunta del día, para responderla con la voz o por escrito (se guarda como idea privada en este cofre). */
function TodayQuestion({ question, onAnswer }) {
  return (
    <button type="button" className="chest-question" onClick={() => onAnswer({ question })} aria-haspopup="dialog">
      <span className="chest-question-icon" aria-hidden="true"><Icon name="help" size={30} /></span>
      <span className="chest-question-text"><strong>Pregunta de hoy</strong><span>{question}</span></span>
      <span className="chest-question-go" aria-hidden="true"><Icon name="chevron" size={20} /></span>
    </button>
  )
}

const SMALL = 2   // recuerdos pequeños debajo del grande
const playIcon = (size) => <span className={`chest-play ${size}`} aria-hidden="true"><Icon name="play" size={16} filled /></span>

/** "Nuestros recuerdos": uno grande con el total, dos pequeños y lo que queda (o guardar otro). */
function OurMemories({ memories, id, name }) {
  const all = `/personas/${id}/recuerdos`
  const total = memories.length
  const cover = memories.find((m) => m.kind === 'photo' || m.kind === 'video') || memories[0]
  const small = memories.filter((m) => m !== cover).slice(0, SMALL)
  const left = total - small.length - 1
  const oldest = total ? memories.map((m) => m.happened_on || m.created_at).reduce((a, b) => (a < b ? a : b)) : null
  return (
    <section className="chest-section" aria-labelledby="chest-memories">
      <div className="chest-section-head">
        <h2 id="chest-memories" className="chest-h2">Nuestros recuerdos</h2>
        {total > 0 && <Link to={all} className="btn-text chest-see">Ver todos ({total})</Link>}
      </div>
      {!total && (
        <EmptyBlock main icon="gift" title="Su cofre está vacío" text={`Guarda una foto, un audio o una carta para ${name}.`}
          to={`/recuerdos/nuevo?persona=${id}`} cta={<><Icon name="plus" size={18} /> Guardar el primero</>} />
      )}
      {total > 0 && (
        <>
          <Link to={all} className="chest-hero-memory is-wide" aria-label={`${total} ${total === 1 ? 'recuerdo' : 'recuerdos'} con ${name}`}>
            <MemoryThumb memory={cover} asDiv />
            {cover.kind === 'video' && playIcon('')}
            <span className="chest-hero-text"><strong>{total} {total === 1 ? 'recuerdo' : 'recuerdos'}</strong><small>Desde {formatMonthYear(oldest)}</small></span>
          </Link>
          <ul className="chest-trio">
            {small.map((m) => (
              <li key={m.id}>
                <Link to={`/recuerdo/${m.id}`} className="chest-thumb" aria-label={`${m.title}, ${formatDate(m.happened_on || m.created_at)}`}>
                  <MemoryThumb memory={m} asDiv />{m.kind === 'video' && playIcon('small')}
                </Link>
              </li>
            ))}
            <li>
              {left > 0
                ? <Link to={all} className="chest-trio-more" aria-label={`Ver ${left} más`}><Icon name="album" size={24} /><strong>+{left}</strong></Link>
                : <Link to={`/recuerdos/nuevo?persona=${id}`} className="chest-trio-more"><Icon name="plus" size={24} /><strong>Guardar otro</strong></Link>}
            </li>
          </ul>
        </>
      )}
    </section>
  )
}

function Highlights({ list, id, name, empty }) {
  return (
    <section className="chest-section" aria-labelledby="chest-highlights">
      <h2 id="chest-highlights" className="chest-h2">Momentos destacados</h2>
      {list.length ? (
        <ul className="chest-highlights">
          {list.map((m) => (
            <li key={m.id}>
              <Link to={`/recuerdo/${m.id}`} className="chest-highlight">
                <MemoryThumb memory={m} asDiv />
                <span className="chest-highlight-text">
                  {m.milestone ? <MilestoneBadge milestone={m.milestone} /> : <span className="chest-star"><Icon name="star" size={13} filled /> Destacado</span>}
                  <strong>{m.title}</strong>
                  <small>{formatDate(m.happened_on || m.created_at)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyBlock icon="star" title="Lo que nunca queréis olvidar"
          text={`Los hitos de ${name} y los recuerdos que marques con una estrella saldrán aquí.`}
          to={empty ? `/recuerdos/nuevo?persona=${id}` : `/personas/${id}/recuerdos`} cta={empty ? 'Guardar un momento especial' : 'Elegir un recuerdo'} />
      )}
    </section>
  )
}

/** El cofre de una persona: el espacio privado entre tú y ella. */
export default function PersonChest() {
  const { id } = useParams()
  const { user } = useAuth()
  const location = useLocation()
  const [copied, setCopied] = useState(false)
  const { data: person, loading, error } = useApi(`/api/people/${id}`)
  const { data: memories, error: memError } = useApi(`/api/memories?person_id=${id}`)
  const { data: unread } = useApi(`/api/chat/unread?person_id=${id}`)
  const unreadChat = unread?.[id] || 0
  const { data: recs, error: recsError } = useApi(recommendationsUrl(id))
  const [toast, showToast] = useToast()
  const [ideaSheet, openIdea] = useQuickIdea(showToast, { personId: Number(id) })

  if (loading) return <AppShell><Spinner /></AppShell>
  if (error) return <AppShell><TopBar title="Persona" /><ErrorBox error={error} /></AppShell>

  const name = firstName(person.name)
  const today = noteOfToday(memories || [], user.id)
  const seenLine = person.is_linked ? seenAsLine(person.seen_as) : ''

  return (
    <AppShell>
      <div className="chest-page">
        <ChestHead person={person} id={id} />

        {location.state?.connected && (
          <div className="alert alert-ok">
            ¡Conectados! {location.state.shared > 0
              ? `${location.state.connected} ya puede ver ${location.state.shared === 1 ? 'el recuerdo' : `los ${location.state.shared} recuerdos`} de su cofre.`
              : 'A partir de ahora compartiréis los recuerdos en los que os etiquetéis.'}
          </div>
        )}
        <nav aria-label={`El cofre de ${name}`} className="chest-nav">
          <div className="chest-actions">
            {actions(id).map((a) => (
              <Link key={a.to} to={a.to} className="chest-action">
                <span className="chest-action-icon"><Icon name={a.icon} size={24} /></span>
                <small>{a.label}</small>
              </Link>
            ))}
          </div>
          <div className="chest-extras">
            {extras(id).map((a) => (
              <Link key={a.to} to={a.to} className="chest-extra"
                aria-label={a.key && unreadChat ? `Chat, ${unreadChat} ${unreadChat === 1 ? 'mensaje sin leer' : 'mensajes sin leer'}` : undefined}>
                <Icon name={a.icon} size={16} /> {a.label}
                {a.key && unreadChat > 0 && <span className="chest-dot" aria-hidden="true">{unreadChat > 9 ? '9+' : unreadChat}</span>}
              </Link>
            ))}
          </div>
        </nav>

        {/* Ajustes → Preguntas diarias. Espera a las recomendaciones para no cambiar de pregunta a la vista */}
        {user.daily_questions !== false && (recs || recsError) && <TodayQuestion question={chestQuestion(recs, name)} onAnswer={openIdea} />}

        <ErrorBox error={memError} />
        {!memories && !memError && <Spinner />}
        {memories && (
          <>
            <OurMemories memories={memories} id={id} name={name} />
            <Highlights list={highlights(memories)} id={id} name={name} empty={!memories.length} />
          </>
        )}
        <Link to={`/personas/${id}/recomendaciones`} className="chest-recs"
          aria-label={`Recomendaciones: ${recs?.length ? `${recs.length} ${recs.length === 1 ? 'idea' : 'ideas'}` : 'ideas'} para la historia de ${name}`}>
          <span className="chest-recs-icon"><Icon name="bulb" size={24} /></span>
          <span className="chest-recs-text">
            <strong>Recomendaciones</strong>
            <small>Ideas para la historia de {name}</small>
          </span>
          {recs?.length > 0 && <span className="chest-recs-count" aria-hidden="true">{recs.length}</span>}
          <Icon name="chevron" size={20} />
        </Link>
        {today && (
          <Link to={`/recuerdo/${today.id}`} className="card chest-today">
            <Icon name="edit" size={22} />
            <span><strong>Mi nota de hoy</strong><span className="chest-today-text">{today.description || today.title}</span></span>
          </Link>
        )}

        {(person.nickname || seenLine) && (
          <p className="chest-nicks">
            {person.nickname && <span>Le dices «{person.nickname}» {person.nickname_emoji}</span>}
            {seenLine && <span>{seenLine}</span>}
          </p>
        )}
        {person.note && <p className="chest-note center">“{person.note}”</p>}

        {person.is_minor && <MinorChest person={person} name={name} />}
        {!person.is_linked && !person.is_minor && (
          <section className="card invite">
            <strong>¿Cómo se abre el cofre de {name}?</strong>
            <p className="muted">Cuando {name} cree su cuenta en REHOMI, que te busque en <b>Conectar</b> con tu @usuario. Al aceptar su solicitud, verá todo lo que guardaste aquí.</p>
            {user.username ? (
              <button className="btn btn-ghost" onClick={async () => {
                try { await navigator.clipboard.writeText(`Te guardé recuerdos en REHOMI 💛 Crea tu cuenta en ${window.location.origin} y búscame: @${user.username}`); setCopied(true) } catch { /* sin portapapeles */ }
              }}>
                <Icon name={copied ? 'check' : 'link'} size={18} /> {copied ? 'Invitación copiada' : `Copiar invitación (@${user.username})`}
              </button>
            ) : (
              <Link to="/perfil" className="btn btn-ghost">Elige tu @usuario primero</Link>
            )}
          </section>
        )}
        {ideaSheet}
        {toast}
      </div>
    </AppShell>
  )
}
