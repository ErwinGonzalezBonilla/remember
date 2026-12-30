import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { Splash } from '../../components/Logo'
import { useAuth } from '../../context/AuthContext'
import { AccountStep, AgeStep, ProfileStep, ResumeStep, SyncStep } from './AccountSteps'
import { AboutStep, BenefitsStep, PremiumStep, SpaceStep, WelcomeStep } from './InfoSteps'
import { ChoiceStep, NameStep } from './PersonSteps'
import MemoryStep from './MemoryStep'
import { clearDraft, loadDraft, saveFile, saveState } from './draft'
import { COUNTED, isInvite, nextStep, ownedBy, prevStep, skipStep, startStep } from './flow'
import { t } from '../../i18n/index.js'

/*
 * Registro nuevo según el Manual Maestro (pantallas 1 a 12). El orden y las reglas están en flow.js.
 * La cuenta se crea en el penúltimo paso, así que lo elegido antes (la persona y el primer recuerdo) se guarda como
 * borrador en este dispositivo (draft.js, nunca la contraseña) y se sube justo después (syncDraft.js).
 *   /registro   (sin sesión): hasta crear la cuenta
 *   /bienvenida (con sesión): subir el borrador, datos personales y directo al cofre
 */
export default function Onboarding() {
  const { user } = useAuth()
  const location = useLocation()
  const [start, setStart] = useState(null)   // { state, file } con el paso por el que se sigue
  const from = location.state?.from

  useEffect(() => {
    let alive = true
    prepare(user, isInvite(from) ? from : null).then((d) => { if (alive) setStart(d) })
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return start ? <Flow start={start} /> : <Splash />
}

async function prepare(user, invite) {
  const draft = await loadDraft()
  let { state, file } = draft
  if (user) {
    if (!ownedBy(state, user)) { state = {}; file = null }
    if (invite) state = { ...state, next: invite }
    // La cuenta ya tiene su persona (p. ej. el registro se empezó en otro móvil): no se vuelve a pedir
    if (!state.personId && !state.person?.name && !isInvite(state.next)) {
      const mine = await api('/api/people').catch(() => [])
      if (mine.length) state = { ...state, personId: mine[0].id, person: { name: mine[0].name } }
    }
  } else if (invite && !state.userId) state = { ...state, next: invite }
  const step = startStep(state, Boolean(user))
  return { state: { ...state, step, ...(user ? { userId: user.id, email: user.email } : {}) }, file }
}

function Flow({ start }) {
  const { user, finishOnboarding } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const session = Boolean(user)
  const [draft, setDraft] = useState(start.state)
  const [file, setFileState] = useState(start.file)
  const latest = useRef(draft)
  const { step } = draft

  // Se escribe al momento (no en un efecto): al crear la cuenta la app cambia de ruta y esta pantalla desaparece
  const update = (patch) => {
    latest.current = { ...latest.current, ...patch }
    setDraft(latest.current)
    saveState(latest.current)
  }
  const setFile = (f) => { setFileState(f); return saveFile(f) }
  useEffect(() => { saveState(latest.current) }, [])

  // Al cambiar de paso, el foco va al título (lector de pantalla) y la página vuelve arriba
  const title = useRef(null)
  useEffect(() => { window.scrollTo(0, 0); title.current?.focus() }, [step])

  // Al terminar, la app entra al cofre (no al inicio por haber terminado ya el registro)
  const finishing = useRef(false)
  if (user && user.onboarding_done !== false && !finishing.current) return <Navigate to="/" replace />

  const go = (s) => update({ step: s })
  const next = () => go(nextStep(step, latest.current, session))
  const unconfirm = () => (latest.current.memory ? { memory: { ...latest.current.memory, confirmed: false } } : {})
  const skip = () => update({ ...(step === 'memory' ? unconfirm() : {}), step: skipStep(step, latest.current, session) })
  const prev = prevStep(step, draft, session)
  const invited = isInvite(draft.next)

  async function finish() {
    finishing.current = true
    try { await finishOnboarding() } catch (e) { finishing.current = false; throw e }
    const { personId, next: to } = latest.current
    await clearDraft()
    navigate(isInvite(to) ? to : personId ? `/personas/${personId}` : '/', { replace: true })
  }

  async function startOver() {
    await clearDraft()
    latest.current = { step: 'welcome' }
    setDraft(latest.current)
    setFileState(null)
  }

  const common = { title, draft, update, onNext: next, onSkip: skip }
  const steps = {
    welcome: () => <WelcomeStep {...common} state={location.state} />,
    choice: () => <ChoiceStep {...common} />,
    space: () => <SpaceStep {...common} />,
    name: () => <NameStep {...common} />,
    memory: () => <MemoryStep {...common} file={file} setFile={setFile} session={session} />,
    about: () => <AboutStep {...common} />,
    premium: () => <PremiumStep {...common} />,
    benefits: () => <BenefitsStep {...common} />,
    age: () => <AgeStep {...common} />,
    account: () => <AccountStep {...common} />,
    resume: () => <ResumeStep {...common} onStartOver={startOver} />,
    sync: () => <SyncStep {...common} file={file} setFile={setFile} getDraft={() => latest.current} onChange={() => update({ ...unconfirm(), step: 'memory' })} />,
    profile: () => <ProfileStep {...common} finish={finish} invited={invited} />,
  }

  const counted = COUNTED.indexOf(step) + 1
  // "Omitir" arriba: en las informativas y en el primer recuerdo (los datos personales llevan el suyo)
  const canSkip = ['space', 'about', 'benefits'].includes(step) || (step === 'memory' && !(draft.memory?.confirmed && (file || draft.memory.kind === 'text')))

  return (
    <div className="ob">
      {!['welcome', 'resume', 'sync', 'profile'].includes(step) && (
        <div className="ob-top">
          {prev || invited ? (
            <button type="button" className="icon-btn ob-back" aria-label={t('registro:volver-al-paso-anterior')}
              onClick={() => (prev ? go(prev) : navigate(draft.next))}>
              <Icon name="back" />
            </button>
          ) : <span />}
          {counted > 0 ? (
            <div className="ob-step">
              <span aria-hidden="true">{t('registro:paso-de', { n: counted, total: COUNTED.length })}</span>
              <div className="ob-progress" role="progressbar" aria-label={t('registro:paso-de', { n: counted, total: COUNTED.length })}
                aria-valuemin={1} aria-valuemax={COUNTED.length} aria-valuenow={counted}>
                <span style={{ width: `${(counted / COUNTED.length) * 100}%` }} />
              </div>
            </div>
          ) : <span />}
          {canSkip ? <button type="button" className="ob-skip" onClick={skip}>{t('registro:omitir')}</button> : <span />}
        </div>
      )}
      <main className="ob-body" key={step}>{steps[step]()}</main>
    </div>
  )
}
