import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
    ALL_BGM_PLAYLIST_ID,
    rankAndFilterBgmLists,
    resolveActiveBgmTrackPool,
} from '../../shared/bgm';
import { SongMeta } from '../../shared/songTypes';
import { useBgmControllerState } from '../audio/bgmController';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import SongList from './SongList';
import AddIcon from '../assets/icons/add.svg';
import CancelIcon from '../assets/icons/cancel.svg';
import CheckIcon from '../assets/icons/check.svg';
import DeleteIcon from '../assets/icons/delete.svg';
import EditIcon from '../assets/icons/edit.svg';
import PlayMenuIcon from '../assets/icons/play_menu.svg';
import PlaylistIcon from '../assets/icons/playlist_item.svg';
import RemoveIcon from '../assets/icons/remove.svg';
import SearchIcon from '../assets/icons/search.svg';
import SettingsIcon from '../assets/icons/settings.svg';
import { appConfirm } from './AppDialog';

interface BgmViewProps {
    onOpenAddBgm: (targetPlaylistId?: string, preloadedFiles?: string[]) => void;
    onOpenBgmSettings: () => void;
    focusedPlaylist?: { id: string; token: number } | null;
}

type ContextMenuTarget =
    | { kind: 'all'; x: number; y: number }
    | { kind: 'playlist'; playlistId: string; x: number; y: number }
    | { kind: 'empty'; x: number; y: number };

const SUPPORTED_AUDIO_EXTS = ['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.opus'];

