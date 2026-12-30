import { useEffect, useRef, useState } from 'react'
import AudioClip from '../../audio/AudioClip'
import Icon from '../../components/Icon'
import { t } from '../../i18n/index.js'

/**
 * Formatos en orden de preferencia. MP4 con AAC suena en todas partes: lo graban Safari y Chrome actuales. Hay que
 * pedir el códec: con solo "audio/mp4", Chrome mete Opus dentro. Donde no se puede (Firefox, navegadores antiguos) se
 * graba WebM u Ogg, y el móvil que no sepa abrirlo lo convierte al escucharlo (src/audio/source.js).
 */
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']
const EXT = { 'audio/mp4': 'm4a', 'audio/webm': 'weba', 'audio/ogg': 'ogg' }

function pickType() {
  if (typeof MediaRecorder === 'undefined') return null
  return TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || ''
}

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
export const canRecord = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

/**
 * Grabadora de notas de voz en la página: grabar, pausar y seguir, escuchar, repetir y añadir.
 * Al tocar "Añadir" llama a onRecorded(File, segundos) con audio/mp4 (lo normal), audio/webm u audio/ogg.
 * Con `instant`, la entrega en cuanto se termina de grabar (sin el paso de escuchar y añadir).
 * `onStateChange(estado)` avisa de idle | recording | paused | done.
 */
export default function VoiceRecorder({ onRecorded, addLabel = t('recuerdos:anadir'), onCancel, instant = false, onStateChange }) {
  const [state, setState] = useState('idle')   // idle | recording | paused | done
  const [seconds, setSeconds] = useState(0)
  const secondsRef = useRef(0)
  const latest = useRef({ onRecorded, instant })
  latest.current = { onRecorded, instant }
  useEffect(() => { onStateChange?.(state) }, [state, onStateChange])
  const [error, setError] = useState('')
  const [file, setFile] = useState(null)
  const [url, setUrl] = useState(null)
  const recorder = useRef(null)
  const timer = useRef(null)
  const discard = useRef(false)

  // Al salir: parar el micrófono y liberar la grabación
  useEffect(() => () => {
    clearInterval(timer.current)
    discard.current = true
    if (recorder.current?.state !== 'inactive') recorder.current?.stop()
    recorder.current?.stream.getTracks().forEach((t) => t.stop())
  }, [])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const tick = () => {
    clearInterval(timer.current)
    timer.current = setInterval(() => { secondsRef.current += 1; setSeconds(secondsRef.current) }, 1000)
  }

  async function start() {
    setError('')
    if (!canRecord()) return setError(t('recuerdos:este-navegador-no-puede-grabar-audio'))
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const type = pickType()
      const rec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream)
      const chunks = []
      rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        clearInterval(timer.current)
        if (discard.current) { discard.current = false; return }
        const mime = (rec.mimeType || type || 'audio/webm').split(';')[0]   // sin ";codecs=…" para el servidor
        const f = new File(chunks, `nota-de-voz.${EXT[mime] || 'weba'}`, { type: mime })
        if (!f.size) { setState('idle'); setError(t('recuerdos:no-se-grabo-nada-intentalo-de-nuevo')); return }
        if (latest.current.instant) { setState('idle'); setSeconds(0); latest.current.onRecorded(f, secondsRef.current); return }
        setFile(f)
        setUrl(URL.createObjectURL(f))
        setState('done')
      }
      discard.current = false
      rec.start(1000)   // trozos de 1 s: Safari a veces no entrega nada sin timeslice
      recorder.current = rec
      secondsRef.current = 0
      setSeconds(0)
      setState('recording')
      tick()
    } catch {
      setError(t('recuerdos:no-se-pudo-acceder-al-microfono-revisa'))
    }
  }

  function pause() {
    const rec = recorder.current
    if (rec?.state === 'recording' && rec.pause) { rec.pause(); clearInterval(timer.current); setState('paused') }
  }
  function resume() {
    const rec = recorder.current
    if (rec?.state === 'paused') { rec.resume(); tick(); setState('recording') }
  }
  function stop() {
    clearInterval(timer.current)
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop()
  }
  function again() {
    setFile(null)
    setUrl(null)
    setSeconds(0)
    start()
  }
  function add() {
    if (!file) return
    onRecorded(file, seconds)
    setFile(null)
    setUrl(null)
    setSeconds(0)
    setState('idle')
  }

  const canPause = typeof MediaRecorder !== 'undefined' && 'pause' in MediaRecorder.prototype
  const live = state === 'recording' || state === 'paused'
  return (
    <div className={`recorder is-${state}`}>
      {state === 'idle' && (
        <>
          <button type="button" className="rec-btn" onClick={start} aria-label={t('recuerdos:empezar-a-grabar-una-nota-de-voz')}>
            <Icon name="mic" size={28} />
          </button>
          <span>{t('recuerdos:toca-para-grabar')}</span>
        </>
      )}

      {live && (
        <>
          <div className="rec-live" role="timer" aria-label={`${state === 'paused' ? t('recuerdos:en-pausa') : t('recuerdos:grabando')}: ${clock(seconds)}`}>
            <span className={`rec-dot ${state}`} aria-hidden="true" />
            <strong>{clock(seconds)}</strong>
            <span className="muted">{state === 'paused' ? t('recuerdos:en-pausa') : t('recuerdos:grabando-2')}</span>
          </div>
          <div className="rec-controls">
            {canPause && (state === 'recording'
              ? <button type="button" className="rec-ctrl" onClick={pause}><Icon name="pause" size={20} filled /> {t('recuerdos:pausar')}</button>
              : <button type="button" className="rec-ctrl" onClick={resume}><Icon name="mic" size={20} /> {t('recuerdos:seguir')}</button>)}
            <button type="button" className="rec-ctrl primary" onClick={stop}><Icon name="check" size={20} /> {t('recuerdos:terminar')}</button>
          </div>
        </>
      )}

      {state === 'done' && url && (
        <>
          <p className="rec-ready">{t('recuerdos:nota-de-voz-de-escuchala-antes-de', { clock: clock(seconds) })}</p>
          <AudioClip src={url} className="rec-audio" label={t('recuerdos:escuchar-la-grabacion')} seconds={seconds} />
          <div className="rec-controls">
            <button type="button" className="rec-ctrl" onClick={again}><Icon name="refresh" size={18} /> {t('recuerdos:repetir')}</button>
            <button type="button" className="rec-ctrl primary" onClick={add}><Icon name="plus" size={18} /> {addLabel}</button>
          </div>
        </>
      )}

      {onCancel && state === 'idle' && <button type="button" className="btn-text" onClick={onCancel}>{t('recuerdos:cancelar')}</button>}
      <p className="sr-only" aria-live="polite">
        {state === 'recording' ? t('recuerdos:grabando') : state === 'paused' ? t('recuerdos:grabacion-en-pausa') : state === 'done' ? t('recuerdos:grabacion-lista-para-escuchar') : ''}
      </p>
      {error && <small className="error-text" role="alert">{error}</small>}
    </div>
  )
}
