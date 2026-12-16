import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SongMeta } from '../../library/songLibrary';
import { getAudioStatusLabel, getLyricsStatusLabel, getSongTypeLabel } from '../../i18n/domainLabels';

type Section = 'local' | 'online';

/** Collapsed sections, remembered for this app session only. */
const collapsedThisSession: Record<Section, boolean> = { local: false, online: false };

interface EditorSongListProps {
    songs: SongMeta[];
    loading: boolean;
    selectedSongId: string | null;
    /** Smart Align in progress: other songs can't be picked. */
    locked: boolean;
    onSelect: (song: SongMeta) => void;
}

const pillColors: Record<string, [string, string]> = {
    synced: ['rgba(var(--accent-color-rgb), 0.15)', 'var(--accent-color)'],
    text_only: ['rgba(240, 195, 107, 0.15)', '#f0c36b'],
    none: ['var(--n-222222)', 'var(--n-888888)'],
    separated: ['rgba(125, 170, 255, 0.15)', '#9bbcff'],
    separation_failed: ['rgba(255, 107, 107, 0.15)', '#ff8b8b'],
    error: ['rgba(255, 107, 107, 0.15)', '#ff8b8b'],
    missing: ['rgba(255, 107, 107, 0.15)', '#ff8b8b'],
};

const Pill: React.FC<{ tone: string; children: React.ReactNode }> = ({ tone, children }) => {
    const [bg, fg] = pillColors[tone] ?? ['var(--n-222222)', 'var(--n-aaaaaa)'];
    return (
        <span style={{ padding: '1px 6px', borderRadius: '999px', background: bg, color: fg, fontSize: '10px', fontWeight: 600, whiteSpace: 'nowrap' }}>
            {children}
        </span>
    );
};

/**
 * The editor's song list: Local and Online sections (newest first, as the library sorts them), each collapsible
 * for the session. The selected song's section is always open; search filters both.
 */
const EditorSongList: React.FC<EditorSongListProps> = ({ songs, loading, selectedSongId, locked, onSelect }) => {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState(collapsedThisSession);
    const q = query.trim().toLowerCase();
    const matches = q
        ? songs.filter((s) => s.title.toLowerCase().includes(q) || Boolean(s.artist?.toLowerCase().includes(q)))
        : songs;
    const sections: Record<Section, SongMeta[]> = {
        local: matches.filter((s) => s.audio_status !== 'streaming'),
        online: matches.filter((s) => s.audio_status === 'streaming'),
    };
    const selectedSection = songs.find((s) => s.id === selectedSongId)?.audio_status === 'streaming' ? 'online' : 'local';
    const toggle = (section: Section) => {
        const next = { ...collapsed, [section]: !collapsed[section] };
        Object.assign(collapsedThisSession, next);
        setCollapsed(next);
    };

    const renderSong = (song: SongMeta) => {
        const active = song.id === selectedSongId;
        const artist = song.artist || t('songManagement.unknownArtist');
        const songTypeLabel = getSongTypeLabel(t, song.type);
        return (
            <div
                key={song.id}
                data-testid="editor-song-item"
                onClick={() => !locked && onSelect(song)}
                style={{
                    padding: '8px',
                    borderRadius: '8px',
                    background: active ? 'var(--n-1f1f1f)' : 'var(--n-161616)',
                    border: active ? '1px solid var(--accent-color)' : '1px solid var(--n-222222)',
                    cursor: locked ? 'not-allowed' : 'pointer',
                    overflow: 'hidden',
                    opacity: locked && !active ? 0.3 : 1,
                }}
            >
                <div title={song.title} style={{ color: 'var(--n-ffffff)', fontWeight: 700, marginBottom: '2px', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {song.title}
                </div>
                <div title={`${artist} ・ ${songTypeLabel}`} style={{ color: 'var(--n-aaaaaa)', fontSize: '11px', marginBottom: '5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {artist} ・ {songTypeLabel}
                </div>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                    {song.audio_status !== 'streaming' && <Pill tone={song.audio_status}>{getAudioStatusLabel(t, song.audio_status)}</Pill>}
                    <Pill tone={song.lyrics_status ?? 'none'}>{getLyricsStatusLabel(t, song.lyrics_status, true)}</Pill>
                </div>
            </div>
        );
    };

    return (
        <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, color: 'var(--n-ffffff)', fontSize: '16px' }}>{t('lyrics.editor.songList')}</h2>
                <span style={{ color: 'var(--n-888888)', fontSize: '11px' }}>{loading ? '...' : `${songs.length}`}</span>
            </div>

            <input
                type="text"
                placeholder={t('common.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ width: '100%', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--n-333333)', background: 'var(--n-1a1a1a)', color: 'var(--n-ffffff)', fontSize: '12px', boxSizing: 'border-box' }}
            />

            {songs.length === 0 ? (
                <div style={{ color: 'var(--n-777777)', fontSize: '12px' }}>{t('songList.empty')}</div>
            ) : (
                (['local', 'online'] as Section[]).map((section) => {
                    const list = sections[section];
                    if (list.length === 0) return null;
                    // While searching, or when it holds the selected song, a section stays open.
                    const open = !collapsed[section] || Boolean(q) || section === selectedSection;
                    return (
                        <div key={section} data-testid={`editor-song-section-${section}`} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <button
                                type="button"
                                aria-expanded={open}
                                disabled={section === selectedSection || Boolean(q)}
                                onClick={() => toggle(section)}
                                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '2px 0', background: 'transparent', border: 'none', color: 'var(--n-999999)', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', cursor: section === selectedSection || q ? 'default' : 'pointer' }}
                            >
                                <span style={{ display: 'inline-block', width: '10px', transition: 'transform 0.15s', transform: open ? 'rotate(90deg)' : 'none' }}>▸</span>
                                <span>{t(`lyrics.editor.songSections.${section}`)}</span>
                                <span style={{ color: 'var(--n-666666)', fontWeight: 600 }}>{list.length}</span>
                            </button>
                            {open && list.map(renderSong)}
                        </div>
                    );
                })
            )}
        </>
    );
};

export default EditorSongList;
