import { useEffect, useId, useState } from 'react'
import { disablePush, enablePush, pushStatus } from '../push'
import Icon from './Icon'

const TEXT = {
  on: ['Notificaciones activadas en este móvil', 'Te avisaremos cuando guarden un recuerdo contigo, comenten o te escriban.'],
  off: ['Activa las notificaciones en este móvil', 'Te avisaremos cuando guarden un recuerdo contigo, comenten o te escriban.'],
  denied: ['Las notificaciones están bloqueadas', 'Actívalos en los ajustes del navegador o del móvil para Rehomi, y vuelve aquí.'],
  'ios-install': ['Notificaciones en el iPhone', 'Primero añade Rehomi a tu pantalla de inicio: en Safari toca Compartir → "Añadir a pantalla de inicio" y ábrela desde el icono.'],
  unsupported: ['Este navegador no admite notificaciones', 'Prueba con Chrome en Android o con la app añadida a la pantalla de inicio en el iPhone.'],
}

// Ajustes → Preferencias → Notificaciones (fila con interruptor)
const ROW_TEXT = {
  on: 'Activadas en este móvil.',
  off: 'Recibe avisos de tus personas en este móvil.',
  denied: TEXT.denied[1],
  'ios-install': TEXT['ios-install'][1],
  unsupported: TEXT.unsupported[0] + '.',
}

/**
 * Tarjeta para activar o desactivar los avisos en el móvil. `compact` la oculta si ya están activados.
 * `row`: fila con interruptor para la lista de Ajustes (el mismo interruptor de siempre).
 */
export default function PushToggle({ compact = false, row = false }) {
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const labelId = useId()
  const helpId = useId()

  useEffect(() => { pushStatus().then(setStatus).catch(() => setStatus('unsupported')) }, [])
  if (row) {
    const usable = status === 'on' || status === 'off'
    return (
      <div className="set-row">
        <span className="set-icon" aria-hidden="true"><Icon name="bell" size={22} /></span>
        <span className="set-text">
          <strong id={labelId}>Notificaciones</strong>
          <small id={helpId}>{status ? ROW_TEXT[status] : 'Comprobando…'}</small>
          {error && <small className="danger" role="alert">{error}</small>}
        </span>
        <button type="button" role="switch" aria-checked={status === 'on'} aria-labelledby={labelId} aria-describedby={helpId}
          className={`switch ${status === 'on' ? 'on' : ''}`} disabled={!usable || busy} onClick={() => toggle()}>
          <span className="switch-knob" aria-hidden="true" />
        </button>
      </div>
    )
  }
  if (!status || (compact && status !== 'off')) return null

  async function toggle() {
    setBusy(true); setError('')
    try { setStatus(status === 'on' ? await disablePush() : await enablePush()) }
    catch { setError('No se pudieron cambiar las notificaciones. Inténtalo de nuevo.') }
    finally { setBusy(false) }
  }

  const [title, text] = TEXT[status]
  return (
    <div className={`push-card ${status}`}>
      <span className="hl-icon"><Icon name="bell" size={20} /></span>
      <span className="push-text"><strong>{title}</strong><small>{text}</small>{error && <small className="danger">{error}</small>}</span>
      {(status === 'off' || status === 'on') && (
        <button type="button" role="switch" aria-checked={status === 'on'} aria-label="Notificaciones en este móvil" disabled={busy}
          className={`switch ${status === 'on' ? 'on' : ''}`} onClick={toggle}>
          <span className="switch-knob" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
