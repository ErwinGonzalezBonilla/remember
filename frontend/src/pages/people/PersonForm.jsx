import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, mediaUrl } from '../../api/client'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, RELATIONS, Spinner, TopBar, NICK_EMOJIS, suggestEmoji } from '../../components/ui'
import { compressImage, tooBig, uploadFile } from '../../media'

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
    if (!form.name.trim()) return setError('Escribe su nombre o apodo.')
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
    if (!confirm(`¿Quitar a ${form.name} de tu lista? Tus recuerdos NO se borran: solo pierden esta etiqueta.`)) return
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
      <TopBar title={editing ? 'Editar persona' : 'Añadir persona'} />
      {!editing && <p className="muted center">No necesita tener cuenta. Cuando la cree, podrás conectaros y abrirle su cofre.</p>}
      <form onSubmit={submit} className="stack">
        <div className="profile-photo">
          <label className="avatar-picker" aria-label="Foto de la persona">
            {current ? <img src={current} alt="" /> : <span className="avatar-initial">{form.name.trim().charAt(0).toUpperCase() || '?'}</span>}
            <span className="avatar-cam"><Icon name="camera" size={18} /></span>
            <input type="file" accept="image/*" hidden onChange={async (e) => {
              const f = e.target.files[0] && await compressImage(e.target.files[0], 800)
              const big = f && tooBig(f, 'photo')
              if (big) { setError(big); return }
              setFile(f || null)
            }} />
          </label>
          <small className="muted">Foto (opcional)</small>
        </div>
        <ErrorBox error={error} />
        <div className="card stack">
          <Field label="Nombre o apodo" htmlFor="n">
            <input id="n" value={form.name} onChange={set('name')} maxLength={120} placeholder="Allison" required />
          </Field>
          <Field label="¿Quién es para ti?" htmlFor="r">
            <div className="chips" id="r" role="radiogroup">
              {Object.entries(RELATIONS).map(([value, label]) => (
                <button type="button" key={value} role="radio" aria-checked={form.relation === value}
                  className={`chip ${form.relation === value ? 'active' : ''}`}
                  onClick={() => setForm((f) => ({ ...f, relation: value }))}>{label}</button>
              ))}
            </div>
          </Field>
          {form.relation === 'otro' && (
            <Field label="¿Qué es para ti?" htmlFor="rl" hint="Así aparecerá en su cofre y en tus recuerdos.">
              <input id="rl" value={form.relation_label} onChange={set('relation_label')} maxLength={40}
                placeholder="Primo, mejor amigo, hermana favorita…" />
              <div className="chips chips-sm">
                {['Primo/a', 'Tío/a', 'Sobrino/a', 'Mejor amigo/a', 'Padrino/Madrina', 'Ahijado/a'].map((s) => (
                  <button type="button" key={s} className={`chip ${form.relation_label === s ? 'active' : ''}`}
                    onClick={() => setForm((f) => ({ ...f, relation_label: s }))}>{s}</button>
                ))}
              </div>
            </Field>
          )}
          <Field label="Apodo cariñoso (opcional)" htmlFor="nick" hint={form.nickname.trim() ? 'Si os conectáis, verá cómo le llamas.' : undefined}>
            <input id="nick" value={form.nickname} maxLength={40} placeholder="El Orejón, Cuchi, Mi osito…"
              onChange={(e) => {
                const nickname = e.target.value
                setForm((f) => ({ ...f, nickname, nickname_emoji: emojiTouched ? f.nickname_emoji : suggestEmoji(nickname) }))
              }} />
            {form.nickname.trim() && (
              <div className="chips chips-sm emoji-chips" role="radiogroup" aria-label="Emoji del apodo">
                {[...new Set([suggestEmoji(form.nickname), ...NICK_EMOJIS])].map((em) => (
                  <button type="button" key={em} role="radio" aria-checked={form.nickname_emoji === em}
                    className={`chip ${form.nickname_emoji === em ? 'active' : ''}`}
                    onClick={() => { setEmojiTouched(true); setForm((f) => ({ ...f, nickname_emoji: em })) }}>{em}</button>
                ))}
              </div>
            )}
          </Field>
          <Field label="Cumpleaños (opcional)" htmlFor="b">
            <input id="b" type="date" value={form.birth_date} onChange={set('birth_date')} />
          </Field>
          {editing && form.relation === 'hijo/a' && !linked && (
            <div className="vibrate-card minor-toggle">
              <span className="hl-icon"><Icon name="lock" size={20} /></span>
              <span className="push-text">
                <strong id="minor-label">Cofre de un menor</strong>
                <small id="minor-help">
                  Solo se puede conectar con la invitación que preparas desde su cofre. Desactívalo si ya cumple los
                  requisitos de edad de su país y quieres conectaros como siempre.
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
            <Field label="Otra fecha especial" htmlFor="s">
              <input id="s" type="date" value={form.special_date} onChange={set('special_date')} />
            </Field>
            <Field label="¿Qué celebráis?" htmlFor="sl">
              <input id="sl" value={form.special_label} onChange={set('special_label')} maxLength={60} placeholder="Aniversario" />
            </Field>
          </div>
          <Field label="¿Desde qué año os conocéis? (opcional)" htmlFor="ks"
            hint="Sale en su cofre como «Desde 2015». Si lo dejas vacío, se usa el año en que os conectasteis.">
            <input id="ks" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear()} step={1}
              value={form.known_since} onChange={set('known_since')} placeholder={String(new Date().getFullYear())} />
          </Field>
          <Field label="Una nota (opcional)" htmlFor="no">
            <textarea id="no" rows={2} maxLength={300} value={form.note} onChange={set('note')}
              placeholder="Mi pequeña gran aventura." />
          </Field>
        </div>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Añadir'}</button>
        {editing && linked && !confirmUnlink && (
          <button type="button" className="btn btn-ghost danger" onClick={() => setConfirmUnlink(true)}>Desconectar de {form.name}</button>
        )}
        {confirmUnlink && (
          <div className="confirm danger-box">
            <span>Si desconectas, ninguno de los dos volverá a ver lo que el otro etiquetó. Los recuerdos no se borran.</span>
            <div className="row-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmUnlink(false)}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={unlink}>Desconectar</button>
            </div>
          </div>
        )}
        {editing && <button type="button" className="btn btn-ghost danger" onClick={remove}>Quitar de mi lista</button>}
      </form>
    </AppShell>
  )
}
