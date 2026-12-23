import { useEffect, useMemo, useState } from 'react'
import {
  calcCrafts,
  type CalculatorBlockResult,
  type CalculatorRowResult,
  type CalculatorRowState,
  type CalculatorState,
  type CalculatorMode,
} from '../../../shared/craftCalculator'
import type { Item, Recipe } from '../../../shared/types'
import { collectCraftRequirements } from '../../../shared/craftRequirements'
import { calculateProfit } from '../../../shared/profitCalculator'
import {
  collectBlockPurchaseEntries,
  formatPurchaseList,
} from '../../../shared/copyList'
import {
  formatAuctionTime,
  type AuctionMark,
  type AuctionPriceSuccess,
} from '../../../shared/auction'
import { fetchAuctionPricesForIds } from '../auction'
import { useI18n } from '../i18n'
import { Chip } from './Chip'
import { CopyListButton } from './CopyListButton'
import { ItemIcon } from './ItemIcon'
import { PriceHistoryPanel } from './PriceHistoryPanel'

interface CraftCalculatorProps {
  itemId: string
  recipe: Recipe
  result: CalculatorBlockResult | null
  needed: number | undefined
  onNeededChange: (needed: number | undefined) => void
  onAddToCart: (crafts: number) => void
  inCart?: boolean
  state: CalculatorState
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
  onReset: () => void
  onSave: () => void
  itemById: Map<string, Item>
  iconById: Map<string, string>
  salePrice: number | undefined
  onSalePriceChange: (value: number | undefined) => void
  auctionMarks: Record<string, AuctionMark>
  onAuctionPrices: (prices: AuctionPriceSuccess[], onlyEmpty: boolean) => void
}

function collectEmptyAuctionIds(block: CalculatorBlockResult): string[] {
  const ids = new Set<string>()
  const visit = (rows: CalculatorRowResult[]): void => {
    for (const row of rows) {
      if (row.buy > 0 && row.price === undefined) {
        ids.add(row.itemId)
      }
      if (row.subBlock) visit(row.subBlock.rows)
    }
  }
  visit(block.rows)
  return [...ids]
}

export function formatCalcNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const fixed = Number.isInteger(safe) ? String(safe) : safe.toFixed(2).replace(/\.?0+$/, '')
  const [integer, fraction] = fixed.split('.')
  const spaced = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return fraction ? `${spaced},${fraction}` : spaced
}

export function IntegerField({
  value,
  onChange,
  label,
  tableColumn,
}: {
  value: number | undefined
  onChange: (value: number | undefined) => void
  label: string
  tableColumn?: string
}): React.JSX.Element {
  const { t, format } = useI18n()
  const handleChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const digits = event.target.value.replace(/\D/g, '')
    if (!digits) {
      onChange(undefined)
      return
    }
    const parsed = Number.parseInt(digits, 10)
    onChange(Number.isSafeInteger(parsed) ? parsed : undefined)
  }
  const handleFocus = (event: React.FocusEvent<HTMLInputElement>): void => {
    event.currentTarget.select()
  }
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' && tableColumn) {
      event.preventDefault()
      const input = event.currentTarget
      const table = input.closest('.calc-table')
      if (!table) return
      const fields = Array.from(
        table.querySelectorAll<HTMLInputElement>(`input[data-table-col="${tableColumn}"]`)
      ).filter((field) => field.closest('.calc-table') === table)
      const index = fields.indexOf(input)
      const next = index >= 0 ? fields[index + 1] : undefined
      if (next) {
        next.focus()
        next.select()
      }
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key.length === 1 && !/[0-9]/.test(event.key)) {
      event.preventDefault()
    }
  }

  return (
    <span className="num-field">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={value === undefined ? '' : String(value)}
        onChange={handleChange}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        data-table-col={tableColumn}
      />
      <button
        type="button"
        className="num-clear"
        aria-label={format(t.clearField, { label })}
        title={t.clear}
        disabled={value === undefined}
        onClick={() => onChange(undefined)}
      >
        ×
      </button>
    </span>
  )
}

