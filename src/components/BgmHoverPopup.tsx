import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ALL_BGM_PLAYLIST_ID, resolveActiveBgmTrackPool } from '../../shared/bgm';
import { bgmController, useBgmControllerState } from '../audio/bgmController';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import { coerceDurationSeconds } from '../utils/onlineSongs';
import { getEffectiveSongDuration } from '../utils/songDuration';
import ArtworkTile from './ArtworkTile';
import ScrollingText from './ScrollingText';
import PauseIcon from '../assets/icons/pause.svg';
import PlayIcon from '../assets/icons/play.svg';
import PlaylistIcon from '../assets/icons/playlist.svg';
import PlaylistItemIcon from '../assets/icons/playlist_item.svg';
import SettingsIcon from '../assets/icons/settings.svg';
import VolumeHighIcon from '../assets/icons/volume_high.svg';
import VolumeLowIcon from '../assets/icons/volume_low.svg';
import VolumeMuteIcon from '../assets/icons/volume_mute.svg';

interface BgmHoverPopupProps {
    onOpenBgmView: (targetPlaylistId?: string) => void;
    onOpenBgmSettings: () => void;
    onMouseEnterPopup: () => void;
    onMouseLeavePopup: () => void;
}

const formatDuration = (seconds?: unknown) => {
    const value = coerceDurationSeconds(seconds);
    if (value === undefined) return '--:--';
    const mins = Math.floor(value / 60);
    const secs = Math.floor(value % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const BgmHoverPopup: React.FC<BgmHoverPopupProps> = ({
    onOpenBgmView,
    onOpenBgmSettings,
    onMouseEnterPopup,
    onMouseLeavePopup,
}) => {
    const { t } = useTranslation();
    const { bgmSongs, getSongById } = useLibrary();
    const { isStreamWaiting } = useQueue();
    const { bgmSettings, updateBgmSettings } = useUserData();
    const bgmRuntime = useBgmControllerState();

    const [showDrawer, setShowDrawer] = useState(false);
    const [showVolumeHover, setShowVolumeHover] = useState(false);
    const lastNonZeroVolumeRef = useRef(bgmSettings.volumeRatio > 0 ? bgmSettings.volumeRatio : 0.6);

    useEffect(() => {
        if (bgmSettings.volumeRatio > 0) {
            lastNonZeroVolumeRef.current = bgmSettings.volumeRatio;
        }
    }, [bgmSettings.volumeRatio]);

    const activePool = useMemo(
        () => resolveActiveBgmTrackPool(bgmSongs, bgmSettings),
        [bgmSongs, bgmSettings]
    );

    const activeListName = useMemo(() => {
        if (bgmSettings.activePlaylistId === ALL_BGM_PLAYLIST_ID) {
            return t('bgm.allBgm');
        }
        return bgmSettings.playlists.find((p) => p.id === bgmSettings.activePlaylistId)?.name ?? t('bgm.allBgm');
    }, [bgmSettings.activePlaylistId, bgmSettings.playlists, t]);

    const highlightedSongId = isStreamWaiting
        ? (bgmRuntime.isPlaying ? bgmRuntime.currentSongId : (bgmRuntime.currentSongId ?? bgmRuntime.upcomingSongId))
        : bgmRuntime.upcomingSongId;

    const cardSong = useMemo(() => {
        if (highlightedSongId) {
            const match = getSongById(highlightedSongId);
            if (match && activePool.some((s) => s.id === match.id)) {
                return match;
            }
        }
        return activePool[0] ?? null;
    }, [highlightedSongId, getSongById, activePool]);

    const isAuto = bgmSettings.mode === 'auto';
    const volumePercent = Math.round(bgmSettings.volumeRatio * 100);
    const volumeIcon = bgmSettings.volumeRatio === 0
        ? VolumeMuteIcon
        : bgmSettings.volumeRatio < 0.5
            ? VolumeLowIcon
            : VolumeHighIcon;

    const isShowingActiveRuntime = Boolean(
        isStreamWaiting
        && cardSong
        && bgmRuntime.currentSongId === cardSong.id
        && bgmRuntime.duration > 0
    );
    const progressPct = isShowingActiveRuntime
        ? Math.min(100, Math.max(0, (bgmRuntime.currentTime / bgmRuntime.duration) * 100))
        : 0;

    const canControlPlay = isStreamWaiting && activePool.length > 0;
    const statusHint = activePool.length === 0
        ? t('bgm.popup.noTracksInList')
        : isStreamWaiting
            ? t('bgm.popup.readyBetweenSongs')
            : t('bgm.popup.singingInProgress');

    const handleToggleMute = () => {
        if (bgmSettings.volumeRatio > 0) {
            lastNonZeroVolumeRef.current = bgmSettings.volumeRatio;
            updateBgmSettings({ volumeRatio: 0 });
        } else {
            updateBgmSettings({ volumeRatio: lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 0.6 });
        }
    };

    const handleSelectTrack = (songId: string) => {
        void bgmController.selectTrack(songId, isStreamWaiting);
    };

    return (
        <div
            onMouseEnter={onMouseEnterPopup}
            onMouseLeave={onMouseLeavePopup}
            onClick={(e) => e.stopPropagation()}
            style={{
                position: 'absolute',
                bottom: '100%',
                left: '50%',
                transform: 'translateX(-50%)',
                paddingBottom: '10px',
                zIndex: 1400,
            }}
        >
            <div
                style={{
                    width: '322px',
                    backgroundColor: '#222222',
                    border: '1px solid #3c3c3c',
                    borderRadius: '12px',
                    padding: '11px 12px 12px',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.68)',
                    color: '#fff',
                    fontSize: '12.5px',
                }}
            >
                {/* Header: Icon + Title + Settings Gear + Auto/Manual Switch */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '9px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={isAuto ? 'var(--accent-color)' : '#8e8e93'} strokeWidth="2" style={{ flexShrink: 0 }}>
                            <circle cx="12" cy="12" r="9" />
                            <circle cx="12" cy="12" r="2.2" />
                            <path d="M12 9.8V7.2l2.8-.6" />
                        </svg>
                        <span style={{ fontWeight: 700, fontSize: '13px', whiteSpace: 'nowrap' }}>
                            {t('bgm.popup.title')}
                        </span>
                        <button
                            type="button"
                            onClick={onOpenBgmSettings}
                            title={t('bgm.sidebar.openSettings')}
                            aria-label={t('bgm.sidebar.openSettings')}
                            style={{
                                width: '22px',
                                height: '22px',
                                borderRadius: '6px',
                                border: 'none',
                                background: 'transparent',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                opacity: 0.72,
                                padding: 0,
                                transition: 'opacity 0.15s, background-color 0.15s',
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.opacity = '1';
                                e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.opacity = '0.72';
                                e.currentTarget.style.backgroundColor = 'transparent';
                            }}
                        >
                            <img src={SettingsIcon} alt="" style={{ width: '14px', height: '14px', filter: 'brightness(0) invert(1)', display: 'block' }} />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => updateBgmSettings({ mode: isAuto ? 'manual' : 'auto' })}
                        title={t('bgm.popup.toggleModeHint')}
                        style={{
                            border: '1px solid',
                            borderColor: isAuto ? 'rgba(29, 185, 84, 0.45)' : 'rgba(255,255,255,0.16)',
                            background: isAuto ? 'rgba(29, 185, 84, 0.18)' : 'rgba(255,255,255,0.08)',
                            color: isAuto ? 'var(--accent-color)' : '#c7c7cc',
                            borderRadius: '999px',
                            padding: '2px 10px',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            flexShrink: 0,
                        }}
                    >
                        {isAuto ? t('bgm.mode.auto') : t('bgm.mode.manual')}
                    </button>
                </div>

                {/* Song Card */}
                <div
                    style={{
                        background: '#191919',
                        border: '1px solid #303030',
                        borderRadius: '10px',
                        position: 'relative',
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '9px 8px 9px 10px',
                        }}
                    >
                        {/* Thumbnail */}
                        <ArtworkTile
                            thumbnailPath={cardSong?.thumbnail_path}
                            size={38}
                            style={{ borderColor: '#3a3a3a', borderRadius: '6px' }}
                        />

                        {/* Title + Artist (Marquee scroll, yields to buttons on the right) */}
                        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                            <ScrollingText
                                text={cardSong ? cardSong.title : statusHint}
                                style={{ fontSize: '13px', fontWeight: 600, color: cardSong ? '#fff' : '#a0a0a0', lineHeight: 1.3 }}
                            />
                            <ScrollingText
                                text={cardSong ? (cardSong.artist || statusHint) : activeListName}
                                style={{ fontSize: '11px', color: '#8e8e93', lineHeight: 1.3, marginTop: '2px' }}
                            />
                        </div>

                        {/* Right Controls: Volume Icon (hover slider), White Play/Pause Icon, Playlist Toggle */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                            {/* Volume Icon + Hover Pane */}
                            <div
                                style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                onMouseEnter={() => setShowVolumeHover(true)}
                                onMouseLeave={() => setShowVolumeHover(false)}
                            >
                                <button
                                    type="button"
                                    onClick={handleToggleMute}
                                    title={`${t('bgm.popup.volumeRatio')}: ${volumePercent}%`}
                                    aria-label={t('bgm.popup.volumeRatio')}
                                    style={{
                                        width: '28px',
                                        height: '28px',
                                        borderRadius: '6px',
                                        border: 'none',
                                        background: showVolumeHover ? 'rgba(255,255,255,0.08)' : 'transparent',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        padding: 0,
                                    }}
                                >
                                    <img
                                        src={volumeIcon}
                                        alt=""
                                        style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)', opacity: 0.9, display: 'block' }}
                                    />
                                </button>

                                {showVolumeHover && (
                                    <div
                                        style={{
                                            position: 'absolute',
                                            bottom: '100%',
                                            left: '50%',
                                            transform: 'translateX(-50%)',
                                            paddingBottom: '6px',
                                            zIndex: 25,
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: '36px',
                                                backgroundColor: 'rgba(30, 30, 30, 0.97)',
                                                border: '1px solid rgba(255,255,255,0.14)',
                                                borderRadius: '8px',
                                                padding: '8px 4px',
                                                boxShadow: '0 6px 18px rgba(0,0,0,0.6)',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: 'center',
                                                gap: '6px',
                                            }}
                                        >
                                            <span style={{ fontSize: '10px', fontWeight: 600, color: '#e5e5e5', fontVariantNumeric: 'tabular-nums' }}>
                                                {volumePercent}%
                                            </span>
                                            <div style={{ height: '72px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <input
                                                    type="range"
                                                    min={0}
                                                    max={100}
                                                    value={volumePercent}
                                                    onChange={(e) => updateBgmSettings({ volumeRatio: Number(e.target.value) / 100 })}
                                                    aria-label={t('bgm.popup.volumeRatio')}
                                                    style={{
                                                        WebkitAppearance: 'slider-vertical',
                                                        width: '4px',
                                                        height: '72px',
                                                        accentColor: 'var(--accent-color)',
                                                        cursor: 'pointer',
                                                    } as React.CSSProperties}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Minimal White Play / Pause (no filled circle) */}
                            <button
                                type="button"
                                disabled={!canControlPlay}
                                onClick={() => void bgmController.togglePlayPause()}
                                title={
                                    !canControlPlay
                                        ? statusHint
                                        : bgmRuntime.isPlaying
                                            ? t('common.pause')
                                            : t('common.play')
                                }
                                style={{
                                    width: '28px',
                                    height: '28px',
                                    borderRadius: '6px',
                                    border: 'none',
                                    background: 'transparent',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: canControlPlay ? 'pointer' : 'not-allowed',
                                    opacity: canControlPlay ? 0.95 : 0.32,
                                    padding: 0,
                                    transition: 'background-color 0.15s, opacity 0.15s',
                                }}
                                onMouseEnter={(e) => {
                                    if (canControlPlay) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                            >
                                <img
                                    src={bgmRuntime.isPlaying ? PauseIcon : PlayIcon}
                                    alt=""
                                    style={{
                                        width: '15px',
                                        height: '15px',
                                        filter: 'brightness(0) invert(1)',
                                        display: 'block',
                                        marginLeft: bgmRuntime.isPlaying ? 0 : '1px',
                                    }}
                                />
                            </button>

                            {/* Expandable BGM List Toggle */}
                            <button
                                type="button"
                                onClick={() => setShowDrawer((prev) => !prev)}
                                title={t('bgm.popup.togglePlaylistDrawer')}
                                aria-label={t('bgm.popup.togglePlaylistDrawer')}
                                style={{
                                    width: '28px',
                                    height: '28px',
                                    borderRadius: '6px',
                                    border: 'none',
                                    background: showDrawer ? 'rgba(255,255,255,0.14)' : 'transparent',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    padding: 0,
                                    opacity: showDrawer ? 1 : 0.8,
                                    transition: 'background-color 0.15s, opacity 0.15s',
                                }}
                                onMouseEnter={(e) => {
                                    if (!showDrawer) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)';
                                    e.currentTarget.style.opacity = '1';
                                }}
                                onMouseLeave={(e) => {
                                    if (!showDrawer) e.currentTarget.style.backgroundColor = 'transparent';
                                    if (!showDrawer) e.currentTarget.style.opacity = '0.8';
                                }}
                            >
                                <img
                                    src={PlaylistIcon}
                                    alt=""
                                    style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)', display: 'block' }}
                                />
                            </button>
                        </div>
                    </div>

                    {/* Engraved Non-Scrubbable Bottom Progress Groove */}
                    <div
                        style={{
                            width: '100%',
                            height: '3px',
                            backgroundColor: 'rgba(255,255,255,0.07)',
                            boxShadow: 'inset 0 1px 1px rgba(0,0,0,0.45)',
                            borderRadius: '0 0 9px 9px',
                            overflow: 'hidden',
                            pointerEvents: 'none',
                        }}
                    >
                        <div
                            style={{
                                width: `${progressPct}%`,
                                height: '100%',
                                backgroundColor: bgmRuntime.isPlaying ? 'var(--accent-color)' : 'rgba(255,255,255,0.34)',
                                transition: 'width 0.14s linear',
                            }}
                        />
                    </div>
                </div>

                {/* Collapsible 4-Row BGM Drawer (Only visible when Playlist icon clicked) */}
                {showDrawer && (
                    <div
                        style={{
                            marginTop: '9px',
                            paddingTop: '8px',
                            borderTop: '1px solid rgba(255,255,255,0.1)',
                        }}
                    >
                        {/* Active List Link + Count */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px', padding: '0 2px' }}>
                            <button
                                type="button"
                                onClick={() => onOpenBgmView(bgmSettings.activePlaylistId)}
                                title={t('bgm.popup.openActiveListHint')}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    minWidth: 0,
                                    maxWidth: '215px',
                                    padding: '3px 8px',
                                    borderRadius: '6px',
                                    border: '1px solid rgba(255,255,255,0.1)',
                                    background: 'rgba(255,255,255,0.05)',
                                    color: '#e5e5e5',
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.background = 'rgba(255,255,255,0.11)';
                                    e.currentTarget.style.color = '#fff';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
                                    e.currentTarget.style.color = '#e5e5e5';
                                }}
                            >
                                <img
                                    src={PlaylistItemIcon}
                                    alt=""
                                    style={{ width: '13px', height: '13px', filter: 'brightness(0) invert(1)', opacity: 0.85, flexShrink: 0 }}
                                />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {activeListName}
                                </span>
                                <span style={{ fontSize: '11px', opacity: 0.75, flexShrink: 0 }}>↗</span>
                            </button>

                            <span style={{ fontSize: '11px', color: '#8e8e93', flexShrink: 0 }}>
                                {t('bgm.popup.trackCount', { count: activePool.length })}
                            </span>
                        </div>

                        {/* Max 4 Visible Rows Scrollable Track List */}
                        {activePool.length === 0 ? (
                            <div style={{ padding: '16px 8px', textAlign: 'center', color: '#777', fontSize: '12px' }}>
                                {t('bgm.popup.noTracksInList')}
                            </div>
                        ) : (
                            <div
                                style={{
                                    maxHeight: '176px', // 4 rows * 44px
                                    overflowY: 'auto',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '2px',
                                    paddingRight: '2px',
                                }}
                            >
                                {activePool.map((song) => {
                                    const isHighlighted = song.id === cardSong?.id;
                                    return (
                                        <div
                                            key={song.id}
                                            onDoubleClick={() => handleSelectTrack(song.id)}
                                            title={isStreamWaiting ? t('bgm.popup.doubleClickToPlay') : t('bgm.popup.doubleClickToQueueNext')}
                                            style={{
                                                height: '42px',
                                                minHeight: '42px',
                                                display: 'grid',
                                                gridTemplateColumns: '30px minmax(0, 1fr) auto',
                                                alignItems: 'center',
                                                gap: '8px',
                                                padding: '0 6px',
                                                borderRadius: '6px',
                                                cursor: 'pointer',
                                                backgroundColor: isHighlighted ? 'rgba(29, 185, 84, 0.12)' : 'transparent',
                                                transition: 'background-color 0.12s',
                                            }}
                                            onMouseEnter={(e) => {
                                                if (!isHighlighted) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)';
                                            }}
                                            onMouseLeave={(e) => {
                                                if (!isHighlighted) e.currentTarget.style.backgroundColor = 'transparent';
                                            }}
                                        >
                                            <ArtworkTile
                                                thumbnailPath={song.thumbnail_path}
                                                size={30}
                                                title={isStreamWaiting ? t('common.play') : t('bgm.popup.setUpNext')}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSelectTrack(song.id);
                                                }}
                                                overlay={
                                                    <img
                                                        src={PlayIcon}
                                                        alt=""
                                                        style={{ width: '11px', height: '11px', filter: 'brightness(0) invert(1)', display: 'block' }}
                                                    />
                                                }
                                                style={{
                                                    borderColor: isHighlighted ? 'rgba(29, 185, 84, 0.45)' : '#3a3a3a',
                                                }}
                                            />

                                            <div style={{ minWidth: 0, overflow: 'hidden' }}>
                                                <div
                                                    style={{
                                                        fontSize: '12px',
                                                        fontWeight: isHighlighted ? 600 : 400,
                                                        color: isHighlighted ? 'var(--accent-color)' : '#eee',
                                                        whiteSpace: 'nowrap',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis',
                                                    }}
                                                >
                                                    {song.title}
                                                </div>
                                                <div
                                                    style={{
                                                        fontSize: '10px',
                                                        color: '#888',
                                                        whiteSpace: 'nowrap',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis',
                                                    }}
                                                >
                                                    {song.artist || t('songManagement.unknownArtist')}
                                                </div>
                                            </div>

                                            <span style={{ fontSize: '11px', color: isHighlighted ? 'var(--accent-color)' : '#787878', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                                                {isHighlighted && !isStreamWaiting
                                                    ? t('bgm.popup.upNextBadge')
                                                    : formatDuration(getEffectiveSongDuration(song))}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default BgmHoverPopup;
