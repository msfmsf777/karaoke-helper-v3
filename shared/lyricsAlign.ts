// Lyrics auto-align (Smart Lyrics, Beta): pure helpers shared by the background job and the Lyric Editor.
import { linesFromRawText, parseLrc, type EditableLyricLine } from './lyrics';
import type { FoundLyrics, LyricsAlignLabel, LyricsAlignMode, LyricsAlignSidecar } from './lyricsAlignTypes';

/** The Lyric Editor line shape (timeSeconds on the trim clock, null when untimed). */
export type AlignLine = EditableLyricLine;

/** check = placed but not sure (≈); needs = not placed (the time is an estimate between neighbours);
 *  suggest = Fix my timing: the aligner hears this line somewhere else than the user's time. */
export interface AlignMark {
    kind: 'check' | 'needs' | 'suggest';
    ai: number | null;
}

export interface AlignState {
    lines: AlignLine[];
    marks: Record<string, AlignMark>;
}

/** The aligner's answer for one editor line. */
export interface AlignHit {
    start: number | null;
    label: LyricsAlignLabel | null;
}

/** Editor lines from a lyrics search result. */
export const linesFromFound = (found: FoundLyrics): EditableLyricLine[] =>
    (found.synced ? parseLrc(found.content) : linesFromRawText(found.content.replace(/\n+$/, '')));

/** The timing action Smart Lyrics suggests: refine the user's timing once half the sung lines (at least two) have
 *  times, otherwise time every line. */
export function recommendedTimingMode(lines: Array<Pick<EditableLyricLine, 'text' | 'timeSeconds'>>): LyricsAlignMode {
    const sung = lines.filter((l) => l.text.trim());
    const timed = sung.filter((l) => l.timeSeconds !== null).length;
    return timed >= 2 && timed * 2 >= sung.length ? 'fix' : 'auto';
}

export const normLyric = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

