import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { HotkeyConfig, mergeHotkeyConfig } from '../shared/hotkeys';
import { SongListViewConfigs, mergeSongListViewConfigs } from '../shared/songListView';
import { OverlayTemplatesConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { SupportedLanguage, normalizeLanguage } from '../shared/i18n';
import { AnalyticsSettings, createDefaultAnalyticsSettings, normalizeAnalyticsSettings } from '../shared/analytics';
import type { UserVocalRange } from '../shared/vocalRange';

export interface UserData {
    favorites: string[];
    history: string[];
    separationQuality: 'high' | 'normal' | 'fast';
}

const FAVORITES_FILE = 'favorites.json';
const HISTORY_FILE = 'history.json';
const SETTINGS_FILE = 'settings.json';
const SETTINGS_BACKUP_DIR = 'settings-backups';
const SETTINGS_PRE_SAVE_PREFIX = 'settings-pre-save-';
const SETTINGS_CORRUPT_PREFIX = 'settings-corrupt-';
const MAX_PRE_SAVE_BACKUPS = 50;
const MAX_CORRUPT_BACKUPS = 10;

export type SettingsLoadStatus = 'ok' | 'missing' | 'restored-from-backup' | 'corrupt-defaulted';

export interface SettingsLoadResult {
    settings: UserSettings;
    status: SettingsLoadStatus;
    sourcePath: string;
    backupPath?: string;
    quarantinedPath?: string;
    unsafeToAutoPersist: boolean;
}

let settingsBackupCounter = 0;
let didCreatePreSaveBackup = false;
let atomicWriteCounter = 0;
const fileWriteQueues = new Map<string, Promise<void>>();

interface PendingSettingsSave {
    timer?: NodeJS.Timeout | null;
    settings: UserSettings;
    waiters: Array<{ resolve: () => void; reject: (err: unknown) => void }>;
}

let pendingSettingsSave: PendingSettingsSave | null = null;
let settingsWriteChain: Promise<void> = Promise.resolve();

function getUserDataPath(filename: string): string {
    return path.join(app.getPath('userData'), filename);
}

function getSettingsBackupDir(): string {
    return path.join(app.getPath('userData'), SETTINGS_BACKUP_DIR);
}

function getSettingsBackupDirPath(): string {
    return getSettingsBackupDir();
}

function isMissingFileError(err: unknown): boolean {
    return Boolean(err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'ENOENT');
}

function createTimestamp(): string {
    return `${new Date().toISOString().replace(/\D/g, '')}${String(settingsBackupCounter += 1).padStart(3, '0')}`;
}

function createDefaultSettings(): UserSettings {
    return {
        separationQuality: 'normal',
        hotkeys: mergeHotkeyConfig(),
        songListViews: {},
        overlayTemplates: mergeOverlayTemplatesConfig(),
        analytics: createDefaultAnalyticsSettings(),
        volumeNormalization: true,
        targetLoudnessPreset: 'standard',
        targetLoudnessCustom: -14,
    };
}

function normalizeSettings(settings: Partial<UserSettings> | null | undefined): UserSettings {
    const parsed = settings ?? {};
    return {
        ...parsed,
        separationQuality: parsed.separationQuality || 'normal',
        language: parsed.language ? normalizeLanguage(parsed.language) : undefined,
        hotkeys: mergeHotkeyConfig(parsed.hotkeys),
        songListViews: mergeSongListViewConfigs(parsed.songListViews),
        overlayTemplates: mergeOverlayTemplatesConfig(parsed.overlayTemplates, parsed.lyricStyles),
        analytics: normalizeAnalyticsSettings(parsed.analytics),
        separationEngine: parsed.separationEngine ? {
            mode: parsed.separationEngine.mode === 'gpu' ? 'gpu' : 'cpu',
            installedAt: parsed.separationEngine.installedAt,
            vramMb: parsed.separationEngine.vramMb,
            gpuModel: parsed.separationEngine.gpuModel,
            customRuntimePath: typeof parsed.separationEngine.customRuntimePath === 'string' && parsed.separationEngine.customRuntimePath.trim().length > 0
                ? parsed.separationEngine.customRuntimePath.trim()
                : (typeof parsed.customRuntimePath === 'string' && parsed.customRuntimePath.trim().length > 0 ? parsed.customRuntimePath.trim() : undefined),
        } : (typeof parsed.customRuntimePath === 'string' && parsed.customRuntimePath.trim().length > 0 ? {
            mode: 'gpu',
            customRuntimePath: parsed.customRuntimePath.trim(),
        } : undefined),
        customRuntimePath: typeof parsed.customRuntimePath === 'string' && parsed.customRuntimePath.trim().length > 0
            ? parsed.customRuntimePath.trim()
            : (typeof parsed.separationEngine?.customRuntimePath === 'string' && parsed.separationEngine.customRuntimePath.trim().length > 0
                ? parsed.separationEngine.customRuntimePath.trim()
                : undefined),
        customSongsPath: typeof parsed.customSongsPath === 'string' && parsed.customSongsPath.trim().length > 0
            ? parsed.customSongsPath.trim()
            : undefined,
        vocalRange: parsed.vocalRange,
        vocalRangeAutoShow: parsed.vocalRangeAutoShow ?? true,
        volumeNormalization: parsed.volumeNormalization ?? true,
        targetLoudnessPreset: parsed.targetLoudnessPreset || 'standard',
        targetLoudnessCustom: typeof parsed.targetLoudnessCustom === 'number' ? parsed.targetLoudnessCustom : -14,
    };
}

async function writeAtomicOnce(filePath: string, data: string): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${++atomicWriteCounter}.tmp`;
    let handle: fs.FileHandle | null = null;
    try {
        handle = await fs.open(tmpPath, 'w');
        await handle.writeFile(data, 'utf-8');
        try {
            await handle.sync();
        } catch (syncErr) {
            console.warn('[UserData] Failed to flush atomic temp file before rename', tmpPath, syncErr);
        }
        await handle.close();
        handle = null;
        await fs.rename(tmpPath, filePath);
    } catch (err) {
        if (handle) {
            try { await handle.close(); } catch { /* ignore close errors during cleanup */ }
            handle = null;
        }
        try { await fs.unlink(tmpPath); } catch { /* ignore tmp cleanup errors */ }
        throw err;
    }
}

export function writeAtomic(filePath: string, data: string): Promise<void> {
    const resolvedPath = path.isAbsolute(filePath) ? filePath : getUserDataPath(filePath);
    const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    const previous = fileWriteQueues.get(resolvedPath) ?? Promise.resolve();
    const current = previous
        .catch(() => {})
        .then(() => writeAtomicOnce(resolvedPath, content))
        .finally(() => {
            if (fileWriteQueues.get(resolvedPath) === current) {
                fileWriteQueues.delete(resolvedPath);
            }
        });
    fileWriteQueues.set(resolvedPath, current);
    return current;
}

async function writeSettingsAtomic(data: UserSettings): Promise<void> {
    const filePath = getUserDataPath(SETTINGS_FILE);
    await writeAtomic(filePath, JSON.stringify(data, null, 2));
}

async function readSettingsFile(filePath: string): Promise<UserSettings> {
    const content = await fs.readFile(filePath, 'utf-8');
    return normalizeSettings(JSON.parse(content) as UserSettings);
}

async function pruneBackupsByPrefix(prefix: string, keep: number) {
    const backupDir = getSettingsBackupDir();

    try {
        const entries = await fs.readdir(backupDir, { withFileTypes: true });
        const files = await Promise.all(
            entries
                .filter((entry) => entry.isFile() && entry.name.startsWith(prefix) && entry.name.endsWith('.json'))
                .map(async (entry) => {
                    const filePath = path.join(backupDir, entry.name);
                    const stat = await fs.stat(filePath);
                    return { filePath, name: entry.name, mtimeMs: stat.mtimeMs };
                }),
        );

        files
            .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name))
            .slice(keep)
            .forEach((file) => {
                void fs.unlink(file.filePath).catch((err) => {
                    console.warn('[UserData] Failed to prune settings backup', file.filePath, err);
                });
            });
    } catch (err) {
        if (!isMissingFileError(err)) {
            console.warn('[UserData] Failed to prune settings backups', err);
        }
    }
}

async function pruneSettingsBackups() {
    await Promise.all([
        pruneBackupsByPrefix(SETTINGS_PRE_SAVE_PREFIX, MAX_PRE_SAVE_BACKUPS),
        pruneBackupsByPrefix(SETTINGS_CORRUPT_PREFIX, MAX_CORRUPT_BACKUPS),
    ]);
}

async function createPreSaveBackupIfNeeded() {
    if (didCreatePreSaveBackup) return;
    didCreatePreSaveBackup = true;

    const filePath = getUserDataPath(SETTINGS_FILE);
    try {
        const content = await fs.readFile(filePath, 'utf-8');
        JSON.parse(content);
        const backupDir = getSettingsBackupDir();
        await fs.mkdir(backupDir, { recursive: true });
        const backupPath = path.join(backupDir, `${SETTINGS_PRE_SAVE_PREFIX}${createTimestamp()}.json`);
        await fs.writeFile(backupPath, content, 'utf-8');
        await pruneSettingsBackups();
    } catch (err) {
        if (!isMissingFileError(err)) {
            console.warn('[UserData] Skipping pre-save settings backup because current settings are not readable', err);
        }
    }
}

async function quarantineCorruptSettings(filePath: string): Promise<string | undefined> {
    try {
        const backupDir = getSettingsBackupDir();
        await fs.mkdir(backupDir, { recursive: true });
        const quarantinedPath = path.join(backupDir, `${SETTINGS_CORRUPT_PREFIX}${createTimestamp()}.json`);
        await fs.copyFile(filePath, quarantinedPath);
        await pruneSettingsBackups();
        return quarantinedPath;
    } catch (err) {
        console.warn('[UserData] Failed to quarantine corrupt settings', err);
        return undefined;
    }
}

async function findNewestValidSettingsBackup(): Promise<{ filePath: string; settings: UserSettings } | null> {
    const backupDir = getSettingsBackupDir();

    try {
        const entries = await fs.readdir(backupDir, { withFileTypes: true });
        const candidates = await Promise.all(
            entries
                .filter((entry) => entry.isFile() && entry.name.startsWith(SETTINGS_PRE_SAVE_PREFIX) && entry.name.endsWith('.json'))
                .map(async (entry) => {
                    const filePath = path.join(backupDir, entry.name);
                    const stat = await fs.stat(filePath);
                    return { filePath, name: entry.name, mtimeMs: stat.mtimeMs };
                }),
        );

        candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
        for (const candidate of candidates) {
            try {
                return {
                    filePath: candidate.filePath,
                    settings: await readSettingsFile(candidate.filePath),
                };
            } catch (err) {
                console.warn('[UserData] Ignoring invalid settings backup', candidate.filePath, err);
            }
        }
    } catch (err) {
        if (!isMissingFileError(err)) {
            console.warn('[UserData] Failed to inspect settings backups', err);
        }
    }

    return null;
}

async function saveSettingsNow(settings: UserSettings): Promise<void> {
    const normalized = normalizeSettings(settings);
    try {
        const current = await readSettingsFile(getUserDataPath(SETTINGS_FILE));
        if (!('customSongsPath' in settings) && current.customSongsPath) {
            normalized.customSongsPath = current.customSongsPath;
        }
        if (!('customRuntimePath' in settings) && current.customRuntimePath) {
            normalized.customRuntimePath = current.customRuntimePath;
        }
        if (!('separationEngine' in settings) && current.separationEngine) {
            normalized.separationEngine = current.separationEngine;
            if (!normalized.customRuntimePath && current.separationEngine.customRuntimePath) {
                normalized.customRuntimePath = current.separationEngine.customRuntimePath;
            }
        } else if (normalized.separationEngine && !normalized.separationEngine.customRuntimePath && (current.separationEngine?.customRuntimePath || current.customRuntimePath)) {
            normalized.separationEngine.customRuntimePath = current.separationEngine?.customRuntimePath || current.customRuntimePath;
        }
        const preservedKeys = [
            'ignoredVersion',
            'pendingUpdateTargetVersion',
            'pendingUpdateFromVersion',
            'pendingUpdateReleaseNotes',
        ] as const;
        for (const key of preservedKeys) {
            if (!(key in settings) && current[key] !== undefined) {
                (normalized as any)[key] = current[key];
            }
        }
    } catch {
        // Ignore if settings file does not exist or cannot be read
    }
    await createPreSaveBackupIfNeeded();
    await writeSettingsAtomic(normalized);
    await pruneSettingsBackups();
}

async function quarantineCorruptDataFile(filePath: string, label: string): Promise<string | undefined> {
    try {
        const backupDir = getSettingsBackupDirPath();
        await fs.mkdir(backupDir, { recursive: true });
        const quarantinedPath = path.join(backupDir, `${label}-corrupt-${Date.now()}.json`);
        await fs.copyFile(filePath, quarantinedPath);
        return quarantinedPath;
    } catch (err) {
        console.warn(`[UserData] Failed to quarantine corrupt ${label} file`, err);
        return undefined;
    }
}

export async function saveFavorites(songIds: string[]): Promise<void> {
    try {
        await writeAtomic(getUserDataPath(FAVORITES_FILE), JSON.stringify(songIds, null, 2));
    } catch (err) {
        console.error('[UserData] Failed to save favorites', err);
    }
}

export async function loadFavorites(): Promise<string[]> {
    const filePath = getUserDataPath(FAVORITES_FILE);
    try {
        const content = await fs.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(content);
        if (!Array.isArray(parsed)) {
            console.warn('[UserData] favorites.json is not an array; quarantining');
            await quarantineCorruptDataFile(filePath, 'favorites');
            return [];
        }
        return parsed as string[];
    } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return [];
        }
        console.error('[UserData] Failed to load favorites', err);
        await quarantineCorruptDataFile(filePath, 'favorites');
        return [];
    }
}

export async function saveHistory(songIds: string[]): Promise<void> {
    try {
        await writeAtomic(getUserDataPath(HISTORY_FILE), JSON.stringify(songIds, null, 2));
    } catch (err) {
        console.error('[UserData] Failed to save history', err);
    }
}

export async function loadHistory(): Promise<string[]> {
    const filePath = getUserDataPath(HISTORY_FILE);
    try {
        const content = await fs.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(content);
        if (!Array.isArray(parsed)) {
            console.warn('[UserData] history.json is not an array; quarantining');
            await quarantineCorruptDataFile(filePath, 'history');
            return [];
        }
        return parsed as string[];
    } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return [];
        }
        console.error('[UserData] Failed to load history', err);
        await quarantineCorruptDataFile(filePath, 'history');
        return [];
    }
}

export interface LyricStyleConfig {
    fontSize: number;
    inactiveColor: string;
    activeColor: string;
    activeGlowColor: string;
    strokeColor: string;
    strokeWidth: number;
}

export interface UserSettings {
    separationQuality: 'high' | 'normal' | 'fast';
    language?: SupportedLanguage;
    ignoredVersion?: string;
    lyricStyles?: LyricStyleConfig;
    songPreferences?: Record<string, { furigana?: boolean; romaji?: boolean }>;
    hotkeys?: HotkeyConfig;
    songListViews?: SongListViewConfigs;
    overlayTemplates?: OverlayTemplatesConfig;
    analytics?: AnalyticsSettings;
    separationEngine?: {
        mode: 'gpu' | 'cpu';
        installedAt?: string;
        vramMb?: number;
        gpuModel?: string;
        customRuntimePath?: string;
    };
    customSongsPath?: string;
    customRuntimePath?: string;
    vocalRange?: UserVocalRange;
    vocalRangeAutoShow?: boolean;
    volumeNormalization?: boolean;
    targetLoudnessPreset?: 'standard' | 'voice_priority' | 'gentle' | 'custom';
    targetLoudnessCustom?: number;
    pendingUpdateTargetVersion?: string;
    pendingUpdateFromVersion?: string;
    pendingUpdateReleaseNotes?: string | Array<{ note?: string }>;
}

export function saveSettings(settings: UserSettings): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const waiter = { resolve, reject };
        if (pendingSettingsSave) {
            pendingSettingsSave.settings = settings;
            pendingSettingsSave.waiters.push(waiter);
            return;
        }

        pendingSettingsSave = {
            timer: null,
            settings,
            waiters: [waiter],
        };

        const executeSave = async () => {
            if (!pendingSettingsSave) return;
            const currentSave = pendingSettingsSave;
            pendingSettingsSave = null;
            if (currentSave.timer) {
                clearTimeout(currentSave.timer);
                currentSave.timer = null;
            }

            try {
                await saveSettingsNow(currentSave.settings);
                currentSave.waiters.forEach((w) => w.resolve());
            } catch (err) {
                console.error('[UserData] Failed to save settings', err);
                currentSave.waiters.forEach((w) => w.reject(err));
            }
        };

        settingsWriteChain = settingsWriteChain
            .then(executeSave, executeSave)
            .catch(() => {});
    });
}

export async function flushPendingUserDataWrites(): Promise<void> {
    if (pendingSettingsSave) {
        if (pendingSettingsSave.timer) {
            clearTimeout(pendingSettingsSave.timer);
            pendingSettingsSave.timer = null;
        }
        const current = pendingSettingsSave;
        pendingSettingsSave = null;
        try {
            await saveSettingsNow(current.settings);
            current.waiters.forEach((w) => w.resolve());
        } catch (err) {
            current.waiters.forEach((w) => w.reject(err));
        }
    }
    await settingsWriteChain.catch(() => {});
    await Promise.allSettled(Array.from(fileWriteQueues.values()));
}

export async function loadSettingsWithMeta(): Promise<SettingsLoadResult> {
    const sourcePath = getUserDataPath(SETTINGS_FILE);

    try {
        return {
            settings: await readSettingsFile(sourcePath),
            status: 'ok',
            sourcePath,
            unsafeToAutoPersist: false,
        };
    } catch (err) {
        if (isMissingFileError(err)) {
            console.warn('[UserData] settings.json is missing; using defaults without auto-persist');
            return {
                settings: createDefaultSettings(),
                status: 'missing',
                sourcePath,
                unsafeToAutoPersist: true,
            };
        }

        console.warn('[UserData] Failed to load settings.json; attempting backup restore', err);
        const quarantinedPath = await quarantineCorruptSettings(sourcePath);
        const backup = await findNewestValidSettingsBackup();
        if (backup) {
            await writeSettingsAtomic(backup.settings);
            console.warn('[UserData] Restored settings.json from backup', backup.filePath);
            return {
                settings: backup.settings,
                status: 'restored-from-backup',
                sourcePath,
                backupPath: backup.filePath,
                quarantinedPath,
                unsafeToAutoPersist: false,
            };
        }

        console.warn('[UserData] No valid settings backup found; using defaults without auto-persist');
        return {
            settings: createDefaultSettings(),
            status: 'corrupt-defaulted',
            sourcePath,
            quarantinedPath,
            unsafeToAutoPersist: true,
        };
    }
}

export async function loadSettings(): Promise<UserSettings> {
    const result = await loadSettingsWithMeta();
    return result.settings;
}

export function __resetSettingsPersistenceForTests(): void {
    settingsBackupCounter = 0;
    didCreatePreSaveBackup = false;
    atomicWriteCounter = 0;
    fileWriteQueues.clear();
    if (pendingSettingsSave?.timer) {
        clearTimeout(pendingSettingsSave.timer);
    }
    pendingSettingsSave = null;
    settingsWriteChain = Promise.resolve();
}

export interface Playlist {
    id: string;
    name: string;
    description?: string;
    songIds: string[];
}

const PLAYLISTS_FILE = 'playlists.json';

export async function savePlaylists(playlists: Playlist[]): Promise<void> {
    try {
        await writeAtomic(getUserDataPath(PLAYLISTS_FILE), JSON.stringify(playlists, null, 2));
    } catch (err) {
        console.error('[UserData] Failed to save playlists', err);
    }
}

export async function loadPlaylists(): Promise<Playlist[]> {
    const filePath = getUserDataPath(PLAYLISTS_FILE);
    try {
        const content = await fs.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(content);
        if (!Array.isArray(parsed)) {
            console.warn('[UserData] playlists.json is not an array; quarantining');
            await quarantineCorruptDataFile(filePath, 'playlists');
            return [];
        }
        return parsed as Playlist[];
    } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return [];
        }
        console.error('[UserData] Failed to load playlists, quarantining', err);
        await quarantineCorruptDataFile(filePath, 'playlists');
        return [];
    }
}
