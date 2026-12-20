import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { ErrorBox, Spinner, parseDay } from '../../components/ui'

/** "nov 2043" */
function monthYear(iso) {
  return parseDay(iso).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }).replace('.', '')
}

/** Candado con un corazón (bloque del cofre de un menor). Decorativo. */
function LockHeart() {
  return (
    <svg className="illus minor-lock" viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <ellipse cx="48" cy="72" rx="38" ry="16" fill="var(--illus-shadow)" />
      <path d="M32 40V30a16 16 0 0 1 32 0v10" stroke="var(--minor-ink)" strokeWidth="6" strokeLinecap="round" />
      <rect x="22" y="40" width="52" height="40" rx="10" fill="var(--illus-paper)" stroke="var(--minor-ink)" strokeWidth="6" />
      <path d="M48 70c-8-5-10-10-7-13 2.4-2 5 0 7 2 2-2 4.6-4 7-2 3 3 1 8-7 13Z" fill="var(--illus-leaf)" />
      <path d="M14 22l5 6M24 14l2 7M82 20l-6 5M86 32l-7 1" stroke="var(--coral)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/**
 * Bloque del cofre de un menor (maqueta "El cofre de Allison"): explica que es un cofre de menor, cuándo
 * podrá abrirlo y deja preparar su invitación (enlace y código de un solo uso).
 */
export default function MinorChest({ person, name }) {
  const [open, setOpen] = useState(false)
  const age = person.minor_access_age ?? 18
  return (
    <section className="minor-block" aria-labelledby="minor-title">
      <div className="minor-top">
        <LockHeart />
        <div className="minor-text">
          <h2 id="minor-title">El cofre de {name}</h2>
          <p>Es el cofre de un menor de edad.</p>
          <p>Por seguridad y privacidad, {name} podrá abrir y administrar su cofre cuando cumpla la edad permitida en su país.</p>
        </div>
      </div>
      <p className="minor-open">
        <Icon name="calendar" size={24} />
        {person.minor_opens_at ? (
          <span>Apertura estimada:<span className="minor-when"><strong>{age} años</strong> <small>({monthYear(person.minor_opens_at)})</small></span></span>
        ) : (
          <span>Apertura estimada:<span className="minor-when"><strong>Cuando cumpla {age} años</strong></span></span>
        )}
      </p>
      <p className="minor-ask">¿Quieres que {name} se una a Rehomi cuando sea el momento?</p>
      <button type="button" className="btn btn-outline minor-invite" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="link" size={20} /> Preparar su invitación
      </button>
      {open && <InviteSheet person={person} name={name} age={age} onClose={() => setOpen(false)} />}
    </section>
  )
}

function InviteSheet({ person, name, age, onClose }) {
  const [invite, setInvite] = useState(undefined)   // undefined: cargando · null: no hay ninguna
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  const [confirmNew, setConfirmNew] = useState(false)
  const base = `/api/people/${person.id}/invite`

  useEffect(() => {
    api(base).then(setInvite).catch((e) => { setError(e.message); setInvite(null) })
  }, [base])

  async function run(fn) {
    setBusy(true); setError(''); setCopied('')
    try { await fn() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const generate = () => run(async () => { setInvite(await api(base, { method: 'POST' })); setConfirmNew(false) })
  const revoke = () => run(async () => { await api(base, { method: 'DELETE' }); setInvite(null) })
  const message = invite && `Te he guardado recuerdos en Rehomi 💛 Abre tu cofre con este enlace: ${invite.url} (o con el código ${invite.code})`

  async function copy(what, text) {
    try { await navigator.clipboard.writeText(text); setCopied(what) } catch { setError('No se ha podido copiar. Selecciona el texto y cópialo a mano.') }
  }
  async function share() {
    try { await navigator.share({ title: `El cofre de ${name}`, text: message }) } catch { /* cancelado */ }
  }

  return (
    <BottomSheet title="Su invitación" onClose={onClose} className="invite-sheet">
      <ErrorBox error={error} />
      {invite === undefined && <Spinner />}
      {invite === null && (
        <div className="stack">
          <p className="muted">
            Prepara un enlace y un código para que {name} abra su cofre. Guárdalo y compártelo cuando quieras: no se envía nada hasta que tú lo hagas.
          </p>
          <button type="button" className="btn btn-primary" onClick={generate} disabled={busy}>
            <Icon name="link" size={18} /> {busy ? 'Preparando…' : 'Preparar la invitación'}
          </button>
        </div>
      )}
      {invite && (
        <div className="stack">
          <div className="invite-code" aria-label={`Código de invitación ${invite.code.split('').join(' ')}`}>
            <small>Código</small>
            <strong>{invite.code}</strong>
          </div>
          <label className="sr-only" htmlFor="invite-url">Enlace de la invitación</label>
          <input id="invite-url" className="invite-url" readOnly value={invite.url} onFocus={(e) => e.target.select()} />
          <div className="invite-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy('link', message)}>
              <Icon name={copied === 'link' ? 'check' : 'copy'} size={18} /> {copied === 'link' ? 'Copiada' : 'Copiar invitación'}
            </button>
            {typeof navigator.share === 'function' && (
              <button type="button" className="btn btn-ghost" onClick={share}><Icon name="share" size={18} /> Compartir</button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => copy('code', invite.code)}>
              <Icon name={copied === 'code' ? 'check' : 'copy'} size={18} /> {copied === 'code' ? 'Código copiado' : 'Copiar código'}
            </button>
          </div>
          <p className="ob-info">
            <Icon name="shield" size={18} />
            <span>Para usarla, {name} tendrá que crear su propia cuenta ({age} años o más). Solo sirve una vez y solo para este cofre.</span>
          </p>
          <div className="invite-manage">
            {confirmNew ? (
              <>
                <p className="small">El enlace y el código de ahora dejarán de funcionar.</p>
                <button type="button" className="btn btn-ghost" onClick={generate} disabled={busy}>Sí, generar otra</button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmNew(false)}>Cancelar</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmNew(true)} disabled={busy}>
                  <Icon name="refresh" size={18} /> Generar otra
                </button>
                <button type="button" className="btn btn-ghost danger" onClick={revoke} disabled={busy}>
                  <Icon name="x" size={18} /> Anular invitación
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
