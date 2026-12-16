import { ipcRenderer, contextBridge, webUtils, type IpcRendererEvent } from 'electron'
import type { SongMeta, SongType, DownloadJob, StorageInfo, StoragePreflightResult, MigrationProgress } from '../shared/songTypes'
import type {
  SeparationJob,
  SeparationEnvStatus,
  SeparationInstallProgress,
  SeparationEngineMode,
  GpuDeviceInfo,
  SeparationStorageInfo,
  SeparationMigrationProgress,
} from '../shared/separationTypes'
import type {
  LyricsAlignDevice, LyricsAlignJob, LyricsAlignMode, LyricsAlignOptions, LyricsAlignSetupFailure, LyricsAlignSetupProgress, LyricsAlignSetupStatus, LyricsAlignSidecar,
} from '../shared/lyricsAlignTypes'
import type { HotkeyAction, HotkeyRegistrationStatus } from '../shared/hotkeys'
import type {
  LyricsOverlayDesign,
  OverlayKind,
  OverlayPlaybackMode,
  OverlayTemplatesConfig,
  SetlistOverlayDesign,
} from '../shared/overlayTemplates'
import type { SupportedLanguage } from '../shared/i18n'
import type { AnalyticsConsent, AnalyticsEvent, AnalyticsSettings } from '../shared/analytics'
import type { TextOnlyLyricScrollPayload } from '../shared/lyricsScrollSync'

type OverlayUpdatePayload = {
  type?: string
  songId?: string
  currentTime?: number
  isPlaying?: boolean
  queue?: string[]
  currentIndex?: number
  isStreamWaiting?: boolean
  playbackMode?: OverlayPlaybackMode
  language?: SupportedLanguage
  kind?: OverlayKind
  designId?: string
  design?: LyricsOverlayDesign | SetlistOverlayDesign
  overlayTemplates?: OverlayTemplatesConfig
  scrollTop?: number
  anchorLineIndex?: number
  anchorRatio?: number
}

type OverlayScrollUpdatePayload = number | TextOnlyLyricScrollPayload

// --------- Expose some API to the Renderer process ---------
contextBridge.exposeInMainWorld('ipcRenderer', {
  on(channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void) {
    const subscription = (event: IpcRendererEvent, ...args: any[]) => listener(event, ...args)
    ipcRenderer.on(channel, subscription)
    return () => {
      ipcRenderer.off(channel, subscription)
    }
  },
  off(channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void) {
    ipcRenderer.off(channel, listener)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },

  // You can expose other APTs you need here.
  // ...
})

contextBridge.exposeInMainWorld('api', {
  openAudioFileDialog: () => ipcRenderer.invoke('dialog:open-audio-file'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  openOverlayWindow: () => ipcRenderer.send('window:open-overlay'),
  sendOverlayUpdate: (payload: OverlayUpdatePayload) => ipcRenderer.send('overlay:update', payload),
  subscribeOverlayUpdates: (callback: (payload: OverlayUpdatePayload) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload)
    ipcRenderer.on('overlay:update', listener)
    return () => ipcRenderer.off('overlay:update', listener)
  },
  sendOverlayStyleUpdate: (style: any) => ipcRenderer.send('overlay:style-update', style),
  subscribeOverlayStyleUpdates: (callback: (style: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, style: any) => callback(style)
    ipcRenderer.on('overlay:style-update', listener)
    return () => ipcRenderer.off('overlay:style-update', listener)
  },
  sendOverlayPreferenceUpdate: (prefs: any) => ipcRenderer.send('overlay:preference-update', prefs),
  subscribeOverlayPreferenceUpdates: (callback: (prefs: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, prefs: any) => callback(prefs)
    ipcRenderer.on('overlay:preference-update', listener)
    return () => ipcRenderer.off('overlay:preference-update', listener)
  },
  sendOverlayScrollUpdate: (payload: OverlayScrollUpdatePayload) => ipcRenderer.send('overlay:scroll-update', payload),
  subscribeOverlayScrollUpdates: (callback: (payload: OverlayScrollUpdatePayload) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: OverlayScrollUpdatePayload) => callback(payload)
    ipcRenderer.on('overlay:scroll-update', listener)
    return () => ipcRenderer.off('overlay:scroll-update', listener)
  },
})

