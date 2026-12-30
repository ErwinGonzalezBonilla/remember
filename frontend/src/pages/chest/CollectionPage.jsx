import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, Spinner, TopBar } from '../../components/ui'
import { formatDate } from '../../dates'
import { useApi } from '../../hooks'
import { useChestPerson } from './ChestPages'
import { firstName } from './chestUtils'

/** Las categorías de la Colección, en el orden de la maqueta. */
export const CATEGORIES = [
  { id: 'musica', label: 'Música y dedicatorias', text: 'Canciones especiales para alguien importante.', icon: 'music' },
  { id: 'videos', label: 'Videos', text: 'Videos personales, educativos o inspiradores.', icon: 'video' },
  { id: 'aprendizaje', label: 'Aprendizaje', text: 'Enseñanzas, finanzas, consejos e ideas.', icon: 'book' },
  { id: 'otros', label: 'Otros', text: 'Cualquier enlace que quieras conservar.', icon: 'bookmark' },
]
const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]))

/** 252 → "4:12"; 3725 → "1:02:05". */
export function formatDuration(s) {
  if (!s) return ''
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

const normalize = (t = '') => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Miniatura del enlace (o el icono de su categoría si no tiene), con el ▶ y la duración. */
function Thumb({ item }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className={`col-thumb is-${item.provider}`} aria-hidden="true">
      {item.thumbnail_url && !broken
        ? <img src={item.thumbnail_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        : <Icon name={CATEGORY[item.category]?.icon || 'link'} size={30} />}
      {item.embed_url && <span className="col-play"><Icon name="play" size={16} filled /></span>}
      {item.duration > 0 && <span className="col-duration">{formatDuration(item.duration)}</span>}
    </span>
  )
}

/** El reproductor oficial del servicio (YouTube, Spotify, Vimeo, SoundCloud, Apple Music), dentro de la app. */
function PlayerSheet({ item, onClose }) {
  const tall = /\/(album|playlist|show)\//.test(item.embed_url) && item.provider !== 'youtube'
  return (
    <BottomSheet title={item.title} onClose={onClose}>
      <div className="col-player">
        <iframe className={`song-frame is-${item.provider} ${tall ? 'tall' : ''}`} src={item.embed_url}
          title={`${item.title} en ${item.source || 'su reproductor'}`}
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin" />
        {item.note && <p className="song-note">“{item.note}”</p>}
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="btn-text">
          <Icon name="share" size={16} /> Abrir en {item.source || 'su web'}
        </a>
      </div>
    </BottomSheet>
  )
}

function open(item, setPlaying) {
  if (item.embed_url) setPlaying(item)
  else window.open(item.url, '_blank', 'noopener,noreferrer')
}

/** "Agregar un enlace" (o editar uno tuyo): al pegar la URL se rellenan solos el título, la miniatura y la fuente. */
function LinkSheet({ id, name, item, onSaved, onClose }) {
  const editing = Boolean(item)
  const [url, setUrl] = useState(item?.url || '')
  const [preview, setPreview] = useState(item || null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [title, setTitle] = useState(item?.title || '')
  const [category, setCategory] = useState(item?.category || '')
  const [note, setNote] = useState(item?.note || '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const touched = useRef({ title: editing, category: editing })

  useEffect(() => {
    if (editing) return undefined
    const value = url.trim()
    if (!/^https?:\/\/\S+\.\S+/i.test(value)) { setPreview(null); return undefined }
    let alive = true
    const t = setTimeout(async () => {
      setLoadingPreview(true)
      setError('')
      try {
        const p = await api('/api/collection/preview', { method: 'POST', body: { url: value }, invalidate: false })
        if (!alive) return
        setPreview(p)
        if (!touched.current.title) setTitle(p.found ? p.title : '')
        if (!touched.current.category) setCategory(p.category)
      } catch (e) {
        if (!alive) return
        setPreview(null)
        if (e.status === 429) setError(e.message)   // "Espera un poco antes de añadir más enlaces…"
      } finally { if (alive) setLoadingPreview(false) }
    }, 450)
    return () => { alive = false; clearTimeout(t) }
  }, [url, editing])

  async function save(e) {
    e.preventDefault()
    if (!editing && !/^https?:\/\//i.test(url.trim())) return setError('Pega un enlace que empiece por http:// o https://')
    if (!category) return setError('Elige una categoría.')
    setBusy(true); setError('')
    try {
      const body = { title: title.trim() || null, category, note: note.trim() || null }
      const saved = editing
        ? await api(`/api/collection/${item.id}`, { method: 'PATCH', body: { ...body, title: title.trim() || item.title } })
        : await api(`/api/people/${id}/collection`, { method: 'POST', body: { ...body, url: url.trim() } })
      onSaved(saved)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <BottomSheet title={editing ? 'Editar enlace' : 'Agregar un enlace'} onClose={onClose}>
      <form className="col-form" onSubmit={save}>
        {!editing && (
          <Field label="Enlace" htmlFor="col-url" hint="Cópialo desde «Compartir» en YouTube, Spotify o cualquier web.">
            <input id="col-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} required
              placeholder="https://…" autoComplete="off" autoFocus />
          </Field>
        )}
        {loadingPreview && <Spinner label="Buscando la vista previa…" />}
        {preview && !loadingPreview && (
          <div className="col-preview">
            <Thumb item={{ ...preview, category: category || preview.category }} />
            <span className="col-preview-text">
              <strong>{title || preview.title}</strong>
              <small>{preview.source}{preview.found === false && ' · sin vista previa: se guardará con el enlace'}</small>
            </span>
          </div>
        )}
        <Field label="Título" htmlFor="col-title" hint={editing ? null : 'Se rellena solo; puedes cambiarlo.'}>
          <input id="col-title" value={title} maxLength={160} placeholder="Nuestra canción"
            onChange={(e) => { touched.current.title = true; setTitle(e.target.value) }} />
        </Field>
        <fieldset className="col-cats">
          <legend className="field-label">Categoría</legend>
          {CATEGORIES.map((c) => (
            <label key={c.id} className={`col-cat-chip ${category === c.id ? 'on' : ''}`}>
              <input type="radio" name="col-cat" value={c.id} checked={category === c.id} className="sr-only"
                onChange={() => { touched.current.category = true; setCategory(c.id) }} />
              <Icon name={c.icon} size={18} /> {c.label}
            </label>
          ))}
        </fieldset>
        <Field label="Dedicatoria o nota (opcional)" htmlFor="col-note">
          <textarea id="col-note" rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)}
            placeholder={`Para ${name}: la que cantábamos en el coche`} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn btn-coral" disabled={busy || loadingPreview}>
          {busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar en la colección'}
        </button>
      </form>
    </BottomSheet>
  )
}

/** El menú ⋯ de un enlace: Abrir y, si es tuyo, Editar y Eliminar. */
function ItemMenu({ item, onOpen, onEdit, onDelete, onClose }) {
  return (
    <BottomSheet title={item.title} onClose={onClose}>
      <div className="col-menu">
        <button type="button" className="col-menu-btn" onClick={onOpen}>
          <Icon name={item.embed_url ? 'play' : 'share'} size={20} /> {item.embed_url ? 'Abrir aquí' : 'Abrir en otra pestaña'}
        </button>
        {item.mine ? (
          <>
            <button type="button" className="col-menu-btn" onClick={onEdit}><Icon name="edit" size={20} /> Editar</button>
            <button type="button" className="col-menu-btn danger" onClick={onDelete}><Icon name="trash" size={20} /> Eliminar</button>
          </>
        ) : (
          <p className="muted col-menu-note">Lo añadió {firstName(item.author_name)}: solo quien lo añadió puede editarlo o eliminarlo.</p>
        )}
      </div>
    </BottomSheet>
  )
}

/** Colección del cofre: canciones, videos y enlaces que queréis conservar y compartir. */
export default function CollectionPage() {
  const { id, name, gate } = useChestPerson()
  const { data: items, setData, error } = useApi(`/api/people/${id}/collection`)
  const [category, setCategory] = useState('')
  const [order, setOrder] = useState('recent')
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [sheet, setSheet] = useState(null)      // { kind: 'add' | 'edit' | 'menu', item? }
  const [playing, setPlaying] = useState(null)
  const [err, setErr] = useState('')

  const counts = useMemo(() => {
    const c = Object.fromEntries(CATEGORIES.map((x) => [x.id, 0]))
    items?.forEach((i) => { c[i.category] = (c[i.category] || 0) + 1 })
    return c
  }, [items])

  const shown = useMemo(() => {
    if (!items) return []
    const q = normalize(query.trim())
    const list = items.filter((i) => (!category || i.category === category)
      && (!q || normalize([i.title, i.source, i.artist, i.note, i.description].filter(Boolean).join(' ')).includes(q)))
    return order === 'old' ? [...list].reverse() : list
  }, [items, category, query, order])

  if (gate) return gate

  async function remove(item) {
    setSheet(null)
    if (!confirm(`¿Eliminar «${item.title}» de vuestra colección?`)) return
    try {
      await api(`/api/collection/${item.id}`, { method: 'DELETE' })
      setData((list) => list.filter((x) => x.id !== item.id))
    } catch (e) { setErr(e.message) }
  }

  const filtering = category || query.trim()
  const heading = category ? CATEGORY[category].label : query.trim() ? 'Resultados' : order === 'old' ? 'Más antiguos' : 'Recientes'

  return (
    <AppShell>
      <TopBar title="Colección" deco logo />
      <div className="col-page">
        <header className="col-hero">
          <span className="col-hero-icon"><Icon name="bookmark" size={34} /></span>
          <div>
            <h2>Colección</h2>
            <p>Guarda canciones, videos e ideas que quieras conservar y compartir con {name}.</p>
          </div>
        </header>

        <button type="button" className="col-add" onClick={() => setSheet({ kind: 'add' })}>
          <Icon name="link" size={22} /> <span>Agregar un enlace</span> <Icon name="chevron" size={20} />
        </button>

        <div className="col-filters">
          <label className="col-select">
            <span className="sr-only">Categoría</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas las categorías</option>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <Icon name="down" size={16} />
          </label>
          <button type="button" className="col-order" onClick={() => setOrder((o) => (o === 'old' ? 'recent' : 'old'))}
            aria-label={`Orden: ${order === 'old' ? 'más antiguos primero' : 'recientes primero'}. Toca para cambiarlo`}>
            {order === 'old' ? 'Más antiguos' : 'Recientes'} <Icon name="down" size={16} className={order === 'old' ? 'flip' : ''} />
          </button>
          <button type="button" className={`col-search-btn ${searching ? 'on' : ''}`} aria-expanded={searching}
            aria-label={searching ? 'Cerrar el buscador' : 'Buscar en la colección'}
            onClick={() => { setSearching((s) => !s); setQuery('') }}>
            <Icon name={searching ? 'x' : 'search'} size={20} />
          </button>
        </div>
        {searching && (
          <input type="search" className="col-search" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
            placeholder="Busca por título, fuente o nota" aria-label="Buscar en la colección" />
        )}

        <ErrorBox error={error || err} />
        {!items && !error && <Spinner />}

        {items && !filtering && (
          <ul className="col-cats-list">
            {CATEGORIES.map((c) => (
              <li key={c.id}>
                <button type="button" className="col-cat-card" onClick={() => setCategory(c.id)}>
                  <span className="col-cat-icon"><Icon name={c.icon} size={26} /></span>
                  <span className="col-cat-text"><strong>{c.label}</strong><small>{c.text}</small></span>
                  <span className="col-count" aria-label={`${counts[c.id]} enlaces`}>{counts[c.id]}</span>
                  <Icon name="chevron" size={20} className="col-chevron" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {items && (
          <section aria-labelledby="col-list-title" className="col-section">
            <div className="row-between">
              <h2 id="col-list-title" className="col-h2">{heading}</h2>
              {category && <button type="button" className="btn-text" onClick={() => setCategory('')}>Ver todas</button>}
            </div>
            {!shown.length ? (
              <p className="muted col-empty">
                {items.length ? 'No hay nada que coincida.' : `Aún no habéis guardado nada. Empieza por la canción que os une a ${name}.`}
              </p>
            ) : (
              <ul className="col-list">
                {shown.map((i) => (
                  <li key={i.id} className="col-item">
                    <button type="button" className="col-item-main" onClick={() => open(i, setPlaying)}
                      aria-label={`${i.embed_url ? 'Reproducir' : 'Abrir'} «${i.title}»${i.source ? ` en ${i.source}` : ''}`}>
                      <Thumb item={i} />
                      <span className="col-item-text">
                        <strong>{i.title}</strong>
                        <span className={`col-source is-${i.provider}`}>
                          <span className="col-source-dot" aria-hidden="true" />{[i.source, i.artist].filter(Boolean).join(' · ')}
                        </span>
                        {(i.note || i.description) && (
                          <span className="col-desc">{i.note || i.description}{i.note && <Icon name="heart" size={14} className="col-heart" />}</span>
                        )}
                        <small className="col-date">
                          <Icon name="calendar" size={14} /> {formatDate(i.created_at)}{!i.mine && ` · lo añadió ${firstName(i.author_name)}`}
                        </small>
                      </span>
                    </button>
                    <button type="button" className="icon-btn col-more" aria-label={`Opciones de «${i.title}»`}
                      onClick={() => setSheet({ kind: 'menu', item: i })}>
                      <Icon name="more" size={20} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {sheet?.kind === 'menu' && (
        <ItemMenu item={sheet.item} onClose={() => setSheet(null)}
          onOpen={() => { setSheet(null); open(sheet.item, setPlaying) }}
          onEdit={() => setSheet({ kind: 'edit', item: sheet.item })} onDelete={() => remove(sheet.item)} />
      )}
      {(sheet?.kind === 'add' || sheet?.kind === 'edit') && (
        <LinkSheet id={id} name={name} item={sheet.item} onClose={() => setSheet(null)}
          onSaved={(saved) => {
            setData((list) => (sheet.kind === 'edit' ? list.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...(list || [])]))
            setSheet(null)
          }} />
      )}
      {playing && <PlayerSheet item={playing} onClose={() => setPlaying(null)} />}
    </AppShell>
  )
}
