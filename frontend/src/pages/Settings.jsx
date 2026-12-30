import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import Icon from '../components/Icon'
import PushToggle from '../components/PushToggle'
import VibrateToggle from '../components/VibrateToggle'
import { AppShell, Avatar, ErrorBox, PageHead } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { DATE_FORMATS, formatExample } from '../dates'
import { useApi } from '../hooks'
import { SetRow, SetSection, StorageBar, SwitchRow, formatBytes } from './settings/settingsKit'

/** Ajustes, en secciones como la maqueta: Mi cuenta · Plan y almacenamiento · Preferencias · Privacidad · Ayuda.
 * Lo que la maqueta no dibuja (personas, notificaciones recibidas, exportar) va al final, en "Más". */
export default function Settings() {
  const { user, setUser, logout } = useAuth()
  const navigate = useNavigate()
  const { data: storage } = useApi('/api/me/storage')
  const { data: config } = useApi('/api/auth/config')
  const [err, setErr] = useState('')

  async function savePref(body) {
    setErr('')
    const before = user
    setUser({ ...user, ...body })              // al momento; se deshace si el servidor falla
    try { setUser(await api('/api/me/preferences', { method: 'PATCH', body })) }
    catch (e) { setUser(before); setErr(e.message) }
  }

  const deleteAccount = async () => {
    if (!confirm('Se eliminará tu cuenta y todo lo que has publicado. Esta acción no se puede deshacer. ¿Continuar?')) return
    setErr('')
    try {
      await api('/api/me', { method: 'DELETE' })
      logout()
      navigate('/login', { replace: true })
    } catch (e) { setErr(e.message) }
  }

  const support = config?.support_email
  const fullName = [user.full_name, user.last_name].filter(Boolean).join(' ')

  return (
    <AppShell>
      <PageHead title="Ajustes" back />

      <Link to="/ajustes/datos" className="card profile-card">
        <Avatar name={user.full_name} src={user.avatar_url} size={56} />
        <span className="row-text">
          <strong>{fullName}</strong>
          <small className="muted">{user.username ? `@${user.username}` : user.email}</small>
        </span>
        <span className="link-small">Editar</span>
      </Link>

      <ErrorBox error={err} />

      <SetSection title="Mi cuenta">
        <SetRow to="/ajustes/datos" icon="user" title="Datos personales" />
        <SetRow to="/ajustes/seguridad" icon="shield" title="Seguridad de la cuenta"
          subtitle={user.two_factor_enabled ? 'Verificación en dos pasos activada' : undefined} />
        <SetRow to="/perfil" icon="heart" title="Mi perfil" subtitle="Algo sobre ti y tu familia" />
      </SetSection>

      <SetSection title="Plan y almacenamiento">
        <SetRow to="/ajustes/premium" icon="crown" title="Rehomi Premium" subtitle="Conoce los beneficios y los planes." tone="premium" />
        <SetRow to="/ajustes/plan" icon="database" title="Plan actual" badge="Gratis" />
        <SetRow to="/ajustes/plan" icon="database" title="Almacenamiento"
          right={storage && <span className="set-value">{storage.approximate ? '≈ ' : ''}{formatBytes(storage.used_bytes)} de {formatBytes(storage.limit_bytes)}</span>}>
          {storage && <StorageBar used={storage.used_bytes} limit={storage.limit_bytes} />}
        </SetRow>
      </SetSection>

      <SetSection title="Preferencias">
        <SwitchRow icon="bulb" title="Preguntas diarias" subtitle="Recibe una pregunta cada día."
          checked={user.daily_questions !== false} onChange={(v) => savePref({ daily_questions: v })} />
        <PushToggle row />
        <VibrateToggle row />
        <div className="set-row">
          <span className="set-icon" aria-hidden="true"><Icon name="globe" size={22} /></span>
          <span className="set-text"><strong id="lang-label">Idioma</strong></span>
          <span className="set-pill" aria-labelledby="lang-label">Español</span>
        </div>
        <div className="set-row">
          <span className="set-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span>
          <label className="set-text" htmlFor="date-format"><strong>Formato de fecha</strong></label>
          <span className="set-select">
            <select id="date-format" value={user.date_format || 'DD/MM/AAAA'} onChange={(e) => savePref({ date_format: e.target.value })}>
              {DATE_FORMATS.map((f) => <option key={f} value={f} title={`Hoy: ${formatExample(f)}`}>{f}</option>)}
            </select>
            <Icon name="down" size={18} />
          </span>
        </div>
      </SetSection>

      <SetSection title="Privacidad">
        <SetRow to="/privacidad" icon="doc" title="Política de privacidad" />
        <SetRow to="/normas" icon="shield" title="Normas de contenido" />
        <SetRow to="/ajustes/permisos" icon="sliders" title="Permisos y privacidad" />
      </SetSection>

      <SetSection title="Ayuda y soporte">
        <SetRow to="/ajustes/ayuda" icon="help" title="Centro de ayuda" />
        <SetRow to="/ajustes/guia" icon="sparkle" title="Ver la guía del cofre" subtitle="Un recorrido por sus secciones" />
        {support && <SetRow href={`mailto:${support}?subject=${encodeURIComponent('Ayuda con Rehomi')}`} icon="chat" title="Contactar con Rehomi" subtitle={support} />}
      </SetSection>

      <SetSection title="Más">
        <SetRow to="/personas" icon="users" title="Tus personas" subtitle="Sus cofres, fechas y fotos" />
        <SetRow to="/avisos" icon="inbox" title="Notificaciones recibidas" subtitle="También te avisamos por correo cuando te etiquetan" />
        <SetRow icon="archive" title="Exportar mis datos" subtitle="Próximamente: descarga todos tus recuerdos" disabled />
      </SetSection>

      <div className="card set-list">
        <SetRow icon="logout" title="Cerrar sesión" tone="logout"
          onClick={() => { logout(); navigate('/login', { replace: true }) }} />
      </div>
      <button type="button" className="btn-text danger set-delete" onClick={deleteAccount}>Eliminar cuenta</button>

      <footer className="about-brand">
        <img src="/brand/about.png" alt="Rehomi" width="64" height="64" />
        <small>Conecta · Guarda · Siempre</small>
        <p className="handwritten">Simple. Seguro. Tuyo. ♡</p>
      </footer>
    </AppShell>
  )
}
