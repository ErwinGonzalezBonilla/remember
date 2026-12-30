import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, mediaUrl } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import ConfirmSheet from '../../components/ConfirmSheet'
import IOSMenu from '../../components/IOSMenu'
import { SealingAnimation } from './CapsuleMagic'
import Icon from '../../components/Icon'
import VoiceRecorder, { canRecord } from '../memories/VoiceRecorder'
import { relationText, AppShell, Avatar, ErrorBox, Field, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { AUDIO_ACCEPT, LIMITS_MB, compressImage, kindOf, progressText, tooBig, uploadFile, videoPoster, withMime } from '../../media'
import { countsText } from './capsuleUtils'
import { localZone, openingText, zoneName, zonedInstant, zonedParts } from '../../timezones'
import { titleFrom } from '../ideas/ideaUtils'

const MAX_ITEMS = 10

/** Día por defecto: el que llega en ?fecha=AAAA-MM-DD (desde el calendario) si es hoy o futuro; si no, dentro de un año. */
function defaultDate(fecha) {
  const today = new Date().toLocaleDateString('sv')
  if (/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') && fecha >= today) return fecha
  const d = new Date()
  d.setFullYear(d.getFullYear() + 1)
  return d.toLocaleDateString('sv')
}

function FilePreview({ kind, url, poster }) {
  if (kind === 'photo' || (kind === 'video' && poster)) return <img src={poster || url} alt="" />
  if (kind === 'video') return <video src={url} muted playsInline />
  return <span className="file-audio"><Icon name="mic" size={22} /></span>
}

/** Miniatura de un video (opcional): si falla, el video se guarda sin ella. */
async function uploadPoster(file) {
  try {
    const poster = await videoPoster(file)
    return poster ? await uploadFile(poster, 'photo') : null
  } catch {
    return null
  }
}

/** Ilustración de un regalo con los colores de la marca. */
function GiftArt() {
  return (
    <svg className="gift-art" viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="52" r="40" className="gift-art-bg" />
      <path d="M16 22l3 3M80 20l-3 4M86 46h-5M10 50h5" stroke="var(--coral)" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="24" y="46" width="48" height="34" rx="6" fill="var(--petrol)" />
      <rect x="20" y="35" width="56" height="13" rx="5" fill="#0A8E92" />
      <rect x="44" y="35" width="8" height="45" fill="var(--coral)" />
      <path d="M48 35c-4-9-15-12-16-5-1 5 8 6 16 5Zm0 0c4-9 15-12 16-5 1 5-8 6-16 5Z" fill="var(--coral)" />
      <path d="M30 58h8M30 64h5" stroke="var(--sky)" strokeWidth="2" strokeLinecap="round" opacity=".7" />
    </svg>
  )
}

export default function CapsuleForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { data: people } = useApi('/api/people')
  const { data: existing, error: loadError } = useApi(id ? `/api/capsules/${id}` : null)
  const [form, setForm] = useState({
    title: '', message: '', person_id: params.get('persona') ? Number(params.get('persona')) : null,
    date: defaultDate(params.get('fecha')), time: '09:00',
  })
  const [items, setItems] = useState([])        // ya subidos
  const [pending, setPending] = useState([])    // { file, kind, url } por subir
  const audioInput = useRef(null)
  const posters = useRef(new Map())
  const [sealAnim, setSealAnim] = useState(null)   // { id, until } mientras se ve la animación de sellar
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [sealing, setSealing] = useState(false)     // la confirmación antes de sellar
  // La zona con la que se escribe la hora: la de este móvil o, si es un borrador, la que se guardó con él
  const [zone, setZone] = useState(localZone)
  const [showWhen, setShowWhen] = useState(false)   // el día y la hora, al tocar la frase
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  // Convertir una idea (?idea=ID): su persona como destinataria, su texto en la carta y su nota de voz como archivo
  const ideaId = !id && /^\d+$/.test(params.get('idea') || '') ? params.get('idea') : null
  const { data: idea } = useApi(ideaId ? `/api/ideas/${ideaId}` : null)
  const [ideaAudio, setIdeaAudio] = useState(false)
  useEffect(() => {
    if (!idea?.mine) return
    setForm((f) => ({ ...f, person_id: idea.person?.id ?? f.person_id, title: f.title || titleFrom(idea),
      message: f.message || idea.text || '' }))
    setIdeaAudio(!!idea.audio_url)
  }, [idea])

  useEffect(() => {
    if (!existing) return
    if (!existing.is_author || existing.status !== 'draft') { navigate(`/capsula/${existing.id}`, { replace: true }); return }
    setZone(existing.timezone)
    setForm({
      title: existing.title, message: existing.message || '', person_id: existing.person?.id ?? null,
      ...zonedParts(existing.open_at, existing.timezone),
    })
    setItems(existing.items)
  }, [existing, navigate])

  // Libera las vistas previas al salir de la pantalla.
  // La carta empieza con unos 5 renglones y crece al escribir (también al abrir un borrador largo).
  const letterRef = useRef(null)
  useLayoutEffect(() => {
    const el = letterRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [form.message, existing])

  const pendingRef = useRef(pending)
  pendingRef.current = pending
  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.url)), [])

  async function pick(fileList) {
    setError('')
    const room = MAX_ITEMS - items.length - pending.length - (ideaAudio ? 1 : 0)
    const files = [...fileList].slice(0, Math.max(0, room))
    if (fileList.length > files.length) setError(`Una cápsula puede tener como máximo ${MAX_ITEMS} archivos.`)
    const added = []
    for (const raw of files) {
      const f = await compressImage(withMime(raw))
      const big = tooBig(f)
      if (big) { setError(big); continue }
      added.push({ file: f, kind: kindOf(f), url: URL.createObjectURL(f) })
    }
    setPending((p) => [...p, ...added])
  }

  const openAt = zonedInstant(form.date, form.time, zone)
  const person = people?.find((p) => p.id === form.person_id)

  function validate(toSeal) {
    if (!form.title.trim()) return 'Dale un título a tu cápsula.'
    if (!form.person_id) return 'Elige para quién es la cápsula.'
    if (Number.isNaN(openAt.getTime())) return 'Elige el día y la hora en que se abrirá.'
    if (openAt <= new Date()) return 'La fecha de apertura tiene que ser en el futuro.'
    if (toSeal && !form.message.trim() && !items.length && !pending.length && !ideaAudio) {
      return 'Escribe un mensaje o añade al menos una foto, video o audio.'
    }
    return ''
  }

  function askToSeal() {
    const problem = validate(true)
    setError(problem)
    if (!problem) setSealing(true)
  }

  async function save(toSeal) {
    setSealing(false)
    const problem = validate(toSeal)
    if (problem) return setError(problem)
    setError('')
    const body = { title: form.title, message: form.message || null, person_id: form.person_id,
      open_at: openAt.toISOString(), timezone: zone }
    let capsuleId = id
    try {
      setBusy('Guardando…')
      const saved = id
        ? await api(`/api/capsules/${id}`, { method: 'PUT', body })
        : await api('/api/capsules', { method: 'POST', body })
      capsuleId = saved.id
      if (idea?.mine && !id) {
        // La idea no se borra: solo queda marcada como convertida en esta cápsula
        await api(`/api/ideas/${idea.id}/converted`, { method: 'POST', body: { kind: 'capsule', id: capsuleId } }).catch(() => {})
      }
      if (ideaAudio) {
        // La misma nota de voz de la idea, sin volver a subirla
        setBusy(progressText('audio'))
        const fd = new FormData()
        fd.append('kind', 'audio')
        fd.append('idea_id', idea.id)
        const after = await api(`/api/capsules/${capsuleId}/items`, { method: 'POST', form: fd })
        setItems(after.items)
        setIdeaAudio(false)
      }
      // Uno por uno, directos al almacén; aquí solo se envía la clave de cada archivo
      for (let i = 0; i < pending.length; i += 1) {
        const { kind, file } = pending[i]
        const step = pending.length > 1 ? ` (${i + 1} de ${pending.length})` : ''
        setBusy(progressText(kind) + step)
        const key = await uploadFile(file, kind, (pct) => setBusy(progressText(kind, pct) + step))
        const fd = new FormData()
        fd.append('kind', kind)
        fd.append('media_key', key)
        const poster = kind === 'video' && (posters.current.get(file) || await uploadPoster(file))
        if (poster) posters.current.set(file, poster)   // al reintentar, la misma petición con la misma miniatura
        if (poster) fd.append('poster_key', poster)
        const after = await api(`/api/capsules/${capsuleId}/items`, { method: 'POST', form: fd })
        setItems(after.items)
        setPending((p) => p.slice(1))
      }
      if (toSeal) {
        setBusy('Sellando…')
        const sealed = await api(`/api/capsules/${capsuleId}/seal`, { method: 'POST' })
        // La animación de sellar; al terminar (o al saltarla), la confirmación de siempre
        setSealAnim({ id: capsuleId, until: openingText(sealed.open_at, sealed.timezone) })
        return
      }
      navigate(`/capsula/${capsuleId}`, { replace: true, state: { sealed: toSeal } })
    } catch (err) {
      // ¿Se selló y lo que se perdió fue la respuesta? Entonces está hecha
      const after = toSeal && capsuleId ? await api(`/api/capsules/${capsuleId}`).catch(() => null) : null
      if (after && after.status !== 'draft') {
        setSealAnim({ id: capsuleId, until: openingText(after.open_at, after.timezone) })
        return
      }
      setError(err.message)
      setBusy('')
      // Si ya se creó, los siguientes intentos editan esa misma cápsula.
      if (!id && capsuleId) navigate(`/capsulas/${capsuleId}/editar`, { replace: true })
    }
  }

  async function removeItem(itemId) {
    try {
      const after = await api(`/api/capsules/${id}/items/${itemId}`, { method: 'DELETE' })
      setItems(after.items)
    } catch (err) { setError(err.message) }
  }

  if (loadError) return <AppShell nav={false}><TopBar title="Cápsula" /><ErrorBox error={loadError} /></AppShell>
  if (id && !existing) return <AppShell nav={false}><Spinner /></AppShell>
  const total = items.length + pending.length + (ideaAudio ? 1 : 0)

  const firstName = person ? person.name.split(' ')[0] : ''
  const validDate = !Number.isNaN(openAt.getTime()) && openAt > new Date()
  const whenOpen = showWhen || !validDate
  const full = total >= MAX_ITEMS
  const counts = countsText(Object.fromEntries(['photo', 'video', 'audio']
    .map((k) => [k, [...items, ...pending, ...(ideaAudio ? [{ kind: 'audio' }] : [])].filter((x) => x.kind === k).length]).filter(([, n]) => n)))

  return (
    <AppShell nav={false}>
      {sealAnim && (
        <SealingAnimation until={sealAnim.until}
          onDone={() => navigate(`/capsula/${sealAnim.id}`, { replace: true, state: { sealed: true } })} />
      )}
      <TopBar title={id ? 'Editar cápsula' : 'Nueva cápsula'} />
      {idea?.mine && <p className="idea-from"><Icon name="bulb" size={16} stroke={2} /> Desde tu idea. La idea se queda donde está.</p>}
      <form onSubmit={(e) => { e.preventDefault(); save(false) }} className="capsule-compose">
        <header className="compose-hero">
          <GiftArt />
          <div>
            <h2>Un mensaje para <span className="compose-hand">el futuro</span></h2>
            <p>Escríbelo hoy y elige el día en que se abrirá.</p>
          </div>
        </header>

        <section className="compose-section">
          <h3 className="compose-label">¿Para quién es?</h3>
          {!people && <small className="muted">Cargando tus personas…</small>}
          {people && !people.length && (
            <small className="muted">Primero añade a alguien en <Link to="/personas/nueva"><b>Personas</b></Link>.</small>
          )}
          {people?.length > 0 && (
            <div className="recipient-row" role="radiogroup" aria-label="¿Para quién es?">
              {people.map((p) => {
                const on = form.person_id === p.id
                return (
                  <button type="button" key={p.id} role="radio" aria-checked={on} className={`recipient ${on ? 'on' : ''}`}
                    onClick={() => setForm((f) => ({ ...f, person_id: p.id }))} aria-label={`${p.name} · ${relationText(p)}`}>
                    <span className="recipient-face">
                      <Avatar name={p.name} src={p.photo_url} size={58} />
                      {on && <span className="recipient-check"><Icon name="check" size={14} /></span>}
                    </span>
                    <span className="recipient-name">{p.name.split(' ')[0]}</span>
                  </button>
                )
              })}
            </div>
          )}
          {person && !person.is_linked && (
            <small className="hint">{person.name} aún no está conectada contigo. La verá cuando cree su cuenta y conectéis (si ya llegó la fecha, la encontrará abierta).</small>
          )}
        </section>

        <section className="paper" aria-label="Tu carta">
          <input className="paper-title" value={form.title} onChange={set('title')} maxLength={120}
            placeholder="Para cuando cumplas 18" aria-label="Título" required />
          <textarea ref={letterRef} className="paper-letter" rows={5} maxLength={5000} value={form.message} onChange={set('message')}
            aria-label="Tu carta" placeholder={`${firstName ? `${firstName}, cuando` : 'Cuando'} leas esto…`} />
          <small className="paper-count">{form.message.length}/5000</small>
        </section>

        <section className="compose-section">
          <h3 className="compose-label">Añade recuerdos <small className="muted">({total}/{MAX_ITEMS})</small></h3>
          <div className="media-buttons">
            {[['camera', 'Fotos', 'image/*'], ['video', 'Videos', 'video/*']].map(([icon, label, accept]) => (
              <label key={label} className={`media-button ${full ? 'disabled' : ''}`} aria-disabled={full}>
                <span className="media-button-icon"><Icon name={icon} size={24} /></span>
                <span>{label}</span>
                {!full && (
                  // Oculto a la vista pero enfocable: así también se abre con el teclado
                  <input type="file" accept={accept} multiple className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
                )}
              </label>
            ))}
            {/* Audio: menú como el nativo del iPhone → grabar una nota de voz aquí mismo o elegir archivos */}
            <IOSMenu label="Añadir un audio" align="right" items={[
              { label: 'Grabar nota de voz', icon: 'mic', disabled: !canRecord(), onSelect: () => setRecording(true) },
              // Con sus extensiones (AUDIO_ACCEPT), en iPhone abre directamente Archivos
              { label: 'Seleccionar archivos', icon: 'folder', onSelect: () => audioInput.current?.click() },
            ]}>
              {(props) => (
                <button type="button" {...props} className={`media-button ${full ? 'disabled' : ''}`} disabled={full}>
                  <span className="media-button-icon"><Icon name="mic" size={24} /></span>
                  <span>Audio</span>
                </button>
              )}
            </IOSMenu>
            <input ref={audioInput} type="file" accept={AUDIO_ACCEPT} multiple className="sr-only" aria-hidden="true" tabIndex={-1}
              onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
          </div>
          {recording && (
            <BottomSheet title="Grabar nota de voz" onClose={() => setRecording(false)}>
              <VoiceRecorder addLabel="Añadir a la cápsula" onRecorded={(f) => { pick([f]); setRecording(false) }} />
            </BottomSheet>
          )}
          {total > 0 && (
            <div className="capsule-files">
              {items.map((it) => (
                <div key={`i${it.id}`} className="capsule-file">
                  <FilePreview kind={it.kind} url={mediaUrl(it.media_url)} poster={mediaUrl(it.poster_url)} />
                  <button type="button" className="file-x" aria-label="Quitar archivo" onClick={() => removeItem(it.id)}><Icon name="x" size={14} /></button>
                </div>
              ))}
              {ideaAudio && (
                <div className="capsule-file pending" title="La nota de voz de tu idea">
                  <FilePreview kind="audio" />
                  <button type="button" className="file-x" aria-label="Quitar la nota de voz de la idea" onClick={() => setIdeaAudio(false)}><Icon name="x" size={14} /></button>
                </div>
              )}
              {pending.map((p, i) => (
                <div key={p.url} className="capsule-file pending">
                  <FilePreview kind={p.kind} url={p.url} />
                  <button type="button" className="file-x" aria-label="Quitar archivo"
                    onClick={() => setPending((all) => all.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <small className="hint">
            {counts && <>{counts}. </>}
            Opcional. Fotos hasta {LIMITS_MB.photo} MB, audios hasta {LIMITS_MB.audio} MB y videos hasta {LIMITS_MB.video} MB; las fotos se reducen solas.
          </small>
        </section>

        <section className="compose-section">
          <button type="button" className="when-phrase" aria-expanded={whenOpen} aria-controls="cuando"
            onClick={() => setShowWhen((v) => !v)}>
            <Icon name="calendar" size={20} />
            <span>{validDate ? <>Se abrirá el <b>{openingText(openAt, zone)}</b></> : <b>Elige cuándo se abrirá</b>}</span>
            <Icon name={whenOpen ? 'up' : 'edit'} size={16} className="when-edit" />
          </button>
          {whenOpen && (
            <div className="stack-sm" id="cuando">
              <div className="grid-2">
                <Field label="Día" htmlFor="cd"><input id="cd" type="date" value={form.date} min={new Date().toLocaleDateString('sv')} onChange={set('date')} required /></Field>
                <Field label="Hora" htmlFor="ch"><input id="ch" type="time" value={form.time} onChange={set('time')} required /></Field>
              </div>
              <small className="hint">Es la {zoneName(zone)}, y se guarda con la cápsula: se abrirá en ese momento exacto, estéis donde estéis.</small>
            </div>
          )}
        </section>

        <p className="compose-privacy">
          <Icon name="lock" size={16} />
          <span>Solo {firstName || 'esa persona'} podrá abrirla, y solo cuando llegue el día. Hasta entonces verá la cuenta atrás y quién se la dejó.</span>
        </p>

        <ErrorBox error={error} />

        <div className="row-actions">
          <button className="btn btn-ghost" disabled={!!busy}>{busy || 'Guardar borrador'}</button>
          <button type="button" className="btn btn-primary" disabled={!!busy} onClick={askToSeal} aria-haspopup="dialog">
            <Icon name="lock" size={18} /> Sellar cápsula
          </button>
        </div>
        <small className="hint center">Una vez sellada no se puede cambiar: así la sorpresa queda intacta.</small>
      </form>
      {sealing && (
        <ConfirmSheet title="¿Sellar la cápsula?" icon="lock" confirm="Sellar cápsula" cancel="Seguir editando"
          onConfirm={() => save(true)} onClose={() => setSealing(false)}>
          <p>«{form.title.trim()}», para <b>{person?.name}</b>.</p>
          <p>Se abrirá el <b>{openingText(openAt, zone)}</b>.</p>
          <p className="muted">Una vez sellada no se puede cambiar: ni la fecha, ni el contenido, ni para quién es.</p>
        </ConfirmSheet>
      )}
    </AppShell>
  )
}
