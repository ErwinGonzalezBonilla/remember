import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Icon from '../../components/Icon'
import { AppShell, EmptyState, ErrorBox, Spinner, TopBar, ageAt, formatDate } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import CalendarPage from '../CalendarPage'
import CapsulesPage from '../capsules/CapsulesPage'
import { KIND_LABEL, MemoryThumb } from '../memories/MemoryCard'
import { MilestoneBadge } from '../memories/Milestone'
import { firstName } from './chestUtils'
import { t } from '../../i18n/index.js'

/** La persona del cofre (para el título). Devuelve { person, id, name, gate } — `gate` es la pantalla de carga o error. */
export function useChestPerson() {
  const { id } = useParams()
  const { data: person, loading, error } = useApi(`/api/people/${id}`)
  let gate = null
  if (loading && !person) gate = <AppShell><Spinner /></AppShell>
  else if (error) gate = <AppShell><TopBar title={t('cofre:cofre')} /><ErrorBox error={error} /></AppShell>
  return { person, id, name: person ? firstName(person.name) : '', gate }
}

/** Todos los recuerdos del cofre, por año (la línea de tiempo de siempre). */
export function ChestMemories() {
  const { person, id, name, gate } = useChestPerson()
  const { user } = useAuth()
  const [onlySpecial, setOnlySpecial] = useState(false)
  const { data: memories, error } = useApi(`/api/memories?person_id=${id}`)
  if (gate) return gate

  const shown = onlySpecial ? memories?.filter((m) => m.milestone || m.starred) : memories
  const byYear = {}
  shown?.forEach((m) => { (byYear[(m.happened_on || m.created_at).slice(0, 4)] ||= []).push(m) })
  const years = Object.keys(byYear).sort((a, b) => b - a)

  return (
    <AppShell>
      <TopBar title={t('cofre:recuerdos-con-2', { name })}
        right={<Link to={`/recuerdos/nuevo?persona=${id}`} className="icon-btn" aria-label={t('cofre:guardar-un-recuerdo')}><Icon name="plus" /></Link>} />
      <ErrorBox error={error} />
      {!memories && !error && <Spinner />}
      {memories?.length > 0 && (
        <div className="chips chest-filter">
          <button type="button" className={`chip chip-coral ${onlySpecial ? 'active' : ''}`} aria-pressed={onlySpecial}
            onClick={() => setOnlySpecial((v) => !v)}>{t('cofre:solo-momentos-destacados')}</button>
        </div>
      )}
      {memories && !memories.length && (
        <EmptyState icon="gift" title={t('cofre:aun-no-hay-recuerdos')} text={t('cofre:guarda-una-foto-un-audio-o-una-carta', { name })}
          action={<Link to={`/recuerdos/nuevo?persona=${id}`} className="btn btn-primary">{t('cofre:guardar-un-recuerdo')}</Link>} />
      )}
      {onlySpecial && !shown.length && <p className="muted center">{t('cofre:aun-no-hay-momentos-destacados-con', { name })}</p>}
      {years.map((y) => (
        <section key={y} className="timeline">
          <h2 className="year">{y}</h2>
          <div className="tl">
            {byYear[y].map((m) => {
              const age = ageAt(person.birth_date, m.happened_on || m.created_at)
              return (
                <Link key={m.id} to={`/recuerdo/${m.id}`} className="tl-item">
                  <div className="tl-thumb"><MemoryThumb memory={m} asDiv /></div>
                  <span className="row-text">
                    <MilestoneBadge milestone={m.milestone} />
                    <strong>{m.starred && <Icon name="star" size={14} filled className="tl-star" title={t('cofre:destacado')} />} {m.title}</strong>
                    <small>{formatDate(m.happened_on || m.created_at)}{age && <span className="tl-age"> · {age}</span>} · {KIND_LABEL[m.kind]}{m.author_id !== user.id && ` · ${t('cofre:de', { name: firstName(m.author_name) })}`}</small>
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      ))}
    </AppShell>
  )
}

/** Solo las cápsulas entre los dos, con la lista de siempre. */
export function ChestCapsules() {
  const { person, gate } = useChestPerson()
  if (gate) return gate
  return <CapsulesPage person={person} />
}

/** El calendario filtrado a esa persona, con el mismo panel del día. */
export function ChestCalendar() {
  const { person, gate } = useChestPerson()
  if (gate) return gate
  return <CalendarPage person={person} />
}

