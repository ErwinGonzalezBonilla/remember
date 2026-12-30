import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../../api/client'
import AudioClip from '../../audio/AudioClip'
import ConfirmSheet from '../../components/ConfirmSheet'
import Icon from '../../components/Icon'
import PeoplePicker from '../../components/PeoplePicker'
import { AppShell, ErrorBox, Field, PrivateBadge, ProgressBar, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { AUDIO_ACCEPT, LIMITS_MB, compressImage, progressText, tooBig, uploadFile, withMime } from '../../media'
import { oldest } from '../../takenOn'
import { ALBUM_ACCEPT, ALBUM_MAX, AlbumStrip, moveItem, prepareFiles, uploadAlbum, useRevokeOnUnmount } from './Album'
import { KIND_LABEL } from './MemoryCard'
import { canRetry, hasChanges } from './memoryDraft'
import { MILESTONE_MAX, MilestonePicker } from './Milestone'
import { useLeaveGuard } from './useLeaveGuard'
import VoiceRecorder from './VoiceRecorder'
import { titleFrom } from '../ideas/ideaUtils'
import { t } from '../../i18n/index.js'

const isAlbum = (kind) => kind === 'photo' || kind === 'video'
const KINDS = [
  { kind: 'photo', icon: 'camera' }, { kind: 'video', icon: 'video' },
  { kind: 'audio', icon: 'mic' }, { kind: 'text', icon: 'note' },
]

/** Fecha del recuerdo: la que llega en ?fecha=AAAA-MM-DD (desde el calendario) si es hoy o pasada; si no, hoy. */
function dayFrom(fecha) {
  const today = new Date().toLocaleDateString('sv')
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha || '') && fecha <= today ? fecha : today
}

