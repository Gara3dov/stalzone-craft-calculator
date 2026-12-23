// Чистые функции и константы интеграции с официальным API аукциона STALZONE (EXBO).
// Без зависимостей от Electron/React: используются главным процессом и тестами.

export const AUCTION_REGIONS = ['RU', 'EU', 'NA', 'SEA', 'NEA'] as const
export type AuctionRegion = (typeof AUCTION_REGIONS)[number]
export const DEFAULT_AUCTION_REGION: AuctionRegion = 'RU'

export function isAuctionRegion(value: unknown): value is AuctionRegion {
  return typeof value === 'string' && (AUCTION_REGIONS as readonly string[]).includes(value)
}

export function normalizeAuctionRegion(value: unknown): AuctionRegion {
  return isAuctionRegion(value) ? value : DEFAULT_AUCTION_REGION
}

export const AUCTION_PROD_BASE_URL = 'https://eapi.stalcraft.net'
export const AUCTION_DEMO_BASE_URL = 'https://dapi.stalzone.com'
export const AUCTION_TOKEN_URL = 'https://exbo.net/oauth/token'
export const PRICE_SERVER_URL = 'https://stalzone-prices.craftcalc.workers.dev'
export const PRICE_SERVER_BATCH_SIZE = 20
// Публичная страница документации, на которой опубликован демо-токен приложения.
export const AUCTION_DEMO_DOCS_URL = 'https://eapi.stalcraft.net/_sources/overview.rst.txt'
export const AUCTION_DOCS_URL = 'https://eapi.stalcraft.net/'
export const AUCTION_REGISTRATION_URL = 'https://eapi.stalcraft.net/registration.html'

export const AUCTION_HISTORY_LIMIT = 20
export const AUCTION_CHART_HISTORY_LIMIT = 100
export const AUCTION_LOTS_LIMIT = 200
export const AUCTION_PRICE_TTL_MS = 10 * 60 * 1000
export const AUCTION_MIN_REQUEST_GAP_MS = 350
export const AUCTION_MAX_RETRIES = 3
export const AUCTION_BASE_BACKOFF_MS = 500

export type AuctionPriceSourceMode = 'keys' | 'server'

export type AuctionErrorCode =
  | 'noKeys'
  | 'noInternet'
  | 'unauthorized'
  | 'forbidden'
  | 'rateLimited'
  | 'badRequest'
  | 'serverUnavailable'
  | 'noData'
  | 'demoToken'
  | 'serverError'
  | 'unknown'

export interface AuctionError {
  code: AuctionErrorCode
  status?: number
}

export type AuctionPriceSource = 'history' | 'lots'

/** Пометка цены, подставленной с аукциона: значение и время обновления (мс). */
export interface AuctionMark {
  price: number
  at: number
  stale?: boolean
}

export interface AuctionPriceSuccess {
  ok: true
  itemId: string
  /** Цена за 1 шт., целое число рублей. */
  price: number
  source: AuctionPriceSource
  /** Количество продаж, по которым посчитана медиана (для истории). */
  salesCount: number
  /** Количество подходящих лотов (для запасного варианта по выкупу). */
  lotsCount: number
  fetchedAt: number
  region: AuctionRegion
  /** Цена получена из устаревшего кэша общего сервера цен. */
  stale?: boolean
}

export interface AuctionPriceFailure {
  ok: false
  itemId: string
  error: AuctionError
}

export type AuctionPriceResult = AuctionPriceSuccess | AuctionPriceFailure

export interface AuctionPriceRequest {
  itemIds: string[]
}

export interface AuctionPriceResponse {
  results: AuctionPriceResult[]
}

/** Одна продажа для графика цены: время (мс) и цена за 1 шт. (₽). */
export interface AuctionHistoryPoint {
  time: number
  price: number
}

export interface AuctionHistorySuccess {
  ok: true
  itemId: string
  region: AuctionRegion
  points: AuctionHistoryPoint[]
  fetchedAt: number
}

export interface AuctionHistoryFailure {
  ok: false
  itemId: string
  error: AuctionError
}

