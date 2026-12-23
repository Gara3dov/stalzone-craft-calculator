import { useEffect, useState } from 'react'
import type { CartState, CartSummary, CartResourceRow } from '../../../shared/cartCalculator'
import { formatPurchaseList } from '../../../shared/copyList'
import {
  formatAuctionTime,
  type AuctionMark,
  type AuctionPriceSuccess,
} from '../../../shared/auction'
import type { Item } from '../../../shared/types'
import { fetchAuctionPricesForIds } from '../auction'
import { useI18n } from '../i18n'
import { Chip } from './Chip'
import { CopyListButton } from './CopyListButton'
import { IntegerField, formatCalcNumber } from './CraftCalculator'
import { ItemIcon } from './ItemIcon'
import { PriceHistoryPanel } from './PriceHistoryPanel'

interface CartViewProps {
  cart: CartState
  summary: CartSummary
  itemById: Map<string, Item>
  iconById: Map<string, string>
  onCraftsChange: (itemId: string, crafts: number | undefined) => void
  onRemove: (itemId: string) => void
  onClear: () => void
  onSave: () => void
  onHaveChange: (itemId: string, value: number | undefined) => void
  onToggleBought: (itemId: string, need: number) => void
  onPriceChange: (itemId: string, value: number | undefined) => void
  auctionMarks: Record<string, AuctionMark>
  onAuctionPrices: (prices: AuctionPriceSuccess[], onlyEmpty: boolean) => void
}

