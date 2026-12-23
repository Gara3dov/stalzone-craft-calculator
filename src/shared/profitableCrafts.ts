// Чистые функции раздела «Выгодные крафты»: подбор предметов, развёртка
// полного крафта до базовых ресурсов и расчёт себестоимости, прибыли и маржи.

import { expandCartPositions } from './cartCalculator'
import type { Item, Recipe } from './types'

export const PROFITABLE_CRAFTS_LIMIT = 100

export type ProfitableSortKey = 'profit' | 'margin'

export interface ProfitableCraftBaseResource {
  itemId: string
  qty: number
}

export interface ProfitableCraftCandidate {
  item: Item
  recipe: Recipe
  outputQty: number
  /** Базовые ресурсы на один крафт (с учётом целочисленных промежуточных крафтов). */
  baseResources: ProfitableCraftBaseResource[]
  /** Уникальные ID, цены которых нужны для расчёта этого предмета. */
  priceIds: string[]
}

export interface ProfitableCraftRow {
  itemId: string
  outputQty: number
  /** Стоимость базовых ресурсов на один крафт. */
  craftCost: number
  /** Себестоимость единицы с учётом выхода за крафт. */
  unitCost: number
  salePrice: number
  profit: number
  /** Маржа в процентах от цены продажи. */
  margin: number
}

export interface ProfitableCraftResult {
  rows: ProfitableCraftRow[]
  missingCount: number
  consideredCount: number
}

export interface ProfitableCraftOptions {
  subcategory: string
  rank?: string
  limit?: number
}

function normalizeOutputQty(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1
}

function isUsablePrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * Возвращает крафтящиеся предметы выбранной подкатегории (и ранга, если задан)
 * в количестве не более limit (по умолчанию 100).
 */
export function getProfitableCraftCandidates(
  items: Item[],
  recipes: Recipe[],
  options: ProfitableCraftOptions
): ProfitableCraftCandidate[] {
  const itemMap = new Map(items.map((item) => [item.id, item]))
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.max(0, Math.floor(options.limit))
      : PROFITABLE_CRAFTS_LIMIT
  const candidates: ProfitableCraftCandidate[] = []

  for (const recipe of recipes) {
    if (recipe.subcategory !== options.subcategory) continue
    const item = itemMap.get(recipe.output)
    if (!item) continue
    if (options.rank && (item.color || 'DEFAULT') !== options.rank) continue

    const outputQty = normalizeOutputQty(recipe.outputQty)
    const expanded = expandCartPositions({ [recipe.output]: 1 }, recipes)
    const baseResources = [...expanded.entries()]
      .filter(([, qty]) => Number.isFinite(qty) && qty > 0)
      .map(([itemId, qty]) => ({ itemId, qty }))
      .sort((a, b) => a.itemId.localeCompare(b.itemId))
    const priceIds = [
      ...new Set([recipe.output, ...baseResources.map((resource) => resource.itemId)]),
    ]
    candidates.push({ item, recipe, outputQty, baseResources, priceIds })
    if (candidates.length >= limit) break
  }

  return candidates
}

/** Уникальные ID предметов, для которых нужно запросить цену аукциона. */
export function collectProfitableCraftPriceIds(
  candidates: ProfitableCraftCandidate[]
): string[] {
  const ids = new Set<string>()
  for (const candidate of candidates) {
    for (const priceId of candidate.priceIds) ids.add(priceId)
  }
  return [...ids]
}

export function sortProfitableCraftRows(
  rows: ProfitableCraftRow[],
  sortBy: ProfitableSortKey = 'profit'
): ProfitableCraftRow[] {
  return [...rows].sort((a, b) => {
    const primary = sortBy === 'margin' ? b.margin - a.margin : b.profit - a.profit
    if (primary !== 0) return primary
    const profitDiff = b.profit - a.profit
    if (profitDiff !== 0) return profitDiff
    return a.itemId.localeCompare(b.itemId)
  })
}

/**
 * Считает прибыль и маржу по ценам (₽ за 1 шт.). Предметы, для которых нет
 * валидной цены готового предмета или любого базового ресурса, пропускаются
 * и учитываются в missingCount.
 */
export function calculateProfitableCrafts(
  candidates: ProfitableCraftCandidate[],
  prices: Record<string, number>,
  sortBy: ProfitableSortKey = 'profit'
): ProfitableCraftResult {
  const rows: ProfitableCraftRow[] = []
  let missingCount = 0

  for (const candidate of candidates) {
    const salePrice = prices[candidate.recipe.output]
    if (!isUsablePrice(salePrice)) {
      missingCount += 1
      continue
    }

    let craftCost = 0
    let complete = true
    for (const resource of candidate.baseResources) {
      const resourcePrice = prices[resource.itemId]
      if (!isUsablePrice(resourcePrice)) {
        complete = false
        break
      }
      craftCost += resource.qty * resourcePrice
    }
    if (!complete) {
      missingCount += 1
      continue
    }

    const unitCost = craftCost / candidate.outputQty
    const profit = salePrice - unitCost
    const margin = (profit / salePrice) * 100
    rows.push({
      itemId: candidate.recipe.output,
      outputQty: candidate.outputQty,
      craftCost,
      unitCost,
      salePrice,
      profit,
      margin,
    })
  }

  return {
    rows: sortProfitableCraftRows(rows, sortBy),
    missingCount,
    consideredCount: candidates.length,
  }
}
