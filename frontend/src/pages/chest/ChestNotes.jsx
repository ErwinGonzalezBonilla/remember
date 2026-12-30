import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { Notebook } from '../../components/Illustrations'
import { AppShell, EmptyState, ErrorBox, Spinner, formatDate } from '../../components/ui'
import { useApi } from '../../hooks'
import { MemoryThumb } from '../memories/MemoryCard'
import { useChestPerson } from './ChestPages'
import { ChestBar, DateBlock, Fold, PeriodSwitch, TwoTabs, groupByPeriod, usePeriod } from './chestKit'
import { memoryDate } from './chestUtils'
import { t } from '../../i18n/index.js'

const PREVIEW = 110
const preview = (t = '') => (t.length > PREVIEW ? `${t.slice(0, PREVIEW).trimEnd()}…` : t)

/** Una entrada del diario: el día en un bloque, el título, las primeras líneas y la foto si la tiene. */
function DiaryEntry({ m }) {
  const d = memoryDate(m)
  const hasThumb = m.media_url && (m.kind === 'photo' || m.poster_url)
  return (
    <Link to={`/recuerdo/${m.id}`} className="diary-entry" aria-label={`${m.title}, ${formatDate(d)}`}>
      <DateBlock date={d} />
      <span className="diary-text">
        <strong>{m.title}</strong>
        {m.description && <small>{preview(m.description)}</small>}
      </span>
      {hasThumb && <span className="diary-thumb"><MemoryThumb memory={m} asDiv /></span>}
      <Icon name="chevron" size={20} className="diary-chev" />
    </Link>
  )
}

/**
 * Cartas (el mensaje de las cápsulas que se pueden leer: las tuyas y las suyas ya abiertas) y notas
 * (las ideas escritas que compartís). Cada una con su fecha.
 */
function lettersAndNotes(capsules, ideas) {
  const letters = capsules ? [...capsules.sent, ...capsules.received].filter((c) => c.message && !c.locked).map((c) => ({
    key: `c${c.id}`, to: `/capsula/${c.id}`, icon: 'mail', tone: c.is_author ? 'tone-coral' : 'tone-teal', title: c.title,
    date: new Date(c.status === 'open' ? c.open_at : c.sealed_at || c.created_at),
    meta: c.status === 'draft' ? t('cofre:borrador-de-capsula') : c.status === 'sealed' ? t('cofre:capsula-sellada') : t('cofre:carta-de-una-capsula'),
  })) : []
  const notes = ideas ? ideas.filter((i) => i.text).map((i) => ({
    key: `i${i.id}`, to: `/idea/${i.id}`, icon: 'note', tone: 'tone-lavender',
    title: i.text.split('\n')[0].slice(0, 80), date: new Date(i.shared_at || i.created_at),
    meta: i.mine ? t('cofre:nota-compartida') : t('cofre:nota-de', { name: i.author_name.split(' ')[0] }),
  })) : []
  return [...letters, ...notes]
}

function LetterRow({ l }) {
  return (
    <Link to={l.to} className="letter-row">
      <span className={`letter-icon ${l.tone}`} aria-hidden="true"><Icon name={l.icon} size={24} /></span>
      <span className="letter-text">
        <strong>{l.title}</strong>
        <small><Icon name="calendar" size={14} /> {formatDate(l.date)} · {l.meta}</small>
      </span>
      <Icon name="chevron" size={20} className="diary-chev" />
    </Link>
  )
}

/** "Notas con {nombre}": el Diario (recuerdos de texto) y Cartas y notas. */
export function ChestNotes() {
  const { id, name, gate } = useChestPerson()
  const [tab, setTab] = useState('diary')
  const [period, setPeriod] = usePeriod()
  const { data: diary, error: diaryError } = useApi(`/api/memories?person_id=${id}&kind=text`)
  const { data: capsules, error: capError } = useApi(tab === 'letters' ? `/api/capsules?person_id=${id}` : null)
  const { data: ideas, error: ideaError } = useApi(tab === 'letters' ? `/api/people/${id}/ideas` : null)
  if (gate) return gate

  const isDiary = tab === 'diary'
  const createTo = isDiary ? `/recuerdos/nuevo?persona=${id}&tipo=text` : `/capsulas/nueva?persona=${id}`
  const letters = lettersAndNotes(capsules, ideas)
  const letterGroups = groupByPeriod(letters, (l) => l.date, period)
  const diaryGroups = diary ? groupByPeriod(diary, memoryDate, period) : []
  const lettersReady = capsules && ideas

  return (
    <AppShell>
      <ChestBar title={t('cofre:notas-con', { name })} addTo={createTo}
        addLabel={isDiary ? t('cofre:escribir-en-el-diario-de', { name }) : t('cofre:escribir-una-carta-para', { name })} />
      <TwoTabs label={t('cofre:tipo-de-notas')} value={tab} onChange={setTab}
        tabs={[{ key: 'diary', icon: 'book', label: t('cofre:diario') }, { key: 'letters', icon: 'feather', label: t('cofre:cartas-y-notas') }]} />
      <PeriodSwitch value={period} onChange={setPeriod} />

      {isDiary ? (
        <div role="tabpanel" id="panel-diary" aria-labelledby="tab-diary" className="stack">
          <section className="diary-hero">
            <span className="diary-hero-icon" aria-hidden="true"><Icon name="book" size={26} /></span>
            <div>
              <h2>{t('cofre:diario-de', { name })}</h2>
              <p>{t('cofre:un-espacio-para-escribir-pensamientos')}</p>
            </div>
            <Notebook className="diary-hero-illus" />
          </section>
          <ErrorBox error={diaryError} />
          {!diary && !diaryError && <Spinner />}
          {diary && !diary.length && (
            <EmptyState icon="book" title={t('cofre:el-diario-esta-en-blanco')}
              text={t('cofre:escribe-lo-que-ha-pasado-hoy-lo-que', { name })}
              action={<Link to={createTo} className="btn btn-primary">{t('cofre:escribir-la-primera-nota')}</Link>} />
          )}
          {diaryGroups.map((g) => (
            <Fold key={g.key} title={g.label}>
              <ul className="diary-list">{g.items.map((m) => <li key={m.id}><DiaryEntry m={m} /></li>)}</ul>
            </Fold>
          ))}
        </div>
      ) : (
        <div role="tabpanel" id="panel-letters" aria-labelledby="tab-letters" className="stack">
          <ErrorBox error={capError || ideaError} />
          {!lettersReady && !capError && !ideaError && <Spinner />}
          {lettersReady && !letters.length && (
            <EmptyState icon="mail" title={t('cofre:aun-no-hay-cartas-ni-notas')}
              text={t('cofre:aqui-estaran-las-cartas-de-vuestras', { name })}
              action={<Link to={createTo} className="btn btn-primary">{t('cofre:escribir-una-carta')}</Link>} />
          )}
          {letterGroups.map((g) => (
            <Fold key={g.key} title={g.label}>
              <ul className="diary-list">{g.items.map((l) => <li key={l.key}><LetterRow l={l} /></li>)}</ul>
            </Fold>
          ))}
        </div>
      )}
    </AppShell>
  )
}
