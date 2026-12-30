import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, PasswordInput, Spinner, TopBar } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { formatDate, capital } from '../../dates'
import { useApi } from '../../hooks'
import PasswordChecklist from '../auth/PasswordChecklist'
import { passwordOk } from '../auth/passwordRules'
import { Fold, Switch } from './settingsKit'
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

const PETROL = '#00777B'

/** "Ahora", "Hace 5 min", "Hoy · 09:12", "27 nov 2026 · 18:40" */
function lastUsedText(iso) {
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d) / 60000)
  if (mins < 5) return t('ajustes:ahora')
  if (mins < 60) return capital(t('comun:hace-min', { n: mins }))
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return t('ajustes:hoy-2', { time })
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
    if (!pw.current) return setErr(t('ajustes:escribe-tu-contrasena-actual'))
    if (!passwordOk(pw.next)) return setErr(t('ajustes:la-nueva-contrasena-no-cumple-los'))
    if (pw.next !== pw.repeat) return setErr(t('ajustes:las-dos-contrasenas-nuevas-no'))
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
      <Field label={t('ajustes:contrasena-actual')} htmlFor="sp-cur">
        <PasswordInput id="sp-cur" value={pw.current} onChange={set('current')} placeholder={t('ajustes:ingresa-tu-contrasena-actual')} />
      </Field>
      <Field label={t('ajustes:nueva-contrasena')} htmlFor="sp-new">
        <PasswordInput id="sp-new" autoComplete="new-password" value={pw.next} onChange={set('next')} placeholder={t('ajustes:crea-una-nueva-contrasena')} />
        <PasswordChecklist password={pw.next} />
      </Field>
      <Field label={t('ajustes:confirmar-nueva-contrasena')} htmlFor="sp-rep">
        <PasswordInput id="sp-rep" autoComplete="new-password" value={pw.repeat} onChange={set('repeat')} placeholder={t('ajustes:repite-la-nueva-contrasena')} />
      </Field>
      <button className="btn btn-coral" disabled={busy}>{busy ? t('ajustes:guardando') : t('ajustes:actualizar-contrasena')}</button>
      <p className="muted small">{t('ajustes:al-cambiarla-se-cerrara-la-sesion-en')}</p>
    </form>
  )
}

