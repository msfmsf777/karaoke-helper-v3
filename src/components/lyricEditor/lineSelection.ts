import type { EditableLyricLine } from '../../library/lyrics';

/** Click toggles one line; Shift+click selects the range from the anchor line to this one (added to the selection). */
export function clickSelection(
    lines: EditableLyricLine[],
    selected: ReadonlySet<string>,
    anchorId: string | null,
    id: string,
    shift: boolean,
): Set<string> {
    const next = new Set(selected);
    const from = anchorId ? lines.findIndex((l) => l.id === anchorId) : -1;
    const to = lines.findIndex((l) => l.id === id);
    if (shift && from >= 0 && to >= 0) {
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(lines[i].id);
    } else if (next.has(id)) {
        next.delete(id);
    } else {
        next.add(id);
    }
    return next;
}

/** Lines from the top to `idx` ('above') or from `idx` to the end ('below'), added to the selection. */
export function selectThrough(lines: EditableLyricLine[], selected: ReadonlySet<string>, idx: number, direction: 'above' | 'below'): Set<string> {
    const next = new Set(selected);
    const [start, end] = direction === 'above' ? [0, idx] : [idx, lines.length - 1];
    for (let i = start; i <= end && i < lines.length; i++) next.add(lines[i].id);
    return next;
}

/** Shift every selected timed line by `delta` seconds (never below 0). Untimed lines stay untimed. */
export function shiftSelected(lines: EditableLyricLine[], selected: ReadonlySet<string>, delta: number): EditableLyricLine[] {
    return lines.map((l) => (selected.has(l.id) && l.timeSeconds !== null ? { ...l, timeSeconds: Math.max(0, l.timeSeconds + delta) } : l));
}

/**
 * Move the first selected timed line to `time` and shift the other selected timed lines with it, keeping their
 * spacing. With no timed line selected, the first selected line gets `time`.
 */
export function moveSelectedTo(lines: EditableLyricLine[], selected: ReadonlySet<string>, time: number): EditableLyricLine[] {
    const anchor = lines.find((l) => selected.has(l.id) && l.timeSeconds !== null);
    if (anchor && anchor.timeSeconds !== null) return shiftSelected(lines, selected, time - anchor.timeSeconds);
    const first = lines.find((l) => selected.has(l.id));
    return first ? lines.map((l) => (l === first ? { ...l, timeSeconds: Math.max(0, time) } : l)) : lines;
}

export function clearSelectedTimes(lines: EditableLyricLine[], selected: ReadonlySet<string>): EditableLyricLine[] {
    return lines.map((l) => (selected.has(l.id) && l.timeSeconds !== null ? { ...l, timeSeconds: null } : l));
}

export function deleteSelected(lines: EditableLyricLine[], selected: ReadonlySet<string>): EditableLyricLine[] {
    return lines.filter((l) => !selected.has(l.id));
}