export type AuctionHistoryResult = AuctionHistorySuccess | AuctionHistoryFailure

export interface AuctionHistoryRequest {
  itemId: string
}

export interface AuctionHistoryResponse {
  result: AuctionHistoryResult
}

export type AuctionKeyStorage = 'encrypted' | 'plaintext' | 'none'

export interface AuctionSettingsView {
  clientId: string
  hasClientSecret: boolean
  region: AuctionRegion
  demoMode: boolean
  priceSource: AuctionPriceSourceMode
  serverUrl: string
  /** Как хранятся ключи в userData: зашифрованы safeStorage, открытым файлом или ключей нет. */
  keyStorage: AuctionKeyStorage
}

export interface AuctionSettingsInput {
  clientId?: string
  clientSecret?: string
  region?: string
  demoMode?: boolean
  priceSource?: string
  serverUrl?: string
  clearKeys?: boolean
}

export interface PriceServerCheckRequest {
  serverUrl?: string
}

export type PriceServerCheckResult = { ok: true } | { ok: false; error: AuctionError }

export interface AuctionApi {
  getAuctionSettings(): Promise<AuctionSettingsView>
  saveAuctionSettings(input: AuctionSettingsInput): Promise<AuctionSettingsView>
  fetchAuctionPrices(request: AuctionPriceRequest): Promise<AuctionPriceResponse>
  fetchAuctionHistory(request: AuctionHistoryRequest): Promise<AuctionHistoryResponse>
  checkPriceServer(request?: PriceServerCheckRequest): Promise<PriceServerCheckResult>
}

export function isAuctionPriceSourceMode(value: unknown): value is AuctionPriceSourceMode {
  return value === 'keys' || value === 'server'
}

/** Нормализует адрес сервера цен; при некорректном значении возвращает адрес по умолчанию. */
export function normalizePriceServerUrl(value: unknown): string {
  if (typeof value !== 'string') return PRICE_SERVER_URL
  let raw = value.trim()
  if (!raw || raw.length > 2048) return PRICE_SERVER_URL
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return PRICE_SERVER_URL
    if (!url.hostname) return PRICE_SERVER_URL
    const path = url.pathname.replace(/\/+$/, '')
    return `${url.origin}${path === '/' ? '' : path}`
  } catch {
    return PRICE_SERVER_URL
  }
}

export function buildPriceServerHealthUrl(baseUrl: string): string {
  return `${normalizePriceServerUrl(baseUrl)}/health`
}

export function buildPriceServerPricesUrl(baseUrl: string): string {
  return `${normalizePriceServerUrl(baseUrl)}/v1/prices`
}

export function classifyPriceServerHttpStatus(status: number): AuctionError {
  if (status === 400) return { code: 'badRequest', status }
  if (status === 429) return { code: 'rateLimited', status }
  if (status >= 500) return { code: 'serverError', status }
  return { code: 'unknown', status }
}

/**
 * Преобразует ответ общего сервера цен в тот же формат, что и прямые запросы к API.
 * Наружу отдаются только производные данные (цена, источник, число замеров, время).
 */
export function parsePriceServerPrices(
  payload: unknown,
  itemIds: string[],
  region: AuctionRegion,
  now: number = Date.now()
): AuctionPriceResult[] {
  const prices = isRecord(payload) && isRecord(payload.prices) ? payload.prices : null
  return itemIds.map((itemId) => {
    const entry = prices?.[itemId]
    if (!isRecord(entry)) return { ok: false, itemId, error: { code: 'noData' } }
    const unitPrice = toPositiveFiniteNumber(entry.unitPrice)
    const source =
      entry.source === 'history' || entry.source === 'lots' ? entry.source : null
    if (unitPrice === null || source === null) {
      return { ok: false, itemId, error: { code: 'noData' } }
    }
    const updatedAtRaw = typeof entry.updatedAt === 'string' ? Date.parse(entry.updatedAt) : NaN
    const fetchedAt = Number.isFinite(updatedAtRaw) ? updatedAtRaw : now
    const samples =
      typeof entry.samples === 'number' && Number.isFinite(entry.samples) && entry.samples >= 0
        ? Math.floor(entry.samples)
        : 0
    const success: AuctionPriceSuccess = {
      ok: true,
      itemId,
      price: Math.max(1, Math.round(unitPrice)),
      source,
      salesCount: source === 'history' ? samples : 0,
      lotsCount: source === 'lots' ? samples : 0,
      fetchedAt,
      region,
    }
    if (entry.stale === true) success.stale = true
    return success
  })
}

