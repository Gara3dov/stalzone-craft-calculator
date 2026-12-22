import { useEffect, useRef, useState } from 'react'
import { SAVED_CALCULATION_NAME_MAX_LENGTH } from '../../../shared/savedCalculations'

interface NamePromptDialogProps {
  title: string
  label: string
  placeholder: string
  initialValue: string
  confirmLabel: string
  cancelLabel: string
  onConfirm: (name: string) => void
  onCancel: () => void
}

export function NamePromptDialog({
  title,
  label,
  placeholder,
  initialValue,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: NamePromptDialogProps): React.JSX.Element {
  const [value, setValue] = useState(initialValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.select()
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCancel])

  const trimmed = value.trim()

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <form
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault()
          if (trimmed) onConfirm(value)
        }}
      >
        <h3>{title}</h3>
        <label className="modal-field">
          <span>{label}</span>
          <input
            ref={inputRef}
            type="text"
            value={value}
            maxLength={SAVED_CALCULATION_NAME_MAX_LENGTH}
            placeholder={placeholder}
            autoComplete="off"
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="modal-button" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="submit" className="modal-button primary" disabled={!trimmed}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
