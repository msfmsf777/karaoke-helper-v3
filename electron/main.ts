import { app, BrowserWindow, dialog, ipcMain, shell, Tray, Menu, nativeImage, screen } from 'electron'

import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import http from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'

// Static Imports to ensure bundling
import {
  addLocalSong, getOriginalSongFilePath,
  getSeparatedSongPaths,
  getSongFilePath, getSongsBaseDir, loadAllSongs,
  deleteSong, updateSong, getSongDirById, addOnlineSong, ensureYoutubeThumbnail,
  analyzeSongVocalRange, getSongMeta,
  setCustomSongsDir
} from './songLibrary'
import { migrationManager } from './migrationManager'
import { getAllJobs, queueSeparationJob, subscribeJobUpdates, cancelSeparationJob, retrySeparationJob, removeSeparationJob, killActiveSeparation } from './separationJobs'
import { separationEnvManager } from './separationEnvManager'
import { lyricsAlignSetup } from './lyricsAlignSetup'
import { lyricsAlignJobs, readSidecar as readLyricsAlignSidecar, saveSidecarMarks as saveLyricsAlignMarks } from './lyricsAlignJobs'
import type { LyricsAlignDevice, LyricsAlignMode, LyricsAlignOptions, LyricsAlignSidecar } from '../shared/lyricsAlignTypes'
import { detectGpuHardware } from './gpuDetector'
import { downloadManager, searchYouTube, searchYouTubeMore, getYouTubeStreamUrl, getYouTubeSuggestions } from './downloadJobs'
import {
  readPronunciationOverrides,
  readRawLyrics,
  readSyncedLyrics,
  writePronunciationOverrides,
  writeRawLyrics,
  writeSyncedLyrics,
} from './lyrics'
import { loadQueue, saveQueue } from './queue'
import { enrichLyrics } from './lyricEnrichment'
import { startVocalRangeAutoQueue, vocalRangeAutoQueue } from './vocalRangeQueue'
import {
  loadFavorites, loadHistory, loadPlaylists, loadSettings, loadSettingsWithMeta,
  saveFavorites, saveHistory, savePlaylists, saveSettings, flushPendingUserDataWrites
} from './userData'
import {
  initUpdater,
  checkForUpdates,
  onStatusChange,
  broadcastJustUpdatedIfPending,
  cleanupUpdaterOnQuit,
  registerUpdaterLifecycleHooks,
} from './updater'
import type { HotkeyAction, HotkeyConfig } from '../shared/hotkeys'
import { applyGlobalHotkeys, getHotkeyRegistrationStatus, unregisterGlobalHotkeys } from './hotkeys'
import { resolveOverlayDesign, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates'
import {
  alignEnrichedLyricLines,
  compactLyricLinesForEnrichment,
  linesFromRawText,
  parseLrc,
} from '../shared/lyrics'
import { detectLyricLanguage, type LyricLanguage } from '../shared/lyricsLanguage'
import { christmasSeason, seasonLookOn } from '../shared/season'
import { normalizeOverlaySeason } from '../shared/overlaySeason'
import { normalizeAppearance } from '../src/theme/skins'
import type { TextOnlyLyricScrollPayload } from '../shared/lyricsScrollSync'
import { getElectronLanguage, setElectronLanguage, tElectron } from './i18n'
import { OverlayTransport, OverlayTransportPayload } from './overlayTransport'
import { getAllowedCorsOrigin, getOverlayContentSecurityPolicy, isAllowedOverlayHost, isAllowedOverlaySocketOrigin } from './overlayRequestGuard'
import { initializeAnalytics, registerAnalyticsIpc, shutdownAnalytics, trackAnalytics } from './analytics'
import { OverlayAssetStore, assetContentType } from './overlayAssetStore'
import { OverlayThemeStore, findThemePathsInArgs, sanitizeFileName, type ThemeExportRequest } from './overlayThemeStore'

// Disable native swipe navigation (fixes sidebar drag sliding the screen)
app.commandLine.appendSwitch('disable-features', 'OverscrollHistoryNavigation')

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The built directory structure (electron-vite output)
// /dist              -> renderer build
// /dist/index.html   -> renderer entry
// /dist-electron     -> main/preload build outputs
// /dist-electron/main.js
// /dist-electron/preload.mjs
process.env.APP_ROOT = path.join(__dirname, '..')

// Use ['ENV_NAME'] to avoid vite:define plugin rewriting during build.
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

let win: BrowserWindow | null
const jobSubscriptions = new Map<number, Map<string, () => void>>()
const downloadSubscriptions = new Map<number, Map<string, () => void>>()

function broadcastHotkeyStatus() {
  const status = getHotkeyRegistrationStatus()
  BrowserWindow.getAllWindows().forEach((window) => {
    window.webContents.send('hotkeys:status', status)
  })
}

function dispatchHotkeyAction(action: HotkeyAction) {
  if (!win || win.isDestroyed()) return

  if (action === 'focusSearch') {
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) win.show()
    win.focus()
  }

  win.webContents.send('hotkeys:action', action)
}

function applyHotkeysFromSettings(hotkeys?: Partial<HotkeyConfig> | null) {
  const status = applyGlobalHotkeys(hotkeys, dispatchHotkeyAction)
  broadcastHotkeyStatus()
  return status
}

// Tray & Lifecycle
let tray: Tray | null = null
let isQuitting = false

function createTray() {
  // Use SVG if possible, assume logo is available
  const iconPath = path.join(process.env.VITE_PUBLIC, 'logo_outer.png')
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  tray.setToolTip('KHelper V3')

  tray.on('click', () => {
    if (win) {
      if (win.isVisible()) {
        if (win.isFocused()) {
          win.hide()
        } else {
          win.focus()
        }
      } else {
        win.show()
        win.focus()
      }
    }
  })

  // Initial menu
  updateTrayMenu()
}

function updateTrayMenu(updaterStatus?: string) {
  if (!tray) return

  const updaterLabel = updaterStatus === 'checking' ? tElectron('tray.checkingUpdates') : tElectron('tray.checkUpdates')

  // Icon Helpers
  const getIcon = (name: string) => {
    let iconPath: string
    if (app.isPackaged) {
      // Production: resources/icons/[name]
      // We mapped src/assets/icons -> icons in package.json extraResources
      iconPath = path.join(process.resourcesPath, 'icons', name)
    } else {
      // Development: src/assets/icons/[name]
      if (!process.env.APP_ROOT) return null
      iconPath = path.join(process.env.APP_ROOT, 'src/assets/icons', name)
    }

    if (fs.existsSync(iconPath)) {
      return nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    }
    return null
  }

  // Define icons
  // Logo is in public root, handle separately
  const logoPath = path.join(process.env.VITE_PUBLIC, 'logo_outer.png')
  const logoIcon = fs.existsSync(logoPath) ? nativeImage.createFromPath(logoPath).resize({ width: 16, height: 16 }) : undefined

  // Use the dedicated Tray icons (black / separate ones)
  const settingsIcon = getIcon('settings_tray.png')
  const updateIcon = getIcon('update_tray.png')
  const quitIcon = getIcon('quit.png')
  const openIcon = getIcon('open.png')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '𝐊𝐇𝐞𝐥𝐩𝐞𝐫 𝐕𝟑',
      enabled: false,
      icon: logoIcon
    },
    { type: 'separator' },
    {
      label: tElectron('tray.openMainWindow'),
      icon: openIcon || undefined,
      click: () => {
        if (win) {
          win.show()
          win.focus()
        }
      }
    },
    {
      label: tElectron('tray.settings'),
      icon: settingsIcon || undefined,
      click: () => {
        if (win) {
          // Whether hidden or visible, we want to nav
          if (!win.isVisible()) {
            win.show()
            win.focus()
          }
          if (win.isMinimized()) win.restore()
          win.focus()

          win.webContents.send('navigate', 'settings')
        }
      }
    },
    {
      label: updaterLabel,
      icon: updateIcon || undefined,
      enabled: updaterStatus !== 'checking',
      click: () => {
        if (win) {
          if (!win.isVisible()) {
            win.show()
            win.focus()
          } else {
            win.focus()
          }
        }
        checkForUpdates({ manual: true })
      }
    },
    { type: 'separator' },
    {
      label: tElectron('tray.quit'),
      icon: quitIcon || undefined,
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])

  tray.setContextMenu(contextMenu)
}

