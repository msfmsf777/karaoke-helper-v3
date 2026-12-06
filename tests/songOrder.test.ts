import { describe, it, expect } from 'vitest';
import { compareSongsNewestFirst, getSongAddedTime } from '../shared/songOrder';

const ids = (songs: Array<{ id: string; created_at: string }>) => [...songs].sort(compareSongsNewestFirst).map((s) => s.id);

describe('compareSongsNewestFirst', () => {
  it('orders numeric and yt- ids together by when they were added', () => {
    expect(ids([
      { id: '1791853991884', created_at: '2026-10-13T01:13:19.106Z' },
      { id: 'yt-n7ePZLn9_lQ', created_at: '2026-12-05T10:00:00.000Z' },
      { id: 'yt-older', created_at: '2026-01-01T00:00:00.000Z' },
      { id: '1800000000000', created_at: '2027-01-15T08:00:00.000Z' },
    ])).toEqual(['1800000000000', 'yt-n7ePZLn9_lQ', '1791853991884', 'yt-older']);
  });

  it('falls back to the numeric id timestamp when created_at is missing or invalid', () => {
    expect(getSongAddedTime({ id: '1791853991884', created_at: '' })).toBe(1791853991884);
    expect(getSongAddedTime({ id: 'yt-abc', created_at: 'not a date' })).toBe(0);
    expect(ids([
      { id: 'yt-unknown', created_at: '' },
      { id: '1791853991884', created_at: '' },
    ])).toEqual(['1791853991884', 'yt-unknown']);
  });

  it('breaks ties by id so the order is stable', () => {
    const same = '2026-12-05T10:00:00.000Z';
    const a = ids([{ id: 'yt-a', created_at: same }, { id: 'yt-b', created_at: same }]);
    const b = ids([{ id: 'yt-b', created_at: same }, { id: 'yt-a', created_at: same }]);
    expect(a).toEqual(b);
  });
});
