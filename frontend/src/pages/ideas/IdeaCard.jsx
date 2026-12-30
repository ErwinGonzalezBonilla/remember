import { Link } from 'react-router-dom'
import AudioClip from '../../audio/AudioClip'
import Icon from '../../components/Icon'
import { Avatar } from '../../components/ui'
import { convertedLink, duration, whenText, categoryLabel } from './ideaUtils'
import { t } from '../../i18n/index.js'

const PREVIEW = 160

/** Mientras se guarda, la tarjeta aún no tiene página propia: no es un enlace. */
const Main = ({ pending, to, children, ...rest }) => (pending ? <span {...rest}>{children}</span> : <Link to={to} {...rest}>{children}</Link>)

/** Estado de una idea: candado "Privada", "Compartida" y, si se convirtió, el enlace al recuerdo o la cápsula. */
export function IdeaStatus({ idea }) {
  const conv = convertedLink(idea)
  return (
    <span className="idea-status">
      {idea.mine && !idea.shared && <span className="idea-pill"><Icon name="lock" size={13} /> {t('ideas:privada')}</span>}
      {idea.shared && <span className="idea-pill shared"><Icon name="users" size={13} /> {t('ideas:compartida')}</span>}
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
  const face = alone ? { name: '' } : idea.mine
    ? { name: idea.person.name, src: idea.person.photo_url }
    : { name: idea.author_name, src: idea.author_avatar }
  const text = idea.text && (idea.text.length > PREVIEW ? `${idea.text.slice(0, PREVIEW).trimEnd()}…` : idea.text)
  const label = alone ? t('ideas:idea-solo-para-mi') : idea.mine ? t('ideas:idea-para', { name: face.name }) : t('ideas:idea-de', { name: face.name })
  const asked = idea.question ? t('ideas:respuesta-a', { question: idea.question }) : ''
  return (
    <article className={`idea-card ${idea.pending ? 'is-pending' : ''}`} aria-busy={idea.pending || undefined}>
      <Main to={`/idea/${idea.id}`} pending={idea.pending} className="idea-card-main" aria-label={`${label}${asked}${text ? `: ${text}` : t('ideas:nota-de-voz')}`}>
        {alone ? <NoChestFace /> : <Avatar name={face.name} src={face.src} size={48} />}
        <span className="idea-card-body">
          <span className="idea-card-meta">
            <strong>{alone ? t('ideas:solo-para-mi') : idea.mine ? face.name.split(' ')[0] : t('ideas:de', { name: face.name.split(' ')[0] })}</strong>
            {idea.category && <span className="idea-cat">{categoryLabel(idea.category)}</span>}
            <time dateTime={idea.created_at}>{whenText(idea.created_at)}</time>
          </span>
          <IdeaQuestion question={idea.question} />
          {text
            ? <span className="idea-card-text">{text}</span>
            : <span className="idea-card-text muted"><Icon name="mic" size={15} /> {t('ideas:nota-de-voz-2', { duration: duration(idea.audio_duration) })}</span>}
        </span>
      </Main>
      {(idea.audio_url || idea.audio_preview) && (
        <AudioClip className="idea-card-audio" src={idea.audio_preview || idea.audio_url} from={idea.pending ? null : `/api/ideas/${idea.id}`}
          preload="none" seconds={idea.audio_duration} />
      )}
      {idea.pending ? <span className="idea-status"><span className="idea-pill"><Icon name="clock" size={13} /> {t('ideas:guardando')}</span></span> : <IdeaStatus idea={idea} />}
    </article>
  )
}
