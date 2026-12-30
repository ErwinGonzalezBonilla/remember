import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import Logo from '../../components/Logo'
import { t } from '../../i18n/index.js'

/** Onda de arena (decorativa). `line`: solo la franja que cruza por debajo del lema. */
function Wave({ line = false }) {
  return (
    <svg className={`auth-wave ${line ? 'line' : 'floor'}`} viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true">
      <path fill="currentColor" d={line
        ? 'M0 14C70-8 130 6 200 26s140 22 200-10v18c-60 26-130 26-200 10S70 14 0 40Z'
        : 'M0 22C60 0 110 6 170 26s120 20 230-14v48H0Z'} />
    </svg>
  )
}

/** Sobre con un candado coral (¿Olvidaste tu contraseña?). Decorativo. */
export function MailLock() {
  return (
    <svg className="auth-art" viewBox="0 0 160 124" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M84 108H24a12 12 0 0 1-12-12V36a12 12 0 0 1 12-12h84a12 12 0 0 1 12 12v26" stroke="var(--auth-ink)" strokeWidth="5" />
      <path d="m16 30 42 36a12 12 0 0 0 16 0l42-36" stroke="var(--auth-ink)" strokeWidth="5" />
      <circle cx="112" cy="92" r="28" fill="var(--coral)" />
      <path d="M100 90h24v16h-24zM104 90v-6a8 8 0 0 1 16 0v6M112 96v4" stroke="#fff" strokeWidth="3.4" />
      <path d="M124 14V2M133 18l9-9M137 28h13" stroke="var(--coral)" strokeWidth="4" />
    </svg>
  )
}

/**
 * Pantallas de acceso (maquetas 41 y 42): volver, logo con "Guarda · Conecta · Comparte" y el formulario.
 * `hero`: el lema a mano. `art`: una ilustración, con el título centrado.
 */
export default function AuthLayout({ title, subtitle, hero = false, art, onBack, children, footer }) {
  const navigate = useNavigate()
  const back = onBack || (() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/registro')))
  return (
    <div className="auth">
      <button type="button" className="icon-btn auth-back" onClick={back} aria-label={t('acceso:volver')}><Icon name="back" /></button>
      <header className="auth-brand">
        <Logo size={58} tagline={false} />
        <p className="auth-claim">{t('acceso:guarda-conecta-comparte')}</p>
        {hero && (
          <p className="handwritten auth-hero">
            {t('acceso:tu-historia-en-un-solo-lugar')}
            <svg viewBox="0 0 280 60" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 50c60-16 120-6 172-4 42 1 66-8 78-20" />
              <path d="M254 26c-20-10-22-24-12-25 6 0 10 4 11 9 2-6 7-10 13-8 9 3 4 16-12 24Z" />
            </svg>
          </p>
        )}
      </header>
      <Wave line />
      <main className={`auth-main ${art ? 'centered' : ''}`}>
        {art}
        <div className="auth-title">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {children}
        {footer && <div className="auth-footer">{footer}</div>}
      </main>
      <Wave />
    </div>
  )
}
