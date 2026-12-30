import { Link, useParams } from 'react-router-dom'
import Rich from '../../i18n/Rich'
import Icon from '../../components/Icon'
import { AppShell, Avatar, ErrorBox, RELATIONS, Spinner, formatDate, seenAsText } from '../../components/ui'
import { useApi } from '../../hooks'
import { MemoryThumb } from '../memories/MemoryCard'
import { t } from '../../i18n/index.js'

/** "¡Tu cofre se ha abierto!": lo ve quien envió la solicitud cuando la otra persona la acepta. */
export default function ChestOpened() {
  const { id } = useParams()
  const { data, loading, error } = useApi(`/api/connect/opened/${id}`)
  const { data: memories } = useApi(data?.person_id ? `/api/memories?person_id=${data.person_id}` : null)

  if (loading) return <AppShell nav={false}><Spinner /></AppShell>
  if (error) return <AppShell nav={false}><ErrorBox error={error} /><Link to="/" className="btn btn-ghost">{t('conectar:ir-al-inicio')}</Link></AppShell>

  const other = data.request.to_user
  const first = other.full_name.split(' ')[0]
  const relation = (RELATIONS[data.request.relation] || '').toLowerCase()
  const fromThem = (memories || []).filter((m) => m.author_id === other.id)
  const oldest = fromThem[fromThem.length - 1]

  return (
    <AppShell nav={false}>
      <section className="reveal">
        <Avatar name={other.full_name} src={other.avatar_url} size={72} />
        <img src="/brand/coral.png" alt="" className="reveal-gift" width="56" height="56" />
        <h1>{data.shared_count > 0 ? t('conectar:tu-cofre-se-ha-abierto') : t('conectar:ya-estais-conectados')}</h1>
        <p>
          {data.shared_count > 0
            ? <Rich k={oldest ? 'conectar:guardo-para-ti-desde' : 'conectar:guardo-para-ti'} c={[<b />]}
                v={{ relation: relation || t('conectar:persona'), first, memories: t('comun:n-recuerdos', { count: data.shared_count }),
                  year: oldest && (oldest.happened_on || oldest.created_at).slice(0, 4) }} />
            : <>{t('conectar:ha-aceptado-tu-solicitud-a-partir-de', { first })}</>}
        </p>
        {seenAsText(data.seen_as) && <p className="reveal-nick">{seenAsText(data.seen_as)}</p>}
      </section>

      {fromThem.length > 0 && (
        <>
          <div className="thumb-row">{fromThem.slice(0, 6).map((m) => <MemoryThumb key={m.id} memory={m} />)}</div>
          <Link to={`/recuerdo/${oldest.id}`} className="card first-open">
            <small className="eyebrow">{formatDate(oldest.happened_on || oldest.created_at)}</small>
            <strong>{oldest.title}</strong>
            {oldest.description && <p className="muted clamp">“{oldest.description}”</p>}
          </Link>
        </>
      )}

      {data.person_id && (
        <Link to={`/personas/${data.person_id}`} className="btn btn-coral">{t('conectar:empezar-a-descubrir')}</Link>
      )}
      <Link to="/" className="btn btn-ghost">{t('conectar:ir-al-inicio')}</Link>
    </AppShell>
  )
}
