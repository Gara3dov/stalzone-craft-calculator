import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

export type HelpSectionId =
  | 'hotkeys'
  | 'export'
  | 'calculator'
  | 'cart'
  | 'saved'
  | 'auction'
  | 'profitable'
  | 'data'
  | 'updates'

export interface HelpFocus {
  section: HelpSectionId
  nonce: number
}

interface HelpSectionProps {
  id: HelpSectionId
  title: string
  lines: string[]
  focus?: HelpFocus | null
}

function HelpSection({ id, title, lines, focus }: HelpSectionProps): React.JSX.Element {
  const [open, setOpen] = useState(true)
  const ref = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    if (!focus || focus.section !== id) return
    setOpen(true)
    const timer = window.setTimeout(() => {
      ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [focus, id])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) setOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open])

  return (
    <details
      ref={ref}
      id={`help-${id}`}
      className="help-section"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{title}</summary>
      <ul className="help-lines">
        {lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </details>
  )
}

interface HelpViewProps {
  focus?: HelpFocus | null
}

export function HelpView({ focus }: HelpViewProps): React.JSX.Element {
  const { t } = useI18n()
  const sections: Array<{ id: HelpSectionId; title: string; lines: string[] }> = [
    { id: 'hotkeys', title: t.helpHotkeysTitle, lines: t.helpHotkeysLines },
    { id: 'export', title: t.helpExportTitle, lines: t.helpExportLines },
    { id: 'calculator', title: t.helpCalculatorTitle, lines: t.helpCalculatorLines },
    { id: 'cart', title: t.helpCartTitle, lines: t.helpCartLines },
    { id: 'saved', title: t.helpSavedTitle, lines: t.helpSavedLines },
    { id: 'auction', title: t.helpAuctionTitle, lines: t.helpAuctionLines },
    { id: 'profitable', title: t.helpProfitableTitle, lines: t.helpProfitableLines },
    { id: 'data', title: t.helpDataUpdateTitle, lines: t.helpDataUpdateLines },
    { id: 'updates', title: t.helpUpdatesTitle, lines: t.helpUpdatesLines },
  ]

  return (
    <div className="help-list">
      {sections.map((section) => (
        <HelpSection
          key={section.id}
          id={section.id}
          title={section.title}
          lines={section.lines}
          focus={focus}
        />
      ))}
    </div>
  )
}
