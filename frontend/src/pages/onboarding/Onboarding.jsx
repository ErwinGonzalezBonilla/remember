import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { Chest } from '../../components/Illustrations'
import Logo from '../../components/Logo'
import { ErrorBox, Field, PasswordInput } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import PasswordChecklist from '../auth/PasswordChecklist'
import { passwordOk } from '../auth/passwordRules'

/*
 * Registro nuevo en 7 pasos (sustituye al registro y a la bienvenida anteriores).
 *   1 Bienvenida · 2 Edad · 3 Cuenta            → /registro (sin sesión)
 *   4 Conexión · 5 Privacidad (solo hijo/a) · 6 Datos del cofre · 7 Primera memoria → /bienvenida (con sesión)
 * Lo elegido se guarda en el móvil (nunca la contraseña): si se cierra la app, retoma donde se quedó.
 */
const KEY = 'rehomi_registro'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Opciones del paso 4 → la relación que ya usan las personas (Person.relation). */
export const CHOICES = [
  { key: 'hijo', label: 'Mi hijo o hija', relation: 'hijo/a', icon: 'baby' },
  { key: 'pareja', label: 'Mi pareja', relation: 'pareja', icon: 'heart' },
  { key: 'padres', label: 'Mi mamá o papá', relation: 'padre/madre', icon: 'users' },
  { key: 'hermanos', label: 'Mi hermano o hermana', relation: 'hermano/a', icon: 'family' },
  { key: 'amistad', label: 'Mi amigo o amiga', relation: 'amistad', icon: 'friends' },
  { key: 'otro', label: 'Otra persona', relation: 'otro', icon: 'more' },
]

const KINDS = [
  { kind: 'photo', label: 'Fotografía', icon: 'camera' },
  { kind: 'video', label: 'Video', icon: 'video' },
  { kind: 'audio', label: 'Nota de voz', icon: 'mic' },
  { kind: 'text', label: 'Carta', icon: 'note' },
]

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} }
}

/** Años cumplidos el día de hoy con una fecha "AAAA-MM-DD". */
export function ageOn(iso, today = new Date()) {
  const [y, m, d] = iso.split('-').map(Number)
  return today.getFullYear() - y - ((today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) ? 1 : 0)
}

const todayIso = () => {
  const t = new Date()
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

export default function Onboarding() {
  const { user, register, finishOnboarding } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: rules } = useApi('/api/auth/config')
  const minAge = rules?.min_account_age ?? 18
  const minorAge = rules?.minor_access_age ?? 18

  const [saved, setSaved] = useState(() => {
    const s = load()
    // Sin sesión solo existen los pasos 1 a 3; con sesión, del 4 al 7
    const step = user ? Math.max(4, s.step || 4) : Math.min(3, s.step || 1)
    const next = location.state?.from || s.next
    return { ...s, step, ...(next ? { next } : {}) }
  })
  const update = (patch) => setSaved((s) => ({ ...s, ...patch }))
  const { step } = saved
  const isKid = saved.choice === 'hijo'

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)) }, [saved])

  // Al terminar, la app va a donde toque (no al inicio por haber terminado ya el registro)
  const finishing = useRef(false)

  // Recién creada la cuenta desde un enlace de invitación: no hay que crear ningún cofre, se va a aceptarla
  const toInvite = user && saved.next?.startsWith('/invitacion/')
  useEffect(() => {
    if (!toInvite) return
    finishing.current = true
    localStorage.removeItem(KEY)
    finishOnboarding().finally(() => navigate(saved.next, { replace: true }))
  }, [toInvite]) // eslint-disable-line react-hooks/exhaustive-deps

  // Al cambiar de paso, el foco va al título (lector de pantalla) y la página vuelve arriba
  const title = useRef(null)
  useEffect(() => { window.scrollTo(0, 0); title.current?.focus() }, [step])

  if (toInvite) return null
  // Con el registro ya terminado, /bienvenida no tiene nada que hacer
  if (user && user.onboarding_done !== false && !finishing.current) return <Navigate to="/" replace />

  const order = [1, 2, 3, 4, ...(isKid ? [5] : []), 6, 7]
  const pos = order.indexOf(step) + 1
  const go = (n) => update({ step: n })
  const back = () => go(order[Math.max(0, order.indexOf(step) - 1)])

  async function finish(to) {
    finishing.current = true
    await finishOnboarding()
    localStorage.removeItem(KEY)
    navigate(to, { replace: true })
  }

  const steps = {
    1: <Welcome title={title} onStart={() => go(2)} state={location.state} />,
    2: <AgeStep title={title} saved={saved} update={update} minAge={minAge} onNext={() => go(3)} />,
    3: <AccountStep title={title} saved={saved} update={update} register={register} />,
    4: <ChoiceStep title={title} saved={saved} onPick={(choice) => update({ choice, step: choice === 'hijo' ? 5 : 6 })} />,
    5: <KidPrivacyStep title={title} minorAge={minorAge} onNext={() => go(6)} />,
    6: <ChestStep title={title} saved={saved} update={update} isKid={isKid} onNext={() => go(7)} />,
    7: <FirstMemoryStep title={title} saved={saved} isKid={isKid} finish={finish} />,
  }

  return (
    <div className="ob">
      {step > 1 && (
        <div className="ob-top">
          {/* En el paso 4 la cuenta ya existe: no se vuelve al formulario */}
          {step !== 4 ? (
            <button type="button" className="icon-btn ob-back" onClick={back} aria-label="Volver al paso anterior">
              <Icon name="back" />
            </button>
          ) : <span className="ob-back" />}
          <div className="ob-progress" role="progressbar" aria-label={`Paso ${pos} de ${order.length}`}
            aria-valuemin={1} aria-valuemax={order.length} aria-valuenow={pos}>
            <span style={{ width: `${(pos / order.length) * 100}%` }} />
          </div>
          <span className="ob-count" aria-hidden="true">{pos}/{order.length}</span>
        </div>
      )}
      <main className="ob-body" key={step}>{steps[step]}</main>
    </div>
  )
}

