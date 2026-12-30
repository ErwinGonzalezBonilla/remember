import { useState } from 'react'
import { t } from '../../i18n/index.js'

/** Se guarda la clave (en español, como siempre) y se enseña en el idioma de quien mira. */
const LABELS = {
  'Primeros pasos': () => t('recuerdos:hito-primeros-pasos'), 'Primera palabra': () => t('recuerdos:hito-primera-palabra'),
  'Primer diente': () => t('recuerdos:hito-primer-diente'), 'Primer día de cole': () => t('recuerdos:hito-primer-dia-de-cole'),
  Cumpleaños: () => t('recuerdos:hito-cumpleanos'), Aniversario: () => t('recuerdos:hito-aniversario'),
  Graduación: () => t('recuerdos:hito-graduacion'), Viaje: () => t('recuerdos:hito-viaje'), Mudanza: () => t('recuerdos:hito-mudanza'),
}
export const MILESTONES = Object.keys(LABELS)
export const milestoneLabel = (m) => (Object.hasOwn(LABELS, m) ? LABELS[m]() : m)
export const MILESTONE_MAX = 40

/** Insignia "⭐ Primeros pasos". */
export function MilestoneBadge({ milestone, className = '' }) {
  if (!milestone) return null
  return <span className={`milestone-badge ${className}`}><span aria-hidden="true">⭐</span> {milestoneLabel(milestone)}</span>
}

/** "¿Es un momento especial?": chips de hitos y "Otro…" con texto libre. Tocar el elegido lo quita. */
export function MilestonePicker({ value, onChange }) {
  const [other, setOther] = useState(Boolean(value) && !MILESTONES.includes(value))

  function choose(m) {
    setOther(false)
    onChange(value === m ? '' : m)
  }

  function toggleOther() {
    setOther((o) => !o)
    onChange('')
  }

  return (
    <div className="field">
      <label id="ms-label">{t('recuerdos:es-un-momento-especial')} <small className="muted">{t('recuerdos:opcional')}</small></label>
      <div className="chips" role="radiogroup" aria-labelledby="ms-label">
        {MILESTONES.map((m) => (
          <button type="button" key={m} role="radio" aria-checked={!other && value === m}
            className={`chip chip-coral ${!other && value === m ? 'active' : ''}`} onClick={() => choose(m)}>{milestoneLabel(m)}</button>
        ))}
        <button type="button" role="radio" aria-checked={other}
          className={`chip chip-coral ${other ? 'active' : ''}`} onClick={toggleOther}>{t('recuerdos:otro')}</button>
      </div>
      {other && (
        <>
          <input id="ms-other" aria-label={t('recuerdos:momento-especial')} value={value} maxLength={MILESTONE_MAX} autoFocus
            onChange={(e) => onChange(e.target.value.slice(0, MILESTONE_MAX))} placeholder={t('recuerdos:primera-vez-en-bici')} />
          <small className="hint">{value.length}/{MILESTONE_MAX}</small>
        </>
      )}
    </div>
  )
}
