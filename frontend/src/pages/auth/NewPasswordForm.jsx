import { useState } from 'react'
import { ErrorBox, Field, PasswordInput } from '../../components/ui'
import PasswordChecklist from './PasswordChecklist'
import { passwordOk } from './passwordRules'
import { t } from '../../i18n/index.js'

/** Contraseña nueva dos veces. `email` (si se sabe) ayuda al gestor de contraseñas a guardarla en su cuenta. */
export default function NewPasswordForm({ email, onSave }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!passwordOk(password)) return setError(t('acceso:la-contrasena-no-cumple-los-requisitos'))
    if (password !== confirm) return setError(t('acceso:las-contrasenas-no-coinciden'))
    setBusy(true); setError('')
    try { await onSave(password) } catch (err) { setError(err.message); setBusy(false) }
  }

  return (
    <form onSubmit={submit} noValidate className="stack">
      <ErrorBox error={error} />
      {email && <input type="email" autoComplete="username" value={email} readOnly hidden />}
      <Field label={t('acceso:nueva-contrasena')} htmlFor="password">
        <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordChecklist password={password} />
      </Field>
      <Field label={t('acceso:confirmar-contrasena')} htmlFor="confirm">
        <PasswordInput id="confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <button className="btn btn-primary" disabled={busy}>{busy ? t('acceso:guardando') : t('acceso:guardar-e-iniciar-sesion')}</button>
    </form>
  )
}
