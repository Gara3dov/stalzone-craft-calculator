// Типы автообновления (electron-updater) и IPC-канал главный ↔ renderer.
// Без зависимостей от Electron: используется в main, preload и интерфейсе.

// Единый флаг автообновления. При false electron-updater не вызывается,
// сеть за обновлениями не опрашивается, уведомление не показывается.
export const UPDATES_ENABLED = false

export const UPDATE_STATE_CHANNEL = 'update:state'

export type UpdateStatus = 'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'error'
export type UpdateErrorKind = 'check' | 'download'
export type UpdateCheckErrorKind = 'offline' | 'unknown'

export interface UpdateState {
  status: UpdateStatus
  version?: string
  percent?: number
  error?: UpdateErrorKind
}

// Результат ручной проверки обновлений из настроек.
export type UpdateCheckResult =
  | { status: 'disabled' }
  | { status: 'dev' }
  | { status: 'up-to-date'; version: string }
  | { status: 'available'; version: string }
  | { status: 'error'; error: UpdateCheckErrorKind }

export interface UpdateAutoCheckInput {
  enabled: boolean
  startup?: boolean
}

export interface UpdateApi {
  getUpdateState: () => Promise<UpdateState>
  downloadUpdate: () => Promise<UpdateState>
  onUpdateState: (listener: (state: UpdateState) => void) => () => void
  checkForUpdates: () => Promise<UpdateCheckResult>
  setUpdateAutoCheck: (input: UpdateAutoCheckInput) => Promise<void>
}
