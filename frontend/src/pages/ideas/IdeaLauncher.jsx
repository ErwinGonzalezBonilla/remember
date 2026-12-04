import { useEffect } from 'react'
import { useToast } from '../../components/Toast'
import { useQuickIdea } from './QuickIdea'

/**
 * La captura rápida de ideas abierta desde el "+" de la barra inferior. Se descarga al primer uso.
 * Cada vez que cambia `request` se abre la hoja. Sigue montada después de cerrarla para enseñar el aviso
 * "Idea guardada" y, si falla, volver a abrirse con lo grabado.
 */
export default function IdeaLauncher({ request }) {
  const [toast, showToast] = useToast()
  const [sheet, open] = useQuickIdea(showToast)
  useEffect(() => { if (request) open() }, [request]) // eslint-disable-line react-hooks/exhaustive-deps
  return <>{sheet}{toast}</>
}
