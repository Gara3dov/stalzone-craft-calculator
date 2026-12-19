import { useMemo, useState } from 'react'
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
import { useI18n } from '../i18n'
import { ItemIcon } from './ItemIcon'

interface CraftCalculatorProps {
  itemId: string
  recipe: Recipe
  result: CalculatorBlockResult | null
  needed: number | undefined
  onNeededChange: (needed: number | undefined) => void
  state: CalculatorState
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
  onReset: () => void
  itemById: Map<string, Item>
  iconById: Map<string, string>
  salePrice: number | undefined
  onSalePriceChange: (value: number | undefined) => void
}

export function formatCalcNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const fixed = Number.isInteger(safe) ? String(safe) : safe.toFixed(2).replace(/\.?0+$/, '')
  const [integer, fraction] = fixed.split('.')
  const spaced = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return fraction ? `${spaced},${fraction}` : spaced
}

function IntegerField({
  value,
  onChange,
  label,
}: {
  value: number | undefined
  onChange: (value: number | undefined) => void
  label: string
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

  return (
    <span className="num-field">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={value === undefined ? '' : String(value)}
        onChange={handleChange}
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
}: {
  row: CalculatorRowResult
  state: CalculatorState
  itemById: Map<string, Item>
  iconById: Map<string, string>
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
}): React.JSX.Element {
  const { t, format, itemName } = useI18n()
  const item = itemById.get(row.itemId)
  const name = itemName(item, row.itemId)
  const rawHave = state.rows[row.path]?.have
  const haveValue = typeof rawHave === 'number' ? rawHave : undefined
  const showToggle = row.craftable && row.buy > 0

  const setMode = (mode: CalculatorMode): void => {
    onRowChange(row.path, { mode })
  }

  return (
    <div className="calc-row-wrap">
      <div className="calc-grid calc-row">
        <div className="calc-item-cell">
          <div className="chip chip-sm calc-name-chip">
            <ItemIcon className="chip-icon" src={iconById.get(row.itemId)} />
            <span className="chip-name">{name}</span>
          </div>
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
        </div>
        <span className="calc-num">{formatCalcNumber(row.need)}</span>
        <IntegerField
          label={format(t.haveField, { name })}
          value={haveValue}
          onChange={(value) => onRowChange(row.path, { have: value })}
        />
        <IntegerField
          label={format(t.priceField, { name })}
          value={row.price}
          onChange={(value) => onPriceChange(row.itemId, value)}
        />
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

      {row.subBlock && (
        <div className="calc-nested">
          <CalcBlockView
            block={row.subBlock}
            state={state}
            itemById={itemById}
            iconById={iconById}
            onRowChange={onRowChange}
            onPriceChange={onPriceChange}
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
}: {
  block: CalculatorBlockResult
  state: CalculatorState
  itemById: Map<string, Item>
  iconById: Map<string, string>
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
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
  state,
  onRowChange,
  onPriceChange,
  onReset,
  itemById,
  iconById,
  salePrice,
  onSalePriceChange,
}: CraftCalculatorProps): React.JSX.Element {
  const { t, format, itemName } = useI18n()
  const crafts = needed === undefined ? undefined : calcCrafts(needed, recipe.outputQty)
  const [includeHave, setIncludeHave] = useState(false)
  const profit = useMemo(
    () => calculateProfit(result, needed ?? 0, salePrice, includeHave),
    [result, needed, salePrice, includeHave]
  )
  const displayName = itemName(itemById.get(itemId), itemId)

  const handleCraftsChange = (value: number | undefined): void => {
    onNeededChange(value === undefined ? undefined : value * recipe.outputQty)
  }

  return (
    <>
      <article className="card calc-card">
        <div className="card-header calc-header">
          <h3>{t.calculatorTitle}</h3>
          <button type="button" className="calc-reset" onClick={onReset}>
            {t.resetAll}
          </button>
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
            onChange={(event) => {
              const digits = event.target.value.replace(/[^0-9]/g, '')
              onSalePriceChange(digits === '' ? undefined : Number(digits))
            }}
          />
        </label>

        {result && (
          <>
            <CalcBlockView
              block={result}
              state={state}
              itemById={itemById}
              iconById={iconById}
              onRowChange={onRowChange}
              onPriceChange={onPriceChange}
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
