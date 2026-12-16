import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SongMeta } from '../../shared/songTypes';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import { useLibrary } from '../contexts/LibraryContext';
import EditSongDialog from './EditSongDialog';
import AddToPlaylistMenu from './AddToPlaylistMenu';
import AddToBgmPlaylistMenu from './AddToBgmPlaylistMenu';

// Icons
import PlayMenuIcon from '../assets/icons/play_menu.svg';
import QueueAddIcon from '../assets/icons/queue_add.svg';
import FavoritesIcon from '../assets/icons/favorites.svg';
import FavoritesFilledIcon from '../assets/icons/favorites_filled.svg';
import PlaylistItemIcon from '../assets/icons/playlist_item.svg';
import LyricsIcon from '../assets/icons/lyrics.svg';
import EditIcon from '../assets/icons/edit.svg';
import DeleteIcon from '../assets/icons/delete.svg';
import SeparateIcon from '../assets/icons/separate.svg';
import FolderOpenIcon from '../assets/icons/folder_open.svg';
import { useSeparationEnv } from '../contexts/SeparationEnvContext';
import LyricsAlignDownloadPrompt from './LyricsAlignDownloadPrompt';
import { appConfirm } from './AppDialog';
import { BetaBadge } from './LyricsAlignSettingsSection';
import { recommendedTimingMode } from '../../shared/lyricsAlign';
import type { LyricsAlignMode } from '../../shared/lyricsAlignTypes';
import { parseLrc } from '../../shared/lyrics';

interface SongContextMenuProps {
    song: SongMeta;
    position: { x: number; y: number };
    onClose: () => void;
    onEditLyrics?: (song: SongMeta) => void;
    /** Delete is shown greyed out with a tooltip (e.g. while the Lyrics Editor is open). */
    deleteDisabled?: boolean;
}

