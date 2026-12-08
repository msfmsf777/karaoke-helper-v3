import { describe, expect, it } from 'vitest';
import {
    applyAuto, applyFix, fitTiming, hitsFromSidecar, lcsPairs, linesFromFound, lyricsHash, marksFromSidecar, marksToSidecar,
    recommendedTimingMode, spreadUntimed,
    type AlignHit, type AlignLine,
} from '../shared/lyricsAlign';

const lines = (texts: string[], times: Array<number | null> = []): AlignLine[] =>
    texts.map((text, i) => ({ id: `l${i}`, text, timeSeconds: times[i] ?? null }));

describe('lyricsHash', () => {
    it('ignores spacing, punctuation, case and empty lines', () => {
        expect(lyricsHash(['Hello, World!', '', 'two'])).toBe(lyricsHash(['hello world', 'TWO']));
    });
    it('changes when a word changes', () => {
        expect(lyricsHash(['hello world'])).not.toBe(lyricsHash(['hello word']));
    });
});

describe('lcsPairs', () => {
    it('matches the longest common run in order', () => {
        expect(lcsPairs(['a', 'b', 'c', 'd'], ['a', 'c', 'x', 'd'])).toEqual([[0, 0], [2, 1], [3, 3]]);
    });
});

describe('spreadUntimed', () => {
    it('fills gaps evenly between neighbours and extends the ends', () => {
        expect(spreadUntimed([null, 10, null, null, 16, null])).toEqual([7.5, 10, 12, 14, 16, 18.5]);
    });
});

describe('applyAuto', () => {
    const hits: AlignHit[] = [
        { start: 1, label: 'strong' }, { start: 3, label: 'approx' }, { start: 5, label: 'blank' }, { start: 7, label: 'strong' },
    ];
    it('times every sung line, marks unsure lines and estimates blank ones', () => {
        const state = applyAuto(lines(['a', 'b', 'c', 'd', '']), [...hits, null], true);
        expect(state.lines.map((l) => l.timeSeconds)).toEqual([1, 3, 5, 7, null]);
        expect(state.marks).toEqual({ l1: { kind: 'check', ai: 3 }, l2: { kind: 'needs', ai: null } });
    });
    it('marks every placed line to check when the lyrics may not match', () => {
        const state = applyAuto(lines(['a', 'b', 'c', 'd']), hits, false);
        expect(Object.values(state.marks).map((m) => m.kind)).toEqual(['check', 'check', 'check', 'check']);
    });
});

describe('fitTiming and applyFix', () => {
    it('finds a constant offset', () => {
        const fit = fitTiming([[10, 12], [20, 22], [30, 32], [40, 47]]);
        expect(fit?.a).toBe(1);
        expect(fit?.b).toBeCloseTo(2);
        expect(fit?.n).toBe(3);
    });
    it('shifts the user timing, fills untimed lines and suggests far-off lines', () => {
        const mine = lines(['a', 'b', 'c', 'd', 'e'], [10, 20, 30, 40, null]);
        const hits: AlignHit[] = [
            { start: 12, label: 'strong' }, { start: 22, label: 'strong' }, { start: 32, label: 'strong' },
            { start: 47, label: 'approx' }, { start: 50, label: 'strong' },
        ];
        const { state, suggestions } = applyFix(mine, hits);
        expect(state.lines.map((l) => l.timeSeconds)).toEqual([12, 22, 32, 42, 50]);
        expect(suggestions).toBe(1);
        expect(state.marks.l3).toEqual({ kind: 'suggest', ai: 47 });
    });
});

describe('sidecar helpers', () => {
    it('maps a saved run onto edited lines by text', () => {
        const hits = hitsFromSidecar(lines(['One', 'new line', 'Two']), {
            lines: [{ text: 'one', start: 1, end: 2, label: 'strong' }, { text: 'two', start: 3, end: 4, label: 'approx' }],
        });
        expect(hits).toEqual([{ start: 1, label: 'strong' }, null, { start: 3, label: 'approx' }]);
    });
    it('round-trips marks by index and text', () => {
        const state = { lines: lines(['a', 'b']), marks: { l1: { kind: 'check' as const, ai: 2 } } };
        const saved = marksToSidecar(state);
        expect(saved).toEqual([{ index: 1, text: 'b', kind: 'check', ai: 2 }]);
        expect(marksFromSidecar(lines(['x', 'a', 'b']), saved)).toEqual({ l2: { kind: 'check', ai: 2 } });
    });
});

describe('recommendedTimingMode', () => {
    it('times every line when the sung lines have no or few times', () => {
        expect(recommendedTimingMode(lines(['a', 'b', 'c']))).toBe('auto');
        expect(recommendedTimingMode(lines(['a', 'b', 'c', 'd', 'e'], [1, 2]))).toBe('auto');
        expect(recommendedTimingMode(lines(['a', 'b'], [1]))).toBe('auto'); // refining needs two timed lines
    });
    it('refines the timing once half the sung lines (at least two) are timed', () => {
        expect(recommendedTimingMode(lines(['a', 'b', 'c', 'd'], [1, 2]))).toBe('fix');
        expect(recommendedTimingMode(lines(['a', '', 'b', ''], [1, 2, 3, 4]))).toBe('fix');
    });
});

describe('linesFromFound', () => {
    it('reads a synced result as timed lines and a plain one as text', () => {
        const synced = linesFromFound({ content: '[00:01.00]one\n[00:02.50]two', synced: true });
        expect(synced.map((l) => [l.text, l.timeSeconds])).toEqual([['one', 1], ['two', 2.5]]);
        const plain = linesFromFound({ content: 'one\ntwo\n\n', synced: false });
        expect(plain.map((l) => [l.text, l.timeSeconds])).toEqual([['one', null], ['two', null]]);
    });
});
