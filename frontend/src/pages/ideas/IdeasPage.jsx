import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useToast } from '../../components/Toast'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { useChestPerson } from '../chest/ChestPages'
import IdeaCard from './IdeaCard'
import { CATEGORIES, byDay } from './ideaUtils'
import { useQuickIdea } from './QuickIdea'

function DayGroups({ ideas, field }) {
  return byDay(ideas, field).map((g) => (
    <section key={g.key} className="idea-day" aria-labelledby={`d${g.key}`}>
      <h2 id={`d${g.key}`} className="idea-day-title">{g.label}</h2>
      <ul className="idea-list">
        {g.items.map((i) => <li key={i.id}><IdeaCard idea={i} /></li>)}
      </ul>
    </section>
  ))
}

/** Mis ideas: agrupadas por día, con filtros de cofre y de categoría y búsqueda. */
export default function IdeasPage() {
  const { data: people } = useApi('/api/people')
  const [person, setPerson] = useState(null)
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [toast, showToast] = useToast()

  // La búsqueda espera a que dejes de escribir
  useEffect(() => { const t = setTimeout(() => setQ(query.trim()), 300); return () => clearTimeout(t) }, [query])

  const params = new URLSearchParams()
  if (person) params.set('person_id', person)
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

  return (
    <AppShell>
      <TopBar title="Ideas"
        right={<button type="button" className="icon-btn" onClick={openIdea} aria-label="Guardar una idea"><Icon name="plus" /></button>} />

      <p className="idea-intro">Pensamientos, experiencias y enseñanzas que quieres conservar. Solo tú las ves hasta que decides compartirlas.</p>

      <div className="idea-filters">
        <label className="idea-search">
          <Icon name="search" size={18} className="muted" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar en tus ideas"
            aria-label="Buscar en tus ideas" />
        </label>
        {people?.length > 0 && (
          <div className="chips scroll" role="group" aria-label="Filtrar por cofre">
            <button type="button" className={`chip small ${!person ? 'active' : ''}`} aria-pressed={!person} onClick={() => setPerson(null)}>Todos</button>
            {people.map((p) => (
              <button type="button" key={p.id} className={`chip small with-avatar ${person === p.id ? 'active' : ''}`}
                aria-pressed={person === p.id} onClick={() => setPerson(person === p.id ? null : p.id)}>
                <Avatar name={p.name} src={p.photo_url} size={22} /> {p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}
        <div className="chips scroll" role="group" aria-label="Filtrar por categoría">
          {CATEGORIES.map((c) => (
            <button type="button" key={c} className={`chip small ${category === c ? 'active' : ''}`} aria-pressed={category === c}
              onClick={() => setCategory(category === c ? '' : c)}>{c}</button>
          ))}
        </div>
      </div>

      <ErrorBox error={error} />
      {loading && !ideas && <Spinner />}
      {ideas && !ideas.length && (filtered
        ? <p className="muted center">No hay ideas con estos filtros.</p>
        : <EmptyState icon="bulb" title="Aún no has guardado ideas"
            text="Graba en segundos lo que piensas, lo que aprendiste o lo que quieres enseñar algún día."
            action={<button type="button" className="btn btn-primary" onClick={openIdea}><Icon name="mic" size={18} /> Guardar una idea</button>} />)}
      {ideas?.length > 0 && <DayGroups ideas={ideas} />}

      {ideaSheet}
      {toast}
    </AppShell>
  )
}

/** El cofre: solo las ideas compartidas entre los dos (las tuyas y las suyas). */
export function ChestIdeas() {
  const { id, name, gate } = useChestPerson()
  const { data: ideas, error } = useApi(`/api/people/${id}/ideas`)
  if (gate) return gate
  return (
    <AppShell>
      <TopBar title={`Ideas con ${name}`} />
      <ErrorBox error={error} />
      {!ideas && !error && <Spinner />}
      {ideas && !ideas.length && (
        <EmptyState icon="bulb" title="Sin ideas compartidas" text="Aquí aparecerán las ideas que decidáis compartir"
          action={<Link to="/ideas" className="btn btn-ghost">Ver mis ideas</Link>} />
      )}
      {ideas?.length > 0 && <DayGroups ideas={ideas} field="shared_at" />}
    </AppShell>
  )
}
