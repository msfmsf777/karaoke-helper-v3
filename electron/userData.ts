import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { HotkeyConfig, mergeHotkeyConfig } from '../shared/hotkeys';
import { SongListViewConfigs, mergeSongListViewConfigs } from '../shared/songListView';
import { OverlayTemplatesConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { SupportedLanguage, normalizeLanguage } from '../shared/i18n';
import { AnalyticsSettings, createDefaultAnalyticsSettings, normalizeAnalyticsSettings } from '../shared/analytics';
import { type BgmSettings, DEFAULT_BGM_SETTINGS, normalizeBgmSettings } from '../shared/bgm';
import type { UserVocalRange } from '../shared/vocalRange';
import type { LyricsAlignDevice } from '../shared/lyricsAlignTypes';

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
const MAX_LIST_PRE_SAVE_BACKUPS = 20;

export type SettingsLoadStatus = 'ok' | 'missing' | 'restored-from-backup' | 'corrupt-defaulted';

export interface SettingsLoadResult {
    settings: UserSettings;
    status: SettingsLoadStatus;
    sourcePath: string;
    backupPath?: string;
    quarantinedPath?: string;
    unsafeToAutoPersist: boolean;
}

export interface WriteAtomicOptions {
    backupLabel?: string;
    maxPreSaveBackups?: number;
    validateExisting?: (parsed: unknown) => boolean;
}

export interface RecoveryReadResult<T> {
    data: T | null;
    status: SettingsLoadStatus;
    sourcePath: string;
    backupPath?: string;
    quarantinedPath?: string;
}

let settingsBackupCounter = 0;
const didCreatePreSaveBackupByLabel = new Set<string>();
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
        bgm: { ...DEFAULT_BGM_SETTINGS },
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
        bgm: normalizeBgmSettings(parsed.bgm),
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

async function writeRawAtomicFile(targetPath: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${++atomicWriteCounter}.tmp`;
    let handle: fs.FileHandle | null = null;
    try {
        handle = await fs.open(tmpPath, 'w');
        await handle.writeFile(content, 'utf-8');
        try {
            await handle.sync();
        } catch (syncErr) {
            console.warn('[UserData] Failed to flush atomic temp file before rename', tmpPath, syncErr);
        }
        await handle.close();
        handle = null;
        await fs.rename(tmpPath, targetPath);
    } catch (err) {
        if (handle) {
            try { await handle.close(); } catch { /* ignore close errors during cleanup */ }
            handle = null;
        }
        try { await fs.unlink(tmpPath); } catch { /* ignore tmp cleanup errors */ }
        throw err;
    }
}

async function writeAtomicOnce(filePath: string, content: string, options?: WriteAtomicOptions): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${++atomicWriteCounter}.tmp`;
    let handle: fs.FileHandle | null = null;

    // Step 1: Stage & fsync new payload to .tmp
    try {
        handle = await fs.open(tmpPath, 'w');
        await handle.writeFile(content, 'utf-8');
        try {
            await handle.sync();
        } catch (syncErr) {
            console.warn('[UserData] Failed to flush atomic temp file before rename', tmpPath, syncErr);
        }
        await handle.close();
        handle = null;
    } catch (err) {
        if (handle) {
            try { await handle.close(); } catch {}
            handle = null;
        }
        try { await fs.unlink(tmpPath); } catch {}
        throw err;
    }

    // Step 2: Validated Rotation of Current filePath -> ${filePath}.bak & Rolling Pre-Save Snapshot
    try {
        const existingContent = await fs.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(existingContent);
        const isValid = options?.validateExisting
            ? options.validateExisting(parsed)
            : (parsed !== null && typeof parsed === 'object');

        if (isValid) {
            try {
                await writeRawAtomicFile(`${filePath}.bak`, existingContent);
            } catch (bakErr) {
                console.warn('[UserData] Failed to write backup file', `${filePath}.bak`, bakErr);
            }

            if (options?.backupLabel && !didCreatePreSaveBackupByLabel.has(options.backupLabel)) {
                didCreatePreSaveBackupByLabel.add(options.backupLabel);
                try {
                    const backupDir = getSettingsBackupDir();
                    await fs.mkdir(backupDir, { recursive: true });
                    const backupPath = path.join(backupDir, `${options.backupLabel}-pre-save-${createTimestamp()}.json`);
                    await writeRawAtomicFile(backupPath, existingContent);
                    const maxBackups = options.maxPreSaveBackups ?? (options.backupLabel === 'settings' ? MAX_PRE_SAVE_BACKUPS : MAX_LIST_PRE_SAVE_BACKUPS);
                    await pruneBackupsByPrefix(`${options.backupLabel}-pre-save-`, maxBackups);
                } catch (preSaveErr) {
                    console.warn('[UserData] Failed to create rolling pre-save backup', options.backupLabel, preSaveErr);
                }
            }
        }
    } catch {
        // Current file does not exist, cannot be read, or is invalid JSON; do not rotate to .bak or create pre-save backup
    }

    // Step 3: Atomic Commit
    try {
        await fs.rename(tmpPath, filePath);
    } catch (renameErr) {
        try { await fs.unlink(tmpPath); } catch {}
        throw renameErr;
    }

    // Step 4: First-Save .bak Seeding
    try {
        await fs.access(`${filePath}.bak`);
    } catch {
        try {
            await writeRawAtomicFile(`${filePath}.bak`, content);
        } catch (seedErr) {
            console.warn('[UserData] Failed to seed backup file', `${filePath}.bak`, seedErr);
        }
    }
}

export function writeAtomic(filePath: string, data: string, options?: WriteAtomicOptions): Promise<void> {
    const resolvedPath = path.isAbsolute(filePath) ? filePath : getUserDataPath(filePath);
    const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    const previous = fileWriteQueues.get(resolvedPath) ?? Promise.resolve();
    const current = previous
        .catch(() => {})
        .then(() => writeAtomicOnce(resolvedPath, content, options))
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
    await writeAtomic(filePath, JSON.stringify(data, null, 2), {
        backupLabel: 'settings',
        maxPreSaveBackups: MAX_PRE_SAVE_BACKUPS,
        validateExisting: (p) => Boolean(p && typeof p === 'object' && !Array.isArray(p)),
    });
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

        await Promise.all(
            files
                .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name))
                .slice(keep)
                .map((file) =>
                    fs.unlink(file.filePath).catch((err) => {
                        console.warn('[UserData] Failed to prune settings backup', file.filePath, err);
                    }),
                ),
        );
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

