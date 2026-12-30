import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { onBack } from './memoryDraft'

/**
 * Confirmar antes de perder lo escrito: con el botón Volver de la pantalla, con el del móvil o el gesto de volver, y
 * al recargar o cerrar la pestaña (ahí el aviso lo pone el navegador).
 *
 * Para poder parar el "atrás" del móvil se añade al historial una copia de esta misma dirección en cuanto hay algo que
 * perder: el primer "atrás" cae en ella y no sale de la pantalla. `release()` la quita antes de ir a otro sitio.
 *
 * Devuelve { asking, back, stay, discard, release }.
 */
export function useLeaveGuard({ dirty, saving }) {
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const guarded = useRef(false)     // la copia está en el historial
  const releasing = useRef(false)
  const state = useRef({ dirty, saving })
  state.current = { dirty, saving }

  const push = () => { window.history.pushState(window.history.state, ''); guarded.current = true }

  const release = useCallback(() => new Promise((resolve) => {
    if (!guarded.current) { resolve(); return }
    guarded.current = false
    releasing.current = true
    window.addEventListener('popstate', () => { releasing.current = false; resolve() }, { once: true })
    window.history.back()
  }), [])

  const leave = useCallback(async () => {
    await release()
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/', { replace: true })   // se abrió directamente aquí: no hay nada detrás
  }, [navigate, release])

  useEffect(() => { if (dirty && !guarded.current && !releasing.current) push() }, [dirty])

  useEffect(() => {
    function onPop() {
      if (releasing.current || !guarded.current) return
      guarded.current = false
      const next = onBack(state.current)
      if (next === 'leave') { leave(); return }
      push()
      if (next === 'ask') setAsking(true)
    }
    function onUnload(e) {
      if (state.current.dirty || state.current.saving) e.preventDefault()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('beforeunload', onUnload)
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('beforeunload', onUnload) }
  }, [leave])

  const back = () => {
    const next = onBack(state.current)
    if (next === 'leave') leave()
    else if (next === 'ask') setAsking(true)
  }
  return { asking, back, release, stay: () => setAsking(false), discard: () => { setAsking(false); leave() } }
}
