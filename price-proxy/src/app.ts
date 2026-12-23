// Обработчик Cloudflare Worker: валидация запроса, кэш D1, OAuth-токен,
// загрузка цен аукциона EXBO, пауза после 429 и суточный лимит обращений.

import { KNOWN_ITEM_ID_SET } from './knownItems'
import {
  AUCTION_NO_DATA_TTL_MS,
  AUCTION_PRICE_TTL_MS,
  AUCTION_PROD_BASE_URL,
  AUCTION_TOKEN_URL,
  buildAuctionHistoryUrl,
  buildAuctionLotsUrl,
  isAuctionRegion,
  parseOAuthTokenResponse,
  selectAuctionBuyoutPrice,
  selectAuctionHistoryPrice,
  type AuctionPriceSource,
  type AuctionRegion,
} from './pricing'
import {
  D1PriceStore,
  type PriceRow,
  type PriceStore,
  type ReadState,
  type TokenRow,
  type WriteState,
} from './store'

const MAX_ITEMS = 20
const MAX_BODY_BYTES = 4096
// Лимит Workers Free — 50 подзапросов на вызов. Держим запас:
// 2 батча D1 (чтение/запись) + не более 43 исходящих fetch.
const MAX_SUBREQUESTS = 45
const D1_SUBREQUEST_RESERVE = 2
const MAX_UPSTREAM_FETCHES = MAX_SUBREQUESTS - D1_SUBREQUEST_RESERVE
const DEFAULT_DAILY_API_LIMIT = 20_000
const DEFAULT_PAUSE_MS = 60_000
const MAX_PAUSE_MS = 60 * 60 * 1000

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface Env {
  DB: D1Database
  CLIENT_ID?: string
  CLIENT_SECRET?: string
  DAILY_API_LIMIT?: string
  RATE_LIMITER?: RateLimiterBinding
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface HandlerOptions {
  store?: PriceStore
  fetchFn?: FetchLike
  now?: () => number
}

interface PriceEntry {
  unitPrice: number | null
  source: AuctionPriceSource | null
  samples: number
  updatedAt: string
  stale: boolean
}

type UpstreamKind =
  | 'rateLimited'
  | 'unauthorized'
  | 'forbidden'
  | 'noData'
  | 'serverError'
  | 'unknown'
  | 'network'
  | 'budget'
  | 'unavailable'

class UpstreamFailure extends Error {
  constructor(
    readonly kind: UpstreamKind,
    readonly retryAfterMs: number = 0
  ) {
    super(kind)
    this.name = 'UpstreamFailure'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  })
}

function methodNotAllowed(allow: string): Response {
  return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: allow })
}

function parseDailyLimit(raw: string | undefined): number {
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_DAILY_API_LIMIT
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_DAILY_API_LIMIT
  return Math.floor(parsed)
}

function clampPause(ms: number): number {
  return Math.min(MAX_PAUSE_MS, Math.max(1000, ms))
}

function parseRetryAfterMs(header: string | null, nowMs: number): number {
  if (!header) return DEFAULT_PAUSE_MS
  const value = header.trim()
  if (/^\d+$/.test(value)) {
    const seconds = Number(value)
    if (Number.isFinite(seconds) && seconds > 0) return clampPause(seconds * 1000)
  }
  const dateMs = Date.parse(value)
  if (Number.isFinite(dateMs)) {
    const diff = dateMs - nowMs
    if (diff > 0) return clampPause(diff)
  }
  return DEFAULT_PAUSE_MS
}

function isFresh(row: PriceRow, nowMs: number): boolean {
  const ttl = row.unit_price === null ? AUCTION_NO_DATA_TTL_MS : AUCTION_PRICE_TTL_MS
  return row.updated_at + ttl > nowMs
}

function entryFromRow(row: PriceRow, stale: boolean): PriceEntry {
  return {
    unitPrice: row.unit_price,
    source: row.source,
    samples: row.samples,
    updatedAt: new Date(row.updated_at).toISOString(),
    stale,
  }
}

function emptyEntry(nowMs: number, stale: boolean): PriceEntry {
  return {
    unitPrice: null,
    source: null,
    samples: 0,
    updatedAt: new Date(nowMs).toISOString(),
    stale,
  }
}

function fallbackEntry(row: PriceRow | undefined, nowMs: number): PriceEntry {
  return row ? entryFromRow(row, true) : emptyEntry(nowMs, true)
}

function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10)
}

function classifyApiStatus(status: number): UpstreamKind {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 400 || status === 404) return 'noData'
  if (status >= 500) return 'serverError'
  return 'unknown'
}

function classifyTokenStatus(status: number): UpstreamKind {
  if (status === 400 || status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status >= 500) return 'serverError'
  return 'unknown'
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.text()
  } catch {
    // Тело ответа не используется.
  }
}

