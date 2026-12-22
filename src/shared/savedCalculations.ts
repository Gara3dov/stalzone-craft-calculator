import type { Recipe } from './types'
import {
  calculateCraftCalculator,
  type CalculatorRowState,
  type CalculatorState,
} from './craftCalculator'
import {
  calculateCart,
  type CartBoughtMarks,
  type CartState,
} from './cartCalculator'
import { findRecipe } from './craftTree'

export const SAVED_CALCULATION_NAME_MAX_LENGTH = 80

export interface SavedCalculatorCard extends CalculatorState {
  qty?: number
  salePrice?: number
}

export interface SavedCalculatorEntry {
  id: string
  name: string
  kind: 'calculator'
  savedAt: number
  itemId: string
  card: SavedCalculatorCard
}

export interface SavedCartEntry {
  id: string
  name: string
  kind: 'cart'
  savedAt: number
  cart: CartState
}

export type SavedCalculation = SavedCalculatorEntry | SavedCartEntry

export interface SavedCalculationTotal {
  total: number
  missingPrices: number
  available: boolean
}

export interface CreateSavedCalculatorInput {
  id: string
  name: string
  savedAt: number
  itemId: string
  card: SavedCalculatorCard
}

export interface CreateSavedCartInput {
  id: string
  name: string
  savedAt: number
  cart: CartState
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isBoughtMark(value: unknown): value is number | null {
  return value === null || isNonNegativeNumber(value)
}

export function normalizeCalculationName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, SAVED_CALCULATION_NAME_MAX_LENGTH)
}

function normalizeStoredName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = normalizeCalculationName(value)
  return normalized ? normalized : null
}

function cloneCalculatorRow(row: CalculatorRowState): CalculatorRowState {
  const result: CalculatorRowState = {}
  if (isNonNegativeNumber(row.have)) result.have = row.have
  if (row.mode === 'craft' || row.mode === 'buy') result.mode = row.mode
  if (row.bought === null || isNonNegativeNumber(row.bought)) result.bought = row.bought
  return result
}

function cloneNumberRecord(record: Record<string, number | undefined>): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(record)) {
    if (isNonNegativeNumber(value)) result[key] = value
  }
  return result
}

function cloneBoughtMarks(marks: CartBoughtMarks): CartBoughtMarks {
  const result: CartBoughtMarks = {}
  for (const [key, value] of Object.entries(marks)) {
    if (isBoughtMark(value)) result[key] = value
  }
  return result
}

export function cloneSavedCalculatorCard(
  card: CalculatorState & { qty?: number; salePrice?: number }
): SavedCalculatorCard {
  const rows: Record<string, CalculatorRowState> = {}
  for (const [path, row] of Object.entries(card.rows)) {
    if (row && typeof row === 'object') rows[path] = cloneCalculatorRow(row)
  }
  const result: SavedCalculatorCard = {
    rows,
    prices: cloneNumberRecord(card.prices),
  }
  if (isNonNegativeNumber(card.qty)) result.qty = card.qty
  if (isNonNegativeNumber(card.salePrice)) result.salePrice = card.salePrice
  return result
}

export function cloneCartState(cart: CartState): CartState {
  return {
    items: cloneNumberRecord(cart.items),
    have: cloneNumberRecord(cart.have),
    prices: cloneNumberRecord(cart.prices),
    bought: cloneBoughtMarks(cart.bought ?? {}),
  }
}

export function createSavedCalculatorEntry(input: CreateSavedCalculatorInput): SavedCalculatorEntry {
  return {
    id: input.id,
    name: normalizeCalculationName(input.name),
    kind: 'calculator',
    savedAt: input.savedAt,
    itemId: input.itemId,
    card: cloneSavedCalculatorCard(input.card),
  }
}

export function createSavedCartEntry(input: CreateSavedCartInput): SavedCartEntry {
  return {
    id: input.id,
    name: normalizeCalculationName(input.name),
    kind: 'cart',
    savedAt: input.savedAt,
    cart: cloneCartState(input.cart),
  }
}

export function addSavedCalculation(
  list: SavedCalculation[],
  entry: SavedCalculation
): SavedCalculation[] {
  return [entry, ...list]
}

export function renameSavedCalculation(
  list: SavedCalculation[],
  id: string,
  name: string
): SavedCalculation[] {
  const normalized = normalizeCalculationName(name)
  if (!normalized) return list
  let changed = false
  const next = list.map((entry) => {
    if (entry.id !== id || entry.name === normalized) return entry
    changed = true
    return { ...entry, name: normalized }
  })
  return changed ? next : list
}

export function removeSavedCalculation(list: SavedCalculation[], id: string): SavedCalculation[] {
  if (!list.some((entry) => entry.id === id)) return list
  return list.filter((entry) => entry.id !== id)
}

