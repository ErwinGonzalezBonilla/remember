import { useEffect, useRef, useState } from 'react'
import { api, mediaUrl } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, PasswordInput, TopBar } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { compressImage, tooBig, uploadFile } from '../../media'
import { t } from '../../i18n/index.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const pad = (n) => String(n).padStart(2, '0')

/** "felixf****@gmail.com": el correo se ve a medias en pantalla. */
export function maskEmail(email = '') {
  const [local, domain] = email.split('@')
  if (!domain) return email
  return `${local.slice(0, Math.min(6, Math.max(1, local.length - 2)))}****@${domain}`
}

/** El último día en que se puede haber nacido para tener `years` años hoy (máximo del campo de cumpleaños). */
export function latestBirth(years) {
  const t = new Date()
  return `${t.getFullYear() - years}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}

/** Hoja para cambiar el correo: correo nuevo + contraseña → código de 6 cifras enviado al correo nuevo. */
export function EmailSheet({ current, onClose, onChanged }) {
  const [step, setStep] = useState('email')   // email | code
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const codeRef = useRef(null)
  useEffect(() => { if (step === 'code') codeRef.current?.focus() }, [step])

  async function sendCode(e) {
    e?.preventDefault()
    if (!EMAIL_RE.test(email)) return setError(t('ajustes:ingresa-un-correo-electronico-valido'))
    if (email.trim().toLowerCase() === current) return setError(t('ajustes:ese-ya-es-tu-correo'))
    if (!password) return setError(t('ajustes:escribe-tu-contrasena-para-confirmar'))
    setBusy(true); setError('')
    try {
      const r = await api('/api/me/email', { method: 'POST', body: { new_email: email.trim(), password }, invalidate: false })
      setInfo(t('ajustes:caduca-en-minutos', { message: r.message, minutes: r.expires_minutes }))
      setStep('code'); setCode('')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  async function confirm(e) {
    e.preventDefault()
    if (code.length !== 6) return setError(t('ajustes:escribe-los-6-numeros-del-codigo'))
    setBusy(true); setError('')
    try {
      onChanged(await api('/api/me/email/confirm', { method: 'POST', body: { code } }))
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <BottomSheet title={t('ajustes:cambiar-el-correo')} onClose={onClose}>
      {step === 'email' ? (
        <form onSubmit={sendCode} noValidate className="stack">
          <p className="muted small">{t('ajustes:te-enviaremos-un-codigo-de')}</p>
          <ErrorBox error={error} />
          <Field label={t('ajustes:correo-nuevo')} htmlFor="ne">
            <input id="ne" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@email.com" />
          </Field>
          <Field label={t('ajustes:tu-contrasena')} htmlFor="npw" hint={t('ajustes:para-confirmar-que-eres-tu')}>
            <PasswordInput id="npw" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="btn btn-primary" disabled={busy}>{busy ? t('ajustes:enviando') : t('ajustes:enviar-codigo')}</button>
        </form>
      ) : (
        <form onSubmit={confirm} noValidate className="stack">
          {info && <div className="alert alert-ok" role="status">{info}</div>}
          <ErrorBox error={error} />
          <Field label={t('ajustes:codigo-de-6-numeros')} htmlFor="ec">
            <input id="ec" ref={codeRef} className="otp-input" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code"
              maxLength={6} value={code} placeholder="000000" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <button className="btn btn-primary" disabled={busy}>{busy ? t('ajustes:comprobando') : t('ajustes:confirmar-correo')}</button>
          <div className="row-between">
            <button type="button" className="btn-text" onClick={() => { setStep('email'); setError(''); setInfo('') }}>{t('ajustes:cambiar-el-correo')}</button>
            <button type="button" className="btn-text" disabled={busy} onClick={sendCode}>{t('ajustes:enviar-otro-codigo')}</button>
          </div>
        </form>
      )}
    </BottomSheet>
  )
}

/** ¿Está libre el @usuario? { available, reason }. Se comprueba al dejar de escribir (el servidor lo vuelve a mirar al guardar). */
export function useUsernameCheck(username, current) {
  const [check, setCheck] = useState(null)
  useEffect(() => {
    if (!username || username === current) return setCheck(null)
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) return setCheck({ available: false, reason: t('ajustes:de-3-a-30-caracteres-letras-numeros') })
    const timer = setTimeout(() => {
      api(`/api/me/username-available?u=${encodeURIComponent(username)}`).then(setCheck).catch(() => setCheck(null))
    }, 400)
    return () => clearTimeout(timer)
  }, [username, current])
  return check
}

/** Ajustes → Datos personales: foto, nombre, apellido, @usuario, correo y cumpleaños. */
export default function PersonalData() {
  const { user, setUser } = useAuth()
  const { data: config } = useApi('/api/auth/config')
  const minAge = config?.min_account_age ?? 18
  const [form, setForm] = useState({
    full_name: user.full_name, last_name: user.last_name || '', username: user.username || '', birth_date: user.birth_date || '',
  })
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setSaved('') }
  const clear = (k) => () => { setForm((f) => ({ ...f, [k]: '' })); setSaved('') }

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const nameCheck = useUsernameCheck(form.username, user.username)

  async function pick(raw) {
    setError(''); setSaved('')
    if (!raw) return
    if (!raw.type.startsWith('image/')) return setError(t('ajustes:elige-una-imagen-jpg-png-webp'))
    const f = await compressImage(raw, 800)
    const big = tooBig(f, 'photo')
    if (big) return setError(big)
    setFile(f)
  }

  async function submit(e) {
    e.preventDefault()
    if (form.full_name.trim().length < 2) return setError(t('ajustes:escribe-tu-nombre-minimo-2-caracteres'))
    if (!/^[a-z0-9_.]{3,30}$/.test(form.username)) return setError(t('ajustes:el-usuario-debe-tener-de-3-a-30'))
    if (nameCheck && !nameCheck.available) return setError(nameCheck.reason || t('ajustes:ese-usuario-no-esta-disponible'))
    if (form.birth_date && form.birth_date > latestBirth(minAge)) return setError(t('ajustes:con-esa-fecha-no-cumplirias-los'))
    setBusy(true); setError('')
    try {
      let updated = await api('/api/me/personal', {
        method: 'PATCH',
        body: { full_name: form.full_name, last_name: form.last_name || null, username: form.username, birth_date: form.birth_date || null },
      })
      if (file) {
        const fd = new FormData()
        fd.append('media_key', await uploadFile(file, 'photo'))
        updated = await api('/api/me/avatar', { method: 'POST', form: fd })
        setFile(null)
      }
      setUser(updated)
      setSaved(t('ajustes:datos-guardados'))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const current = preview || mediaUrl(user.avatar_url)
  const initial = form.full_name.trim().charAt(0).toUpperCase() || '?'

  return (
    <AppShell>
      <TopBar title={t('ajustes:datos-personales')} deco />

      <form onSubmit={submit} noValidate className="stack">
        <div className="profile-photo">
          <label className="avatar-picker round" aria-label={t('ajustes:cambiar-foto-de-perfil')}>
            {current ? <img src={current} alt={t('ajustes:tu-foto-de-perfil')} /> : <span className="avatar-initial">{initial}</span>}
            <span className="avatar-cam"><Icon name="camera" size={18} /></span>
            <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files[0])} />
          </label>
          <label className="btn-text">
            {t('ajustes:cambiar-foto')}
            <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files[0])} />
          </label>
        </div>

        <ErrorBox error={error} />
        {saved && <div className="alert alert-ok" role="status">{saved}</div>}

        <div className="card data-field">
          <span className="set-icon round" aria-hidden="true"><Icon name="user" size={20} /></span>
          <Field label={t('ajustes:nombre')} htmlFor="pd-name">
            <div className="input-wrap">
              <input id="pd-name" value={form.full_name} onChange={set('full_name')} maxLength={120} autoComplete="given-name" required />
              {form.full_name && <button type="button" className="input-icon" onClick={clear('full_name')} aria-label={t('ajustes:borrar-el-nombre')}><Icon name="x" size={18} /></button>}
            </div>
          </Field>
        </div>

        <div className="card data-field">
          <span className="set-icon round" aria-hidden="true"><Icon name="user" size={20} /></span>
          <Field label={<>{t('ajustes:apellido')} <span className="muted">{t('ajustes:opcional')}</span></>} htmlFor="pd-last">
            <div className="input-wrap">
              <input id="pd-last" value={form.last_name} onChange={set('last_name')} maxLength={120} autoComplete="family-name" />
              {form.last_name && <button type="button" className="input-icon" onClick={clear('last_name')} aria-label={t('ajustes:borrar-el-apellido')}><Icon name="x" size={18} /></button>}
            </div>
          </Field>
        </div>

        <div className="card data-field">
          <span className="set-icon round" aria-hidden="true"><Icon name="at" size={20} /></span>
          <Field label={t('ajustes:nombre-de-usuario')} htmlFor="pd-user"
            hint={nameCheck ? (nameCheck.available ? t('ajustes:esta-libre', { username: form.username }) : nameCheck.reason) : t('ajustes:sera-tu-identificador-en-rehomi')}>
            <div className="input-prefix">
              <span>@</span>
              <input id="pd-user" value={form.username} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                aria-invalid={nameCheck ? !nameCheck.available : undefined}
                onChange={(e) => { setForm((f) => ({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })); setSaved('') }} />
              {form.username && <button type="button" className="input-clear" onClick={clear('username')} aria-label={t('ajustes:borrar-el-nombre-de-usuario')}><Icon name="x" size={18} /></button>}
            </div>
          </Field>
        </div>

        <div className="card data-field">
          <span className="set-icon round" aria-hidden="true"><Icon name="mail" size={20} /></span>
          <div className="field">
            <span className="field-label" id="pd-mail-label">{t('ajustes:correo-electronico')}</span>
            <button type="button" className="input-like" aria-labelledby="pd-mail-label pd-mail" onClick={() => setEmailOpen(true)}>
              <span id="pd-mail">{maskEmail(user.email)}</span>
              <Icon name="chevron" size={18} />
            </button>
            <small className="data-note"><Icon name="shield" size={16} /> {t('ajustes:para-cambiar-tu-correo-te-enviaremos')}</small>
          </div>
        </div>

        <div className="card data-field">
          <span className="set-icon round" aria-hidden="true"><Icon name="cake" size={20} /></span>
          <Field label={<>{t('ajustes:fecha-de-cumpleanos')} <span className="muted">{t('ajustes:opcional')}</span></>} htmlFor="pd-birth"
            hint={t('ajustes:la-usaremos-para-recordar-tu')}>
            <input id="pd-birth" type="date" value={form.birth_date} max={latestBirth(minAge)} min="1900-01-01" onChange={set('birth_date')} />
          </Field>
        </div>

        <div className="private-note">
          <Icon name="info" size={20} />
          <span><small>{t('ajustes:manten-tus-datos-actualizados-para')}</small></span>
        </div>

        <button className="btn btn-coral" disabled={busy}>{busy ? t('ajustes:guardando') : t('ajustes:guardar-cambios')}</button>
      </form>

      {emailOpen && (
        <EmailSheet current={user.email} onClose={() => setEmailOpen(false)}
          onChanged={(u) => { setUser(u); setEmailOpen(false); setSaved(t('ajustes:listo-tu-correo-es-ahora-hemos-avisado', { email: u.email })) }} />
      )}
    </AppShell>
  )
}
