import fs from 'node:fs/promises';
import path from 'node:path';
import {
  getSongMeta,
  getSongsDir,
  PRONUNCIATION_OVERRIDES_FILENAME,
  RAW_LYRICS_FILENAME,
  SYNCED_LYRICS_FILENAME,
  updateSongMeta,
} from './songLibrary';
import { readJsonWithRecovery, writeAtomic } from './userData';
import type {
  LinePronunciationOverride,
  SongMeta,
  SongPronunciationOverrides,
} from '../shared/songTypes';

async function ensureSongFolder(songId: string): Promise<{ songDir: string; meta: SongMeta }> {
  const base = getSongsDir();
  const songDir = path.join(base, songId);
  const meta = await getSongMeta(songId);
  if (!meta) {
    throw new Error(`Song ${songId} not found for lyrics operation`);
  }
  await fs.mkdir(songDir, { recursive: true });
  return { songDir, meta };
}

export async function readRawLyrics(songId: string): Promise<{ path: string; content: string } | null> {
  const { songDir, meta } = await ensureSongFolder(songId);
  const candidates = [meta.lyrics_raw_path, path.join(songDir, RAW_LYRICS_FILENAME)].filter(Boolean) as string[];
  for (const filePath of candidates) {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      if (meta.lyrics_raw_path !== filePath) {
        void updateSongMeta(songId, (cur) => ({ ...cur, lyrics_raw_path: filePath })).catch(() => {});
      }
      return { path: filePath, content };
    } catch {
      // Ignore unreadable candidate and try next
    }
  }
  return null;
}

export async function readSyncedLyrics(songId: string): Promise<{ path: string; content: string } | null> {
  const { songDir, meta } = await ensureSongFolder(songId);
  const candidates = [meta.lyrics_lrc_path, path.join(songDir, SYNCED_LYRICS_FILENAME)].filter(Boolean) as string[];
  for (const filePath of candidates) {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      if (meta.lyrics_lrc_path !== filePath) {
        void updateSongMeta(songId, (cur) => ({ ...cur, lyrics_lrc_path: filePath })).catch(() => {});
      }
      return { path: filePath, content };
    } catch {
      // Ignore unreadable candidate and try next
    }
  }
  return null;
}

export async function writeRawLyrics(songId: string, content: string): Promise<{ path: string; meta: SongMeta }> {
  const { songDir } = await ensureSongFolder(songId);
  const normalized = content.replace(/\r\n/g, '\n');
  const filePath = path.join(songDir, RAW_LYRICS_FILENAME);
  await fs.writeFile(filePath, normalized, 'utf-8');
  console.log('[Lyrics] Saved raw lyrics', { songId, filePath });

  const updated = await updateSongMeta(songId, (current) => ({
    ...current,
    lyrics_status: normalized.trim().length > 0 ? 'text_only' : 'none',
    lyrics_raw_path: filePath,
  }));

  if (!updated) {
    throw new Error(`Failed to update meta after saving lyrics for ${songId}`);
  }

  return { path: filePath, meta: updated };
}

export async function writeSyncedLyrics(songId: string, content: string): Promise<{ path: string; meta: SongMeta }> {
  const { songDir } = await ensureSongFolder(songId);
  const normalized = content.replace(/\r\n/g, '\n');
  const filePath = path.join(songDir, SYNCED_LYRICS_FILENAME);
  await fs.writeFile(filePath, normalized, 'utf-8');
  console.log('[Lyrics] Saved synced lyrics', { songId, filePath });

  const updated = await updateSongMeta(songId, (current) => ({
    ...current,
    lyrics_status: 'synced',
    lyrics_lrc_path: filePath,
    lyrics_raw_path: current.lyrics_raw_path ?? path.join(songDir, RAW_LYRICS_FILENAME),
  }));

  if (!updated) {
    throw new Error(`Failed to update meta after saving synced lyrics for ${songId}`);
  }

  return { path: filePath, meta: updated };
}

export function createEmptyPronunciationOverrides(): SongPronunciationOverrides {
  return { version: 1, lines: {} };
}

export function isValidPronunciationOverrides(parsed: unknown): parsed is SongPronunciationOverrides {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const candidate = parsed as Partial<SongPronunciationOverrides>;
  return (
    candidate.version === 1
    && Boolean(candidate.lines)
    && typeof candidate.lines === 'object'
    && !Array.isArray(candidate.lines)
  );
}

export function normalizePronunciationOverrides(
  overrides: SongPronunciationOverrides | null | undefined,
): SongPronunciationOverrides {
  if (!overrides || typeof overrides !== 'object' || !overrides.lines || typeof overrides.lines !== 'object') {
    return createEmptyPronunciationOverrides();
  }

  const normalizedLines: Record<string, LinePronunciationOverride> = {};
  for (const [rawKey, rawValue] of Object.entries(overrides.lines)) {
    const key = rawKey.trim();
    if (!key || !rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) continue;

    const entry: LinePronunciationOverride = {};
    if (Array.isArray(rawValue.ruby)) {
      const sanitizedRuby = rawValue.ruby
        .filter((seg): seg is { surface: string; furigana: string | null } => (
          Boolean(seg)
          && typeof seg === 'object'
          && typeof seg.surface === 'string'
        ))
        .map((seg) => ({
          surface: seg.surface,
          furigana: typeof seg.furigana === 'string' ? seg.furigana : null,
        }));
      if (sanitizedRuby.length > 0) {
        entry.ruby = sanitizedRuby;
      }
    }

    if (typeof rawValue.romaji === 'string') {
      entry.romaji = rawValue.romaji;
    }
    if (typeof rawValue.romajiCustom === 'boolean') {
      entry.romajiCustom = rawValue.romajiCustom;
    }

    if (entry.ruby || entry.romajiCustom || typeof entry.romaji === 'string') {
      normalizedLines[key] = entry;
    }
  }

  return {
    version: 1,
    lines: normalizedLines,
  };
}

export async function readPronunciationOverrides(songId: string): Promise<SongPronunciationOverrides> {
  const meta = await getSongMeta(songId);
  if (!meta) {
    return createEmptyPronunciationOverrides();
  }

  const filePath = path.join(getSongsDir(), songId, PRONUNCIATION_OVERRIDES_FILENAME);
  const recovery = await readJsonWithRecovery<SongPronunciationOverrides>(filePath, {
    label: `pronunciation-${songId}`,
    validate: isValidPronunciationOverrides,
    restoreOnRecover: true,
  });

  if (recovery.data) {
    return normalizePronunciationOverrides(recovery.data);
  }
  return createEmptyPronunciationOverrides();
}

export async function writePronunciationOverrides(
  songId: string,
  overrides: SongPronunciationOverrides,
): Promise<SongPronunciationOverrides> {
  const { songDir } = await ensureSongFolder(songId);
  const filePath = path.join(songDir, PRONUNCIATION_OVERRIDES_FILENAME);
  const normalized = normalizePronunciationOverrides(overrides);

  await writeAtomic(filePath, JSON.stringify(normalized, null, 2), {
    validateExisting: isValidPronunciationOverrides,
  });

  console.log('[Lyrics] Saved pronunciation overrides', {
    songId,
    lineCount: Object.keys(normalized.lines).length,
  });

  return normalized;
}
