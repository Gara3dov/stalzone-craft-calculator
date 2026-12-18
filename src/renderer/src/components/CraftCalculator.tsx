import { useMemo } from 'react'
import {
  calcCrafts,
  calculateCraftCalculator,
  type CalculatorBlockResult,
  type CalculatorRowResult,
  type CalculatorRowState,
  type CalculatorState,
  type CalculatorMode,
} from '../../../shared/craftCalculator'
import type { Item, Recipe } from '../../../shared/types'
import { ItemIcon } from './ItemIcon'

interface CraftCalculatorProps {
  itemId: string
  recipe: Recipe
  needed: number | undefined
  onNeededChange: (needed: number | undefined) => void
  state: CalculatorState
  onRowChange: (path: string, patch: Partial<CalculatorRowState>) => void
  onPriceChange: (itemId: string, price: number | undefined) => void
  onReset: () => void
  itemById: Map<string, Item>
  iconById: Map<string, string>
  recipes: Recipe[]
}

export function formatCalcNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const fixed = Number.isInteger(safe) ? String(safe) : safe.toFixed(2).replace(/\.?0+$/, '')
  const [integer, fraction] = fixed.split('.')
  const spaced = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return fraction ? `${spaced},${fraction}` : spaced
}

function craftsLabel(value: number): string {
  const mod10 = value % 10
  const mod100 = value % 100
  if (mod10 === 1 && mod100 !== 11) return `${formatCalcNumber(value)} крафт`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${formatCalcNumber(value)} крафта`
  }
  return `${formatCalcNumber(value)} крафтов`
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
        aria-label={`Очистить: ${label}`}
        title="Очистить"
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
  const item = itemById.get(row.itemId)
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
            <span className="chip-name">{item?.name || row.itemId}</span>
          </div>
          {showToggle && (
            <div className="calc-toggle" role="group" aria-label="Крафтить или купить">
              <button
                type="button"
                className={row.mode === 'craft' ? 'active' : ''}
                onClick={() => setMode('craft')}
              >
                крафтить
              </button>
              <span className="calc-toggle-sep">/</span>
              <button
                type="button"
                className={row.mode === 'buy' ? 'active' : ''}
                onClick={() => setMode('buy')}
              >
                купить
              </button>
            </div>
          )}
        </div>
        <span className="calc-num">{formatCalcNumber(row.need)}</span>
        <IntegerField
          label={`Есть: ${item?.name || row.itemId}`}
          value={haveValue}
          onChange={(value) => onRowChange(row.path, { have: value })}
        />
        <IntegerField
          label={`Цена за 1 шт.: ${item?.name || row.itemId}`}
          value={row.price}
          onChange={(value) => onPriceChange(row.itemId, value)}
        />
        <span className="calc-num">{formatCalcNumber(row.buy)}</span>
        <span className="calc-num calc-cost">
          {row.cost === undefined ? '—' : `${formatCalcNumber(row.cost)} ₽`}
        </span>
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
  const item = itemById.get(block.itemId)
  const itemName = item?.name || block.itemId

  return (
    <div className="calc-block">
      <div className="calc-block-title">
        <strong>{itemName}</strong>: нужно {formatCalcNumber(block.needed)} →{' '}
        {craftsLabel(block.crafts)}
      </div>
      <div className="calc-table">
        <div className="calc-grid calc-head">
          <span>Иконка и название</span>
          <span>Нужно</span>
          <span>Есть</span>
          <span>Цена за 1 шт., ₽</span>
          <span>Докупить</span>
          <span>Сумма, ₽</span>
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
  needed,
  onNeededChange,
  state,
  onRowChange,
  onPriceChange,
  onReset,
  itemById,
  iconById,
  recipes,
}: CraftCalculatorProps): React.JSX.Element {
  const crafts = needed === undefined ? undefined : calcCrafts(needed, recipe.outputQty)
  const result = useMemo(
    () => calculateCraftCalculator(itemId, needed ?? 0, recipes, state),
    [itemId, needed, recipes, state]
  )

  const handleCraftsChange = (value: number | undefined): void => {
    onNeededChange(value === undefined ? undefined : value * recipe.outputQty)
  }

  return (
    <article className="card calc-card">
      <div className="card-header calc-header">
        <h3>Калькулятор</h3>
        <button type="button" className="calc-reset" onClick={onReset}>
          Сбросить всё
        </button>
      </div>

      <div className="calc-qty-row">
        <label className="calc-qty-field">
          <span>Крафтов</span>
          <IntegerField label="Крафтов" value={crafts} onChange={handleCraftsChange} />
        </label>
        <label className="calc-qty-field">
          <span>Штук</span>
          <IntegerField label="Штук" value={needed} onChange={onNeededChange} />
        </label>
      </div>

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
              Всего докупить на <strong>{formatCalcNumber(result.total)} ₽</strong>
            </span>
            {result.missingPrices > 0 && (
              <span className="calc-missing">цен не указано: {result.missingPrices}</span>
            )}
          </div>
        </>
      )}
    </article>
  )
}
