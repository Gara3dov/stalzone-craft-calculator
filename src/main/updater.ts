// Автообновление через electron-updater (источник — GitHub Releases из app-update.yml).
// Проверка и загрузка идут только в главном процессе; renderer получает состояние по IPC.
// Приложение не блокируется: при наличии версии renderer показывает уведомление с согласием.

import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import { existsSync } from 'fs'
import { join } from 'path'
import {
  UPDATES_ENABLED,
  UPDATE_STATE_CHANNEL,
  type UpdateAutoCheckInput,
  type UpdateCheckErrorKind,
  type UpdateCheckResult,
  type UpdateErrorKind,
  type UpdateState,
} from '../shared/update'

let updateState: UpdateState = { status: 'idle' }
let pendingVersion: string | undefined
let downloadStarted = false
let installStarted = false
let handlersRegistered = false
let autoCheckOnStartup = true
let checkPromise: Promise<UpdateCheckResult> | null = null

function broadcastState(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(UPDATE_STATE_CHANNEL, updateState)
    }
  }
}

function setUpdateState(next: UpdateState): UpdateState {
  updateState = next
  broadcastState()
  return updateState
}

function setUpdateError(error: UpdateErrorKind, version?: string): UpdateState {
  return setUpdateState({
    status: 'error',
    error,
    ...(version ? { version } : {}),
  })
}

function hasUpdateConfig(): boolean {
  if (!app.isPackaged) return false
  try {
    return existsSync(join(process.resourcesPath, 'app-update.yml'))
  } catch {
    return false
  }
}

function classifyCheckError(error: unknown): UpdateCheckErrorKind {
  const record =
    error && typeof error === 'object' ? (error as Record<string, unknown>) : {}
  const code = typeof record.code === 'string' ? record.code : ''
  const message = typeof record.message === 'string' ? record.message : String(error ?? '')
  const text = `${code} ${message}`.toLowerCase()
  if (
    /enotfound|eai_again|econnrefused|econnreset|etimedout|ehostunreach|enetunreach|err_internet_disconnected|err_name_not_resolved|err_network|getaddrinfo|offline|no internet|network/.test(
      text
    )
  ) {
    return 'offline'
  }
  return 'unknown'
}

async function checkForUpdatesManually(): Promise<UpdateCheckResult> {
  if (!UPDATES_ENABLED) return { status: 'disabled' }
  if (!hasUpdateConfig()) return { status: 'dev' }
  if (updateState.status === 'downloading' || updateState.status === 'installing') {
    return { status: 'available', version: updateState.version ?? pendingVersion ?? '' }
  }
  if (checkPromise) return checkPromise

  setUpdateState({ status: 'checking' })
  checkPromise = (async (): Promise<UpdateCheckResult> => {
    try {
      const result = await autoUpdater.checkForUpdates()
      if (result?.isUpdateAvailable) {
        const version = result.updateInfo.version
        pendingVersion = version
        if (updateState.status === 'checking' || updateState.status === 'available') {
          setUpdateState({ status: 'available', version })
        }
        return { status: 'available', version }
      }
      if (!result) {
        if (updateState.status === 'checking') setUpdateState({ status: 'idle' })
        return { status: 'error', error: 'unknown' }
      }
      if (updateState.status === 'checking') setUpdateState({ status: 'idle' })
      return { status: 'up-to-date', version: app.getVersion() }
    } catch (error) {
      if (updateState.status === 'checking') setUpdateState({ status: 'idle' })
      return { status: 'error', error: classifyCheckError(error) }
    } finally {
      checkPromise = null
    }
  })()
  return checkPromise
}

async function downloadPendingUpdate(): Promise<UpdateState> {
  if (!UPDATES_ENABLED) return updateState
  if (!app.isPackaged || !pendingVersion) return updateState
  if (downloadStarted && updateState.status !== 'error') return updateState
  downloadStarted = true
  setUpdateState({ status: 'downloading', version: pendingVersion, percent: 0 })
  try {
    await autoUpdater.downloadUpdate()
  } catch {
    downloadStarted = false
    if (updateState.status !== 'installing') setUpdateError('download', pendingVersion)
  }
  return updateState
}

function installDownloadedUpdate(version: string | undefined): void {
  if (installStarted) return
  installStarted = true
  // Даём renderer получить состояние «Установка обновления…», затем тихо ставим и перезапускаем.
  setTimeout(() => {
    try {
      autoUpdater.quitAndInstall(true, true)
    } catch {
      installStarted = false
      downloadStarted = false
      setUpdateError('download', version)
    }
  }, 250)
}

export function registerUpdateHandlers(): void {
  if (!UPDATES_ENABLED) return
  if (handlersRegistered) return
  handlersRegistered = true

  ipcMain.handle('update:get-state', (): UpdateState => updateState)
  ipcMain.handle('update:download', (): Promise<UpdateState> => downloadPendingUpdate())
  ipcMain.handle('update:check', (): Promise<UpdateCheckResult> => checkForUpdatesManually())
  ipcMain.handle('update:set-auto-check', (_event, input: UpdateAutoCheckInput): void => {
    const enabled = Boolean(input?.enabled)
    autoCheckOnStartup = enabled
    if (input?.startup && enabled) checkForUpdatesAtStartup()
  })

  if (!app.isPackaged) return

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.logger = null

  autoUpdater.on('update-available', (info) => {
    pendingVersion = info.version
    if (updateState.status === 'checking') {
      setUpdateState({ status: 'available', version: info.version })
    }
  })
  autoUpdater.on('update-not-available', () => {
    if (updateState.status === 'checking') setUpdateState({ status: 'idle' })
  })
  autoUpdater.on('download-progress', (info) => {
    if (updateState.status !== 'downloading') return
    const percent = Math.max(0, Math.min(100, Math.round(info.percent)))
    if (percent === updateState.percent) return
    setUpdateState({ ...updateState, percent })
  })
  autoUpdater.on('update-downloaded', (event) => {
    const version = event.version || pendingVersion
    setUpdateState({ status: 'installing', ...(version ? { version } : {}) })
    installDownloadedUpdate(version)
  })
  autoUpdater.on('error', () => {
    if (updateState.status === 'checking') {
      setUpdateError('check')
    } else if (updateState.status === 'downloading') {
      downloadStarted = false
      setUpdateError('download', pendingVersion)
    }
  })
}

export function checkForUpdatesAtStartup(): void {
  if (!UPDATES_ENABLED) return
  if (!hasUpdateConfig()) return
  if (!autoCheckOnStartup) return
  if (updateState.status !== 'idle') return
  setUpdateState({ status: 'checking' })
  void autoUpdater.checkForUpdates().catch(() => {
    if (updateState.status === 'checking') setUpdateError('check')
  })
}
