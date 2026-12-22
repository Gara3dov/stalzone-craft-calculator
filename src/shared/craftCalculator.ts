import type { Recipe } from './types'
import { findRecipe } from './craftTree'

export type CalculatorMode = 'craft' | 'buy'

export interface CalculatorRowState {
  have?: number
  mode?: CalculatorMode
  /** Отметка «Куплено»: хранит прежнее значение «Есть» (null — поле было пустым). */
  bought?: number | null
}

export interface CalculatorState {
  rows: Record<string, CalculatorRowState>
  prices: Record<string, number | undefined>
}

export interface CalculatorRowComparison {
  buyCost: number
  craftCost?: number
  cheaper?: CalculatorMode
}

export interface CalculatorRowResult {
  itemId: string
  path: string
  need: number
  have: number
  price?: number
  buy: number
  craftable: boolean
  cycle: boolean
  mode: CalculatorMode
  cost?: number
  knownCost: number
  missingPrices: number
  comparison?: CalculatorRowComparison
  subBlock?: CalculatorBlockResult
}

export interface CalculatorBlockResult {
  itemId: string
  needed: number
  crafts: number
  recipe: Recipe
  rows: CalculatorRowResult[]
  total: number
  cost?: number
  missingPrices: number
}

export function calcCrafts(needed: number, outputQty: number): number {
  if (needed <= 0 || outputQty <= 0) return 0
  return Math.ceil(needed / outputQty)
}

function normalizeNonNegativeInteger(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value < 0) return undefined
  return Math.floor(value)
}

function buildRowPath(parentPath: string, index: number, itemId: string): string {
  const segment = `${index}:${itemId}`
  return parentPath ? `${parentPath}/${segment}` : segment
}

function compareCraftAndBuy(
  inputId: string,
  buy: number,
  price: number | undefined,
  recipes: Recipe[],
  state: CalculatorState,
  ancestors: string[],
  rowPath: string,
  subBlock: CalculatorBlockResult | null | undefined
): CalculatorRowComparison | undefined {
  if (price === undefined || buy <= 0) return undefined
  const comparisonBlock =
    subBlock === undefined
      ? calculateBlock(inputId, buy, recipes, state, [...ancestors, inputId], rowPath, false)
      : subBlock
  const buyCost = buy * price
  const craftCost = comparisonBlock?.cost
  if (craftCost === undefined) return { buyCost }
  return {
    buyCost,
    craftCost,
    cheaper: craftCost < buyCost ? 'craft' : buyCost < craftCost ? 'buy' : undefined,
  }
}

function calculateBlock(
  itemId: string,
  needed: number,
  recipes: Recipe[],
  state: CalculatorState,
  ancestors: string[],
  path: string,
  includeComparison = true
): CalculatorBlockResult | null {
  const recipe = findRecipe(itemId, recipes)
  if (!recipe) return null

  const safeNeeded = Math.max(0, needed)
  const crafts = calcCrafts(safeNeeded, recipe.outputQty)

  const rows: CalculatorRowResult[] = recipe.inputs.map((input, index) => {
    const rowPath = buildRowPath(path, index, input.id)
    const rowState = state.rows[rowPath] || {}
    const have = normalizeNonNegativeInteger(rowState.have) ?? 0
    const price = normalizeNonNegativeInteger(state.prices[input.id])
    const need = input.qty * crafts
    const buy = Math.max(0, need - have)
    const cycle = ancestors.includes(input.id)
    const craftable = !cycle && !!findRecipe(input.id, recipes)
    const mode: CalculatorMode = craftable ? rowState.mode || 'craft' : 'buy'

    if (buy <= 0) {
      return {
        itemId: input.id,
        path: rowPath,
        need,
        have,
        price,
        buy,
        craftable,
        cycle,
        mode,
        cost: 0,
        knownCost: 0,
        missingPrices: 0,
      }
    }

    if (!craftable || mode === 'buy') {
      const comparison =
        includeComparison && craftable && price !== undefined
          ? compareCraftAndBuy(
              input.id,
              buy,
              price,
              recipes,
              state,
              ancestors,
              rowPath,
              undefined
            )
          : undefined
      if (price === undefined) {
        return {
          itemId: input.id,
          path: rowPath,
          need,
          have,
          price,
          buy,
          craftable,
          cycle,
          mode,
          knownCost: 0,
          missingPrices: 1,
        }
      }
      const cost = buy * price
      return {
        itemId: input.id,
        path: rowPath,
        need,
        have,
        price,
        buy,
        craftable,
        cycle,
        mode,
        cost,
        knownCost: cost,
        missingPrices: 0,
        comparison,
      }
    }

    const subBlock = calculateBlock(
      input.id,
      buy,
      recipes,
      state,
      [...ancestors, input.id],
      rowPath,
      includeComparison
    )

    if (!subBlock) {
      // Рецепт есть, но защита от неожиданных данных: считаем строку покупной.
      if (price === undefined) {
        return {
          itemId: input.id,
          path: rowPath,
          need,
          have,
          price,
          buy,
          craftable: false,
          cycle,
          mode: 'buy',
          knownCost: 0,
          missingPrices: 1,
        }
      }
      const cost = buy * price
      return {
        itemId: input.id,
        path: rowPath,
        need,
        have,
        price,
        buy,
        craftable: false,
        cycle,
        mode: 'buy',
        cost,
        knownCost: cost,
        missingPrices: 0,
      }
    }

    return {
      itemId: input.id,
      path: rowPath,
      need,
      have,
      price,
      buy,
      craftable,
      cycle,
      mode,
      cost: subBlock.cost,
      knownCost: subBlock.total,
      missingPrices: subBlock.missingPrices,
      comparison:
        includeComparison && price !== undefined
          ? compareCraftAndBuy(
              input.id,
              buy,
              price,
              recipes,
              state,
              ancestors,
              rowPath,
              subBlock
            )
          : undefined,
      subBlock,
    }
  })

  const total = rows.reduce((sum, row) => sum + row.knownCost, 0)
  const missingPrices = rows.reduce((sum, row) => sum + row.missingPrices, 0)

  return {
    itemId,
    needed: safeNeeded,
    crafts,
    recipe,
    rows,
    total,
    cost: missingPrices > 0 ? undefined : total,
    missingPrices,
  }
}

export function calculateCraftCalculator(
  itemId: string,
  needed: number,
  recipes: Recipe[],
  state: CalculatorState
): CalculatorBlockResult | null {
  return calculateBlock(itemId, needed, recipes, state, [itemId], '')
}
