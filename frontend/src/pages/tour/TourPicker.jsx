import { Link } from 'react-router-dom'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar, relationText } from '../../components/ui'
import Icon from '../../components/Icon'
import { useApi } from '../../hooks'
import { firstName } from '../chest/chestUtils'
import { START, replay, tourUrl } from './tour'

/** Ajustes → Ayuda y soporte → Ver la guía del cofre: elige en qué cofre volver a verla. */
export default function TourPicker() {
  const { data: people, error } = useApi('/api/people')
  return (
    <AppShell>
      <TopBar title="Guía del cofre" deco />
      <p className="muted set-lead">Elige un cofre y te enseñamos dónde está cada cosa.</p>
      <ErrorBox error={error} />
      {!people && !error && <Spinner />}
      {people && !people.length && (
        <EmptyState icon="users" title="Aún no tienes ningún cofre" text="Añade a alguien y podrás ver la guía en su cofre."
          action={<Link to="/personas/nueva" className="btn btn-primary">Añadir a una persona</Link>} />
      )}
      {people?.length > 0 && (
        <div className="card set-list">
          {people.map((p) => (
            <Link key={p.id} to={tourUrl(START, p.id)} className="set-row" onClick={replay.start}>
              <Avatar name={p.name} src={p.photo_url} size={44} />
              <span className="set-text"><strong>El cofre de {firstName(p.name)}</strong><small>{relationText(p)}</small></span>
              <Icon name="chevron" size={18} className="set-chevron" />
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  )
}
