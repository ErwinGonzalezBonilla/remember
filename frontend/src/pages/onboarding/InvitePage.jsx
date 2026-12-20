import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import Logo from '../../components/Logo'
import { Avatar, ErrorBox, Spinner } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'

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
              <h1>Esta invitación ya no es válida</h1>
              <p className="muted">{error}</p>
            </header>
            <Link to="/" className="btn btn-ghost ob-cta">Ir a Rehomi</Link>
          </section>
        )}
        {inv && (
          <section className="ob-form">
            <header className="ob-head">
              <span className="invite-faces">
                <Avatar name={inv.person_name} src={inv.photo_url} size={88} />
                <span className="invite-heart" aria-hidden="true"><Icon name="heart" size={18} filled /></span>
              </span>
              <h1>{inv.from_name} te invita a abrir tu cofre</h1>
              <p className="muted">
                {inv.from_name} ha guardado recuerdos para ti en «El cofre de {inv.person_name}». Al aceptar, el cofre pasa
                a ser vuestro: un espacio privado solo para vosotros.
              </p>
            </header>
            <ErrorBox error={acceptError} />
            {user ? (
              <>
                <button type="button" className="btn btn-primary ob-cta" onClick={accept} disabled={busy}>
                  {busy ? 'Abriendo tu cofre…' : <>Abrir mi cofre <Icon name="chevron" size={18} /></>}
                </button>
                <p className="ob-legal">Entrarás como {user.full_name}. ¿No eres tú? Cierra la sesión en Ajustes y vuelve a abrir el enlace.</p>
              </>
            ) : (
              <>
                <Link to="/registro" state={from} className="btn btn-primary ob-cta">Crear mi cuenta <Icon name="chevron" size={18} /></Link>
                <Link to="/login" state={from} className="ob-link">Ya tengo una cuenta</Link>
                <p className="ob-legal">Para abrir tu cofre necesitas tu propia cuenta. La invitación solo se puede usar una vez.</p>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  )
}
