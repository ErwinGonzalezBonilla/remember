import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { useToast } from '../../components/Toast'
import { AppShell, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { useQuickIdea } from '../ideas/QuickIdea'
import { useChestPerson } from './ChestPages'
import { recommendationsUrl } from './chestUtils'

/**
 * Recomendaciones del cofre: ideas para seguir guardando su historia (fechas próximas, "hace un año…", hitos,
 * lo que falta…). Salen de reglas en el servidor (backend/app/recommendations.py). Cada tarjeta abre lo necesario
 * ya rellenado; "Descartar" o "Ya lo hice" hacen que esa recomendación concreta no vuelva a salir.
 */
export default function RecommendationsPage() {
  const { id, name, gate } = useChestPerson()
  const url = recommendationsUrl(id)
  const { data: recs, setData, error, reload } = useApi(url)
  const [toast, showToast] = useToast()
  const [ideaSheet, openIdea] = useQuickIdea(showToast, { personId: Number(id), onSaved: () => reload() })
  const [err, setErr] = useState('')
  if (gate) return gate

  async function dismiss(r, done) {
    const before = recs
    setData((list) => list.filter((x) => x.key !== r.key))
    showToast(done ? '¡Bien hecho! No volverá a salir' : 'Descartada: no volverá a salir')
    try {
      await api(`/api/people/${id}/recommendations/${r.key}/dismiss`, { method: 'POST', body: { done }, invalidate: false })
      reload()   // por si entra otra en su lugar
    } catch (e) {
      setData(before)
      setErr(e.message)
    }
  }

  return (
    <AppShell>
      <TopBar title="Recomendaciones" deco />
      <div className="recs-page">
        <header className="recs-hero">
          <span className="recs-hero-icon"><Icon name="bulb" size={28} /></span>
          <div>
            <h2>Ideas para la historia de {name}</h2>
            <p>Salen de lo que ya habéis guardado y de vuestras fechas. Descarta las que no te sirvan.</p>
          </div>
        </header>

        <ErrorBox error={error || err} />
        {!recs && !error && <Spinner />}
        {recs && !recs.length && (
          <div className="card recs-empty">
            <Icon name="check" size={26} />
            <p><strong>¡Vais al día!</strong> Ahora mismo no hay nada pendiente con {name}. Vuelve otro día: saldrán ideas nuevas.</p>
          </div>
        )}
        {recs?.length > 0 && (
          <ul className="recs-cards">
            {recs.map((r) => (
              <li key={r.key} className="card rec-card">
                <div className="rec-card-head">
                  <span className={`rec-icon is-${r.tone}`}><Icon name={r.icon} size={22} /></span>
                  <span className="rec-text"><strong>{r.title}</strong><small>{r.text}</small></span>
                </div>
                <div className="rec-actions">
                  {r.question ? (
                    <button type="button" className="btn btn-coral btn-small" onClick={() => openIdea({ question: r.question })}>{r.cta}</button>
                  ) : (
                    <Link to={r.to} className="btn btn-coral btn-small">{r.cta}</Link>
                  )}
                  <button type="button" className="btn-text" onClick={() => dismiss(r, true)}>Ya lo hice</button>
                  <button type="button" className="btn-text muted" onClick={() => dismiss(r, false)}>Descartar</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {ideaSheet}
      {toast}
    </AppShell>
  )
}