/** Identifies the lyric text a run used; ignores spacing, punctuation and case. */
export function lyricsHash(texts: string[]): string {
    const key = texts.map(normLyric).filter(Boolean).join('|');
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < key.length; i++) {
        const c = key.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}:${key.length}`;
}

/** Longest common subsequence of two string lists; returns matched index pairs. */
export function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
    const n = a.length;
    const m = b.length;
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }
    const out: Array<[number, number]> = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (a[i] === b[j]) { out.push([i, j]); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
        else j++;
    }
    return out;
}

/** Maps a saved run onto the editor's lines by text (the user may have edited lines since). */
export function hitsFromSidecar(lines: AlignLine[], sidecar: Pick<LyricsAlignSidecar, 'lines'>): Array<AlignHit | null> {
    const mine = lines.map((l, i) => normLyric(l.text) || `\u0000${i}`);
    const theirs = sidecar.lines.map((l) => normLyric(l.text));
    const hits: Array<AlignHit | null> = lines.map(() => null);
    for (const [i, j] of lcsPairs(mine, theirs)) {
        const row = sidecar.lines[j];
        hits[i] = { start: row.start, label: row.label };
    }
    return hits;
}

const round = (x: number) => Math.round(x * 100) / 100;

/** Fills untimed lines with estimates spread evenly between their timed neighbours (order kept, LRC complete). */
export function spreadUntimed(times: Array<number | null>): number[] {
    const out = times.slice();
    const n = out.length;
    let i = 0;
    while (i < n) {
        if (out[i] !== null) { i++; continue; }
        let j = i;
        while (j < n && out[j] === null) j++;
        const prev = i > 0 ? (out[i - 1] as number) : null;
        const next = j < n ? (out[j] as number) : null;
        const k = j - i;
        for (let q = 0; q < k; q++) {
            if (prev !== null && next !== null) out[i + q] = prev + ((next - prev) * (q + 1)) / (k + 1);
            else if (prev !== null) out[i + q] = prev + 2.5 * (q + 1);
            else if (next !== null) out[i + q] = Math.max(0, next - 2.5 * (k - q));
            else out[i + q] = 2.5 * q;
        }
        i = j;
    }
    return out.map((x) => round(x as number));
}

/** AI timing for every line (also Re-time everything): aligner times replace all times.
 *  Without the wrong-song gate nothing counts as sure, so every placed line is marked to check. */
export function applyAuto(lines: AlignLine[], hits: Array<AlignHit | null>, gatePass: boolean): AlignState {
    const times: Array<number | null> = [];
    const kinds: Array<AlignMark['kind'] | null> = [];
    lines.forEach((l, i) => {
        const h = hits[i];
        if (!l.text.trim()) { times.push(null); kinds.push(null); return; }
        if (h && h.start !== null && (h.label !== 'blank' || !gatePass)) {
            times.push(round(h.start));
            kinds.push(h.label === 'strong' && gatePass ? null : 'check');
        } else {
            times.push(null);
            kinds.push('needs');
        }
    });
    const sung = lines.map((l, i) => (l.text.trim() ? i : -1)).filter((i) => i >= 0);
    const filled = spreadUntimed(sung.map((i) => times[i]));
    const out = lines.map((l) => ({ ...l }));
    const marks: Record<string, AlignMark> = {};
    sung.forEach((i, k) => {
        out[i].timeSeconds = filled[k];
        const kind = kinds[i];
        if (kind) marks[out[i].id] = { kind, ai: times[i] };
    });
    return { lines: out, marks };
}

export interface TimingFit {
    a: number;
    b: number;
    n: number;
}

/** Robust offset (+ small stretch) fit from the user's times to the aligner's sure times. */
export function fitTiming(pairs: Array<[number, number]>): TimingFit | null {
    if (pairs.length < 3) return null;
    const med = (xs: number[]) => { const s = xs.slice().sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
    const off = med(pairs.map(([u, x]) => x - u));
    let a = 1;
    let b = off;
    let keep = pairs.filter(([u, x]) => Math.abs(x - u - off) < 1.0);
    for (let it = 0; it < 3 && keep.length >= 3; it++) {
        const n = keep.length;
        const mu = keep.reduce((s, [u]) => s + u, 0) / n;
        const mx = keep.reduce((s, [, x]) => s + x, 0) / n;
        const vu = keep.reduce((s, [u]) => s + (u - mu) ** 2, 0);
        const cov = keep.reduce((s, [u, x]) => s + (u - mu) * (x - mx), 0);
        a = vu > 1e-6 ? cov / vu : 1;
        if (a < 0.97 || a > 1.03) a = 1; // an implausible stretch: offset only
        b = mx - a * mu;
        keep = pairs.filter(([u, x]) => Math.abs(a * u + b - x) < 0.5);
    }
    return { a, b, n: keep.length };
}

/** Fix my timing: keeps the user's timing, corrects its offset with the fit, fills untimed lines,
 *  and suggests the aligner's time where the two still differ by more than 0.5 s. */
export function applyFix(lines: AlignLine[], hits: Array<AlignHit | null>): { state: AlignState; fit: TimingFit | null; suggestions: number } {
    const pairs: Array<[number, number]> = [];
    lines.forEach((l, i) => {
        const h = hits[i];
        if (l.timeSeconds !== null && h && h.label === 'strong' && h.start !== null) pairs.push([l.timeSeconds, h.start]);
    });
    const fit = fitTiming(pairs);
    const out = lines.map((l) => ({ ...l }));
    const marks: Record<string, AlignMark> = {};
    let suggestions = 0;
    out.forEach((l, i) => {
        if (!l.text.trim()) return;
        const h = hits[i];
        if (l.timeSeconds !== null && fit) l.timeSeconds = round(Math.max(0, fit.a * l.timeSeconds + fit.b));
        if (l.timeSeconds === null) {
            if (h && h.start !== null && h.label !== 'blank') {
                l.timeSeconds = round(h.start);
                if (h.label !== 'strong') marks[l.id] = { kind: 'check', ai: h.start };
            } else {
                marks[l.id] = { kind: 'needs', ai: null };
            }
            return;
        }
        if (h && h.start !== null && h.label !== 'blank' && Math.abs(h.start - l.timeSeconds) > 0.5) {
            marks[l.id] = { kind: 'suggest', ai: round(h.start) };
            suggestions++;
        }
    });
    const sung = out.map((l, i) => (l.text.trim() ? i : -1)).filter((i) => i >= 0);
    const filled = spreadUntimed(sung.map((i) => out[i].timeSeconds));
    sung.forEach((i, k) => { out[i].timeSeconds = filled[k]; });
    return { state: { lines: out, marks }, fit, suggestions };
}

export function marksToSidecar(state: AlignState): NonNullable<LyricsAlignSidecar['marks']> {
    return state.lines.flatMap((l, index) => {
        const m = state.marks[l.id];
        return m ? [{ index, text: l.text, kind: m.kind, ai: m.ai }] : [];
    });
}

export function marksFromSidecar(lines: AlignLine[], saved: LyricsAlignSidecar['marks']): Record<string, AlignMark> {
    const marks: Record<string, AlignMark> = {};
    for (const s of saved ?? []) {
        const l = lines[s.index]?.text === s.text ? lines[s.index] : lines.find((x) => x.text === s.text);
        if (l) marks[l.id] = { kind: s.kind, ai: s.ai ?? null };
    }
    return marks;
}
