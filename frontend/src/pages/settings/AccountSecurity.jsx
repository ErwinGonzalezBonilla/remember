import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, PasswordInput, Spinner, TopBar } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { formatDate } from '../../dates'
import { useApi } from '../../hooks'
import PasswordChecklist from '../auth/PasswordChecklist'
import { passwordOk } from '../auth/passwordRules'
import { Fold, Switch } from './settingsKit'

const PETROL = '#0F4C5C'

/** "Ahora", "Hace 5 min", "Hoy · 09:12", "27 nov 2026 · 18:40" */
function lastUsedText(iso) {
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d) / 60000)
  if (mins < 5) return 'Ahora'
  if (mins < 60) return `Hace ${mins} min`
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return `Hoy · ${time}`
  return `${formatDate(d, { year: d.getFullYear() !== today.getFullYear() })} · ${time}`
}

function ChangePassword() {
  const { replaceToken } = useAuth()
  const [pw, setPw] = useState({ current: '', next: '', repeat: '' })
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => { setPw({ ...pw, [k]: e.target.value }); setMsg('') }

  async function submit(e) {
    e.preventDefault()
    setErr(''); setMsg('')
    if (!pw.current) return setErr('Escribe tu contraseña actual.')
    if (!passwordOk(pw.next)) return setErr('La nueva contraseña no cumple los requisitos.')
    if (pw.next !== pw.repeat) return setErr('Las dos contraseñas nuevas no coinciden.')
    setBusy(true)
    try {
      const r = await api('/api/me/password', { method: 'POST', body: { current_password: pw.current, new_password: pw.next } })
      replaceToken(r.access_token)
      setPw({ current: '', next: '', repeat: '' })
      setMsg(r.message)
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit} noValidate className="stack">
      <ErrorBox error={err} />
      {msg && <div className="alert alert-ok" role="status">{msg}</div>}
      <Field label="Contraseña actual" htmlFor="sp-cur">
        <PasswordInput id="sp-cur" value={pw.current} onChange={set('current')} placeholder="Ingresa tu contraseña actual" />
      </Field>
      <Field label="Nueva contraseña" htmlFor="sp-new">
        <PasswordInput id="sp-new" autoComplete="new-password" value={pw.next} onChange={set('next')} placeholder="Crea una nueva contraseña" />
        <PasswordChecklist password={pw.next} />
      </Field>
      <Field label="Confirmar nueva contraseña" htmlFor="sp-rep">
        <PasswordInput id="sp-rep" autoComplete="new-password" value={pw.repeat} onChange={set('repeat')} placeholder="Repite la nueva contraseña" />
      </Field>
      <button className="btn btn-coral" disabled={busy}>{busy ? 'Guardando…' : 'Actualizar contraseña'}</button>
      <p className="muted small">Al cambiarla se cerrará la sesión en tus otros dispositivos.</p>
    </form>
  )
}

/** Los 8 códigos de recuperación: se ven una sola vez. Copiar y descargar en .txt. */
function RecoveryCodes({ codes, onDone }) {
  const [copied, setCopied] = useState(false)
  const text = `Rehomi · códigos de recuperación\nCada código sirve una sola vez.\n\n${codes.join('\n')}\n`
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'rehomi-codigos-de-recuperacion.txt' })
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true) } catch { /* sin portapapeles */ }
  }
  return (
    <div className="stack">
      <p className="muted small">
        Guárdalos en un lugar seguro. Si pierdes el móvil, podrás entrar con uno de ellos. <strong>Cada código sirve una sola vez y no los volverás a ver.</strong>
      </p>
      <ol className="recovery-codes" aria-label="Códigos de recuperación">
        {codes.map((c) => <li key={c}><code>{c}</code></li>)}
      </ol>
      <div className="row-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={download}><Icon name="download" size={18} /> Descargar</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={18} /> {copied ? 'Copiados' : 'Copiar'}</button>
      </div>
      <button type="button" className="btn btn-primary" onClick={onDone}>Ya los he guardado</button>
    </div>
  )
}

