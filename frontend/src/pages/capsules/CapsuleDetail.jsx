import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Spinner, TopBar, formatDate } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import { OpeningAnimation } from './CapsuleMagic'
import CapsuleOpenView from './CapsuleOpenView'
import { openingText, yourTimeText } from '../../timezones'
import { countsText, dayText, openDay, useCountdown } from './capsuleUtils'
import { t } from '../../i18n/index.js'
import Rich from '../../i18n/Rich'

function Countdown({ iso, onDone }) {
  const r = useCountdown(iso, onDone)
  const parts = [[r.days, t('capsulas:cuenta-dias', { count: r.days })], [r.hours, t('capsulas:cuenta-horas')],
    [r.minutes, t('capsulas:cuenta-min')], [r.seconds, t('capsulas:cuenta-seg')]]
  return (
    <div className="countdown" role="timer" aria-label={t('capsulas:faltan', { count: r.days, hours: r.hours })}>
      {parts.map(([n, label]) => (
        <span key={label}><strong>{String(n).padStart(2, '0')}</strong><small>{label}</small></span>
      ))}
    </div>
  )
}

export default function CapsuleDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const { data: c, setData, loading, error, reload } = useApi(`/api/capsules/${id}`)
  const [err, setErr] = useState('')
  // Primera vez que la destinataria la ve abierta: animación de abrir y se guarda en el servidor (no se repite en otro móvil)
  const [opening, setOpening] = useState(false)
  const marked = useRef(false)
  const firstOpen = !!c && c.status === 'open' && !c.is_author && !c.seen_by_recipient
  useEffect(() => {
    if (!firstOpen || marked.current) return
    marked.current = true
    setOpening(true)
    api(`/api/capsules/${id}/seen`, { method: 'POST' }).then(setData).catch(() => { /* se marcará la próxima vez */ })
  }, [firstOpen, id, setData])

  if (loading && !c) return <AppShell nav={false}><Spinner /></AppShell>
  if (error) return <AppShell nav={false}><TopBar title={t('capsulas:capsula')} /><ErrorBox error={error} /></AppShell>

  const run = async (fn) => { setErr(''); try { await fn() } catch (e) { setErr(e.message) } }
  const remove = () => {
    if (!confirm(t('capsulas:eliminar-esta-capsula-se-borrara-para'))) return
    run(async () => {
      await api(`/api/capsules/${id}`, { method: 'DELETE' })
      navigate('/capsulas', { replace: true })
    })
  }

  const counts = countsText(c.item_counts)
  const opensAt = openingText(c.open_at, c.timezone)
  const mine = yourTimeText(c.open_at, c.timezone)   // si estás en otra zona, también tu hora

  // ----- Destinataria antes de la fecha: solo la cuenta atrás -----
  if (c.locked) {
    return (
      <AppShell nav={false}>
        <TopBar title={t('capsulas:capsula-del-tiempo')} />
        <section className="capsule-locked">
          <div className="capsule-box" aria-hidden="true"><Icon name="lock" size={40} /></div>
          <small className="eyebrow light">{t('capsulas:de', { name: c.author_name })}</small>
          <h1>{c.title}</h1>
          <p><Rich k="capsulas:se-abrira-el" v={{ opensAt }} c={[<b />]} />{mine && <small className="capsule-your-time">({mine})</small>}</p>
          <Countdown iso={c.open_at} onDone={reload} />
          {counts && <p className="capsule-contents">{t('capsulas:dentro-hay-y-quien-sabe-que-mas', { counts })}</p>}
        </section>
        <div className="first-memory">
          <span className="hl-icon"><Icon name="sparkle" size={22} /></span>
          <div>
            <strong>{t('capsulas:es-una-sorpresa')}</strong>
            <p className="muted">{t('capsulas:nadie-puede-ver-lo-que-hay-dentro')}</p>
          </div>
        </div>
      </AppShell>
    )
  }

  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/capsulas', { replace: true })
  }
  const menuItems = [
    ...(c.status === 'open' ? [{ label: t('capsulas:ir-a-comentarios'), icon: 'chat', run: () => document.getElementById('comentarios')?.scrollIntoView({ behavior: 'smooth' }) }] : []),
    ...(c.is_author && c.status === 'draft' ? [{ label: t('capsulas:editar-capsula'), icon: 'edit', run: () => navigate(`/capsulas/${id}/editar`) }] : []),
    ...(c.is_author ? [{ label: t('capsulas:eliminar-capsula'), icon: 'trash', danger: true, run: remove }] : []),
  ]

  return (
    <AppShell nav={false}>
      {opening && (
        <OpeningAnimation title={c.title} from={c.author_name} since={dayText(c.sealed_at || c.created_at)}
          onDone={() => setOpening(false)} />
      )}
      <CapsuleOpenView capsule={c} setData={setData} me={user} onBack={back} menuItems={menuItems}>
        <ErrorBox error={err} />
        {location.state?.sealed && c.status === 'sealed' && (
          <div className="alert alert-ok">{t('capsulas:capsula-sellada-la-podra-abrir-el', { name: c.person?.name, opensAt })}</div>
        )}
        {c.is_author && c.status !== 'open' && (
          <section className={`capsule-banner ${c.status}`}>
            <span className="capsule-seal"><Icon name={c.status === 'draft' ? 'edit' : 'lock'} size={22} /></span>
            <div>
              <strong>{c.status === 'draft' ? t('capsulas:borrador-aun-no-esta-sellada') : t('capsulas:sellada-para', { name: c.person?.name || '—' })}</strong>
              <small>{c.status === 'draft'
                ? t('capsulas:nadie-mas-la-ve-cuando-este-lista')
                : t(mine ? 'capsulas:contenido-hasta-zona' : 'capsulas:contenido-hasta', { opensAt, mine })}</small>
            </div>
            {c.status === 'sealed' && <Countdown iso={c.open_at} onDone={reload} />}
            {c.status === 'draft' && <Link to={`/capsulas/${id}/editar`} className="btn btn-primary">{t('capsulas:continuar-y-sellar')}</Link>}
          </section>
        )}
        {c.is_author && !c.person && (
          <div className="alert alert-error">{t('capsulas:esta-capsula-ya-no-tiene-destinatario')}</div>
        )}
        {c.status === 'open' && (
          <p className="cv-meta">
            {t(c.is_author && c.person ? 'capsulas:para-guardada-abierta' : 'capsulas:guardada-abierta',
              { name: c.person?.name, saved: formatDate(c.sealed_at || c.created_at), opened: openDay(c) })}
          </p>
        )}
      </CapsuleOpenView>
    </AppShell>
  )
}
