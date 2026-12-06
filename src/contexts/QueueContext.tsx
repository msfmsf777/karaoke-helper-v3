import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import audioEngine from '../audio/AudioEngine';
import { bgmController } from '../audio/bgmController';
import { getSeparatedSongPaths } from '../library/songLibrary';
import { useLibrary } from './LibraryContext';
import { runGuardedSwitch, type SongSwitchGuard } from './songSwitchGuard';
import { restorableQueueIds } from './queueRestore';

interface QueueContextType {
    queue: string[];
    currentIndex: number;
    currentSongId: string | null;
    playbackMode: PlaybackMode;
    isStreamWaiting: boolean;
    isPlaybackLoading: boolean;
    isPreviewingBgm: boolean;
    setPlaybackMode: (mode: PlaybackMode) => void;
    playSong: (songId: string) => Promise<void>;
    previewBgm: (songId: string) => Promise<void>;
    exitBgmPreview: (restoreSinging?: boolean) => Promise<void>;
    addToQueue: (songId: string) => void;
    playNext: (auto?: boolean) => void;
    playPrev: () => void;
    playQueueIndex: (index: number) => void;
    removeFromQueue: (index: number) => void;
    /** Takes a deleted song out of the queue without asking the song-switch guard. */
    removeDeletedSong: (songId: string) => void;
    moveQueueItem: (fromIndex: number, toIndex: number) => void;
    playSongList: (songIds: string[]) => void;
    playVisibleList: (songIds: string[], startIndex?: number) => void;
    loadListToQueue: (songIds: string[]) => void;
    addSongsToQueue: (songIds: string[]) => void;
    playImmediate: (songId: string) => void;
    playAtFront: (songId: string) => void;
    loadImmediate: (songId: string) => void;
    clearQueue: () => void;
    replaceQueue: (songIds: string[]) => void;
    resetStream: () => void;
    togglePlayPause: () => void;
    /** Hold user-initiated song switches (see SongSwitchGuard); pass null to release. */
    setSongSwitchGuard: (guard: SongSwitchGuard | null) => void;
    /** True while a guard holds song switches. */
    isSongSwitchLocked: boolean;
    /** Tell the guard that a skip from outside the main window was ignored. */
    notifySongSwitchBlocked: () => void;
}

export type PlaybackMode = 'normal' | 'repeat_one' | 'random' | 'stream';

const QueueContext = createContext<QueueContextType | null>(null);

