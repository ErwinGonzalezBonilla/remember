/*
 * Los idiomas de la app. Para añadir uno (p. ej. francés):
 *   1. Aquí, una línea más: { code: 'fr', name: 'Français', locale: 'fr-FR' }.
 *   2. src/locales/fr/ con los mismos archivos que src/locales/es/ (npm test comprueba que no falta ninguna clave).
 *   3. En el servidor, lo mismo: backend/app/i18n/fr.json (y LANGUAGES en backend/app/i18n/__init__.py y Language en app/schemas.py).
 * No hay que tocar ninguna pantalla.
 */
export const LANGUAGES = [
  { code: 'es', name: 'Español', locale: 'es-ES' },
  { code: 'en', name: 'English', locale: 'en-US' },
]
/** Para quien tiene el móvil en un idioma que la app aún no habla. */
export const FALLBACK = 'en'

export const isLanguage = (code) => LANGUAGES.some((l) => l.code === code)

/** El idioma de la app que corresponde al del navegador ("es-MX" → es, "fr-FR" → en). */
export function matchLanguage(tag) {
  const code = String(tag || '').toLowerCase().split('-')[0]
  return isLanguage(code) ? code : FALLBACK
}
