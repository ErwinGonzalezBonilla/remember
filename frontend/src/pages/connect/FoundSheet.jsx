import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api/client'
import Icon from '../../components/Icon'
import { relationText, Avatar, ErrorBox, RELATIONS } from '../../components/ui'
import { t } from '../../i18n/index.js'

const MAX_MESSAGE = 120

/** Hoja "Perfil encontrado": quién es para mí, mensaje opcional y enviar la solicitud.
 *  No muestra si está activa ni su bio: la bio solo la ven las personas ya conectadas. */
export default function FoundSheet({ found, unlinked, requests, onClose, onSent }) {
  const first = found.full_name.split(' ')[0]
  const [relation, setRelation] = useState('')
  const [personId, setPersonId] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const outgoing = requests?.outgoing.find((r) => r.to_user.id === found.id)
  const incoming = requests?.incoming.find((r) => r.from_user.id === found.id)

  // Si ya la tienes guardada con un nombre parecido, la proponemos
  useEffect(() => {
    const match = unlinked.find((p) => p.name.toLowerCase().startsWith(first.toLowerCase()))
    setPersonId(match ? String(match.id) : '')
    setRelation(match ? match.relation : '')
  }, [found.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape cierra; la página de detrás no se desplaza mientras está abierta
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  async function send() {
    if (!relation) return setError(t('conectar:elige-quien-es-para-ti', { first }))
    setBusy(true); setError('')
    try {
      const req = await api('/api/connect/requests', {
        method: 'POST',
        body: {
          to_user_id: found.id, relation, person_id: personId ? Number(personId) : null,
          message: message.trim() || null,
        },
      })
      onSent(req)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="found-sheet" role="dialog" aria-modal="true" aria-labelledby="found-name" onClick={(e) => e.stopPropagation()}>
        <span className="sheet-handle" />
        <div className="found-head">
          <span className="found-badge"><Icon name="check" size={14} /> {t('conectar:perfil-encontrado')}</span>
          <button type="button" className="icon-btn found-close" onClick={onClose} aria-label={t('conectar:cerrar')}><Icon name="x" size={20} /></button>
        </div>

        <div className="found-profile">
          <div className="found-photo">
            <Avatar name={found.full_name} src={found.avatar_url} size={104} />
            <span className="found-check"><Icon name="check" size={14} /></span>
          </div>
          <h2 id="found-name">{found.full_name}</h2>
          {found.username && <span className="found-handle">@{found.username}</span>}
        </div>

        {outgoing ? (
          <div className="alert alert-ok">{t('conectar:ya-le-enviaste-una-solicitud-a-te', { first })}</div>
        ) : incoming ? (
          <>
            <div className="alert alert-ok">{t('conectar:ya-te-envio-una-solicitud-de-conexion', { first })}</div>
            <Link to={`/conectar/solicitud/${incoming.id}`} className="btn btn-coral btn-big">{t('conectar:ver-su-solicitud')}</Link>
          </>
        ) : (
          <>
            <div className="field">
              <label id="rel-label">{t('conectar:quien-es-para-ti', { first })}</label>
              <div className="chips" role="radiogroup" aria-labelledby="rel-label">
                {Object.entries(RELATIONS).map(([value, label]) => (
                  <button type="button" key={value} role="radio" aria-checked={relation === value}
                    className={`chip chip-coral ${relation === value ? 'active' : ''}`} onClick={() => { setRelation(value); setError('') }}>
                    {relation === value && <Icon name="check" size={14} />}{label}
                  </button>
                ))}
              </div>
            </div>

            {unlinked.length > 0 && (
              <div className="field">
                <label htmlFor="pp">{t('conectar:ya-la-tienes-guardada')}</label>
                <select id="pp" value={personId} onChange={(e) => setPersonId(e.target.value)}>
                  <option value="">{t('conectar:no-anadela-como-nueva')}</option>
                  {unlinked.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} · {relationText(p)} · {t('comun:n-recuerdos', { count: p.memory_count })}</option>
                  ))}
                </select>
                <small className="hint">{t('conectar:si-es-asi-lo-que-hayas-guardado-con')}</small>
              </div>
            )}

            <div className="field">
              <label htmlFor="msg" className="msg-label">
                <span>{t('conectar:mensaje-personalizado')} <small className="muted">{t('conectar:opcional')}</small></span>
                <small className="muted">{message.length}/{MAX_MESSAGE}</small>
              </label>
              <textarea id="msg" value={message} maxLength={MAX_MESSAGE} rows={2}
                onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE))}
                placeholder={t('conectar:escribe-una-dedicatoria-o-nota')} />
            </div>

            <div className="secure-note">
              <span className="secure-icon"><Icon name="lock" size={18} /></span>
              <span>
                <strong>{t('conectar:conexion-privada-y-segura')}</strong>
                <small>{t('conectar:se-enviara-una-invitacion-privada')}</small>
              </span>
            </div>

            <ErrorBox error={error} />

            <button type="button" className="btn btn-coral btn-big" onClick={send} disabled={busy}>
              <Icon name="users" size={20} /> {busy ? t('conectar:enviando') : t('conectar:enviar-solicitud-de-conexion')}
            </button>
          </>
        )}

        <button type="button" className="btn-text found-again" onClick={onClose}>{t('conectar:buscar-a-otra-persona')}</button>
      </div>
    </div>
  )
}
