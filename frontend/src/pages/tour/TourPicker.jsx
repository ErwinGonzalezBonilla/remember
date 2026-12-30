import { Link } from 'react-router-dom'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar, relationText } from '../../components/ui'
import Icon from '../../components/Icon'
import { useApi } from '../../hooks'
import { firstName } from '../chest/chestUtils'
import { START, replay, tourUrl } from './tour'
import { t } from '../../i18n/index.js'

/** Ajustes → Ayuda y soporte → Ver la guía del cofre: elige en qué cofre volver a verla. */
export default function TourPicker() {
  const { data: people, error } = useApi('/api/people')
  return (
    <AppShell>
      <TopBar title={t('guia:guia-del-cofre')} deco />
      <p className="muted set-lead">{t('guia:elige-un-cofre-y-te-ensenamos-donde')}</p>
      <ErrorBox error={error} />
      {!people && !error && <Spinner />}
      {people && !people.length && (
        <EmptyState icon="users" title={t('guia:aun-no-tienes-ningun-cofre')} text={t('guia:anade-a-alguien-y-podras-ver-la-guia')}
          action={<Link to="/personas/nueva" className="btn btn-primary">{t('guia:anadir-a-una-persona')}</Link>} />
      )}
      {people?.length > 0 && (
        <div className="card set-list">
          {people.map((p) => (
            <Link key={p.id} to={tourUrl(START, p.id)} className="set-row" onClick={replay.start}>
              <Avatar name={p.name} src={p.photo_url} size={44} />
              <span className="set-text"><strong>{t('guia:el-cofre-de', { name: firstName(p.name) })}</strong><small>{relationText(p)}</small></span>
              <Icon name="chevron" size={18} className="set-chevron" />
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  )
}
