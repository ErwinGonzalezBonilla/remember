import { Link } from 'react-router-dom'
import Icon from './Icon'
import { Avatar, RELATIONS } from './ui'
import { t } from '../i18n/index.js'

/** Solicitudes de conexión: los cofres que se acaban de abrir (aceptaron la tuya) y las que esperan tu respuesta. */
export default function ConnectionNotices({ requests }) {
  if (!requests?.opened.length && !requests?.incoming.length) return null
  return (
    <section className="stack-sm" aria-label={t('avisos:solicitudes-de-conexion')}>
      {requests.opened.map((r) => (
        <Link key={`o${r.id}`} to={`/cofre-abierto/${r.id}`} className="highlight opened">
          <span className="hl-icon"><Icon name="gift" size={20} /></span>
          <span><strong>{t('avisos:acepto-tu-solicitud', { name: r.to_user.full_name.split(' ')[0] })}</strong><small>{t('avisos:tu-cofre-se-ha-abierto-toca-para')}</small></span>
          <Icon name="chevron" className="muted" />
        </Link>
      ))}
      {requests.incoming.map((r) => (
        <Link key={`i${r.id}`} to={`/conectar/solicitud/${r.id}`} className="highlight request">
          <Avatar name={r.from_user.full_name} src={r.from_user.avatar_url} size={40} />
          <span><strong>{t('avisos:quiere-conectar-contigo', { name: r.from_user.full_name })}</strong><small>{t('avisos:dice-que-eres-su-toca-para-responder', { relation: (RELATIONS[r.relation] || '').toLowerCase() })}</small></span>
          <Icon name="chevron" className="muted" />
        </Link>
      ))}
    </section>
  )
}
