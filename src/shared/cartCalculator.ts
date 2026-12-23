import type { Recipe } from './types'
import { findRecipe } from './craftTree'
import {
  calcCrafts,
  calculateCraftCalculator,
  type CalculatorRowResult,
  type CalculatorRowState,
  type CalculatorState,
} from './craftCalculator'

export type CartBoughtMarks = Record<string, number | null>

/** Снимок калькулятора одного предмета в корзине. */
export interface CartPosition {
  itemId: string
  crafts: number
  needed: number
  state: CalculatorState
}

export interface CartState {
  positions: Record<string, CartPosition>
  have: Record<string, number>
  prices: Record<string, number>
  /** Отметки «Куплено»: прежнее значение «Есть» (null — поле было пустым). */
  bought?: CartBoughtMarks
}

export interface CartCraftEntry {
  itemId: string
  crafts: number
  pieces: number
  isRoot: boolean
  isIntermediate: boolean
}

export interface CartResourceRow {
  itemId: string
  need: number
  have: number
  price?: number
  buy: number
  sum?: number
  /** Строка покрытого складом крафтящегося промежуточного предмета. */
  readOnly: boolean
}

export interface CartSummary {
  rows: CartResourceRow[]
  craftEntries: CartCraftEntry[]
  intermediateCrafts: CartCraftEntry[]
  total: number
  missingPrices: number
  complete: boolean
}

export const EMPTY_CART_STATE: CartState = { positions: {}, have: {}, prices: {}, bought: {} }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isBoughtMark(value: unknown): value is number | null {
  return value === null || isNonNegativeNumber(value)
}

function normalizeNonNegativeInteger(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value < 0) return undefined
  return Math.floor(value)
}

function cloneCalculatorRow(row: CalculatorRowState): CalculatorRowState {
  const result: CalculatorRowState = {}
  if (row.have !== undefined) {
    const have = normalizeNonNegativeInteger(row.have)
    if (have !== undefined) result.have = have
  }
  if (row.mode === 'craft' || row.mode === 'buy') result.mode = row.mode
  if (row.bought === null) result.bought = null
  else if (row.bought !== undefined) {
    const bought = normalizeNonNegativeInteger(row.bought)
    if (bought !== undefined) result.bought = bought
  }
  return result
}

export function cloneCalculatorState(state: CalculatorState): CalculatorState {
  const rows: Record<string, CalculatorRowState> = {}
  for (const [path, row] of Object.entries(state.rows ?? {})) {
    if (path && isPlainObject(row)) rows[path] = cloneCalculatorRow(row)
  }
  const prices: Record<string, number> = {}
  for (const [itemId, value] of Object.entries(state.prices ?? {})) {
    if (!itemId) continue
    const price = normalizeNonNegativeInteger(value)
    if (price !== undefined) prices[itemId] = price
  }
  return { rows, prices }
}

function cloneBoughtMarks(marks: CartBoughtMarks): CartBoughtMarks {
  const result: CartBoughtMarks = {}
  for (const [itemId, value] of Object.entries(marks)) {
    if (!itemId) continue
    if (value === null) result[itemId] = null
    else {
      const normalized = normalizeNonNegativeInteger(value)
      if (normalized !== undefined) result[itemId] = normalized
    }
  }
  return result
}

export function cloneCartState(cart: CartState): CartState {
  const positions: Record<string, CartPosition> = {}
  for (const [itemId, position] of Object.entries(cart.positions ?? {})) {
    if (!itemId || !position) continue
    positions[itemId] = {
      itemId: position.itemId,
      crafts: position.crafts,
      needed: position.needed,
      state: cloneCalculatorState(position.state),
    }
  }
  return {
    positions,
    have: cloneNumberRecord(cart.have),
    prices: cloneNumberRecord(cart.prices),
    bought: cloneBoughtMarks(cart.bought ?? {}),
  }
}

function cloneNumberRecord(record: Record<string, number>): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(record ?? {})) {
    if (!key) continue
    const normalized = normalizeNonNegativeInteger(value)
    if (normalized !== undefined) result[key] = normalized
  }
  return result
}

