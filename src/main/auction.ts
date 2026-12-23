// Главный процесс Electron: настройки аукциона (userData), токен client_credentials,
// последовательная очередь запросов, кэш цен и IPC-обработчики.
// Ключи и токены никогда не логируются и не возвращаются в renderer.

import { app, ipcMain, safeStorage } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import {
  AUCTION_BASE_BACKOFF_MS,
  AUCTION_CHART_HISTORY_LIMIT,
  AUCTION_DEMO_DOCS_URL,
  AUCTION_MAX_RETRIES,
  AUCTION_MIN_REQUEST_GAP_MS,
  AUCTION_PRICE_TTL_MS,
  AUCTION_TOKEN_URL,
  DEFAULT_AUCTION_REGION,
  PRICE_SERVER_BATCH_SIZE,
  PRICE_SERVER_URL,
  auctionBaseUrl,
  buildAuctionHistoryUrl,
  buildAuctionLotsUrl,
  buildPriceServerHealthUrl,
  buildPriceServerPricesUrl,
  classifyAuctionHttpStatus,
  classifyPriceServerHttpStatus,
  classifyTokenHttpStatus,
  extractDemoTokenFromDocs,
  isAuctionPriceSourceMode,
  isAuctionRegion,
  normalizePriceServerUrl,
  parseOAuthTokenResponse,
  parsePriceServerPrices,
  selectAuctionBuyoutPrice,
  selectAuctionHistoryPoints,
  selectAuctionHistoryPrice,
  type AuctionError,
  type AuctionHistoryResponse,
  type AuctionHistoryResult,
  type AuctionHistorySuccess,
  type AuctionKeyStorage,
  type AuctionPriceResponse,
  type AuctionPriceResult,
  type AuctionPriceSourceMode,
  type AuctionRegion,
  type AuctionSettingsInput,
  type AuctionSettingsView,
  type PriceServerCheckResult,
} from '../shared/auction'

const SETTINGS_FILE_NAME = 'auction-settings.json'
const REQUEST_TIMEOUT_MS = 12000
const MAX_ITEM_IDS_PER_REQUEST = 500
const FATAL_FOR_BATCH = new Set(['noKeys', 'noInternet', 'unauthorized', 'forbidden', 'rateLimited', 'demoToken'])
const SERVER_FATAL_FOR_BATCH = new Set([
  'rateLimited',
  'badRequest',
  'serverUnavailable',
  'serverError',
])

interface LoadedSettings {
  region: AuctionRegion
  demoMode: boolean
  priceSource: AuctionPriceSourceMode
  serverUrl: string
  clientId: string
  clientSecret: string
  keyStorage: AuctionKeyStorage
}

interface StoredSettingsFile {
  version: 1
  region: AuctionRegion
  demoMode: boolean
  priceSource?: AuctionPriceSourceMode
  serverUrl?: string
  protection: 'encrypted' | 'plaintext' | 'none'
  payload?: string
  clientId?: string
  clientSecret?: string
}

interface CachedToken {
  token: string
  expiresAt: number
}

interface CachedPrice {
  result: AuctionPriceResult
  expiresAt: number
}

interface CachedHistory {
  result: AuctionHistorySuccess
  expiresAt: number
}

let settings: LoadedSettings = {
  region: DEFAULT_AUCTION_REGION,
  demoMode: false,
  priceSource: 'server',
  serverUrl: PRICE_SERVER_URL,
  clientId: '',
  clientSecret: '',
  keyStorage: 'none',
}
let settingsLoaded = false
let tokenCache: CachedToken | null = null
let nextRequestAt = 0
const priceCache = new Map<string, CachedPrice>()
const historyCache = new Map<string, CachedHistory>()
let operationChain: Promise<void> = Promise.resolve()

