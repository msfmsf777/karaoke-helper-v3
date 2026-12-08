import { useCallback, useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import type { LyricsAlignSetupFailure, LyricsAlignSetupProgress, LyricsAlignSetupStatus } from '../../shared/lyricsAlignTypes';

export function formatAlignBytes(bytes: number): string {
    if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
    return `${Math.round(bytes / 1e6)} MB`;
}

export function setupProgressText(t: TFunction, progress: LyricsAlignSetupProgress | null): string {
    if (progress?.stage === 'installing') return t('settings.lyricsAlign.installing');
    if (progress?.stage === 'verifying') return t('settings.lyricsAlign.verifying');
    return t('settings.lyricsAlign.downloading', { percent: Math.round(progress?.percent ?? 0) });
}

/** Lyrics auto-align install state, kept current while the download runs. */
export function useLyricsAlignSetup() {
    const [status, setStatus] = useState<LyricsAlignSetupStatus | null>(null);
    const [progress, setProgress] = useState<LyricsAlignSetupProgress | null>(null);
    const [failure, setFailure] = useState<LyricsAlignSetupFailure | null>(null);

    const refresh = useCallback(async () => {
        const next = await window.khelper?.lyricsAlign.getSetupStatus();
        if (next) setStatus(next);
        return next ?? null;
    }, []);

    useEffect(() => {
        void refresh();
        return window.khelper?.lyricsAlign.subscribeSetupProgress((p) => {
            if (p.stage === 'done' || p.stage === 'error') {
                setProgress(null);
                setFailure(p.stage === 'error' && p.error !== 'cancelled' ? p.error ?? 'unknown' : null);
                void refresh();
            } else {
                setProgress(p);
                setFailure(null);
                setStatus((s) => (s && s.state !== 'installing' ? { ...s, state: 'installing' } : s));
            }
        });
    }, [refresh]);

    const install = useCallback(async () => {
        setFailure(null);
        setProgress({ stage: 'downloading', percent: 0 });
        setStatus((s) => (s ? { ...s, state: 'installing' } : s));
        const result = await window.khelper?.lyricsAlign.install();
        await refresh();
        return result?.ok === true;
    }, [refresh]);

    return { status, progress, failure, refresh, install, setStatus };
}