function CalcRowView({
  row,
  state,
  itemById,
  iconById,
  onRowChange,
  onPriceChange,
  auctionMarks,
  onRowAuction,
  auctionBusy,
}: {
  row: CalculatorRowResult
  state: CalculatorState
  itemById: Map<string, Item>
  iconById: Map<string, string>
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
  auctionMarks: Record<string, AuctionMark>
  onRowAuction: (itemId: string) => void
  auctionBusy: boolean
}): React.JSX.Element {
  const { t, format, itemName } = useI18n()
  const item = itemById.get(row.itemId)
  const name = itemName(item, row.itemId)
  const rawHave = state.rows[row.path]?.have
  const haveValue = typeof rawHave === 'number' ? rawHave : undefined
  const rowState = state.rows[row.path]
  const boughtFrom = rowState?.bought
  const bought = boughtFrom !== undefined
  const showToggle = row.craftable && row.buy > 0
  const showBought = row.buy > 0 || bought
  const mark = auctionMarks[row.itemId]
  const [historyOpen, setHistoryOpen] = useState(false)

  const setMode = (mode: CalculatorMode): void => {
    onRowChange(row.path, { mode })
  }

  const toggleBought = (): void => {
    if (boughtFrom !== undefined) {
      onRowChange(row.path, {
        have: boughtFrom === null ? undefined : boughtFrom,
        bought: undefined,
      })
      return
    }
    if (row.buy <= 0) return
    onRowChange(row.path, {
      have: row.have + row.buy,
      bought: rawHave === undefined ? null : row.have,
    })
  }

  return (
    <div className="calc-row-wrap">
      <div className={`calc-grid calc-row${bought ? ' calc-row-bought' : ''}`}>
        <div className="calc-item-cell">
          <Chip size="sm" itemId={row.itemId} className="calc-name-chip">
            <ItemIcon className="chip-icon" src={iconById.get(row.itemId)} />
            <span className="chip-name">{name}</span>
          </Chip>
          {(showToggle || showBought) && (
            <div className="calc-row-actions">
              {showToggle && (
                <div className="calc-toggle" role="group" aria-label={t.craftOrBuyAria}>
                  <button
                    type="button"
                    className={row.mode === 'craft' ? 'active' : ''}
                    onClick={() => setMode('craft')}
                  >
                    {t.modeCraft}
                  </button>
                  <span className="calc-toggle-sep">/</span>
                  <button
                    type="button"
                    className={row.mode === 'buy' ? 'active' : ''}
                    onClick={() => setMode('buy')}
                  >
                    {t.modeBuy}
                  </button>
                </div>
              )}
              {showBought && (
                <button
                  type="button"
                  className={`calc-bought${bought ? ' active' : ''}`}
                  aria-pressed={bought}
                  aria-label={bought ? t.boughtUnmarkTitle : t.boughtMarkTitle}
                  title={bought ? t.boughtUnmarkTitle : t.boughtMarkTitle}
                  onClick={toggleBought}
                >
                  <span className="calc-bought-check" aria-hidden="true">
                    ✓
                  </span>
                  <span>{t.boughtButton}</span>
                </button>
              )}
            </div>
          )}
        </div>
        <span className="calc-num">{formatCalcNumber(row.need)}</span>
        <IntegerField
          label={format(t.haveField, { name })}
          value={haveValue}
          tableColumn="have"
          onChange={(value) => onRowChange(row.path, { have: value, bought: undefined })}
        />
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
            onClick={() => onRowAuction(row.itemId)}
          >
            {t.auctionFromButton}
          </button>
          <button
            type="button"
            className="price-history-toggle"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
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
        <span className="calc-num">{formatCalcNumber(row.buy)}</span>
        <span className="calc-num calc-cost">
          {row.cost === undefined ? '—' : `${formatCalcNumber(row.cost)} ₽`}
        </span>
        {row.comparison && (
          <div className="calc-compare">
            <span className={row.comparison.cheaper === 'buy' ? 'cheaper' : ''}>
              {format(t.compareBuy, { value: formatCalcNumber(row.comparison.buyCost) })}
            </span>
            <span className="calc-compare-sep">/</span>
            <span className={row.comparison.cheaper === 'craft' ? 'cheaper' : ''}>
              {row.comparison.craftCost === undefined
                ? t.compareCraftUnknown
                : format(t.compareCraft, { value: formatCalcNumber(row.comparison.craftCost) })}
            </span>
          </div>
        )}
      </div>

      {historyOpen && <PriceHistoryPanel itemId={row.itemId} currentPrice={row.price} />}

      {row.subBlock && (
        <div className="calc-nested">
          <CalcBlockView
            block={row.subBlock}
            state={state}
            itemById={itemById}
            iconById={iconById}
            onRowChange={onRowChange}
            onPriceChange={onPriceChange}
            auctionMarks={auctionMarks}
            onRowAuction={onRowAuction}
            auctionBusy={auctionBusy}
          />
        </div>
      )}
    </div>
  )
}

