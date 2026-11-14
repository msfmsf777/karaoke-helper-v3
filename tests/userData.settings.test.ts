import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_OVERLAY_DESIGN_ID,
  createDefaultOverlayTemplatesConfig,
  createLyricsDesign,
  createSetlistDesign,
} from '../shared/overlayTemplates';
import type { UserSettings } from '../electron/userData';
import { ANALYTICS_NOTICE_VERSION } from '../shared/analytics';

const electronMock = vi.hoisted(() => ({
  getPath: vi.fn(),
}));

vi.mock('electron', () => ({
  app: {
    getPath: electronMock.getPath,
  },
}));

import {
  __resetSettingsPersistenceForTests,
  loadFavorites,
  loadHistory,
  loadPlaylists,
  loadSettingsWithMeta,
  saveFavorites,
  saveHistory,
  savePlaylists,
  saveSettings,
  type Playlist,
} from '../electron/userData';
import { loadQueue, saveQueue } from '../electron/queue';

const BACKUP_DIR = 'settings-backups';

let tempRoot: string;

const settingsPath = () => path.join(tempRoot, 'settings.json');
const backupDir = () => path.join(tempRoot, BACKUP_DIR);

async function writeJson(filePath: string, value: unknown) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(value, null, 2), 'utf-8');
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await fs.readFile(filePath, 'utf-8')) as T;
}

async function expectMissing(filePath: string) {
  await expect(fs.access(filePath)).rejects.toThrow();
}

function customSettings(label: string): UserSettings {
  const base = createDefaultOverlayTemplatesConfig();
  const lyricsId = `lyrics-${label}`;
  const setlistId = `setlist-${label}`;
  const lyricsDesign = createLyricsDesign(lyricsId, `Lyrics ${label}`, base.lyricsDesigns[0]);
  const setlistDesign = createSetlistDesign(setlistId, `Setlist ${label}`, base.setlistDesigns[0]);

  return {
    separationQuality: label.includes('high') ? 'high' : 'normal',
    language: 'en',
    overlayTemplates: {
      ...base,
      activeLyricsDesignId: lyricsId,
      activeSetlistDesignId: setlistId,
      lyricsDesigns: [base.lyricsDesigns[0], lyricsDesign],
      setlistDesigns: [base.setlistDesigns[0], setlistDesign],
    },
  };
}

