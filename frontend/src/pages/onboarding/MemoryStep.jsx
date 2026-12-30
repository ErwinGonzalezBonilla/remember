import { useEffect, useState } from 'react'
import AudioClip from '../../audio/AudioClip'
import Icon from '../../components/Icon'
import { ErrorBox, Field, formatDate } from '../../components/ui'
import { AUDIO_ACCEPT, LIMITS_MB, compressImage, kindOf, tooBig, withMime } from '../../media'
import { takenOn } from '../../takenOn'
import VoiceRecorder from '../memories/VoiceRecorder'
import { todayIso } from './flow'
import { Cta, Head, Info } from './obKit'

const KINDS = [
  { kind: 'photo', label: 'Fotografía', icon: 'image', pick: 'Elegir una foto', accept: 'image/*', wrong: 'Elige una foto.' },
  { kind: 'video', label: 'Video', icon: 'video', pick: 'Elegir un video', accept: 'video/*', wrong: 'Elige un video.' },
  { kind: 'audio', label: 'Nota de voz', icon: 'mic', pick: 'O sube un audio', accept: AUDIO_ACCEPT, wrong: 'Elige un audio.' },
  { kind: 'text', label: 'Carta', icon: 'note' },
]
const TITLE = 'Nuestro primer recuerdo'

function Media({ kind, file }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!file) return setUrl(null)
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  if (!url) return null
  if (kind === 'photo') return <img src={url} alt="La foto que has elegido" className="ob-media" />
  if (kind === 'video') return <video src={url} controls playsInline className="ob-media" />
  return <AudioClip src={url} className="ob-audio" label="Tu nota de voz" />
}

/**
 * 5. Tu primera memoria. Se elige y se confirma aquí, pero se queda en este dispositivo hasta crear la cuenta.
 * `draft.memory`: { kind, title, description, happened_on, confirmed } y el archivo aparte (`file`).
 */
