// Хранилище состояния прокси в D1. Чтение и запись выполняются батчами,
// чтобы укладываться в лимит подзапросов Workers.

import type { AuctionPriceSource } from './pricing'

export interface PriceRow {
  item: string
  region: string
  unit_price: number | null
  source: AuctionPriceSource | null
  samples: number
  updated_at: number
}

export interface TokenRow {
  access_token: string
  expires_at: number
}

export interface ReadState {
  token: TokenRow | null
  pauseUntil: number
  usage: number
  prices: PriceRow[]
}

export interface WriteState {
  prices: PriceRow[]
  token: TokenRow | null
  pauseUntil: number | null
  day: string
  usageDelta: number
}

export interface PriceStore {
  readState(region: string, items: string[], day: string): Promise<ReadState>
  writeState(state: WriteState): Promise<void>
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function parsePriceRow(value: unknown): PriceRow | null {
  const row = asRecord(value)
  if (!row) return null
  if (typeof row.item !== 'string' || typeof row.region !== 'string') return null
  const source = row.source === 'history' || row.source === 'lots' ? row.source : null
  return {
    item: row.item,
    region: row.region,
    unit_price: numberOrNull(row.unit_price),
    source,
    samples: Math.max(0, Math.trunc(numberOrNull(row.samples) ?? 0)),
    updated_at: numberOrNull(row.updated_at) ?? 0,
  }
}

export class D1PriceStore implements PriceStore {
  constructor(private readonly db: D1Database) {}

  async readState(region: string, items: string[], day: string): Promise<ReadState> {
    const statements: D1PreparedStatement[] = [
      this.db.prepare('SELECT access_token, expires_at FROM oauth_token WHERE id = 1'),
      this.db.prepare("SELECT value FROM meta WHERE key = 'paused_until'"),
      this.db.prepare('SELECT count FROM api_usage WHERE day = ?').bind(day),
    ]
    if (items.length > 0) {
      const placeholders = items.map(() => '?').join(', ')
      statements.push(
        this.db
          .prepare(
            `SELECT item, region, unit_price, source, samples, updated_at FROM prices WHERE region = ? AND item IN (${placeholders})`
          )
          .bind(region, ...items)
      )
    }

    const results = await this.db.batch(statements)
    const tokenRecord = asRecord(results[0]?.results?.[0])
    let token: TokenRow | null = null
    if (tokenRecord && typeof tokenRecord.access_token === 'string') {
      token = {
        access_token: tokenRecord.access_token,
        expires_at: numberOrNull(tokenRecord.expires_at) ?? 0,
      }
    }

    const pauseRecord = asRecord(results[1]?.results?.[0])
    const pauseUntil = Math.max(0, numberOrNull(pauseRecord?.value) ?? 0)
    const usageRecord = asRecord(results[2]?.results?.[0])
    const usage = Math.max(0, numberOrNull(usageRecord?.count) ?? 0)

    const priceRows: PriceRow[] = []
    if (items.length > 0) {
      const rawRows = results[3]?.results ?? []
      for (const raw of rawRows) {
        const row = parsePriceRow(raw)
        if (row) priceRows.push(row)
      }
    }

    return { token, pauseUntil, usage, prices: priceRows }
  }

  async writeState(state: WriteState): Promise<void> {
    const statements: D1PreparedStatement[] = []

    for (const row of state.prices) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO prices (item, region, unit_price, source, samples, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(region, item) DO UPDATE SET
               unit_price = excluded.unit_price,
               source = excluded.source,
               samples = excluded.samples,
               updated_at = excluded.updated_at`
          )
          .bind(
            row.item,
            row.region,
            row.unit_price,
            row.source,
            row.samples,
            row.updated_at
          )
      )
    }

    if (state.token) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO oauth_token (id, access_token, expires_at)
             VALUES (1, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               access_token = excluded.access_token,
               expires_at = excluded.expires_at`
          )
          .bind(state.token.access_token, state.token.expires_at)
      )
    }

    if (state.pauseUntil !== null) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO meta (key, value) VALUES ('paused_until', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`
          )
          .bind(String(state.pauseUntil))
      )
    }

    if (state.usageDelta > 0) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO api_usage (day, count) VALUES (?, ?)
             ON CONFLICT(day) DO UPDATE SET count = count + excluded.count`
          )
          .bind(state.day, state.usageDelta)
      )
    }

    if (statements.length > 0) {
      await this.db.batch(statements)
    }
  }
}
