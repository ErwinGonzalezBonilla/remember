import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'
import { PLANS, benefits } from './premiumPlan'
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

/** Ajustes → Rehomi Premium (maqueta 38). Informativa: el botón está desactivado y no hay ninguna compra detrás. */
export default function Premium() {
  return (
    <AppShell>
      <TopBar title="Rehomi Premium" deco />
      <div className="set-hero coral premium-hero">
        <img src="/brand/about.png" alt="" width="64" height="64" className="plan-logo" />
        <span className="set-text">
          <strong>Rehomi Premium</strong>
          <small>{t('premium:para-quienes-quieren-conservar-una')}</small>
        </span>
        <span className="premium-crown" aria-hidden="true"><Icon name="crown" size={40} /></span>
      </div>

      <section className="premium-prices" aria-labelledby="pp-title">
        <h2 id="pp-title" className="set-badge coral">{t('premium:precios-provisionales')}</h2>
        <ul className="price-cards">
          {PLANS.map((p) => (
            <li key={p.id} className="card price-card">
              {p.badge && <span className="price-save">{p.badge}</span>}
              <strong>{p.price}</strong> <span>/ {p.per}</span>
            </li>
          ))}
        </ul>
        <p className="muted small">{t('premium:pueden-cambiar-antes-de-que-premium')}</p>
      </section>

      <section className="card features-card premium" aria-labelledby="pb-title">
        <h2 id="pb-title">{t('premium:todo-lo-de-rehomi-free-mas')}</h2>
        <ul className="feature-list">
          {benefits().map(([icon, text]) => (
            <li key={text}><span className="feature-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>{text}.</li>
          ))}
        </ul>
      </section>

      <div className="premium-cta">
        <button type="button" className="btn btn-coral" disabled aria-describedby="soon-note">
          <Icon name="crown" size={24} /> {t('premium:actualizar-a-premium')}
        </button>
        <p id="soon-note"><Rich k="premium:proximamente-todavia-no-se-puede" c={[<strong />]} /></p>
      </div>
    </AppShell>
  )
}
