import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { thumb } from '../api/client'
import { parseDay } from '../dates'
import { useApi } from '../hooks'
import Icon from './Icon'

/* ---------- Helpers ---------- */
export const RELATIONS = {
  pareja: 'Pareja', 'hijo/a': 'Hijo/a', 'padre/madre': 'Padre/Madre', 'hermano/a': 'Hermano/a',
  'abuelo/a': 'Abuelo/a', familia: 'Familia', amistad: 'Amistad', 'compañero/a': 'Compañero/a', otro: 'Otro',
}

/** Cómo se muestra quién es una persona: el texto libre si eligió "Otro" (primo, mejor amigo…). */
export function relationText(p) {
  return (p?.relation === 'otro' && p.relation_label) || RELATIONS[p?.relation] || p?.relation || ''
}

/* ---------- Familia (perfil) ---------- */
export const RELATIONSHIP = [
  ['soltero', 'Soltero/a'], ['relacion', 'En una relación'], ['comprometido', 'Comprometido/a'], ['casado', 'Casado/a'],
]
export const FAMILY_GROUPS = [
  ['parents', 'Padres', 'Rosa, José…', 4], ['siblings', 'Hermanos', 'Laura, Diego…', 15], ['children', 'Hijos', 'Allison…', 15],
]

/** "Tiene una relación con Anabel", "Casado/a con Anabel"… */
export function relationshipText(status, partner) {
  if (!status) return ''
  if (status === 'soltero') return 'Soltero/a'
  const base = { relacion: 'Tiene una relación', comprometido: 'Comprometido/a', casado: 'Casado/a' }[status]
  return partner ? `${base} con ${partner}` : base
}
export const relationshipBase = (status) =>
  ({ soltero: 'Soltero/a', relacion: 'Tiene una relación', comprometido: 'Comprometido/a', casado: 'Casado/a' })[status] || ''

// Qué personas de tu lista se sugieren en cada parte de tu familia
export const FAMILY_RELATION = { partner: ['pareja'], parents: ['padre/madre'], siblings: ['hermano/a'], children: ['hijo/a'] }

const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
/** Busca en tu lista una persona con ese nombre (o cuyo nombre empiece igual: "Anabel" → "Anabel Ruiz"). */
export function matchPerson(name, people = []) {
  const n = norm(name)
  if (!n) return null
  return people.find((p) => norm(p.name) === n) || people.find((p) => norm(p.name).split(' ')[0] === n) || null
}

/** Lista de familiares: nombre escrito o elegido de tus personas (entonces enlaza a su cofre). */
export function NameList({ id, value, onChange, placeholder, max, people = [], relations = [] }) {
  const [draft, setDraft] = useState('')
  const taken = (name, pid) => value.some((v) => (pid && v.person_id === pid) || norm(v.name) === norm(name))
  const push = (member) => {
    if (value.length >= max || taken(member.name, member.person_id)) return
    onChange([...value, member])
  }
  const add = () => {
    const name = draft.trim()
    if (name) push({ name, person_id: matchPerson(name, people)?.id ?? null })
    setDraft('')
  }
  const suggestions = people.filter((p) => relations.includes(p.relation) && !taken(p.name, p.id))
  return (
    <div className="name-list">
      {value.length > 0 && (
        <div className="chips">
          {value.map((m) => (
            <span key={m.person_id ?? m.name} className="chip active name-chip">
              {m.person_id && <span aria-label="Enlazado a su cofre" title="Enlazado a su cofre">🔗</span>}
              {m.name}
              <button type="button" aria-label={`Quitar a ${m.name}`} onClick={() => onChange(value.filter((v) => v !== m))}>×</button>
            </span>
          ))}
        </div>
      )}
      {value.length < max && (
        <>
          <div className="name-add">
            <input id={id} value={draft} maxLength={60} placeholder={placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() } }}
              onBlur={add} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={add} disabled={!draft.trim()}>Añadir</button>
          </div>
          {suggestions.length > 0 && <PeopleSuggest people={suggestions} onPick={(p) => push({ name: p.name, person_id: p.id })} />}
        </>
      )}
    </div>
  )
}

