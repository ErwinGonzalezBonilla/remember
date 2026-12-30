import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../api/client'
import { ErrorBox, Field, IconInput } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import AuthLayout, { MailLock } from './AuthLayout'
import NewPasswordForm from './NewPasswordForm'

const post = (path, body) => api(`/api/auth/${path}`, { method: 'POST', body, invalidate: false })

/**
 * ¿Olvidaste tu contraseña? En tres pasos: correo → código de 6 dígitos → contraseña nueva.
 * El permiso para la contraseña nueva se queda en memoria: no pasa por la dirección ni se guarda en el móvil.
 */
export default function ForgotPassword() {
  const { resetPassword } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState('email')   // email | code | password
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [token, setToken] = useState('')
  const [info, setInfo] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const codeRef = useRef(null)
  useEffect(() => { if (step === 'code') codeRef.current?.focus() }, [step])

  async function run(fn) {
    setBusy(true); setError(''); setInfo('')
    try { await fn() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  function sendCode(e) {
    e.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Ingresa un correo electrónico válido.')
    run(async () => {
      const r = await post('forgot-password', { email: email.trim() })
      setCode(''); setStep('code')
      setInfo(`${r.message} Caduca en ${r.expires_minutes} minutos.`)
    })
  }

  function checkCode(e) {
    e.preventDefault()
    if (code.length !== 6) return setError('Escribe los 6 números del código.')
    run(async () => {
      try {
        setToken((await post('recovery-code', { email: email.trim(), code })).token)
        setStep('password')
      } catch (err) { setCode(''); codeRef.current?.focus(); throw err }
    })
  }

  async function savePassword(password) {
    const next = await resetPassword(token, password)
    // Con la verificación en dos pasos, el código del correo no basta: falta el de la app
    if (next?.challenge) navigate('/login', { replace: true, state: { challenge: next.challenge, reset: true } })
    else navigate('/', { replace: true })
  }

  const toEmail = () => { setStep('email'); setError(''); setInfo('') }
  const toLogin = <Link to="/login" replace>Volver al inicio de sesión</Link>

  if (step === 'password') {
    return (
      <AuthLayout title="Crea una nueva contraseña" subtitle="Al guardarla se cerrará la sesión en todos tus dispositivos."
        art={<MailLock />} onBack={toEmail} footer={toLogin}>
        <NewPasswordForm email={email.trim()} onSave={savePassword} />
      </AuthLayout>
    )
  }

  if (step === 'code') {
    return (
      <AuthLayout title="Escribe el código" art={<MailLock />} onBack={toEmail} footer={toLogin}
        subtitle={<>Son los 6 números del correo que hemos enviado a <strong>{email.trim()}</strong>. Mira también en la carpeta de spam.</>}>
        <form onSubmit={checkCode} noValidate className="stack">
          {info && <div className="alert alert-ok" role="status">{info}</div>}
          <ErrorBox error={error} />
          <Field label="Código de 6 números" htmlFor="code">
            <input id="code" ref={codeRef} className="otp-input" value={code} inputMode="numeric" pattern="[0-9]*"
              autoComplete="one-time-code" maxLength={6} placeholder="000000"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Un momento…' : 'Continuar'}</button>
          <div className="row-between">
            <button type="button" className="btn-text" onClick={toEmail}>Cambiar el correo</button>
            <button type="button" className="btn-text" onClick={sendCode} disabled={busy}>Enviar otro código</button>
          </div>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="¿Olvidaste tu contraseña?" art={<MailLock />} footer={toLogin}
      onBack={() => navigate('/login', { replace: true })}
      subtitle="Te enviaremos un código de verificación a tu correo electrónico para que puedas crear una nueva contraseña.">
      <form onSubmit={sendCode} noValidate className="stack">
        <ErrorBox error={error} />
        <IconInput icon="mail" label="Correo electrónico" id="email" type="email" autoComplete="email" value={email}
          onChange={(e) => setEmail(e.target.value)} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código'}</button>
      </form>
    </AuthLayout>
  )
}