function readJsonSyncWithBak<T>(
  filePath: string,
  validate: ((val: any) => val is T) | ((val: any) => boolean)
): T | null {
  const bakPath = `${filePath}.bak`
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8')
      if (raw.trim()) {
        const parsed = JSON.parse(raw)
        if (validate(parsed)) {
          return parsed as T
        }
      }
    }
  } catch (e) {
    console.warn(`[State] Failed to read ${filePath}`, e)
  }

  try {
    if (fs.existsSync(bakPath)) {
      const bakRaw = fs.readFileSync(bakPath, 'utf-8')
      if (bakRaw.trim()) {
        const bakParsed = JSON.parse(bakRaw)
        if (validate(bakParsed)) {
          console.warn(`[State] Restored ${filePath} from .bak`)
          try {
            fs.copyFileSync(bakPath, filePath)
          } catch {
            // best-effort restore
          }
          return bakParsed as T
        }
      }
    }
  } catch (e) {
    console.warn(`[State] Failed to read backup ${bakPath}`, e)
  }

  return null
}

function writeJsonSyncAtomicWithBak(
  filePath: string,
  data: unknown,
  validate: (val: any) => boolean
): void {
  const bakPath = `${filePath}.bak`
  const tmpPath = `${filePath}.tmp`
  const payload = JSON.stringify(data)

  try {
    fs.writeFileSync(tmpPath, payload, 'utf-8')

    if (fs.existsSync(filePath)) {
      try {
        const existingRaw = fs.readFileSync(filePath, 'utf-8')
        if (existingRaw.trim()) {
          const existingParsed = JSON.parse(existingRaw)
          if (validate(existingParsed)) {
            fs.copyFileSync(filePath, bakPath)
          }
        }
      } catch {
        // filePath missing or corrupt — do not overwrite a valid .bak
      }
    }

    fs.renameSync(tmpPath, filePath)

    if (!fs.existsSync(bakPath)) {
      try {
        fs.copyFileSync(filePath, bakPath)
      } catch {
        // best-effort initial seed
      }
    }
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath)
      }
    } catch {}
    throw err
  }
}

const WINDOW_STATE_FILE = 'window-state.json'

interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  isMaximized: boolean
}

function loadWindowState(): WindowState {
  try {
    const statePath = path.join(app.getPath('userData'), WINDOW_STATE_FILE)
    const state = readJsonSyncWithBak<WindowState>(
      statePath,
      (val: any): val is WindowState => typeof val?.width === 'number' && typeof val?.height === 'number'
    )
    if (state) {
      return state
    }
  } catch (e) {
    console.error('Failed to load window state', e)
  }
  // Default state
  return { width: 1130, height: 660, isMaximized: false }
}

function saveWindowState(state: WindowState) {
  try {
    const statePath = path.join(app.getPath('userData'), WINDOW_STATE_FILE)
    writeJsonSyncAtomicWithBak(
      statePath,
      state,
      (val: any) => typeof val?.width === 'number' && typeof val?.height === 'number'
    )
  } catch (e) {
    console.error('Failed to save window state', e)
  }
}

function createWindow() {
  const state = loadWindowState()

  win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1130,
    minHeight: 660,
    icon: path.join(process.env.VITE_PUBLIC, 'logo_outer.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      // Allow loading local file:// resources from the renderer (needed for direct audio file playback in dev/HTTP origin).
      webSecurity: false,
      // Fix for background throttling: Ensure lyrics/audio engine updates continue when window is hidden/minimized
      backgroundThrottling: false,
    },
    show: false, // Don't show immediately to avoid flickering if maximizing
    frame: false, // Custom window controls
    // autoHideMenuBar: true, // Not needed with frame: false
  })

  // Windows-specific behavior for robust "Click vs Drag" on Title Bar
  if (process.platform === 'win32') {
    const WM_NCLBUTTONDOWN = 0x00A1
    const WM_NCLBUTTONUP = 0x00A2
    let isMoving = false
    let downTime = 0

    const WM_ENTERSIZEMOVE = 0x0231

    // Detect start of potential drag or click
    win.hookWindowMessage(WM_NCLBUTTONDOWN, () => {
      isMoving = false
      downTime = Date.now()
    })

    // Detect actual modal move/size loop
    win.hookWindowMessage(WM_ENTERSIZEMOVE, () => {
      isMoving = true
    })

    // Detect release
    win.hookWindowMessage(WM_NCLBUTTONUP, () => {
      // If we haven't moved and it was a short press, count as click
      // We check !isMoving.
      if (!isMoving && (Date.now() - downTime < 500)) {
        win?.webContents.send('window:title-bar-click')
      }
    })
  }

  if (state.isMaximized) {
    win.maximize()
  }

  win.show()

  // Window Control IPC
  ipcMain.on('window:minimize', () => {
    win?.minimize()
  })

  ipcMain.on('window:maximize', () => {
    if (win?.isMaximized()) {
      win.unmaximize()
    } else {
      win?.maximize()
    }
  })

  ipcMain.on('window:close', () => {
    win?.close()
  })

  ipcMain.handle('window:is-maximized', () => {
    return win?.isMaximized() ?? false
  })

  ipcMain.handle('shell:open-external', async (_event, url: string) => {
    try {
      if (url.startsWith('file://')) {
        let filePath = decodeURIComponent(url.replace(/^file:\/\/\/?/, ''))
        if (process.platform === 'win32' && !/^[a-zA-Z]:/.test(filePath) && /^\/[a-zA-Z]:/.test(filePath)) {
          filePath = filePath.substring(1)
        }
        if (fs.existsSync(filePath)) {
          await shell.openPath(filePath)
          return
        }
        try {
          await fs.promises.mkdir(filePath, { recursive: true })
          await shell.openPath(filePath)
          return
        } catch {
          const parent = path.dirname(filePath)
          if (fs.existsSync(parent)) {
            await shell.openPath(parent)
            return
          }
        }
      }
      await shell.openExternal(url)
    } catch (err) {
      console.warn('[main] Failed to open external URL:', url, err)
    }
  })

  // Save state on close
  let saveTimeout: NodeJS.Timeout | null = null
  const handleSave = () => {
    if (!win) return
    if (saveTimeout) clearTimeout(saveTimeout)
    saveTimeout = setTimeout(() => {
      if (!win || win.isDestroyed()) return

      // Don't save if minimized
      if (win.isMinimized()) return

      const isMaximized = win.isMaximized()
      const bounds = win.getBounds()

      saveWindowState({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized
      })
    }, 1000) // Debounce 1s
  }

  win.on('resize', handleSave)
  win.on('move', handleSave)
  win.on('maximize', () => {
    win?.webContents.send('window:maximized')
    handleSave()
  })
  win.on('unmaximize', () => {
    win?.webContents.send('window:unmaximized')
    handleSave()
  })
  win.on('close', (event) => {
    // Force save on close without debounce
    if (win && !win.isDestroyed() && !win.isMinimized()) {
      const isMaximized = win.isMaximized()
      const bounds = win.getBounds()
      saveWindowState({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized
      })
    }

    if (!isQuitting) {
      event.preventDefault()
      win?.hide()
      return
    }
  })

  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', (new Date).toLocaleString())
    if (true) {
      broadcastJustUpdatedIfPending(win)
    }
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }

  createMiniPlayerWindow()
}

// ---------------- Mini Player Implementation ----------------

let miniWin: BrowserWindow | null = null

