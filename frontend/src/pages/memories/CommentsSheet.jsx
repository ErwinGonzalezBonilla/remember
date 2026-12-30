import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { Avatar, ErrorBox, ageAt, formatDate } from '../../components/ui'
import { capital, timeAgo } from '../../dates'
import Rich from '../../i18n/Rich'
import { ReactionRow } from './Reactions'
import { formatList, t } from '../../i18n/index.js'

const CLOSE_DRAG_PX = 80
const SORTS = [{ id: 'new', get label() { return t('recuerdos:mas-recientes') } }, { id: 'old', get label() { return t('recuerdos:mas-antiguos') } }]

/** "Hace 2 h", "Ahora", "Ayer"… */
const ago = (iso) => capital(timeAgo(iso))
const firstName = (name) => (name || '').split(' ')[0]

/** Hoja que sube desde abajo hasta el 70 % de la pantalla. Se cierra deslizando hacia abajo o tocando la foto. */
export function useSheetDrag(onClose) {
  const start = useRef(null)
  const [dy, setDy] = useState(0)
  return {
    dy,
    handlers: {
      onTouchStart: (e) => { start.current = e.touches[0].clientY },
      onTouchMove: (e) => { if (start.current != null) setDy(Math.max(0, e.touches[0].clientY - start.current)) },
      onTouchEnd: () => {
        if (start.current != null && dy > CLOSE_DRAG_PX) onClose()
        start.current = null
        setDy(0)
      },
    },
  }
}

/** "Allison (8 meses) y Sofía": las personas etiquetadas, con su edad ese día si se conoce. */
function peopleText(memory) {
  const day = memory.happened_on || memory.created_at
  const names = memory.people.map((p) => {
    const age = ageAt(p.birth_date, day)
    return age ? `${p.name} (${age})` : p.name
  })
  return formatList(names)
}

/** Lo que ya no va encima de la foto: fecha · lugar, con quién, quién lo guardó y la descripción completa. */
function MemoryFacts({ memory: m, me }) {
  return (
    <div className="sheet-facts">
      <p className="sheet-facts-meta">
        <Icon name="calendar" size={15} /> {formatDate(m.happened_on || m.created_at)}
        {m.location && <><span aria-hidden="true">·</span><Icon name="pin" size={15} /> {m.location}</>}
      </p>
      {m.people.length > 0 && <p className="sheet-facts-line">{t('recuerdos:con', { names: peopleText(m) })}</p>}
      {m.author_id !== me.id && <p className="sheet-facts-line">{t('recuerdos:guardado-por', { name: m.author_name })}</p>}
      {m.description && m.kind !== 'text' && <p className="sheet-description">{m.description}</p>}
    </div>
  )
}