export function auctionBaseUrl(demoMode: boolean): string {
  return demoMode ? AUCTION_DEMO_BASE_URL : AUCTION_PROD_BASE_URL
}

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

export function classifyAuctionHttpStatus(status: number): AuctionError {
  if (status === 401) return { code: 'unauthorized', status }
  if (status === 403) return { code: 'forbidden', status }
  if (status === 429) return { code: 'rateLimited', status }
  if (status === 400 || status === 404) return { code: 'noData', status }
  if (status >= 500) return { code: 'serverError', status }
  return { code: 'unknown', status }
}

export function classifyTokenHttpStatus(status: number): AuctionError {
  if (status === 400 || status === 401) return { code: 'unauthorized', status }
  if (status === 403) return { code: 'forbidden', status }
  if (status === 429) return { code: 'rateLimited', status }
  if (status >= 500) return { code: 'serverError', status }
  return { code: 'unknown', status }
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

/**
 * Достаёт публичный демо-токен приложения из текста официальной документации
 * (блок «App Access Token»). Токен не является секретом и не хранится в коде.
 */
export function extractDemoTokenFromDocs(docsText: string): string | null {
  if (typeof docsText !== 'string' || docsText.length === 0) return null
  const codeBlock = docsText.match(
    /App Access Token:[\s\S]{0,200}?code-block::\s+([A-Za-z0-9_.-]{40,})/
  )
  if (codeBlock) return codeBlock[1]
  const plain = docsText.match(/App Access Token:[\s\S]{0,200}?([A-Za-z0-9_.-]{40,})/)
  return plain ? plain[1] : null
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

/**
 * Проверяет, что запись аукциона (продажа или лот) относится к базовому варианту
 * предмета без качества/заточки. Поле additional — произвольный объект:
 * покупатель и служебные поля игнорируются, нейтральные значения (0/false/пусто)
 * допустимы, любые иные признаки (qlt, ptn, currentMotifDefault,
 * currentVisualDefault, it_transf_count и неизвестные непустые поля) исключаются.
 */
export function isBaseAuctionAdditional(additional: unknown): boolean {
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
 * Последние продажи для графика цены: до limit записей (по умолчанию 100),
 * цена за 1 шт., хронологический порядок (от старых к новым).
 */
export function selectAuctionHistoryPoints(
  payload: unknown,
  limit: number = AUCTION_CHART_HISTORY_LIMIT
): AuctionHistoryPoint[] {
  if (!isRecord(payload) || !Array.isArray(payload.prices)) return []
  const safeLimit =
    Number.isFinite(limit) && limit > 0
      ? Math.min(Math.floor(limit), AUCTION_CHART_HISTORY_LIMIT)
      : AUCTION_CHART_HISTORY_LIMIT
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
  if (candidates.length === 0) return []
  // Свежие продажи первыми; при равных/неизвестных временах сохраняем порядок ответа.
  candidates.sort((a, b) => b.time - a.time || a.index - b.index)
  const recent = candidates.slice(0, safeLimit).reverse()
  return recent.map((entry) => ({
    time: entry.time,
    price: Math.max(1, Math.round(entry.unitPrice)),
  }))
}

/**
 * Запасной вариант: минимальная цена выкупа за 1 шт. среди активных лотов.
 * buyoutPrice — сумма за весь лот, цена за 1 шт. = buyoutPrice / amount.
 * Лоты без выкупа (0/отсутствует), небазовые варианты и некорректные данные
 * пропускаются; минимум ищется по всем полученным лотам, без опоры на sort/offset.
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

export function formatAuctionTime(timestamp: number | undefined): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return '--:--'
  const date = new Date(timestamp)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}