const SongContextMenu: React.FC<SongContextMenuProps> = ({ song, position, onClose, onEditLyrics, deleteDisabled }) => {
    const { t } = useTranslation();
    const menuRef = useRef<HTMLDivElement>(null);
    const playlistItemRef = useRef<HTMLDivElement>(null);
    const { playImmediate, previewBgm, addToQueue, removeDeletedSong } = useQueue();
    const { isFavorite, toggleFavorite, cleanupSong } = useUserData();
    const { requestSeparation, isReady: separationReady, isInstalling: separationInstalling, openSetupModal } = useSeparationEnv();
    const { deleteSong } = useLibrary();
    const isBgm = song.type === 'BGM';

    const [activeSubmenu, setActiveSubmenu] = useState<'playlist' | 'separation' | null>(null);
    const [showEditDialog, setShowEditDialog] = useState(false);
    const [alignPromptBytes, setAlignPromptBytes] = useState<number | null>(null);
    const [adjustedPosition, setAdjustedPosition] = useState(position);
    const [playlistMenuPosition, setPlaylistMenuPosition] = useState({ x: 0, y: 0 });

    // Smart Positioning
    useLayoutEffect(() => {
        if (menuRef.current) {
            const rect = menuRef.current.getBoundingClientRect();
            const { innerHeight, innerWidth } = window;
            let { x, y } = position;

            // Vertical adjustment
            if (y + rect.height > innerHeight) {
                y = y - rect.height;
                if (y < 0) y = 10;
            }

            // Horizontal adjustment
            if (x + rect.width > innerWidth) {
                x = innerWidth - rect.width - 10;
            }

            setAdjustedPosition({ x, y });
        }
    }, [position, activeSubmenu]);

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                if (!showEditDialog) {
                    onClose();
                }
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [onClose, showEditDialog]);

    const handleSubmenuEnter = (menu: 'playlist' | 'separation') => {
        if (menu === 'playlist' && playlistItemRef.current) {
            const rect = playlistItemRef.current.getBoundingClientRect();
            setPlaylistMenuPosition({ x: rect.right - 5, y: rect.top });
        }

        setActiveSubmenu(menu);
    };

    const clearSubmenu = () => {
        setActiveSubmenu(null);
    };

    const style: React.CSSProperties = {
        position: 'fixed',
        left: adjustedPosition.x,
        top: adjustedPosition.y,
        backgroundColor: 'var(--n-2d2d2d)',
        border: '1px solid var(--n-3a3a3a)',
        borderRadius: '8px',
        padding: '6px 0',
        zIndex: 10000,
        boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
        minWidth: '200px',
        color: 'var(--n-ffffff)',
        fontSize: '14px',
    };

    const itemStyle: React.CSSProperties = {
        padding: '8px 12px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        position: 'relative',
    };

    const iconStyle: React.CSSProperties = {
        width: '20px',
        height: '20px',
        opacity: 0.8,
        display: 'block'
    };

    const separatorStyle: React.CSSProperties = {
        height: '1px',
        backgroundColor: 'var(--n-3a3a3a)',
        margin: '4px 0',
    };

    const handlePlay = () => {
        if (isBgm) {
            void previewBgm(song.id);
        } else {
            playImmediate(song.id);
        }
        onClose();
    };

    const handleAddToQueue = () => {
        addToQueue(song.id);
        onClose();
    };

    const handleToggleFavorite = () => {
        toggleFavorite(song.id);
        onClose();
    };

    const handleEditDetails = () => {
        setShowEditDialog(true);
    };

    const handleDeleteSong = async () => {
        // Close menu immediately so it doesn't block the confirmation dialog
        onClose();
        const confirmed = await appConfirm(t('electron.dialog.deleteSong.message'), { confirmLabel: t('electron.dialog.delete'), danger: true });
        if (!confirmed) return;

        try {
            const success = await deleteSong(song.id);

            // Only cleanup if deletion was confirmed and successful
            if (success) {
                removeDeletedSong(song.id);
                cleanupSong(song.id);
            }
        } catch (err) {
            console.error('Failed to delete song', err);
        }
    };

    const hasLyrics = song.lyrics_status === 'synced' || song.lyrics_status === 'text_only';

    // The recommended timing action for a song with lyrics (the Smart Lyrics pane's Recommended card); null: no lyrics.
    const timingMode = async (): Promise<LyricsAlignMode | null> => {
        if (!hasLyrics) return null;
        const synced = song.lyrics_status === 'synced' ? await window.khelper?.lyrics.readSyncedLyrics(song.id) : null;
        return synced ? recommendedTimingMode(parseLrc(synced.content)) : 'auto';
    };
    // Shown beside Smart Lyrics: the action a click runs.
    const [smartMode, setSmartMode] = useState<LyricsAlignMode | null | undefined>(undefined);
    useEffect(() => {
        if (song.type !== '原曲') return;
        let live = true;
        void timingMode().then((m) => { if (live) setSmartMode(m); }).catch(() => {});
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [song.id, song.type, song.lyrics_status]);

    // One background task: find lyrics when the song has none (never replaces lyrics), separate when needed, then time
    // the lines with the recommended action. Instrumentals only look the lyrics up.
    const queueSmartLyrics = async () => {
        const api = window.khelper?.lyricsAlign;
        if (song.type === '伴奏') {
            await api?.queue(song.id, 'auto', { find: 'only' });
            return;
        }
        if (song.audio_status !== 'separated' && song.audio_status !== 'streaming' && !separationReady && !separationInstalling) openSetupModal();
        const mode = await timingMode();
        if (mode === null) {
            await api?.queue(song.id, 'auto', { find: 'sync' });
            return;
        }
        await api?.queue(song.id, mode);
    };
    const runSmartLyrics = () => {
        void queueSmartLyrics().catch((err) => console.error('Failed to start Smart Lyrics', err));
    };

    const handleSmartLyrics = async () => {
        const status = song.type === '伴奏' ? null : await window.khelper?.lyricsAlign.getSetupStatus();
        if (status?.state === 'not-installed') {
            setAlignPromptBytes(status.bytes);
            return;
        }
        runSmartLyrics();
        onClose();
    };

    if (alignPromptBytes !== null) {
        return (
            <LyricsAlignDownloadPrompt
                bytes={alignPromptBytes}
                onDownload={() => {
                    runSmartLyrics();
                    onClose();
                }}
                onCancel={onClose}
            />
        );
    }

    if (showEditDialog) {
        return (
            <EditSongDialog
                song={song}
                onClose={() => {
                    setShowEditDialog(false);
                    onClose();
                }}
            />
        );
    }

    return createPortal(
        <div ref={menuRef} style={style} onClick={(e) => e.stopPropagation()}>
            <div
                style={itemStyle}
                onClick={handlePlay}
                onMouseEnter={clearSubmenu}
                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                <img src={PlayMenuIcon} alt="" style={iconStyle} />
                <span>{isBgm ? t('bgm.previewPlay') : t('common.play')}</span>
            </div>
            {!isBgm && (
                <div
                    style={itemStyle}
                    onClick={handleAddToQueue}
                    onMouseEnter={clearSubmenu}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                    <img src={QueueAddIcon} alt="" style={iconStyle} />
                    <span>{t('songList.addToQueue')}</span>
                </div>
            )}

            <div style={separatorStyle} />

            {!isBgm && (
                <div
                    style={itemStyle}
                    onClick={handleToggleFavorite}
                    onMouseEnter={clearSubmenu}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                    <img src={isFavorite(song.id) ? FavoritesFilledIcon : FavoritesIcon} alt="" style={{ ...iconStyle, color: isFavorite(song.id) ? 'var(--primary-color)' : undefined }} />
                    <span>{isFavorite(song.id) ? t('songManagement.removeFavorite') : t('songManagement.addFavorite')}</span>
                </div>
            )}

            <div
                ref={playlistItemRef}
                style={itemStyle}
                onMouseEnter={() => handleSubmenuEnter('playlist')}
                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                <img src={PlaylistItemIcon} alt="" style={iconStyle} />
                <span style={{ flex: 1 }}>{isBgm ? t('bgm.playlists.addToListEllipsis') : t('songManagement.addToPlaylistEllipsis')}</span>
                <span style={{ fontSize: '10px', opacity: 0.5 }}>▶</span>

                {activeSubmenu === 'playlist' && (
                    isBgm ? (
                        <AddToBgmPlaylistMenu
                            songId={song.id}
                            position={playlistMenuPosition}
                            onClose={() => setActiveSubmenu(null)}
                        />
                    ) : (
                        <AddToPlaylistMenu
                            songId={song.id}
                            position={playlistMenuPosition}
                            onClose={() => setActiveSubmenu(null)}
                        />
                    )
                )}
            </div>

            <div style={separatorStyle} />

            {!isBgm && song.type === '原曲' && (
                <>
                    {(() => {
                        const isSeparated = song.audio_status === 'separated';
                        const isSeparating = song.audio_status === 'separating' || song.audio_status === 'separation_pending';
                        const currentQuality = song.separation_quality;

                        if (isSeparating) return null;

                        const qualityValue = { 'fast': 1, 'normal': 2, 'high': 3 };
                        const currentVal = currentQuality ? qualityValue[currentQuality] : 0;

                        if (isSeparated && currentVal === 3) return null;

                        const label = isSeparated ? t('songManagement.restartSeparation') : t('songManagement.startSeparation');

                        return (
                            <div
                                style={itemStyle}
                                onMouseEnter={() => handleSubmenuEnter('separation')}
                                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            >
                                <img src={SeparateIcon} alt="" style={iconStyle} />
                                <span style={{ flex: 1 }}>{label}</span>
                                <span style={{ fontSize: '10px', opacity: 0.5 }}>▶</span>

                                {activeSubmenu === 'separation' && (
                                    <div style={{
                                        position: 'absolute',
                                        left: '100%',
                                        top: -4,
                                        backgroundColor: 'var(--n-2d2d2d)',
                                        border: '1px solid var(--n-3a3a3a)',
                                        borderRadius: '8px',
                                        padding: '6px 0',
                                        boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                                        minWidth: '160px',
                                        marginLeft: 0,
                                        zIndex: 10001
                                    }}>
                                        {[
                                            { id: 'fast', label: t('songManagement.separationQuality.fast'), val: 1 },
                                            { id: 'normal', label: t('songManagement.separationQuality.normal'), val: 2 },
                                            { id: 'high', label: t('songManagement.separationQuality.high'), val: 3 }
                                        ].map((option) => {
                                            const isDisabled = isSeparated && option.val <= currentVal;
                                            return (
                                                <div
                                                    key={option.id}
                                                    onClick={async (e) => {
                                                        e.stopPropagation();
                                                        if (isDisabled) return;
                                                        try {
                                                            await requestSeparation(song.id, option.id as 'high' | 'normal' | 'fast');
                                                            onClose();
                                                        } catch (err) {
                                                            console.error('Failed to request separation', err);
                                                        }
                                                    }}
                                                    style={{
                                                        ...itemStyle,
                                                        color: isDisabled ? 'var(--n-666666)' : 'var(--n-ffffff)',
                                                        cursor: isDisabled ? 'not-allowed' : 'pointer'
                                                    }}
                                                    onMouseOver={(e) => !isDisabled && (e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)')}
                                                    onMouseOut={(e) => !isDisabled && (e.currentTarget.style.backgroundColor = 'transparent')}
                                                >
                                                    {option.label}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </>
            )}

            {!isBgm && (
                <div
                    style={itemStyle}
                    onClick={() => {
                        if (onEditLyrics) {
                            onEditLyrics(song);
                            onClose();
                        }
                    }}
                    onMouseEnter={clearSubmenu}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                    <img src={LyricsIcon} alt="" style={iconStyle} />
                    <span>{t('songManagement.editLyrics')}</span>
                </div>
            )}
            {!isBgm && song.type === '原曲' && (
                <div
                    data-testid="song-menu-smart-lyrics"
                    style={itemStyle}
                    onClick={() => void handleSmartLyrics()}
                    onMouseEnter={clearSubmenu}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                    <img src={LyricsIcon} alt="" style={iconStyle} />
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>{t('songManagement.smartLyrics')} <BetaBadge /></span>
                    {smartMode !== undefined && (
                        <span data-testid="song-menu-smart-lyrics-mode" style={{ marginLeft: 'auto', paddingLeft: '16px', fontSize: '12px', color: 'var(--n-888888)', whiteSpace: 'nowrap' }}>
                            {t(smartMode === null ? 'lyrics.editor.smartLyrics.findSyncTitle'
                                : smartMode === 'fix' ? 'lyrics.editor.smartLyrics.refineTitle' : 'lyrics.editor.smartLyrics.autoSyncTitle')}
                        </span>
                    )}
                </div>
            )}
            {song.type === '伴奏' && !hasLyrics && (
                <div
                    data-testid="song-menu-find-lyrics"
                    style={itemStyle}
                    onClick={() => void handleSmartLyrics()}
                    onMouseEnter={clearSubmenu}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                    <img src={LyricsIcon} alt="" style={iconStyle} />
                    <span>{t('lyrics.editor.smartLyrics.findLyrics')}</span>
                </div>
            )}
            <div
                style={itemStyle}
                onClick={handleEditDetails}
                onMouseEnter={clearSubmenu}
                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                <img src={EditIcon} alt="" style={iconStyle} />
                <span>{t('songManagement.editDetails')}</span>
            </div>
            <div
                style={itemStyle}
                onClick={() => {
                    window.khelper?.songLibrary.openSongFolder(song.id);
                    onClose();
                }}
                onMouseEnter={clearSubmenu}
                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                <img src={FolderOpenIcon} alt="" style={iconStyle} />
                <span>{t('songManagement.openFolder')}</span>
            </div>
            <div
                style={{ ...itemStyle, color: 'var(--danger-text)', ...(deleteDisabled ? { opacity: 0.4, cursor: 'not-allowed' } : {}) }}
                title={deleteDisabled ? t('songManagement.deleteBlockedInEditor') : undefined}
                aria-disabled={deleteDisabled}
                onClick={deleteDisabled ? undefined : handleDeleteSong}
                onMouseEnter={clearSubmenu}
                onMouseOver={(e) => { if (!deleteDisabled) e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'; }}
                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                <img src={DeleteIcon} alt="" style={{ ...iconStyle, filter: 'sepia(1) saturate(5) hue-rotate(-50deg)' }} />
                <span>{t('songManagement.deleteSong')}</span>
            </div>
        </div >,
        document.body
    );
};

export default SongContextMenu;
