import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, mediaUrl } from '../../api/client'
import { useAudio } from '../../audio/useAudio'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Spinner, TopBar, formatDate } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import CommentsSheet from './CommentsSheet'
import { BURST_MS, useHeart } from './MemoryCard'
import MemoryEdit from './MemoryEdit'
import { markNoticesRead } from '../Notifications'
import { MilestoneBadge } from './Milestone'
import { ReactionButton } from './Reactions'
import { copyLink, downloadItem, shareMemory } from './share'
import { t } from '../../i18n/index.js'

// El enlace no abre nada por sí solo: hay que entrar con una cuenta que ya pueda ver el recuerdo
const linkCopied = () => t('recuerdos:enlace-copiado-solo-lo-abre-quien-ya')

const DOUBLE_TAP_MS = 280
const SWIPE_UP_PX = 50
const TOAST_MS = 2200

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Lo que se pasa deslizando: las fotos y videos del álbum (o el único archivo de un recuerdo antiguo). */
function slidesOf(m) {
  if (m.kind !== 'photo' && m.kind !== 'video') return []
  return m.media?.length ? m.media : [{ id: null, kind: m.kind, url: m.media_url, poster_url: m.poster_url }]
}

/** Vertical (ancho/alto < 0,85): a pantalla completa, recortando un poco los lados. Si no, entera. */
const PORTRAIT = 0.85
const autoFit = (ratio) => (ratio && ratio < PORTRAIT ? 'cover' : 'contain')

/**
 * Copia diminuta (32 px) de la foto o del fotograma ya cargado. Escalada a pantalla completa se ve borrosa por sí
 * sola, así que el fondo sigue funcionando aunque el navegador no aplique bien `filter` (Safari del iPhone con
 * capas muy grandes). Si la imagen es de otro dominio sin CORS, el canvas queda bloqueado y devuelve null.
 */
function tinyCopy(el, w, h) {
  try {
    if (!w || !h) return null
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = Math.max(1, Math.round((32 * h) / w))
    canvas.getContext('2d').drawImage(el, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.7)
  } catch {
    return null
  }
}

function Slide({ item, title, near, fit, onRatio }) {
  const url = mediaUrl(item.url)
  const [tiny, setTiny] = useState(null)
  const bg = tiny || mediaUrl(item.kind === 'video' ? item.poster_url : item.url)

  function loaded(el, w, h) {
    if (w && h) onRatio(w / h)
    setTiny(tinyCopy(el, w, h))
  }

  return (
    <div className={`viewer-slide fit-${fit}`}>
      {/* Detrás, la misma imagen desenfocada en su propia capa: rellena los lados sin franjas negras */}
      {bg && near && <img className={`viewer-blur ${tiny ? 'tiny' : ''}`} src={bg} alt="" aria-hidden="true" draggable={false} />}
      {item.kind === 'video' ? (
        <video className="viewer-media" src={url} poster={mediaUrl(item.poster_url) || undefined}
          controls playsInline preload={near ? 'metadata' : 'none'}
          onLoadedMetadata={(e) => onRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight || 0)}
          onLoadedData={(e) => !item.poster_url && loaded(e.currentTarget, e.currentTarget.videoWidth, e.currentTarget.videoHeight)} />
      ) : (
        <img className="viewer-media" src={url} alt={title} draggable={false} loading={near ? 'eager' : 'lazy'}
          onLoad={(e) => loaded(e.currentTarget, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />
      )}
    </div>
  )
}

const clock = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '')

/** Nota de voz: un reproductor grande sobre fondo petróleo. */
function VoicePlayer({ url, from }) {
  const { playing, loading, time, duration, known, error, toggle, seek, audioProps } = useAudio(url, { from })
  const on = playing || loading
  return (
    <div className="viewer-voice">
      <audio {...audioProps} />
      <button type="button" className={`voice-play ${loading ? 'is-loading' : ''}`} onClick={toggle} aria-busy={loading || undefined}
        aria-label={on ? t('recuerdos:pausar-la-nota-de-voz') : t('recuerdos:escuchar-la-nota-de-voz')}>
        <Icon name={on ? 'pause' : 'play'} size={44} filled />
      </button>
      <input type="range" className="voice-range" min={0} max={known ? duration : 1} step={0.1} value={known ? time : 0}
        disabled={!known} onChange={(e) => seek(e.target.value)}
        aria-label={t('recuerdos:posicion-de-la-nota-de-voz')} />
      <div className="voice-times"><span>{clock(time)}</span><span>{known ? clock(duration) : ''}</span></div>
      {error && <p className="voice-error" role="alert">{error}</p>}
    </div>
  )
}

