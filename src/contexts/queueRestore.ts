import type { SongMeta } from '../library/songLibrary';

/** Saved queue ids that can be restored: songs still in the library, without BGM tracks. */
export function restorableQueueIds(ids: readonly string[], getSongById: (id: string) => SongMeta | undefined): string[] {
    return ids.filter((id) => {
        const song = getSongById(id);
        return song !== undefined && song.type !== 'BGM';
    });
}