function enqueueOperation<T>(task: () => Promise<T>): Promise<T> {
  const run = operationChain.then(task, task)
  operationChain = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

function settingsFilePath(): string {
  return join(app.getPath('userData'), SETTINGS_FILE_NAME)
}

function canUseSafeStorage(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cleanKeyValue(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLength)
}

function settingsView(): AuctionSettingsView {
  return {
    clientId: settings.clientId,
    hasClientSecret: settings.clientSecret.length > 0,
    region: settings.region,
    demoMode: settings.demoMode,
    priceSource: settings.priceSource,
    serverUrl: settings.serverUrl,
    keyStorage: settings.keyStorage,
  }
}

async function loadSettings(): Promise<void> {
  if (settingsLoaded) return
  settingsLoaded = true
  let raw: string
  try {
    raw = await readFile(settingsFilePath(), 'utf8')
  } catch {
    return
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return
  }
  if (!isRecord(parsed)) return

  const region = isAuctionRegion(parsed.region) ? parsed.region : DEFAULT_AUCTION_REGION
  const demoMode = parsed.demoMode === true
  const storedPriceSource = isAuctionPriceSourceMode(parsed.priceSource)
    ? parsed.priceSource
    : null
  const serverUrl = normalizePriceServerUrl(parsed.serverUrl)
  let clientId = ''
  let clientSecret = ''
  let keyStorage: AuctionKeyStorage = 'none'

  if (parsed.protection === 'encrypted' && typeof parsed.payload === 'string') {
    if (canUseSafeStorage()) {
      try {
        const decrypted = safeStorage.decryptString(Buffer.from(parsed.payload, 'base64'))
        const keys: unknown = JSON.parse(decrypted)
        if (isRecord(keys)) {
          clientId = typeof keys.clientId === 'string' ? keys.clientId : ''
          clientSecret = typeof keys.clientSecret === 'string' ? keys.clientSecret : ''
        }
        if (clientId || clientSecret) keyStorage = 'encrypted'
      } catch {
        // Повреждённый или недоступный для расшифровки файл: ключи не используем.
      }
    }
  } else if (typeof parsed.clientId === 'string' || typeof parsed.clientSecret === 'string') {
    clientId = typeof parsed.clientId === 'string' ? parsed.clientId : ''
    clientSecret = typeof parsed.clientSecret === 'string' ? parsed.clientSecret : ''
    if (clientId || clientSecret) keyStorage = 'plaintext'
  }

  const priceSource: AuctionPriceSourceMode =
    storedPriceSource ?? (clientId || clientSecret || demoMode ? 'keys' : 'server')
  settings = { region, demoMode, priceSource, serverUrl, clientId, clientSecret, keyStorage }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Единая последовательная очередь: интервал между стартами запросов не меньше 350 мс (≤ 3 req/s).
async function rateLimitedFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const wait = Math.max(0, nextRequestAt - Date.now())
  if (wait > 0) await sleep(wait)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = Date.now()
  nextRequestAt = startedAt + AUCTION_MIN_REQUEST_GAP_MS
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timeout)
  }
}

// При 429 — экспоненциальная пауза 500/1000/2000 мс и не более 3 повторов.
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let attempt = 0
  for (;;) {
    const response = await rateLimitedFetch(url, init)
    if (response.status !== 429 || attempt >= AUCTION_MAX_RETRIES) return response
    await response.text().catch(() => undefined)
    const retryAfterRaw = response.headers.get('retry-after')
    const retryAfterSec = retryAfterRaw === null ? NaN : Number(retryAfterRaw)
    const retryAfterMs =
      Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 30000)
        : 0
    const backoffMs = AUCTION_BASE_BACKOFF_MS * 2 ** attempt
    await sleep(Math.max(backoffMs, retryAfterMs))
    attempt += 1
  }
}

type TokenOutcome = { token: string } | { error: AuctionError }

