import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_BGM_PLAYLIST_ID,
  DEFAULT_BGM_BUFFER_SEC,
  DEFAULT_BGM_FADE_MS,
  DEFAULT_BGM_SETTINGS,
  DEFAULT_BGM_VOLUME_RATIO,
  addUniqueBgmSongIds,
  normalizeBgmSettings,
  pickNextBgmTrackId,
  rankAndFilterBgmLists,
  resolveActiveBgmTrackPool,
} from '../shared/bgm.ts';
import type { SongMeta } from '../shared/songTypes.ts';

function makeBgmSong(id: string, title: string, artist = ''): SongMeta {
  return {
    id,
    title,
    artist,
    type: 'BGM',
    audio_status: 'original_only',
    lyrics_status: 'none',
    source: { kind: 'file', originalPath: `/bgm/${id}.mp3` },
    stored_filename: `${id}.mp3`,
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('Intermission BGM pure helpers', () => {
  it('defaults to 60% volume ratio, 1s buffers, and auto stream intermission behavior', () => {
    const normalized = normalizeBgmSettings(undefined);
    assert.equal(DEFAULT_BGM_VOLUME_RATIO, 0.6);
    assert.equal(DEFAULT_BGM_BUFFER_SEC, 1.0);
    assert.equal(DEFAULT_BGM_FADE_MS, 650);
    assert.equal(normalized.songBgmBufferSec, 1.0);
    assert.equal(normalized.songBgmFadeEnabled, true);
    assert.equal(normalized.bgmBgmBufferSec, 1.0);
    assert.equal(normalized.bgmBgmFadeEnabled, false);
    assert.equal(normalized.applyTransitionOnRepeat, false);
    assert.deepEqual(normalized, DEFAULT_BGM_SETTINGS);
  });

  it('upgrades partial legacy BGM settings and clamps out-of-range buffer timings cleanly', () => {
    const upgraded = normalizeBgmSettings({
      mode: 'manual',
      volumeRatio: 0.45,
      songBgmBufferSec: -2,
      bgmBgmBufferSec: 99,
      bgmBgmFadeEnabled: true,
      applyTransitionOnRepeat: true,
    });
    assert.equal(upgraded.mode, 'manual');
    assert.equal(upgraded.songBgmBufferSec, 0);
    assert.equal(upgraded.songBgmFadeEnabled, true);
    assert.equal(upgraded.bgmBgmBufferSec, 15);
    assert.equal(upgraded.bgmBgmFadeEnabled, true);
    assert.equal(upgraded.applyTransitionOnRepeat, true);
  });

  it('normalizes corrupted settings, clamps volumeRatio, dedupes playlists, and resets orphan activePlaylistId', () => {
    const normalized = normalizeBgmSettings({
      mode: 'invalid' as never,
      activePlaylistId: 'deleted-list',
      order: 'order',
      resumeBehavior: 'next_track',
      outputRoute: 'custom',
      customDeviceId: '  usb-dac-1  ',
      volumeRatio: 1.8,
      playlists: [
        { id: 'all', name: 'Reserved Should BeIgnored', songIds: ['s1'] },
        { id: 'pl-1', name: '  Lo-Fi  ', songIds: ['s1', 's2', 's1', '  ', 's3'] },
        { id: 'pl-1', name: 'Duplicate ID Ignored', songIds: ['s4'] },
        { id: 'pl-blank', name: '   ', songIds: ['s2'] },
      ],
    });

    assert.equal(normalized.mode, 'auto');
    assert.equal(normalized.allBgmOrder.length, 0);
    assert.equal(normalized.activePlaylistId, ALL_BGM_PLAYLIST_ID);
    assert.equal(normalized.order, 'order');
    assert.equal(normalized.resumeBehavior, 'next_track');
    assert.equal(normalized.outputRoute, 'custom');
    assert.equal(normalized.customDeviceId, 'usb-dac-1');
    assert.equal(normalized.volumeRatio, 1);
    assert.deepEqual(normalized.playlists, [
      { id: 'pl-1', name: 'Lo-Fi', songIds: ['s1', 's2', 's3'] },
    ]);
  });

  it('accepts disabled mode and normalizes allBgmOrder cleanly without erasing settings', () => {
    const songs = [
      makeBgmSong('b1', 'Rain Loop'),
      makeBgmSong('b2', 'Cafe Jazz'),
      makeBgmSong('b3', 'Night Drive'),
    ];
    const disabled = normalizeBgmSettings({
      mode: 'disabled',
      volumeRatio: 0.72,
      activePlaylistId: 'custom-1',
      allBgmOrder: ['b3', 'b1', 'stale-id', 'b3'],
      playlists: [{ id: 'custom-1', name: 'Calm', songIds: ['b2', 'b1'] }],
    });

    assert.equal(disabled.mode, 'disabled');
    assert.equal(disabled.volumeRatio, 0.72);
    assert.equal(disabled.activePlaylistId, 'custom-1');
    assert.deepEqual(disabled.allBgmOrder, ['b3', 'b1', 'stale-id']);
    assert.deepEqual(
      resolveActiveBgmTrackPool(songs, {
        activePlaylistId: ALL_BGM_PLAYLIST_ID,
        playlists: disabled.playlists,
        allBgmOrder: disabled.allBgmOrder,
      }).map((s) => s.id),
      ['b3', 'b1', 'b2'],
    );
  });

  it('dedupes incoming track IDs while keeping insertion order', () => {
    assert.deepEqual(
      addUniqueBgmSongIds(['a', 'b'], ['b', 'c', 'a', 'd', '']),
      ['a', 'b', 'c', 'd'],
    );
  });

  it('resolves active BGM track pool for all BGM vs custom playlist', () => {
    const songs = [
      makeBgmSong('b1', 'Rain Loop'),
      makeBgmSong('b2', 'Cafe Jazz'),
      makeBgmSong('b3', 'Night Drive'),
    ];
    const playlists = [
      { id: 'jazz', name: 'Jazz', songIds: ['b2', 'missing-id', 'b3', 'b2'] },
    ];

    assert.deepEqual(
      resolveActiveBgmTrackPool(songs, { activePlaylistId: 'all', playlists }).map((s) => s.id),
      ['b1', 'b2', 'b3'],
    );
    assert.deepEqual(
      resolveActiveBgmTrackPool(songs, { activePlaylistId: 'jazz', playlists }).map((s) => s.id),
      ['b2', 'b3'],
    );
    assert.deepEqual(
      resolveActiveBgmTrackPool(songs, { activePlaylistId: 'unknown', playlists }).map((s) => s.id),
      ['b1', 'b2', 'b3'],
    );
  });

  it('picks next track cleanly for sequential, repeat_one, and random without immediate repeat', () => {
    const pool = [
      makeBgmSong('b1', 'One'),
      makeBgmSong('b2', 'Two'),
      makeBgmSong('b3', 'Three'),
    ];

    assert.equal(pickNextBgmTrackId(pool, null, 'order'), 'b1');
    assert.equal(pickNextBgmTrackId(pool, 'b2', 'order'), 'b3');
    assert.equal(pickNextBgmTrackId(pool, 'b3', 'order'), 'b1');
    assert.equal(pickNextBgmTrackId(pool, 'b2', 'repeat_one'), 'b2');

    // Deterministic random pick must skip currentSongId when pool length > 1
    assert.equal(pickNextBgmTrackId(pool, 'b2', 'random', () => 0), 'b1');
    assert.equal(pickNextBgmTrackId(pool, 'b2', 'random', () => 0.9), 'b3');
    assert.equal(pickNextBgmTrackId([pool[0]], 'b1', 'random', () => 0.5), 'b1');
    assert.equal(pickNextBgmTrackId([], null, 'random'), null);
  });

  it('ranks search results: exact name > prefix > name contains > song title/artist matches by match count', () => {
    const songs = [
      makeBgmSong('s1', 'Chill Piano', 'Koji'),
      makeBgmSong('s2', 'Midnight Chill', 'Aoi'),
      makeBgmSong('s3', 'Rainy Jazz', 'Chill Artist'),
    ];
    const songById = new Map(songs.map((s) => [s.id, s]));

    const playlists = [
      { id: 'contains-song-1', name: 'Acoustic', songIds: ['s1'] },
      { id: 'sub-match', name: 'Evening Chill Vibes', songIds: ['s1'] },
      { id: 'contains-song-2', name: 'Night Set', songIds: ['s1', 's2', 's3'] },
      { id: 'prefix-match', name: 'Chillout', songIds: ['s2'] },
      { id: 'exact-match', name: 'Chill', songIds: [] },
    ];

    const ranked = rankAndFilterBgmLists({ playlists, query: 'chill', songById });
    assert.deepEqual(
      ranked.map((r) => r.playlist.id),
      ['exact-match', 'prefix-match', 'sub-match', 'contains-song-2', 'contains-song-1'],
    );
    assert.equal(ranked[3].matchedByName, false);
    assert.equal(ranked[3].matchedSongCount, 3);
  });
});