function CalcBlockView({
  block,
  state,
  itemById,
  iconById,
  onRowChange,
  onPriceChange,
  auctionMarks,
  onRowAuction,
  auctionBusy,
}: {
  block: CalculatorBlockResult
  state: CalculatorState
  itemById: Map<string, Item>
  iconById: Map<string, string>
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
  auctionMarks: Record<string, AuctionMark>
  onRowAuction: (itemId: string) => void
  auctionBusy: boolean
}): React.JSX.Element {
  const { t, format, itemName, crafts } = useI18n()
  const item = itemById.get(block.itemId)
  const localizedName = itemName(item, block.itemId)

  return (
    <div className="calc-block">
      <div className="calc-block-title">
        <strong>{localizedName}</strong>
        {format(t.blockNeed, {
          need: formatCalcNumber(block.needed),
          crafts: crafts(block.crafts),
        })}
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
        {block.rows.map((row) => (
          <CalcRowView
            key={row.path}
            row={row}
            state={state}
            itemById={itemById}
            iconById={iconById}
            onRowChange={onRowChange}
            onPriceChange={onPriceChange}
            auctionMarks={auctionMarks}
            onRowAuction={onRowAuction}
            auctionBusy={auctionBusy}
          />
        ))}
      </div>
    </div>
  )
}

export function CraftCalculator({
  itemId,
  recipe,
  result,
  needed,
  onNeededChange,
  onAddToCart,
  inCart = false,
  state,
  onRowChange,
  onPriceChange,
  onReset,
  onSave,
  itemById,
  iconById,
  salePrice,
  onSalePriceChange,
  auctionMarks,
  onAuctionPrices,
}: CraftCalculatorProps): React.JSX.Element {
  const i18n = useI18n()
  const { t, format, itemName } = i18n
  const [auctionBusy, setAuctionBusy] = useState(false)
  const [auctionMessage, setAuctionMessage] = useState('')
  useEffect(() => {
    if (!auctionMessage) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) setAuctionMessage('')
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [auctionMessage])
  const crafts = needed === undefined ? undefined : calcCrafts(needed, recipe.outputQty)
  const [includeHave, setIncludeHave] = useState(false)
  const profit = useMemo(
    () => calculateProfit(result, needed ?? 0, salePrice, includeHave),
    [result, needed, salePrice, includeHave]
  )
  const displayName = itemName(itemById.get(itemId), itemId)
  const copyList = useMemo(() => {
    if (!result) return { text: '', hasRows: false }
    const entries = collectBlockPurchaseEntries(result)
    const rows = entries.map((entry) => ({
      name: itemName(itemById.get(entry.itemId), entry.itemId),
      qty: entry.qty,
      sum: entry.sum,
    }))
    return {
      text: formatPurchaseList(rows, result.total, t.copyTotalLabel),
      hasRows: entries.length > 0,
    }
  }, [result, itemById, itemName, t.copyTotalLabel])

  const handleCraftsChange = (value: number | undefined): void => {
    onNeededChange(value === undefined ? undefined : value * recipe.outputQty)
  }

  const emptyAuctionIds = result ? collectEmptyAuctionIds(result) : []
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

  return (
    <>
      <article className="card calc-card">
        <div className="card-header calc-header">
          <h3>{t.calculatorTitle}</h3>
          <div className="calc-header-actions">
            <button
              type="button"
              className="calc-save"
              title={t.saveCalculationHint}
              onClick={onSave}
            >
              {t.saveCalculation}
            </button>
            <CopyListButton text={copyList.text} disabled={!copyList.hasRows} />
            <button type="button" className="calc-reset" onClick={onReset}>
              {t.resetAll}
            </button>
          </div>
        </div>

        <div className="calc-qty-row">
          <label className="calc-qty-field">
            <span>{t.craftsField}</span>
            <IntegerField label={t.craftsField} value={crafts} onChange={handleCraftsChange} />
          </label>
          <label className="calc-qty-field">
            <span>{t.piecesField}</span>
            <IntegerField label={t.piecesField} value={needed} onChange={onNeededChange} />
          </label>
          <button
            type="button"
            className="cart-add-button"
            disabled={crafts === undefined || crafts <= 0}
            onClick={() => {
              if (crafts !== undefined && crafts > 0) onAddToCart(crafts)
            }}
          >
            {inCart ? t.updateCartButton : t.addToCartButton}
          </button>
        </div>

        <label className="calc-sale-field">
          <span>{t.salePriceField}</span>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={salePrice === undefined ? '' : String(salePrice)}
            placeholder="—"
            aria-label={format(t.salePriceName, { name: displayName })}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.ctrlKey || event.metaKey || event.altKey) return
              if (event.key.length === 1 && !/[0-9]/.test(event.key)) {
                event.preventDefault()
              }
            }}
            onChange={(event) => {
              const digits = event.target.value.replace(/[^0-9]/g, '')
              onSalePriceChange(digits === '' ? undefined : Number(digits))
            }}
          />
        </label>

        {result && (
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
            <CalcBlockView
              block={result}
              state={state}
              itemById={itemById}
              iconById={iconById}
              onRowChange={onRowChange}
              onPriceChange={onPriceChange}
              auctionMarks={auctionMarks}
              onRowAuction={(itemId) => {
                void runAuctionFetch([itemId], false)
              }}
              auctionBusy={auctionBusy}
            />
            <div className="calc-total">
              <span>
                {t.totalBuyPrefix} <strong>{formatCalcNumber(result.total)} ₽</strong>
              </span>
              {result.missingPrices > 0 && (
                <span className="calc-missing">
                  {format(t.missingPrices, { count: result.missingPrices })}
                </span>
              )}
            </div>
            <div className="calc-profit">
              <div className="calc-profit-head">
                <h4>{t.profitTitle}</h4>
                <label className="profit-toggle">
                  <input
                    type="checkbox"
                    checked={includeHave}
                    onChange={(event) => setIncludeHave(event.target.checked)}
                  />
                  <span>{t.includeHaveAtPrice}</span>
                </label>
              </div>
              <div className="profit-grid">
                <div className="profit-row">
                  <span>{t.profitCost}</span>
                  <strong>{formatCalcNumber(profit.cost)} ₽</strong>
                </div>
                <div className="profit-row">
                  <span>{t.profitRevenue}</span>
                  <strong>
                    {profit.revenue === undefined
                      ? '—'
                      : `${formatCalcNumber(profit.revenue)} ₽`}
                  </strong>
                </div>
                <div className="profit-row">
                  <span>{t.profitValue}</span>
                  <strong
                    className={
                      profit.profit === undefined
                        ? ''
                        : profit.profit < 0
                          ? 'negative'
                          : 'positive'
                    }
                  >
                    {profit.profit === undefined
                      ? '—'
                      : `${formatCalcNumber(profit.profit)} ₽`}
                  </strong>
                </div>
                <div className="profit-row">
                  <span>{t.profitPerUnit}</span>
                  <strong
                    className={
                      profit.profitPerUnit === undefined
                        ? ''
                        : profit.profitPerUnit < 0
                          ? 'negative'
                          : 'positive'
                    }
                  >
                    {profit.profitPerUnit === undefined
                      ? '—'
                      : `${formatCalcNumber(profit.profitPerUnit)} ₽`}
                  </strong>
                </div>
              </div>
              {!profit.costComplete && (
                <p className="calc-missing">
                  {format(t.profitMissingCost, { count: profit.missingPrices })}
                </p>
              )}
              {salePrice === undefined && (
                <p className="calc-missing">{t.profitMissingSalePrice}</p>
              )}
            </div>
          </>
        )}
      </article>
    </>
  )
}

