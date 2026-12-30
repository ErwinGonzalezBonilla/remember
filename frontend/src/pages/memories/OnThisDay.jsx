import Icon from '../../components/Icon'
import { useApi } from '../../hooks'
import { MemoryThumb } from './MemoryCard'

/** Hoy en la fecha local del móvil (AAAA-MM-DD): el servidor va en UTC. */
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "Un día como hoy": recuerdos de años anteriores con el mismo día y mes. Nada si no hay. */
export default function OnThisDay() {
  const today = localToday()
  const { data: memories } = useApi(`/api/memories/on-this-day?today=${today}`)
  if (!memories?.length) return null
  const year = Number(today.slice(0, 4))
  return (
    <section className="card on-this-day">
      <h2><Icon name="heart" size={18} filled /> Un día como hoy</h2>
      <div className="otd-row">
        {memories.map((m) => {
          const n = year - Number((m.happened_on || m.created_at).slice(0, 4))
          return (
            <div key={m.id} className="otd-item">
              <small>Hace {n} {n === 1 ? 'año' : 'años'}</small>
              <MemoryThumb memory={m} />
            </div>
          )
        })}
      </div>
    </section>
  )
}
