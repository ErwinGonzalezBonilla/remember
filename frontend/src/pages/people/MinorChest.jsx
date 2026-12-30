import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { ErrorBox, Spinner } from '../../components/ui'
import { t } from '../../i18n/index.js'

/** Candado con un corazón (bloque del cofre de un menor). Decorativo. */
export function LockHeart() {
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
 * podrá abrirlo (sin afirmar una edad: depende de su país; la interna es MINOR_ACCESS_AGE) y deja preparar su invitación (enlace y código de un solo uso).
 */
export default function MinorChest({ person, name }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="minor-block" aria-labelledby="minor-title">
      <div className="minor-top">
        <LockHeart />
        <div className="minor-text">
          <h2 id="minor-title">{t('cofre:el-cofre-de', { name })}</h2>
          <p>{t('cofre:es-el-cofre-de-un-menor-de-edad')}</p>
          <p>{t('cofre:por-seguridad-y-privacidad-podra-abrir', { name })}</p>
        </div>
      </div>
      <p className="minor-open">
        <Icon name="calendar" size={24} />
        <span>{t('cofre:apertura-estimada')}<span className="minor-when"><strong>{t('cofre:cuando-cumpla-los-requisitos-de-edad')}</strong></span></span>
      </p>
      <p className="minor-ask">{t('cofre:quieres-que-se-una-a-rehomi-cuando-sea', { name })}</p>
      <button type="button" className="btn btn-outline minor-invite" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="link" size={20} /> {t('cofre:preparar-su-invitacion')}
      </button>
      {open && <InviteSheet person={person} name={name} onClose={() => setOpen(false)} />}
    </section>
  )
}

export function InviteSheet({ person, name, onClose }) {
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
  const message = invite && t('cofre:te-he-guardado-recuerdos-en-rehomi', { url: invite.url, code: invite.code })

  async function copy(what, text) {
    try { await navigator.clipboard.writeText(text); setCopied(what) } catch { setError(t('cofre:no-se-ha-podido-copiar-selecciona-el')) }
  }
  async function share() {
    try { await navigator.share({ title: t('cofre:el-cofre-de', { name }), text: message }) } catch { /* cancelado */ }
  }

  return (
    <BottomSheet title={t('cofre:su-invitacion')} onClose={onClose} className="invite-sheet">
      <ErrorBox error={error} />
      {invite === undefined && <Spinner />}
      {invite === null && (
        <div className="stack">
          <p className="muted">
            {t('cofre:prepara-un-enlace-y-un-codigo-para-que', { name })}
          </p>
          <button type="button" className="btn btn-primary" onClick={generate} disabled={busy}>
            <Icon name="link" size={18} /> {busy ? t('cofre:preparando') : t('cofre:preparar-la-invitacion')}
          </button>
        </div>
      )}
      {invite && (
        <div className="stack">
          <div className="invite-code" aria-label={t('cofre:codigo-de-invitacion', { code: invite.code.split('').join(' ') })}>
            <small>{t('cofre:codigo')}</small>
            <strong>{invite.code}</strong>
          </div>
          <label className="sr-only" htmlFor="invite-url">{t('cofre:enlace-de-la-invitacion')}</label>
          <input id="invite-url" className="invite-url" readOnly value={invite.url} onFocus={(e) => e.target.select()} />
          <div className="invite-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy('link', message)}>
              <Icon name={copied === 'link' ? 'check' : 'copy'} size={18} /> {copied === 'link' ? t('cofre:copiada') : t('cofre:copiar-invitacion')}
            </button>
            {typeof navigator.share === 'function' && (
              <button type="button" className="btn btn-ghost" onClick={share}><Icon name="share" size={18} /> {t('cofre:compartir')}</button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => copy('code', invite.code)}>
              <Icon name={copied === 'code' ? 'check' : 'copy'} size={18} /> {copied === 'code' ? t('cofre:codigo-copiado') : t('cofre:copiar-codigo')}
            </button>
          </div>
          <p className="ob-info">
            <Icon name="shield" size={18} />
            <span>{t('cofre:para-usarla-tendra-que-crear-su-propia', { name })}</span>
          </p>
          <div className="invite-manage">
            {confirmNew ? (
              <>
                <p className="small">{t('cofre:el-enlace-y-el-codigo-de-ahora-dejaran')}</p>
                <button type="button" className="btn btn-ghost" onClick={generate} disabled={busy}>{t('cofre:si-generar-otra')}</button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmNew(false)}>{t('cofre:cancelar')}</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmNew(true)} disabled={busy}>
                  <Icon name="refresh" size={18} /> {t('cofre:generar-otra')}
                </button>
                <button type="button" className="btn btn-ghost danger" onClick={revoke} disabled={busy}>
                  <Icon name="x" size={18} /> {t('cofre:anular-invitacion')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
