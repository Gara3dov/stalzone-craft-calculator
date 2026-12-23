// Чистые функции статистики графика цены: min, медиана, max, перцентили
// и оценка текущей цены относительно распределения продаж.

export type PriceHistoryVerdict = 'cheap' | 'normal' | 'expensive' | 'unknown'

export interface PriceHistoryStats {
  count: number
  min: number
  max: number
  median: number
  p25: number
  p75: number
  verdict: PriceHistoryVerdict
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0]
  const index = (sorted.length - 1) * fraction
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return sorted[lower]
  const weight = index - lower
  return sorted[lower] + (sorted[upper] - sorted[lower]) * weight
}

/**
 * Считает статистику по ценам за 1 шт. (перцентили — линейной интерполяцией).
 * Текущая цена ниже 25-го перцентиля — cheap, выше 75-го — expensive,
 * иначе normal; если цена не задана/некорректна — unknown.
 */
export function calculatePriceHistoryStats(
  prices: readonly number[],
  currentPrice?: number
): PriceHistoryStats | null {
  const valid = prices.filter((value) => typeof value === 'number' && Number.isFinite(value) && value > 0)
  if (valid.length === 0) return null
  const sorted = [...valid].sort((a, b) => a - b)
  const min = sorted[0]
  const max = sorted[sorted.length - 1]
  const p25 = percentile(sorted, 0.25)
  const median = percentile(sorted, 0.5)
  const p75 = percentile(sorted, 0.75)
  let verdict: PriceHistoryVerdict = 'unknown'
  if (
    typeof currentPrice === 'number' &&
    Number.isFinite(currentPrice) &&
    currentPrice > 0
  ) {
    if (currentPrice < p25) verdict = 'cheap'
    else if (currentPrice > p75) verdict = 'expensive'
    else verdict = 'normal'
  }
  return {
    count: sorted.length,
    min,
    max,
    median,
    p25,
    p75,
    verdict,
  }
}
