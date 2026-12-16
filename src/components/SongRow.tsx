import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SongMeta } from '../../shared/songTypes';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import { useLibrary } from '../contexts/LibraryContext';
import { useDownloadJobs } from '../hooks/useDownloadJobs';
import { useSeparationEnv } from '../contexts/SeparationEnvContext';
import SongContextMenu from './SongContextMenu';
import OnlineSongContextMenu from './OnlineSongContextMenu';
import AddToPlaylistMenu from './AddToPlaylistMenu';
import AddToBgmPlaylistMenu from './AddToBgmPlaylistMenu';
import OnlineDownloadPanel from './OnlineDownloadPanel';
import YouTubeDownloadControl, { YouTubeDownloadTarget } from './YouTubeDownloadControl';
import ArtworkTile from './ArtworkTile';
import FitText from './FitText';
import SmartLyricsPill from './SmartLyricsPill';
import { useEnsureYoutubeThumbnail } from '../hooks/useEnsureYoutubeThumbnail';
import FavoritesIcon from '../assets/icons/favorites.svg';
import FavoritesFilledIcon from '../assets/icons/favorites_filled.svg';
import AddIcon from '../assets/icons/add.svg';
import MoreIcon from '../assets/icons/more.svg';
import PlayIcon from '../assets/icons/play.svg';
import { coerceDurationSeconds, getDownloadState, getSongYoutubeId, getStreamingSongThumbnailUrl } from '../utils/onlineSongs';
import { SONG_TABLE_GRID, PLAYLIST_SONG_TABLE_GRID, BGM_SONG_TABLE_GRID, SONG_TABLE_ROW_PADDING } from './songTableLayout';
import { getAudioStatusLabel, getLyricsStatusLabel, getSongTypeLabel } from '../i18n/domainLabels';
import { getEffectiveSongDuration } from '../utils/songDuration';

interface SongRowProps {
    song: SongMeta;
    index: number;
    songNumber?: number;
    isActive: boolean;
    context: 'library' | 'favorites' | 'recent' | 'playlist' | 'bgm' | 'bgm-playlist';
    onEditLyrics?: (song: SongMeta) => void;
    showType?: boolean;
    showAudioStatus?: boolean;
    showLyricStatus?: boolean;
    showDuration?: boolean;
    customActions?: React.ReactNode;
    canReorder?: boolean;
    reorderLockedHint?: string;
    isDraggingSource?: boolean;
    isAnyDragging?: boolean;
    onDragHandlePointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
}

