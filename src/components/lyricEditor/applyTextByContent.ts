import type { EditableLyricLine } from '../../library/lyrics';
import type { SongPronunciationOverrides } from '../../../shared/songTypes';

/** Longest common subsequence of two string lists, as matched index pairs. */
function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
    const n = a.length;
    const m = b.length;
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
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

export interface TextApplyResult {
    lines: EditableLyricLine[];
    /** Lines whose text changed in place (same id, same time): old text → new text. */
    edited: Array<{ from: string; to: string }>;
}

/**
 * Apply edited lyrics text to the rows by CONTENT, not by line number: unchanged lines keep id and time;
 * inside each changed block, lines edited in place keep the id and time of the line they replace; extra new
 * lines are untimed; removed lines are dropped. Blank lines are kept as lines.
 */
export function applyTextByContent(prev: EditableLyricLine[], text: string, newId: () => string): TextApplyResult {
    const next = text.replace(/\r\n/g, '\n').split('\n');
    const pairs = lcsPairs(prev.map((l) => l.text.trim()), next.map((s) => s.trim()));
    const lines: EditableLyricLine[] = [];
    const edited: TextApplyResult['edited'] = [];
    let oi = 0;
    let ni = 0;
    for (const [po, pn] of [...pairs, [prev.length, next.length] as [number, number]]) {
        const blockOld = prev.slice(oi, po);
        next.slice(ni, pn).forEach((t, k) => {
            const old = blockOld[k];
            if (old) {
                lines.push({ ...old, text: t });
                if (old.text !== t) edited.push({ from: old.text, to: t });
            } else {
                lines.push({ id: newId(), text: t, timeSeconds: null });
            }
        });
        if (po < prev.length && pn < next.length) lines.push({ ...prev[po], text: next[pn] });
        oi = po + 1;
        ni = pn + 1;
    }
    return { lines, edited };
}

/** Drop pronunciation overrides of lines that no longer exist (overrides are keyed by line text). */
export function dropRemovedOverrides(
    overrides: SongPronunciationOverrides,
    prev: EditableLyricLine[],
    next: EditableLyricLine[],
): SongPronunciationOverrides {
    const kept = new Set(next.map((l) => l.text.trim()));
    const removed = prev.map((l) => l.text.trim()).filter((k) => k && !kept.has(k) && overrides.lines[k]);
    if (!removed.length) return overrides;
    const lines = { ...overrides.lines };
    removed.forEach((k) => delete lines[k]);
    return { version: 1, lines };
}
