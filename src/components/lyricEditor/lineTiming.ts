import type { EditableLyricLine } from '../../library/lyrics';

export type OrderFlag = 'earlierThanAbove' | 'laterThanBelow' | null;

/** Per line: is its time earlier than the timed line above, or later than the timed line below? Untimed lines: null. */
export function findOutOfOrder(lines: EditableLyricLine[]): OrderFlag[] {
    const timed = lines.map((l, i) => (l.timeSeconds === null ? -1 : i)).filter((i) => i >= 0);
    const flags: OrderFlag[] = lines.map(() => null);
    timed.forEach((i, k) => {
        const t = lines[i].timeSeconds!;
        const above = k > 0 ? lines[timed[k - 1]].timeSeconds! : null;
        const below = k < timed.length - 1 ? lines[timed[k + 1]].timeSeconds! : null;
        if (above !== null && t < above) flags[i] = 'earlierThanAbove';
        else if (below !== null && t > below) flags[i] = 'laterThanBelow';
    });
    return flags;
}

/**
 * Reorder lines by time. Each timed line moves together with the untimed lines right after it; untimed lines
 * before the first timed line stay at the top. Equal times keep their order.
 */
export function sortLinesByTime(lines: EditableLyricLine[]): EditableLyricLine[] {
    const head: EditableLyricLine[] = [];
    const groups: EditableLyricLine[][] = [];
    for (const line of lines) {
        if (line.timeSeconds !== null) groups.push([line]);
        else if (groups.length) groups[groups.length - 1].push(line);
        else head.push(line);
    }
    const sorted = groups
        .map((g, i) => ({ g, i }))
        .sort((a, b) => a.g[0].timeSeconds! - b.g[0].timeSeconds! || a.i - b.i)
        .flatMap((x) => x.g);
    return [...head, ...sorted];
}
