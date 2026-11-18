import type { SongMeta } from './songTypes.ts';
import { resolveOrderedItemsByIds } from './playlistOrder.ts';

export type BgmMode = 'auto' | 'manual' | 'disabled';
export type BgmPlaybackOrder = 'random' | 'order' | 'repeat_one';
export type BgmResumeBehavior = 'resume_position' | 'next_track' | 'restart_track';
export type BgmOutputRoute = 'both' | 'stream' | 'headphone' | 'custom';

export const ALL_BGM_PLAYLIST_ID = 'all';
export const DEFAULT_BGM_VOLUME_RATIO = 0.6;
export const DEFAULT_BGM_FADE_MS = 650;
export const DEFAULT_BGM_BUFFER_SEC = 1.0;
export const MAX_BGM_BUFFER_SEC = 15;

export interface BgmPlaylist {
  id: string;
  name: string;
  songIds: string[];
}

export interface BgmSettings {
  mode: BgmMode;
  activePlaylistId: string;
  order: BgmPlaybackOrder;
  resumeBehavior: BgmResumeBehavior;
  outputRoute: BgmOutputRoute;
  customDeviceId: string | null;
  volumeRatio: number;
  songBgmBufferSec: number;
  songBgmFadeEnabled: boolean;
  bgmBgmBufferSec: number;
  bgmBgmFadeEnabled: boolean;
  applyTransitionOnRepeat: boolean;
  playlists: BgmPlaylist[];
  allBgmOrder: string[];
}

export const DEFAULT_BGM_SETTINGS: BgmSettings = {
  mode: 'auto',
  activePlaylistId: ALL_BGM_PLAYLIST_ID,
  order: 'random',
  resumeBehavior: 'resume_position',
  outputRoute: 'both',
  customDeviceId: null,
  volumeRatio: DEFAULT_BGM_VOLUME_RATIO,
  songBgmBufferSec: DEFAULT_BGM_BUFFER_SEC,
  songBgmFadeEnabled: true,
  bgmBgmBufferSec: DEFAULT_BGM_BUFFER_SEC,
  bgmBgmFadeEnabled: false,
  applyTransitionOnRepeat: false,
  playlists: [],
  allBgmOrder: [],
};

function normalizeBufferSec(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(Math.max(value, 0), MAX_BGM_BUFFER_SEC);
  return Math.round(clamped * 10) / 10;
}

const VALID_MODES: ReadonlySet<BgmMode> = new Set(['auto', 'manual', 'disabled']);
const VALID_ORDERS: ReadonlySet<BgmPlaybackOrder> = new Set(['random', 'order', 'repeat_one']);
const VALID_RESUMES: ReadonlySet<BgmResumeBehavior> = new Set(['resume_position', 'next_track', 'restart_track']);
const VALID_ROUTES: ReadonlySet<BgmOutputRoute> = new Set(['both', 'stream', 'headphone', 'custom']);

/** Deduplicates BGM track IDs while preserving insertion order and skipping blanks. */
export function addUniqueBgmSongIds(existingIds: readonly string[], incomingIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of [...existingIds, ...incomingIds]) {
    if (typeof id !== 'string') continue;
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/** Normalizes persisted or partial BGM settings safely with backward-compatible defaults. */
export function normalizeBgmSettings(raw?: Partial<BgmSettings> | null): BgmSettings {
  const parsed = raw && typeof raw === 'object' ? raw : {};

  const seenPlaylistIds = new Set<string>();
  const playlists: BgmPlaylist[] = [];
  if (Array.isArray(parsed.playlists)) {
    for (const item of parsed.playlists) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!id || id === ALL_BGM_PLAYLIST_ID || !name || seenPlaylistIds.has(id)) continue;
      seenPlaylistIds.add(id);
      const songIds = Array.isArray(item.songIds) ? addUniqueBgmSongIds([], item.songIds) : [];
      playlists.push({ id, name, songIds });
    }
  }

  const rawActiveId = typeof parsed.activePlaylistId === 'string' ? parsed.activePlaylistId.trim() : '';
  const activePlaylistId =
    rawActiveId && (rawActiveId === ALL_BGM_PLAYLIST_ID || seenPlaylistIds.has(rawActiveId))
      ? rawActiveId
      : ALL_BGM_PLAYLIST_ID;

  const rawRatio = typeof parsed.volumeRatio === 'number' && Number.isFinite(parsed.volumeRatio)
    ? parsed.volumeRatio
    : DEFAULT_BGM_VOLUME_RATIO;
  const volumeRatio = Math.min(Math.max(rawRatio, 0), 1);

  const customDeviceId =
    typeof parsed.customDeviceId === 'string' && parsed.customDeviceId.trim().length > 0
      ? parsed.customDeviceId.trim()
      : null;

  return {
    mode: VALID_MODES.has(parsed.mode as BgmMode) ? (parsed.mode as BgmMode) : DEFAULT_BGM_SETTINGS.mode,
    activePlaylistId,
    order: VALID_ORDERS.has(parsed.order as BgmPlaybackOrder) ? (parsed.order as BgmPlaybackOrder) : DEFAULT_BGM_SETTINGS.order,
    resumeBehavior: VALID_RESUMES.has(parsed.resumeBehavior as BgmResumeBehavior)
      ? (parsed.resumeBehavior as BgmResumeBehavior)
      : DEFAULT_BGM_SETTINGS.resumeBehavior,
    outputRoute: VALID_ROUTES.has(parsed.outputRoute as BgmOutputRoute)
      ? (parsed.outputRoute as BgmOutputRoute)
      : DEFAULT_BGM_SETTINGS.outputRoute,
    customDeviceId,
    volumeRatio,
    songBgmBufferSec: normalizeBufferSec(parsed.songBgmBufferSec, DEFAULT_BGM_SETTINGS.songBgmBufferSec),
    songBgmFadeEnabled:
      typeof parsed.songBgmFadeEnabled === 'boolean'
        ? parsed.songBgmFadeEnabled
        : DEFAULT_BGM_SETTINGS.songBgmFadeEnabled,
    bgmBgmBufferSec: normalizeBufferSec(parsed.bgmBgmBufferSec, DEFAULT_BGM_SETTINGS.bgmBgmBufferSec),
    bgmBgmFadeEnabled:
      typeof parsed.bgmBgmFadeEnabled === 'boolean'
        ? parsed.bgmBgmFadeEnabled
        : DEFAULT_BGM_SETTINGS.bgmBgmFadeEnabled,
    applyTransitionOnRepeat:
      typeof parsed.applyTransitionOnRepeat === 'boolean'
        ? parsed.applyTransitionOnRepeat
        : DEFAULT_BGM_SETTINGS.applyTransitionOnRepeat,
    playlists,
    allBgmOrder: Array.isArray(parsed.allBgmOrder) ? addUniqueBgmSongIds([], parsed.allBgmOrder) : [],
  };
}

