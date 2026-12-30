import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import Logo from '../../components/Logo'
import { Avatar, ErrorBox, Spinner } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { t } from '../../i18n/index.js'

/**
 * /invitacion/:code — el enlace que el padre o la madre comparte con su hijo o hija.
 * Sin sesión: crear la cuenta (con la edad mínima) o entrar, y se vuelve aquí. Con sesión: abrir el cofre.
 */
export default function InvitePage() {
  const { code } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: inv, error, loading } = useApi(`/api/invites/${encodeURIComponent(code)}`)
  const [busy, setBusy] = useState(false)
  const [acceptError, setAcceptError] = useState('')

  async function accept() {
    setBusy(true); setAcceptError('')
    try {
      const r = await api(`/api/invites/${encodeURIComponent(code)}/accept`, { method: 'POST' })
      navigate(`/personas/${r.person_id}`, { replace: true, state: { connected: inv.from_name, shared: 0 } })
    } catch (err) {
      setAcceptError(err.message)
      setBusy(false)
    }
  }

  const from = { from: location.pathname }

  return (
    <div className="ob">
      <main className="ob-body invite-page">
        <Logo size={52} tagline={false} />
        {loading && !inv && <Spinner />}
        {error && (
          <section className="ob-form">
            <header className="ob-head">
              <span className="ob-icon"><Icon name="lock" size={34} stroke={1.8} /></span>
              <h1>{t('registro:esta-invitacion-ya-no-es-valida')}</h1>
              <p className="muted">{error}</p>
            </header>
            <Link to="/" className="btn btn-ghost ob-cta">{t('registro:ir-a-rehomi')}</Link>
          </section>
        )}
        {inv && (
          <section className="ob-form">
            <header className="ob-head">
              <span className="invite-faces">
                <Avatar name={inv.person_name} src={inv.photo_url} size={88} />
                <span className="invite-heart" aria-hidden="true"><Icon name="heart" size={18} filled /></span>
              </span>
              <h1>{t('registro:te-invita-a-abrir-tu-cofre', { from: inv.from_name })}</h1>
              <p className="muted">
                {t('registro:ha-guardado-recuerdos-para-ti-en-el', { from: inv.from_name, name: inv.person_name })}
              </p>
            </header>
            <ErrorBox error={acceptError} />
            {user ? (
              <>
                <button type="button" className="btn btn-primary ob-cta" onClick={accept} disabled={busy}>
                  {busy ? t('registro:abriendo-tu-cofre') : <>{t('registro:abrir-mi-cofre')} <Icon name="chevron" size={18} /></>}
                </button>
                <p className="ob-legal">{t('registro:entraras-como-no-eres-tu-cierra-la', { name: user.full_name })}</p>
              </>
            ) : (
              <>
                <Link to="/registro" state={from} className="btn btn-primary ob-cta">{t('registro:crear-mi-cuenta')} <Icon name="chevron" size={18} /></Link>
                <Link to="/login" state={from} className="ob-link">{t('registro:ya-tengo-una-cuenta')}</Link>
                <p className="ob-legal">{t('registro:para-abrir-tu-cofre-necesitas-tu')}</p>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  )
}