function createMiniPlayerWindow() {
  // Load saved position if any
  const miniStatePath = path.join(app.getPath('userData'), 'mini-player-state.json')
  let miniState = { x: undefined as number | undefined, y: undefined as number | undefined }
  try {
    const loadedState = readJsonSyncWithBak<{ x: number; y: number }>(
      miniStatePath,
      (val: any): val is { x: number; y: number } => typeof val?.x === 'number' && typeof val?.y === 'number'
    )
    if (loadedState) {
      miniState = loadedState
    }
  } catch (e) {
    console.error('Failed to load mini player state', e)
  }

  // Calculate default position (bottom-right of primary display) if no saved state
  // Validate position is visible on some display
  const isVisible = screen.getAllDisplays().some(display => {
    const d = display.bounds
    return (
      miniState.x !== undefined &&
      miniState.y !== undefined &&
      miniState.x >= d.x &&
      miniState.x < d.x + d.width &&
      miniState.y >= d.y &&
      miniState.y < d.y + d.height
    )
  })

  // If invalid or undefined, center on primary
  if (!isVisible || miniState.x === undefined || miniState.y === undefined) {
    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workArea
    miniState.x = Math.round(workArea.x + (workArea.width - 420) / 2)
    miniState.y = Math.round(workArea.y + (workArea.height - 110) / 2)
  }

  miniWin = new BrowserWindow({
    width: 420,
    height: 110,
    x: miniState.x,
    y: miniState.y,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false, // Hidden by default
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      webSecurity: false,
      nodeIntegration: false,
      contextIsolation: true,
    },
  })



  // Persistence
  const saveMiniState = () => {
    if (!miniWin || miniWin.isDestroyed()) return
    const bounds = miniWin.getBounds()
    try {
      writeJsonSyncAtomicWithBak(
        miniStatePath,
        { x: bounds.x, y: bounds.y },
        (val: any) => typeof val?.x === 'number' && typeof val?.y === 'number'
      )
    } catch (e) {
      console.error('Failed to save mini player state', e)
    }
  }

  let miniMoveTimer: NodeJS.Timeout | null = null

  miniWin.on('move', () => {
    if (miniMoveTimer) {
      clearTimeout(miniMoveTimer)
    }
    miniMoveTimer = setTimeout(() => {
      miniMoveTimer = null
      saveMiniState()
    }, 300)
  })

  miniWin.on('close', () => {
    if (miniMoveTimer) {
      clearTimeout(miniMoveTimer)
      miniMoveTimer = null
    }
    if (miniWin && !miniWin.isDestroyed()) {
      saveMiniState()
    }
  })

  // Clean up
  miniWin.on('closed', () => {
    if (miniMoveTimer) {
      clearTimeout(miniMoveTimer)
      miniMoveTimer = null
    }
    miniWin = null
  })

  // Load URL
  if (VITE_DEV_SERVER_URL) {
    // Hash routing for mini player
    miniWin.loadURL(`${VITE_DEV_SERVER_URL}#/mini-player`)
  } else {
    miniWin.loadFile(path.join(RENDERER_DIST, 'index.html'), { hash: '/mini-player' })
  }

  // Mouse Polling for Robust Hover/Drag Detection
  // We send coordinates to renderer so it can perform elementFromPoint
  // This bypasses the issue where WebkitAppRegion: drag swallows mouse events
  const pollCursor = () => {
    if (!miniWin || miniWin.isDestroyed() || !miniWin.isVisible()) {
      setTimeout(pollCursor, 100)
      return
    }

    try {
      const point = screen.getCursorScreenPoint()
      const bounds = miniWin.getBounds()

      const inside = (
        point.x >= bounds.x &&
        point.x <= bounds.x + bounds.width &&
        point.y >= bounds.y &&
        point.y <= bounds.y + bounds.height
      )

      if (inside) {
        const relativeX = point.x - bounds.x
        const relativeY = point.y - bounds.y
        miniWin.webContents.send('mini-player:cursor-poll', { x: relativeX, y: relativeY })
      } else {
        // Send one "outside" event to ensure cleanup
        miniWin.webContents.send('mini-player:cursor-poll', { x: -1, y: -1 })
      }
    } catch (e) {
      // Ignore
    }
    setTimeout(pollCursor, 40) // ~25fps is enough
  }
  pollCursor()
}

// IPC Wiring for Mini Player
ipcMain.on('mini-player:set-ignore-mouse-events', (_event, ignore, options) => {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.setIgnoreMouseEvents(ignore, options)
  }
})

ipcMain.on('mini-player:toggle', () => {
  if (!miniWin) {
    createMiniPlayerWindow()
    // TS thinks miniWin is still null here, but createMiniPlayerWindow assigns it.
    if (miniWin) {
      // @ts-ignore
      miniWin.show()
      if (win) {
        win.hide()
        win.webContents.send('mini-player:visibility-change', true)
      }
    }
    return
  }
  if (miniWin.isVisible()) {
    miniWin.hide()
    if (win) {
      if (!win.isVisible()) win.show()
      win.webContents.send('mini-player:visibility-change', false)
    }
  } else {
    miniWin.show()
    // Hide main window as requested
    if (win) {
      win.hide()
      win.webContents.send('mini-player:visibility-change', true)
    }
  }
})

ipcMain.handle('mini-player:get-visibility', () => {
  return miniWin ? miniWin.isVisible() : false
})

ipcMain.on('mini-player:resize', (_event, width, height) => {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.setSize(Math.ceil(width), Math.ceil(height))
  }
})

// Relay Commands: Mini -> Main Window
ipcMain.on('mini-player:command', (_event, command, ...args) => {
  // If "toggleMainWindow" command
  if (command === 'toggleMainWindow') {
    if (win) {
      if (win.isVisible() && !win.isMinimized()) {
        win.hide()
      } else {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    }
    return
  }

  if (command === 'showMainWindow') {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
    return
  }

  // Forward to Main Window
  if (win && !win.isDestroyed()) {
    win.webContents.send('mini-player:command', command, ...args)
  }
})

// Relay State: Main Window -> Mini Player
ipcMain.on('mini-player:update-state', (_event, state) => {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.webContents.send('mini-player:update-state', state)
  }
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  // Keep app running for tray behavior on all platforms (Phase 1 req)
  /* if (process.platform !== 'darwin') {
    app.quit()
    win = null
  } */
})

app.on('before-quit', () => {
  isQuitting = true
  cleanupUpdaterOnQuit()
  void flushPendingUserDataWrites().catch(() => {})
  vocalRangeAutoQueue.destroy()
  separationEnvManager.cancelInstallation()
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.destroy()
    miniWin = null
  }
  killActiveSeparation()

  lyricsAlignSetup.cancel()

  lyricsAlignJobs.killActive()
  unregisterGlobalHotkeys()
  void shutdownAnalytics()
})

app.on('will-quit', async () => {
  await flushPendingUserDataWrites().catch(() => {})
})


app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