function Viewer({ memory: m, setMemory, me }) {
  const navigate = useNavigate()
  const slides = slidesOf(m)
  const [index, setIndex] = useState(0)
  const [chrome, setChrome] = useState(true)     // textos y botones visibles
  const [sheet, setSheet] = useState(false)
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const [burst, setBurst] = useState(0)
  const track = useRef(null)
  const tapTimer = useRef(null)
  const burstTimer = useRef(null)
  const toastTimer = useRef(null)
  const touch = useRef(null)
  const stage = useRef(null)
  const pointers = useRef(new Map())   // dedos sobre la foto, para pellizcar
  const pinchStart = useRef(0)
  const [ratios, setRatios] = useState({})   // proporción (ancho/alto) de cada elemento, al cargar
  const [fits, setFits] = useState({})       // "cover" o "contain" elegido a mano para un elemento

  const merge = useCallback((u) => setMemory((prev) => ({ ...prev, ...u })), [setMemory])
  const { like } = useHeart(m, merge)
  const current = slides[index] || (m.kind === 'audio' ? { kind: 'audio', url: m.media_url } : null)
  const commentCount = m.comments.length

  const say = useCallback((text) => {
    clearTimeout(toastTimer.current)
    setToast(text)
    toastTimer.current = setTimeout(() => setToast(''), TOAST_MS)
  }, [])

  // Sin la barra de abajo y sin desplazar la página de detrás
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // La barra de estado del navegador (Safari usa theme-color) en negro, para que no corte la foto con petróleo
    const meta = document.querySelector('meta[name="theme-color"]')
    const prevTheme = meta?.getAttribute('content')
    meta?.setAttribute('content', '#000000')
    return () => {
      document.body.style.overflow = prev
      if (meta && prevTheme) meta.setAttribute('content', prevTheme)
      clearTimeout(tapTimer.current); clearTimeout(burstTimer.current); clearTimeout(toastTimer.current)
    }
  }, [])

  // Si el álbum cambia (al editar), el índice no puede quedar fuera
  useEffect(() => { if (index > 0 && index >= slides.length) go(slides.length - 1) }) // eslint-disable-line react-hooks/exhaustive-deps

  // Solo suena el video que se está viendo
  useEffect(() => {
    track.current?.querySelectorAll('video').forEach((v, i) => { if (i !== index && !v.paused) v.pause() })
  }, [index])

  const go = useCallback((i) => {
    const el = track.current
    if (!el) return
    const to = Math.max(0, Math.min(slides.length - 1, i))
    el.scrollTo({ left: to * el.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' })
    setIndex(to)
  }, [slides.length])

  useEffect(() => {
    const onKey = (e) => {
      if (editing || sheet) return
      if (e.key === 'Escape' && menu) setMenu(false)
      if (e.target.closest?.('input, textarea, video, audio')) return
      if (e.key === 'ArrowRight') go(index + 1)
      if (e.key === 'ArrowLeft') go(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, index, editing, sheet, menu])

  function onScroll() {
    const el = track.current
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i !== index && i >= 0 && i < slides.length) setIndex(i)
  }

  // Un toque: ocultar o mostrar los textos. Doble toque: ❤️ con el corazón grande.
  function onTap(e) {
    if (e.target.closest('video, audio, button, a, input, .viewer-letter-paper')) return
    if (tapTimer.current) {
      clearTimeout(tapTimer.current)
      tapTimer.current = null
      clearTimeout(burstTimer.current)
      setBurst((b) => b + 1)
      burstTimer.current = setTimeout(() => setBurst(0), BURST_MS)
      like()
      return
    }
    tapTimer.current = setTimeout(() => { tapTimer.current = null; setChrome((c) => !c) }, DOUBLE_TAP_MS)
  }

  // Deslizar hacia arriba abre los comentarios
  function onTouchStart(e) {
    if (e.touches.length !== 1 || e.target.closest('.viewer-letter, video, input, .react-wrap')) { touch.current = null; return }
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  function onTouchEnd(e) {
    const t = touch.current
    touch.current = null
    if (!t || sheet) return
    const dx = e.changedTouches[0].clientX - t.x
    const dy = e.changedTouches[0].clientY - t.y
    if (dy < -SWIPE_UP_PX && Math.abs(dy) > Math.abs(dx) * 1.5) { setChrome(true); setSheet(true) }
  }

  // Pantalla completa (cover) o ver entera (contain): automático según la proporción, o elegido a mano
  const slideKey = (it, i) => it.id ?? `s${i}`
  const fitAt = (i) => {
    const k = slides[i] && slideKey(slides[i], i)
    return fits[k] || autoFit(ratios[k])
  }
  const setFitAt = useCallback((i, fit) => {
    const it = slides[i]
    if (!it) return
    const k = slideKey(it, i)
    setFits((f) => ({ ...f, [k]: fit }))
  }, [slides]) // eslint-disable-line react-hooks/exhaustive-deps
  const currentFit = fitAt(index)

  // Pellizcar: abrir los dedos llena la pantalla; cerrarlos muestra la foto entera.
  // En iOS con los gestos de Safari; en el resto, con dos punteros.
  const pinched = useCallback((scale) => {
    if (scale > 1.12) setFitAt(index, 'cover')
    else if (scale < 0.89) setFitAt(index, 'contain')
  }, [index, setFitAt])

  useEffect(() => {
    const el = stage.current
    if (!el || !('GestureEvent' in window)) return
    const stop = (e) => e.preventDefault()   // que Safari no amplíe toda la página
    const end = (e) => { e.preventDefault(); pinched(e.scale) }
    el.addEventListener('gesturestart', stop, { passive: false })
    el.addEventListener('gesturechange', stop, { passive: false })
    el.addEventListener('gestureend', end, { passive: false })
    return () => {
      el.removeEventListener('gesturestart', stop)
      el.removeEventListener('gesturechange', stop)
      el.removeEventListener('gestureend', end)
    }
  }, [pinched])

  const distance = () => {
    const [a, b] = [...pointers.current.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  function onPointerDown(e) {
    if (e.pointerType !== 'touch') return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) pinchStart.current = distance()
  }
  function onPointerMove(e) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  function onPointerUp(e) {
    if (!pointers.current.has(e.pointerId)) return
    if (pointers.current.size === 2 && pinchStart.current && !('GestureEvent' in window)) {
      pinched(distance() / pinchStart.current)
    }
    if (pointers.current.size <= 2) pinchStart.current = 0
    pointers.current.delete(e.pointerId)
  }

  function back() {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/recuerdos', { replace: true })
  }

  async function doDownload() {
    if (!current || busy) return
    setBusy(true)
    try { await downloadItem(current, m, index) } finally { setBusy(false) }
  }

  async function doShare() {
    if (busy) return
    setBusy(true)
    try {
      if ((await shareMemory(current, m, index)) === 'copied') say(linkCopied())
    } catch {
      say(t('recuerdos:no-se-pudo-compartir'))
    } finally { setBusy(false) }
  }

  async function doStar() {
    setMenu(false)
    const next = !m.starred
    merge({ starred: next })
    try {
      merge(await api(`/api/memories/${m.id}/star`, { method: 'PUT', body: { starred: next } }))
      say(next ? t('recuerdos:destacado-en-el-cofre') : t('recuerdos:ya-no-esta-destacado'))
    } catch (e) {
      merge({ starred: !next })
      say(e.message)
    }
  }

  async function doCopy() {
    setMenu(false)
    await copyLink(m)
    say(linkCopied())
  }

  async function doDelete() {
    setMenu(false)
    if (!confirm(t('recuerdos:borrar-este-recuerdo-no-se-puede'))) return
    try {
      await api(`/api/memories/${m.id}`, { method: 'DELETE' })
      navigate('/recuerdos', { replace: true })
    } catch (e) {
      say(e.message)
    }
  }

  const multi = slides.length > 1
  return (
    <div className={`viewer kind-${m.kind} ${chrome ? '' : 'chrome-off'} ${sheet ? 'sheet-open' : ''}`}
      onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="viewer-stage" ref={stage} onClick={onTap} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        {slides.length > 0 && (
          <div className="viewer-track" ref={track} onScroll={onScroll}
            aria-roledescription={t('recuerdos:carrusel')} aria-label={`${m.title}: ${t('recuerdos:n-elementos', { count: slides.length })}`}>
            {slides.map((it, i) => {
              const k = slideKey(it, i)
              return (
                <Slide key={k} item={it} title={multi ? t('recuerdos:de', { title: m.title, n: i + 1, total: slides.length }) : m.title}
                  near={Math.abs(i - index) <= 1} fit={fitAt(i)}
                  onRatio={(r) => setRatios((prev) => (prev[k] === r ? prev : { ...prev, [k]: r }))} />
              )
            })}
          </div>
        )}
        {m.kind === 'audio' && <VoicePlayer url={m.media_url} from={`/api/memories/${m.id}`} />}
        {m.kind === 'text' && (
          <div className="viewer-letter">
            <div className="viewer-letter-paper">{m.description}</div>
          </div>
        )}
        {burst > 0 && <span key={burst} className="heart-burst" aria-hidden="true"><Icon name="heart" size={110} filled /></span>}
      </div>

      <div className="viewer-top">
        <button type="button" className="viewer-btn glass-dark" onClick={back} aria-label={t('recuerdos:volver')}><Icon name="back" /></button>
        <div className="viewer-actions glass-dark">
          {current?.url && (
            <button type="button" className="viewer-btn" onClick={doDownload} disabled={busy}
              aria-label={current.kind === 'video' ? t('recuerdos:descargar-video') : current.kind === 'audio' ? t('recuerdos:descargar-nota-de-voz') : t('recuerdos:descargar-foto')}>
              <Icon name="download" />
            </button>
          )}
          <button type="button" className="viewer-btn" onClick={doShare} disabled={busy} aria-label={t('recuerdos:compartir')}><Icon name="share" /></button>
          <button type="button" className="viewer-btn" onClick={() => setMenu((v) => !v)} aria-label={t('recuerdos:mas-opciones')}
            aria-haspopup="menu" aria-expanded={menu}>
            <Icon name="more" filled />
          </button>
        </div>
      </div>

      {slides.length > 0 && (
        <div className="viewer-sub">
          {multi && (
            <div className="viewer-counter glass-dark">
              <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label={t('recuerdos:anterior')}><Icon name="back" size={16} /></button>
              <span aria-live="polite">{index + 1} / {slides.length}</span>
              <button type="button" onClick={() => go(index + 1)} disabled={index === slides.length - 1} aria-label={t('recuerdos:siguiente')}><Icon name="chevron" size={16} /></button>
            </div>
          )}
          <button type="button" className="viewer-fit glass-dark" onClick={() => setFitAt(index, currentFit === 'cover' ? 'contain' : 'cover')}
            aria-label={currentFit === 'cover' ? t('recuerdos:ver-la-foto-entera') : t('recuerdos:ver-a-pantalla-completa')}
            title={currentFit === 'cover' ? t('recuerdos:ver-entera') : t('recuerdos:pantalla-completa')}>
            <Icon name={currentFit === 'cover' ? 'shrink' : 'expand'} size={18} />
          </button>
        </div>
      )}

      {menu && (
        <>
          <div className="viewer-menu-backdrop" onClick={() => setMenu(false)} aria-hidden="true" />
          <div className="viewer-menu glass-dark glass-thick" role="menu">
            {m.can_edit && (
              <button type="button" role="menuitem" onClick={() => { setMenu(false); setEditing(true) }}>
                <Icon name="edit" size={18} /> {t('recuerdos:editar-recuerdo')}
              </button>
            )}
            {m.can_edit && (
              <button type="button" role="menuitem" onClick={doStar}>
                <Icon name="star" size={18} filled={m.starred} /> {m.starred ? t('recuerdos:quitar-de-destacados') : t('recuerdos:destacar-en-el-cofre')}
              </button>
            )}
            <button type="button" role="menuitem" onClick={doCopy}><Icon name="link" size={18} /> {t('recuerdos:copiar-enlace')}</button>
            {m.can_edit && (
              <button type="button" role="menuitem" className="danger" onClick={doDelete}><Icon name="trash" size={18} /> {t('recuerdos:borrar')}</button>
            )}
          </div>
        </>
      )}

      <div className="viewer-bottom">
        <div className="viewer-info-row">
          <div className="viewer-info">
            <h1 className="viewer-title">{m.title}</h1>
            <p className="viewer-meta">
              <Icon name="calendar" size={16} /> {formatDate(m.happened_on || m.created_at)}
              <MilestoneBadge milestone={m.milestone} className="viewer-badge glass-dark" />
            </p>
          </div>
          <ReactionButton memory={m} onChange={merge} />
        </div>
        <button type="button" className="viewer-hint" onClick={() => { setChrome(true); setSheet(true) }}
          aria-label={t('recuerdos:ver-comentarios', { n: commentCount })}>
          <Icon name="up" size={22} />
          <span>{t('recuerdos:desliza-comentarios')}{commentCount ? ` · ${commentCount}` : ''}</span>
        </button>
      </div>

      {toast && <div className="viewer-toast glass-dark glass-thick" role="status">{toast}</div>}

      {sheet && <CommentsSheet memory={m} me={me} onChange={merge} onClose={() => setSheet(false)} />}
      {editing && <MemoryEdit memory={m} onSaved={merge} onClose={() => setEditing(false)} />}
    </div>
  )
}

export default function MemoryDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const { data, setData, loading, error } = useApi(`/api/memories/${id}`)
  useEffect(() => { markNoticesRead((n) => String(n.memory_id) === id) }, [id])

  if (loading && !data) return <AppShell nav={false}><Spinner /></AppShell>
  if (error && !data) return <AppShell nav={false}><TopBar title={t('recuerdos:recuerdo')} /><ErrorBox error={error} /></AppShell>
  return <Viewer key={data.id} memory={data} setMemory={setData} me={user} />
}