function Head({ title, icon, children, sub }) {
  return (
    <header className="ob-head">
      {icon && <span className="ob-icon"><Icon name={icon} size={34} stroke={1.8} /></span>}
      <h1 ref={title} tabIndex={-1}>{children}</h1>
      {sub && <p className="muted">{sub}</p>}
    </header>
  )
}

/* ---------- 1. Bienvenida ---------- */
function Welcome({ title, onStart, state }) {
  return (
    <div className="ob-welcome">
      <Logo size={64} tagline={false} />
      <h1 ref={title} tabIndex={-1} className="ob-claim">Conserva hoy los momentos que mañana tendrán significado.</h1>
      <Chest className="ob-illus" />
      <div className="ob-actions">
        <button type="button" className="btn btn-primary ob-cta" onClick={onStart}>
          Comenzar mi historia <Icon name="chevron" size={18} />
        </button>
        <Link to="/login" state={state} className="ob-link">Ya tengo una cuenta</Link>
      </div>
    </div>
  )
}

/* ---------- 2. Verificación de edad ---------- */
function AgeStep({ title, saved, update, minAge, onNext }) {
  const [error, setError] = useState('')
  const birth = saved.birth || ''
  const tooYoung = birth && birth <= todayIso() && ageOn(birth) < minAge

  function submit(e) {
    e.preventDefault()
    if (!birth) return setError('Escribe tu fecha de nacimiento.')
    if (birth > todayIso() || Number(birth.slice(0, 4)) < 1900) return setError('Revisa tu fecha de nacimiento.')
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
        <div className="ob-young" role="alert">
          <Icon name="heart" size={22} />
          <div>
            <strong>Todavía es pronto para tener tu cuenta</strong>
            <p>Rehomi es para personas de {minAge} años o más. Si alguien de tu familia quiere guardar tus recuerdos,
              puede crear tu cofre desde su cuenta e invitarte a abrirlo cuando llegue el momento.</p>
          </div>
        </div>
      ) : (
        <p className="ob-info" id="ob-birth-info">
          <Icon name="shield" size={18} />
          <span>Esta información nos permite confirmar que tienes {minAge} años o más para crear una cuenta.</span>
        </p>
      )}
      <button className="btn btn-primary ob-cta" disabled={tooYoung}>Continuar <Icon name="chevron" size={18} /></button>
      <p className="ob-legal">
        Al continuar, declaras que tienes {minAge} años o más y aceptas nuestros <Link to="/terminos">Términos de uso</Link> y
        la <Link to="/privacidad">Política de privacidad</Link>.
      </p>
    </form>
  )
}

