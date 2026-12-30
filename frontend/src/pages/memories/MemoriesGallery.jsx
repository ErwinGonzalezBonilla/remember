import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Icon from '../../components/Icon'
import { AppShell, Avatar, EmptyState, ErrorBox, Spinner, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { MemoryCard, MemoryRow } from './MemoryCard'
import { t } from '../../i18n/index.js'

const KINDS = [
  { value: '', get label() { return t('recuerdos:todos') } }, { value: 'photo', get label() { return t('recuerdos:fotos') } }, { value: 'video', get label() { return t('recuerdos:videos') } },
  { value: 'audio', get label() { return t('recuerdos:notas-de-voz') } },   // las notas escritas salen en "Todos"
]

/** true cuando el elemento (sticky bajo la barra de arriba) ya está pegado arriba. */
function useStuck(ref) {
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const top = parseFloat(getComputedStyle(el).top) || 0
    const onScroll = () => setStuck(window.scrollY > 0 && el.getBoundingClientRect().top <= top + 0.5)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll) }
  }, [ref])
  return stuck
}

/** Todos tus recuerdos: "Fotos, Videos y Notas" o "Tus conexiones" (por persona), con filtro por tipo.
 *  Lo elegido vive en la URL (?vista=conexiones&persona=3&tipo=photo&modo=lista) para que al volver
 *  atrás desde un recuerdo siga igual. */
export default function MemoriesGallery() {
  const [params, setParams] = useSearchParams()
  const connections = params.get('vista') === 'conexiones'
  const who = connections ? params.get('persona') || '' : '' // '' todas · 'none' solo para mí · id
  const kind = KINDS.some((k) => k.value === params.get('tipo')) ? params.get('tipo') : ''
  const view = params.get('modo') === 'lista' ? 'list' : 'grid'
  const { data: people } = useApi(connections ? '/api/people' : null)
  const kindsRef = useRef(null)
  const kindsStuck = useStuck(kindsRef)

  function update(changes) {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    setParams(next, { replace: true })
  }

  const query = new URLSearchParams()
  if (kind) query.set('kind', kind)
  if (who === 'none') query.set('untagged', 'true')
  else if (who) query.set('person_id', who)
  else if (connections) query.set('tagged', 'true')   // sin los que son solo para ti
  const { data: memories, setData, loading, error } = useApi(`/api/memories?${query}`)
  const replace = (m) => setData((list) => list && list.map((x) => (x.id === m.id ? m : x)))

  return (
    <AppShell>
      <TopBar
        title={t('recuerdos:tus-recuerdos')}
        right={
          <button className="icon-btn" onClick={() => update({ modo: view === 'grid' ? 'lista' : '' })}
            aria-label={view === 'grid' ? t('recuerdos:ver-en-lista') : t('recuerdos:ver-en-cuadricula')}>
            <Icon name={view === 'grid' ? 'list' : 'grid'} />
          </button>
        }
      />

      <div className="gallery-tabs" role="tablist" aria-label={t('recuerdos:que-recuerdos-ver')}>
        <button type="button" role="tab" aria-selected={connections} className={connections ? 'on' : ''}
          onClick={() => update({ vista: 'conexiones' })}>
          <Icon name="users" size={22} /> {t('recuerdos:tus-conexiones')}
        </button>
        <button type="button" role="tab" aria-selected={!connections} className={!connections ? 'on' : ''}
          onClick={() => update({ vista: '', persona: '' })}>
          <Icon name="image" size={22} /> {t('recuerdos:fotos-videos-y-notas')}
        </button>
      </div>

      {connections && (
        <div className="conn-strip" aria-label={t('recuerdos:filtrar-por-persona')}>
          {people?.map((p) => {
            const on = who === String(p.id)
            return (
              <button type="button" key={p.id} className={`conn-item ${on ? 'on' : ''}`} aria-pressed={on}
                onClick={() => update({ persona: on ? '' : String(p.id) })}>
                <Avatar name={p.name} src={p.photo_url} size={58} />
                <span>{p.name.split(' ')[0]}</span>
              </button>
            )
          })}
          <button type="button" className={`conn-item ${who === 'none' ? 'on' : ''}`} aria-pressed={who === 'none'}
            onClick={() => update({ persona: who === 'none' ? '' : 'none' })}>
            <span className="conn-me"><Icon name="lock" size={24} /></span>
            <span>{t('recuerdos:solo-para-mi')}</span>
          </button>
        </div>
      )}

      <div ref={kindsRef} className={`chips scroll gallery-kinds ${kindsStuck ? 'glass' : ''}`} role="tablist" aria-label={t('recuerdos:filtrar-por-tipo')}>
        {KINDS.map((k) => (
          <button key={k.value} role="tab" aria-selected={kind === k.value}
            className={`chip ${kind === k.value ? 'active' : ''}`} onClick={() => update({ tipo: k.value })}>{k.label}</button>
        ))}
      </div>

      <ErrorBox error={error} />
      {loading && !memories && <Spinner />}
      {memories && !memories.length && (
        <EmptyState icon="archive" title={t('recuerdos:nada-por-aqui-todavia')}
          text={who === 'none' ? t('recuerdos:los-recuerdos-que-guardas-sin-elegir-a') : undefined}
          action={<Link to={`/recuerdos/nuevo${who && who !== 'none' ? `?persona=${who}` : ''}`} className="btn btn-primary">{t('recuerdos:guardar-un-recuerdo')}</Link>} />
      )}
      {memories?.length > 0 && (view === 'grid'
        ? <div className="gallery">{memories.map((m) => <MemoryCard key={m.id} memory={m} onChange={replace} />)}</div>
        : <div className="stack-sm">{memories.map((m) => <MemoryRow key={m.id} memory={m} onChange={replace} />)}</div>
      )}
    </AppShell>
  )
}
