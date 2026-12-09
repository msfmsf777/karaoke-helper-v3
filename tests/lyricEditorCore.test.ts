import { describe, it, expect } from 'vitest';
import {
    cursorAfterStep,
    firstChangedLine,
    nextDoc,
    historyAmend,
    historyCommit,
    historyInit,
    historyRedo,
    historyUndo,
    type CursorMarks,
    type EditorDoc,
} from '../src/components/lyricEditor/editHistory';
import { applyTextByContent, dropRemovedOverrides } from '../src/components/lyricEditor/applyTextByContent';
import { formatLineTime, formatPlayTime, parseTimeInput } from '../src/components/lyricEditor/timeInput';
import { findOutOfOrder, sortLinesByTime } from '../src/components/lyricEditor/lineTiming';
import { clearSelectedTimes, clickSelection, deleteSelected, moveSelectedTo, selectThrough, shiftSelected } from '../src/components/lyricEditor/lineSelection';
import { computePeaks } from '../src/audio/waveformPeaks';
import { nearestMarked, nextMarked, reviewCounts } from '../src/components/lyricEditor/reviewQueue';

const L = (id: string, text: string, timeSeconds: number | null = null) => ({ id, text, timeSeconds });
const doc = (lines: EditorDoc['lines']): EditorDoc => ({ lines, overrides: { version: 1, lines: {} } });

describe('edit history', () => {
    it('undoes and redoes one step at a time', () => {
        const a = doc([L('1', 'a', 1)]);
        const b = doc([L('1', 'a', 2)]);
        const c = doc([L('1', 'a', 3)]);
        let h = historyCommit(historyCommit(historyInit(a), b, undefined, 0), c, undefined, 5000);
        h = historyUndo(h);
        expect(h.present).toBe(b);
        h = historyUndo(h);
        expect(h.present).toBe(a);
        expect(historyUndo(h)).toBe(h);
        h = historyRedo(h);
        expect(h.present).toBe(b);
    });

    it('merges same-key commits within 1 s, not after', () => {
        const a = doc([L('1', 'a', 1)]);
        let h = historyCommit(historyInit(a), doc([L('1', 'a', 1.05)]), 'nudge:1', 1000);
        h = historyCommit(h, doc([L('1', 'a', 1.1)]), 'nudge:1', 1500);
        expect(h.past).toHaveLength(1);
        h = historyCommit(h, doc([L('1', 'a', 1.15)]), 'nudge:1', 3000);
        expect(h.past).toHaveLength(2);
    });

    it('a new commit clears redo; amend adds no step', () => {
        const a = doc([L('1', 'a', 1)]);
        let h = historyUndo(historyCommit(historyInit(a), doc([L('1', 'a', 2)])));
        h = historyCommit(h, doc([L('1', 'b', 1)]));
        expect(h.future).toHaveLength(0);
        const amended = historyAmend(h, doc([L('1', 'c', 1)]));
        expect(amended.past).toHaveLength(h.past.length);
    });

    it('undoing or redoing a lyrics import gives back the tap cursor of that side; other steps give none', () => {
        const marks: CursorMarks = new WeakMap();
        const before = doc([L('1', 'a', 1), L('2', 'b', null)]);
        const imported = doc([L('3', 'x', 1), L('4', 'y', 2)]);
        let h = historyCommit(historyInit(before), imported);
        marks.set(imported, { before: 1, after: 2 });
        const edited = doc([L('3', 'x', 1.5), L('4', 'y', 2)]);
        h = historyCommit(h, edited);

        // Undoing a later edit back to the imported doc is not the import step.
        let leaving = h.present;
        h = historyUndo(h);
        expect(cursorAfterStep(marks, 'undo', leaving, h.present)).toBeUndefined();
        // Undoing the import: the cursor it had before.
        leaving = h.present;
        h = historyUndo(h);
        expect(h.present).toBe(before);
        expect(cursorAfterStep(marks, 'undo', leaving, h.present)).toBe(1);
        // Redoing it: where the import left the cursor.
        leaving = h.present;
        h = historyRedo(h);
        expect(cursorAfterStep(marks, 'redo', leaving, h.present)).toBe(2);
        // Redoing the later edit is not the import step either.
        leaving = h.present;
        h = historyRedo(h);
        expect(cursorAfterStep(marks, 'redo', leaving, h.present)).toBeUndefined();
    });

    it('caps history at 200 steps', () => {
        let h = historyInit(doc([]));
        for (let i = 0; i < 250; i++) h = historyCommit(h, doc([L('1', 'a', i)]));
        expect(h.past).toHaveLength(200);
    });

    it('reports the first changed line, including override changes', () => {
        const a = doc([L('1', 'a', 1), L('2', 'b', 2)]);
        expect(firstChangedLine(a, doc([L('1', 'a', 1), L('2', 'b', 3)]))).toBe(1);
        expect(firstChangedLine(a, a)).toBe(-1);
        const withOverride: EditorDoc = { lines: a.lines, overrides: { version: 1, lines: { b: { romaji: 'x', romajiCustom: true } } } };
        expect(firstChangedLine(a, withOverride)).toBe(1);
    });
});

