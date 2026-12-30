import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { AppShell, Avatar, ErrorBox, Field, RELATIONS, TopBar } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../hooks'
import FoundSheet from './FoundSheet'
import QrScan from './QrScan'
import { t } from '../../i18n/index.js'

const PETROL = '#00777B' // = --petrol (el SVG del QR no admite variables CSS)

/** Vincular por QR: enseñar mi código o escanear el de otra persona. Como alternativa,
 *  buscarla por su @usuario o correo. Después se le envía una solicitud de conexión. */
export default function ConnectPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const { data: people } = useApi('/api/people')
  const { data: requests, setData: setRequests } = useApi('/api/connect/requests')
  const [tab, setTab] = useState('mine') // mine | scan
  const [scanKey, setScanKey] = useState(0)
  const [showSearch, setShowSearch] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(false)
  const [shared, setShared] = useState('')

  const unlinked = (people || []).filter((p) => !p.is_linked && !p.is_minor)   // un cofre de menor solo se abre con su invitación
  const myLink = user.username ? `${window.location.origin}/c/${user.username}` : ''

  /** Busca a alguien (por @usuario o correo) y abre su perfil para enviarle la solicitud. */
  async function openProfile(term) {
    setError(''); setFound(null); setSent(null)
    setBusy(true)
    try {
      setFound(await api(`/api/connect/lookup?q=${encodeURIComponent(term)}`))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  // Enlace del QR (/c/<usuario> → /conectar?u=<usuario>): abre directamente su perfil
  const linked = params.get('u')
  useEffect(() => {
    if (!linked || !people) return
    setParams({}, { replace: true })
    openProfile(`@${linked}`)
  }, [linked, people]) // eslint-disable-line react-hooks/exhaustive-deps

  function search(e) {
    e.preventDefault()
    const term = q.trim()
    if (term.length < 3) return setError(t('conectar:escribe-su-usuario-o-su-correo'))
    openProfile(term)
  }

  function startScan() {
    setError(''); setSent(null)
    setTab('scan')
    setScanKey((k) => k + 1)
  }

  function openSearch() {
    setShowSearch(true)
    setTab('mine') // apaga la cámara
    setTimeout(() => document.getElementById('q')?.focus(), 50)
  }

  function onSent(req) {
    setSent(req)
    setFound(null); setQ('')
    setRequests((r) => r && { ...r, outgoing: [req, ...r.outgoing] })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Cerrar la hoja ("Buscar a otra persona"): si veníamos de la cámara, vuelve a escanear
  const closeSheet = useCallback(() => {
    setFound(null)
    if (tab === 'scan') setScanKey((k) => k + 1)
  }, [tab])

  async function cancel(id) {
    try {
      await api(`/api/connect/requests/${id}`, { method: 'DELETE' })
      setRequests((r) => ({ ...r, outgoing: r.outgoing.filter((x) => x.id !== id) }))
    } catch (err) {
      setError(err.message)
    }
  }

  async function shareMine() {
    const text = t('conectar:conecta-conmigo-en-rehomi-para')
    if (navigator.share) {
      try {
        await navigator.share({ title: 'REHOMI', text, url: myLink })
        return
      } catch (err) {
        if (err?.name === 'AbortError') return // la persona cerró el menú de compartir
      }
    }
    try {
      await navigator.clipboard.writeText(myLink)
      setShared(t('conectar:enlace-copiado'))
    } catch {
      setShared(myLink) // sin portapapeles: al menos que pueda verlo y copiarlo a mano
    }
    setTimeout(() => setShared(''), 2500)
  }

  return (
    <AppShell>
      <TopBar title={t('conectar:vincular-por-qr')} />

      <div className="qr-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'scan'} className={tab === 'scan' ? 'on' : ''}
          onClick={() => (tab === 'scan' ? null : startScan())}>
          <Icon name="scan" size={20} /> {t('conectar:escanear-qr')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''}
          onClick={() => setTab('mine')}>
          <Icon name="qr" size={20} /> {t('conectar:mi-codigo-qr')}
        </button>
      </div>

      {sent && (
        <div className="alert alert-ok">
          {t('conectar:solicitud-enviada-a-cuando-la-acepte', { name: sent.to_user.full_name })}
        </div>
      )}

      {tab === 'mine' ? (
        user.username ? (
          <section className="my-qr">
            <div className="qr-code">
              <QRCodeSVG value={myLink} size={232} level="H" fgColor={PETROL} bgColor="transparent" marginSize={0}
                title={t('conectar:codigo-qr-de', { username: user.username })}
                imageSettings={{ src: '/icon-192.png?v=20261230', height: 52, width: 52, excavate: true }} />
            </div>
            <p className="muted center">{t('conectar:muestra-este-codigo-o-compartelo-con')}</p>
            <strong className="handle">@{user.username}</strong>
            <button type="button" className="btn btn-ghost" onClick={shareMine}>
              <Icon name={shared ? 'check' : 'share'} size={18} /> {shared || t('conectar:compartir-mi-codigo')}
            </button>
          </section>
        ) : (
          <Link to="/perfil" className="card no-handle">
            <span className="create-icon"><Icon name="qr" size={22} /></span>
            <span className="row-text">
              <strong>{t('conectar:elige-tu-usuario-para-tener-tu-codigo')}</strong>
              <small className="muted">{t('conectar:con-el-tus-personas-podran-escanearte')}</small>
            </span>
            <Icon name="chevron" size={18} />
          </Link>
        )
      ) : (
        <QrScan runKey={scanKey} onHandle={(h) => openProfile(`@${h}`)} onSearch={openSearch} />
      )}

      <button type="button" className="btn btn-coral btn-big" onClick={startScan}>
        <Icon name="scan" size={24} /> {t('conectar:escanear-qr')}
      </button>

      {!showSearch && <ErrorBox error={error} />}

      <div className="heart-sep" aria-hidden="true"><Icon name="heart" size={16} /></div>

      <button type="button" className="search-toggle" aria-expanded={showSearch} onClick={() => (showSearch ? setShowSearch(false) : openSearch())}>
        <Icon name="user" size={26} />
        <span>{t('conectar:buscar-por-usuario-o-correo')}</span>
        <Icon name="chevron" size={20} className={showSearch ? 'rot' : ''} />
      </button>

      {showSearch && (
        <>
          <form onSubmit={search} className="stack">
            <Field label={t('conectar:busca-a-alguien-por-su-usuario-o-su')} htmlFor="q">
              <div className="search-row">
                <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('conectar:ejemplo-usuario-o-correo')}
                  autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                <button className="btn btn-primary" disabled={busy}>{t('conectar:buscar')}</button>
              </div>
            </Field>
            <small className="hint">{t('conectar:solo-encontraras-a-alguien-si-escribes')}</small>
          </form>
          <ErrorBox error={error} />
        </>
      )}

      {found && (
        <FoundSheet key={found.id} found={found} unlinked={unlinked} requests={requests} onClose={closeSheet} onSent={onSent} />
      )}

      {requests?.outgoing.length > 0 && (
        <>
          <h2 className="small-title">{t('conectar:esperando-respuesta')}</h2>
          <div className="card list">
            {requests.outgoing.map((r) => (
              <div key={r.id} className="member-row">
                <Avatar name={r.to_user.full_name} src={r.to_user.avatar_url} size={40} />
                <span className="row-text">
                  <strong>{r.to_user.full_name}</strong>
                  <small>{t('conectar:pendiente', { relation: RELATIONS[r.relation] })}</small>
                </span>
                <button className="btn-text danger" onClick={() => cancel(r.id)}>{t('conectar:cancelar')}</button>
              </div>
            ))}
          </div>
        </>
      )}
    </AppShell>
  )
}
