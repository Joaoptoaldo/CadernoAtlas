import { useId, useRef } from 'react'
import { useDialogFocus } from './useDialogFocus'
import { createPortal } from 'react-dom'

interface ConfirmActionModalProps {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  confirmVariant: 'danger' | 'primary' | 'secondary'
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}

export default function ConfirmActionModal({
  open,
  title,
  message,
  confirmLabel,
  confirmVariant,
  onConfirm,
  onCancel,
  busy = false,
}: ConfirmActionModalProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useDialogFocus({
    active: open,
    containerRef: modalRef,
    initialFocusRef: cancelButtonRef,
    onEscape: onCancel,
    escapeDisabled: busy,
  })

  if (!open) return null

  const variantClass = `btn-${confirmVariant}`
  const modal = (
    <>
      <div className="modal-backdrop fade show" aria-hidden="true" />
      <div
        ref={modalRef}
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy || undefined}
        tabIndex={-1}
      >
        <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
          <div className="modal-content">
            <div className="modal-header">
              <h2 id={titleId} className="modal-title h5">
                {title}
              </h2>
              <button
                type="button"
                className="btn-close"
                aria-label="Fechar"
                onClick={onCancel}
                disabled={busy}
              />
            </div>
            <div className="modal-body">
              <p id={descriptionId} style={{ whiteSpace: 'pre-wrap' }}>{message}</p>
            </div>
            <div className="modal-footer">
              <button
                ref={cancelButtonRef}
                type="button"
                className="btn btn-outline-secondary"
                onClick={onCancel}
                disabled={busy}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={`btn ${variantClass}`}
                onClick={onConfirm}
                disabled={busy}
              >
                {busy ? 'Processando…' : confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  )

  return createPortal(modal, document.body)
}
