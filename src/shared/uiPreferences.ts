// Настройки интерфейса: масштаб (через zoomFactor окна) и плотность.
// Без зависимостей от Electron: используется в main, preload и интерфейсе.

export const UI_SCALE_VALUES = [90, 100, 110, 120] as const

export type UiScale = (typeof UI_SCALE_VALUES)[number]
export type UiDensity = 'normal' | 'compact'

export const DEFAULT_UI_SCALE: UiScale = 100
export const DEFAULT_UI_DENSITY: UiDensity = 'normal'

export function normalizeUiScale(value: unknown): UiScale {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN
  return UI_SCALE_VALUES.find((scale) => scale === numeric) ?? DEFAULT_UI_SCALE
}

export function normalizeUiDensity(value: unknown): UiDensity {
  return value === 'compact' ? 'compact' : 'normal'
}

export function stepUiScale(current: UiScale, direction: 1 | -1): UiScale {
  const currentIndex = UI_SCALE_VALUES.indexOf(current)
  const index =
    currentIndex === -1 ? UI_SCALE_VALUES.indexOf(DEFAULT_UI_SCALE) : currentIndex
  const next = Math.min(UI_SCALE_VALUES.length - 1, Math.max(0, index + direction))
  return UI_SCALE_VALUES[next] ?? DEFAULT_UI_SCALE
}

export function uiScaleToZoomFactor(scale: UiScale): number {
  return scale / 100
}

export interface UiApi {
  setUiScale: (scale: number) => Promise<void>
}
