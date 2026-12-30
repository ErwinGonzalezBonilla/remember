import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, cache } from '../api/client'
import ConnectionNotices from '../components/ConnectionNotices'
import Icon from '../components/Icon'
import Rich from '../i18n/Rich'
import { timeAgo } from '../dates'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useApi } from '../hooks'
import PushToggle from '../components/PushToggle'
import { t } from '../i18n/index.js'


export function noticeText(n) {
  const key = { comment: 'avisos:comento', idea_shared: 'avisos:compartio-idea', collection: 'avisos:anadio-coleccion', reply: 'avisos:respondio' }[n.kind]
    || { photo: 'avisos:guardo-foto', video: 'avisos:guardo-video', audio: 'avisos:guardo-audio', text: 'avisos:guardo-nota' }[n.memory_kind]
    || 'avisos:guardo-recuerdo'
  return <Rich k={key} v={{ name: n.actor_name.split(' ')[0], title: n.kind === 'collection' ? n.item_title : n.memory_title }} c={[<b />, <q />]} />
}

/** El icono de cada notificación, junto a la foto de quien la causó. */
const KIND_ICON = { photo: 'image', video: 'video', audio: 'mic', text: 'note' }
const noticeIcon = (n) => ({ comment: 'chat', reply: 'chat', idea_shared: 'bulb', collection: 'bookmark' })[n.kind] || KIND_ICON[n.memory_kind] || 'heart'

/** Al abrir un recuerdo o una idea, sus avisos quedan leídos también en la caché (el servidor ya lo hace al verlos). */
export function markNoticesRead(match) {
  cache.update('/api/notifications', (d) => {
    const hit = d.items.filter((n) => !n.read && match(n)).length
    return hit ? { ...d, unread: Math.max(0, d.unread - hit), items: d.items.map((n) => (match(n) ? { ...n, read: true } : n)) } : d
  })
}

/** Adónde lleva cada aviso: al recuerdo, a la idea compartida o a la colección del cofre. */
export const noticeLink = (n) => (n.kind === 'collection' ? `/personas/${n.person_id}/coleccion`
  : n.idea_id ? `/idea/${n.idea_id}` : `/recuerdo/${n.memory_id}`)

/** Notificaciones: quién te etiquetó en un recuerdo o comentó. Al abrir la pantalla quedan como leídos. */
export default function Notifications() {
  const { user } = useAuth()
  const { data, loading, error } = useApi('/api/notifications')
  const { data: requests } = useApi('/api/connect/requests')
  // Las que estaban sin leer al entrar siguen resaltadas mientras dure la visita, aunque ya consten como leídas
  const [fresh] = useState(() => new Set())
  data?.items.forEach((n) => { if (!n.read) fresh.add(n.id) })
  const waiting = requests?.incoming.length > 0 || requests?.opened.length > 0

  // Leídos al momento (la campanita del inicio ya sale sin número); esta pantalla sigue resaltando los nuevos.
  // Si el servidor da error, se deshace.
  useEffect(() => {
    if (!data?.unread) return
    const before = data
    cache.set('/api/notifications', { ...data, unread: 0, items: data.items.map((n) => ({ ...n, read: true })) })
    api('/api/notifications/read', { method: 'POST', invalidate: false })
      .catch(() => cache.set('/api/notifications', before))
  }, [data])

  return (
    <AppShell>
      <TopBar title={t('avisos:notificaciones')} deco />
      <ConnectionNotices requests={requests} />
      <PushToggle />
      {(!user.avatar_url || !user.username) && (
        <Link to="/perfil" className="highlight profile-nudge">
          <span className="hl-icon"><Icon name={user.username ? 'camera' : 'user'} size={20} /></span>
          <span>
            <strong>{user.username ? t('avisos:completa-tu-perfil') : t('avisos:elige-tu-usuario')}</strong>
            <small>{user.username ? t('avisos:anade-tu-foto-para-que-tus-personas-te') : t('avisos:asi-tus-personas-podran-encontrarte-y')}</small>
          </span>
          <Icon name="chevron" className="muted" />
        </Link>
      )}
      <ErrorBox error={error} />
      {loading && !data && <Spinner />}
      {data && !data.items.length && !waiting && (
        <EmptyState icon="bell" title={t('avisos:todavia-no-tienes-notificaciones')}
          text={t('avisos:cuando-alguien-guarde-un-recuerdo')} />
      )}
      {data?.items.length > 0 && (
        <div className="card list">
          {data.items.map((n) => (
            <Link key={n.id} to={noticeLink(n)} className={`list-row notice ${fresh.has(n.id) ? 'unread' : ''}`}>
              <span className="notice-face">
                <Avatar name={n.actor_name} src={n.actor_avatar} size={56} />
                <span className="notice-kind" aria-hidden="true"><Icon name={noticeIcon(n)} size={17} /></span>
              </span>
              <span className="row-text">
                <span>{noticeText(n)}</span>
                <small>{timeAgo(n.created_at)}</small>
              </span>
              {fresh.has(n.id) && <span className="sr-only">{t('avisos:nueva')}</span>}
              <Icon name="chevron" size={20} className="notice-go" />
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  )
}
