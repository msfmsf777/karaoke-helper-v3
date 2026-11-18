import React, { useEffect, useMemo, useRef, useState } from 'react';
import { resolveActiveBgmTrackPool } from '../../shared/bgm';
import { DownloadJob } from '../../shared/songTypes';
import audioEngine from '../audio/AudioEngine';
import { BgmPlaybackContext, bgmController } from '../audio/bgmController';
import { calculateAudioBufferLufs } from '../audio/loudness';
import { getSeparatedSongPaths } from '../library/songLibrary';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import { loadOutputDevicePreferences } from '../settings/devicePreferences';

interface BgmOrchestratorProps {
    outputDevices: {
        streamDeviceId: string | null;
        headphoneDeviceId: string | null;
    };
}

function toFileUrl(filePath: string): string {
    if (filePath.startsWith('file://')) return filePath;
    const normalized = filePath.replace(/\\/g, '/');
    return `file:///${encodeURI(normalized.startsWith('/') ? normalized.slice(1) : normalized)}`;
}

/**
 * Coordinates Stream Mode intermission BGM playback, live settings updates,
 * background LUFS analysis for BGM tracks, and YouTube BGM playlist assignment
 * outside provider cycles.
 */
const BgmOrchestrator: React.FC<BgmOrchestratorProps> = ({ outputDevices }) => {
    const { bgmSongs, updateSong } = useLibrary();
    const { playbackMode, isStreamWaiting, isPreviewingBgm } = useQueue();
    const {
        bgmSettings,
        settingsLoaded,
        volumeNormalization,
        targetLoudnessPreset,
        targetLoudnessCustom,
        addSongsToBgmPlaylist,
    } = useUserData();

    const [baseInstrVolume, setBaseInstrVolume] = useState<number>(() => audioEngine.getTrackVolume('instrumental'));
    const [mediaOutputDevices, setMediaOutputDevices] = useState<MediaDeviceInfo[]>([]);
    const [isStreamEnabled, setIsStreamEnabled] = useState<boolean>(
        () => loadOutputDevicePreferences()?.isStreamEnabled ?? true
    );

    useEffect(() => {
        const unsubscribe = audioEngine.onVolumeChange((track, vol) => {
            if (track === 'instrumental') {
                setBaseInstrVolume(vol);
            }
        });
        // Reconcile once after subscribing in case sibling mount effects ran earlier
        setBaseInstrVolume(audioEngine.getTrackVolume('instrumental'));
        return unsubscribe;
    }, []);

    useEffect(() => {
        const refreshStreamEnabled = () => {
            setIsStreamEnabled(loadOutputDevicePreferences()?.isStreamEnabled ?? true);
        };
        window.addEventListener('khelper:stream-enabled', refreshStreamEnabled);
        return () => window.removeEventListener('khelper:stream-enabled', refreshStreamEnabled);
    }, []);

    useEffect(() => {
        let active = true;
        const loadDevices = async () => {
            try {
                if (!navigator.mediaDevices?.enumerateDevices) return;
                const all = await navigator.mediaDevices.enumerateDevices();
                if (active) {
                    setMediaOutputDevices(all.filter((d) => d.kind === 'audiooutput'));
                }
            } catch {
                // Ignore enumeration error in restricted environments
            }
        };
        void loadDevices();
        const handleChange = () => { void loadDevices(); };
        navigator.mediaDevices?.addEventListener?.('devicechange', handleChange);
        return () => {
            active = false;
            navigator.mediaDevices?.removeEventListener?.('devicechange', handleChange);
        };
    }, []);

    // Track queued YouTube BGM downloads and auto-assign completed songId into its target playlist.
    const seenNonCompletedJobsRef = useRef<Set<string>>(new Set());
    const handledCompletedJobsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const processJobs = (jobs: DownloadJob[], initialLoad: boolean) => {
            for (const job of jobs) {
                if (job.status !== 'completed') {
                    seenNonCompletedJobsRef.current.add(job.id);
                    continue;
                }
                if (handledCompletedJobsRef.current.has(job.id)) continue;
                if (
                    !initialLoad
                    && job.type === 'BGM'
                    && job.songId
                    && job.bgmPlaylistId
                    && seenNonCompletedJobsRef.current.has(job.id)
                ) {
                    handledCompletedJobsRef.current.add(job.id);
                    addSongsToBgmPlaylist(job.bgmPlaylistId, [job.songId]);
                } else if (initialLoad) {
                    handledCompletedJobsRef.current.add(job.id);
                }
            }
        };

        void window.khelper?.downloads.getAllJobs().then((jobs) => {
            if (Array.isArray(jobs)) processJobs(jobs, true);
        });
        const unsubscribe = window.khelper?.downloads.subscribeUpdates((jobs) => {
            if (Array.isArray(jobs)) processJobs(jobs, false);
        });
        return () => {
            unsubscribe?.();
        };
    }, [addSongsToBgmPlaylist]);

    // Lazily measure LUFS once for BGM tracks missing loudness metadata.
    const measuredIdsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const pending = bgmSongs.filter(
            (song) => song.loudness_lufs == null && !measuredIdsRef.current.has(song.id)
        );
        if (pending.length === 0) return;

        let cancelled = false;
        const measureNext = async () => {
            let decodeCtx: AudioContext | null = null;
            for (const song of pending) {
                if (cancelled) break;
                measuredIdsRef.current.add(song.id);
                try {
                    const paths = await getSeparatedSongPaths(song.id);
                    if (cancelled || !paths.instrumental) continue;
                    const res = await fetch(toFileUrl(paths.instrumental));
                    const arrayBuf = await res.arrayBuffer();
                    if (cancelled) break;
                    if (!decodeCtx) {
                        decodeCtx = new AudioContext();
                    }
                    const audioBuf = await decodeCtx.decodeAudioData(arrayBuf);
                    const lufs = calculateAudioBufferLufs(audioBuf);
                    if (!cancelled && Number.isFinite(lufs)) {
                        await updateSong(song.id, { loudness_lufs: lufs });
                    }
                } catch {
                    // Skip broken/unreadable files cleanly without retry loops
                }
            }
            if (decodeCtx) {
                void decodeCtx.close().catch(() => {});
            }
        };

        void measureNext();
        return () => {
            cancelled = true;
        };
    }, [bgmSongs, updateSong]);

    const activePool = useMemo(
        () => resolveActiveBgmTrackPool(bgmSongs, bgmSettings),
        [bgmSongs, bgmSettings]
    );

    const playbackContext: BgmPlaybackContext = useMemo(() => ({
        settings: bgmSettings,
        pool: activePool,
        baseInstrVolume,
        streamDeviceId: outputDevices.streamDeviceId,
        headphoneDeviceId: outputDevices.headphoneDeviceId,
        isStreamEnabled,
        outputDevices: mediaOutputDevices,
        normalizationEnabled: volumeNormalization,
        targetLoudnessPreset,
        targetLoudnessCustom,
    }), [
        bgmSettings,
        activePool,
        baseInstrVolume,
        outputDevices.streamDeviceId,
        outputDevices.headphoneDeviceId,
        isStreamEnabled,
        mediaOutputDevices,
        volumeNormalization,
        targetLoudnessPreset,
        targetLoudnessCustom,
    ]);

    useEffect(() => {
        bgmController.updateContext(playbackContext);
    }, [playbackContext]);

    const shouldIntermissionBeActive =
        settingsLoaded
        && bgmSettings.mode !== 'disabled'
        && playbackMode === 'stream'
        && isStreamWaiting
        && !isPreviewingBgm;
    const wasActiveRef = useRef(false);
    const prevModeRef = useRef(bgmSettings.mode);
    const prevActivePlaylistIdRef = useRef(bgmSettings.activePlaylistId);
    const prevPoolKeyRef = useRef('');

    useEffect(() => {
        if (!settingsLoaded) return;

        const wasActive = wasActiveRef.current;
        wasActiveRef.current = shouldIntermissionBeActive;

        const prevMode = prevModeRef.current;
        prevModeRef.current = bgmSettings.mode;

        const prevPlaylistId = prevActivePlaylistIdRef.current;
        prevActivePlaylistIdRef.current = bgmSettings.activePlaylistId;

        const poolKey = activePool.map((s) => s.id).join(',');
        const poolChanged = prevPoolKeyRef.current !== poolKey;
        prevPoolKeyRef.current = poolKey;

        if (bgmSettings.mode === 'disabled') {
            if (wasActive || bgmController.hasActivePlayback()) {
                void bgmController.pauseImmediately();
            }
            return;
        }

        if (!shouldIntermissionBeActive) {
            if (wasActive) {
                void bgmController.exitIntermission();
            }
            return;
        }

        if (!wasActive) {
            void bgmController.enterIntermission(playbackContext);
            return;
        }

        const runtime = bgmController.getSnapshot();
        if (prevMode !== 'auto' && bgmSettings.mode === 'auto' && !runtime.isPlaying && !runtime.isPausedByUser) {
            void bgmController.enterIntermission(playbackContext);
            return;
        }

        if (prevPlaylistId !== bgmSettings.activePlaylistId && runtime.isPlaying) {
            void bgmController.switchToActivePlaylist(playbackContext);
            return;
        }

        if (poolChanged && runtime.isPlaying) {
            void bgmController.reconcilePoolChange(playbackContext);
        }
    }, [settingsLoaded, shouldIntermissionBeActive, bgmSettings.mode, bgmSettings.activePlaylistId, activePool, playbackContext]);

    useEffect(() => {
        return () => {
            void bgmController.pauseImmediately();
        };
    }, []);

    return null;
};

export default BgmOrchestrator;
