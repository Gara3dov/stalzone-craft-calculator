import { ElectronAPI } from '@electron-toolkit/preload'
import type { UserDataApi } from '../shared/userData'

declare global {
  interface Window {
    electron: ElectronAPI
    api: UserDataApi
  }
}