function normalizeCalculatorRows(value: unknown): Record<string, CalculatorRowState> | null {
  if (!isPlainObject(value)) return null
  const rows: Record<string, CalculatorRowState> = {}
  for (const [path, rawRow] of Object.entries(value)) {
    if (!path || !isPlainObject(rawRow)) return null
    const row: CalculatorRowState = {}
    if (rawRow.have !== undefined) {
      if (!isNonNegativeNumber(rawRow.have)) return null
      row.have = Math.floor(rawRow.have)
    }
    if (rawRow.mode !== undefined) {
      if (rawRow.mode !== 'craft' && rawRow.mode !== 'buy') return null
      row.mode = rawRow.mode
    }
    if (rawRow.bought !== undefined) {
      if (!isBoughtMark(rawRow.bought)) return null
      row.bought = rawRow.bought === null ? null : Math.floor(rawRow.bought)
    }
    rows[path] = row
  }
  return rows
}

function normalizeCalculatorPrices(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null
  const prices: Record<string, number> = {}
  for (const [itemId, rawPrice] of Object.entries(value)) {
    if (!itemId || rawPrice === undefined) continue
    if (!isNonNegativeNumber(rawPrice)) return null
    prices[itemId] = Math.floor(rawPrice)
  }
  return prices
}

function normalizeCalculatorState(value: unknown): CalculatorState | null {
  if (!isPlainObject(value)) return null
  const rows = normalizeCalculatorRows(value.rows)
  if (!rows) return null
  const prices = normalizeCalculatorPrices(value.prices)
  if (!prices) return null
  return { rows, prices }
}

function normalizeStoredNumberRecord(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null
  const result: Record<string, number> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (!key || !isNonNegativeNumber(entry)) return null
    result[key] = Math.floor(entry)
  }
  return result
}

/**
 * Проверяет и нормализует корзину нового формата со снимками позиций.
 * Старый формат (items) и повреждённые данные возвращают null.
 */
export function normalizeCartState(value: unknown): CartState | null {
  if (!isPlainObject(value) || !isPlainObject(value.positions)) return null
  const positions: Record<string, CartPosition> = {}
  for (const [itemId, rawPosition] of Object.entries(value.positions)) {
    if (!itemId || !isPlainObject(rawPosition)) return null
    if (rawPosition.itemId !== itemId) return null
    if (
      typeof rawPosition.crafts !== 'number' ||
      !Number.isInteger(rawPosition.crafts) ||
      rawPosition.crafts <= 0
    ) {
      return null
    }
    if (
      typeof rawPosition.needed !== 'number' ||
      !Number.isFinite(rawPosition.needed) ||
      rawPosition.needed <= 0
    ) {
      return null
    }
    const state = normalizeCalculatorState(rawPosition.state)
    if (!state) return null
    positions[itemId] = {
      itemId,
      crafts: rawPosition.crafts,
      needed: rawPosition.needed,
      state,
    }
  }
  const have = normalizeStoredNumberRecord(value.have)
  if (!have) return null
  const prices = normalizeStoredNumberRecord(value.prices)
  if (!prices) return null
  const bought: CartBoughtMarks = {}
  if (value.bought !== undefined) {
    if (!isPlainObject(value.bought)) return null
    for (const [itemId, mark] of Object.entries(value.bought)) {
      if (!itemId || !isBoughtMark(mark)) return null
      bought[itemId] = mark === null ? null : Math.floor(mark)
    }
  }
  return { positions, have, prices, bought }
}

export function isCartState(value: unknown): value is CartState {
  return normalizeCartState(value) !== null
}

/** Создаёт снимок позиции корзины из состояния калькулятора. */
export function createCartPosition(
  itemId: string,
  recipe: Recipe | undefined,
  needed: number,
  state: CalculatorState
): CartPosition | null {
  const cleanId = itemId.trim()
  if (!cleanId) return null
  const safeNeeded =
    Number.isFinite(needed) && needed > 0
      ? needed
      : recipe && recipe.outputQty > 0
        ? recipe.outputQty
        : 1
  const crafts =
    recipe && recipe.outputQty > 0
      ? calcCrafts(safeNeeded, recipe.outputQty)
      : Math.max(1, Math.floor(safeNeeded))
  if (crafts <= 0) return null
  return {
    itemId: cleanId,
    crafts,
    needed: recipe && recipe.outputQty > 0 ? safeNeeded : crafts,
    state: cloneCalculatorState(state),
  }
}

/** Добавляет или заменяет позицию корзины её снимком (без дублей). */
export function upsertCartPosition(cart: CartState, position: CartPosition): CartState {
  return {
    ...cart,
    positions: {
      ...cart.positions,
      [position.itemId]: {
        ...position,
        state: cloneCalculatorState(position.state),
      },
    },
  }
}