export async function readJsonWithRecovery<T>(
    filePath: string,
    options: {
        label: string;
        validate: (parsed: unknown) => parsed is T;
        restoreOnRecover?: boolean;
    },
): Promise<RecoveryReadResult<T>> {
    const resolvedPath = path.isAbsolute(filePath) ? filePath : getUserDataPath(filePath);
    let corruptPrimary = false;
    let quarantinedPath: string | undefined;

    // Tier 1 (Primary filePath)
    try {
        const content = await fs.readFile(resolvedPath, 'utf-8');
        const parsed = JSON.parse(content);
        if (options.validate(parsed)) {
            return {
                data: parsed,
                status: 'ok',
                sourcePath: resolvedPath,
            };
        }
        corruptPrimary = true;
    } catch (err) {
        if (isMissingFileError(err)) {
            corruptPrimary = false;
        } else {
            corruptPrimary = true;
        }
    }

    if (corruptPrimary) {
        try {
            const backupDir = getSettingsBackupDir();
            await fs.mkdir(backupDir, { recursive: true });
            quarantinedPath = path.join(backupDir, `${options.label}-corrupt-${createTimestamp()}.json`);
            await fs.copyFile(resolvedPath, quarantinedPath);
            await pruneBackupsByPrefix(`${options.label}-corrupt-`, MAX_CORRUPT_BACKUPS);
        } catch (quarantineErr) {
            console.warn(`[UserData] Failed to quarantine corrupt ${options.label} file`, quarantineErr);
        }
    }

    // Tier 2 (Companion ${filePath}.bak)
    const bakPath = `${resolvedPath}.bak`;
    try {
        const bakContent = await fs.readFile(bakPath, 'utf-8');
        const bakParsed = JSON.parse(bakContent);
        if (options.validate(bakParsed)) {
            if (options.restoreOnRecover !== false) {
                await writeRawAtomicFile(resolvedPath, JSON.stringify(bakParsed, null, 2)).catch((err) => {
                    console.warn(`[UserData] Failed to restore ${options.label} from .bak`, err);
                });
            }
            return {
                data: bakParsed,
                status: 'restored-from-backup',
                sourcePath: resolvedPath,
                backupPath: bakPath,
                quarantinedPath,
            };
        }
    } catch {
        // Companion .bak missing or invalid
    }

    // Tier 3 (Rolling Session Backups settings-backups/${options.label}-pre-save-*.json, newest to oldest)
    const backupDir = getSettingsBackupDir();
    try {
        const entries = await fs.readdir(backupDir, { withFileTypes: true });
        const prefix = `${options.label}-pre-save-`;
        const candidates = await Promise.all(
            entries
                .filter((entry) => entry.isFile() && entry.name.startsWith(prefix) && entry.name.endsWith('.json'))
                .map(async (entry) => {
                    const candidatePath = path.join(backupDir, entry.name);
                    const stat = await fs.stat(candidatePath);
                    return { filePath: candidatePath, name: entry.name, mtimeMs: stat.mtimeMs };
                }),
        );

        candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
        for (const candidate of candidates) {
            try {
                const candidateContent = await fs.readFile(candidate.filePath, 'utf-8');
                const candidateParsed = JSON.parse(candidateContent);
                if (options.validate(candidateParsed)) {
                    if (options.restoreOnRecover !== false) {
                        await writeRawAtomicFile(resolvedPath, JSON.stringify(candidateParsed, null, 2)).catch((err) => {
                            console.warn(`[UserData] Failed to restore ${options.label} from rolling backup`, err);
                        });
                    }
                    return {
                        data: candidateParsed,
                        status: 'restored-from-backup',
                        sourcePath: resolvedPath,
                        backupPath: candidate.filePath,
                        quarantinedPath,
                    };
                }
            } catch {
                // Invalid candidate, try next
            }
        }
    } catch (err) {
        if (!isMissingFileError(err)) {
            console.warn(`[UserData] Failed to inspect backups for ${options.label}`, err);
        }
    }

    // Fallback (No Valid Tier Found)
    return {
        data: null,
        status: corruptPrimary ? 'corrupt-defaulted' : 'missing',
        sourcePath: resolvedPath,
        quarantinedPath,
    };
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
            'lyricsAlign',
        ] as const;
        for (const key of preservedKeys) {
            if (!(key in settings) && current[key] !== undefined) {
                (normalized as any)[key] = current[key];
            }
        }
    } catch {
        // Ignore if settings file does not exist or cannot be read
    }
    await writeSettingsAtomic(normalized);
    await pruneSettingsBackups();
}

