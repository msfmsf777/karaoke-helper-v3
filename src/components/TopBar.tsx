import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import { SeasonSlot } from './SeasonSlot';
import { SongMeta } from '../../shared/songTypes';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import LogoImage from '../assets/images/logo.png';
import TasksIcon from '../assets/icons/tasks.svg';
import SettingsIcon from '../assets/icons/settings.svg';
import AboutIcon from '../assets/icons/about.svg';
import MiniPlayerIcon from '../assets/icons/mini_player.svg';
import HistoryIcon from '../assets/icons/history.svg';
import WindowControls from './WindowControls';
import TaskPaneDropdown from './TaskPaneDropdown';
import { useTaskCounts } from '../hooks/useTaskCounts';

interface TopBarProps {
  onOpenSettings?: () => void;
  onOpenAbout?: () => void;
  onSearch?: (term: string) => void;
  onOpenLyrics?: (song: SongMeta) => void;
  onNavigate?: (view: string) => void;
  focusSearchRequest?: number;
  /** The Lyrics Editor is open: songs cannot be deleted from the search results. */
  inLyricsEditor?: boolean;
}

import { useUpdater } from '../contexts/UpdaterContext';
import UpdatePopup from './UpdatePopup';

import UpdateIconBase from '../assets/icons/update_base.svg';

import SongContextMenu from './SongContextMenu';
import AddToPlaylistMenu from './AddToPlaylistMenu';
import AddIcon from '../assets/icons/add.svg';
import MoreIcon from '../assets/icons/more.svg';
import { getYtDurationSeconds } from '../utils/onlineSongs';

// Search Result Item Component
const SearchResultItem: React.FC<{
  song: SongMeta;
  isActive: boolean;
  onPlay: () => void;
  onContextMenu: (e: React.MouseEvent, song: SongMeta) => void;
  onAddToPlaylist: (e: React.MouseEvent, song: SongMeta) => void;
  onMore: (e: React.MouseEvent, song: SongMeta) => void;
}> = ({ song, isActive, onPlay, onContextMenu, onAddToPlaylist, onMore }) => {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div
      onClick={onPlay}
      onContextMenu={(e) => onContextMenu(e, song)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        padding: '8px 12px',
        cursor: 'pointer',
        backgroundColor: isActive ? 'rgba(255, 255, 255, 0.1)' : (isHovered ? 'rgba(255, 255, 255, 0.05)' : 'transparent'),
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        borderBottom: '1px solid rgba(255, 255, 255, 0.05)'
      }}
    >
      {/* Removed placeholder box to left align text */
        /* Text Container with Smart Truncation */
      }

      {/* Text Container with Smart Truncation */}
      <div style={{
        flex: 1,
        minWidth: 0, // Critical for flex truncation
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center'
      }}>
        <div style={{
          fontSize: '14px',
          fontWeight: 500,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          color: isActive ? 'var(--accent-color)' : 'var(--n-ffffff)'
        }}>
          {song.title}
        </div>
        <div style={{
          fontSize: '12px',
          color: 'rgba(255, 255, 255, 0.6)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis'
        }}>
          {song.artist}
        </div>
      </div>

      {/* Hover Actions */}
      {isHovered && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          paddingLeft: '8px', // Visual separation
          backgroundColor: 'transparent',
          flexShrink: 0
        }}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAddToPlaylist(e, song);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '4px',
              opacity: 0.6,
              transition: 'opacity 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
            onMouseLeave={(e) => e.currentTarget.style.opacity = '0.6'}
            title={t('shell.topBar.addToPlaylist')}
          >
            <img src={AddIcon} alt="Add" style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)' }} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onMore(e, song);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '4px',
              opacity: 0.6,
              transition: 'opacity 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
            onMouseLeave={(e) => e.currentTarget.style.opacity = '0.6'}
            title={t('shell.topBar.more')}
          >
            <img src={MoreIcon} alt="More" style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)' }} />
          </button>
        </div>
      )}
    </div>
  );
};

