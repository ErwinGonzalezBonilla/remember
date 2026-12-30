import { Link, useParams } from 'react-router-dom'
import { FamilyList, hasFamily } from '../../components/About'
import Icon from '../../components/Icon'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar, formatDate, nextOccurrence, relationText, seenAsText } from '../../components/ui'
import { useApi } from '../../hooks'
import { t } from '../../i18n/index.js'

/** El perfil de alguien con quien estás conectado: su foto, su @usuario, su frase, su cumpleaños y su familia. */
export default function PersonProfile() {
  const { id } = useParams()
  const { data: person, loading, error } = useApi(`/api/people/${id}`)

  if (loading) return <AppShell><Spinner /></AppShell>
  if (error) return <AppShell><TopBar title={t('cofre:perfil')} /><ErrorBox error={error} /></AppShell>

  const about = person.about
  if (!about) {
    return (
      <AppShell>
        <TopBar title={person.name} />
        <EmptyState icon="lock" title={t('cofre:aun-no-estais-conectados')}
          text={t('cofre:cuando-y-tu-os-conecteis-veras-aqui-su', { name: person.name.split(' ')[0] })}
          action={<Link to="/conectar" className="btn btn-primary">{t('cofre:conectar')}</Link>} />
      </AppShell>
    )
  }

  const first = about.full_name.split(' ')[0]
  const birthday = about.birth_date && nextOccurrence(about.birth_date)

  return (
    <AppShell>
      <TopBar title={t('cofre:perfil-de', { first })} />

      <section className="profile-hero">
        <Avatar name={about.full_name} src={about.avatar_url || person.photo_url} size={104} />
        <h1>{about.full_name}</h1>
        {about.username && <span className="muted">@{about.username}</span>}
        <span className="profile-rel">{t('cofre:para-ti', { relation: relationText(person) })}
          {person.nickname && <> · “{person.nickname}” {person.nickname_emoji}</>}</span>
        {about.bio && <p className="chest-note">“{about.bio}”</p>}
      </section>

      {seenAsText(person.seen_as) && (
        <div className="seen-as">
          <span className="seen-emoji" aria-hidden="true">{person.seen_as.nickname_emoji || '💛'}</span>
          <span><small>{t('cofre:como-te-tiene-guardado')}</small><strong>{seenAsText(person.seen_as)}</strong></span>
        </div>
      )}

      {birthday && (
        <div className="card profile-link">
          <span className="row-icon"><Icon name="cake" size={20} /></span>
          <span className="row-text">
            <strong>{t('cofre:cumpleanos', { date: formatDate(about.birth_date, { year: false }) })}</strong>
            <small>{birthday.days === 0 ? t('cofre:es-hoy') : birthday.days === 1 ? t('cofre:manana') : t('cofre:dentro-de-dias', { days: birthday.days })}</small>
          </span>
        </div>
      )}

      <section className="card about-card">
        <h2 className="card-title">{t('cofre:su-familia')}</h2>
        {hasFamily(about)
          ? <FamilyList about={about} />
          : <p className="muted">{t('cofre:todavia-no-ha-contado-nada-de-su', { first })}</p>}
      </section>

      <Link to={`/personas/${id}`} className="btn btn-primary"><Icon name="gift" size={18} /> {t('cofre:ver-el-cofre-de', { first })}</Link>
    </AppShell>
  )
}
