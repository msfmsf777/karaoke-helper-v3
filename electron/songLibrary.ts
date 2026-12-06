import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { parseFile } from 'music-metadata';
import type { AudioStatus, LyricsStatus, SongMeta, SongType } from '../shared/songTypes';
import { compareSongsNewestFirst } from '../shared/songOrder';
import { getPythonPath } from './pythonRuntime';

const APP_FOLDER_NAME = 'KHelperLive';
const SONGS_FOLDER_NAME = 'songs';
const AUDIO_STATUS_VALUES: AudioStatus[] = ['streaming', 'original_only', 'separation_pending', 'separating', 'separation_failed', 'separated'];
const DEFAULT_AUDIO_STATUS: AudioStatus = 'original_only';
const LYRICS_STATUS_VALUES: LyricsStatus[] = ['none', 'text_only', 'synced'];
const DEFAULT_LYRICS_STATUS: LyricsStatus = 'none';
export const RAW_LYRICS_FILENAME = 'lyrics_raw.txt';
export const SYNCED_LYRICS_FILENAME = 'lyrics_synced.lrc';
export const PRONUNCIATION_OVERRIDES_FILENAME = 'lyrics_pronunciation.json';
const YOUTUBE_THUMBNAIL_BASENAME = 'thumbnail';

let cachedCustomSongsDir: string | null = null;

export function getDefaultSongsDir() {
  const userData = app.getPath('userData');
  return path.join(userData, APP_FOLDER_NAME, SONGS_FOLDER_NAME);
}

export function setCustomSongsDir(customPath: string | null | undefined): void {
  if (customPath && typeof customPath === 'string' && customPath.trim().length > 0) {
    cachedCustomSongsDir = path.resolve(customPath.trim());
  } else {
    cachedCustomSongsDir = null;
  }
  invalidateCache();
  console.log('[Library] Active songs directory set to:', getSongsDir());
}

export function getSongsDir() {
  if (cachedCustomSongsDir) {
    return cachedCustomSongsDir;
  }
  return getDefaultSongsDir();
}

export function getSongDirById(id: string) {
  return path.join(getSongsDir(), id);
}

async function ensureSongsDir() {
  const base = getSongsDir();
  await fs.mkdir(base, { recursive: true });
  return base;
}

async function getAudioDuration(filePath: string): Promise<number | undefined> {
  try {
    const metadata = await parseFile(filePath);
    return metadata.format.duration;
  } catch (error) {
    console.warn('[Library] Failed to parse audio duration:', filePath, error);
    return undefined;
  }
}

function normalizeAudioStatus(status: AudioStatus | undefined): AudioStatus {
  if (status && AUDIO_STATUS_VALUES.includes(status as AudioStatus)) {
    return status;
  }
  // Legacy Phase 2/3 states map to original_only so they still play back.
  if (status === 'ready' || status === 'missing' || status === 'error') {
    return DEFAULT_AUDIO_STATUS;
  }
  return DEFAULT_AUDIO_STATUS;
}

function normalizeLyricsStatus(status: LyricsStatus | 'ready' | 'missing' | undefined | null): LyricsStatus {
  if (status && LYRICS_STATUS_VALUES.includes(status as LyricsStatus)) {
    return status as LyricsStatus;
  }
  if (status === 'ready') return 'synced';
  if (status === 'missing') return 'none';
  return DEFAULT_LYRICS_STATUS;
}

function getOriginalFilename(meta: SongMeta) {
  return meta.stored_filename || `Original${path.extname(meta.source.originalPath) || '.mp3'}`;
}

function getOriginalPath(meta: SongMeta, songDir: string) {
  return path.join(songDir, getOriginalFilename(meta));
}

function normalizeDuration(duration: unknown): number | undefined {
  if (typeof duration === 'number' && Number.isFinite(duration)) {
    return duration;
  }
  if (duration && typeof duration === 'object') {
    const seconds = (duration as { seconds?: unknown }).seconds;
    if (typeof seconds === 'number' && Number.isFinite(seconds)) {
      return seconds;
    }
  }
  return undefined;
}

