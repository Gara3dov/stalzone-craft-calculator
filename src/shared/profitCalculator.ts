import type { CalculatorBlockResult } from './craftCalculator'

export interface ProfitCalculation {
  quantity: number
  salePrice?: number
  cost: number
  haveCost: number
  missingPrices: number
  costComplete: boolean
  revenue?: number
  profit?: number
  profitPerUnit?: number
}

function addHaveCost(
  block: CalculatorBlockResult,
  visited: Set<string>
): { cost: number; missingPrices: number } {
  let cost = 0
  let missingPrices = 0

  for (const row of block.rows) {
    if (row.path && visited.has(row.path)) continue
    if (row.path) visited.add(row.path)

    const usedHave = Math.min(row.have, row.need)
    if (usedHave > 0) {
      if (row.price === undefined) missingPrices += 1
      else cost += usedHave * row.price
    }

    if (row.subBlock) {
      const nested = addHaveCost(row.subBlock, visited)
      cost += nested.cost
      missingPrices += nested.missingPrices
    }
  }

  return { cost, missingPrices }
}

export function calculateProfit(
  root: CalculatorBlockResult | null,
  quantity: number,
  salePrice: number | undefined,
  includeHave: boolean
): ProfitCalculation {
  const safeQuantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 0
  const normalizedSalePrice =
    salePrice !== undefined && Number.isFinite(salePrice) && salePrice >= 0
      ? salePrice
      : undefined

  if (!root) {
    return {
      quantity: safeQuantity,
      salePrice: normalizedSalePrice,
      cost: 0,
      haveCost: 0,
      missingPrices: 0,
      costComplete: true,
      revenue:
        normalizedSalePrice === undefined ? undefined : normalizedSalePrice * safeQuantity,
      profit: undefined,
      profitPerUnit: undefined,
    }
  }

  const have = includeHave
    ? addHaveCost(root, new Set<string>())
    : { cost: 0, missingPrices: 0 }
  const cost = root.total + have.cost
  const missingPrices = root.missingPrices + have.missingPrices
  const costComplete = missingPrices === 0
  const revenue =
    normalizedSalePrice === undefined ? undefined : normalizedSalePrice * safeQuantity
  const profit =
    revenue !== undefined && costComplete ? revenue - cost : undefined
  const profitPerUnit =
    profit !== undefined && safeQuantity > 0 ? profit / safeQuantity : undefined

  return {
    quantity: safeQuantity,
    salePrice: normalizedSalePrice,
    cost,
    haveCost: have.cost,
    missingPrices,
    costComplete,
    revenue,
    profit,
    profitPerUnit,
  }
}
