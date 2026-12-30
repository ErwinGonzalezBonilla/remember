import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import AudioClip from '../../audio/AudioClip'
import Icon from '../../components/Icon'
import { useToast } from '../../components/Toast'
import { AppShell, Avatar, ErrorBox, Field, Spinner, TopBar, formatDate } from '../../components/ui'
import { useApi } from '../../hooks'
import { progressText, tooBig, uploadFile, withMime } from '../../media'
import VoiceRecorder from '../memories/VoiceRecorder'
import { IdeaQuestion, IdeaStatus, NoChestFace } from './IdeaCard'
import { CONVERT, NO_CHEST, duration, referenceLines, timeText, categoryLabel } from './ideaUtils'
import { CategoryChips, PersonFaces } from './QuickIdea'
import { markNoticesRead } from '../Notifications'
import { t } from '../../i18n/index.js'

function References({ text }) {
  const lines = referenceLines(text)
  if (!lines.length) return null
  return (
    <section className="idea-refs" aria-labelledby="idea-refs">
      <h2 id="idea-refs" className="compose-label">{t('ideas:referencias')}</h2>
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
          <strong>{t('ideas:compartio-esta-idea-contigo', { name: idea.author_name.split(' ')[0] })}</strong>
          <small className="muted">{formatDate(idea.created_at)} · {timeText(idea.created_at)}{idea.category && ` · ${categoryLabel(idea.category)}`}</small>
        </span>
      </header>
      <IdeaQuestion question={idea.question} />
      {idea.audio_url && <AudioClip className="idea-player" src={idea.audio_url} from={`/api/ideas/${idea.id}`} seconds={idea.audio_duration} />}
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

  if (loading && !idea) return <AppShell><TopBar title={t('ideas:idea')} /><Spinner /></AppShell>
  if (loadError) return <AppShell><TopBar title={t('ideas:idea')} /><ErrorBox error={loadError} /></AppShell>
  if (!idea.mine) return <AppShell><TopBar title={t('ideas:idea')} /><ReadOnly idea={idea} /></AppShell>
  if (!form) return <AppShell><TopBar title={t('ideas:idea')} /><Spinner /></AppShell>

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
    if (!hasAudio && !form.text.trim()) return setError(t('ideas:graba-un-audio-o-escribe-algo-para'))
    setError('')
    try {
      const body = { text: form.text.trim() || null, references: form.references.trim() || null, category: form.category || null }
      if (newAudio) {
        setBusy(progressText('audio'))
        body.audio_key = await uploadFile(newAudio.file, 'audio', (pct) => setBusy(progressText('audio', pct)))
        body.audio_duration = newAudio.seconds
      } else if (removeAudio) body.remove_audio = true
      setBusy(t('ideas:guardando'))
      const saved = await api(`/api/ideas/${id}`, { method: 'PATCH', body })
      setForm(null)   // se vuelve a rellenar con lo guardado
      setIdea(saved)
      setNewAudio(null)
      setRemoveAudio(false)
      showToast(t('ideas:cambios-guardados'))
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
      showToast(target ? t('ideas:en-el-cofre-de-solo-tu-la-ves', { name: target.name.split(' ')[0] }) : t('ideas:ahora-es-solo-para-ti'))
    } catch (err) { setError(err.message) }
  }

  async function share() {
    const msg = idea.person?.is_linked
      ? t('ideas:compartir-esta-idea-con-podra-verla-en', { name })
      : t('ideas:compartir-esta-idea-con-aun-no-tiene', { name })
    if (!confirm(msg)) return
    const before = idea
    setIdea({ ...idea, shared: true, shared_at: new Date().toISOString() })   // al momento
    showToast(t('ideas:compartida-con', { name }))
    try {
      setIdea(await api(`/api/ideas/${id}/share`, { method: 'POST' }))
    } catch (err) { setIdea(before); setError(err.message) }
  }

  async function unshare() {
    if (!confirm(t('ideas:dejar-de-compartir-esta-idea-ya-no', { name }))) return
    const before = idea
    setIdea({ ...idea, shared: false, shared_at: null })
    showToast(t('ideas:vuelve-a-ser-privada'))
    try {
      setIdea(await api(`/api/ideas/${id}/unshare`, { method: 'POST' }))
    } catch (err) { setIdea(before); setError(err.message) }
  }

  async function remove() {
    if (!confirm(t('ideas:eliminar-esta-idea-no-se-puede'))) return
    try {
      await api(`/api/ideas/${id}`, { method: 'DELETE' })
      navigate('/ideas', { replace: true })
    } catch (err) { setError(err.message) }
  }

  return (
    <AppShell>
      <TopBar title={t('ideas:idea')} />
      <form className="idea-detail stack" onSubmit={save}>
        <header className="idea-detail-head">
          {idea.person ? <Avatar name={idea.person.name} src={idea.person.photo_url} size={48} /> : <NoChestFace />}
          <span>
            <strong>{idea.person ? t('ideas:en-el-cofre-de', { name }) : t('ideas:solo-para-mi')}</strong>
            <small className="muted">{formatDate(idea.created_at)} · {timeText(idea.created_at)}</small>
          </span>
        </header>
        <IdeaStatus idea={idea} />
        <IdeaQuestion question={idea.question} />

        <section className="stack-sm" aria-label={t('ideas:nota-de-voz-3')}>
          {newAudio && <AudioClip className="idea-player" src={newAudio.url} seconds={newAudio.seconds} label={t('ideas:la-nueva-grabacion-sin-guardar')} />}
          {!newAudio && idea.audio_url && !removeAudio && (
            <AudioClip className="idea-player" src={idea.audio_url} from={`/api/ideas/${idea.id}`} seconds={idea.audio_duration} />
          )}
          <div className="row-actions idea-audio-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRecording(true)}>
              <Icon name="mic" size={18} /> {hasAudio ? t('ideas:regrabar') : t('ideas:anadir-audio')}
            </button>
            {hasAudio && (
              <button type="button" className="btn-text danger"
                onClick={() => { if (newAudio) setNewAudio(null); else setRemoveAudio(true) }}>
                <Icon name="trash" size={16} /> {t('ideas:quitar-audio')}
              </button>
            )}
          </div>
        </section>

        <Field label={t('ideas:texto')} htmlFor="idea-text">
          <textarea id="idea-text" rows={6} maxLength={10000} value={form.text} onChange={set('text')}
            placeholder={t('ideas:desarrolla-la-idea-cuando-quieras')} />
        </Field>
        <Field label={t('ideas:referencias')} htmlFor="idea-refs" hint={t('ideas:enlaces-o-notas-uno-por-linea')}>
          <textarea id="idea-refs" rows={3} maxLength={4000} value={form.references} onChange={set('references')} />
        </Field>
        {form.references.trim() && form.references === (idea.references || '') && <References text={idea.references} />}
        <div className="field">
          <span className="compose-label">{t('ideas:categoria')}</span>
          <CategoryChips value={form.category} onChange={(category) => setForm((f) => ({ ...f, category, touched: true }))} />
        </div>

        <ErrorBox error={error} />
        <button className="btn btn-primary" disabled={!!busy || !dirty}>{busy || t('ideas:guardar-cambios')}</button>
      </form>

      <section className="idea-actions" aria-label={t('ideas:que-hacer-con-esta-idea')}>
        {!idea.shared && (
          <button type="button" className="list-row" onClick={() => setChoosing(true)} aria-haspopup="dialog">
            <span className="row-icon"><Icon name="archive" size={20} /></span>
            <span className="row-text">
              <strong>{idea.person ? t('ideas:cambiar-de-cofre') : t('ideas:elegir-un-cofre')}</strong>
              <small>{idea.person ? t('ideas:o-dejarla-solo-para-ti') : t('ideas:hace-falta-para-poder-compartirla')}</small>
            </span>
          </button>
        )}
        {idea.shared ? (
          <button type="button" className="list-row" onClick={unshare}>
            <span className="row-icon"><Icon name="lock" size={20} /></span>
            <span className="row-text"><strong>{t('ideas:dejar-de-compartir')}</strong><small>{t('ideas:ya-no-podra-verla', { name })}</small></span>
          </button>
        ) : idea.person && (
          <button type="button" className="list-row" onClick={share}>
            <span className="row-icon"><Icon name="share" size={20} /></span>
            <span className="row-text"><strong>{t('ideas:compartir-con', { name })}</strong><small>{t('ideas:podra-verla-en-vuestro-cofre')}</small></span>
          </button>
        )}
        <button type="button" className="list-row" onClick={() => setConverting(true)} aria-haspopup="dialog">
          <span className="row-icon"><Icon name="sparkle" size={20} /></span>
          <span className="row-text"><strong>{t('ideas:convertir-en')}</strong><small>{t('ideas:un-recuerdo-o-una-capsula-la-idea-se')}</small></span>
        </button>
        <button type="button" className="list-row" onClick={remove}>
          <span className="row-icon danger"><Icon name="trash" size={20} /></span>
          <span className="row-text"><strong className="danger">{t('ideas:eliminar-idea')}</strong></span>
        </button>
      </section>

      {recording && (
        <BottomSheet title={hasAudio ? t('ideas:regrabar-la-nota-de-voz') : t('ideas:anadir-una-nota-de-voz')} onClose={() => setRecording(false)}>
          <VoiceRecorder addLabel={t('ideas:usar-esta-grabacion')} onRecorded={recorded} />
        </BottomSheet>
      )}
      {choosing && (
        <BottomSheet title={t('ideas:en-que-cofre')} onClose={() => setChoosing(false)} className="idea-sheet">
          <div className="stack">
            <PersonFaces none people={people || []} value={idea.person?.id ?? NO_CHEST} onChange={moveTo} label={t('ideas:en-que-cofre')} />
            <small className="hint center"><Icon name="lock" size={13} /> {t('ideas:elegir-un-cofre-no-la-comparte')}</small>
          </div>
        </BottomSheet>
      )}
      {converting && (
        <BottomSheet title={t('ideas:convertir-en')} onClose={() => setConverting(false)}>
          <div className="convert-grid">
            {CONVERT.map((c) => (
              <Link key={c.key} to={c.to(id)} className="convert-option">
                <span className="create-icon"><Icon name={c.icon} /></span>
                <strong>{c.label}</strong>
              </Link>
            ))}
          </div>
          <small className="hint center">{idea.person ? t('ideas:se-abrira-con-y-el-texto-ya-puestos', { name }) : t('ideas:se-abrira-con-el-texto-ya-puesto-alli')}</small>
        </BottomSheet>
      )}
      {toast}
    </AppShell>
  )
}