const formatDuration = (seconds?: unknown) => {
    const value = coerceDurationSeconds(seconds);
    if (value === undefined) return '--:--';
    const mins = Math.floor(value / 60);
    const secs = Math.floor(value % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const SongRow: React.FC<SongRowProps> = ({
    song,
    index,
    songNumber,
    isActive,
    context,
    onEditLyrics,
    showType = true,
    showAudioStatus = true,
    showLyricStatus = true,
    showDuration = true,
    customActions,
    canReorder = false,
    reorderLockedHint,
    isDraggingSource = false,
    isAnyDragging = false,
    onDragHandlePointerDown,
}) => {
    const { t } = useTranslation();
    const { playImmediate, previewBgm } = useQueue();
    const { isFavorite, toggleFavorite } = useUserData();
    const { allSongs, refreshSongs } = useLibrary();
    const downloadJobs = useDownloadJobs();
    const { requestSeparation } = useSeparationEnv();
    const [isHovered, setIsHovered] = useState(false);
    const [contextMenuPosition, setContextMenuPosition] = useState<{ x: number; y: number } | null>(null);
    const [showAddToPlaylistMenu, setShowAddToPlaylistMenu] = useState<{ x: number; y: number } | null>(null);
    const [customDownloadTarget, setCustomDownloadTarget] = useState<YouTubeDownloadTarget | null>(null);
    const isBgmTrack = song.type === 'BGM' || context === 'bgm' || context === 'bgm-playlist';
    const isCompactBgmTable = context === 'bgm' || context === 'bgm-playlist';
    const isStreaming = song.audio_status === 'streaming';
    const youtubeId = getSongYoutubeId(song);
    const downloadState = youtubeId ? getDownloadState(allSongs, downloadJobs, youtubeId) : { kind: 'none' as const };
    useEnsureYoutubeThumbnail(song);

    const handleDoubleClick = () => {
        if (isBgmTrack) {
            void previewBgm(song.id);
        } else {
            playImmediate(song.id);
        }
    };

    const handleArtworkClick = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        if (isBgmTrack) {
            void previewBgm(song.id);
        } else {
            playImmediate(song.id);
        }
    };

    const handleContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        setContextMenuPosition({ x: e.clientX, y: e.clientY });
    };

    const handleAddToPlaylistClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        setShowAddToPlaylistMenu({ x: rect.left, y: rect.bottom + 5 });
    };

    const audioColor =
        song.audio_status === 'separated'
            ? '#8be28b'
            : song.audio_status === 'separation_failed' || song.audio_status === 'error'
                ? '#ff8b8b'
                : '#e0a040';
    const typeLabel = isStreaming ? '-' : getSongTypeLabel(t, song.type);
    const audioStatusLabel = getAudioStatusLabel(t, song.audio_status);
    const audioStatusTitle = song.last_separation_error ? `${audioStatusLabel}: ${song.last_separation_error}` : audioStatusLabel;
    const lyricStatusLabel = getLyricsStatusLabel(t, song.lyrics_status, true);
    const separationActionLabel = song.audio_status === 'separation_failed' ? t('common.retry') : t('songManagement.separate');

    return (
        <>
            <div
                data-reorder-index={canReorder ? index : undefined}
                style={{
                    display: 'grid',
                    gridTemplateColumns: isCompactBgmTable
                        ? BGM_SONG_TABLE_GRID
                        : songNumber !== undefined
                            ? PLAYLIST_SONG_TABLE_GRID
                            : SONG_TABLE_GRID,
                    padding: SONG_TABLE_ROW_PADDING,
                    borderBottom: '1px solid var(--n-252525)',
                    color: 'var(--n-ffffff)',
                    fontSize: '14px',
                    alignItems: 'center',
                    backgroundColor: isActive ? 'var(--n-262626)' : isHovered && !isAnyDragging ? 'var(--n-202020)' : 'transparent',
                    opacity: isDraggingSource ? 0.35 : 1,
                    cursor: 'pointer',
                    transition: 'background-color 0.1s, opacity 0.12s',
                }}
                onDoubleClick={handleDoubleClick}
                onContextMenu={handleContextMenu}
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
            >
                {/* Index # / Drag Handle (Ordered playlists & BGM only) */}
                {songNumber !== undefined && (
                    <div
                        data-reorder-handle="true"
                        onPointerDown={canReorder ? onDragHandlePointerDown : undefined}
                        onClick={(e) => {
                            if (canReorder) e.stopPropagation();
                        }}
                        onDoubleClick={(e) => {
                            if (canReorder) e.stopPropagation();
                        }}
                        title={reorderLockedHint}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            height: '100%',
                            cursor: canReorder ? (isDraggingSource ? 'grabbing' : 'grab') : 'default',
                            color: isActive ? 'var(--accent-color)' : 'var(--n-888888)',
                            fontSize: '12.5px',
                            fontWeight: isActive ? 700 : 500,
                            fontVariantNumeric: 'tabular-nums',
                            userSelect: 'none',
                        }}
                    >
                        {canReorder && isHovered && !isAnyDragging ? (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="#9ca3af" aria-hidden="true">
                                <circle cx="8" cy="5" r="2" />
                                <circle cx="16" cy="5" r="2" />
                                <circle cx="8" cy="12" r="2" />
                                <circle cx="16" cy="12" r="2" />
                                <circle cx="8" cy="19" r="2" />
                                <circle cx="16" cy="19" r="2" />
                            </svg>
                        ) : (
                            <span>{songNumber}</span>
                        )}
                    </div>
                )}

                {/* Artwork / Play */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ArtworkTile
                        thumbnailPath={song.thumbnail_path}
                        remoteUrl={getStreamingSongThumbnailUrl(song)}
                        size={38}
                        title={t('common.play', { defaultValue: '播放' })}
                        onClick={handleArtworkClick}
                        overlay={<img src={PlayIcon} alt="" style={{ width: '16px', height: '16px', display: 'block', filter: 'brightness(0) invert(1)' }} />}
                        style={{ borderColor: isActive ? 'rgba(255, 255, 255, 0.32)' : 'var(--n-3a3a3a)' }}
                    />
                </div>

                {/* Title + Artist */}
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingLeft: '8px', paddingRight: '10px', overflow: 'hidden' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, marginBottom: '2px' }}>
                        <div
                            title={song.title}
                            style={{
                                fontWeight: isActive ? 700 : 500,
                                color: isActive ? 'var(--accent-color)' : 'var(--n-ffffff)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                minWidth: 0
                            }}
                        >
                            {song.title}
                        </div>
                        {!isBgmTrack && !isStreaming && <SmartLyricsPill song={song} />}
                    </div>
                    <div
                        title={song.artist || t('songManagement.unknownArtist')}
                        style={{
                            fontSize: '12px',
                            color: 'var(--n-888888)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                        }}
                    >
                        {song.artist || t('songManagement.unknownArtist')}
                    </div>
                </div>

                {/* Heart Icon */}
                {!isCompactBgmTable && (
                    isBgmTrack ? (
                        <div />
                    ) : (
                        <div style={{ textAlign: 'center', display: 'flex', justifyContent: 'center' }}>
                            <img
                                src={isFavorite(song.id) ? FavoritesFilledIcon : FavoritesIcon}
                                alt="Favorite"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    toggleFavorite(song.id);
                                }}
                                style={{
                                    width: '20px',
                                    height: '20px',
                                    cursor: 'pointer',
                                    display: 'block'
                                }}
                                title={isFavorite(song.id) ? t('shell.player.removeFavorite') : t('shell.player.addFavorite')}
                            />
                        </div>
                    )
                )}

                {/* Hover Actions */}
                <div style={{ display: 'flex', gap: '28px', paddingLeft: '8px', opacity: isHovered ? 1 : 0, transition: 'opacity 0.1s', alignItems: 'center' }}>
                    <button
                        onClick={handleAddToPlaylistClick}
                        title={isBgmTrack ? t('bgm.playlists.addToList') : t('songManagement.addToPlaylistOrQueue')}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            padding: '0',
                            display: 'flex',
                            alignItems: 'center',
                            opacity: 0.7,
                            transition: 'opacity 0.2s'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                        onMouseLeave={(e) => e.currentTarget.style.opacity = '0.7'}
                    >
                        <img src={AddIcon} alt="Add" style={{ width: '20px', height: '20px', display: 'block' }} />
                    </button>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setContextMenuPosition({ x: e.clientX, y: e.clientY });
                        }}
                        title={t('shell.topBar.more')}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            padding: '0',
                            display: 'flex',
                            alignItems: 'center',
                            opacity: 0.7,
                            transition: 'opacity 0.2s'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                        onMouseLeave={(e) => e.currentTarget.style.opacity = '0.7'}
                    >
                        <img src={MoreIcon} alt="More" style={{ width: '20px', height: '20px', display: 'block' }} />
                    </button>
                    {customActions}
                </div>

                {/* Type */}
                {!isCompactBgmTable && (
                    <div style={{ color: 'var(--n-b3b3b3)', fontSize: '13px', textAlign: 'center', minWidth: 0 }}>
                        {showType && (
                            <FitText
                                text={typeLabel}
                                baseFontSize={13}
                                minFontSize={10}
                                style={{ color: 'inherit', textAlign: 'center' }}
                            />
                        )}
                    </div>
                )}

                {/* Audio Status */}
                {!isCompactBgmTable && (
                    <div style={{ color: song.type === 'BGM' || song.type === '伴奏' ? 'var(--n-b3b3b3)' : audioColor, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', minWidth: 0, overflow: 'hidden' }} title={song.type === 'BGM' || song.type === '伴奏' ? undefined : audioStatusTitle}>
                        {showAudioStatus && (
                            isStreaming && youtubeId ? (
                                <YouTubeDownloadControl
                                    target={{ youtubeId, title: song.title, artist: song.artist }}
                                    state={downloadState}
                                    variant="status"
                                    rowHovered={isHovered}
                                    onQueued={refreshSongs}
                                    onCustomDownload={setCustomDownloadTarget}
                                />
                            ) : song.type === '伴奏' || song.type === 'BGM' ? (
                                <span>-</span>
                            ) : (
                                <>
                                    <FitText
                                        text={audioStatusLabel}
                                        title={audioStatusTitle}
                                        ariaLabel={audioStatusLabel}
                                        baseFontSize={13}
                                        minFontSize={10}
                                        style={{ color: 'inherit', textAlign: 'center', width: 'auto', flex: '0 1 auto' }}
                                    />

                                    {/* Quality Badge */}
                                    {song.audio_status === 'separated' && song.separation_quality && (
                                        <span style={{
                                            fontSize: '10px',
                                            padding: '1px 4px',
                                            borderRadius: '4px',
                                            backgroundColor: song.separation_quality === 'high' ? '#4caf50' : song.separation_quality === 'fast' ? '#ff9800' : '#2196f3',
                                            color: 'var(--n-ffffff)',
                                            fontWeight: 'bold',
                                            marginLeft: '2px',
                                            flexShrink: 0
                                        }}>
                                            {song.separation_quality === 'high' ? 'HQ' : song.separation_quality === 'fast' ? t('songManagement.fastBadge') : t('songManagement.normalBadge')}
                                        </span>
                                    )}

                                    {song.audio_status === 'separating' && <span style={{ fontSize: '12px' }}>⋯</span>}

                                    {/* Separation Button for Original Songs */}
                                    {song.type === '原曲' && (
                                        (song.audio_status === 'original_only' || song.audio_status === 'separation_failed' || song.audio_status === 'ready') ? (
                                            <button
                                                onClick={async (e) => {
                                                    e.stopPropagation();
                                                    try {
                                                        await requestSeparation(song.id);
                                                    } catch (err) {
                                                        console.error('Failed to request separation', err);
                                                    }
                                                }}
                                                style={{
                                                    padding: '2px 6px',
                                                    backgroundColor: 'var(--accent-color)',
                                                    color: 'var(--n-000000)',
                                                    border: 'none',
                                                    borderRadius: '4px',
                                                    cursor: 'pointer',
                                                    fontSize: '11px',
                                                    fontWeight: 700,
                                                    marginLeft: '2px',
                                                    maxWidth: '54px',
                                                    minWidth: '42px',
                                                    flexShrink: 0,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    overflow: 'hidden'
                                                }}
                                                title={separationActionLabel}
                                                aria-label={separationActionLabel}
                                            >
                                                <FitText
                                                    text={separationActionLabel}
                                                    baseFontSize={11}
                                                    minFontSize={9}
                                                    style={{ color: 'inherit', fontWeight: 700, textAlign: 'center' }}
                                                />
                                            </button>
                                        ) : null
                                    )}
                                </>
                            )
                        )}
                    </div>
                )}

                {/* Lyric Status */}
                {!isCompactBgmTable && (
                    <div style={{
                        color: song.type !== 'BGM' && song.lyrics_status === 'synced' ? '#4caf50' : 'var(--n-b3b3b3)',
                        fontSize: '13px',
                        textAlign: 'center',
                        minWidth: 0
                    }}>
                        {showLyricStatus && (
                            song.type === 'BGM' ? (
                                <span>-</span>
                            ) : (
                                <FitText
                                    text={lyricStatusLabel}
                                    baseFontSize={13}
                                    minFontSize={10}
                                    style={{ color: 'inherit', textAlign: 'center' }}
                                />
                            )
                        )}
                    </div>
                )}

                {/* Duration */}
                <div style={{ color: 'var(--n-b3b3b3)', fontSize: '13px', textAlign: 'center' }}>
                    {showDuration && formatDuration(getEffectiveSongDuration(song))}
                </div>
            </div>

            {contextMenuPosition && (
                isStreaming ? (
                    <OnlineSongContextMenu
                        song={song}
                        position={contextMenuPosition}
                        onClose={() => setContextMenuPosition(null)}
                        onEditLyrics={onEditLyrics}
                        onDownloadQueued={refreshSongs}
                        onCustomDownload={setCustomDownloadTarget}
                        downloadState={downloadState}
                    />
                ) : (
                    <SongContextMenu
                        song={song}
                        position={contextMenuPosition}
                        onClose={() => setContextMenuPosition(null)}
                        onEditLyrics={onEditLyrics}
                    />
                )
            )}

            {showAddToPlaylistMenu && (
                isBgmTrack ? (
                    <AddToBgmPlaylistMenu
                        songId={song.id}
                        position={showAddToPlaylistMenu}
                        onClose={() => setShowAddToPlaylistMenu(null)}
                    />
                ) : (
                    <AddToPlaylistMenu
                        songId={song.id}
                        position={showAddToPlaylistMenu}
                        onClose={() => setShowAddToPlaylistMenu(null)}
                    />
                )
            )}

            {customDownloadTarget && (
                <OnlineDownloadPanel
                    target={customDownloadTarget}
                    onClose={() => setCustomDownloadTarget(null)}
                    onQueued={refreshSongs}
                />
            )}
        </>
    );
};

export default SongRow;
