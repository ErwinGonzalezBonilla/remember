import Icon from '../../components/Icon'
import { t } from '../../i18n/index.js'

/** Título de cada paso (recibe el foco al entrar), con su icono y una frase. */
export function Head({ title, icon, art, children, sub }) {
  return (
    <header className="ob-head">
      {art}
      {icon && <span className="ob-icon"><Icon name={icon} size={34} stroke={1.8} /></span>}
      <h1 ref={title} tabIndex={-1}>{children}</h1>
      {sub && <p className="muted">{sub}</p>}
    </header>
  )
}

export function Cta({ children, arrow = true, ...props }) {
  return (
    <button type="button" className="btn btn-primary ob-cta" {...props}>
      {children} {arrow && <Icon name="chevron" size={18} />}
    </button>
  )
}

/** Lista de puntos con icono, título y texto. */
export function Points({ rows }) {
  return (
    <ul className="ob-points">
      {rows.map((r) => (
        <li key={r.title}>
          <span className="ob-point-icon"><Icon name={r.icon} size={22} /></span>
          <span><strong>{r.title}</strong><small>{r.text}</small></span>
        </li>
      ))}
    </ul>
  )
}

export function Info({ icon = 'info', id, children }) {
  return <p className="ob-info" id={id}><Icon name={icon} size={18} /><span>{children}</span></p>
}

export const Optional = () => <span className="ob-opt">{t('registro:opcional')}</span>
