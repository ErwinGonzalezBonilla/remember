import { useEffect, useState } from 'react'
import { api, mediaUrl } from '../api/client'
import Icon from '../components/Icon'
import { AppShell, ErrorBox, FAMILY_RELATION, Field, NameList, PeopleSuggest, TopBar, familyGroups, matchPerson, relationshipOptions } from '../components/ui'
import { useApi } from '../hooks'
import { useAuth } from '../context/AuthContext'
import { compressImage, tooBig, uploadFile } from '../media'
import { t } from '../i18n/index.js'

/** Sugerencia de @usuario a partir del nombre: "Félix Flores" → "felixflores". */
export function suggestUsername(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)
}


/** Perfil del usuario: foto, nombre, @usuario, algo sobre ti y tu familia. (La bienvenida está en pages/onboarding.) */
export default function Profile() {
  const { user, setUser } = useAuth()

  const [form, setForm] = useState({
    full_name: user.full_name, bio: user.bio || '', birth_date: user.birth_date || '',
    username: user.username || suggestUsername(user.full_name),
    relationship_status: user.relationship_status || '', partner_name: user.partner_name || '',
    partner_person_id: user.partner_person_id || null,
    family: { parents: [], siblings: [], children: [], ...(user.family || {}) },
  })
  const { data: people } = useApi('/api/people')
  const setFamily = (k) => (list) => { setForm((f) => ({ ...f, family: { ...f.family, [k]: list } })); setSaved(false) }
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setSaved(false) }

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function pick(raw) {
    setError(''); setSaved(false)
    if (!raw) return
    if (!raw.type.startsWith('image/')) return setError(t('ajustes:elige-una-imagen-jpg-png-webp'))
    const f = await compressImage(raw, 800)
    const big = tooBig(f, 'photo')
    if (big) return setError(big)
    setFile(f)
    setRemovePhoto(false)
  }

  async function submit(e) {
    e.preventDefault()
    if (form.full_name.trim().length < 2) return setError(t('ajustes:escribe-tu-nombre-minimo-2-caracteres'))
    const username = form.username.trim().replace(/^@/, '').toLowerCase()
    if (username && !/^[a-z0-9_.]{3,30}$/.test(username)) return setError(t('ajustes:el-usuario-debe-tener-de-3-a-30'))
    setBusy(true); setError('')
    try {
      let updated = await api('/api/me', {
        method: 'PATCH',
        body: {
          full_name: form.full_name, username: username || null, bio: form.bio || null, birth_date: form.birth_date || null,
          relationship_status: form.relationship_status || null,
          partner_name: form.relationship_status && form.relationship_status !== 'soltero' ? form.partner_name.trim() || null : null,
          partner_person_id: form.partner_name.trim() ? form.partner_person_id : null,
          family: form.family,
        },
      })
      if (file) {
        const fd = new FormData()
        fd.append('media_key', await uploadFile(file, 'photo'))
        updated = await api('/api/me/avatar', { method: 'POST', form: fd })
        setFile(null)
      } else if (removePhoto) {
        updated = await api('/api/me/avatar', { method: 'DELETE' })
        setRemovePhoto(false)
      }
      setUser(updated)
      setSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const current = removePhoto ? null : preview || mediaUrl(user.avatar_url)
  const initial = form.full_name.trim().charAt(0).toUpperCase() || '?'

  return (
    <AppShell>
      <TopBar title={t('ajustes:mi-perfil')} />

      <form onSubmit={submit} className="stack">
        <div className="profile-photo">
          <label className="avatar-picker" aria-label={t('ajustes:cambiar-foto-de-perfil')}>
            {current ? <img src={current} alt={t('ajustes:tu-foto-de-perfil')} /> : <span className="avatar-initial">{initial}</span>}
            <span className="avatar-cam"><Icon name="camera" size={18} /></span>
            <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files[0])} />
          </label>
          <div className="photo-actions">
            <label className="btn-text">
              {current ? t('ajustes:cambiar-foto') : t('ajustes:anadir-foto')}
              <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files[0])} />
            </label>
            {current && (
              <button type="button" className="btn-text danger" onClick={() => { setFile(null); setRemovePhoto(true); setSaved(false) }}>
                {t('ajustes:quitar')}
              </button>
            )}
          </div>
        </div>

        <ErrorBox error={error} />
        {saved && <div className="alert alert-ok">{t('ajustes:perfil-guardado')}</div>}

        <div className="card stack">
          <Field label={t('ajustes:nombre')} htmlFor="pn">
            <input id="pn" value={form.full_name} onChange={set('full_name')} maxLength={120} autoComplete="name" required />
          </Field>
          <Field label={t('ajustes:tu-usuario')} htmlFor="pu" hint={t('ajustes:asi-te-encontraran-tus-personas-para')}>
            <div className="input-prefix">
              <span>@</span>
              <input id="pu" value={form.username} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                onChange={(e) => { setForm((f) => ({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })); setSaved(false) }}
                placeholder="felixflores" />
            </div>
          </Field>
          <Field label={t('ajustes:algo-sobre-ti-opcional')} htmlFor="pb" hint={`${form.bio.length}/160`}>
            <textarea id="pb" rows={3} maxLength={160} value={form.bio} onChange={set('bio')}
              placeholder={t('ajustes:amante-de-los-viajes-el-cafe-y-las')} />
          </Field>
          <Field label={t('ajustes:cumpleanos-opcional')} htmlFor="pd" hint={t('ajustes:para-recordarselo-a-tus-personas-en-el')}>
            <input id="pd" type="date" value={form.birth_date} onChange={set('birth_date')} />
          </Field>
          <Field label={t('ajustes:correo-electronico')} htmlFor="pe">
            <input id="pe" value={user.email} disabled />
          </Field>
        </div>

        <div className="card stack">
            <div>
              <h2 className="card-title">{t('ajustes:tu-familia')} <small className="muted">{t('ajustes:todo-opcional')}</small></h2>
              <p className="muted small">{t('ajustes:rellena-solo-lo-que-quieras-contar-lo')}</p>
            </div>
            <Field label={t('ajustes:pareja')} htmlFor="rs">
              <div className="chips" id="rs" role="radiogroup">
                {[['', t('ajustes:prefiero-no-decirlo')], ...relationshipOptions()].map(([value, label]) => (
                  <button type="button" key={value || 'none'} role="radio" aria-checked={form.relationship_status === value}
                    className={`chip ${form.relationship_status === value ? 'active' : ''}`}
                    onClick={() => { setForm((f) => ({ ...f, relationship_status: value })); setSaved(false) }}>{label}</button>
                ))}
              </div>
            </Field>
            {form.relationship_status && form.relationship_status !== 'soltero' && (
              <Field label={t('ajustes:con-quien')} htmlFor="pp" hint={form.partner_person_id ? t('ajustes:enlazado-a-su-cofre') : undefined}>
                <input id="pp" value={form.partner_name} maxLength={80} placeholder={t('ajustes:anabel')}
                  onChange={(e) => {
                    const partner_name = e.target.value
                    setForm((f) => ({ ...f, partner_name, partner_person_id: matchPerson(partner_name, people)?.id ?? null }))
                    setSaved(false)
                  }} />
                {!form.partner_person_id && people?.some((p) => FAMILY_RELATION.partner.includes(p.relation)) && (
                  <PeopleSuggest people={people.filter((p) => FAMILY_RELATION.partner.includes(p.relation))}
                    onPick={(p) => { setForm((f) => ({ ...f, partner_name: p.name, partner_person_id: p.id })); setSaved(false) }} />
                )}
              </Field>
            )}
            {familyGroups().map(([key, label, placeholder, max]) => (
              <Field key={key} label={label} htmlFor={`fam-${key}`}>
                <NameList id={`fam-${key}`} value={form.family[key]} onChange={setFamily(key)} placeholder={placeholder} max={max}
                  people={people || []} relations={FAMILY_RELATION[key]} />
              </Field>
            ))}
          </div>

        <div className="private-note">
          <Icon name="shield" size={20} />
          <span><strong>{t('ajustes:tu-perfil-es-privado')}</strong><small>{t('ajustes:solo-lo-veran-las-personas-con-las-que')}</small></span>
        </div>

        <button className="btn btn-primary" disabled={busy}>
          {busy ? t('ajustes:guardando') : t('ajustes:guardar-cambios')}
        </button>
      </form>
    </AppShell>
  )
}
