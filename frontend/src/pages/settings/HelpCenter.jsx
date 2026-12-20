import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { FAQ } from './helpFaq'

/** Ajustes → Centro de ayuda: preguntas frecuentes (en helpFaq.js) y, si hay correo de soporte, contactar. */
export default function HelpCenter() {
  const { data: config } = useApi('/api/auth/config')
  const support = config?.support_email
  return (
    <AppShell>
      <TopBar title="Centro de ayuda" deco />
      <p className="muted set-lead">Respuestas rápidas sobre cómo funciona Rehomi.</p>
      <div className="card faq-list">
        {FAQ.map((item) => (
          <details key={item.q} className="faq-item">
            <summary><span>{item.q}</span><Icon name="down" size={18} /></summary>
            {item.a.map((p) => <p key={p}>{p}</p>)}
          </details>
        ))}
      </div>
      {support && (
        <a className="btn btn-ghost" href={`mailto:${support}?subject=${encodeURIComponent('Ayuda con Rehomi')}`}>
          <Icon name="chat" size={18} /> Contactar con Rehomi
        </a>
      )}
    </AppShell>
  )
}
