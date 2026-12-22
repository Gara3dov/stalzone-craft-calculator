// Локальные настройки обновлений (renderer): автопроверка при запуске,
// время последней проверки и общий сброс уведомления «Обновить?».

const UPDATE_AUTO_CHECK_STORAGE_KEY = 'stalzone-craft-calculator.update-auto-check.v1'
const UPDATE_LAST_CHECK_STORAGE_KEY = 'stalzone-craft-calculator.update-last-check.v1'
const UPDATE_DISMISS_EVENT = 'stalzone:update-dismiss'

export function loadUpdateAutoCheck(): boolean {
  try {
    if (typeof window === 'undefined') return true
    return window.localStorage.getItem(UPDATE_AUTO_CHECK_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveUpdateAutoCheck(enabled: boolean): void {
  try {
    window.localStorage.setItem(UPDATE_AUTO_CHECK_STORAGE_KEY, enabled ? 'true' : 'false')
  } catch {
    // localStorage can be unavailable; the toggle still works in memory.
  }
}

export function loadUpdateLastCheck(): number | null {
  try {
    if (typeof window === 'undefined') return null
    const raw = window.localStorage.getItem(UPDATE_LAST_CHECK_STORAGE_KEY)
    if (!raw) return null
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

export function saveUpdateLastCheck(at: number = Date.now()): number {
  try {
    window.localStorage.setItem(UPDATE_LAST_CHECK_STORAGE_KEY, String(at))
  } catch {
    // localStorage can be unavailable; the timestamp still works in memory.
  }
  return at
}

export function dismissUpdatePrompt(version: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<string>(UPDATE_DISMISS_EVENT, { detail: version }))
}

export function onUpdatePromptDismiss(listener: (version: string) => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const handler = (event: Event): void => {
    const detail = (event as CustomEvent<string>).detail
    if (typeof detail === 'string') listener(detail)
  }
  window.addEventListener(UPDATE_DISMISS_EVENT, handler)
  return () => window.removeEventListener(UPDATE_DISMISS_EVENT, handler)
}
