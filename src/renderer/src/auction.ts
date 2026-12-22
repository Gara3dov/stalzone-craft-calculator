import type {
  AuctionError,
  AuctionErrorCode,
  AuctionPriceFailure,
  AuctionPriceResult,
  AuctionPriceSuccess,
} from '../../shared/auction'
import { itemById } from './data'
import type { I18n } from './i18n'

export interface AuctionFetchOutcome {
  prices: AuctionPriceSuccess[]
  message: string
}

export function describeAuctionErrorCode(code: AuctionErrorCode, t: I18n['t']): string {
  switch (code) {
    case 'noKeys':
      return t.auctionErrorNoKeys
    case 'noInternet':
      return t.auctionErrorNoInternet
    case 'unauthorized':
      return t.auctionErrorUnauthorized
    case 'forbidden':
      return t.auctionErrorForbidden
    case 'rateLimited':
      return t.auctionErrorRateLimited
    case 'demoToken':
      return t.auctionErrorDemoToken
    case 'serverError':
      return t.auctionErrorServer
    default:
      return t.auctionErrorUnknown
  }
}

export function describeAuctionError(error: AuctionError | undefined, t: I18n['t']): string {
  return describeAuctionErrorCode(error?.code ?? 'unknown', t)
}

function isSuccessResult(result: AuctionPriceResult | undefined): result is AuctionPriceSuccess {
  return (
    !!result &&
    result.ok === true &&
    typeof result.itemId === 'string' &&
    typeof result.price === 'number' &&
    Number.isFinite(result.price) &&
    result.price > 0 &&
    typeof result.fetchedAt === 'number' &&
    Number.isFinite(result.fetchedAt) &&
    (result.source === 'history' || result.source === 'lots')
  )
}

/** Запрос цен выполняется в главном процессе через preload; ошибки не пробрасываются в UI. */
export async function requestAuctionPrices(itemIds: string[]): Promise<AuctionPriceResult[]> {
  const ids = [
    ...new Set(
      itemIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    ),
  ]
  if (ids.length === 0) return []

  const failAll = (code: AuctionErrorCode): AuctionPriceResult[] =>
    ids.map((itemId) => ({ ok: false, itemId, error: { code } }))

  try {
    const api = window.api
    if (!api?.fetchAuctionPrices) return failAll('unknown')
    const response = await api.fetchAuctionPrices({ itemIds: ids })
    const byId = new Map<string, AuctionPriceResult>()
    if (response && Array.isArray(response.results)) {
      for (const result of response.results) {
        if (result && typeof result.itemId === 'string' && ids.includes(result.itemId)) {
          byId.set(result.itemId, result)
        }
      }
    }
    return ids.map((itemId) => {
      const result = byId.get(itemId)
      if (!result) return { ok: false, itemId, error: { code: 'unknown' } }
      if (isSuccessResult(result)) return result
      const error: AuctionError =
        result.ok === false && result.error && typeof result.error.code === 'string'
          ? result.error
          : { code: 'unknown' }
      return { ok: false, itemId, error }
    })
  } catch {
    return failAll('unknown')
  }
}

export async function fetchAuctionPricesForIds(
  itemIds: string[],
  i18n: I18n
): Promise<AuctionFetchOutcome> {
  const results = await requestAuctionPrices(itemIds)
  const prices = results.filter(isSuccessResult)
  const failures = results.filter((result): result is AuctionPriceFailure => !result.ok)
  if (failures.length === 0) return { prices, message: '' }

  const { t } = i18n
  const groups = new Map<AuctionErrorCode, string[]>()
  for (const failure of failures) {
    const code = failure.error?.code ?? 'unknown'
    const list = groups.get(code)
    if (list) list.push(failure.itemId)
    else groups.set(code, [failure.itemId])
  }

  const messages = [...groups.entries()].map(([code, ids]) => {
    if (code === 'noData') {
      const names = ids.map((id) => i18n.itemName(itemById.get(id), id)).join(', ')
      return i18n.format(t.auctionErrorNoData, { names })
    }
    return describeAuctionErrorCode(code, t)
  })

  return { prices, message: messages.join(' · ') }
}
