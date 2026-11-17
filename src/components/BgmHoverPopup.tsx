import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ALL_BGM_PLAYLIST_ID, resolveActiveBgmTrackPool } from '../../shared/bgm';
import { bgmController, useBgmControllerState } from '../audio/bgmController';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import NextIcon from '../assets/icons/next.svg';
import PauseIcon from '../assets/icons/pause.svg';
import PlayIcon from '../assets/icons/play.svg';
import CheckIcon from '../assets/icons/check.svg';
import PlaylistIcon from '../assets/icons/playlist_item.svg';

interface BgmHoverPopupProps {
    onOpenBgmView: () => void;
    onMouseEnterPopup: () => void;
    onMouseLeavePopup: () => void;
}

const BgmHoverPopup: React.FC<BgmHoverPopupProps> = ({
    onOpenBgmView,
    onMouseEnterPopup,
    onMouseLeavePopup,
}) => {
    const { t } = useTranslation();
    const { bgmSongs, getSongById } = useLibrary();
    const { isStreamWaiting } = useQueue();
    const { bgmSettings, updateBgmSettings, setActiveBgmPlaylistId } = useUserData();
    const bgmRuntime = useBgmControllerState();
    const [showListMenu, setShowListMenu] = useState(false);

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

    const currentBgmSong = bgmRuntime.currentSongId ? getSongById(bgmRuntime.currentSongId) : null;
    const isAuto = bgmSettings.mode === 'auto';
    const volumePercent = Math.round(bgmSettings.volumeRatio * 100);

    const listOptions = useMemo(
        () => [
            { id: ALL_BGM_PLAYLIST_ID, name: t('bgm.allBgm') },
            ...bgmSettings.playlists.map((p) => ({ id: p.id, name: p.name })),
        ],
        [bgmSettings.playlists, t]
    );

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
                    width: '286px',
                    backgroundColor: '#242424',
                    border: '1px solid #3c3c3c',
                    borderRadius: '12px',
                    padding: '12px 14px',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
                    color: '#fff',
                    fontSize: '12.5px',
                }}
            >
                {/* Header & Mode Toggle */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                    <span style={{ fontWeight: 700, fontSize: '13px' }}>{t('bgm.popup.title')}</span>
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
                        }}
                    >
                        {isAuto ? t('bgm.mode.auto') : t('bgm.mode.manual')}
                    </button>
                </div>

                {/* Active List Picker (custom inline menu to avoid native <select> focus loss) */}
                <div style={{ marginBottom: '10px', position: 'relative' }}>
                    <div style={{ fontSize: '11px', color: '#999', marginBottom: '4px' }}>
                        {t('bgm.popup.activeList')}
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowListMenu((prev) => !prev)}
                        style={{
                            width: '100%',
                            height: '30px',
                            borderRadius: '7px',
                            border: '1px solid #3d3d3d',
                            background: '#1b1b1b',
                            color: '#fff',
                            padding: '0 10px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            cursor: 'pointer',
                            fontSize: '12px',
                        }}
                    >
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {activeListName}
                        </span>
                        <span style={{ color: '#888', fontSize: '10px', flexShrink: 0 }}>
                            {showListMenu ? '▲' : '▼'}
                        </span>
                    </button>

                    {showListMenu && (
                        <div
                            style={{
                                position: 'absolute',
                                top: '100%',
                                left: 0,
                                right: 0,
                                marginTop: '4px',
                                background: '#1e1e1e',
                                border: '1px solid #444',
                                borderRadius: '8px',
                                padding: '4px 0',
                                maxHeight: '150px',
                                overflowY: 'auto',
                                zIndex: 20,
                                boxShadow: '0 8px 18px rgba(0,0,0,0.55)',
                            }}
                        >
                            {listOptions.map((opt) => {
                                const selected = opt.id === bgmSettings.activePlaylistId;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            setActiveBgmPlaylistId(opt.id);
                                            setShowListMenu(false);
                                        }}
                                        style={{
                                            width: '100%',
                                            border: 'none',
                                            background: selected ? 'rgba(255,255,255,0.08)' : 'transparent',
                                            color: '#fff',
                                            padding: '6px 10px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                            cursor: 'pointer',
                                            fontSize: '12px',
                                            textAlign: 'left',
                                        }}
                                    >
                                        <img src={PlaylistIcon} alt="" style={{ width: '13px', height: '13px', opacity: 0.75 }} />
                                        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {opt.name}
                                        </span>
                                        {selected && (
                                            <img src={CheckIcon} alt="" style={{ width: '13px', height: '13px' }} />
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Now Playing / Intermission Status + Controls */}
                <div
                    style={{
                        background: '#1a1a1a',
                        border: '1px solid #303030',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        marginBottom: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                    }}
                >
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                            style={{
                                fontSize: '12px',
                                fontWeight: 600,
                                color: currentBgmSong ? '#fff' : '#9c9c9c',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                            }}
                            title={currentBgmSong?.title}
                        >
                            {activePool.length === 0
                                ? t('bgm.popup.noTracksInList')
                                : currentBgmSong
                                    ? currentBgmSong.title
                                    : (isStreamWaiting ? t('bgm.popup.readyBetweenSongs') : t('bgm.popup.singingInProgress'))}
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button
                            type="button"
                            disabled={!isStreamWaiting || activePool.length === 0}
                            onClick={() => void bgmController.togglePlayPause()}
                            title={bgmRuntime.isPlaying ? t('common.pause') : t('common.play')}
                            style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '50%',
                                border: 'none',
                                background: (!isStreamWaiting || activePool.length === 0) ? '#2b2b2b' : 'var(--accent-color)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: (!isStreamWaiting || activePool.length === 0) ? 'not-allowed' : 'pointer',
                                opacity: (!isStreamWaiting || activePool.length === 0) ? 0.45 : 1,
                            }}
                        >
                            <img
                                src={bgmRuntime.isPlaying ? PauseIcon : PlayIcon}
                                alt=""
                                style={{ width: '13px', height: '13px', filter: 'brightness(0)' }}
                            />
                        </button>
                        <button
                            type="button"
                            disabled={!isStreamWaiting || activePool.length === 0}
                            onClick={() => void bgmController.skipNext()}
                            title={t('bgm.popup.skipNext')}
                            style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '50%',
                                border: '1px solid #3a3a3a',
                                background: '#262626',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: (!isStreamWaiting || activePool.length === 0) ? 'not-allowed' : 'pointer',
                                opacity: (!isStreamWaiting || activePool.length === 0) ? 0.4 : 0.9,
                            }}
                        >
                            <img src={NextIcon} alt="" style={{ width: '15px', height: '15px', filter: 'brightness(0) invert(1)' }} />
                        </button>
                    </div>
                </div>

                {/* Volume Ratio Slider */}
                <div style={{ marginBottom: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: '#bbb', marginBottom: '4px' }}>
                        <span>{t('bgm.popup.volumeRatio')}</span>
                        <span style={{ color: '#fff', fontWeight: 600 }}>{volumePercent}%</span>
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={100}
                        value={volumePercent}
                        onChange={(e) => updateBgmSettings({ volumeRatio: Number(e.target.value) / 100 })}
                        style={{ width: '100%', accentColor: 'var(--accent-color)', cursor: 'pointer' }}
                    />
                </div>

                {/* Quick Nav to BGM Manager */}
                <button
                    type="button"
                    onClick={onOpenBgmView}
                    style={{
                        width: '100%',
                        height: '30px',
                        borderRadius: '7px',
                        border: '1px solid #3c3c3c',
                        background: '#2c2c2c',
                        color: '#fff',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                    }}
                >
                    {t('bgm.popup.manageBgm')}
                </button>
            </div>
        </div>
    );
};

export default BgmHoverPopup;
