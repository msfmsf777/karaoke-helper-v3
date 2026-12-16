import React, { useEffect, useMemo, useState } from 'react';
import { DEFAULT_OVERLAY_DESIGN_ID, findSetlistOverlayDesign, getSetlistOverlayDesignById, OverlayPlaybackMode, OverlayTemplatesConfig, SetlistOverlayDesign } from '../../shared/overlayTemplates';
import {
    OverlaySongMetadata,
    OverlaySetlistState,
    TemplatedSetlistOverlay,
} from './overlayTemplates/OverlayTemplateRenderers';
import MissingOverlayTemplateNotice from './MissingOverlayTemplateNotice';
import { OverlaySeasonContext } from './overlayTemplates/christmasOverlay';
import i18n from '../i18n';
import { subscribeOverlayServerUpdates } from '../utils/overlayUpdateTransport';

interface OverlayUpdatePayload {
    type?: string;
    status?: 'ok' | 'missing';
    language?: string;
    overlayTemplates?: OverlayTemplatesConfig;
    overlaySeason?: unknown;
    kind?: 'lyrics' | 'setlist';
    requestedDesignId?: string;
    designId?: string;
    design?: SetlistOverlayDesign;
    queue?: string[];
    currentIndex?: number;
    isStreamWaiting?: boolean;
    playbackMode?: OverlayPlaybackMode;
    songId?: string;
    currentTime?: number;
    isPlaying?: boolean;
}

const SetlistOverlayWindow: React.FC = () => {
    const [queue, setQueue] = useState<string[]>([]);
    const [currentIndex, setCurrentIndex] = useState<number>(-1);
    const [songs, setSongs] = useState<Record<string, OverlaySongMetadata>>({});
    const [isStreamWaiting, setIsStreamWaiting] = useState(false);
    const [playbackMode, setPlaybackMode] = useState<OverlayPlaybackMode>('normal');
    const [playback, setPlayback] = useState<OverlaySetlistState['playback']>(undefined);
    const [design, setDesign] = useState<SetlistOverlayDesign | null>(null);
    // Christmas effects (settings.overlaySeason); null when none are set.
    const [overlaySeason, setOverlaySeason] = useState<unknown>(null);
    const [missingDesignId, setMissingDesignId] = useState<string | null>(null);

    const isElectron = !!window.api;
    const baseUrl = window.location.port === '5173' ? 'http://localhost:10001' : '';
    const designId = new URLSearchParams(window.location.search).get('design');

    useEffect(() => {
        const loadConfig = async () => {
            try {
                const response = await fetch(`${baseUrl}/overlay-config?kind=setlist${designId ? `&design=${encodeURIComponent(designId)}` : ''}`);
                if (!response.ok) throw new Error('Failed to fetch overlay config');
                const payload = await response.json();
                setOverlaySeason(payload.overlaySeason ?? null);
                if (payload.language) void i18n.changeLanguage(payload.language);
                if (payload.status === 'missing') {
                    setMissingDesignId(payload.requestedDesignId ?? designId);
                    setDesign(null);
                    return;
                }
                setMissingDesignId(null);
                setDesign(payload.design);
            } catch (err) {
                console.error('[SetlistOverlay] Failed to load template config', err);
            }
        };
        loadConfig();
    }, [baseUrl, designId]);

    useEffect(() => {
        const handleUpdate = (payload: OverlayUpdatePayload) => {
            if (payload.type === 'overlay-template-config') {
                setOverlaySeason(payload.overlaySeason ?? null);
                if (payload.language) void i18n.changeLanguage(payload.language);
                if (payload.overlayTemplates) {
                    if (designId) {
                        const nextDesign = getSetlistOverlayDesignById(payload.overlayTemplates, designId);
                        setMissingDesignId(nextDesign ? null : designId);
                        setDesign(nextDesign ?? null);
                    } else {
                        setMissingDesignId(null);
                        setDesign(findSetlistOverlayDesign(payload.overlayTemplates, DEFAULT_OVERLAY_DESIGN_ID));
                    }
                } else if (payload.status === 'missing' && payload.kind === 'setlist' && payload.requestedDesignId === designId) {
                    setMissingDesignId(payload.requestedDesignId);
                    setDesign(null);
                } else if (payload.kind === 'setlist' && (!payload.designId || payload.designId === designId)) {
                    setMissingDesignId(null);
                    setDesign(payload.design ?? null);
                }
                return;
            }

            if (payload.type === 'playback') {
                // Whole seconds are enough for the Phone player's progress line, and keep re-renders to one a second.
                const next = { songId: payload.songId ?? '', currentTime: Math.floor(payload.currentTime ?? 0), isPlaying: Boolean(payload.isPlaying) };
                setPlayback((prev) => (prev && prev.songId === next.songId && prev.currentTime === next.currentTime && prev.isPlaying === next.isPlaying ? prev : next));
                return;
            }
            if (payload.type && payload.type !== 'setlist') return;
            if (payload.queue) setQueue(payload.queue);
            if (typeof payload.currentIndex === 'number') setCurrentIndex(payload.currentIndex);
            if (typeof payload.isStreamWaiting === 'boolean') setIsStreamWaiting(payload.isStreamWaiting);
            if (payload.playbackMode) setPlaybackMode(payload.playbackMode);
        };

        if (isElectron) {
            const removeListener = window.api.subscribeOverlayUpdates(handleUpdate);
            return () => removeListener();
        }

        return subscribeOverlayServerUpdates<OverlayUpdatePayload>(baseUrl, handleUpdate);
    }, [isElectron, baseUrl, designId]);

    useEffect(() => {
        const missingIds = queue.filter(id => !songs[id]);
        if (missingIds.length === 0) return;

        const fetchMeta = async () => {
            try {
                const endpoint = `${baseUrl}/batch-metadata`;
                const res = await fetch(endpoint, {
                    method: 'POST',
                    body: JSON.stringify({ ids: missingIds }),
                    headers: { 'Content-Type': 'application/json' }
                });
                if (res.ok) {
                    const data: (OverlaySongMetadata | null)[] = await res.json();
                    setSongs(prev => {
                        let hasChanges = false;
                        const next = { ...prev };
                        data.forEach(s => {
                            if (s && !next[s.id]) {
                                hasChanges = true;
                                next[s.id] = {
                                    ...s,
                                    thumbnailUrl: s.thumbnailUrl?.startsWith('/')
                                        ? `${baseUrl}${s.thumbnailUrl}`
                                        : s.thumbnailUrl,
                                };
                            }
                        });
                        return hasChanges ? next : prev;
                    });
                }
            } catch (e) {
                console.error('Failed to fetch metadata', e);
            }
        };

        fetchMeta();
    }, [queue, songs, baseUrl]);

    const state = useMemo<OverlaySetlistState>(() => ({
        queue,
        currentIndex,
        songs,
        isStreamWaiting,
        playbackMode,
        // Only the Phone player shows progress; other themes skip the once-a-second update.
        playback: design?.config.templateId === 'phone_player' ? playback : undefined,
    }), [queue, currentIndex, songs, isStreamWaiting, playbackMode, playback, design?.config.templateId]);

    return (
        <div style={{ height: '100vh', width: '100vw', background: 'transparent', overflow: 'hidden' }}>
            {missingDesignId ? (
                <MissingOverlayTemplateNotice requestedDesignId={missingDesignId} />
            ) : design && (
                <OverlaySeasonContext.Provider value={overlaySeason}>
                    <TemplatedSetlistOverlay design={design} state={state} />
                </OverlaySeasonContext.Provider>
            )}
        </div>
    );
};

export default SetlistOverlayWindow;