describe('applyTextByContent', () => {
    let n = 0;
    const newId = () => `new${n++}`;
    const prev = [L('a', 'one', 1), L('b', 'two', 2), L('c', '', null), L('d', 'three', 3)];

    it('keeps times when a line is inserted above', () => {
        const { lines } = applyTextByContent(prev, 'zero\none\ntwo\n\nthree', newId);
        expect(lines.map((l) => [l.text, l.timeSeconds])).toEqual([['zero', null], ['one', 1], ['two', 2], ['', null], ['three', 3]]);
        expect(lines[1].id).toBe('a');
    });

    it('keeps the time of a line fixed in place and reports the edit', () => {
        const { lines, edited } = applyTextByContent(prev, 'one\ntwo!\n\nthree', newId);
        expect(lines.map((l) => [l.id, l.text, l.timeSeconds])).toEqual([['a', 'one', 1], ['b', 'two!', 2], ['c', '', null], ['d', 'three', 3]]);
        expect(edited).toEqual([{ from: 'two', to: 'two!' }]);
    });

    it('drops overrides only for lines that are gone', () => {
        const overrides = { version: 1 as const, lines: { two: { romaji: 'x', romajiCustom: true }, one: { romaji: 'y', romajiCustom: true } } };
        const next = applyTextByContent(prev, 'one\nthree', newId).lines;
        expect(Object.keys(dropRemovedOverrides(overrides, prev, next).lines)).toEqual(['one']);
        expect(dropRemovedOverrides(overrides, prev, prev)).toBe(overrides);
    });

    it('drops removed lines and keeps the rest', () => {
        const { lines } = applyTextByContent(prev, 'one\nthree', newId);
        expect(lines.map((l) => [l.id, l.timeSeconds])).toEqual([['a', 1], ['d', 3]]);
    });
});

describe('time input', () => {
    it('fills digits from the right', () => {
        expect(parseTimeInput('512')).toBeCloseTo(5.12);
        expect(parseTimeInput('1234')).toBeCloseTo(12.34);
        expect(parseTimeInput('12345')).toBeCloseTo(83.45);
        expect(parseTimeInput('9000')).toBeCloseTo(90);
        expect(formatLineTime(parseTimeInput('9000'))).toBe('01:30.00');
    });

    it('still accepts m:ss.xx and plain seconds', () => {
        expect(parseTimeInput('1:23.45')).toBeCloseTo(83.45);
        expect(parseTimeInput('01:05')).toBeCloseTo(65);
        expect(parseTimeInput('83.4')).toBeCloseTo(83.4);
    });

    it('rejects non-times', () => {
        for (const s of ['', 'abc', '1:2:3', '.', '-5']) expect(parseTimeInput(s)).toBeNull();
    });

    it('formats without rounding into 100 hundredths', () => {
        expect(formatLineTime(1.996)).toBe('00:02.00');
        expect(formatLineTime(null)).toBe('--:--.--');
        expect(formatPlayTime(14.4124)).toBe('00:14.412');
        expect(formatPlayTime(59.9996)).toBe('01:00.000');
    });
});

describe('line timing', () => {
    it('flags lines out of time order', () => {
        const lines = [L('a', 'a', 1), L('b', 'b', 5), L('c', 'c', null), L('d', 'd', 3), L('e', 'e', 6)];
        expect(findOutOfOrder(lines)).toEqual([null, 'laterThanBelow', null, 'earlierThanAbove', null]);
    });

    it('sorts by time, moving untimed lines with the timed line above them', () => {
        const lines = [L('h', 'h', null), L('a', 'a', 5), L('a2', 'a2', null), L('b', 'b', 1), L('c', 'c', 5)];
        expect(sortLinesByTime(lines).map((l) => l.id)).toEqual(['h', 'b', 'a', 'a2', 'c']);
    });
});