ipcMain.handle('dialog:open-audio-file', async () => {
  const browserWindow = BrowserWindow.getFocusedWindow() ?? win
  const options = {
    properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[],
    filters: [
      { name: 'Audio Files', extensions: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  }
  const { canceled, filePaths } = browserWindow
    ? await dialog.showOpenDialog(browserWindow, options)
    : await dialog.showOpenDialog(options)

  if (canceled || filePaths.length === 0) {
    return null
  }

  return filePaths
})

ipcMain.handle('library:add-local-song', async (_event, payload) => {
  return addLocalSong(payload)
})

ipcMain.handle('library:add-online-song', async (_event, payload) => {
  return addOnlineSong(payload)
})

ipcMain.handle('library:load-all', async () => {
  return loadAllSongs()
})

ipcMain.handle('library:get-song-file-path', async (_event, id: string) => {
  return getSongFilePath(id)
})

ipcMain.handle('library:get-original-song-file-path', async (_event, id: string) => {
  return getOriginalSongFilePath(id)
})

ipcMain.handle('library:get-separated-song-paths', async (_event, id: string) => {
  return getSeparatedSongPaths(id)
})

ipcMain.handle('library:get-base-path', async () => {
  return getSongsBaseDir()
})

ipcMain.handle('library:open-song-folder', async (_event, id: string) => {
  const songDir = getSongDirById(id)
  await shell.openPath(songDir)
})

// The window asks first, in its own dialog (SongContextMenu).
ipcMain.handle('library:delete-song', async (_event, id: string) => {
  await deleteSong(id)
  // Also remove from download history if exists
  downloadManager.removeJobBySongId(id)
  return true
})

ipcMain.handle('library:update-song', async (_event, payload: { id: string; updates: any }) => {
  return updateSong(payload.id, payload.updates)
})

ipcMain.handle('library:ensure-youtube-thumbnail', async (_event, id: string) => {
  const updated = await ensureYoutubeThumbnail(id)
  if (updated?.thumbnail_path) {
    BrowserWindow.getAllWindows().forEach(w => {
      w.webContents.send('library:song-updated', updated)
    })
  }
  return updated
})

ipcMain.handle('library:analyze-vocal-range', async (_event, id: string) => {
  const updated = await analyzeSongVocalRange(id)
  if (updated?.vocal_range) {
    BrowserWindow.getAllWindows().forEach(w => {
      w.webContents.send('library:song-updated', updated)
    })
  }
  return updated
})

ipcMain.handle('storage:get-info', async () => {
  return migrationManager.getStorageInfo()
})

ipcMain.handle('storage:preflight', async (_event, targetPath: string) => {
  return migrationManager.preflightCheck(targetPath)
})

ipcMain.handle('storage:start-migration', async (_event, payload: { targetPath: string; mode: 'move' | 'switch' }) => {
  return migrationManager.startMigration(payload.targetPath, payload.mode)
})

ipcMain.handle('storage:cancel-migration', async () => {
  migrationManager.cancelMigration()
})

ipcMain.handle('storage:clean-old-folder', async (_event, oldPath?: string) => {
  return migrationManager.cleanOldAppDataFolder(oldPath)
})

ipcMain.handle('storage:reload', async (_event, payload?: { cleanupOldPath?: string }) => {
  if (payload?.cleanupOldPath) {
    await migrationManager.cleanOldAppDataFolder(payload.cleanupOldPath)
  }
  if (win && !win.isDestroyed()) {
    win.webContents.reload()
  }
})

ipcMain.handle('storage:pick-folder', async () => {
  if (!win) return null
  const result = await dialog.showOpenDialog(win, {
    title: 'Select Song Library Folder',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
})

// --------- Overlay themes (.ktheme) ---------
let overlayAssetStore: OverlayAssetStore | null = null
const getOverlayAssetStore = () => {
  overlayAssetStore ??= new OverlayAssetStore(path.join(app.getPath('userData'), 'overlay-assets'))
  return overlayAssetStore
}
let overlayThemeStore: OverlayThemeStore | null = null
const getOverlayThemeStore = () => {
  overlayThemeStore ??= new OverlayThemeStore(path.join(app.getPath('userData'), 'overlay-themes'), app.getVersion(), getOverlayAssetStore())
  return overlayThemeStore
}

const ASSET_PICK_FILTERS: Record<string, { name: string; extensions: string[] }> = {
  image: { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
  video: { name: 'Videos', extensions: ['webm', 'mp4'] },
  font: { name: 'Fonts', extensions: ['woff2', 'woff', 'ttf', 'otf'] },
}

// Pick an image, video or font for a design; it is copied into the asset store.
ipcMain.handle('overlay-assets:pick', async (_event, kinds: unknown) => {
  const wanted = (Array.isArray(kinds) ? kinds : []).filter((kind): kind is string => typeof kind === 'string' && kind in ASSET_PICK_FILTERS)
  if (!wanted.length) return null
  const browserWindow = BrowserWindow.getFocusedWindow() ?? win
  const options = {
    properties: ['openFile'] as ('openFile')[],
    filters: [{ name: wanted.map((kind) => ASSET_PICK_FILTERS[kind].name).join(', '), extensions: wanted.flatMap((kind) => ASSET_PICK_FILTERS[kind].extensions) }],
  }
  const result = browserWindow ? await dialog.showOpenDialog(browserWindow, options) : await dialog.showOpenDialog(options)
  if (result.canceled || !result.filePaths.length) return null
  const added = await getOverlayAssetStore().addFile(result.filePaths[0])
  if (added.ok && !wanted.includes(added.kind)) return { ok: false, code: 'unsupported' }
  return added
})
// Theme files the app was opened with (double-click, "Open with"), waiting for the window.
const pendingThemeOpens: string[] = findThemePathsInArgs(process.argv.slice(1))
const requestThemeOpen = (paths: string[]) => {
  if (!paths.length) return
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
    win.webContents.send('overlay-themes:open-request', paths)
  } else {
    pendingThemeOpens.push(...paths)
  }
}
app.on('open-file', (event, filePath) => {
  if (!filePath.toLowerCase().endsWith('.ktheme')) return
  event.preventDefault()
  requestThemeOpen([filePath])
})

const normalizeThemeType = (value: unknown) => (value === 'lyrics' || value === 'setlist' ? value : undefined)

// Statistics (only if allowed): one count per theme file imported or export saved, with whether it worked. Never names or contents.
const trackThemeImports = <T extends { ok: boolean }>(results: T[]): T[] => {
  for (const result of results) void trackAnalytics({ type: 'Feature.OverlayThemeShared', action: 'import', result: result.ok ? 'success' : 'failure' })
  return results
}
const trackThemeExport = async (write: Promise<string[]>): Promise<string[]> => {
  try {
    const saved = await write
    void trackAnalytics({ type: 'Feature.OverlayThemeShared', action: 'export', result: 'success' })
    return saved
  } catch (err) {
    void trackAnalytics({ type: 'Feature.OverlayThemeShared', action: 'export', result: 'failure' })
    throw err
  }
}

ipcMain.handle('overlay-themes:list', async () => getOverlayThemeStore().list())

ipcMain.handle('overlay-themes:get-version', async (_event, id: string, version: string) => getOverlayThemeStore().getVersion(id, version))

ipcMain.handle('overlay-themes:pick-and-import', async (_event, expectedType?: 'lyrics' | 'setlist') => {
  const browserWindow = BrowserWindow.getFocusedWindow() ?? win
  const options = {
    properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[],
    filters: [{ name: 'KHelper Theme', extensions: ['ktheme'] }],
  }
  const result = browserWindow ? await dialog.showOpenDialog(browserWindow, options) : await dialog.showOpenDialog(options)
  if (result.canceled || !result.filePaths.length) return null
  const store = getOverlayThemeStore()
  return trackThemeImports(await Promise.all(result.filePaths.map((filePath) => store.importFile(filePath, normalizeThemeType(expectedType)))))
})

ipcMain.handle('overlay-themes:import-paths', async (_event, paths: unknown, expectedType?: 'lyrics' | 'setlist') => {
  if (!Array.isArray(paths)) return []
  const store = getOverlayThemeStore()
  const themePaths = findThemePathsInArgs(paths.filter((item): item is string => typeof item === 'string'))
  return trackThemeImports(await Promise.all(themePaths.map((filePath) => store.importFile(filePath, normalizeThemeType(expectedType)))))
})

ipcMain.handle('overlay-themes:remove', async (_event, id: string) => getOverlayThemeStore().remove(id))

ipcMain.handle('overlay-themes:export', async (_event, requests: ThemeExportRequest[]) => {
  if (!Array.isArray(requests) || !requests.length) return null
  const browserWindow = BrowserWindow.getFocusedWindow() ?? win
  if (requests.length === 1) {
    const options = {
      defaultPath: `${sanitizeFileName(requests[0].fileName)}.ktheme`,
      filters: [{ name: 'KHelper Theme', extensions: ['ktheme'] }],
    }
    const result = browserWindow ? await dialog.showSaveDialog(browserWindow, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    return trackThemeExport(getOverlayThemeStore().writeExports(requests, null, result.filePath))
  }
  const options = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
  const result = browserWindow ? await dialog.showOpenDialog(browserWindow, options) : await dialog.showOpenDialog(options)
  if (result.canceled || !result.filePaths.length) return null
  return trackThemeExport(getOverlayThemeStore().writeExports(requests, result.filePaths[0], null))
})

ipcMain.handle('overlay-themes:take-pending-opens', () => pendingThemeOpens.splice(0))

migrationManager.subscribe((progress) => {
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed()) {
      w.webContents.send('storage:migration-progress', progress)
    }
  })
})

ipcMain.handle('jobs:queue-separation', async (_event, songId: string, quality?: 'high' | 'normal' | 'fast') => {
  return queueSeparationJob(songId, quality)
})

ipcMain.handle('jobs:get-all', async () => {
  return getAllJobs()
})

ipcMain.handle('jobs:cancel', async (_event, jobId: string) => {
  return cancelSeparationJob(jobId)
})

ipcMain.handle('jobs:retry', async (_event, jobId: string) => {
  return retrySeparationJob(jobId)
})

ipcMain.handle('jobs:remove', async (_event, jobId: string) => {
  return removeSeparationJob(jobId)
})

/* ── Separation Environment IPC ────────────────────────────── */

ipcMain.handle('separationEnv:get-status', async () => {
  return separationEnvManager.getStatus()
})

ipcMain.handle('separationEnv:get-gpu-info', async () => {
  return detectGpuHardware()
})

ipcMain.handle('separationEnv:start-install', async (_event, mode: 'gpu' | 'cpu', customTargetDir?: string) => {
  return separationEnvManager.startInstallation(mode, customTargetDir)
})

ipcMain.handle('separationEnv:cancel-install', async () => {
  separationEnvManager.cancelInstallation()
})

ipcMain.handle('separationEnv:get-disk-usage', async () => {
  return separationEnvManager.getDiskUsage()
})

ipcMain.handle('separationEnv:uninstall', async () => {
  return separationEnvManager.uninstallEnvironment()
})

ipcMain.handle('separationEnv:pick-folder', async () => {
  if (!win) return null
  const result = await dialog.showOpenDialog(win, {
    title: '選擇 AI 分離引擎儲存目錄',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
})

ipcMain.handle('separationEnv:get-storage-info', async () => {
  return separationEnvManager.getStorageInfo()
})

ipcMain.handle('separationEnv:preflight-target', async (_event, targetPath: string, options?: { forMigration?: boolean }) => {
  return separationEnvManager.preflightTargetFolder(targetPath, options)
})

ipcMain.handle('separationEnv:start-migration', async (_event, targetPath: string) => {
  return separationEnvManager.startMigration(targetPath)
})

ipcMain.handle('separationEnv:cancel-migration', async () => {
  separationEnvManager.cancelMigration()
})

ipcMain.handle('separationEnv:switch-mode', async (_event, mode: 'gpu' | 'cpu') => {
  return separationEnvManager.switchEngineMode(mode)
})

ipcMain.handle('separationEnv:rescan-folder', async (_event, targetPath?: string) => {
  return separationEnvManager.rescanFolder(targetPath)
})

separationEnvManager.subscribeProgress((progress) => {
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed()) {
      w.webContents.send('separationEnv:progress', progress)
    }
  })
})

separationEnvManager.subscribeMigration((progress) => {
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed()) {
      w.webContents.send('separationEnv:migration-progress', progress)
    }
  })
})

