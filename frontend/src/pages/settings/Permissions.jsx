import { useEffect, useState } from 'react'
import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'
import { disablePush, enablePush, isIOS, isStandalone, pushStatus, pushSupport } from '../../push'
import { Fold, SetHero, Switch } from './settingsKit'
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

// Estado → texto de la etiqueta. "unknown": el navegador no deja consultarlo (se pedirá al usarlo).
const LABEL = { get granted() { return t('ajustes:permitido') }, get prompt() { return t('ajustes:pedir') }, get denied() { return t('ajustes:bloqueado') }, get unknown() { return t('ajustes:se-pedira-al-usarlo') } }

const PERMS = [
  { key: 'photos', icon: 'image', get title() { return t('ajustes:fotos-y-videos') }, get text() { return t('ajustes:permite-guardar-recuerdos-desde-tu') } },
  { key: 'camera', icon: 'camera', get title() { return t('ajustes:camara') }, get text() { return t('ajustes:permite-tomar-fotografias-y-videos-en') } },
  { key: 'microphone', icon: 'mic', get title() { return t('ajustes:microfono') }, get text() { return t('ajustes:permite-grabar-notas-de-voz-y-videos') } },
  { key: 'notifications', icon: 'bell', get title() { return t('ajustes:notificaciones') }, get text() { return t('ajustes:permite-recibir-avisos-y-recordatorios') } },
]

// Cómo cambiarlo en el móvil si está bloqueado (por permiso)
const howTo = (key) => ({
  camera: {
    ios: [t('ajustes:abre-ajustes-en-el-iphone-safari'),
      t('ajustes:o-en-safari-toca-aa-junto-a-la')],
    android: [t('ajustes:en-chrome-toca-el-icono-a-la-izquierda'),
      t('ajustes:si-usas-rehomi-desde-la-pantalla-de')],
  },
  microphone: {
    ios: [t('ajustes:abre-ajustes-en-el-iphone-safari-2'),
      t('ajustes:o-en-safari-toca-aa-junto-a-la-2')],
    android: [t('ajustes:en-chrome-toca-el-icono-a-la-izquierda-2'),
      t('ajustes:si-usas-rehomi-desde-la-pantalla-de')],
  },
  notifications: {
    ios: [t('ajustes:los-avisos-en-iphone-funcionan-con'),
      t('ajustes:abre-ajustes-en-el-iphone')],
    android: [t('ajustes:en-chrome-toca-el-icono-a-la-izquierda-3'),
      t('ajustes:o-en-ajustes-del-movil-aplicaciones')],
  },
})[key]

async function queryPermission(key) {
  if (key === 'photos') return 'unknown'      // la galería se abre con el selector del sistema: no hay permiso que consultar
  if (key === 'notifications') {
    if (pushSupport() === 'ios-install') return 'unknown'
    if (!('Notification' in window)) return 'unknown'
    if (Notification.permission === 'granted') return 'granted'
    if (Notification.permission === 'denied') return 'denied'
    return 'prompt'
  }
  try {
    const status = await navigator.permissions.query({ name: key })
    return status.state
  } catch {
    return 'unknown'   // Firefox o navegadores sin Permissions API para la cámara o el micrófono
  }
}

/** Pide el permiso de verdad (tiene que ser al tocar un botón). Las notificaciones van con su interruptor. */
async function requestPermission(key) {
  const stream = await navigator.mediaDevices.getUserMedia(key === 'camera' ? { video: true } : { audio: true })
  stream.getTracks().forEach((t) => t.stop())
}

