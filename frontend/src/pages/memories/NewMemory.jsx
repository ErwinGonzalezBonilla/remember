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
    if (recState !== 'idle') return setError('Termina y añade la grabación antes de cambiar de pestaña.')
    setKind(k)      // lo elegido en las otras pestañas se conserva: solo se guarda lo de la que se ve
    setError('')
  }

  async function submit(e) {
    e?.preventDefault()
    if (busy) return
    if (kind === 'audio' && (recState === 'recording' || recState === 'paused')) return setError('Toca «Terminar» para acabar la grabación antes de guardar.')
    if (kind === 'audio' && recState === 'done') return setError('Toca «Añadir» para usar la grabación, o «Repetir» para hacer otra.')
    if (!form.title.trim()) return setError('Dale un título a tu recuerdo.')
    if (kind === 'text' && !form.description.trim()) return setError('Escribe el texto de tu nota.')
    if (kind === 'audio' && !file && !withIdeaAudio) return setError('Graba una nota de voz o elige un audio.')
    if (isAlbum(kind) && !album.length) return setError('Elige al menos una foto o un video.')
    if (needsPerson && !tagged.length) return setError('Tu idea era solo para ti. Elige con quién es este recuerdo.')
    setBusy('upload'); setError(''); setProgress({ text: 'Preparando…', value: 0 })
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
      setBusy('save'); setProgress({ text: 'Guardando…', value: 100 })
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
      <TopBar title="Nuevo recuerdo" onBack={guard.back} />
      {idea?.mine && <p className="idea-from"><Icon name="bulb" size={16} stroke={2} /> Desde tu idea. La idea se queda donde está.</p>}
      <form onSubmit={submit} className="stack new-memory" noValidate aria-busy={Boolean(busy)}>
        <div className="kind-picker" role="radiogroup" aria-label="Tipo de recuerdo">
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
                {album.length ? 'Añadir más fotos o videos' : 'Elegir fotos o videos'}
                <input type="file" accept={ALBUM_ACCEPT} multiple className="sr-only" disabled={Boolean(busy)}
                  onChange={(e) => { pickMany(e.target.files); e.target.value = '' }} />
              </label>
            )}
            <small className="hint">
              Puedes seleccionar varios archivos: hasta {ALBUM_MAX}, con fotos de hasta {LIMITS_MB.photo} MB (se reducen
              solas) y videos de hasta {LIMITS_MB.video} MB.
            </small>
          </div>
        )}

        {kind === 'audio' && (
          <div className="card upload upload-pick">
            {preview && <AudioClip src={preview} label="Tu nota de voz" />}
            {withIdeaAudio && (
              <>
                <AudioClip src={idea.audio_url} from={`/api/ideas/${idea.id}`} seconds={idea.audio_duration} label="La nota de voz de tu idea" />
                <button type="button" className="btn-text" onClick={() => setIdeaAudio(false)}>Usar otra grabación</button>
              </>
            )}
            {!file && !withIdeaAudio && <VoiceRecorder onRecorded={pick} onStateChange={setRecState} />}
            <label className={`btn btn-ghost ${busy ? 'disabled' : ''}`}>
              <Icon name={file ? 'refresh' : 'plus'} size={18} />
              {file ? 'Cambiar archivo' : 'O sube un audio'}
              <input type="file" accept={AUDIO_ACCEPT} className="sr-only" disabled={Boolean(busy)} onChange={(e) => { pick(e.target.files[0]); e.target.value = '' }} />
            </label>
            <small className="hint">Máximo {LIMITS_MB.audio} MB.</small>
          </div>
        )}

        <div className="card stack">
          <Field label="Título" htmlFor="t">
            <input id="t" value={form.title} onChange={set('title')} maxLength={120} placeholder="Escribe un título…" required />
          </Field>
          <Field label={kind === 'text' ? 'Tu mensaje' : 'Descripción (opcional)'} htmlFor="d">
            <textarea id="d" rows={kind === 'text' ? 6 : 3} value={form.description} onChange={set('description')}
              placeholder={kind === 'text' ? 'Escribe lo que sientes en este momento…' : 'Cuéntanos sobre este momento…'} />
          </Field>
          <div className="grid-2">
            <Field label="Fecha" htmlFor="f"><input id="f" type="date" value={form.happened_on} onChange={(e) => { dateByHand.current = true; set('happened_on')(e) }} /></Field>
            <Field label="Lugar (opcional)" htmlFor="l"><input id="l" value={form.location} onChange={set('location')} maxLength={160} placeholder="Agrega un lugar…" /></Field>
          </div>
        </div>
        <div className="card">
          <MilestonePicker value={form.milestone} onChange={(v) => setForm((f) => ({ ...f, milestone: v }))} />
        </div>

        <section className="card stack">
          <div>
            <h2 className="field-title">¿Con quién es este recuerdo?</h2>
            <small className="hint">Se guardará en su cofre. No hace falta que tenga cuenta.</small>
          </div>
          {people
            ? <PeoplePicker people={people} setPeople={setPeople} selected={tagged} onChange={setTagged} />
            : <small className="muted">Cargando tus personas…</small>}
          {people && !tagged.length && (
            <small className="hint">
              {needsPerson ? 'Tu idea era solo para ti: elige a quién va este recuerdo.' : 'Sin nadie elegido, será solo para ti (puedes elegir después).'}
            </small>
          )}
        </section>

        {busy && <ProgressBar value={progress.value} label={progress.text} />}
        <ErrorBox error={error} />
        {retry && !busy && <small className="hint center">No se ha perdido nada: lo que escribiste y lo que ya se subió sigue aquí.</small>}
        <button className="btn btn-coral-strong" disabled={Boolean(busy)}>
          {retry && !busy && <Icon name="refresh" size={18} />}
          {busy ? (busy === 'save' ? 'Guardando…' : 'Subiendo…') : retry ? 'Reintentar' : 'Guardar recuerdo'}
        </button>
        <PrivateBadge text="Solo tú decides quién ve cada recuerdo" />
      </form>
      {guard.asking && (
        <ConfirmSheet title="¿Descartar este recuerdo?" icon="trash" danger confirm="Descartar" cancel="Seguir editando"
          onConfirm={() => { upload.current?.abort(); guard.discard() }} onClose={guard.stay}>
          <p>Lo que has escrito y elegido no se guardará.</p>
        </ConfirmSheet>
      )}
    </AppShell>
  )
}
