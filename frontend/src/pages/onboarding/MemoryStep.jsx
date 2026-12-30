import { useEffect, useState } from 'react'
import AudioClip from '../../audio/AudioClip'
import Icon from '../../components/Icon'
import { ErrorBox, Field, formatDate } from '../../components/ui'
import { AUDIO_ACCEPT, LIMITS_MB, compressImage, kindOf, tooBig, withMime } from '../../media'
import { takenOn } from '../../takenOn'
import VoiceRecorder from '../memories/VoiceRecorder'
import { todayIso } from './flow'
import { Cta, Head, Info } from './obKit'
import { t } from '../../i18n/index.js'

const KINDS = [
  { kind: 'photo', get label() { return t('registro:fotografia') }, icon: 'image', get pick() { return t('registro:elegir-una-foto') }, accept: 'image/*', get wrong() { return t('registro:elige-una-foto') } },
  { kind: 'video', get label() { return t('registro:video') }, icon: 'video', get pick() { return t('registro:elegir-un-video') }, accept: 'video/*', get wrong() { return t('registro:elige-un-video') } },
  { kind: 'audio', get label() { return t('registro:nota-de-voz') }, icon: 'mic', get pick() { return t('registro:o-sube-un-audio') }, accept: AUDIO_ACCEPT, get wrong() { return t('registro:elige-un-audio') } },
  { kind: 'text', get label() { return t('registro:carta') }, icon: 'note' },
]
const defaultTitle = () => t('registro:nuestro-primer-recuerdo')

function Media({ kind, file }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!file) return setUrl(null)
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  if (!url) return null
  if (kind === 'photo') return <img src={url} alt={t('registro:la-foto-que-has-elegido')} className="ob-media" />
  if (kind === 'video') return <video src={url} controls playsInline className="ob-media" />
  return <AudioClip src={url} className="ob-audio" label={t('registro:tu-nota-de-voz')} />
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
    change({ kind: k, title: memory.title ?? defaultTitle(), happened_on: (memory.dateByHand && memory.happened_on) || todayIso() })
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
    if (!memory.title?.trim()) return setError(t('registro:dale-un-titulo-a-tu-recuerdo'))
    if (isText && !memory.description?.trim()) return setError(t('registro:escribe-tu-carta'))
    if (!isText && !file) return setError(memory.kind === 'audio' ? t('registro:graba-o-elige-tu-nota-de-voz') : kind.wrong)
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
        <Head title={title} icon={kind.icon} sub={name ? t('registro:lo-guardamos-en-el-cofre-de', { name }) : t('registro:lo-guardamos-en-su-cofre')}>{t('registro:tu-primer-recuerdo')}</Head>
        <article className="card ob-review">
          <Media kind={memory.kind} file={file} />
          <strong>{memory.title}</strong>
          {memory.happened_on && <small className="muted">{formatDate(memory.happened_on)}</small>}
          {memory.description?.trim() && <p>{memory.description}</p>}
        </article>
        {!session && <Info icon="lock">{t('registro:de-momento-se-queda-en-este')}</Info>}
        {onlyInMemory && <Info>{t('registro:no-hemos-podido-dejarlo-guardado-en')}</Info>}
        <Cta onClick={confirm}>{memory.confirmed ? t('registro:continuar') : t('registro:si-guardar-este-recuerdo')}</Cta>
        <button type="button" className="btn btn-ghost ob-cta" onClick={() => setReview(false)}>{t('registro:cambiar-algo')}</button>
        <button type="button" className="ob-link" onClick={remove}>{t('registro:quitar-este-recuerdo')}</button>
      </div>
    )
  }

  return (
    <form className="ob-form" onSubmit={toReview} noValidate>
      <Head title={title} icon="camera" sub={t('registro:elige-como-quieres-conservar-este')}>{t('registro:tu-primera-memoria-comienza-aqui')}</Head>
      <div className="ob-kinds" role="group" aria-label={t('registro:tipo-de-recuerdo')}>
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
                <Icon name={file ? 'refresh' : 'plus'} size={18} /> {file ? t('registro:cambiar-archivo') : kind.pick}
                <input type="file" accept={kind.accept} className="sr-only" onChange={(e) => { pick(e.target.files[0]); e.target.value = '' }} />
              </label>
              <small className="hint">{t('registro:maximo-mb', { max: LIMITS_MB[memory.kind] })}</small>
            </div>
          )}
          <Field label={t('registro:titulo')} htmlFor="ob-mt">
            <input id="ob-mt" value={memory.title || ''} maxLength={120} onChange={(e) => change({ title: e.target.value })} />
          </Field>
          <Field label={isText ? t('registro:tu-carta') : <>{t('registro:unas-palabras')} <span className="ob-opt">{t('registro:opcional')}</span></>} htmlFor="ob-md">
            <textarea id="ob-md" rows={isText ? 6 : 2} value={memory.description || ''} onChange={(e) => change({ description: e.target.value })}
              placeholder={isText ? t('registro:escribe-lo-que-sientes-en-este-momento') : ''} />
          </Field>
          <Field label={t('registro:fecha')} htmlFor="ob-mf">
            <input id="ob-mf" type="date" value={memory.happened_on || ''} max={todayIso()} onChange={(e) => change({ happened_on: e.target.value, dateByHand: true })} />
          </Field>
        </>
      )}
      <Cta type="submit" disabled={!kind}>{t('registro:crear-mi-primer-recuerdo')}</Cta>
      {!kind && <p className="ob-legal">{t('registro:si-prefieres-hacerlo-despues-toca')}</p>}
    </form>
  )
}
