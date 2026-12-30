import { useCallback, useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../api/client'
import { cannotPlay, convert, freshUrl, isApple, isLocal, mightPlay, pathOf } from './source'
import { t } from '../i18n/index.js'

// Un solo audio a la vez en toda la app: al empezar uno, los demás (y los videos con sonido) se pausan donde estén.
// "play" no burbujea, pero sí se puede escuchar en la captura.
if (typeof document !== 'undefined') {
  document.addEventListener('play', (e) => {
    if (e.target.muted) return
    document.querySelectorAll('audio, video').forEach((el) => { if (el !== e.target && !el.paused && !el.muted) el.pause() })
  }, true)
}

const noConnection = () => t('errores:no-hay-conexion-toca-para-volver-a')
const gone = () => t('errores:este-audio-ya-no-esta-disponible')
const noFormat = () => t('errores:este-navegador-no-puede-reproducir')

const STUCK = 10000   // ms sin avanzar: Safari a veces se queda cargando para siempre, sin avisar del fallo
const IDLE = { playing: false, loading: false, time: 0, duration: 0, error: '' }

/**
 * Todo lo que hace falta para escuchar un audio, igual en toda la app. Hay que poner `<audio {...audioProps} />`.
 * - `url` puede cambiar de firma sin cortar lo que suena: solo cuenta que sea otro archivo.
 * - Si falla (o se queda parado, o termina sin haber sonado): 1) pide un enlace nuevo volviendo a
 *   cargar `from` (el enlace caduca) y sigue por donde iba;
 *   2) si tampoco, lo convierte aquí mismo (iPhone con grabaciones de Chrome); 3) si tampoco, lo dice en `error`.
 * El botón nunca se queda muerto: tocar otra vez empieza de cero.
 */
export function useAudio(url, { from = null, preload = 'metadata' } = {}) {
  const ref = useRef(null)
  const [state, setState] = useState(IDLE)
  const patch = useCallback((p) => setState((s) => ({ ...s, ...p })), [])
  // want: se ha pedido que suene · at: por dónde seguir al cambiar de enlace · fixing: averiguando la duración
  const now = useRef({ url: null, want: false, at: 0, fixing: false, fresh: false, converted: false, job: 0 })
  const latest = useRef({ url, from })
  latest.current = { url, from }

  useEffect(() => {
    const el = ref.current
    const n = now.current
    if (!el || (n.url && url && pathOf(n.url) === pathOf(url))) return
    Object.assign(n, { url, want: false, at: 0, fixing: false, fresh: false, converted: false, job: n.job + 1 })
    setState(IDLE)
    el.pause()
    if (url && !cannotPlay(url)) el.src = mediaUrl(url)
    else { el.removeAttribute('src'); el.load() }
  }, [url])

  useEffect(() => {
    const el = ref.current
    const n = now.current
    return () => { clearTimeout(n.timer); n.job += 1; n.want = false; n.url = null; el?.pause() }
  }, [])

  /** Si en un rato no ha avanzado, se trata como un fallo. */
  const watch = () => {
    const n = now.current
    const { job } = n
    const at = ref.current.currentTime
    clearTimeout(n.timer)
    n.timer = setTimeout(() => {
      if (n.want && !n.converted && job === n.job && ref.current?.currentTime === at) recover()
    }, STUCK)
  }

  const play = () => {
    const el = ref.current
    watch()
    el.play().catch((e) => {
      // AbortError: se pausó o se cambió el enlace mientras cargaba. Los fallos del archivo llegan por onError
      if (e.name !== 'NotAllowedError') return
      now.current.want = false            // el iPhone pide otro toque: ya está listo para sonar
      patch({ loading: false, playing: false })
    })
  }

  const use = (src) => {
    const el = ref.current
    el.src = src
    if (now.current.want) play()
  }

  async function recover() {
    const n = now.current
    const el = ref.current
    n.job += 1
    const { job } = n
    const { url: known, from: source } = latest.current
    const stale = () => job !== now.current.job || !ref.current
    if (el.currentTime > 0 && !el.ended) n.at = el.currentTime
    patch({ loading: true })
    try {
      if (!n.fresh && !n.converted && !isLocal(known) && !cannotPlay(known)) {
        n.fresh = true
        const fresh = source ? await freshUrl(source, known) : known
        if (stale()) return
        if (!fresh) return fail(gone())
        if (fresh !== n.url) { n.url = fresh; use(mediaUrl(fresh)); return }
      }
      if (n.converted) return fail(noFormat())
      n.converted = true
      let wav
      try {
        try { wav = await convert(n.url) } catch (e) {
          // Un enlace caducado de un formato que hay que convertir: se pide otro y se repite una vez
          if (n.fresh || !source || isLocal(known)) throw e
          n.fresh = true
          n.url = await freshUrl(source, known) || n.url
          wav = await convert(n.url)
        }
      } catch (e) {
        if (!e.status || e.status === 404 || !mightPlay(n.url)) throw e
        wav = mediaUrl(n.url)             // no se pudo convertir: último intento, el archivo tal cual
      }
      if (!stale()) use(wav)
    } catch (e) {
      if (!stale()) fail(e.status === 0 || !navigator.onLine ? noConnection() : e.status === 404 ? gone() : noFormat())
    }
  }

  function fail(error) {
    Object.assign(now.current, { want: false, fresh: false, converted: false })
    patch({ loading: false, playing: false, error })
  }

  function toggle() {
    const el = ref.current
    const n = now.current
    if (!el || !url) return
    if (n.want) {
      n.want = false
      el.pause()
      patch({ playing: false, loading: false })
      return
    }
    n.want = true
    patch({ loading: true, error: '' })
    if (n.fixing) { n.fixing = false; el.currentTime = 0 }
    if (el.ended) el.currentTime = 0
    const broken = el.error || !el.getAttribute('src')
    n.heard = false
    if (el.error) {   // con un error pendiente, Safari rechaza play() sin contar el toque como permiso
      n.at = el.currentTime || n.at
      el.removeAttribute('src')
      el.load()
    }
    play()          // siempre dentro del toque: así el iPhone deja que este reproductor suene aunque tarde en cargar
    if (broken) recover()
  }

  function seek(value) {
    const t = Number(value)
    if (ref.current) ref.current.currentTime = t
    patch({ time: t })
  }

  const audioProps = {
    ref,
    preload,
    onPlay: () => patch({ playing: true }),
    onPlaying: () => { now.current.fresh = false; patch({ playing: true, loading: false, error: '' }) },
    onWaiting: () => { if (now.current.want) { patch({ loading: true }); watch() } },
    onPause: (e) => {
      // Lo pausó otro audio, el sistema (una llamada) o el final. Al cambiar de enlace también salta, pero sigue pedido
      if (e.currentTarget.error || !e.currentTarget.paused || e.currentTarget.readyState === 0) return
      if (e.currentTarget.ended) return   // de esto se encarga onEnded, que llega justo después
      now.current.want = false
      patch({ playing: false, loading: false })
    },
    onEnded: () => {
      const n = now.current
      if (n.want && !n.heard && !n.converted) { recover(); return }   // "terminó" sin haber sonado nada
      Object.assign(now.current, { want: false, at: 0 }); patch({ playing: false, loading: false, time: 0 })
    },
    onTimeUpdate: (e) => {
      if (e.currentTarget.currentTime > 0 && !now.current.fixing) now.current.heard = true
      if (!now.current.fixing && !e.currentTarget.ended) patch({ time: e.currentTarget.currentTime })
    },
    onLoadedMetadata: (e) => {
      const el = e.currentTarget
      const n = now.current
      patch({ duration: el.duration })
      if (n.at) { el.currentTime = n.at; n.at = 0 }
      // Las grabaciones antiguas de Chrome no dicen cuánto duran: saltar al final obliga a calcularlo. Solo si nadie
      // lo está escuchando (si no, se comería la primera reproducción), y no en Safari: ahí
      // esas ya llegan convertidas y el salto lo puede atascar
      else if (el.duration === Infinity && !n.want && !isApple()) { n.fixing = true; el.currentTime = 1e101 }
    },
    onDurationChange: (e) => {
      const el = e.currentTarget
      patch({ duration: el.duration })
      if (now.current.fixing && Number.isFinite(el.duration)) { now.current.fixing = false; el.currentTime = 0; patch({ time: 0 }) }
    },
    // Si solo se estaba precargando, no se hace nada: se arregla al tocar ▶
    onError: () => { if (now.current.want) recover() },
  }
  const known = Number.isFinite(state.duration) && state.duration > 0
  return { ...state, known, unsupported: state.error === noFormat(), toggle, seek, audioProps }
}