/** "De tus personas: + Anabel + Rosa" */
export function PeopleSuggest({ people, onPick }) {
  return (
    <div className="people-suggest">
      <small className="muted">De tus personas:</small>
      {people.map((p) => (
        <button type="button" key={p.id} className="chip suggest-chip" onClick={() => onPick(p)}>
          <Avatar name={p.name} src={p.photo_url} size={22} /> {p.name}
        </button>
      ))}
    </div>
  )
}

/** Nombre de un familiar en "Sobre…": enlace a tu cofre de esa persona, "tú", o solo el nombre. */
export function FamilyName({ member }) {
  if (member.is_you) return <b className="family-you">tú 💛</b>
  if (member.person_id) return <Link to={`/personas/${member.person_id}`} className="family-link">{member.name}</Link>
  return <>{member.name}</>
}

/* ---------- Apodos ---------- */
export const NICK_EMOJIS = ['😂', '🥰', '😎', '🤗', '😜', '👑', '🐻', '❤️']

// Emoji sugerido según el apodo (el usuario siempre puede elegir otro).
const NICK_RULES = [
  [/oso|osit/, '🐻'], [/gat|michi/, '🐱'], [/perr|cachorr/, '🐶'], [/conej/, '🐰'], [/pollit|pollo/, '🐥'],
  [/mono|monit|chango/, '🐵'], [/raton|ratita/, '🐭'], [/pulg|hormig/, '🐜'], [/leon/, '🦁'], [/tigr/, '🐯'],
  [/princes|rein|rey\b|reyna|king|queen/, '👑'],
  [/amor|cari|cielo|vida|beb|corazon|tesoro|precios|mi luz|cuchi|chiqui|nen[ae]/, '🥰'],
  [/dulce|chocol|galle|caramel|azuc|miel|bombon|cupcake|gomit/, '🍬'],
  [/estrell|luna|sol\b|solecit/, '🌟'], [/jef|crack|idol|campe|capo|boss|maestr|genio/, '😎'],
  [/loc[oa]|travies|diabl|pill[oa]|terremot|torment/, '😜'],
  [/orej|cabez|nariz|pelon|gord|flac|enan|pat[oa]|fe[oa]\b|chimuel|calv|chato|cachet|pansh|panz|negr|guer|chin[oa]|tap[oa]n/, '😂'],
]
export function suggestEmoji(nickname = '') {
  const n = nickname.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (!n.trim()) return ''
  return NICK_RULES.find(([re]) => re.test(n))?.[1] || '😄'
}

/** "Erwin dice que eres su primo y te apoda «el Orejón» 😂" */
export function seenAsText(seen) {
  if (!seen) return ''
  const first = seen.name.split(' ')[0]
  const rel = relationText(seen)
  const parts = []
  if (rel && !(seen.relation === 'otro' && !seen.relation_label)) parts.push(`dice que eres su ${rel.toLowerCase()}`)
  if (seen.nickname) parts.push(`te apoda «${seen.nickname}»${seen.nickname_emoji ? ` ${seen.nickname_emoji}` : ''}`)
  return parts.length ? `${first} ${parts.join(' y ')}` : ''
}

// Las fechas se formatean en un solo sitio (src/dates.js), con el formato elegido en Ajustes.
export { formatDate, parseDay } from '../dates'

