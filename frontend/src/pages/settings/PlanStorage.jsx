import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { StorageBar, formatBytes } from './settingsKit'

// Solo lo que la app hace hoy de verdad (revisar esta lista si cambia algo).
const FREE_FEATURES = [
  ['users', 'Un cofre privado para cada persona de tu vida, tenga o no cuenta.'],
  ['image', 'Fotos, videos, notas de voz y cartas.'],
  ['timeline', 'Línea de tiempo y momentos destacados en cada cofre.'],
  ['chat', 'Reacciones, comentarios y chat privado con tus personas conectadas.'],
  ['calendar', 'Cumpleaños y fechas importantes en el calendario.'],
  ['hourglass', 'Cápsulas del tiempo e ideas.'],
  ['phone', 'Desde el navegador del móvil o del ordenador; puedes añadir Rehomi a la pantalla de inicio.'],
  ['shield', 'Privado por defecto y verificación en dos pasos.'],
  ['download', 'Descarga de tus fotos, videos y audios.'],
]

/** Ajustes → Plan y almacenamiento. */
export default function PlanStorage() {
  const { data: s, error, loading } = useApi('/api/me/storage')
  const [info, setInfo] = useState(false)
  const free = s ? Math.max(0, s.limit_bytes - s.used_bytes) : 0

  return (
    <AppShell>
      <TopBar title="Plan y almacenamiento" deco />

      <div className="card plan-card">
        <img src="/brand/about.png" alt="" width="64" height="64" className="plan-logo" />
        <span className="set-text">
          <span className="set-badge small">Plan actual</span>
          <strong className="plan-name">Rehomi Free</strong>
          <small>Para comenzar a construir una historia compartida.</small>
        </span>
        <span className="set-badge">Gratis</span>
      </div>

      <section className="card storage-card" aria-labelledby="st-title">
        <ErrorBox error={error} />
        {loading ? <Spinner /> : s && (
          <>
            <div className="storage-head">
              <h2 id="st-title">Almacenamiento</h2>
              <p><strong>{s.approximate ? '≈ ' : ''}{formatBytes(s.used_bytes)}</strong> / {formatBytes(s.limit_bytes)}</p>
            </div>
            <StorageBar used={s.used_bytes} limit={s.limit_bytes} />
            <div className="storage-foot">
              <small>Tienes {formatBytes(free)} disponibles.</small>
              <button type="button" className="icon-btn small" aria-expanded={info} aria-controls="st-info"
                aria-label="Qué cuenta en el espacio usado" onClick={() => setInfo(!info)}>
                <Icon name="info" size={20} />
              </button>
            </div>
            {s.approximate && (
              <p className="muted small">Calculando el tamaño de {s.pending_files} {s.pending_files === 1 ? 'archivo antiguo' : 'archivos antiguos'}: la cifra es aproximada por ahora.</p>
            )}
            {info && (
              <p id="st-info" className="muted small">
                Cuentan las fotos, los videos y los audios que has guardado tú (recuerdos, cápsulas, ideas, chat y fotos de perfil).
                Lo que borras deja de contar. Lo que otras personas comparten contigo no ocupa tu espacio.
              </p>
            )}
          </>
        )}
      </section>

      <section className="card features-card" aria-labelledby="ft-title">
        <h2 id="ft-title">Incluye en Rehomi Free</h2>
        <ul className="feature-list">
          {FREE_FEATURES.map(([icon, text]) => (
            <li key={text}><span className="feature-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>{text}</li>
          ))}
        </ul>
      </section>

      <Link to="/ajustes/premium" className="card premium-teaser">
        <span className="set-hero-icon" aria-hidden="true"><Icon name="crown" size={28} /></span>
        <span className="set-text">
          <strong>Rehomi Premium</strong>
          <small>Más espacio y funciones para conservar aún más de tu historia.</small>
          <span className="set-badge small coral">Próximamente</span>
        </span>
        <Icon name="chevron" size={18} className="set-chevron" />
      </Link>
    </AppShell>
  )
}