async function getAccessToken(forceRefresh = false): Promise<TokenOutcome> {
  if (!forceRefresh && tokenCache && tokenCache.expiresAt > Date.now()) {
    return { token: tokenCache.token }
  }

  if (settings.demoMode) {
    let response: Response
    try {
      response = await fetchWithRetry(AUCTION_DEMO_DOCS_URL, {
        method: 'GET',
        headers: { Accept: 'text/plain' },
      })
    } catch {
      return { error: { code: 'noInternet' } }
    }
    if (!response.ok) {
      const status = response.status
      await response.text().catch(() => undefined)
      if (status === 429) return { error: { code: 'rateLimited', status } }
      if (status >= 500) return { error: { code: 'serverError', status } }
      return { error: { code: 'demoToken', status } }
    }
    let docsText = ''
    try {
      docsText = await response.text()
    } catch {
      return { error: { code: 'noInternet' } }
    }
    const demoToken = extractDemoTokenFromDocs(docsText)
    if (!demoToken) return { error: { code: 'demoToken' } }
    tokenCache = { token: demoToken, expiresAt: Date.now() + 60 * 60 * 1000 }
    return { token: demoToken }
  }

  if (!settings.clientId || !settings.clientSecret) {
    return { error: { code: 'noKeys' } }
  }

  const form = new URLSearchParams({
    client_id: settings.clientId,
    client_secret: settings.clientSecret,
    grant_type: 'client_credentials',
    scope: '',
  })
  let response: Response
  try {
    response = await fetchWithRetry(AUCTION_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
    })
  } catch {
    return { error: { code: 'noInternet' } }
  }
  if (!response.ok) {
    const status = response.status
    await response.text().catch(() => undefined)
    return { error: classifyTokenHttpStatus(status) }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { error: { code: 'unknown' } }
  }
  const parsed = parseOAuthTokenResponse(payload)
  if (!parsed) return { error: { code: 'unauthorized' } }
  const marginSec = Math.min(60, Math.max(0, parsed.expiresInSec / 10))
  const ttlSec = Math.max(1, parsed.expiresInSec - marginSec)
  tokenCache = {
    token: parsed.accessToken,
    expiresAt: Date.now() + ttlSec * 1000,
  }
  return { token: parsed.accessToken }
}

type ApiOutcome = { ok: true; data: unknown } | { ok: false; error: AuctionError }

