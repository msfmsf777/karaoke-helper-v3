import type { SongMeta } from './songTypes';

/** When a song was added: created_at, or the timestamp in an older numeric id, or 0 if neither is known. */
export function getSongAddedTime(song: Pick<SongMeta, 'id' | 'created_at'>): number {
  const parsed = Date.parse(song.created_at || '');
  if (!Number.isNaN(parsed)) return parsed;
  return /^\d+$/.test(song.id) ? Number(song.id) : 0;
}

/** Library order: newest added first, ties broken by id so the order is stable for every id format (e.g. yt-…). */
export function compareSongsNewestFirst(
  a: Pick<SongMeta, 'id' | 'created_at'>,
  b: Pick<SongMeta, 'id' | 'created_at'>,
): number {
  return getSongAddedTime(b) - getSongAddedTime(a) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}