/** Un día como fecha local a medianoche: "2024-05-10" o la fecha y hora de created_at. */
function localDay(iso) {
  if (!iso) return null
  if (iso.length <= 10) return parseDay(iso)
  const d = new Date(iso)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** Qué edad tenía alguien un día: "Recién nacido/a", "12 días", "3 semanas", "8 meses",
 *  "1 año y 3 meses", "5 años". Nada si ese día aún no había nacido. */
export function ageAt(birthIso, dayIso) {
  const birth = parseDay(birthIso)
  const day = localDay(dayIso)
  if (!birth || !day || day < birth) return null
  if (day.getTime() === birth.getTime()) return 'Recién nacido/a'
  let months = (day.getFullYear() - birth.getFullYear()) * 12 + day.getMonth() - birth.getMonth()
  if (day.getDate() < birth.getDate()) months -= 1
  if (months < 1) {
    const days = Math.round((day - birth) / 86400000)
    return days >= 14 ? plural(Math.floor(days / 7), 'semana', 'semanas') : plural(days, 'día', 'días')
  }
  const years = Math.floor(months / 12)
  if (years >= 2) return plural(years, 'año', 'años')
  const rest = months % 12
  if (years === 0) return plural(rest, 'mes', 'meses')
  return rest ? `1 año y ${plural(rest, 'mes', 'meses')}` : '1 año'
}

export function timeTogether(iso) {
  const start = parseDay(iso)
  if (!start) return null
  const now = new Date()
  let years = now.getFullYear() - start.getFullYear()
  let months = now.getMonth() - start.getMonth()
  if (now.getDate() < start.getDate()) months -= 1
  if (months < 0) { years -= 1; months += 12 }
  if (years > 0) return `${years} ${years === 1 ? 'año' : 'años'} juntos`
  if (months > 0) return `${months} ${months === 1 ? 'mes' : 'meses'}`
  return 'Desde este mes'
}

export function nextOccurrence(iso) {
  const d = parseDay(iso)
  if (!d) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const next = new Date(today.getFullYear(), d.getMonth(), d.getDate())
  if (next < today) next.setFullYear(today.getFullYear() + 1)
  return { date: next, days: Math.round((next - today) / 86400000), years: next.getFullYear() - d.getFullYear() }
}

export function greeting() {
  const h = new Date().getHours()
  return h < 13 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches'
}

/* ---------- Componentes ---------- */
export function Avatar({ name = '?', src, size = 44 }) {
  const url = thumb(src, size * 2)   // el doble, para pantallas retina
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : name.trim().charAt(0).toUpperCase()}
    </div>
  )
}

export function PasswordInput({ id, value, onChange, autoComplete = 'current-password', placeholder }) {
  const [show, setShow] = useState(false)
  return (
    <div className="input-wrap">
      <input id={id} type={show ? 'text' : 'password'} value={value} onChange={onChange}
        autoComplete={autoComplete} placeholder={placeholder} required />
      <button type="button" className="input-icon" onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={20} />
      </button>
    </div>
  )
}

/** Campo con un icono dentro, como en la pantalla de acceso. El nombre va como marcador y como etiqueta para lectores. */
export function IconInput({ icon, label, id, password = false, ...props }) {
  return (
    <div className="icon-field">
      <label className="sr-only" htmlFor={id}>{label}</label>
      <Icon name={icon} size={24} className="icon-field-icon" />
      {password ? <PasswordInput id={id} placeholder={label} {...props} /> : <input id={id} placeholder={label} required {...props} />}
    </div>
  )
}

export function Field({ label, hint, htmlFor, children }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <small className="hint">{hint}</small>}
    </div>
  )
}

export function ErrorBox({ error }) {
  if (!error) return null
  return <div className="alert alert-error" role="alert">{error}</div>
}

export function ProgressBar({ value, label }) {
  return (
    <div className="progress">
      <span className="progress-label" aria-hidden="true"><span>{label}</span></span>
      <div className="progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <span style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

export function Spinner({ label = 'Cargando…' }) {
  return <div className="spinner-wrap" role="status"><span className="spinner" /><span>{label}</span></div>
}

export function EmptyState({ icon = 'heart', title, text, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={28} /></div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  )
}

/** true cuando la página se ha desplazado más de `px` hacia abajo. */
export function useScrolled(px = 8) {
  const [scrolled, setScrolled] = useState(() => typeof window !== 'undefined' && window.scrollY > px)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > px)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [px])
  return scrolled
}

