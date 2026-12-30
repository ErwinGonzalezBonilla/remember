import { useAuth } from '../context/AuthContext'
import { LANGUAGES } from '../i18n/languages.js'
import { useLanguage } from '../i18n/load'
import Icon from './Icon'

/** Elegir el idioma de la app. Cada idioma se escribe en su propia lengua, para encontrarlo siempre. */
export default function LanguageSelect({ onError, ...props }) {
  const { chooseLanguage } = useAuth()
  const language = useLanguage()
  const change = (e) => { onError?.(''); chooseLanguage(e.target.value).catch((err) => onError?.(err.message)) }
  return (
    <span className="set-select">
      <select value={language} onChange={change} {...props}>
        {LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
      </select>
      <Icon name="down" size={18} />
    </span>
  )
}
