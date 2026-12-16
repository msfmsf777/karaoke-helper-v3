import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import { useQueue } from '../contexts/QueueContext';
import { useLibrary } from '../contexts/LibraryContext';
import LibraryIcon from '../assets/icons/library.svg';
import DownloadIcon from '../assets/icons/download.svg';
import LyricsIcon from '../assets/icons/lyrics.svg';
import OverlaysIcon from '../assets/icons/overlays.svg';
import FavoritesIcon from '../assets/icons/favorites.svg';
import HistoryIcon from '../assets/icons/history.svg';
import PlaylistItemIcon from '../assets/icons/playlist_item.svg';
import CheckIcon from '../assets/icons/check.svg';
import CancelIcon from '../assets/icons/cancel.svg';
import PlaylistContextMenu from './PlaylistContextMenu';
import { appConfirm } from './AppDialog';
import QueueSwitchConfirmModal, {
  QueueSwitchAction,
  executeQueueSwitchAction,
  needsQueueSwitchConfirm,
} from './QueueSwitchConfirmModal';

type View = 'library' | 'lyrics' | 'stream' | 'favorites' | 'history' | string;

type SidebarContextMenuState =
  | { kind: 'playlist'; playlistId: string; x: number; y: number }
  | { kind: 'favorites'; x: number; y: number };

interface SidebarProps {
  currentView: View;
  onViewChange: (view: View) => void;
}

interface NavItemProps {
  isActive: boolean;
  onClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  children: React.ReactNode;
  badge?: number;
}

const NavItem: React.FC<NavItemProps> = ({ isActive, onClick, onContextMenu, children, badge }) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        padding: '10px 16px',
        cursor: 'pointer',
        backgroundColor: isActive ? 'var(--n-282828)' : isHovered ? 'var(--n-202020)' : 'transparent',
        color: isActive ? 'var(--n-ffffff)' : isHovered ? 'var(--n-ffffff)' : 'var(--n-b3b3b3)',
        borderRadius: '6px',
        marginBottom: '6px',
        display: 'flex',
        alignItems: 'center',
        transition: 'background-color 0.2s, color 0.2s',
        fontSize: '14px',
        fontWeight: isActive ? 700 : 500,
      }}
    >
      {children}
      {typeof badge === 'number' && badge >= 0 && (
        <span style={{
          marginLeft: 'auto',
          padding: '1px 6px',
          fontSize: '11px',
          fontWeight: 500,
          color: badge === 0 ? 'var(--n-555555)' : 'var(--n-888888)',
          background: 'rgba(255, 255, 255, 0.06)',
          borderRadius: '10px',
          textAlign: 'center',
          flexShrink: 0,
        }}>
          {badge}
        </span>
      )}
    </div>
  );
};

