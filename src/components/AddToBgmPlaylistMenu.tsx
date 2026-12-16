import React, { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import PlaylistItemIcon from '../assets/icons/playlist_item.svg';
import PlaylistAddIcon from '../assets/icons/playlist_add.svg';
import CheckIcon from '../assets/icons/check.svg';

interface AddToBgmPlaylistMenuProps {
    songId: string;
    position: { x: number; y: number };
    onClose: () => void;
}

const AddToBgmPlaylistMenu: React.FC<AddToBgmPlaylistMenuProps> = ({ songId, position, onClose }) => {
    const { t } = useTranslation();
    const { bgmSettings, addSongsToBgmPlaylist, removeSongFromBgmPlaylist, createBgmPlaylist } = useUserData();
    const [isCreating, setIsCreating] = useState(false);
    const [newPlaylistName, setNewPlaylistName] = useState('');
    const menuRef = useRef<HTMLDivElement>(null);
    const [adjustedPosition, setAdjustedPosition] = useState(position);

    useLayoutEffect(() => {
        if (menuRef.current) {
            const rect = menuRef.current.getBoundingClientRect();
            const { innerHeight, innerWidth } = window;
            let { x, y } = position;

            if (y + rect.height > innerHeight) {
                y = y - rect.height;
                if (y < 0) y = 10;
            }

            if (x + rect.width > innerWidth) {
                x = innerWidth - rect.width - 10;
            }

            setAdjustedPosition({ x, y });
        }
    }, [position, isCreating, bgmSettings.playlists.length]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [onClose]);

    const handleTogglePlaylist = (playlistId: string, currentSongIds: string[]) => {
        if (currentSongIds.includes(songId)) {
            removeSongFromBgmPlaylist(playlistId, songId);
        } else {
            addSongsToBgmPlaylist(playlistId, [songId]);
        }
    };

    const handleCreateConfirm = () => {
        const trimmed = newPlaylistName.trim();
        if (trimmed) {
            const id = createBgmPlaylist(trimmed);
            addSongsToBgmPlaylist(id, [songId]);
            setIsCreating(false);
            setNewPlaylistName('');
        }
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
        maxHeight: '300px',
        overflowY: 'auto',
    };

    const itemStyle: React.CSSProperties = {
        padding: '8px 12px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
    };

    const iconStyle: React.CSSProperties = {
        width: '16px',
        height: '16px',
        opacity: 0.8,
        display: 'block',
        flexShrink: 0,
    };

    return (
        <div ref={menuRef} style={style} onClick={(e) => e.stopPropagation()}>
            {bgmSettings.playlists.length === 0 && !isCreating && (
                <div style={{ padding: '8px 12px', color: 'var(--n-888888)', fontSize: '12px' }}>
                    {t('bgm.playlists.emptyMenu')}
                </div>
            )}

            {bgmSettings.playlists.map((p) => {
                const isPresent = p.songIds.includes(songId);
                return (
                    <div
                        key={p.id}
                        onClick={() => handleTogglePlaylist(p.id, p.songIds)}
                        style={itemStyle}
                        onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                        onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        title={p.name}
                    >
                        <img src={PlaylistItemIcon} alt="" style={iconStyle} />
                        <span style={{
                            flex: 1,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            marginRight: '8px',
                        }}>
                            {p.name}
                        </span>
                        {isPresent && (
                            <img
                                src={CheckIcon}
                                alt={t('songManagement.selected')}
                                style={{ width: '16px', height: '16px' }}
                            />
                        )}
                    </div>
                );
            })}

            <div style={{ height: '1px', backgroundColor: 'var(--n-3a3a3a)', margin: '4px 0' }} />

            {isCreating ? (
                <div style={{ padding: '4px 12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <input
                        autoFocus
                        type="text"
                        value={newPlaylistName}
                        onChange={(e) => setNewPlaylistName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCreateConfirm();
                            if (e.key === 'Escape') setIsCreating(false);
                        }}
                        placeholder={t('bgm.playlists.newNamePlaceholder')}
                        style={{
                            flex: 1,
                            padding: '4px',
                            backgroundColor: 'var(--n-1f1f1f)',
                            border: '1px solid var(--n-3a3a3a)',
                            color: 'var(--n-ffffff)',
                            borderRadius: '4px',
                            fontSize: '12px',
                            minWidth: 0,
                        }}
                        onClick={(e) => e.stopPropagation()}
                    />
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            handleCreateConfirm();
                        }}
                        style={{
                            background: 'var(--accent-color)',
                            border: 'none',
                            borderRadius: '4px',
                            padding: '4px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <img src={CheckIcon} alt={t('common.confirm')} style={{ width: '14px', height: '14px', filter: 'brightness(0)' }} />
                    </button>
                </div>
            ) : (
                <div
                    onClick={(e) => {
                        e.stopPropagation();
                        setIsCreating(true);
                    }}
                    style={{ ...itemStyle, color: 'var(--accent-color)' }}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                    <img src={PlaylistAddIcon} alt="" style={{ ...iconStyle, width: '18px', height: '18px' }} />
                    <span>{t('bgm.playlists.create')}</span>
                </div>
            )}
        </div>
    );
};

export default AddToBgmPlaylistMenu;
