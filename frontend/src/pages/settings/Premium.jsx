import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'
import { BENEFITS, PLANS } from './premiumPlan'

/** Ajustes → Rehomi Premium (maqueta 38). Informativa: el botón está desactivado y no hay ninguna compra detrás. */
export default function Premium() {
  return (
    <AppShell>
      <TopBar title="Rehomi Premium" deco />
      <div className="set-hero coral premium-hero">
        <img src="/brand/about.png" alt="" width="64" height="64" className="plan-logo" />
        <span className="set-text">
          <strong>Rehomi Premium</strong>
          <small>Para quienes quieren conservar una historia más completa.</small>
        </span>
        <span className="premium-crown" aria-hidden="true"><Icon name="crown" size={40} /></span>
      </div>

      <section className="premium-prices" aria-labelledby="pp-title">
        <h2 id="pp-title" className="set-badge coral">Precios provisionales</h2>
        <ul className="price-cards">
          {PLANS.map((p) => (
            <li key={p.id} className="card price-card">
              {p.badge && <span className="price-save">{p.badge}</span>}
              <strong>{p.price}</strong> <span>/ {p.per}</span>
            </li>
          ))}
        </ul>
        <p className="muted small">Pueden cambiar antes de que Premium esté disponible.</p>
      </section>

      <section className="card features-card premium" aria-labelledby="pb-title">
        <h2 id="pb-title">Todo lo de Rehomi Free, más:</h2>
        <ul className="feature-list">
          {BENEFITS.map(([icon, text]) => (
            <li key={text}><span className="feature-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>{text}.</li>
          ))}
        </ul>
      </section>

      <div className="premium-cta">
        <button type="button" className="btn btn-coral" disabled aria-describedby="soon-note">
          <Icon name="crown" size={24} /> Actualizar a Premium
        </button>
        <p id="soon-note"><strong>Próximamente.</strong> Todavía no se puede contratar y no se te cobrará nada. Lo que ya usas hoy sigue incluido en Rehomi Free.</p>
      </div>
    </AppShell>
  )
}
