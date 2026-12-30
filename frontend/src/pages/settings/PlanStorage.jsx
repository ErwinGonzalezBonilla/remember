import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { StorageBar, formatBytes } from './settingsKit'
import { t } from '../../i18n/index.js'

// Solo lo que la app hace hoy de verdad (revisar esta lista si cambia algo).
const freeFeatures = () => [
  ['users', t('ajustes:un-cofre-privado-para-cada-persona-de')],
  ['image', t('ajustes:fotografias-videos-notas-de-voz-y')],
  ['timeline', t('ajustes:linea-de-tiempo-y-momentos-destacados')],
  ['chat', t('ajustes:reacciones-comentarios-y-chat-privado')],
  ['calendar', t('ajustes:fechas-importantes-y-calendario')],
  ['hourglass', t('ajustes:notas-ideas-y-capsulas-del-tiempo')],
  ['phone', t('ajustes:acceso-desde-ios-android-y-ordenador')],
  ['shield', t('ajustes:controles-de-privacidad-y-verificacion')],
  ['download', t('ajustes:descarga-y-conservacion-de-tus')],
]

/** Ajustes → Plan y almacenamiento. */
export default function PlanStorage() {
  const { data: s, error, loading } = useApi('/api/me/storage')
  const [info, setInfo] = useState(false)
  const free = s ? Math.max(0, s.limit_bytes - s.used_bytes) : 0

  return (
    <AppShell>
      <TopBar title={t('ajustes:plan-y-almacenamiento')} deco />

      <div className="card plan-card">
        <img src="/brand/about.png" alt="" width="64" height="64" className="plan-logo" />
        <span className="set-text">
          <span className="set-badge small">{t('ajustes:plan-actual')}</span>
          <strong className="plan-name">Rehomi Free</strong>
          <small>{t('ajustes:para-comenzar-a-construir-una-historia')}</small>
        </span>
        <span className="set-badge">{t('ajustes:gratis')}</span>
      </div>

      <section className="card storage-card" aria-labelledby="st-title">
        <ErrorBox error={error} />
        {loading ? <Spinner /> : s && (
          <>
            <div className="storage-head">
              <h2 id="st-title">{t('ajustes:almacenamiento')}</h2>
              <p><strong>{s.approximate ? '≈ ' : ''}{formatBytes(s.used_bytes)}</strong> / {formatBytes(s.limit_bytes)}</p>
            </div>
            <StorageBar used={s.used_bytes} limit={s.limit_bytes} />
            <div className="storage-foot">
              <small>{t('ajustes:tienes-disponibles', { size: formatBytes(free) })}</small>
              <button type="button" className="icon-btn small" aria-expanded={info} aria-controls="st-info"
                aria-label={t('ajustes:que-cuenta-en-el-espacio-usado')} onClick={() => setInfo(!info)}>
                <Icon name="info" size={20} />
              </button>
            </div>
            {s.approximate && (
              <p className="muted small">{t('ajustes:calculando-tamano', { count: s.pending_files })}</p>
            )}
            {info && (
              <p id="st-info" className="muted small">
                {t('ajustes:cuentan-las-fotos-los-videos-y-los')}
              </p>
            )}
          </>
        )}
      </section>

      <section className="card features-card" aria-labelledby="ft-title">
        <h2 id="ft-title">{t('ajustes:incluye-en-rehomi-free')}</h2>
        <ul className="feature-list">
          {freeFeatures().map(([icon, text]) => (
            <li key={text}><span className="feature-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>{text}</li>
          ))}
        </ul>
      </section>

      <Link to="/ajustes/premium" className="card premium-teaser" aria-label={t('ajustes:rehomi-premium-conocer-premium')}>
        <span className="set-hero-icon" aria-hidden="true"><Icon name="crown" size={28} /></span>
        <span className="set-text">
          <strong>Rehomi Premium</strong>
          <small>{t('ajustes:para-quienes-quieren-conservar-una')}</small>
          <span className="btn btn-coral btn-sm">{t('ajustes:conocer-premium')} <Icon name="chevron" size={18} /></span>
        </span>
      </Link>
    </AppShell>
  )
}
