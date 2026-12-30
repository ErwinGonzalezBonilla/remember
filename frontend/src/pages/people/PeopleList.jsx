import { Link } from 'react-router-dom'
import { thumb } from '../../api/client'
import ConnectionNotices from '../../components/ConnectionNotices'
import Icon from '../../components/Icon'
import { relationText, AppShell, EmptyState, ErrorBox, PageHead, Spinner } from '../../components/ui'
import { useApi } from '../../hooks'
import { t } from '../../i18n/index.js'

/** Por qué lleva candado: es de un menor, o esa persona aún no está conectada (solo lo ves tú). */
const lockText = (p) => (p.is_minor ? t('cofre:cofre-de-un-menor-protegido') : !p.is_linked ? t('cofre:privado-solo-lo-ves-tu') : '')

function PersonTile({ p }) {
  const lock = lockText(p)
  return (
    <Link to={`/personas/${p.id}`} className="person-tile">
      <span className="tile-photo">
        {p.photo_url ? <img src={thumb(p.photo_url, 320)} alt="" loading="lazy" decoding="async" /> : <span>{p.name.trim().charAt(0).toUpperCase()}</span>}
        {lock && <span className="tile-lock" title={lock}><Icon name="lock" size={14} stroke={2.2} /><span className="sr-only">{lock}</span></span>}
      </span>
      <strong>{p.name.split(' ')[0]}</strong>
      <small className="tile-relation">{relationText(p)}</small>
      <small className="tile-count"><Icon name="image" size={13} /> {t('comun:n-recuerdos', { count: p.memory_count })}</small>
    </Link>
  )
}

/** Tus personas (Manual Maestro, pantalla 27). Si el plan tiene un límite, lo comprueba el servidor al añadir (app/plan.py). */
export default function PeopleList() {
  const { data: people, loading, error } = useApi('/api/people')
  const { data: requests } = useApi('/api/connect/requests')

  return (
    <AppShell>
      <PageHead title={t('cofre:tus-personas')} back>
        <p className="muted">{t('cofre:cada-persona-tiene-su-cofre-todo-lo')}</p>
      </PageHead>
      <div className="row-actions">
        <Link to="/personas/nueva" className="btn btn-coral-strong"><Icon name="plus" size={18} /> {t('cofre:anadir-persona')}</Link>
        <Link to="/conectar" className="btn btn-ghost"><Icon name="link" size={18} /> {t('cofre:conectar')}</Link>
      </div>
      <ConnectionNotices requests={requests} />
      <ErrorBox error={error} />
      {loading && !people && <Spinner />}
      {people && !people.length && (
        <EmptyState icon="users" title={t('cofre:aun-no-has-anadido-a-nadie')}
          text={t('cofre:anade-a-tu-pareja-a-tu-bebe-a-tu-madre')} />
      )}
      {people?.length > 0 && (
        <div className="people-grid">
          {people.map((p) => <PersonTile key={p.id} p={p} />)}
          <Link to="/personas/nueva" className="person-tile add">
            <span className="tile-add"><Icon name="plus" size={26} /></span>
            <strong>{t('cofre:anadir-persona')}</strong>
          </Link>
        </div>
      )}
    </AppShell>
  )
}
