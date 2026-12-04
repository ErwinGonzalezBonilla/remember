import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { Avatar, ErrorBox, relationText } from '../../components/ui'
import { useApi } from '../../hooks'
import { progressText, tooBig, uploadFile, withMime } from '../../media'
import VoiceRecorder from '../memories/VoiceRecorder'
import { CATEGORIES, duration, lastPerson } from './ideaUtils'

/** Las caras de tus personas en fila, para elegir un cofre (como en Nueva cápsula). */
export function PersonFaces({ people, value, onChange, label }) {
  return (
    <div className="recipient-row" role="radiogroup" aria-label={label}>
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
    <div className="chips" role="group" aria-label="Categoría (opcional)">
      {CATEGORIES.map((c) => (
        <button type="button" key={c} className={`chip small ${value === c ? 'active' : ''}`} aria-pressed={value === c}
          onClick={() => onChange(value === c ? '' : c)}>{c}</button>
      ))}
    </div>
  )
}

/**
 * Guardar una idea en segundos: se abre lista para grabar; el texto, la referencia y la categoría son opcionales.
 * Al guardar llama a onSaved(idea) y se cierra: nada más.
 */
export default function QuickIdea({ onClose, onSaved, personId }) {
  const { data: people } = useApi('/api/people')
  const [person, setPerson] = useState(personId || null)
  const [audio, setAudio] = useState(null)          // { file, seconds, url }
  const [showText, setShowText] = useState(false)
  const [showRef, setShowRef] = useState(false)
  const [text, setText] = useState('')
  const [refs, setRefs] = useState('')
  const [category, setCategory] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [recState, setRecState] = useState('idle')

  // Preselecciona el último cofre usado (si sigue en tu lista); si no, el primero
  useEffect(() => {
    if (!people?.length || person) return
    const last = lastPerson.get()
    setPerson(people.some((p) => p.id === last) ? last : people[0].id)
  }, [people, person])
  useEffect(() => () => { if (audio?.url) URL.revokeObjectURL(audio.url) }, [audio])

  function recorded(raw, seconds) {
    const file = withMime(raw)
    const big = tooBig(file, 'audio')
    if (big) return setError(big)
    setError('')
    setAudio({ file, seconds, url: URL.createObjectURL(file) })
  }

  async function save(e) {
    e.preventDefault()
    if (recState === 'recording' || recState === 'paused') return setError('Toca «Terminar» para acabar la grabación antes de guardar.')
    if (!person) return setError('Elige en qué cofre guardarla.')
    if (!audio && !text.trim()) return setError('Graba un audio o escribe algo para guardar la idea.')
    setError('')
    try {
      let audioKey = null
      if (audio) {
        setBusy(progressText('audio'))
        audioKey = await uploadFile(audio.file, 'audio', (pct) => setBusy(progressText('audio', pct)))
      }
      setBusy('Guardando…')
      const idea = await api('/api/ideas', { method: 'POST', body: {
        person_id: person, text: text.trim() || null, references: refs.trim() || null, category: category || null,
        audio_key: audioKey, audio_duration: audio ? audio.seconds : null,
      } })
      lastPerson.set(person)
      onSaved(idea)
    } catch (err) {
      setError(err.message)
      setBusy('')
    }
  }

  return (
    <BottomSheet title="Guardar una idea" onClose={onClose} className="idea-sheet">
      <form className="quick-idea" onSubmit={save}>
        {audio ? (
          <div className="idea-audio-ready">
            <audio src={audio.url} controls aria-label={`Tu nota de voz de ${duration(audio.seconds)}`} />
            <button type="button" className="btn-text danger" onClick={() => setAudio(null)}>
              <Icon name="trash" size={16} /> Quitar
            </button>
          </div>
        ) : (
          <VoiceRecorder onRecorded={recorded} instant onStateChange={setRecState} />
        )}

        <div className="idea-extras">
          <button type="button" className="idea-extra" aria-expanded={showText} aria-controls="qi-text"
            onClick={() => setShowText((v) => !v)}>
            <Icon name="note" size={18} /> Añadir texto <Icon name={showText ? 'up' : 'down'} size={16} />
          </button>
          <button type="button" className="idea-extra" aria-expanded={showRef} aria-controls="qi-ref"
            onClick={() => setShowRef((v) => !v)}>
            <Icon name="link" size={18} /> Añadir referencia <Icon name={showRef ? 'up' : 'down'} size={16} />
          </button>
        </div>
        {showText && (
          <textarea id="qi-text" rows={4} maxLength={10000} value={text} onChange={(e) => setText(e.target.value)}
            aria-label="Texto de la idea" placeholder="Lo que piensas, lo que aprendiste, lo que no quieres olvidar…" autoFocus />
        )}
        {showRef && (
          <textarea id="qi-ref" rows={2} maxLength={4000} value={refs} onChange={(e) => setRefs(e.target.value)}
            aria-label="Referencias, una por línea" placeholder="Un enlace o una nota, uno por línea" />
        )}

        <section className="stack-sm">
          <h3 className="compose-label">¿En qué cofre?</h3>
          {!people && <small className="muted">Cargando tus personas…</small>}
          {people && !people.length && (
            <small className="muted">Primero añade a alguien en <Link to="/personas/nueva"><b>Personas</b></Link>.</small>
          )}
          {people?.length > 0 && <PersonFaces people={people} value={person} onChange={setPerson} label="¿En qué cofre?" />}
        </section>

        <section className="stack-sm">
          <h3 className="compose-label">Categoría <small className="muted">(opcional)</small></h3>
          <CategoryChips value={category} onChange={setCategory} />
        </section>

        <ErrorBox error={error} />
        <button className="btn btn-primary" disabled={!!busy}>{busy || <><Icon name="bulb" size={18} stroke={2} /> Guardar idea</>}</button>
        <small className="hint center"><Icon name="lock" size={13} /> Solo tú la verás hasta que decidas compartirla.</small>
      </form>
    </BottomSheet>
  )
}
