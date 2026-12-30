import { useEffect, useState } from 'react'
import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'
import { disablePush, enablePush, isIOS, isStandalone, pushStatus, pushSupport } from '../../push'
import { Fold, SetHero, Switch } from './settingsKit'

// Estado → texto de la etiqueta. "unknown": el navegador no deja consultarlo (se pedirá al usarlo).
const LABEL = { granted: 'Permitido', prompt: 'Pedir', denied: 'Bloqueado', unknown: 'Se pedirá al usarlo' }

const PERMS = [
  { key: 'photos', icon: 'image', title: 'Fotos y vídeos', text: 'Permite guardar recuerdos desde tu galería. Tú eliges qué archivos compartir cada vez.' },
  { key: 'camera', icon: 'camera', title: 'Cámara', text: 'Permite tomar fotografías y vídeos en Rehomi, y escanear códigos QR.' },
  { key: 'microphone', icon: 'mic', title: 'Micrófono', text: 'Permite grabar notas de voz y vídeos con audio.' },
  { key: 'notifications', icon: 'bell', title: 'Notificaciones', text: 'Permite recibir avisos y recordatorios.' },
]

// Cómo cambiarlo en el móvil si está bloqueado (por permiso)
const HOW_TO = {
  camera: {
    ios: ['Abre Ajustes en el iPhone → Safari → Cámara y elige «Preguntar» o «Permitir».',
      'O, en Safari, toca «aA» junto a la dirección → Ajustes del sitio web → Cámara.'],
    android: ['En Chrome, toca el icono a la izquierda de la dirección → Permisos → Cámara → Permitir.',
      'Si usas Rehomi desde la pantalla de inicio: mantén pulsado su icono → Información de la app → Permisos.'],
  },
  microphone: {
    ios: ['Abre Ajustes en el iPhone → Safari → Micrófono y elige «Preguntar» o «Permitir».',
      'O, en Safari, toca «aA» junto a la dirección → Ajustes del sitio web → Micrófono.'],
    android: ['En Chrome, toca el icono a la izquierda de la dirección → Permisos → Micrófono → Permitir.',
      'Si usas Rehomi desde la pantalla de inicio: mantén pulsado su icono → Información de la app → Permisos.'],
  },
  notifications: {
    ios: ['Los avisos en iPhone funcionan con Rehomi añadida a la pantalla de inicio (iOS 16.4 o posterior).',
      'Abre Ajustes en el iPhone → Notificaciones → Rehomi y activa «Permitir notificaciones».'],
    android: ['En Chrome, toca el icono a la izquierda de la dirección → Permisos → Notificaciones → Permitir.',
      'O en Ajustes del móvil → Aplicaciones → Chrome (o Rehomi) → Notificaciones.'],
  },
}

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
    if (s === 'unknown') setNote('Listo. Si el navegador te lo ha preguntado, ya está guardado.')
    setBusy(false)
  }

  async function togglePush() {
    setBusy(true); setNote('')
    try {
      const s = push === 'on' ? await disablePush() : await enablePush()
      setPush(s)
      if (s === 'denied') setHelp(true)
      setState(await queryPermission(perm.key))
    } catch { setNote('No se pudo cambiar. Inténtalo de nuevo.') }
    setBusy(false)
  }

  const hasSwitch = isPush && (push === 'on' || push === 'off')
  const canAsk = !isPush && perm.key !== 'photos' && state !== 'granted' && state !== 'denied' && state !== null
    && !(!navigator.mediaDevices?.getUserMedia)
  const how = HOW_TO[perm.key]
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
          {canAsk && <button type="button" className="btn btn-ghost btn-sm" onClick={ask} disabled={busy}>{busy ? 'Pidiendo…' : 'Pedir permiso'}</button>}
          {how && (state === 'denied' || iosInstall) && (
            <button type="button" className="btn-text" aria-expanded={help} onClick={() => setHelp(!help)}>
              {help ? 'Ocultar' : 'Cómo cambiarlo en el móvil'}
            </button>
          )}
        </div>
      )}
      {note && <p className="muted small perm-note" role="status">{note}</p>}
      {help && how && (
        <div className="perm-help">
          <p><strong>iPhone</strong></p>
          <ul>{how.ios.map((t) => <li key={t}>{t}</li>)}</ul>
          <p><strong>Android</strong></p>
          <ul>{how.android.map((t) => <li key={t}>{t}</li>)}</ul>
          <p className="muted small">Después, vuelve a Rehomi: el estado se actualizará solo.</p>
        </div>
      )}
    </li>
  )
}

/** Ajustes → Permisos y privacidad. */
export default function Permissions() {
  return (
    <AppShell>
      <TopBar title="Permisos y privacidad" deco />
      <SetHero icon="lock" title="Tu privacidad es importante" text="Tú controlas los permisos de la aplicación y la privacidad de tus recuerdos." />

      <section aria-labelledby="perm-title" className="set-section">
        <h2 id="perm-title" className="set-title">Permisos de la aplicación</h2>
        <p className="muted small set-lead">Permisos que usa Rehomi para que puedas guardar y compartir tus recuerdos. Solo se piden al usarlos.</p>
        <ul className="card set-list perm-list">
          {PERMS.map((p) => <PermissionRow key={p.key} perm={p} />)}
        </ul>
      </section>

      <section aria-labelledby="priv-title" className="set-section">
        <h2 id="priv-title" className="set-title">Privacidad de tus recuerdos</h2>
        <div className="card set-list">
          <Fold icon="users" title="Quién puede ver mis recuerdos" subtitle="Cada conexión es privada y solo la ven las dos personas que la forman.">
            <ul className="priv-list">
              <li>Un recuerdo lo ves tú, que lo guardaste, y las personas que etiquetas en él, <b>solo cuando están conectadas contigo</b>.</li>
              <li>Lo que guardas con una persona no lo ve ninguna otra. Si no lo etiquetas con nadie, es solo para ti.</li>
              <li>Las ideas son privadas hasta que decides compartirlas, y puedes dejar de compartirlas.</li>
              <li>Una cápsula del tiempo solo muestra una cuenta atrás hasta su día: antes, el servidor no envía su contenido.</li>
              <li>El cofre de un hijo o hija menor solo se abre con la invitación que preparas tú.</li>
              <li>Si os desconectáis, el acceso se cierra en los dos sentidos.</li>
            </ul>
          </Fold>
          <Fold icon="lock" title="Cómo protegemos tus datos" subtitle="Tus recuerdos se guardan de forma segura y con acceso solo a tu cuenta.">
            <ul className="priv-list">
              <li>Tu contraseña se guarda cifrada (nunca tal cual) y la conexión con Rehomi va cifrada.</li>
              <li>Tus archivos se guardan con nombres aleatorios y la app solo los muestra a quien puede verlos.</li>
              <li>Puedes activar la verificación en dos pasos y cerrar la sesión en los dispositivos que no reconozcas.</li>
              <li>Si eliminas tu cuenta, se borran tus recuerdos, ideas, personas, comentarios y reacciones.</li>
            </ul>
          </Fold>
        </div>
      </section>

      <div className="private-note info-note">
        <Icon name="info" size={20} />
        <span><strong>Importante</strong><small>Puedes modificar los permisos en cualquier momento desde los ajustes de tu dispositivo (iOS o Android).</small></span>
      </div>
    </AppShell>
  )
}
