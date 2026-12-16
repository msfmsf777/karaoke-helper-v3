/// <reference types="vite/client" />

declare module '*.svg' {
  const content: string;
  export default content;
}

interface Window {
  ipcRenderer: {
    on: (channel: string, listener: (event: any, ...args: any[]) => void) => () => void;
    off: (channel: string, listener: (event: any, ...args: any[]) => void) => void;
    send: (channel: string, ...args: any[]) => void;
    invoke: (channel: string, ...args: any[]) => Promise<any>;
  };
  api: {
    openAudioFileDialog: () => Promise<string | null>;
    openExternal: (url: string) => Promise<void>;
    openOverlayWindow: () => void;
    sendOverlayUpdate: (payload: { type?: string; songId?: string; currentTime?: number; isPlaying?: boolean; queue?: string[]; currentIndex?: number; isStreamWaiting?: boolean; playbackMode?: 'normal' | 'repeat_one' | 'random' | 'stream'; language?: import('../shared/i18n').SupportedLanguage }) => void;
    subscribeOverlayUpdates: (callback: (payload: { type?: string; status?: 'ok' | 'missing'; songId?: string; currentTime?: number; isPlaying?: boolean; queue?: string[]; currentIndex?: number; isStreamWaiting?: boolean; playbackMode?: 'normal' | 'repeat_one' | 'random' | 'stream'; language?: import('../shared/i18n').SupportedLanguage; kind?: 'lyrics' | 'setlist'; requestedDesignId?: string; designId?: string; design?: any; overlayTemplates?: import('../shared/overlayTemplates').OverlayTemplatesConfig; overlaySeason?: unknown; scrollTop?: number; anchorLineIndex?: number; anchorRatio?: number }) => void) => () => void;
    sendOverlayStyleUpdate: (style: any) => void;
    subscribeOverlayStyleUpdates: (callback: (style: any) => void) => () => void;
    sendOverlayPreferenceUpdate: (prefs: { furiganaEnabled: boolean; romajiEnabled: boolean }) => void;
    subscribeOverlayPreferenceUpdates: (callback: (prefs: { furiganaEnabled: boolean; romajiEnabled: boolean }) => void) => () => void;
    sendOverlayScrollUpdate: (payload: number | import('../shared/lyricsScrollSync').TextOnlyLyricScrollPayload) => void;
    subscribeOverlayScrollUpdates: (callback: (payload: number | import('../shared/lyricsScrollSync').TextOnlyLyricScrollPayload) => void) => () => void;
  };
  khelper?: {
    dialogs: {
      pickAudioFile: () => Promise<string[] | null>;
    };
    overlayAssets: {
      pick: (kinds: ('image' | 'video' | 'font')[]) => Promise<
        | { ok: true; id: string; name: string; kind: 'image' | 'video' | 'font' }
        | { ok: false; code: 'unsupported' | 'too_large' | 'unreadable' }
        | null
      >;
    };
    overlayClientCount: () => Promise<number>;
    overlayThemes: {
      list: () => Promise<import('../shared/overlayThemeApi').StoredThemeInfo[]>;
      getVersion: (id: string, version: string) => Promise<import('../shared/ktheme').KthemeManifest | null>;
      pickAndImport: (expectedType?: 'lyrics' | 'setlist') => Promise<import('../shared/overlayThemeApi').ThemeImportOutcome[] | null>;
      importFiles: (files: File[], expectedType?: 'lyrics' | 'setlist') => Promise<import('../shared/overlayThemeApi').ThemeImportOutcome[]>;
      importPaths: (paths: string[], expectedType?: 'lyrics' | 'setlist') => Promise<import('../shared/overlayThemeApi').ThemeImportOutcome[]>;
      remove: (id: string) => Promise<boolean>;
      exportThemes: (requests: import('../shared/overlayThemeApi').ThemeExportRequestInfo[]) => Promise<string[] | null>;
      takePendingOpens: () => Promise<string[]>;
      subscribeOpenRequests: (callback: (paths: string[]) => void) => () => void;
    };
    songLibrary: {
      addLocalSong: (payload: {
        sourcePath: string;
        title: string;
        artist?: string;
        type: import('../shared/songTypes').SongType;
        lyricsText?: string;
        lyricsLrc?: string;
      }) => Promise<import('../shared/songTypes').SongMeta>;
      addOnlineSong: (payload: {
        youtubeId: string;
        title: string;
        artist?: string;
        thumbnailUrl?: string;
        duration?: number;
      }) => Promise<import('../shared/songTypes').SongMeta>;
      loadAllSongs: () => Promise<import('../shared/songTypes').SongMeta[]>;
      getSongFilePath: (id: string) => Promise<string | null>;
      getOriginalSongFilePath: (id: string) => Promise<string | null>;
      getSeparatedSongPaths: (id: string) => Promise<{ instrumental: string; vocal: string | null }>;
      openSongFolder: (id: string) => Promise<void>;
      getBasePath: () => Promise<string>;
      deleteSong: (id: string) => Promise<boolean>;
      updateSong: (id: string, updates: Partial<import('../shared/songTypes').SongMeta>) => Promise<import('../shared/songTypes').SongMeta | null>;
      ensureYoutubeThumbnail: (id: string) => Promise<import('../shared/songTypes').SongMeta | null>;
      analyzeVocalRange: (id: string) => Promise<import('../shared/songTypes').SongMeta | null>;
      subscribeSongUpdated: (callback: (song: import('../shared/songTypes').SongMeta) => void) => () => void;
    };
    storage: {
      getInfo: () => Promise<import('../shared/songTypes').StorageInfo>;
      pickFolder: () => Promise<string | null>;
      preflight: (targetPath: string) => Promise<import('../shared/songTypes').StoragePreflightResult>;
      startMigration: (
        targetPath: string,
        mode: 'move' | 'switch'
      ) => Promise<import('../shared/songTypes').MigrationProgress>;
      cancelMigration: () => Promise<void>;
      cleanOldFolder: (oldPath?: string) => Promise<{ success: boolean; freedBytes: number; error?: string }>;
      reload: (cleanupOldPath?: string) => Promise<void>;
      subscribeProgress: (
        callback: (progress: import('../shared/songTypes').MigrationProgress) => void
      ) => () => void;
    };
    youtube: {
      search: (query: string) => Promise<any[]>;
      searchMore: () => Promise<any[]>;
      getStreamUrl: (videoId: string) => Promise<string | null>;
      getSuggestions: (query: string) => Promise<string[]>;
    };
    jobs: {
      queueSeparationJob: (songId: string, quality?: 'high' | 'normal' | 'fast') => Promise<import('../shared/separationTypes').SeparationJob>;
      getAllJobs: () => Promise<import('../shared/separationTypes').SeparationJob[]>;
      cancelJob: (jobId: string) => Promise<void>;
      retryJob: (jobId: string) => Promise<void>;
      removeJob: (jobId: string) => Promise<void>;
      subscribeJobUpdates: (
        callback: (jobs: import('../shared/separationTypes').SeparationJob[]) => void
      ) => () => void;
    };
    lyricsAlign: {
      getSetupStatus: () => Promise<import('../shared/lyricsAlignTypes').LyricsAlignSetupStatus>;
      install: () => Promise<{ ok: boolean; reason?: import('../shared/lyricsAlignTypes').LyricsAlignSetupFailure }>;
      cancelInstall: () => Promise<void>;
      remove: () => Promise<void>;
      setDevice: (device: import('../shared/lyricsAlignTypes').LyricsAlignDevice) => Promise<import('../shared/lyricsAlignTypes').LyricsAlignSetupStatus>;
      getJobs: () => Promise<import('../shared/lyricsAlignTypes').LyricsAlignJob[]>;
      queue: (songId: string, mode: import('../shared/lyricsAlignTypes').LyricsAlignMode, options?: import('../shared/lyricsAlignTypes').LyricsAlignOptions) => Promise<import('../shared/lyricsAlignTypes').LyricsAlignJob>;
      cancel: (jobId: string) => Promise<void>;
      retry: (jobId: string) => Promise<void>;
      dismiss: (jobId: string) => Promise<void>;
      setEditorSong: (songId: string | null) => Promise<void>;
      readSidecar: (songId: string) => Promise<import('../shared/lyricsAlignTypes').LyricsAlignSidecar | null>;
      saveMarks: (songId: string, marks: import('../shared/lyricsAlignTypes').LyricsAlignSidecar['marks']) => Promise<void>;
      subscribeSetupProgress: (callback: (progress: import('../shared/lyricsAlignTypes').LyricsAlignSetupProgress) => void) => () => void;
      subscribeJobs: (callback: (jobs: import('../shared/lyricsAlignTypes').LyricsAlignJob[]) => void) => () => void;
    };
    separationEnv: {
      getStatus: () => Promise<import('../shared/separationTypes').SeparationEnvStatus>;
      getGpuInfo: () => Promise<import('../shared/separationTypes').GpuDeviceInfo>;
      startInstall: (mode: import('../shared/separationTypes').SeparationEngineMode, customTargetDir?: string) => Promise<void>;
      cancelInstall: () => Promise<void>;
      getDiskUsage: () => Promise<number>;
      uninstall: () => Promise<void>;
      pickFolder: () => Promise<string | null>;
      getStorageInfo: () => Promise<import('../shared/separationTypes').SeparationStorageInfo>;
      preflightTarget: (targetPath: string, options?: { forMigration?: boolean }) => Promise<{ valid: boolean; freeBytes: number; error?: string }>;
      startMigration: (targetPath: string) => Promise<import('../shared/separationTypes').SeparationMigrationProgress>;
      cancelMigration: () => Promise<void>;
      switchMode: (mode: import('../shared/separationTypes').SeparationEngineMode) => Promise<{ success: boolean; mode?: import('../shared/separationTypes').SeparationEngineMode; requiresInstall?: boolean; error?: string }>;
      rescanFolder: (targetPath?: string) => Promise<import('../shared/separationTypes').SeparationEnvStatus>;
      subscribeProgress: (
        callback: (progress: import('../shared/separationTypes').SeparationInstallProgress) => void
      ) => () => void;
      subscribeMigrationProgress: (
        callback: (progress: import('../shared/separationTypes').SeparationMigrationProgress) => void
      ) => () => void;
    };
    ipcRenderer: {
      on: (channel: string, listener: (event: any, ...args: any[]) => void) => () => void;
      off: (channel: string, listener: (event: any, ...args: any[]) => void) => void;
      send: (channel: string, ...args: any[]) => void;
      invoke: (channel: string, ...args: any[]) => Promise<any>;
    };
    downloads: {
      validateUrl: (url: string) => Promise<{ videoId: string; title: string; duration?: number; thumbnailUrl?: string } | null>;
      queueDownload: (url: string, quality: 'best' | 'high' | 'normal', title?: string, artist?: string, type?: import('../shared/songTypes').SongType, lyricsText?: string, lyricsLrc?: string, analyticsTarget?: 'original' | 'instrumental' | 'custom', bgmPlaylistId?: string) => Promise<import('../shared/songTypes').DownloadJob>;
      getAllJobs: () => Promise<import('../shared/songTypes').DownloadJob[]>;
      subscribeUpdates: (
        callback: (jobs: import('../shared/songTypes').DownloadJob[]) => void
      ) => () => void;
      removeJob: (id: string) => Promise<void>;
    };
    lyrics: {
      readRawLyrics: (songId: string) => Promise<{ path: string; content: string } | null>;
      readSyncedLyrics: (songId: string) => Promise<{ path: string; content: string } | null>;
      writeRawLyrics: (payload: { songId: string; content: string }) => Promise<{ path: string; meta: import('../shared/songTypes').SongMeta }>;
      writeSyncedLyrics: (payload: { songId: string; content: string }) => Promise<{ path: string; meta: import('../shared/songTypes').SongMeta }>;
      readPronunciationOverrides: (songId: string) => Promise<import('../shared/songTypes').SongPronunciationOverrides>;
      writePronunciationOverrides: (payload: {
        songId: string;
        overrides: import('../shared/songTypes').SongPronunciationOverrides;
      }) => Promise<import('../shared/songTypes').SongPronunciationOverrides>;
      enrichLyrics: (
        lines: string[],
        lang?: import('../shared/lyricsLanguage').LyricLanguage,
        songId?: string,
      ) => Promise<import('../shared/songTypes').EnrichedLyricLine[]>;
      subscribeLyricsUpdated?: (callback: (payload: { songId: string }) => void) => () => void;
    };
    queue: {
      save: (payload: { songIds: string[]; currentIndex: number }) => Promise<void>;
      load: () => Promise<{ songIds: string[]; currentIndex: number } | null>;
    };
    userData: {
      saveFavorites: (favorites: string[]) => Promise<void>;
      loadFavorites: () => Promise<string[]>;
      saveHistory: (history: string[]) => Promise<void>;
      loadHistory: () => Promise<string[]>;
      savePlaylists: (playlists: any[]) => Promise<void>;
      loadPlaylists: () => Promise<any[]>;
      saveSettings: (settings: any) => Promise<void>;
      loadSettings: () => Promise<any>;
      loadSettingsWithMeta: () => Promise<unknown>;
    };
    analytics: {
      getSettings: () => Promise<import('../shared/analytics').AnalyticsSettings>;
      setConsent: (consent: Exclude<import('../shared/analytics').AnalyticsConsent, 'unset'>) => Promise<import('../shared/analytics').AnalyticsSettings>;
      track: (event: import('../shared/analytics').AnalyticsEvent) => Promise<boolean>;
    };
    windowOps: {
      minimize: () => void;
      maximize: () => void;
      close: () => void;
      isMaximized: () => Promise<boolean>;
      onMaximized: (callback: () => void) => () => void;
      onUnmaximized: (callback: () => void) => () => void;
    };
    updater: {
      check: () => Promise<void>;
      download: () => Promise<void>;
      install: () => Promise<void>;
      openReleasePage: () => Promise<void>;
      ignore: (version: string) => Promise<void>;
      getStatus: () => Promise<any>;
      onStatus: (callback: (status: any) => void) => () => void;
      onUpdatedNotice?: (callback: (data: { version: string; releaseNotes?: string | Array<{ note?: string }> }) => void) => () => void;
      onOpenPopup?: (callback: () => void) => () => void;
      debugSetState?: (payload: any) => Promise<void>;
      debugSimulateFlow?: (payload: { outcome: 'success' | 'fail'; version?: string }) => Promise<void>;
    };
    hotkeys: {
      getStatus: () => Promise<import('../shared/hotkeys').HotkeyRegistrationStatus>;
      onStatus: (callback: (status: import('../shared/hotkeys').HotkeyRegistrationStatus) => void) => () => void;
      onAction: (callback: (action: import('../shared/hotkeys').HotkeyAction) => void) => () => void;
    };
    navigation: {
      onNavigate: (callback: (view: string) => void) => () => void;
    };
    miniPlayer: {
      sendCommand: (command: string, ...args: any[]) => void;
      onCommand: (callback: (command: string, ...args: any[]) => void) => () => void;
      sendStateUpdate: (state: any) => void;
      onStateUpdate: (callback: (state: any) => void) => () => void;
      toggle: () => void;
      resize: (width: number, height: number) => void;
      setIgnoreMouseEvents?: (ignore: boolean, options?: { forward: boolean }) => void;
      onMousePresence?: (callback: (isOver: boolean) => void) => () => void;
      onCursorPoll?: (callback: (pos: { x: number, y: number }) => void) => () => void;
      getVisibility: () => Promise<boolean>;
      onVisibilityChange: (callback: (isVisible: boolean) => void) => () => void;
    };
    utils?: {
      getFilePath: (file: File) => string;
    };
  };
}
