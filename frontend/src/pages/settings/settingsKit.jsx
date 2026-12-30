import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { formatNumber, t } from '../../i18n/index.js'

/** Sección de Ajustes: título y tarjeta con sus filas (como en la maqueta). */
export function SetSection({ title, children, id }) {
  const auto = useId()
  const titleId = id || auto
  return (
    <section className="set-section" aria-labelledby={titleId}>
      <h2 id={titleId} className="set-title">{title}</h2>
      <div className="card set-list">{children}</div>
    </section>
  )
}

/**
 * Fila de Ajustes. Con `to` es un enlace interno, con `href` uno externo (mailto…), con `onClick` un botón y,
 * sin ninguno, una fila fija (con `right` a la derecha: un interruptor, un selector…).
 */
export function SetRow({ to, href, onClick, icon, title, subtitle, right, badge, chevron, tone = '', children, disabled }) {
  const body = (
    <>
      <span className="set-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <span className="set-text">
        <strong>{title}</strong>
        {subtitle && <small>{subtitle}</small>}
        {children}
      </span>
      {badge && <span className="set-badge">{badge}</span>}
      {right}
      {(chevron ?? Boolean(to || href || onClick)) && <Icon name="chevron" size={18} className="set-chevron" />}
    </>
  )
  const cls = `set-row ${tone}`
  if (disabled) return <div className={cls} aria-disabled="true">{body}</div>
  if (to) return <Link to={to} className={cls}>{body}</Link>
  if (href) return <a href={href} className={cls}>{body}</a>
  if (onClick) return <button type="button" className={cls} onClick={onClick}>{body}</button>
  return <div className={cls}>{body}</div>
}

/** Interruptor accesible (role="switch"). */
export function Switch({ checked, onChange, labelledBy, describedBy, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : label}
      aria-describedby={describedBy} disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="switch-knob" aria-hidden="true" />
    </button>
  )
}

/** Fila con interruptor: el título hace de etiqueta. */
export function SwitchRow({ icon, title, subtitle, checked, onChange, disabled }) {
  const labelId = useId()
  const helpId = useId()
  return (
    <div className="set-row">
      <span className="set-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <span className="set-text">
        <strong id={labelId}>{title}</strong>
        {subtitle && <small id={helpId}>{subtitle}</small>}
      </span>
      <Switch checked={checked} onChange={onChange} labelledBy={labelId} describedBy={subtitle ? helpId : undefined} disabled={disabled} />
    </div>
  )
}

/** Tarjeta plegable (Seguridad de la cuenta: Cambiar contraseña, Dispositivos, Recuperar). */
export function Fold({ icon, title, subtitle, defaultOpen = false, children, right }) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  return (
    <div className={`set-fold ${open ? 'open' : ''}`}>
      <button type="button" className="set-row set-fold-head" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <span className="set-icon round" aria-hidden="true"><Icon name={icon} size={22} /></span>
        <span className="set-text"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
        {right}
        <Icon name={open ? 'up' : 'down'} size={20} className="set-chevron" />
      </button>
      {open && <div id={panelId} className="set-fold-body">{children}</div>}
    </div>
  )
}

/** Cabecera de color de las páginas de Ajustes (Plan, Premium, Permisos). */
export function SetHero({ icon, title, text, tone = 'coral', children }) {
  return (
    <div className={`set-hero ${tone}`}>
      <span className="set-hero-icon" aria-hidden="true"><Icon name={icon} size={30} /></span>
      <span className="set-text"><strong>{title}</strong>{text && <small>{text}</small>}{children}</span>
    </div>
  )
}

/** "1,2 GB", "350 MB", "12 KB" (con el decimal de cada idioma). */
export function formatBytes(bytes = 0) {
  const units = [['GB', 1024 ** 3], ['MB', 1024 ** 2], ['KB', 1024]]
  for (const [unit, size] of units) {
    if (bytes >= size) {
      const n = bytes / size
      return `${formatNumber(n, n >= 100 ? 0 : 1)} ${unit}`
    }
  }
  return `${bytes} B`
}

/** Barra del espacio usado. */
export function StorageBar({ used, limit }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0
  return (
    <div className="storage-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
      aria-valuetext={t('ajustes:espacio-usado', { used: formatBytes(used), limit: formatBytes(limit) })}>
      <span style={{ width: `${Math.max(pct, used ? 2 : 0)}%` }} />
    </div>
  )
}