/** Corazón de línea fina con una cola curva, solo decorativo (cabeceras del cofre). */
export function HeartLine({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 120 64" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <path d="M2 62c26-2 48-8 62-20" />
      <path d="M64 42C46 30 40 16 50 10c6-3.5 12 0 14 6 2-6 8-9.5 14-6 10 6 4 20-14 32Z" />
    </svg>
  )
}

/**
 * Barra de arriba: banda petróleo arriba del todo; al bajar se queda fija y pasa a cristal.
 * `logo`: el logo en lugar del título mientras la banda está arriba del todo (Colección).
 * `deco`: añade el corazón de línea fina de las páginas del cofre.
 * `onBack`: qué hacer al volver (p. ej. confirmar antes de perder lo escrito).
 */
export function TopBar({ title, back = true, right, deco = false, onBack, logo = false }) {
  const navigate = useNavigate()
  const scrolled = useScrolled()
  return (
    <header className={`topbar ${scrolled ? 'glass' : ''} ${deco ? 'has-deco' : ''}`}>
      {deco && <HeartLine className="topbar-deco" />}
      {back ? (
        <button className="icon-btn" onClick={() => (onBack ? onBack() : navigate(-1))} aria-label="Volver">
          <Icon name="back" />
        </button>
      ) : <span />}
      {logo && !scrolled ? <img src="/logo-white.png" alt="Rehomi" className="topbar-logo" /> : <h1>{title}</h1>}
      {right || <span />}
    </header>
  )
}

/**
 * Título grande de sección sobre la banda petróleo. Cuando la banda sale de la pantalla aparece arriba una barra
 * de cristal con el título (como los títulos grandes de iOS). `back`: con el botón Volver y el título centrado.
 */
export function PageHead({ title, children, action, back = false, className = '' }) {
  const navigate = useNavigate()
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/', { replace: true }))
  const ref = useRef(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    // La barra aparece cuando la banda ya casi no se ve (le quedan menos de 52 px, el alto de la barra)
    const onScroll = () => setStuck(el.getBoundingClientRect().bottom < 52)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll) }
  }, [])
  return (
    <>
      <header className={`page-head ${action ? 'has-action' : ''} ${back ? 'has-back' : ''} ${className}`} ref={ref}>
        {back && <button type="button" className="icon-btn page-head-back" onClick={goBack} aria-label="Volver"><Icon name="back" /></button>}
        <h1 className="display">{title}</h1>
        {children}
        {action && <div className="page-head-action">{action}</div>}
      </header>
      <div className={`page-head-bar glass ${stuck ? 'shown' : ''}`} aria-hidden="true">{title}</div>
    </>
  )
}

export function PrivateBadge({ text = 'Solo tú y las personas que invitas' }) {
  return (
    <div className="private-badge">
      {/* Título y texto en un mismo bloque: si no cabe en una línea, el "·" no queda suelto al principio */}
      <Icon name="shield" size={16} /> <span><strong>Espacio privado</strong> · {text}</span>
    </div>
  )
}

export function ListRow({ to, icon, title, subtitle, onClick, danger }) {
  const content = (
    <>
      <span className={`row-icon ${danger ? 'danger' : ''}`}><Icon name={icon} size={20} /></span>
      <span className="row-text"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
      <Icon name="chevron" size={18} className="muted" />
    </>
  )
  return to
    ? <Link to={to} className="list-row">{content}</Link>
    : <button type="button" className="list-row" onClick={onClick}>{content}</button>
}

const NAV = [
  { to: '/', icon: 'heart', label: 'Inicio', end: true },
  { to: '/personas', icon: 'users', label: 'Personas' },
  { to: '/calendario', icon: 'calendar', label: 'Calendario' },
  { to: '/ajustes', icon: 'gear', label: 'Ajustes' },
]