export function removeCartPosition(cart: CartState, itemId: string): CartState {
  if (!(itemId in cart.positions)) return cart
  const positions = { ...cart.positions }
  delete positions[itemId]
  return { ...cart, positions }
}

/**
 * Быстрое «+»: новая позиция — 1 крафт со снимком сохранённого состояния
 * калькулятора (или по умолчанию); существующая — +1 крафт с её снимком.
 */
export function quickAddCartPosition(
  cart: CartState,
  itemId: string,
  recipes: Recipe[],
  savedState?: CalculatorState | null
): CartState {
  const recipe = findRecipe(itemId, recipes)
  const existing = cart.positions[itemId]
  if (existing) {
    const crafts = existing.crafts + 1
    const needed = recipe && recipe.outputQty > 0 ? crafts * recipe.outputQty : crafts
    return {
      ...cart,
      positions: {
        ...cart.positions,
        [itemId]: {
          ...existing,
          crafts,
          needed,
          state: cloneCalculatorState(existing.state),
        },
      },
    }
  }
  if (!recipe) return cart
  const state = savedState ? cloneCalculatorState(savedState) : { rows: {}, prices: {} }
  const position = createCartPosition(itemId, recipe, recipe.outputQty, state)
  if (!position) return cart
  return upsertCartPosition(cart, position)
}

/** Меняет число крафтов позиции, сохраняя её снимок; 0/пусто — удаляет позицию. */
export function changeCartPositionCrafts(
  cart: CartState,
  itemId: string,
  crafts: number | undefined,
  recipes: Recipe[]
): CartState {
  const existing = cart.positions[itemId]
  if (!existing) return cart
  if (crafts === undefined || !Number.isFinite(crafts) || crafts <= 0) {
    return removeCartPosition(cart, itemId)
  }
  const nextCrafts = Math.floor(crafts)
  if (nextCrafts <= 0) return removeCartPosition(cart, itemId)
  const recipe = findRecipe(itemId, recipes)
  const needed = recipe && recipe.outputQty > 0 ? nextCrafts * recipe.outputQty : nextCrafts
  return {
    ...cart,
    positions: {
      ...cart.positions,
      [itemId]: { ...existing, crafts: nextCrafts, needed },
    },
  }
}

interface ResourceAccumulator {
  need: number
  have: number
  price?: number
  allReadOnly: boolean
}

interface CraftAccumulator {
  crafts: number
  pieces: number
}

function addResource(
  resources: Map<string, ResourceAccumulator>,
  itemId: string,
  need: number,
  have: number,
  price: number | undefined,
  readOnly: boolean
): void {
  if (need <= 0) return
  const existing = resources.get(itemId)
  if (existing) {
    existing.need += need
    existing.have += have
    existing.allReadOnly = existing.allReadOnly && readOnly
    if (existing.price === undefined && price !== undefined) existing.price = price
    return
  }
  resources.set(itemId, { need, have, price, allReadOnly: readOnly })
}

function addCraft(
  crafts: Map<string, CraftAccumulator>,
  itemId: string,
  count: number,
  pieces: number
): void {
  if (count <= 0 && pieces <= 0) return
  const existing = crafts.get(itemId)
  if (existing) {
    existing.crafts += count
    existing.pieces += pieces
    return
  }
  crafts.set(itemId, { crafts: count, pieces })
}

/**
 * Считает корзину по снимкам позиций: для каждой позиции повторяет расчёт
 * калькулятора, собирает «Что скрафтить» и суммирует строки ресурсов.
 */