export default function NewMemory() {
  const [params] = useSearchParams()
  const preselected = params.get('persona') ? [Number(params.get('persona'))] : []
  const { data: people, setData: setPeople } = useApi('/api/people')
  const [tagged, setTagged] = useState(preselected)
  const navigate = useNavigate()
  const [kind, setKind] = useState(KINDS.some((k) => k.kind === params.get('tipo')) ? params.get('tipo') : 'photo')
  const [file, setFile] = useState(null)        // nota de voz
  const [album, setAlbum] = useState([])        // fotos y videos: [{ id, file, kind, preview, key }]
  useRevokeOnUnmount(album)
  const [preview, setPreview] = useState(null)
  const [form, setForm] = useState({ title: '', description: '', location: '', happened_on: dayFrom(params.get('fecha')), milestone: (params.get('hito') || '').slice(0, MILESTONE_MAX) })
  const [recState, setRecState] = useState('idle')   // la grabadora: una grabación a medias también se perdería
  const [error, setErrorText] = useState('')
  const [retry, setRetry] = useState(false)     // el error se arregla volviendo a intentarlo
  const setError = (text) => { setErrorText(text); setRetry(false) }
  const [busy, setBusy] = useState('')          // '' | 'upload' (se puede cancelar) | 'save' (ya no)
  const [progress, setProgress] = useState({ text: '', value: 0 })
  const audioKey = useRef(null)                 // { file, key }: al reintentar no se sube otra vez
  const upload = useRef(null)                   // AbortController de lo que se está subiendo
  const start = useRef({ form, tagged })        // como se abrió: lo que ya venía puesto no cuenta como escrito
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  // La fecha de las fotos y videos elegidos (la más antigua), si no la has puesto tú ni venías de un día del calendario
  const dateByHand = useRef(dayFrom(params.get('fecha')) === params.get('fecha'))
  const mediaDay = isAlbum(kind) ? oldest(album.map((it) => it.day)) : null
  useEffect(() => {
    if (!dateByHand.current) setForm((f) => ({ ...f, happened_on: mediaDay || start.current.form.happened_on }))
  }, [mediaDay])

  // Convertir una idea (?idea=ID): su persona, su texto como descripción y, si es un audio, su nota de voz
  const ideaId = /^\d+$/.test(params.get('idea') || '') ? params.get('idea') : null
  const { data: idea } = useApi(ideaId ? `/api/ideas/${ideaId}` : null)
  const [ideaAudio, setIdeaAudio] = useState(false)
  useEffect(() => {
    if (!idea?.mine) return
    const fill = (f) => ({ ...f, title: f.title || titleFrom(idea), description: f.description || idea.text || '' })
    const tag = (t) => (idea.person && !t.includes(idea.person.id) ? [...t, idea.person.id] : t)
    setTagged(tag)
    setForm(fill)
    start.current = { form: fill(start.current.form), tagged: tag(start.current.tagged) }
    setIdeaAudio(!!idea.audio_url)
  }, [idea])
  const withIdeaAudio = kind === 'audio' && ideaAudio && !file
  const needsPerson = !!idea?.mine && !idea.person   // una idea sin cofre: al convertirla se pide la persona

  const dirty = hasChanges({ form, tagged, album, file, recording: recState !== 'idle' }, start.current)
  const guard = useLeaveGuard({ dirty: dirty || busy === 'upload', saving: busy === 'save' })
  useEffect(() => () => upload.current?.abort(), [])   // al salir se corta la subida: nada se guarda a medias

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function pick(raw) {
    setError('')
    if (!raw) return setFile(null)
    const f = await compressImage(withMime(raw))
    const big = tooBig(f, kind)
    if (big) return setError(big)
    setFile(f)
  }

  async function pickMany(list) {
    setError('')
    const { items, error: problem } = await prepareFiles(list, ALBUM_MAX - album.length)
    if (problem) setError(problem)
    if (items.length) setAlbum((a) => [...a, ...items])
  }

  function removeItem(id) {
    setAlbum((a) => {
      const it = a.find((x) => x.id === id)
      if (it) URL.revokeObjectURL(it.preview)
      return a.filter((x) => x.id !== id)
    })
  }

  function changeKind(k) {
    if (k === kind) return
    // Al salir de la pestaña se perdería: primero hay que terminarla y añadirla
    if (recState !== 'idle') return setError(t('recuerdos:termina-y-anade-la-grabacion-antes-de'))
    setKind(k)      // lo elegido en las otras pestañas se conserva: solo se guarda lo de la que se ve
    setError('')
  }

  async function submit(e) {
    e?.preventDefault()
    if (busy) return
    if (kind === 'audio' && (recState === 'recording' || recState === 'paused')) return setError(t('recuerdos:toca-terminar-para-acabar-la-grabacion'))
    if (kind === 'audio' && recState === 'done') return setError(t('recuerdos:toca-anadir-para-usar-la-grabacion-o'))
    if (!form.title.trim()) return setError(t('recuerdos:dale-un-titulo-a-tu-recuerdo'))
    if (kind === 'text' && !form.description.trim()) return setError(t('recuerdos:escribe-el-texto-de-tu-nota'))
    if (kind === 'audio' && !file && !withIdeaAudio) return setError(t('recuerdos:graba-una-nota-de-voz-o-elige-un-audio'))
    if (isAlbum(kind) && !album.length) return setError(t('recuerdos:elige-al-menos-una-foto-o-un-video'))
    if (needsPerson && !tagged.length) return setError(t('recuerdos:tu-idea-era-solo-para-ti-elige-con'))
    setBusy('upload'); setError(''); setProgress({ text: t('recuerdos:preparando'), value: 0 })
    const controller = new AbortController()
    upload.current = controller
    const fd = new FormData()
    fd.append('kind', isAlbum(kind) ? album[0].kind : kind)
    Object.entries(form).forEach(([k, v]) => v.trim() && fd.append(k, v.trim()))
    if (tagged.length) fd.append('person_ids', tagged.join(','))
    try {
      if (isAlbum(kind)) {
        // Uno detrás de otro, directos al almacén; si uno falla, al reintentar no se repiten los ya subidos
        const keys = await uploadAlbum(album, (text, value) => setProgress({ text, value }), () => setAlbum((a) => [...a]), controller.signal)
        fd.append('media_keys', JSON.stringify(keys))
      } else if (kind === 'audio' && file) {
        // El archivo va directo al almacén; aquí solo se envía su clave
        if (audioKey.current?.file !== file) {
          const key = await uploadFile(file, kind, (pct) => setProgress({ text: progressText(kind, pct), value: pct }), controller.signal)
          audioKey.current = { file, key }
        }
        fd.append('media_key', audioKey.current.key)
      } else if (withIdeaAudio) {
        fd.append('idea_audio', ideaId)   // la misma nota de voz de la idea, sin volver a subirla
      }
      if (controller.signal.aborted) return   // se descartó mientras subía
      guard.stay()     // si estaba la pregunta abierta: ya no se puede descartar
      setBusy('save'); setProgress({ text: t('recuerdos:guardando'), value: 100 })
      const memory = await api('/api/memories', { method: 'POST', form: fd })
      if (idea?.mine) {
        // La idea no se borra: solo queda marcada como convertida
        await api(`/api/ideas/${idea.id}/converted`, { method: 'POST', body: { kind: 'memory', id: memory.id } }).catch(() => {})
      }
      await guard.release()
      navigate(`/recuerdo/${memory.id}`, { replace: true })
    } catch (err) {
      if (controller.signal.aborted) return
      setErrorText(err.message)
      setRetry(canRetry(err))
      setBusy('')
    }
  }

  return (
    <AppShell nav={false}>
      <TopBar title={t('recuerdos:nuevo-recuerdo')} onBack={guard.back} />
      {idea?.mine && <p className="idea-from"><Icon name="bulb" size={16} stroke={2} /> {t('recuerdos:desde-tu-idea-la-idea-se-queda-donde')}</p>}
      <form onSubmit={submit} className="stack new-memory" noValidate aria-busy={Boolean(busy)}>
        <div className="kind-picker" role="radiogroup" aria-label={t('recuerdos:tipo-de-recuerdo')}>
          {KINDS.map((k) => (
            <button type="button" key={k.kind} role="radio" aria-checked={kind === k.kind}
              className={`quick-btn ${k.kind} ${kind === k.kind ? 'selected' : ''}`} disabled={Boolean(busy)} onClick={() => changeKind(k.kind)}>
              <span><Icon name={k.icon} size={22} /></span>{KIND_LABEL[k.kind]}
            </button>
          ))}
        </div>

        {isAlbum(kind) && (
          <div className="card upload upload-pick">
            {!album.length && <span className="upload-art" aria-hidden="true"><Icon name="image" size={40} stroke={1.6} /><span><Icon name="plus" size={16} stroke={3} /></span></span>}
            <AlbumStrip items={album} disabled={Boolean(busy)} onRemove={removeItem}
              onMove={(i, dir) => setAlbum((a) => moveItem(a, i, dir))} />
            {album.length < ALBUM_MAX && (
              <label className={`btn ${album.length ? 'btn-ghost' : 'btn-coral'} ${busy ? 'disabled' : ''}`}>
                {album.length > 0 && <Icon name="plus" size={18} />}
                {album.length ? t('recuerdos:anadir-mas-fotos-o-videos') : t('recuerdos:elegir-fotos-o-videos')}
                <input type="file" accept={ALBUM_ACCEPT} multiple className="sr-only" disabled={Boolean(busy)}
                  onChange={(e) => { pickMany(e.target.files); e.target.value = '' }} />
              </label>
            )}
            <small className="hint">
              {t('recuerdos:puedes-seleccionar-varios-archivos', { max: ALBUM_MAX, photo: LIMITS_MB.photo, video: LIMITS_MB.video })}
            </small>
          </div>
        )}

        {kind === 'audio' && (
          <div className="card upload upload-pick">
            {preview && <AudioClip src={preview} label={t('recuerdos:tu-nota-de-voz')} />}
            {withIdeaAudio && (
              <>
                <AudioClip src={idea.audio_url} from={`/api/ideas/${idea.id}`} seconds={idea.audio_duration} label={t('recuerdos:la-nota-de-voz-de-tu-idea')} />
                <button type="button" className="btn-text" onClick={() => setIdeaAudio(false)}>{t('recuerdos:usar-otra-grabacion')}</button>
              </>
            )}
            {!file && !withIdeaAudio && <VoiceRecorder onRecorded={pick} onStateChange={setRecState} />}
            <label className={`btn btn-ghost ${busy ? 'disabled' : ''}`}>
              <Icon name={file ? 'refresh' : 'plus'} size={18} />
              {file ? t('recuerdos:cambiar-archivo') : t('recuerdos:o-sube-un-audio')}
              <input type="file" accept={AUDIO_ACCEPT} className="sr-only" disabled={Boolean(busy)} onChange={(e) => { pick(e.target.files[0]); e.target.value = '' }} />
            </label>
            <small className="hint">{t('recuerdos:maximo-mb', { audio: LIMITS_MB.audio })}</small>
          </div>
        )}

        <div className="card stack">
          <Field label={t('recuerdos:titulo')} htmlFor="t">
            <input id="t" value={form.title} onChange={set('title')} maxLength={120} placeholder={t('recuerdos:escribe-un-titulo')} required />
          </Field>
          <Field label={kind === 'text' ? t('recuerdos:tu-mensaje') : t('recuerdos:descripcion-opcional')} htmlFor="d">
            <textarea id="d" rows={kind === 'text' ? 6 : 3} value={form.description} onChange={set('description')}
              placeholder={kind === 'text' ? t('recuerdos:escribe-lo-que-sientes-en-este-momento') : t('recuerdos:cuentanos-sobre-este-momento')} />
          </Field>
          <div className="grid-2">
            <Field label={t('recuerdos:fecha')} htmlFor="f"><input id="f" type="date" value={form.happened_on} onChange={(e) => { dateByHand.current = true; set('happened_on')(e) }} /></Field>
            <Field label={t('recuerdos:lugar-opcional')} htmlFor="l"><input id="l" value={form.location} onChange={set('location')} maxLength={160} placeholder={t('recuerdos:agrega-un-lugar')} /></Field>
          </div>
        </div>
        <div className="card">
          <MilestonePicker value={form.milestone} onChange={(v) => setForm((f) => ({ ...f, milestone: v }))} />
        </div>

        <section className="card stack">
          <div>
            <h2 className="field-title">{t('recuerdos:con-quien-es-este-recuerdo')}</h2>
            <small className="hint">{t('recuerdos:se-guardara-en-su-cofre-no-hace-falta')}</small>
          </div>
          {people
            ? <PeoplePicker people={people} setPeople={setPeople} selected={tagged} onChange={setTagged} />
            : <small className="muted">{t('recuerdos:cargando-tus-personas')}</small>}
          {people && !tagged.length && (
            <small className="hint">
              {needsPerson ? t('recuerdos:tu-idea-era-solo-para-ti-elige-a-quien') : t('recuerdos:sin-nadie-elegido-sera-solo-para-ti')}
            </small>
          )}
        </section>

        {busy && <ProgressBar value={progress.value} label={progress.text} />}
        <ErrorBox error={error} />
        {retry && !busy && <small className="hint center">{t('recuerdos:no-se-ha-perdido-nada-lo-que')}</small>}
        <button className="btn btn-coral-strong" disabled={Boolean(busy)}>
          {retry && !busy && <Icon name="refresh" size={18} />}
          {busy ? (busy === 'save' ? t('recuerdos:guardando') : t('recuerdos:subiendo')) : retry ? t('recuerdos:reintentar') : t('recuerdos:guardar-recuerdo')}
        </button>
        <PrivateBadge text={t('recuerdos:solo-tu-decides-quien-ve-cada-recuerdo')} />
      </form>
      {guard.asking && (
        <ConfirmSheet title={t('recuerdos:descartar-este-recuerdo')} icon="trash" danger confirm={t('recuerdos:descartar')} cancel={t('recuerdos:seguir-editando')}
          onConfirm={() => { upload.current?.abort(); guard.discard() }} onClose={guard.stay}>
          <p>{t('recuerdos:lo-que-has-escrito-y-elegido-no-se')}</p>
        </ConfirmSheet>
      )}
    </AppShell>
  )
}
