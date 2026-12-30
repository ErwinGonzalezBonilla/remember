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
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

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
    if (!birth) return setError(t('registro:escribe-tu-fecha-de-nacimiento'))
    if (!valid) return setError(t('registro:revisa-tu-fecha-de-nacimiento'))
    if (tooYoung) return
    onNext()
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon="shield"
        sub={t('registro:rehomi-es-una-aplicacion-para-personas')}>
        {t('registro:verificacion-de-edad')}
      </Head>
      <ErrorBox error={error} />
      <Field label={t('registro:cual-es-tu-fecha-de-nacimiento')} htmlFor="ob-birth">
        <input id="ob-birth" type="date" value={birth} max={todayIso()} min="1900-01-01" autoComplete="bday"
          aria-describedby="ob-birth-info" aria-invalid={tooYoung || undefined}
          onChange={(e) => { update({ birth: e.target.value }); setError('') }} />
      </Field>
      {tooYoung ? (
        <div className="ob-young" role="alert" id="ob-birth-info">
          <Icon name="heart" size={22} />
          <div>
            <strong>{t('registro:todavia-es-pronto-para-tener-tu-cuenta')}</strong>
            <p>{t('registro:con-esa-fecha-aun-no-cumples-los')}</p>
          </div>
        </div>
      ) : (
        <Info id="ob-birth-info">{t('registro:esta-informacion-nos-permite-confirmar')}</Info>
      )}
      <Cta type="submit" disabled={tooYoung}>{t('registro:continuar')}</Cta>
      <p className="ob-legal">{t('registro:al-continuar-declaras-que-esta-es-tu')}</p>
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
    if (!EMAIL_RE.test(email)) return setError(t('registro:escribe-un-correo-electronico-valido'))
    if (!passwordOk(password)) return setError(t('registro:la-contrasena-debe-tener-al-menos-8'))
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
      <Head title={title} icon="mail" sub={t('registro:crea-tu-cuenta-para-guardar-tus')}>{t('registro:configura-tu-cuenta')}</Head>
      <ErrorBox error={error} />
      {exists && <Link to="/login" state={draft.next ? { from: draft.next } : undefined} className="ob-link">{t('registro:entrar-con-esa-cuenta')}</Link>}
      <Field label={t('registro:correo-electronico')} htmlFor="ob-email">
        <input id="ob-email" type="email" autoComplete="email" inputMode="email" value={email} placeholder="nombre@email.com"
          onChange={(e) => update({ email: e.target.value.trim() })} />
      </Field>
      <Field label={t('registro:contrasena')} htmlFor="ob-pw">
        <PasswordInput id="ob-pw" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordChecklist password={password} />
      </Field>
      <Cta type="submit" disabled={busy} arrow={!busy}>{busy ? t('registro:creando-tu-cuenta') : t('registro:crear-mi-cuenta')}</Cta>
      <p className="ob-legal">
        <Rich k="registro:al-crear-tu-cuenta-aceptas-nuestros" c={[<Link to="/terminos" />, <Link to="/privacidad" />]} />
      </p>
    </form>
  )
}