/** Activar: QR (o la clave para escribirla) + el primer código → códigos de recuperación. */
function EnableSheet({ onClose, onEnabled }) {
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const input = useRef(null)

  useEffect(() => {
    api('/api/me/2fa/setup', { method: 'POST', invalidate: false }).then(setSetup).catch((e) => setErr(e.message))
  }, [])

  async function enable(e) {
    e.preventDefault()
    if (code.length !== 6) return setErr('Escribe los 6 números que ves en la app.')
    setBusy(true); setErr('')
    try {
      const r = await api('/api/me/2fa/enable', { method: 'POST', body: { code } })
      setCodes(r.recovery_codes)
      onEnabled(r.user)
    } catch (e2) { setErr(e2.message); setCode(''); input.current?.focus() } finally { setBusy(false) }
  }

  if (codes) {
    return (
      <BottomSheet title="Tus códigos de recuperación" onClose={onClose}>
        <div className="alert alert-ok" role="status">Verificación en dos pasos activada.</div>
        <RecoveryCodes codes={codes} onDone={onClose} />
      </BottomSheet>
    )
  }

  const keyText = setup?.secret.replace(/(.{4})/g, '$1 ').trim()
  return (
    <BottomSheet title="Activar la verificación en dos pasos" onClose={onClose}>
      <ErrorBox error={err} />
      {!setup ? (!err && <Spinner />) : (
        <form onSubmit={enable} noValidate className="stack">
          <ol className="steps-list">
            <li>Instala una app de autenticación, como <strong>Google Authenticator</strong> o <strong>Authy</strong>.</li>
            <li>En la app, añade una cuenta y escanea este código.</li>
          </ol>
          <div className="qr-box">
            <QRCodeSVG value={setup.otpauth_uri} size={200} level="M" fgColor={PETROL} bgColor="#ffffff" marginSize={2}
              title="Código QR para tu app de autenticación" />
          </div>
          <button type="button" className="btn-text" aria-expanded={showKey} onClick={() => setShowKey(!showKey)}>
            {showKey ? 'Ocultar la clave' : '¿No puedes escanearlo? Escribe la clave'}
          </button>
          {showKey && <p className="key-text"><code>{keyText}</code></p>}
          <Field label="3. Escribe el código de 6 números que muestra la app" htmlFor="tf-code">
            <input id="tf-code" ref={input} className="otp-input" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code"
              maxLength={6} value={code} placeholder="000000" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Comprobando…' : 'Activar'}</button>
        </form>
      )}
    </BottomSheet>
  )
}

