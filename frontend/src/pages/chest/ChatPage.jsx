import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, mediaUrl, thumb } from '../../api/client'
import Icon from '../../components/Icon'
import IOSMenu from '../../components/IOSMenu'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { AUDIO_ACCEPT, compressImage, progressText, tooBig, uploadFile, withMime } from '../../media'
import VoiceRecorder, { canRecord } from '../memories/VoiceRecorder'
import { buzz } from '../../vibration'
import { useChestPerson } from './ChestPages'
import { firstName } from './chestUtils'

/** Sondeo mientras el chat está abierto y visible (Vercel no tiene websockets): cada 2 s; si en 30 s no llega
 *  nada nuevo, cada 5 s. En segundo plano no pregunta. Cada pocos sondeos, la conversación entera (por si se borró algo). */
const FAST_MS = 2000
const SLOW_MS = 5000
const QUIET_MS = 30000
const FULL_EVERY = 15
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const hhmm = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
function dayLabel(iso) {
  const d = new Date(iso)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const day = new Date(d); day.setHours(0, 0, 0, 0)
  const diff = Math.round((today - day) / 86400000)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Ayer'
  if (diff < 7) return WEEKDAYS[d.getDay()].replace(/^./, (c) => c.toUpperCase())
  return `${d.getDate()} de ${MONTHS[d.getMonth()]}${d.getFullYear() !== today.getFullYear() ? ` de ${d.getFullYear()}` : ''}`
}

function Bubble({ m, selected, onSelect, onDelete, onRetry, seen }) {
  const time = hhmm(m.created_at)
  const src = m.preview || mediaUrl(m.media_url)
  return (
    <li className={`msg ${m.mine ? 'mine' : 'theirs'} kind-${m.kind} ${selected ? 'selected' : ''} ${m.pending ? 'is-pending' : ''} ${m.failed ? 'is-failed' : ''}`}>
      <div className="msg-bubble" onClick={m.mine && !m.temp ? onSelect : undefined}>
        {m.kind === 'photo' && (m.temp
          ? <span className="msg-photo"><img src={src} alt="Foto que estás enviando" decoding="async" /></span>
          : (
            <a href={src} target="_blank" rel="noopener noreferrer" className="msg-photo" onClick={(e) => e.stopPropagation()}>
              <img src={thumb(m.media_url, 640)} alt={m.mine ? 'Foto que enviaste' : 'Foto recibida'} loading="lazy" decoding="async" />
            </a>
          ))}
        {m.kind === 'audio' && <audio src={src} controls preload="metadata" className="msg-audio" aria-label="Nota de voz" />}
        {m.body && <p>{m.body}</p>}
        <span className="msg-meta">
          <time dateTime={m.created_at}>{time}</time>
          {m.pending && <span className="msg-sending"><Icon name="clock" size={12} stroke={2.4} /> <span className="sr-only">Enviando</span></span>}
          {seen && <span className="msg-seen"><Icon name="check" size={12} stroke={2.6} /> Visto</span>}
        </span>
      </div>
      {m.failed && (
        <span className="msg-failed" role="alert">
          No enviado · <button type="button" className="btn-text" onClick={onRetry}>Reintentar</button>
          <button type="button" className="btn-text" onClick={onDelete}>Descartar</button>
        </span>
      )}
      {m.mine && !m.temp && (
        <button type="button" className="msg-del" onClick={onDelete} aria-label={`Borrar tu mensaje de las ${time}`}>
          <Icon name="trash" size={16} />
        </button>
      )}
    </li>
  )
}