const UpdateIndicator: React.FC = () => {
  const { t } = useTranslation();
  const { status, errorCode, isPopupOpen, openUpdatePopup, closeUpdatePopup } = useUpdater();

  const isActionableError = status === 'error' && (errorCode === 'disk_full' || errorCode === 'install_failed');
  const isReady = status === 'downloaded' || status === 'installing';
  const isVisible = isReady || isActionableError;

  const tooltip = isActionableError
    ? (errorCode === 'disk_full' ? t('updatesPopup.diskFullError') : t('updatesPopup.installFailedError'))
    : t('updatesPopup.readyToRestart');

  return (
    <>
      {isVisible && (
        <button
          onClick={() => openUpdatePopup()}
          title={tooltip}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 0.92,
            transition: 'opacity 0.2s, transform 0.15s',
            position: 'relative',
            // @ts-ignore
            WebkitAppRegion: 'no-drag',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = '1';
            e.currentTarget.style.transform = 'scale(1.06)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '0.92';
            e.currentTarget.style.transform = 'scale(1)';
          }}
        >
          <div style={{ position: 'relative', display: 'flex', width: '24px', height: '24px' }}>
            <img
              src={UpdateIconBase}
              alt="Update"
              style={{
                width: '24px',
                height: '24px',
                display: 'block',
                filter: isActionableError
                  ? 'hue-rotate(-75deg) saturate(180%) brightness(105%)'
                  : 'none',
              }}
            />
            {isReady && (
              <span aria-hidden="true" style={{
                position: 'absolute',
                right: '-5px',
                bottom: '-4px',
                width: '13px',
                height: '13px',
                borderRadius: '50%',
                backgroundColor: 'var(--accent-color)',
                border: '2px solid var(--n-111111)',
                color: 'var(--n-ffffff)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '8px',
                fontWeight: 700,
                lineHeight: 1,
              }}>
                &#10003;
              </span>
            )}
            {isActionableError && (
              <span aria-hidden="true" style={{
                position: 'absolute',
                right: '-5px',
                bottom: '-4px',
                width: '13px',
                height: '13px',
                borderRadius: '50%',
                backgroundColor: 'var(--warning)',
                border: '2px solid var(--n-111111)',
                color: 'var(--n-111111)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '9px',
                fontWeight: 900,
                lineHeight: 1,
              }}>
                !
              </span>
            )}
          </div>
        </button>
      )}
      {isPopupOpen && <UpdatePopup onClose={closeUpdatePopup} />}
    </>
  );
};


