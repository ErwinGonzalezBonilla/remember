import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, cache } from '../api/client'
import ConnectionNotices from '../components/ConnectionNotices'
import Icon from '../components/Icon'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useApi } from '../hooks'
import PushToggle from '../components/PushToggle'

const KIND = { photo: 'una foto', video: 'un video', audio: 'un audio', text: 'una nota' }

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000)
  if (s < 60) return 'ahora'
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  const d = Math.floor(s / 86400)
  return d === 1 ? 'ayer' : `hace ${d} días`
}

export function noticeText(n) {
  const first = n.actor_name.split(' ')[0]
  if (n.kind === 'comment') return <><b>{first}</b> comentó en <q>«{n.memory_title}»</q></>
  if (n.kind === 'idea_shared') return <><b>{first}</b> compartió una idea contigo</>
  if (n.kind === 'collection') return <><b>{first}</b> añadió a vuestra colección: <q>«{n.item_title}»</q></>
  if (n.kind === 'reply') return <><b>{first}</b> respondió a tu comentario en <q>«{n.memory_title}»</q></>
  return <><b>{first}</b> guardó {KIND[n.memory_kind] || 'un recuerdo'} contigo: <q>«{n.memory_title}»</q></>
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
      <TopBar title="Notificaciones" deco />
      <ConnectionNotices requests={requests} />
      <PushToggle />
      {(!user.avatar_url || !user.username) && (
        <Link to="/perfil" className="highlight profile-nudge">
          <span className="hl-icon"><Icon name={user.username ? 'camera' : 'user'} size={20} /></span>
          <span>
            <strong>{user.username ? 'Completa tu perfil' : 'Elige tu @usuario'}</strong>
            <small>{user.username ? 'Añade tu foto para que tus personas te reconozcan.' : 'Así tus personas podrán encontrarte y conectar contigo.'}</small>
          </span>
          <Icon name="chevron" className="muted" />
        </Link>
      )}
      <ErrorBox error={error} />
      {loading && !data && <Spinner />}
      {data && !data.items.length && !waiting && (
        <EmptyState icon="bell" title="Todavía no tienes notificaciones"
          text="Cuando alguien guarde un recuerdo contigo, comente en uno vuestro, comparta una idea o añada algo a vuestra colección, te avisaremos aquí." />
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
              {fresh.has(n.id) && <span className="sr-only">Nueva</span>}
              <Icon name="chevron" size={20} className="notice-go" />
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  )
}
