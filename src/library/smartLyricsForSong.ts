import type { SongMeta } from '../../shared/songTypes';
import type { LyricsAlignMode } from '../../shared/lyricsAlignTypes';
import { lrclibGet } from './lyricsSearch';
import { findLyrics } from './lyricsQuery';

/**
 * Smart Lyrics from a song list (right-click), run in the background: separates the song first when needed,
 * fetches lyrics when the song has none (Best match only), then queues the align job. Without lyrics the job
 * ends as "needs lyrics" and the task pane offers the editor.
 */
export async function startSmartLyricsForSong(
    song: SongMeta,
    requestSeparation: (songId: string) => Promise<void>,
): Promise<void> {
    if (song.audio_status !== 'separated' && song.audio_status !== 'separating' && song.audio_status !== 'separation_pending') {
        await requestSeparation(song.id);
    }
    let mode: LyricsAlignMode = song.lyrics_status === 'synced' ? 'fix' : 'auto';
    if (!song.lyrics_status || song.lyrics_status === 'none') {
        try {
            const ranked = await findLyrics(lrclibGet, song.title, song.artist ?? '', song.duration);
            const best = ranked[0]?.bestMatch ? ranked[0].track : null;
            if (best?.syncedLyrics) {
                await window.khelper?.lyrics.writeSyncedLyrics({ songId: song.id, content: best.syncedLyrics });
                mode = 'fix';
            } else if (best?.plainLyrics) {
                await window.khelper?.lyrics.writeRawLyrics({ songId: song.id, content: best.plainLyrics });
            }
        } catch (err) {
            console.warn('[Lyrics] Smart Lyrics search failed', err);
        }
    }
    await window.khelper?.lyricsAlign.queue(song.id, mode);
}
