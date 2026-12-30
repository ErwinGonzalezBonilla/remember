// Solo para npm test: lee los textos del disco (en la app los trae load.js).
import { readFileSync, readdirSync } from 'node:fs'
import { i18n } from './index.js'

const DIR = new URL('../locales/', import.meta.url)
export const languages = () => readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
export const files = (lng) => readdirSync(new URL(`${lng}/`, DIR)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
export const texts = (lng, ns) => JSON.parse(readFileSync(new URL(`${lng}/${ns}.json`, DIR), 'utf8'))

export async function useTestLanguage(lng) {
  files(lng).forEach((ns) => i18n.addResourceBundle(lng, ns, texts(lng, ns)))
  await i18n.changeLanguage(lng)
}
