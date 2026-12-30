import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import Icon from '../components/Icon'
import PushToggle from '../components/PushToggle'
import VibrateToggle from '../components/VibrateToggle'
import { AppShell, Avatar, ErrorBox, PageHead } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { DATE_FORMATS, formatExample, formatLabel } from '../dates'
import { useApi } from '../hooks'
import { SetRow, SetSection, StorageBar, SwitchRow, formatBytes } from './settings/settingsKit'
import LanguageSelect from '../components/LanguageSelect'
import { t } from '../i18n/index.js'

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
    if (!confirm(t('ajustes:se-eliminara-tu-cuenta-y-todo-lo-que'))) return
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
      <PageHead title={t('ajustes:ajustes')} back />

      <Link to="/ajustes/datos" className="card profile-card">
        <Avatar name={user.full_name} src={user.avatar_url} size={56} />
        <span className="row-text">
          <strong>{fullName}</strong>
          <small className="muted">{user.username ? `@${user.username}` : user.email}</small>
        </span>
        <span className="link-small">{t('ajustes:editar')}</span>
      </Link>

      <ErrorBox error={err} />

      <SetSection title={t('ajustes:mi-cuenta')}>
        <SetRow to="/ajustes/datos" icon="user" title={t('ajustes:datos-personales')} />
        <SetRow to="/ajustes/seguridad" icon="shield" title={t('ajustes:seguridad-de-la-cuenta')}
          subtitle={user.two_factor_enabled ? t('ajustes:verificacion-en-dos-pasos-activada') : undefined} />
        <SetRow to="/perfil" icon="heart" title={t('ajustes:mi-perfil')} subtitle={t('ajustes:algo-sobre-ti-y-tu-familia')} />
      </SetSection>

      <SetSection title={t('ajustes:plan-y-almacenamiento')}>
        <SetRow to="/ajustes/premium" icon="crown" title="Rehomi Premium" subtitle={t('ajustes:conoce-los-beneficios-y-los-planes')} tone="premium" />
        <SetRow to="/ajustes/plan" icon="database" title={t('ajustes:plan-actual')} badge={t('ajustes:gratis')} />
        <SetRow to="/ajustes/plan" icon="database" title={t('ajustes:almacenamiento')}
          right={storage && <span className="set-value">{t(storage.approximate ? 'ajustes:espacio-usado-aprox' : 'ajustes:espacio-usado',
            { used: formatBytes(storage.used_bytes), limit: formatBytes(storage.limit_bytes) })}</span>}>
          {storage && <StorageBar used={storage.used_bytes} limit={storage.limit_bytes} />}
        </SetRow>
      </SetSection>

      <SetSection title={t('ajustes:preferencias')}>
        <SwitchRow icon="bulb" title={t('ajustes:preguntas-diarias')} subtitle={t('ajustes:recibe-una-pregunta-cada-dia')}
          checked={user.daily_questions !== false} onChange={(v) => savePref({ daily_questions: v })} />
        <PushToggle row />
        <VibrateToggle row />
        <div className="set-row">
          <span className="set-icon" aria-hidden="true"><Icon name="globe" size={22} /></span>
          <label className="set-text" htmlFor="language"><strong>{t('ajustes:idioma')}</strong></label>
          <LanguageSelect id="language" onError={setErr} />
        </div>
        <div className="set-row">
          <span className="set-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span>
          <label className="set-text" htmlFor="date-format"><strong>{t('ajustes:formato-de-fecha')}</strong></label>
          <span className="set-select">
            <select id="date-format" value={user.date_format || 'DD/MM/AAAA'} onChange={(e) => savePref({ date_format: e.target.value })}>
              {DATE_FORMATS.map((f) => <option key={f} value={f} title={t('ajustes:hoy', { example: formatExample(f) })}>{formatLabel(f)}</option>)}
            </select>
            <Icon name="down" size={18} />
          </span>
        </div>
      </SetSection>

      <SetSection title={t('ajustes:privacidad')}>
        <SetRow to="/privacidad" icon="doc" title={t('ajustes:politica-de-privacidad')} />
        <SetRow to="/normas" icon="shield" title={t('ajustes:normas-de-contenido')} />
        <SetRow to="/ajustes/permisos" icon="sliders" title={t('ajustes:permisos-y-privacidad')} />
      </SetSection>

      <SetSection title={t('ajustes:ayuda-y-soporte')}>
        <SetRow to="/ajustes/ayuda" icon="help" title={t('ajustes:centro-de-ayuda')} />
        <SetRow to="/ajustes/guia" icon="sparkle" title={t('ajustes:ver-la-guia-del-cofre')} subtitle={t('ajustes:un-recorrido-por-sus-secciones')} />
        {support && <SetRow href={`mailto:${support}?subject=${encodeURIComponent(t('ayuda:asunto-correo'))}`} icon="chat" title={t('ajustes:contactar-con-rehomi')} subtitle={support} />}
      </SetSection>

      <SetSection title={t('ajustes:mas')}>
        <SetRow to="/personas" icon="users" title={t('ajustes:tus-personas')} subtitle={t('ajustes:sus-cofres-fechas-y-fotos')} />
        <SetRow to="/avisos" icon="inbox" title={t('ajustes:notificaciones-recibidas')} subtitle={t('ajustes:tambien-te-avisamos-por-correo-cuando')} />
        <SetRow icon="archive" title={t('ajustes:exportar-mis-datos')} subtitle={t('ajustes:proximamente-descarga-todos-tus')} disabled />
      </SetSection>

      <div className="card set-list">
        <SetRow icon="logout" title={t('ajustes:cerrar-sesion')} tone="logout"
          onClick={() => { logout(); navigate('/login', { replace: true }) }} />
      </div>
      <button type="button" className="btn-text danger set-delete" onClick={deleteAccount}>{t('ajustes:eliminar-cuenta')}</button>

      <footer className="about-brand">
        <img src="/brand/about.png" alt="Rehomi" width="64" height="64" />
        <small>{t('ajustes:conecta-guarda-siempre')}</small>
        <p className="handwritten">{t('ajustes:simple-seguro-tuyo')}</p>
      </footer>
    </AppShell>
  )
}
