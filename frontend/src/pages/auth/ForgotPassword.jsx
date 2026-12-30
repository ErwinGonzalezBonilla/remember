import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../api/client'
import { ErrorBox, Field, IconInput } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import AuthLayout, { MailLock } from './AuthLayout'
import NewPasswordForm from './NewPasswordForm'
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError(t('acceso:ingresa-un-correo-electronico-valido'))
    run(async () => {
      const r = await post('forgot-password', { email: email.trim() })
      setCode(''); setStep('code')
      setInfo(t('acceso:caduca-en-minutos', { message: r.message, minutes: r.expires_minutes }))
    })
  }

  function checkCode(e) {
    e.preventDefault()
    if (code.length !== 6) return setError(t('acceso:escribe-los-6-numeros-del-codigo'))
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
  const toLogin = <Link to="/login" replace>{t('acceso:volver-al-inicio-de-sesion')}</Link>

  if (step === 'password') {
    return (
      <AuthLayout title={t('acceso:crea-una-nueva-contrasena')} subtitle={t('acceso:al-guardarla-se-cerrara-la-sesion-en')}
        art={<MailLock />} onBack={toEmail} footer={toLogin}>
        <NewPasswordForm email={email.trim()} onSave={savePassword} />
      </AuthLayout>
    )
  }

  if (step === 'code') {
    return (
      <AuthLayout title={t('acceso:escribe-el-codigo')} art={<MailLock />} onBack={toEmail} footer={toLogin}
        subtitle={<><Rich k="acceso:son-los-6-numeros-del-correo-que-hemos" v={{ email: email.trim() }} c={[<strong />]} /></>}>
        <form onSubmit={checkCode} noValidate className="stack">
          {info && <div className="alert alert-ok" role="status">{info}</div>}
          <ErrorBox error={error} />
          <Field label={t('acceso:codigo-de-6-numeros')} htmlFor="code">
            <input id="code" ref={codeRef} className="otp-input" value={code} inputMode="numeric" pattern="[0-9]*"
              autoComplete="one-time-code" maxLength={6} placeholder="000000"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <button className="btn btn-primary" disabled={busy}>{busy ? t('acceso:un-momento') : t('acceso:continuar')}</button>
          <div className="row-between">
            <button type="button" className="btn-text" onClick={toEmail}>{t('acceso:cambiar-el-correo')}</button>
            <button type="button" className="btn-text" onClick={sendCode} disabled={busy}>{t('acceso:enviar-otro-codigo')}</button>
          </div>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={t('acceso:olvidaste-tu-contrasena')} art={<MailLock />} footer={toLogin}
      onBack={() => navigate('/login', { replace: true })}
      subtitle={t('acceso:te-enviaremos-un-codigo-de')}>
      <form onSubmit={sendCode} noValidate className="stack">
        <ErrorBox error={error} />
        <IconInput icon="mail" label={t('acceso:correo-electronico')} id="email" type="email" autoComplete="email" value={email}
          onChange={(e) => setEmail(e.target.value)} />
        <button className="btn btn-primary" disabled={busy}>{busy ? t('acceso:enviando') : t('acceso:enviar-codigo')}</button>
      </form>
    </AuthLayout>
  )
}