/* ---------- 3. Crea tu cuenta ---------- */
function AccountStep({ title, saved, update, register }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = saved.name || ''
  const email = saved.email || ''

  async function submit(e) {
    e.preventDefault()
    if (name.trim().length < 2) return setError('Escribe tu nombre (mínimo 2 caracteres).')
    if (!EMAIL_RE.test(email)) return setError('Escribe un correo electrónico válido.')
    if (!passwordOk(password)) return setError('La contraseña debe tener al menos 8 caracteres, una mayúscula, una minúscula y un número.')
    setBusy(true); setError('')
    try {
      update({ step: 4 })   // se guarda antes: al iniciar la sesión la app pasa a /bienvenida
      await register({ full_name: name.trim(), email, password, birth_date: saved.birth, accept_terms: true })
    } catch (err) {
      update({ step: 3 })
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon="mail" sub="Usa tu correo electrónico y una contraseña segura.">Crea tu cuenta</Head>
      <ErrorBox error={error} />
      <Field label="Tu nombre" htmlFor="ob-name" hint="Así te verán las personas con las que te conectes.">
        <input id="ob-name" autoComplete="name" value={name} maxLength={120} onChange={(e) => update({ name: e.target.value })} />
      </Field>
      <Field label="Correo electrónico" htmlFor="ob-email">
        <input id="ob-email" type="email" autoComplete="email" inputMode="email" value={email} placeholder="nombre@email.com"
          onChange={(e) => update({ email: e.target.value.trim() })} />
      </Field>
      <Field label="Contraseña" htmlFor="ob-pw">
        <PasswordInput id="ob-pw" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordChecklist password={password} />
      </Field>
      <button className="btn btn-primary ob-cta" disabled={busy}>
        {busy ? 'Creando tu cuenta…' : <>Crear mi cuenta <Icon name="chevron" size={18} /></>}
      </button>
      <p className="ob-legal">
        Al crear tu cuenta, aceptas nuestros <Link to="/terminos">Términos de uso</Link> y
        la <Link to="/privacidad">Política de privacidad</Link>. Tu @usuario se crea a partir del correo y puedes cambiarlo en tu perfil.
      </p>
    </form>
  )
}

/* ---------- 4. ¿Con quién? ---------- */
function ChoiceStep({ title, saved, onPick }) {
  return (
    <div className="ob-form">
      <Head title={title} icon="users" sub="Elige el vínculo de tu primera conexión.">¿Con quién quieres compartir tu historia?</Head>
      <div className="ob-choices" role="radiogroup" aria-label="Tu primera conexión">
        {CHOICES.map((c) => (
          <button key={c.key} type="button" role="radio" aria-checked={saved.choice === c.key}
            className={`ob-choice ${c.key === 'hijo' ? 'is-warm' : ''} ${saved.choice === c.key ? 'is-on' : ''}`}
            onClick={() => onPick(c.key)}>
            <Icon name={c.icon} size={30} stroke={1.8} />
            <span>{c.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ---------- 5. Privacidad del hijo/a ---------- */
function KidPrivacyStep({ title, minorAge, onNext }) {
  const rows = [
    { icon: 'user', title: 'Tú administras su cofre', text: 'Creas, guardas y gestionas sus recuerdos.' },
    { icon: 'lock', title: 'Su acceso llegará más adelante', text: `Podrá ver su historia cuando alcance la edad permitida (${minorAge} años), con la invitación que tú prepares.` },
    { icon: 'shield', title: 'Recuerdos que cuidan', text: 'Un espacio privado y seguro solo para vosotros.' },
  ]
  return (
    <div className="ob-form">
      <Head title={title} icon="shield" sub="Para cuidar su privacidad y seguridad:">Sobre los recuerdos de tu hijo/a</Head>
      <ul className="ob-points">
        {rows.map((r) => (
          <li key={r.title}>
            <span className="ob-point-icon"><Icon name={r.icon} size={22} /></span>
            <span><strong>{r.title}</strong><small>{r.text}</small></span>
          </li>
        ))}
      </ul>
      <p className="ob-links">
        <Link to="/privacidad">Política de privacidad</Link>
        <span aria-hidden="true">·</span>
        <Link to="/normas">Normas de contenido</Link>
      </p>
      <button type="button" className="btn btn-primary ob-cta" onClick={onNext}>Continuar <Icon name="chevron" size={18} /></button>
    </div>
  )
}

/* ---------- 6. Datos del cofre ---------- */
function ChestStep({ title, saved, update, isKid, onNext }) {
  const person = saved.person || {}
  const set = (k) => (e) => update({ person: { ...person, [k]: e.target.value } })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const relation = CHOICES.find((c) => c.key === saved.choice)?.relation || 'otro'

  async function submit(e) {
    e.preventDefault()
    if (!(person.name || '').trim()) return setError('Escribe su nombre.')
    if (person.birth && person.birth > todayIso()) return setError('La fecha de nacimiento no puede ser en el futuro.')
    setBusy(true); setError('')
    const body = {
      name: person.name.trim(), relation, nickname: (person.nickname || '').trim() || null,
      birth_date: isKid ? person.birth || null : null,
    }
    try {
      // Si vuelve atrás y cambia algo, se corrige el mismo cofre (no se crea otro)
      const p = saved.personId
        ? await api(`/api/people/${saved.personId}`, { method: 'PUT', body })
        : await api('/api/people', { method: 'POST', body })
      update({ personId: p.id })
      onNext()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon={isKid ? 'baby' : 'user'}
        sub={isKid ? 'Vamos a crear el cofre de tu hijo o hija.' : 'Vamos a crear su cofre.'}>
        {isKid ? '¿Cómo se llama?' : 'Datos del cofre'}
      </Head>
      <ErrorBox error={error} />
      <Field label={<>Nombre <span className="ob-req" aria-hidden="true">*</span></>} htmlFor="ob-pname">
        <input id="ob-pname" value={person.name || ''} maxLength={120} required aria-required="true"
          placeholder={isKid ? 'Nombre del niño o niña' : 'Nombre de la persona'} onChange={set('name')} />
      </Field>
      <Field label={<>Apodo <span className="ob-opt">Opcional</span></>} htmlFor="ob-nick">
        <input id="ob-nick" value={person.nickname || ''} maxLength={40} placeholder="Un apodo, si lo tiene" onChange={set('nickname')} />
      </Field>
      {isKid && (
        <>
          <Field label={<>Fecha de nacimiento <span className="ob-opt">Opcional</span></>} htmlFor="ob-pbirth">
            <input id="ob-pbirth" type="date" value={person.birth || ''} max={todayIso()} onChange={set('birth')} aria-describedby="ob-pbirth-info" />
          </Field>
          <p className="ob-info" id="ob-pbirth-info">
            <Icon name="calendar" size={18} />
            <span>Nos ayuda a organizar sus recuerdos por edad y etapas de su vida, y a saber cuándo podrá abrir su cofre.</span>
          </p>
        </>
      )}
      <button className="btn btn-primary ob-cta" disabled={busy}>
        {busy ? 'Creando su cofre…' : <>Continuar <Icon name="chevron" size={18} /></>}
      </button>
    </form>
  )
}

/* ---------- 7. Tu primera memoria ---------- */
function FirstMemoryStep({ title, saved, isKid, finish }) {
  const [kind, setKind] = useState('photo')
  const [busy, setBusy] = useState(false)
  const name = (saved.person?.name || '').trim().split(' ')[0]
  const run = async (to) => { setBusy(true); try { await finish(to) } catch { setBusy(false) } }
  return (
    <div className="ob-form">
      <Head title={title} icon="camera" sub={`Guarda un momento especial en ${name ? `el cofre de ${name}` : 'su cofre'}.`}>
        Tu primera memoria comienza aquí
      </Head>
      <div className="ob-kinds" role="radiogroup" aria-label="Tipo de recuerdo">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind}
            className={`ob-kind ${kind === k.kind ? 'is-on' : ''}`} onClick={() => setKind(k.kind)}>
            <Icon name={k.icon} size={28} stroke={1.8} />
            <span>{k.label}</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-primary ob-cta" disabled={busy}
        onClick={() => run(`/recuerdos/nuevo?persona=${saved.personId}&tipo=${kind}`)}>
        Crear mi primer recuerdo <Icon name="chevron" size={18} />
      </button>
      <button type="button" className="btn btn-ghost ob-cta" disabled={busy} onClick={() => run('/')}>Omitir</button>
      {isKid && <p className="ob-legal">Lo que guardes en su cofre solo lo ves tú hasta que {name || 'tu hijo o hija'} lo abra con su invitación.</p>}
    </div>
  )
}
