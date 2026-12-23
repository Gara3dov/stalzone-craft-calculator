import { useEffect, useMemo, useRef, useState } from 'react'
import {
  PRICE_SERVER_BATCH_SIZE,
  type AuctionError,
  type AuctionSettingsView,
} from '../../../shared/auction'
import {
  calculateProfitableCrafts,
  collectProfitableCraftPriceIds,
  getProfitableCraftCandidates,
  sortProfitableCraftRows,
  type ProfitableCraftResult,
  type ProfitableSortKey,
} from '../../../shared/profitableCrafts'
import type { Item, Recipe } from '../../../shared/types'
import { describeAuctionError, requestAuctionPrices } from '../auction'
import { useI18n } from '../i18n'
import { Chip } from './Chip'
import { formatCalcNumber } from './CraftCalculator'
import { ItemIcon } from './ItemIcon'

const FATAL_AUCTION_CODES = new Set([
  'noKeys',
  'noInternet',
  'unauthorized',
  'forbidden',
  'rateLimited',
  'badRequest',
  'serverUnavailable',
  'demoToken',
  'serverError',
])

interface OptionItem {
  id: string
  label: string
}

interface ProfitableCraftsViewProps {
  items: Item[]
  recipes: Recipe[]
  subcategoryOptions: OptionItem[]
  rankOptions: OptionItem[]
  itemById: Map<string, Item>
  iconById: Map<string, string>
  onOpenItem: (itemId: string) => void
  onOpenSettings: () => void
  onOpenAuctionHelp: () => void
}

interface ProgressState {
  done: number
  total: number
}

