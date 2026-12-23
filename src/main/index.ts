import { app, shell, BrowserWindow, dialog, ipcMain, clipboard, Menu } from 'electron'
import { readFile, writeFile } from 'fs/promises'
import { extname, join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../build/icon.png?asset'
import { registerAuctionHandlers } from './auction'
import { registerUpdateHandlers } from './updater'
import { loadWindowState, saveWindowState } from './windowState'
import { normalizeUiScale, uiScaleToZoomFactor } from '../shared/uiPreferences'
import {
  createUserDataFile,
  parseUserDataFile,
  type UserDataErrorDialogRequest,
  type UserDataExportRequest,
  type UserDataExportResult,
  type UserDataImportRequest,
  type UserDataImportResult,
} from '../shared/userData'

function registerUserDataHandlers(): void {
  ipcMain.handle(
    'user-data:export',
    async (event, request: UserDataExportRequest): Promise<UserDataExportResult> => {
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: request.dialogTitle,
        defaultPath: join(app.getPath('documents'), request.defaultFileName),
        filters: [{ name: request.filterName, extensions: ['json'] }],
      }
      const result = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) {
        return { status: 'cancelled' }
      }

      const filePath = extname(result.filePath) ? result.filePath : `${result.filePath}.json`
      try {
        const file = createUserDataFile(request.data)
        await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`, 'utf8')
        return { status: 'saved', filePath }
      } catch {
        return { status: 'error', error: { code: 'writeFailed' } }
      }
    }
  )

  ipcMain.handle(
    'user-data:import',
    async (event, request: UserDataImportRequest): Promise<UserDataImportResult> => {
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: request.dialogTitle,
        properties: ['openFile' as const],
        filters: [{ name: request.filterName, extensions: ['json'] }],
      }
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || result.filePaths.length === 0) {
        return { status: 'cancelled' }
      }

      let content: string
      try {
        content = await readFile(result.filePaths[0], 'utf8')
      } catch {
        return { status: 'error', error: { code: 'readFailed' } }
      }

      const parsed = parseUserDataFile(content)
      if (!parsed.ok) {
        return { status: 'error', error: parsed.error }
      }

      const confirmationOptions = {
        type: 'question' as const,
        title: request.confirmTitle,
        message: request.confirmMessage,
        detail: request.confirmDetail,
        buttons: [request.confirmButton, request.cancelButton],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      }
      const confirmation = parent
        ? await dialog.showMessageBox(parent, confirmationOptions)
        : await dialog.showMessageBox(confirmationOptions)
      if (confirmation.response !== 0) {
        return { status: 'cancelled' }
      }

      return { status: 'imported', data: parsed.data }
    }
  )

  ipcMain.handle(
    'user-data:show-error',
    async (event, request: UserDataErrorDialogRequest): Promise<void> => {
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = {
        type: 'error' as const,
        title: request.title,
        message: request.message,
        buttons: [request.buttonLabel],
        defaultId: 0,
        noLink: true,
      }
      if (parent) {
        await dialog.showMessageBox(parent, options)
      } else {
        await dialog.showMessageBox(options)
      }
    }
  )

  ipcMain.handle('clipboard:write', (_event, text: unknown): void => {
    if (typeof text === 'string') clipboard.writeText(text)
  })

  ipcMain.handle('app:get-version', (): string => app.getVersion())

  ipcMain.handle('ui:set-scale', (event, value: unknown): void => {
    const scale = normalizeUiScale(value)
    event.sender.setZoomFactor(uiScaleToZoomFactor(scale))
  })
}

function createWindow(): void {
  const windowIcon = app.isPackaged ? join(process.resourcesPath, 'icon.png') : icon
  const savedState = loadWindowState()

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    x: savedState.x,
    y: savedState.y,
    width: savedState.width,
    height: savedState.height,
    show: false,
    autoHideMenuBar: true,
    icon: windowIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  if (savedState.isMaximized) mainWindow.maximize()
  if (savedState.isFullScreen) mainWindow.setFullScreen(true)

  mainWindow.on('close', () => {
    saveWindowState(mainWindow)
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.stalzone.craftcalculator')

  // Меню скрыто (autoHideMenuBar), но его стандартные роли перехватывали бы
  // Ctrl+= / Ctrl+- / Ctrl+0; масштабом управляет само приложение.
  Menu.setApplicationMenu(null)

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  registerUserDataHandlers()
  registerAuctionHandlers()
  registerUpdateHandlers()

  createWindow()
  // Автопроверка запускается после синхронизации настройки «Проверять при запуске» из renderer.

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