const Sidebar: React.FC<SidebarProps> = ({ currentView, onViewChange }) => {
  const { t } = useTranslation();
  const { playlists, createPlaylist, renamePlaylist, deletePlaylist, favorites, history } = useUserData();
  const { bgmSongs, getSongById } = useLibrary();
  const { queue, playbackMode, playVisibleList, addSongsToQueue, loadListToQueue } = useQueue();
  const [isCreating, setIsCreating] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<SidebarContextMenuState | null>(null);
  const [pendingQueueSwitch, setPendingQueueSwitch] = useState<{
    action: QueueSwitchAction;
    songIds: string[];
    targetName: string;
  } | null>(null);

  // Rename State
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');

  const resolvePlayableIds = (ids: readonly string[]) =>
    ids.filter((id) => {
      const song = getSongById(id);
      return Boolean(song && song.type !== 'BGM');
    });

  const runQueueSwitch = (action: QueueSwitchAction, songIds: readonly string[]) => {
    executeQueueSwitchAction(action, songIds, { playVisibleList, loadListToQueue });
  };

  const requestQueueSwitch = (action: QueueSwitchAction, songIds: string[], targetName: string) => {
    if (songIds.length === 0) return;
    if (needsQueueSwitchConfirm(playbackMode, queue.length)) {
      setPendingQueueSwitch({ action, songIds, targetName });
      return;
    }
    runQueueSwitch(action, songIds);
  };

  const handleCreateClick = () => {
    setIsCreating(true);
    setNewPlaylistName('');
  };

  const handleCreateConfirm = () => {
    if (newPlaylistName.trim()) {
      const id = createPlaylist(newPlaylistName.trim());
      onViewChange(`playlist:${id}`);
    }
    setIsCreating(false);
  };

  const handleCreateCancel = () => {
    setIsCreating(false);
  };

  const handleContextMenu = (e: React.MouseEvent, playlistId: string) => {
    e.preventDefault();
    setContextMenu({
      kind: 'playlist',
      x: e.clientX,
      y: e.clientY,
      playlistId
    });
  };

  const handleRenameStart = (id: string, currentName: string) => {
    setRenamingId(id);
    setRenameName(currentName);
  };

  const handleRenameConfirm = () => {
    if (renamingId && renameName.trim()) {
      renamePlaylist(renamingId, renameName.trim());
    }
    setRenamingId(null);
  };

  const handleRenameCancel = () => {
    setRenamingId(null);
  };

  const sectionTitleStyle = {
    padding: '16px 16px 8px',
    color: 'var(--n-888888)',
    fontSize: '12px',
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.8px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  };

  const addButtonStyle = {
    cursor: 'pointer',
    fontSize: '16px',
    color: 'var(--n-888888)',
    transition: 'color 0.2s',
  };

  return (
    <div
      className="sidebar-container"
      style={{
        width: '218px',
        height: '100%',
        backgroundColor: 'var(--bg-sidebar)',
        display: 'flex',
        flexDirection: 'column',
        borderRight: '1px solid var(--border-color)',
      }}
    >
      <style>
        {`
          .sidebar-content::-webkit-scrollbar {
            width: 6px;
          }
          .sidebar-content::-webkit-scrollbar-track {
            background: transparent;
          }
          .sidebar-content::-webkit-scrollbar-thumb {
            background: transparent;
            border-radius: 3px;
          }
          .sidebar-container:hover .sidebar-content::-webkit-scrollbar-thumb {
            background: var(--n-555555);
          }
          .sidebar-container:hover .sidebar-content::-webkit-scrollbar-thumb:hover {
            background: var(--n-777777);
          }
        `}
      </style>
      <div className="sidebar-content" style={{ flex: 1, overflowY: 'auto', padding: '0 10px' }}>
        <div style={sectionTitleStyle}>{t('shell.nav.browse')}</div>
        <NavItem isActive={currentView === 'library'} onClick={() => onViewChange('library')}>
          <img src={LibraryIcon} alt="Library" style={{ width: '20px', height: '20px', marginRight: '12px', flexShrink: 0 }} />
          {t('shell.nav.library')}
        </NavItem>
        <NavItem isActive={currentView === 'download-manager'} onClick={() => onViewChange('download-manager')}>
          <img src={DownloadIcon} alt="Download" style={{ width: '20px', height: '20px', marginRight: '12px', flexShrink: 0 }} />
          {t('shell.nav.downloads')}
        </NavItem>
        <NavItem isActive={currentView === 'lyrics'} onClick={() => onViewChange('lyrics')}>
          <img src={LyricsIcon} alt="Lyrics" style={{ width: '24px', height: '24px', marginRight: '12px', flexShrink: 0 }} />
          {t('shell.nav.lyrics')}
        </NavItem>
        <NavItem isActive={currentView === 'overlays'} onClick={() => onViewChange('overlays')}>
          <img src={OverlaysIcon} alt="" style={{ width: '20px', height: '20px', marginRight: '12px', flexShrink: 0 }} />
          {t('shell.nav.overlays')}
        </NavItem>

        <div style={{ height: '1px', backgroundColor: 'var(--n-282828)', margin: '16px 8px' }}></div>

        <div style={sectionTitleStyle}>{t('shell.nav.myMusic')}</div>
        <NavItem
          isActive={currentView === 'favorites'}
          onClick={() => onViewChange('favorites')}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({ kind: 'favorites', x: e.clientX, y: e.clientY });
          }}
          badge={resolvePlayableIds(favorites).length}
        >
          <img src={FavoritesIcon} alt="Favorites" style={{ width: '20px', height: '20px', marginRight: '12px', flexShrink: 0 }} />
          {t('shell.nav.favorites')}
        </NavItem>
        <NavItem isActive={currentView === 'history'} onClick={() => onViewChange('history')} badge={resolvePlayableIds(history).length}>
          <img src={HistoryIcon} alt="History" style={{ width: '20px', height: '20px', marginRight: '12px', flexShrink: 0 }} />
          {t('shell.nav.recent')}
        </NavItem>
        <NavItem isActive={currentView === 'bgm'} onClick={() => onViewChange('bgm')} badge={bgmSongs.length}>
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ marginRight: '12px', flexShrink: 0 }}
          >
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="2.2" />
            <path d="M12 10V7.5l3-.6" />
          </svg>
          {t('shell.nav.bgm')}
        </NavItem>

        <div style={{ height: '1px', backgroundColor: 'var(--n-282828)', margin: '16px 8px' }}></div>

        <div style={sectionTitleStyle}>
          {t('shell.nav.playlists')}
          <span
            style={addButtonStyle}
            onClick={handleCreateClick}
            title={t('shell.nav.addPlaylist')}
          >
            +
          </span>
        </div>

        {isCreating && (
          <div style={{ padding: '0 16px 8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <input
              autoFocus
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateConfirm();
                if (e.key === 'Escape') handleCreateCancel();
              }}
              placeholder={t('shell.nav.playlistName')}
              style={{
                flex: 1,
                width: '100%',
                padding: '4px 8px',
                backgroundColor: 'var(--n-333333)',
                border: '1px solid var(--n-555555)',
                borderRadius: '4px',
                color: 'var(--n-ffffff)',
                fontSize: '12px',
                minWidth: 0
              }}
            />
            <button
              onClick={handleCreateConfirm}
              style={{
                background: 'var(--accent-color)',
                border: 'none',
                borderRadius: '4px',
                padding: '4px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
              title={t('common.confirm')}
            >
              <img src={CheckIcon} alt="Confirm" style={{ width: '14px', height: '14px', filter: 'brightness(0)' }} />
            </button>
            <button
              onClick={handleCreateCancel}
              style={{
                background: '#ff4444',
                border: 'none',
                borderRadius: '4px',
                padding: '4px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
              title={t('common.cancel')}
            >
              <img src={CancelIcon} alt="Cancel" style={{ width: '14px', height: '14px', filter: 'brightness(0)' }} />
            </button>
          </div>
        )}

        {playlists.map(playlist => {
          if (renamingId === playlist.id) {
            return (
              <div key={playlist.id} style={{ padding: '0 16px 8px', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <input
                  autoFocus
                  type="text"
                  value={renameName}
                  onChange={(e) => setRenameName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRenameConfirm();
                    if (e.key === 'Escape') handleRenameCancel();
                  }}
                  style={{
                    flex: 1,
                    width: '100%',
                    padding: '4px 8px',
                    backgroundColor: 'var(--n-333333)',
                    border: '1px solid var(--n-555555)',
                    borderRadius: '4px',
                    color: 'var(--n-ffffff)',
                    fontSize: '14px',
                    fontWeight: 500,
                    minWidth: 0
                  }}
                />
                <button
                  onClick={handleRenameConfirm}
                  style={{
                    background: 'var(--accent-color)',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '4px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                  title={t('common.confirm')}
                >
                  <img src={CheckIcon} alt="Confirm" style={{ width: '14px', height: '14px', filter: 'brightness(0)' }} />
                </button>
                <button
                  onClick={handleRenameCancel}
                  style={{
                    background: '#ff4444',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '4px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                  title={t('common.cancel')}
                >
                  <img src={CancelIcon} alt="Cancel" style={{ width: '14px', height: '14px', filter: 'brightness(0)' }} />
                </button>
              </div>
            );
          }
          return (
            <NavItem
              key={playlist.id}
              isActive={currentView === `playlist:${playlist.id}`}
              onClick={() => onViewChange(`playlist:${playlist.id}`)}
              onContextMenu={(e) => handleContextMenu(e, playlist.id)}
              badge={playlist.songIds.filter((id) => getSongById(id)).length}
            >
              <img src={PlaylistItemIcon} alt="Playlist" style={{ width: '20px', height: '20px', marginRight: '12px', flexShrink: 0 }} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={playlist.name}>
                {playlist.name}
              </span>
            </NavItem>
          );
        })}
      </div>

      {contextMenu && (() => {
        const targetPlaylist = contextMenu.kind === 'playlist'
          ? playlists.find(p => p.id === contextMenu.playlistId)
          : null;
        if (contextMenu.kind === 'playlist' && !targetPlaylist) {
          return null;
        }
        const targetName = contextMenu.kind === 'favorites'
          ? t('songManagement.favoritesTitle')
          : targetPlaylist!.name;
        const playableSongIds = resolvePlayableIds(
          contextMenu.kind === 'favorites' ? favorites : targetPlaylist!.songIds
        );

        return (
          <PlaylistContextMenu
            position={{ x: contextMenu.x, y: contextMenu.y }}
            hasSongs={playableSongIds.length > 0}
            onClose={() => setContextMenu(null)}
            onPlay={() => requestQueueSwitch('play', playableSongIds, targetName)}
            onAddToQueue={() => {
              if (playableSongIds.length > 0) {
                addSongsToQueue(playableSongIds);
              }
            }}
            onShufflePlay={() => requestQueueSwitch('shuffle', playableSongIds, targetName)}
            onReplaceQueue={() => requestQueueSwitch('replace', playableSongIds, targetName)}
            onRename={targetPlaylist ? () => handleRenameStart(targetPlaylist.id, targetPlaylist.name) : undefined}
            onDelete={targetPlaylist ? async () => {
              if (await appConfirm(t('shell.nav.deletePlaylistConfirm'), { confirmLabel: t('common.delete'), danger: true })) {
                deletePlaylist(targetPlaylist.id);
                if (currentView === `playlist:${targetPlaylist.id}`) {
                  onViewChange('library');
                }
              }
            } : undefined}
          />
        );
      })()}

      {pendingQueueSwitch && (
        <QueueSwitchConfirmModal
          action={pendingQueueSwitch.action}
          targetName={pendingQueueSwitch.targetName}
          currentCount={queue.length}
          nextCount={pendingQueueSwitch.songIds.length}
          onConfirm={() => {
            runQueueSwitch(pendingQueueSwitch.action, pendingQueueSwitch.songIds);
            setPendingQueueSwitch(null);
          }}
          onCancel={() => setPendingQueueSwitch(null)}
        />
      )}
    </div>
  );
};

export default Sidebar;
