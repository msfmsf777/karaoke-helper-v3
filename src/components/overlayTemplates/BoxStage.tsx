import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { STAGE_SIZES, scaleBox, type OverlayBox, type StageOrientation } from '../../../shared/overlayBox';

/**
 * The editor's stage for a design with a box: a landscape or portrait stage at true scale, with the box on it.
 * The box draws its overlay at its own size, exactly as an OBS browser source of that size does.
 * Dragging its edges resizes it (saved with the design); dragging the box moves it on the stage, which is
 * only for judging placement and is never saved. With `keepRatio`, the corner keeps the box's proportions
 * (hold Shift to stretch freely for one drag); the side and bottom edges always stretch one way.
 */
export const BoxStage: React.FC<{
  orientation: StageOrientation;
  box: OverlayBox;
  min: OverlayBox;
  guides?: React.ReactNode;
  keepRatio?: boolean;
  onResize: (box: OverlayBox) => void;
  children: React.ReactNode;
}> = ({ orientation, box, min, guides, keepRatio = false, onResize, children }) => {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const stage = STAGE_SIZES[orientation];
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<null | { mode: 'move' | 'right' | 'bottom' | 'corner'; x: number; y: number; box: OverlayBox; pos: { x: number; y: number } }>(null);

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const update = () => setFrame({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A new stage shape starts with the box centered again.
  useEffect(() => { setPosition(null); }, [orientation]);

  const scale = frame.width > 0 && frame.height > 0 ? Math.min(frame.width / stage.width, frame.height / stage.height) : 0;
  const centered = { x: (stage.width - box.width) / 2, y: (stage.height - box.height) / 2 };
  const keepOnStage = (pos: { x: number; y: number }, size: OverlayBox) => ({
    x: Math.round(size.width <= stage.width ? Math.max(0, Math.min(stage.width - size.width, pos.x)) : (stage.width - size.width) / 2),
    y: Math.round(size.height <= stage.height ? Math.max(0, Math.min(stage.height - size.height, pos.y)) : (stage.height - size.height) / 2),
  });
  const pos = keepOnStage(position ?? centered, box);

  const start = (mode: 'move' | 'right' | 'bottom' | 'corner') => (event: React.PointerEvent) => {
    if (event.button !== 0 || !scale) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { mode, x: event.clientX, y: event.clientY, box, pos };
  };
  const move = (event: React.PointerEvent) => {
    const current = drag.current;
    if (!current || !scale) return;
    const dx = (event.clientX - current.x) / scale;
    const dy = (event.clientY - current.y) / scale;
    if (current.mode === 'move') {
      setPosition(keepOnStage({ x: current.pos.x + dx, y: current.pos.y + dy }, box));
      return;
    }
    let width = current.mode === 'bottom' ? current.box.width : Math.round(Math.max(min.width, Math.min(stage.width, current.box.width + dx)));
    let height = current.mode === 'right' ? current.box.height : Math.round(Math.max(min.height, Math.min(stage.height, current.box.height + dy)));
    if (current.mode === 'corner' && keepRatio && !event.shiftKey) {
      // Follow the pointer along the box's diagonal, so the shape stays as designed.
      const { width: w0, height: h0 } = current.box;
      const k = ((w0 + dx) * w0 + (h0 + dy) * h0) / (w0 * w0 + h0 * h0);
      ({ width, height } = scaleBox(current.box, k, min, stage));
    }
    // Resizing keeps the box's top-left corner where it is.
    setPosition(current.pos);
    if (width !== box.width || height !== box.height) onResize({ width, height });
  };
  const end = (event: React.PointerEvent) => {
    if (!drag.current) return;
    drag.current = null;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
  };
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  const left = pos.x * scale;
  const top = pos.y * scale;
  const width = box.width * scale;
  const height = box.height * scale;
  const handle = (mode: 'right' | 'bottom' | 'corner', style: React.CSSProperties, cursor: string) => (
    <div
      data-testid={`box-handle-${mode}`}
      onPointerDown={start(mode)}
      {...handlers}
      style={{ position: 'absolute', zIndex: 3, cursor, touchAction: 'none', ...style }}
    >
      {mode === 'corner' && <div style={{ position: 'absolute', inset: 3, borderRadius: 3, background: 'var(--accent-color)', boxShadow: '0 0 0 2px rgba(0,0,0,0.6)' }} />}
    </div>
  );

  return (
    <div ref={frameRef} data-keep-motion data-testid="box-stage" data-orientation={orientation} style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', overflow: 'hidden', position: 'relative' }}>
      {scale > 0 && (
        <div style={{ width: stage.width * scale, height: stage.height * scale, position: 'relative', flex: '0 0 auto', outline: '1px solid rgba(255,255,255,0.18)', overflow: 'hidden' }}>
          <div style={{ width: stage.width, height: stage.height, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'absolute', inset: 0 }}>
            <div
              data-testid="stage-box"
              data-width={box.width}
              data-height={box.height}
              style={{ position: 'absolute', left: pos.x, top: pos.y, width: box.width, height: box.height, overflow: 'hidden' }}
            >
              {children}
            </div>
            {guides}
          </div>
          {/* Outline and handles live outside the scaled layer so they keep their size on screen. */}
          <div
            data-testid="box-move"
            title={t('overlays.box.stageHint')}
            onPointerDown={start('move')}
            {...handlers}
            style={{ position: 'absolute', left, top, width, height, outline: '1.5px dashed rgba(var(--accent-color-rgb), 0.85)', cursor: 'move', zIndex: 2, touchAction: 'none' }}
          />
          {handle('right', { left: left + width - 5, top, width: 10, height }, 'ew-resize')}
          {handle('bottom', { left, top: top + height - 5, width, height: 10 }, 'ns-resize')}
          {handle('corner', { left: left + width - 8, top: top + height - 8, width: 16, height: 16 }, 'nwse-resize')}
        </div>
      )}
    </div>
  );
};
