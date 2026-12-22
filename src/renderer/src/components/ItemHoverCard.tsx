import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { iconById, itemById, recipeByOutput } from '../data'
import { getItemWeight } from '../../../shared/itemDetails'
import { useI18n } from '../i18n'
import { ItemIcon } from './ItemIcon'

interface ItemHoverCardProps {
  itemId: string
  anchorRef: RefObject<HTMLElement | null>
}

function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '')
}

export function ItemHoverCard({ itemId, anchorRef }: ItemHoverCardProps): React.JSX.Element {
  const { language, t, format, itemName } = useI18n()
  const cardRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const item = itemById.get(itemId)
  const recipe = recipeByOutput.get(itemId)
  const weight = item ? getItemWeight(item) : null
  const name = itemName(item, itemId)

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    const card = cardRef.current
    if (!anchor || !card) return

    const place = (): void => {
      const anchorRect = anchor.getBoundingClientRect()
      const cardRect = card.getBoundingClientRect()
      const margin = 8
      const gap = 8
      let left = anchorRect.right + gap
      if (left + cardRect.width > window.innerWidth - margin) {
        left = anchorRect.left - gap - cardRect.width
      }
      const maxLeft = Math.max(margin, window.innerWidth - cardRect.width - margin)
      const maxTop = Math.max(margin, window.innerHeight - cardRect.height - margin)
      setPosition({
        left: Math.min(Math.max(left, margin), maxLeft),
        top: Math.min(Math.max(anchorRect.top, margin), maxTop),
      })
    }

    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchorRef, itemId, language])

  return (
    <div
      ref={cardRef}
      className="item-hover-card"
      role="tooltip"
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      <div className="item-hover-card-header">
        <ItemIcon className="item-hover-card-icon" src={iconById.get(itemId)} alt={name} />
        <div className="item-hover-card-heading">
          <strong className="item-hover-card-name">{name}</strong>
          {weight && (
            <span className="item-hover-card-weight">
              {t.stats.weight}: {weight}
            </span>
          )}
        </div>
      </div>
      {recipe ? (
        <>
          <div className="item-hover-card-output">
            {format(t.hoverCraftOutput, { qty: formatQty(recipe.outputQty) })}
          </div>
          <div className="item-hover-card-label">{t.hoverIngredients}</div>
          <ul className="item-hover-card-ingredients">
            {recipe.inputs.map((input) => (
              <li key={input.id}>
                <span>{itemName(itemById.get(input.id), input.id)}</span>
                <span className="item-hover-card-qty">×{formatQty(input.qty)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="item-hover-card-note">{t.hoverNotCraftable}</div>
      )}
    </div>
  )
}
