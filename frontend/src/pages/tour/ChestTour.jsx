import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import { ErrorBox, formatDate } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { firstName } from '../chest/chestUtils'
import { InviteSheet, LockHeart } from '../people/MinorChest'
import { END, START, STEPS, activeStep, endingFor, nextKey, prevKey, replay, stepNumber, stepOf, targetOf, tourUrl } from './tour'
import { t } from '../../i18n/index.js'

/** La guía del cofre, encima de la pantalla en la que estés. Va fuera de las rutas: no se desmonta entre pasos. */
export default function ChestTour() {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  if (!user || user.onboarding_done === false) return null
  const step = activeStep({ pathname, search, pending: user.onboarding_tour_pending, replay: replay.get() })
  return step && <TourCard id={step.id} step={step.key} />
}

/** Vista previa inventada (nunca se guarda nada): cómo es una cápsula abierta con sus cuatro tipos de contenido. */
function CapsuleExample({ name }) {
  const day = new Date()
  const before = new Date(day); before.setFullYear(day.getFullYear() - 1)
  return (
    <figure className="tour-example" aria-label={t('guia:ejemplo-de-una-capsula-abierta-para-un', { name })}>
      <div aria-hidden="true">
        <div className="tour-ex-head">
          <span className="tour-ex-tag">{t('guia:ejemplo')}</span>
          <strong>{t('guia:para-un-dia-especial')}</strong>
          <small>{t('guia:enviada-abierta', { date: formatDate(before), opened: formatDate(day) })}</small>
        </div>
        <ul className="tour-ex-items">
          <li className="is-video"><Icon name="play" size={18} filled /><small>{t('guia:video')}</small></li>
          <li className="is-photo"><Icon name="image" size={18} /><small>{t('guia:foto')}</small></li>
          <li className="is-audio"><Icon name="wave" size={18} /><small>{t('guia:nota-de-voz')}</small></li>
          <li className="is-letter"><span>{t('guia:querida', { name })}</span><small>{t('guia:carta')}</small></li>
        </ul>
        <div className="tour-ex-foot"><span><Icon name="heart" size={14} filled /> {t('guia:reaccionar')}</span><span><Icon name="chat" size={14} /> {t('guia:comentarios-1')}</span></div>
      </div>
    </figure>
  )
}

const GAP = 12
/**
 * Reserva sitio al final de la página para que todo se pueda ver por encima de la tarjeta y, si al entrar tapa
 * el botón principal, sube la página lo justo. En cuanto la persona mueve la página, ya no se toca.
 */
function useClearOfCard(card, step) {
  useLayoutEffect(() => {
    const root = document.documentElement
    const target = targetOf(step)
    let moved = false
    function place() {
      if (!card.current) return
      root.style.setProperty('--tour-h', `${card.current.offsetHeight + GAP}px`)
      if (moved || !target) return
      const button = document.querySelector(`.screen ${target}`)
      const over = button ? button.getBoundingClientRect().bottom + GAP - card.current.getBoundingClientRect().top : 0
      if (over > 0) window.scrollBy(0, over)
    }
    const stop = () => { moved = true }
    const events = ['wheel', 'touchmove', 'keydown']
    root.classList.add('has-tour')
    window.scrollTo(0, 0)
    place()
    const watch = new ResizeObserver(place)
    watch.observe(document.body)
    watch.observe(card.current)
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }))
    return () => {
      watch.disconnect()
      events.forEach((e) => window.removeEventListener(e, stop))
      root.classList.remove('has-tour')
      root.style.removeProperty('--tour-h')
    }
  }, [card, step])
}

function TourCard({ id, step }) {
  const { data: person } = useApi(`/api/people/${id}`)
  // Sin la persona (cargando, o un cofre que no es tuyo) no hay guía que enseñar
  return person && <Card id={id} step={step} person={person} />
}

function Card({ id, step, person }) {
  const { user, finishTour } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [invite, setInvite] = useState(false)
  const card = useRef(null)
  const heading = useRef(null)
  const name = firstName(person.name)
  useClearOfCard(card, step)
  // En cada paso el foco va al título: el lector de pantalla lo lee y Tab sigue por los botones de la tarjeta
  useEffect(() => { setError(''); heading.current?.focus({ preventScroll: true }) }, [step])

  /** "Ir al inicio" y "Saltar guía": se apaga en el servidor (si estaba pendiente) y al inicio. */
  async function leave() {
    setBusy(true); setError('')
    try {
      if (user.onboarding_tour_pending) await finishTour()
      replay.stop()
      navigate('/', { replace: true })
    } catch (e) {
      setError(e.message); setBusy(false)
    }
  }
  const go = (key) => navigate(tourUrl(key, id))

  const section = stepOf(step)
  const n = stepNumber(step)
  const ending = step === END ? endingFor(person, name) : null
  const title = section?.title || ending?.title || t('guia:este-es-el-cofre-de', { name })
  const text = section?.text(name) || ending?.text || t('guia:te-ensenamos-en-un-minuto-donde-esta')
  const next = <button type="button" className="btn btn-primary" onClick={() => go(nextKey(step))} disabled={busy}>{step === START ? t('guia:empezar-la-guia') : t('guia:siguiente')}</button>
  const skip = <button type="button" className="btn-text tour-skip" onClick={leave} disabled={busy}>{t('guia:saltar-guia')}</button>

  return (
    <>
      <section className={`tour-card ${ending?.minor ? 'is-minor' : ''}`} ref={card} aria-labelledby="tour-title" aria-describedby="tour-text">
        <div className="tour-top">
          <span className="tour-count">{n ? t('guia:paso-de', { n, total: STEPS.length }) : t('guia:guia-del-cofre')}</span>
          {step !== END && skip}
        </div>
        {n > 0 && <div className="tour-progress" aria-hidden="true"><span style={{ width: `${(n / STEPS.length) * 100}%` }} /></div>}
        <div className="tour-main">
          {ending?.minor ? <LockHeart /> : <span className="tour-icon" aria-hidden="true"><Icon name={section?.icon || 'heart'} size={22} /></span>}
          <div>
            <h2 id="tour-title" ref={heading} tabIndex={-1}>{title}</h2>
            <p id="tour-text">{text}</p>
          </div>
        </div>
        {section?.example && <CapsuleExample name={name} />}
        <ErrorBox error={error} />
        <div className="tour-actions">
          {step === START && next}
          {n > 0 && <button type="button" className="btn btn-ghost" onClick={() => go(prevKey(step))} disabled={busy}>{t('guia:atras')}</button>}
          {n > 0 && next}
          {ending?.minor && (
            <button type="button" className="btn btn-outline" onClick={() => setInvite(true)} aria-haspopup="dialog" disabled={busy}>
              <Icon name="link" size={18} /> {t('guia:preparar-su-invitacion')}
            </button>
          )}
          {ending && <button type="button" className="btn btn-primary" onClick={leave} disabled={busy}>{t('guia:ir-al-inicio')}</button>}
        </div>
        {ending && <button type="button" className="btn-text tour-back" onClick={() => go(prevKey(step))} disabled={busy}>{t('guia:atras')}</button>}
      </section>
      {invite && <InviteSheet person={person} name={name} onClose={() => setInvite(false)} />}
    </>
  )
}
