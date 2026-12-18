import type { ReactNode } from 'react'
import { useI18n } from '../i18n'

interface ChipProps {
  children: ReactNode
  className?: string
  title?: string
  active?: boolean
  size?: 'sm' | 'md' | 'lg'
  onClick?: () => void
  favorite?: boolean
  onToggleFavorite?: () => void
}

export function Chip({
  children,
  className = '',
  title,
  active = false,
  size = 'md',
  onClick,
  favorite = false,
  onToggleFavorite,
}: ChipProps): React.JSX.Element {
  const { t } = useI18n()
  const classes = `chip chip-${size}${onClick ? ' chip-button' : ''}${active ? ' active' : ''}${
    className ? ` ${className}` : ''
  }`

  const star = onToggleFavorite ? (
    <button
      type="button"
      className={`chip-star${favorite ? ' active' : ''}`}
      aria-label={favorite ? t.removeFavorite : t.addFavorite}
      aria-pressed={favorite}
      title={favorite ? t.removeFavorite : t.addFavorite}
      onClick={(event) => {
        event.stopPropagation()
        onToggleFavorite()
      }}
    >
      {favorite ? '★' : '☆'}
    </button>
  ) : null

  if (onClick && onToggleFavorite) {
    return (
      <div className={`${classes} chip-with-star`} title={title}>
        <button type="button" className="chip-main" onClick={onClick}>
          {children}
        </button>
        {star}
      </div>
    )
  }

  if (onClick) {
    return (
      <button type="button" className={classes} title={title} onClick={onClick}>
        {children}
      </button>
    )
  }
  return (
    <div className={classes} title={title}>
      {children}
      {star}
    </div>
  )
}
