import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EnrichedLyricLine, SongMeta, SongPronunciationOverrides } from '../shared/songTypes';

const electronMock = vi.hoisted(() => ({
  getPath: vi.fn(),
}));

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: electronMock.getPath,
  },
}));

import {
  readPronunciationOverrides,
  writePronunciationOverrides,
  writeRawLyrics,
  writeSyncedLyrics,
} from '../electron/lyrics';
import { enrichLyrics } from '../electron/lyricEnrichment';
import { PRONUNCIATION_OVERRIDES_FILENAME, getSongMeta } from '../electron/songLibrary';

let tempRoot: string;
const TEST_SONG_ID = 'test-song-pronunciation-01';

async function seedSongMeta(songId: string): Promise<string> {
  const songDir = path.join(tempRoot, 'KHelperLive', 'songs', songId);
  await fs.mkdir(songDir, { recursive: true });
  const meta: SongMeta = {
    id: songId,
    title: 'Test Song',
    artist: 'Tester',
    source: {
      kind: 'file',
      originalPath: path.join(songDir, 'original.mp3'),
    },
    type: '原曲',
    created_at: new Date().toISOString(),
    audio_status: 'original_only',
    lyrics_status: 'none',
    stored_filename: 'original.mp3',
  };
  await fs.writeFile(path.join(songDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf-8');
  return songDir;
}

describe('pronunciation override persistence and enrichment merge', () => {
  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'khelper-pronunciation-'));
    electronMock.getPath.mockReturnValue(tempRoot);
  });

  afterEach(async () => {
    electronMock.getPath.mockReset();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('returns empty overrides when song or override file does not exist', async () => {
    const missingSongResult = await readPronunciationOverrides('non-existent-song');
    expect(missingSongResult).toEqual({ version: 1, lines: {} });

    await seedSongMeta(TEST_SONG_ID);
    const freshSongResult = await readPronunciationOverrides(TEST_SONG_ID);
    expect(freshSongResult).toEqual({ version: 1, lines: {} });
  });

  it('writes normalized overrides atomically and recovers from .bak if primary corrupts', async () => {
    const songDir = await seedSongMeta(TEST_SONG_ID);
    const overridesPath = path.join(songDir, PRONUNCIATION_OVERRIDES_FILENAME);

    const firstPayload: SongPronunciationOverrides = {
      version: 1,
      lines: {
        ' 空を見上げて ': {
          ruby: [
            { surface: '空', furigana: 'てん' },
            { surface: 'を', furigana: null },
            { surface: '見上げて', furigana: 'みあげて' },
          ],
          romaji: 'ten wo miagete',
        },
        '': {
          romaji: 'ignored-empty-key',
          romajiCustom: true,
        },
      },
    };

    const writtenFirst = await writePronunciationOverrides(TEST_SONG_ID, firstPayload);
    expect(Object.keys(writtenFirst.lines)).toEqual(['空を見上げて']);

    const secondPayload: SongPronunciationOverrides = {
      version: 1,
      lines: {
        '空を見上げて': {
          ruby: [
            { surface: '空', furigana: 'あま' },
            { surface: 'を', furigana: null },
            { surface: '見上げて', furigana: 'みあげて' },
          ],
          romaji: 'ama wo miagete',
        },
      },
    };

    await writePronunciationOverrides(TEST_SONG_ID, secondPayload);

    // Corrupt primary JSON file to verify automatic .bak recovery
    await fs.writeFile(overridesPath, '{corrupted json', 'utf-8');

    const recovered = await readPronunciationOverrides(TEST_SONG_ID);
    expect(recovered.lines['空を見上げて']?.ruby?.[0]?.furigana).toBe('てん');

    const restoredDiskContent = JSON.parse(await fs.readFile(overridesPath, 'utf-8')) as SongPronunciationOverrides;
    expect(restoredDiskContent.lines['空を見上げて']?.ruby?.[0]?.furigana).toBe('てん');
  });

  it('preserves lyrics_status as synced when writeRawLyrics runs before writeSyncedLyrics', async () => {
    await seedSongMeta(TEST_SONG_ID);
    await writeRawLyrics(TEST_SONG_ID, '空を見上げて');
    await writeSyncedLyrics(TEST_SONG_ID, '[00:05.00]空を見上げて');

    const meta = await getSongMeta(TEST_SONG_ID);
    expect(meta?.lyrics_status).toBe('synced');
  });

  it('merges per-song overrides only when enrichLyrics is called with songId', async () => {
    await seedSongMeta(TEST_SONG_ID);

    const lines = ['空を見上げて'];
    const hash = crypto.createHash('md5').update(lines.join('\n')).digest('hex');
    const cacheDir = path.join(tempRoot, 'lyrics_enrichment_cache');
    await fs.mkdir(cacheDir, { recursive: true });

    const baseline: EnrichedLyricLine[] = [
      {
        original: '空を見上げて',
        romaji: 'sora wo miagete',
        ruby: [
          { surface: '空', furigana: 'そら' },
          { surface: 'を', furigana: null },
          { surface: '見上げて', furigana: 'みあげて' },
        ],
      },
    ];
    await fs.writeFile(path.join(cacheDir, `${hash}_ja.json`), JSON.stringify(baseline), 'utf-8');

    await writePronunciationOverrides(TEST_SONG_ID, {
      version: 1,
      lines: {
        '空を見上げて': {
          ruby: [
            { surface: '空', furigana: 'てん' },
            { surface: 'を', furigana: null },
            { surface: '見上げて', furigana: 'みあげて' },
          ],
        },
      },
    });

    const withoutSong = await enrichLyrics(lines, 'ja');
    expect(withoutSong[0]?.ruby[0]?.furigana).toBe('そら');
    expect(withoutSong[0]?.romaji).toBe('sora wo miagete');

    const withSong = await enrichLyrics(lines, 'ja', TEST_SONG_ID);
    expect(withSong[0]?.ruby[0]?.furigana).toBe('てん');
    expect(withSong[0]?.romaji).toBe('ten o miagete');
  });
});
