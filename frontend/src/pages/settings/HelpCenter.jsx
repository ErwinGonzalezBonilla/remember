import Icon from '../../components/Icon'
import { AppShell, TopBar } from '../../components/ui'
import { useApi } from '../../hooks'
import { tree, t } from '../../i18n/index.js'

/** Ajustes → Centro de ayuda: preguntas frecuentes (la lista "faq" de src/locales/<idioma>/ayuda.json) y, si hay correo de soporte, contactar. */
export default function HelpCenter() {
  const { data: config } = useApi('/api/auth/config')
  const support = config?.support_email
  return (
    <AppShell>
      <TopBar title={t('ayuda:centro-de-ayuda')} deco />
      <p className="muted set-lead">{t('ayuda:respuestas-rapidas-sobre-como-funciona')}</p>
      <div className="card faq-list">
        {tree('ayuda:faq').map((item) => (
          <details key={item.q} className="faq-item">
            <summary><span>{item.q}</span><Icon name="down" size={18} /></summary>
            {item.a.map((p) => <p key={p}>{p}</p>)}
          </details>
        ))}
      </div>
      {support && (
        <a className="btn btn-ghost" href={`mailto:${support}?subject=${encodeURIComponent(t('ayuda:asunto-correo'))}`}>
          <Icon name="chat" size={18} /> {t('ayuda:contactar-con-rehomi')}
        </a>
      )}
    </AppShell>
  )
}
