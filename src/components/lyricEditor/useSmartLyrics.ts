import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import type { EditableLyricLine } from '../../../shared/lyrics';
import type { SongMeta } from '../../../shared/songTypes';
import type { LyricsAlignJob, LyricsAlignMode, LyricsAlignSidecar } from '../../../shared/lyricsAlignTypes';
import { applyAuto, applyFix, hitsFromSidecar, lyricsHash, marksFromSidecar, marksToSidecar, type AlignMark } from '../../../shared/lyricsAlign';
import { isLyricsAlignActive, useLyricsAlignJobs } from '../../hooks/useLyricsAlignJobs';
import type { EditorNotice } from './NoticeBanner';

/** A mark stays while the line keeps the time it had when marked; changing that time clears it. */
export type SmartMark = AlignMark & { at: number | null };

interface Options {
    song: SongMeta | null;
    lines: EditableLyricLine[];
    dirty: boolean;
    /** Saves the editor (AI timing reads the saved lyrics). */
    save: () => Promise<boolean>;
    /** Replaces the lines in one undo step. */
    applyLines: (next: EditableLyricLine[]) => void;
    t: TFunction;
}

export const alignErrorKey = (error?: string) => {
    if (error === 'not-separated') return 'tasks.lyricsAlign.errors.notSeparated';
    if (error === 'song-missing') return 'tasks.lyricsAlign.errors.songMissing';
    if (error === 'no_lyrics') return 'tasks.lyricsAlign.errors.noLyrics';
    if (error === 'too_short') return 'tasks.lyricsAlign.errors.tooShort';
    if (error?.startsWith('setup-')) return 'tasks.lyricsAlign.errors.setup';
    return 'tasks.lyricsAlign.errors.failed';
};

const withAt = (lines: EditableLyricLine[], marks: Record<string, AlignMark>): Record<string, SmartMark> => {
    const out: Record<string, SmartMark> = {};
    for (const l of lines) if (marks[l.id]) out[l.id] = { ...marks[l.id], at: l.timeSeconds };
    return out;
};