/** Desactivar o generar códigos nuevos: piden la contraseña. */
function PasswordSheet({ title, text, action, danger, onClose, onConfirm }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  async function submit(e) {
    e.preventDefault()
    if (!password) return setErr('Escribe tu contraseña.')
    setBusy(true); setErr('')
    try { setResult(await onConfirm(password)) } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  return (
    <BottomSheet title={title} onClose={onClose}>
      {result?.recovery_codes ? <RecoveryCodes codes={result.recovery_codes} onDone={onClose} /> : (
        <form onSubmit={submit} noValidate className="stack">
          <p className="muted small">{text}</p>
          <ErrorBox error={err} />
          <Field label="Tu contraseña" htmlFor="ps-pw"><PasswordInput id="ps-pw" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <button className={`btn ${danger ? 'btn-ghost danger' : 'btn-primary'}`} disabled={busy}>{busy ? 'Un momento…' : action}</button>
        </form>
      )}
    </BottomSheet>
  )
}

function TwoFactor() {
  const { user, setUser } = useAuth()
  const { data: info, reload } = useApi('/api/me/security')
  const [sheet, setSheet] = useState(null)   // enable | disable | codes
  const on = user.two_factor_enabled
  const close = () => { setSheet(null); reload() }
  return (
    <>
      <div className="set-row">
        <span className="set-icon round" aria-hidden="true"><Icon name="shield" size={22} /></span>
        <span className="set-text">
          <strong id="tf-label">Verificación en dos pasos</strong>
          <small id="tf-help">{on ? `Activada. Al entrar te pediremos el código de tu app.${info ? ` Te quedan ${info.recovery_codes_left} códigos de recuperación.` : ''}`
            : 'Añade una capa extra de seguridad.'}</small>
        </span>
        <Switch checked={on} labelledBy="tf-label" describedBy="tf-help" onChange={() => setSheet(on ? 'disable' : 'enable')} />
      </div>
      {on && (
        <div className="set-sub">
          <button type="button" className="btn-text" onClick={() => setSheet('codes')}>Generar códigos de recuperación nuevos</button>
        </div>
      )}
      {sheet === 'enable' && <EnableSheet onClose={close} onEnabled={setUser} />}
      {sheet === 'disable' && (
        <PasswordSheet title="Desactivar la verificación en dos pasos" action="Desactivar" danger
          text="Tu cuenta quedará protegida solo con la contraseña. Tus códigos de recuperación dejarán de valer."
          onClose={close} onConfirm={async (password) => { setUser(await api('/api/me/2fa/disable', { method: 'POST', body: { password } })); close() }} />
      )}
      {sheet === 'codes' && (
        <PasswordSheet title="Códigos de recuperación nuevos" action="Generar códigos nuevos"
          text="Los códigos que tenías dejarán de valer."
          onClose={close} onConfirm={(password) => api('/api/me/2fa/recovery-codes', { method: 'POST', body: { password } })} />
      )}
    </>
  )
}

function Sessions() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const { data: sessions, setData, error, loading, reload } = useApi('/api/me/sessions')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  async function close(s) {
    setErr(''); setMsg('')
    if (s.current) {
      if (!confirm('Vas a cerrar la sesión en este dispositivo. ¿Continuar?')) return
    }
    try {
      await api(`/api/me/sessions/${s.id}`, { method: 'DELETE', invalidate: false })
      if (s.current) { logout(); navigate('/login', { replace: true }); return }
      setData((list) => list.filter((x) => x.id !== s.id))
      setMsg(`Sesión cerrada en ${s.device}.`)
    } catch (e) { setErr(e.message) }
  }

  async function closeOthers() {
    setErr(''); setMsg('')
    try {
      const r = await api('/api/me/sessions/close-others', { method: 'POST', invalidate: false })
      setMsg(r.message)
      reload()
    } catch (e) { setErr(e.message) }
  }

  if (loading) return <Spinner />
  const others = (sessions || []).filter((s) => !s.current).length
  return (
    <div className="stack">
      <ErrorBox error={err || error} />
      {msg && <div className="alert alert-ok" role="status">{msg}</div>}
      <table className="sessions-table">
        <caption className="sr-only">Dispositivos con la sesión iniciada</caption>
        <thead className="sr-only"><tr><th scope="col">Dispositivo</th><th scope="col">Último uso</th><th scope="col">Acción</th></tr></thead>
        <tbody>
          {(sessions || []).map((s) => (
            <tr key={s.id}>
              <th scope="row">
                <span className="session-device">
                  <Icon name={/iphone|android|ipad/i.test(s.device || '') ? 'phone' : 'laptop'} size={20} />
                  <span>
                    <strong>{s.device || 'Dispositivo'}</strong>
                    {s.current && <span className="set-badge small">Este dispositivo</span>}
                    {s.city && <small>{s.city}</small>}
                  </span>
                </span>
              </th>
              <td><small>{lastUsedText(s.last_used_at)}</small></td>
              <td><button type="button" className="btn-text danger" onClick={() => close(s)}
                aria-label={`Cerrar sesión en ${s.device}${s.current ? ' (este dispositivo)' : ''}`}>Cerrar sesión</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {others > 0 && <button type="button" className="btn btn-ghost" onClick={closeOthers}>Cerrar todas las demás</button>}
    </div>
  )
}

function Recovery() {
  const { user } = useAuth()
  return (
    <div className="stack recovery-help">
      <div>
        <strong><Icon name="mail" size={18} /> Si olvidas tu contraseña</strong>
        <p className="muted small">
          En la pantalla de inicio de sesión toca <b>«¿Olvidaste tu contraseña?»</b>. Te enviaremos a <b>{user.email}</b> un código de
          6 dígitos para crear una nueva; sirve una sola vez y caduca en 15 minutos. Al cambiarla se cierran todas tus sesiones.
        </p>
      </div>
      <div>
        <strong><Icon name="key" size={18} /> Si tienes la verificación en dos pasos y pierdes el móvil</strong>
        <p className="muted small">
          {user.two_factor_enabled
            ? 'Entra con uno de tus 8 códigos de recuperación (cada uno sirve una vez) y, desde aquí, genera códigos nuevos o vuelve a activar la verificación en el móvil nuevo.'
            : 'Cuando la actives, guarda los 8 códigos de recuperación: te permitirán entrar sin el móvil.'}
        </p>
      </div>
      <p className="muted small">¿Tu correo ya no es el mismo? Cámbialo en <Link to="/ajustes/datos">Datos personales</Link> para no perder el acceso.</p>
    </div>
  )
}

/** Ajustes → Seguridad de la cuenta. */
export default function AccountSecurity() {
  return (
    <AppShell>
      <TopBar title="Seguridad de la cuenta" deco />
      <div className="card set-list">
        <Fold icon="lock" title="Cambiar contraseña" subtitle="Actualiza la contraseña de tu cuenta." defaultOpen>
          <ChangePassword />
        </Fold>
      </div>
      <div className="card set-list">
        <TwoFactor />
        <Fold icon="phone" title="Dispositivos y sesiones" subtitle="Revisa dónde has iniciado sesión y cierra el acceso si no lo reconoces.">
          <Sessions />
        </Fold>
        <Fold icon="key" title="Recuperar tu cuenta" subtitle="Opciones para restablecer el acceso si olvidas tu contraseña.">
          <Recovery />
        </Fold>
      </div>
      <div className="private-note">
        <Icon name="shield" size={20} />
        <span><strong>Mantén tu cuenta segura y tus recuerdos protegidos.</strong></span>
      </div>
    </AppShell>
  )
}