export function ProfitableCraftsView({
  items,
  recipes,
  subcategoryOptions,
  rankOptions,
  itemById,
  iconById,
  onOpenItem,
  onOpenSettings,
  onOpenAuctionHelp,
}: ProfitableCraftsViewProps): React.JSX.Element {
  const i18n = useI18n()
  const { t } = i18n
  const [settings, setSettings] = useState<AuctionSettingsView | null>(null)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsError, setSettingsError] = useState(false)
  const [subcategory, setSubcategory] = useState(subcategoryOptions[0]?.id ?? '')
  const [rank, setRank] = useState('')
  const [sortBy, setSortBy] = useState<ProfitableSortKey>('profit')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ProgressState | null>(null)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<ProfitableCraftResult | null>(null)
  const runIdRef = useRef(0)

  useEffect(() => {
    let disposed = false
    setSettingsLoading(true)
    window.api
      .getAuctionSettings()
      .then((value) => {
        if (disposed) return
        setSettings(value)
        setSettingsError(false)
      })
      .catch(() => {
        if (disposed) return
        setSettings(null)
        setSettingsError(true)
      })
      .finally(() => {
        if (!disposed) setSettingsLoading(false)
      })
    return () => {
      disposed = true
    }
  }, [])

  useEffect(
    () => () => {
      runIdRef.current += 1
    },
    []
  )

  useEffect(() => {
    if (subcategory && subcategoryOptions.some((option) => option.id === subcategory)) return
    setSubcategory(subcategoryOptions[0]?.id ?? '')
  }, [subcategory, subcategoryOptions])

  const candidates = useMemo(
    () =>
      getProfitableCraftCandidates(items, recipes, {
        subcategory,
        rank: rank || undefined,
      }),
    [items, recipes, subcategory, rank]
  )
  const priceIds = useMemo(() => collectProfitableCraftPriceIds(candidates), [candidates])

  const sortedRows = useMemo(
    () => (result ? sortProfitableCraftRows(result.rows, sortBy) : []),
    [result, sortBy]
  )

  const auctionReady =
    !!settings &&
    (settings.priceSource === 'server' ||
      settings.demoMode ||
      (settings.clientId.trim() !== '' && settings.hasClientSecret))

  const clearOutput = (): void => {
    setResult(null)
    setMessage('')
    setProgress(null)
  }

  const handleSubcategoryChange = (value: string): void => {
    setSubcategory(value)
    clearOutput()
  }

  const handleRankChange = (value: string): void => {
    setRank(value)
    clearOutput()
  }

  const handleCalculate = async (): Promise<void> => {
    if (!auctionReady || busy || candidates.length === 0 || priceIds.length === 0) return
    const runId = ++runIdRef.current
    setBusy(true)
    setMessage('')
    setResult(null)
    setProgress({ done: 0, total: priceIds.length })

    const prices: Record<string, number> = {}
    let fatalError: AuctionError | null = null
    const batchSize = settings?.priceSource === 'server' ? PRICE_SERVER_BATCH_SIZE : 1

    for (let offset = 0; offset < priceIds.length && !fatalError; offset += batchSize) {
      if (runIdRef.current !== runId) return
      const batchIds = priceIds.slice(offset, offset + batchSize)
      const batchResults = await requestAuctionPrices(batchIds)
      if (runIdRef.current !== runId) return

      for (const priceResult of batchResults) {
        if (priceResult.ok) {
          prices[priceResult.itemId] = priceResult.price
        } else {
          const code = priceResult.error?.code ?? 'unknown'
          if (FATAL_AUCTION_CODES.has(code)) {
            fatalError = priceResult.error
            break
          }
        }
      }
      setProgress({
        done: Math.min(offset + batchIds.length, priceIds.length),
        total: priceIds.length,
      })
    }

    if (runIdRef.current !== runId) return
    if (fatalError) {
      setBusy(false)
      setProgress(null)
      setMessage(describeAuctionError(fatalError, t))
      return
    }

    setResult(calculateProfitableCrafts(candidates, prices, 'profit'))
    setBusy(false)
    setProgress(null)
  }

  const handleCancel = (): void => {
    if (!busy) return
    runIdRef.current += 1
    setBusy(false)
    setProgress(null)
    setMessage(t.profitableCancelled)
  }

  const handleRowKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>,
    itemId: string
  ): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onOpenItem(itemId)
  }

  return (
    <>
      <article className="card profitable-card">
        <div className="card-header">
          <h3>{t.profitableSetupTitle}</h3>
        </div>

        {settingsLoading && <p className="settings-note">{t.auctionSettingsLoading}</p>}

        {!settingsLoading && !auctionReady && (
          <>
            <p className="settings-intro">
              {settingsError ? t.auctionSettingsLoadError : t.profitableNoKeys}
            </p>
            <div className="settings-actions">
              <button type="button" className="settings-save" onClick={onOpenSettings}>
                {t.profitableOpenSettings}
              </button>
              <button type="button" className="settings-save" onClick={onOpenAuctionHelp}>
                {t.profitableOpenHelp}
              </button>
            </div>
          </>
        )}

        {!settingsLoading && auctionReady && (
          <>
            <div className="profitable-controls">
              <label className="settings-field">
                <span>{t.profitableSubcategoryLabel}</span>
                <select
                  value={subcategory}
                  disabled={busy}
                  onChange={(event) => handleSubcategoryChange(event.target.value)}
                >
                  {subcategoryOptions.length === 0 && (
                    <option value="">{t.profitableNoCandidates}</option>
                  )}
                  {subcategoryOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="settings-field">
                <span>{t.profitableRankLabel}</span>
                <select
                  value={rank}
                  disabled={busy}
                  onChange={(event) => handleRankChange(event.target.value)}
                >
                  <option value="">{t.profitableAllRanks}</option>
                  {rankOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="profitable-action-row">
              <p className="profitable-estimate">
                {candidates.length === 0
                  ? t.profitableNoCandidates
                  : i18n.format(t.profitableEstimate, { count: priceIds.length })}
              </p>
              <button
                type="button"
                className="profitable-calc-button"
                disabled={busy || candidates.length === 0 || priceIds.length === 0}
                onClick={() => void handleCalculate()}
              >
                {t.profitableCalculate}
              </button>
            </div>

            {busy && progress && (
              <div className="profitable-progress" role="status" aria-live="polite">
                <div className="profitable-progress-head">
                  <span>
                    {i18n.format(t.profitableProgress, {
                      done: progress.done,
                      total: progress.total,
                    })}
                  </span>
                  <button type="button" className="profitable-cancel" onClick={handleCancel}>
                    {t.profitableCancel}
                  </button>
                </div>
                <div
                  className="profitable-progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={progress.total}
                  aria-valuenow={progress.done}
                  aria-label={t.profitableProgressAria}
                >
                  <span
                    className="profitable-progress-fill"
                    style={{
                      width: `${
                        progress.total > 0
                          ? Math.round((progress.done / progress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {message && (
              <p className="profitable-message" role="status">
                {message}
              </p>
            )}
          </>
        )}
      </article>

      {result && (
        <article className="card profitable-result-card">
          <div className="card-header">
            <h3>{t.profitableResultsTitle}</h3>
            {sortedRows.length > 0 && (
              <div
                className="settings-options"
                role="group"
                aria-label={t.profitableSortAria}
              >
                <button
                  type="button"
                  className={sortBy === 'profit' ? 'settings-option active' : 'settings-option'}
                  aria-pressed={sortBy === 'profit'}
                  onClick={() => setSortBy('profit')}
                >
                  {t.profitableSortProfit}
                </button>
                <button
                  type="button"
                  className={sortBy === 'margin' ? 'settings-option active' : 'settings-option'}
                  aria-pressed={sortBy === 'margin'}
                  onClick={() => setSortBy('margin')}
                >
                  {t.profitableSortMargin}
                </button>
              </div>
            )}
          </div>

          {sortedRows.length === 0 ? (
            <p className="settings-note">{t.profitableNoRows}</p>
          ) : (
            <div className="profitable-table">
              <div className="profitable-grid profitable-head">
                <span>{t.profitableColItem}</span>
                <span>{t.profitableColCost}</span>
                <span>{t.profitableColSale}</span>
                <span>{t.profitableColProfit}</span>
                <span>{t.profitableColMargin}</span>
              </div>
              {sortedRows.map((row) => {
                const item = itemById.get(row.itemId)
                const profitClass =
                  row.profit > 0
                    ? ' profitable-num-positive'
                    : row.profit < 0
                      ? ' profitable-num-negative'
                      : ''
                return (
                  <div
                    key={row.itemId}
                    className="profitable-grid profitable-row"
                    role="button"
                    tabIndex={0}
                    title={t.profitableOpenItemHint}
                    onClick={() => onOpenItem(row.itemId)}
                    onKeyDown={(event) => handleRowKeyDown(event, row.itemId)}
                  >
                    <span className="profitable-item-cell">
                      <Chip size="sm" itemId={row.itemId} className="profitable-item-chip">
                        <ItemIcon className="chip-icon" src={iconById.get(row.itemId)} />
                        <span className="chip-name">
                          {i18n.itemName(item, row.itemId)}
                        </span>
                      </Chip>
                    </span>
                    <span className="profitable-num">
                      {formatCalcNumber(row.unitCost)} ₽
                    </span>
                    <span className="profitable-num">
                      {formatCalcNumber(row.salePrice)} ₽
                    </span>
                    <span className={`profitable-num${profitClass}`}>
                      {row.profit > 0 ? '+' : ''}
                      {formatCalcNumber(row.profit)} ₽
                    </span>
                    <span className={`profitable-num${profitClass}`}>
                      {formatCalcNumber(row.margin)}%
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          <p className="profitable-summary">
            {i18n.format(t.profitableSummary, {
              shown: sortedRows.length,
              missing: result.missingCount,
            })}
          </p>
        </article>
      )}
    </>
  )
}
