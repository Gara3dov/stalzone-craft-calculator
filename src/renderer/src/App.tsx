import { useEffect, useMemo, useRef, useState } from 'react'
import Fuse from 'fuse.js'
import {
  craftMeta,
  iconById,
  ingredientRecipeIndex,
  itemById,
  items,
  recipeByOutput,
  recipes,
  skills,
  type SkillSection,
} from './data'
import {
  buildCraftTree,
  findRecipe,
  type CraftTreeNode,
} from '../../shared/craftTree'
import {
  calculateCraftCalculator,
  type CalculatorRowState,
  type CalculatorState,
} from '../../shared/craftCalculator'
import {
  calculateCart,
  changeCartPositionCrafts,
  createCartPosition,
  EMPTY_CART_STATE,
  normalizeCartState,
  quickAddCartPosition,
  removeCartPosition,
  upsertCartPosition,
  type CartState,
} from '../../shared/cartCalculator'
import {
  addSavedCalculation,
  cloneCartState,
  cloneSavedCalculatorCard,
  createSavedCalculatorEntry,
  createSavedCartEntry,
  normalizeCalculationName,
  normalizeSavedCalculations,
  removeSavedCalculation,
  renameSavedCalculation,
  type SavedCalculation,
  type SavedCalculatorCard,
} from '../../shared/savedCalculations'
import { GAME_VERSION } from '../../shared/appInfo'
import {
  DEFAULT_UI_SCALE,
  normalizeUiDensity,
  normalizeUiScale,
  stepUiScale,
  type UiDensity,
  type UiScale,
} from '../../shared/uiPreferences'
import { getItemDetails } from '../../shared/itemDetails'
import { getIngredientUsages } from '../../shared/ingredientUsage'
import {
  countActiveCatalogFilters,
  createEmptyCatalogFilters,
  itemMatchesCatalogFilters,
  normalizeSearchText,
  toggleFilterValue,
  type CatalogFilters,
  type CraftKindFilter,
} from '../../shared/catalogFilters'
import type { AuctionMark, AuctionPriceSuccess } from '../../shared/auction'
import { Chip } from './components/Chip'
import { CartView } from './components/CartView'
import { CraftCalculator, CraftNeedsCard } from './components/CraftCalculator'
import { HelpView, type HelpFocus, type HelpSectionId } from './components/HelpView'
import { ItemIcon } from './components/ItemIcon'
import { NamePromptDialog } from './components/NamePromptDialog'
import { ProfitableCraftsView } from './components/ProfitableCraftsView'
import { SavedCalculationsView } from './components/SavedCalculationsView'
import { SettingsView } from './components/SettingsView'
import { UpdateNotice } from './components/UpdateNotice'
import { createI18n, I18nContext, useI18n, type I18n } from './i18n'
import { loadUpdateAutoCheck } from './updateClient'
import {
  USER_DATA_VERSION,
  type UserDataError,
} from '../../shared/userData'
import type { Language, Recipe } from '../../shared/types'

type View =
  | 'skills'
  | 'skill'
  | 'calculator'
  | 'profitable'
  | 'cart'
  | 'saved'
  | 'settings'
  | 'help'

const VIEWS: View[] = [
  'skills',
  'skill',
  'calculator',
  'profitable',
  'cart',
  'saved',
  'settings',
  'help',
]

interface SavedSession {
  view: View
  activeSkillId: string
  selectedId: string
}

interface HistoryEntry {
  view: View
  activeSkillId: string
  selectedId: string
  helpFocus: HelpFocus | null
}

interface HistoryState {
  entries: HistoryEntry[]
  index: number
}

function sameHistoryScreen(a: HistoryEntry, b: HistoryEntry): boolean {
  if (a.view !== b.view) return false
  if (a.view === 'skill') return a.activeSkillId === b.activeSkillId
  if (a.view === 'calculator') return a.selectedId === b.selectedId
  return true
}

type DataNotice =
  | { kind: 'saved'; filePath: string }
  | { kind: 'imported'; count: number }

type NameDialogState =
  | { mode: 'save-calculator' }
  | { mode: 'save-cart' }
  | { mode: 'rename'; id: string }

type SavedNotice = 'saved' | 'renamed' | 'deleted' | 'restored' | 'missing-item'
type CartNotice = 'added' | 'updated' | 'reset'

interface StoredCalculatorCard extends CalculatorState {
  qty?: number
  salePrice?: number
}

type StoredCalculators = Record<string, StoredCalculatorCard>

type UndoSnapshot =
  | {
      kind: 'calculator-reset'
      cardId: string
      card: StoredCalculatorCard | null
      marks: Record<string, AuctionMark> | null
    }
  | {
      kind: 'cart-clear'
      cart: CartState
      marks: Record<string, AuctionMark>
    }
  | {
      kind: 'saved-delete'
      savedCalculations: SavedCalculation[]
    }

function cloneAuctionMarksRecord(
  marks: Record<string, AuctionMark>
): Record<string, AuctionMark> {
  const result: Record<string, AuctionMark> = {}
  for (const [itemId, mark] of Object.entries(marks)) {
    const cloned: AuctionMark = { price: mark.price, at: mark.at }
    if (mark.stale === true) cloned.stale = true
    result[itemId] = cloned
  }
  return result
}

function toAuctionMark(price: AuctionPriceSuccess): AuctionMark {
  const mark: AuctionMark = { price: price.price, at: price.fetchedAt }
  if (price.stale === true) mark.stale = true
  return mark
}

function cloneSavedCalculationsSnapshot(list: SavedCalculation[]): SavedCalculation[] {
  return list.map((entry) =>
    entry.kind === 'cart'
      ? { ...entry, cart: cloneCartState(entry.cart) }
      : { ...entry, card: cloneSavedCalculatorCard(entry.card) }
  )
}

const CALC_STORAGE_KEY = 'stalzone-craft-calculator.v1'
const CART_STORAGE_KEY = 'stalzone-craft-calculator.cart.v1'
const FAVORITES_STORAGE_KEY = 'stalzone-craft-calculator.favorites.v1'
const RECENT_STORAGE_KEY = 'stalzone-craft-calculator.recent.v1'
const THEME_STORAGE_KEY = 'stalzone-craft-calculator.theme.v1'
const LANGUAGE_STORAGE_KEY = 'stalzone-craft-calculator.language.v1'
const UI_SCALE_STORAGE_KEY = 'stalzone-craft-calculator.ui-scale.v1'
const UI_DENSITY_STORAGE_KEY = 'stalzone-craft-calculator.ui-density.v1'
const AUCTION_MARKS_STORAGE_KEY = 'stalzone-craft-calculator.auction-marks.v1'
const SESSION_STORAGE_KEY = 'stalzone-craft-calculator.session.v1'
const SAVED_CALCULATIONS_STORAGE_KEY = 'stalzone-craft-calculator.saved-calculations.v1'
const RECENT_LIMIT = 12
const EMPTY_CALC_STATE: CalculatorState = { rows: {}, prices: {} }
const ITEM_RANK_ORDER = [
  'RANK_NEWBIE',
  'RANK_VETERAN',
  'RANK_STALKER',
  'RANK_MASTER',
  'RANK_LEGEND',
  'DEFAULT',
]

function createSavedCalculationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fall through to the timestamp-based id below.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

interface AuctionMarksState {
  calculators: Record<string, Record<string, AuctionMark>>
  cart: Record<string, AuctionMark>
}

function loadAuctionMarks(): AuctionMarksState {
  const empty: AuctionMarksState = { calculators: {}, cart: {} }
  try {
    if (typeof window === 'undefined') return empty
    const raw = window.localStorage.getItem(AUCTION_MARKS_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty
    const record = parsed as Record<string, unknown>
    const calculators: Record<string, Record<string, AuctionMark>> = {}
    if (
      record.calculators &&
      typeof record.calculators === 'object' &&
      !Array.isArray(record.calculators)
    ) {
      for (const [cardId, marks] of Object.entries(
        record.calculators as Record<string, unknown>
      )) {
        const sanitized = sanitizeAuctionMarks(marks)
        if (Object.keys(sanitized).length > 0) calculators[cardId] = sanitized
      }
    }
    return { calculators, cart: sanitizeAuctionMarks(record.cart) }
  } catch {
    return empty
  }
}

function sanitizeAuctionMarks(raw: unknown): Record<string, AuctionMark> {
  const result: Record<string, AuctionMark> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
  for (const [itemId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!itemById.has(itemId)) continue
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const mark = value as Record<string, unknown>
    const price =
      typeof mark.price === 'number' && Number.isFinite(mark.price) && mark.price > 0
        ? Math.floor(mark.price)
        : 0
    const at = typeof mark.at === 'number' && Number.isFinite(mark.at) ? mark.at : 0
    if (price <= 0 || at <= 0) continue
    result[itemId] = mark.stale === true ? { price, at, stale: true } : { price, at }
  }
  return result
}

type Theme = 'dark' | 'light'

function loadLanguage(): Language {
  try {
    if (typeof window === 'undefined') return 'ru'
    return window.localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'en' ? 'en' : 'ru'
  } catch {
    return 'ru'
  }
}

function loadTheme(): Theme {
  try {
    if (typeof window === 'undefined') return 'dark'
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function applyTheme(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
}

function loadUiScale(): UiScale {
  try {
    if (typeof window === 'undefined') return DEFAULT_UI_SCALE
    return normalizeUiScale(window.localStorage.getItem(UI_SCALE_STORAGE_KEY))
  } catch {
    return DEFAULT_UI_SCALE
  }
}

function loadUiDensity(): UiDensity {
  try {
    if (typeof window === 'undefined') return 'normal'
    return normalizeUiDensity(window.localStorage.getItem(UI_DENSITY_STORAGE_KEY))
  } catch {
    return 'normal'
  }
}

function applyUiScale(scale: UiScale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.uiScale = String(scale)
  }
  if (typeof window === 'undefined' || !window.api?.setUiScale) return
  try {
    void window.api.setUiScale(scale).catch(() => undefined)
  } catch {
    // IPC недоступен; интерфейс продолжает работать без масштабирования.
  }
}

function applyUiDensity(density: UiDensity): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.density = density
  }
}