export const QueueProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [queue, setQueue] = useState<string[]>([]);
    const [currentIndex, setCurrentIndex] = useState<number>(-1);
    const [, setHistoryStack] = useState<number[]>([]);
    const [isStreamWaiting, setIsStreamWaiting] = useState(false);
    const [loadingSongId, setLoadingSongId] = useState<string | null>(null);
    const [previewBgmSongId, setPreviewBgmSongId] = useState<string | null>(null);
    const songSwitchGuardRef = useRef<SongSwitchGuard | null>(null);
    const [isSongSwitchLocked, setIsSongSwitchLocked] = useState(false);
    const { getSongById, loading: libraryLoading, updateSong } = useLibrary();
    const isInitialized = useRef(false);
    const loadedQueueSnapshot = useRef<string | null>(null);
    const shouldAutoPlay = useRef(true);
    const shouldEnterStreamWait = useRef(false);
    const loadTokenRef = useRef(0);
    const previewBgmSongIdRef = useRef<string | null>(null);
    const savedSingingSnapshotRef = useRef<{ songId: string | null; currentTime: number; wasStreamWaiting: boolean } | null>(null);

    const clearPreviewState = useCallback(() => {
        previewBgmSongIdRef.current = null;
        savedSingingSnapshotRef.current = null;
        setPreviewBgmSongId(null);
    }, []);

    const isBgmSong = useCallback((songId: string) => {
        return getSongById(songId)?.type === 'BGM';
    }, [getSongById]);

    const [playbackModeState, setPlaybackModeState] = useState<PlaybackMode>(() => {
        try {
            return (localStorage.getItem('khelper_playback_mode') as PlaybackMode) || 'normal';
        } catch {
            return 'normal';
        }
    });

    // Custom setter for mode to handle side effects
    const setPlaybackMode = useCallback((mode: PlaybackMode) => {
        setPlaybackModeState(prevMode => {
            if (prevMode === 'stream' && mode !== 'stream' && isStreamWaiting) {
                // Leaving Stream Mode while waiting -> Load the song but don't play
                shouldEnterStreamWait.current = false;
                setIsStreamWaiting(false);
                shouldAutoPlay.current = false;
            }
            return mode;
        });
    }, [isStreamWaiting]);

    // Derived value for context
    const playbackMode = playbackModeState;

    // Load queue from disk on startup
    useEffect(() => {
        if (isInitialized.current || libraryLoading) return;

        const load = async () => {
            try {
                const queueApi = (window as any).electronAPI?.queue ?? window.khelper?.queue;
                const saved = await queueApi?.load();
                if (saved) {
                    const rawIds: string[] = Array.isArray(saved) ? saved : (saved.songIds ?? []);
                    const savedIds = restorableQueueIds(rawIds, getSongById);
                    setQueue(prev => {
                        const merged = prev.length > 0 ? [...savedIds, ...prev.filter(id => !savedIds.includes(id))] : savedIds;
                        loadedQueueSnapshot.current = prev.length > 0 ? null : JSON.stringify(savedIds);
                        return merged;
                    });
                    setCurrentIndex(-1); // Always unload on startup as requested

                    console.log('[QueueContext] Restored queue', savedIds.length, 'Current index reset to -1');
                } else {
                    loadedQueueSnapshot.current = JSON.stringify([]);
                }
            } catch (err) {
                console.error('[QueueContext] Failed to load queue', err);
                if (loadedQueueSnapshot.current === null) {
                    loadedQueueSnapshot.current = JSON.stringify([]);
                }
            } finally {
                isInitialized.current = true;
            }
        };
        load();
    }, [libraryLoading, getSongById]);

    // Persist playback mode
    useEffect(() => {
        localStorage.setItem('khelper_playback_mode', playbackMode);
    }, [playbackMode]);

    // Save queue to disk on change
    useEffect(() => {
        if (!isInitialized.current) return;

        const serialized = JSON.stringify(queue);
        if (serialized === loadedQueueSnapshot.current) return;
        loadedQueueSnapshot.current = serialized;

        const save = async () => {
            try {
                const electronQueue = (window as any).electronAPI?.queue;
                if (electronQueue?.save) {
                    await electronQueue.save(queue);
                }
                if (window.khelper?.queue?.save && window.khelper.queue.save !== electronQueue?.save) {
                    await window.khelper.queue.save({ songIds: queue, currentIndex });
                }
            } catch (err) {
                console.error('[QueueContext] Failed to save queue', err);
            }
        };
        save();
    }, [queue]);

    const playSongInternal = async (songId: string, autoPlay = true) => {
        const loadToken = ++loadTokenRef.current;
        const isCurrentLoad = () => loadToken === loadTokenRef.current;

        setLoadingSongId(songId);
        audioEngine.stop();
        console.debug('[QueueContext] playSongInternal', songId);
        const song = getSongById(songId);
        if (!song) {
            console.warn('[QueueContext] Song not found in library', songId);
            if (isCurrentLoad()) setLoadingSongId(null);
            return;
        }
        const handoffPromise = (song.type !== 'BGM' && autoPlay && bgmController.hasActivePlayback())
            ? bgmController.beginExitHandoff()
            : Promise.resolve();
        if (song.type !== 'BGM') {
            setIsStreamWaiting(false); // Reset waiting state explicitly for singing tracks
        }

        try {
            if (song.audio_status === 'streaming') {
                const youtubeId = (song.source as any).youtubeId;
                const url = await window.khelper?.youtube.getStreamUrl(youtubeId);

                if (!isCurrentLoad()) return;
                
                if (!url) throw new Error('Failed to fetch YouTube stream URL');
                
                await audioEngine.loadStream(url);
                if (!isCurrentLoad()) return;
                audioEngine.setPlaybackTransform({ speed: 1.0, transpose: 0 });
            } else {
                const paths = await getSeparatedSongPaths(songId);

                if (!isCurrentLoad()) return;

                if (!paths.instrumental) {
                    throw new Error('File path not found');
                }

                await audioEngine.loadFile(paths, {
                    loudnessLufs: song.loudness_lufs,
                    onLoudnessCalculated: (calculatedLufs) => {
                        void updateSong(songId, { loudness_lufs: calculatedLufs });
                    }
                });
                if (!isCurrentLoad()) return;

                // Apply saved playback transform or defaults (BGM previews stay natural speed/pitch)
                const transform = song.type === 'BGM'
                    ? { speed: 1.0, transpose: 0 }
                    : {
                        speed: Number(song.playback?.speed ?? 1.0),
                        transpose: Number(song.playback?.transpose ?? 0)
                    };
                audioEngine.setPlaybackTransform(transform);
            }

            if (!isCurrentLoad()) return;

            // Apply non-destructive trim bounds if configured
            if (song.trimStart !== undefined || song.trimEnd !== undefined) {
                const rawDuration = song.duration ?? audioEngine.getDuration();
                audioEngine.setTrimBounds({
                    start: song.trimStart ?? 0,
                    end: song.trimEnd ?? rawDuration,
                });
            } else {
                audioEngine.setTrimBounds(null);
            }

            if (autoPlay) {
                await handoffPromise;
                if (!isCurrentLoad()) return;
                await audioEngine.play();
                if (song.audio_status === 'streaming') {
                    void window.khelper?.analytics.track({ type: 'Feature.OnlinePlaybackStarted' });
                }
            }
        } catch (err) {
            if (isCurrentLoad()) {
                console.error('[QueueContext] Failed to play song', songId, err);
            }
        } finally {
            if (isCurrentLoad()) {
                setLoadingSongId(null);
            }
        }
    };

    const previewBgm = useCallback(async (songId: string) => {
        const song = getSongById(songId);
        if (!song || song.type !== 'BGM') return;

        if (previewBgmSongIdRef.current === null) {
            const activeSingingId = (!isStreamWaiting && currentIndex >= 0 && currentIndex < queue.length)
                ? (queue[currentIndex] ?? null)
                : null;
            savedSingingSnapshotRef.current = {
                songId: activeSingingId,
                currentTime: activeSingingId ? audioEngine.getCurrentTime() : 0,
                wasStreamWaiting: isStreamWaiting,
            };
        }

        await bgmController.pauseImmediately();
        previewBgmSongIdRef.current = songId;
        setPreviewBgmSongId(songId);
        await playSongInternal(songId, true);
    }, [getSongById, isStreamWaiting, currentIndex, queue]);

    const exitBgmPreview = useCallback(async (restoreSinging = true) => {
        if (previewBgmSongIdRef.current === null) return;
        const snapshot = savedSingingSnapshotRef.current;
        clearPreviewState();
        loadTokenRef.current += 1;
        setLoadingSongId(null);
        audioEngine.stop();

        if (!restoreSinging || !snapshot) {
            return;
        }

        if (snapshot.wasStreamWaiting || !snapshot.songId) {
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            setIsStreamWaiting(snapshot.wasStreamWaiting);
            return;
        }

        const expectedToken = loadTokenRef.current + 1;
        lastPlayedIndex.current = currentIndex;
        lastPlayedSongId.current = snapshot.songId;
        setIsStreamWaiting(false);
        await playSongInternal(snapshot.songId, false);
        if (loadTokenRef.current === expectedToken && snapshot.currentTime > 0) {
            audioEngine.seek(snapshot.currentTime);
        }
    }, [clearPreviewState, currentIndex]);

    const playSong = useCallback(async (songId: string) => {
        if (isBgmSong(songId)) {
            await previewBgm(songId);
            return;
        }
        clearPreviewState();
        shouldAutoPlay.current = true;
        shouldEnterStreamWait.current = false;
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        setIsStreamWaiting(false);
        setQueue((prev) => {
            const existingIndex = prev.indexOf(songId);
            if (existingIndex !== -1) {
                setCurrentIndex(existingIndex);
                return prev;
            } else {
                const newQueue = [...prev, songId];
                setCurrentIndex(newQueue.length - 1);
                return newQueue;
            }
        });
    }, [clearPreviewState, isBgmSong, previewBgm]);

    // React to currentIndex changes to trigger playback
    // We use a ref to track the last played index/song to avoid double plays or loops if not intended
    const lastPlayedIndex = useRef<number>(-1);
    const lastPlayedSongId = useRef<string | null>(null);

    useEffect(() => {
        if (previewBgmSongIdRef.current !== null) {
            return;
        }
        // Guard: Transitioning to Stream Wait
        // Prioritize this ref check over isStreamWaiting state to prevent race conditions
        if (shouldEnterStreamWait.current) {
            shouldEnterStreamWait.current = false;
            if (!isStreamWaiting) setIsStreamWaiting(true); // Ensure state catches up
            // Update references so we don't trigger playback later
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            loadTokenRef.current += 1;
            setLoadingSongId(null);
            audioEngine.stop();
            return;
        }

        if (isStreamWaiting) {
            // If waiting, ensure player is stopped
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            loadTokenRef.current += 1;
            setLoadingSongId(null);
            audioEngine.stop();
            return;
        }

        if (currentIndex >= 0 && currentIndex < queue.length) {
            const songId = queue[currentIndex];
            // Play only if song ID changed (or was explicitly reset for replay); if the same active song merely shifted index, sync lastPlayedIndex
            if (songId !== lastPlayedSongId.current) {
                playSongInternal(songId, shouldAutoPlay.current);
                lastPlayedIndex.current = currentIndex;
                lastPlayedSongId.current = songId;
                // Reset auto-play to true for subsequent normal interactions
                shouldAutoPlay.current = true;
            } else if (currentIndex !== lastPlayedIndex.current) {
                lastPlayedIndex.current = currentIndex;
            }
        }
    }, [currentIndex, queue, getSongById, isStreamWaiting]);

    const addToQueue = useCallback((songId: string) => {
        if (isBgmSong(songId)) return;
        // Use current state to calculate new state
        const existingIndex = queue.indexOf(songId);
        const currentSongId = queue[currentIndex];

        // Remove existing instance if any
        const newQueue = queue.filter(id => id !== songId);
        // Append to end
        newQueue.push(songId);

        setQueue(newQueue);

        // Update currentIndex if an earlier song was moved to the end or current song moved
        if (existingIndex !== -1 && existingIndex < currentIndex) {
            setCurrentIndex(currentIndex - 1);
        } else if (currentSongId) {
            const newIndex = newQueue.indexOf(currentSongId);
            if (newIndex !== -1 && newIndex !== currentIndex) {
                setCurrentIndex(newIndex);
            }
        }
    }, [queue, currentIndex, isBgmSong]);



    const playNext = useCallback((auto: boolean = false) => {
        if (previewBgmSongIdRef.current !== null) {
            void exitBgmPreview(true);
            return;
        }

        // Handle Repeat One Auto explicitly: Simply replay
        if (playbackMode === 'repeat_one' && auto) {
            audioEngine.seek(0);
            audioEngine.play();
            return;
        }

        // Manual Next / Play while in Stream Waiting state (Resume regardless of current playbackMode)
        if (!auto && isStreamWaiting) {
            if (currentIndex >= 0 && currentIndex < queue.length) {
                shouldEnterStreamWait.current = false;
                setIsStreamWaiting(false);
                return;
            }
            if (currentIndex === -1 && queue.length > 0) {
                shouldEnterStreamWait.current = false;
                setIsStreamWaiting(false);
                setCurrentIndex(0);
                return;
            }
            // If currentIndex >= queue.length (all songs in setlist finished), stay in waiting state
            return;
        }

        setCurrentIndex(prev => {
            // Mode Logic
            if (playbackMode === 'repeat_one') {
                return (prev < queue.length - 1) ? prev + 1 : prev;
            }

            if (playbackMode === 'random') {
                if (queue.length === 0) return prev;
                if (prev >= 0) setHistoryStack(h => [...h, prev]);

                // Ensure unique next index
                let nextIndex = prev;
                let attempts = 0;
                while (nextIndex === prev && attempts < 5 && queue.length > 1) {
                    nextIndex = Math.floor(Math.random() * queue.length);
                    attempts++;
                }

                if (nextIndex === prev) {
                    // Force replay if same index (queue length 1 or collision)
                    audioEngine.seek(0);
                    audioEngine.play();
                    // Return prev so currentIndex doesn't change -> Effect won't double play
                    return prev;
                }
                return nextIndex;
            }

            if (playbackMode === 'stream') {
                if (queue.length === 0) {
                    shouldEnterStreamWait.current = false;
                    if (isStreamWaiting) setIsStreamWaiting(false);
                    return prev;
                }
                // Determine next index first
                const nextIndex = prev < queue.length ? prev + 1 : prev;

                // Signal wait transition - ATOMIC UPDATE to prevent flash
                // We set the state immediately so MiniPlayer sees "waiting" + "next index" together
                if (!isStreamWaiting) setIsStreamWaiting(true);
                shouldEnterStreamWait.current = true;

                return nextIndex;
            }

            // Normal
            return (prev < queue.length - 1) ? prev + 1 : prev;
        });

        if (playbackMode === 'stream' && queue.length > 0) {
            setIsStreamWaiting(true);
        }

    }, [queue.length, playbackMode, isStreamWaiting, currentIndex, exitBgmPreview]);

    const playPrev = useCallback(() => {
        if (previewBgmSongIdRef.current !== null) {
            void exitBgmPreview(true);
            return;
        }

        shouldEnterStreamWait.current = false;
        if (playbackMode === 'random') {
            setHistoryStack(h => {
                if (h.length === 0) return h;
                const prev = h[h.length - 1];
                setCurrentIndex(prev);
                return h.slice(0, -1);
            });
            // Also reset waiting if moving back?
            setIsStreamWaiting(false);
            return;
        }

        setCurrentIndex((prev) => {
            if (prev > 0) {
                return prev - 1;
            }
            return prev;
        });
        setIsStreamWaiting(false);
    }, [playbackMode, exitBgmPreview]);

    const playQueueIndex = useCallback((index: number) => {
        clearPreviewState();
        if (index >= 0 && index < queue.length) {
            shouldAutoPlay.current = true;
            shouldEnterStreamWait.current = false;
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            setIsStreamWaiting(false);
            setCurrentIndex(index);
        }
    }, [queue.length, clearPreviewState]);

    const removeFromQueue = useCallback((index: number) => {
        if (queue.length === 1 && index === 0) {
            loadTokenRef.current += 1;
            setLoadingSongId(null);
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            audioEngine.stop();
        }
        setQueue((prev) => {
            const newQueue = [...prev];
            newQueue.splice(index, 1);
            return newQueue;
        });
        setCurrentIndex((prev) => {
            if (index < prev) {
                return prev - 1;
            } else if (index === prev) {
                if (prev >= queue.length - 1) {
                    return prev - 1;
                }
                return prev;
            }
            return prev;
        });
    }, [queue.length]);

    // A deleted song cannot stay in the queue, and unsaved edits to it cannot be saved, so this is not a guarded switch.
    const removeDeletedSong = useCallback((songId: string) => {
        const index = queue.indexOf(songId);
        if (index !== -1) removeFromQueue(index);
    }, [queue, removeFromQueue]);

    const moveQueueItem = useCallback((fromIndex: number, toIndex: number) => {
        if (fromIndex < 0 || fromIndex >= queue.length || toIndex < 0 || toIndex >= queue.length) return;

        setQueue((prev) => {
            const newQueue = [...prev];
            const [movedItem] = newQueue.splice(fromIndex, 1);
            newQueue.splice(toIndex, 0, movedItem);
            return newQueue;
        });

        setCurrentIndex((prev) => {
            // In Stream Waiting mode, we want currentIndex to represent the "Next Slot"
            // So we generally stay on the "Slot" unless the slot itself shifts due to insertions/deletions before it.
            if (isStreamWaiting) {
                let adjustment = 0;
                if (fromIndex < prev) adjustment -= 1;
                if (toIndex < prev) adjustment += 1;
                return prev + adjustment;
            }

            if (prev === fromIndex) return toIndex;
            if (fromIndex < prev && toIndex >= prev) return prev - 1;
            if (fromIndex > prev && toIndex <= prev) return prev + 1;
            return prev;
        });
    }, [queue.length, isStreamWaiting]);

    const playSongList = useCallback((songIds: string[]) => {
        const filteredSongIds = songIds.filter(id => !isBgmSong(id));
        if (filteredSongIds.length === 0) return;

        clearPreviewState();
        const uniqueNewIds = Array.from(new Set(filteredSongIds));

        // Filter existing from current queue
        const filteredQueue = queue.filter(id => !uniqueNewIds.includes(id));
        const newQueue = [...filteredQueue, ...uniqueNewIds];

        shouldAutoPlay.current = true;
        shouldEnterStreamWait.current = false;
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        setIsStreamWaiting(false);
        setQueue(newQueue);

        // Jump to the first of the new songs
        const firstNewId = uniqueNewIds[0];
        const newIndex = newQueue.indexOf(firstNewId);
        setCurrentIndex(newIndex);
    }, [queue, clearPreviewState, isBgmSong]);

    const playVisibleList = useCallback((songIds: string[], startIndex = 0) => {
        const uniqueIds = Array.from(new Set(songIds.filter(id => !isBgmSong(id))));
        if (uniqueIds.length === 0) return;

        clearPreviewState();
        const safeIndex = Math.max(0, Math.min(startIndex, uniqueIds.length - 1));
        shouldAutoPlay.current = true;
        shouldEnterStreamWait.current = false;
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        setIsStreamWaiting(false);
        setQueue(uniqueIds);
        setCurrentIndex(safeIndex);
    }, [clearPreviewState, isBgmSong]);

    const loadListToQueue = useCallback((songIds: string[]) => {
        const uniqueIds = Array.from(new Set(songIds.filter(id => !isBgmSong(id))));
        if (uniqueIds.length === 0) return;

        clearPreviewState();
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        loadTokenRef.current += 1;
        setLoadingSongId(null);
        audioEngine.stop();

        if (playbackMode === 'stream') {
            const isIdlePreStream = !isStreamWaiting && currentIndex < 0;
            shouldAutoPlay.current = true;
            if (isIdlePreStream) {
                shouldEnterStreamWait.current = false;
                setIsStreamWaiting(false);
                setQueue(uniqueIds);
                setCurrentIndex(-1);
            } else {
                shouldEnterStreamWait.current = true;
                setIsStreamWaiting(true);
                setQueue(uniqueIds);
                setCurrentIndex(0);
            }
            return;
        }

        shouldAutoPlay.current = false;
        shouldEnterStreamWait.current = false;
        setIsStreamWaiting(false);
        setQueue(uniqueIds);
        setCurrentIndex(0);
    }, [clearPreviewState, isBgmSong, playbackMode, isStreamWaiting, currentIndex]);

    const addSongsToQueue = useCallback((songIds: string[]) => {
        const uniqueIds = Array.from(new Set(songIds.filter(id => !isBgmSong(id))));
        if (uniqueIds.length === 0) return;

        setQueue(prev => {
            const existing = new Set(prev);
            const additions = uniqueIds.filter(id => !existing.has(id));
            return additions.length ? [...prev, ...additions] : prev;
        });
    }, [isBgmSong]);

    const playImmediate = useCallback(async (songId: string) => {
        if (isBgmSong(songId)) {
            await previewBgm(songId);
            return;
        }
        clearPreviewState();
        // Stop any currently playing song first
        await audioEngine.stop();

        shouldAutoPlay.current = true;
        shouldEnterStreamWait.current = false;
        setIsStreamWaiting(false);

        const existingIndex = queue.indexOf(songId);

        if (existingIndex !== -1) {
            if (existingIndex === currentIndex && !isStreamWaiting) {
                // If it's the same song and already active, force replay manually because state won't change
                playSongInternal(songId);
                // Ensure we don't double play if state somehow updates later
                lastPlayedIndex.current = existingIndex;
                lastPlayedSongId.current = songId;
            } else {
                // Different song in queue (or resuming from stream wait at currentIndex), jump to it.
                lastPlayedIndex.current = -1;
                lastPlayedSongId.current = null;
                setCurrentIndex(existingIndex);
            }
        } else {
            // New song: insert at current active slot (preserving already-played songs before currentIndex)
            const insertIndex = currentIndex >= 0
                ? Math.min(isStreamWaiting ? currentIndex : currentIndex + 1, queue.length)
                : 0;
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            setQueue((prev) => {
                const next = [...prev];
                next.splice(insertIndex, 0, songId);
                return next;
            });
            setCurrentIndex(insertIndex);
        }
    }, [queue, currentIndex, isStreamWaiting, clearPreviewState, isBgmSong, previewBgm]);

    const playAtFront = useCallback(async (songId: string) => {
        if (isBgmSong(songId)) {
            await previewBgm(songId);
            return;
        }
        clearPreviewState();
        await audioEngine.stop();
        shouldAutoPlay.current = true;
        shouldEnterStreamWait.current = false;
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        setIsStreamWaiting(false);
        setQueue((prev) => [songId, ...prev.filter(id => id !== songId)]);
        setCurrentIndex(0);
    }, [clearPreviewState, isBgmSong, previewBgm]);

    const loadImmediate = useCallback(async (songId: string) => {
        if (isBgmSong(songId)) return;
        clearPreviewState();
        // Stop any currently playing song first
        await audioEngine.stop();

        // Set flag to skip auto-play in the effect
        shouldAutoPlay.current = false;
        shouldEnterStreamWait.current = false;
        setIsStreamWaiting(false);

        const existingIndex = queue.indexOf(songId);

        if (existingIndex !== -1) {
            if (existingIndex === currentIndex && !isStreamWaiting) {
                // If it's the same song and already active, force load manually because state won't change
                playSongInternal(songId, false);
                // Ensure we don't double play if state somehow updates later
                lastPlayedIndex.current = existingIndex;
                lastPlayedSongId.current = songId;
                shouldAutoPlay.current = true; // Reset
            } else {
                // Different song in queue, jump to it. Effect will handle loading (and skip play).
                lastPlayedIndex.current = -1;
                lastPlayedSongId.current = null;
                setCurrentIndex(existingIndex);
            }
        } else {
            // New song: insert at current active slot (preserving already-played songs before currentIndex)
            const insertIndex = currentIndex >= 0
                ? Math.min(isStreamWaiting ? currentIndex : currentIndex + 1, queue.length)
                : 0;
            lastPlayedIndex.current = -1;
            lastPlayedSongId.current = null;
            setQueue((prev) => {
                const next = [...prev];
                next.splice(insertIndex, 0, songId);
                return next;
            });
            setCurrentIndex(insertIndex);
        }
    }, [queue, currentIndex, isStreamWaiting, clearPreviewState, isBgmSong]);

    const clearQueue = useCallback(() => {
        clearPreviewState();
        shouldEnterStreamWait.current = false;
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        setIsStreamWaiting(false);
        setQueue([]);
        setCurrentIndex(-1);
        audioEngine.stop();
    }, [clearPreviewState]);

    const replaceQueue = useCallback((songIds: string[]) => {
        const filteredSongIds = songIds.filter(id => !isBgmSong(id));
        if (filteredSongIds.length === 0) return;
        clearPreviewState();
        const uniqueIds = Array.from(new Set(filteredSongIds));
        shouldAutoPlay.current = true;
        shouldEnterStreamWait.current = false;
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        setIsStreamWaiting(false);
        setQueue(uniqueIds);
        setCurrentIndex(0);
        // The useEffect [currentIndex, queue] will handle the playback trigger
        // because queue changed (so songId at index 0 likely changed)
    }, [clearPreviewState, isBgmSong]);

    const resetStream = useCallback(() => {
        clearPreviewState();
        lastPlayedIndex.current = -1;
        lastPlayedSongId.current = null;
        loadTokenRef.current += 1;
        setLoadingSongId(null);
        audioEngine.stop();

        if (queue.length === 0) {
            shouldEnterStreamWait.current = false;
            setIsStreamWaiting(false);
            setCurrentIndex(-1);
            return;
        }

        // Reset to first song in waiting state
        shouldEnterStreamWait.current = true;
        setIsStreamWaiting(true);
        setCurrentIndex(0);
    }, [queue.length, clearPreviewState]);

    const togglePlayPause = useCallback(() => {
        if (audioEngine.isPlaying()) {
            audioEngine.pause();
        } else {
            audioEngine.play();
        }
    }, []);

    const setSongSwitchGuard = useCallback((guard: SongSwitchGuard | null) => {
        songSwitchGuardRef.current = guard;
        setIsSongSwitchLocked(guard !== null);
    }, []);

    const notifySongSwitchBlocked = useCallback(() => {
        songSwitchGuardRef.current?.blocked();
    }, []);

    // Latest switch actions and queue position, read by the stable guarded wrappers below.
    const switchActions = {
        playSong, playNext, playPrev, playQueueIndex, removeFromQueue, playSongList, playVisibleList,
        loadListToQueue, playImmediate, playAtFront, clearQueue, replaceQueue, resetStream,
        currentIndex, isStreamWaiting,
    };
    const switchActionsRef = useRef(switchActions);
    switchActionsRef.current = switchActions;

    // User-initiated song switches ask the guard first when one is set; otherwise they run as before.
    const guardedSwitches = useMemo(() => {
        const guardSwitch = <R,>(run: (actions: typeof switchActionsRef.current) => R): R | undefined =>
            runGuardedSwitch(songSwitchGuardRef.current, () => run(switchActionsRef.current));
        return {
            playSong: (songId: string) => guardSwitch((a) => a.playSong(songId)) ?? Promise.resolve(),
            // Auto-advance (song ended) is not a user switch; App decides when it applies.
            playNext: (auto = false) => (auto
                ? switchActionsRef.current.playNext(true)
                : guardSwitch((a) => a.playNext(false))),
            playPrev: () => guardSwitch((a) => a.playPrev()),
            playQueueIndex: (index: number) => guardSwitch((a) => a.playQueueIndex(index)),
            removeFromQueue: (index: number) => {
                const a = switchActionsRef.current;
                const removesCurrentSong = index === a.currentIndex && !a.isStreamWaiting;
                if (removesCurrentSong) guardSwitch((latest) => latest.removeFromQueue(index));
                else a.removeFromQueue(index);
            },
            playSongList: (songIds: string[]) => guardSwitch((a) => a.playSongList(songIds)),
            playVisibleList: (songIds: string[], startIndex?: number) => guardSwitch((a) => a.playVisibleList(songIds, startIndex)),
            loadListToQueue: (songIds: string[]) => guardSwitch((a) => a.loadListToQueue(songIds)),
            playImmediate: (songId: string) => guardSwitch((a) => a.playImmediate(songId)),
            playAtFront: (songId: string) => guardSwitch((a) => a.playAtFront(songId)),
            clearQueue: () => guardSwitch((a) => a.clearQueue()),
            replaceQueue: (songIds: string[]) => guardSwitch((a) => a.replaceQueue(songIds)),
            resetStream: () => guardSwitch((a) => a.resetStream()),
        };
    }, []);

    return (
        <QueueContext.Provider
            value={{
                queue,
                currentIndex,
                currentSongId: previewBgmSongId ?? (isStreamWaiting ? null : (queue[currentIndex] || null)),
                playbackMode,
                isStreamWaiting: previewBgmSongId ? false : isStreamWaiting,
                isPlaybackLoading: loadingSongId !== null,
                isPreviewingBgm: previewBgmSongId !== null,
                setPlaybackMode,
                playSong: guardedSwitches.playSong,
                previewBgm,
                exitBgmPreview,
                addToQueue,
                playNext: guardedSwitches.playNext,
                playPrev: guardedSwitches.playPrev,
                playQueueIndex: guardedSwitches.playQueueIndex,
                removeFromQueue: guardedSwitches.removeFromQueue,
                removeDeletedSong,
                moveQueueItem,
                playSongList: guardedSwitches.playSongList,
                playVisibleList: guardedSwitches.playVisibleList,
                loadListToQueue: guardedSwitches.loadListToQueue,
                addSongsToQueue,
                playImmediate: guardedSwitches.playImmediate,
                playAtFront: guardedSwitches.playAtFront,
                loadImmediate,
                clearQueue: guardedSwitches.clearQueue,
                replaceQueue: guardedSwitches.replaceQueue,
                resetStream: guardedSwitches.resetStream,
                togglePlayPause,
                setSongSwitchGuard,
                isSongSwitchLocked,
                notifySongSwitchBlocked,
            }}
        >
            {children}
        </QueueContext.Provider>
    );
};

export const useQueue = () => {
    const context = useContext(QueueContext);
    if (!context) {
        throw new Error('useQueue must be used within a QueueProvider');
    }
    return context;
};
