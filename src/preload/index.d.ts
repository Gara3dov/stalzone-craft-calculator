import { ElectronAPI } from '@electron-toolkit/preload'
import type { UserDataApi } from '../shared/userData'
import type { ClipboardApi } from '../shared/clipboard'
import type { AuctionApi } from '../shared/auction'
import type { AppInfoApi } from '../shared/appInfo'
import type { UpdateApi } from '../shared/update'

declare global {
  interface Window {
    electron: ElectronAPI
    api: UserDataApi & ClipboardApi & AuctionApi & UpdateApi & AppInfoApi
  }
}
