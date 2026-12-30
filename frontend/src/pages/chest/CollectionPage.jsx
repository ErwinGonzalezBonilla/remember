import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api/client'
import BottomSheet from '../../components/BottomSheet'
import Icon from '../../components/Icon'
import { AppShell, ErrorBox, Field, Spinner, TopBar } from '../../components/ui'
import { formatDate } from '../../dates'
import { useApi } from '../../hooks'
import { useChestPerson } from './ChestPages'
import { firstName } from './chestUtils'
import { t } from '../../i18n/index.js'

/** Las categorías de la Colección, en el orden de la maqueta. */
export const CATEGORIES = [
  { id: 'musica', get label() { return t('coleccion:musica-y-dedicatorias') }, get text() { return t('coleccion:canciones-especiales-para-alguien') }, icon: 'music' },
  { id: 'videos', get label() { return t('coleccion:videos') }, get text() { return t('coleccion:videos-personales-educativos-o') }, icon: 'video' },
  { id: 'aprendizaje', get label() { return t('coleccion:aprendizaje') }, get text() { return t('coleccion:ensenanzas-finanzas-consejos-e-ideas') }, icon: 'book' },
  { id: 'otros', get label() { return t('coleccion:otros') }, get text() { return t('coleccion:cualquier-enlace-que-quieras-conservar') }, icon: 'bookmark' },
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
          title={item.source ? t('coleccion:en-fuente', { title: item.title, source: item.source }) : item.title}
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin" />
        {item.note && <p className="song-note">“{item.note}”</p>}
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="btn-text">
          <Icon name="share" size={16} /> {item.source ? t('coleccion:abrir-en', { source: item.source }) : t('coleccion:abrir-en-su-web')}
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
    if (!editing && !/^https?:\/\//i.test(url.trim())) return setError(t('coleccion:pega-un-enlace-que-empiece-por-http-o'))
    if (!category) return setError(t('coleccion:elige-una-categoria'))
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
    <BottomSheet title={editing ? t('coleccion:editar-enlace') : t('coleccion:agregar-un-enlace')} onClose={onClose}>
      <form className="col-form" onSubmit={save}>
        {!editing && (
          <Field label={t('coleccion:enlace')} htmlFor="col-url" hint={t('coleccion:copialo-desde-compartir-en-youtube')}>
            <input id="col-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} required
              placeholder="https://…" autoComplete="off" autoFocus />
          </Field>
        )}
        {loadingPreview && <Spinner label={t('coleccion:buscando-la-vista-previa')} />}
        {preview && !loadingPreview && (
          <div className="col-preview">
            <Thumb item={{ ...preview, category: category || preview.category }} />
            <span className="col-preview-text">
              <strong>{title || preview.title}</strong>
              <small>{preview.source}{preview.found === false && ` · ${t('coleccion:sin-vista-previa-se-guardara-con-el')}`}</small>
            </span>
          </div>
        )}
        <Field label={t('coleccion:titulo')} htmlFor="col-title" hint={editing ? null : t('coleccion:se-rellena-solo-puedes-cambiarlo')}>
          <input id="col-title" value={title} maxLength={160} placeholder={t('coleccion:nuestra-cancion')}
            onChange={(e) => { touched.current.title = true; setTitle(e.target.value) }} />
        </Field>
        <fieldset className="col-cats">
          <legend className="field-label">{t('coleccion:categoria')}</legend>
          {CATEGORIES.map((c) => (
            <label key={c.id} className={`col-cat-chip ${category === c.id ? 'on' : ''}`}>
              <input type="radio" name="col-cat" value={c.id} checked={category === c.id} className="sr-only"
                onChange={() => { touched.current.category = true; setCategory(c.id) }} />
              <Icon name={c.icon} size={18} /> {c.label}
            </label>
          ))}
        </fieldset>
        <Field label={t('coleccion:dedicatoria-o-nota-opcional')} htmlFor="col-note">
          <textarea id="col-note" rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)}
            placeholder={t('coleccion:para-la-que-cantabamos-en-el-coche', { name })} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn btn-coral" disabled={busy || loadingPreview}>
          {busy ? t('coleccion:guardando') : editing ? t('coleccion:guardar-cambios') : t('coleccion:guardar-en-la-coleccion')}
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
          <Icon name={item.embed_url ? 'play' : 'share'} size={20} /> {item.embed_url ? t('coleccion:abrir-aqui') : t('coleccion:abrir-en-otra-pestana')}
        </button>
        {item.mine ? (
          <>
            <button type="button" className="col-menu-btn" onClick={onEdit}><Icon name="edit" size={20} /> {t('coleccion:editar')}</button>
            <button type="button" className="col-menu-btn danger" onClick={onDelete}><Icon name="trash" size={20} /> {t('coleccion:eliminar')}</button>
          </>
        ) : (
          <p className="muted col-menu-note">{t('coleccion:lo-anadio-solo-quien-lo-anadio-puede', { name: firstName(item.author_name) })}</p>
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
    if (!confirm(t('coleccion:eliminar-de-vuestra-coleccion', { title: item.title }))) return
    try {
      await api(`/api/collection/${item.id}`, { method: 'DELETE' })
      setData((list) => list.filter((x) => x.id !== item.id))
    } catch (e) { setErr(e.message) }
  }

  const filtering = category || query.trim()
  const heading = category ? CATEGORY[category].label : query.trim() ? t('coleccion:resultados') : order === 'old' ? t('coleccion:mas-antiguos') : t('coleccion:recientes')

  return (
    <AppShell>
      <TopBar title={t('coleccion:coleccion')} deco logo />
      <div className="col-page">
        <header className="col-hero">
          <span className="col-hero-icon"><Icon name="bookmark" size={34} /></span>
          <div>
            <h2>{t('coleccion:coleccion')}</h2>
            <p>{t('coleccion:guarda-canciones-videos-e-ideas-que', { name })}</p>
          </div>
        </header>

        <button type="button" className="col-add" onClick={() => setSheet({ kind: 'add' })}>
          <Icon name="link" size={22} /> <span>{t('coleccion:agregar-un-enlace')}</span> <Icon name="chevron" size={20} />
        </button>

        <div className="col-filters">
          <label className="col-select">
            <span className="sr-only">{t('coleccion:categoria')}</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">{t('coleccion:todas-las-categorias')}</option>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <Icon name="down" size={16} />
          </label>
          <button type="button" className="col-order" onClick={() => setOrder((o) => (o === 'old' ? 'recent' : 'old'))}
            aria-label={order === 'old' ? t('coleccion:orden-mas-antiguos-primero-toca-para') : t('coleccion:orden-recientes-primero-toca-para')}>
            {order === 'old' ? t('coleccion:mas-antiguos') : t('coleccion:recientes')} <Icon name="down" size={16} className={order === 'old' ? 'flip' : ''} />
          </button>
          <button type="button" className={`col-search-btn ${searching ? 'on' : ''}`} aria-expanded={searching}
            aria-label={searching ? t('coleccion:cerrar-el-buscador') : t('coleccion:buscar-en-la-coleccion')}
            onClick={() => { setSearching((s) => !s); setQuery('') }}>
            <Icon name={searching ? 'x' : 'search'} size={20} />
          </button>
        </div>
        {searching && (
          <input type="search" className="col-search" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
            placeholder={t('coleccion:busca-por-titulo-fuente-o-nota')} aria-label={t('coleccion:buscar-en-la-coleccion')} />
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
                  <span className="col-count" aria-label={t('coleccion:n-enlaces', { count: counts[c.id] })}>{counts[c.id]}</span>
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
              {category && <button type="button" className="btn-text" onClick={() => setCategory('')}>{t('coleccion:ver-todas')}</button>}
            </div>
            {!shown.length ? (
              <p className="muted col-empty">
                {items.length ? t('coleccion:no-hay-nada-que-coincida') : t('coleccion:aun-no-habeis-guardado-nada-empieza', { name })}
              </p>
            ) : (
              <ul className="col-list">
                {shown.map((i) => (
                  <li key={i.id} className="col-item">
                    <button type="button" className="col-item-main" onClick={() => open(i, setPlaying)}
                      aria-label={t(i.embed_url ? (i.source ? 'coleccion:reproducir-en' : 'coleccion:reproducir') : (i.source ? 'coleccion:abrir-titulo-en' : 'coleccion:abrir-titulo'), { title: i.title, source: i.source })}>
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
                          <Icon name="calendar" size={14} /> {formatDate(i.created_at)}{!i.mine && <> · {t('coleccion:lo-anadio', { name: firstName(i.author_name) })}</>}
                        </small>
                      </span>
                    </button>
                    <button type="button" className="icon-btn col-more" aria-label={t('coleccion:opciones-de', { title: i.title })}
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