const INITIAL_THEME = loadTheme()
applyTheme(INITIAL_THEME)
const INITIAL_UI_SCALE = loadUiScale()
const INITIAL_UI_DENSITY = loadUiDensity()
applyUiScale(INITIAL_UI_SCALE)
applyUiDensity(INITIAL_UI_DENSITY)

function describeDataError(error: UserDataError, i18n: I18n): string {
  const { t } = i18n
  switch (error.code) {
    case 'invalidJson':
      return t.dataErrorInvalidJson
    case 'invalidFormat':
      return t.dataErrorInvalidFormat
    case 'missingVersion':
      return t.dataErrorMissingVersion
    case 'unsupportedVersion':
      return i18n.format(t.dataErrorUnsupportedVersion, {
        version: error.receivedVersion || '?',
        expected: error.expectedVersion ?? USER_DATA_VERSION,
      })
    case 'missingData':
      return t.dataErrorMissingData
    case 'invalidCalculators':
      return t.dataErrorInvalidCalculators
    case 'invalidCart':
      return t.dataErrorInvalidCart
    case 'invalidSavedCalculations':
      return t.dataErrorInvalidSavedCalculations
    case 'invalidFavorites':
      return t.dataErrorInvalidFavorites
    case 'invalidRecent':
      return t.dataErrorInvalidRecent
    case 'invalidTheme':
      return t.dataErrorInvalidTheme
    case 'invalidLanguage':
      return t.dataErrorInvalidLanguage
    case 'readFailed':
      return t.dataErrorReadFailed
    case 'writeFailed':
      return t.dataErrorWriteFailed
    default:
      return t.dataErrorUnknown
  }
}

function loadItemIds(key: string, limit?: number): string[] {
  try {
    if (typeof window === 'undefined') return []
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const ids: string[] = []
    for (const value of parsed) {
      if (typeof value !== 'string' || seen.has(value) || !itemById.has(value)) continue
      seen.add(value)
      ids.push(value)
    }
    return limit === undefined ? ids : ids.slice(0, limit)
  } catch {
    return []
  }
}

function rememberRecent(ids: string[], id: string): string[] {
  return [id, ...ids.filter((value) => value !== id)].slice(0, RECENT_LIMIT)
}

function loadSession(): SavedSession {
  const fallback: SavedSession = {
    view: 'skills',
    activeSkillId: skills[0]?.id || '',
    selectedId: 'vjy3n',
  }
  try {
    if (typeof window === 'undefined') return fallback
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback
    const record = parsed as Record<string, unknown>
    const view =
      typeof record.view === 'string' && VIEWS.includes(record.view as View)
        ? (record.view as View)
        : fallback.view
    const activeSkillId =
      typeof record.activeSkillId === 'string' &&
      skills.some((skill) => skill.id === record.activeSkillId)
        ? record.activeSkillId
        : fallback.activeSkillId
    const selectedId =
      typeof record.selectedId === 'string' && itemById.has(record.selectedId)
        ? record.selectedId
        : fallback.selectedId
    return { view, activeSkillId, selectedId }
  } catch {
    return fallback
  }
}

function loadCalculators(): StoredCalculators {
  try {
    if (typeof window === 'undefined') return {}
    const raw = window.localStorage.getItem(CALC_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as StoredCalculators) : {}
  } catch {
    return {}
  }
}

function loadSavedCalculations(): SavedCalculation[] {
  try {
    if (typeof window === 'undefined') return []
    const raw = window.localStorage.getItem(SAVED_CALCULATIONS_STORAGE_KEY)
    if (!raw) return []
    return normalizeSavedCalculations(JSON.parse(raw) as unknown) ?? []
  } catch {
    return []
  }
}

interface LoadedCart {
  cart: CartState
  reset: boolean
}

function loadCart(): LoadedCart {
  const empty: CartState = { positions: {}, have: {}, prices: {}, bought: {} }
  try {
    if (typeof window === 'undefined') return { cart: empty, reset: false }
    const raw = window.localStorage.getItem(CART_STORAGE_KEY)
    if (!raw) return { cart: empty, reset: false }
    const normalized = normalizeCartState(JSON.parse(raw) as unknown)
    if (!normalized) return { cart: empty, reset: true }
    return { cart: normalized, reset: false }
  } catch {
    return { cart: empty, reset: true }
  }
}

function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '')
}

function groupBySubcategory(skill: SkillSection, fallback: string): [string, Recipe[]][] {
  const groups = new Map<string, Recipe[]>()
  for (const recipe of skill.recipes) {
    const key = recipe.subcategory || fallback
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(recipe)
  }
  return [...groups.entries()]
}

