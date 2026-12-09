/** Lines still to review (indexes of marked lines, in order), counted and stepped through from the focused line. */

/** Marked lines above and below `from` (the focused line itself counts in neither). */
export function reviewCounts(marked: number[], from: number): { above: number; below: number } {
    return { above: marked.filter((i) => i < from).length, below: marked.filter((i) => i > from).length };
}

/** The nearest marked line above (-1) or below (1) `from`, or -1 when there is none that way. */
export function nearestMarked(marked: number[], from: number, direction: -1 | 1): number {
    return direction > 0 ? marked.find((i) => i > from) ?? -1 : [...marked].reverse().find((i) => i < from) ?? -1;
}

/** The next marked line after `from` (or before, for -1), wrapping around; -1 when no line is marked. */
export function nextMarked(marked: number[], from: number, direction: -1 | 1 = 1): number {
    const near = nearestMarked(marked, from, direction);
    if (near >= 0) return near;
    return (direction > 0 ? marked[0] : marked[marked.length - 1]) ?? -1;
}
