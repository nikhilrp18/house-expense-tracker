import { useEffect, useId, useRef } from 'react'

function useModalDialog(onClose) {
  const ref = useRef(null)
  const pressedOutside = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (el && !el.open) {
      el.showModal()
    }
    return () => {
      if (el && el.open) el.close()
    }
  }, [])

  function isOutside(e) {
    const el = ref.current
    if (!el) return false
    const r = el.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }

  function handlePointerDown(e) {
    pressedOutside.current = isOutside(e)
  }

  function handlePointerUp(e) {
    if (pressedOutside.current && isOutside(e)) {
      onClose()
    }
    pressedOutside.current = false
  }

  function handleCancel(e) {
    e.preventDefault()
    onClose()
  }

  return { ref, handlePointerDown, handlePointerUp, handleCancel }
}

export function Dialog({ title, children, onClose, wide = false }) {
  const headingId = useId()
  const { ref, handlePointerDown, handlePointerUp, handleCancel } = useModalDialog(onClose)

  return (
    <dialog
      ref={ref}
      className={`native-dialog ${wide ? 'wide' : ''}`}
      aria-labelledby={headingId}
      closedby="any"
      onCancel={handleCancel}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="dialog-body">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 id={headingId} style={{ margin: 0 }}>{title}</h3>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Drawer({ title, children, onClose }) {
  const headingId = useId()
  const { ref, handlePointerDown, handlePointerUp, handleCancel } = useModalDialog(onClose)

  return (
    <dialog
      ref={ref}
      className="drawer-dialog"
      aria-labelledby={headingId}
      closedby="any"
      onCancel={handleCancel}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="drawer-inner">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
          <h3 id={headingId} style={{ margin: 0 }}>{title}</h3>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{message}</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn secondary" type="button" autoFocus onClick={onClose}>Cancel</button>
        <button className={`btn ${danger ? 'danger' : ''}`} type="button" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  )
}
