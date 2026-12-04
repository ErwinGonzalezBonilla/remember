import { useCallback, useEffect, useRef, useState } from 'react'

const TOAST_MS = 2600

/** Aviso breve abajo ("Idea guardada · solo tú la ves"). Lo lee el lector de pantalla. */
export function useToast() {
  const [text, setText] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const show = useCallback((t) => {
    clearTimeout(timer.current)
    setText(t)
    timer.current = setTimeout(() => setText(''), TOAST_MS)
  }, [])
  const node = (
    <div className="app-toast-wrap" role="status" aria-live="polite">
      {text && <div className="app-toast">{text}</div>}
    </div>
  )
  return [node, show]
}
