import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, mediaUrl } from '../../api/client'
import Icon from '../../components/Icon'
import { Chest } from '../../components/Illustrations'
import { ErrorBox, Field, PasswordInput } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { compressImage, progressText, tooBig, uploadFile, videoPoster } from '../../media'
import PasswordChecklist from '../auth/PasswordChecklist'
import { passwordOk } from '../auth/passwordRules'
import { EmailSheet, latestBirth, useUsernameCheck } from '../settings/PersonalData'
import { ageOn, todayIso } from './flow'
import { Cta, Head, Info, Optional } from './obKit'
import { MissingFileError, syncDraft } from './syncDraft'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** La edad mínima (MIN_ACCOUNT_AGE) llega del servidor, que la vuelve a comprobar. No se afirma ninguna en pantalla. */
function useMinAge() {
  const { data: rules } = useApi('/api/auth/config')
  return rules?.min_account_age ?? 18
}

/* ---------- 9. Verificación de edad (no se puede omitir) ---------- */
export function AgeStep({ title, draft, update, onNext }) {
  const minAge = useMinAge()
  const [error, setError] = useState('')
  const birth = draft.birth || ''
  const valid = birth >= '1900-01-01' && birth <= todayIso()
  const tooYoung = valid && ageOn(birth) < minAge

  function submit(e) {
    e.preventDefault()
    if (!birth) return setError('Escribe tu fecha de nacimiento.')
    if (!valid) return setError('Revisa tu fecha de nacimiento.')
    if (tooYoung) return
    onNext()
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon="shield"
        sub="Rehomi es una aplicación para personas adultas que desean conservar y compartir sus recuerdos.">
        Verificación de edad
      </Head>
      <ErrorBox error={error} />
      <Field label="¿Cuál es tu fecha de nacimiento?" htmlFor="ob-birth">
        <input id="ob-birth" type="date" value={birth} max={todayIso()} min="1900-01-01" autoComplete="bday"
          aria-describedby="ob-birth-info" aria-invalid={tooYoung || undefined}
          onChange={(e) => { update({ birth: e.target.value }); setError('') }} />
      </Field>
      {tooYoung ? (
        <div className="ob-young" role="alert" id="ob-birth-info">
          <Icon name="heart" size={22} />
          <div>
            <strong>Todavía es pronto para tener tu cuenta</strong>
            <p>Con esa fecha aún no cumples los requisitos de edad para crear una cuenta. Si alguien de tu familia quiere guardar
              tus recuerdos, puede crear tu cofre desde su cuenta e invitarte a abrirlo cuando llegue el momento.</p>
          </div>
        </div>
      ) : (
        <Info id="ob-birth-info">Esta información nos permite confirmar que cumples los requisitos de edad de tu país para crear una cuenta.</Info>
      )}
      <Cta type="submit" disabled={tooYoung}>Continuar</Cta>
      <p className="ob-legal">Al continuar, declaras que esta es tu fecha de nacimiento.</p>
    </form>
  )
}

/* ---------- 10. Configura tu cuenta ---------- */
export function AccountStep({ title, draft, update }) {
  const { register } = useAuth()
  const [password, setPassword] = useState('')   // solo aquí: nunca va al borrador
  const [error, setError] = useState('')
  const [exists, setExists] = useState(false)
  const [busy, setBusy] = useState(false)
  const email = draft.email || ''

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    if (!EMAIL_RE.test(email)) return setError('Escribe un correo electrónico válido.')
    if (!passwordOk(password)) return setError('La contraseña debe tener al menos 8 caracteres, con letras y números.')
    setBusy(true); setError(''); setExists(false)
    try {
      await register({ email, password, birth_date: draft.birth, accept_terms: true })
      // Con la sesión iniciada la app pasa sola a /bienvenida, que sube el borrador
    } catch (err) {
      setError(err.message)
      setExists(err.status === 409)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon="mail" sub="Crea tu cuenta para guardar tus recuerdos de forma segura y sincronizada.">Configura tu cuenta</Head>
      <ErrorBox error={error} />
      {exists && <Link to="/login" state={draft.next ? { from: draft.next } : undefined} className="ob-link">Entrar con esa cuenta</Link>}
      <Field label="Correo electrónico" htmlFor="ob-email">
        <input id="ob-email" type="email" autoComplete="email" inputMode="email" value={email} placeholder="nombre@email.com"
          onChange={(e) => update({ email: e.target.value.trim() })} />
      </Field>
      <Field label="Contraseña" htmlFor="ob-pw">
        <PasswordInput id="ob-pw" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordChecklist password={password} />
      </Field>
      <Cta type="submit" disabled={busy} arrow={!busy}>{busy ? 'Creando tu cuenta…' : 'Crear mi cuenta'}</Cta>
      <p className="ob-legal">
        Al crear tu cuenta, aceptas nuestros <Link to="/terminos">Términos de uso</Link> y
        la <Link to="/privacidad">Política de privacidad</Link>.
      </p>
    </form>
  )
}