/** Resolves the playable BGM track pool from the single active BGM playlist (or ordered All BGM). */
export function resolveActiveBgmTrackPool(
  bgmSongs: readonly SongMeta[],
  bgmSettings: Pick<BgmSettings, 'activePlaylistId' | 'playlists'> & { allBgmOrder?: readonly string[] },
): SongMeta[] {
  if (bgmSettings.activePlaylistId === ALL_BGM_PLAYLIST_ID) {
    return resolveOrderedItemsByIds(bgmSongs, bgmSettings.allBgmOrder);
  }

  const targetPlaylist = bgmSettings.playlists.find((p) => p.id === bgmSettings.activePlaylistId);
  if (!targetPlaylist) {
    return resolveOrderedItemsByIds(bgmSongs, bgmSettings.allBgmOrder);
  }

  const songById = new Map(bgmSongs.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const resolved: SongMeta[] = [];
  for (const id of targetPlaylist.songIds) {
    if (seen.has(id)) continue;
    const song = songById.get(id);
    if (!song) continue;
    seen.add(id);
    resolved.push(song);
  }
  return resolved;
}

/** Selects the next BGM track ID for playback or skipping cleanly without unnecessary repeats. */
export function pickNextBgmTrackId(
  pool: readonly SongMeta[],
  currentSongId: string | null,
  order: BgmPlaybackOrder,
  randomFn: () => number = Math.random,
): string | null {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0].id;

  if (order === 'repeat_one') {
    if (currentSongId && pool.some((s) => s.id === currentSongId)) {
      return currentSongId;
    }
    return pool[0].id;
  }

  if (order === 'order') {
    if (!currentSongId) return pool[0].id;
    const currentIdx = pool.findIndex((s) => s.id === currentSongId);
    if (currentIdx === -1) return pool[0].id;
    return pool[(currentIdx + 1) % pool.length].id;
  }

  const candidates = currentSongId ? pool.filter((s) => s.id !== currentSongId) : pool;
  const source = candidates.length > 0 ? candidates : pool;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * source.length);
  return source[idx]?.id ?? pool[0].id;
}

export interface RankedBgmPlaylistResult {
  playlist: BgmPlaylist;
  matchedByName: boolean;
  matchedSongCount: number;
}

/**
 * Industry-standard tiered list search:
 * 0: Exact playlist name match
 * 1: Playlist name starts with query
 * 2: Playlist name contains query
 * 3: Contains song(s) matching query in title/artist (ordered by most matched songs)
 */
export function rankAndFilterBgmLists(params: {
  playlists: readonly BgmPlaylist[];
  query: string;
  songById: ReadonlyMap<string, SongMeta>;
}): RankedBgmPlaylistResult[] {
  const normalizedQuery = params.query.trim().toLowerCase();
  if (!normalizedQuery) {
    return params.playlists.map((playlist) => ({
      playlist,
      matchedByName: false,
      matchedSongCount: 0,
    }));
  }

  const scored: Array<{
    tier: number;
    matchedSongCount: number;
    matchedByName: boolean;
    originalIndex: number;
    playlist: BgmPlaylist;
  }> = [];

  params.playlists.forEach((playlist, originalIndex) => {
    const lowerName = playlist.name.toLowerCase();
    let tier = 99;
    let matchedByName = false;

    if (lowerName === normalizedQuery) {
      tier = 0;
      matchedByName = true;
    } else if (lowerName.startsWith(normalizedQuery)) {
      tier = 1;
      matchedByName = true;
    } else if (lowerName.includes(normalizedQuery)) {
      tier = 2;
      matchedByName = true;
    }

    let matchedSongCount = 0;
    for (const songId of playlist.songIds) {
      const song = params.songById.get(songId);
      if (!song) continue;
      const inTitle = song.title.toLowerCase().includes(normalizedQuery);
      const inArtist = (song.artist ?? '').toLowerCase().includes(normalizedQuery);
      if (inTitle || inArtist) {
        matchedSongCount += 1;
      }
    }

    if (!matchedByName && matchedSongCount > 0) {
      tier = 3;
    }

    if (tier < 99) {
      scored.push({
        tier,
        matchedSongCount,
        matchedByName,
        originalIndex,
        playlist,
      });
    }
  });

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (b.matchedSongCount !== a.matchedSongCount) return b.matchedSongCount - a.matchedSongCount;
    return a.originalIndex - b.originalIndex;
  });

  return scored.map(({ playlist, matchedByName, matchedSongCount }) => ({
    playlist,
    matchedByName,
    matchedSongCount,
  }));
}
