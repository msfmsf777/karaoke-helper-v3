import { useEffect, useState, useRef, useMemo, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import Sidebar from './components/Sidebar';
import { SeasonSlot } from './components/SeasonSlot';
import PlayerBar from './components/PlayerBar';
import LibraryView from './components/LibraryView';
import TopBar from './components/TopBar';
import QueuePanel from './components/QueuePanel';
import AddSongSidebar from './components/AddSongSidebar';
import audioEngine, { OutputRole } from './audio/AudioEngine';
import { loadOutputDevicePreferences, updateOutputDevicePreference, getAudioOffset } from './settings/devicePreferences';
import './App.css';
import { LibraryProvider, useLibrary } from './contexts/LibraryContext';
import { QueueProvider, useQueue } from './contexts/QueueContext';
import { UserDataProvider, useUserData } from './contexts/UserDataContext';
import { UpdaterProvider } from './contexts/UpdaterContext';
import { SeparationEnvProvider } from './contexts/SeparationEnvContext';
import { SeparationSetupModal } from './components/SeparationSetupModal';
import BgmOrchestrator from './components/BgmOrchestrator';
import SkeletonSongList from './components/skeletons/SkeletonSongList';
import { acceleratorFromKeyboardEvent, HOTKEY_ACTIONS, HotkeyAction, normalizeAccelerator } from '../shared/hotkeys';
import { SongType } from './library/songLibrary';

// Lazy load heavy components
const LyricEditorView = lazy(() => import('./components/LyricEditorView'));
const StreamModeView = lazy(() => import('./components/StreamModeView'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const OverlaysView = lazy(() => import('./components/OverlaysView'));

const FavoritesView = lazy(() => import('./components/FavoritesView'));
const HistoryView = lazy(() => import('./components/HistoryView'));
const PlaylistView = lazy(() => import('./components/PlaylistView'));
const DownloadManagerView = lazy(() => import('./components/DownloadManagerView'));
const SearchResultsView = lazy(() => import('./components/SearchResultsView'));
const BgmView = lazy(() => import('./components/BgmView'));

const AboutPopup = lazy(() => import('./components/AboutPopup'));
import MiniPlayerSync from './components/MiniPlayer/MiniPlayerSync';
import AnalyticsConsentModal from './components/AnalyticsConsentModal';
import UpdatePopup from './components/UpdatePopup';
import { useButtonTextFit } from './utils/useButtonTextFit';
import { queueThemeOpens } from './utils/overlayThemeLibrary';

type View = 'library' | 'lyrics' | 'stream' | 'favorites' | 'history' | 'bgm' | 'download-manager' | 'settings' | 'overlays' | string;

interface AddSongWizardState {
  isOpen: boolean;
  defaultType?: SongType;
  targetBgmPlaylistId?: string;
  preloadedFiles?: string[];
}

function AppContent() {
  const { t } = useTranslation();
  useButtonTextFit();
  const [currentView, setCurrentView] = useState<View>('library');
  const [previousView, setPreviousView] = useState<View>('library');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showQueuePanel, setShowQueuePanel] = useState(false);
  const [addSongWizardState, setAddSongWizardState] = useState<AddSongWizardState>({ isOpen: false });
  const [showAboutPopup, setShowAboutPopup] = useState(false);
  const [outputDevices, setOutputDevices] = useState({
    streamDeviceId: null as string | null,
    headphoneDeviceId: null as string | null,
  });
  const [lyricsEditorSongId, setLyricsEditorSongId] = useState<string | null>(null);
  const [settingsFocusRequest, setSettingsFocusRequest] = useState<{ section: 'overlayTemplates' | 'bgm'; token: number } | null>(null);
  const [focusedBgmPlaylist, setFocusedBgmPlaylist] = useState<{ id: string; token: number } | null>(null);
  // Navigation Blocking State
  const [isLyricsDirty, setIsLyricsDirty] = useState(false);
  const [isOverlaysDirty, setIsOverlaysDirty] = useState(false);
  const [pendingView, setPendingView] = useState<View | null>(null);

  const mainContentRef = useRef<HTMLDivElement>(null);
  const streamModeReportedRef = useRef(false);
  const returnViewBeforeStreamRef = useRef<View>('library');
  const streamOpenedSettingsRef = useRef(false);
  const [overlaysFromStream, setOverlaysFromStream] = useState(false);

  const {
    currentSongId,
    playNext,
    playPrev,
    playQueueIndex,
    resetStream,
    queue,
    currentIndex,
    isStreamWaiting,
    isPlaybackLoading,
    isPreviewingBgm,
    exitBgmPreview,
    playbackMode,
    isSongSwitchLocked,
    notifySongSwitchBlocked,
  } = useQueue();
  const { getSongById } = useLibrary();
  // Read by the audio "ended" handler without resubscribing it.
  const currentViewRef = useRef(currentView);
  currentViewRef.current = currentView;
  const playbackModeRef = useRef(playbackMode);
  playbackModeRef.current = playbackMode;
  const { hotkeys } = useUserData();
  const [focusSearchRequest, setFocusSearchRequest] = useState(0);
  const [updatedNoticeVersion, setUpdatedNoticeVersion] = useState<string | null>(null);
  const [updatedNoticeNotes, setUpdatedNoticeNotes] = useState<string | Array<{ note?: string }> | undefined>(undefined);
  const [changelogModal, setChangelogModal] = useState<{ version: string; fallbackNotes?: string | Array<{ note?: string }> } | null>(null);

  useEffect(() => {
    const unsubscribe = window.khelper?.updater?.onUpdatedNotice?.((data) => {
      setUpdatedNoticeVersion(data.version);
      setUpdatedNoticeNotes(data.releaseNotes);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  const currentTrack = useMemo(() => {
    if (!currentSongId) return null;
    const song = getSongById(currentSongId);
    if (!song) return null;
    return { id: song.id, title: song.title, artist: song.artist };
  }, [currentSongId, getSongById]);

  // Reset scroll when view changes
  useEffect(() => {
    if (mainContentRef.current) {
      mainContentRef.current.scrollTop = 0;
    }
  }, [currentView]);

  useEffect(() => {
    const unsubscribeTime = audioEngine.onTimeUpdate((time) => {
      setCurrentTime(time);
      setDuration((prev) => {
        const next = audioEngine.getDuration();
        return next !== prev ? next : prev;
      });
    });
    const unsubscribeEnded = audioEngine.onEnded(() => {
      // The Lyric Editor stays on its song when it ends; repeat-one still loops it.
      if (currentViewRef.current === 'lyrics' && playbackModeRef.current !== 'repeat_one') {
        setIsPlaying(false);
        setCurrentTime(audioEngine.getCurrentTime());
        return;
      }
      // Auto-play next song
      playNext(true);
    });

    // Sync initial state
    setIsPlaying(audioEngine.isPlaying());


    return () => {
      unsubscribeTime();
      unsubscribeEnded();
    };
  }, [playNext]);

  // A simple way to keep isPlaying in sync if we don't have explicit events for it
  useEffect(() => {
    const interval = setInterval(() => {
      if (audioEngine.isPlaying() !== isPlaying) {
        setIsPlaying(audioEngine.isPlaying());
      }
    }, 500);
    return () => clearInterval(interval);
  }, [isPlaying]);

  useEffect(() => {
    const saved = loadOutputDevicePreferences();
    if (!saved) return;

    setOutputDevices(saved);
    audioEngine.setOutputDevice('stream', saved.streamDeviceId ?? null).catch((err) => {
      console.warn('[AudioEngine] Failed to apply saved stream device', saved.streamDeviceId, err);
    });
    audioEngine.setOutputDevice('headphone', saved.headphoneDeviceId ?? null).catch((err) => {
      console.warn('[AudioEngine] Failed to apply saved headphone device', saved.headphoneDeviceId, err);
    });


    // Apply saved offset
    const savedOffset = getAudioOffset(saved.streamDeviceId ?? null, saved.headphoneDeviceId ?? null);
    audioEngine.setOffset(savedOffset);

    // Apply saved stream enabled state
    const streamEnabled = saved.isStreamEnabled ?? true;
    audioEngine.setOutputVolume('stream', streamEnabled ? 1.0 : 0);
  }, []);

  // Lyrics overlays need frequent playback time updates, but not the full queue payload.
  // Never leak ephemeral BGM previews to OBS overlays.
  useEffect(() => {
    window.api.sendOverlayUpdate({
      type: 'playback',
      songId: isPreviewingBgm ? '' : (currentTrack?.id ?? ''),
      currentTime: isPreviewingBgm ? 0 : currentTime,
      isPlaying: isPreviewingBgm ? false : isPlaying
    });
  }, [currentTrack, currentTime, isPlaying, isPreviewingBgm]);

  // Setlist overlays only need queue/current-index/waiting updates.
  useEffect(() => {
    window.api.sendOverlayUpdate({
      type: 'setlist',
      queue,
      currentIndex,
      isStreamWaiting,
      playbackMode
    });
  }, [queue, currentIndex, isStreamWaiting, playbackMode]);

  const handlePlayPause = () => {
    if (isStreamWaiting) {
      playNext(false);
      return;
    }

    if (!currentTrack) {
      if (queue.length > 0) {
        if (playbackMode === 'stream' && currentIndex < 0) {
          resetStream();
        } else {
          playQueueIndex(currentIndex >= 0 && currentIndex < queue.length ? currentIndex : 0);
        }
        return;
      }
      console.warn('[AudioEngine] Play requested but no track is loaded');
      return;
    }

    if (audioEngine.isPlaying()) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      audioEngine.play();
      setIsPlaying(true);
    }
  };

  const isEditableHotkeyTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    const tagName = target.tagName.toLowerCase();
    return target.isContentEditable || tagName === 'input' || tagName === 'textarea' || tagName === 'select';
  };

  const adjustTrackVolume = (track: 'instrumental' | 'vocal', delta: number) => {
    const currentVolume = audioEngine.getTrackVolume(track);
    const nextVolume = Math.max(0, Math.min(1, currentVolume + delta));
    audioEngine.setTrackVolume(track, nextVolume);
  };

  const runHotkeyAction = (action: HotkeyAction) => {
    switch (action) {
      case 'playPause':
        if (isPlaybackLoading) {
          break;
        }
        if (isStreamWaiting) {
          playNext(false);
        } else {
          handlePlayPause();
        }
        break;
      case 'nextTrack':
      case 'previousTrack':
        // Global hotkeys also fire in the background, so a held switch is ignored rather than prompted.
        if (isSongSwitchLocked) {
          notifySongSwitchBlocked();
        } else if (action === 'nextTrack') {
          playNext(false);
        } else {
          playPrev();
        }
        break;
      case 'toggleMiniPlayer':
        window.khelper?.miniPlayer?.toggle();
        break;
      case 'focusSearch':
        if (isStreamMode) {
          handleViewChange('library');
        }
        setFocusSearchRequest((value) => value + 1);
        break;
      case 'toggleStreamMode':
        handleViewChange(isStreamMode ? (returnViewBeforeStreamRef.current || 'library') : 'stream');
        break;
      case 'instrumentalVolumeUp':
        adjustTrackVolume('instrumental', 0.05);
        break;
      case 'instrumentalVolumeDown':
        adjustTrackVolume('instrumental', -0.05);
        break;
      case 'vocalVolumeUp':
        adjustTrackVolume('vocal', 0.05);
        break;
      case 'vocalVolumeDown':
        adjustTrackVolume('vocal', -0.05);
        break;
    }
  };

  const handleSeek = (seconds: number) => {
    audioEngine.seek(seconds);
    setCurrentTime(seconds);
  };

  const handleDeviceChange = async (role: OutputRole, deviceId: string | null) => {
    const updated = updateOutputDevicePreference(role, deviceId ?? null);
    setOutputDevices({
      streamDeviceId: updated.streamDeviceId ?? null,
      headphoneDeviceId: updated.headphoneDeviceId ?? null,
    });

    try {
      await audioEngine.setOutputDevice(role, deviceId);

      // Update offset for the new pair
      const offset = getAudioOffset(updated.streamDeviceId, updated.headphoneDeviceId);
      audioEngine.setOffset(offset);
    } catch (err) {
      console.error(`[Settings] Failed to set output device for ${role}`, deviceId, err);
    }
  };

  const [isStreamMode, setIsStreamMode] = useState(false);
  // We keep track of whether we should render the stream view to save resources when hidden
  const [renderStreamView, setRenderStreamView] = useState(false);
  const [isMainLayerVisible, setIsMainLayerVisible] = useState(true);

  useEffect(() => {
    if (isStreamMode) {
      const timer = setTimeout(() => setIsMainLayerVisible(false), 500);
      return () => clearTimeout(timer);
    } else {
      setIsMainLayerVisible(true);
    }
  }, [isStreamMode]);

  const handleViewChange = (newView: View, force = false) => {
    // Intercept navigation if lyrics or an overlay design have unsaved edits
    const leavingDirty = (currentView === 'lyrics' && isLyricsDirty) || (currentView === 'overlays' && isOverlaysDirty);
    if (!force && leavingDirty && newView !== currentView) {
      if (isStreamMode) {
        setIsStreamMode(false);
        setTimeout(() => {
          setRenderStreamView(false);
        }, 500);
      }
      setPendingView(newView);
      return;
    }

    if (newView === 'lyrics' && isPreviewingBgm) {
      void exitBgmPreview(true);
    }

    if (newView === 'stream') {
      if (streamOpenedSettingsRef.current) {
        streamOpenedSettingsRef.current = false;
      } else if (!isStreamMode) {
        returnViewBeforeStreamRef.current = currentView;
      }
      if (!streamModeReportedRef.current) {
        streamModeReportedRef.current = true;
        void window.khelper?.analytics.track({ type: 'Feature.StreamModeEntered' });
      }
      setRenderStreamView(true);
      // Small delay to allow render before fading in
      requestAnimationFrame(() => {
        setIsStreamMode(true);
      });
    } else {
      streamOpenedSettingsRef.current = false;
      streamModeReportedRef.current = false;
      if (isStreamMode) {
        // Exiting stream mode
        setIsStreamMode(false);
        // Wait for transition to finish before unmounting
        setTimeout(() => {
          setRenderStreamView(false);
        }, 500); // Match CSS transition duration
      }
      setCurrentView(newView);
    }
    setPendingView(null);
  };

  useEffect(() => {
    const cleanup = window.khelper?.hotkeys?.onAction?.((action) => {
      runHotkeyAction(action);
    });
    return cleanup;
  }, [runHotkeyAction]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditableHotkeyTarget(event.target)) return;

      const accelerator = normalizeAccelerator(acceleratorFromKeyboardEvent(event));
      if (!accelerator) return;

      const matchedAction = HOTKEY_ACTIONS.find(({ action }) => (
        normalizeAccelerator(hotkeys.bindings[action].local) === accelerator
      ))?.action;

      if (!matchedAction) return;
      event.preventDefault();
      event.stopPropagation();
      runHotkeyAction(matchedAction);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hotkeys, runHotkeyAction]);

  const handleConfirmLeave = () => {
    if (pendingView) {
      setIsLyricsDirty(false); // Clear dirty flag
      setIsOverlaysDirty(false);
      handleViewChange(pendingView, true); // Force navigation
    }
  };

  const handleCancelLeave = () => {
    setPendingView(null);
  };

  const handleExitStreamMode = () => {
    handleViewChange(returnViewBeforeStreamRef.current || 'library');
  };

  const handleOpenSettings = () => {
    if (currentView === 'settings') {
      handleViewChange(previousView);
    } else {
      streamOpenedSettingsRef.current = false;
      setPreviousView(currentView);
      handleViewChange('settings');
    }
  };

  // The Overlays page; opened from Stream Mode it offers a way back there.
  const handleOpenOverlays = () => {
    setOverlaysFromStream(isStreamMode);
    handleViewChange('overlays');
  };
  const openOverlaysRef = useRef(handleOpenOverlays);
  openOverlaysRef.current = handleOpenOverlays;

  // Theme files opened from outside the app (double-click, "Open with") go to the Overlays page.
  useEffect(() => {
    const bridge = window.khelper?.overlayThemes;
    if (!bridge) return;
    const open = (paths: string[]) => {
      if (!paths.length) return;
      queueThemeOpens(paths);
      openOverlaysRef.current();
    };
    void bridge.takePendingOpens().then(open).catch(() => undefined);
    const unsubscribe = bridge.subscribeOpenRequests(open);
    return () => {
      unsubscribe?.();
    };
  }, []);


  const handleOpenBgmSettings = () => {
    setSettingsFocusRequest({ section: 'bgm', token: Date.now() });
    if (isStreamMode) {
      streamOpenedSettingsRef.current = true;
      setPreviousView('stream');
    } else {
      streamOpenedSettingsRef.current = false;
      setPreviousView(currentView === 'settings' ? previousView : currentView);
    }
    handleViewChange('settings');
  };

  // Listen for Tray navigation events
  useEffect(() => {
    const removeListener = window.khelper?.navigation.onNavigate((view) => {
      if (view === 'settings') {
        if (currentView !== 'settings') {
          streamOpenedSettingsRef.current = isStreamMode;
          setPreviousView(isStreamMode ? 'stream' : currentView);
          handleViewChange('settings');
        }
      } else {
        handleViewChange(view);
      }
    });
    return () => removeListener?.();
  }, [currentView, isStreamMode, isLyricsDirty, isOverlaysDirty]);

  const openLyricsView = (songId?: string | null) => {
    if (songId !== undefined) {
      setLyricsEditorSongId(songId);
    } else if (currentTrack?.id && !isPreviewingBgm) {
      setLyricsEditorSongId(currentTrack.id);
    }
    handleViewChange('lyrics');
  };

  const handleOpenLyrics = (song: any) => {
    openLyricsView(song.id);
  };

  const renderContent = () => {
    return (
      <Suspense fallback={
        <div style={{ padding: '0 32px', marginTop: '32px' }}>
          <SkeletonSongList count={8} />
        </div>
      }>
        {(() => {
          if (currentView.startsWith('playlist:')) {
            const playlistId = currentView.split(':')[1];
            return <PlaylistView playlistId={playlistId} onOpenLyrics={handleOpenLyrics} />;
          }

          if (currentView.startsWith('search-results:')) {
            const term = currentView.split(':')[1];
            return <SearchResultsView searchTerm={decodeURIComponent(term)} onOpenLyrics={handleOpenLyrics} />;
          }

          switch (currentView) {
            case 'library':
              return (
                <LibraryView
                  onOpenLyrics={handleOpenLyrics}
                  onOpenAddSong={() => setAddSongWizardState({ isOpen: true })}
                />
              );
            case 'bgm':
              return (
                <BgmView
                  focusedPlaylist={focusedBgmPlaylist}
                  onOpenAddBgm={(targetPlaylistId, preloadedFiles) => setAddSongWizardState({
                    isOpen: true,
                    defaultType: 'BGM',
                    targetBgmPlaylistId: targetPlaylistId,
                    preloadedFiles,
                  })}
                  onOpenBgmSettings={handleOpenBgmSettings}
                />
              );
            case 'download-manager':
              return <DownloadManagerView onOpenLyrics={handleOpenLyrics} />;
            case 'lyrics':
              return (
                <LyricEditorView
                  activeSongId={isPreviewingBgm ? undefined : currentTrack?.id}
                  initialSongId={lyricsEditorSongId}
                  onSongSelectedChange={(songId) => setLyricsEditorSongId(songId)}
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  onPlayPause={handlePlayPause}
                  onSeek={handleSeek}
                  // Navigation Blocking Props
                  pendingView={pendingView}
                  setIsDirty={setIsLyricsDirty}
                  onConfirmLeave={handleConfirmLeave}
                  onCancelLeave={handleCancelLeave}
                />
              );
            case 'settings':
              return (
                <SettingsView
                  onBack={() => handleViewChange(previousView)}
                  onOpenBgm={() => {
                    streamOpenedSettingsRef.current = false;
                    handleViewChange('bgm');
                  }}
                  onOpenOverlays={() => {
                    setOverlaysFromStream(false);
                    handleViewChange('overlays');
                  }}
                  streamDeviceId={outputDevices.streamDeviceId}
                  headphoneDeviceId={outputDevices.headphoneDeviceId}
                  onChangeDevice={handleDeviceChange}
                  focusRequest={settingsFocusRequest}
                />
              );
            case 'overlays':
              return (
                <OverlaysView
                  onDirtyChange={setIsOverlaysDirty}
                  pendingLeave={pendingView !== null}
                  onConfirmLeave={handleConfirmLeave}
                  onCancelLeave={handleCancelLeave}
                  onBackToStream={overlaysFromStream ? () => {
                    // Back to the stream the person came from, keeping where Stream Mode exits to.
                    streamOpenedSettingsRef.current = true;
                    handleViewChange('stream');
                  } : undefined}
                />
              );
            case 'favorites':
              return <FavoritesView onOpenLyrics={handleOpenLyrics} />;
            case 'history':
              return <HistoryView onOpenLyrics={handleOpenLyrics} />;
            default:
              return <LibraryView onOpenAddSong={() => setAddSongWizardState({ isOpen: true })} />;
          }
        })()}
      </Suspense>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100vw', height: '100vh', overflow: 'hidden', backgroundColor: 'var(--n-121212)' }}>

      {/* Upper Area (Fading Content) */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>

        {/* Main App Layer */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            display: isMainLayerVisible ? 'flex' : 'none',
            flexDirection: 'column',
            opacity: isStreamMode ? 0 : 1,
            transition: 'opacity 0.5s ease-in-out',
            pointerEvents: isStreamMode ? 'none' : 'auto',
            zIndex: 1
          }}
        >
          <TopBar
            onOpenSettings={handleOpenSettings}
            onOpenAbout={() => setShowAboutPopup(true)}
            onSearch={(term) => handleViewChange(`search-results:${encodeURIComponent(term)}`)}
            onOpenLyrics={handleOpenLyrics}
            onNavigate={handleViewChange}
            focusSearchRequest={focusSearchRequest}
            inLyricsEditor={currentView === 'lyrics'}
          />

          <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
            <Sidebar
              currentView={currentView}
              onViewChange={(view) => {
                if (view === 'lyrics') {
                  openLyricsView();
                  return;
                }
                handleViewChange(view);
              }}
            />
            <div ref={mainContentRef} style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
              {renderContent()}
            </div>
          </div>
        </div>

        {/* Stream Mode Overlay */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            opacity: isStreamMode ? 1 : 0,
            transition: 'opacity 0.5s ease-in-out',
            pointerEvents: isStreamMode ? 'auto' : 'none',
            zIndex: 10,
            backgroundColor: 'var(--n-000000)' // Ensure opaque background
          }}
        >
          {renderStreamView && (
            <Suspense fallback={null}>
              <StreamModeView
                currentTime={currentTime}
                onOpenOverlaySettings={handleOpenOverlays}
                onOpenLyricsEditor={(songId) => {
                  setLyricsEditorSongId(songId);
                  handleViewChange('lyrics');
                }}
              />
            </Suspense>
          )}
        </div>

      </div>

      {/* Persistent Footer */}
      <PlayerBar
        currentView={isStreamMode ? 'stream' : currentView}
        onViewChange={handleViewChange}
        onExitStream={handleExitStreamMode}
        onOpenBgm={(playlistId) => {
          streamOpenedSettingsRef.current = false;
          if (playlistId) {
            setFocusedBgmPlaylist({ id: playlistId, token: Date.now() });
          }
          handleViewChange('bgm');
        }}
        onOpenBgmSettings={handleOpenBgmSettings}
        onPlayPause={handlePlayPause}
        onSeek={handleSeek}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        currentTrackName={
          currentTrack
            ? currentTrack.artist
              ? `${currentTrack.title} - ${currentTrack.artist}`
              : currentTrack.title
            : undefined
        }
        onToggleQueue={() => setShowQueuePanel((prev) => !prev)}
      />
      {!isStreamMode && <SeasonSlot slot="playerBar" />}
      {!isStreamMode && <SeasonSlot slot="app" playing={isPlaying} />}

      {/* Global Modals & Intermission BGM Coordinator */}
      <BgmOrchestrator outputDevices={outputDevices} />
      <QueuePanel isOpen={showQueuePanel} onClose={() => setShowQueuePanel(false)} />
      {addSongWizardState.isOpen && (
        <AddSongSidebar
          isOpen={addSongWizardState.isOpen}
          defaultType={addSongWizardState.defaultType}
          targetBgmPlaylistId={addSongWizardState.targetBgmPlaylistId}
          preloadedFiles={addSongWizardState.preloadedFiles}
          onClose={() => setAddSongWizardState({ isOpen: false })}
        />
      )}
      <Suspense fallback={null}>
        <MiniPlayerSync />

        {showAboutPopup && (
          <AboutPopup open={showAboutPopup} onClose={() => setShowAboutPopup(false)} />
        )}
      </Suspense>
      <AnalyticsConsentModal />
      {changelogModal && (
        <UpdatePopup
          releaseNotesOnly={changelogModal}
          onClose={() => setChangelogModal(null)}
        />
      )}

      {updatedNoticeVersion && (
        <div
          style={{
            position: 'fixed',
            bottom: '104px',
            right: '24px',
            zIndex: 1200,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            backgroundColor: 'var(--n-192820)',
            border: '1px solid rgba(var(--accent-color-rgb), 0.45)',
            borderRadius: '12px',
            padding: '12px 16px',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
            backdropFilter: 'blur(8px)',
            color: 'var(--n-ffffff)',
            fontSize: '13px',
            fontWeight: 500,
            maxWidth: 'calc(100vw - 48px)',
          }}
        >
          <span
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '50%',
              backgroundColor: 'rgba(var(--accent-color-rgb), 0.22)',
              border: '1px solid rgba(var(--accent-color-rgb), 0.5)',
              color: '#4ade80',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '12px',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            ✓
          </span>
          <span style={{ color: 'var(--n-f0fdf4)' }}>
            {t('updatesPopup.justUpdated', { version: updatedNoticeVersion })}
          </span>
          <button
            onClick={() => {
              const targetVer = updatedNoticeVersion;
              setUpdatedNoticeVersion(null);
              setChangelogModal({ version: targetVer, fallbackNotes: updatedNoticeNotes });
            }}
            style={{
              padding: '5px 12px',
              backgroundColor: 'rgba(var(--accent-color-rgb), 0.2)',
              border: '1px solid rgba(var(--accent-color-rgb), 0.45)',
              borderRadius: '6px',
              color: '#86efac',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'background-color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(var(--accent-color-rgb), 0.32)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(var(--accent-color-rgb), 0.2)';
            }}
          >
            {t('updatesPopup.viewChanges')}
          </button>
          <button
            onClick={() => setUpdatedNoticeVersion(null)}
            aria-label="Close"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#9ca3af',
              cursor: 'pointer',
              padding: '4px 6px',
              borderRadius: '6px',
              fontSize: '14px',
              lineHeight: 1,
              transition: 'color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = 'var(--n-ffffff)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = '#9ca3af';
            }}
          >
            ✕
          </button>
        </div>
      )}

    </div>
  );
}

function App() {
  return (
    <LibraryProvider>
      <QueueProvider>
        <UserDataProvider>
          <UpdaterProvider>
            <SeparationEnvProvider>
              <AppContent />
              <SeparationSetupModal />
            </SeparationEnvProvider>
          </UpdaterProvider>
        </UserDataProvider>
      </QueueProvider>
    </LibraryProvider>
  );
}

export default App;
