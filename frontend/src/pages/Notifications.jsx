import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api, cache } from '../api/client'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../components/ui'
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
  if (n.kind === 'comment') return <><b>{first}</b> comentó en «{n.memory_title}»</>
  if (n.kind === 'idea_shared') return <><b>{first}</b> compartió una idea contigo</>
  if (n.kind === 'collection') return <><b>{first}</b> añadió «{n.item_title}» a vuestra colección</>
  if (n.kind === 'reply') return <><b>{first}</b> respondió a tu comentario en «{n.memory_title}»</>
  return <><b>{first}</b> guardó {KIND[n.memory_kind] || 'un recuerdo'} contigo: «{n.memory_title}»</>
}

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

/** Avisos: quién te etiquetó en un recuerdo o comentó. Al abrir la pantalla quedan como leídos. */
export default function Notifications() {
  const { data, loading, error } = useApi('/api/notifications')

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
      <TopBar title="Avisos" />
      <PushToggle />
      <ErrorBox error={error} />
      {loading && !data && <Spinner />}
      {data && !data.items.length && (
        <EmptyState icon="bell" title="Todavía no tienes avisos"
          text="Cuando alguien guarde un recuerdo contigo, comente en uno vuestro, comparta una idea o añada algo a vuestra colección, te avisaremos aquí." />
      )}
      {data?.items.length > 0 && (
        <div className="card list">
          {data.items.map((n) => (
            <Link key={n.id} to={noticeLink(n)} className={`list-row notice ${n.read ? '' : 'unread'}`}>
              <Avatar name={n.actor_name} src={n.actor_avatar} size={42} />
              <span className="row-text">
                <span>{noticeText(n)}</span>
                <small>{timeAgo(n.created_at)}</small>
              </span>
              {!n.read && <span className="notice-dot" aria-label="Nuevo" />}
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  )
}
