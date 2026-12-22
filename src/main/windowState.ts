import { app, screen, type BrowserWindow, type Rectangle } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

export interface WindowState {
  x: number
  y: number
  width: number
  height: number
  isMaximized: boolean
  isFullScreen: boolean
}

const WINDOW_STATE_FILE = 'window-state.json'
const DEFAULT_WIDTH = 900
const DEFAULT_HEIGHT = 670
const MIN_WIDTH = 400
const MIN_HEIGHT = 300
const MIN_VISIBLE = 100

function windowStatePath(): string {
  return join(app.getPath('userData'), WINDOW_STATE_FILE)
}

function centerOnPrimaryDisplay(width: number, height: number): Rectangle {
  const workArea = screen.getPrimaryDisplay().workArea
  const nextWidth = Math.min(Math.max(Math.round(width), MIN_WIDTH), workArea.width)
  const nextHeight = Math.min(Math.max(Math.round(height), MIN_HEIGHT), workArea.height)
  return {
    x: Math.round(workArea.x + (workArea.width - nextWidth) / 2),
    y: Math.round(workArea.y + (workArea.height - nextHeight) / 2),
    width: nextWidth,
    height: nextHeight,
  }
}

function isVisibleOnSomeDisplay(bounds: Rectangle): boolean {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea
    const overlapWidth =
      Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    const overlapHeight =
      Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
    return (
      overlapWidth >= Math.min(MIN_VISIBLE, bounds.width) &&
      overlapHeight >= Math.min(MIN_VISIBLE, bounds.height)
    )
  })
}

function defaultState(): WindowState {
  const bounds = centerOnPrimaryDisplay(DEFAULT_WIDTH, DEFAULT_HEIGHT)
  return { ...bounds, isMaximized: false, isFullScreen: false }
}

export function loadWindowState(): WindowState {
  const fallback = defaultState()
  try {
    const raw = readFileSync(windowStatePath(), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback
    const record = parsed as Record<string, unknown>
    const x = record.x
    const y = record.y
    const width = record.width
    const height = record.height
    const hasValidBounds =
      typeof x === 'number' &&
      Number.isFinite(x) &&
      typeof y === 'number' &&
      Number.isFinite(y) &&
      typeof width === 'number' &&
      Number.isFinite(width) &&
      typeof height === 'number' &&
      Number.isFinite(height)

    const isMaximized = record.isMaximized === true
    const isFullScreen = record.isFullScreen === true

    if (!hasValidBounds) {
      return { ...fallback, isMaximized, isFullScreen }
    }

    const nextWidth = Math.max(Math.round(width as number), MIN_WIDTH)
    const nextHeight = Math.max(Math.round(height as number), MIN_HEIGHT)
    const savedBounds: Rectangle = {
      x: Math.round(x as number),
      y: Math.round(y as number),
      width: nextWidth,
      height: nextHeight,
    }

    if (!isVisibleOnSomeDisplay(savedBounds)) {
      return {
        ...centerOnPrimaryDisplay(nextWidth, nextHeight),
        isMaximized,
        isFullScreen,
      }
    }

    return { ...savedBounds, isMaximized, isFullScreen }
  } catch {
    return fallback
  }
}

export function saveWindowState(window: BrowserWindow): void {
  try {
    const bounds = window.getNormalBounds()
    const state: WindowState = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized: window.isMaximized(),
      isFullScreen: window.isFullScreen(),
    }
    const filePath = windowStatePath()
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  } catch {
    // Saving window state is best-effort and must not block closing.
  }
}
