import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import type { EditableLyricLine } from '../../../shared/lyrics';
import type { SongMeta } from '../../../shared/songTypes';
import type { LyricsAlignJob, LyricsAlignMode, LyricsAlignOptions, LyricsAlignSidecar } from '../../../shared/lyricsAlignTypes';
import {
    applyAuto, applyFix, hitsFromSidecar, linesFromFound, lyricsHash, marksFromSidecar, marksToSidecar, recommendedTimingMode, type AlignMark,
} from '../../../shared/lyricsAlign';
import { isLyricsAlignActive, useLyricsAlignJobs } from '../../hooks/useLyricsAlignJobs';
import type { EditorNotice } from './NoticeBanner';

/** A mark stays while the line keeps the time it had when marked; changing that time clears it. */
export type SmartMark = AlignMark & { at: number | null };

interface Options {
    song: SongMeta | null;
    lines: EditableLyricLine[];
    /** Line ids whose mark was reviewed since the last save (kept in the undo history). */
    resolved: string[];
    dirty: boolean;
    /** Saves the editor (AI timing reads the saved lyrics). */
    save: () => Promise<boolean>;
    /** Replaces the lines in one undo step. */
    applyLines: (next: EditableLyricLine[]) => void;
    /** Imports lyrics found online like a picked search result (one undo step). */
    importLyrics: (content: string, type: 'lrc' | 'txt') => void;
    /** Opens the lyrics search results. */
    openSearch: () => void;
    t: TFunction;
}

export const alignErrorKey = (error?: string) => {
    if (error === 'not-separated') return 'tasks.lyricsAlign.errors.notSeparated';
    if (error === 'song-missing') return 'tasks.lyricsAlign.errors.songMissing';
    if (error === 'no_lyrics') return 'tasks.lyricsAlign.errors.noLyrics';
    if (error === 'too_short') return 'tasks.lyricsAlign.errors.tooShort';
    if (error === 'separation-failed') return 'tasks.lyricsAlign.errors.separationFailed';
    if (error?.startsWith('setup-')) return 'tasks.lyricsAlign.errors.setup';
    return 'tasks.lyricsAlign.errors.failed';
};

const withAt = (lines: EditableLyricLine[], marks: Record<string, AlignMark>): Record<string, SmartMark> => {
    const out: Record<string, SmartMark> = {};
    for (const l of lines) if (marks[l.id]) out[l.id] = { ...marks[l.id], at: l.timeSeconds };
    return out;
};

