import type { ReactNode } from 'react'

interface ChipProps {
  children: ReactNode
  className?: string
  title?: string
  active?: boolean
  size?: 'sm' | 'md' | 'lg'
  onClick?: () => void
}

export function Chip({
  children,
  className = '',
  title,
  active = false,
  size = 'md',
  onClick,
}: ChipProps): React.JSX.Element {
  const classes = `chip chip-${size}${onClick ? ' chip-button' : ''}${active ? ' active' : ''}${
    className ? ` ${className}` : ''
  }`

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
    </div>
  )
}
