import { describe, expect, it, vi } from 'vitest'
import {
  handleWorkerRequest,
  type Env,
  type FetchLike,
  type HandlerOptions,
  type RateLimiterBinding,
} from '../src/app'
import { KNOWN_ITEM_IDS } from '../src/knownItems'
import type {
  PriceRow,
  PriceStore,
  ReadState,
  TokenRow,
  WriteState,
} from '../src/store'

const IDS = KNOWN_ITEM_IDS.slice(0, 25)
const TOKEN_URL = 'https://exbo.net/oauth/token'
const BASE = 'https://eapi.stalcraft.net'

class MemoryStore implements PriceStore {
  token: TokenRow | null = null
  pauseUntil = 0
  usage = new Map<string, number>()
  prices = new Map<string, PriceRow>()
  readCalls = 0
  writeCalls = 0

  async readState(region: string, items: string[], day: string): Promise<ReadState> {
    this.readCalls += 1
    const prices: PriceRow[] = []
    for (const item of items) {
      const row = this.prices.get(`${region}:${item}`)
      if (row) prices.push({ ...row })
    }
    return {
      token: this.token ? { ...this.token } : null,
      pauseUntil: this.pauseUntil,
      usage: this.usage.get(day) ?? 0,
      prices,
    }
  }

  async writeState(state: WriteState): Promise<void> {
    this.writeCalls += 1
    for (const row of state.prices) {
      this.prices.set(`${row.region}:${row.item}`, { ...row })
    }
    if (state.token) this.token = { ...state.token }
    if (state.pauseUntil !== null) this.pauseUntil = state.pauseUntil
    if (state.usageDelta > 0) {
      this.usage.set(state.day, (this.usage.get(state.day) ?? 0) + state.usageDelta)
    }
  }
}

function makeEnv(store: PriceStore, overrides: Partial<Env> = {}): Env {
  return {
    DB: undefined as unknown as D1Database,
    CLIENT_ID: 'test-client-id',
    CLIENT_SECRET: 'test-client-secret',
    ...overrides,
  }
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

function tokenResponse(token = 'tok-1', expiresIn = 3600): Response {
  return json({ access_token: token, expires_in: expiresIn })
}

function pricesRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://proxy.test/v1/prices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function callWithStore(
  store: PriceStore,
  request: Request,
  env: Env,
  options: Omit<HandlerOptions, 'store'> = {}
): Promise<Response> {
  return handleWorkerRequest(request, env, { ...options, store })
}

function historyUrl(region: string, item: string): string {
  return `${BASE}/${region}/auction/${item}/history?limit=20&additional=true`
}

function lotsUrl(region: string, item: string): string {
  return `${BASE}/${region}/auction/${item}/lots?limit=200&additional=true`
}

interface PriceEntryLike {
  unitPrice: number | null
  source: string | null
  samples: number
  updatedAt: string
  stale: boolean
}

interface PricesBody {
  region: string
  prices: Record<string, PriceEntryLike>
}