/* ---------- La cuenta ya se creó en este móvil, pero no hay sesión ---------- */
export function ResumeStep({ title, draft, onStartOver }) {
  return (
    <div className="ob-form ob-center">
      <Chest className="ob-illus" />
      <Head title={title} sub={t('registro:entra-con-tu-correo-y-tu-contrasena')}>
        {t('registro:tu-cuenta-ya-esta-creada')}
      </Head>
      <Link to="/login" className="btn btn-primary ob-cta">{t('registro:entrar')} <Icon name="chevron" size={18} /></Link>
      <button type="button" className="ob-link" onClick={() => {
        if (!draft.person?.name || confirm(t('registro:se-borrara-de-este-dispositivo-lo-que'))) onStartOver()
      }}>{t('registro:crear-otra-cuenta')}</button>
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
    if (!confirm(t('registro:el-recuerdo-que-elegiste-no-se'))) return
    setFile(null)
    update({ memory: null })
    run()
  }

  const { phase, pct, retrying } = progress
  const text = retrying ? t('registro:la-conexion-va-lenta-lo-intentamos')
    : phase === 'upload' ? progressText(draft.memory?.kind || 'photo', pct)
      : phase === 'memory' ? t('registro:guardando-tu-primer-recuerdo') : t('registro:creando-el-cofre-de', { name })
  const value = phase === 'person' ? 10 : phase === 'upload' ? 20 + (pct || 0) * 0.7 : 95
  const memoryFailed = withMemory && Boolean(draft.personId)

  return (
    <div className="ob-form ob-center">
      <Chest className="ob-illus" />
      <Head title={title} sub={error ? t('registro:tu-cuenta-ya-esta-creada-y-lo-que') : t('registro:no-cierres-la-app-es-solo-un-momento')}>
        {error ? t('registro:no-hemos-podido-terminar-de-guardar') : t('registro:preparando-el-cofre-de', { name })}
      </Head>
      {error ? (
        <>
          <ErrorBox error={error.message} />
          {!(error instanceof MissingFileError) && <Cta onClick={run} arrow={false}>{t('registro:reintentar')}</Cta>}
          {memoryFailed && <button type="button" className="btn btn-ghost ob-cta" onClick={onChange}>{t('registro:elegir-otro-recuerdo')}</button>}
          {memoryFailed && <button type="button" className="ob-link" onClick={withoutMemory}>{t('registro:continuar-sin-este-recuerdo')}</button>}
        </>
      ) : (
        <>
          <div className="ob-progress is-big" role="progressbar" aria-label={t('registro:guardando')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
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
    if (!raw.type.startsWith('image/')) return setError(t('registro:elige-una-imagen-jpg-png-webp'))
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
    if (form.full_name.trim().length < 2) return fail(t('registro:escribe-tu-nombre-minimo-2-caracteres'))
    if (!/^[a-z0-9_.]{3,30}$/.test(form.username)) return fail(t('registro:el-usuario-debe-tener-de-3-a-30'))
    if (check && !check.available) return fail(check.reason || t('registro:ese-usuario-no-esta-disponible'))
    if (form.birth_date && form.birth_date > latestBirth(minAge)) return fail(t('registro:con-esa-fecha-no-cumplirias-los'))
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
        <button type="button" className="ob-skip" disabled={busy} onClick={() => run(async () => {})}>{t('registro:omitir')}</button>
      </div>
      <form onSubmit={submit} noValidate className="ob-form">
        <Head title={title}>{t('registro:completa-tus-datos-personales')}</Head>
        <div className="profile-photo">
          <label className="avatar-picker round">
            {photo ? <img src={photo} alt={t('registro:tu-foto-de-perfil')} /> : <span className="avatar-initial">{form.full_name.trim().charAt(0).toUpperCase() || '?'}</span>}
            <span className="avatar-cam"><Icon name="camera" size={18} /></span>
            <input type="file" accept="image/*" className="sr-only" aria-label={t('registro:elegir-tu-foto-de-perfil')} onChange={(e) => pick(e.target.files[0])} />
          </label>
        </div>
        <ErrorBox error={error} />
        <Field label={t('registro:nombre')} htmlFor="ob-name" hint={t('registro:asi-te-veran-las-personas-con-las-que')}>
          <input id="ob-name" autoComplete="name" value={form.full_name} maxLength={120} onChange={set('full_name')} />
        </Field>
        <Field label={t('registro:usuario')} htmlFor="ob-user" hint={check ? (check.available ? t('registro:esta-libre', { username: form.username }) : check.reason) : t('registro:asi-te-encuentran-tus-personas')}>
          <div className="input-prefix">
            <span>@</span>
            <input id="ob-user" value={form.username} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-invalid={check ? !check.available : undefined}
              onChange={(e) => { setForm((f) => ({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })); setError('') }} />
          </div>
        </Field>
        <div className="field">
          <span className="field-label" id="ob-mail-label">{t('registro:correo-electronico')}</span>
          <button type="button" className="input-like" aria-labelledby="ob-mail-label ob-mail" onClick={() => setEmailOpen(true)}>
            <span id="ob-mail">{user.email}</span>
            <Icon name="edit" size={18} />
          </button>
          <small className="hint">{t('registro:lo-usaremos-para-recuperar-tu')}</small>
        </div>
        <Field label={<>{t('registro:fecha-de-nacimiento')} <Optional /></>} htmlFor="ob-mybirth"
          hint={t('registro:es-la-que-escribiste-para-verificar-tu')}>
          <input id="ob-mybirth" type="date" value={form.birth_date} max={latestBirth(minAge)} min="1900-01-01" onChange={set('birth_date')} />
        </Field>
        <Field label={<>{t('registro:algo-sobre-ti')} <Optional /></>} htmlFor="ob-bio">
          <textarea id="ob-bio" rows={3} maxLength={160} value={form.bio} placeholder={t('registro:cuentanos-un-poco-sobre-ti')} onChange={set('bio')} />
        </Field>
        <Cta type="submit" disabled={busy} arrow={!busy}>
          {busy ? t('registro:guardando-2') : invited || !name ? t('registro:guardar') : t('registro:guardar-y-abrir-el-cofre-de', { name })}
        </Cta>
        <Info>{t('registro:puedes-actualizar-esta-informacion-mas')}</Info>
      </form>
      {emailOpen && (
        <EmailSheet current={user.email} onClose={() => setEmailOpen(false)} onChanged={(u) => { setUser(u); setEmailOpen(false) }} />
      )}
    </>
  )
}