async function readBodyWithLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; tooLarge: boolean }> {
  const declared = request.headers.get('content-length')
  if (declared !== null) {
    const length = Number(declared)
    if (Number.isFinite(length) && length > maxBytes) {
      return { ok: false, tooLarge: true }
    }
  }
  if (!request.body) return { ok: true, text: '' }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, tooLarge: true }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, tooLarge: false }
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, text: new TextDecoder().decode(merged) }
}

interface ParsedRequest {
  region: AuctionRegion
  items: string[]
}

function parseRequestPayload(
  value: unknown
): { ok: true; data: ParsedRequest } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: 'invalid_request' }
  if (!isAuctionRegion(value.region)) return { ok: false, error: 'invalid_region' }
  if (!Array.isArray(value.items)) return { ok: false, error: 'invalid_request' }
  if (value.items.length > MAX_ITEMS) return { ok: false, error: 'too_many_items' }

  const items: string[] = []
  const seen = new Set<string>()
  for (const raw of value.items) {
    if (typeof raw !== 'string') return { ok: false, error: 'invalid_request' }
    const id = raw.trim()
    if (!id || !KNOWN_ITEM_ID_SET.has(id)) return { ok: false, error: 'unknown_item' }
    if (!seen.has(id)) {
      seen.add(id)
      items.push(id)
    }
  }
  return { ok: true, data: { region: value.region, items } }
}

function buildPriceResponse(
  region: AuctionRegion,
  items: string[],
  entries: Map<string, PriceEntry>,
  nowMs: number
): Response {
  const prices: Record<string, PriceEntry> = {}
  for (const item of items) {
    prices[item] = entries.get(item) ?? emptyEntry(nowMs, true)
  }
  return jsonResponse({ region, prices })
}