export async function saveFavorites(songIds: string[]): Promise<void> {
    try {
        await writeAtomic(getUserDataPath(FAVORITES_FILE), JSON.stringify(songIds, null, 2), {
            backupLabel: 'favorites',
            validateExisting: Array.isArray,
        });
    } catch (err) {
        console.error('[UserData] Failed to save favorites', err);
    }
}

export async function loadFavorites(): Promise<string[]> {
    const filePath = getUserDataPath(FAVORITES_FILE);
    try {
        const res = await readJsonWithRecovery<string[]>(filePath, {
            label: 'favorites',
            validate: (p): p is string[] => Array.isArray(p),
        });
        return res.data ?? [];
    } catch (err) {
        console.error('[UserData] Failed to load favorites', err);
        return [];
    }
}

export async function saveHistory(songIds: string[]): Promise<void> {
    try {
        await writeAtomic(getUserDataPath(HISTORY_FILE), JSON.stringify(songIds, null, 2), {
            backupLabel: 'history',
            validateExisting: Array.isArray,
        });
    } catch (err) {
        console.error('[UserData] Failed to save history', err);
    }
}

export async function loadHistory(): Promise<string[]> {
    const filePath = getUserDataPath(HISTORY_FILE);
    try {
        const res = await readJsonWithRecovery<string[]>(filePath, {
            label: 'history',
            validate: (p): p is string[] => Array.isArray(p),
        });
        return res.data ?? [];
    } catch (err) {
        console.error('[UserData] Failed to load history', err);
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
    bgm?: BgmSettings;
    /** Limited-time overlay effects (shared/overlaySeason.ts); sent to the overlay pages as is. */
    overlaySeason?: unknown;
    /** Lyrics auto-align (Smart Lyrics, Beta). */
    lyricsAlign?: { device?: LyricsAlignDevice };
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
    const result = await readJsonWithRecovery<UserSettings>(sourcePath, {
        label: 'settings',
        validate: (p): p is UserSettings => Boolean(p && typeof p === 'object' && !Array.isArray(p)),
    });

    if (result.data) {
        const normalized = normalizeSettings(result.data);
        if (result.status === 'restored-from-backup') {
            await writeRawAtomicFile(sourcePath, JSON.stringify(normalized, null, 2)).catch((err) => {
                console.warn('[UserData] Failed to write normalized restored settings', err);
            });
        }
        return {
            settings: normalized,
            status: result.status,
            sourcePath,
            backupPath: result.backupPath,
            quarantinedPath: result.quarantinedPath,
            unsafeToAutoPersist: false,
        };
    }

    return {
        settings: createDefaultSettings(),
        status: result.status,
        sourcePath,
        quarantinedPath: result.quarantinedPath,
        unsafeToAutoPersist: true,
    };
}

export async function loadSettings(): Promise<UserSettings> {
    const result = await loadSettingsWithMeta();
    return result.settings;
}

export function __resetSettingsPersistenceForTests(): void {
    settingsBackupCounter = 0;
    didCreatePreSaveBackupByLabel.clear();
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
        await writeAtomic(getUserDataPath(PLAYLISTS_FILE), JSON.stringify(playlists, null, 2), {
            backupLabel: 'playlists',
            validateExisting: Array.isArray,
        });
    } catch (err) {
        console.error('[UserData] Failed to save playlists', err);
    }
}

export async function loadPlaylists(): Promise<Playlist[]> {
    const filePath = getUserDataPath(PLAYLISTS_FILE);
    try {
        const res = await readJsonWithRecovery<Playlist[]>(filePath, {
            label: 'playlists',
            validate: (p): p is Playlist[] => Array.isArray(p),
        });
        return res.data ?? [];
    } catch (err) {
        console.error('[UserData] Failed to load playlists', err);
        return [];
    }
}
