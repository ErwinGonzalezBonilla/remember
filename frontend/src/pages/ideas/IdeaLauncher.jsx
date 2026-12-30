import { useEffect } from 'react'
import { useToast } from '../../components/Toast'
import Texts from '../../i18n/Texts'
import { useQuickIdea } from './QuickIdea'

/**
 * La captura rápida de ideas abierta desde el "+" de la barra inferior. Se descarga al primer uso.
 * `personId`: el cofre desde el que se abre, ya elegido. Cada vez que cambia `request` se abre la hoja. Sigue montada después de cerrarla para enseñar el aviso
 * "Idea guardada" y, si falla, volver a abrirse con lo grabado.
 */
export default function IdeaLauncher(props) {
  return <Texts ns="ideas recuerdos"><Launcher {...props} /></Texts>
}

function Launcher({ request, personId }) {
  const [toast, showToast] = useToast()
  const [sheet, open] = useQuickIdea(showToast, { personId })
  useEffect(() => { if (request) open() }, [request]) // eslint-disable-line react-hooks/exhaustive-deps
  return <>{sheet}{toast}</>
}
