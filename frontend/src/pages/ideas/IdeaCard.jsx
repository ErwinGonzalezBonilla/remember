import { Link } from 'react-router-dom'
import { mediaUrl } from '../../api/client'
import Icon from '../../components/Icon'
import { Avatar } from '../../components/ui'
import { convertedLink, duration, whenText } from './ideaUtils'

const PREVIEW = 160

/** Mientras se guarda, la tarjeta aún no tiene página propia: no es un enlace. */
const Main = ({ pending, to, children, ...rest }) => (pending ? <span {...rest}>{children}</span> : <Link to={to} {...rest}>{children}</Link>)

/** Estado de una idea: candado "Privada", "Compartida" y, si se convirtió, el enlace al recuerdo o la cápsula. */
export function IdeaStatus({ idea }) {
  const conv = convertedLink(idea)
  return (
    <span className="idea-status">
      {idea.mine && !idea.shared && <span className="idea-pill"><Icon name="lock" size={13} /> Privada</span>}
      {idea.shared && <span className="idea-pill shared"><Icon name="users" size={13} /> Compartida</span>}
      {conv && <Link to={conv.to} className="idea-pill converted"><Icon name="check" size={13} /> {conv.text}</Link>}
    </span>
  )
}

/** En lugar de la cara, cuando la idea no va en ningún cofre. */
export const NoChestFace = () => <span className="idea-alone" aria-hidden="true"><Icon name="lock" size={22} /></span>

/** La pregunta del día que responde la idea, encima de la respuesta. */
export function IdeaQuestion({ question }) {
  if (!question) return null
  return <span className="idea-question"><Icon name="bulb" size={15} /> <span>{question}</span></span>
}

/**
 * Una idea en una lista: la cara y el nombre del cofre (o de quien la escribió, si no es tuya), la categoría,
 * la fecha relativa ("Ayer · 22:53"), la pregunta del día si la responde, el texto (o un reproductor si es
 * solo audio) y el estado.
 */
export default function IdeaCard({ idea }) {
  const alone = idea.mine && !idea.person   // sin cofre
  const face = alone ? { name: 'mí' } : idea.mine
    ? { name: idea.person.name, src: idea.person.photo_url }
    : { name: idea.author_name, src: idea.author_avatar }
  const text = idea.text && (idea.text.length > PREVIEW ? `${idea.text.slice(0, PREVIEW).trimEnd()}…` : idea.text)
  const label = alone ? 'Idea solo para mí' : idea.mine ? `Idea para ${face.name}` : `Idea de ${face.name}`
  const asked = idea.question ? `, respuesta a «${idea.question}»` : ''
  return (
    <article className={`idea-card ${idea.pending ? 'is-pending' : ''}`} aria-busy={idea.pending || undefined}>
      <Main to={`/idea/${idea.id}`} pending={idea.pending} className="idea-card-main" aria-label={`${label}${asked}${text ? `: ${text}` : ', nota de voz'}`}>
        {alone ? <NoChestFace /> : <Avatar name={face.name} src={face.src} size={48} />}
        <span className="idea-card-body">
          <span className="idea-card-meta">
            <strong>{alone ? 'Solo para mí' : idea.mine ? face.name.split(' ')[0] : `De ${face.name.split(' ')[0]}`}</strong>
            {idea.category && <span className="idea-cat">{idea.category}</span>}
            <time dateTime={idea.created_at}>{whenText(idea.created_at)}</time>
          </span>
          <IdeaQuestion question={idea.question} />
          {text
            ? <span className="idea-card-text">{text}</span>
            : <span className="idea-card-text muted"><Icon name="mic" size={15} /> Nota de voz {duration(idea.audio_duration)}</span>}
        </span>
      </Main>
      {(idea.audio_url || idea.audio_preview) && (
        <audio className="idea-card-audio" src={idea.audio_preview || mediaUrl(idea.audio_url)} controls preload="none"
          aria-label={`Escuchar la nota de voz${idea.audio_duration != null ? ` de ${duration(idea.audio_duration)}` : ''}`} />
      )}
      {idea.pending ? <span className="idea-status"><span className="idea-pill"><Icon name="clock" size={13} /> Guardando…</span></span> : <IdeaStatus idea={idea} />}
    </article>
  )
}
