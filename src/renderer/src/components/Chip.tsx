import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import { ItemHoverCard } from './ItemHoverCard'

const HOVER_DELAY_MS = 400

interface ChipProps {
  children: ReactNode
  className?: string
  title?: string
  active?: boolean
  size?: 'sm' | 'md' | 'lg'
  itemId?: string
  onClick?: () => void
  favorite?: boolean
  onToggleFavorite?: () => void
  onAddToCart?: () => void
}

export function Chip({
  children,
  className = '',
  title,
  active = false,
  size = 'md',
  itemId,
  onClick,
  favorite = false,
  onToggleFavorite,
  onAddToCart,
}: ChipProps): React.JSX.Element {
  const { t } = useI18n()
  const anchorRef = useRef<HTMLElement | null>(null)
  const hoverTimerRef = useRef<number | null>(null)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const hasActions = Boolean(onToggleFavorite || onAddToCart)
  const classes = `chip chip-${size}${onClick ? ' chip-button' : ''}${active ? ' active' : ''}${
    hasActions ? ' chip-with-actions' : ''
  }${className ? ` ${className}` : ''}`

  const clearHoverTimer = (): void => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  useEffect(() => clearHoverTimer, [])

  const handleMouseEnter = (): void => {
    if (!itemId) return
    clearHoverTimer()
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null
      setTooltipOpen(true)
    }, HOVER_DELAY_MS)
  }

  const handleMouseLeave = (): void => {
    clearHoverTimer()
    setTooltipOpen(false)
  }

  const setAnchor = (node: HTMLElement | null): void => {
    anchorRef.current = node
  }

  const tooltip =
    itemId && tooltipOpen ? <ItemHoverCard itemId={itemId} anchorRef={anchorRef} /> : null
  const rootTitle = itemId && tooltipOpen ? undefined : title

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

  const add = onAddToCart ? (
    <button
      type="button"
      className="chip-add"
      aria-label={t.addCraftToCart}
      title={t.addCraftToCart}
      onClick={(event) => {
        event.stopPropagation()
        onAddToCart()
      }}
    >
      +
    </button>
  ) : null

  if (onClick && hasActions) {
    return (
      <>
        <div
          ref={setAnchor}
          className={`${classes} chip-with-star`}
          title={rootTitle}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          <button type="button" className="chip-main" onClick={onClick}>
            {children}
          </button>
          {star}
          {add}
        </div>
        {tooltip}
      </>
    )
  }

  if (onClick) {
    return (
      <>
        <button
          ref={setAnchor}
          type="button"
          className={classes}
          title={rootTitle}
          onClick={onClick}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          {children}
        </button>
        {tooltip}
      </>
    )
  }
  return (
    <>
      <div
        ref={setAnchor}
        className={classes}
        title={rootTitle}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {children}
        {star}
        {add}
      </div>
      {tooltip}
    </>
  )
}
