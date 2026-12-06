import { describe, it, expect } from 'vitest';
import { restorableQueueIds } from '../src/contexts/queueRestore';
import type { SongMeta } from '../src/library/songLibrary';

const library = new Map<string, SongMeta>([
    ['a', { id: 'a', type: '原曲' } as SongMeta],
    ['b', { id: 'b', type: '原曲' } as SongMeta],
    ['bgm', { id: 'bgm', type: 'BGM' } as SongMeta],
]);
const getSongById = (id: string) => library.get(id);

describe('restorableQueueIds', () => {
    it('keeps songs that are still in the library, in order', () => {
        expect(restorableQueueIds(['b', 'a'], getSongById)).toEqual(['b', 'a']);
    });

    it('drops songs that were deleted (stale ids in the saved queue)', () => {
        expect(restorableQueueIds(['gone-1', 'a', 'gone-2', 'b', 'gone-3'], getSongById)).toEqual(['a', 'b']);
    });

    it('still drops BGM tracks', () => {
        expect(restorableQueueIds(['a', 'bgm', 'b'], getSongById)).toEqual(['a', 'b']);
    });

    it('returns an empty queue when nothing is left', () => {
        expect(restorableQueueIds(['gone'], getSongById)).toEqual([]);
    });
});