/** Smart Lyrics in the Lyric Editor: runs the background aligner for the open song and applies its result. */
export function useSmartLyrics({ song, lines, resolved, dirty, save, applyLines, importLyrics, openSearch, t }: Options) {
    const api = window.khelper?.lyricsAlign;
    const songId = song?.id ?? null;
    const jobs = useLyricsAlignJobs();
    const job: LyricsAlignJob | undefined = jobs.find((j) => j.songId === songId && isLyricsAlignActive(j));
    const [marks, setMarks] = useState<Record<string, SmartMark>>({});
    const [notice, setNotice] = useState<EditorNotice | null>(null);
    const [prompt, setPrompt] = useState<{ bytes: number; mode: LyricsAlignMode; options?: LyricsAlignOptions } | null>(null);
    /** Find & sync paused for a pick: the picked result continues the remaining steps. */
    const pendingPickRef = useRef<LyricsAlignOptions | null>(null);
    const [continueAfterPick, setContinueAfterPick] = useState(false);
    const jobsRef = useRef(jobs);
    jobsRef.current = jobs;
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
            if (m && m.at === l.timeSeconds && !resolved.includes(l.id)) out[l.id] = m;
        }
        return out;
    }, [lines, marks, resolved]);

    const apply = useCallback((sidecar: LyricsAlignSidecar, requestedMode: LyricsAlignMode, gatePass: boolean) => {
        // Find & sync: the found lyrics replace the lines, timed, in the same undo step.
        const current = sidecar.replacement ? linesFromFound(sidecar.replacement) : linesRef.current;
        const mode = sidecar.replacement ? (sidecar.replacement.synced ? 'fix' : 'auto') : requestedMode;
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

    const defaultMode = useCallback((): LyricsAlignMode => recommendedTimingMode(linesRef.current), []);

    /** A finished run the user did not just ask for here: offer it instead of applying it. */
    const offer = useCallback((sidecar: LyricsAlignSidecar, mode: LyricsAlignMode = defaultMode()) => {
        if (!sidecar.lyricsMatch) {
            show(t('lyrics.editor.smartLyrics.mismatch'), 'warning', { label: t('lyrics.editor.smartLyrics.timeAnyway'), run: () => apply(sidecar, mode, false) });
        } else {
            show(t(sidecar.replacement ? 'lyrics.editor.smartLyrics.replacementReady' : 'lyrics.editor.smartLyrics.resultReady'), 'warning',
                { label: t('lyrics.editor.smartLyrics.applyResult'), run: () => apply(sidecar, mode, true) });
        }
    }, [apply, defaultMode, show, t]);

    /** No best match: the results open; for Find & sync, the picked one continues the task. */
    const needsPick = useCallback((j: LyricsAlignJob) => {
        pendingPickRef.current = j.find === 'sync' ? { quality: j.quality } : null;
        show(t('lyrics.editor.smartLyrics.pickResult'), 'warning');
        openSearch();
    }, [openSearch, show, t]);

    /** Called after the editor loaded a song: restores saved marks, or offers a result that was never applied. */
    const loadForSong = useCallback(async (id: string, loaded: EditableLyricLine[]) => {
        setMarks({});
        setNotice(null);
        setPrompt(null);
        requestedRef.current = null;
        pendingPickRef.current = null;
        const paused = jobsRef.current.find((j) => j.songId === id && j.status === 'done' && j.outcome === 'needs-lyrics' && j.find);
        if (paused) {
            needsPick(paused);
            return;
        }
        const sidecar = await api?.readSidecar(id);
        if (!sidecar || songIdRef.current !== id) return;
        if (sidecar.marks) {
            setMarks(withAt(loaded, marksFromSidecar(loaded, sidecar.marks)));
            return;
        }
        if (sidecar.replacement || sidecar.lyricsHash === lyricsHash(loaded.map((l) => l.text))) offer(sidecar);
    }, [api, offer, needsPick]);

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
            if (j.outcome === 'needs-lyrics' && j.find) {
                needsPick(j); // the task stays until a result is picked
                continue;
            }
            void api?.dismiss(j.id);
            if (j.outcome === 'needs-lyrics') {
                show(t('tasks.lyricsAlign.errors.noLyrics'), 'warning');
                continue;
            }
            if (j.find === 'only') {
                const found = j.found;
                if (found) {
                    show(t('lyrics.editor.smartLyrics.lyricsFound'), 'warning',
                        { label: t('lyrics.editor.smartLyrics.applyResult'), run: () => importLyrics(found.content, found.synced ? 'lrc' : 'txt') });
                }
                continue;
            }
            void api?.readSidecar(j.songId).then((sidecar) => {
                if (!sidecar || songIdRef.current !== j.songId) return;
                if (!requested) offer(sidecar, j.mode);
                else if (!sidecar.lyricsMatch) offer(sidecar, requested.mode);
                else apply(sidecar, requested.mode, true);
            });
        }
    }, [jobs, songId, api, apply, offer, needsPick, importLyrics, show, t]);

    const start = useCallback(async (mode: LyricsAlignMode, options?: LyricsAlignOptions) => {
        if (!songIdRef.current) return;
        if (dirty && !(await save())) return;
        const queued = await api?.queue(songIdRef.current, mode, options);
        if (queued) {
            handledRef.current.delete(queued.id);
            requestedRef.current = { jobId: queued.id, mode };
        }
    }, [api, dirty, save]);

    /** Starts a Smart Lyrics task (asks before the first-use model download). */
    const run = useCallback(async (mode: LyricsAlignMode, options?: LyricsAlignOptions) => {
        const status = await api?.getSetupStatus();
        if (status?.state === 'not-installed') {
            setPrompt({ bytes: status.bytes, mode, options });
            return;
        }
        await start(mode, options);
    }, [api, start]);

    const confirmPrompt = useCallback(() => {
        const p = prompt;
        setPrompt(null);
        if (p) void start(p.mode, p.options);
    }, [prompt, start]);

    /** A search result was imported: a paused Find & sync continues once the editor has the new lines. */
    const picked = useCallback(() => {
        if (pendingPickRef.current) setContinueAfterPick(true);
    }, []);
    useEffect(() => {
        // Waits for the editor to see the import as unsaved: the task reads the saved lyrics, so it saves first.
        if (!continueAfterPick || !dirty) return;
        setContinueAfterPick(false);
        const options = pendingPickRef.current;
        pendingPickRef.current = null;
        if (options) void run(defaultMode(), options);
    }, [continueAfterPick, dirty, run, defaultMode]);

    /** After a save: keeps the remaining marks with the song (and drops the reviewed ones here too). */
    const saveMarks = useCallback((saved: EditableLyricLine[]) => {
        if (!songIdRef.current) return;
        const remaining: Record<string, AlignMark> = {};
        for (const l of saved) {
            const m = marks[l.id];
            if (m && m.at === l.timeSeconds && !resolved.includes(l.id)) remaining[l.id] = { kind: m.kind, ai: m.ai };
        }
        setMarks((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !resolved.includes(id))));
        void api?.saveMarks(songIdRef.current, marksToSidecar({ lines: saved, marks: remaining }));
    }, [api, marks, resolved]);

    return {
        job,
        marks: visibleMarks,
        notice,
        closeNotice: () => setNotice(null),
        show,
        prompt,
        confirmPrompt,
        cancelPrompt: () => setPrompt(null),
        run,
        picked,
        loadForSong,
        saveMarks,
    };
}
