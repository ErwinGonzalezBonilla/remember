import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, mediaUrl } from '../../api/client'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, RELATIONS, Spinner, TopBar, NICK_EMOJIS, suggestEmoji, RELATION_LABELS } from '../../components/ui'
import { compressImage, tooBig, uploadFile } from '../../media'
import { known, t } from '../../i18n/index.js'

const EMPTY = { name: '', relation: 'familia', relation_label: '', nickname: '', nickname_emoji: '', birth_date: '', special_date: '', special_label: '', note: '', known_since: '' }

/** Crear o editar una persona (sin cuenta necesaria). */
export default function PersonForm() {
  const { id } = useParams()
  const editing = Boolean(id)
  const navigate = useNavigate()
  const [emojiTouched, setEmojiTouched] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [photoUrl, setPhotoUrl] = useState(null)
  const [linked, setLinked] = useState(false)
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(editing)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  useEffect(() => {
    if (!editing) return
    api(`/api/people/${id}`)
      .then((p) => {
        setForm({
          name: p.name, relation: p.relation, relation_label: p.relation_label || '',
          nickname: p.nickname || '', nickname_emoji: p.nickname_emoji || '', birth_date: p.birth_date || '', special_date: p.special_date || '',
          special_label: p.special_label || '', note: p.note || '', known_since: p.known_since ? String(p.known_since) : '',
          is_minor: Boolean(p.is_minor),
        })
        if (p.nickname_emoji) setEmojiTouched(true)
        setPhotoUrl(p.photo_url)
        setLinked(p.is_linked)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [editing, id])

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function submit(e) {
    e.preventDefault()
    if (!form.name.trim()) return setError(t('cofre:escribe-su-nombre-o-apodo'))
    setBusy(true); setError('')
    const body = {
      ...form,
      birth_date: form.birth_date || null, special_date: form.special_date || null,
      special_label: form.special_label || null, note: form.note || null,
      known_since: form.known_since ? Number(form.known_since) : null,
      relation_label: form.relation === 'otro' ? form.relation_label.trim() || null : null,
      nickname: form.nickname.trim() || null, nickname_emoji: form.nickname.trim() ? form.nickname_emoji || null : null,
    }
    // La marca de menor solo se cambia al editar un hijo/a (al crear la calcula el servidor con la fecha)
    if (!editing || form.relation !== 'hijo/a' || linked) delete body.is_minor
    try {
      const person = await api(editing ? `/api/people/${id}` : '/api/people', { method: editing ? 'PUT' : 'POST', body })
      if (file) {
        const fd = new FormData()
        fd.append('media_key', await uploadFile(file, 'photo'))
        await api(`/api/people/${person.id}/photo`, { method: 'POST', form: fd })
      }
      navigate(`/personas/${person.id}`, { replace: true })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  async function remove() {
    if (!confirm(t('cofre:quitar-a-de-tu-lista-tus-recuerdos-no', { name: form.name }))) return
    try {
      await api(`/api/people/${id}`, { method: 'DELETE' })
      navigate('/personas', { replace: true })
    } catch (err) {
      setError(err.message)
    }
  }

  async function unlink() {
    try {
      await api(`/api/people/${id}/unlink`, { method: 'POST' })
      setLinked(false)
      setConfirmUnlink(false)
    } catch (err) {
      setError(err.message)
    }
  }

  if (loading) return <AppShell nav={false}><Spinner /></AppShell>
  const current = preview || mediaUrl(photoUrl)

  return (
    <AppShell nav={false}>
      <TopBar title={editing ? t('cofre:editar-persona') : t('cofre:anadir-persona')} />
      {!editing && <p className="muted center">{t('cofre:no-necesita-tener-cuenta-cuando-la')}</p>}
      <form onSubmit={submit} className="stack">
        <div className="profile-photo">
          <label className="avatar-picker" aria-label={t('cofre:foto-de-la-persona')}>
            {current ? <img src={current} alt="" /> : <span className="avatar-initial">{form.name.trim().charAt(0).toUpperCase() || '?'}</span>}
            <span className="avatar-cam"><Icon name="camera" size={18} /></span>
            <input type="file" accept="image/*" hidden onChange={async (e) => {
              const f = e.target.files[0] && await compressImage(e.target.files[0], 800)
              const big = f && tooBig(f, 'photo')
              if (big) { setError(big); return }
              setFile(f || null)
            }} />
          </label>
          <small className="muted">{t('cofre:foto-opcional')}</small>
        </div>
        <ErrorBox error={error} />
        <div className="card stack">
          <Field label={t('cofre:nombre-o-apodo')} htmlFor="n">
            <input id="n" value={form.name} onChange={set('name')} maxLength={120} placeholder={t('cofre:allison')} required />
          </Field>
          <Field label={t('cofre:quien-es-para-ti')} htmlFor="r">
            <div className="chips" id="r" role="radiogroup">
              {Object.entries(RELATIONS).map(([value, label]) => (
                <button type="button" key={value} role="radio" aria-checked={form.relation === value}
                  className={`chip ${form.relation === value ? 'active' : ''}`}
                  onClick={() => setForm((f) => ({ ...f, relation: value }))}>{label}</button>
              ))}
            </div>
          </Field>
          {form.relation === 'otro' && (
            <Field label={t('cofre:que-es-para-ti')} htmlFor="rl" hint={t('cofre:asi-aparecera-en-su-cofre-y-en-tus')}>
              <input id="rl" value={known(RELATION_LABELS, form.relation_label)} onChange={set('relation_label')} maxLength={40}
                placeholder={t('cofre:primo-mejor-amigo-hermana-favorita')} />
              <div className="chips chips-sm">
                {Object.entries(RELATION_LABELS).map(([s, text]) => (
                  <button type="button" key={s} className={`chip ${form.relation_label === s ? 'active' : ''}`}
                    onClick={() => setForm((f) => ({ ...f, relation_label: s }))}>{text}</button>
                ))}
              </div>
            </Field>
          )}
          <Field label={t('cofre:apodo-carinoso-opcional')} htmlFor="nick" hint={form.nickname.trim() ? t('cofre:si-os-conectais-vera-como-le-llamas') : undefined}>
            <input id="nick" value={form.nickname} maxLength={40} placeholder={t('cofre:el-orejon-cuchi-mi-osito')}
              onChange={(e) => {
                const nickname = e.target.value
                setForm((f) => ({ ...f, nickname, nickname_emoji: emojiTouched ? f.nickname_emoji : suggestEmoji(nickname) }))
              }} />
            {form.nickname.trim() && (
              <div className="chips chips-sm emoji-chips" role="radiogroup" aria-label={t('cofre:emoji-del-apodo')}>
                {[...new Set([suggestEmoji(form.nickname), ...NICK_EMOJIS])].map((em) => (
                  <button type="button" key={em} role="radio" aria-checked={form.nickname_emoji === em}
                    className={`chip ${form.nickname_emoji === em ? 'active' : ''}`}
                    onClick={() => { setEmojiTouched(true); setForm((f) => ({ ...f, nickname_emoji: em })) }}>{em}</button>
                ))}
              </div>
            )}
          </Field>
          <Field label={t('cofre:cumpleanos-opcional')} htmlFor="b">
            <input id="b" type="date" value={form.birth_date} onChange={set('birth_date')} />
          </Field>
          {editing && form.relation === 'hijo/a' && !linked && (
            <div className="vibrate-card minor-toggle">
              <span className="hl-icon"><Icon name="lock" size={20} /></span>
              <span className="push-text">
                <strong id="minor-label">{t('cofre:cofre-de-un-menor')}</strong>
                <small id="minor-help">
                  {t('cofre:solo-se-puede-conectar-con-la')}
                </small>
              </span>
              <button type="button" role="switch" aria-checked={Boolean(form.is_minor)} aria-labelledby="minor-label"
                aria-describedby="minor-help" className={`switch ${form.is_minor ? 'on' : ''}`}
                onClick={() => setForm((f) => ({ ...f, is_minor: !f.is_minor }))}>
                <span className="switch-knob" aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="grid-2">
            <Field label={t('cofre:otra-fecha-especial')} htmlFor="s">
              <input id="s" type="date" value={form.special_date} onChange={set('special_date')} />
            </Field>
            <Field label={t('cofre:que-celebrais')} htmlFor="sl">
              <input id="sl" value={form.special_label} onChange={set('special_label')} maxLength={60} placeholder={t('cofre:aniversario')} />
            </Field>
          </div>
          <Field label={t('cofre:desde-que-ano-os-conoceis-opcional')} htmlFor="ks"
            hint={t('cofre:sale-en-su-cofre-como-desde-2015-si-lo')}>
            <input id="ks" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear()} step={1}
              value={form.known_since} onChange={set('known_since')} placeholder={String(new Date().getFullYear())} />
          </Field>
          <Field label={t('cofre:una-nota-opcional')} htmlFor="no">
            <textarea id="no" rows={2} maxLength={300} value={form.note} onChange={set('note')}
              placeholder={t('cofre:mi-pequena-gran-aventura')} />
          </Field>
        </div>
        <button className="btn btn-primary" disabled={busy}>{busy ? t('cofre:guardando') : editing ? t('cofre:guardar-cambios') : t('cofre:anadir')}</button>
        {editing && linked && !confirmUnlink && (
          <button type="button" className="btn btn-ghost danger" onClick={() => setConfirmUnlink(true)}>{t('cofre:desconectar-de', { name: form.name })}</button>
        )}
        {confirmUnlink && (
          <div className="confirm danger-box">
            <span>{t('cofre:si-desconectas-ninguno-de-los-dos')}</span>
            <div className="row-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmUnlink(false)}>{t('cofre:cancelar')}</button>
              <button type="button" className="btn btn-primary" onClick={unlink}>{t('cofre:desconectar')}</button>
            </div>
          </div>
        )}
        {editing && <button type="button" className="btn btn-ghost danger" onClick={remove}>{t('cofre:quitar-de-mi-lista')}</button>}
      </form>
    </AppShell>
  )
}