const broadcastLyricsUpdated = (songId: string) => {
  const payload = { type: 'lyrics-updated', songId }
  overlayTransport.broadcast(payload)
  BrowserWindow.getAllWindows().forEach((browserWindow) => {
    if (!browserWindow.isDestroyed()) {
      browserWindow.webContents.send('overlay:update', payload)
      browserWindow.webContents.send('lyrics:updated', { songId })
    }
  })
}

/* ── Lyrics auto-align (Smart Lyrics, Beta) IPC ───────────── */

ipcMain.handle('lyricsAlign:get-setup-status', async () => lyricsAlignSetup.getStatus())
ipcMain.handle('lyricsAlign:install', async () => {
  try {
    await lyricsAlignSetup.install()
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: (error as { reason?: string }).reason ?? 'unknown' }
  }
})
ipcMain.handle('lyricsAlign:cancel-install', async () => lyricsAlignSetup.cancel())
ipcMain.handle('lyricsAlign:remove', async () => lyricsAlignSetup.remove())
ipcMain.handle('lyricsAlign:set-device', async (_event, device: LyricsAlignDevice) => {
  const settings = await loadSettings()
  await saveSettings({ ...settings, lyricsAlign: { ...settings.lyricsAlign, device: device === 'cpu' ? 'cpu' : 'auto' } })
  return lyricsAlignSetup.getStatus()
})
ipcMain.handle('lyricsAlign:get-jobs', async () => {
  await lyricsAlignJobs.init()
  return lyricsAlignJobs.getAll()
})
ipcMain.handle('lyricsAlign:queue', async (_event, songId: string, mode: LyricsAlignMode, options?: LyricsAlignOptions) => lyricsAlignJobs.queue(songId, mode, options))
ipcMain.handle('lyricsAlign:cancel', async (_event, jobId: string) => lyricsAlignJobs.cancel(jobId))
ipcMain.handle('lyricsAlign:retry', async (_event, jobId: string) => lyricsAlignJobs.retry(jobId))
ipcMain.handle('lyricsAlign:dismiss', async (_event, jobId: string) => lyricsAlignJobs.dismiss(jobId))
ipcMain.handle('lyricsAlign:set-editor-song', async (_event, songId: string | null) => lyricsAlignJobs.setEditorSong(songId))
ipcMain.handle('lyricsAlign:read-sidecar', async (_event, songId: string) => readLyricsAlignSidecar(songId))
ipcMain.handle('lyricsAlign:save-marks', async (_event, songId: string, marks: LyricsAlignSidecar['marks']) => {
  await saveLyricsAlignMarks(songId, marks)
  await broadcastSongMeta(songId)
})

const broadcastAll = (channel: string, payload: unknown) => {
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed()) w.webContents.send(channel, payload)
  })
}
// The song lists read the Smart Lyrics summary (and lyrics status) from meta.json.
const broadcastSongMeta = async (songId: string) => {
  const meta = await getSongMeta(songId)
  if (meta) broadcastAll('library:song-updated', meta)
}
lyricsAlignSetup.subscribe((progress) => broadcastAll('lyricsAlign:setup-progress', progress))
const writtenLyricsAlignJobs = new Set<string>()
const finishedLyricsAlignJobs = new Set<string>()
const foundLyricsAlignJobs = new Set<string>()
const lyricsAlignWatchFrom = new Date().toISOString()
lyricsAlignJobs.subscribe((jobs) => {
  broadcastAll('lyricsAlign:jobs', jobs)
  for (const job of jobs) {
    if (job.status === 'done' && job.updatedAt >= lyricsAlignWatchFrom && !finishedLyricsAlignJobs.has(job.id)) {
      finishedLyricsAlignJobs.add(job.id)
      void broadcastSongMeta(job.songId)
    }
    // Lyrics the find step saved refresh the song wherever it is shown.
    if (job.findDone && !job.found && job.updatedAt >= lyricsAlignWatchFrom && !foundLyricsAlignJobs.has(job.id)) {
      foundLyricsAlignJobs.add(job.id)
      broadcastLyricsUpdated(job.songId)
      void broadcastSongMeta(job.songId)
    }
    // A run that wrote the LRC refreshes the lyrics wherever they are shown.
    if (job.outcome === 'written' && !writtenLyricsAlignJobs.has(job.id)) {
      writtenLyricsAlignJobs.add(job.id)
      broadcastLyricsUpdated(job.songId)
    }
  }
})

ipcMain.handle('lyrics:read-raw', async (_event, songId: string) => {
  return readRawLyrics(songId)
})

ipcMain.handle('lyrics:read-synced', async (_event, songId: string) => {
  return readSyncedLyrics(songId)
})

ipcMain.handle('lyrics:write-raw', async (_event, payload: { songId: string; content: string }) => {
  const result = await writeRawLyrics(payload.songId, payload.content)
  broadcastLyricsUpdated(payload.songId)
  return result
})

ipcMain.handle('lyrics:write-synced', async (_event, payload: { songId: string; content: string }) => {
  const result = await writeSyncedLyrics(payload.songId, payload.content)
  broadcastLyricsUpdated(payload.songId)
  return result
})

ipcMain.handle('lyrics:read-pronunciation', async (_event, songId: string) => {
  return readPronunciationOverrides(songId)
})

ipcMain.handle('lyrics:write-pronunciation', async (_event, payload: {
  songId: string
  overrides: import('../shared/songTypes').SongPronunciationOverrides
}) => {
  const result = await writePronunciationOverrides(payload.songId, payload.overrides)
  broadcastLyricsUpdated(payload.songId)
  return result
})

ipcMain.handle('lyrics:enrich', async (_event, lines: string[], lang?: LyricLanguage, songId?: string) => {
  return enrichLyrics(lines, lang, songId)
})

ipcMain.handle('queue:save', async (_event, payload: { songIds: string[]; currentIndex: number } | string[]) => {
  return saveQueue(payload)
})

ipcMain.handle('queue:load', async () => {
  return loadQueue()
})

ipcMain.handle('userData:save-favorites', async (_event, songIds: string[]) => {
  return saveFavorites(songIds)
})

ipcMain.handle('userData:load-favorites', async () => {
  return loadFavorites()
})

ipcMain.handle('userData:save-history', async (_event, songIds: string[]) => {
  return saveHistory(songIds)
})

ipcMain.handle('userData:load-history', async () => {
  return loadHistory()
})

ipcMain.handle('userData:save-playlists', async (_event, playlists: any[]) => {
  return savePlaylists(playlists)
})

ipcMain.handle('userData:load-playlists', async () => {
  return loadPlaylists()
})

