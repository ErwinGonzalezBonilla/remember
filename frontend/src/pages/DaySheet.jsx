import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import Rich from '../i18n/Rich'
import Icon from '../components/Icon'
import { Avatar, ErrorBox, formatDate } from '../components/ui'
import { formatDayMonth, formatLongDate } from '../dates'
import { EventIcon, title } from './calendarEvents'
import { useSheetDrag } from './memories/CommentsSheet'
import { t } from '../i18n/index.js'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** "Martes 22 de diciembre de 2026" (con el formato de fecha elegido en Ajustes) */
export const longDate = (d) => formatLongDate(d, { weekday: true }).replace(/^./, (c) => c.toUpperCase())
/** "2026-12-22" (fecha local, sin pasar por UTC) */
export const isoDay = (d) => d.toLocaleDateString('sv')

/** Lo que se envía al guardar una persona: el PUT la reemplaza entera, así que van todos sus campos. */
const personBody = (p) => ({
  name: p.name, relation: p.relation, relation_label: p.relation_label, nickname: p.nickname, nickname_emoji: p.nickname_emoji,
  birth_date: p.birth_date, special_date: p.special_date, special_label: p.special_label, note: p.note,
})

/** Anotar un cumpleaños o una fecha especial de una persona en el día tocado. */
function AddDateForm({ date, people, onSaved, onCancel }) {
  const [personId, setPersonId] = useState(null)
  const [type, setType] = useState('birthday')
  const [label, setLabel] = useState('')
  // Para un cumpleaños el año del día tocado no sirve (sería el año en que nació): se pide aparte.
  const [year, setYear] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const person = people.find((p) => p.id === personId)
  const heading = useRef(null)
  useEffect(() => { heading.current?.focus() }, [])   // al abrir el formulario, el foco va a él
  const field = type === 'birthday' ? 'birth_date' : 'special_date'
  const current = person?.[field]

  function changeType(t) {
    setType(t)
    setYear(t === 'birthday' ? '' : String(date.getFullYear()))
    setError('')
  }

  async function save(e) {
    e.preventDefault()
    if (!person) return setError(t('calendario:elige-a-que-persona-se-lo-anotas'))
    const y = Number(year)
    if (!Number.isInteger(y) || y < 1900 || y > 2100) {
      return setError(type === 'birthday' ? t('calendario:escribe-el-ano-en-que-nacio-por') : t('calendario:escribe-el-ano-por-ejemplo-2015'))
    }
    const day = new Date(y, date.getMonth(), date.getDate())
    if (day.getMonth() !== date.getMonth()) return setError(t('calendario:no-tiene-29-de-febrero-elige-otro-ano', { y }))
    const body = { ...personBody(person), [field]: isoDay(day) }
    if (type === 'special') body.special_label = label.trim() || null
    setError('')
    setBusy(true)
    try {
      onSaved(await api(`/api/people/${person.id}`, { method: 'PUT', body }), type)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form className="day-form" onSubmit={save} aria-labelledby="day-form-title">
      <h3 id="day-form-title" className="day-form-title" ref={heading} tabIndex={-1}>{t('calendario:anotar-una-fecha-especial')}</h3>
      <div className="recipient-row" role="radiogroup" aria-label={t('calendario:de-quien-es')}>
        {people.map((p) => {
          const on = p.id === personId
          return (
            <button type="button" key={p.id} role="radio" aria-checked={on} className={`recipient ${on ? 'on' : ''}`}
              onClick={() => { setPersonId(p.id); setError('') }} aria-label={p.name}>
              <span className="recipient-face">
                <Avatar name={p.name} src={p.photo_url} size={50} />
                {on && <span className="recipient-check"><Icon name="check" size={13} /></span>}
              </span>
              <span className="recipient-name">{p.name.split(' ')[0]}</span>
            </button>
          )
        })}
      </div>

      <div className="chips" role="radiogroup" aria-label={t('calendario:tipo-de-fecha')}>
        {[['birthday', t('calendario:cumpleanos')], ['special', t('calendario:fecha-especial')]].map(([t, text]) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} className={`chip ${type === t ? 'active' : ''}`}
            onClick={() => changeType(t)}>{text}</button>
        ))}
      </div>

      <div className={type === 'special' ? 'day-form-row' : ''}>
        {type === 'special' && (
          <div className="field">
            <label htmlFor="day-label">{t('calendario:nombre')}</label>
            <input id="day-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={t('calendario:aniversario')} />
          </div>
        )}
        <div className="field">
          <label htmlFor="day-year">{type === 'birthday' ? t('calendario:ano-en-que-nacio') : t('calendario:ano')}</label>
          <input id="day-year" inputMode="numeric" pattern="[0-9]*" maxLength={4} value={year} required
            onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} placeholder={type === 'birthday' ? '1990' : String(date.getFullYear())}
            aria-describedby="day-year-hint" />
        </div>
      </div>
      <small id="day-year-hint" className="hint">
        {type === 'birthday' ? t('calendario:se-repetira-cumple', { day: formatDayMonth(date) }) : t('calendario:se-repetira', { day: formatDayMonth(date) })}
      </small>

      {current && (
        <p className="day-replace" role="status">
          <Icon name="refresh" size={16} />
          <span>
            <Rich k={type === 'birthday' ? 'calendario:ya-tiene-cumple' : person.special_label ? 'calendario:ya-tiene-fecha-llamada' : 'calendario:ya-tiene-fecha'}
              v={{ name: person.name.split(' ')[0], label: person.special_label, date: formatDate(current) }} c={[<b />]} />
          </span>
        </p>
      )}
      <ErrorBox error={error} />
      <div className="row-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>{t('calendario:cancelar')}</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? t('calendario:guardando') : current ? t('calendario:reemplazar-fecha') : t('calendario:guardar-fecha')}</button>
      </div>
    </form>
  )
}

