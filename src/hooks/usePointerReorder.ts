import { useCallback, useEffect, useRef, useState } from 'react';

export interface PointerDragState {
  sourceIndex: number;
  insertionIndex: number;
  targetIndex: number;
  isNoop: boolean;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  ghostWidth: number;
  dropLineY: number;
  containerLeft: number;
  containerWidth: number;
}

interface UsePointerReorderOptions {
  enabled: boolean;
  itemCount: number;
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

interface PendingDragSession {
  sourceIndex: number;
  startX: number;
  startY: number;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  ghostWidth: number;
  active: boolean;
}

/**
 * Conflict-free pointer drag reordering hook compatible with virtualized lists (Virtuoso),
 * CSS-transformed popups, and native OS file drag-and-drop overlays.
 */
export function usePointerReorder({
  enabled,
  itemCount,
  scrollContainerRef,
  onReorder,
}: UsePointerReorderOptions) {
  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const pendingRef = useRef<PendingDragSession | null>(null);
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const itemCountRef = useRef(itemCount);
  itemCountRef.current = itemCount;

  const computeDragSnapshot = useCallback((session: PendingDragSession): PointerDragState | null => {
    const container = scrollContainerRef.current;
    if (!container) return null;

    const containerRect = container.getBoundingClientRect();
    const mountedRows = Array.from(container.querySelectorAll<HTMLElement>('[data-reorder-index]'))
      .map((el) => {
        const idx = Number(el.dataset.reorderIndex);
        return Number.isInteger(idx) ? { idx, rect: el.getBoundingClientRect() } : null;
      })
      .filter((entry): entry is { idx: number; rect: DOMRect } => entry !== null)
      .sort((a, b) => a.idx - b.idx);

    let insertionIndex = session.sourceIndex;
    let rawDropLineY = session.pointerY;

    if (mountedRows.length > 0) {
      const first = mountedRows[0];
      const last = mountedRows[mountedRows.length - 1];

      if (session.pointerY <= first.rect.top + first.rect.height / 2) {
        insertionIndex = first.idx;
        rawDropLineY = first.rect.top;
      } else {
        let matched = false;
        for (const row of mountedRows) {
          const midY = row.rect.top + row.rect.height / 2;
          if (session.pointerY < midY) {
            insertionIndex = row.idx;
            rawDropLineY = row.rect.top;
            matched = true;
            break;
          }
        }
        if (!matched) {
          insertionIndex = Math.min(itemCountRef.current, last.idx + 1);
          rawDropLineY = last.rect.bottom;
        }
      }
    }

    const clampedDropLineY = Math.max(containerRect.top + 1, Math.min(containerRect.bottom - 1, rawDropLineY));
    const isNoop = insertionIndex === session.sourceIndex || insertionIndex === session.sourceIndex + 1;
    const rawTarget = insertionIndex > session.sourceIndex ? insertionIndex - 1 : insertionIndex;
    const targetIndex = Math.max(0, Math.min(Math.max(0, itemCountRef.current - 1), rawTarget));

    return {
      sourceIndex: session.sourceIndex,
      insertionIndex,
      targetIndex,
      isNoop,
      pointerX: session.pointerX,
      pointerY: session.pointerY,
      offsetX: session.offsetX,
      offsetY: session.offsetY,
      ghostWidth: session.ghostWidth,
      dropLineY: clampedDropLineY,
      containerLeft: containerRect.left,
      containerWidth: containerRect.width,
    };
  }, [scrollContainerRef]);

  useEffect(() => {
    const captureClickBlocker = (event: MouseEvent) => {
      if (!suppressClickRef.current) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('click', captureClickBlocker, true);
    return () => window.removeEventListener('click', captureClickBlocker, true);
  }, []);

  const endSession = useCallback((commit: boolean) => {
    const session = pendingRef.current;
    pendingRef.current = null;
    document.body.style.userSelect = '';

    if (session?.active) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);

      if (commit) {
        const finalState = computeDragSnapshot(session);
        if (finalState && !finalState.isNoop) {
          onReorderRef.current(finalState.sourceIndex, finalState.targetIndex);
        }
      }
    }

    setDragState(null);
  }, [computeDragSnapshot]);

  useEffect(() => {
    if (!enabled && pendingRef.current) {
      endSession(false);
    }
  }, [enabled, endSession]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const session = pendingRef.current;
      if (!session) return;

      session.pointerX = event.clientX;
      session.pointerY = event.clientY;

      if (!session.active) {
        const dx = Math.abs(event.clientX - session.startX);
        const dy = Math.abs(event.clientY - session.startY);
        if (dx < 4 && dy < 4) return;
        session.active = true;
        document.body.style.userSelect = 'none';
      }

      const next = computeDragSnapshot(session);
      if (next) setDragState(next);
    };

    const handlePointerUp = () => {
      if (!pendingRef.current) return;
      endSession(true);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pendingRef.current) {
        event.preventDefault();
        endSession(false);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [computeDragSnapshot, endSession]);

  // Smooth edge auto-scroll during active pointer drag
  useEffect(() => {
    if (!dragState) return;
    let rafId = 0;

    const tickScroll = () => {
      const session = pendingRef.current;
      const container = scrollContainerRef.current;
      if (!session?.active || !container) return;

      const rect = container.getBoundingClientRect();
      const edgeThreshold = Math.min(34, Math.floor(rect.height * 0.25));
      let delta = 0;

      if (session.pointerY < rect.top + edgeThreshold) {
        const ratio = Math.min(1, (rect.top + edgeThreshold - session.pointerY) / Math.max(1, edgeThreshold));
        delta = -Math.ceil(ratio * 10);
      } else if (session.pointerY > rect.bottom - edgeThreshold) {
        const ratio = Math.min(1, (session.pointerY - (rect.bottom - edgeThreshold)) / Math.max(1, edgeThreshold));
        delta = Math.ceil(ratio * 10);
      }

      if (delta !== 0) {
        const prevScrollTop = container.scrollTop;
        container.scrollTop += delta;
        if (container.scrollTop !== prevScrollTop) {
          const next = computeDragSnapshot(session);
          if (next) setDragState(next);
        }
      }

      rafId = requestAnimationFrame(tickScroll);
    };

    rafId = requestAnimationFrame(tickScroll);
    return () => cancelAnimationFrame(rafId);
  }, [Boolean(dragState), computeDragSnapshot, scrollContainerRef]);

  const startHandlePointerDown = useCallback((index: number, event: React.PointerEvent<HTMLElement>) => {
    if (!enabled || itemCountRef.current < 2 || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const rowEl = event.currentTarget.closest<HTMLElement>('[data-reorder-index]');
    const rowRect = rowEl?.getBoundingClientRect();

    pendingRef.current = {
      sourceIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: rowRect ? Math.min(Math.max(18, event.clientX - rowRect.left), 80) : 24,
      offsetY: rowRect ? Math.min(Math.max(12, event.clientY - rowRect.top), rowRect.height - 8) : 20,
      ghostWidth: rowRect ? Math.round(rowRect.width) : 360,
      active: false,
    };
  }, [enabled]);

  return {
    dragState,
    startHandlePointerDown,
  };
}
