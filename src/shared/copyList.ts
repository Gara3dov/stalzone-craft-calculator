import type { CalculatorBlockResult } from './craftCalculator'

export interface PurchaseEntry {
  itemId: string
  qty: number
  sum?: number
}

export interface PurchaseListRow {
  name: string
  qty: number
  sum?: number
}

function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const fixed = Number.isInteger(safe) ? String(safe) : safe.toFixed(2).replace(/\.?0+$/, '')
  const [integer, fraction] = fixed.split('.')
  const spaced = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return fraction ? `${spaced},${fraction}` : spaced
}

/** Позиции калькулятора, которые действительно нужно докупить (листья с buy > 0). */
export function collectBlockPurchaseEntries(block: CalculatorBlockResult): PurchaseEntry[] {
  const totals = new Map<string, PurchaseEntry>()

  const add = (itemId: string, qty: number, sum: number | undefined): void => {
    const existing = totals.get(itemId)
    if (!existing) {
      totals.set(itemId, { itemId, qty, sum })
      return
    }
    existing.qty += qty
    if (sum !== undefined) existing.sum = (existing.sum ?? 0) + sum
  }

  const visit = (rows: CalculatorBlockResult['rows']): void => {
    for (const row of rows) {
      if (row.subBlock) {
        visit(row.subBlock.rows)
        continue
      }
      if (row.buy > 0) {
        add(row.itemId, row.buy, row.cost)
      }
    }
  }

  visit(block.rows)
  return [...totals.values()]
}

export function formatPurchaseList(
  rows: PurchaseListRow[],
  total: number,
  totalLabel: string
): string {
  const lines = rows.map((row) => {
    const base = `${row.name} ×${formatNumber(row.qty)}`
    return row.sum === undefined ? base : `${base} — ${formatNumber(row.sum)} ₽`
  })
  lines.push(`${totalLabel}: ${formatNumber(total)} ₽`)
  return lines.join('\n')
}
