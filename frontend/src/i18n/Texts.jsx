import { useEffect, useState } from 'react'
import { t } from './index.js'
import { hasTexts, loadTexts, useLanguage } from './load'

/** Espera a tener los textos que usa una pantalla (`ns`: archivos de src/locales, separados por espacios). */
export default function Texts({ ns, fallback = null, children }) {
  const language = useLanguage()
  const names = ns.split(' ')
  const ready = hasTexts(names)
  const [, setLoaded] = useState(0)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (ready) return undefined
    let alive = true
    setFailed(false)
    loadTexts(ns.split(' ')).then(() => alive && setLoaded((n) => n + 1), () => alive && setFailed(true))
    return () => { alive = false }
  }, [ns, language, ready, attempt])

  if (ready) return children
  if (!failed || !fallback) return fallback
  return (
    <div className="center-screen" role="alert">
      <p>{t('errores:no-hay-conexion-con-el-servidor')}</p>
      <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>{t('comun:reintentar')}</button>
    </div>
  )
}