interface CraftNeedsCardProps {
  result: CalculatorBlockResult | null
  itemById: Map<string, Item>
  benchNames: Map<string, string>
  featureNames: Map<string, string>
  perkNames: Map<string, string>
}

export function CraftNeedsCard({
  result,
  itemById,
  benchNames,
  featureNames,
  perkNames,
}: CraftNeedsCardProps): React.JSX.Element | null {
  const { t, format, itemName } = useI18n()
  const summary = useMemo(
    () => (result ? collectCraftRequirements(result) : null),
    [result]
  )

  if (!summary) return null

  const itemNames = (itemIds: string[]): string =>
    itemIds.map((id) => itemName(itemById.get(id), id)).join(', ')

  return (
    <article className="card craft-needs-card">
      <h3>{t.craftNeedsTitle}</h3>
      <div className="recipe-meta craft-needs-energy">
        <span>
          <strong>{t.totalEnergy}</strong> {formatCalcNumber(summary.totalEnergy)}
        </span>
      </div>

      {summary.devices.length > 0 && (
        <div className="craft-needs-group">
          <h4>{t.devicesGroup}</h4>
          <ul className="need-list">
            {summary.devices.map((use) => (
              <li className="need-row" key={use.id}>
                <span className="need-label">
                  {benchNames.get(use.id) || featureNames.get(use.id) || use.id}
                </span>
                <span className="need-items">{itemNames(use.itemIds)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {summary.perks.length > 0 && (
        <div className="craft-needs-group">
          <h4>{t.perksGroup}</h4>
          <ul className="need-list">
            {summary.perks.map((use) => (
              <li className="need-row" key={use.id}>
                <span className="need-label">
                  {perkNames.get(use.id) || use.id}
                  {use.level !== undefined ? format(t.perkLevel, { level: use.level }) : ''}
                </span>
                <span className="need-items">{itemNames(use.itemIds)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {summary.devices.length === 0 && summary.perks.length === 0 && (
        <p className="muted small">{t.noCraftNeeds}</p>
      )}
    </article>
  )
}
