import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { Avatar } from '../../components/ui'
import { cardStatus, countsText } from './capsuleUtils'
import { t } from '../../i18n/index.js'

/**
 * Una cápsula en la lista: su título, para quién es (o de quién), su estado y su fecha de apertura.
 * `grouped`: va dentro del grupo de una persona, cuya cabecera ya muestra su cara: se quita el avatar.
 */
export default function CapsuleCard({ c, grouped = false }) {
  const who = c.is_author ? (c.person ? t('capsulas:para', { name: c.person.name }) : t('capsulas:sin-destinatario')) : t('capsulas:de', { name: c.author_name })
  const extra = countsText(c.item_counts)
  const { status, date } = cardStatus(c)
  return (
    <Link to={`/capsula/${c.id}`} className={`capsule-card ${c.status}`}>
      <span className="capsule-seal">
        <Icon name={c.status === 'open' ? 'gift' : c.status === 'sealed' ? 'lock' : 'edit'} size={22} />
      </span>
      <span className="capsule-card-text">
        <strong>{c.title}</strong>
        <small>{who}{extra && ` · ${extra}`}</small>
        <small className="capsule-when"><span className="capsule-status">{status}</span> {date}</small>
      </span>
      {!grouped && (c.is_author && c.person
        ? <Avatar name={c.person.name} src={c.person.photo_url} size={34} />
        : !c.is_author && <Avatar name={c.author_name} src={c.author_avatar} size={34} />)}
    </Link>
  )
}