/** Conversación 1 a 1 con una persona conectada: texto, fotos y notas de voz. */
export default function ChatPage() {
  const { person, id, name, gate } = useChestPerson()
  const [chat, setChat] = useState(null)
  const [pending, setPending] = useState([])   // mis mensajes aún sin confirmar: { tempId, kind, body, file, preview, failed }
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [progress, setProgress] = useState('')
  const [voice, setVoice] = useState(false)
  const [selected, setSelected] = useState(null)
  const list = useRef(null)
  const atBottom = useRef(true)
  const audioInput = useRef(null)
  const lastId = useRef(null)
  const lastNews = useRef(Date.now())   // cuándo llegó (o envié) el último mensaje: marca el ritmo del sondeo
  const polls = useRef(0)
  const timer = useRef(null)
  const seq = useRef(0)

  const known = useRef(null)   // ids ya vistos: para vibrar solo con los mensajes nuevos de la otra persona
  const chatRef = useRef(chat)
  chatRef.current = chat

  /** Pide solo lo nuevo (?after=) y lo junta; cada FULL_EVERY sondeos, la conversación entera. */
  const load = useCallback(async ({ full = false } = {}) => {
    const prev = chatRef.current
    const lastServer = prev?.messages.at(-1)?.id
    const incremental = !full && prev?.can_chat && lastServer != null && polls.current % FULL_EVERY !== 0
    polls.current += 1
    try {
      const data = await api(`/api/people/${id}/chat${incremental ? `?after=${lastServer}` : ''}`)
      const fresh = data.messages.filter((m) => !known.current?.has(m.id))
      if (known.current && fresh.some((m) => !m.mine)) buzz()
      if (fresh.length) lastNews.current = Date.now()
      setChat((c) => {
        if (!c) return data
        if (!data.partial) {
          // La conversación entera; lo que confirmé mientras estaba en camino se queda
          const last = data.messages.at(-1)?.id ?? 0
          return { ...data, messages: [...data.messages, ...c.messages.filter((m) => m.id > last)] }
        }
        const ids = new Set(c.messages.map((m) => m.id))
        const messages = [...c.messages, ...data.messages.filter((m) => !ids.has(m.id))]
          .map((m) => (m.mine && !m.read_at && data.seen_upto != null && m.id <= data.seen_upto ? { ...m, read_at: true } : m))
        return { ...c, messages }
      })
      known.current = new Set([...(known.current || []), ...data.messages.map((m) => m.id)])
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [id])

  // Sondeo: 2 s mientras hay conversación, 5 s tras 30 s en silencio; nada con la app en segundo plano
  useEffect(() => {
    let stopped = false
    const tick = async () => {
      if (stopped || document.visibilityState !== 'visible') return
      if (chatRef.current && !chatRef.current.can_chat) return   // aún no estáis conectados: nada que esperar
      await load()
      if (stopped) return
      timer.current = setTimeout(tick, Date.now() - lastNews.current < QUIET_MS ? FAST_MS : SLOW_MS)
    }
    const onVisible = () => {
      clearTimeout(timer.current)
      if (document.visibilityState === 'visible') { lastNews.current = Date.now(); tick() }
    }
    load({ full: true }).then(() => { if (!stopped) timer.current = setTimeout(tick, FAST_MS) })
    document.addEventListener('visibilitychange', onVisible)
    return () => { stopped = true; clearTimeout(timer.current); document.removeEventListener('visibilitychange', onVisible) }
  }, [load])

  // Libera las vistas previas locales al salir
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  useEffect(() => () => pendingRef.current.forEach((p) => p.preview && URL.revokeObjectURL(p.preview)), [])

  // Bajar al último mensaje cuando llega uno nuevo (si ya estabas abajo, o si es mío)
  const messages = chat?.messages || []
  const shown = [...messages, ...pending.map((p) => ({
    id: p.tempId, temp: true, mine: true, kind: p.kind, body: p.body, preview: p.preview, created_at: p.created_at,
    pending: !p.failed, failed: p.failed,
  }))]
  const newest = shown.at(-1)?.id ?? null
  useLayoutEffect(() => {
    if (newest !== lastId.current && (atBottom.current || shown.at(-1)?.mine)) {
      window.scrollTo({ top: document.documentElement.scrollHeight })
    }
    lastId.current = newest
  }, [newest]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onScroll = () => { atBottom.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80 }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const patchPending = (tempId, change) => setPending((all) => all.map((p) => (p.tempId === tempId ? { ...p, ...change } : p)))

  /** Envía un mensaje que ya está en pantalla (con el relojito). Al confirmarse se cambia por el del servidor. */
  async function deliver(item) {
    patchPending(item.tempId, { failed: false })
    try {
      let key = item.key
      if (item.file && !key) {
        const kind = item.kind
        setProgress(progressText(kind, null))
        key = await uploadFile(item.file, kind, (pct) => setProgress(progressText(kind, pct)))
        patchPending(item.tempId, { key })   // si falla después, al reintentar no se vuelve a subir
      }
      const body = item.kind === 'text' ? { kind: 'text', body: item.body } : { kind: item.kind, media_key: key, body: item.body || null }
      const msg = await api(`/api/people/${id}/chat`, { method: 'POST', body })
      known.current?.add(msg.id)
      setChat((c) => (c.messages.some((m) => m.id === msg.id) ? c : { ...c, messages: [...c.messages, msg] }))
      setPending((all) => all.filter((p) => p.tempId !== item.tempId))
      if (item.preview) setTimeout(() => URL.revokeObjectURL(item.preview), 30000)   // el audio puede seguir sonando
      lastNews.current = Date.now()
      load()   // justo después de enviar: lo que la otra persona haya escrito mientras
    } catch {
      patchPending(item.tempId, { failed: true })
    } finally {
      setProgress('')
    }
  }

  function queue(item) {
    seq.current += 1
    const full = { ...item, tempId: `tmp-${seq.current}`, created_at: new Date().toISOString(), failed: false }
    setPending((all) => [...all, full])
    atBottom.current = true
    deliver(full)
  }

  function sendText(e) {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setText('')
    queue({ kind: 'text', body })
  }

  async function sendFile(raw, kind) {
    if (!raw) return
    setError('')
    const file = kind === 'photo' ? await compressImage(withMime(raw)) : withMime(raw)
    const big = tooBig(file, kind)
    if (big) return setError(big)
    const body = kind === 'photo' ? text.trim() || null : null
    if (kind === 'photo') setText('')
    setVoice(false)
    queue({ kind, file, body, preview: URL.createObjectURL(file) })
  }

  async function remove(m) {
    if (m.temp) {   // un mensaje que no se envió: se descarta solo aquí
      const p = pending.find((x) => x.tempId === m.id)
      if (p?.preview) URL.revokeObjectURL(p.preview)
      setPending((all) => all.filter((x) => x.tempId !== m.id))
      return
    }
    if (!confirm('¿Borrar este mensaje? Desaparecerá también para la otra persona.')) return
    const before = chat
    setChat((c) => ({ ...c, messages: c.messages.filter((x) => x.id !== m.id) }))   // al momento
    setSelected(null)
    try {
      await api(`/api/chat/${m.id}`, { method: 'DELETE' })
    } catch (e) {
      setChat(before)
      setError(e.message)
    }
  }

  if (gate) return gate
  const avatar = chat?.avatar_url || person.photo_url || person.about?.avatar_url
  // "Visto" solo en mi último mensaje leído
  const lastSeen = [...messages].reverse().find((m) => m.mine && m.read_at)?.id

  return (
    <AppShell nav={false}>
      <TopBar title={<span className="chat-title"><Avatar name={person.name} src={avatar} size={32} /> {name}</span>} />
      <ErrorBox error={error} />
      {!chat && !error && <Spinner />}
      {chat && !chat.can_chat && (
        <EmptyState icon="chat" title={`Podréis chatear cuando ${firstName(person.name)} se conecte`}
          text={`Cuando ${name} cree su cuenta y os conectéis, aquí tendréis un chat solo para vosotros dos.`} />
      )}
      {chat?.can_chat && (
        <>
          <p className="chat-private"><Icon name="lock" size={13} /> Solo {name} y tú veis esta conversación</p>
          {!shown.length && <p className="muted center chat-empty">Escribe el primer mensaje a {name} 💬</p>}
          <ol className="chat-list" ref={list} aria-label={`Conversación con ${name}`}>
            {shown.map((m, i) => {
              const showDay = i === 0 || dayLabel(m.created_at) !== dayLabel(shown[i - 1].created_at)
              return [
                showDay && <li key={`d${m.id}`} className="chat-day" aria-hidden="false"><span>{dayLabel(m.created_at)}</span></li>,
                <Bubble key={m.id} m={m} seen={m.id === lastSeen} selected={selected === m.id}
                  onSelect={() => setSelected((s) => (s === m.id ? null : m.id))} onDelete={() => remove(m)}
                  onRetry={() => deliver(pending.find((p) => p.tempId === m.id))} />,
              ]
            })}
          </ol>

          <div className="chat-compose">
            {voice && (
              <div className="chat-voice">
                <VoiceRecorder addLabel="Enviar" onRecorded={(f) => sendFile(f, 'audio')} onCancel={() => setVoice(false)} />
              </div>
            )}
            {progress && <p className="chat-busy" role="status">{progress}</p>}
            <form className="chat-form" onSubmit={sendText}>
              <label className="chat-icon-btn" aria-label="Enviar una foto">
                <Icon name="camera" size={22} />
                <input type="file" accept="image/*" className="sr-only"
                  onChange={(e) => { sendFile(e.target.files[0], 'photo'); e.target.value = '' }} />
              </label>
              <input className="chat-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
                placeholder={`Mensaje para ${name}…`} aria-label={`Mensaje para ${name}`} />
              {text.trim() ? (
                <button type="submit" className="chat-send" aria-label="Enviar mensaje"><Icon name="send" size={20} /></button>
              ) : voice ? (
                <button type="button" className="chat-send on" onClick={() => setVoice(false)} aria-label="Cerrar la grabadora">
                  <Icon name="x" size={20} />
                </button>
              ) : (
                // Notas de voz: el mismo menú (estilo iOS) que en Nueva cápsula
                <IOSMenu label="Enviar una nota de voz" align="right" items={[
                  { label: 'Grabar nota de voz', icon: 'mic', disabled: !canRecord(), onSelect: () => setVoice(true) },
                  { label: 'Seleccionar archivos', icon: 'folder', onSelect: () => audioInput.current?.click() },
                ]}>
                  {(props) => (
                    <button type="button" {...props} className="chat-send" aria-label="Nota de voz">
                      <Icon name="mic" size={20} />
                    </button>
                  )}
                </IOSMenu>
              )}
              <input ref={audioInput} type="file" accept={AUDIO_ACCEPT} className="sr-only" aria-hidden="true" tabIndex={-1}
                onChange={(e) => { sendFile(e.target.files[0], 'audio'); e.target.value = '' }} />
            </form>
          </div>
        </>
      )}
    </AppShell>
  )
}