/** Los 8 códigos de recuperación: se ven una sola vez. Copiar y descargar en .txt. */
function RecoveryCodes({ codes, onDone }) {
  const [copied, setCopied] = useState(false)
  const text = t('ajustes:archivo-codigos', { codes: codes.join('\n') })
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: t('ajustes:nombre-archivo-codigos') })
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true) } catch { /* sin portapapeles */ }
  }
  return (
    <div className="stack">
      <p className="muted small">
        <Rich k="ajustes:guardalos-en-un-lugar-seguro-si" c={[<strong />]} />
      </p>
      <ol className="recovery-codes" aria-label={t('ajustes:codigos-de-recuperacion')}>
        {codes.map((c) => <li key={c}><code>{c}</code></li>)}
      </ol>
      <div className="row-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={download}><Icon name="download" size={18} /> {t('ajustes:descargar')}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={18} /> {copied ? t('ajustes:copiados') : t('ajustes:copiar')}</button>
      </div>
      <button type="button" className="btn btn-primary" onClick={onDone}>{t('ajustes:ya-los-he-guardado')}</button>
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
    if (code.length !== 6) return setErr(t('ajustes:escribe-los-6-numeros-que-ves-en-la'))
    setBusy(true); setErr('')
    try {
      const r = await api('/api/me/2fa/enable', { method: 'POST', body: { code } })
      setCodes(r.recovery_codes)
      onEnabled(r.user)
    } catch (e2) { setErr(e2.message); setCode(''); input.current?.focus() } finally { setBusy(false) }
  }

  if (codes) {
    return (
      <BottomSheet title={t('ajustes:tus-codigos-de-recuperacion')} onClose={onClose}>
        <div className="alert alert-ok" role="status">{t('ajustes:verificacion-en-dos-pasos-activada-2')}</div>
        <RecoveryCodes codes={codes} onDone={onClose} />
      </BottomSheet>
    )
  }

  const keyText = setup?.secret.replace(/(.{4})/g, '$1 ').trim()
  return (
    <BottomSheet title={t('ajustes:activar-la-verificacion-en-dos-pasos')} onClose={onClose}>
      <ErrorBox error={err} />
      {!setup ? (!err && <Spinner />) : (
        <form onSubmit={enable} noValidate className="stack">
          <ol className="steps-list">
            <li><Rich k="ajustes:instala-una-app-de-autenticacion-como" c={[<strong />, <strong />]} /></li>
            <li>{t('ajustes:en-la-app-anade-una-cuenta-y-escanea')}</li>
          </ol>
          <div className="qr-box">
            <QRCodeSVG value={setup.otpauth_uri} size={200} level="M" fgColor={PETROL} bgColor="#ffffff" marginSize={2}
              title={t('ajustes:codigo-qr-para-tu-app-de-autenticacion')} />
          </div>
          <button type="button" className="btn-text" aria-expanded={showKey} onClick={() => setShowKey(!showKey)}>
            {showKey ? t('ajustes:ocultar-la-clave') : t('ajustes:no-puedes-escanearlo-escribe-la-clave')}
          </button>
          {showKey && <p className="key-text"><code>{keyText}</code></p>}
          <Field label={t('ajustes:3-escribe-el-codigo-de-6-numeros-que')} htmlFor="tf-code">
            <input id="tf-code" ref={input} className="otp-input" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code"
              maxLength={6} value={code} placeholder="000000" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <button className="btn btn-primary" disabled={busy}>{busy ? t('ajustes:comprobando') : t('ajustes:activar')}</button>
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
    if (!password) return setErr(t('ajustes:escribe-tu-contrasena'))
    setBusy(true); setErr('')
    try { setResult(await onConfirm(password)) } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  return (
    <BottomSheet title={title} onClose={onClose}>
      {result?.recovery_codes ? <RecoveryCodes codes={result.recovery_codes} onDone={onClose} /> : (
        <form onSubmit={submit} noValidate className="stack">
          <p className="muted small">{text}</p>
          <ErrorBox error={err} />
          <Field label={t('ajustes:tu-contrasena')} htmlFor="ps-pw"><PasswordInput id="ps-pw" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <button className={`btn ${danger ? 'btn-ghost danger' : 'btn-primary'}`} disabled={busy}>{busy ? t('ajustes:un-momento') : action}</button>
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
          <strong id="tf-label">{t('ajustes:verificacion-en-dos-pasos')}</strong>
          <small id="tf-help">{on ? [t('ajustes:activada-al-entrar-te-pediremos-el'), info && t('ajustes:codigos-restantes', { count: info.recovery_codes_left })].filter(Boolean).join(' ')
            : t('ajustes:anade-una-capa-extra-de-seguridad')}</small>
        </span>
        <Switch checked={on} labelledBy="tf-label" describedBy="tf-help" onChange={() => setSheet(on ? 'disable' : 'enable')} />
      </div>
      {on && (
        <div className="set-sub">
          <button type="button" className="btn-text" onClick={() => setSheet('codes')}>{t('ajustes:generar-codigos-de-recuperacion-nuevos')}</button>
        </div>
      )}
      {sheet === 'enable' && <EnableSheet onClose={close} onEnabled={setUser} />}
      {sheet === 'disable' && (
        <PasswordSheet title={t('ajustes:desactivar-la-verificacion-en-dos')} action={t('ajustes:desactivar')} danger
          text={t('ajustes:tu-cuenta-quedara-protegida-solo-con')}
          onClose={close} onConfirm={async (password) => { setUser(await api('/api/me/2fa/disable', { method: 'POST', body: { password } })); close() }} />
      )}
      {sheet === 'codes' && (
        <PasswordSheet title={t('ajustes:codigos-de-recuperacion-nuevos')} action={t('ajustes:generar-codigos-nuevos')}
          text={t('ajustes:los-codigos-que-tenias-dejaran-de')}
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
      if (!confirm(t('ajustes:vas-a-cerrar-la-sesion-en-este'))) return
    }
    try {
      await api(`/api/me/sessions/${s.id}`, { method: 'DELETE', invalidate: false })
      if (s.current) { logout(); navigate('/login', { replace: true }); return }
      setData((list) => list.filter((x) => x.id !== s.id))
      setMsg(t('ajustes:sesion-cerrada-en', { device: s.device }))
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
        <caption className="sr-only">{t('ajustes:dispositivos-con-la-sesion-iniciada')}</caption>
        <thead className="sr-only"><tr><th scope="col">{t('ajustes:dispositivo')}</th><th scope="col">{t('ajustes:ultimo-uso')}</th><th scope="col">{t('ajustes:accion')}</th></tr></thead>
        <tbody>
          {(sessions || []).map((s) => (
            <tr key={s.id}>
              <th scope="row">
                <span className="session-device">
                  <Icon name={/iphone|android|ipad/i.test(s.device || '') ? 'phone' : 'laptop'} size={20} />
                  <span>
                    <strong>{s.device || t('ajustes:dispositivo')}</strong>
                    {s.current && <span className="set-badge small">{t('ajustes:este-dispositivo')}</span>}
                    {s.city && <small>{s.city}</small>}
                  </span>
                </span>
              </th>
              <td><small>{lastUsedText(s.last_used_at)}</small></td>
              <td><button type="button" className="btn-text danger" onClick={() => close(s)}
                aria-label={s.current ? t('ajustes:cerrar-sesion-en-este-dispositivo', { device: s.device }) : t('ajustes:cerrar-sesion-en', { device: s.device })}>{t('ajustes:cerrar-sesion')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {others > 0 && <button type="button" className="btn btn-ghost" onClick={closeOthers}>{t('ajustes:cerrar-todas-las-demas')}</button>}
    </div>
  )
}

function Recovery() {
  const { user } = useAuth()
  return (
    <div className="stack recovery-help">
      <div>
        <strong><Icon name="mail" size={18} /> {t('ajustes:si-olvidas-tu-contrasena')}</strong>
        <p className="muted small">
          <Rich k="ajustes:en-la-pantalla-de-inicio-de-sesion" v={{ email: user.email }} c={[<b />, <b />]} />
        </p>
      </div>
      <div>
        <strong><Icon name="key" size={18} /> {t('ajustes:si-tienes-la-verificacion-en-dos-pasos')}</strong>
        <p className="muted small">
          {user.two_factor_enabled
            ? t('ajustes:entra-con-uno-de-tus-8-codigos-de')
            : t('ajustes:cuando-la-actives-guarda-los-8-codigos')}
        </p>
      </div>
      <p className="muted small"><Rich k="ajustes:tu-correo-ya-no-es-el-mismo-cambialo" c={[<Link to="/ajustes/datos" />]} /></p>
    </div>
  )
}

/** Ajustes → Seguridad de la cuenta. */
export default function AccountSecurity() {
  return (
    <AppShell>
      <TopBar title={t('ajustes:seguridad-de-la-cuenta')} deco />
      <div className="card set-list">
        <Fold icon="lock" title={t('ajustes:cambiar-contrasena')} subtitle={t('ajustes:actualiza-la-contrasena-de-tu-cuenta')} defaultOpen>
          <ChangePassword />
        </Fold>
      </div>
      <div className="card set-list">
        <TwoFactor />
        <Fold icon="phone" title={t('ajustes:dispositivos-y-sesiones')} subtitle={t('ajustes:revisa-donde-has-iniciado-sesion-y')}>
          <Sessions />
        </Fold>
        <Fold icon="key" title={t('ajustes:recuperar-tu-cuenta')} subtitle={t('ajustes:opciones-para-restablecer-el-acceso-si')}>
          <Recovery />
        </Fold>
      </div>
      <div className="private-note">
        <Icon name="shield" size={20} />
        <span><strong>{t('ajustes:manten-tu-cuenta-segura-y-tus')}</strong></span>
      </div>
    </AppShell>
  )
}
