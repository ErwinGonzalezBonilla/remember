import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useToast } from '../../components/Toast'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { Notebook } from '../../components/Illustrations'
import { useChestPerson } from '../chest/ChestPages'
import { ChestBar, Fold, PeriodSwitch, groupByPeriod, usePeriod } from '../chest/chestKit'
import { questionOfDay } from './dailyQuestions'
import IdeaCard from './IdeaCard'
import { CATEGORIES, NO_CHEST } from './ideaUtils'
import { useQuickIdea } from './QuickIdea'
import { t } from '../../i18n/index.js'

/** "Idea para hoy": la pregunta del día, igual para todo el mundo, con el botón para responderla. */
function IdeaOfTheDay({ onAnswer }) {
  const question = questionOfDay()
  return (
    <section className="idea-today" aria-labelledby="idea-today-title">
      <div className="idea-today-text">
        <h2 id="idea-today-title"><span className="idea-today-icon" aria-hidden="true"><Icon name="bulb" size={22} /></span> {t('ideas:idea-para-hoy')}</h2>
        <p>{question}</p>
        <button type="button" className="btn btn-coral" onClick={() => onAnswer({ question })} aria-haspopup="dialog">
          {t('ideas:guardar-mi-respuesta')}
        </button>
      </div>
      <Notebook className="idea-today-illus" />
    </section>
  )
}