export function CartView({
  cart,
  summary,
  itemById,
  iconById,
  onCraftsChange,
  onRemove,
  onClear,
  onSave,
  onHaveChange,
  onToggleBought,
  onPriceChange,
  auctionMarks,
  onAuctionPrices,
}: CartViewProps): React.JSX.Element {
  const i18n = useI18n()
  const { t, format, itemName, crafts: pluralCrafts, language } = i18n
  const [auctionBusy, setAuctionBusy] = useState(false)
  const [auctionMessage, setAuctionMessage] = useState('')
  const [historyOpenIds, setHistoryOpenIds] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!auctionMessage) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) setAuctionMessage('')
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [auctionMessage])
  const positionIds = Object.keys(cart.positions).filter(
    (itemId) => (cart.positions[itemId]?.crafts ?? 0) > 0
  )
  const namedRows = summary.rows.map((row) => ({
    row,
    name: itemName(itemById.get(row.itemId), row.itemId),
  }))
  namedRows.sort((a, b) => a.name.localeCompare(b.name, language))
  const missingRows = namedRows.filter(
    ({ row }: { row: CartResourceRow }) =>
      !row.readOnly && row.buy > 0 && row.price === undefined
  )
  const copyCount = namedRows.filter(({ row }: { row: CartResourceRow }) => row.buy > 0).length
  const emptyAuctionIds = namedRows
    .filter(
      ({ row }: { row: CartResourceRow }) =>
        !row.readOnly && row.buy > 0 && row.price === undefined
    )
    .map(({ row }: { row: CartResourceRow }) => row.itemId)
  const runAuctionFetch = async (itemIds: string[], onlyEmpty: boolean): Promise<void> => {
    if (auctionBusy || itemIds.length === 0) return
    setAuctionBusy(true)
    try {
      const { prices, message } = await fetchAuctionPricesForIds(itemIds, i18n)
      if (prices.length > 0) onAuctionPrices(prices, onlyEmpty)
      setAuctionMessage(message)
    } finally {
      setAuctionBusy(false)
    }
  }
  const copyText = formatPurchaseList(
    namedRows
      .filter(({ row }: { row: CartResourceRow }) => row.buy > 0)
      .map(({ row, name }) => ({ name, qty: row.buy, sum: row.sum })),
    summary.total,
    t.copyTotalLabel
  )

  return (
    <>
      <article className="card cart-card">
        <div className="card-header calc-header">
          <h3>{t.cartCraftListTitle}</h3>
          <div className="calc-header-actions">
            <button
              type="button"
              className="calc-save"
              title={t.saveCalculationHint}
              disabled={positionIds.length === 0}
              onClick={onSave}
            >
              {t.saveCalculation}
            </button>
            <CopyListButton text={copyText} disabled={copyCount === 0} />
            <button
              type="button"
              className="calc-reset"
              disabled={positionIds.length === 0}
              onClick={onClear}
            >
              {t.clearCart}
            </button>
          </div>
        </div>
        {positionIds.length === 0 ? (
          <p className="muted small">{t.cartEmpty}</p>
        ) : (
          <>
            <div className="chip-list cart-items">
              {positionIds.map((itemId) => {
                const position = cart.positions[itemId]
                const name = itemName(itemById.get(itemId), itemId)
                const crafts = position?.crafts ?? 0
                const pieces = position?.needed ?? 0
                return (
                  <Chip key={itemId} size="md" itemId={itemId} className="cart-item-chip">
                    <ItemIcon className="chip-icon" src={iconById.get(itemId)} />
                    <span className="chip-name">{name}</span>
                    <span className="cart-crafts">
                      <span className="cart-crafts-label">{t.craftsField}</span>
                      <IntegerField
                        label={format(t.cartCraftsLabel, { name })}
                        value={crafts}
                        onChange={(value) => onCraftsChange(itemId, value)}
                      />
                      <span className="chip-qty">{pluralCrafts(crafts)}</span>
                      <span className="chip-qty">
                        {format(t.cartPiecesShort, { count: formatCalcNumber(pieces) })}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="cart-remove"
                      title={t.removeFromCart}
                      aria-label={format(t.removeFromCartName, { name })}
                      onClick={() => onRemove(itemId)}
                    >
                      ×
                    </button>
                  </Chip>
                )
              })}
            </div>
            {summary.intermediateCrafts.length > 0 && (
              <div className="cart-crafts-sub">
                <span className="cart-crafts-subtitle">{t.cartIntermediateCraftsTitle}</span>
                <div className="chip-list cart-items">
                  {summary.intermediateCrafts.map((entry) => {
                    const name = itemName(itemById.get(entry.itemId), entry.itemId)
                    return (
                      <Chip
                        key={entry.itemId}
                        size="sm"
                        itemId={entry.itemId}
                        className="cart-item-chip"
                      >
                        <ItemIcon className="chip-icon" src={iconById.get(entry.itemId)} />
                        <span className="chip-name">{name}</span>
                        <span className="chip-qty">{pluralCrafts(entry.crafts)}</span>
                        <span className="chip-qty">
                          {format(t.cartPiecesShort, { count: formatCalcNumber(entry.pieces) })}
                        </span>
                      </Chip>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </article>

      <article className="card cart-resources-card">
        <h3>{t.cartResourcesTitle}</h3>
        {namedRows.length === 0 ? (
          <p className="muted small">{t.cartNoResources}</p>
        ) : (
          <>
            <div className="auction-toolbar">
              <button
                type="button"
                className="auction-fill-button"
                disabled={auctionBusy || emptyAuctionIds.length === 0}
                onClick={() => void runAuctionFetch(emptyAuctionIds, true)}
              >
                {t.auctionFillButton}
              </button>
              {auctionMessage && (
                <span className="auction-message" role="status" aria-live="polite">
                  {auctionMessage}
                </span>
              )}
            </div>
            <div className="calc-table">
              <div className="calc-grid calc-head">
                <span>{t.colItem}</span>
                <span>{t.colNeed}</span>
                <span>{t.colHave}</span>
                <span>{t.colPrice}</span>
                <span>{t.colBuy}</span>
                <span>{t.colSum}</span>
              </div>
              {namedRows.map(({ row, name }) => {
                const mark = auctionMarks[row.itemId]
                const isBought = !row.readOnly && cart.bought?.[row.itemId] !== undefined
                const showBought = !row.readOnly && (row.buy > 0 || isBought)
                return (
                  <div className="calc-row-wrap" key={row.itemId}>
                    <div className={`calc-grid calc-row${isBought ? ' calc-row-bought' : ''}`}>
                      <div className="calc-item-cell">
                        <Chip size="sm" itemId={row.itemId} className="calc-name-chip">
                          <ItemIcon className="chip-icon" src={iconById.get(row.itemId)} />
                          <span className="chip-name">{name}</span>
                        </Chip>
                        {showBought && (
                          <div className="calc-row-actions">
                            <button
                              type="button"
                              className={`calc-bought${isBought ? ' active' : ''}`}
                              aria-pressed={isBought}
                              aria-label={isBought ? t.boughtUnmarkTitle : t.boughtMarkTitle}
                              title={isBought ? t.boughtUnmarkTitle : t.boughtMarkTitle}
                              onClick={() => onToggleBought(row.itemId, row.need)}
                            >
                              <span className="calc-bought-check" aria-hidden="true">
                                ✓
                              </span>
                              <span>{t.boughtButton}</span>
                            </button>
                          </div>
                        )}
                      </div>
                      <span className="calc-num">{formatCalcNumber(row.need)}</span>
                      {row.readOnly ? (
                        <span className="calc-num calc-readonly" title={t.cartStockCovered}>
                          {formatCalcNumber(row.have)}
                        </span>
                      ) : (
                        <IntegerField
                          label={format(t.haveField, { name })}
                          value={cart.have[row.itemId]}
                          tableColumn="have"
                          onChange={(value) => onHaveChange(row.itemId, value)}
                        />
                      )}
                      {row.readOnly ? (
                        <div className="price-cell">
                          <span className="calc-num calc-readonly" title={t.cartStockCovered}>
                            {row.price === undefined ? '—' : `${formatCalcNumber(row.price)} ₽`}
                          </span>
                        </div>
                      ) : (
                        <div className="price-cell">
                          <IntegerField
                            label={format(t.priceField, { name })}
                            value={row.price}
                            tableColumn="price"
                            onChange={(value) => onPriceChange(row.itemId, value)}
                          />
                          <button
                            type="button"
                            className="auction-pick-button"
                            disabled={auctionBusy}
                            onClick={() => void runAuctionFetch([row.itemId], false)}
                          >
                            {t.auctionFromButton}
                          </button>
                          <button
                            type="button"
                            className="price-history-toggle"
                            aria-expanded={!!historyOpenIds[row.itemId]}
                            onClick={() =>
                              setHistoryOpenIds((current) => ({
                                ...current,
                                [row.itemId]: !current[row.itemId],
                              }))
                            }
                          >
                            {t.priceHistoryButton}
                          </button>
                          {mark && row.price === mark.price && (
                            <span className="auction-mark">
                              {`${format(t.auctionMark, { time: formatAuctionTime(mark.at) })}${
                                mark.stale ? ` ${t.auctionMarkStale}` : ''
                              }`}
                            </span>
                          )}
                        </div>
                      )}
                      <span className="calc-num">{formatCalcNumber(row.buy)}</span>
                      <span className="calc-num calc-cost">
                        {row.sum === undefined ? '—' : `${formatCalcNumber(row.sum)} ₽`}
                      </span>
                    </div>
                    {!row.readOnly && historyOpenIds[row.itemId] && (
                      <PriceHistoryPanel itemId={row.itemId} currentPrice={row.price} />
                    )}
                  </div>
                )
              })}
            </div>
            <div className="calc-total">
              <span>
                {t.totalBuyPrefix} <strong>{formatCalcNumber(summary.total)} ₽</strong>
              </span>
              {missingRows.length > 0 && (
                <span className="calc-missing">
                  {format(t.cartMissingPrices, {
                    names: missingRows.map(({ name }) => name).join(', '),
                  })}
                </span>
              )}
            </div>
          </>
        )}
      </article>
    </>
  )
}