export default function MemoryStep({ title, draft, update, file, setFile, session, onNext }) {
  const memory = draft.memory || {}
  const [review, setReview] = useState(Boolean(memory.confirmed))
  const [error, setError] = useState('')
  const [onlyInMemory, setOnlyInMemory] = useState(false)
  const name = (draft.person?.name || '').trim().split(' ')[0]
  const kind = KINDS.find((k) => k.kind === memory.kind)
  const isText = memory.kind === 'text'

  // Cualquier cambio hay que volver a confirmarlo (y, si ya se había subido el archivo, subirlo de nuevo)
  const change = (patch) => update({ memory: { kind: memory.kind, title: memory.title, description: memory.description, happened_on: memory.happened_on, dateByHand: memory.dateByHand, ...patch } })

  function chooseKind(k) {
    setError('')
    if (k === memory.kind) return
    if (file) setFile(null)
    change({ kind: k, title: memory.title ?? TITLE, happened_on: (memory.dateByHand && memory.happened_on) || todayIso() })
  }

  async function pick(raw) {
    setError('')
    if (!raw) return
    let f = withMime(raw)
    // Algunos móviles graban la nota de voz como video/mp4: en ese caso vale lo que se ha elegido
    if (memory.kind !== 'audio' && kindOf(f) !== memory.kind) return setError(kind.wrong)
    const day = memory.dateByHand ? null : await takenOn(f)   // del original: al reducir la foto se pierde
    if (memory.kind === 'photo') f = await compressImage(f)
    const big = tooBig(f, memory.kind)
    if (big) return setError(big)
    change(memory.dateByHand ? {} : { happened_on: day || todayIso() })
    setOnlyInMemory(!(await setFile(f)))
  }

  function toReview(e) {
    e.preventDefault()
    if (!memory.title?.trim()) return setError('Dale un título a tu recuerdo.')
    if (isText && !memory.description?.trim()) return setError('Escribe tu carta.')
    if (!isText && !file) return setError(memory.kind === 'audio' ? 'Graba o elige tu nota de voz.' : kind.wrong)
    setError('')
    setReview(true)
    window.scrollTo(0, 0)
  }

  function confirm() {
    if (!memory.confirmed) update({ memory: { ...memory, confirmed: true } })
    onNext()
  }

  function remove() {
    setFile(null)
    update({ memory: null })
    setReview(false)
  }

  if (review && kind && (isText || file)) {
    return (
      <div className="ob-form">
        <Head title={title} icon={kind.icon} sub={`¿Lo guardamos en ${name ? `el cofre de ${name}` : 'su cofre'}?`}>Tu primer recuerdo</Head>
        <article className="card ob-review">
          <Media kind={memory.kind} file={file} />
          <strong>{memory.title}</strong>
          {memory.happened_on && <small className="muted">{formatDate(memory.happened_on)}</small>}
          {memory.description?.trim() && <p>{memory.description}</p>}
        </article>
        {!session && <Info icon="lock">De momento se queda en este dispositivo. Se guardará en su cofre en cuanto crees tu cuenta.</Info>}
        {onlyInMemory && <Info>No hemos podido dejarlo guardado en este dispositivo: si cierras la app antes de crear tu cuenta, tendrás que elegirlo otra vez.</Info>}
        <Cta onClick={confirm}>{memory.confirmed ? 'Continuar' : 'Sí, guardar este recuerdo'}</Cta>
        <button type="button" className="btn btn-ghost ob-cta" onClick={() => setReview(false)}>Cambiar algo</button>
        <button type="button" className="ob-link" onClick={remove}>Quitar este recuerdo</button>
      </div>
    )
  }

  return (
    <form className="ob-form" onSubmit={toReview} noValidate>
      <Head title={title} icon="camera" sub="Elige cómo quieres conservar este momento.">Tu primera memoria comienza aquí</Head>
      <div className="ob-kinds" role="group" aria-label="Tipo de recuerdo">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" aria-pressed={memory.kind === k.kind}
            className={`ob-kind ${memory.kind === k.kind ? 'is-on' : ''}`} onClick={() => chooseKind(k.kind)}>
            <Icon name={k.icon} size={28} stroke={1.8} />
            <span>{k.label}</span>
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {kind && (
        <>
          {!isText && (
            <div className="card upload">
              <Media kind={memory.kind} file={file} />
              {memory.kind === 'audio' && !file && <VoiceRecorder onRecorded={pick} />}
              <label className="btn btn-ghost">
                <Icon name={file ? 'refresh' : 'plus'} size={18} /> {file ? 'Cambiar archivo' : kind.pick}
                <input type="file" accept={kind.accept} className="sr-only" onChange={(e) => { pick(e.target.files[0]); e.target.value = '' }} />
              </label>
              <small className="hint">Máximo {LIMITS_MB[memory.kind]} MB.</small>
            </div>
          )}
          <Field label="Título" htmlFor="ob-mt">
            <input id="ob-mt" value={memory.title || ''} maxLength={120} onChange={(e) => change({ title: e.target.value })} />
          </Field>
          <Field label={isText ? 'Tu carta' : <>Unas palabras <span className="ob-opt">Opcional</span></>} htmlFor="ob-md">
            <textarea id="ob-md" rows={isText ? 6 : 2} value={memory.description || ''} onChange={(e) => change({ description: e.target.value })}
              placeholder={isText ? 'Escribe lo que sientes en este momento…' : ''} />
          </Field>
          <Field label="Fecha" htmlFor="ob-mf">
            <input id="ob-mf" type="date" value={memory.happened_on || ''} max={todayIso()} onChange={(e) => change({ happened_on: e.target.value, dateByHand: true })} />
          </Field>
        </>
      )}
      <Cta type="submit" disabled={!kind}>Crear mi primer recuerdo</Cta>
      {!kind && <p className="ob-legal">Si prefieres hacerlo después, toca «Omitir»: podrás crearlo desde su cofre.</p>}
    </form>
  )
}
