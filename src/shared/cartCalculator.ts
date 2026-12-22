import type { Recipe } from './types'
import { findRecipe } from './craftTree'
import { calcCrafts } from './craftCalculator'

export type CartBoughtMarks = Record<string, number | null>

export interface CartState {
  items: Record<string, number>
  have: Record<string, number>
  prices: Record<string, number>
  /** Отметки «Куплено»: прежнее значение «Есть» (null — поле было пустым). */
  bought?: CartBoughtMarks
}

export interface CartResourceRow {
  itemId: string
  need: number
  have: number
  price?: number
  buy: number
  sum?: number
}

export interface CartSummary {
  rows: CartResourceRow[]
  total: number
  missingPrices: number
  complete: boolean
}

export const EMPTY_CART_STATE: CartState = { items: {}, have: {}, prices: {}, bought: {} }

function normalizeNonNegativeInteger(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value < 0) return undefined
  return Math.floor(value)
}

/**
 * Раскладывает позиции корзины (предмет → число крафтов) до базовых ресурсов.
 * Одинаковые базовые ресурсы суммируются. Циклы обрываются: повторный предмет
 * в цепочке считается базовым ресурсом.
 */
export function expandCartPositions(
  items: Record<string, number>,
  recipes: Recipe[]
): Map<string, number> {
  const totals = new Map<string, number>()

  const add = (itemId: string, qty: number): void => {
    if (qty <= 0) return
    totals.set(itemId, (totals.get(itemId) ?? 0) + qty)
  }

  const expandNeed = (itemId: string, need: number, ancestors: string[]): void => {
    if (need <= 0) return
    const recipe = findRecipe(itemId, recipes)
    if (!recipe || ancestors.includes(itemId)) {
      add(itemId, need)
      return
    }
    const crafts = calcCrafts(need, recipe.outputQty)
    if (crafts <= 0) return
    for (const input of recipe.inputs) {
      expandNeed(input.id, input.qty * crafts, [...ancestors, itemId])
    }
  }

  for (const [itemId, rawCrafts] of Object.entries(items)) {
    const crafts = normalizeNonNegativeInteger(rawCrafts)
    if (crafts === undefined || crafts <= 0) continue
    const recipe = findRecipe(itemId, recipes)
    if (!recipe) {
      add(itemId, crafts)
      continue
    }
    for (const input of recipe.inputs) {
      expandNeed(input.id, input.qty * crafts, [itemId])
    }
  }

  return totals
}

export function calculateCart(
  items: Record<string, number>,
  have: Record<string, number>,
  prices: Record<string, number>,
  recipes: Recipe[]
): CartSummary {
  const totals = expandCartPositions(items, recipes)
  const rows: CartResourceRow[] = []
  let total = 0
  let missingPrices = 0

  const sorted = [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [itemId, need] of sorted) {
    const haveValue = normalizeNonNegativeInteger(have[itemId]) ?? 0
    const price = normalizeNonNegativeInteger(prices[itemId])
    const buy = Math.max(0, need - haveValue)
    const sum = buy === 0 ? 0 : price === undefined ? undefined : buy * price
    if (buy > 0 && price === undefined) missingPrices += 1
    if (sum !== undefined) total += sum
    rows.push({
      itemId,
      need,
      have: haveValue,
      price,
      buy,
      sum,
    })
  }

  return {
    rows,
    total,
    missingPrices,
    complete: missingPrices === 0,
  }
}
