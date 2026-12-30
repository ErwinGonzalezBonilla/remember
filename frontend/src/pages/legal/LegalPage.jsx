import { useEffect } from 'react'
import Icon from '../../components/Icon'
import { TopBar } from '../../components/ui'
import { formatLongDate } from '../../dates'
import { LEGAL_UPDATED, legalDoc } from './legalTexts'
import Rich from '../../i18n/Rich'
import { t } from '../../i18n/index.js'

/** /terminos, /privacidad y /normas. Se pueden abrir sin sesión (desde el registro). */
export default function LegalPage({ doc }) {
  const page = legalDoc(doc)
  useEffect(() => { window.scrollTo(0, 0) }, [doc])
  return (
    <div className="app-shell">
      <main className="screen legal">
        <TopBar title={page.title} />
        {page.pending && (
          <p className="legal-pending" role="note">
            <Icon name="clock" size={20} />
            <span><Rich k="legal:texto-pendiente-de-revision-legal-es" c={[<strong />]} /></span>
          </p>
        )}
        {page.sections.map((s) => (
          <section key={s.title} className="legal-section">
            <h2>{s.title}</h2>
            {s.body.map((p) => <p key={p}>{p}</p>)}
          </section>
        ))}
        <p className="muted small legal-date">{t('legal:actualizacion', { date: formatLongDate(LEGAL_UPDATED) })}</p>
      </main>
    </div>
  )
}