function normalizeMeta(meta: SongMeta): SongMeta {
  const normalized: SongMeta = {
    ...meta,
    audio_status: normalizeAudioStatus(meta.audio_status),
    lyrics_status: normalizeLyricsStatus(meta.lyrics_status),
    stored_filename: getOriginalFilename(meta),
    lyrics_raw_path: meta.lyrics_raw_path ?? undefined,
    lyrics_lrc_path: meta.lyrics_lrc_path ?? undefined,
    instrumental_path: meta.instrumental_path ?? undefined,
    vocal_path: meta.vocal_path ?? undefined,
    last_separation_error: meta.last_separation_error ?? null,
    separation_quality: meta.separation_quality ?? undefined,
    duration: normalizeDuration((meta as { duration?: unknown }).duration),
    thumbnailUrl: meta.thumbnailUrl ?? undefined,
    thumbnail_path: meta.thumbnail_path ?? undefined,
    trimStart: typeof meta.trimStart === 'number' && Number.isFinite(meta.trimStart) ? Math.max(0, meta.trimStart) : undefined,
    trimEnd: typeof meta.trimEnd === 'number' && Number.isFinite(meta.trimEnd) ? Math.max(0, meta.trimEnd) : undefined,
  };
  return normalized;
}

let metaTempCounter = 0;

export async function writeMeta(songDir: string, meta: SongMeta): Promise<void> {
  const metaPath = path.join(songDir, 'meta.json');
  const bakPath = path.join(songDir, 'meta.json.bak');
  const tmpPath = `${metaPath}.${process.pid}.${Date.now()}.${++metaTempCounter}.tmp`;
  const payload = JSON.stringify(meta, null, 2);

  let handle: fs.FileHandle | null = null;
  try {
    handle = await fs.open(tmpPath, 'w');
    await handle.writeFile(payload, 'utf-8');
    try {
      await handle.sync();
    } catch (syncErr) {
      console.warn('[Library] Failed to sync meta temp file', tmpPath, syncErr);
    }
    await handle.close();
    handle = null;

    let rotatedValidExisting = false;
    try {
      const existingRaw = await fs.readFile(metaPath, 'utf-8');
      if (existingRaw.trim()) {
        const existingParsed = JSON.parse(existingRaw) as SongMeta;
        if (existingParsed && typeof existingParsed === 'object' && existingParsed.id) {
          const bakTmpPath = `${bakPath}.${process.pid}.${Date.now()}.${++metaTempCounter}.tmp`;
          await fs.writeFile(bakTmpPath, existingRaw, 'utf-8');
          await fs.rename(bakTmpPath, bakPath).catch(async () => {
            await fs.unlink(bakTmpPath).catch(() => {});
          });
          rotatedValidExisting = true;
        }
      }
    } catch {
      // meta.json missing or corrupt — do NOT overwrite a valid meta.json.bak!
    }

    await fs.rename(tmpPath, metaPath);

    if (!rotatedValidExisting) {
      try {
        await fs.access(bakPath);
      } catch {
        const bakTmpPath = `${bakPath}.${process.pid}.${Date.now()}.${++metaTempCounter}.tmp`;
        try {
          await fs.writeFile(bakTmpPath, payload, 'utf-8');
          await fs.rename(bakTmpPath, bakPath).catch(async () => {
            await fs.unlink(bakTmpPath).catch(() => {});
          });
        } catch {
          await fs.unlink(bakTmpPath).catch(() => {});
        }
      }
    }
  } catch (err) {
    if (handle) {
      try { await handle.close(); } catch { /* ignore close errors */ }
      handle = null;
    }
    try { await fs.unlink(tmpPath); } catch { /* ignore unlink errors */ }
    throw err;
  }
}

function sanitizeSongMeta(_songDir: string, meta: SongMeta): SongMeta {
  return normalizeMeta(meta);
}

