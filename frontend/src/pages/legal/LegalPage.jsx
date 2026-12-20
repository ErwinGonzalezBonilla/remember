import { useEffect } from 'react'
import Icon from '../../components/Icon'
import { TopBar } from '../../components/ui'
import { LEGAL, LEGAL_UPDATED } from './legalTexts'

/** /terminos, /privacidad y /normas. Se pueden abrir sin sesión (desde el registro). */
export default function LegalPage({ doc }) {
  const page = LEGAL[doc]
  useEffect(() => { window.scrollTo(0, 0) }, [doc])
  return (
    <div className="app-shell">
      <main className="screen legal">
        <TopBar title={page.title} />
        {page.pending && (
          <p className="legal-pending" role="note">
            <Icon name="clock" size={20} />
            <span><strong>Texto pendiente de revisión legal.</strong> Es un borrador provisional y puede cambiar.</span>
          </p>
        )}
        {page.sections.map((s) => (
          <section key={s.title} className="legal-section">
            <h2>{s.title}</h2>
            {s.body.map((p) => <p key={p}>{p}</p>)}
          </section>
        ))}
        <p className="muted small legal-date">Última actualización: {LEGAL_UPDATED}</p>
      </main>
    </div>
  )
}
