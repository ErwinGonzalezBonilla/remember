import { useId, useState } from 'react'
import { buzz, setVibrateEnabled, vibrateEnabled } from '../vibration'
import Icon from './Icon'
import { t } from '../i18n/index.js'

/** Ajustes → "Vibrar con las notificaciones" (en este móvil; activado por defecto). `row`: fila de la lista de Ajustes. */
export default function VibrateToggle({ row = false }) {
  const [on, setOn] = useState(vibrateEnabled)
  const labelId = useId()
  const helpId = useId()

  async function toggle() {
    const next = !on
    setOn(next)
    await setVibrateEnabled(next)
    if (next) buzz([120])   // una vibración corta para notar que está activado (si el móvil lo admite)
  }

  return (
    <div className={row ? 'set-row' : 'vibrate-card'}>
      {row ? <span className="set-icon" aria-hidden="true"><Icon name="wave" size={22} /></span>
        : <span className="hl-icon"><Icon name="bell" size={20} /></span>}
      <span className={row ? 'set-text' : 'push-text'}>
        <strong id={labelId}>{row ? t('ajustes:vibracion') : t('ajustes:vibrar-con-las-notificaciones')}</strong>
        <small id={helpId}>
          {row ? t('ajustes:vibrar-al-recibir-un-aviso-en-iphone')
            : t('ajustes:en-iphone-la-vibracion-depende-de')}
        </small>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={labelId} aria-describedby={helpId}
        className={`switch ${on ? 'on' : ''}`} onClick={toggle}>
        <span className="switch-knob" aria-hidden="true" />
      </button>
    </div>
  )
}