export function calculateSavedCalculationTotal(
  entry: SavedCalculation,
  recipes: Recipe[]
): SavedCalculationTotal {
  if (entry.kind === 'cart') {
    const summary = calculateCart(entry.cart.items, entry.cart.have, entry.cart.prices, recipes)
    return { total: summary.total, missingPrices: summary.missingPrices, available: true }
  }
  const recipe = findRecipe(entry.itemId, recipes)
  if (!recipe) return { total: 0, missingPrices: 0, available: false }
  const result = calculateCraftCalculator(entry.itemId, entry.card.qty ?? 0, recipes, entry.card)
  if (!result) return { total: 0, missingPrices: 0, available: false }
  return { total: result.total, missingPrices: result.missingPrices, available: true }
}

export function formatSavedCalculationDate(savedAt: number, language: 'ru' | 'en'): string {
  const date = new Date(savedAt)
  if (Number.isNaN(date.getTime())) return '—'
  const locale = language === 'ru' ? 'ru-RU' : 'en-US'
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

function normalizeStoredRows(value: unknown): Record<string, CalculatorRowState> | null {
  if (!isPlainObject(value)) return null
  const result: Record<string, CalculatorRowState> = {}
  for (const [path, rawRow] of Object.entries(value)) {
    if (!path || !isPlainObject(rawRow)) return null
    const row: CalculatorRowState = {}
    if ('have' in rawRow && rawRow.have !== undefined) {
      if (!isNonNegativeNumber(rawRow.have)) return null
      row.have = rawRow.have
    }
    if ('mode' in rawRow && rawRow.mode !== undefined) {
      if (rawRow.mode !== 'craft' && rawRow.mode !== 'buy') return null
      row.mode = rawRow.mode
    }
    if ('bought' in rawRow && rawRow.bought !== undefined) {
      if (!isBoughtMark(rawRow.bought)) return null
      row.bought = rawRow.bought
    }
    result[path] = row
  }
  return result
}

function normalizeStoredPrices(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null
  const result: Record<string, number> = {}
  for (const [key, price] of Object.entries(value)) {
    if (!key || !isNonNegativeNumber(price)) return null
    result[key] = price
  }
  return result
}

function normalizeStoredCard(value: unknown): SavedCalculatorCard | null {
  if (!isPlainObject(value)) return null
  const rows = normalizeStoredRows(value.rows)
  if (!rows) return null
  const prices = normalizeStoredPrices(value.prices)
  if (!prices) return null
  const card: SavedCalculatorCard = { rows, prices }
  if ('qty' in value && value.qty !== undefined) {
    if (!isNonNegativeNumber(value.qty)) return null
    card.qty = value.qty
  }
  if ('salePrice' in value && value.salePrice !== undefined) {
    if (!isNonNegativeNumber(value.salePrice)) return null
    card.salePrice = value.salePrice
  }
  return card
}

function normalizeStoredNumberRecord(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null
  const result: Record<string, number> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (!key || !isNonNegativeNumber(entry)) return null
    result[key] = entry
  }
  return result
}

function normalizeStoredCart(value: unknown): CartState | null {
  if (!isPlainObject(value)) return null
  const items = normalizeStoredNumberRecord(value.items)
  if (!items) return null
  const have = normalizeStoredNumberRecord(value.have)
  if (!have) return null
  const prices = normalizeStoredNumberRecord(value.prices)
  if (!prices) return null
  const cart: CartState = { items, have, prices }
  if (value.bought !== undefined) {
    if (!isPlainObject(value.bought)) return null
    const bought: CartBoughtMarks = {}
    for (const [key, mark] of Object.entries(value.bought)) {
      if (!key || !isBoughtMark(mark)) return null
      bought[key] = mark
    }
    cart.bought = bought
  }
  return cart
}

function normalizeStoredCalculation(value: unknown): SavedCalculation | null {
  if (!isPlainObject(value)) return null
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  if (!id || id.length > 200) return null
  const name = normalizeStoredName(value.name)
  if (!name) return null
  const savedAt = value.savedAt
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt) || savedAt <= 0) return null

  if (value.kind === 'calculator') {
    const itemId = typeof value.itemId === 'string' ? value.itemId.trim() : ''
    if (!itemId) return null
    const card = normalizeStoredCard(value.card)
    if (!card) return null
    return { id, name, kind: 'calculator', savedAt, itemId, card }
  }

  if (value.kind === 'cart') {
    const cart = normalizeStoredCart(value.cart)
    if (!cart) return null
    return { id, name, kind: 'cart', savedAt, cart }
  }

  return null
}

/**
 * Проверяет и возвращает нормализованный список сохранённых расчётов.
 * Возвращает null, если формат неверный или id повторяются.
 */
export function normalizeSavedCalculations(value: unknown): SavedCalculation[] | null {
  if (!Array.isArray(value)) return null
  const seen = new Set<string>()
  const result: SavedCalculation[] = []
  for (const raw of value) {
    const normalized = normalizeStoredCalculation(raw)
    if (!normalized || seen.has(normalized.id)) return null
    seen.add(normalized.id)
    result.push(normalized)
  }
  return result
}

export function isSavedCalculations(value: unknown): value is SavedCalculation[] {
  return normalizeSavedCalculations(value) !== null
}
