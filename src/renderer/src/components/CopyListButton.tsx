import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { copyTextToClipboard } from '../clipboard'

interface CopyListButtonProps {
  text: string
  disabled?: boolean
}

export function CopyListButton({ text, disabled = false }: CopyListButtonProps): React.JSX.Element {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | undefined>(undefined)

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current)
    },
    []
  )

  const handleClick = async (): Promise<void> => {
    const ok = await copyTextToClipboard(text)
    if (!ok) return
    setCopied(true)
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <button
      type="button"
      className={`copy-list-button${copied ? ' copied' : ''}`}
      disabled={disabled}
      onClick={() => void handleClick()}
    >
      {copied ? t.copied : t.copyList}
    </button>
  )
}
