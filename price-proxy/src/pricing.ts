// Логика расчёта цены аукциона. Портирована из src/shared/auction.ts приложения,
// чтобы значения совпадали с калькулятором (цена за 1 шт., медиана/минимум выкупа).

export const AUCTION_REGIONS = ['RU', 'EU', 'NA', 'SEA', 'NEA'] as const
export type AuctionRegion = (typeof AUCTION_REGIONS)[number]

export function isAuctionRegion(value: unknown): value is AuctionRegion {
  return typeof value === 'string' && (AUCTION_REGIONS as readonly string[]).includes(value)
}

export const AUCTION_PROD_BASE_URL = 'https://eapi.stalcraft.net'
export const AUCTION_TOKEN_URL = 'https://exbo.net/oauth/token'

export const AUCTION_HISTORY_LIMIT = 20
export const AUCTION_LOTS_LIMIT = 200
export const AUCTION_PRICE_TTL_MS = 20 * 60 * 1000
export const AUCTION_NO_DATA_TTL_MS = 30 * 60 * 1000

export type AuctionPriceSource = 'history' | 'lots'

export function buildAuctionHistoryUrl(
  baseUrl: string,
  region: AuctionRegion,
  itemId: string,
  limit: number = AUCTION_HISTORY_LIMIT
): string {
  const safeLimit =
    Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : AUCTION_HISTORY_LIMIT
  return `${baseUrl}/${encodeURIComponent(region)}/auction/${encodeURIComponent(
    itemId
  )}/history?limit=${safeLimit}&additional=true`
}

export function buildAuctionLotsUrl(
  baseUrl: string,
  region: AuctionRegion,
  itemId: string
): string {
  return `${baseUrl}/${encodeURIComponent(region)}/auction/${encodeURIComponent(
    itemId
  )}/lots?limit=${AUCTION_LOTS_LIMIT}&additional=true`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toPositiveFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

function isNeutralValue(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === false ||
    value === '' ||
    value === 0 ||
    value === '0'
  )
}

function isBaseAuctionAdditional(additional: unknown): boolean {
  if (additional === undefined || additional === null) return true
  if (!isRecord(additional)) return false
  for (const [key, value] of Object.entries(additional)) {
    if (key === 'buyer') continue
    if (key === 'compens_2024_upgrade_attempts') {
      if (isNeutralValue(value) || value === -1 || value === '-1') continue
      return false
    }
    if (isNeutralValue(value)) continue
    return false
  }
  return true
}

function parseTimeMs(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

/**
 * Медиана цены за 1 шт. по последним 20 продажам из /auction/{item}/history.
 * API отдаёт price как сумму за весь лот, поэтому цена за 1 шт. = price / amount.
 * Записи без цены/количества и небазовые варианты (additional) пропускаются.
 */
export function selectAuctionHistoryPrice(
  payload: unknown
): { price: number; salesCount: number } | null {
  if (!isRecord(payload) || !Array.isArray(payload.prices)) return null
  const candidates: { unitPrice: number; time: number; index: number }[] = []
  payload.prices.forEach((entry, index) => {
    if (!isRecord(entry)) return
    if (!isBaseAuctionAdditional(entry.additional)) return
    const amount = toPositiveFiniteNumber(entry.amount)
    const price = toPositiveFiniteNumber(entry.price)
    if (amount === null || price === null) return
    if (!Number.isInteger(amount)) return
    const unitPrice = price / amount
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return
    candidates.push({ unitPrice, time: parseTimeMs(entry.time) ?? 0, index })
  })
  if (candidates.length === 0) return null
  // Свежие продажи первыми; при равных/неизвестных временах сохраняем порядок ответа.
  candidates.sort((a, b) => b.time - a.time || a.index - b.index)
  const recent = candidates.slice(0, AUCTION_HISTORY_LIMIT)
  const prices = recent.map((entry) => entry.unitPrice).sort((a, b) => a - b)
  const mid = Math.floor(prices.length / 2)
  const median =
    prices.length % 2 === 1 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2
  const rounded = Math.max(1, Math.round(median))
  return { price: rounded, salesCount: prices.length }
}

/**
 * Запасной вариант: минимальная цена выкупа за 1 шт. среди активных лотов.
 * buyoutPrice — сумма за весь лот, цена за 1 шт. = buyoutPrice / amount.
 * Лоты без выкупа (0/отсутствует), небазовые варианты и некорректные данные
 * пропускаются; минимум ищется по всем полученным лотам.
 */
export function selectAuctionBuyoutPrice(
  payload: unknown
): { price: number; lotsCount: number } | null {
  if (!isRecord(payload) || !Array.isArray(payload.lots)) return null
  let minUnitPrice: number | null = null
  let lotsCount = 0
  for (const lot of payload.lots) {
    if (!isRecord(lot)) continue
    if (!isBaseAuctionAdditional(lot.additional)) continue
    const amount = toPositiveFiniteNumber(lot.amount)
    const buyout = toPositiveFiniteNumber(lot.buyoutPrice)
    if (amount === null || buyout === null) continue
    if (!Number.isInteger(amount)) continue
    const unitPrice = buyout / amount
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) continue
    lotsCount += 1
    if (minUnitPrice === null || unitPrice < minUnitPrice) minUnitPrice = unitPrice
  }
  if (minUnitPrice === null || lotsCount === 0) return null
  return { price: Math.max(1, Math.round(minUnitPrice)), lotsCount }
}

export interface OAuthToken {
  accessToken: string
  expiresInSec: number
}

export function parseOAuthTokenResponse(payload: unknown): OAuthToken | null {
  if (!isRecord(payload)) return null
  const token = payload.access_token
  if (typeof token !== 'string' || token.trim() === '') return null
  const expiresRaw = payload.expires_in
  const expires =
    typeof expiresRaw === 'number'
      ? expiresRaw
      : typeof expiresRaw === 'string' && expiresRaw.trim() !== ''
        ? Number(expiresRaw)
        : NaN
  return {
    accessToken: token.trim(),
    expiresInSec: Number.isFinite(expires) && expires > 0 ? expires : 3600,
  }
}