function getThumbnailCandidates(youtubeId: string, preferredUrl?: string) {
  const urls = [
    preferredUrl,
    `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${youtubeId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
    `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`,
  ].filter((url): url is string => Boolean(url));

  return Array.from(new Set(urls));
}

function extensionFromContentType(contentType: string | null) {
  if (!contentType) return '.jpg';
  if (contentType.includes('webp')) return '.webp';
  if (contentType.includes('png')) return '.png';
  return '.jpg';
}

async function fetchImage(url: string): Promise<{ bytes: Buffer; extension: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;

    const contentType = response.headers.get('content-type');
    if (contentType && !contentType.toLowerCase().startsWith('image/')) return null;

    const arrayBuffer = await response.arrayBuffer();
    const bytes = Buffer.from(arrayBuffer);
    if (bytes.length === 0) return null;

    return { bytes, extension: extensionFromContentType(contentType) };
  } catch (error) {
    console.warn('[Library] Failed to fetch thumbnail candidate', url, error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function downloadYoutubeThumbnailToSongDir(
  songDir: string,
  youtubeId: string,
  preferredUrl?: string
): Promise<string | undefined> {
  for (const url of getThumbnailCandidates(youtubeId, preferredUrl)) {
    const image = await fetchImage(url);
    if (!image) continue;

    const thumbnailPath = path.join(songDir, `${YOUTUBE_THUMBNAIL_BASENAME}${image.extension}`);
    await fs.writeFile(thumbnailPath, image.bytes);
    return thumbnailPath;
  }

  return undefined;
}

async function readMeta(songDir: string): Promise<SongMeta | null> {
  const metaPath = path.join(songDir, 'meta.json');
  const bakPath = path.join(songDir, 'meta.json.bak');

  let corruptMetaExisted = false;
  try {
    const metaRaw = await fs.readFile(metaPath, 'utf-8');
    if (!metaRaw.trim()) {
      corruptMetaExisted = true;
    } else {
      const parsed = JSON.parse(metaRaw) as SongMeta;
      if (parsed && typeof parsed === 'object' && parsed.id) {
        const normalized = sanitizeSongMeta(songDir, parsed);
        if (!Object.is((parsed as { duration?: unknown }).duration, normalized.duration)) {
          await writeMeta(songDir, normalized).catch(() => {});
        }
        return normalized;
      }
      corruptMetaExisted = true;
    }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      corruptMetaExisted = true;
      console.warn('[Library] Failed to read meta.json from', songDir, err);
    }
  }

  // If meta.json is missing, empty, or throws a parse error, check meta.json.bak
  try {
    const bakRaw = await fs.readFile(bakPath, 'utf-8');
    if (bakRaw.trim()) {
      const bakParsed = JSON.parse(bakRaw) as SongMeta;
      if (bakParsed && typeof bakParsed === 'object' && bakParsed.id) {
        if (corruptMetaExisted) {
          await fs.copyFile(metaPath, path.join(songDir, `meta.corrupt-${Date.now()}.json`)).catch(() => {});
        }
        console.warn('[Library] Restored meta.json from .bak for', songDir);
        await writeMeta(songDir, bakParsed).catch(() => {});
        return sanitizeSongMeta(songDir, bakParsed);
      }
    }
  } catch (bakErr: unknown) {
    if ((bakErr as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.warn('[Library] Failed to read meta.json.bak from', songDir, bakErr);
    }
  }

  return null;
}

function generateSongId(): string {
  return `${Date.now()}`;
}

// Cache for loaded songs
let cachedSongs: SongMeta[] | null = null;
let loadPromise: Promise<SongMeta[]> | null = null;

export function invalidateCache() {
  cachedSongs = null;
  loadPromise = null;
  console.log('[Library] Cache invalidated');
}

export async function addLocalSong(params: {
  sourcePath: string;
  title: string;
  artist?: string;
  type: SongType;
  lyricsText?: string;
  lyricsLrc?: string;
}): Promise<SongMeta> {
  const { sourcePath, title, artist, type, lyricsText, lyricsLrc } = params;
  if (!sourcePath || !title) {
    throw new Error('sourcePath and title are required');
  }

  const songsDir = await ensureSongsDir();
  const id = generateSongId();
  const songDir = path.join(songsDir, id);
  await fs.mkdir(songDir, { recursive: true });

  const ext = path.extname(sourcePath) || '.mp3';
  const storedFilename = `Original${ext}`;
  const targetPath = path.join(songDir, storedFilename);

  console.log('[Library] Adding song', { sourcePath, songDir, id });
  await fs.copyFile(sourcePath, targetPath);

  // Calculate duration
  const duration = await getAudioDuration(targetPath);

  const rawLyrics = (lyricsText ?? '').replace(/\r\n/g, '\n');
  const hasRawLyrics = rawLyrics.trim().length > 0;
  const lyricsRawPath = hasRawLyrics ? path.join(songDir, RAW_LYRICS_FILENAME) : undefined;
  if (hasRawLyrics && lyricsRawPath) {
    await fs.writeFile(lyricsRawPath, rawLyrics, 'utf-8');
  }

  const lrcContent = (lyricsLrc ?? '').replace(/\r\n/g, '\n');
  const hasLrc = lrcContent.trim().length > 0;
  const lyricsLrcPath = hasLrc ? path.join(songDir, SYNCED_LYRICS_FILENAME) : undefined;
  if (hasLrc && lyricsLrcPath) {
    await fs.writeFile(lyricsLrcPath, lrcContent, 'utf-8');
  }

  // Determine lyrics status: 'synced' > 'text_only' > 'none'
  let lyricsStatus: LyricsStatus = 'none';
  if (hasLrc) lyricsStatus = 'synced';
  else if (hasRawLyrics) lyricsStatus = 'text_only';

  const now = new Date().toISOString();
  const meta: SongMeta = {
    id,
    title,
    artist: artist?.trim() || undefined,
    type,
    audio_status: DEFAULT_AUDIO_STATUS,
    lyrics_status: lyricsStatus,
    lyrics_raw_path: lyricsRawPath,
    lyrics_lrc_path: lyricsLrcPath,
    source: {
      kind: 'file',
      originalPath: sourcePath,
    },
    stored_filename: storedFilename,
    instrumental_path: undefined,
    vocal_path: undefined,
    last_separation_error: null,
    separation_quality: undefined,
    duration,
    created_at: now,
    updated_at: now,
  };

  await writeMeta(songDir, meta);
  console.log('[Library] Saved meta.json', { id, path: path.join(songDir, 'meta.json') });

  invalidateCache();
  return meta;
}

export async function addOnlineSong(params: {
  youtubeId: string;
  title: string;
  artist?: string;
  thumbnailUrl?: string;
  duration?: number;
}): Promise<SongMeta> {
  const { youtubeId, title, artist, thumbnailUrl, duration } = params;
  
  // Use a predictable ID for online songs based on youtubeId
  const id = `yt-${youtubeId}`;
  
  // Check if it already exists to avoid overwriting a downloaded version
  const existing = await getSongMeta(id);
  if (existing) {
    return existing;
  }

  const existingByYoutubeId = (await loadAllSongs()).find(song =>
    song.source.kind === 'youtube' && song.source.youtubeId === youtubeId
  );
  if (existingByYoutubeId) {
    return existingByYoutubeId;
  }

  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);
  await fs.mkdir(songDir, { recursive: true });

  const now = new Date().toISOString();
  const meta: SongMeta = {
    id,
    title: title || 'Unknown YouTube Song',
    artist: artist?.trim() || undefined,
    type: '原曲',
    audio_status: 'streaming',
    lyrics_status: 'none',
    source: {
      kind: 'youtube',
      youtubeId,
      originalPath: '', // No local file yet
    },
    stored_filename: '',
    duration,
    thumbnailUrl,
    last_separation_error: null,
    created_at: now,
    updated_at: now,
  };

  await writeMeta(songDir, meta);
  console.log('[Library] Saved online ghost meta.json', { id, path: path.join(songDir, 'meta.json') });

  invalidateCache();
  return meta;
}

export function loadAllSongs(): Promise<SongMeta[]> {
  if (cachedSongs) {
    console.log('[Library] Returning cached songs', cachedSongs.length);
    return Promise.resolve(cachedSongs);
  }

  if (loadPromise) {
    console.log('[Library] Joining existing load request');
    return loadPromise;
  }

  console.log('[Library] Starting fresh load from disk');
  loadPromise = (async () => {
    try {
      const songsDir = await ensureSongsDir();
      const entries = await fs.readdir(songsDir, { withFileTypes: true });

      // Filter for directories first
      const songDirs = entries
        .filter(entry => entry.isDirectory())
        .map(entry => path.join(songsDir, entry.name));

      // Simple concurrency limiter
      const CONCURRENCY_LIMIT = 50;
      const metas: SongMeta[] = [];

      // Process in chunks to limit concurrency
      for (let i = 0; i < songDirs.length; i += CONCURRENCY_LIMIT) {
        const chunk = songDirs.slice(i, i + CONCURRENCY_LIMIT);
        const results = await Promise.all(chunk.map(async (dir) => {
          const meta = await readMeta(dir);
          if (!meta) return null;

          let changed = false;

          // 1. Check Lyrics Status
          const lrcPath = path.join(dir, SYNCED_LYRICS_FILENAME);
          const txtPath = path.join(dir, RAW_LYRICS_FILENAME);
          let newLyricsStatus: LyricsStatus = 'none';

          try {
            await fs.access(lrcPath);
            newLyricsStatus = 'synced';
          } catch {
            try {
              await fs.access(txtPath);
              newLyricsStatus = 'text_only';
            } catch {
              newLyricsStatus = 'none';
            }
          }

          if (meta.lyrics_status !== newLyricsStatus) {
            meta.lyrics_status = newLyricsStatus;
            changed = true;
          }

          // 2. Check Duration
          if (meta.duration === undefined) {
            const originalPath = getOriginalPath(meta, dir);
            try {
              // Only check if file exists
              await fs.access(originalPath);
              const duration = await getAudioDuration(originalPath);
              if (duration !== undefined) {
                meta.duration = duration;
                changed = true;
              }
            } catch {
              // Original file missing, can't measure
            }
          }

          if (changed) {
            await writeMeta(dir, meta);
          }

          return meta;
        }));

        for (const meta of results) {
          if (meta) {
            metas.push(meta);
          }
        }
      }

      console.log('[Library] Loaded songs from disk', { count: metas.length, songsDir });
      const sorted = metas.sort(compareSongsNewestFirst);
      cachedSongs = sorted;
      return sorted;
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

export async function getSongMeta(id: string): Promise<SongMeta | null> {
  if (!id) return null;
  // Try cache first
  if (cachedSongs) {
    const found = cachedSongs.find(s => s.id === id);
    if (found) return found;
  }

  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);
  return readMeta(songDir);
}

const songMetaMutexes = new Map<string, Promise<unknown>>();

export async function updateSongMeta(
  id: string,
  mutateOrPartial: ((meta: SongMeta) => SongMeta) | Partial<SongMeta>
): Promise<SongMeta | null> {
  if (!id) return null;

  const previous = songMetaMutexes.get(id) ?? Promise.resolve();

  const runUpdate = async (): Promise<SongMeta | null> => {
    const songsDir = await ensureSongsDir();
    const songDir = path.join(songsDir, id);
    const current = await readMeta(songDir);
    if (!current) return null;

    const nextRaw = typeof mutateOrPartial === 'function' ? mutateOrPartial(current) : mutateOrPartial;
    const next: SongMeta = normalizeMeta({
      ...current,
      ...nextRaw,
      id: current.id,
      created_at: current.created_at,
      updated_at: new Date().toISOString(),
    } as SongMeta);

    await writeMeta(songDir, next);
    invalidateCache();
    return next;
  };

  const nextPromise = previous
    .catch(() => {})
    .then(runUpdate)
    .finally(() => {
      if (songMetaMutexes.get(id) === nextPromise) {
        songMetaMutexes.delete(id);
      }
    });

  songMetaMutexes.set(id, nextPromise);
  return nextPromise;
}

export async function getSongFilePath(id: string): Promise<string | null> {
  if (!id) return null;
  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);
  const meta = await readMeta(songDir);
  if (!meta) return null;

  const candidates = [];
  if (meta.audio_status === 'separated' && meta.instrumental_path) {
    candidates.push(meta.instrumental_path);
  }
  candidates.push(getOriginalPath(meta, songDir));

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      if (candidate !== candidates[candidates.length - 1]) {
        console.log('[Library] Using separated instrumental for playback', { id, candidate });
      }
      return candidate;
    } catch (err) {
      // Try the next candidate.
      continue;
    }
  }

  console.warn('[Library] Stored audio file missing', { id, candidates });
  return null;
}

export async function getOriginalSongFilePath(id: string): Promise<string | null> {
  if (!id) return null;
  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);
  const meta = await readMeta(songDir);
  if (!meta) return null;

  const originalPath = getOriginalPath(meta, songDir);
  try {
    await fs.access(originalPath);
    return originalPath;
  } catch {
    console.warn('[Library] Original audio file missing', { id, originalPath });
    return null;
  }
}

export async function getSeparatedSongPaths(id: string): Promise<{ instrumental: string; vocal: string | null }> {
  if (!id) return { instrumental: '', vocal: null };
  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);
  const meta = await readMeta(songDir);
  if (!meta) return { instrumental: '', vocal: null };

  const originalPath = getOriginalPath(meta, songDir);

  // Logic:
  // If type is '伴奏' or 'BGM', ALWAYS use Original for both (effectively unseparated behavior).
  // If Not Separated, use Original.
  // If Separated, use Instr and Vocal stems.

  const isAccompaniment = meta.type === '伴奏' || meta.type === 'BGM';
  const isSeparated = meta.audio_status === 'separated' && meta.instrumental_path && meta.vocal_path;

  if (!isAccompaniment && isSeparated) {
    let resolvedInstr: string | null = null;
    let resolvedVocal: string | null = null;

    const instrCandidates = [
      meta.instrumental_path,
      path.join(songDir, 'Instrumental.mp3'),
      path.join(songDir, 'Instrumental.wav')
    ].filter(Boolean) as string[];

    const vocalCandidates = [
      meta.vocal_path,
      path.join(songDir, 'Vocals.mp3'),
      path.join(songDir, 'Vocals.wav')
    ].filter(Boolean) as string[];

    for (const cand of instrCandidates) {
      try {
        await fs.access(cand);
        resolvedInstr = cand;
        break;
      } catch {
        // candidate not found, try next
      }
    }

    for (const cand of vocalCandidates) {
      try {
        await fs.access(cand);
        resolvedVocal = cand;
        break;
      } catch {
        // candidate not found, try next
      }
    }

    if (resolvedInstr && resolvedVocal) {
      if (resolvedInstr !== meta.instrumental_path || resolvedVocal !== meta.vocal_path) {
        console.log('[Library] Self-healing stem paths for song', { id, resolvedInstr, resolvedVocal });
        void updateSongMeta(id, (current) => ({
          ...current,
          instrumental_path: resolvedInstr!,
          vocal_path: resolvedVocal!,
        })).catch((err) => console.warn('[Library] Failed to persist self-healed paths', err));
      }
      return {
        instrumental: resolvedInstr,
        vocal: resolvedVocal
      };
    }

    console.warn('[Library] Separated files missing, falling back to original', { id });
  }

  // Fallback to Original
  try {
    await fs.access(originalPath);
    return { instrumental: originalPath, vocal: null };
  } catch {
    console.warn('[Library] Original audio file missing', { id, originalPath });
    return { instrumental: '', vocal: null };
  }
}

export async function deleteSong(id: string): Promise<void> {
  if (!id) return;
  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);

  try {
    await fs.rm(songDir, { recursive: true, force: true });
    console.log('[Library] Deleted song folder', { id, songDir });
    invalidateCache();
  } catch (err) {
    console.error('[Library] Failed to delete song folder', { id, songDir }, err);
    throw err;
  }
}

export async function updateSong(id: string, updates: Partial<SongMeta>): Promise<SongMeta | null> {
  return updateSongMeta(id, (current) => ({
    ...current,
    ...updates,
  }));
}

export async function ensureYoutubeThumbnail(id: string): Promise<SongMeta | null> {
  if (!id) return null;

  const songsDir = await ensureSongsDir();
  const songDir = path.join(songsDir, id);
  const current = await readMeta(songDir);
  if (!current) return null;

  if (current.source.kind !== 'youtube' || current.audio_status === 'streaming') {
    return null;
  }

  if (current.thumbnail_path) {
    try {
      await fs.access(current.thumbnail_path);
      return null;
    } catch {
      // Fall through and try to rebuild the local cached thumbnail.
    }
  }

  const thumbnailPath = await downloadYoutubeThumbnailToSongDir(
    songDir,
    current.source.youtubeId,
    current.thumbnailUrl
  );

  if (!thumbnailPath) return null;

  const updated = normalizeMeta({
    ...current,
    thumbnail_path: thumbnailPath,
    updated_at: new Date().toISOString(),
  });

  await writeMeta(songDir, updated);
  invalidateCache();
  return updated;
}

export function getSongsBaseDir() {
  return getSongsDir();
}

const inFlightAnalyses = new Map<string, Promise<SongMeta | null>>();

export async function analyzeSongVocalRange(songId: string): Promise<SongMeta | null> {
  if (!songId) return null;
  const existing = inFlightAnalyses.get(songId);
  if (existing) return existing;

  const analysisPromise = (async (): Promise<SongMeta | null> => {
    const songsDir = await ensureSongsDir();
    const songDir = path.join(songsDir, songId);
    const current = await readMeta(songDir);
    if (!current) return null;

    // Resolve vocal path (support Vocals.mp3 and Vocals.wav)
    let vocalPath = current.vocal_path;
    const candidates = [
      vocalPath,
      path.join(songDir, 'Vocals.mp3'),
      path.join(songDir, 'Vocals.wav'),
    ].filter(Boolean) as string[];

    let resolvedVocal: string | null = null;
    for (const cand of candidates) {
      try {
        await fs.access(cand);
        resolvedVocal = cand;
        break;
      } catch {
        // Continue searching
      }
    }

    if (!resolvedVocal) {
      console.warn('[Library] No vocal stem found to analyze range for song', songId);
      return null;
    }

    try {
      const pythonPath = await getPythonPath();
      const binDir = app.isPackaged
        ? path.join(process.resourcesPath, 'bin')
        : path.join(process.cwd(), 'resources', 'bin');
      const ffmpegPath = path.join(binDir, 'ffmpeg.exe');

      const scriptPath = app.isPackaged
        ? path.join(process.resourcesPath, 'separation', 'analyze_vocal_range.py')
        : path.join(process.cwd(), 'resources', 'separation', 'analyze_vocal_range.py');

      return await new Promise<SongMeta | null>((resolve) => {
        const python = spawn(pythonPath, [
          scriptPath,
          '--input', resolvedVocal!,
          '--ffmpeg', ffmpegPath,
        ], {
          windowsHide: true,
        });

        // Lower process priority to ensure foreground UI and audio never lag
        try {
          if (python.pid) {
            os.setPriority(python.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
          }
        } catch {
          // Ignore priority errors if unsupported
        }

        let output = '';
        python.stdout.on('data', (data) => {
          output += data.toString();
        });

        python.stderr.on('data', (data) => {
          console.warn('[VocalRange] stderr:', data.toString());
        });

        python.on('close', async (code) => {
          if (code !== 0) {
            console.warn('[VocalRange] Script exited with code', code, output);
            resolve(null);
            return;
          }

          try {
            const parsed = JSON.parse(output.trim());
            if (parsed.status === 'success' && typeof parsed.lowestMidi === 'number' && typeof parsed.highestMidi === 'number') {
              const updated = await updateSongMeta(songId, (curr) => ({
                ...curr,
                vocal_range: {
                  lowestMidi: parsed.lowestMidi,
                  highestMidi: parsed.highestMidi,
                  lowestNote: parsed.lowestNote,
                  highestNote: parsed.highestNote,
                  analyzedAt: new Date().toISOString(),
                  analysisVersion: parsed.analysisVersion ?? 2,
                  lowestNoteEvidence: parsed.lowestNoteEvidence ?? undefined,
                  highestNoteEvidence: parsed.highestNoteEvidence ?? undefined,
                },
              }));
              console.log('[VocalRange] Successfully analyzed V2 range for song', {
                songId,
                range: `${parsed.lowestNote} ~ ${parsed.highestNote}`,
                version: parsed.analysisVersion ?? 2,
              });
              resolve(updated);
              return;
            }
          } catch (e) {
            console.warn('[VocalRange] Failed to parse analysis output:', e);
          }
          resolve(null);
        });
      });
    } catch (err) {
      console.error('[VocalRange] Exception during range analysis:', err);
      return null;
    }
  })();

  inFlightAnalyses.set(songId, analysisPromise);
  try {
    return await analysisPromise;
  } finally {
    inFlightAnalyses.delete(songId);
  }
}