/**
 * Panel de un día del calendario: lo que hay anotado y qué se puede hacer ese día.
 * `events`: los del día (cumpleaños y fechas especiales), ya con `date` y `years` de ese año.
 */
export default function DaySheet({ date, events, people, today, onClose, onPersonSaved, personId = null }) {
  const forWho = personId ? `&persona=${personId}` : ''
  const [adding, setAdding] = useState(false)
  const [saved, setSaved] = useState('')
  const sheet = useRef(null)
  const { dy, handlers } = useSheetDrag(onClose)
  const iso = isoDay(date)
  const canCapsule = date >= today          // hoy o un día futuro
  const canMemory = date <= today           // hoy o un día pasado

  // Al abrir, el foco entra en el panel; al cerrar vuelve a donde estaba (el día tocado).
  useEffect(() => {
    const before = document.activeElement
    sheet.current?.querySelector('h2')?.focus()
    const html = document.documentElement
    const prev = html.style.overflow
    html.style.overflow = 'hidden'   // que no se mueva el calendario por detrás
    return () => { html.style.overflow = prev; before?.focus?.() }
  }, [])

  // Escape cierra; Tab no se sale del panel mientras está abierto.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
      if (e.key !== 'Tab' || !sheet.current) return
      const items = [...sheet.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null)
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === first || !sheet.current.contains(document.activeElement))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Al cerrar el formulario, el foco vuelve al título del panel (si no, se perdería)
  const focusTitle = () => requestAnimationFrame(() => sheet.current?.querySelector('h2')?.focus())

  function onSaved(person, type) {
    onPersonSaved(person)
    setAdding(false)
    focusTitle()
    setSaved(t(type === 'birthday' ? 'calendario:anotado-cumple' : person.special_label ? 'calendario:anotado-fecha-llamada' : 'calendario:anotado-fecha',
      { name: person.name.split(' ')[0], label: person.special_label }))
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section ref={sheet} className="sheet day-sheet glass glass-thick" role="dialog" aria-modal="true" aria-labelledby="day-title"
        style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}>
        <div className="sheet-grab" {...handlers}>
          <span className="sheet-handle" aria-hidden="true" />
        </div>
        <div className="sheet-body">
          <header className="day-head">
            <h2 id="day-title" className="sheet-title" tabIndex={-1}>{longDate(date)}</h2>
            <button type="button" className="icon-btn day-close" onClick={onClose} aria-label={t('calendario:cerrar')}><Icon name="x" size={20} /></button>
          </header>

          {events.length ? (
            <ul className="day-events" aria-label={t('calendario:anotado-este-dia')}>
              {events.map((e) => (
                <li key={e.key}>
                  {/* Cápsulas: título, quién y su estado (de las recibidas cerradas no se sabe nada más) */}
                  <Link to={e.to} className="day-event">
                    <EventIcon e={e} />
                    <span className="day-event-text">
                      <strong>{title(e)}</strong>
                      {e.detail && <small>{e.detail}</small>}
                    </span>
                    <Icon name="chevron" size={16} className="cal-event-go" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="muted day-none">{t('calendario:nada-anotado-este-dia-2')}</p>}
          {saved && <p className="alert alert-ok" role="status">{saved}</p>}

          {!adding && (
            <div className="day-actions">
              {canCapsule && (
                <Link to={`/capsulas/nueva?fecha=${iso}${forWho}`} className="day-action">
                  <span className="day-action-icon is-capsule"><Icon name="lock" size={20} /></span>
                  <span>{t('calendario:crear-una-capsula-que-se-abra-este-dia')}</span>
                </Link>
              )}
              {canMemory && (
                <Link to={`/recuerdos/nuevo?fecha=${iso}${forWho}`} className="day-action">
                  <span className="day-action-icon is-memory"><Icon name="camera" size={20} /></span>
                  <span>{t('calendario:guardar-un-recuerdo-de-este-dia')}</span>
                </Link>
              )}
              {people.length > 0 ? (
                <button type="button" className="day-action" onClick={() => { setAdding(true); setSaved('') }}>
                  <span className="day-action-icon is-date"><Icon name="cake" size={20} /></span>
                  <span>{t('calendario:anotar-una-fecha-especial')}</span>
                </button>
              ) : (
                <Link to="/personas/nueva" className="day-action">
                  <span className="day-action-icon is-date"><Icon name="cake" size={20} /></span>
                  <span>{t('calendario:para-anotar-una-fecha-primero-anade-a')}</span>
                </Link>
              )}
            </div>
          )}
          {adding && <AddDateForm date={date} people={people} onSaved={onSaved} onCancel={() => { setAdding(false); focusTitle() }} />}
        </div>
      </section>
    </>
  )
}
