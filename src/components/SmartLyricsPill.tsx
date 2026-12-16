import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SongMeta } from '../../shared/songTypes';
import { isLyricsAlignActive, useLyricsAlignJobs } from '../hooks/useLyricsAlignJobs';

/** Smart Lyrics state next to a song's lyrics status: aligning, lines to check, or lyrics that may not match. */
const SmartLyricsPill: React.FC<{ song: SongMeta }> = ({ song }) => {
    const { t } = useTranslation();
    const active = useLyricsAlignJobs().some((job) => job.songId === song.id && isLyricsAlignActive(job));
    const summary = song.lyrics_align;

    let text: string;
    let title: string;
    let color = '#e0a040';
    if (active) {
        text = t('songList.smartLyrics.aligningShort');
        title = t('songList.smartLyrics.aligning');
        color = 'var(--n-b3b3b3)';
    } else if (summary?.state === 'mismatch') {
        text = t('songList.smartLyrics.mismatchShort');
        title = t('songList.smartLyrics.mismatch');
    } else if (summary && summary.toCheck > 0 && (summary.state === 'review' || summary.state === 'aligned')) {
        text = t('songList.smartLyrics.toCheckShort', { n: summary.toCheck });
        title = t('songList.smartLyrics.toCheck', { n: summary.toCheck });
    } else {
        return null;
    }

    return (
        <span
            data-testid="smart-lyrics-pill"
            title={title}
            aria-label={title}
            style={{ flexShrink: 0, fontSize: '11px', fontWeight: 700, lineHeight: 1.4, color, border: `1px solid ${color}`, borderRadius: '999px', padding: '0 6px', whiteSpace: 'nowrap' }}
        >
            {text}
        </span>
    );
};

export default SmartLyricsPill;