export function calculateCart(cart: CartState, recipes: Recipe[]): CartSummary {
  const resources = new Map<string, ResourceAccumulator>()
  const rootEntries: CartCraftEntry[] = []
  const intermediateMap = new Map<string, CraftAccumulator>()

  const walkRows = (rows: CalculatorRowResult[]): void => {
    for (const row of rows) {
      const craftBranch =
        row.buy > 0 && row.craftable && row.mode === 'craft' && !!row.subBlock
      if (craftBranch && row.subBlock) {
        addCraft(intermediateMap, row.itemId, row.subBlock.crafts, row.buy)
        walkRows(row.subBlock.rows)
        continue
      }
      if (row.buy <= 0 && row.craftable && row.mode === 'craft') {
        // Покрытый складом крафтящийся промежуточный предмет: подветку не раскрываем.
        const covered = row.need
        addResource(resources, row.itemId, covered, covered, row.price, true)
        continue
      }
      // Покупные/некрафтящиеся ресурсы, covered обычные ресурсы, ветки «купить».
      addResource(resources, row.itemId, row.need, row.have, row.price, false)
    }
  }

  for (const position of Object.values(cart.positions)) {
    if (!position) continue
    const crafts = normalizeNonNegativeInteger(position.crafts)
    if (crafts === undefined || crafts <= 0) continue
    const itemId = position.itemId
    const recipe = findRecipe(itemId, recipes)
    const rawNeeded =
      Number.isFinite(position.needed) && position.needed > 0
        ? position.needed
        : recipe && recipe.outputQty > 0
          ? crafts * recipe.outputQty
          : crafts

    if (!recipe) {
      rootEntries.push({
        itemId,
        crafts,
        pieces: rawNeeded,
        isRoot: true,
        isIntermediate: false,
      })
      addResource(resources, itemId, rawNeeded, 0, position.state.prices?.[itemId], false)
      continue
    }

    const block = calculateCraftCalculator(itemId, rawNeeded, recipes, position.state)
    rootEntries.push({
      itemId,
      crafts: block ? block.crafts : crafts,
      pieces: block ? block.needed : rawNeeded,
      isRoot: true,
      isIntermediate: false,
    })
    if (!block) {
      addResource(resources, itemId, rawNeeded, 0, position.state.prices?.[itemId], false)
      continue
    }
    walkRows(block.rows)
  }

  const intermediateCrafts: CartCraftEntry[] = [...intermediateMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([itemId, value]) => ({
      itemId,
      crafts: value.crafts,
      pieces: value.pieces,
      isRoot: false,
      isIntermediate: true,
    }))

  const rows: CartResourceRow[] = []
  let total = 0
  let missingPrices = 0

  const sortedResources = [...resources.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [itemId, accumulated] of sortedResources) {
    const need = accumulated.need
    const readOnly = accumulated.allReadOnly
    let haveValue: number
    let price: number | undefined
    if (readOnly) {
      // Строка «Нужно = Есть», только для чтения; правки корзины её не меняют.
      haveValue = need
      price = accumulated.price
    } else {
      const overrideHave = normalizeNonNegativeInteger(cart.have[itemId])
      const overridePrice = normalizeNonNegativeInteger(cart.prices[itemId])
      haveValue = overrideHave !== undefined ? overrideHave : accumulated.have
      price = overridePrice !== undefined ? overridePrice : accumulated.price
    }
    const buy = readOnly ? 0 : Math.max(0, need - haveValue)
    const sum = buy === 0 ? 0 : price === undefined ? undefined : buy * price
    if (buy > 0 && price === undefined) missingPrices += 1
    if (sum !== undefined) total += sum
    rows.push({
      itemId,
      need,
      have: haveValue,
      price,
      buy,
      sum,
      readOnly,
    })
  }

  return {
    rows,
    craftEntries: [...rootEntries, ...intermediateCrafts],
    intermediateCrafts,
    total,
    missingPrices,
    complete: missingPrices === 0,
  }
}

/**
 * Раскладывает позиции (предмет → число крафтов) до базовых ресурсов.
 * Используется расчётом выгодных крафтов; корзина считает по снимкам.
 */
export function expandCartPositions(
  items: Record<string, number>,
  recipes: Recipe[]
): Map<string, number> {
  const totals = new Map<string, number>()

  const add = (itemId: string, qty: number): void => {
    if (qty <= 0) return
    totals.set(itemId, (totals.get(itemId) ?? 0) + qty)
  }

  const expandNeed = (itemId: string, need: number, ancestors: string[]): void => {
    if (need <= 0) return
    const recipe = findRecipe(itemId, recipes)
    if (!recipe || ancestors.includes(itemId)) {
      add(itemId, need)
      return
    }
    const crafts = calcCrafts(need, recipe.outputQty)
    if (crafts <= 0) return
    for (const input of recipe.inputs) {
      expandNeed(input.id, input.qty * crafts, [...ancestors, itemId])
    }
  }

  for (const [itemId, rawCrafts] of Object.entries(items)) {
    const crafts = normalizeNonNegativeInteger(rawCrafts)
    if (crafts === undefined || crafts <= 0) continue
    const recipe = findRecipe(itemId, recipes)
    if (!recipe) {
      add(itemId, crafts)
      continue
    }
    for (const input of recipe.inputs) {
      expandNeed(input.id, input.qty * crafts, [itemId])
    }
  }

  return totals
}