describe('fail-safe settings persistence', () => {
  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'khelper-settings-'));
    electronMock.getPath.mockReturnValue(tempRoot);
    __resetSettingsPersistenceForTests();
  });

  afterEach(async () => {
    __resetSettingsPersistenceForTests();
    electronMock.getPath.mockReset();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('loads custom v2 overlay templates without replacing them', async () => {
    await writeJson(settingsPath(), customSettings('current'));

    const result = await loadSettingsWithMeta();

    expect(result.status).toBe('ok');
    expect(result.unsafeToAutoPersist).toBe(false);
    expect(result.settings.overlayTemplates?.activeLyricsDesignId).toBe('lyrics-current');
    expect(result.settings.overlayTemplates?.activeSetlistDesignId).toBe('setlist-current');
    expect(result.settings.overlayTemplates?.lyricsDesigns.some((design) => design.id === 'lyrics-current')).toBe(true);
    expect(result.settings.overlayTemplates?.setlistDesigns.some((design) => design.id === 'setlist-current')).toBe(true);
  });

  it('does not create settings when the file is missing', async () => {
    const result = await loadSettingsWithMeta();

    expect(result.status).toBe('missing');
    expect(result.unsafeToAutoPersist).toBe(true);
    expect(result.settings.analytics).toEqual({
      consent: 'unset',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    });
    expect(result.settings.overlayTemplates?.activeLyricsDesignId).toBe(DEFAULT_OVERLAY_DESIGN_ID);
    await expectMissing(settingsPath());
  });

  it('migrates older settings to unset analytics consent without changing the source file on load', async () => {
    const legacy = customSettings('pre-analytics');
    await writeJson(settingsPath(), legacy);

    const result = await loadSettingsWithMeta();
    const stored = await readJson<UserSettings>(settingsPath());

    expect(result.settings.analytics).toEqual({
      consent: 'unset',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    });
    expect(stored.analytics).toBeUndefined();
  });

  it('migrates legacy combined overlay designs into lyrics and setlist designs', async () => {
    await writeJson(settingsPath(), {
      separationQuality: 'normal',
      overlayTemplates: {
        activeDesignId: 'legacy-main',
        designs: [
          {
            id: 'legacy-main',
            name: 'Legacy Main',
            shared: { accentColor: '#21d07a' },
            lyrics: { lineMode: 'fill' },
            setlist: { templateId: 'classic_list' },
          },
        ],
      },
    });

    const result = await loadSettingsWithMeta();

    expect(result.status).toBe('ok');
    expect(result.settings.overlayTemplates?.activeLyricsDesignId).toBe('legacy-main');
    expect(result.settings.overlayTemplates?.activeSetlistDesignId).toBe('legacy-main');
    expect(result.settings.overlayTemplates?.lyricsDesigns.some((design) => design.id === 'legacy-main')).toBe(true);
    expect(result.settings.overlayTemplates?.setlistDesigns.some((design) => design.id === 'legacy-main')).toBe(true);
  });

  it('restores the newest valid backup when settings are corrupt', async () => {
    await fs.mkdir(backupDir(), { recursive: true });
    const oldBackup = path.join(backupDir(), 'settings-pre-save-20260101000000000.json');
    const newBackup = path.join(backupDir(), 'settings-pre-save-20260102000000000.json');
    await writeJson(oldBackup, customSettings('old'));
    await writeJson(newBackup, customSettings('new-high'));
    await fs.utimes(oldBackup, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
    await fs.utimes(newBackup, new Date('2026-01-02T00:00:00Z'), new Date('2026-01-02T00:00:00Z'));
    await fs.writeFile(settingsPath(), '{ broken json', 'utf-8');

    const result = await loadSettingsWithMeta();
    const restored = await readJson<UserSettings>(settingsPath());

    expect(result.status).toBe('restored-from-backup');
    expect(result.unsafeToAutoPersist).toBe(false);
    expect(result.backupPath).toBe(newBackup);
    expect(result.quarantinedPath).toBeTruthy();
    await fs.access(result.quarantinedPath!);
    expect(result.settings.overlayTemplates?.activeLyricsDesignId).toBe('lyrics-new-high');
    expect(restored.overlayTemplates?.activeLyricsDesignId).toBe('lyrics-new-high');
  });

  it('preserves corrupt settings and blocks auto-persist when no backup can restore them', async () => {
    const corruptContent = '{ broken json';
    await fs.writeFile(settingsPath(), corruptContent, 'utf-8');

    const result = await loadSettingsWithMeta();

    expect(result.status).toBe('corrupt-defaulted');
    expect(result.unsafeToAutoPersist).toBe(true);
    expect(await fs.readFile(settingsPath(), 'utf-8')).toBe(corruptContent);
    expect(result.quarantinedPath).toBeTruthy();
    expect(await fs.readFile(result.quarantinedPath!, 'utf-8')).toBe(corruptContent);
  });

  it('serializes overlapping saves and keeps the newest settings payload', async () => {
    await writeJson(settingsPath(), customSettings('initial'));

    await Promise.all(
      Array.from({ length: 12 }, (_, index) => saveSettings(customSettings(`queued-${index}`))),
    );

    const saved = await readJson<UserSettings>(settingsPath());
    const files = await fs.readdir(tempRoot);

    expect(saved.overlayTemplates?.activeLyricsDesignId).toBe('lyrics-queued-11');
    expect(saved.overlayTemplates?.activeSetlistDesignId).toBe('setlist-queued-11');
    expect(files.filter((file) => file.includes('.tmp')).length).toBe(0);
  });

  it('bounds settings backups after saves', async () => {
    await writeJson(settingsPath(), customSettings('initial'));
    await fs.mkdir(backupDir(), { recursive: true });
    for (let index = 0; index < 60; index += 1) {
      await writeJson(path.join(backupDir(), `settings-pre-save-202601010000${String(index).padStart(2, '0')}.json`), customSettings(`pre-${index}`));
    }
    for (let index = 0; index < 14; index += 1) {
      await fs.writeFile(path.join(backupDir(), `settings-corrupt-202601010001${String(index).padStart(2, '0')}.json`), '{ broken', 'utf-8');
    }

    await saveSettings(customSettings('after-prune'));

    const backups = await fs.readdir(backupDir());
    expect(backups.filter((file) => file.startsWith('settings-pre-save-')).length).toBeLessThanOrEqual(50);
    expect(backups.filter((file) => file.startsWith('settings-corrupt-')).length).toBeLessThanOrEqual(10);
  });

  it('preserves customSongsPath when frontend saves settings without specifying it', async () => {
    const initial = customSettings('with-path');
    initial.customSongsPath = 'C:\\Custom\\Music\\Folder';
    await writeJson(settingsPath(), initial);

    // Frontend UserDataContext saves settings without customSongsPath
    const frontendPayload = customSettings('frontend-update');
    delete frontendPayload.customSongsPath;
    await saveSettings(frontendPayload);

    const saved = await readJson<UserSettings>(settingsPath());
    expect(saved.customSongsPath).toBe('C:\\Custom\\Music\\Folder');
    expect(saved.overlayTemplates?.activeLyricsDesignId).toBe('lyrics-frontend-update');
  });

  it('preserves separationEngine and customRuntimePath when frontend saves settings without specifying them', async () => {
    const initial = customSettings('with-runtime');
    initial.separationEngine = {
      mode: 'gpu',
      customRuntimePath: 'C:\\Custom\\AI-Runtime',
    };
    await writeJson(settingsPath(), initial);

    // Frontend UserDataContext saves settings without separationEngine
    const frontendPayload = customSettings('frontend-update');
    delete (frontendPayload as Record<string, unknown>).separationEngine;
    delete (frontendPayload as Record<string, unknown>).customRuntimePath;
    await saveSettings(frontendPayload);

    const saved = await readJson<UserSettings>(settingsPath());
    expect(saved.separationEngine?.customRuntimePath).toBe('C:\\Custom\\AI-Runtime');
    expect(saved.customRuntimePath).toBe('C:\\Custom\\AI-Runtime');
    expect(saved.separationEngine?.mode).toBe('gpu');
  });

  it('persists volumeNormalization, targetLoudnessPreset, and targetLoudnessCustom', async () => {
    const initial = customSettings('norm-test');
    initial.volumeNormalization = true;
    initial.targetLoudnessPreset = 'voice_priority';
    initial.targetLoudnessCustom = -16.5;
    await saveSettings(initial);

    const result = await loadSettingsWithMeta();
    expect(result.status).toBe('ok');
    expect(result.settings.volumeNormalization).toBe(true);
    expect(result.settings.targetLoudnessPreset).toBe('voice_priority');
    expect(result.settings.targetLoudnessCustom).toBe(-16.5);
  });

  it('preserves ignoredVersion and pendingUpdate fields on frontend save and allows explicit undefined to clear them', async () => {
    const initial = customSettings('with-updater');
    initial.ignoredVersion = '3.4.0';
    initial.pendingUpdateTargetVersion = '3.5.0';
    initial.pendingUpdateFromVersion = '3.4.0';
    initial.pendingUpdateReleaseNotes = 'Bug fixes';
    await writeJson(settingsPath(), initial);

    // Frontend save omits updater fields
    const frontendPayload = customSettings('frontend-update');
    await saveSettings(frontendPayload);

    const savedAfterFrontend = await readJson<UserSettings>(settingsPath());
    expect(savedAfterFrontend.ignoredVersion).toBe('3.4.0');
    expect(savedAfterFrontend.pendingUpdateTargetVersion).toBe('3.5.0');
    expect(savedAfterFrontend.pendingUpdateFromVersion).toBe('3.4.0');
    expect(savedAfterFrontend.pendingUpdateReleaseNotes).toBe('Bug fixes');

    // Updater clears pendingUpdate fields via explicit undefined
    savedAfterFrontend.pendingUpdateTargetVersion = undefined;
    savedAfterFrontend.pendingUpdateFromVersion = undefined;
    savedAfterFrontend.pendingUpdateReleaseNotes = undefined;
    await saveSettings(savedAfterFrontend);

    const savedAfterClear = await readJson<UserSettings>(settingsPath());
    expect(savedAfterClear.ignoredVersion).toBe('3.4.0');
    expect(savedAfterClear.pendingUpdateTargetVersion).toBeUndefined();
    expect(savedAfterClear.pendingUpdateFromVersion).toBeUndefined();
    expect(savedAfterClear.pendingUpdateReleaseNotes).toBeUndefined();
  });

  it('quarantines corrupt favorites.json instead of silently losing it without backup', async () => {
    const favPath = path.join(tempRoot, 'favorites.json');
    await fs.writeFile(favPath, '{ corrupt favorites', 'utf-8');

    const loaded = await loadFavorites();
    expect(loaded).toEqual([]);

    const backups = await fs.readdir(backupDir());
    expect(backups.some((file) => file.startsWith('favorites-corrupt-'))).toBe(true);

    await Promise.all([
      saveFavorites(['song-1']),
      saveFavorites(['song-1', 'song-2']),
      saveFavorites(['song-1', 'song-2', 'song-3']),
    ]);
    expect(await loadFavorites()).toEqual(['song-1', 'song-2', 'song-3']);
  });

  it('seeds favorites.json.bak on first save and restores from .bak when primary is corrupt', async () => {
    const favPath = path.join(tempRoot, 'favorites.json');
    const favBakPath = path.join(tempRoot, 'favorites.json.bak');

    // First save seeds .bak
    await saveFavorites(['song-1', 'song-2']);

    expect(await readJson<string[]>(favPath)).toEqual(['song-1', 'song-2']);
    expect(await readJson<string[]>(favBakPath)).toEqual(['song-1', 'song-2']);

    // Corrupt primary
    await fs.writeFile(favPath, '{ broken favorites', 'utf-8');

    // loadFavorites should restore from .bak
    const loaded = await loadFavorites();
    expect(loaded).toEqual(['song-1', 'song-2']);

    // Primary should be restored on disk
    expect(await readJson<string[]>(favPath)).toEqual(['song-1', 'song-2']);

    // Corrupt file should be quarantined
    const backups = await fs.readdir(backupDir());
    expect(backups.some((file) => file.startsWith('favorites-corrupt-'))).toBe(true);
  });

  it('restores favorites, history, and playlists from rolling pre-save backups when primary and .bak are both deleted or corrupt', async () => {
    // 1. Favorites: save multiple times to ensure pre-save backup is created
    await saveFavorites(['fav-v1']);
    await saveFavorites(['fav-v2']);

    const favPath = path.join(tempRoot, 'favorites.json');
    const favBakPath = path.join(tempRoot, 'favorites.json.bak');

    // Destroy primary and .bak
    await fs.writeFile(favPath, '{ corrupt primary', 'utf-8');
    await fs.writeFile(favBakPath, '{ corrupt bak', 'utf-8');

    // Should restore from rolling pre-save backup (which captured fav-v1)
    const restoredFavs = await loadFavorites();
    expect(restoredFavs).toEqual(['fav-v1']);
    expect(await readJson<string[]>(favPath)).toEqual(['fav-v1']);

    // 2. History: save multiple times
    await saveHistory(['hist-v1']);
    await saveHistory(['hist-v2']);

    const histPath = path.join(tempRoot, 'history.json');
    const histBakPath = path.join(tempRoot, 'history.json.bak');

    await fs.unlink(histPath);
    await fs.unlink(histBakPath);

    const restoredHistory = await loadHistory();
    expect(restoredHistory).toEqual(['hist-v1']);
    expect(await readJson<string[]>(histPath)).toEqual(['hist-v1']);

    // 3. Playlists: save multiple times
    const initialPlaylists: Playlist[] = [{ id: 'p1', name: 'My List', songIds: ['s1'] }];
    const updatedPlaylists: Playlist[] = [{ id: 'p1', name: 'My List Updated', songIds: ['s1', 's2'] }];
    await savePlaylists(initialPlaylists);
    await savePlaylists(updatedPlaylists);

    const playPath = path.join(tempRoot, 'playlists.json');
    const playBakPath = path.join(tempRoot, 'playlists.json.bak');

    await fs.writeFile(playPath, '{ corrupt playlist', 'utf-8');
    await fs.unlink(playBakPath);

    const restoredPlaylists = await loadPlaylists();
    expect(restoredPlaylists).toEqual(initialPlaylists);
    expect(await readJson<Playlist[]>(playPath)).toEqual(initialPlaylists);
  });

  it('does not overwrite .bak with corrupt existing content during save', async () => {
    const favPath = path.join(tempRoot, 'favorites.json');
    const favBakPath = path.join(tempRoot, 'favorites.json.bak');

    await saveFavorites(['old-1', 'old-2']);
    expect(await readJson<string[]>(favBakPath)).toEqual(['old-1', 'old-2']);

    // Corrupt primary file externally
    await fs.writeFile(favPath, '{ broken json', 'utf-8');

    // Save new favorites
    await saveFavorites(['new-song']);

    // Primary should now be new-song
    expect(await readJson<string[]>(favPath)).toEqual(['new-song']);

    // .bak should NOT have been overwritten with broken json; it should retain old-1, old-2
    expect(await readJson<string[]>(favBakPath)).toEqual(['old-1', 'old-2']);
  });

  it('provides multi-tier backup and auto-recovery for queue', async () => {
    const queuePath = path.join(tempRoot, 'playback_queue.json');
    const queueBakPath = path.join(tempRoot, 'playback_queue.json.bak');

    // First save seeds .bak
    await saveQueue({ songIds: ['q1', 'q2'], currentIndex: 0 });
    expect(await readJson(queueBakPath)).toEqual({ songIds: ['q1', 'q2'], currentIndex: 0 });

    // Second save generates rolling pre-save backup
    await saveQueue({ songIds: ['q1', 'q2', 'q3'], currentIndex: 1 });

    // Corrupt primary; should restore from .bak (which had { songIds: ['q1', 'q2'], currentIndex: 0 })
    await fs.writeFile(queuePath, '{ broken queue', 'utf-8');
    const restoredFromBak = await loadQueue();
    expect(restoredFromBak).toEqual({ songIds: ['q1', 'q2'], currentIndex: 0 });
    expect(await readJson(queuePath)).toEqual({ songIds: ['q1', 'q2'], currentIndex: 0 });

    // Corrupt both primary and .bak; should restore from rolling pre-save backup
    await fs.writeFile(queuePath, '{ broken primary', 'utf-8');
    await fs.writeFile(queueBakPath, '{ broken bak', 'utf-8');
    const restoredFromRoll = await loadQueue();
    expect(restoredFromRoll).toEqual({ songIds: ['q1', 'q2'], currentIndex: 0 });
  });
});