ipcMain.handle('userData:save-settings', async (_event, settings: any) => {
  await saveSettings(settings)
  setElectronLanguage(settings?.language)
  updateTrayMenu()
  applyHotkeysFromSettings(settings?.hotkeys)
  if (settings?.overlayTemplates) {
    const overlayTemplates = mergeOverlayTemplatesConfig(settings.overlayTemplates, settings.lyricStyles)
    const payload = { type: 'overlay-template-config', overlayTemplates, overlaySeason: settings.overlaySeason, language: getElectronLanguage() }
    lastOverlayTemplateConfig = payload
    overlayTransport.broadcast(payload)
  }
})

ipcMain.handle('userData:load-settings', async () => {
  return loadSettings()
})

ipcMain.handle('userData:load-settings-with-meta', async () => {
  return loadSettingsWithMeta()
})

ipcMain.handle('hotkeys:get-status', async () => {
  return getHotkeyRegistrationStatus()
})

ipcMain.on('jobs:subscribe', async (event, subscriptionId: string) => {
  const wc = event.sender
  const disposer = subscribeJobUpdates((jobs) => wc.send('jobs:updated', jobs))

  let disposers = jobSubscriptions.get(wc.id)
  if (!disposers) {
    disposers = new Map()
    jobSubscriptions.set(wc.id, disposers)
    wc.once('destroyed', () => {
      disposers?.forEach((fn) => fn())
      jobSubscriptions.delete(wc.id)
    })
  }
  disposers.set(subscriptionId, disposer)
})

ipcMain.on('jobs:unsubscribe', (event, subscriptionId: string) => {
  const disposers = jobSubscriptions.get(event.sender.id)
  if (!disposers) return
  if (subscriptionId) {
    const fn = disposers.get(subscriptionId)
    fn?.()
    disposers.delete(subscriptionId)
  } else {
    disposers.forEach((fn) => fn())
    disposers.clear()
  }
})

// Helper to ensure download manager is initialized and hooked
function getDownloadManager() {
  // Ensure hook is set (idempotent assignment)
  downloadManager.onLibraryChanged = () => {
    BrowserWindow.getAllWindows().forEach(w => {
      w.webContents.send('library:changed')
    })
  }
  return downloadManager
}

ipcMain.handle('downloads:validate', async (_event, url: string) => {
  const dm = getDownloadManager()
  return dm.validateUrl(url)
})

ipcMain.handle('downloads:queue', async (_event, url: string, quality: 'best' | 'high' | 'normal', title?: string, artist?: string, type?: import('../shared/songTypes').SongType, lyricsText?: string, lyricsLrc?: string, analyticsTarget?: 'original' | 'instrumental' | 'custom', bgmPlaylistId?: string) => {
  const dm = getDownloadManager()
  return dm.queueJob(url, quality, title, artist, type, lyricsText, lyricsLrc, analyticsTarget, bgmPlaylistId)
})

ipcMain.handle('downloads:get-all', async () => {
  const dm = getDownloadManager()
  return dm.getAll()
})

ipcMain.handle('downloads:remove', async (_event, id: string) => {
  const dm = getDownloadManager()
  dm.removeJob(id)
})

ipcMain.handle('youtube:search', async (_event, query: string) => {
  return searchYouTube(query)
})

ipcMain.handle('youtube:search-more', async () => {
  return searchYouTubeMore()
})

ipcMain.handle('youtube:get-stream-url', async (_event, videoId: string) => {
  return getYouTubeStreamUrl(videoId)
})

ipcMain.handle('youtube:get-suggestions', async (_event, query: string) => {
  return getYouTubeSuggestions(query)
})

ipcMain.on('downloads:subscribe', async (event, subscriptionId: string) => {
  const dm = getDownloadManager()
  const wc = event.sender
  const disposer = dm.subscribe((jobs) => wc.send('downloads:updated', jobs))

  let disposers = downloadSubscriptions.get(wc.id)
  if (!disposers) {
    disposers = new Map()
    downloadSubscriptions.set(wc.id, disposers)
    wc.once('destroyed', () => {
      disposers?.forEach((fn) => fn())
      downloadSubscriptions.delete(wc.id)
    })
  }
  disposers.set(subscriptionId, disposer)
})

ipcMain.on('downloads:unsubscribe', (event, subscriptionId: string) => {
  const disposers = downloadSubscriptions.get(event.sender.id)
  if (!disposers) return
  if (subscriptionId) {
    const fn = disposers.get(subscriptionId)
    fn?.()
    disposers.delete(subscriptionId)
  } else {
    disposers.forEach((fn) => fn())
    disposers.clear()
  }
})

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine, _workingDirectory) => {
    // Someone tried to run a second instance, we should focus our window.
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
    // Double-clicking a .ktheme while the app runs opens it here.
    requestThemeOpen(findThemePathsInArgs(commandLine.slice(1)))
  })

  app.whenReady().then(async () => {
    // Preserve User Data path before changing App Name for display
    const userDataPath = app.getPath('userData')
    app.setName('KHelper V3')
    app.setPath('userData', userDataPath)

    console.log('[App] userData path:', app.getPath('userData'))

    registerAnalyticsIpc()

    // Initialize Updater
    registerUpdaterLifecycleHooks({
      prepareForInstall: async () => {
        isQuitting = true
        cleanupUpdaterOnQuit()
        await flushPendingUserDataWrites().catch(() => {})
        vocalRangeAutoQueue.destroy()
        killActiveSeparation()

        lyricsAlignSetup.cancel()

        lyricsAlignJobs.killActive()
        separationEnvManager.cancelInstallation()
        unregisterGlobalHotkeys()
        stopOverlayServer()
        if (miniWin && !miniWin.isDestroyed()) {
          miniWin.destroy()
          miniWin = null
        }
        if (tray) {
          tray.destroy()
          tray = null
        }
      },
      setMainWindowVisible: (visible: boolean) => {
        if (!win || win.isDestroyed()) return
        if (visible) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        } else {
          win.hide()
          if (miniWin && !miniWin.isDestroyed() && miniWin.isVisible()) {
            miniWin.hide()
          }
        }
      },
    })

    await initUpdater()

    // Initialize Tray
    createTray()

    // Subscribe to Updater Status for Tray Menu
    onStatusChange((status) => {
      updateTrayMenu(status.status)
    })

    // Lazy load this too if needed, or just remove if not critical
    // console.log('[Library] base songs dir:', getSongsBaseDir()) 
    const settings = await loadSettings()
    setElectronLanguage(settings.language)
    setCustomSongsDir(settings.customSongsPath)
    await separationEnvManager.initFromSettings().catch(() => {})
    updateTrayMenu()
    applyHotkeysFromSettings(settings.hotkeys)
    await initializeAnalytics()
    const smartLyricsEngine = await lyricsAlignSetup.getInstalledVariant().catch(() => 'not_installed' as const)
    const separationEngine = settings.separationEngine?.installedAt
      ? settings.separationEngine.mode
      : 'not_installed' as const
    const appearance = normalizeAppearance((settings as { appearance?: unknown }).appearance)
    const launchedAt = new Date()
    await trackAnalytics({
      type: 'App.Launched',
      separationEngine,
      smartLyricsEngine,
      bgmMode: settings.bgm?.mode ?? 'auto',
      loudnessEnabled: settings.volumeNormalization !== false,
      vocalRangeConfigured: Boolean(
        settings.vocalRange
        && typeof settings.vocalRange.lowestMidi === 'number'
        && typeof settings.vocalRange.highestMidi === 'number'
      ),
      vocalRangeAutoShow: settings.vocalRangeAutoShow !== false,
      customStorageUsed: Boolean(
        settings.customSongsPath
        || settings.separationEngine?.customRuntimePath
        || settings.customRuntimePath
      ),
      skin: appearance.skin,
      motion: appearance.motion,
      // Christmas flags only during the season, so off-season launches don't count as "off".
      ...(christmasSeason(launchedAt) ? {
        christmasLookOn: seasonLookOn(launchedAt, appearance.seasonOff)?.id === 'christmas',
        christmasOverlayEffectsOn: normalizeOverlaySeason(settings.overlaySeason).christmas?.on === true,
      } : {}),
    })

    startOverlayServer()
    createWindow()
    startVocalRangeAutoQueue()
  })
}

// State cache for new clients
// Moved from bottom of file to here for scope access in server
let lastPlaybackInfo: any = null;
let lastSetlistInfo: any = null;
let lastStyle: any = null;
let lastPreferences: any = null;
let lastOverlayTemplateConfig: OverlayTransportPayload | null = null;