describe('multi-select', () => {
    const lines = [L('a', 'a', 1), L('b', 'b', 2), L('c', 'c', null), L('d', 'd', 4)];
    const ids = (s: Set<string>) => [...s].sort();

    it('toggles on click and adds a range on Shift+click', () => {
        let s = clickSelection(lines, new Set(), null, 'b', false);
        expect(ids(s)).toEqual(['b']);
        s = clickSelection(lines, s, 'b', 'd', true);
        expect(ids(s)).toEqual(['b', 'c', 'd']);
        expect(ids(clickSelection(lines, s, 'd', 'c', false))).toEqual(['b', 'd']);
    });

    it('selects all above or below a line', () => {
        expect(ids(selectThrough(lines, new Set(), 1, 'above'))).toEqual(['a', 'b']);
        expect(ids(selectThrough(lines, new Set(['a']), 2, 'below'))).toEqual(['a', 'c', 'd']);
    });

    it('shifts and moves selected timed lines together, keeping spacing', () => {
        const sel = new Set(['b', 'c', 'd']);
        expect(shiftSelected(lines, sel, -0.05).map((l) => l.timeSeconds)).toEqual([1, 1.95, null, 3.95]);
        expect(moveSelectedTo(lines, sel, 10).map((l) => l.timeSeconds)).toEqual([1, 10, null, 12]);
        expect(moveSelectedTo(lines, new Set(['c']), 3).map((l) => l.timeSeconds)).toEqual([1, 2, 3, 4]);
        expect(shiftSelected(lines, new Set(['a']), -5)[0].timeSeconds).toBe(0);
    });

    it('clears times or deletes only the selected lines', () => {
        const sel = new Set(['a', 'd']);
        expect(clearSelectedTimes(lines, sel).map((l) => l.timeSeconds)).toEqual([null, 2, null, null]);
        expect(deleteSelected(lines, sel).map((l) => l.id)).toEqual(['b', 'c']);
    });
});

describe('waveform peaks', () => {
    it('takes the loudest sample per bucket and normalises to 1', () => {
        const samples = new Float32Array([0, 0.2, 0, -0.4, 0, 0.1, 0, 0]);
        expect(computePeaks(samples, 4, 1)).toEqual([0.5, 1, 0.25, 0]);
        expect(computePeaks(new Float32Array(0), 4)).toEqual([]);
    });
});

describe('reviewed Smart Lyrics marks in the edit history', () => {
    it('keeps the reviewed marks through steps that leave them out', () => {
        const a: EditorDoc = { ...doc([L('1', 'a', 1), L('2', 'b', 2)]), resolved: ['2'] };
        const b = nextDoc((d) => ({ lines: [L('1', 'x', 1), ...d.lines.slice(1)], overrides: d.overrides }), a);
        expect(b.resolved).toEqual(['2']);
        expect(nextDoc((d) => ({ ...d, resolved: [] }), a).resolved).toEqual([]);
        expect(nextDoc((d) => d, a)).toBe(a);
    });

    it('reports a reviewed mark as the changed line', () => {
        const a = doc([L('1', 'a', 1), L('2', 'b', 2)]);
        expect(firstChangedLine(a, { ...a, resolved: ['2'] })).toBe(1);
        expect(firstChangedLine({ ...a, resolved: ['2'] }, a)).toBe(1);
        expect(firstChangedLine({ ...a, resolved: ['2'] }, { ...a, resolved: ['2'] })).toBe(-1);
    });
});

describe('review queue', () => {
    const marked = [2, 5, 9];
    it('counts the marked lines above and below a line or a range of lines', () => {
        expect(reviewCounts(marked, 5)).toEqual({ above: 1, below: 1 });
        expect(reviewCounts(marked, 3, 9)).toEqual({ above: 1, below: 0 });
        expect(reviewCounts(marked, -1)).toEqual({ above: 0, below: 3 });
        expect(reviewCounts(marked, 12)).toEqual({ above: 3, below: 0 });
        expect(reviewCounts([], 3)).toEqual({ above: 0, below: 0 });
    });

    it('finds the nearest marked line each way, without wrapping', () => {
        expect(nearestMarked(marked, 5, 1)).toBe(9);
        expect(nearestMarked(marked, 5, -1)).toBe(2);
        expect(nearestMarked(marked, 9, 1)).toBe(-1);
        expect(nearestMarked(marked, 2, -1)).toBe(-1);
    });

    it('steps to the next marked line, wrapping around', () => {
        expect(nextMarked(marked, 5)).toBe(9);
        expect(nextMarked(marked, 9)).toBe(2);
        expect(nextMarked(marked, 2, -1)).toBe(9);
        expect(nextMarked([4], 4)).toBe(4);
        expect(nextMarked([], 0)).toBe(-1);
    });
});
