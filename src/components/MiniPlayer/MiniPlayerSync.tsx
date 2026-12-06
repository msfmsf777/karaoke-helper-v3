import { useEffect, useRef, useCallback } from 'react';
import { useQueue } from '../../contexts/QueueContext';
import { useLibrary } from '../../contexts/LibraryContext';
import { useUserData } from '../../contexts/UserDataContext';
import audioEngine from '../../audio/AudioEngine';
import { getStreamingSongThumbnailUrl } from '../../utils/onlineSongs';
import { useTranslation } from 'react-i18next';

interface MiniPlayerState {
    currentTrack: {
        title: string;
        artist: string;
        duration: number;
        thumbnailPath?: string;
        thumbnailUrl?: string;
    } | null;
    isPlaying: boolean;
    isPlaybackLoading: boolean;
    currentTime: number;
    volume: {
        instrumental: number;
        vocal: number;
        instrumentalMuted: boolean;
        vocalMuted: boolean;
    };
    speed: number;
    pitch: number;
    queue: {
        id: string;
        title: string;
        artist: string;
        thumbnailPath?: string;
        thumbnailUrl?: string;
    }[];
    currentIndex: number;
    isFavorite: boolean;
    displayTitle: string;
    displayArtist: string;
    /** Song switches are held (the Lyric Editor has unsaved edits). */
    skipLocked: boolean;
}

