import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, mediaUrl } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { useToast } from '../../components/Toast'
import { AppShell, Avatar, ErrorBox, Field, Spinner, TopBar, formatDate } from '../../components/ui'
import { useApi } from '../../hooks'
import { progressText, tooBig, uploadFile, withMime } from '../../media'
import VoiceRecorder from '../memories/VoiceRecorder'
import { IdeaQuestion, IdeaStatus, NoChestFace } from './IdeaCard'
import { CONVERT, NO_CHEST, duration, referenceLines, timeText } from './ideaUtils'
import { CategoryChips, PersonFaces } from './QuickIdea'
import { markNoticesRead } from '../Notifications'

function References({ text }) {
  const lines = referenceLines(text)
  if (!lines.length) return null
  return (
    <section className="idea-refs" aria-labelledby="idea-refs">
      <h2 id="idea-refs" className="compose-label">Referencias</h2>
      <ul>
        {lines.map(({ line, href }, i) => (
          <li key={i}>
            {href
              ? <a href={href} target="_blank" rel="noopener noreferrer"><Icon name="link" size={15} /> {line}</a>
              : <span><Icon name="note" size={15} /> {line}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** La idea de otra persona, compartida contigo: solo lectura. */
function ReadOnly({ idea }) {
  return (
    <article className="idea-detail">
      <header className="idea-detail-head">
        <Avatar name={idea.author_name} src={idea.author_avatar} size={48} />
        <span>
          <strong>{idea.author_name.split(' ')[0]} compartió esta idea contigo</strong>
          <small className="muted">{formatDate(idea.created_at)} · {timeText(idea.created_at)}{idea.category && ` · ${idea.category}`}</small>
        </span>
      </header>
      <IdeaQuestion question={idea.question} />
      {idea.audio_url && <audio className="idea-player" src={mediaUrl(idea.audio_url)} controls
        aria-label={`Nota de voz${idea.audio_duration != null ? ` de ${duration(idea.audio_duration)}` : ''}`} />}
      {idea.text && <p className="idea-text">{idea.text}</p>}
      <References text={idea.references} />
    </article>
  )
}

/** Detalle de una idea: su autor la edita, la comparte, la convierte o la borra; la otra persona solo la lee. */
export default function IdeaDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: idea, setData: setIdea, error: loadError, loading } = useApi(`/api/ideas/${id}`)
  const [form, setForm] = useState(null)
  const [recording, setRecording] = useState(false)
  const [converting, setConverting] = useState(false)
  const [choosing, setChoosing] = useState(false)   // la hoja para elegir el cofre
  const { data: people } = useApi(idea?.mine ? '/api/people' : null)
  const [newAudio, setNewAudio] = useState(null)    // { file, seconds, url } regrabada, por subir
  const [removeAudio, setRemoveAudio] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, showToast] = useToast()
  useEffect(() => { markNoticesRead((n) => String(n.idea_id) === id) }, [id])

  useEffect(() => {
    // Lo que llega del servidor no pisa lo que estás escribiendo (touched): solo al abrir y después de guardar
    if (idea?.mine) setForm((f) => (f?.touched ? f : { text: idea.text || '', references: idea.references || '', category: idea.category || '' }))
  }, [idea])
  useEffect(() => () => { if (newAudio?.url) URL.revokeObjectURL(newAudio.url) }, [newAudio])

  if (loading && !idea) return <AppShell><TopBar title="Idea" /><Spinner /></AppShell>
  if (loadError) return <AppShell><TopBar title="Idea" /><ErrorBox error={loadError} /></AppShell>
  if (!idea.mine) return <AppShell><TopBar title="Idea" /><ReadOnly idea={idea} /></AppShell>
  if (!form) return <AppShell><TopBar title="Idea" /><Spinner /></AppShell>

  const name = idea.person?.name.split(' ')[0] || 'esa persona'
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value, touched: true }))
  const hasAudio = !!newAudio || (!!idea.audio_url && !removeAudio)
  const dirty = form.text !== (idea.text || '') || form.references !== (idea.references || '')
    || form.category !== (idea.category || '') || !!newAudio || removeAudio

  function recorded(raw, seconds) {
    const file = withMime(raw)
    const big = tooBig(file, 'audio')
    if (big) return setError(big)
    setError('')
    setNewAudio({ file, seconds, url: URL.createObjectURL(file) })
    setRemoveAudio(false)
    setRecording(false)
  }

  async function save(e) {
    e.preventDefault()
    if (!hasAudio && !form.text.trim()) return setError('Graba un audio o escribe algo para guardar la idea.')
    setError('')
    try {
      const body = { text: form.text.trim() || null, references: form.references.trim() || null, category: form.category || null }
      if (newAudio) {
        setBusy(progressText('audio'))
        body.audio_key = await uploadFile(newAudio.file, 'audio', (pct) => setBusy(progressText('audio', pct)))
        body.audio_duration = newAudio.seconds
      } else if (removeAudio) body.remove_audio = true
      setBusy('Guardando…')
      const saved = await api(`/api/ideas/${id}`, { method: 'PATCH', body })
      setForm(null)   // se vuelve a rellenar con lo guardado
      setIdea(saved)
      setNewAudio(null)
      setRemoveAudio(false)
      showToast('Cambios guardados')
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  /** Ponerla en un cofre, cambiarla o dejarla solo para mí. No la comparte: eso se decide aparte. */
  async function moveTo(value) {
    setChoosing(false)
    if (value === (idea.person?.id ?? NO_CHEST)) return
    const target = people.find((p) => p.id === value)
    setError('')
    try {
      setIdea(await api(`/api/ideas/${id}`, { method: 'PATCH', body: { person_id: target ? target.id : null } }))
      showToast(target ? `En el cofre de ${target.name.split(' ')[0]} · solo tú la ves` : 'Ahora es solo para ti')
    } catch (err) { setError(err.message) }
  }

  async function share() {
    const msg = idea.person?.is_linked
      ? `¿Compartir esta idea con ${name}? ${name} podrá verla en vuestro cofre.`
      : `¿Compartir esta idea con ${name}? ${name} aún no tiene cuenta: quedará compartida y podrá verla en vuestro cofre cuando os conectéis.`
    if (!confirm(msg)) return
    const before = idea
    setIdea({ ...idea, shared: true, shared_at: new Date().toISOString() })   // al momento
    showToast(`Compartida con ${name}`)
    try {
      setIdea(await api(`/api/ideas/${id}/share`, { method: 'POST' }))
    } catch (err) { setIdea(before); setError(err.message) }
  }

  async function unshare() {
    if (!confirm(`¿Dejar de compartir esta idea? ${name} ya no podrá verla.`)) return
    const before = idea
    setIdea({ ...idea, shared: false, shared_at: null })
    showToast('Vuelve a ser privada')
    try {
      setIdea(await api(`/api/ideas/${id}/unshare`, { method: 'POST' }))
    } catch (err) { setIdea(before); setError(err.message) }
  }

  async function remove() {
    if (!confirm('¿Eliminar esta idea? No se puede deshacer.')) return
    try {
      await api(`/api/ideas/${id}`, { method: 'DELETE' })
      navigate('/ideas', { replace: true })
    } catch (err) { setError(err.message) }
  }

  return (
    <AppShell>
      <TopBar title="Idea" />
      <form className="idea-detail stack" onSubmit={save}>
        <header className="idea-detail-head">
          {idea.person ? <Avatar name={idea.person.name} src={idea.person.photo_url} size={48} /> : <NoChestFace />}
          <span>
            <strong>{idea.person ? `En el cofre de ${name}` : 'Solo para mí'}</strong>
            <small className="muted">{formatDate(idea.created_at)} · {timeText(idea.created_at)}</small>
          </span>
        </header>
        <IdeaStatus idea={idea} />
        <IdeaQuestion question={idea.question} />

        <section className="stack-sm" aria-label="Nota de voz">
          {newAudio && <audio className="idea-player" src={newAudio.url} controls aria-label="La nueva grabación, sin guardar" />}
          {!newAudio && idea.audio_url && !removeAudio && (
            <audio className="idea-player" src={mediaUrl(idea.audio_url)} controls
              aria-label={`Nota de voz${idea.audio_duration != null ? ` de ${duration(idea.audio_duration)}` : ''}`} />
          )}
          <div className="row-actions idea-audio-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRecording(true)}>
              <Icon name="mic" size={18} /> {hasAudio ? 'Regrabar' : 'Añadir audio'}
            </button>
            {hasAudio && (
              <button type="button" className="btn-text danger"
                onClick={() => { if (newAudio) setNewAudio(null); else setRemoveAudio(true) }}>
                <Icon name="trash" size={16} /> Quitar audio
              </button>
            )}
          </div>
        </section>

        <Field label="Texto" htmlFor="idea-text">
          <textarea id="idea-text" rows={6} maxLength={10000} value={form.text} onChange={set('text')}
            placeholder="Desarrolla la idea cuando quieras…" />
        </Field>
        <Field label="Referencias" htmlFor="idea-refs" hint="Enlaces o notas, uno por línea.">
          <textarea id="idea-refs" rows={3} maxLength={4000} value={form.references} onChange={set('references')} />
        </Field>
        {form.references.trim() && form.references === (idea.references || '') && <References text={idea.references} />}
        <div className="field">
          <span className="compose-label">Categoría</span>
          <CategoryChips value={form.category} onChange={(category) => setForm((f) => ({ ...f, category, touched: true }))} />
        </div>

        <ErrorBox error={error} />
        <button className="btn btn-primary" disabled={!!busy || !dirty}>{busy || 'Guardar cambios'}</button>
      </form>

      <section className="idea-actions" aria-label="Qué hacer con esta idea">
        {!idea.shared && (
          <button type="button" className="list-row" onClick={() => setChoosing(true)} aria-haspopup="dialog">
            <span className="row-icon"><Icon name="archive" size={20} /></span>
            <span className="row-text">
              <strong>{idea.person ? 'Cambiar de cofre' : 'Elegir un cofre'}</strong>
              <small>{idea.person ? 'O dejarla solo para ti' : 'Hace falta para poder compartirla'}</small>
            </span>
          </button>
        )}
        {idea.shared ? (
          <button type="button" className="list-row" onClick={unshare}>
            <span className="row-icon"><Icon name="lock" size={20} /></span>
            <span className="row-text"><strong>Dejar de compartir</strong><small>{name} ya no podrá verla</small></span>
          </button>
        ) : idea.person && (
          <button type="button" className="list-row" onClick={share}>
            <span className="row-icon"><Icon name="share" size={20} /></span>
            <span className="row-text"><strong>Compartir con {name}</strong><small>Podrá verla en vuestro cofre</small></span>
          </button>
        )}
        <button type="button" className="list-row" onClick={() => setConverting(true)} aria-haspopup="dialog">
          <span className="row-icon"><Icon name="sparkle" size={20} /></span>
          <span className="row-text"><strong>Convertir en…</strong><small>Un recuerdo o una cápsula. La idea se queda.</small></span>
        </button>
        <button type="button" className="list-row" onClick={remove}>
          <span className="row-icon danger"><Icon name="trash" size={20} /></span>
          <span className="row-text"><strong className="danger">Eliminar idea</strong></span>
        </button>
      </section>

      {recording && (
        <BottomSheet title={hasAudio ? 'Regrabar la nota de voz' : 'Añadir una nota de voz'} onClose={() => setRecording(false)}>
          <VoiceRecorder addLabel="Usar esta grabación" onRecorded={recorded} />
        </BottomSheet>
      )}
      {choosing && (
        <BottomSheet title="¿En qué cofre?" onClose={() => setChoosing(false)} className="idea-sheet">
          <div className="stack">
            <PersonFaces none people={people || []} value={idea.person?.id ?? NO_CHEST} onChange={moveTo} label="¿En qué cofre?" />
            <small className="hint center"><Icon name="lock" size={13} /> Elegir un cofre no la comparte: seguirás siendo quien decide.</small>
          </div>
        </BottomSheet>
      )}
      {converting && (
        <BottomSheet title="Convertir en…" onClose={() => setConverting(false)}>
          <div className="convert-grid">
            {CONVERT.map((c) => (
              <Link key={c.key} to={c.to(id)} className="convert-option">
                <span className="create-icon"><Icon name={c.icon} /></span>
                <strong>{c.label}</strong>
              </Link>
            ))}
          </div>
          <small className="hint center">{idea.person ? `Se abrirá con ${name} y el texto ya puestos.` : 'Se abrirá con el texto ya puesto; allí eliges a la persona.'}</small>
        </BottomSheet>
      )}
      {toast}
    </AppShell>
  )
}