async function handlePrices(
  request: Request,
  env: Env,
  options: HandlerOptions
): Promise<Response> {
  const nowMs = (options.now ?? Date.now)()

  // Ограничение частоты на клиента встроенным binding Cloudflare.
  // IP используется только как ключ и нигде не сохраняется и не логируется.
  if (env.RATE_LIMITER) {
    const clientKey = request.headers.get('cf-connecting-ip')?.trim() || 'anonymous'
    try {
      const result = await env.RATE_LIMITER.limit({ key: clientKey })
      if (!result.success) return jsonResponse({ error: 'rate_limited' }, 429)
    } catch {
      // Сбой binding не должен открывать доступ к API без ограничения,
      // но и не роняет прокси: запрос продолжится с обычными лимитами.
    }
  }

  const bodyResult = await readBodyWithLimit(request, MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    if (bodyResult.tooLarge) return jsonResponse({ error: 'payload_too_large' }, 413)
    return jsonResponse({ error: 'invalid_request' }, 400)
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(bodyResult.text)
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400)
  }
  const parsed = parseRequestPayload(parsedJson)
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, 400)

  const { region, items } = parsed.data
  if (items.length === 0) return jsonResponse({ region, prices: {} })

  const store = options.store ?? new D1PriceStore(env.DB)
  const fetchFn: FetchLike =
    options.fetchFn ?? ((url, init) => fetch(url, init))
  const day = utcDay(nowMs)

  let state: ReadState
  try {
    state = await store.readState(region, items, day)
  } catch {
    return jsonResponse({ error: 'internal' }, 500)
  }

  const entries = new Map<string, PriceEntry>()
  const rowMap = new Map<string, PriceRow>()
  for (const row of state.prices) rowMap.set(row.item, row)

  // Во время паузы после 429 API не вызываем, отдаём кэш как stale.
  if (state.pauseUntil > nowMs) {
    for (const item of items) entries.set(item, fallbackEntry(rowMap.get(item), nowMs))
    return buildPriceResponse(region, items, entries, nowMs)
  }

  const missing: string[] = []
  for (const item of items) {
    const row = rowMap.get(item)
    if (row && isFresh(row, nowMs)) {
      entries.set(item, entryFromRow(row, false))
    } else {
      missing.push(item)
    }
  }
  if (missing.length === 0) return buildPriceResponse(region, items, entries, nowMs)

  const dailyLimit = parseDailyLimit(env.DAILY_API_LIMIT)
  const dailyRemaining = Math.max(0, dailyLimit - state.usage)
  if (dailyRemaining <= 0) {
    for (const item of missing) entries.set(item, fallbackEntry(rowMap.get(item), nowMs))
    return buildPriceResponse(region, items, entries, nowMs)
  }

  if (!env.CLIENT_ID || !env.CLIENT_SECRET) {
    return jsonResponse({ error: 'unavailable' }, 503)
  }

  let token: TokenRow | null = state.token
  let tokenDirty = false
  let apiCalls = 0
  let stopApi = false

  async function fetchUpstream(url: string, init: RequestInit): Promise<Response> {
    if (apiCalls >= MAX_UPSTREAM_FETCHES || apiCalls >= dailyRemaining) {
      throw new UpstreamFailure('budget')
    }
    apiCalls += 1
    try {
      return await fetchFn(url, init)
    } catch {
      throw new UpstreamFailure('network')
    }
  }

  async function getToken(): Promise<string> {
    if (token && token.expires_at > nowMs) return token.access_token
    const clientId = env.CLIENT_ID
    const clientSecret = env.CLIENT_SECRET
    if (!clientId || !clientSecret) throw new UpstreamFailure('unavailable')

    const form = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
      scope: '',
    })
    const response = await fetchUpstream(AUCTION_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
    })
    if (response.status === 429) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), nowMs)
      await discardBody(response)
      throw new UpstreamFailure('rateLimited', retryAfterMs)
    }
    if (!response.ok) {
      const status = response.status
      await discardBody(response)
      throw new UpstreamFailure(classifyTokenStatus(status))
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      throw new UpstreamFailure('unknown')
    }
    const parsedToken = parseOAuthTokenResponse(payload)
    if (!parsedToken) throw new UpstreamFailure('unauthorized')

    const marginSec = Math.min(60, Math.max(0, parsedToken.expiresInSec / 10))
    const ttlSec = Math.max(1, parsedToken.expiresInSec - marginSec)
    token = {
      access_token: parsedToken.accessToken,
      expires_at: nowMs + ttlSec * 1000,
    }
    tokenDirty = true
    return token.access_token
  }

  async function getJson(url: string): Promise<unknown> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const accessToken = await getToken()
      const response = await fetchUpstream(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
      })
      if (response.status === 429) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), nowMs)
        await discardBody(response)
        throw new UpstreamFailure('rateLimited', retryAfterMs)
      }
      if (response.status === 401 && attempt === 0) {
        await discardBody(response)
        token = null
        continue
      }
      if (!response.ok) {
        const status = response.status
        await discardBody(response)
        throw new UpstreamFailure(classifyApiStatus(status))
      }
      try {
        return await response.json()
      } catch {
        throw new UpstreamFailure('unknown')
      }
    }
    throw new UpstreamFailure('unauthorized')
  }

  async function fetchItemPrice(
    item: string
  ): Promise<{
    unitPrice: number
    source: AuctionPriceSource
    samples: number
  } | null> {
    const historyPayload = await getJson(
      buildAuctionHistoryUrl(AUCTION_PROD_BASE_URL, region, item)
    )
    const history = selectAuctionHistoryPrice(historyPayload)
    if (history) {
      return { unitPrice: history.price, source: 'history', samples: history.salesCount }
    }

    const lotsPayload = await getJson(buildAuctionLotsUrl(AUCTION_PROD_BASE_URL, region, item))
    const lots = selectAuctionBuyoutPrice(lotsPayload)
    if (lots) {
      return { unitPrice: lots.price, source: 'lots', samples: lots.lotsCount }
    }
    return null
  }

  const pendingPrices: PriceRow[] = []
  let pauseUntil: number | null = null

  for (const item of missing) {
    const fallbackRow = rowMap.get(item)
    if (stopApi) {
      entries.set(item, fallbackEntry(fallbackRow, nowMs))
      continue
    }
    try {
      const price = await fetchItemPrice(item)
      const row: PriceRow = price
        ? {
            item,
            region,
            unit_price: price.unitPrice,
            source: price.source,
            samples: price.samples,
            updated_at: nowMs,
          }
        : {
            item,
            region,
            unit_price: null,
            source: null,
            samples: 0,
            updated_at: nowMs,
          }
      pendingPrices.push(row)
      entries.set(item, entryFromRow(row, false))
    } catch (error) {
      if (error instanceof UpstreamFailure) {
        if (error.kind === 'rateLimited') {
          pauseUntil = Math.max(pauseUntil ?? 0, nowMs + error.retryAfterMs)
          stopApi = true
        } else if (error.kind === 'budget' || error.kind === 'unavailable') {
          stopApi = true
        }
      }
      entries.set(item, fallbackEntry(fallbackRow, nowMs))
    }
  }

  if (pendingPrices.length > 0 || tokenDirty || pauseUntil !== null || apiCalls > 0) {
    const write: WriteState = {
      prices: pendingPrices,
      token: tokenDirty ? token : null,
      pauseUntil,
      day,
      usageDelta: apiCalls,
    }
    try {
      await store.writeState(write)
    } catch {
      return jsonResponse({ error: 'internal' }, 500)
    }
  }

  return buildPriceResponse(region, items, entries, nowMs)
}

export async function handleWorkerRequest(
  request: Request,
  env: Env,
  options: HandlerOptions = {}
): Promise<Response> {
  try {
    const url = new URL(request.url)

    if (url.pathname === '/health') {
      if (request.method !== 'GET') return methodNotAllowed('GET')
      return jsonResponse({ ok: true })
    }

    if (url.pathname === '/v1/prices') {
      if (request.method !== 'POST') return methodNotAllowed('POST')
      return await handlePrices(request, env, options)
    }

    return jsonResponse({ error: 'not_found' }, 404)
  } catch {
    return jsonResponse({ error: 'internal' }, 500)
  }
}
