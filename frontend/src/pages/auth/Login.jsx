import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ErrorBox, Field, IconInput } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import AuthLayout from './AuthLayout'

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
    if (!recovery && clean.length !== 6) return setError('Escribe los 6 números de tu app de autenticación.')
    if (recovery && clean.replace(/[^a-z0-9]/gi, '').length !== 8) return setError('Escribe uno de tus códigos de recuperación (como K7QM-3XPA).')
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
      title="Verificación en dos pasos"
      subtitle={recovery ? 'Escribe uno de tus códigos de recuperación. Cada código sirve una sola vez.'
        : 'Abre tu app de autenticación (Google Authenticator, Authy…) y escribe el código de Rehomi.'}
      onBack={onBack}
      footer={<button type="button" className="btn-text" onClick={onBack}>Volver al inicio de sesión</button>}
    >
      <form onSubmit={submit} noValidate className="stack">
        {reset && <div className="alert alert-ok">Contraseña cambiada. Para entrar, falta el código.</div>}
        <ErrorBox error={error} />
        <Field label={recovery ? 'Código de recuperación' : 'Código de 6 números'} htmlFor="otp">
          {recovery ? (
            <input id="otp" ref={input} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="K7QM-3XPA" maxLength={12} />
          ) : (
            <input id="otp" ref={input} className="otp-input" value={code} inputMode="numeric" pattern="[0-9]*"
              autoComplete="one-time-code" maxLength={6} placeholder="000000"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          )}
        </Field>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Comprobando…' : 'Entrar'}</button>
        <button type="button" className="btn-text" onClick={() => { setRecovery(!recovery); setCode(''); setError('') }}>
          {recovery ? 'Usar el código de la app' : '¿No tienes el móvil? Usa un código de recuperación'}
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
    if (!EMAIL_RE.test(email)) return setError('Ingresa un correo electrónico válido.')
    if (!password) return setError('Escribe tu contraseña.')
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
      title="Iniciar sesión"
      subtitle="Accede a tu cuenta"
      hero
      footer={<>¿Aún no tienes una cuenta? <Link className="coral" to="/registro" state={location.state}>Crear una cuenta</Link></>}
    >
      <form onSubmit={submit} noValidate className="stack">
        <ErrorBox error={error} />
        <IconInput icon="mail" label="Correo electrónico" id="email" type="email" autoComplete="email" value={email}
          onChange={(e) => setEmail(e.target.value)} />
        <IconInput icon="lock" label="Contraseña" id="password" password value={password}
          onChange={(e) => setPassword(e.target.value)} />
        <Link to="/recuperar" className="auth-forgot">¿Olvidaste tu contraseña?</Link>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Entrando…' : 'Iniciar sesión'}</button>
      </form>
    </AuthLayout>
  )
}
