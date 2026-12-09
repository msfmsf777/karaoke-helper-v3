import { useCallback, useRef, useState } from 'react';
import type { EditableLyricLine } from '../../library/lyrics';
import type { SongPronunciationOverrides } from '../../../shared/songTypes';

/** Everything an undo step restores: the lines and the pronunciation overrides. */
export interface EditorDoc {
    lines: EditableLyricLine[];
    overrides: SongPronunciationOverrides;
    /** Line ids whose Smart Lyrics mark was reviewed since the last save. A step that leaves it out keeps the previous list. */
    resolved?: string[];
}

export interface History<T> {
    past: T[];
    present: T;
    future: T[];
    lastKey: string | null;
    lastAt: number;
}

const CAP = 200;
const MERGE_MS = 1000;

export const historyInit = <T,>(present: T): History<T> => ({ past: [], present, future: [], lastKey: null, lastAt: 0 });

/** Add a step. Consecutive commits with the same mergeKey within 1 s replace the present instead (repeated nudges). */
export function historyCommit<T>(h: History<T>, next: T, mergeKey?: string, now = Date.now()): History<T> {
    if (next === h.present) return h;
    const merge = Boolean(mergeKey) && h.lastKey === mergeKey && now - h.lastAt < MERGE_MS && h.past.length > 0;
    return {
        past: merge ? h.past : [...h.past, h.present].slice(-CAP),
        present: next,
        future: [],
        lastKey: mergeKey ?? null,
        lastAt: now,
    };
}

/** Change the present without adding a step (follow-up fixes such as saved-file normalisation). */
export const historyAmend = <T,>(h: History<T>, next: T): History<T> => (next === h.present ? h : { ...h, present: next });

export function historyUndo<T>(h: History<T>): History<T> {
    if (!h.past.length) return h;
    return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
}

export function historyRedo<T>(h: History<T>): History<T> {
    if (!h.future.length) return h;
    return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), lastKey: null, lastAt: 0 };
}

/** First line index that differs between two docs (text, time, or its pronunciation override), or -1. */
export function firstChangedLine(a: EditorDoc, b: EditorDoc): number {
    const n = Math.max(a.lines.length, b.lines.length);
    for (let i = 0; i < n; i++) {
        const x = a.lines[i];
        const y = b.lines[i];
        if (!x || !y || x.id !== y.id || x.text !== y.text || x.timeSeconds !== y.timeSeconds) return i;
        const key = x.text.trim();
        if (key && JSON.stringify(a.overrides.lines[key] ?? null) !== JSON.stringify(b.overrides.lines[key] ?? null)) return i;
    }
    const ra = a.resolved ?? [];
    const rb = b.resolved ?? [];
    const reviewed = new Set([...ra.filter((id) => !rb.includes(id)), ...rb.filter((id) => !ra.includes(id))]);
    return reviewed.size ? b.lines.findIndex((l) => reviewed.has(l.id)) : -1;
}

/** Tap cursor on each side of a step that moves it (a lyrics import), keyed by the doc that step produced. */
export type CursorMarks = WeakMap<EditorDoc, { before: number; after: number }>;

/**
 * Where the tap cursor goes after an undo or redo, when that step was a marked one: undo leaves the marked doc
 * (back to `before`), redo arrives at it (back to `after`). Undefined for any other step.
 */
export function cursorAfterStep(marks: CursorMarks, direction: 'undo' | 'redo', leaving: EditorDoc, arriving: EditorDoc): number | undefined {
    const mark = direction === 'undo' ? marks.get(leaving) : marks.get(arriving);
    return mark && (direction === 'undo' ? mark.before : mark.after);
}

type Update = EditorDoc | ((doc: EditorDoc) => EditorDoc);
/** The doc an update produces; a doc without `resolved` keeps the reviewed marks of the one before. */
export const nextDoc = (u: Update, doc: EditorDoc) => {
    const next = typeof u === 'function' ? u(doc) : u;
    return next === doc || next.resolved !== undefined || doc.resolved === undefined ? next : { ...next, resolved: doc.resolved };
};

/** Undo history for the Lyric Editor. Mutators apply in call order, so several in one handler compose. */
export function useEditHistory(initial: EditorDoc) {
    const ref = useRef<History<EditorDoc>>(historyInit(initial));
    const [history, setHistory] = useState(ref.current);
    const set = useCallback((next: History<EditorDoc>) => {
        ref.current = next;
        setHistory(next);
    }, []);

    const commit = useCallback((u: Update, mergeKey?: string) => set(historyCommit(ref.current, nextDoc(u, ref.current.present), mergeKey)), [set]);
    const amend = useCallback((u: Update) => set(historyAmend(ref.current, nextDoc(u, ref.current.present))), [set]);
    const reset = useCallback((doc: EditorDoc) => set(historyInit(doc)), [set]);
    /** Returns the first changed line index, or null when there was nothing to undo/redo. */
    const step = useCallback((fn: (h: History<EditorDoc>) => History<EditorDoc>) => {
        const before = ref.current;
        const after = fn(before);
        if (after === before) return null;
        set(after);
        return firstChangedLine(before.present, after.present);
    }, [set]);
    const undo = useCallback(() => step(historyUndo), [step]);
    const redo = useCallback(() => step(historyRedo), [step]);
    /** The present doc right now (also inside a handler, after a commit). */
    const getDoc = useCallback(() => ref.current.present, []);

    return {
        doc: history.present,
        getDoc,
        commit,
        amend,
        reset,
        undo,
        redo,
        canUndo: history.past.length > 0,
        canRedo: history.future.length > 0,
    };
}