/** Mis ideas: la pregunta del día, el buscador, los filtros de persona y de categoría y la lista. */
export default function IdeasPage() {
  const { user } = useAuth()
  const { data: people } = useApi('/api/people')
  const [person, setPerson] = useState(null)
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [toast, showToast] = useToast()

  // La búsqueda espera a que dejes de escribir
  useEffect(() => { const t = setTimeout(() => setQ(query.trim()), 300); return () => clearTimeout(t) }, [query])

  const params = new URLSearchParams()
  if (person === NO_CHEST) params.set('no_person', 'true')
  else if (person) params.set('person_id', person)
  if (category) params.set('category', category)
  if (q) params.set('q', q)
  const { data: ideas, setData: setIdeas, error, loading } = useApi(`/api/ideas${params.toString() ? `?${params}` : ''}`)
  // Guardado optimista: la idea sale ya en la lista y se cambia por la del servidor (o se quita si falla)
  const [ideaSheet, openIdea] = useQuickIdea(showToast, {
    personId: person,
    onPending: (temp) => setIdeas((list) => [temp, ...(list || [])]),
    onSaved: (temp, idea) => setIdeas((list) => {
      const rest = (list || []).filter((i) => i.id !== temp.id && i.id !== idea.id)
      return [idea, ...rest]
    }),
    onFailed: (temp) => setIdeas((list) => (list || []).filter((i) => i.id !== temp.id)),
  })
  const filtered = !!(person || category || q)
  const count = ideas?.length ?? 0

  return (
    <AppShell>
      <TopBar title={t('ideas:ideas')} deco
        right={<button type="button" className="icon-btn" onClick={openIdea} aria-label={t('ideas:guardar-una-idea')}><Icon name="plus" /></button>} />

      <p className="idea-intro">{t('ideas:pensamientos-experiencias-y-ensenanzas')}</p>

      {/* Ajustes → Preferencias → Preguntas diarias (se guarda en el servidor) */}
      {user.daily_questions !== false && <IdeaOfTheDay onAnswer={openIdea} />}

      <div className="idea-saved-head">
        <h2 id="mis-ideas">{t('ideas:mis-ideas-guardadas')}</h2>
        {ideas && <span className="muted" aria-live="polite">{t('comun:n-ideas', { count })}</span>}
      </div>

      <div className="idea-filters" role="search" aria-labelledby="mis-ideas">
        <label className="idea-search">
          <Icon name="search" size={18} className="muted" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('ideas:buscar-en-tus-ideas')}
            aria-label={t('ideas:buscar-en-tus-ideas')} />
        </label>
        {people?.length > 0 && (
          <div className="chips scroll" role="group" aria-label={t('ideas:filtrar-por-persona')}>
            <button type="button" className={`chip ${!person ? 'active' : ''}`} aria-pressed={!person} onClick={() => setPerson(null)}>{t('ideas:todos')}</button>
            <button type="button" className={`chip ${person === NO_CHEST ? 'active' : ''}`} aria-pressed={person === NO_CHEST}
              onClick={() => setPerson(person === NO_CHEST ? null : NO_CHEST)}><Icon name="lock" size={15} /> {t('ideas:solo-para-mi')}</button>
            {people.map((p) => (
              <button type="button" key={p.id} className={`chip with-avatar ${person === p.id ? 'active' : ''}`}
                aria-pressed={person === p.id} onClick={() => setPerson(person === p.id ? null : p.id)}>
                <Avatar name={p.name} src={p.photo_url} size={28} /> {p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}
        <div className="chips scroll" role="group" aria-label={t('ideas:filtrar-por-categoria')}>
          {CATEGORIES.map((c) => (
            <button type="button" key={c} className={`chip ${category === c ? 'active' : ''}`} aria-pressed={category === c}
              onClick={() => setCategory(category === c ? '' : c)}>{c}</button>
          ))}
        </div>
      </div>

      <ErrorBox error={error} />
      {loading && !ideas && <Spinner />}
      {ideas && !ideas.length && (filtered
        ? <p className="muted center">{t('ideas:no-hay-ideas-con-estos-filtros')}</p>
        : <EmptyState icon="bulb" title={t('ideas:aun-no-has-guardado-ideas')}
            text={t('ideas:graba-en-segundos-lo-que-piensas-lo')}
            action={<button type="button" className="btn btn-primary" onClick={openIdea}><Icon name="mic" size={18} /> {t('ideas:guardar-una-idea')}</button>} />)}
      {ideas?.length > 0 && (
        <ul className="idea-list" aria-labelledby="mis-ideas">
          {ideas.map((i) => <li key={i.id}><IdeaCard idea={i} /></li>)}
        </ul>
      )}

      {ideaSheet}
      {toast}
    </AppShell>
  )
}

/** El cofre: solo las ideas compartidas entre los dos (las tuyas y las suyas), por mes o por año. */
export function ChestIdeas() {
  const { id, name, gate } = useChestPerson()
  const [period, setPeriod] = usePeriod()
  const [toast, showToast] = useToast()
  const [ideaSheet, openIdea] = useQuickIdea(showToast, { personId: Number(id) })
  const { data: ideas, error } = useApi(`/api/people/${id}/ideas`)
  if (gate) return gate
  const groups = ideas ? groupByPeriod(ideas, (i) => new Date(i.shared_at || i.created_at), period) : []
  return (
    <AppShell>
      <ChestBar title={t('ideas:ideas-con', { name })} onAdd={openIdea} addLabel={t('ideas:guardar-una-idea-para', { name })} />
      <PeriodSwitch value={period} onChange={setPeriod} />
      <ErrorBox error={error} />
      {!ideas && !error && <Spinner />}
      {ideas && !ideas.length && (
        <EmptyState icon="bulb" title={t('ideas:sin-ideas-compartidas')} text={t('ideas:guarda-una-idea-para-mas-adelante-es')}
          action={<>
            <button type="button" className="btn btn-primary" onClick={openIdea}><Icon name="bulb" size={18} /> {t('ideas:guardar-una-idea')}</button>
            <Link to="/ideas" className="btn btn-ghost">{t('ideas:ver-mis-ideas')}</Link>
          </>} />
      )}
      {groups.map((g) => (
        <Fold key={g.key} title={g.label}>
          <ul className="idea-list">{g.items.map((i) => <li key={i.id}><IdeaCard idea={i} /></li>)}</ul>
        </Fold>
      ))}
      {ideas?.length > 0 && <Link to="/ideas" className="create-more center-link"><Icon name="bulb" size={18} /> {t('ideas:ver-mis-ideas')}</Link>}
      {ideaSheet}
      {toast}
    </AppShell>
  )
}
