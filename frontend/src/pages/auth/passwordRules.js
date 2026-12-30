// Mismas reglas que el backend (app/security.py)
import { t } from '../../i18n/index.js'

export const PASSWORD_RULES = [
  { test: (p) => p.length >= 8, get label() { return t('acceso:minimo-8-caracteres') } },
  { test: (p) => /\p{L}/u.test(p), get label() { return t('acceso:una-letra') } },
  { test: (p) => /\d/.test(p), get label() { return t('acceso:un-numero') } },
]

export const passwordOk = (p) => PASSWORD_RULES.every((r) => r.test(p))
