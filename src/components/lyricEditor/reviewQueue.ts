/** Lines still to review (indexes of marked lines, in order), counted and stepped through. */

/** Marked lines above `first` and below `last` (the lines in between, such as the ones on screen, count in neither). */
export function reviewCounts(marked: number[], first: number, last = first): { above: number; below: number } {
    return { above: marked.filter((i) => i < first).length, below: marked.filter((i) => i > last).length };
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
