import { useEffect, useMemo, useState } from 'react'
import type { AuctionError, AuctionHistoryPoint, AuctionHistorySuccess } from '../../../shared/auction'
import { calculatePriceHistoryStats } from '../../../shared/priceHistory'
import { describeAuctionError, requestAuctionHistory } from '../auction'
import { useI18n } from '../i18n'

type PanelState =
  | { status: 'loading' }
  | { status: 'keysOnly' }
  | { status: 'ready'; data: AuctionHistorySuccess }
  | { status: 'error'; error: AuctionError }

const CHART_WIDTH = 320
const CHART_HEIGHT = 92
const PAD_X = 6
const PAD_Y = 8

function formatValue(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const fixed = Number.isInteger(safe) ? String(safe) : safe.toFixed(2).replace(/\.?0+$/, '')
  const [integer, fraction] = fixed.split('.')
  const spaced = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return fraction ? `${spaced},${fraction}` : spaced
}

function buildChart(points: AuctionHistoryPoint[]): { linePath: string; areaPath: string } | null {
  if (points.length === 0) return null
  const prices = points.map((point) => point.price)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const span = max - min
  let minTime = Infinity
  let maxTime = -Infinity
  for (const point of points) {
    if (point.time < minTime) minTime = point.time
    if (point.time > maxTime) maxTime = point.time
  }
  const timeSpan = maxTime - minTime
  const left = PAD_X
  const right = CHART_WIDTH - PAD_X
  const top = PAD_Y
  const bottom = CHART_HEIGHT - PAD_Y
  const yFor = (price: number): number =>
    span > 0 ? bottom - ((price - min) / span) * (bottom - top) : (top + bottom) / 2

  const coords =
    points.length === 1
      ? [
          { x: left, y: yFor(points[0].price) },
          { x: right, y: yFor(points[0].price) },
        ]
      : points.map((point, index) => {
          const ratio =
            timeSpan > 0 ? (point.time - minTime) / timeSpan : index / (points.length - 1)
          return { x: left + ratio * (right - left), y: yFor(point.price) }
        })

  const linePath = coords
    .map((coord, index) => `${index === 0 ? 'M' : 'L'}${coord.x.toFixed(1)} ${coord.y.toFixed(1)}`)
    .join(' ')
  const first = coords[0]
  const last = coords[coords.length - 1]
  const areaPath = `${linePath} L${last.x.toFixed(1)} ${bottom} L${first.x.toFixed(1)} ${bottom} Z`
  return { linePath, areaPath }
}

interface PriceHistoryPanelProps {
  itemId: string
  currentPrice?: number
}

export function PriceHistoryPanel({
  itemId,
  currentPrice,
}: PriceHistoryPanelProps): React.JSX.Element {
  const { t, format } = useI18n()
  const [state, setState] = useState<PanelState>({ status: 'loading' })

  useEffect(() => {
    let disposed = false
    setState({ status: 'loading' })
    const load = async (): Promise<void> => {
      try {
        const settings = await window.api?.getAuctionSettings?.()
        if (disposed) return
        if (settings?.priceSource === 'server') {
          setState({ status: 'keysOnly' })
          return
        }
      } catch {
        // Если настройки недоступны, пробуем загрузить график как раньше.
      }
      if (disposed) return
      try {
        const result = await requestAuctionHistory(itemId)
        if (disposed) return
        if (result.ok) setState({ status: 'ready', data: result })
        else setState({ status: 'error', error: result.error })
      } catch {
        if (!disposed) setState({ status: 'error', error: { code: 'unknown' } })
      }
    }
    void load()
    return () => {
      disposed = true
    }
  }, [itemId])

  const stats = useMemo(() => {
    if (state.status !== 'ready') return null
    return calculatePriceHistoryStats(
      state.data.points.map((point) => point.price),
      currentPrice
    )
  }, [state, currentPrice])

  const chart = useMemo(() => {
    if (state.status !== 'ready') return null
    return buildChart(state.data.points)
  }, [state])

  if (state.status === 'loading') {
    return (
      <div className="price-history-panel">
        <span className="price-history-status">{t.priceHistoryLoading}</span>
      </div>
    )
  }

  if (state.status === 'keysOnly') {
    return (
      <div className="price-history-panel">
        <span className="price-history-status">{t.priceHistoryKeysOnly}</span>
      </div>
    )
  }

  if (state.status === 'error') {
    const message =
      state.error.code === 'noData'
        ? t.priceHistoryNoData
        : describeAuctionError(state.error, t)
    return (
      <div className="price-history-panel">
        <span className="price-history-status price-history-error">{message}</span>
      </div>
    )
  }

  if (!stats || !chart) {
    return (
      <div className="price-history-panel">
        <span className="price-history-status">{t.priceHistoryNoData}</span>
      </div>
    )
  }

  const verdictLabel =
    stats.verdict === 'cheap'
      ? t.priceHistoryCheap
      : stats.verdict === 'expensive'
        ? t.priceHistoryExpensive
        : stats.verdict === 'normal'
          ? t.priceHistoryNormal
          : t.priceHistoryNoCurrentPrice

  return (
    <div className="price-history-panel">
      <div className="price-history-head">
        <span className="price-history-title">
          {format(t.priceHistoryTitle, { count: formatValue(stats.count) })}
        </span>
        <span className={`price-history-verdict price-history-verdict-${stats.verdict}`}>
          {verdictLabel}
        </span>
      </div>
      <svg
        className="price-history-chart"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t.priceHistoryChartAria}
      >
        <path className="price-history-area" d={chart.areaPath} />
        <path
          className="price-history-line"
          d={chart.linePath}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="price-history-stats">
        <span>{format(t.priceHistoryMin, { value: formatValue(stats.min) })}</span>
        <span>{format(t.priceHistoryMedian, { value: formatValue(stats.median) })}</span>
        <span>{format(t.priceHistoryMax, { value: formatValue(stats.max) })}</span>
      </div>
    </div>
  )
}