contextBridge.exposeInMainWorld('khelper', {
  dialogs: {
    pickAudioFile: () => ipcRenderer.invoke('dialog:open-audio-file'),
  },
  overlayAssets: {
    pick: (kinds: ('image' | 'video' | 'font')[]) => ipcRenderer.invoke('overlay-assets:pick', kinds),
  },
  // Overlay pages (OBS, phone) connected to the overlay server right now.
  overlayClientCount: (): Promise<number> => ipcRenderer.invoke('overlay:client-count'),
  overlayThemes: {
    list: () => ipcRenderer.invoke('overlay-themes:list'),
    getVersion: (id: string, version: string) => ipcRenderer.invoke('overlay-themes:get-version', id, version),
    pickAndImport: (expectedType?: 'lyrics' | 'setlist') => ipcRenderer.invoke('overlay-themes:pick-and-import', expectedType),
    importFiles: (files: File[], expectedType?: 'lyrics' | 'setlist') => ipcRenderer.invoke('overlay-themes:import-paths', files.map((file) => webUtils.getPathForFile(file) || ''), expectedType),
    remove: (id: string) => ipcRenderer.invoke('overlay-themes:remove', id),
    exportThemes: (requests: { fileName: string; manifest: unknown; filesFrom?: { id: string; version: string } }[]) => ipcRenderer.invoke('overlay-themes:export', requests),
    takePendingOpens: (): Promise<string[]> => ipcRenderer.invoke('overlay-themes:take-pending-opens'),
    importPaths: (paths: string[], expectedType?: 'lyrics' | 'setlist') => ipcRenderer.invoke('overlay-themes:import-paths', paths, expectedType),
    subscribeOpenRequests: (callback: (paths: string[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, paths: string[]) => callback(paths)
      ipcRenderer.on('overlay-themes:open-request', listener)
      return () => ipcRenderer.off('overlay-themes:open-request', listener)
    },
  },
  songLibrary: {
    addLocalSong: (payload: {
      sourcePath: string
      title: string
      artist?: string
      type: SongType
      lyricsText?: string
      lyricsLrc?: string
    }): Promise<SongMeta> => ipcRenderer.invoke('library:add-local-song', payload),
    addOnlineSong: (payload: {
      youtubeId: string
      title: string
      artist?: string
      thumbnailUrl?: string
      duration?: number
    }): Promise<SongMeta> => ipcRenderer.invoke('library:add-online-song', payload),
    loadAllSongs: (): Promise<SongMeta[]> => ipcRenderer.invoke('library:load-all'),
    getSongFilePath: (id: string) => ipcRenderer.invoke('library:get-song-file-path', id),
    getOriginalSongFilePath: (id: string) => ipcRenderer.invoke('library:get-original-song-file-path', id),
    getSeparatedSongPaths: (id: string) => ipcRenderer.invoke('library:get-separated-song-paths', id),
    openSongFolder: (id: string) => ipcRenderer.invoke('library:open-song-folder', id),
    getBasePath: (): Promise<string> => ipcRenderer.invoke('library:get-base-path'),
    deleteSong: (id: string): Promise<boolean> => ipcRenderer.invoke('library:delete-song', id),
    updateSong: (id: string, updates: Partial<SongMeta>): Promise<SongMeta | null> =>
      ipcRenderer.invoke('library:update-song', { id, updates }),
    ensureYoutubeThumbnail: (id: string): Promise<SongMeta | null> =>
      ipcRenderer.invoke('library:ensure-youtube-thumbnail', id),
    analyzeVocalRange: (id: string): Promise<SongMeta | null> =>
      ipcRenderer.invoke('library:analyze-vocal-range', id),
    subscribeSongUpdated: (callback: (song: SongMeta) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, song: SongMeta) => callback(song)
      ipcRenderer.on('library:song-updated', listener)
      return () => ipcRenderer.off('library:song-updated', listener)
    },
  },
  storage: {
    getInfo: (): Promise<StorageInfo> => ipcRenderer.invoke('storage:get-info'),
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke('storage:pick-folder'),
    preflight: (targetPath: string): Promise<StoragePreflightResult> =>
      ipcRenderer.invoke('storage:preflight', targetPath),
    startMigration: (targetPath: string, mode: 'move' | 'switch'): Promise<MigrationProgress> =>
      ipcRenderer.invoke('storage:start-migration', { targetPath, mode }),
    cancelMigration: (): Promise<void> => ipcRenderer.invoke('storage:cancel-migration'),
    cleanOldFolder: (oldPath?: string): Promise<{ success: boolean; freedBytes: number; error?: string }> =>
      ipcRenderer.invoke('storage:clean-old-folder', oldPath),
    reload: (cleanupOldPath?: string): Promise<void> =>
      ipcRenderer.invoke('storage:reload', { cleanupOldPath }),
    subscribeProgress: (callback: (progress: MigrationProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: MigrationProgress) => callback(progress)
      ipcRenderer.on('storage:migration-progress', listener)
      return () => ipcRenderer.off('storage:migration-progress', listener)
    },
  },
  jobs: {
    queueSeparationJob: (songId: string, quality?: 'high' | 'normal' | 'fast'): Promise<SeparationJob> =>
      ipcRenderer.invoke('jobs:queue-separation', songId, quality),
    getAllJobs: (): Promise<SeparationJob[]> => ipcRenderer.invoke('jobs:get-all'),
    cancelJob: (jobId: string): Promise<void> => ipcRenderer.invoke('jobs:cancel', jobId),
    retryJob: (jobId: string): Promise<void> => ipcRenderer.invoke('jobs:retry', jobId),
    removeJob: (jobId: string): Promise<void> => ipcRenderer.invoke('jobs:remove', jobId),
    subscribeJobUpdates: (callback: (jobs: SeparationJob[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, jobs: SeparationJob[]) => callback(jobs)
      const subscriptionId = `jobs-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`
      ipcRenderer.send('jobs:subscribe', subscriptionId)
      ipcRenderer.on('jobs:updated', listener)
      return () => {
        ipcRenderer.send('jobs:unsubscribe', subscriptionId)
        ipcRenderer.off('jobs:updated', listener)
      }
    },
  },
  separationEnv: {
    getStatus: (): Promise<SeparationEnvStatus> => ipcRenderer.invoke('separationEnv:get-status'),
    getGpuInfo: (): Promise<GpuDeviceInfo> => ipcRenderer.invoke('separationEnv:get-gpu-info'),
    startInstall: (mode: SeparationEngineMode, customTargetDir?: string): Promise<void> =>
      ipcRenderer.invoke('separationEnv:start-install', mode, customTargetDir),
    cancelInstall: (): Promise<void> => ipcRenderer.invoke('separationEnv:cancel-install'),
    getDiskUsage: (): Promise<number> => ipcRenderer.invoke('separationEnv:get-disk-usage'),
    uninstall: (): Promise<void> => ipcRenderer.invoke('separationEnv:uninstall'),
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke('separationEnv:pick-folder'),
    getStorageInfo: (): Promise<SeparationStorageInfo> => ipcRenderer.invoke('separationEnv:get-storage-info'),
    preflightTarget: (targetPath: string, options?: { forMigration?: boolean }): Promise<{ valid: boolean; freeBytes: number; error?: string }> =>
      ipcRenderer.invoke('separationEnv:preflight-target', targetPath, options),
    startMigration: (targetPath: string): Promise<SeparationMigrationProgress> =>
      ipcRenderer.invoke('separationEnv:start-migration', targetPath),
    cancelMigration: (): Promise<void> => ipcRenderer.invoke('separationEnv:cancel-migration'),
    switchMode: (mode: SeparationEngineMode): Promise<{ success: boolean; mode?: SeparationEngineMode; requiresInstall?: boolean; error?: string }> =>
      ipcRenderer.invoke('separationEnv:switch-mode', mode),
    rescanFolder: (targetPath?: string): Promise<SeparationEnvStatus> =>
      ipcRenderer.invoke('separationEnv:rescan-folder', targetPath),
    subscribeProgress: (callback: (progress: SeparationInstallProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: SeparationInstallProgress) => callback(progress)
      ipcRenderer.on('separationEnv:progress', listener)
      return () => ipcRenderer.off('separationEnv:progress', listener)
    },
    subscribeMigrationProgress: (callback: (progress: SeparationMigrationProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: SeparationMigrationProgress) => callback(progress)
      ipcRenderer.on('separationEnv:migration-progress', listener)
      return () => ipcRenderer.off('separationEnv:migration-progress', listener)
    },
  },
  lyricsAlign: {
    getSetupStatus: (): Promise<LyricsAlignSetupStatus> => ipcRenderer.invoke('lyricsAlign:get-setup-status'),
    install: (): Promise<{ ok: boolean; reason?: LyricsAlignSetupFailure }> => ipcRenderer.invoke('lyricsAlign:install'),
    cancelInstall: (): Promise<void> => ipcRenderer.invoke('lyricsAlign:cancel-install'),
    remove: (): Promise<void> => ipcRenderer.invoke('lyricsAlign:remove'),
    setDevice: (device: LyricsAlignDevice): Promise<LyricsAlignSetupStatus> => ipcRenderer.invoke('lyricsAlign:set-device', device),
    getJobs: (): Promise<LyricsAlignJob[]> => ipcRenderer.invoke('lyricsAlign:get-jobs'),
    queue: (songId: string, mode: LyricsAlignMode, options?: LyricsAlignOptions): Promise<LyricsAlignJob> => ipcRenderer.invoke('lyricsAlign:queue', songId, mode, options),
    cancel: (jobId: string): Promise<void> => ipcRenderer.invoke('lyricsAlign:cancel', jobId),
    retry: (jobId: string): Promise<void> => ipcRenderer.invoke('lyricsAlign:retry', jobId),
    dismiss: (jobId: string): Promise<void> => ipcRenderer.invoke('lyricsAlign:dismiss', jobId),
    setEditorSong: (songId: string | null): Promise<void> => ipcRenderer.invoke('lyricsAlign:set-editor-song', songId),
    readSidecar: (songId: string): Promise<LyricsAlignSidecar | null> => ipcRenderer.invoke('lyricsAlign:read-sidecar', songId),
    saveMarks: (songId: string, marks: LyricsAlignSidecar['marks']): Promise<void> => ipcRenderer.invoke('lyricsAlign:save-marks', songId, marks),
    subscribeSetupProgress: (callback: (progress: LyricsAlignSetupProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: LyricsAlignSetupProgress) => callback(progress)
      ipcRenderer.on('lyricsAlign:setup-progress', listener)
      return () => ipcRenderer.off('lyricsAlign:setup-progress', listener)
    },
    subscribeJobs: (callback: (jobs: LyricsAlignJob[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, jobs: LyricsAlignJob[]) => callback(jobs)
      ipcRenderer.on('lyricsAlign:jobs', listener)
      return () => ipcRenderer.off('lyricsAlign:jobs', listener)
    },
  },
  downloads: {
    validateUrl: (url: string): Promise<{ videoId: string; title: string; duration?: number } | null> =>
      ipcRenderer.invoke('downloads:validate', url),
    queueDownload: (url: string, quality: 'best' | 'high' | 'normal', title?: string, artist?: string, type?: SongType, lyricsText?: string, lyricsLrc?: string, analyticsTarget?: 'original' | 'instrumental' | 'custom', bgmPlaylistId?: string): Promise<DownloadJob> =>
      ipcRenderer.invoke('downloads:queue', url, quality, title, artist, type, lyricsText, lyricsLrc, analyticsTarget, bgmPlaylistId),
    getAllJobs: (): Promise<DownloadJob[]> => ipcRenderer.invoke('downloads:get-all'),
    subscribeUpdates: (callback: (jobs: DownloadJob[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, jobs: DownloadJob[]) => callback(jobs)
      const subscriptionId = `dl-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`
      ipcRenderer.send('downloads:subscribe', subscriptionId)
      ipcRenderer.on('downloads:updated', listener)
      return () => {
        ipcRenderer.send('downloads:unsubscribe', subscriptionId)
        ipcRenderer.off('downloads:updated', listener)
      }
    },
    removeJob: (id: string) => ipcRenderer.invoke('downloads:remove', id)
  },
  youtube: {
    search: (query: string): Promise<any[]> => ipcRenderer.invoke('youtube:search', query),
    searchMore: (): Promise<any[]> => ipcRenderer.invoke('youtube:search-more'),
    getStreamUrl: (videoId: string): Promise<string | null> => ipcRenderer.invoke('youtube:get-stream-url', videoId),
    getSuggestions: (query: string): Promise<string[]> => ipcRenderer.invoke('youtube:get-suggestions', query),
  },
  lyrics: {
    readRawLyrics: (songId: string): Promise<{ path: string; content: string } | null> =>
      ipcRenderer.invoke('lyrics:read-raw', songId),
    readSyncedLyrics: (songId: string): Promise<{ path: string; content: string } | null> =>
      ipcRenderer.invoke('lyrics:read-synced', songId),
    writeRawLyrics: (payload: { songId: string; content: string }): Promise<{ path: string; meta: SongMeta }> =>
      ipcRenderer.invoke('lyrics:write-raw', payload),
    writeSyncedLyrics: (payload: { songId: string; content: string }): Promise<{ path: string; meta: SongMeta }> =>
      ipcRenderer.invoke('lyrics:write-synced', payload),
    readPronunciationOverrides: (songId: string): Promise<import('../shared/songTypes').SongPronunciationOverrides> =>
      ipcRenderer.invoke('lyrics:read-pronunciation', songId),
    writePronunciationOverrides: (payload: {
      songId: string;
      overrides: import('../shared/songTypes').SongPronunciationOverrides;
    }): Promise<import('../shared/songTypes').SongPronunciationOverrides> =>
      ipcRenderer.invoke('lyrics:write-pronunciation', payload),
    enrichLyrics: (
      lines: string[],
      lang?: import('../shared/lyricsLanguage').LyricLanguage,
      songId?: string,
    ): Promise<import('../shared/songTypes').EnrichedLyricLine[]> =>
      ipcRenderer.invoke('lyrics:enrich', lines, lang, songId),
    subscribeLyricsUpdated: (callback: (payload: { songId: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: { songId: string }) => callback(payload)
      ipcRenderer.on('lyrics:updated', listener)
      return () => ipcRenderer.off('lyrics:updated', listener)
    },
  },
  queue: {
    save: (payload: { songIds: string[]; currentIndex: number }): Promise<void> =>
      ipcRenderer.invoke('queue:save', payload),
    load: (): Promise<{ songIds: string[]; currentIndex: number } | null> => ipcRenderer.invoke('queue:load'),
  },
  userData: {
    saveFavorites: (songIds: string[]): Promise<void> => ipcRenderer.invoke('userData:save-favorites', songIds),
    loadFavorites: (): Promise<string[]> => ipcRenderer.invoke('userData:load-favorites'),
    saveHistory: (songIds: string[]): Promise<void> => ipcRenderer.invoke('userData:save-history', songIds),
    loadHistory: (): Promise<string[]> => ipcRenderer.invoke('userData:load-history'),
    savePlaylists: (playlists: any[]): Promise<void> => ipcRenderer.invoke('userData:save-playlists', playlists),
    loadPlaylists: (): Promise<any[]> => ipcRenderer.invoke('userData:load-playlists'),
    saveSettings: (settings: any): Promise<void> => ipcRenderer.invoke('userData:save-settings', settings),
    loadSettings: (): Promise<any> => ipcRenderer.invoke('userData:load-settings'),
    loadSettingsWithMeta: (): Promise<unknown> => ipcRenderer.invoke('userData:load-settings-with-meta'),
  },
  analytics: {
    getSettings: (): Promise<AnalyticsSettings> => ipcRenderer.invoke('analytics:get-settings'),
    setConsent: (consent: Exclude<AnalyticsConsent, 'unset'>): Promise<AnalyticsSettings> =>
      ipcRenderer.invoke('analytics:set-consent', consent),
    track: (event: AnalyticsEvent): Promise<boolean> => ipcRenderer.invoke('analytics:track', event),
  },
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    openReleasePage: () => ipcRenderer.invoke('updater:open-release-page'),
    ignore: (version: string) => ipcRenderer.invoke('updater:ignore', version),
    getStatus: () => ipcRenderer.invoke('updater:get-status'),
    onStatus: (callback: (status: any) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload)
      ipcRenderer.on('updater:status', listener)
      return () => ipcRenderer.off('updater:status', listener)
    },
    onUpdatedNotice: (callback: (data: { version: string; releaseNotes?: string | Array<{ note?: string }> }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: { version: string; releaseNotes?: string | Array<{ note?: string }> }) => callback(payload)
      ipcRenderer.on('updater:just-updated', listener)
      return () => ipcRenderer.off('updater:just-updated', listener)
    },
    onOpenPopup: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('updater:open-popup', listener)
      return () => ipcRenderer.off('updater:open-popup', listener)
    },
    debugSetState: (payload: any) => ipcRenderer.invoke('updater:debug-set-state', payload),
    debugSimulateFlow: (payload: { outcome: 'success' | 'fail'; version?: string }) =>
      ipcRenderer.invoke('updater:debug-simulate-flow', payload),
  },
  hotkeys: {
    getStatus: (): Promise<HotkeyRegistrationStatus> => ipcRenderer.invoke('hotkeys:get-status'),
    onStatus: (callback: (status: HotkeyRegistrationStatus) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: HotkeyRegistrationStatus) => callback(status)
      ipcRenderer.on('hotkeys:status', listener)
      return () => ipcRenderer.off('hotkeys:status', listener)
    },
    onAction: (callback: (action: HotkeyAction) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, action: HotkeyAction) => callback(action)
      ipcRenderer.on('hotkeys:action', listener)
      return () => ipcRenderer.off('hotkeys:action', listener)
    },
  },
  windowOps: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximized: (callback: () => void) => {
      const subscription = (_event: any) => callback()
      ipcRenderer.on('window:maximized', subscription)
      return () => ipcRenderer.removeListener('window:maximized', subscription)
    },
    onUnmaximized: (callback: () => void) => {
      const subscription = (_event: any) => callback()
      ipcRenderer.on('window:unmaximized', subscription)
      return () => ipcRenderer.removeListener('window:unmaximized', subscription)
    },
    onTitleBarClick: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('window:title-bar-click', listener)
      return () => ipcRenderer.removeListener('window:title-bar-click', listener)
    }
  },
  navigation: {
    onNavigate: (callback: (view: string) => void) => {
      const listener = (_event: IpcRendererEvent, view: string) => callback(view)
      ipcRenderer.on('navigate', listener)
      return () => ipcRenderer.off('navigate', listener)
    }
  },
  miniPlayer: {
    sendCommand: (command: string, ...args: any[]) => ipcRenderer.send('mini-player:command', command, ...args),
    onCommand: (callback: (command: string, ...args: any[]) => void) => {
      const listener = (_event: IpcRendererEvent, command: string, ...args: any[]) => callback(command, ...args)
      ipcRenderer.on('mini-player:command', listener)
      return () => ipcRenderer.off('mini-player:command', listener)
    },
    sendStateUpdate: (state: any) => ipcRenderer.send('mini-player:update-state', state),
    onStateUpdate: (callback: (state: any) => void) => {
      const listener = (_event: IpcRendererEvent, state: any) => callback(state)
      ipcRenderer.on('mini-player:update-state', listener)
      return () => ipcRenderer.off('mini-player:update-state', listener)
    },
    toggle: () => ipcRenderer.send('mini-player:toggle'),
    resize: (width: number, height: number) => ipcRenderer.send('mini-player:resize', width, height),
    setIgnoreMouseEvents: (ignore: boolean, options?: { forward: boolean }) => ipcRenderer.send('mini-player:set-ignore-mouse-events', ignore, options),
    onMousePresence: (callback: (isOver: boolean) => void) => {
      const listener = (_event: any, isOver: boolean) => callback(isOver)
      ipcRenderer.on('mini-player:mouse-presence', listener)
      return () => ipcRenderer.off('mini-player:mouse-presence', listener)
    },
    onCursorPoll: (callback: (pos: { x: number, y: number }) => void) => {
      const listener = (_event: any, pos: { x: number, y: number }) => callback(pos)
      ipcRenderer.on('mini-player:cursor-poll', listener)
      return () => ipcRenderer.removeListener('mini-player:cursor-poll', listener)
    },
      getVisibility: (): Promise<boolean> => ipcRenderer.invoke('mini-player:get-visibility'),
    onVisibilityChange: (callback: (isVisible: boolean) => void) => {
      const listener = (_event: any, isVisible: boolean) => callback(isVisible)
      ipcRenderer.on('mini-player:visibility-change', listener)
      return () => ipcRenderer.removeListener('mini-player:visibility-change', listener)
    }
  },
  utils: {
    getFilePath: (file: File): string => {
      try {
        return webUtils.getPathForFile(file) || ''
      } catch {
        return ''
      }
    }
  }
})
