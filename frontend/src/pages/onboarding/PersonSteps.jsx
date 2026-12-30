import { useState } from 'react'
import Icon from '../../components/Icon'
import { ErrorBox, Field } from '../../components/ui'
import { CHOICES, todayIso } from './flow'
import { Cta, Head, Info, Optional } from './obKit'
import { t } from '../../i18n/index.js'

/* ---------- 2. ¿Con quién? Ninguna opción viene marcada. ---------- */
export function ChoiceStep({ title, draft, update, onNext }) {
  return (
    <div className="ob-form">
      <Head title={title} sub={t('registro:elige-el-vinculo-que-tienes-con-esa')}>
        {t('registro:con-quien-quieres-compartir-tu')}
      </Head>
      <div className="ob-choices" role="group" aria-label={t('registro:vinculo-con-esa-persona')}>
        {CHOICES.map((c) => (
          <button key={c.key} type="button" aria-pressed={draft.choice === c.key}
            className={`ob-choice ${draft.choice === c.key ? 'is-on' : ''}`} onClick={() => update({ choice: c.key })}>
            <Icon name={c.icon} size={30} stroke={1.8} />
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      <Cta onClick={onNext} disabled={!draft.choice}>{t('registro:continuar')}</Cta>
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
    if (!(person.name || '').trim()) return setError(t('registro:escribe-su-nombre'))
    if (person.birth && (person.birth > todayIso() || person.birth < '1900-01-01')) return setError(t('registro:revisa-su-fecha-de-nacimiento'))
    onNext()
  }

  return (
    <form onSubmit={submit} noValidate className="ob-form">
      <Head title={title} icon={isKid ? 'baby' : 'user'} sub={t('registro:comencemos-a-construir-el-espacio')}>
        {t('registro:como-se-llama')}
      </Head>
      <ErrorBox error={error} />
      <Field label={<>{t('registro:nombre')} <span className="ob-req" aria-hidden="true">*</span></>} htmlFor="ob-pname" hint={t('registro:el-nombre-con-el-que-identificaras')}>
        <input id="ob-pname" value={person.name || ''} maxLength={120} required aria-required="true" autoComplete="off" onChange={set('name')} />
      </Field>
      <Field label={<>{t('registro:apodo')} <Optional /></>} htmlFor="ob-nick" hint={t('registro:como-le-llamas-con-carino')}>
        <input id="ob-nick" value={person.nickname || ''} maxLength={40} autoComplete="off" onChange={set('nickname')} />
      </Field>
      <Field label={<>{t('registro:fecha-de-nacimiento')} <Optional /></>} htmlFor="ob-pbirth">
        <input id="ob-pbirth" type="date" value={person.birth || ''} min="1900-01-01" max={todayIso()} onChange={set('birth')} aria-describedby="ob-pbirth-info" />
      </Field>
      <Info icon="calendar" id="ob-pbirth-info">
        {isKid
          ? t('registro:nos-ayuda-a-organizar-sus-recuerdos')
          : t('registro:nos-ayuda-a-organizar-vuestros')}
      </Info>
      <Cta type="submit">{t('registro:continuar')}</Cta>
    </form>
  )
}
