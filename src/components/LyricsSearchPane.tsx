import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { lrclibGet } from '../library/lyricsSearch';
import { buildLyricsQuery, findLyrics, normalizeForMatch, searchTypedLyrics, type RankedTrack } from '../library/lyricsQuery';

/** The song lyrics are searched for. Duration is the full audio length, when known, to rank by length. */
export interface LyricsSearchSong {
    title: string;
    artist?: string;
    duration?: number | null;
}

interface LyricsSearchPaneProps {
    isOpen: boolean;
    onClose: () => void;
    song: LyricsSearchSong | null;
    onSelect: (content: string, type: 'lrc' | 'txt', name?: string, artist?: string) => void;
    mode?: 'sidebar' | 'overlay'; // sidebar: left of sidebar (default), overlay: right edge
    onBack?: () => void; // shows a Back arrow (e.g. back to the Lyric Editor's raw text pane)
}

const LyricsSearchPane: React.FC<LyricsSearchPaneProps> = ({ isOpen, onClose, song, onSelect, mode = 'sidebar', onBack }) => {
    const { t } = useTranslation();
    const songTitle = song?.title ?? '';
    const songArtist = song?.artist ?? '';
    const songDuration = song?.duration ?? null;
    const songQuery = songTitle ? buildLyricsQuery(songTitle, songArtist) : null;
    // The song's title and artist as saved, shown in the box (the search cleans them behind the scenes).
    const autoQuery = songTitle && songArtist && !normalizeForMatch(songTitle).includes(normalizeForMatch(songArtist))
        ? `${songTitle} ${songArtist}` : songTitle;
    const [query, setQuery] = useState(autoQuery);
    const [results, setResults] = useState<RankedTrack[]>([]);
    const [searching, setSearching] = useState(false);
    const [previewId, setPreviewId] = useState<number | null>(null);
    // Only the latest search may show its results.
    const searchRun = useRef(0);

    // On open: the song's own search (stops at the first best match). Search button / Enter: the box as typed,
    // which also lists other versions, still ranked against the song.
    const handleSearch = async (q: string, forSong = false) => {
        if (!q.trim()) return;
        void window.khelper?.analytics.track({ type: 'Feature.LyricsActionUsed', action: 'online_search' });
        const run = ++searchRun.current;
        setSearching(true);
        setResults([]);
        setPreviewId(null);
        try {
            const data = forSong
                ? await findLyrics(lrclibGet, songTitle, songArtist, songDuration)
                : await searchTypedLyrics(lrclibGet, q, songDuration, songQuery ?? undefined);
            if (run === searchRun.current) setResults(data);
        } finally {
            if (run === searchRun.current) setSearching(false);
        }
    };

    // Search for the song when the pane opens or the song changes.
    useEffect(() => {
        if (isOpen && autoQuery) {
            setQuery(autoQuery);
            void handleSearch(autoQuery, true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, songTitle, songArtist, songDuration]);

    const formatDuration = (seconds: number) => {
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    if (!isOpen) return null;

    const positionStyles: React.CSSProperties = mode === 'sidebar' ? {
        right: '450px', // Sticks to the left of the main sidebar
        borderRight: '1px solid var(--n-333333)', // Border between panes
    } : {
        right: 0,
        borderLeft: '1px solid var(--n-333333)',
        zIndex: 1000 // Higher z-index for overlay
    };

    return (
        <div style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            width: '400px',
            backgroundColor: 'var(--n-1a1a1a)', // Slightly darker to distinguish
            borderLeft: mode === 'sidebar' ? '1px solid var(--n-333333)' : undefined,
            zIndex: 300, // Ensure above sidebar (251)
            boxShadow: '-5px 0 30px rgba(0,0,0,0.5)',
            display: 'flex',
            flexDirection: 'column',
            animation: 'slideInRight 0.3s ease-out',
            ...positionStyles
        }}>
            {/* Header */}
            <div style={{
                padding: '20px',
                borderBottom: '1px solid var(--n-333333)',
                backgroundColor: 'var(--n-252525)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                WebkitAppRegion: 'no-drag'
            } as React.CSSProperties}>
                {onBack && (
                    <button
                        onClick={onBack}
                        title={t('common.back')}
                        aria-label={t('common.back')}
                        style={{ background: 'none', border: 'none', color: 'var(--n-aaaaaa)', cursor: 'pointer', fontSize: '18px', padding: '4px', display: 'flex', alignItems: 'center' }}
                    >
                        ←
                    </button>
                )}
                <div style={{ flex: 1, position: 'relative' }}>
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSearch(query)}
                        placeholder={t('lyrics.search.placeholder')}
                        style={{
                            width: '100%',
                            padding: '8px 12px',
                            background: 'var(--n-1a1a1a)',
                            border: '1px solid var(--n-333333)',
                            borderRadius: '6px',
                            color: 'var(--n-ffffff)',
                            fontSize: '14px',
                            boxSizing: 'border-box' // Fix padding overflow
                        }}
                    />
                </div>
                <button
                    onClick={() => handleSearch(query)}
                    disabled={searching}
                    style={{
                        padding: '8px 16px',
                        background: 'var(--accent-color)',
                        color: 'var(--n-000000)',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: searching ? 'wait' : 'pointer',
                        fontWeight: 'bold',
                        fontSize: '13px'
                    }}
                >
                    {t('common.search')}
                </button>
                <button
                    onClick={onClose}
                    style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--n-aaaaaa)',
                        cursor: 'pointer',
                        fontSize: '20px',
                        padding: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    ×
                </button>
            </div>

            {/* Results */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
                {searching && <div style={{ color: 'var(--n-888888)', textAlign: 'center', padding: '20px' }}>{t('lyrics.search.searching')}</div>}
                {!searching && results.length === 0 && <div style={{ color: 'var(--n-666666)', textAlign: 'center', padding: '20px' }}>{t('lyrics.search.noResults')}</div>}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {results.map(({ track, bestMatch }, index) => (
                        <div key={track.id} data-testid="lyrics-search-result" style={{
                            background: 'var(--n-252525)',
                            borderRadius: '8px',
                            padding: '12px',
                            border: index === 0 && bestMatch ? '1px solid var(--accent-color)' : '1px solid var(--n-333333)'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                <div style={{ overflow: 'hidden' }}>
                                    <div style={{ color: 'var(--n-ffffff)', fontWeight: 'bold', fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {track.name}
                                    </div>
                                    <div style={{ color: 'var(--n-aaaaaa)', fontSize: '12px' }}>
                                        {track.artistName}
                                    </div>
                                </div>
                                <div style={{ textAlign: 'right', minWidth: '60px' }}>
                                    <div style={{ color: 'var(--n-888888)', fontSize: '12px' }}>{formatDuration(track.duration)}</div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                                {index === 0 && bestMatch && (
                                    <span data-testid="lyrics-best-match" title={t('lyrics.search.bestMatchTooltip')} style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', border: '1px solid var(--accent-color)', color: 'var(--accent-color)', fontWeight: 'bold' }}>
                                        {t('lyrics.search.bestMatch')}
                                    </span>
                                )}
                                {track.syncedLyrics && (
                                    <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'var(--accent-color)', color: 'var(--n-000000)', fontWeight: 'bold' }}>LRC</span>
                                )}
                                {track.plainLyrics && !track.syncedLyrics && (
                                    <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'var(--n-444444)', color: 'var(--n-cccccc)' }}>TXT</span>
                                )}
                            </div>

                            <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                    onClick={() => setPreviewId(previewId === track.id ? null : track.id)}
                                    style={{
                                        flex: 1,
                                        padding: '6px',
                                        background: 'var(--n-333333)',
                                        color: 'var(--n-ffffff)',
                                        border: '1px solid var(--n-444444)',
                                        borderRadius: '4px',
                                        cursor: 'pointer',
                                        fontSize: '12px'
                                    }}
                                >
                                    {previewId === track.id ? t('lyrics.search.hidePreview') : t('lyrics.search.preview')}
                                </button>
                                <button
                                    onClick={() => {
                                        if (track.syncedLyrics) onSelect(track.syncedLyrics, 'lrc', track.name, track.artistName);
                                        else if (track.plainLyrics) onSelect(track.plainLyrics, 'txt', track.name, track.artistName);
                                    }}
                                    style={{
                                        flex: 2,
                                        padding: '6px',
                                        background: 'var(--accent-color)', // Highlight primary action
                                        color: 'var(--n-000000)',
                                        border: 'none',
                                        borderRadius: '4px',
                                        cursor: 'pointer',
                                        fontSize: '12px',
                                        fontWeight: 'bold'
                                    }}
                                >
                                    {t('lyrics.search.useLyrics')}
                                </button>
                            </div>

                            {previewId === track.id && (
                                <div style={{
                                    marginTop: '12px',
                                    background: 'var(--n-111111)',
                                    padding: '8px',
                                    borderRadius: '4px',
                                    fontSize: '12px',
                                    color: 'var(--n-cccccc)',
                                    maxHeight: '150px',
                                    overflowY: 'auto',
                                    whiteSpace: 'pre-line',
                                    fontFamily: 'monospace'
                                }}>
                                    {track.syncedLyrics || track.plainLyrics}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default LyricsSearchPane;
