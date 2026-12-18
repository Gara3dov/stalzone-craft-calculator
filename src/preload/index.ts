import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  UserDataApi,
  UserDataErrorDialogRequest,
  UserDataExportRequest,
  UserDataExportResult,
  UserDataImportRequest,
  UserDataImportResult,
} from '../shared/userData'

// Custom APIs for renderer
const api: UserDataApi = {
  exportData: (request: UserDataExportRequest) =>
    ipcRenderer.invoke('user-data:export', request) as Promise<UserDataExportResult>,
  importData: (request: UserDataImportRequest) =>
    ipcRenderer.invoke('user-data:import', request) as Promise<UserDataImportResult>,
  showError: (request: UserDataErrorDialogRequest) =>
    ipcRenderer.invoke('user-data:show-error', request) as Promise<void>,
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
