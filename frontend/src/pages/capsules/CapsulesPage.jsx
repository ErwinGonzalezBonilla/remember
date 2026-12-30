import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { Jar } from '../../components/Illustrations'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { ChestBar, PeriodSwitch, TwoTabs, groupByPeriod, usePeriod } from '../chest/chestKit'
import CapsuleCard from './CapsuleCard'
import { isReady, remainingText } from './capsuleUtils'
import { language, t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

const statusOptions = () => [['all', t('capsulas:todas')], ['sealed', t('capsulas:selladas')], ['open', t('capsulas:abiertas')], ['draft', t('capsulas:borradores')]]
const plain = (s = '') => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
const time = (c) => new Date(c.open_at).getTime()

/** Con quién es cada cápsula: quien te la dejó (Recibidas) o para quién es (Enviadas). */
function connectionOf(c) {
  if (!c.is_author) return { key: `de:${c.author_id}`, name: c.author_name, photo: c.author_avatar }
  if (!c.person) return { key: 'nadie', name: t('capsulas:sin-destinatario'), photo: null }
  return { key: `para:${c.person.id}`, name: c.person.name, photo: c.person.photo_url }
}

/** Dentro de un grupo: las listas primero, luego por fecha de apertura, los borradores y al final las ya vistas. */
function rank(c, now) {
  if (isReady(c, now)) return 0
  return { sealed: 1, draft: 2, open: 3 }[c.status]
}

function buildGroups(list, now) {
  const map = new Map()
  for (const c of list) {
    const who = connectionOf(c)
    if (!map.has(who.key)) map.set(who.key, { ...who, capsules: [] })
    map.get(who.key).capsules.push(c)
  }
  const groups = [...map.values()].map((g) => {
    g.capsules.sort((a, b) => rank(a, now) - rank(b, now) || (a.status === 'open' ? time(b) - time(a) : time(a) - time(b)))
    g.ready = g.capsules.filter((c) => isReady(c, now)).length
    g.next = g.capsules.find((c) => c.status === 'sealed' && time(c) > now) || null
    return g
  })
  // Las que se pueden abrir ya, arriba; después, la que antes se abra.
  return groups.sort((a, b) => (b.ready > 0) - (a.ready > 0)
    || (a.next ? time(a.next) : Infinity) - (b.next ? time(b.next) : Infinity)
    || a.name.localeCompare(b.name, language()))
}

function summary(g, received) {
  const n = g.capsules.length
  const count = t('capsulas:n-capsulas', { count: n })
  if (g.ready) return `${count} · ${t(received ? 'capsulas:listas-recibidas' : 'capsulas:listas-enviadas', { count: g.ready })}`
  if (g.next) return `${count} · ${t(n === 1 ? 'capsulas:se-abre' : 'capsulas:la-proxima-se-abre', { when: remainingText(g.next.open_at) })}`
  const drafts = g.capsules.filter((c) => c.status === 'draft').length
  if (drafts === n) return `${count} · ${t('capsulas:en-borrador')}`
  return `${count} · ${t('capsulas:ya-abiertas', { count: n })}`
}

function FilterMenu({ status, onStatus, query, onQuery, options }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const button = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = (ev) => { if (!ref.current?.contains(ev.target)) setOpen(false) }
    // Con Escape, el foco vuelve al botón (si no, se perdería al desaparecer el menú)
    const onKey = (ev) => { if (ev.key === 'Escape') { setOpen(false); button.current?.focus() } }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])
  const active = status !== 'all' || query.trim()
  return (
    <div className="cal-filter" ref={ref}>
      <button type="button" ref={button} className={`icon-btn ${active ? 'on' : ''}`} onClick={() => setOpen((o) => !o)}
        aria-label={t('capsulas:filtrar-capsulas')} aria-haspopup="dialog" aria-expanded={open}>
        <Icon name="sliders" />
        {active && <span className="cal-filter-dot" aria-hidden="true" />}
      </button>
      {open && (
        <div className="cal-filter-menu capsule-filter-menu glass glass-thick" role="dialog" aria-label={t('capsulas:filtrar-capsulas')}>
          <label className="capsule-search">
            <Icon name="user" size={16} />
            <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={t('capsulas:buscar-persona')}
              aria-label={t('capsulas:buscar-persona-por-nombre')} autoFocus />
          </label>
          <small className="capsule-filter-label">{t('capsulas:estado')}</small>
          <div role="radiogroup" aria-label={t('capsulas:estado')}>
            {options.map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={status === id} onClick={() => onStatus(id)}>
                <span>{label}</span>{status === id && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
          {active && (
            <button type="button" className="capsule-filter-clear"
              onClick={() => { onStatus('all'); onQuery(''); setOpen(false); button.current?.focus() }}>
              {t('capsulas:quitar-filtros')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Dentro de un grupo, por mes o año de apertura (solo en el cofre, con el selector Mes / Año). */
function ByPeriod({ capsules, period }) {
  return groupByPeriod(capsules, (c) => new Date(c.open_at), period, true).map((p) => (
    <div key={p.key} className="capsule-period">
      <h3 className="capsule-period-title"><Icon name="calendar" size={16} /> {p.label}</h3>
      {p.items.map((c) => <CapsuleCard key={c.id} c={c} grouped />)}
    </div>
  ))
}

function Group({ g, open, onToggle, received, period }) {
  const id = `grupo-${g.key.replace(/[^a-z0-9]/gi, '-')}`
  return (
    <section className={`capsule-group ${open ? 'open' : ''} ${g.ready ? 'ready' : ''}`}>
      <button type="button" className="capsule-group-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <Avatar name={g.name} src={g.photo} size={46} />
        <span className="capsule-group-text">
          <strong>{g.key === 'nadie' ? g.name : received ? t('capsulas:de-4', { name: g.name }) : t('capsulas:para', { name: g.name })}</strong>
          <small>{summary(g, received)}</small>
        </span>
        {g.ready > 0 && <span className="capsule-group-badge" aria-hidden="true"><Icon name="gift" size={16} /></span>}
        <Icon name="down" size={20} className="capsule-group-chev" />
      </button>
      <div className="capsule-group-body" id={id} hidden={!open}>
        {period ? <ByPeriod capsules={g.capsules} period={period} />
          : g.capsules.map((c) => <CapsuleCard key={c.id} c={c} grouped />)}
      </div>
    </section>
  )
}

/** `person`: dentro de un cofre, solo las cápsulas entre tú y esa persona (enviadas y recibidas). */
export default function CapsulesPage({ person = null }) {
  const { data, loading, error } = useApi(person ? `/api/capsules?person_id=${person.id}` : '/api/capsules')
  const name = person?.name.split(' ')[0]
  const createTo = person ? `/capsulas/nueva?persona=${person.id}` : '/capsulas/nueva'
  const [tab, setTab] = useState(null)
  const [status, setStatus] = useState('all')
  const [query, setQuery] = useState('')
  const [toggled, setToggled] = useState({})   // grupos que la persona abrió o cerró a mano
  const [period, setPeriod] = usePeriod()
  // Por defecto: "Recibidas" si te han dejado alguna; si no, "Enviadas".
  const current = tab || (data?.received.length ? 'received' : 'sent')
  const received = current === 'received'
  const list = data?.[current] || []
  const options = received ? statusOptions().filter(([id]) => id !== 'draft') : statusOptions()
  const now = Date.now()

  const shown = status === 'all' ? list
    : list.filter((c) => (status === 'sealed' ? c.status === 'sealed' && time(c) > now : c.status === status
      || (status === 'open' && c.status === 'sealed' && time(c) <= now)))
  const q = plain(query)
  const groups = buildGroups(shown, now).filter((g) => !q || plain(g.name).includes(q))
  const filtering = status !== 'all' || q

  function changeTab(k) {
    setTab(k)
    setToggled({})
    if (k === 'received' && status === 'draft') setStatus('all')
  }

  return (
    <AppShell>
      {person
        ? <ChestBar title={t('capsulas:capsulas-del-tiempo')} addTo={createTo} addLabel={t('capsulas:crear-una-capsula-para', { name })} />
        : <TopBar title={t('capsulas:capsulas-del-tiempo')}
            right={<Link to={createTo} className="icon-btn" aria-label={t('capsulas:crear-una-capsula')}><Icon name="plus" /></Link>} />}
      {person && <PeriodSwitch value={period} onChange={setPeriod} />}
      <section className="capsule-hero">
        <span className="capsule-hero-icon"><Icon name="hourglass" size={24} /></span>
        <h2>{t('capsulas:un-regalo-para-el-futuro')}</h2>
        <p>{t('capsulas:guarda-una-carta-fotos-videos-o-audios')}</p>
        <Jar className="capsule-hero-illus" />
        <Link to={createTo} className="btn btn-coral"><Icon name="plus" size={18} /> {t('capsulas:crear-una-capsula')}</Link>
      </section>

      <div className="capsule-tabs">
        <TwoTabs label={t('capsulas:capsulas')} value={current} onChange={changeTab} tabs={[
          { key: 'sent', icon: 'send', label: t('capsulas:enviadas') + (data ? ` (${data.sent.length})` : '') },
          { key: 'received', icon: 'inbox', label: t('capsulas:recibidas') + (data ? ` (${data.received.length})` : '') },
        ]} />
        {data && list.length > 0 && !person && (
          <FilterMenu status={status} onStatus={setStatus} query={query} onQuery={setQuery} options={options} />
        )}
      </div>

      <ErrorBox error={error} />
      {loading && !data && <Spinner />}
      {data && !list.length && (
        received
          ? <EmptyState icon="gift" title={t('capsulas:aun-no-te-han-dejado-ninguna')}
              text={person
                ? (person.is_linked ? t('capsulas:cuando-selle-una-capsula-para-ti', { name })
                  : t('capsulas:podra-dejarte-capsulas-cuando-se', { name }))
                : t('capsulas:cuando-alguien-conectado-contigo-selle')} />
          : <EmptyState icon="lock" title={t('capsulas:todavia-no-has-creado-ninguna')}
              text={t('capsulas:una-carta-para-su-cumpleanos-numero-18')}
              action={<Link to={createTo} className="btn btn-primary">{t('capsulas:crear-mi-primera-capsula')}</Link>} />
      )}
      {data && list.length > 0 && !groups.length && (
        <div className="capsule-none">
          <p className="muted">{t('capsulas:ninguna-capsula-coincide-con-el-filtro')}</p>
          <button type="button" className="btn-text" onClick={() => { setStatus('all'); setQuery('') }}>{t('capsulas:quitar-filtros')}</button>
        </div>
      )}
      <div className="stack-sm" role="tabpanel" id={`panel-${current}`} aria-labelledby={`tab-${current}`}>
        {groups.map((g) => {
          // En el cofre solo hay un grupo (esa persona): abierto de entrada
          const open = toggled[g.key] ?? (g.ready > 0 || ((!!filtering || !!person) && groups.length === 1))
          return <Group key={g.key} g={g} open={open} received={received} period={person ? period : null}
            onToggle={() => setToggled((t) => ({ ...t, [g.key]: !open }))} />
        })}
      </div>

      <aside className="private-note">
        <Icon name="shield" size={28} />
        <p><Rich k="capsulas:espacio-privado-solo-la-persona" c={[<strong />]} /></p>
      </aside>
    </AppShell>
  )
}