function CraftTreeView({
  node,
  depth = 0,
}: {
  node: CraftTreeNode
  depth?: number
}): React.JSX.Element {
  const { itemName } = useI18n()
  const [open, setOpen] = useState(depth === 0)
  const item = itemById.get(node.itemId)
  const hasChildren = !node.cycle && node.children.length > 0

  const chip = (
    <Chip
      size="sm"
      itemId={node.itemId}
      className="tree-chip"
      onClick={hasChildren ? () => setOpen((value) => !value) : undefined}
    >
      {hasChildren && <span className="tree-toggle">{open ? '▾' : '▸'}</span>}
      <ItemIcon className="chip-icon" src={iconById.get(node.itemId)} />
      <span className="chip-name">{itemName(item, node.itemId)}</span>
      <span className="chip-qty">×{formatQty(node.qty)}</span>
    </Chip>
  )

  if (!hasChildren) {
    return <li className="tree-node">{chip}</li>
  }

  return (
    <li className="tree-node">
      {chip}
      {open && (
        <ul className="tree-children">
          {node.children.map((child, index) => (
            <CraftTreeView
              key={`${child.itemId}-${index}`}
              node={child}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

function App(): React.JSX.Element {
  const [initialSession] = useState<SavedSession>(loadSession)
  const [initialCart] = useState<LoadedCart>(loadCart)
  const [view, setView] = useState<View>(initialSession.view)
  const [activeSkillId, setActiveSkillId] = useState(initialSession.activeSkillId)
  const [query, setQuery] = useState('')
  const [searchIndex, setSearchIndex] = useState(-1)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [catalogFilters, setCatalogFilters] = useState<CatalogFilters>(() =>
    createEmptyCatalogFilters()
  )
  const searchInputRef = useRef<HTMLInputElement>(null)
  const pendingSearchFocus = useRef(false)
  const [selectedId, setSelectedId] = useState(initialSession.selectedId)
  const [calculatorCards, setCalculatorCards] = useState<StoredCalculators>(loadCalculators)
  const [cart, setCart] = useState<CartState>(initialCart.cart)
  const [savedCalculations, setSavedCalculations] =
    useState<SavedCalculation[]>(loadSavedCalculations)
  const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null)
  const [savedNotice, setSavedNotice] = useState<SavedNotice | null>(null)
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null)
  const [cartNotice, setCartNotice] = useState<CartNotice | null>(
    initialCart.reset ? 'reset' : null
  )
  const [auctionMarks, setAuctionMarks] = useState<AuctionMarksState>(loadAuctionMarks)
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadItemIds(FAVORITES_STORAGE_KEY))
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    loadItemIds(RECENT_STORAGE_KEY, RECENT_LIMIT)
  )
  const [theme, setTheme] = useState<Theme>(INITIAL_THEME)
  const [language, setLanguage] = useState<Language>(loadLanguage)
  const [uiScale, setUiScale] = useState<UiScale>(INITIAL_UI_SCALE)
  const [uiDensity, setUiDensity] = useState<UiDensity>(INITIAL_UI_DENSITY)
  const [appVersion, setAppVersion] = useState('')
  const [dataBusy, setDataBusy] = useState<'export' | 'import' | null>(null)
  const [dataNotice, setDataNotice] = useState<DataNotice | null>(null)
  const [helpFocus, setHelpFocus] = useState<HelpFocus | null>(null)
  const [history, setHistory] = useState<HistoryState>(() => ({
    entries: [
      {
        view: initialSession.view,
        activeSkillId: initialSession.activeSkillId,
        selectedId: initialSession.selectedId,
        helpFocus: null,
      },
    ],
    index: 0,
  }))
  const i18n = useMemo(() => createI18n(language), [language])
  const { t } = i18n

  const applyHistoryEntry = (entry: HistoryEntry): void => {
    setView(entry.view)
    setActiveSkillId(entry.activeSkillId)
    setSelectedId(entry.selectedId)
    setHelpFocus(entry.helpFocus)
  }

  const navigate = (next: Partial<HistoryEntry> & { view: View }): void => {
    const nextEntry: HistoryEntry = {
      view: next.view,
      activeSkillId: next.activeSkillId !== undefined ? next.activeSkillId : activeSkillId,
      selectedId: next.selectedId !== undefined ? next.selectedId : selectedId,
      helpFocus: next.helpFocus !== undefined ? next.helpFocus : helpFocus,
    }
    applyHistoryEntry(nextEntry)
    setHistory((current) => {
      const currentEntry = current.entries[current.index]
      if (sameHistoryScreen(currentEntry, nextEntry)) {
        const metadataChanged =
          currentEntry.activeSkillId !== nextEntry.activeSkillId ||
          currentEntry.selectedId !== nextEntry.selectedId ||
          currentEntry.helpFocus?.section !== nextEntry.helpFocus?.section ||
          currentEntry.helpFocus?.nonce !== nextEntry.helpFocus?.nonce
        if (!metadataChanged) return current
        const entries = current.entries.slice()
        entries[current.index] = nextEntry
        return { ...current, entries }
      }
      const entries = current.entries.slice(0, current.index + 1)
      entries.push(nextEntry)
      return { entries, index: entries.length - 1 }
    })
  }

  const goBack = (): void => {
    if (history.index <= 0) return
    const index = history.index - 1
    applyHistoryEntry(history.entries[index])
    setHistory({ ...history, index })
  }

  const goForward = (): void => {
    if (history.index >= history.entries.length - 1) return
    const index = history.index + 1
    applyHistoryEntry(history.entries[index])
    setHistory({ ...history, index })
  }

  const activeSkill = skills.find((skill) => skill.id === activeSkillId) || skills[0]
  const groupedRecipes = useMemo(
    () => (activeSkill ? groupBySubcategory(activeSkill, t.other) : []),
    [activeSkill, t.other]
  )

  const subcategoryOptions = useMemo(() => {
    const ids = [...new Set(recipes.map((entry) => entry.subcategory).filter(Boolean))]
    return ids
      .map((id) => ({ id, label: i18n.subcategoryName(id) }))
      .sort((a, b) => a.label.localeCompare(b.label, language))
  }, [i18n, language])

  const rankOptions = useMemo(() => {
    const present = new Set(items.map((item) => item.color || 'DEFAULT'))
    const ordered = [
      ...ITEM_RANK_ORDER.filter((rank) => present.has(rank)),
      ...[...present].filter((rank) => !ITEM_RANK_ORDER.includes(rank)).sort(),
    ]
    return ordered.map((rank) => ({ id: rank, label: i18n.rankName(rank) }))
  }, [i18n])

  const workbenchOptions = useMemo(() => {
    const benchIds = new Set(craftMeta.benches.map((bench) => bench.id))
    const benches = craftMeta.benches.map((bench) => ({
      id: bench.id,
      label: i18n.benchName(bench.id, bench.name),
    }))
    const devices = craftMeta.features
      .filter((feature) => !benchIds.has(feature.id))
      .map((feature) => ({
        id: feature.id,
        label: i18n.featureName(feature.id, feature.name),
      }))
    return [...benches, ...devices].sort((a, b) => a.label.localeCompare(b.label, language))
  }, [i18n, language])

  const searchEntries = useMemo(
    () =>
      items.map((item) => ({
        item,
        name: normalizeSearchText(item.name || ''),
        category: normalizeSearchText(item.category || ''),
        nameRu: normalizeSearchText(item.nameI18n?.ru || ''),
        nameEn: normalizeSearchText(item.nameI18n?.en || ''),
      })),
    []
  )

  const fuse = useMemo(
    () =>
      new Fuse(searchEntries, {
        keys: ['name', 'category', 'nameRu', 'nameEn'],
        includeScore: true,
        ignoreLocation: true,
        threshold: 0.35,
      }),
    [searchEntries]
  )

  const filteredItems = useMemo(() => {
    const needle = normalizeSearchText(query.trim())
    const results = needle
      ? fuse.search(needle).map((result) => result.item.item)
      : items
    return results.filter((item) =>
      itemMatchesCatalogFilters(item, recipeByOutput.get(item.id), catalogFilters)
    )
  }, [fuse, query, catalogFilters])

  const activeFilterCount = countActiveCatalogFilters(catalogFilters)

  const selected = itemById.get(selectedId)
  const selectedName = selected ? i18n.itemName(selected, selected.id) : ''
  const selectedIcon = iconById.get(selectedId)
  const favoriteItems = favoriteIds.flatMap((id) => {
    const item = itemById.get(id)
    return item ? [item] : []
  })
  const recentItems = recentIds.flatMap((id) => {
    const item = itemById.get(id)
    return item ? [item] : []
  })
  const selectedDetails = useMemo(
    () => (selected ? getItemDetails(selected, language) : null),
    [selected, language]
  )
  const usedInCraft = useMemo(
    () => getIngredientUsages(ingredientRecipeIndex, selectedId),
    [selectedId]
  )
  const recipe = useMemo(() => findRecipe(selectedId, recipes), [selectedId])
  const currentCard = calculatorCards[selectedId]
  const needed = currentCard ? currentCard.qty : recipe?.outputQty ?? 1
  const calcState: CalculatorState = currentCard || EMPTY_CALC_STATE
  const selectedCardMarks = auctionMarks.calculators[selectedId] || {}
  const tree = useMemo(
    () => buildCraftTree(selectedId, needed ?? 0, recipes),
    [selectedId, needed]
  )
  const calcResult = useMemo(
    () =>
      recipe ? calculateCraftCalculator(selectedId, needed ?? 0, recipes, calcState) : null,
    [recipe, selectedId, needed, recipes, calcState]
  )
  const cartSummary = useMemo(() => calculateCart(cart, recipes), [cart, recipes])
  const cartPositionCount = Object.keys(cart.positions).filter(
    (itemId) => (cart.positions[itemId]?.crafts ?? 0) > 0
  ).length

  useEffect(() => {
    if (view !== 'calculator' || !pendingSearchFocus.current) return
    pendingSearchFocus.current = false
    const input = searchInputRef.current
    if (!input) return
    input.focus()
    const end = input.value.length
    input.setSelectionRange(end, end)
  }, [view])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (nameDialog) return
      if (event.defaultPrevented) return
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowLeft') {
        event.preventDefault()
        goBack()
        return
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowRight') {
        event.preventDefault()
        goForward()
        return
      }
      const hasScaleModifier = (event.ctrlKey || event.metaKey) && !event.altKey
      const isScaleUp =
        hasScaleModifier &&
        (event.code === 'Equal' ||
          event.code === 'NumpadAdd' ||
          event.key === '=' ||
          event.key === '+')
      const isScaleDown =
        hasScaleModifier &&
        (event.code === 'Minus' ||
          event.code === 'NumpadSubtract' ||
          event.key === '-' ||
          event.key === '_')
      const isScaleReset =
        hasScaleModifier &&
        (event.code === 'Digit0' || event.code === 'Numpad0' || event.key === '0')
      if (isScaleUp || isScaleDown || isScaleReset) {
        event.preventDefault()
        if (isScaleUp) {
          setUiScale((current) => stepUiScale(current, 1))
        } else if (isScaleDown) {
          setUiScale((current) => stepUiScale(current, -1))
        } else {
          setUiScale(DEFAULT_UI_SCALE)
        }
        return
      }
      const target = event.target
      const editable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      const isSearchShortcut =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'k'
      const isSlashShortcut =
        event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !editable
      if (isSearchShortcut || isSlashShortcut) {
        event.preventDefault()
        if (view === 'calculator') {
          const input = searchInputRef.current
          if (input) {
            input.focus()
            const end = input.value.length
            input.setSelectionRange(end, end)
          }
        } else {
          pendingSearchFocus.current = true
          navigate({ view: 'calculator' })
        }
        return
      }
      if (event.key === 'Escape') {
        setDataNotice(null)
        setCartNotice(null)
        setSavedNotice(null)
        setUndoSnapshot(null)
      }
    }
    const handleMouseButton = (event: MouseEvent): void => {
      if (nameDialog) return
      if (event.button === 3) {
        event.preventDefault()
        event.stopPropagation()
        goBack()
      } else if (event.button === 4) {
        event.preventDefault()
        event.stopPropagation()
        goForward()
      }
    }
    const preventSideButtonDefault = (event: MouseEvent): void => {
      if (event.button === 3 || event.button === 4) event.preventDefault()
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('mousedown', preventSideButtonDefault)
    window.addEventListener('mouseup', handleMouseButton)
    window.addEventListener('auxclick', preventSideButtonDefault)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('mousedown', preventSideButtonDefault)
      window.removeEventListener('mouseup', handleMouseButton)
      window.removeEventListener('auxclick', preventSideButtonDefault)
    }
  }, [view, activeSkillId, selectedId, helpFocus, history, nameDialog])

  useEffect(() => {
    if (searchIndex < 0) return
    const active = document.querySelector('.item-list li.search-highlight')
    active?.scrollIntoView({ block: 'nearest' })
  }, [searchIndex])

  useEffect(() => {
    if (!cartNotice) return
    const timer = window.setTimeout(
      () => setCartNotice(null),
      cartNotice === 'reset' ? 3200 : 1800
    )
    return () => window.clearTimeout(timer)
  }, [cartNotice])

  useEffect(() => {
    if (!savedNotice) return
    const timer = window.setTimeout(() => setSavedNotice(null), 2600)
    return () => window.clearTimeout(timer)
  }, [savedNotice])

  useEffect(() => {
    if (!undoSnapshot) return
    const timer = window.setTimeout(() => setUndoSnapshot(null), 8000)
    return () => window.clearTimeout(timer)
  }, [undoSnapshot])

  useEffect(() => {
    if (!dataNotice) return
    const timer = window.setTimeout(() => setDataNotice(null), 8000)
    return () => window.clearTimeout(timer)
  }, [dataNotice])

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ view, activeSkillId, selectedId })
      )
    } catch {
      // localStorage can be unavailable; session restore is best-effort.
    }
  }, [view, activeSkillId, selectedId])

  useEffect(() => {
    try {
      window.localStorage.setItem(CALC_STORAGE_KEY, JSON.stringify(calculatorCards))
    } catch {
      // localStorage can be unavailable; calculation still works in memory.
    }
  }, [calculatorCards])

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart))
    } catch {
      // localStorage can be unavailable; cart still works in memory.
    }
  }, [cart])

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SAVED_CALCULATIONS_STORAGE_KEY,
        JSON.stringify(savedCalculations)
      )
    } catch {
      // localStorage can be unavailable; saved calculations still work in memory.
    }
  }, [savedCalculations])

  useEffect(() => {
    try {
      window.localStorage.setItem(AUCTION_MARKS_STORAGE_KEY, JSON.stringify(auctionMarks))
    } catch {
      // localStorage can be unavailable; auction marks still work in memory.
    }
  }, [auctionMarks])

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteIds))
    } catch {
      // localStorage can be unavailable; favorites still work in memory.
    }
  }, [favoriteIds])

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentIds))
    } catch {
      // localStorage can be unavailable; recent items still work in memory.
    }
  }, [recentIds])

  useEffect(() => {
    applyTheme(theme)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // localStorage can be unavailable; theme still applies in memory.
    }
  }, [theme])

  useEffect(() => {
    applyUiScale(uiScale)
    try {
      window.localStorage.setItem(UI_SCALE_STORAGE_KEY, String(uiScale))
    } catch {
      // localStorage can be unavailable; scale still applies in memory.
    }
  }, [uiScale])

  useEffect(() => {
    applyUiDensity(uiDensity)
    try {
      window.localStorage.setItem(UI_DENSITY_STORAGE_KEY, uiDensity)
    } catch {
      // localStorage can be unavailable; density still applies in memory.
    }
  }, [uiDensity])

  useEffect(() => {
    void window.api
      ?.setUpdateAutoCheck?.({ enabled: loadUpdateAutoCheck(), startup: true })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    let active = true
    const api = window.api
    if (!api?.getAppVersion) return
    void api
      .getAppVersion()
      .then((version) => {
        if (active && typeof version === 'string' && version) setAppVersion(version)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = language
    document.title = t.appTitle
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
    } catch {
      // localStorage can be unavailable; language still applies in memory.
    }
  }, [language, t])

  const updateCurrentCard = (updater: (card: StoredCalculatorCard) => StoredCalculatorCard): void => {
    setCalculatorCards((current) => {
      const existing = current[selectedId] || {
        qty: recipe?.outputQty ?? 1,
        rows: {},
        prices: {},
      }
      return { ...current, [selectedId]: updater(existing) }
    })
  }

  const handleNeededChange = (value: number | undefined): void => {
    updateCurrentCard((current) => ({ ...current, qty: value }))
  }

  const handleRowChange = (path: string, patch: Partial<CalculatorRowState>): void => {
    updateCurrentCard((current) => ({
      ...current,
      rows: {
        ...current.rows,
        [path]: { ...(current.rows[path] || {}), ...patch },
      },
    }))
  }

  const clearCardAuctionMark = (cardId: string, itemId: string): void => {
    setAuctionMarks((current) => {
      const cardMarks = current.calculators[cardId]
      if (!cardMarks || !(itemId in cardMarks)) return current
      const nextCard = { ...cardMarks }
      delete nextCard[itemId]
      return { ...current, calculators: { ...current.calculators, [cardId]: nextCard } }
    })
  }

  const clearCartAuctionMark = (itemId: string): void => {
    setAuctionMarks((current) => {
      if (!(itemId in current.cart)) return current
      const nextCart = { ...current.cart }
      delete nextCart[itemId]
      return { ...current, cart: nextCart }
    })
  }

  const handlePriceChange = (resourceId: string, price: number | undefined): void => {
    updateCurrentCard((current) => {
      const prices = { ...current.prices }
      if (price === undefined) delete prices[resourceId]
      else prices[resourceId] = price
      return { ...current, prices }
    })
    clearCardAuctionMark(selectedId, resourceId)
  }

  const handleSalePriceChange = (value: number | undefined): void => {
    updateCurrentCard((current) => {
      const next = { ...current }
      if (value === undefined) delete next.salePrice
      else next.salePrice = value
      return next
    })
  }

  const handleReset = (): void => {
    const cardId = selectedId
    const existingCard = calculatorCards[cardId]
    const existingMarks = auctionMarks.calculators[cardId]
    setUndoSnapshot({
      kind: 'calculator-reset',
      cardId,
      card: existingCard ? cloneSavedCalculatorCard(existingCard) : null,
      marks: existingMarks ? cloneAuctionMarksRecord(existingMarks) : null,
    })
    updateCurrentCard((current) => ({
      qty: recipe?.outputQty ?? 1,
      rows: {},
      prices: {},
      ...(current.salePrice !== undefined ? { salePrice: current.salePrice } : {}),
    }))
    setAuctionMarks((current) => {
      if (!(selectedId in current.calculators)) return current
      const calculators = { ...current.calculators }
      delete calculators[selectedId]
      return { ...current, calculators }
    })
  }

  const handleCalculatorAuctionPrices = (
    prices: AuctionPriceSuccess[],
    onlyEmpty: boolean
  ): void => {
    if (prices.length === 0) return
    const knownPrices = calculatorCards[selectedId]?.prices || {}
    const applied = prices.filter(
      (price) => !(onlyEmpty && knownPrices[price.itemId] !== undefined)
    )
    if (applied.length === 0) return
    updateCurrentCard((current) => {
      const nextPrices = { ...current.prices }
      for (const price of applied) {
        if (onlyEmpty && nextPrices[price.itemId] !== undefined) continue
        nextPrices[price.itemId] = price.price
      }
      return { ...current, prices: nextPrices }
    })
    setAuctionMarks((current) => {
      const nextCard = { ...(current.calculators[selectedId] || {}) }
      for (const price of applied) {
        nextCard[price.itemId] = toAuctionMark(price)
      }
      return {
        ...current,
        calculators: { ...current.calculators, [selectedId]: nextCard },
      }
    })
  }

  const handleAuctionSettingsSaved = (): void => {
    setAuctionMarks({ calculators: {}, cart: {} })
  }

  const handleSaveToCart = (itemId: string, crafts: number): void => {
    if (!Number.isFinite(crafts) || crafts < 1) return
    const recipe = findRecipe(itemId, recipes)
    const card = calculatorCards[itemId]
    const neededPieces = card?.qty ?? Math.floor(crafts) * (recipe?.outputQty ?? 1)
    const state = card ? { rows: card.rows, prices: card.prices } : EMPTY_CALC_STATE
    const position = createCartPosition(itemId, recipe, neededPieces, state)
    if (!position) return
    const existed = !!cart.positions[itemId]
    setCart((current) => upsertCartPosition(current, position))
    setCartNotice(existed ? 'updated' : 'added')
  }

  const handleQuickAddToCart = (itemId: string): void => {
    if (!findRecipe(itemId, recipes)) return
    setCart((current) =>
      quickAddCartPosition(current, itemId, recipes, calculatorCards[itemId] ?? null)
    )
    setCartNotice('added')
  }

  const handleCartCraftsChange = (itemId: string, crafts: number | undefined): void => {
    setCart((current) => changeCartPositionCrafts(current, itemId, crafts, recipes))
  }

  const handleCartRemove = (itemId: string): void => {
    setCart((current) => removeCartPosition(current, itemId))
  }

  const handleCartClear = (): void => {
    setUndoSnapshot({
      kind: 'cart-clear',
      cart: cloneCartState(cart),
      marks: cloneAuctionMarksRecord(auctionMarks.cart),
    })
    setCart({ positions: {}, have: {}, prices: {}, bought: {} })
    setAuctionMarks((current) => {
      if (Object.keys(current.cart).length === 0) return current
      return { ...current, cart: {} }
    })
  }

  const handleCartHaveChange = (itemId: string, value: number | undefined): void => {
    setCart((current) => {
      const have = { ...current.have }
      if (value === undefined) delete have[itemId]
      else have[itemId] = value
      const bought = { ...(current.bought ?? {}) }
      delete bought[itemId]
      return { ...current, have, bought }
    })
  }

  const handleCartToggleBought = (itemId: string, need: number): void => {
    setCart((current) => {
      const bought = { ...(current.bought ?? {}) }
      if (itemId in bought) {
        const previous = bought[itemId]
        const have = { ...current.have }
        if (previous === null) delete have[itemId]
        else have[itemId] = previous
        delete bought[itemId]
        return { ...current, have, bought }
      }
      const previous = current.have[itemId]
      return {
        ...current,
        have: { ...current.have, [itemId]: need },
        bought: { ...bought, [itemId]: previous === undefined ? null : previous },
      }
    })
  }

  const handleCartPriceChange = (itemId: string, value: number | undefined): void => {
    setCart((current) => {
      const prices = { ...current.prices }
      if (value === undefined) delete prices[itemId]
      else prices[itemId] = value
      return { ...current, prices }
    })
    clearCartAuctionMark(itemId)
  }

  const handleCartAuctionPrices = (
    prices: AuctionPriceSuccess[],
    onlyEmpty: boolean
  ): void => {
    if (prices.length === 0) return
    const applied = prices.filter(
      (price) => !(onlyEmpty && cart.prices[price.itemId] !== undefined)
    )
    if (applied.length === 0) return
    setCart((current) => {
      const nextPrices = { ...current.prices }
      for (const price of applied) {
        if (onlyEmpty && nextPrices[price.itemId] !== undefined) continue
        nextPrices[price.itemId] = price.price
      }
      return { ...current, prices: nextPrices }
    })
    setAuctionMarks((current) => {
      const nextCart = { ...current.cart }
      for (const price of applied) {
        nextCart[price.itemId] = toAuctionMark(price)
      }
      return { ...current, cart: nextCart }
    })
  }

  const handleSavedDialogConfirm = (name: string): void => {
    if (!nameDialog) return
    const normalized = normalizeCalculationName(name)
    if (!normalized) return
    if (nameDialog.mode === 'rename') {
      const next = renameSavedCalculation(savedCalculations, nameDialog.id, normalized)
      setNameDialog(null)
      if (next === savedCalculations) return
      setSavedCalculations(next)
      setSavedNotice('renamed')
      return
    }
    if (nameDialog.mode === 'save-calculator') {
      if (!recipe) {
        setNameDialog(null)
        return
      }
      const card: SavedCalculatorCard = currentCard
        ? cloneSavedCalculatorCard(currentCard)
        : { qty: recipe.outputQty ?? 1, rows: {}, prices: {} }
      const entry = createSavedCalculatorEntry({
        id: createSavedCalculationId(),
        name: normalized,
        savedAt: Date.now(),
        itemId: selectedId,
        card,
      })
      setSavedCalculations((current) => addSavedCalculation(current, entry))
      setNameDialog(null)
      setSavedNotice('saved')
      return
    }
    if (cartPositionCount === 0) {
      setNameDialog(null)
      return
    }
    const entry = createSavedCartEntry({
      id: createSavedCalculationId(),
      name: normalized,
      savedAt: Date.now(),
      cart,
    })
    setSavedCalculations((current) => addSavedCalculation(current, entry))
    setNameDialog(null)
    setSavedNotice('saved')
  }

  const handleOpenSavedCalculation = (entry: SavedCalculation): void => {
    if (entry.kind === 'calculator') {
      if (!itemById.has(entry.itemId)) {
        setSavedNotice('missing-item')
        return
      }
      setCalculatorCards((current) => ({
        ...current,
        [entry.itemId]: cloneSavedCalculatorCard(entry.card),
      }))
      setAuctionMarks((current) => {
        if (!(entry.itemId in current.calculators)) return current
        const calculators = { ...current.calculators }
        delete calculators[entry.itemId]
        return { ...current, calculators }
      })
      setRecentIds((current) => rememberRecent(current, entry.itemId))
      navigate({ view: 'calculator', selectedId: entry.itemId })
      setSavedNotice('restored')
      return
    }
    setCart(cloneCartState(entry.cart))
    setAuctionMarks((current) => {
      if (Object.keys(current.cart).length === 0) return current
      return { ...current, cart: {} }
    })
    navigate({ view: 'cart' })
    setSavedNotice('restored')
  }

  const handleDeleteSavedCalculation = (id: string): void => {
    const next = removeSavedCalculation(savedCalculations, id)
    if (next === savedCalculations) return
    setUndoSnapshot({
      kind: 'saved-delete',
      savedCalculations: cloneSavedCalculationsSnapshot(savedCalculations),
    })
    setSavedCalculations(next)
  }

  const handleUndo = (): void => {
    const snapshot = undoSnapshot
    if (!snapshot) return
    if (snapshot.kind === 'calculator-reset') {
      const { cardId } = snapshot
      setCalculatorCards((current) => {
        const next = { ...current }
        if (snapshot.card) next[cardId] = cloneSavedCalculatorCard(snapshot.card)
        else delete next[cardId]
        return next
      })
      setAuctionMarks((current) => {
        const calculators = { ...current.calculators }
        if (snapshot.marks) calculators[cardId] = cloneAuctionMarksRecord(snapshot.marks)
        else delete calculators[cardId]
        return { ...current, calculators }
      })
    } else if (snapshot.kind === 'cart-clear') {
      setCart(cloneCartState(snapshot.cart))
      setAuctionMarks((current) => ({
        ...current,
        cart: cloneAuctionMarksRecord(snapshot.marks),
      }))
    } else {
      setSavedCalculations(cloneSavedCalculationsSnapshot(snapshot.savedCalculations))
    }
    setUndoSnapshot(null)
  }

  const showDataError = async (title: string, message: string): Promise<void> => {
    try {
      await window.api.showError({ title, message, buttonLabel: t.errorButton })
    } catch {
      // Native dialog errors are ignored; the app remains usable.
    }
  }

  const openHelp = (section?: HelpSectionId): void => {
    navigate({
      view: 'help',
      helpFocus: section ? { section, nonce: Date.now() } : null,
    })
  }

  const handleExport = async (): Promise<void> => {
    if (dataBusy) return
    setDataBusy('export')
    setDataNotice(null)
    try {
      const result = await window.api.exportData({
        data: {
          calculators: calculatorCards,
          cart,
          savedCalculations,
          favorites: favoriteIds,
          recent: recentIds,
          theme,
          language,
        },
        defaultFileName: `stalzone-craft-calculator-${new Date().toISOString().slice(0, 10)}.json`,
        dialogTitle: t.exportDialogTitle,
        filterName: t.jsonFilterName,
      })
      if (result.status === 'saved') {
        setDataNotice({ kind: 'saved', filePath: result.filePath })
      } else if (result.status === 'error') {
        await showDataError(t.exportErrorTitle, describeDataError(result.error, i18n))
      }
    } catch {
      await showDataError(t.exportErrorTitle, t.dataErrorWriteFailed)
    } finally {
      setDataBusy(null)
    }
  }

  const handleImport = async (): Promise<void> => {
    if (dataBusy) return
    setDataBusy('import')
    setDataNotice(null)
    try {
      const result = await window.api.importData({
        dialogTitle: t.importDialogTitle,
        filterName: t.jsonFilterName,
        confirmTitle: t.importConfirmTitle,
        confirmMessage: t.importConfirmMessage,
        confirmDetail: t.importConfirmDetail,
        confirmButton: t.importConfirmButton,
        cancelButton: t.importCancelButton,
      })
      if (result.status === 'imported') {
        const imported = result.data
        setCalculatorCards(imported.calculators)
        setCart(imported.cart ?? EMPTY_CART_STATE)
        setSavedCalculations(imported.savedCalculations ?? [])
        setFavoriteIds(imported.favorites)
        setRecentIds(imported.recent)
        setTheme(imported.theme)
        setLanguage(imported.language)
        setAuctionMarks({ calculators: {}, cart: {} })
        const itemIds = new Set([
          ...Object.keys(imported.calculators),
          ...Object.keys(imported.cart?.positions ?? {}),
          ...imported.favorites,
          ...imported.recent,
        ])
        setDataNotice({ kind: 'imported', count: itemIds.size })
      } else if (result.status === 'error') {
        await showDataError(t.importErrorTitle, describeDataError(result.error, i18n))
      }
    } catch {
      await showDataError(t.importErrorTitle, t.dataErrorUnknown)
    } finally {
      setDataBusy(null)
    }
  }

  const benchNames = new Map(
    craftMeta.benches.map((bench) => [bench.id, i18n.benchName(bench.id, bench.name)])
  )
  const benchIds = new Set(craftMeta.benches.map((bench) => bench.id))
  const featureNames = new Map(
    craftMeta.features.map((feature) => [
      feature.id,
      i18n.featureName(feature.id, feature.name),
    ])
  )
  const perkNames = new Map(
    craftMeta.perks.map((perk) => [perk.id, i18n.perkName(perk.id, perk.name)])
  )
  const featureLabels =
    recipe?.requirements.features
      .filter((id) => !benchIds.has(id))
      .map((id) => featureNames.get(id) || id) || []

  const skillBenchLabel = (skill: SkillSection): string =>
    skill.benchIds.length > 1
      ? t.skillBenchBoth
      : i18n.benchName(skill.benchIds[0] || '', t.fallbackWorkbench)

  const toggleFavorite = (id: string): void => {
    setFavoriteIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [id, ...current]
    )
  }

  const openItem = (id: string): void => {
    navigate({ view: 'calculator', selectedId: id })
    setRecentIds((current) => rememberRecent(current, id))
  }

  const openSkill = (id: string) => {
    navigate({ view: 'skill', activeSkillId: id })
  }

  const openCraft = (craft: Recipe) => {
    openItem(craft.output)
  }

  const resetCatalogFilters = (): void => {
    setCatalogFilters(createEmptyCatalogFilters())
    setSearchIndex(-1)
  }

  const toggleCatalogFilter = (
    group: 'subcategories' | 'ranks' | 'benches',
    value: string
  ): void => {
    setCatalogFilters((current) => {
      if (group === 'subcategories') {
        return { ...current, subcategories: toggleFilterValue(current.subcategories, value) }
      }
      if (group === 'ranks') {
        return { ...current, ranks: toggleFilterValue(current.ranks, value) }
      }
      return { ...current, benches: toggleFilterValue(current.benches, value) }
    })
    setSearchIndex(-1)
  }

  const toggleCraftKindFilter = (kind: Exclude<CraftKindFilter, 'all'>): void => {
    setCatalogFilters((current) => ({
      ...current,
      craftKind: current.craftKind === kind ? 'all' : kind,
    }))
    setSearchIndex(-1)
  }

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      if (filteredItems.length === 0) return
      event.preventDefault()
      setSearchIndex((current) =>
        current < 0 ? 0 : (current + 1) % filteredItems.length
      )
      return
    }
    if (event.key === 'ArrowUp') {
      if (filteredItems.length === 0) return
      event.preventDefault()
      setSearchIndex((current) =>
        current < 0
          ? filteredItems.length - 1
          : (current - 1 + filteredItems.length) % filteredItems.length
      )
      return
    }
    if (event.key === 'Enter') {
      const item =
        searchIndex >= 0 && searchIndex < filteredItems.length
          ? filteredItems[searchIndex]
          : filteredItems[0]
      if (!item) return
      event.preventDefault()
      openItem(item.id)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
      setSearchIndex(-1)
      event.currentTarget.blur()
    }
  }

  const savedDialogEntry =
    nameDialog?.mode === 'rename'
      ? savedCalculations.find((entry) => entry.id === nameDialog.id)
      : undefined
  const savedDialogContent = nameDialog
    ? nameDialog.mode === 'rename'
      ? savedDialogEntry
        ? {
            title: t.renameCalculationTitle,
            confirmLabel: t.renameCalculationConfirm,
            initialValue: savedDialogEntry.name,
          }
        : null
      : {
          title: t.saveCalculationTitle,
          confirmLabel: t.saveCalculationConfirm,
          initialValue:
            nameDialog.mode === 'save-calculator' ? selectedName : t.savedSubjectCart,
        }
    : null
  const savedNoticeText = !savedNotice
    ? ''
    : savedNotice === 'saved'
      ? t.savedCalculationSaved
      : savedNotice === 'renamed'
        ? t.savedCalculationRenamed
        : savedNotice === 'deleted'
          ? t.savedCalculationDeleted
          : savedNotice === 'restored'
            ? t.savedCalculationRestored
            : t.savedCalculationMissingItem

  return (
    <I18nContext.Provider value={i18n}>
      <UpdateNotice />
      <main className="app">
        <header className="header">
          <div className="brand">
            <span className="brand-mark">S</span>
            <div>
              <h1>STALZONE</h1>
              <p>{t.brandSubtitle}</p>
            </div>
          </div>
          <div className="header-actions">
            <div className="history-nav" role="group" aria-label={t.historyNavAria}>
              <button
                type="button"
                className="history-button"
                disabled={history.index <= 0}
                title={t.historyBackTitle}
                aria-label={t.historyBack}
                onClick={goBack}
              >
                ←
              </button>
              <button
                type="button"
                className="history-button"
                disabled={history.index >= history.entries.length - 1}
                title={t.historyForwardTitle}
                aria-label={t.historyForward}
                onClick={goForward}
              >
                →
              </button>
            </div>
            <nav className="tabs">
              <button
                type="button"
                className={view === 'skills' || view === 'skill' ? 'tab active' : 'tab'}
                onClick={() => navigate({ view: 'skills' })}
              >
                {t.navSkills}
              </button>
              <button
                type="button"
                className={view === 'calculator' ? 'tab active' : 'tab'}
                onClick={() => navigate({ view: 'calculator' })}
              >
                {t.navCalculator}
              </button>
              <button
                type="button"
                className={view === 'profitable' ? 'tab active' : 'tab'}
                onClick={() => navigate({ view: 'profitable' })}
              >
                {t.navProfitable}
              </button>
              <button
                type="button"
                className={view === 'cart' ? 'tab active' : 'tab'}
                onClick={() => navigate({ view: 'cart' })}
              >
                {t.navCart}
                {cartPositionCount > 0 && (
                  <span className="tab-count">{cartPositionCount}</span>
                )}
              </button>
              <button
                type="button"
                className={view === 'saved' ? 'tab active' : 'tab'}
                onClick={() => navigate({ view: 'saved' })}
              >
                {t.navSaved}
              </button>
              <button
                type="button"
                className={view === 'settings' ? 'tab active' : 'tab'}
                onClick={() => navigate({ view: 'settings' })}
              >
                {t.navSettings}
              </button>
              <button
                type="button"
                className={view === 'help' ? 'tab active' : 'tab'}
                onClick={() => openHelp()}
              >
                {t.navHelp}
              </button>
            </nav>
            <div
              className="language-switch"
              role="group"
              aria-label={t.languageGroupAria}
            >
              <button
                type="button"
                className={language === 'ru' ? 'theme-option active' : 'theme-option'}
                aria-pressed={language === 'ru'}
                title={t.languageRuTitle}
                onClick={() => setLanguage('ru')}
              >
                {t.languageRu}
              </button>
              <button
                type="button"
                className={language === 'en' ? 'theme-option active' : 'theme-option'}
                aria-pressed={language === 'en'}
                title={t.languageEnTitle}
                onClick={() => setLanguage('en')}
              >
                {t.languageEn}
              </button>
            </div>
            <div
              className="theme-switch"
              role="group"
              aria-label={t.themeGroupAria}
            >
              <button
                type="button"
                className={theme === 'dark' ? 'theme-option active' : 'theme-option'}
                aria-pressed={theme === 'dark'}
                title={t.themeDarkTitle}
                onClick={() => setTheme('dark')}
              >
                {t.themeDark}
              </button>
              <button
                type="button"
                className={theme === 'light' ? 'theme-option active' : 'theme-option'}
                aria-pressed={theme === 'light'}
                title={t.themeLightTitle}
                onClick={() => setTheme('light')}
              >
                {t.themeLight}
              </button>
            </div>
            <div className="data-actions">
              <button
                type="button"
                className="header-button"
                disabled={dataBusy !== null}
                title={t.exportButtonTitle}
                onClick={() => void handleExport()}
              >
                {t.exportButton}
              </button>
              <button
                type="button"
                className="header-button"
                disabled={dataBusy !== null}
                title={t.importButtonTitle}
                onClick={() => void handleImport()}
              >
                {t.importButton}
              </button>
              <a
                className="help-link"
                href="#help-export"
                title={t.helpDataLinkTitle}
                onClick={(event) => {
                  event.preventDefault()
                  openHelp('export')
                }}
              >
                <span className="help-mark" aria-hidden="true">
                  ?
                </span>
                <span>{t.helpLinkLabel}</span>
              </a>
            </div>
          </div>
        </header>

        {view === 'skills' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.skillsEyebrow}</span>
                <h2>{t.skillsHeading}</h2>
              </div>
              <p className="muted">
                {i18n.sections(skills.length)} · {i18n.crafts(recipes.length)}
              </p>
            </div>
            <div className="skill-grid">
              {skills.map((skill) => (
                <button
                  type="button"
                  key={skill.id}
                  className="skill-card"
                  onClick={() => openSkill(skill.id)}
                >
                  <div className="skill-card-top">
                    <ItemIcon className="skill-icon" src={skill.icon} />
                    <span className="skill-count">{i18n.crafts(skill.recipes.length)}</span>
                  </div>
                  <h3>{i18n.perkName(skill.id, skill.name)}</h3>
                  <p className="skill-bench">{skillBenchLabel(skill)}</p>
                  <span className="skill-cta">{t.openCrafts}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {view === 'skill' && activeSkill && (
          <section className="screen">
            <button type="button" className="back-link" onClick={() => navigate({ view: 'skills' })}>
              {t.backToSections}
            </button>
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.skillEyebrow}</span>
                <h2>{i18n.perkName(activeSkill.id, activeSkill.name)}</h2>
                <p className="muted">{skillBenchLabel(activeSkill)}</p>
              </div>
              <p className="muted">{i18n.crafts(activeSkill.recipes.length)}</p>
            </div>
            <div className="subcategory-grid">
              {groupedRecipes.map(([subcategory, group]) => (
                <article className="card subcategory" key={subcategory}>
                  <div className="card-header">
                    <h3>{i18n.subcategoryName(subcategory)}</h3>
                    <span className="muted">{group.length}</span>
                  </div>
                  <div className="chip-list craft-list">
                    {group.map((craft) => {
                      const output = itemById.get(craft.output)
                      const title = i18n.format(t.recipeChipTitle, {
                        bench: benchNames.get(craft.bench) || i18n.benchName(craft.bench, craft.bench),
                        qty: formatQty(craft.outputQty),
                        energy: craft.energy,
                      })
                      return (
                        <Chip
                          key={craft.id}
                          size="lg"
                          itemId={craft.output}
                          title={title}
                          onClick={() => openCraft(craft)}
                          onAddToCart={
                            recipeByOutput.has(craft.output)
                              ? () => handleQuickAddToCart(craft.output)
                              : undefined
                          }
                        >
                          <ItemIcon className="chip-icon" src={iconById.get(craft.output)} />
                          <span className="chip-name">
                            {i18n.itemName(output, craft.output)}
                          </span>
                        </Chip>
                      )
                    })}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {view === 'calculator' && (
          <section className="screen">
            <button type="button" className="back-link" onClick={() => navigate({ view: 'skills' })}>
              {t.backToSections}
            </button>
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.calculatorEyebrow}</span>
                <h2>{t.calculatorHeading}</h2>
              </div>
              <p className="muted">
                {i18n.items(items.length)} · {i18n.crafts(recipes.length)}
              </p>
            </div>

            {(favoriteItems.length > 0 || recentItems.length > 0) && (
              <div className="quick-rows">
                {favoriteItems.length > 0 && (
                  <div className="quick-row">
                    <span className="quick-label">{t.favorites}</span>
                    <div className="quick-chips">
                      {favoriteItems.map((item) => (
                        <Chip
                          key={item.id}
                          size="sm"
                          itemId={item.id}
                          favorite
                          onClick={() => openItem(item.id)}
                          onToggleFavorite={() => toggleFavorite(item.id)}
                        >
                          <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                          <span className="chip-name">{i18n.itemName(item, item.id)}</span>
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}
                {recentItems.length > 0 && (
                  <div className="quick-row">
                    <span className="quick-label">{t.recent}</span>
                    <div className="quick-chips">
                      {recentItems.map((item) => (
                        <Chip
                          key={item.id}
                          size="sm"
                          itemId={item.id}
                          favorite={favoriteIds.includes(item.id)}
                          onClick={() => openItem(item.id)}
                          onToggleFavorite={() => toggleFavorite(item.id)}
                        >
                          <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                          <span className="chip-name">{i18n.itemName(item, item.id)}</span>
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="workspace">
              <aside className="sidebar">
                <input
                  ref={searchInputRef}
                  className="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setSearchIndex(-1)
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={t.searchPlaceholder}
                  aria-label={t.searchPlaceholder}
                />
                <div className="filter-toolbar">
                  <button
                    type="button"
                    className="filter-toggle"
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen((value) => !value)}
                  >
                    <span>{t.filtersTitle}</span>
                    {activeFilterCount > 0 && (
                      <span className="filter-count">{activeFilterCount}</span>
                    )}
                    <span className="filter-arrow" aria-hidden="true">
                      {filtersOpen ? '▾' : '▸'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="filter-reset"
                    disabled={activeFilterCount === 0}
                    onClick={resetCatalogFilters}
                  >
                    {t.resetFilters}
                  </button>
                </div>
                {filtersOpen && (
                  <div className="filter-panel">
                    <div
                      className="filter-group"
                      role="group"
                      aria-label={t.filterSubcategory}
                    >
                      <span className="filter-label">{t.filterSubcategory}</span>
                      <div className="filter-chips">
                        {subcategoryOptions.map((option) => (
                          <Chip
                            key={option.id}
                            size="sm"
                            active={catalogFilters.subcategories.includes(option.id)}
                            onClick={() => toggleCatalogFilter('subcategories', option.id)}
                          >
                            {option.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                    <div className="filter-group" role="group" aria-label={t.filterRank}>
                      <span className="filter-label">{t.filterRank}</span>
                      <div className="filter-chips">
                        {rankOptions.map((option) => (
                          <Chip
                            key={option.id}
                            size="sm"
                            active={catalogFilters.ranks.includes(option.id)}
                            onClick={() => toggleCatalogFilter('ranks', option.id)}
                          >
                            {option.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                    <div className="filter-group" role="group" aria-label={t.filterBench}>
                      <span className="filter-label">{t.filterBench}</span>
                      <div className="filter-chips">
                        {workbenchOptions.map((option) => (
                          <Chip
                            key={option.id}
                            size="sm"
                            active={catalogFilters.benches.includes(option.id)}
                            onClick={() => toggleCatalogFilter('benches', option.id)}
                          >
                            {option.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                    <div
                      className="filter-group"
                      role="group"
                      aria-label={t.filterCraftKind}
                    >
                      <span className="filter-label">{t.filterCraftKind}</span>
                      <div className="filter-chips">
                        <Chip
                          size="sm"
                          active={catalogFilters.craftKind === 'craftable'}
                          onClick={() => toggleCraftKindFilter('craftable')}
                        >
                          {t.filterOnlyCraftable}
                        </Chip>
                        <Chip
                          size="sm"
                          active={catalogFilters.craftKind === 'raw'}
                          onClick={() => toggleCraftKindFilter('raw')}
                        >
                          {t.filterOnlyRaw}
                        </Chip>
                      </div>
                    </div>
                  </div>
                )}
                <p className="muted small">
                  {i18n.format(t.searchFound, { count: filteredItems.length })}
                </p>
                <ul className="chip-list item-list">
                  {filteredItems.map((item, index) => (
                    <li
                      key={item.id}
                      className={index === searchIndex ? 'search-highlight' : undefined}
                    >
                      <Chip
                        size="lg"
                        itemId={item.id}
                        active={item.id === selectedId}
                        favorite={favoriteIds.includes(item.id)}
                        onClick={() => openItem(item.id)}
                        onToggleFavorite={() => toggleFavorite(item.id)}
                        onAddToCart={
                          recipeByOutput.has(item.id)
                            ? () => handleQuickAddToCart(item.id)
                            : undefined
                        }
                      >
                        <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                        <span className="chip-name">{i18n.itemName(item, item.id)}</span>
                      </Chip>
                    </li>
                  ))}
                </ul>
              </aside>

              <section className="content">
                {selected ? (
                  <>
                    <article className="card item-card">
                      <ItemIcon className="detail-icon" src={selectedIcon} alt={selectedName} />
                      <div className="item-detail">
                        <div className="item-title-row">
                          <h2>{selectedName}</h2>
                          <button
                            type="button"
                            className={`item-star${favoriteIds.includes(selected.id) ? ' active' : ''}`}
                            aria-label={
                              favoriteIds.includes(selected.id)
                                ? t.removeFavorite
                                : t.addFavorite
                            }
                            aria-pressed={favoriteIds.includes(selected.id)}
                            title={
                              favoriteIds.includes(selected.id)
                                ? t.removeFavorite
                                : t.addFavorite
                            }
                            onClick={() => toggleFavorite(selected.id)}
                          >
                            {favoriteIds.includes(selected.id) ? '★' : '☆'}
                          </button>
                        </div>
                        <div className="badges">
                          {selected.usedForCraft && (
                            <span className="badge">{t.badgeUsedForCraft}</span>
                          )}
                          {selected.hideoutObject && (
                            <span className="badge">{t.badgeHideoutObject}</span>
                          )}
                          {selected.craftable === false && (
                            <span className="badge warning">{t.badgeNotCraftable}</span>
                          )}
                          {selected.energy !== null && (
                            <span className="badge energy">
                              {i18n.format(t.badgeEnergy, { energy: selected.energy })}
                            </span>
                          )}
                        </div>
                        {selectedDetails?.description && (
                          <p className="description">{selectedDetails.description}</p>
                        )}
                        {selectedDetails && selectedDetails.stats.length > 0 && (
                          <ul className="item-stats">
                            {selectedDetails.stats.map((stat) => (
                              <li key={stat.key}>
                                {t.stats[stat.key]}: {stat.value}
                              </li>
                            ))}
                          </ul>
                        )}
                        {usedInCraft.length > 0 && (
                          <div className="used-in-craft">
                            <h3 className="used-in-craft-title">{t.usedInCraftTitle}</h3>
                            <div className="chip-list used-in-craft-list">
                              {usedInCraft.map((usage) => (
                                <Chip
                                  key={usage.itemId}
                                  size="sm"
                                  itemId={usage.itemId}
                                  onClick={() => openItem(usage.itemId)}
                                  onAddToCart={
                                    recipeByOutput.has(usage.itemId)
                                      ? () => handleQuickAddToCart(usage.itemId)
                                      : undefined
                                  }
                                >
                                  <ItemIcon
                                    className="chip-icon"
                                    src={iconById.get(usage.itemId)}
                                  />
                                  <span className="chip-name">
                                    {i18n.itemName(itemById.get(usage.itemId), usage.itemId)}
                                  </span>
                                  <span className="chip-qty">×{formatQty(usage.qty)}</span>
                                </Chip>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </article>

                    {recipe && (
                      <CraftNeedsCard
                        result={calcResult}
                        itemById={itemById}
                        benchNames={benchNames}
                        featureNames={featureNames}
                        perkNames={perkNames}
                      />
                    )}

                    {recipe && (
                      <article className="card recipe-tree-card">
                        <h3>{t.recipeTitle}</h3>
                        <div className="recipe-meta">
                          <span>
                            <strong>{t.recipeOutputLabel}</strong>{' '}
                            {i18n.format(t.recipeOutputQty, {
                              qty: formatQty(recipe.outputQty),
                            })}
                          </span>
                          <span>
                            <strong>{t.recipeEnergyLabel}</strong> {recipe.energy}
                          </span>
                          <span>
                            <strong>{t.recipeBenchLabel}</strong>{' '}
                            {benchNames.get(recipe.bench) ||
                              i18n.benchName(recipe.bench, recipe.bench)}
                          </span>
                          <span>
                            <strong>{t.recipeRequirementsLabel}</strong>{' '}
                            {featureLabels.join(', ') || t.recipeNoRequirements}
                          </span>
                        </div>
                        <div className="chip-list recipe-inputs">
                          {recipe.inputs.map((input) => (
                            <Chip key={input.id} size="sm" itemId={input.id}>
                              <span className="chip-name">
                                {i18n.itemName(itemById.get(input.id), input.id)}
                              </span>
                              <span className="chip-qty">×{formatQty(input.qty)}</span>
                            </Chip>
                          ))}
                        </div>
                        <section className="recipe-tree-section">
                          <h3>{t.craftTreeTitle}</h3>
                          <ul className="craft-tree" key={`${selectedId}-${needed ?? 0}`}>
                            <CraftTreeView node={tree} />
                          </ul>
                        </section>
                      </article>
                    )}

                    {recipe ? (
                      <CraftCalculator
                        key={selectedId}
                        itemId={selectedId}
                        recipe={recipe}
                        result={calcResult}
                        needed={needed}
                        onNeededChange={handleNeededChange}
                        onAddToCart={(crafts) => handleSaveToCart(selectedId, crafts)}
                        inCart={!!cart.positions[selectedId]}
                        state={calcState}
                        salePrice={currentCard?.salePrice}
                        onSalePriceChange={handleSalePriceChange}
                        onRowChange={handleRowChange}
                        onPriceChange={handlePriceChange}
                        onReset={handleReset}
                        onSave={() => setNameDialog({ mode: 'save-calculator' })}
                        itemById={itemById}
                        iconById={iconById}
                        auctionMarks={selectedCardMarks}
                        onAuctionPrices={handleCalculatorAuctionPrices}
                      />
                    ) : (
                      <article className="card">
                        <h3>{t.calculatorTitle}</h3>
                        <p className="muted">{t.recipeNotFound}</p>
                      </article>
                    )}
                  </>
                ) : (
                  <p>{t.selectItem}</p>
                )}
              </section>
            </div>
          </section>
        )}

        {view === 'cart' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.cartEyebrow}</span>
                <h2>{t.cartHeading}</h2>
              </div>
              <p className="muted">{i18n.crafts(cartPositionCount)}</p>
            </div>
            <div className="content">
              <CartView
                cart={cart}
                summary={cartSummary}
                itemById={itemById}
                iconById={iconById}
                onCraftsChange={handleCartCraftsChange}
                onRemove={handleCartRemove}
                onClear={handleCartClear}
                onSave={() => setNameDialog({ mode: 'save-cart' })}
                onHaveChange={handleCartHaveChange}
                onToggleBought={handleCartToggleBought}
                onPriceChange={handleCartPriceChange}
                auctionMarks={auctionMarks.cart}
                onAuctionPrices={handleCartAuctionPrices}
              />
            </div>
          </section>
        )}

        {view === 'profitable' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.profitableEyebrow}</span>
                <h2>{t.profitableHeading}</h2>
              </div>
            </div>
            <div className="content">
              <ProfitableCraftsView
                items={items}
                recipes={recipes}
                subcategoryOptions={subcategoryOptions}
                rankOptions={rankOptions}
                itemById={itemById}
                iconById={iconById}
                onOpenItem={openItem}
                onOpenSettings={() => navigate({ view: 'settings' })}
                onOpenAuctionHelp={() => openHelp('auction')}
              />
            </div>
          </section>
        )}

        {view === 'saved' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.savedEyebrow}</span>
                <h2>{t.savedHeading}</h2>
              </div>
            </div>
            <div className="content">
              <SavedCalculationsView
                entries={savedCalculations}
                itemById={itemById}
                iconById={iconById}
                recipes={recipes}
                onOpen={handleOpenSavedCalculation}
                onRename={(id) => setNameDialog({ mode: 'rename', id })}
                onDelete={handleDeleteSavedCalculation}
              />
            </div>
          </section>
        )}

        {view === 'settings' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.settingsEyebrow}</span>
                <h2>{t.settingsHeading}</h2>
              </div>
            </div>
            <div className="content">
              <SettingsView
                uiScale={uiScale}
                uiDensity={uiDensity}
                onChangeUiScale={setUiScale}
                onChangeUiDensity={setUiDensity}
                onSaved={handleAuctionSettingsSaved}
                onOpenHelp={() => openHelp('auction')}
              />
            </div>
          </section>
        )}

        {view === 'help' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.helpEyebrow}</span>
                <h2>{t.helpHeading}</h2>
              </div>
            </div>
            <div className="content">
              <HelpView focus={helpFocus} />
            </div>
          </section>
        )}

        <div className="version-corner">
          <span>{i18n.format(t.versionApp, { version: appVersion || '—' })}</span>
          <span>{i18n.format(t.versionGame, { version: GAME_VERSION })}</span>
        </div>
      </main>
      {dataNotice && (
        <div className="data-toast" role="status" aria-live="polite">
          {dataNotice.kind === 'saved'
            ? i18n.format(t.dataSavedResult, { path: dataNotice.filePath })
            : i18n.format(t.dataImportedResult, { items: i18n.items(dataNotice.count) })}
        </div>
      )}
      {cartNotice && (
        <div className="cart-toast" role="status" aria-live="polite">
          {cartNotice === 'added'
            ? t.addedToCart
            : cartNotice === 'updated'
              ? t.updatedInCart
              : t.cartOldFormatReset}
        </div>
      )}
      {savedNotice && (
        <div className="data-toast saved-toast" role="status" aria-live="polite">
          {savedNoticeText}
        </div>
      )}
      {undoSnapshot && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{t.undoResetNotice}</span>{' '}
          <button type="button" className="undo-toast-button" onClick={handleUndo}>
            {t.undoAction}
          </button>
        </div>
      )}
      {nameDialog && savedDialogContent && (
        <NamePromptDialog
          key={nameDialog.mode === 'rename' ? `rename-${nameDialog.id}` : nameDialog.mode}
          title={savedDialogContent.title}
          label={t.calculationNameLabel}
          placeholder={t.calculationNamePlaceholder}
          initialValue={savedDialogContent.initialValue}
          confirmLabel={savedDialogContent.confirmLabel}
          cancelLabel={t.cancelDialog}
          onConfirm={handleSavedDialogConfirm}
          onCancel={() => setNameDialog(null)}
        />
      )}
    </I18nContext.Provider>
  )
}

export default App
