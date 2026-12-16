import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useQueue } from './QueueContext';
import { HotkeyConfig, mergeHotkeyConfig } from '../../shared/hotkeys';
import { SongListViewConfig, SongListViewConfigs, mergeSongListViewConfig, mergeSongListViewConfigs } from '../../shared/songListView';
import { OverlayTemplatesConfig, mergeOverlayTemplatesConfig } from '../../shared/overlayTemplates';
import { SupportedLanguage, normalizeLanguage } from '../../shared/i18n';
import { AppearanceSettings, DEFAULT_APPEARANCE, applyAppearance, normalizeAppearance } from '../theme/skins';
import { normalizeOverlaySeason, type OverlaySeasonSettings } from '../../shared/overlaySeason';
import { AnalyticsSettings, createDefaultAnalyticsSettings } from '../../shared/analytics';
import type { UserVocalRange } from '../../shared/vocalRange';
import type { LoudnessPreset } from '../audio/loudness';
import {
    BgmSettings,
    DEFAULT_BGM_SETTINGS,
    normalizeBgmSettings,
    addUniqueBgmSongIds,
    ALL_BGM_PLAYLIST_ID,
} from '../../shared/bgm';
import { reorderIdsByVisibleSlice } from '../../shared/playlistOrder';
import audioEngine from '../audio/AudioEngine';
import i18n from '../i18n';
// import { useLibrary } from './LibraryContext';

export interface Playlist {
    id: string;
    name: string;
    description?: string;
    songIds: string[];
}

export interface LyricStyleConfig {
    fontSize: number;
    inactiveColor: string;
    activeColor: string;
    activeGlowColor: string;
    strokeColor: string;
    strokeWidth: number;
}

export const DEFAULT_LYRIC_STYLES: LyricStyleConfig = {
    fontSize: 32,
    inactiveColor: '#888888',
    activeColor: '#ff4444',
    activeGlowColor: 'rgba(255, 68, 68, 0.4)',
    strokeColor: '#000000',
    strokeWidth: 0,
};

interface UserDataContextType {
    favorites: string[];
    history: string[];
    playlists: Playlist[];
    language: SupportedLanguage;
    setLanguage: (language: SupportedLanguage) => void;
    separationQuality: 'high' | 'normal' | 'fast';
    setSeparationQuality: (quality: 'high' | 'normal' | 'fast') => void;
    toggleFavorite: (songId: string) => void;
    isFavorite: (songId: string) => boolean;
    reorderFavoriteSongs: (visibleSongIds: readonly string[], fromIndex: number, toIndex: number) => void;
    addToHistory: (songId: string) => void;
    clearHistory: () => void;
    createPlaylist: (name: string) => string;
    deletePlaylist: (id: string) => void;
    renamePlaylist: (id: string, name: string) => void;
    addSongToPlaylist: (playlistId: string, songId: string) => void;
    removeSongFromPlaylist: (playlistId: string, songId: string) => void;
    reorderPlaylistSongs: (playlistId: string, visibleSongIds: readonly string[], fromIndex: number, toIndex: number) => void;
    cleanupSong: (songId: string) => void;
    recentSearches: string[];
    addRecentSearch: (term: string) => void;
    clearRecentSearches: () => void;
    lyricStyles: LyricStyleConfig;
    setLyricStyles: (styles: LyricStyleConfig) => void;
    songPreferences: Record<string, { furigana?: boolean; romaji?: boolean }>;
    setSongPreference: (songId: string, prefs: { furigana?: boolean; romaji?: boolean }) => void;
    hotkeys: HotkeyConfig;
    setHotkeys: (hotkeys: HotkeyConfig) => void;
    songListViews: SongListViewConfigs;
    setSongListViewConfig: (key: string, config: Partial<SongListViewConfig>) => void;
    overlayTemplates: OverlayTemplatesConfig;
    setOverlayTemplates: (config: OverlayTemplatesConfig) => void;
    /** True while the last settings save failed (for example a read-only settings file), so pages can say so. */
    settingsSaveFailed: boolean;
    analytics: AnalyticsSettings;
    setAnalytics: (settings: AnalyticsSettings) => void;
    vocalRange: UserVocalRange | null;
    setVocalRange: (range: UserVocalRange | null) => void;
    vocalRangeAutoShow: boolean;
    setVocalRangeAutoShow: (autoShow: boolean) => void;
    volumeNormalization: boolean;
    setVolumeNormalization: (enabled: boolean) => void;
    targetLoudnessPreset: LoudnessPreset;
    setTargetLoudnessPreset: (preset: LoudnessPreset) => void;
    targetLoudnessCustom: number;
    setTargetLoudnessCustom: (value: number) => void;
    bgmSettings: BgmSettings;
    updateBgmSettings: (updates: Partial<BgmSettings> | ((prev: BgmSettings) => BgmSettings)) => void;
    setActiveBgmPlaylistId: (playlistId: string) => void;
    createBgmPlaylist: (name: string) => string;
    renameBgmPlaylist: (id: string, name: string) => void;
    deleteBgmPlaylist: (id: string) => void;
    addSongsToBgmPlaylist: (playlistId: string, songIds: readonly string[]) => void;
    removeSongFromBgmPlaylist: (playlistId: string, songId: string) => void;
    reorderBgmPlaylistSongs: (
        playlistId: string,
        visibleSongIds: readonly string[],
        fromIndex: number,
        toIndex: number,
        allBgmIds?: readonly string[],
    ) => void;
    settingsLoaded: boolean;
    appearance: AppearanceSettings;
    setAppearance: (appearance: AppearanceSettings) => void;
    /** Limited-time overlay effects (Christmas), kept beside the designs, not in them. */
    overlaySeason: OverlaySeasonSettings;
    setOverlaySeason: (overlaySeason: OverlaySeasonSettings) => void;
}

