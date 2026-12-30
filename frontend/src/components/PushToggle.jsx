import { useEffect, useId, useState } from 'react'
import { disablePush, enablePush, pushStatus } from '../push'
import Icon from './Icon'
import { t } from '../i18n/index.js'

/** Título y explicación de cada estado (tarjeta), y el texto de la fila de Ajustes. */
const textOf = (status) => ({
  on: { title: t('avisos:notificaciones-activadas-en-este-movil'), text: t('avisos:te-avisaremos-cuando-guarden-un'), row: t('avisos:activadas-en-este-movil') },
  off: { title: t('avisos:activa-las-notificaciones-en-este'), text: t('avisos:te-avisaremos-cuando-guarden-un'), row: t('avisos:recibe-avisos-de-tus-personas-en-este') },
  denied: { title: t('avisos:las-notificaciones-estan-bloqueadas'), text: t('avisos:activalas-en-los-ajustes-del-navegador') },
  'ios-install': { title: t('avisos:notificaciones-en-el-iphone'), text: t('avisos:primero-anade-rehomi-a-tu-pantalla-de') },
  unsupported: { title: t('avisos:este-navegador-no-admite'), text: t('avisos:prueba-con-chrome-en-android-o-con-la'), row: t('avisos:este-navegador-no-admite-2') },
})[status]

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
          <strong id={labelId}>{t('avisos:notificaciones')}</strong>
          <small id={helpId}>{status ? textOf(status).row || textOf(status).text : t('avisos:comprobando')}</small>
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
    catch { setError(t('avisos:no-se-pudieron-cambiar-las')) }
    finally { setBusy(false) }
  }

  const { title, text } = textOf(status)
  return (
    <div className={`push-card ${status}`}>
      <span className="hl-icon"><Icon name="bell" size={20} /></span>
      <span className="push-text"><strong>{title}</strong><small>{text}</small>{error && <small className="danger">{error}</small>}</span>
      {(status === 'off' || status === 'on') && (
        <button type="button" role="switch" aria-checked={status === 'on'} aria-label={t('avisos:notificaciones-en-este-movil')} disabled={busy}
          className={`switch ${status === 'on' ? 'on' : ''}`} onClick={toggle}>
          <span className="switch-knob" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
