import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  UserDataApi,
  UserDataErrorDialogRequest,
  UserDataExportRequest,
  UserDataExportResult,
  UserDataImportRequest,
  UserDataImportResult,
} from '../shared/userData'
import type { ClipboardApi } from '../shared/clipboard'
import type {
  AuctionApi,
  AuctionHistoryRequest,
  AuctionHistoryResponse,
  AuctionPriceRequest,
  AuctionPriceResponse,
  AuctionSettingsInput,
  AuctionSettingsView,
  PriceServerCheckRequest,
  PriceServerCheckResult,
} from '../shared/auction'
import type { AppInfoApi } from '../shared/appInfo'
import type { UiApi } from '../shared/uiPreferences'
import {
  UPDATES_ENABLED,
  UPDATE_STATE_CHANNEL,
  type UpdateApi,
  type UpdateAutoCheckInput,
  type UpdateCheckResult,
  type UpdateState,
} from '../shared/update'

const DISABLED_UPDATE_STATE: UpdateState = { status: 'idle' }

// Custom APIs for renderer
const api: UserDataApi & ClipboardApi & AuctionApi & UpdateApi & AppInfoApi & UiApi = {
  getAppVersion: () => ipcRenderer.invoke('app:get-version') as Promise<string>,
  setUiScale: (scale: number) => ipcRenderer.invoke('ui:set-scale', scale) as Promise<void>,
  exportData: (request: UserDataExportRequest) =>
    ipcRenderer.invoke('user-data:export', request) as Promise<UserDataExportResult>,
  importData: (request: UserDataImportRequest) =>
    ipcRenderer.invoke('user-data:import', request) as Promise<UserDataImportResult>,
  showError: (request: UserDataErrorDialogRequest) =>
    ipcRenderer.invoke('user-data:show-error', request) as Promise<void>,
  writeClipboardText: (text: string) =>
    ipcRenderer.invoke('clipboard:write', text) as Promise<void>,
  getAuctionSettings: () =>
    ipcRenderer.invoke('auction:get-settings') as Promise<AuctionSettingsView>,
  saveAuctionSettings: (input: AuctionSettingsInput) =>
    ipcRenderer.invoke('auction:save-settings', input) as Promise<AuctionSettingsView>,
  fetchAuctionPrices: (request: AuctionPriceRequest) =>
    ipcRenderer.invoke('auction:fetch-prices', request) as Promise<AuctionPriceResponse>,
  fetchAuctionHistory: (request: AuctionHistoryRequest) =>
    ipcRenderer.invoke('auction:fetch-history', request) as Promise<AuctionHistoryResponse>,
  checkPriceServer: (request?: PriceServerCheckRequest) =>
    ipcRenderer.invoke('auction:check-price-server', request) as Promise<PriceServerCheckResult>,
  getUpdateState: () =>
    UPDATES_ENABLED
      ? (ipcRenderer.invoke('update:get-state') as Promise<UpdateState>)
      : Promise.resolve(DISABLED_UPDATE_STATE),
  downloadUpdate: () =>
    UPDATES_ENABLED
      ? (ipcRenderer.invoke('update:download') as Promise<UpdateState>)
      : Promise.resolve(DISABLED_UPDATE_STATE),
  onUpdateState: (listener: (state: UpdateState) => void) => {
    if (!UPDATES_ENABLED) return () => undefined
    const wrapped = (_event: IpcRendererEvent, state: UpdateState): void => {
      listener(state)
    }
    ipcRenderer.on(UPDATE_STATE_CHANNEL, wrapped)
    return () => {
      ipcRenderer.removeListener(UPDATE_STATE_CHANNEL, wrapped)
    }
  },
  checkForUpdates: () =>
    UPDATES_ENABLED
      ? (ipcRenderer.invoke('update:check') as Promise<UpdateCheckResult>)
      : Promise.resolve<UpdateCheckResult>({ status: 'disabled' }),
  setUpdateAutoCheck: (input: UpdateAutoCheckInput) =>
    UPDATES_ENABLED
      ? (ipcRenderer.invoke('update:set-auto-check', input) as Promise<void>)
      : Promise.resolve(),
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
