import BottomSheet from './BottomSheet'
import Icon from './Icon'
import { ErrorBox } from './ui'
import { t } from '../i18n/index.js'

/** Pregunta antes de algo que no se puede deshacer. Escape, la ✕ y tocar fuera equivalen a cancelar. */
export default function ConfirmSheet({ title, children, icon, confirm, cancel = t('comun:cancelar'), danger = false, error, onConfirm, onClose }) {
  return (
    <BottomSheet title={title} onClose={onClose} className="confirm-sheet">
      <div className="confirm-body">
        {icon && <span className={`confirm-icon ${danger ? 'danger' : ''}`} aria-hidden="true"><Icon name={icon} size={26} /></span>}
        <div className="confirm-text">{children}</div>
      </div>
      <ErrorBox error={error} />
      <div className="confirm-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>{cancel}</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>{confirm}</button>
      </div>
    </BottomSheet>
  )
}
