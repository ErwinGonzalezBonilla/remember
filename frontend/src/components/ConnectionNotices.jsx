import { Link } from 'react-router-dom'
import Icon from './Icon'
import { Avatar, RELATIONS } from './ui'

/** Solicitudes de conexión: los cofres que se acaban de abrir (aceptaron la tuya) y las que esperan tu respuesta. */
export default function ConnectionNotices({ requests }) {
  if (!requests?.opened.length && !requests?.incoming.length) return null
  return (
    <section className="stack-sm" aria-label="Solicitudes de conexión">
      {requests.opened.map((r) => (
        <Link key={`o${r.id}`} to={`/cofre-abierto/${r.id}`} className="highlight opened">
          <span className="hl-icon"><Icon name="gift" size={20} /></span>
          <span><strong>¡{r.to_user.full_name.split(' ')[0]} aceptó tu solicitud!</strong><small>Tu cofre se ha abierto. Toca para descubrirlo.</small></span>
          <Icon name="chevron" className="muted" />
        </Link>
      ))}
      {requests.incoming.map((r) => (
        <Link key={`i${r.id}`} to={`/conectar/solicitud/${r.id}`} className="highlight request">
          <Avatar name={r.from_user.full_name} src={r.from_user.avatar_url} size={40} />
          <span><strong>{r.from_user.full_name} quiere conectar contigo</strong><small>Dice que eres su {(RELATIONS[r.relation] || '').toLowerCase()} · Toca para responder</small></span>
          <Icon name="chevron" className="muted" />
        </Link>
      ))}
    </section>
  )
}