const BgmView: React.FC<BgmViewProps> = ({ onOpenAddBgm, onOpenBgmSettings, focusedPlaylist }) => {
    const { t } = useTranslation();
    const { bgmSongs, getSongById } = useLibrary();
    const { playbackMode, previewBgm } = useQueue();
    const {
        bgmSettings,
        setActiveBgmPlaylistId,
        createBgmPlaylist,
        renameBgmPlaylist,
        deleteBgmPlaylist,
        removeSongFromBgmPlaylist,
        reorderBgmPlaylistSongs,
    } = useUserData();
    const bgmRuntime = useBgmControllerState();

    const [selectedListId, setSelectedListId] = useState<string>(
        () => focusedPlaylist?.id || bgmSettings.activePlaylistId || ALL_BGM_PLAYLIST_ID
    );

    useEffect(() => {
        if (!focusedPlaylist?.id) return;
        setSelectedListId(focusedPlaylist.id);
    }, [focusedPlaylist?.token, focusedPlaylist?.id]);
    const [searchQuery, setSearchQuery] = useState('');
    const [isCreatingList, setIsCreatingList] = useState(false);
    const [newListName, setNewListName] = useState('');
    const [renamingPlaylistId, setRenamingPlaylistId] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [pendingActivatePlaylistId, setPendingActivatePlaylistId] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
    const [isDraggingFile, setIsDraggingFile] = useState(false);

    const contextMenuRef = useRef<HTMLDivElement>(null);
    const isStreamMode = playbackMode === 'stream';
    const isBgmDisabled = bgmSettings.mode === 'disabled';

    // Keep selected list valid if the currently viewed custom list is deleted.
    useEffect(() => {
        if (
            selectedListId !== ALL_BGM_PLAYLIST_ID
            && !bgmSettings.playlists.some((p) => p.id === selectedListId)
        ) {
            setSelectedListId(ALL_BGM_PLAYLIST_ID);
        }
    }, [selectedListId, bgmSettings.playlists]);

    useEffect(() => {
        if (!contextMenu) return;
        const handleOutside = (event: MouseEvent) => {
            if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
                setContextMenu(null);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [contextMenu]);

    const songById = useMemo(() => {
        const map = new Map<string, SongMeta>();
        for (const song of bgmSongs) {
            map.set(song.id, song);
        }
        return map;
    }, [bgmSongs]);

    const rankedManualLists = useMemo(() => {
        return rankAndFilterBgmLists({
            playlists: bgmSettings.playlists,
            query: searchQuery,
            songById,
        });
    }, [bgmSettings.playlists, searchQuery, songById]);

    const selectedPlaylist = useMemo(
        () => (selectedListId === ALL_BGM_PLAYLIST_ID
            ? null
            : bgmSettings.playlists.find((p) => p.id === selectedListId) ?? null),
        [selectedListId, bgmSettings.playlists]
    );

    const displayedSongs = useMemo(() => {
        if (selectedListId === ALL_BGM_PLAYLIST_ID || !selectedPlaylist) {
            return resolveActiveBgmTrackPool(bgmSongs, {
                activePlaylistId: ALL_BGM_PLAYLIST_ID,
                playlists: [],
                allBgmOrder: bgmSettings.allBgmOrder,
            });
        }
        return selectedPlaylist.songIds
            .map((id) => songById.get(id) ?? getSongById(id))
            .filter((song): song is SongMeta => Boolean(song && song.type === 'BGM' && song.audio_status !== 'streaming'));
    }, [selectedListId, selectedPlaylist, bgmSongs, bgmSettings.allBgmOrder, songById, getSongById]);

    const getPlaylistTrackCount = (songIds: readonly string[]) => {
        let count = 0;
        for (const id of songIds) {
            if (songById.has(id)) count += 1;
        }
        return count;
    };

    const getListDisplayName = (listId: string) => {
        if (listId === ALL_BGM_PLAYLIST_ID) return t('bgm.allBgm');
        return bgmSettings.playlists.find((p) => p.id === listId)?.name ?? t('bgm.allBgm');
    };

    const handleRequestActivate = (targetId: string) => {
        if (isBgmDisabled) {
            onOpenBgmSettings();
            return;
        }
        if (bgmSettings.activePlaylistId === targetId) return;
        if (isStreamMode && bgmRuntime.isPlaying) {
            setPendingActivatePlaylistId(targetId);
            return;
        }
        setActiveBgmPlaylistId(targetId);
    };

    const handleConfirmCreateList = () => {
        const trimmed = newListName.trim();
        if (trimmed) {
            const newId = createBgmPlaylist(trimmed);
            setSelectedListId(newId);
        }
        setIsCreatingList(false);
        setNewListName('');
    };

    const startRename = (playlistId: string, currentName: string) => {
        setRenamingPlaylistId(playlistId);
        setRenameDraft(currentName);
    };

    const confirmRename = () => {
        if (renamingPlaylistId && renameDraft.trim()) {
            renameBgmPlaylist(renamingPlaylistId, renameDraft.trim());
        }
        setRenamingPlaylistId(null);
        setRenameDraft('');
    };

    const handleDeletePlaylist = (playlistId: string, name: string) => {
        void appConfirm(t('bgm.playlists.deleteConfirm', { name }), { confirmLabel: t('common.delete'), danger: true }).then((ok) => { if (ok) deleteBgmPlaylist(playlistId); });
    };

    const handlePreviewList = (songIds: readonly string[]) => {
        const firstPlayable = songIds.find((id) => songById.has(id));
        if (firstPlayable) {
            void previewBgm(firstPlayable);
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDraggingFile) setIsDraggingFile(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.currentTarget === e.target) setIsDraggingFile(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);

        const files = Array.from(e.dataTransfer.files);
        const audioPaths: string[] = [];
        for (const file of files) {
            const filePath = window.khelper?.utils?.getFilePath(file)
                || (file as File & { path?: string }).path
                || '';
            if (!filePath) continue;
            const lower = filePath.toLowerCase();
            if (SUPPORTED_AUDIO_EXTS.some((ext) => lower.endsWith(ext))) {
                audioPaths.push(filePath);
            }
        }
        if (audioPaths.length > 0) {
            onOpenAddBgm(selectedListId === ALL_BGM_PLAYLIST_ID ? undefined : selectedListId, audioPaths);
        }
    };

    const renderLiveIndicator = (listId: string, labelName: string) => {
        const isActive = !isBgmDisabled && bgmSettings.activePlaylistId === listId;
        const indicatorTitle = isBgmDisabled
            ? t('bgm.disabledBanner')
            : isActive
                ? t('bgm.liveIndicator.activeTooltip', { name: labelName })
                : t('bgm.liveIndicator.activateTooltip', { name: labelName });

        if (isActive && isStreamMode) {
            return (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        handleRequestActivate(listId);
                    }}
                    title={indicatorTitle}
                    style={{
                        border: 'none',
                        borderRadius: '999px',
                        background: '#e53935',
                        color: 'var(--n-ffffff)',
                        fontSize: '9px',
                        fontWeight: 800,
                        letterSpacing: '0.04em',
                        padding: '2px 6px',
                        lineHeight: 1.2,
                        flexShrink: 0,
                        cursor: 'default',
                        boxShadow: '0 0 8px rgba(229, 57, 53, 0.75)',
                    }}
                >
                    LIVE
                </button>
            );
        }

        return (
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    handleRequestActivate(listId);
                }}
                title={indicatorTitle}
                aria-label={indicatorTitle}
                style={{
                    width: '18px',
                    height: '18px',
                    padding: 0,
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: isActive ? 'default' : 'pointer',
                    flexShrink: 0,
                }}
            >
                <span
                    style={{
                        width: '9px',
                        height: '9px',
                        borderRadius: '50%',
                        background: isActive ? '#ff4444' : 'transparent',
                        border: isActive ? '1px solid #ff7b7b' : '1.5px solid rgba(255,255,255,0.28)',
                        boxShadow: isActive ? '0 0 8px rgba(255, 68, 68, 0.85)' : 'none',
                        transition: 'all 0.15s ease',
                    }}
                />
            </button>
        );
    };

    const isSelectedActive = !isBgmDisabled && selectedListId === bgmSettings.activePlaylistId;

    return (
        <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            style={{
                display: 'flex',
                height: '100%',
                background: 'var(--n-1a1a1a)',
                color: 'var(--n-ffffff)',
                overflow: 'hidden',
                position: 'relative',
            }}
        >
            {isDraggingFile && (
                <div
                    style={{
                        position: 'absolute',
                        inset: '12px',
                        borderRadius: '12px',
                        border: '2px dashed var(--accent-color)',
                        background: 'rgba(20, 20, 20, 0.85)',
                        zIndex: 50,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                        fontSize: '15px',
                        fontWeight: 600,
                        color: 'var(--accent-color)',
                    }}
                >
                    {t('bgm.dropToImport')}
                </div>
            )}

            {/* Internal Left Sub-Sidebar */}
            <aside
                style={{
                    width: '264px',
                    flexShrink: 0,
                    background: 'var(--n-131313)',
                    borderRight: '1px solid var(--n-282828)',
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0,
                }}
            >
                {/* Top Search + Settings Row */}
                <div
                    style={{
                        padding: '14px 12px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        borderBottom: '1px solid var(--n-222222)',
                    }}
                >
                    <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                        <img
                            src={SearchIcon}
                            alt=""
                            style={{
                                position: 'absolute',
                                left: '10px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                width: '14px',
                                height: '14px',
                                opacity: 0.45,
                                filter: 'brightness(0) invert(1)',
                                pointerEvents: 'none',
                            }}
                        />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={t('bgm.sidebar.searchPlaceholder')}
                            style={{
                                width: '100%',
                                height: '32px',
                                borderRadius: '8px',
                                border: '1px solid var(--n-303030)',
                                background: 'var(--n-1c1c1c)',
                                color: 'var(--n-ffffff)',
                                padding: searchQuery ? '0 26px 0 30px' : '0 10px 0 30px',
                                fontSize: '12.5px',
                                outline: 'none',
                                boxSizing: 'border-box',
                            }}
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label={t('common.close')}
                                style={{
                                    position: 'absolute',
                                    right: '6px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    width: '18px',
                                    height: '18px',
                                    borderRadius: '50%',
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--n-888888)',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: 0,
                                }}
                            >
                                <img src={CancelIcon} alt="" style={{ width: '11px', height: '11px', opacity: 0.7 }} />
                            </button>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onOpenBgmSettings}
                        title={t('bgm.sidebar.openSettings')}
                        aria-label={t('bgm.sidebar.openSettings')}
                        style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            border: '1px solid var(--n-2e2e2e)',
                            background: 'var(--n-1c1c1c)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0,
                        }}
                    >
                        <img
                            src={SettingsIcon}
                            alt=""
                            style={{ width: '16px', height: '16px', opacity: 0.8, filter: 'brightness(0) invert(1)' }}
                        />
                    </button>
                </div>

                {/* Visually Separated Top Section: All BGM */}
                <div style={{ padding: '10px 10px 10px', borderBottom: '1px solid var(--n-242424)' }}>
                    <div
                        onClick={() => setSelectedListId(ALL_BGM_PLAYLIST_ID)}
                        onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setContextMenu({ kind: 'all', x: e.clientX, y: e.clientY });
                        }}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '9px',
                            padding: '9px 10px',
                            borderRadius: '8px',
                            cursor: 'pointer',
                            background:
                                selectedListId === ALL_BGM_PLAYLIST_ID
                                    ? 'rgba(255,255,255,0.09)'
                                    : 'rgba(255,255,255,0.03)',
                            border:
                                selectedListId === ALL_BGM_PLAYLIST_ID
                                    ? '1px solid rgba(255,255,255,0.16)'
                                    : '1px solid rgba(255,255,255,0.05)',
                            transition: 'background 0.15s',
                        }}
                    >
                        {renderLiveIndicator(ALL_BGM_PLAYLIST_ID, t('bgm.allBgm'))}
                        <span
                            style={{
                                flex: 1,
                                fontSize: '13.5px',
                                fontWeight: selectedListId === ALL_BGM_PLAYLIST_ID ? 700 : 600,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                            }}
                        >
                            {t('bgm.allBgm')}
                        </span>
                        <span style={{ fontSize: '11.5px', color: 'var(--n-888888)', flexShrink: 0 }}>
                            {bgmSongs.length}
                        </span>
                    </div>
                </div>

                {/* Custom Lists Section Header */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px 6px',
                        flexShrink: 0,
                    }}
                >
                    <span
                        style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            letterSpacing: '0.06em',
                            textTransform: 'uppercase',
                            color: 'var(--n-888888)',
                        }}
                    >
                        {t('bgm.sidebar.customLists')}
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            setIsCreatingList(true);
                            setNewListName('');
                        }}
                        title={t('bgm.playlists.create')}
                        aria-label={t('bgm.playlists.create')}
                        style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '6px',
                            border: 'none',
                            background: 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            opacity: 0.75,
                        }}
                    >
                        <img
                            src={AddIcon}
                            alt=""
                            style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)' }}
                        />
                    </button>
                </div>

                {/* Inline New Playlist Row */}
                {isCreatingList && (
                    <div
                        style={{
                            padding: '4px 10px 8px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                        }}
                    >
                        <input
                            autoFocus
                            type="text"
                            value={newListName}
                            onChange={(e) => setNewListName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleConfirmCreateList();
                                if (e.key === 'Escape') {
                                    setIsCreatingList(false);
                                    setNewListName('');
                                }
                            }}
                            placeholder={t('bgm.playlists.newNamePlaceholder')}
                            style={{
                                flex: 1,
                                minWidth: 0,
                                height: '28px',
                                borderRadius: '6px',
                                border: '1px solid var(--n-444444)',
                                background: 'var(--n-1e1e1e)',
                                color: 'var(--n-ffffff)',
                                padding: '0 8px',
                                fontSize: '12.5px',
                                outline: 'none',
                            }}
                        />
                        <button
                            type="button"
                            onClick={handleConfirmCreateList}
                            title={t('common.confirm')}
                            style={{
                                width: '26px',
                                height: '26px',
                                borderRadius: '6px',
                                border: 'none',
                                background: 'var(--accent-color)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                            }}
                        >
                            <img src={CheckIcon} alt="" style={{ width: '13px', height: '13px', filter: 'brightness(0)' }} />
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setIsCreatingList(false);
                                setNewListName('');
                            }}
                            title={t('common.cancel')}
                            style={{
                                width: '26px',
                                height: '26px',
                                borderRadius: '6px',
                                border: '1px solid var(--n-3a3a3a)',
                                background: 'transparent',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                            }}
                        >
                            <img src={CancelIcon} alt="" style={{ width: '12px', height: '12px', filter: 'brightness(0) invert(1)', opacity: 0.7 }} />
                        </button>
                    </div>
                )}

                {/* Custom Lists Scroll Container */}
                <div
                    onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({ kind: 'empty', x: e.clientX, y: e.clientY });
                    }}
                    style={{
                        flex: 1,
                        overflowY: 'auto',
                        padding: '2px 10px 18px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                    }}
                >
                    {bgmSettings.playlists.length === 0 && !isCreatingList && (
                        <div style={{ padding: '12px 6px', fontSize: '12px', color: 'var(--n-6f6f6f)', lineHeight: 1.5 }}>
                            {t('bgm.sidebar.noCustomLists')}
                        </div>
                    )}

                    {bgmSettings.playlists.length > 0 && rankedManualLists.length === 0 && (
                        <div style={{ padding: '12px 6px', fontSize: '12px', color: 'var(--n-6f6f6f)' }}>
                            {t('bgm.sidebar.noSearchMatches')}
                        </div>
                    )}

                    {rankedManualLists.map(({ playlist, matchedByName, matchedSongCount }) => {
                        const isSelected = selectedListId === playlist.id;
                        const isRenamingThis = renamingPlaylistId === playlist.id;
                        const count = getPlaylistTrackCount(playlist.songIds);

                        return (
                            <div
                                key={playlist.id}
                                onClick={() => !isRenamingThis && setSelectedListId(playlist.id)}
                                onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setContextMenu({ kind: 'playlist', playlistId: playlist.id, x: e.clientX, y: e.clientY });
                                }}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '8px 10px',
                                    borderRadius: '8px',
                                    cursor: 'pointer',
                                    background: isSelected ? 'rgba(255,255,255,0.09)' : 'transparent',
                                    border: isSelected ? '1px solid rgba(255,255,255,0.14)' : '1px solid transparent',
                                }}
                            >
                                {renderLiveIndicator(playlist.id, playlist.name)}

                                {isRenamingThis ? (
                                    <input
                                        autoFocus
                                        type="text"
                                        value={renameDraft}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => setRenameDraft(e.target.value)}
                                        onBlur={confirmRename}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') confirmRename();
                                            if (e.key === 'Escape') {
                                                setRenamingPlaylistId(null);
                                                setRenameDraft('');
                                            }
                                        }}
                                        style={{
                                            flex: 1,
                                            minWidth: 0,
                                            height: '24px',
                                            background: 'var(--n-202020)',
                                            border: '1px solid var(--n-555555)',
                                            borderRadius: '4px',
                                            color: 'var(--n-ffffff)',
                                            fontSize: '12.5px',
                                            padding: '0 6px',
                                            outline: 'none',
                                        }}
                                    />
                                ) : (
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div
                                            style={{
                                                fontSize: '13px',
                                                fontWeight: isSelected ? 600 : 500,
                                                color: isSelected ? 'var(--n-ffffff)' : 'var(--n-d8d8d8)',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                            }}
                                            title={playlist.name}
                                        >
                                            {playlist.name}
                                        </div>
                                        {searchQuery.trim() && !matchedByName && matchedSongCount > 0 && (
                                            <div style={{ fontSize: '11px', color: 'var(--n-888888)' }}>
                                                {t('bgm.sidebar.matchedSongsHint', { count: matchedSongCount })}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {!isRenamingThis && (
                                    <span style={{ fontSize: '11.5px', color: 'var(--n-7c7c7c)', flexShrink: 0 }}>
                                        {count}
                                    </span>
                                )}
                            </div>
                        );
                    })}
                </div>
            </aside>

            {/* Main Content */}
            <div
                style={{
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '26px 32px 0',
                    overflow: 'hidden',
                }}
            >
                {/* Header */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '16px',
                        marginBottom: '18px',
                        flexShrink: 0,
                    }}
                >
                    <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <img
                                src={PlaylistIcon}
                                alt=""
                                style={{ width: '24px', height: '24px', filter: 'brightness(0) invert(1)', opacity: 0.9 }}
                            />
                            <h1
                                style={{
                                    margin: 0,
                                    fontSize: '26px',
                                    fontWeight: 700,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {selectedPlaylist ? selectedPlaylist.name : t('bgm.allBgm')}
                            </h1>
                            {selectedPlaylist && (
                                <button
                                    type="button"
                                    onClick={() => startRename(selectedPlaylist.id, selectedPlaylist.name)}
                                    title={t('bgm.playlists.rename')}
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        cursor: 'pointer',
                                        padding: '4px',
                                        opacity: 0.65,
                                        display: 'flex',
                                        alignItems: 'center',
                                    }}
                                >
                                    <img src={EditIcon} alt="" style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)' }} />
                                </button>
                            )}
                            {isBgmDisabled ? (
                                <button
                                    type="button"
                                    onClick={onOpenBgmSettings}
                                    style={{
                                        fontSize: '11.5px',
                                        fontWeight: 600,
                                        padding: '3px 10px',
                                        borderRadius: '999px',
                                        background: 'rgba(255,255,255,0.06)',
                                        color: 'var(--n-a1a1aa)',
                                        border: '1px solid rgba(255,255,255,0.12)',
                                        cursor: 'pointer',
                                    }}
                                >
                                    {t('bgm.disabledBanner')} ↗
                                </button>
                            ) : isSelectedActive && (
                                <span
                                    style={{
                                        fontSize: '11px',
                                        fontWeight: 700,
                                        padding: '3px 9px',
                                        borderRadius: '999px',
                                        background: isStreamMode ? 'rgba(229, 57, 53, 0.2)' : 'rgba(255, 68, 68, 0.14)',
                                        color: '#ff6b6b',
                                        border: '1px solid rgba(255, 82, 82, 0.35)',
                                    }}
                                >
                                    {isStreamMode ? 'LIVE' : t('bgm.liveIndicator.currentBadge')}
                                </span>
                            )}
                        </div>
                        <div style={{ marginTop: '6px', fontSize: '13px', color: 'var(--n-8d8d8d)' }}>
                            {t('bgm.subtitle', { count: displayedSongs.length })}
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                        {!isBgmDisabled && !isSelectedActive && (
                            <button
                                type="button"
                                onClick={() => handleRequestActivate(selectedListId)}
                                style={{
                                    height: '36px',
                                    padding: '0 14px',
                                    borderRadius: '999px',
                                    border: '1px solid var(--n-3d3d3d)',
                                    background: 'var(--n-242424)',
                                    color: 'var(--n-ffffff)',
                                    fontSize: '13px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                }}
                            >
                                {t('bgm.liveIndicator.setAsLive')}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => onOpenAddBgm(selectedPlaylist?.id)}
                            style={{
                                height: '36px',
                                padding: '0 16px',
                                borderRadius: '999px',
                                border: 'none',
                                background: 'var(--accent-color)',
                                color: 'var(--n-000000)',
                                fontSize: '13.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                            }}
                        >
                            <img src={AddIcon} alt="" style={{ width: '16px', height: '16px', filter: 'brightness(0)' }} />
                            <span>{t('bgm.addBgmButton')}</span>
                        </button>
                    </div>
                </div>

                {/* Song Table / Onboarding */}
                <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
                    {bgmSongs.length === 0 ? (
                        <div
                            style={{
                                height: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '24px',
                            }}
                        >
                            <div
                                style={{
                                    maxWidth: '460px',
                                    width: '100%',
                                    padding: '28px',
                                    borderRadius: '14px',
                                    background: 'var(--n-212121)',
                                    border: '1px solid var(--n-303030)',
                                    textAlign: 'center',
                                }}
                            >
                                <h2 style={{ margin: '0 0 10px', fontSize: '18px', fontWeight: 700 }}>
                                    {t('bgm.empty.title')}
                                </h2>
                                <p style={{ margin: '0 0 20px', fontSize: '13.5px', color: 'var(--n-a8a8a8)', lineHeight: 1.6 }}>
                                    {t('bgm.empty.description')}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => onOpenAddBgm(selectedPlaylist?.id)}
                                    style={{
                                        height: '38px',
                                        padding: '0 20px',
                                        borderRadius: '999px',
                                        border: 'none',
                                        background: 'var(--accent-color)',
                                        color: 'var(--n-000000)',
                                        fontSize: '14px',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    {t('bgm.addBgmButton')}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <SongList
                            songs={displayedSongs}
                            context={selectedPlaylist ? 'bgm-playlist' : 'bgm'}
                            listKey={selectedPlaylist ? `bgm:playlist:${selectedPlaylist.id}` : 'bgm:all'}
                            showType={false}
                            showAudioStatus={false}
                            showLyricStatus={false}
                            showDuration={true}
                            hideQueueActions={true}
                            emptyMessage={t('bgm.playlists.emptyList')}
                            onReorder={(visibleSongIds, fromIndex, toIndex) =>
                                reorderBgmPlaylistSongs(
                                    selectedPlaylist ? selectedPlaylist.id : ALL_BGM_PLAYLIST_ID,
                                    visibleSongIds,
                                    fromIndex,
                                    toIndex,
                                    bgmSongs.map((s) => s.id),
                                )
                            }
                            moreActions={
                                selectedPlaylist
                                    ? [
                                        {
                                            label: t('bgm.playlists.rename'),
                                            onClick: () => startRename(selectedPlaylist.id, selectedPlaylist.name),
                                        },
                                        {
                                            label: t('bgm.playlists.delete'),
                                            danger: true,
                                            onClick: () => handleDeletePlaylist(selectedPlaylist.id, selectedPlaylist.name),
                                        },
                                    ]
                                    : []
                            }
                            renderCustomActions={
                                selectedPlaylist
                                    ? (song) => (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                removeSongFromBgmPlaylist(selectedPlaylist.id, song.id);
                                            }}
                                            title={t('bgm.playlists.removeFromList')}
                                            style={{
                                                background: 'transparent',
                                                border: 'none',
                                                cursor: 'pointer',
                                                padding: '0',
                                                display: 'flex',
                                                alignItems: 'center',
                                                opacity: 0.7,
                                            }}
                                        >
                                            <img src={RemoveIcon} alt="" style={{ width: '20px', height: '20px', display: 'block' }} />
                                        </button>
                                    )
                                    : undefined
                            }
                        />
                    )}
                </div>
            </div>

            {/* Sub-sidebar Context Menu */}
            {contextMenu && createPortal(
                <div
                    ref={contextMenuRef}
                    style={{
                        position: 'fixed',
                        left: Math.min(contextMenu.x, window.innerWidth - 210),
                        top: Math.min(contextMenu.y, window.innerHeight - 180),
                        backgroundColor: 'var(--n-2d2d2d)',
                        border: '1px solid var(--n-3a3a3a)',
                        borderRadius: '8px',
                        padding: '6px 0',
                        zIndex: 10000,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                        minWidth: '188px',
                        color: 'var(--n-ffffff)',
                        fontSize: '13.5px',
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    {contextMenu.kind === 'empty' && (
                        <div
                            onClick={() => {
                                setContextMenu(null);
                                setIsCreatingList(true);
                                setNewListName('');
                            }}
                            style={ctxItemStyle}
                            onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                            onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                            <img src={AddIcon} alt="" style={ctxIconStyle} />
                            <span>{t('bgm.playlists.create')}</span>
                        </div>
                    )}

                    {contextMenu.kind === 'all' && (
                        <>
                            {!isBgmDisabled && (
                                <div
                                    onClick={() => {
                                        setContextMenu(null);
                                        handleRequestActivate(ALL_BGM_PLAYLIST_ID);
                                    }}
                                    style={ctxItemStyle}
                                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                >
                                    <img src={CheckIcon} alt="" style={ctxIconStyle} />
                                    <span>{t('bgm.liveIndicator.setAsLive')}</span>
                                </div>
                            )}
                            <div
                                onClick={() => {
                                    setContextMenu(null);
                                    handlePreviewList(resolveActiveBgmTrackPool(bgmSongs, {
                                        activePlaylistId: ALL_BGM_PLAYLIST_ID,
                                        playlists: [],
                                        allBgmOrder: bgmSettings.allBgmOrder,
                                    }).map((s) => s.id));
                                }}
                                style={ctxItemStyle}
                                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            >
                                <img src={PlayMenuIcon} alt="" style={ctxIconStyle} />
                                <span>{t('bgm.previewPlay')}</span>
                            </div>
                        </>
                    )}

                    {contextMenu.kind === 'playlist' && (() => {
                        const target = bgmSettings.playlists.find((p) => p.id === contextMenu.playlistId);
                        if (!target) return null;
                        return (
                            <>
                                {!isBgmDisabled && (
                                    <div
                                        onClick={() => {
                                            setContextMenu(null);
                                            handleRequestActivate(target.id);
                                        }}
                                        style={ctxItemStyle}
                                        onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                        onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                    >
                                        <img src={CheckIcon} alt="" style={ctxIconStyle} />
                                        <span>{t('bgm.liveIndicator.setAsLive')}</span>
                                    </div>
                                )}
                                <div
                                    onClick={() => {
                                        setContextMenu(null);
                                        handlePreviewList(target.songIds);
                                    }}
                                    style={ctxItemStyle}
                                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                >
                                    <img src={PlayMenuIcon} alt="" style={ctxIconStyle} />
                                    <span>{t('bgm.previewPlay')}</span>
                                </div>
                                <div
                                    onClick={() => {
                                        setContextMenu(null);
                                        startRename(target.id, target.name);
                                    }}
                                    style={ctxItemStyle}
                                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                >
                                    <img src={EditIcon} alt="" style={ctxIconStyle} />
                                    <span>{t('bgm.playlists.rename')}</span>
                                </div>
                                <div
                                    onClick={() => {
                                        setContextMenu(null);
                                        handleDeletePlaylist(target.id, target.name);
                                    }}
                                    style={{ ...ctxItemStyle, color: '#ff8080' }}
                                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'}
                                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                                >
                                    <img src={DeleteIcon} alt="" style={{ ...ctxIconStyle, filter: 'sepia(1) saturate(5) hue-rotate(-50deg)' }} />
                                    <span>{t('bgm.playlists.delete')}</span>
                                </div>
                            </>
                        );
                    })()}
                </div>,
                document.body
            )}

            {/* LyricEditor-styled Stream Intermission Switch Confirmation Modal */}
            {pendingActivatePlaylistId && createPortal(
                <div className="kh-backdrop"
                    onClick={() => setPendingActivatePlaylistId(null)}
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        width: '100vw',
                        height: '100vh',
                        background: 'rgba(0,0,0,0.7)',
                        zIndex: 10000,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <div className="kh-dialog"
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: 'var(--n-2a2a2a)',
                            padding: '20px',
                            borderRadius: '12px',
                            border: '1px solid var(--n-444444)',
                            minWidth: '340px',
                            maxWidth: '460px',
                            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                            position: 'relative',
                        }}
                    >
                        <button
                            type="button"
                            onClick={() => setPendingActivatePlaylistId(null)}
                            style={{
                                position: 'absolute',
                                top: '12px',
                                right: '12px',
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--n-888888)',
                                fontSize: '16px',
                                cursor: 'pointer',
                                padding: '4px',
                            }}
                        >
                            ✕
                        </button>
                        <h3 style={{ margin: '0 0 12px', color: 'var(--n-ffffff)', fontSize: '16px' }}>
                            {t('bgm.switchConfirm.title')}
                        </h3>
                        <p style={{ color: 'var(--n-aaaaaa)', marginBottom: '20px', fontSize: '13px', lineHeight: 1.55 }}>
                            {t('bgm.switchConfirm.message', { name: getListDisplayName(pendingActivatePlaylistId) })}
                        </p>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                                type="button"
                                onClick={() => setPendingActivatePlaylistId(null)}
                                style={{
                                    padding: '6px 12px',
                                    background: 'transparent',
                                    border: '1px solid var(--n-555555)',
                                    color: 'var(--n-cccccc)',
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                    marginRight: 'auto',
                                }}
                            >
                                {t('common.cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setActiveBgmPlaylistId(pendingActivatePlaylistId);
                                    setPendingActivatePlaylistId(null);
                                }}
                                style={{
                                    padding: '6px 14px',
                                    background: 'var(--accent-color)',
                                    border: 'none',
                                    color: 'var(--n-000000)',
                                    fontWeight: 700,
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                }}
                            >
                                {t('bgm.switchConfirm.confirm')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

const ctxItemStyle: React.CSSProperties = {
    padding: '8px 12px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
};

const ctxIconStyle: React.CSSProperties = {
    width: '16px',
    height: '16px',
    opacity: 0.85,
    display: 'block',
    filter: 'brightness(0) invert(1)',
};

export default BgmView;