/* ---------- La cuenta ya se creó en este móvil, pero no hay sesión ---------- */
export function ResumeStep({ title, draft, onStartOver }) {
  return (
    <div className="ob-form ob-center">
      <Chest className="ob-illus" />
      <Head title={title} sub="Entra con tu correo y tu contraseña para terminar. Lo que elegiste sigue guardado en este dispositivo.">
        Tu cuenta ya está creada
      </Head>
      <Link to="/login" className="btn btn-primary ob-cta">Entrar <Icon name="chevron" size={18} /></Link>
      <button type="button" className="ob-link" onClick={() => {
        if (!draft.person?.name || confirm('Se borrará de este dispositivo lo que aún no se haya guardado en la otra cuenta. ¿Empezar de nuevo?')) onStartOver()
      }}>Crear otra cuenta</button>
    </div>
  )
}

/* ---------- Subir el borrador: la persona y, si lo hay, el primer recuerdo ---------- */
export function SyncStep({ title, draft, update, file, setFile, getDraft, onNext, onChange }) {
  const [progress, setProgress] = useState({ phase: 'person' })
  const [error, setError] = useState(null)
  const running = useRef(false)
  const name = (draft.person?.name || '').trim().split(' ')[0]
  const withMemory = Boolean(draft.memory?.confirmed)

  async function run() {
    if (running.current) return   // StrictMode y dobles toques: una sola vez
    running.current = true
    setError(null)
    try {
      await syncDraft({ state: getDraft(), file, api, uploadFile, videoPoster, save: update, onProgress: setProgress })
      setFile(null)
      onNext()
    } catch (e) {
      setError(e)
    } finally {
      running.current = false
    }
  }
  useEffect(() => { run() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function withoutMemory() {
    if (!confirm('El recuerdo que elegiste no se guardará y se quitará de este dispositivo. ¿Continuar sin él?')) return
    setFile(null)
    update({ memory: null })
    run()
  }

  const { phase, pct, retrying } = progress
  const text = retrying ? 'La conexión va lenta. Lo intentamos otra vez…'
    : phase === 'upload' ? progressText(draft.memory?.kind || 'photo', pct)
      : phase === 'memory' ? 'Guardando tu primer recuerdo…' : `Creando el cofre de ${name}…`
  const value = phase === 'person' ? 10 : phase === 'upload' ? 20 + (pct || 0) * 0.7 : 95
  const memoryFailed = withMemory && Boolean(draft.personId)

  return (
    <div className="ob-form ob-center">
      <Chest className="ob-illus" />
      <Head title={title} sub={error ? 'Tu cuenta ya está creada y lo que elegiste sigue guardado en este dispositivo.' : 'No cierres la app: es solo un momento.'}>
        {error ? 'No hemos podido terminar de guardar' : `Preparando el cofre de ${name}`}
      </Head>
      {error ? (
        <>
          <ErrorBox error={error.message} />
          {!(error instanceof MissingFileError) && <Cta onClick={run} arrow={false}>Reintentar</Cta>}
          {memoryFailed && <button type="button" className="btn btn-ghost ob-cta" onClick={onChange}>Elegir otro recuerdo</button>}
          {memoryFailed && <button type="button" className="ob-link" onClick={withoutMemory}>Continuar sin este recuerdo</button>}
        </>
      ) : (
        <>
          <div className="ob-progress is-big" role="progressbar" aria-label="Guardando" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
            <span style={{ width: `${value}%` }} />
          </div>
          <p className="ob-text" role="status">{text}</p>
        </>
      )}
    </div>
  )
}

/* ---------- 11. Completa tus datos personales ---------- */
export function ProfileStep({ title, draft, finish, invited }) {
  const { user, setUser } = useAuth()
  const minAge = useMinAge()
  const [form, setForm] = useState({
    full_name: user.full_name, username: user.username || '', birth_date: user.birth_date || '', bio: user.bio || '',
  })
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const check = useUsernameCheck(form.username, user.username)
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setError('') }
  const name = (draft.person?.name || '').trim().split(' ')[0]

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function pick(raw) {
    setError('')
    if (!raw) return
    if (!raw.type.startsWith('image/')) return setError('Elige una imagen (JPG, PNG, WEBP…).')
    const f = await compressImage(raw, 800)
    const big = tooBig(f, 'photo')
    if (big) return setError(big)
    setFile(f)
  }

  async function run(fn) {
    setBusy(true); setError('')
    try { await fn(); await finish() } catch (err) {
      setError(err.message); setBusy(false); window.scrollTo(0, 0)
    }
  }

  function submit(e) {
    e.preventDefault()
    const fail = (m) => { setError(m); window.scrollTo(0, 0) }
    if (form.full_name.trim().length < 2) return fail('Escribe tu nombre (mínimo 2 caracteres).')
    if (!/^[a-z0-9_.]{3,30}$/.test(form.username)) return fail('El @usuario debe tener de 3 a 30 caracteres: letras, números, punto o guion bajo.')
    if (check && !check.available) return fail(check.reason || 'Ese @usuario no está disponible.')
    if (form.birth_date && form.birth_date > latestBirth(minAge)) return fail('Con esa fecha no cumplirías los requisitos de edad para tener una cuenta.')
    run(async () => {
      if (file) {
        const fd = new FormData()
        fd.append('media_key', await uploadFile(file, 'photo'))
        await api('/api/me/avatar', { method: 'POST', form: fd })
        setFile(null)
      }
      await api('/api/me', { method: 'PATCH', body: { ...form, birth_date: form.birth_date || null, bio: form.bio.trim() || null } })
    })
  }

  const photo = preview || mediaUrl(user.avatar_url)
  return (
    <>
      <div className="ob-top">
        <span /><span />
        <button type="button" className="ob-skip" disabled={busy} onClick={() => run(async () => {})}>Omitir</button>
      </div>
      <form onSubmit={submit} noValidate className="ob-form">
        <Head title={title}>Completa tus datos personales</Head>
        <div className="profile-photo">
          <label className="avatar-picker round">
            {photo ? <img src={photo} alt="Tu foto de perfil" /> : <span className="avatar-initial">{form.full_name.trim().charAt(0).toUpperCase() || '?'}</span>}
            <span className="avatar-cam"><Icon name="camera" size={18} /></span>
            <input type="file" accept="image/*" className="sr-only" aria-label="Elegir tu foto de perfil" onChange={(e) => pick(e.target.files[0])} />
          </label>
        </div>
        <ErrorBox error={error} />
        <Field label="Nombre" htmlFor="ob-name" hint="Así te verán las personas con las que te conectes.">
          <input id="ob-name" autoComplete="name" value={form.full_name} maxLength={120} onChange={set('full_name')} />
        </Field>
        <Field label="Usuario" htmlFor="ob-user" hint={check ? (check.available ? `@${form.username} está libre.` : check.reason) : 'Así te encuentran tus personas.'}>
          <div className="input-prefix">
            <span>@</span>
            <input id="ob-user" value={form.username} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-invalid={check ? !check.available : undefined}
              onChange={(e) => { setForm((f) => ({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })); setError('') }} />
          </div>
        </Field>
        <div className="field">
          <span className="field-label" id="ob-mail-label">Correo electrónico</span>
          <button type="button" className="input-like" aria-labelledby="ob-mail-label ob-mail" onClick={() => setEmailOpen(true)}>
            <span id="ob-mail">{user.email}</span>
            <Icon name="edit" size={18} />
          </button>
          <small className="hint">Lo usaremos para recuperar tu contraseña y enviarte avisos importantes.</small>
        </div>
        <Field label={<>Fecha de nacimiento <Optional /></>} htmlFor="ob-mybirth"
          hint="Es la que escribiste para verificar tu edad. Tus personas conectadas verán tu cumpleaños; bórrala si no quieres.">
          <input id="ob-mybirth" type="date" value={form.birth_date} max={latestBirth(minAge)} min="1900-01-01" onChange={set('birth_date')} />
        </Field>
        <Field label={<>Algo sobre ti <Optional /></>} htmlFor="ob-bio">
          <textarea id="ob-bio" rows={3} maxLength={160} value={form.bio} placeholder="Cuéntanos un poco sobre ti…" onChange={set('bio')} />
        </Field>
        <Cta type="submit" disabled={busy} arrow={!busy}>
          {busy ? 'Guardando…' : invited || !name ? 'Guardar' : `Guardar y abrir el cofre de ${name}`}
        </Cta>
        <Info>Puedes actualizar esta información más adelante desde tu perfil.</Info>
      </form>
      {emailOpen && (
        <EmailSheet current={user.email} onClose={() => setEmailOpen(false)} onChanged={(u) => { setUser(u); setEmailOpen(false) }} />
      )}
    </>
  )
}