const getCachedOverlayPayloads = (): OverlayTransportPayload[] => [
  lastOverlayTemplateConfig,
  lastStyle ? { type: 'style', style: lastStyle } : null,
  lastPreferences ? { type: 'preference', prefs: lastPreferences } : null,
  lastPlaybackInfo,
  lastSetlistInfo,
].filter((payload): payload is OverlayTransportPayload => Boolean(payload))

const overlayTransport = new OverlayTransport(getCachedOverlayPayloads)
ipcMain.handle('overlay:client-count', () => {
  const counts = overlayTransport.getClientCounts()
  return counts.sse + counts.websocket
})

const OVERLAY_PORT = 10001

const server = http.createServer((req, res) => {
  if (!isAllowedOverlayHost(req.headers.host, OVERLAY_PORT)) {
    res.writeHead(403)
    res.end('Forbidden host')
    return
  }

  // Only the Vite dev server reads overlay data cross-origin; OBS pages are same-origin.
  const corsOrigin = getAllowedCorsOrigin(req.headers.origin, process.env.VITE_DEV_SERVER_URL)
  if (corsOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin)
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Vary', 'Origin')
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  // Parse URL to ignore query parameters in routing
  const urlObj = new URL(req.url || '/', `http://localhost:${OVERLAY_PORT}`)
  const pathname = urlObj.pathname

  // Logging for debug
  const isAsset = pathname.startsWith('/assets/');
  if (isAsset || pathname.startsWith('/obs/')) {
    console.log(`[OverlayServer] Request: ${pathname} (Original: ${req.url})`);
  }

  if (pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    })

    // Keep connection alive
    const keepAlive = setInterval(() => {
      res.write(': keep-alive\n\n')
    }, 15000)

    const dispose = overlayTransport.addSseClient(res)

    req.on('close', () => {
      clearInterval(keepAlive)
      dispose()
    })
    return
  }

  // A design's own images, videos and fonts. Ids are content hashes, checked before any file access.
  if (pathname.startsWith('/obs-assets/')) {
    const id = pathname.slice('/obs-assets/'.length)
    getOverlayAssetStore().read(id).then((bytes) => {
      if (!bytes) {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      res.writeHead(200, {
        'Content-Type': assetContentType(id),
        'Cache-Control': 'public, max-age=31536000, immutable',
        // The app window shows the same files in its previews; fonts need this to load there.
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(Buffer.from(bytes))
    }).catch(() => {
      res.writeHead(500)
      res.end()
    })
    return
  }

  if (pathname.startsWith('/lyrics')) {
    // ... (keep existing Lyrics logic)
    const songId = urlObj.searchParams.get('id')

    if (!songId) {
      res.writeHead(400)
      res.end('Missing songId')
      return
    }

    Promise.all([
      readSyncedLyrics(songId),
      readRawLyrics(songId)
    ]).then(async ([synced, raw]) => {
      let enriched = null;
      const parsedLines = synced?.content
        ? parseLrc(synced.content)
        : raw?.content
          ? linesFromRawText(raw.content)
          : [];
      const content = parsedLines.map((line) => line.text).join('\n');

      // CJK detection (Japanese, Korean, Chinese)
      const detectedLang = detectLyricLanguage(content);

      if (detectedLang !== 'none') {
        try {
          const compactLines = compactLyricLinesForEnrichment(parsedLines);

          if (compactLines.texts.length > 0) {
            enriched = alignEnrichedLyricLines(parsedLines, await enrichLyrics(compactLines.texts, detectedLang, songId));
          }
        } catch (e) {
          console.error('[OverlayServer] Enrichment failed', e);
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        synced: synced?.content || null,
        raw: raw?.content || null,
        enriched
      }))
    }).catch(err => {
      console.error('[OverlayServer] Failed to read lyrics', err)
      res.writeHead(500)
      res.end('Internal Server Error')
    })
    return
  }

  if (pathname === '/overlay-config') {
    const kind = urlObj.searchParams.get('kind') === 'setlist' ? 'setlist' : 'lyrics'
    const designId = urlObj.searchParams.get('design')

    loadSettings().then((settings) => {
      const overlayTemplates = mergeOverlayTemplatesConfig(settings.overlayTemplates, settings.lyricStyles)
      const resolution = resolveOverlayDesign(overlayTemplates, kind, designId)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        type: 'overlay-template-config',
        ...resolution,
        overlaySeason: settings.overlaySeason,
        language: settings.language,
      }))
    }).catch((err) => {
      console.error('[OverlayServer] Failed to read overlay config', err)
      res.writeHead(500)
      res.end('Internal Server Error')
    })
    return
  }

  if (pathname === '/song-thumbnail') {
    const songId = urlObj.searchParams.get('id')
    if (!songId) {
      res.writeHead(400)
      res.end('Missing songId')
      return
    }

    loadAllSongs().then((songs) => {
      const song = songs.find((candidate) => candidate.id === songId)
      const thumbnailPath = song?.thumbnail_path
      const baseDir = getSongsBaseDir()
      if (!thumbnailPath || !path.resolve(thumbnailPath).startsWith(path.resolve(baseDir)) || !fs.existsSync(thumbnailPath)) {
        res.writeHead(404)
        res.end('Thumbnail not found')
        return
      }

      const ext = path.extname(thumbnailPath).toLowerCase()
      const contentType = ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/jpeg'
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=300' })
      fs.createReadStream(thumbnailPath).pipe(res)
    }).catch((err) => {
      console.error('[OverlayServer] Failed to serve thumbnail', err)
      res.writeHead(500)
      res.end('Internal Server Error')
    })
    return
  }

  if (pathname === '/batch-metadata' && req.method === 'POST') {
    // ... (keep existing Metadata logic)
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
      try {
        const { ids } = JSON.parse(body);
        if (!Array.isArray(ids)) {
          res.writeHead(400);
          res.end('Invalid IDs');
          return;
        }

        const allSongs = await loadAllSongs();
        const map = new Map(allSongs.map(s => [s.id, s]));

        const results = ids.map(id => {
          const s = map.get(id);
          if (!s) return null;
          const localThumbnail = s.thumbnail_path ? `/song-thumbnail?id=${encodeURIComponent(s.id)}` : undefined;
          return {
            id: s.id,
            title: s.title,
            artist: s.artist,
            type: s.type,
            source: s.source.kind,
            duration: s.duration,
            thumbnailUrl: localThumbnail ?? s.thumbnailUrl,
          };
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(results));
      } catch (e) {
        console.error('[OverlayServer] Failed to fetch metadata', e);
        res.writeHead(500);
        res.end('Server Error');
      }
    });
    return;
  }

  // If in Dev mode, redirect to Vite server for the overlay page
  if (process.env.VITE_DEV_SERVER_URL) {
    // ... (keep existing Dev logic)
    const devUrl = process.env.VITE_DEV_SERVER_URL.endsWith('/')
      ? process.env.VITE_DEV_SERVER_URL
      : `${process.env.VITE_DEV_SERVER_URL}/`;

    console.log('[OverlayServer] Dev Redirect Check:', pathname);

    if (pathname.startsWith('/obs/setlist') || pathname === '/setlist') {
      console.log('[OverlayServer] Redirecting to Setlist');
      const query = urlObj.search ? urlObj.search : '';
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.writeHead(302, { 'Location': `${devUrl}${query}#/setlist` })
      res.end()
      return
    }
    if (pathname === '/' || pathname === '/overlay' || pathname.startsWith('/#/')) {
      console.log('[OverlayServer] Redirecting to Default Overlay');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.writeHead(302, { 'Location': `${devUrl}#/overlay` })
      res.end()
      return
    }
    // Also support readable /lyrics or /obs/lyrics -> redirect to overlay
    if (pathname.startsWith('/lyrics') || pathname.startsWith('/obs/lyrics')) {
      console.log('[OverlayServer] Redirecting to Lyrics');
      const query = urlObj.search ? urlObj.search : '';
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.writeHead(302, { 'Location': `${devUrl}${query}#/overlay` })
      res.end()
      return
    }
  }

  // Only the lyrics and setlist overlays exist; anything else under /obs/ would load the whole app in OBS.
  if (pathname.startsWith('/obs/') && !pathname.includes('/assets/') && !/\.(svg|png|ico)$/.test(pathname) && !pathname.startsWith('/obs/lyrics') && !pathname.startsWith('/obs/setlist')) {
    res.writeHead(404)
    res.end('Unknown overlay')
    return
  }

  // Serve static files for the overlay
  // Handle relative path safely
  let safePath = pathname.startsWith('/') ? pathname.slice(1) : pathname;

  // FIX for relative asset paths when accessing nested routes (e.g. /obs/setlist -> /obs/assets/index.js)
  // If the path contains 'assets/', we force it to be served from the root 'dist/assets/'
  if (pathname.includes('/assets/')) {
    const assetPart = pathname.substring(pathname.indexOf('/assets/')); // "/assets/foo.js"
    safePath = assetPart.startsWith('/') ? assetPart.slice(1) : assetPart; // "assets/foo.js"
  } else if (safePath.endsWith('.svg') || safePath.endsWith('.png') || safePath.endsWith('.ico')) {
    // Also handle root assets like vite.svg referenced relatively
    safePath = path.basename(safePath);
  }

  let filePath = path.join(RENDERER_DIST, safePath === '' ? 'index.html' : safePath);

  // SPA Routing overrides
  if (pathname === '/') {
    filePath = path.join(RENDERER_DIST, 'index.html')
  }
  if (pathname === '/overlay' || pathname === '/obs/setlist' || pathname === '/obs/lyrics' || pathname === '/lyrics') {
    filePath = path.join(RENDERER_DIST, 'overlay.html')
  }

  if (isAsset || pathname.includes('/assets/')) {
    // console.log(`[OverlayServer] Serving Asset: ${pathname} -> ${filePath}`);
    if (!fs.existsSync(filePath)) {
      console.error(`[OverlayServer] Asset NOT FOUND: ${filePath} (Base: ${RENDERER_DIST})`);
    }
  }

  const extname = path.extname(filePath)
  let contentType = 'text/html'
  switch (extname) {
    case '.js':
      contentType = 'text/javascript'
      break
    case '.css':
      contentType = 'text/css'
      break
    case '.json':
      contentType = 'application/json'
      break
    case '.png':
      contentType = 'image/png'
      break
    case '.jpg':
      contentType = 'image/jpg'
      break
    case '.svg':
      contentType = 'image/svg+xml'
      break
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        // Fallback to index.html for SPA routing
        // Only warn if it looked like an asset
        if (filePath.includes('assets') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
          console.warn(`[OverlayServer] Asset fallback triggered for ${pathname} (Resolved: ${filePath})`);
        }

        fs.readFile(path.join(RENDERER_DIST, 'index.html'), (err2, content2) => {
          if (err2) {
            res.writeHead(500)
            res.end('Error loading index.html')
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': getOverlayContentSecurityPolicy(req.headers.host ?? '') })
            res.end(content2, 'utf-8')
          }
        })
      } else {
        res.writeHead(500)
        res.end(`Server Error: ${err.code}`)
      }
    } else {
      res.writeHead(200, contentType === 'text/html'
        ? { 'Content-Type': contentType, 'Content-Security-Policy': getOverlayContentSecurityPolicy(req.headers.host ?? '') }
        : { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' })
      res.end(content, 'utf-8')
    }
  })
})

