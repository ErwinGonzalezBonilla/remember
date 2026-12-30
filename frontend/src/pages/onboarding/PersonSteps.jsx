import { useState } from 'react'
import Icon from '../../components/Icon'
import { ErrorBox, Field } from '../../components/ui'
import { CHOICES, todayIso } from './flow'
import { Cta, Head, Info, Optional } from './obKit'

/* ---------- 2. ¿Con quién? Ninguna opción viene marcada. ---------- */
export function ChoiceStep({ title, draft, update, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} sub="Elige el vínculo que tienes con esa persona. Podrás añadir más conexiones después.">
        ¿Con quién quieres compartir tu historia?
      </Head>
      <div className="ob-choices" role="group" aria-label="Vínculo con esa persona">
        {CHOICES.map((c) => (
          <button key={c.key} type="button" aria-pressed={draft.choice === c.key}
            className={`ob-choice ${draft.choice === c.key ? 'is-on' : ''}`} onClick={() => update({ choice: c.key })}>
            <Icon name={c.icon} size={30} stroke={1.8} />
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      <Cta onClick={onNext} disabled={!draft.choice}>Continuar</Cta>
    </div>
  )
}

/* ---------- 4. ¿Cómo se llama? ---------- */
export function NameStep({ title, draft, update, onNext }) {
  const person = draft.person || {}
  const set = (k) => (e) => { update({ person: { ...person, [k]: e.target.value } }); setError('') }
  const [error, setError] = useState('')
  const isKid = draft.choice === 'hijo'

  function submit(e) {
    e.preventDefault()
    if (!(person.name || '').trim()) return setError('Escribe su nombre.')
    if (person.birth && (person.birth > todayIso() || person.birth < '1900-01-01')) return setError('Revisa su fecha de nacimiento.')
    onNext()
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon={isKid ? 'baby' : 'user'} sub="Comencemos a construir el espacio donde conservarás su historia.">
        ¿Cómo se llama?
      </Head>
      <ErrorBox error={error} />
      <Field label={<>Nombre <span className="ob-req" aria-hidden="true">*</span></>} htmlFor="ob-pname" hint="El nombre con el que identificarás este cofre.">
        <input id="ob-pname" value={person.name || ''} maxLength={120} required aria-required="true" autoComplete="off" onChange={set('name')} />
      </Field>
      <Field label={<>Apodo <Optional /></>} htmlFor="ob-nick" hint="Cómo le llamas con cariño.">
        <input id="ob-nick" value={person.nickname || ''} maxLength={40} autoComplete="off" onChange={set('nickname')} />
      </Field>
      <Field label={<>Fecha de nacimiento <Optional /></>} htmlFor="ob-pbirth">
        <input id="ob-pbirth" type="date" value={person.birth || ''} min="1900-01-01" max={todayIso()} onChange={set('birth')} aria-describedby="ob-pbirth-info" />
      </Field>
      <Info icon="calendar" id="ob-pbirth-info">
        {isKid
          ? 'Nos ayuda a organizar sus recuerdos por edad y etapas. También podrá ser necesaria más adelante para comprobar los requisitos de edad para acceder a su cofre.'
          : 'Nos ayuda a organizar vuestros recuerdos y a recordarte su cumpleaños.'}
      </Info>
      <Cta type="submit">Continuar</Cta>
    </form>
  )
}