async function authorizedGet(url: string): Promise<ApiOutcome> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const tokenOutcome = await getAccessToken(false)
    if ('error' in tokenOutcome) return { ok: false, error: tokenOutcome.error }
    let response: Response
    try {
      response = await fetchWithRetry(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${tokenOutcome.token}`,
          Accept: 'application/json',
        },
      })
    } catch {
      return { ok: false, error: { code: 'noInternet' } }
    }
    if (response.status === 401 && attempt === 0) {
      await response.text().catch(() => undefined)
      tokenCache = null
      continue
    }
    if (!response.ok) {
      const status = response.status
      await response.text().catch(() => undefined)
      return { ok: false, error: classifyAuctionHttpStatus(status) }
    }
    try {
      const data: unknown = await response.json()
      return { ok: true, data }
    } catch {
      return { ok: false, error: { code: 'unknown' } }
    }
  }
  return { ok: false, error: { code: 'unauthorized', status: 401 } }
}

async function fetchItemPriceFromApi(
  itemId: string,
  region: AuctionRegion,
  demoMode: boolean
): Promise<AuctionPriceResult> {
  const base = auctionBaseUrl(demoMode)
  const historyOutcome = await authorizedGet(buildAuctionHistoryUrl(base, region, itemId))
  if (!historyOutcome.ok) return { ok: false, itemId, error: historyOutcome.error }
  const history = selectAuctionHistoryPrice(historyOutcome.data)
  if (history) {
    return {
      ok: true,
      itemId,
      price: history.price,
      source: 'history',
      salesCount: history.salesCount,
      lotsCount: 0,
      fetchedAt: Date.now(),
      region,
    }
  }

  const lotsOutcome = await authorizedGet(buildAuctionLotsUrl(base, region, itemId))
  if (!lotsOutcome.ok) return { ok: false, itemId, error: lotsOutcome.error }
  const lots = selectAuctionBuyoutPrice(lotsOutcome.data)
  if (!lots) return { ok: false, itemId, error: { code: 'noData' } }
  return {
    ok: true,
    itemId,
    price: lots.price,
    source: 'lots',
    salesCount: 0,
    lotsCount: lots.lotsCount,
    fetchedAt: Date.now(),
    region,
  }
}

async function fetchItemHistoryFromApi(
  itemId: string,
  region: AuctionRegion,
  demoMode: boolean
): Promise<AuctionHistoryResult> {
  const base = auctionBaseUrl(demoMode)
  const url = buildAuctionHistoryUrl(base, region, itemId, AUCTION_CHART_HISTORY_LIMIT)
  const outcome = await authorizedGet(url)
  if (!outcome.ok) return { ok: false, itemId, error: outcome.error }
  const points = selectAuctionHistoryPoints(outcome.data, AUCTION_CHART_HISTORY_LIMIT)
  if (points.length === 0) return { ok: false, itemId, error: { code: 'noData' } }
  return { ok: true, itemId, region, points, fetchedAt: Date.now() }
}

type ServerBatchOutcome =
  | { ok: true; results: AuctionPriceResult[] }
  | { ok: false; error: AuctionError }

async function fetchServerPricesBatch(
  itemIds: string[],
  region: AuctionRegion,
  serverUrl: string
): Promise<ServerBatchOutcome> {
  let response: Response
  try {
    response = await rateLimitedFetch(buildPriceServerPricesUrl(serverUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ region, items: itemIds }),
    }, 30000)
  } catch {
    return { ok: false, error: { code: 'serverUnavailable' } }
  }
  if (!response.ok) {
    const status = response.status
    await response.text().catch(() => undefined)
    return { ok: false, error: classifyPriceServerHttpStatus(status) }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { ok: false, error: { code: 'unknown' } }
  }
  return { ok: true, results: parsePriceServerPrices(payload, itemIds, region) }
}

async function fetchServerPricesForItems(itemIds: string[]): Promise<AuctionPriceResult[]> {
  const region = settings.region
  const serverUrl = settings.serverUrl
  const now = Date.now()
  const byId = new Map<string, AuctionPriceResult>()
  const pending: string[] = []
  for (const itemId of itemIds) {
    const cacheKey = `server:${serverUrl}:${region}:${itemId}`
    const cached = priceCache.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      byId.set(itemId, cached.result)
    } else {
      pending.push(itemId)
    }
  }

  let fatalError: AuctionError | null = null
  for (let offset = 0; offset < pending.length; offset += PRICE_SERVER_BATCH_SIZE) {
    const batchIds = pending.slice(offset, offset + PRICE_SERVER_BATCH_SIZE)
    if (fatalError) {
      for (const itemId of batchIds) {
        byId.set(itemId, { ok: false, itemId, error: fatalError })
      }
      continue
    }
    let outcome: ServerBatchOutcome
    try {
      outcome = await fetchServerPricesBatch(batchIds, region, serverUrl)
    } catch {
      outcome = { ok: false, error: { code: 'unknown' } }
    }
    if (!outcome.ok) {
      for (const itemId of batchIds) {
        byId.set(itemId, { ok: false, itemId, error: outcome.error })
      }
      if (SERVER_FATAL_FOR_BATCH.has(outcome.error.code)) fatalError = outcome.error
      continue
    }
    for (const result of outcome.results) {
      byId.set(result.itemId, result)
      if (result.ok) {
        priceCache.set(`server:${serverUrl}:${region}:${result.itemId}`, {
          result,
          expiresAt: now + AUCTION_PRICE_TTL_MS,
        })
      } else if (SERVER_FATAL_FOR_BATCH.has(result.error.code)) {
        fatalError = result.error
      }
    }
  }

  return itemIds.map(
    (itemId) =>
      byId.get(itemId) ?? { ok: false, itemId, error: { code: 'unknown' } }
  )
}

async function checkPriceServer(serverUrl: string): Promise<PriceServerCheckResult> {
  let response: Response
  try {
    response = await rateLimitedFetch(buildPriceServerHealthUrl(serverUrl), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
  } catch {
    return { ok: false, error: { code: 'serverUnavailable' } }
  }
  if (!response.ok) {
    const status = response.status
    await response.text().catch(() => undefined)
    return { ok: false, error: classifyPriceServerHttpStatus(status) }
  }
  await response.text().catch(() => undefined)
  return { ok: true }
}

function sanitizeItemIds(input: unknown): string[] {
  if (!isRecord(input) || !Array.isArray(input.itemIds)) return []
  const seen = new Set<string>()
  const ids: string[] = []
  for (const value of input.itemIds) {
    if (typeof value !== 'string') continue
    const id = value.trim()
    if (!id || id.length > 128 || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
    if (ids.length >= MAX_ITEM_IDS_PER_REQUEST) break
  }
  return ids
}

async function handleGetSettings(): Promise<AuctionSettingsView> {
  return enqueueOperation(async () => {
    await loadSettings()
    return settingsView()
  })
}

async function handleSaveSettings(input: unknown): Promise<AuctionSettingsView> {
  return enqueueOperation(async () => {
    await loadSettings()
    const raw = isRecord(input) ? (input as AuctionSettingsInput) : {}
    const region = isAuctionRegion(raw.region) ? raw.region : settings.region
    const demoMode = raw.demoMode === true
    const priceSource = isAuctionPriceSourceMode(raw.priceSource)
      ? raw.priceSource
      : settings.priceSource
    const serverUrl =
      typeof raw.serverUrl === 'string'
        ? normalizePriceServerUrl(raw.serverUrl)
        : settings.serverUrl
    let clientId = settings.clientId
    let clientSecret = settings.clientSecret
    if (raw.clearKeys === true) {
      clientId = ''
      clientSecret = ''
    } else {
      if (typeof raw.clientId === 'string') clientId = cleanKeyValue(raw.clientId, 256)
      // Пустое поле секрета при сохранении означает «оставить текущий секрет».
      if (typeof raw.clientSecret === 'string' && raw.clientSecret.trim() !== '') {
        clientSecret = cleanKeyValue(raw.clientSecret, 1024)
      }
    }

    let keyStorage: AuctionKeyStorage = 'none'
    let file: StoredSettingsFile
    if (clientId || clientSecret) {
      let encryptedPayload: string | null = null
      if (canUseSafeStorage()) {
        try {
          encryptedPayload = safeStorage
            .encryptString(JSON.stringify({ clientId, clientSecret }))
            .toString('base64')
        } catch {
          encryptedPayload = null
        }
      }
      if (encryptedPayload) {
        keyStorage = 'encrypted'
        file = {
          version: 1,
          region,
          demoMode,
          priceSource,
          serverUrl,
          protection: 'encrypted',
          payload: encryptedPayload,
        }
      } else {
        keyStorage = 'plaintext'
        file = {
          version: 1,
          region,
          demoMode,
          priceSource,
          serverUrl,
          protection: 'plaintext',
          clientId,
          clientSecret,
        }
      }
    } else {
      file = { version: 1, region, demoMode, priceSource, serverUrl, protection: 'none' }
    }

    const filePath = settingsFilePath()
    await mkdir(dirname(filePath), { recursive: true })
    const tempPath = `${filePath}.${process.pid}.tmp`
    await writeFile(tempPath, JSON.stringify(file, null, 2), 'utf8')
    await rename(tempPath, filePath)

    settings = {
      region,
      demoMode,
      priceSource,
      serverUrl,
      clientId,
      clientSecret,
      keyStorage,
    }
    tokenCache = null
    priceCache.clear()
    historyCache.clear()
    return settingsView()
  })
}

async function handleFetchPrices(input: unknown): Promise<AuctionPriceResponse> {
  return enqueueOperation(async () => {
    await loadSettings()
    const itemIds = sanitizeItemIds(input)
    if (itemIds.length === 0) return { results: [] }

    if (settings.priceSource === 'server') {
      return { results: await fetchServerPricesForItems(itemIds) }
    }

    const results: AuctionPriceResult[] = []
    if (!settings.demoMode && (!settings.clientId || !settings.clientSecret)) {
      const error: AuctionError = { code: 'noKeys' }
      return {
        results: itemIds.map((itemId) => ({ ok: false, itemId, error })),
      }
    }

    const region = settings.region
    const demoMode = settings.demoMode
    let fatalError: AuctionError | null = null
    for (const itemId of itemIds) {
      if (fatalError) {
        results.push({ ok: false, itemId, error: fatalError })
        continue
      }
      const cacheKey = `${region}:${itemId}`
      const cached = priceCache.get(cacheKey)
      const now = Date.now()
      if (cached && cached.expiresAt > now) {
        results.push(cached.result)
        continue
      }
      let result: AuctionPriceResult
      try {
        result = await fetchItemPriceFromApi(itemId, region, demoMode)
      } catch {
        result = { ok: false, itemId, error: { code: 'unknown' } }
      }
      if (result.ok) {
        priceCache.set(cacheKey, { result, expiresAt: now + AUCTION_PRICE_TTL_MS })
      } else if (FATAL_FOR_BATCH.has(result.error.code)) {
        fatalError = result.error
      }
      results.push(result)
    }
    return { results }
  })
}

function sanitizeHistoryItemId(input: unknown): string | null {
  if (!isRecord(input) || typeof input.itemId !== 'string') return null
  const itemId = input.itemId.trim()
  if (!itemId || itemId.length > 128) return null
  return itemId
}

async function handleFetchHistory(input: unknown): Promise<AuctionHistoryResponse> {
  return enqueueOperation(async () => {
    await loadSettings()
    const itemId = sanitizeHistoryItemId(input)
    if (!itemId) {
      return { result: { ok: false, itemId: '', error: { code: 'unknown' } } }
    }
    if (
      settings.priceSource === 'server' ||
      (!settings.demoMode && (!settings.clientId || !settings.clientSecret))
    ) {
      return { result: { ok: false, itemId, error: { code: 'noKeys' } } }
    }

    const region = settings.region
    const demoMode = settings.demoMode
    const cacheKey = `${region}:${itemId}:${AUCTION_CHART_HISTORY_LIMIT}`
    const now = Date.now()
    const cached = historyCache.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      return { result: cached.result }
    }

    let result: AuctionHistoryResult
    try {
      result = await fetchItemHistoryFromApi(itemId, region, demoMode)
    } catch {
      result = { ok: false, itemId, error: { code: 'unknown' } }
    }
    if (result.ok) {
      historyCache.set(cacheKey, { result, expiresAt: now + AUCTION_PRICE_TTL_MS })
    }
    return { result }
  })
}

async function handleCheckPriceServer(input: unknown): Promise<PriceServerCheckResult> {
  return enqueueOperation(async () => {
    await loadSettings()
    const serverUrl =
      isRecord(input) && typeof input.serverUrl === 'string'
        ? input.serverUrl
        : settings.serverUrl
    return checkPriceServer(serverUrl)
  })
}

let handlersRegistered = false

export function registerAuctionHandlers(): void {
  if (handlersRegistered) return
  handlersRegistered = true
  ipcMain.handle('auction:get-settings', () => handleGetSettings())
  ipcMain.handle('auction:save-settings', (_event, input: unknown) => handleSaveSettings(input))
  ipcMain.handle('auction:fetch-prices', (_event, input: unknown) => handleFetchPrices(input))
  ipcMain.handle('auction:fetch-history', (_event, input: unknown) => handleFetchHistory(input))
  ipcMain.handle('auction:check-price-server', (_event, input: unknown) =>
    handleCheckPriceServer(input)
  )
}