server.on('error', (e: any) => {
  overlayServerStarted = false
  if (overlayHeartbeat) {
    clearInterval(overlayHeartbeat)
    overlayHeartbeat = null
  }

  if (e.code === 'EADDRINUSE') {
    console.warn(`[OverlayServer] Port ${OVERLAY_PORT} is already in use. Overlay server might effectively be unavailable or running in another instance.`);
  } else {
    console.error('[OverlayServer] Server error:', e);
  }
});

const webSocketServer = new WebSocketServer({ noServer: true })
let overlayServerStarted = false
let overlayHeartbeat: ReturnType<typeof setInterval> | null = null

type OverlayWebSocket = WebSocket & { isAlive?: boolean }

server.on('upgrade', (req, socket, head) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${OVERLAY_PORT}`)
  if (
    urlObj.pathname !== '/events'
    || !isAllowedOverlayHost(req.headers.host, OVERLAY_PORT)
    || !isAllowedOverlaySocketOrigin(req.headers.origin, req.headers.host, OVERLAY_PORT, process.env.VITE_DEV_SERVER_URL)
  ) {
    socket.destroy()
    return
  }

  webSocketServer.handleUpgrade(req, socket, head, (ws) => {
    webSocketServer.emit('connection', ws, req)
  })
})

webSocketServer.on('connection', (socket) => {
  const ws = socket as OverlayWebSocket
  ws.isAlive = true
  ws.on('pong', () => {
    ws.isAlive = true
  })

  const dispose = overlayTransport.addWebSocketClient(ws)
  ws.on('close', dispose)
  ws.on('error', dispose)
})

function startOverlayHeartbeat() {
  if (overlayHeartbeat) return
  overlayHeartbeat = setInterval(() => {
    webSocketServer.clients.forEach((socket) => {
      const ws = socket as OverlayWebSocket
      if (ws.isAlive === false) {
        overlayTransport.removeWebSocketClient(ws)
        ws.terminate()
        return
      }

      ws.isAlive = false
      ws.ping()
    })
  }, 30000)
}

function startOverlayServer() {
  if (overlayServerStarted) return
  overlayServerStarted = true
  startOverlayHeartbeat()
  server.listen(OVERLAY_PORT, () => {
    console.log(`[OverlayServer] Listening on port ${OVERLAY_PORT}`)
    console.log(`[OverlayServer] Serving from: ${RENDERER_DIST}`)
  })
}

function stopOverlayServer() {
  if (overlayHeartbeat) {
    clearInterval(overlayHeartbeat)
    overlayHeartbeat = null
  }

  webSocketServer.clients.forEach((socket) => {
    const ws = socket as OverlayWebSocket
    overlayTransport.removeWebSocketClient(ws)
    ws.terminate()
  })

  webSocketServer.close()
  if (overlayServerStarted) {
    server.close(() => {
      overlayServerStarted = false
    })
  }
}

app.on('before-quit', () => {
  stopOverlayServer()
});

ipcMain.on('window:open-overlay', () => {
  // Deprecated: We now use the browser source URL
  console.log('[Main] window:open-overlay called but deprecated in favor of OBS URL')
})

ipcMain.on('overlay:update', (_event, payload) => {
  const typedPayload = payload?.type ? payload : { ...payload, type: 'playback' }
  if (typedPayload.type === 'setlist') {
    lastSetlistInfo = typedPayload
  } else {
    lastPlaybackInfo = typedPayload
  }
  overlayTransport.broadcast(typedPayload)
})

ipcMain.on('overlay:style-update', (_event, style) => {
  lastStyle = style;
  overlayTransport.broadcast({ type: 'style', style })
})

ipcMain.on('overlay:preference-update', (_event, prefs) => {
  lastPreferences = prefs;
  overlayTransport.broadcast({ type: 'preference', prefs })
})

const normalizeOverlayScrollPayload = (payload: number | TextOnlyLyricScrollPayload): TextOnlyLyricScrollPayload | null => {
  if (typeof payload === 'number') {
    return Number.isFinite(payload) ? { scrollTop: payload } : null
  }

  if (!payload || typeof payload.scrollTop !== 'number' || !Number.isFinite(payload.scrollTop)) {
    return null
  }

  const normalized: TextOnlyLyricScrollPayload = { scrollTop: payload.scrollTop }
  if (
    typeof payload.anchorLineIndex === 'number'
    && Number.isInteger(payload.anchorLineIndex)
    && payload.anchorLineIndex >= 0
    && typeof payload.anchorRatio === 'number'
    && Number.isFinite(payload.anchorRatio)
  ) {
    normalized.anchorLineIndex = payload.anchorLineIndex
    normalized.anchorRatio = Math.min(1, Math.max(0, payload.anchorRatio))
  }

  return normalized
}

ipcMain.on('overlay:scroll-update', (_event, scrollUpdate: number | TextOnlyLyricScrollPayload) => {
  // Broadcast scroll update (no need to cache strictly, but good for immediate sync if we wanted)
  // For scrolling, we just broadcast.
  const normalized = normalizeOverlayScrollPayload(scrollUpdate)
  if (!normalized) return

  const payload = { type: 'scroll', ...normalized }
  overlayTransport.broadcast(payload)
  BrowserWindow.getAllWindows().forEach((browserWindow) => {
    if (!browserWindow.isDestroyed()) {
      browserWindow.webContents.send('overlay:scroll-update', normalized)
    }
  })
})
