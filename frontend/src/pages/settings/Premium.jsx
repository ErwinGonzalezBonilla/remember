import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'

/** Ajustes → Rehomi Premium. En esta fase solo "Próximamente": sin precios, sin botón de pago y sin cobros. */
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

      <section className="card soon-card" aria-labelledby="soon-title">
        <span className="set-badge coral">Próximamente</span>
        <h2 id="soon-title">Estamos preparando Rehomi Premium</h2>
        <p className="muted">
          Tendrá más espacio y funciones nuevas para conservar aún más de tu historia. Todavía no está disponible:
          no tienes que hacer nada y no se te cobrará nada.
        </p>
        <p className="muted">Mientras tanto, todo lo que usas hoy sigue incluido en <strong>Rehomi Free</strong>.</p>
      </section>
    </AppShell>
  )
}