describe('POST /v1/prices', () => {
  it('считает медиану за 1 шт. по последним 20 продажам и не отдаёт сырые данные', async () => {
    const store = new MemoryStore()
    const item = IDS[0]
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchFn: FetchLike = async (url, init) => {
      calls.push({ url, init })
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('RU', item)) {
        return json({
          prices: [
            { price: 200, amount: 2, time: '2026-01-01T00:00:03Z' }, // 100
            { price: 200, amount: 4, time: '2026-01-01T00:00:02Z' }, // 50
            { price: 90, amount: 1, time: '2026-01-01T00:00:01Z' }, // 90
            { price: 999, amount: 1, time: '2026-01-01T00:00:04Z', additional: { qlt: 1 } },
            { price: 0, amount: 1, time: '2026-01-01T00:00:05Z' },
            { price: 100, amount: 1.5, time: '2026-01-01T00:00:06Z' },
          ],
        })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const now = Date.UTC(2026, 0, 10, 12, 0, 0)
    const response = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: [item] }),
      makeEnv(store),
      { fetchFn, now: () => now }
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as PricesBody
    expect(body.region).toBe('RU')
    expect(body.prices[item]).toEqual({
      unitPrice: 90,
      source: 'history',
      samples: 3,
      updatedAt: new Date(now).toISOString(),
      stale: false,
    })
    expect(Object.keys(body.prices[item]).sort()).toEqual([
      'samples',
      'source',
      'stale',
      'unitPrice',
      'updatedAt',
    ])
    expect(JSON.stringify(body)).not.toContain('buyoutPrice')
    expect(JSON.stringify(body)).not.toContain('"amount"')
    expect(calls.map((call) => call.url)).toEqual([TOKEN_URL, historyUrl('RU', item)])

    const tokenInit = calls[0].init
    expect(tokenInit?.method).toBe('POST')
    expect(tokenInit?.headers).toMatchObject({
      'Content-Type': 'application/x-www-form-urlencoded',
    })
    const form = new URLSearchParams(String(tokenInit?.body))
    expect(form.get('grant_type')).toBe('client_credentials')
    expect(form.get('client_id')).toBe('test-client-id')
    expect(form.get('client_secret')).toBe('test-client-secret')
    expect(form.get('scope')).toBe('')

    const historyInit = calls[1].init
    expect(historyInit?.method).toBe('GET')
    expect(historyInit?.headers).toMatchObject({ Authorization: 'Bearer tok-1' })
  })

  it('берёт только 20 самых свежих продаж', async () => {
    const store = new MemoryStore()
    const item = IDS[0]
    const baseTime = Date.UTC(2026, 0, 1)
    const prices = Array.from({ length: 25 }, (_, index) => ({
      price: index + 1,
      amount: 1,
      time: new Date(baseTime + index * 1000).toISOString(),
    }))
    const fetchFn: FetchLike = async (url) => {
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('RU', item)) return json({ prices })
      throw new Error(`unexpected url ${url}`)
    }
    const response = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: [item] }),
      makeEnv(store),
      { fetchFn }
    )
    const body = (await response.json()) as PricesBody
    // Свежие 20 — цены 6..25; медиана (15 + 16) / 2 = 15.5 -> 16.
    expect(body.prices[item].unitPrice).toBe(16)
    expect(body.prices[item].samples).toBe(20)
    expect(body.prices[item].source).toBe('history')
  })

  it('использует минимальный выкуп среди лотов, если истории нет', async () => {
    const store = new MemoryStore()
    const item = IDS[1]
    const calls: string[] = []
    const fetchFn: FetchLike = async (url) => {
      calls.push(url)
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('EU', item)) return json({ prices: [] })
      if (url === lotsUrl('EU', item)) {
        return json({
          lots: [
            { buyoutPrice: 300, amount: 3 }, // 100
            { buyoutPrice: 250, amount: 5 }, // 50
            { buyoutPrice: 0, amount: 1 }, // без выкупа
            { amount: 1 }, // без выкупа
            { buyoutPrice: 100, amount: 1, additional: { ptn: 1 } }, // небазовый
          ],
        })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const response = await callWithStore(store, 
      pricesRequest({ region: 'EU', items: [item] }),
      makeEnv(store),
      { fetchFn }
    )
    const body = (await response.json()) as PricesBody
    expect(body.prices[item]).toMatchObject({
      unitPrice: 50,
      source: 'lots',
      samples: 2,
      stale: false,
    })
    expect(calls).toEqual([TOKEN_URL, historyUrl('EU', item), lotsUrl('EU', item)])
  })

  it('кэширует цену на 20 минут и обновляет после истечения TTL', async () => {
    const store = new MemoryStore()
    const item = IDS[2]
    let now = Date.UTC(2026, 0, 10, 12, 0, 0)
    let tokenCalls = 0
    let historyCalls = 0
    const fetchFn: FetchLike = async (url) => {
      if (url === TOKEN_URL) {
        tokenCalls += 1
        return tokenResponse()
      }
      if (url === historyUrl('RU', item)) {
        historyCalls += 1
        return json({
          prices: [
            { price: 100 * historyCalls, amount: 1, time: new Date(now).toISOString() },
          ],
        })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const env = makeEnv(store)

    const first = (await (
      await callWithStore(store, pricesRequest({ region: 'RU', items: [item] }), env, {
        fetchFn,
        now: () => now,
      })
    ).json()) as PricesBody
    expect(first.prices[item]).toMatchObject({
      unitPrice: 100,
      stale: false,
      updatedAt: new Date(now).toISOString(),
    })
    expect(tokenCalls).toBe(1)
    expect(historyCalls).toBe(1)

    now += 19 * 60 * 1000
    const cached = (await (
      await callWithStore(store, pricesRequest({ region: 'RU', items: [item] }), env, {
        fetchFn,
        now: () => now,
      })
    ).json()) as PricesBody
    expect(cached.prices[item]).toMatchObject({
      unitPrice: 100,
      stale: false,
      updatedAt: first.prices[item].updatedAt,
    })
    expect(tokenCalls).toBe(1)
    expect(historyCalls).toBe(1)

    now += 2 * 60 * 1000 // прошло 21 минута
    const refreshed = (await (
      await callWithStore(store, pricesRequest({ region: 'RU', items: [item] }), env, {
        fetchFn,
        now: () => now,
      })
    ).json()) as PricesBody
    expect(refreshed.prices[item]).toMatchObject({
      unitPrice: 200,
      stale: false,
      updatedAt: new Date(now).toISOString(),
    })
    expect(tokenCalls).toBe(1)
    expect(historyCalls).toBe(2)
  })

  it('кэширует отсутствие данных на 30 минут', async () => {
    const store = new MemoryStore()
    const item = IDS[3]
    let now = Date.UTC(2026, 0, 10, 12, 0, 0)
    let historyCalls = 0
    let lotsCalls = 0
    const fetchFn: FetchLike = async (url) => {
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('RU', item)) {
        historyCalls += 1
        return json({ prices: [] })
      }
      if (url === lotsUrl('RU', item)) {
        lotsCalls += 1
        return json({ lots: [] })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const env = makeEnv(store)

    const get = async () =>
      (await (
        await callWithStore(store, pricesRequest({ region: 'RU', items: [item] }), env, {
          fetchFn,
          now: () => now,
        })
      ).json()) as PricesBody

    const first = await get()
    expect(first.prices[item]).toEqual({
      unitPrice: null,
      source: null,
      samples: 0,
      updatedAt: new Date(now).toISOString(),
      stale: false,
    })
    expect(historyCalls).toBe(1)
    expect(lotsCalls).toBe(1)

    now += 29 * 60 * 1000
    const cached = await get()
    expect(cached.prices[item].unitPrice).toBeNull()
    expect(cached.prices[item].stale).toBe(false)
    expect(historyCalls).toBe(1)
    expect(lotsCalls).toBe(1)

    now += 2 * 60 * 1000 // прошло 31 минута
    await get()
    expect(historyCalls).toBe(2)
    expect(lotsCalls).toBe(2)
  })

  it('обновляет токен при 401 и повторяет запрос', async () => {
    const store = new MemoryStore()
    const item = IDS[4]
    let tokenCalls = 0
    let historyCalls = 0
    const authHeaders: string[] = []
    const fetchFn: FetchLike = async (url, init) => {
      if (url === TOKEN_URL) {
        tokenCalls += 1
        return tokenResponse(`tok-${tokenCalls}`)
      }
      if (url === historyUrl('NA', item)) {
        historyCalls += 1
        const headers = init?.headers as Record<string, string>
        authHeaders.push(headers.Authorization)
        if (historyCalls === 1) return new Response('unauthorized', { status: 401 })
        return json({ prices: [{ price: 120, amount: 1, time: '2026-01-01T00:00:00Z' }] })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const response = await callWithStore(store, 
      pricesRequest({ region: 'NA', items: [item] }),
      makeEnv(store),
      { fetchFn }
    )
    const body = (await response.json()) as PricesBody
    expect(body.prices[item].unitPrice).toBe(120)
    expect(tokenCalls).toBe(2)
    expect(historyCalls).toBe(2)
    expect(authHeaders).toEqual(['Bearer tok-1', 'Bearer tok-2'])
    expect(store.token?.access_token).toBe('tok-2')
  })

  it('объединяет дубли предметов в пакете', async () => {
    const store = new MemoryStore()
    const item = IDS[5]
    let historyCalls = 0
    const fetchFn: FetchLike = async (url) => {
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('RU', item)) {
        historyCalls += 1
        return json({ prices: [{ price: 77, amount: 1, time: '2026-01-01T00:00:00Z' }] })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const response = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: [item, item] }),
      makeEnv(store),
      { fetchFn }
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as PricesBody
    expect(Object.keys(body.prices)).toEqual([item])
    expect(historyCalls).toBe(1)
  })

  it('включает паузу после 429 и до её конца отдаёт кэш со stale: true', async () => {
    const store = new MemoryStore()
    const item = IDS[6]
    let now = Date.UTC(2026, 0, 10, 12, 0, 0)
    let tokenCalls = 0
    let historyCalls = 0
    let mode: 'ok' | 'rateLimited' | 'ok2' = 'ok'
    const fetchFn: FetchLike = async (url) => {
      if (url === TOKEN_URL) {
        tokenCalls += 1
        return tokenResponse()
      }
      if (url === historyUrl('RU', item)) {
        historyCalls += 1
        if (mode === 'rateLimited') {
          return json({ error: 'too_many_requests' }, 429, { 'Retry-After': '120' })
        }
        const price = mode === 'ok' ? 100 : 200
        return json({ prices: [{ price, amount: 1, time: new Date(now).toISOString() }] })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const env = makeEnv(store)
    const get = async () =>
      (await (
        await callWithStore(store, pricesRequest({ region: 'RU', items: [item] }), env, {
          fetchFn,
          now: () => now,
        })
      ).json()) as PricesBody

    const first = await get()
    expect(first.prices[item]).toMatchObject({ unitPrice: 100, stale: false })
    expect(historyCalls).toBe(1)
    expect(store.pauseUntil).toBe(0)

    now += 21 * 60 * 1000 // кэш устарел
    mode = 'rateLimited'
    const limited = await get()
    expect(limited.prices[item]).toEqual({
      unitPrice: 100,
      source: 'history',
      samples: 1,
      updatedAt: first.prices[item].updatedAt,
      stale: true,
    })
    expect(historyCalls).toBe(2)
    expect(store.pauseUntil).toBe(now + 120_000)

    now += 60 * 1000 // пауза ещё активна
    mode = 'ok2'
    const duringPause = await get()
    expect(duringPause.prices[item]).toMatchObject({
      unitPrice: 100,
      stale: true,
    })
    expect(historyCalls).toBe(2)
    expect(tokenCalls).toBe(1)

    now = store.pauseUntil + 1000
    const afterPause = await get()
    expect(afterPause.prices[item]).toMatchObject({ unitPrice: 200, stale: false })
    expect(historyCalls).toBe(3)
    expect(tokenCalls).toBe(1)
  })

  it('после 429 без кэша возвращает пустую цену со stale: true и ставит паузу', async () => {
    const store = new MemoryStore()
    const item = IDS[7]
    const now = Date.UTC(2026, 0, 10, 12, 0, 0)
    let calls = 0
    const fetchFn: FetchLike = async (url) => {
      calls += 1
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('RU', item)) {
        return new Response('rate limited', { status: 429 })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const response = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: [item] }),
      makeEnv(store),
      { fetchFn, now: () => now }
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as PricesBody
    expect(body.prices[item]).toEqual({
      unitPrice: null,
      source: null,
      samples: 0,
      updatedAt: new Date(now).toISOString(),
      stale: true,
    })
    expect(store.pauseUntil).toBe(now + 60_000)
    expect(calls).toBe(2)
  })

  it('ограничивает суточное число обращений к API счётчиком D1', async () => {
    const store = new MemoryStore()
    const item = IDS[8]
    let now = Date.UTC(2026, 0, 10, 12, 0, 0)
    let fetchCalls = 0
    const fetchFn: FetchLike = async (url) => {
      fetchCalls += 1
      if (url === TOKEN_URL) return tokenResponse()
      if (url === historyUrl('RU', item)) {
        return json({ prices: [{ price: 100 * fetchCalls, amount: 1, time: new Date(now).toISOString() }] })
      }
      throw new Error(`unexpected url ${url}`)
    }
    const env = makeEnv(store, { DAILY_API_LIMIT: '2' })
    const get = async () =>
      (await (
        await callWithStore(store, pricesRequest({ region: 'RU', items: [item] }), env, {
          fetchFn,
          now: () => now,
        })
      ).json()) as PricesBody

    const first = await get()
    expect(first.prices[item]).toMatchObject({ unitPrice: 200, stale: false })
    // Токен + история = 2 обращения, лимит исчерпан.
    expect(fetchCalls).toBe(2)
    expect(store.usage.get('2026-01-10')).toBe(2)

    now += 21 * 60 * 1000
    const limited = await get()
    expect(limited.prices[item]).toMatchObject({ unitPrice: 200, stale: true })
    expect(fetchCalls).toBe(2)
  })
})

describe('Защита и валидация', () => {
  it('отклоняет пакет больше 20 предметов и неизвестные ID', async () => {
    const store = new MemoryStore()
    const fetchFn = vi.fn<FetchLike>()
    const env = makeEnv(store)

    const tooMany = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: IDS.slice(0, 21) }),
      env,
      { fetchFn }
    )
    expect(tooMany.status).toBe(400)

    const unknown = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: [IDS[0], 'definitely-unknown-id'] }),
      env,
      { fetchFn }
    )
    expect(unknown.status).toBe(400)

    const badRegion = await callWithStore(store, 
      pricesRequest({ region: 'XX', items: [IDS[0]] }),
      env,
      { fetchFn }
    )
    expect(badRegion.status).toBe(400)

    expect(store.readCalls).toBe(0)
    expect(fetchFn).not.toHaveBeenCalled()

    const twenty = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: IDS.slice(0, 20) }),
      makeEnv(store),
      {
        fetchFn: async (url) => {
          if (url === TOKEN_URL) return tokenResponse()
          if (url.includes('/history?')) return json({ prices: [] })
          if (url.includes('/lots?')) return json({ lots: [] })
          throw new Error(`unexpected url ${url}`)
        },
      }
    )
    expect(twenty.status).toBe(200)
  })

  it('разрешает только GET /health и POST /v1/prices', async () => {
    const store = new MemoryStore()
    const env = makeEnv(store)

    const health = await callWithStore(store, new Request('https://proxy.test/health'), env)
    expect(health.status).toBe(200)
    expect(await health.json()).toEqual({ ok: true })

    const healthPost = await callWithStore(store, 
      new Request('https://proxy.test/health', { method: 'POST' }),
      env
    )
    expect(healthPost.status).toBe(405)

    const pricesGet = await callWithStore(store, 
      new Request('https://proxy.test/v1/prices'),
      env
    )
    expect(pricesGet.status).toBe(405)

    const notFound = await callWithStore(store, 
      new Request('https://proxy.test/other'),
      env
    )
    expect(notFound.status).toBe(404)
  })

  it('ограничивает размер тела запроса', async () => {
    const store = new MemoryStore()
    const body = JSON.stringify({ region: 'RU', items: [IDS[0]], pad: 'x'.repeat(5000) })
    const response = await callWithStore(store, 
      new Request('https://proxy.test/v1/prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
      makeEnv(store)
    )
    expect(response.status).toBe(413)
    expect(store.readCalls).toBe(0)
  })

  it('использует rate limiting binding на клиента и возвращает 429', async () => {
    const store = new MemoryStore()
    const keys: string[] = []
    const limiter: RateLimiterBinding = {
      async limit({ key }) {
        keys.push(key)
        return { success: false }
      },
    }
    const response = await callWithStore(store, 
      pricesRequest({ region: 'RU', items: [IDS[0]] }, { 'cf-connecting-ip': '203.0.113.10' }),
      makeEnv(store, { RATE_LIMITER: limiter })
    )
    expect(response.status).toBe(429)
    expect(await response.json()).toEqual({ error: 'rate_limited' })
    expect(keys).toEqual(['203.0.113.10'])
    expect(store.readCalls).toBe(0)
  })
})
