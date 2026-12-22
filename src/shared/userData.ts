import type { CalculatorState } from './craftCalculator'
import type { CartState } from './cartCalculator'
import {
  normalizeSavedCalculations,
  type SavedCalculation,
} from './savedCalculations'
import type { Language } from './types'

export const USER_DATA_VERSION = 1

export type UserDataTheme = 'dark' | 'light'

export interface UserDataCalculatorCard extends CalculatorState {
  qty?: number
  salePrice?: number
}

export interface UserDataSnapshot {
  calculators: Record<string, UserDataCalculatorCard>
  cart?: CartState
  savedCalculations?: SavedCalculation[]
  favorites: string[]
  recent: string[]
  theme: UserDataTheme
  language: Language
}

export interface UserDataFile {
  version: number
  exportedAt: string
  data: UserDataSnapshot
}

export type UserDataErrorCode =
  | 'invalidJson'
  | 'invalidFormat'
  | 'missingVersion'
  | 'unsupportedVersion'
  | 'missingData'
  | 'invalidCalculators'
  | 'invalidCart'
  | 'invalidSavedCalculations'
  | 'invalidFavorites'
  | 'invalidRecent'
  | 'invalidTheme'
  | 'invalidLanguage'
  | 'readFailed'
  | 'writeFailed'

export interface UserDataError {
  code: UserDataErrorCode
  receivedVersion?: string
  expectedVersion?: number
}

export interface UserDataExportRequest {
  data: UserDataSnapshot
  defaultFileName: string
  dialogTitle: string
  filterName: string
}

export type UserDataExportResult =
  | { status: 'saved'; filePath: string }
  | { status: 'cancelled' }
  | { status: 'error'; error: UserDataError }

export interface UserDataImportRequest {
  dialogTitle: string
  filterName: string
  confirmTitle: string
  confirmMessage: string
  confirmDetail: string
  confirmButton: string
  cancelButton: string
}

export type UserDataImportResult =
  | { status: 'imported'; data: UserDataSnapshot }
  | { status: 'cancelled' }
  | { status: 'error'; error: UserDataError }

export interface UserDataErrorDialogRequest {
  title: string
  message: string
  buttonLabel: string
}

export interface UserDataApi {
  exportData: (request: UserDataExportRequest) => Promise<UserDataExportResult>
  importData: (request: UserDataImportRequest) => Promise<UserDataImportResult>
  showError: (request: UserDataErrorDialogRequest) => Promise<void>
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

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function isCalculatorCard(value: unknown): value is UserDataCalculatorCard {
  if (!isPlainObject(value)) return false
  if ('qty' in value && value.qty !== undefined && !isNonNegativeNumber(value.qty)) {
    return false
  }
  if (
    'salePrice' in value &&
    value.salePrice !== undefined &&
    !isNonNegativeNumber(value.salePrice)
  ) {
    return false
  }
  if (!isPlainObject(value.rows)) return false
  for (const row of Object.values(value.rows)) {
    if (!isPlainObject(row)) return false
    if ('have' in row && row.have !== undefined && !isNonNegativeNumber(row.have)) {
      return false
    }
    if ('mode' in row && row.mode !== undefined && row.mode !== 'craft' && row.mode !== 'buy') {
      return false
    }
    if ('bought' in row && row.bought !== undefined && !isBoughtMark(row.bought)) {
      return false
    }
  }
  if (!isPlainObject(value.prices)) return false
  for (const price of Object.values(value.prices)) {
    if (!isNonNegativeNumber(price)) return false
  }
  return true
}

function isCalculators(value: unknown): value is Record<string, UserDataCalculatorCard> {
  return isPlainObject(value) && Object.values(value).every(isCalculatorCard)
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  return isPlainObject(value) && Object.values(value).every(isNonNegativeNumber)
}

function isBoughtMarks(value: unknown): value is Record<string, number | null> {
  return isPlainObject(value) && Object.values(value).every(isBoughtMark)
}

function isCartState(value: unknown): value is CartState {
  return (
    isPlainObject(value) &&
    isNumberRecord(value.items) &&
    isNumberRecord(value.have) &&
    isNumberRecord(value.prices) &&
    (value.bought === undefined || isBoughtMarks(value.bought))
  )
}

function describeReceivedVersion(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 50)
  try {
    const json = JSON.stringify(value)
    if (json !== undefined) return json.slice(0, 50)
  } catch {
    // Fall back to String below.
  }
  return String(value).slice(0, 50)
}

export function createUserDataFile(
  data: UserDataSnapshot,
  exportedAt = new Date().toISOString()
): UserDataFile {
  return {
    version: USER_DATA_VERSION,
    exportedAt,
    data,
  }
}

export type UserDataParseResult =
  | { ok: true; data: UserDataSnapshot }
  | { ok: false; error: UserDataError }

export function parseUserDataFile(text: string): UserDataParseResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: { code: 'invalidJson' } }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: { code: 'invalidFormat' } }
  }

  if (!('version' in parsed)) {
    return { ok: false, error: { code: 'missingVersion' } }
  }

  if (parsed.version !== USER_DATA_VERSION) {
    return {
      ok: false,
      error: {
        code: 'unsupportedVersion',
        receivedVersion: describeReceivedVersion(parsed.version),
        expectedVersion: USER_DATA_VERSION,
      },
    }
  }

  if (!isPlainObject(parsed.data)) {
    return { ok: false, error: { code: 'missingData' } }
  }

  const data = parsed.data
  if (!isCalculators(data.calculators)) {
    return { ok: false, error: { code: 'invalidCalculators' } }
  }
  const cart = data.cart
  if (cart !== undefined && !isCartState(cart)) {
    return { ok: false, error: { code: 'invalidCart' } }
  }
  let savedCalculations: SavedCalculation[] | undefined
  if (data.savedCalculations !== undefined) {
    const normalized = normalizeSavedCalculations(data.savedCalculations)
    if (!normalized) {
      return { ok: false, error: { code: 'invalidSavedCalculations' } }
    }
    savedCalculations = normalized
  }
  if (!isStringArray(data.favorites)) {
    return { ok: false, error: { code: 'invalidFavorites' } }
  }
  if (!isStringArray(data.recent)) {
    return { ok: false, error: { code: 'invalidRecent' } }
  }
  if (data.theme !== 'dark' && data.theme !== 'light') {
    return { ok: false, error: { code: 'invalidTheme' } }
  }
  if (data.language !== 'ru' && data.language !== 'en') {
    return { ok: false, error: { code: 'invalidLanguage' } }
  }

  return {
    ok: true,
    data: {
      calculators: data.calculators,
      ...(cart !== undefined ? { cart } : {}),
      ...(savedCalculations !== undefined ? { savedCalculations } : {}),
      favorites: data.favorites,
      recent: data.recent,
      theme: data.theme,
      language: data.language,
    },
  }
}