/** Smart Lyrics in the Lyric Editor: runs the background aligner for the open song and applies its result. */
export function useSmartLyrics({ song, lines, dirty, save, applyLines, t }: Options) {
    const api = window.khelper?.lyricsAlign;
    const songId = song?.id ?? null;
    const jobs = useLyricsAlignJobs();
    const job: LyricsAlignJob | undefined = jobs.find((j) => j.songId === songId && isLyricsAlignActive(j));
    const [marks, setMarks] = useState<Record<string, SmartMark>>({});
    const [notice, setNotice] = useState<EditorNotice | null>(null);
    const [prompt, setPrompt] = useState<{ bytes: number; mode: LyricsAlignMode } | null>(null);
    const requestedRef = useRef<{ jobId: string; mode: LyricsAlignMode } | null>(null);
    const handledRef = useRef(new Set<string>());
    const songIdRef = useRef(songId);
    songIdRef.current = songId;
    const linesRef = useRef(lines);
    linesRef.current = lines;
    const noticeIdRef = useRef(0);

    const show = useCallback((message: string, tone: EditorNotice['tone'] = 'info', action?: { label: string; run: () => void }) => {
        setNotice({ id: `smart-${++noticeIdRef.current}`, message, tone, actionLabel: action?.label, onAction: action?.run });
    }, []);

    // The open song is never written by a background run.
    useEffect(() => {
        void api?.setEditorSong(songId);
        return () => { void api?.setEditorSong(null); };
    }, [api, songId]);

    const visibleMarks = useMemo(() => {
        const out: Record<string, SmartMark> = {};
        for (const l of lines) {
            const m = marks[l.id];
            if (m && m.at === l.timeSeconds) out[l.id] = m;
        }
        return out;
    }, [lines, marks]);

    const apply = useCallback((sidecar: LyricsAlignSidecar, mode: LyricsAlignMode, gatePass: boolean) => {
        const current = linesRef.current;
        const hits = hitsFromSidecar(current, sidecar);
        setNotice(null);
        if (mode === 'fix') {
            const { state, fit, suggestions } = applyFix(current, hits);
            applyLines(state.lines);
            setMarks(withAt(state.lines, state.marks));
            const offset = fit ? Math.round(fit.b * 100) / 100 : 0;
            show(fit && Math.abs(offset) >= 0.05
                ? t('lyrics.editor.smartLyrics.appliedFix', { offset: offset > 0 ? `+${offset}` : `${offset}`, n: suggestions })
                : t('lyrics.editor.smartLyrics.appliedFixNoShift', { n: suggestions }));
            return;
        }
        const state = applyAuto(current, hits, gatePass);
        applyLines(state.lines);
        setMarks(withAt(state.lines, state.marks));
        const n = Object.keys(state.marks).length;
        show(n ? t('lyrics.editor.smartLyrics.appliedAuto', { n }) : t('lyrics.editor.smartLyrics.appliedAutoAll'));
    }, [applyLines, show, t]);

    const defaultMode = useCallback((): LyricsAlignMode => (linesRef.current.some((l) => l.timeSeconds !== null) ? 'fix' : 'auto'), []);

    /** A finished run the user did not just ask for here: offer it instead of applying it. */
    const offer = useCallback((sidecar: LyricsAlignSidecar, mode: LyricsAlignMode = defaultMode()) => {
        if (!sidecar.lyricsMatch) {
            show(t('lyrics.editor.smartLyrics.mismatch'), 'warning', { label: t('lyrics.editor.smartLyrics.timeAnyway'), run: () => apply(sidecar, mode, false) });
        } else {
            show(t('lyrics.editor.smartLyrics.resultReady'), 'warning', { label: t('lyrics.editor.smartLyrics.applyResult'), run: () => apply(sidecar, mode, true) });
        }
    }, [apply, defaultMode, show, t]);

    /** Called after the editor loaded a song: restores saved marks, or offers a result that was never applied. */
    const loadForSong = useCallback(async (id: string, loaded: EditableLyricLine[]) => {
        setMarks({});
        setNotice(null);
        setPrompt(null);
        requestedRef.current = null;
        const sidecar = await api?.readSidecar(id);
        if (!sidecar || songIdRef.current !== id) return;
        if (sidecar.marks) {
            setMarks(withAt(loaded, marksFromSidecar(loaded, sidecar.marks)));
            return;
        }
        if (sidecar.lyricsHash === lyricsHash(loaded.map((l) => l.text))) offer(sidecar);
    }, [api, offer]);

    // Finished runs for the open song.
    useEffect(() => {
        for (const j of jobs) {
            if (j.songId !== songIdRef.current || handledRef.current.has(j.id) || isLyricsAlignActive(j)) continue;
            const requested = requestedRef.current?.jobId === j.id ? requestedRef.current : null;
            if (!requested && j.status !== 'done') continue;
            handledRef.current.add(j.id);
            if (requested) requestedRef.current = null;
            if (j.status === 'failed') {
                show(t('lyrics.editor.smartLyrics.failed', { error: t(alignErrorKey(j.error)) }), 'warning');
                continue;
            }
            if (j.status !== 'done') continue;
            void api?.dismiss(j.id);
            if (j.outcome === 'needs-lyrics') {
                show(t('tasks.lyricsAlign.errors.noLyrics'), 'warning');
                continue;
            }
            void api?.readSidecar(j.songId).then((sidecar) => {
                if (!sidecar || songIdRef.current !== j.songId) return;
                if (!requested) offer(sidecar, j.mode);
                else if (!sidecar.lyricsMatch) offer(sidecar, requested.mode);
                else apply(sidecar, requested.mode, true);
            });
        }
    }, [jobs, api, apply, offer, show, t]);

    const start = useCallback(async (mode: LyricsAlignMode) => {
        if (!songIdRef.current) return;
        if (dirty && !(await save())) return;
        const queued = await api?.queue(songIdRef.current, mode);
        if (queued) {
            handledRef.current.delete(queued.id);
            requestedRef.current = { jobId: queued.id, mode };
        }
    }, [api, dirty, save]);

    /** AI timing (asks before the first-use download). */
    const run = useCallback(async (mode: LyricsAlignMode) => {
        const status = await api?.getSetupStatus();
        if (status?.state === 'not-installed') {
            setPrompt({ bytes: status.bytes, mode });
            return;
        }
        await start(mode);
    }, [api, start]);

    const confirmPrompt = useCallback(() => {
        const p = prompt;
        setPrompt(null);
        if (p) void start(p.mode);
    }, [prompt, start]);

    const resolveMark = useCallback((id: string) => {
        setMarks((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }, []);

    /** After a save: keeps the remaining marks with the song. */
    const saveMarks = useCallback((saved: EditableLyricLine[]) => {
        if (!songIdRef.current) return;
        const remaining: Record<string, AlignMark> = {};
        for (const l of saved) {
            const m = marks[l.id];
            if (m && m.at === l.timeSeconds) remaining[l.id] = { kind: m.kind, ai: m.ai };
        }
        void api?.saveMarks(songIdRef.current, marksToSidecar({ lines: saved, marks: remaining }));
    }, [api, marks]);

    return {
        job,
        marks: visibleMarks,
        toCheck: Object.keys(visibleMarks).length,
        notice,
        closeNotice: () => setNotice(null),
        show,
        prompt,
        confirmPrompt,
        cancelPrompt: () => setPrompt(null),
        run,
        loadForSong,
        resolveMark,
        saveMarks,
    };
}