export default function MiniPlayerSync() {
    const { t } = useTranslation();
    const {
        currentSongId,
        queue,
        currentIndex,
        playNext,
        playPrev,
        togglePlayPause,
        removeFromQueue,
        playQueueIndex,
        resetStream,
        playbackMode,
        isStreamWaiting, // Destructure from hook
        isPlaybackLoading,
        isSongSwitchLocked,
        notifySongSwitchBlocked,
    } = useQueue();

    const { isFavorite, toggleFavorite } = useUserData();
    const { getSongById, updateSong } = useLibrary();

    // Throttling ref for updates
    const lastUpdateRef = useRef<number>(0);
    const rafRef = useRef<number>();

    // Debounce refs for persistence
    const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const pendingSaveSongIdRef = useRef<string | null>(null);
    const loadedSongIdRef = useRef<string | null>(null);
    const latestSettingsRef = useRef({ speed: 1.0, transpose: 0 });

    const flushPendingSave = useCallback(() => {
        if (saveTimeoutRef.current) {
            clearTimeout(saveTimeoutRef.current);
            saveTimeoutRef.current = null;
        }
        const targetSongId = pendingSaveSongIdRef.current;
        if (targetSongId) {
            pendingSaveSongIdRef.current = null;
            updateSong(targetSongId, {
                playback: {
                    speed: latestSettingsRef.current.speed,
                    transpose: latestSettingsRef.current.transpose,
                },
            });
        }
    }, [updateSong]);

    // Sync refs for persistence
    useEffect(() => {
        const songChanged = loadedSongIdRef.current !== currentSongId;
        if (songChanged) {
            flushPendingSave();
            loadedSongIdRef.current = currentSongId;
        } else if (currentSongId && pendingSaveSongIdRef.current === currentSongId) {
            return;
        }

        const song = currentSongId ? getSongById(currentSongId) : null;
        if (song?.playback) {
            latestSettingsRef.current = {
                speed: song.playback.speed,
                transpose: song.playback.transpose,
            };
        } else {
            latestSettingsRef.current = {
                speed: 1.0,
                transpose: 0,
            };
        }
    }, [currentSongId, getSongById, flushPendingSave]);

    useEffect(() => {
        window.addEventListener('beforeunload', flushPendingSave);
        return () => {
            window.removeEventListener('beforeunload', flushPendingSave);
            flushPendingSave();
        };
    }, [flushPendingSave]);

    const savePlaybackSettings = () => {
        if (!currentSongId) return;
        pendingSaveSongIdRef.current = currentSongId;
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        const targetSongId = currentSongId;
        saveTimeoutRef.current = setTimeout(() => {
            saveTimeoutRef.current = null;
            if (pendingSaveSongIdRef.current === targetSongId) {
                pendingSaveSongIdRef.current = null;
            }
            updateSong(targetSongId, {
                playback: {
                    speed: latestSettingsRef.current.speed,
                    transpose: latestSettingsRef.current.transpose,
                },
            });
        }, 1000);
    };

    const toggleMute = (role: 'instrumental' | 'vocal') => {
        const current = role === 'instrumental'
            ? audioEngine.getTrackVolume('instrumental')
            : audioEngine.getTrackVolume('vocal');

        const target = current > 0 ? 0 : 1;
        audioEngine.setTrackVolume(role, target);
    };

    // Calculate Waiting State Logic (Match PlayerBar)
    const isWaiting = isStreamWaiting;

    // The mini player can't show the editor's save prompt, so held switches are ignored here.
    const skipBlocked = () => {
        if (!isSongSwitchLocked) return false;
        notifySongSwitchBlocked();
        return true;
    };

    const handlePlayPauseLogic = () => {
        if (isPlaybackLoading) return;
        if (isWaiting) {
            // In Waiting State, Play button acts as "Start Next Song"
            if (!skipBlocked()) playNext(false);
        } else if (!currentSongId && queue.length > 0) {
            if (playbackMode === 'stream' && currentIndex < 0) {
                resetStream();
            } else {
                playQueueIndex(currentIndex >= 0 && currentIndex < queue.length ? currentIndex : 0);
            }
        } else {
            togglePlayPause();
        }
    };

    // Command Listener
    useEffect(() => {
        if (!window.khelper?.miniPlayer) return;

        const removeListener = window.khelper.miniPlayer.onCommand((command, ...args) => {
            // console.log('[MiniPlayerSync] Received command:', command, args);
            switch (command) {
                case 'playPause':
                    handlePlayPauseLogic();
                    break;
                case 'next':
                    if (!skipBlocked()) playNext(false); // Manual click = false (Logic: Resume if waiting, or Go Next)
                    break;
                case 'prev':
                    if (!skipBlocked()) playPrev();
                    break;
                case 'seek':
                    const [time] = args;
                    if (typeof time === 'number') {
                        audioEngine.seek(time);
                    }
                    break;
                case 'setSpeed':
                    const [speed] = args;
                    latestSettingsRef.current.speed = speed;
                    audioEngine.setPlaybackTransform({ ...audioEngine.getPlaybackTransform(), speed });
                    savePlaybackSettings();
                    break;
                case 'setPitch':
                    const [pitch] = args;
                    latestSettingsRef.current.transpose = pitch;
                    audioEngine.setPlaybackTransform({ ...audioEngine.getPlaybackTransform(), transpose: pitch });
                    savePlaybackSettings();
                    break;
                case 'setInstrumentalVolume':
                    const [instVol] = args;
                    audioEngine.setTrackVolume('instrumental', instVol);
                    break;
                case 'setVocalVolume':
                    const [vocVol] = args;
                    audioEngine.setTrackVolume('vocal', vocVol);
                    break;
                case 'toggleInstrumentalMute':
                    toggleMute('instrumental');
                    break;
                case 'toggleVocalMute':
                    toggleMute('vocal');
                    break;
                case 'toggleMainWindow':
                    // Handled by Main Process
                    break;
                case 'removeFromQueue':
                    // @ts-ignore
                    const [rmIdx] = args;
                    if (typeof rmIdx === 'number' && !(rmIdx === currentIndex && skipBlocked())) removeFromQueue(rmIdx);
                    break;
                case 'playQueueIndex':
                    // @ts-ignore
                    const [qIdx] = args;
                    if (typeof qIdx === 'number' && !skipBlocked()) playQueueIndex(qIdx);
                    break;
                case 'toggleFavorite':
                    if (currentSongId) toggleFavorite(currentSongId);
                    break;
            }
        });

        return () => removeListener?.();
    }, [togglePlayPause, playNext, playPrev, removeFromQueue, playQueueIndex, resetStream, playbackMode, currentSongId, currentIndex, queue.length, toggleFavorite, isPlaybackLoading, isWaiting, isSongSwitchLocked, notifySongSwitchBlocked]);

    // State Broadcaster
    const broadcastState = useCallback((force = false) => {
        if (!window.khelper?.miniPlayer) return;

        const now = Date.now();
        if (!force && now - lastUpdateRef.current < 30) {
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = requestAnimationFrame(() => broadcastState(false));
            return;
        }
        lastUpdateRef.current = now;

        // Construct State Snapshot
        const song = currentSongId ? getSongById(currentSongId) : null;

        const tf = audioEngine.getPlaybackTransform();

        const instVol = audioEngine.getTrackVolume('instrumental');
        const vocVol = audioEngine.getTrackVolume('vocal');

        // Logic to determine display text (Exact match with PlayerBar)
        let displayTitle = song ? song.title : t('lyrics.stream.notPlaying');
        let displayArtist = song ? (song.artist || '') : t('shell.topBar.miniPlayer');

        if (isStreamWaiting) {
            const nextId = queue[currentIndex];
            if (nextId) {
                const nextSong = getSongById(nextId);
                const nextTitle = nextSong ? nextSong.title : t('shell.player.unknownSong');
                displayTitle = t('shell.player.nextSong', { title: nextTitle });
                displayArtist = nextSong ? (nextSong.artist || '') : t('songManagement.unknownArtist');
            } else {
                displayTitle = t('shell.player.emptySetlist');
                displayArtist = '';
            }
        }

        const state: MiniPlayerState = {
            currentTrack: song ? {
                title: song.title,
                artist: song.artist || '',
                duration: audioEngine.getDuration(),
                thumbnailPath: song.thumbnail_path,
                thumbnailUrl: getStreamingSongThumbnailUrl(song)
            } : null,
            isPlaying: audioEngine.isPlaying(),
            isPlaybackLoading,
            currentTime: audioEngine.getCurrentTime(),
            volume: {
                instrumental: instVol,
                vocal: vocVol,
                instrumentalMuted: instVol === 0,
                vocalMuted: vocVol === 0
            },
            speed: tf.speed,
            pitch: tf.transpose,
            queue: queue.slice(0, 20).map(id => {
                const s = getSongById(id);
                return {
                    id,
                    title: s?.title || 'Unknown',
                    artist: s?.artist || '',
                    thumbnailPath: s?.thumbnail_path,
                    thumbnailUrl: getStreamingSongThumbnailUrl(s),
                };
            }),
            currentIndex: currentIndex,
            isFavorite: currentSongId ? isFavorite(currentSongId) : false,
            displayTitle,
            displayArtist,
            skipLocked: isSongSwitchLocked,
        };

        window.khelper.miniPlayer.sendStateUpdate(state);
    }, [currentSongId, queue, getSongById, currentIndex, isFavorite, isStreamWaiting, isPlaybackLoading, isSongSwitchLocked, t]);

    useEffect(() => {
        const unsubTime = audioEngine.onTimeUpdate(() => broadcastState(false));
        const interval = setInterval(() => broadcastState(false), 500);

        // Initial broadcast
        broadcastState(true);

        return () => {
            unsubTime();
            clearInterval(interval);
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
        };
    }, [broadcastState]);

    // React to state changes immediately
    useEffect(() => {
        broadcastState(true);
    }, [currentSongId, queue, getSongById, currentIndex, isFavorite, isStreamWaiting, isPlaybackLoading, broadcastState]);

    return null;
}
