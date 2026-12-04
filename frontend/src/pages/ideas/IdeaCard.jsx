import { Link } from 'react-router-dom'
import { mediaUrl } from '../../api/client'
import Icon from '../../components/Icon'
import { Avatar } from '../../components/ui'
import { convertedLink, duration, timeText } from './ideaUtils'

const PREVIEW = 160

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

/**
 * Una idea en una lista: la cara del cofre (o de quien la escribió, si no es tuya), el inicio del texto
 * o un reproductor si es solo audio, la categoría, la hora y el estado.
 */
export default function IdeaCard({ idea }) {
  const face = idea.mine && idea.person
    ? { name: idea.person.name, src: idea.person.photo_url }
    : { name: idea.author_name, src: idea.author_avatar }
  const text = idea.text && (idea.text.length > PREVIEW ? `${idea.text.slice(0, PREVIEW).trimEnd()}…` : idea.text)
  const label = idea.mine ? `Idea para ${face.name}` : `Idea de ${face.name}`
  return (
    <article className="idea-card">
      <Link to={`/idea/${idea.id}`} className="idea-card-main" aria-label={`${label}${text ? `: ${text}` : ', nota de voz'}`}>
        <Avatar name={face.name} src={face.src} size={42} />
        <span className="idea-card-body">
          <span className="idea-card-meta">
            <strong>{idea.mine ? face.name.split(' ')[0] : `De ${face.name.split(' ')[0]}`}</strong>
            {idea.category && <span className="idea-cat">{idea.category}</span>}
            <time dateTime={idea.created_at}>{timeText(idea.created_at)}</time>
          </span>
          {text
            ? <span className="idea-card-text">{text}</span>
            : <span className="idea-card-text muted"><Icon name="mic" size={15} /> Nota de voz {duration(idea.audio_duration)}</span>}
        </span>
      </Link>
      {idea.audio_url && (
        <audio className="idea-card-audio" src={mediaUrl(idea.audio_url)} controls preload="none"
          aria-label={`Escuchar la nota de voz${idea.audio_duration != null ? ` de ${duration(idea.audio_duration)}` : ''}`} />
      )}
      <IdeaStatus idea={idea} />
    </article>
  )
}