const IdeaLauncher = lazy(() => import('../pages/ideas/IdeaLauncher'))

// Debajo de "Ideas", en dos columnas (Manual Maestro, pantallas 29 y 30). Solo lo que la app sabe guardar.
const CREATE = [
  { kind: 'photo', icon: 'camera', label: 'Fotos', text: 'Del carrete o la cámara' },
  { kind: 'video', icon: 'video', label: 'Videos', text: 'Un momento en movimiento' },
  { kind: 'audio', icon: 'mic', label: 'Audio', text: 'Graba tu voz o un pensamiento' },
  { kind: 'text', icon: 'note', label: 'Carta', text: 'Escribe lo que quieres que quede' },
]

function NavItem({ to, icon, label, end, dot }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}
      aria-label={dot > 0 ? `${label}, ${dot} ${dot === 1 ? 'aviso' : 'avisos'}` : label} title={label}>
      {({ isActive }) => (
        <span className="nav-icon">
          <Icon name={icon} size={26} stroke={2.2} solid={isActive} />
          {dot > 0 && <span className="nav-dot" aria-hidden="true" />}
        </span>
      )}
    </NavLink>
  )
}

export function BottomNav() {
  const { data: requests } = useApi('/api/connect/requests')
  const pending = (requests?.incoming.length || 0) + (requests?.opened.length || 0)
  const [open, setOpen] = useState(false)
  const [ideaRequest, setIdeaRequest] = useState(0)   // cada toque en "Idea" abre la captura rápida
  // Dentro de un cofre, lo que se crea con el "+" ya va para esa persona (se puede cambiar)
  const chest = useLocation().pathname.match(/^\/personas\/(\d+)/)?.[1]

  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const [first, second, ...rest] = NAV
  return (
    <>
      {open && (
        <div className="create-backdrop" onClick={() => setOpen(false)}>
          <div className="create-sheet glass glass-thick" role="dialog" aria-modal="true" aria-labelledby="create-title" onClick={(e) => e.stopPropagation()}>
            <span className="sheet-handle" aria-hidden="true" />
            <h2 id="create-title">Guarda un recuerdo</h2>
            <div className="create-grid">
              <button type="button" className="create-idea" aria-haspopup="dialog"
                onClick={() => { setOpen(false); setIdeaRequest((n) => n + 1) }}>
                <span className="create-icon"><Icon name="bulb" /></span>
                <span><strong>Ideas</strong><small>Inspiración para crear nuevos recuerdos</small></span>
              </button>
              {CREATE.map((c) => (
                <Link key={c.kind} to={`/recuerdos/nuevo?tipo=${c.kind}${chest ? `&persona=${chest}` : ''}`} onClick={() => setOpen(false)}>
                  <span className="create-icon"><Icon name={c.icon} /></span>
                  <strong>{c.label}</strong>
                  <small>{c.text}</small>
                </Link>
              ))}
            </div>
            <Link to="/ideas" className="create-more" onClick={() => setOpen(false)}>
              <Icon name="bulb" size={18} /> Ver mis ideas
            </Link>
          </div>
        </div>
      )}
      {ideaRequest > 0 && <Suspense fallback={null}><IdeaLauncher request={ideaRequest} personId={chest ? Number(chest) : null} /></Suspense>}
      <nav className="bottom-nav glass" aria-label="Navegación principal">
        <NavItem {...first} />
        <NavItem {...second} dot={pending} />
        <button type="button" className={`nav-create ${open ? 'open' : ''}`} onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Cerrar' : 'Guardar un recuerdo'} aria-expanded={open}>
          <span className="nav-create-circle"><Icon name="plus" size={24} stroke={2.8} /></span>
        </button>
        {rest.map((n) => <NavItem key={n.to} {...n} />)}
      </nav>
    </>
  )
}

export function AppShell({ children, nav = true }) {
  return (
    <div className="app-shell">
      <main className="screen">{children}</main>
      {nav && <BottomNav />}
    </div>
  )
}