type LoadedSettings = {
    separationQuality: 'high' | 'normal' | 'fast';
    language?: SupportedLanguage;
    lyricStyles?: LyricStyleConfig;
    songPreferences?: Record<string, { furigana?: boolean; romaji?: boolean }>;
    hotkeys?: HotkeyConfig;
    songListViews?: SongListViewConfigs;
    overlayTemplates?: OverlayTemplatesConfig;
    analytics?: AnalyticsSettings;
    vocalRange?: UserVocalRange | null;
    vocalRangeAutoShow?: boolean;
    volumeNormalization?: boolean;
    targetLoudnessPreset?: LoudnessPreset;
    targetLoudnessCustom?: number;
    bgm?: BgmSettings;
    appearance?: unknown;
    overlaySeason?: unknown;
};

type SettingsLoadResult = {
    settings: LoadedSettings;
    status: 'ok' | 'missing' | 'restored-from-backup' | 'corrupt-defaulted';
    sourcePath: string;
    backupPath?: string;
    quarantinedPath?: string;
    unsafeToAutoPersist: boolean;
};

const UserDataContext = createContext<UserDataContextType | null>(null);

export const UserDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [favorites, setFavorites] = useState<string[]>([]);
    const [history, setHistory] = useState<string[]>([]);
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [language, setLanguageState] = useState<SupportedLanguage>(() => normalizeLanguage(i18n.language));
    const [separationQuality, setSeparationQuality] = useState<'high' | 'normal' | 'fast'>('normal');
    const { currentSongId, isPreviewingBgm } = useQueue();
    const isInitialized = useRef(false);
    const loadedSettingsSnapshot = useRef<string | null>(null);
    const loadedFavoritesSnapshot = useRef<string | null>(null);
    const loadedHistorySnapshot = useRef<string | null>(null);
    const loadedPlaylistsSnapshot = useRef<string | null>(null);
    const unsafeSettingsLoad = useRef(false);

    const [recentSearches, setRecentSearches] = useState<string[]>([]);
    const [lyricStyles, setLyricStyles] = useState<LyricStyleConfig>(DEFAULT_LYRIC_STYLES);
    const [songPreferences, setSongPreferences] = useState<Record<string, { furigana?: boolean; romaji?: boolean }>>({});
    const [hotkeys, setHotkeys] = useState<HotkeyConfig>(() => mergeHotkeyConfig());
    const [songListViews, setSongListViews] = useState<SongListViewConfigs>({});
    const [overlayTemplates, setOverlayTemplates] = useState<OverlayTemplatesConfig>(() => mergeOverlayTemplatesConfig());
    const [settingsSaveFailed, setSettingsSaveFailed] = useState(false);
    const [analytics, setAnalytics] = useState<AnalyticsSettings>(() => createDefaultAnalyticsSettings());
    const [vocalRange, setVocalRange] = useState<UserVocalRange | null>(null);
    const [vocalRangeAutoShow, setVocalRangeAutoShow] = useState<boolean>(true);
    const [volumeNormalization, setVolumeNormalization] = useState<boolean>(true);
    const [targetLoudnessPreset, setTargetLoudnessPreset] = useState<LoudnessPreset>('standard');
    const [targetLoudnessCustom, setTargetLoudnessCustom] = useState<number>(-14);
    const [bgmSettings, setBgmSettings] = useState<BgmSettings>(DEFAULT_BGM_SETTINGS);
    const [settingsLoaded, setSettingsLoaded] = useState(false);
    const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
    const [overlaySeason, setOverlaySeason] = useState<OverlaySeasonSettings>({});

    const createSettingsPayload = useCallback(() => ({
        separationQuality,
        language,
        lyricStyles,
        songPreferences,
        hotkeys,
        songListViews,
        overlayTemplates,
        analytics,
        vocalRange,
        vocalRangeAutoShow,
        volumeNormalization,
        targetLoudnessPreset,
        targetLoudnessCustom,
        bgm: bgmSettings,
        appearance,
        // Written only once the streamer has touched the switch, so settings files stay as they were until then.
        ...(overlaySeason.christmas ? { overlaySeason } : {}),
    }), [separationQuality, language, lyricStyles, songPreferences, hotkeys, songListViews, overlayTemplates, analytics, vocalRange, vocalRangeAutoShow, volumeNormalization, targetLoudnessPreset, targetLoudnessCustom, bgmSettings, appearance, overlaySeason]);

    // Load data on startup
    useEffect(() => {
        if (isInitialized.current) return;

        const load = async () => {
            try {
                const userDataApi = (window as any).electronAPI?.userData ?? window.khelper?.userData;
                const [favs, hist, pl, settingsResult] = await Promise.all([
                    (userDataApi?.loadFavorites() as Promise<string[]> | undefined) || Promise.resolve<string[]>([]),
                    (userDataApi?.loadHistory() as Promise<string[]> | undefined) || Promise.resolve<string[]>([]),
                    (userDataApi?.loadPlaylists() as Promise<Playlist[]> | undefined) || Promise.resolve<Playlist[]>([]),
                    (userDataApi?.loadSettingsWithMeta
                        ? userDataApi.loadSettingsWithMeta()
                        : (userDataApi?.loadSettings() || Promise.resolve({ separationQuality: 'normal' }))
                            .then((settings: LoadedSettings) => ({
                                settings,
                                status: 'ok',
                                sourcePath: '',
                                unsafeToAutoPersist: false,
                            }))) as Promise<SettingsLoadResult>
                ]);
                const settings = settingsResult.settings;
                const dedupedFavs = Array.from(new Set<string>(favs));
                const dedupedHist = Array.from(new Set<string>(hist));
                setFavorites(dedupedFavs);
                setHistory(dedupedHist);
                setPlaylists(pl);
                loadedFavoritesSnapshot.current = JSON.stringify(dedupedFavs);
                loadedHistorySnapshot.current = JSON.stringify(dedupedHist);
                loadedPlaylistsSnapshot.current = JSON.stringify(pl);
                const nextLanguage = normalizeLanguage(settings.language ?? i18n.language);
                const nextSeparationQuality = (settings.separationQuality as 'high' | 'normal' | 'fast') || 'normal';
                const nextLyricStyles = settings.lyricStyles ? { ...DEFAULT_LYRIC_STYLES, ...settings.lyricStyles } : DEFAULT_LYRIC_STYLES;
                const nextSongPreferences = settings.songPreferences ?? {};
                const nextHotkeys = mergeHotkeyConfig(settings.hotkeys);
                const nextSongListViews = mergeSongListViewConfigs(settings.songListViews);
                const nextOverlayTemplates = mergeOverlayTemplatesConfig(settings.overlayTemplates, settings.lyricStyles);
                const nextAnalytics = settings.analytics ?? createDefaultAnalyticsSettings();
                const nextVocalRange = settings.vocalRange ?? null;
                const nextVocalRangeAutoShow = settings.vocalRangeAutoShow ?? true;
                const nextVolumeNormalization = settings.volumeNormalization ?? true;
                const nextTargetLoudnessPreset = settings.targetLoudnessPreset ?? 'standard';
                const nextTargetLoudnessCustom = typeof settings.targetLoudnessCustom === 'number' ? settings.targetLoudnessCustom : -14;
                const nextBgm = normalizeBgmSettings(settings.bgm);
                const nextAppearance = normalizeAppearance(settings.appearance);
                const nextOverlaySeason = normalizeOverlaySeason(settings.overlaySeason);
                loadedSettingsSnapshot.current = JSON.stringify({
                    separationQuality: nextSeparationQuality,
                    language: nextLanguage,
                    lyricStyles: nextLyricStyles,
                    songPreferences: nextSongPreferences,
                    hotkeys: nextHotkeys,
                    songListViews: nextSongListViews,
                    overlayTemplates: nextOverlayTemplates,
                    analytics: nextAnalytics,
                    vocalRange: nextVocalRange,
                    vocalRangeAutoShow: nextVocalRangeAutoShow,
                    volumeNormalization: nextVolumeNormalization,
                    targetLoudnessPreset: nextTargetLoudnessPreset,
                    targetLoudnessCustom: nextTargetLoudnessCustom,
                    bgm: nextBgm,
                    appearance: nextAppearance,
                    ...(nextOverlaySeason.christmas ? { overlaySeason: nextOverlaySeason } : {}),
                });
                unsafeSettingsLoad.current = settingsResult.unsafeToAutoPersist;
                if (settingsResult.status === 'restored-from-backup') {
                    console.warn('[UserData] Restored settings from backup', {
                        sourcePath: settingsResult.sourcePath,
                        backupPath: settingsResult.backupPath,
                        quarantinedPath: settingsResult.quarantinedPath,
                    });
                    void window.khelper?.analytics.track({
                        type: 'Reliability.SettingsRecovery',
                        result: 'restored_backup',
                    });
                } else if (settingsResult.unsafeToAutoPersist) {
                    console.warn('[UserData] Loaded default settings without auto-persist', {
                        status: settingsResult.status,
                        sourcePath: settingsResult.sourcePath,
                        quarantinedPath: settingsResult.quarantinedPath,
                    });
                    if (settingsResult.status === 'corrupt-defaulted') {
                        void window.khelper?.analytics.track({
                            type: 'Reliability.SettingsRecovery',
                            result: 'defaulted_after_corruption',
                        });
                    }
                }
                setLanguageState(nextLanguage);
                if (i18n.language !== nextLanguage) {
                    await i18n.changeLanguage(nextLanguage);
                }
                setSeparationQuality(nextSeparationQuality);
                setLyricStyles(nextLyricStyles);
                setSongPreferences(nextSongPreferences);
                setHotkeys(nextHotkeys);
                setSongListViews(nextSongListViews);
                setOverlayTemplates(nextOverlayTemplates);
                setAnalytics(nextAnalytics);
                setVocalRange(nextVocalRange);
                setVocalRangeAutoShow(nextVocalRangeAutoShow);
                setVolumeNormalization(nextVolumeNormalization);
                setTargetLoudnessPreset(nextTargetLoudnessPreset);
                setTargetLoudnessCustom(nextTargetLoudnessCustom);
                setBgmSettings(nextBgm);
                setAppearance(nextAppearance);
                setOverlaySeason(nextOverlaySeason);

                audioEngine.setNormalizationConfig({
                    enabled: nextVolumeNormalization,
                    preset: nextTargetLoudnessPreset,
                    customLufs: nextTargetLoudnessCustom,
                });

                // Load recent searches from localStorage
                const savedRecent = localStorage.getItem('khelper_recent_searches');
                if (savedRecent) {
                    try {
                        setRecentSearches(JSON.parse(savedRecent));
                    } catch (e) {
                        console.warn('Failed to parse recent searches', e);
                    }
                }

                console.log('[UserData] Loaded', favs.length, 'favorites,', hist.length, 'history items,', pl.length, 'playlists, quality:', settings.separationQuality);
            } catch (err) {
                console.error('[UserData] Failed to load user data', err);
                if (loadedFavoritesSnapshot.current === null) loadedFavoritesSnapshot.current = '[]';
                if (loadedHistorySnapshot.current === null) loadedHistorySnapshot.current = '[]';
                if (loadedPlaylistsSnapshot.current === null) loadedPlaylistsSnapshot.current = '[]';
            } finally {
                isInitialized.current = true;
                setSettingsLoaded(true);
            }
        };
        load();
    }, []);

    // Save favorites on change
    useEffect(() => {
        if (!isInitialized.current) return;
        const serialized = JSON.stringify(favorites);
        if (serialized === loadedFavoritesSnapshot.current) return;
        loadedFavoritesSnapshot.current = serialized;
        const electronUserData = (window as any).electronAPI?.userData;
        if (electronUserData?.saveFavorites) {
            electronUserData.saveFavorites(favorites)?.catch?.((err: any) =>
                console.error('[UserData] Failed to save favorites', err)
            );
        }
        if (window.khelper?.userData?.saveFavorites && window.khelper.userData.saveFavorites !== electronUserData?.saveFavorites) {
            window.khelper.userData.saveFavorites(favorites).catch(err =>
                console.error('[UserData] Failed to save favorites', err)
            );
        }
    }, [favorites]);

    // Save history on change
    useEffect(() => {
        if (!isInitialized.current) return;
        const serialized = JSON.stringify(history);
        if (serialized === loadedHistorySnapshot.current) return;
        loadedHistorySnapshot.current = serialized;
        const electronUserData = (window as any).electronAPI?.userData;
        if (electronUserData?.saveHistory) {
            electronUserData.saveHistory(history)?.catch?.((err: any) =>
                console.error('[UserData] Failed to save history', err)
            );
        }
        if (window.khelper?.userData?.saveHistory && window.khelper.userData.saveHistory !== electronUserData?.saveHistory) {
            window.khelper.userData.saveHistory(history).catch(err =>
                console.error('[UserData] Failed to save history', err)
            );
        }
    }, [history]);

    // Save playlists on change
    useEffect(() => {
        if (!isInitialized.current) return;
        const serialized = JSON.stringify(playlists);
        if (serialized === loadedPlaylistsSnapshot.current) return;
        loadedPlaylistsSnapshot.current = serialized;
        const electronUserData = (window as any).electronAPI?.userData;
        if (electronUserData?.savePlaylists) {
            electronUserData.savePlaylists(playlists)?.catch?.((err: any) =>
                console.error('[UserData] Failed to save playlists', err)
            );
        }
        if (window.khelper?.userData?.savePlaylists && window.khelper.userData.savePlaylists !== electronUserData?.savePlaylists) {
            window.khelper.userData.savePlaylists(playlists).catch(err =>
                console.error('[UserData] Failed to save playlists', err)
            );
        }
    }, [playlists]);

    // Save settings (quality + in-app lyrics styles + songPrefs + hotkeys + song list views + overlay templates) on change
    useEffect(() => {
        if (!isInitialized.current) return;
        const payload = createSettingsPayload();
        const serializedPayload = JSON.stringify(payload);
        if (loadedSettingsSnapshot.current) {
            if (serializedPayload === loadedSettingsSnapshot.current) {
                loadedSettingsSnapshot.current = null;
                return;
            }
            loadedSettingsSnapshot.current = null;
        }
        if (unsafeSettingsLoad.current) {
            console.warn('[UserData] Persisting first explicit settings change after unsafe settings load');
            unsafeSettingsLoad.current = false;
        }
        window.khelper?.userData.saveSettings(payload).then(
            () => setSettingsSaveFailed(false),
            (err) => {
                console.error('[UserData] Failed to save settings', err);
                setSettingsSaveFailed(true);
            },
        );
    }, [createSettingsPayload]);

    // Apply the app skin and animation setting to this window (Classic until settings load, unless cached).
    useEffect(() => {
        if (!isInitialized.current) return;
        applyAppearance(appearance);
    }, [appearance]);

    // Sync volume normalization settings with AudioEngine on change
    useEffect(() => {
        if (!isInitialized.current) return;
        audioEngine.setNormalizationConfig({
            enabled: volumeNormalization,
            preset: targetLoudnessPreset,
            customLufs: targetLoudnessCustom,
        });
    }, [volumeNormalization, targetLoudnessPreset, targetLoudnessCustom]);

    // Save recent searches on change
    useEffect(() => {
        if (!isInitialized.current) return;
        localStorage.setItem('khelper_recent_searches', JSON.stringify(recentSearches));
    }, [recentSearches]);

    // Listen to currentSongId changes to update history (exclude ephemeral BGM audition previews)
    useEffect(() => {
        if (currentSongId && !isPreviewingBgm) {
            addToHistory(currentSongId);
        }
    }, [currentSongId, isPreviewingBgm]);

    const toggleFavorite = useCallback((songId: string) => {
        setFavorites(prev => {
            if (prev.includes(songId)) {
                return prev.filter(id => id !== songId);
            } else {
                return [...prev, songId];
            }
        });
    }, []);

    const isFavorite = useCallback((songId: string) => {
        return favorites.includes(songId);
    }, [favorites]);

    const reorderFavoriteSongs = useCallback((
        visibleSongIds: readonly string[],
        fromIndex: number,
        toIndex: number,
    ) => {
        setFavorites(prev => reorderIdsByVisibleSlice(prev, visibleSongIds, fromIndex, toIndex));
    }, []);

    const addToHistory = useCallback((songId: string) => {
        setHistory(prev => {
            // Remove existing if present
            const filtered = prev.filter(id => id !== songId);
            // Add to front
            const newHistory = [songId, ...filtered];
            // Limit to 100
            return newHistory.slice(0, 100);
        });
    }, []);

    const clearHistory = useCallback(() => {
        setHistory([]);
    }, []);

    const setLanguage = useCallback((nextLanguage: SupportedLanguage) => {
        const normalized = normalizeLanguage(nextLanguage);
        setLanguageState(normalized);
        if (i18n.language !== normalized) {
            void i18n.changeLanguage(normalized);
        }
    }, []);

    const createPlaylist = useCallback((name: string) => {
        const newPlaylist: Playlist = {
            id: crypto.randomUUID(),
            name,
            songIds: []
        };
        setPlaylists(prev => [...prev, newPlaylist]);
        return newPlaylist.id;
    }, []);

    const deletePlaylist = useCallback((id: string) => {
        setPlaylists(prev => prev.filter(p => p.id !== id));
    }, []);

    const renamePlaylist = useCallback((id: string, name: string) => {
        setPlaylists(prev => prev.map(p => p.id === id ? { ...p, name } : p));
    }, []);

    const addSongToPlaylist = useCallback((playlistId: string, songId: string) => {
        setPlaylists(prev => prev.map(p => {
            if (p.id !== playlistId) return p;
            if (p.songIds.includes(songId)) return p; // No duplicate
            return { ...p, songIds: [...p.songIds, songId] };
        }));
    }, []);

    const removeSongFromPlaylist = useCallback((playlistId: string, songId: string) => {
        setPlaylists(prev => prev.map(p => {
            if (p.id !== playlistId) return p;
            return { ...p, songIds: p.songIds.filter(id => id !== songId) };
        }));
    }, []);

    const reorderPlaylistSongs = useCallback((
        playlistId: string,
        visibleSongIds: readonly string[],
        fromIndex: number,
        toIndex: number,
    ) => {
        setPlaylists(prev => prev.map(p => {
            if (p.id !== playlistId) return p;
            return {
                ...p,
                songIds: reorderIdsByVisibleSlice(p.songIds, visibleSongIds, fromIndex, toIndex),
            };
        }));
    }, []);

    const cleanupSong = useCallback((songId: string) => {
        setFavorites(prev => prev.filter(id => id !== songId));
        setHistory(prev => prev.filter(id => id !== songId));
        setPlaylists(prev => prev.map(p => ({
            ...p,
            songIds: p.songIds.filter(id => id !== songId)
        })));
        setBgmSettings(prev => ({
            ...prev,
            allBgmOrder: prev.allBgmOrder.filter(id => id !== songId),
            playlists: prev.playlists.map(p => ({
                ...p,
                songIds: p.songIds.filter(id => id !== songId)
            }))
        }));
        setSongPreferences(prev => {
            if (!prev || !(songId in prev)) return prev;
            const nextPrefs = { ...prev };
            delete nextPrefs[songId];
            return nextPrefs;
        });
    }, []);

    const addRecentSearch = useCallback((term: string) => {
        setRecentSearches(prev => {
            const filtered = prev.filter(t => t !== term);
            return [term, ...filtered].slice(0, 10);
        });
    }, []);

    const clearRecentSearches = useCallback(() => {
        setRecentSearches([]);
    }, []);

    const setSongPreference = useCallback((songId: string, prefs: { furigana?: boolean; romaji?: boolean }) => {
        setSongPreferences(prev => ({
            ...prev,
            [songId]: { ...prev[songId], ...prefs }
        }));
    }, []);

    const setSongListViewConfig = useCallback((key: string, config: Partial<SongListViewConfig>) => {
        setSongListViews(prev => ({
            ...prev,
            [key]: mergeSongListViewConfig({
                ...(prev[key] ?? {}),
                ...config,
                filters: {
                    ...(prev[key]?.filters ?? {}),
                    ...(config.filters ?? {}),
                },
            }),
        }));
    }, []);

    const updateBgmSettings = useCallback((updates: Partial<BgmSettings> | ((prev: BgmSettings) => BgmSettings)) => {
        setBgmSettings(prev => normalizeBgmSettings(typeof updates === 'function' ? updates(prev) : { ...prev, ...updates }));
    }, []);

    const setActiveBgmPlaylistId = useCallback((playlistId: string) => {
        setBgmSettings(prev => normalizeBgmSettings({ ...prev, activePlaylistId: playlistId || ALL_BGM_PLAYLIST_ID }));
    }, []);

    const createBgmPlaylist = useCallback((name: string) => {
        const trimmed = name.trim();
        const id = `bgm_pl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        if (!trimmed) return id;
        setBgmSettings(prev => normalizeBgmSettings({
            ...prev,
            playlists: [...prev.playlists, { id, name: trimmed, songIds: [] }],
        }));
        return id;
    }, []);

    const renameBgmPlaylist = useCallback((id: string, name: string) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        setBgmSettings(prev => normalizeBgmSettings({
            ...prev,
            playlists: prev.playlists.map(p => (p.id === id ? { ...p, name: trimmed } : p)),
        }));
    }, []);

    const deleteBgmPlaylist = useCallback((id: string) => {
        setBgmSettings(prev => normalizeBgmSettings({
            ...prev,
            activePlaylistId: prev.activePlaylistId === id ? ALL_BGM_PLAYLIST_ID : prev.activePlaylistId,
            playlists: prev.playlists.filter(p => p.id !== id),
        }));
    }, []);

    const addSongsToBgmPlaylist = useCallback((playlistId: string, songIds: readonly string[]) => {
        if (!playlistId || playlistId === ALL_BGM_PLAYLIST_ID || songIds.length === 0) return;
        setBgmSettings(prev => normalizeBgmSettings({
            ...prev,
            playlists: prev.playlists.map(p => (
                p.id === playlistId
                    ? { ...p, songIds: addUniqueBgmSongIds(p.songIds, songIds) }
                    : p
            )),
        }));
    }, []);

    const removeSongFromBgmPlaylist = useCallback((playlistId: string, songId: string) => {
        if (!playlistId || playlistId === ALL_BGM_PLAYLIST_ID) return;
        setBgmSettings(prev => normalizeBgmSettings({
            ...prev,
            playlists: prev.playlists.map(p => (
                p.id === playlistId
                    ? { ...p, songIds: p.songIds.filter(id => id !== songId) }
                    : p
            )),
        }));
    }, []);

    const reorderBgmPlaylistSongs = useCallback((
        playlistId: string,
        visibleSongIds: readonly string[],
        fromIndex: number,
        toIndex: number,
        allBgmIds: readonly string[] = [],
    ) => {
        if (!playlistId) return;
        if (playlistId === ALL_BGM_PLAYLIST_ID) {
            setBgmSettings(prev => {
                const materialized = addUniqueBgmSongIds(
                    prev.allBgmOrder,
                    allBgmIds.length > 0 ? allBgmIds : visibleSongIds
                );
                return normalizeBgmSettings({
                    ...prev,
                    allBgmOrder: reorderIdsByVisibleSlice(materialized, visibleSongIds, fromIndex, toIndex),
                });
            });
            return;
        }
        setBgmSettings(prev => normalizeBgmSettings({
            ...prev,
            playlists: prev.playlists.map(p => (
                p.id === playlistId
                    ? { ...p, songIds: reorderIdsByVisibleSlice(p.songIds, visibleSongIds, fromIndex, toIndex) }
                    : p
            )),
        }));
    }, []);

    return (
        <UserDataContext.Provider value={{
            favorites,
            history,
            playlists,
            language,
            setLanguage,
            separationQuality,
            setSeparationQuality,
            toggleFavorite,
            isFavorite,
            reorderFavoriteSongs,
            addToHistory,
            clearHistory,
            createPlaylist,
            deletePlaylist,
            renamePlaylist,
            addSongToPlaylist,
            removeSongFromPlaylist,
            reorderPlaylistSongs,
            cleanupSong,
            recentSearches,
            addRecentSearch,
            clearRecentSearches,
            lyricStyles,
            setLyricStyles,
            songPreferences,
            setSongPreference,
            hotkeys,
            setHotkeys,
            songListViews,
            setSongListViewConfig,
            overlayTemplates,
            setOverlayTemplates,
            settingsSaveFailed,
            analytics,
            setAnalytics,
            vocalRange,
            setVocalRange,
            vocalRangeAutoShow,
            setVocalRangeAutoShow,
            volumeNormalization,
            setVolumeNormalization,
            targetLoudnessPreset,
            setTargetLoudnessPreset,
            targetLoudnessCustom,
            setTargetLoudnessCustom,
            bgmSettings,
            updateBgmSettings,
            setActiveBgmPlaylistId,
            createBgmPlaylist,
            renameBgmPlaylist,
            deleteBgmPlaylist,
            addSongsToBgmPlaylist,
            removeSongFromBgmPlaylist,
            reorderBgmPlaylistSongs,
            settingsLoaded,
            appearance,
            setAppearance,
            overlaySeason,
            setOverlaySeason,
        }}>
            {children}
        </UserDataContext.Provider>
    );
};

export const useUserData = () => {
    const context = useContext(UserDataContext);
    if (!context) {
        throw new Error('useUserData must be used within a UserDataProvider');
    }
    return context;
};
