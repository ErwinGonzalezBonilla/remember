import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { TopBar } from '../../components/ui'

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre',
  'Octubre', 'Noviembre', 'Diciembre']
const SHORT = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']
const WEEKDAY = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

/**
 * Cabecera de las páginas del cofre: flecha atrás, título centrado, corazón de línea fina (decorativo)
 * y "+" a la derecha, que abre la creación de ese tipo con la persona ya puesta (`addTo`) o llama a `onAdd`.
 */
export function ChestBar({ title, addTo, onAdd, addLabel }) {
  let right = null
  if (addTo) right = <Link to={addTo} className="icon-btn" aria-label={addLabel}><Icon name="plus" /></Link>
  else if (onAdd) right = <button type="button" className="icon-btn" onClick={onAdd} aria-label={addLabel}><Icon name="plus" /></button>
  return <TopBar title={title} right={right} deco />
}

const PERIOD_KEY = 'rehomi_periodo'
/** Mes o año, recordado en el móvil para todas las páginas del cofre. */
export function usePeriod() {
  const [period, setPeriod] = useState(() => {
    try { return localStorage.getItem(PERIOD_KEY) === 'year' ? 'year' : 'month' } catch { return 'month' }
  })
  useEffect(() => { try { localStorage.setItem(PERIOD_KEY, period) } catch { /* modo privado */ } }, [period])
  return [period, setPeriod]
}

/** Selector Mes / Año (dos botones con aria-pressed). */
export function PeriodSwitch({ value, onChange }) {
  return (
    <div className="period-switch" role="group" aria-label="Agrupar por">
      {[['month', 'Mes'], ['year', 'Año']].map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
          <Icon name="calendar" size={18} /> {label}
        </button>
      ))}
    </div>
  )
}

/**
 * Agrupa por mes ("Noviembre 2026") o por año ("2026"), en el orden en que llegan.
 * `dateOf(item)` devuelve un Date. Se ordenan de más reciente a más antiguo (o al revés con `ascending`,
 * p. ej. las cápsulas: primero la que antes se abre).
 */
export function groupByPeriod(items, dateOf, period, ascending = false) {
  const sorted = [...items].sort((a, b) => (ascending ? dateOf(a) - dateOf(b) : dateOf(b) - dateOf(a)))
  const groups = []
  for (const it of sorted) {
    const d = dateOf(it)
    const key = period === 'year' ? `${d.getFullYear()}` : `${d.getFullYear()}-${d.getMonth()}`
    const last = groups[groups.length - 1]
    if (last?.key === key) last.items.push(it)
    else groups.push({ key, label: period === 'year' ? `${d.getFullYear()}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, items: [it] })
  }
  return groups
}

/**
 * Bloque plegable. `tone="highlight"`: banda arena con estrella coral ("Momentos destacados (n)").
 * `tone="period"`: cabecera de mes o año con calendario ("Noviembre 2026 ⌄").
 */
export function Fold({ title, count, icon, tone = 'period', defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <section className={`fold is-${tone} ${open ? 'open' : ''}`}>
      <h2 className="fold-h">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          <span className="fold-icon"><Icon name={icon || (tone === 'highlight' ? 'star' : 'calendar')} size={tone === 'highlight' ? 18 : 22} /></span>
          <span className="fold-title">{title}{count != null && ` (${count})`}</span>
          <Icon name="down" size={20} className="fold-chev" />
        </button>
      </h2>
      <div id={id} className="fold-body" hidden={!open}>{children}</div>
    </section>
  )
}

/** Bloque de fecha del diario: NOV / 28 / Vie. */
export function DateBlock({ date }) {
  return (
    <span className="date-block" aria-hidden="true">
      <small>{SHORT[date.getMonth()]}</small>
      <strong>{date.getDate()}</strong>
      <small>{WEEKDAY[date.getDay()]}</small>
    </span>
  )
}

/** Pestañas de dos (Diario / Cartas y notas, Enviadas / Recibidas). */
export function TwoTabs({ tabs, value, onChange, label }) {
  return (
    <div className="two-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-selected={value === t.key}
          aria-controls={`panel-${t.key}`} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.icon && <Icon name={t.icon} size={20} />} {t.label}
        </button>
      ))}
    </div>
  )
}
