import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import AudioClip from '../../audio/AudioClip'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { Avatar, ErrorBox, relationText } from '../../components/ui'
import { useApi } from '../../hooks'
import { tooBig, uploadFile, withMime } from '../../media'
import VoiceRecorder from '../memories/VoiceRecorder'
import { CATEGORIES, NO_CHEST, duration, lastPerson } from './ideaUtils'
import { t } from '../../i18n/index.js'

/** Las caras de tus personas en fila, para elegir un cofre. Con `none`, la primera opción es "Solo para mí" (NO_CHEST). */
export function PersonFaces({ people, value, onChange, label, none = false }) {
  return (
    <div className="recipient-row" role="radiogroup" aria-label={label}>
      {none && (
        <button type="button" role="radio" aria-checked={value === NO_CHEST} className={`recipient ${value === NO_CHEST ? 'on' : ''}`}
          onClick={() => onChange(NO_CHEST)} aria-label={t('ideas:solo-para-mi-sin-cofre')}>
          <span className="recipient-face">
            <span className="recipient-me"><Icon name="lock" size={22} /></span>
            {value === NO_CHEST && <span className="recipient-check"><Icon name="check" size={14} /></span>}
          </span>
          <span className="recipient-name">{t('ideas:solo-para-mi')}</span>
        </button>
      )}
      {people.map((p) => {
        const on = value === p.id
        return (
          <button type="button" key={p.id} role="radio" aria-checked={on} className={`recipient ${on ? 'on' : ''}`}
            onClick={() => onChange(p.id)} aria-label={`${p.name} · ${relationText(p)}`}>
            <span className="recipient-face">
              <Avatar name={p.name} src={p.photo_url} size={52} />
              {on && <span className="recipient-check"><Icon name="check" size={14} /></span>}
            </span>
            <span className="recipient-name">{p.name.split(' ')[0]}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Chips de categoría (opcional: tocar la elegida la quita). */
export function CategoryChips({ value, onChange }) {
  return (
    <div className="chips" role="group" aria-label={t('ideas:categoria-opcional')}>
      {CATEGORIES.map((c) => (
        <button type="button" key={c} className={`chip small ${value === c ? 'active' : ''}`} aria-pressed={value === c}
          onClick={() => onChange(value === c ? '' : c)}>{c}</button>
      ))}
    </div>
  )
}

/** Sube la nota de voz (si la hay) y guarda la idea. Lo usa quien abrió la captura, ya con la hoja cerrada. */
export async function persistIdea(draft) {
  const audioKey = draft.audio ? await uploadFile(draft.audio.file, 'audio') : null
  const idea = await api('/api/ideas', { method: 'POST', body: {
    person_id: draft.person === NO_CHEST ? null : draft.person, text: draft.text.trim() || null, references: draft.refs.trim() || null,
    category: draft.category || null, question: draft.question || null, audio_key: audioKey, audio_duration: draft.audio ? draft.audio.seconds : null,
  } })
  lastPerson.set(draft.person)
  return idea
}

/** La idea tal y como se verá en la lista mientras se guarda (UI optimista). */
export function pendingIdea(draft, people) {
  const p = people?.find((x) => x.id === draft.person)
  const now = new Date().toISOString()
  return {
    id: `tmp-${Date.now()}`, pending: true, mine: true, author_name: '', person: p ? { id: p.id, name: p.name, photo_url: p.photo_url, is_linked: p.is_linked } : null,
    text: draft.text.trim() || null, references: draft.refs.trim() || null, category: draft.category || null,
    question: draft.question || null, audio_url: null, audio_preview: draft.audio ? URL.createObjectURL(draft.audio.file) : null,
    audio_duration: draft.audio?.seconds ?? null, shared: false, created_at: now, updated_at: now,
  }
}

/**
 * Guardar una idea en segundos: se abre lista para grabar; el texto, la referencia y la categoría son opcionales.
 * Con `question` (la "Idea para hoy") la pregunta sale arriba, el texto ya abierto, y se guarda con la idea.
 * Al tocar "Guardar idea" llama a onSave(borrador) y se cierra al momento: quien la abrió la guarda por detrás
 * (persistIdea) y, si falla, la vuelve a abrir con `initial` para no perder nada.
 */
export default function QuickIdea({ onClose, onSave, personId, initial, question: askedQuestion }) {
  const { data: people } = useApi('/api/people')
  const question = initial?.question || askedQuestion || null
  const [person, setPerson] = useState(initial?.person || personId || lastPerson.get() || NO_CHEST)
  const [audio, setAudio] = useState(() => (initial?.audio ? { ...initial.audio, url: URL.createObjectURL(initial.audio.file) } : null))
  const [showText, setShowText] = useState(Boolean(initial?.text || question))
  const [textByHand, setTextByHand] = useState(false)   // el foco va al texto solo si lo abres tú (no al entrar con pregunta)
  const [showRef, setShowRef] = useState(Boolean(initial?.refs))
  const [text, setText] = useState(initial?.text || '')
  const [refs, setRefs] = useState(initial?.refs || '')
  const [category, setCategory] = useState(initial?.category || '')
  const [error, setError] = useState(initial?.error || '')
  const [recState, setRecState] = useState('idle')

  // Se propone el último cofre usado. Si ya no está en tu lista (o nunca elegiste ninguno), "Solo para mí"
  useEffect(() => {
    if (people && person !== NO_CHEST && !people.some((p) => p.id === person)) setPerson(NO_CHEST)
  }, [people, person])
  useEffect(() => () => { if (audio?.url) URL.revokeObjectURL(audio.url) }, [audio])

  function recorded(raw, seconds) {
    const file = withMime(raw)
    const big = tooBig(file, 'audio')
    if (big) return setError(big)
    setError('')
    setAudio({ file, seconds, url: URL.createObjectURL(file) })
  }

  function save(e) {
    e.preventDefault()
    if (recState === 'recording' || recState === 'paused') return setError(t('ideas:toca-terminar-para-acabar-la-grabacion'))
    if (!audio && !text.trim()) return setError(t('ideas:graba-un-audio-o-escribe-algo-para'))
    lastPerson.set(person)
    onSave({ person, text, refs, category, question, audio: audio && { file: audio.file, seconds: audio.seconds } })
  }

  return (
    <BottomSheet title={question ? t('ideas:idea-para-hoy') : t('ideas:guardar-una-idea')} onClose={onClose} className="idea-sheet">
      <form className="quick-idea" onSubmit={save}>
        {question && (
          <p className="idea-question is-ask"><Icon name="bulb" size={18} /> <span>{question}</span></p>
        )}
        {audio ? (
          <div className="idea-audio-ready">
            <AudioClip src={audio.url} seconds={audio.seconds} label={t('ideas:tu-nota-de-voz-de', { duration: duration(audio.seconds) })} />
            <button type="button" className="btn-text danger" onClick={() => setAudio(null)}>
              <Icon name="trash" size={16} /> {t('ideas:quitar')}
            </button>
          </div>
        ) : (
          <VoiceRecorder onRecorded={recorded} instant onStateChange={setRecState} />
        )}

        <div className="idea-extras">
          <button type="button" className="idea-extra" aria-expanded={showText} aria-controls="qi-text"
            onClick={() => { setShowText((v) => !v); setTextByHand(true) }}>
            <Icon name="note" size={18} /> {t('ideas:anadir-texto')} <Icon name={showText ? 'up' : 'down'} size={16} />
          </button>
          <button type="button" className="idea-extra" aria-expanded={showRef} aria-controls="qi-ref"
            onClick={() => setShowRef((v) => !v)}>
            <Icon name="link" size={18} /> {t('ideas:anadir-referencia')} <Icon name={showRef ? 'up' : 'down'} size={16} />
          </button>
        </div>
        {showText && (
          <textarea id="qi-text" rows={4} maxLength={10000} value={text} onChange={(e) => setText(e.target.value)}
            aria-label={question ? t('ideas:tu-respuesta-a', { question }) : t('ideas:texto-de-la-idea')}
            placeholder={question ? t('ideas:escribe-tu-respuesta-o-grabala-arriba') : t('ideas:lo-que-piensas-lo-que-aprendiste-lo')}
            autoFocus={textByHand} />
        )}
        {showRef && (
          <textarea id="qi-ref" rows={2} maxLength={4000} value={refs} onChange={(e) => setRefs(e.target.value)}
            aria-label={t('ideas:referencias-una-por-linea')} placeholder={t('ideas:un-enlace-o-una-nota-uno-por-linea')} />
        )}

        <section className="stack-sm">
          <h3 className="compose-label">{t('ideas:en-que-cofre')}</h3>
          <PersonFaces none people={people || []} value={person} onChange={setPerson} label={t('ideas:en-que-cofre')} />
          {!people && <small className="muted">{t('ideas:cargando-tus-personas')}</small>}
        </section>

        <section className="stack-sm">
          <h3 className="compose-label">{t('ideas:categoria')} <small className="muted">{t('ideas:opcional')}</small></h3>
          <CategoryChips value={category} onChange={setCategory} />
        </section>

        <ErrorBox error={error} />
        <button className="btn btn-primary"><Icon name="bulb" size={18} stroke={2} /> {t('ideas:guardar-idea')}</button>
        <small className="hint center"><Icon name="lock" size={13} /> {person === NO_CHEST ? t('ideas:solo-tu-la-veras-podras-ponerla-en-un') : t('ideas:solo-tu-la-veras-hasta-que-decidas')}</small>
      </form>
    </BottomSheet>
  )
}

/**
 * La captura rápida con guardado optimista: "Idea guardada" sale al momento y la hoja se cierra.
 * onPending(temporal) / onSaved(temporal, idea) / onFailed(temporal) permiten a una lista mostrarla ya.
 * Si el servidor da error, la idea se quita y la hoja se abre otra vez con lo escrito y grabado.
 */
export function useQuickIdea(showToast, { personId, onPending, onSaved, onFailed } = {}) {
  const [state, setState] = useState(null)        // null (cerrada) | { initial, question }
  const { data: people } = useApi('/api/people')

  function save(draft) {
    setState(null)
    showToast(t('ideas:idea-guardada-solo-tu-la-ves'))
    const temp = pendingIdea(draft, people)
    onPending?.(temp)
    persistIdea(draft)
      .then((idea) => onSaved?.(temp, idea))
      .catch((err) => {
        onFailed?.(temp)
        showToast(t('ideas:no-se-pudo-guardar-la-idea'))
        setState({ initial: { ...draft, error: t('ideas:no-se-pudo-guardar', { message: err.message }) } })
      })
      .finally(() => { if (temp.audio_preview) setTimeout(() => URL.revokeObjectURL(temp.audio_preview), 60000) })
  }

  const sheet = state && (
    <QuickIdea personId={personId} initial={state.initial} question={state.question} onClose={() => setState(null)} onSave={save} />
  )
  // open() o open({ question }): con la pregunta del día ya puesta. Si llega un evento de clic, se ignora.
  const open = (opts) => setState({ question: typeof opts?.question === 'string' ? opts.question : null })
  return [sheet, open]
}
