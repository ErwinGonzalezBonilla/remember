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
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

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
    if (fileList.length > files.length) setError(t('capsulas:una-capsula-puede-tener-como-maximo', { max: MAX_ITEMS }))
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
    if (!form.title.trim()) return t('capsulas:dale-un-titulo-a-tu-capsula')
    if (!form.person_id) return t('capsulas:elige-para-quien-es-la-capsula')
    if (Number.isNaN(openAt.getTime())) return t('capsulas:elige-el-dia-y-la-hora-en-que-se')
    if (openAt <= new Date()) return t('capsulas:la-fecha-de-apertura-tiene-que-ser-en')
    if (toSeal && !form.message.trim() && !items.length && !pending.length && !ideaAudio) {
      return t('capsulas:escribe-un-mensaje-o-anade-al-menos')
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
      setBusy(t('capsulas:guardando'))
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
        const step = pending.length > 1 ? ` ${t('capsulas:de-2', { n: i + 1, total: pending.length })}` : ''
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
        setBusy(t('capsulas:sellando'))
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

  if (loadError) return <AppShell nav={false}><TopBar title={t('capsulas:capsula')} /><ErrorBox error={loadError} /></AppShell>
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
      <TopBar title={id ? t('capsulas:editar-capsula') : t('capsulas:nueva-capsula')} />
      {idea?.mine && <p className="idea-from"><Icon name="bulb" size={16} stroke={2} /> {t('capsulas:desde-tu-idea-la-idea-se-queda-donde')}</p>}
      <form onSubmit={(e) => { e.preventDefault(); save(false) }} className="capsule-compose">
        <header className="compose-hero">
          <GiftArt />
          <div>
            <h2>{t('capsulas:un-mensaje-para')} <span className="compose-hand">{t('capsulas:el-futuro')}</span></h2>
            <p>{t('capsulas:escribelo-hoy-y-elige-el-dia-en-que-se')}</p>
          </div>
        </header>

        <section className="compose-section">
          <h3 className="compose-label">{t('capsulas:para-quien-es')}</h3>
          {!people && <small className="muted">{t('capsulas:cargando-tus-personas')}</small>}
          {people && !people.length && (
            <small className="muted"><Rich k="capsulas:primero-anade-a-alguien-en-personas" c={[<Link to="/personas/nueva" />, <b />]} /></small>
          )}
          {people?.length > 0 && (
            <div className="recipient-row" role="radiogroup" aria-label={t('capsulas:para-quien-es')}>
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
            <small className="hint">{t('capsulas:aun-no-esta-conectada-contigo-la-vera', { name: person.name })}</small>
          )}
        </section>

        <section className="paper" aria-label={t('capsulas:tu-carta')}>
          <input className="paper-title" value={form.title} onChange={set('title')} maxLength={120}
            placeholder={t('capsulas:para-cuando-cumplas-18')} aria-label={t('capsulas:titulo')} required />
          <textarea ref={letterRef} className="paper-letter" rows={5} maxLength={5000} value={form.message} onChange={set('message')}
            aria-label={t('capsulas:tu-carta')} placeholder={firstName ? t('capsulas:nombre-cuando-leas', { name: firstName }) : t('capsulas:cuando-leas')} />
          <small className="paper-count">{form.message.length}/5000</small>
        </section>

        <section className="compose-section">
          <h3 className="compose-label">{t('capsulas:anade-recuerdos')} <small className="muted">({total}/{MAX_ITEMS})</small></h3>
          <div className="media-buttons">
            {[['camera', t('capsulas:fotos'), 'image/*'], ['video', t('capsulas:videos'), 'video/*']].map(([icon, label, accept]) => (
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
            <IOSMenu label={t('capsulas:anadir-un-audio')} align="right" items={[
              { label: t('capsulas:grabar-nota-de-voz'), icon: 'mic', disabled: !canRecord(), onSelect: () => setRecording(true) },
              // Con sus extensiones (AUDIO_ACCEPT), en iPhone abre directamente Archivos
              { label: t('capsulas:seleccionar-archivos'), icon: 'folder', onSelect: () => audioInput.current?.click() },
            ]}>
              {(props) => (
                <button type="button" {...props} className={`media-button ${full ? 'disabled' : ''}`} disabled={full}>
                  <span className="media-button-icon"><Icon name="mic" size={24} /></span>
                  <span>{t('capsulas:audio')}</span>
                </button>
              )}
            </IOSMenu>
            <input ref={audioInput} type="file" accept={AUDIO_ACCEPT} multiple className="sr-only" aria-hidden="true" tabIndex={-1}
              onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
          </div>
          {recording && (
            <BottomSheet title={t('capsulas:grabar-nota-de-voz')} onClose={() => setRecording(false)}>
              <VoiceRecorder addLabel={t('capsulas:anadir-a-la-capsula')} onRecorded={(f) => { pick([f]); setRecording(false) }} />
            </BottomSheet>
          )}
          {total > 0 && (
            <div className="capsule-files">
              {items.map((it) => (
                <div key={`i${it.id}`} className="capsule-file">
                  <FilePreview kind={it.kind} url={mediaUrl(it.media_url)} poster={mediaUrl(it.poster_url)} />
                  <button type="button" className="file-x" aria-label={t('capsulas:quitar-archivo')} onClick={() => removeItem(it.id)}><Icon name="x" size={14} /></button>
                </div>
              ))}
              {ideaAudio && (
                <div className="capsule-file pending" title={t('capsulas:la-nota-de-voz-de-tu-idea')}>
                  <FilePreview kind="audio" />
                  <button type="button" className="file-x" aria-label={t('capsulas:quitar-la-nota-de-voz-de-la-idea')} onClick={() => setIdeaAudio(false)}><Icon name="x" size={14} /></button>
                </div>
              )}
              {pending.map((p, i) => (
                <div key={p.url} className="capsule-file pending">
                  <FilePreview kind={p.kind} url={p.url} />
                  <button type="button" className="file-x" aria-label={t('capsulas:quitar-archivo')}
                    onClick={() => setPending((all) => all.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <small className="hint">
            {counts && <>{counts}. </>}
            {t('capsulas:opcional-fotos-hasta-mb-audios-hasta', { photo: LIMITS_MB.photo, audio: LIMITS_MB.audio, video: LIMITS_MB.video })}
          </small>
        </section>

        <section className="compose-section">
          <button type="button" className="when-phrase" aria-expanded={whenOpen} aria-controls="cuando"
            onClick={() => setShowWhen((v) => !v)}>
            <Icon name="calendar" size={20} />
            <span>{validDate ? <><Rich k="capsulas:se-abrira-el-2" v={{ date: openingText(openAt, zone) }} c={[<b />]} /></> : <b>{t('capsulas:elige-cuando-se-abrira')}</b>}</span>
            <Icon name={whenOpen ? 'up' : 'edit'} size={16} className="when-edit" />
          </button>
          {whenOpen && (
            <div className="stack-sm" id="cuando">
              <div className="grid-2">
                <Field label={t('capsulas:dia')} htmlFor="cd"><input id="cd" type="date" value={form.date} min={new Date().toLocaleDateString('sv')} onChange={set('date')} required /></Field>
                <Field label={t('capsulas:hora')} htmlFor="ch"><input id="ch" type="time" value={form.time} onChange={set('time')} required /></Field>
              </div>
              <small className="hint">{t('capsulas:es-la-y-se-guarda-con-la-capsula-se', { zone: zoneName(zone) })}</small>
            </div>
          )}
        </section>

        <p className="compose-privacy">
          <Icon name="lock" size={16} />
          <span>{t('capsulas:solo-podra-abrirla-y-solo-cuando', { name: firstName || t('capsulas:esa-persona') })}</span>
        </p>

        <ErrorBox error={error} />

        <div className="row-actions">
          <button className="btn btn-ghost" disabled={!!busy}>{busy || t('capsulas:guardar-borrador')}</button>
          <button type="button" className="btn btn-primary" disabled={!!busy} onClick={askToSeal} aria-haspopup="dialog">
            <Icon name="lock" size={18} /> {t('capsulas:sellar-capsula')}
          </button>
        </div>
        <small className="hint center">{t('capsulas:una-vez-sellada-no-se-puede-cambiar')}</small>
      </form>
      {sealing && (
        <ConfirmSheet title={t('capsulas:sellar-la-capsula')} icon="lock" confirm={t('capsulas:sellar-capsula')} cancel={t('capsulas:seguir-editando')}
          onConfirm={() => save(true)} onClose={() => setSealing(false)}>
          <p><Rich k="capsulas:sellar-resumen" v={{ title: form.title.trim(), name: person?.name }} c={[<b />]} /></p>
          <p><Rich k="capsulas:se-abrira-el-3" v={{ date: openingText(openAt, zone) }} c={[<b />]} /></p>
          <p className="muted">{t('capsulas:una-vez-sellada-no-se-puede-cambiar-ni')}</p>
        </ConfirmSheet>
      )}
    </AppShell>
  )
}