/** Comentarios principales en el orden elegido; las respuestas debajo de su comentario, de la más antigua a la más nueva. */
function thread(comments, sort) {
  const byTime = (a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id
  const tops = comments.filter((c) => !c.parent_id).sort(byTime)
  if (sort === 'new') tops.reverse()
  const replies = {}
  comments.filter((c) => c.parent_id).sort(byTime).forEach((c) => { (replies[c.parent_id] ||= []).push(c) })
  return tops.map((c) => ({ ...c, replies: replies[c.id] || [] }))
}

function Comment({ c, me, memory, onReply, onDelete, reply = false }) {
  const canDelete = c.author_id === me.id || memory.author_id === me.id
  return (
    <div className={`sheet-comment ${reply ? 'reply' : ''}`}>
      <Avatar name={c.author_name} src={c.author_avatar} size={reply ? 32 : 42} />
      <div>
        <strong>{c.author_id === me.id ? t('recuerdos:tu') : c.author_name}</strong>
        <p>{c.body}</p>
        <div className="sheet-comment-meta">
          <small className="muted"><time dateTime={c.created_at}>{c.pending ? t('recuerdos:enviando') : ago(c.created_at)}</time></small>
          {!c.pending && <>
          <button type="button" className="btn-text" onClick={() => onReply(c)}
            aria-label={c.author_id === me.id ? t('recuerdos:responder-a-tu-comentario') : t('recuerdos:responder-a', { name: c.author_name })}>{t('recuerdos:responder')}</button>
          {canDelete && (
            <button type="button" className="btn-text danger" onClick={() => onDelete(c)}
              aria-label={reply ? t('recuerdos:borrar-respuesta') : t('recuerdos:borrar-comentario')}>
              <Icon name="trash" size={15} />
            </button>
          )}
          </>}
        </div>
      </div>
    </div>
  )
}

export default function CommentsSheet({ memory, me, onChange, onClose }) {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [sending, setSending] = useState(false)
  const [sort, setSort] = useState('new')
  const [sortOpen, setSortOpen] = useState(false)
  const [replyTo, setReplyTo] = useState(null)
  const { dy, handlers } = useSheetDrag(onClose)
  const inputRef = useRef(null)
  const list = useMemo(() => thread(memory.comments, sort), [memory.comments, sort])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (sortOpen) setSortOpen(false)
      else if (replyTo) setReplyTo(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, sortOpen, replyTo])

  function startReply(c) {
    setReplyTo(c)
    inputRef.current?.focus()
  }

  async function send(e) {
    e.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setErr(''); setSending(true)
    // Al momento: el comentario aparece ya ("Enviando…") y se cambia por el del servidor al confirmarse
    const before = memory.comments
    const parent = replyTo ? replyTo.parent_id || replyTo.id : null
    const temp = { id: `tmp-${Date.now()}`, pending: true, body, parent_id: parent, created_at: new Date().toISOString(),
      author_id: me.id, author_name: me.full_name, author_avatar: me.avatar_url }
    onChange({ comments: [...before, temp], comment_count: before.length + 1 })
    setText('')
    setReplyTo(null)
    try {
      onChange(await api(`/api/memories/${memory.id}/comments`, {
        method: 'POST', body: { body, ...(parent ? { parent_id: parent } : {}) },
      }))
    } catch (e2) {
      onChange({ comments: before, comment_count: before.length })   // se deshace
      setText(body)
      setErr(e2.message)
    } finally {
      setSending(false)
    }
  }

  async function remove(c) {
    const replies = memory.comments.filter((x) => x.parent_id === c.id).length
    if (replies && !confirm(t('recuerdos:borrar-comentario-y-respuestas', { count: replies }))) return
    setErr('')
    const before = memory.comments
    // Al momento (con sus respuestas); se deshace si el servidor da error
    const after = before.filter((x) => x.id !== c.id && x.parent_id !== c.id)
    onChange({ comments: after, comment_count: after.length })
    if (replyTo && (replyTo.id === c.id || replyTo.parent_id === c.id)) setReplyTo(null)
    try {
      await api(`/api/comments/${c.id}`, { method: 'DELETE' })
    } catch (e2) {
      onChange({ comments: before, comment_count: before.length })
      setErr(e2.message)
    }
  }

  const n = memory.comments.length
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section className="sheet glass glass-thick" role="dialog" aria-modal="true" aria-labelledby="sheet-title"
        style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}>
        <div className="sheet-grab" {...handlers}>
          <button type="button" className="sheet-handle" onClick={onClose} aria-label={t('recuerdos:cerrar-comentarios')} />
        </div>
        <div className="sheet-body">
          <MemoryFacts memory={memory} me={me} />
          <ReactionRow memory={memory} onChange={onChange} />
          <div className="sheet-head">
            <h2 id="sheet-title" className="sheet-title">{t('recuerdos:comentarios', { n })}</h2>
            {n > 1 && (
              <div className="sheet-sort">
                <button type="button" className="btn-text" onClick={() => setSortOpen((v) => !v)}
                  aria-haspopup="listbox" aria-expanded={sortOpen} aria-label={t('recuerdos:ordenar', { what: SORTS.find((s) => s.id === sort).label })}>
                  {t('recuerdos:ordenar-2')} <Icon name="down" size={16} />
                </button>
                {sortOpen && (
                  <ul className="sheet-sort-menu glass glass-thick" role="listbox" aria-label={t('recuerdos:ordenar-comentarios')}>
                    {SORTS.map((s) => (
                      <li key={s.id} role="option" aria-selected={sort === s.id}>
                        <button type="button" onClick={() => { setSort(s.id); setSortOpen(false) }}>
                          {s.label}{sort === s.id && <Icon name="check" size={16} />}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <ErrorBox error={err} />
          <ul className="sheet-comments">
            {list.map((c) => (
              <li key={c.id}>
                <Comment c={c} me={me} memory={memory} onReply={startReply} onDelete={remove} />
                {c.replies.length > 0 && (
                  <ul className="sheet-replies">
                    {c.replies.map((r) => (
                      <li key={r.id}><Comment c={r} me={me} memory={memory} onReply={startReply} onDelete={remove} reply /></li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {!n && <p className="muted sheet-empty">{t('recuerdos:se-la-primera-persona-en-comentar')}</p>}
        </div>
        <form onSubmit={send} className="sheet-form">
          {replyTo && (
            <div className="sheet-replying">
              <span><Rich k={replyTo.author_id === me.id ? 'recuerdos:respondiendo-a-ti' : 'recuerdos:respondiendo-a'} v={{ name: firstName(replyTo.author_name) }} c={[<b />]} /></span>
              <button type="button" className="btn-text" onClick={() => setReplyTo(null)} aria-label={t('recuerdos:cancelar-la-respuesta')}>
                <Icon name="x" size={16} />
              </button>
            </div>
          )}
          <div className="sheet-form-row">
            <span className="sheet-input">
              <Icon name="chat" size={20} />
              <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)}
                placeholder={replyTo ? t('recuerdos:escribe-una-respuesta') : t('recuerdos:escribe-un-comentario')}
                maxLength={1000} aria-label={replyTo ? t('recuerdos:escribe-una-respuesta-2') : t('recuerdos:escribe-un-comentario-2')} />
            </span>
            <button className="sheet-send" aria-label={replyTo ? t('recuerdos:enviar-respuesta') : t('recuerdos:enviar-comentario')} disabled={!text.trim() || sending}>
              <Icon name="send" size={20} />
            </button>
          </div>
        </form>
      </section>
    </>
  )
}