function PermissionRow({ perm }) {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState(false)
  const [note, setNote] = useState('')
  const [push, setPush] = useState(null)      // notificaciones: 'on' | 'off' (interruptor) o por qué no se puede
  const isPush = perm.key === 'notifications'

  useEffect(() => {
    let status
    let alive = true
    const refresh = () => {
      queryPermission(perm.key).then((s) => alive && setState(s))
      if (perm.key === 'notifications') pushStatus().then((s) => alive && setPush(s)).catch(() => {})
    }
    refresh()
    // Si el navegador avisa de cambios (p. ej. al volver de Ajustes), se actualiza solo
    if (perm.key === 'camera' || perm.key === 'microphone') {
      navigator.permissions?.query({ name: perm.key }).then((s) => { status = s; s.onchange = refresh }).catch(() => {})
    }
    document.addEventListener('visibilitychange', refresh)
    return () => { alive = false; if (status) status.onchange = null; document.removeEventListener('visibilitychange', refresh) }
  }, [perm.key])

  async function ask() {
    setBusy(true); setNote('')
    try { await requestPermission(perm.key) } catch { /* rechazado o sin dispositivo */ }
    const s = await queryPermission(perm.key)
    setState(s)
    if (s === 'denied') setHelp(true)
    if (s === 'unknown') setNote(t('ajustes:listo-si-el-navegador-te-lo-ha'))
    setBusy(false)
  }

  async function togglePush() {
    setBusy(true); setNote('')
    try {
      const s = push === 'on' ? await disablePush() : await enablePush()
      setPush(s)
      if (s === 'denied') setHelp(true)
      setState(await queryPermission(perm.key))
    } catch { setNote(t('ajustes:no-se-pudo-cambiar-intentalo-de-nuevo')) }
    setBusy(false)
  }

  const hasSwitch = isPush && (push === 'on' || push === 'off')
  const canAsk = !isPush && perm.key !== 'photos' && state !== 'granted' && state !== 'denied' && state !== null
    && !(!navigator.mediaDevices?.getUserMedia)
  const how = howTo(perm.key)
  const iosInstall = perm.key === 'notifications' && isIOS() && !isStandalone()

  return (
    <li className="perm-row">
      <div className="set-row">
        <span className="set-icon" aria-hidden="true"><Icon name={perm.icon} size={24} /></span>
        <span className="set-text"><strong>{perm.title}</strong><small>{perm.text}</small></span>
        {hasSwitch && <Switch checked={push === 'on'} onChange={togglePush} disabled={busy} label={perm.title} />}
        {state && !hasSwitch && <span className={`perm-state ${state}`}>{LABEL[state]}</span>}
      </div>
      {(canAsk || state === 'denied' || iosInstall) && (
        <div className="perm-actions">
          {canAsk && <button type="button" className="btn btn-ghost btn-sm" onClick={ask} disabled={busy}>{busy ? t('ajustes:pidiendo') : t('ajustes:pedir-permiso')}</button>}
          {how && (state === 'denied' || iosInstall) && (
            <button type="button" className="btn-text" aria-expanded={help} onClick={() => setHelp(!help)}>
              {help ? t('ajustes:ocultar') : t('ajustes:como-cambiarlo-en-el-movil')}
            </button>
          )}
        </div>
      )}
      {note && <p className="muted small perm-note" role="status">{note}</p>}
      {help && how && (
        <div className="perm-help">
          <p><strong>{t('ajustes:iphone')}</strong></p>
          <ul>{how.ios.map((t) => <li key={t}>{t}</li>)}</ul>
          <p><strong>{t('ajustes:android')}</strong></p>
          <ul>{how.android.map((t) => <li key={t}>{t}</li>)}</ul>
          <p className="muted small">{t('ajustes:despues-vuelve-a-rehomi-el-estado-se')}</p>
        </div>
      )}
    </li>
  )
}

/** Ajustes → Permisos y privacidad. */
export default function Permissions() {
  return (
    <AppShell>
      <TopBar title={t('ajustes:permisos-y-privacidad')} deco />
      <SetHero icon="lock" title={t('ajustes:tu-privacidad-es-importante')} text={t('ajustes:tu-controlas-los-permisos-de-la')} />

      <section aria-labelledby="perm-title" className="set-section">
        <h2 id="perm-title" className="set-title">{t('ajustes:permisos-de-la-aplicacion')}</h2>
        <p className="muted small set-lead">{t('ajustes:permisos-que-usa-rehomi-para-que')}</p>
        <ul className="card set-list perm-list">
          {PERMS.map((p) => <PermissionRow key={p.key} perm={p} />)}
        </ul>
      </section>

      <section aria-labelledby="priv-title" className="set-section">
        <h2 id="priv-title" className="set-title">{t('ajustes:privacidad-de-tus-recuerdos')}</h2>
        <div className="card set-list">
          <Fold icon="users" title={t('ajustes:quien-puede-ver-mis-recuerdos')} subtitle={t('ajustes:cada-conexion-es-privada-y-solo-la-ven')}>
            <ul className="priv-list">
              <li><Rich k="ajustes:un-recuerdo-lo-ves-tu-que-lo-guardaste" c={[<b />]} /></li>
              <li>{t('ajustes:lo-que-guardas-con-una-persona-no-lo')}</li>
              <li>{t('ajustes:las-ideas-son-privadas-hasta-que')}</li>
              <li>{t('ajustes:una-capsula-del-tiempo-solo-muestra')}</li>
              <li>{t('ajustes:el-cofre-de-un-hijo-o-hija-menor-solo')}</li>
              <li>{t('ajustes:si-os-desconectais-el-acceso-se-cierra')}</li>
            </ul>
          </Fold>
          <Fold icon="lock" title={t('ajustes:como-protegemos-tus-datos')} subtitle={t('ajustes:tus-recuerdos-se-guardan-de-forma')}>
            <ul className="priv-list">
              <li>{t('ajustes:tu-contrasena-se-guarda-cifrada-nunca')}</li>
              <li>{t('ajustes:tus-archivos-se-guardan-con-nombres')}</li>
              <li>{t('ajustes:puedes-activar-la-verificacion-en-dos')}</li>
              <li>{t('ajustes:si-eliminas-tu-cuenta-se-borran-tus')}</li>
            </ul>
          </Fold>
        </div>
      </section>

      <div className="private-note info-note">
        <Icon name="info" size={20} />
        <span><strong>{t('ajustes:importante')}</strong><small>{t('ajustes:puedes-modificar-los-permisos-en')}</small></span>
      </div>
    </AppShell>
  )
}
