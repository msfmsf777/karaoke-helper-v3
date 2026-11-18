/** Moves one element inside an array without mutating the source array. */
export function moveArrayItem<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex
    || fromIndex < 0
    || toIndex < 0
    || fromIndex >= items.length
    || toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Reorders an ordered ID array based on a drag-and-drop between two visible row positions.
 * Hidden or unresolved IDs in `fullIds` remain intact relative to surrounding items.
 */
export function reorderIdsByVisibleSlice(
  fullIds: readonly string[],
  visibleIds: readonly string[],
  fromVisibleIndex: number,
  toVisibleIndex: number,
): string[] {
  if (
    fromVisibleIndex === toVisibleIndex
    || fromVisibleIndex < 0
    || toVisibleIndex < 0
    || fromVisibleIndex >= visibleIds.length
    || toVisibleIndex >= visibleIds.length
  ) {
    return [...fullIds];
  }

  const movedId = visibleIds[fromVisibleIndex];
  const targetId = visibleIds[toVisibleIndex];
  if (!movedId || !targetId || movedId === targetId) {
    return [...fullIds];
  }
  if (!fullIds.includes(movedId) || !fullIds.includes(targetId)) {
    return [...fullIds];
  }

  const withoutMoved = fullIds.filter((id) => id !== movedId);
  const targetIdx = withoutMoved.indexOf(targetId);
  if (targetIdx === -1) {
    return [...fullIds];
  }

  const insertAt = fromVisibleIndex < toVisibleIndex ? targetIdx + 1 : targetIdx;
  const next = [...withoutMoved];
  next.splice(insertAt, 0, movedId);
  return next;
}

/**
 * Orders items using a persisted preferred ID list first, appending any unranked items
 * in their original relative order.
 */
export function resolveOrderedItemsByIds<T extends { id: string }>(
  items: readonly T[],
  preferredIds: readonly string[] | undefined,
): T[] {
  if (!preferredIds || preferredIds.length === 0) {
    return [...items];
  }

  const byId = new Map<string, T>();
  for (const item of items) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }

  const seen = new Set<string>();
  const ordered: T[] = [];

  for (const id of preferredIds) {
    if (seen.has(id)) continue;
    const item = byId.get(id);
    if (!item) continue;
    seen.add(id);
    ordered.push(item);
  }

  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    ordered.push(item);
  }

  return ordered;
}
