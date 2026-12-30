import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ErrorBox, Field, IconInput } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import AuthLayout from './AuthLayout'
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Segundo paso del login (verificación en dos pasos): el código de la app o un código de recuperación. */
function TwoFactorStep({ challenge, reset, onBack, onDone }) {
  const { loginTwoFactor } = useAuth()
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef(null)
  useEffect(() => { input.current?.focus() }, [recovery])

  async function submit(e) {
    e.preventDefault()
    const clean = recovery ? code.trim() : code.replace(/\D/g, '')
    if (!recovery && clean.length !== 6) return setError(t('acceso:escribe-los-6-numeros-de-tu-app-de'))
    if (recovery && clean.replace(/[^a-z0-9]/gi, '').length !== 8) return setError(t('acceso:escribe-uno-de-tus-codigos-de'))
    setBusy(true); setError('')
    try {
      await loginTwoFactor(challenge, clean)
      onDone()
    } catch (err) {
      setError(err.message)
      if (err.status === 401) onBack()   // el desafío caducó: vuelve a la contraseña
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title={t('acceso:verificacion-en-dos-pasos')}
      subtitle={recovery ? t('acceso:escribe-uno-de-tus-codigos-de-2')
        : t('acceso:abre-tu-app-de-autenticacion-google')}
      onBack={onBack}
      footer={<button type="button" className="btn-text" onClick={onBack}>{t('acceso:volver-al-inicio-de-sesion')}</button>}
    >
      <form onSubmit={submit} noValidate className="stack">
        {reset && <div className="alert alert-ok">{t('acceso:contrasena-cambiada-para-entrar-falta')}</div>}
        <ErrorBox error={error} />
        <Field label={recovery ? t('acceso:codigo-de-recuperacion') : t('acceso:codigo-de-6-numeros')} htmlFor="otp">
          {recovery ? (
            <input id="otp" ref={input} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="K7QM-3XPA" maxLength={12} />
          ) : (
            <input id="otp" ref={input} className="otp-input" value={code} inputMode="numeric" pattern="[0-9]*"
              autoComplete="one-time-code" maxLength={6} placeholder="000000"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          )}
        </Field>
        <button className="btn btn-primary" disabled={busy}>{busy ? t('acceso:comprobando') : t('acceso:entrar')}</button>
        <button type="button" className="btn-text" onClick={() => { setRecovery(!recovery); setCode(''); setError('') }}>
          {recovery ? t('acceso:usar-el-codigo-de-la-app') : t('acceso:no-tienes-el-movil-usa-un-codigo-de')}
        </button>
      </form>
    </AuthLayout>
  )
}

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Viene de "¿Olvidaste tu contraseña?" con la verificación en dos pasos activa
  const [challenge, setChallenge] = useState(location.state?.challenge || null)
  const goIn = () => navigate(location.state?.from || '/', { replace: true })

  async function submit(e) {
    e.preventDefault()
    if (!EMAIL_RE.test(email)) return setError(t('acceso:ingresa-un-correo-electronico-valido'))
    if (!password) return setError(t('acceso:escribe-tu-contrasena'))
    setBusy(true); setError('')
    try {
      const step = await login(email, password)
      if (step?.challenge) { setChallenge(step.challenge); setPassword('') } else goIn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (challenge) {
    return <TwoFactorStep challenge={challenge} reset={Boolean(location.state?.reset)} onDone={goIn}
      onBack={() => { setChallenge(null); navigate(location.pathname, { replace: true, state: { from: location.state?.from } }) }} />
  }

  return (
    <AuthLayout
      title={t('acceso:iniciar-sesion')}
      subtitle={t('acceso:accede-a-tu-cuenta')}
      hero
      footer={<><Rich k="acceso:aun-no-tienes-una-cuenta-crear-una" c={[<Link className="coral" to="/registro" state={location.state} />]} /></>}
    >
      <form onSubmit={submit} noValidate className="stack">
        <ErrorBox error={error} />
        <IconInput icon="mail" label={t('acceso:correo-electronico')} id="email" type="email" autoComplete="email" value={email}
          onChange={(e) => setEmail(e.target.value)} />
        <IconInput icon="lock" label={t('acceso:contrasena')} id="password" password value={password}
          onChange={(e) => setPassword(e.target.value)} />
        <Link to="/recuperar" className="auth-forgot">{t('acceso:olvidaste-tu-contrasena')}</Link>
        <button className="btn btn-primary" disabled={busy}>{busy ? t('acceso:entrando') : t('acceso:iniciar-sesion')}</button>
      </form>
    </AuthLayout>
  )
}