const TopBar: React.FC<TopBarProps> = ({ onOpenSettings, onOpenAbout, onSearch, onOpenLyrics, onNavigate, focusSearchRequest, inLyricsEditor }) => {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const { recentSearches, addRecentSearch, clearRecentSearches } = useUserData();
  const { songs, refreshSongs } = useLibrary();
  const { playSongList, playAtFront, currentSongId } = useQueue();
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isMiniPlayerOpen, setIsMiniPlayerOpen] = useState(false);
  const [showTaskPane, setShowTaskPane] = useState(false);
  const taskPaneRef = useRef<HTMLDivElement>(null);
  const { activeCount, failedCount, hasFailures, showCompletionCheck, dismissCompletion, badgeJustUpdated, needsReview } = useTaskCounts();
  const totalBadge = activeCount + failedCount;

  // Context Menu States
  const [contextMenu, setContextMenu] = useState<{ song: SongMeta; position: { x: number; y: number } } | null>(null);
  const [addToPlaylistMenu, setAddToPlaylistMenu] = useState<{ songId: string; position: { x: number; y: number } } | null>(null);

  useEffect(() => {
    window.khelper?.miniPlayer?.getVisibility().then(setIsMiniPlayerOpen);
    const cleanup = window.khelper?.miniPlayer?.onVisibilityChange?.(setIsMiniPlayerOpen);
    return cleanup;
  }, []);

  useEffect(() => {
    if (!focusSearchRequest) return;
    setIsFocused(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [focusSearchRequest]);


  // Listen for backend Title Bar clicks (Windows Only)
  useEffect(() => {
    // @ts-ignore
    const cleanup = window.khelper?.windowOps?.onTitleBarClick?.(() => {
      setIsFocused(false);
    });
    return cleanup;
  }, []);



  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setIsFocused(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    // Close task pane on click outside
    const handleTaskPaneClickOutside = (event: MouseEvent) => {
      if (taskPaneRef.current && !taskPaneRef.current.contains(event.target as Node)) {
        setShowTaskPane(false);
      }
    };
    document.addEventListener('mousedown', handleTaskPaneClickOutside);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('mousedown', handleTaskPaneClickOutside);
    };
  }, []);

  // Force blur when isFocused becomes false (e.g. caused by Top Bar click)
  useEffect(() => {
    if (!isFocused && inputRef.current) {
      inputRef.current.blur();
    }
  }, [isFocused]);

  const handleSearch = (term: string) => {
    if (!term.trim()) return;
    addRecentSearch(term);
    setIsFocused(false);
    if (onSearch) onSearch(term);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch(searchTerm);
      setSearchTerm('');
    }
  };

  // Live search results for dropdown
  const liveResults = useMemo(() => {
    if (!searchTerm.trim()) return [];
    const lowerTerm = searchTerm.toLowerCase();
    return songs.filter(song =>
      song.title.toLowerCase().includes(lowerTerm) ||
      (song.artist && song.artist.toLowerCase().includes(lowerTerm))
    );
  }, [searchTerm, songs]);

  const [querySuggestions, setQuerySuggestions] = useState<string[]>([]);
  const [youtubeResults, setYoutubeResults] = useState<any[]>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  
  const ytHorizontalScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollYtRight, setCanScrollYtRight] = useState(false);
  const [canScrollYtLeft, setCanScrollYtLeft] = useState(false);

  useEffect(() => {
    if (ytHorizontalScrollRef.current) {
        setCanScrollYtRight(ytHorizontalScrollRef.current.scrollWidth > ytHorizontalScrollRef.current.clientWidth);
    }
  }, [youtubeResults]);

  const handleYtScroll = () => {
    if (ytHorizontalScrollRef.current) {
        const el = ytHorizontalScrollRef.current;
        setCanScrollYtRight(Math.ceil(el.scrollLeft + el.clientWidth) < el.scrollWidth - 5);
        setCanScrollYtLeft(el.scrollLeft > 5);
    }
  };

  useEffect(() => {
    if (!searchTerm.trim()) {
      setQuerySuggestions([]);
      setYoutubeResults([]);
      setIsSearchingOnline(false);
      return;
    }

    const abortController = new AbortController();

    const fetchOnline = async () => {
      // 1. Fetch suggestions quickly
      setTimeout(async () => {
          if (abortController.signal.aborted) return;
          const sugs = await window.khelper?.youtube.getSuggestions(searchTerm);
          if (!abortController.signal.aborted) setQuerySuggestions(sugs || []);
      }, 300);

      // 2. Full search for direct results
      setTimeout(async () => {
          if (abortController.signal.aborted) return;
          setIsSearchingOnline(true);
          const results = await window.khelper?.youtube.search(searchTerm);
          if (!abortController.signal.aborted) {
              setYoutubeResults((results || []).slice(0, 7));
              setIsSearchingOnline(false);
          }
      }, 300); // 300ms debounce
    };

    fetchOnline();

    return () => {
      abortController.abort();
    };
  }, [searchTerm]);

  const handleOnlineSongClick = async (yt: any) => {
      try {
          const meta = await window.khelper?.songLibrary.addOnlineSong({
              youtubeId: yt.videoId,
              title: yt.title,
              artist: yt.artist,
              thumbnailUrl: yt.thumbnailUrl,
              duration: getYtDurationSeconds(yt)
          });
          if (meta) {
              await refreshSongs();
              playAtFront(meta.id);
              addRecentSearch(searchTerm);
              setSearchTerm('');
              setIsFocused(false);
          }
      } catch(e) {
          console.error(e);
      }
  };

  return (
    <div
      style={{
        height: '64px',
        position: 'relative',
        backgroundColor: 'var(--bg-sidebar)',
        borderBottom: '1px solid var(--border-color)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 16px',
        flexShrink: 0,
        zIndex: 100, // Ensure dropdown is on top
        // @ts-ignore
        WebkitAppRegion: 'drag',
      }}
    >
      {/* Left: Logo (Fixed Width to match Sidebar) */}
      <div
        style={{
          width: '218px',
          flexShrink: 0,
          fontSize: '18px',
          fontWeight: 'bold',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <img
          src={LogoImage}
          alt="Logo"
          style={{
            width: '32px',
            height: '32px',
            objectFit: 'contain',
          }}
        />
        KHelper V3
      </div>

      {/* Center: Search Bar */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          paddingLeft: '16px',
          position: 'relative',
        }}
      >
        <div
          ref={searchContainerRef}
          style={{
            position: 'relative',
            width: '300px',
            // @ts-ignore
            WebkitAppRegion: 'no-drag'
          }}
        >
          <input
            ref={inputRef}
            type="text"
            placeholder={t('shell.topBar.searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onFocus={() => setIsFocused(true)}
            onKeyDown={handleKeyDown}
            style={{
              backgroundColor: 'var(--n-282828)',
              border: '1px solid var(--n-3e3e3e)',
              borderRadius: '16px',
              padding: '6px 36px 6px 16px', // Right padding for icon
              color: 'var(--n-ffffff)',
              fontSize: '13px',
              width: '100%',
              boxSizing: 'border-box', // Ensure padding doesn't affect width
              outline: 'none',
            }}
          />
          <div
            onClick={() => {
              handleSearch(searchTerm);
              setSearchTerm(''); // Clear after search
            }}
            style={{
              position: 'absolute',
              right: '10px',
              top: '50%',
              transform: 'translateY(-50%)',
              cursor: 'pointer',
              color: 'var(--n-aaaaaa)',
              display: 'flex',
              alignItems: 'center'
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
          </div>

          {/* Dropdown */}
          {isFocused && (
            <div style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              width: '100%',
              backgroundColor: 'var(--n-282828)',
              border: '1px solid var(--n-3e3e3e)',
              borderRadius: '8px',
              marginTop: '4px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
              overflow: 'hidden',
              zIndex: 1000
            }}>
              {searchTerm.trim() === '' ? (
                // Recent Searches
                <div>
                  <div style={{
                    padding: '8px 12px',
                    fontSize: '12px',
                    color: 'var(--n-aaaaaa)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}>
                    <span>{t('shell.topBar.recentSearches')}</span>
                    {recentSearches.length > 0 && (
                      <span
                        onClick={(e) => { e.stopPropagation(); clearRecentSearches(); }}
                        style={{ cursor: 'pointer', color: 'var(--n-888888)' }}
                      >
                        {t('shell.topBar.clear')}
                      </span>
                    )}
                  </div>
                  {recentSearches.length > 0 ? (
                    recentSearches.map((term, index) => (
                      <div
                        key={index}
                        onClick={() => {
                          setSearchTerm(term);
                          handleSearch(term);
                          // Note: handleSearch doesn't clear term immediately here because we just set it.
                          // But user wants to clear it after action. 
                          // Actually, if we navigate to search results, maybe we want to keep the term?
                          // User said: "clear the text in the search box so it is easier to search again."
                          // So yes, clear it.
                          setSearchTerm('');
                        }}
                        className="search-item"
                        style={{
                          padding: '8px 12px',
                          cursor: 'pointer',
                          fontSize: '13px',
                          color: 'var(--n-eeeeee)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3e3e3e)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                      >
                        <img src={HistoryIcon} alt="" style={{ width: '14px', height: '14px', opacity: 0.72, display: 'block' }} />
                        {term}
                      </div>
                    ))
                  ) : (
                    <div style={{ padding: '12px', textAlign: 'center', color: 'var(--n-666666)', fontSize: '13px' }}>
                      {t('shell.topBar.noRecentSearches')}
                    </div>
                  )}
                </div>
              ) : (
                // Merged Results
                <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
                  {/* Local Results */}
                  <div style={{ padding: '8px 12px', fontSize: '12px', color: 'var(--n-aaaaaa)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{t('shell.topBar.localMatches')}</span>
                    {liveResults.length > 3 && (
                      <span 
                        onClick={() => { handleSearch(searchTerm); setSearchTerm(''); }}
                        style={{ color: 'var(--accent-color)', cursor: 'pointer', fontWeight: 600 }}
                      >
                         {t('shell.topBar.viewAll')}
                      </span>
                    )}
                  </div>
                  {liveResults.length > 0 ? (
                    <>
                      {liveResults.slice(0, 3).map(song => (
                        <SearchResultItem
                          key={song.id}
                          song={song}
                          isActive={currentSongId === song.id}
                          onPlay={() => {
                            playSongList([song.id]);
                            addRecentSearch(searchTerm);
                            setSearchTerm('');
                            setIsFocused(false);
                          }}
                          onContextMenu={(e, song) => {
                            e.preventDefault();
                            setContextMenu({ song, position: { x: e.clientX, y: e.clientY } });
                          }}
                          onAddToPlaylist={(e, song) => {
                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            setAddToPlaylistMenu({ songId: song.id, position: { x: rect.left, y: rect.bottom + 5 } });
                          }}
                          onMore={(e, song) => {
                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            setContextMenu({ song, position: { x: rect.left, y: rect.bottom + 5 } });
                          }}
                        />
                      ))}
                    </>
                  ) : (
                    <div style={{ padding: '8px 12px', color: 'var(--n-666666)', fontSize: '13px' }}>{t('shell.topBar.noLocalMatches')}</div>
                  )}

                  {/* YouTube Quick Results (Horizontal) */}
                  <div style={{ padding: '8px 12px', fontSize: '12px', color: 'var(--n-aaaaaa)', borderTop: '1px solid var(--n-3e3e3e)', marginTop: '4px', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{t('shell.topBar.youtubeResults')}</span>
                    {isSearchingOnline && <span style={{fontSize:'10px', color:'var(--n-666666)'}}>{t('shell.topBar.searching')}</span>}
                  </div>
                  {!isSearchingOnline && youtubeResults.length === 0 && (
                      <div style={{ padding: '8px 12px', color: 'var(--n-666666)', fontSize: '13px' }}>{t('shell.topBar.noOnlineResults')}</div>
                  )}
                  {youtubeResults.length > 0 && (
                    <div style={{ position: 'relative', width: '100%' }}>
                      <div ref={ytHorizontalScrollRef} onScroll={handleYtScroll} className="top-bar-yt-scroll" style={{
                        display: 'flex', gap: '12px', padding: '8px 12px', overflowX: 'auto',
                        width: '100%', boxSizing: 'border-box'
                      }}>
                        <style>{`.top-bar-yt-scroll::-webkit-scrollbar { display: none; } .top-bar-yt-scroll { -ms-overflow-style: none; scrollbar-width: none; }`}</style>
                        {youtubeResults.slice(0, 6).map(yt => (
                          <div
                            key={yt.videoId}
                            onClick={() => handleOnlineSongClick(yt)}
                            style={{
                              width: '110px', flexShrink: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '6px',
                              padding: '8px', borderRadius: '8px', backgroundColor: 'rgba(255, 255, 255, 0.02)'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)'}
                          >
                            <img src={yt.thumbnailUrl} alt="thumb" style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover', borderRadius: '4px', opacity: 0.8 }} />
                            <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--n-ffffff)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: '16px', maxHeight: '32px' }}>
                              {yt.title}
                            </div>
                            <div style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {yt.artist}
                            </div>
                          </div>
                        ))}
                        {youtubeResults.length > 6 && (
                          <div
                            onClick={() => {
                              handleSearch(searchTerm);
                              setSearchTerm('');
                            }}
                            style={{
                              width: '90px', flexShrink: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px',
                              padding: '8px', borderRadius: '8px', backgroundColor: 'rgba(255, 255, 255, 0.02)', color: 'var(--accent-color)'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)'}
                          >
                            <div style={{ fontSize: '24px' }}>➔</div>
                            <div style={{ fontSize: '12px', fontWeight: 500 }}>{t('shell.topBar.showMore')}</div>
                          </div>
                        )}
                      </div>
                      
                      {/* Fade left arrow for horizontal overflow */}
                      {canScrollYtLeft && (
                        <div 
                          onClick={() => ytHorizontalScrollRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}
                          style={{
                            position: 'absolute', top: 0, left: 0, bottom: 0, width: '40px',
                            background: 'linear-gradient(to left, rgba(20,20,20,0), rgba(20,20,20,0.6))',
                            display: 'flex', alignItems: 'center', justifyContent: 'flex-start',
                            paddingLeft: '8px', cursor: 'pointer', zIndex: 10
                          }}
                        >
                          <span style={{ fontSize: '16px', color: 'var(--n-ffffff)', opacity: 0.6 }}>❮</span>
                        </div>
                      )}

                      {/* Fade right arrow for horizontal overflow */}
                      {canScrollYtRight && (
                        <div 
                          onClick={() => ytHorizontalScrollRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
                          style={{
                            position: 'absolute', top: 0, right: 0, bottom: 0, width: '40px',
                            background: 'linear-gradient(to right, rgba(20,20,20,0), rgba(20,20,20,0.6))',
                            display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                            paddingRight: '8px', cursor: 'pointer', zIndex: 10
                          }}
                        >
                          <span style={{ fontSize: '16px', color: 'var(--n-ffffff)', opacity: 0.6 }}>❯</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Query Suggestions */}
                  {querySuggestions.length > 0 && (
                    <>
                      <div style={{ padding: '8px 12px', fontSize: '12px', color: 'var(--n-aaaaaa)', borderTop: '1px solid var(--n-3e3e3e)', marginTop: '4px' }}>{t('shell.topBar.suggestions')}</div>
                      {querySuggestions.slice(0, 5).map((sug, i) => (
                        <div
                          key={i}
                          onClick={() => {
                            setSearchTerm(sug);
                            handleSearch(sug);
                            setSearchTerm('');
                          }}
                          style={{
                            padding: '8px 12px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            color: 'var(--n-eeeeee)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--n-3e3e3e)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <span style={{ color: 'var(--n-aaaaaa)', display: 'flex', alignItems: 'center' }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="11" cy="11" r="8"></circle>
                              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                            </svg>
                          </span> 
                          {sug}
                        </div>
                      ))}
                    </>
                  )}

                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Actions */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
      }}>
        <UpdateIndicator />
        <div ref={taskPaneRef} style={{ position: 'relative' }}>
          <button
            onClick={() => {
              setShowTaskPane(prev => {
                const next = !prev;
                if (next) dismissCompletion();
                return next;
              });
            }}
            title={t('shell.topBar.tasks')}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: showTaskPane ? 1 : 0.8,
              transition: 'opacity 0.2s',
              position: 'relative',
              // @ts-ignore
              WebkitAppRegion: 'no-drag',
            }}
            onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
            onMouseLeave={(e) => { if (!showTaskPane) e.currentTarget.style.opacity = '0.8'; }}
          >
            <img src={TasksIcon} alt="Tasks" style={{ width: '24px', height: '24px', display: 'block' }} />
            {(totalBadge > 0 || showCompletionCheck) && (
              <>
                <style>{`
                  @keyframes badgePulse {
                    0% { transform: scale(1); }
                    50% { transform: scale(1.25); }
                    100% { transform: scale(1); }
                  }
                `}</style>
                <span style={{
                  position: 'absolute',
                  top: '4px',
                  right: '3px',
                  minWidth: '12px',
                  height: '12px',
                  borderRadius: '6px',
                  background: hasFailures ? 'var(--danger)' : showCompletionCheck ? '#8be28b' : 'var(--warning)',
                  color: 'var(--n-ffffff)',
                  fontSize: '8px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 2px',
                  lineHeight: 1,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
                  animation: badgeJustUpdated ? 'badgePulse 0.3s ease' : 'none',
                  pointerEvents: 'none',
                }}>
                  {showCompletionCheck ? '✓' : (hasFailures ? totalBadge : activeCount)}
                </span>
              </>
            )}
            {!(totalBadge > 0 || showCompletionCheck) && needsReview && (
              <span data-testid="task-review-dot" style={{ position: 'absolute', top: '6px', right: '5px', width: '8px', height: '8px', borderRadius: '50%', background: 'var(--warning)', pointerEvents: 'none' }} />
            )}
          </button>
          {showTaskPane && (
            <TaskPaneDropdown
              onClose={() => setShowTaskPane(false)}
              onNavigate={onNavigate}
              onOpenSong={onOpenLyrics ? (songId) => onOpenLyrics({ id: songId } as SongMeta) : undefined}
            />
          )}
        </div>
        <button
          onClick={onOpenSettings}
          title={t('common.settings')}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 0.8,
            transition: 'opacity 0.2s',
            // @ts-ignore
            WebkitAppRegion: 'no-drag',
          }}
          onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
          onMouseLeave={(e) => e.currentTarget.style.opacity = '0.8'}
        >
          <img src={SettingsIcon} alt="Settings" style={{ width: '24px', height: '24px', display: 'block' }} />
        </button>
        <button
          onClick={onOpenAbout}
          title={t('shell.topBar.about')}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 0.8,
            transition: 'opacity 0.2s',
            // @ts-ignore
            WebkitAppRegion: 'no-drag',
          }}
          onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
          onMouseLeave={(e) => e.currentTarget.style.opacity = '0.8'}
        >
          <img src={AboutIcon} alt="About" style={{ width: '24px', height: '24px', display: 'block' }} />
        </button>

        <button
          onClick={() => window.khelper?.miniPlayer?.toggle()}
          title={t('shell.topBar.miniPlayer')}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: isMiniPlayerOpen ? 1 : 0.8,
            transition: 'opacity 0.2s',
            // @ts-ignore
            WebkitAppRegion: 'no-drag',
          }}
          onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
          onMouseLeave={(e) => e.currentTarget.style.opacity = isMiniPlayerOpen ? '1' : '0.8'}
        >
          <img
            src={MiniPlayerIcon}
            alt="Mini Player"
            style={{
              width: '26px',
              height: '26px',
              display: 'block',
              filter: isMiniPlayerOpen ? 'brightness(0) saturate(100%) invert(86%) sepia(21%) saturate(958%) hue-rotate(69deg) brightness(97%) contrast(89%)' : 'none',
              transition: 'filter 0.2s'
            }}
          />
        </button>

        <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--n-3e3e3e)', margin: '0 8px' }}></div>

        <WindowControls />
      </div>
      {/* Menus */}
      {contextMenu && (
        <SongContextMenu
          song={contextMenu.song}
          position={contextMenu.position}
          onClose={() => setContextMenu(null)}
          deleteDisabled={inLyricsEditor}
          onEditLyrics={() => {
            if (onOpenLyrics) {
              onOpenLyrics(contextMenu.song);
            }
            setContextMenu(null);
            setIsFocused(false); // Close search logic handled via navigation usually
          }}
        />
      )}
      {addToPlaylistMenu && (
        <AddToPlaylistMenu
          songId={addToPlaylistMenu.songId}
          position={addToPlaylistMenu.position}
          onClose={() => setAddToPlaylistMenu(null)}
        />
      )}
      <SeasonSlot slot="topBar" />
    </div >
  );
};

export default TopBar;
