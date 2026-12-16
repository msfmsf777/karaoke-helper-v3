import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  LyricsOverlayDesign,
  OverlayKind,
  SetlistOverlayDesign,
} from '../../../shared/overlayTemplates';
import {
  getSampleLyrics,
  SAMPLE_SETLIST_STATE,
  TemplatedLyricsOverlay,
  TemplatedSetlistOverlay,
} from './OverlayTemplateRenderers';
import { styleLabel, themeLabel } from './overlayUiText';
import { builtInPickerThemes } from './themeLibraryHelpers';
import { getDesignBox, type OverlayBox } from '../../../shared/overlayBox';

/** The overlay's own coordinate space; the editor preview has always used this size. */
/** The size OBS browser sources usually use; previews draw at this size and scale down. */
export const OVERLAY_CANVAS_WIDTH = 1920;
export const OVERLAY_CANVAS_HEIGHT = 1080;

const BORDER = '1px solid var(--n-3a3a3a)';
const PANEL_BG = 'var(--n-252525)';
const CONTROL_BG = 'var(--n-2a2a2a)';

const CHECKER_BACKGROUND: React.CSSProperties = {
  backgroundImage: 'linear-gradient(45deg, var(--n-2a2a2a) 25%, transparent 25%), linear-gradient(-45deg, var(--n-2a2a2a) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--n-2a2a2a) 75%), linear-gradient(-45deg, transparent 75%, var(--n-2a2a2a) 75%)',
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
  backgroundColor: 'var(--n-1b1b1b)',
};

const STILL_CSS = '.kh-still, .kh-still *, .kh-still *::before, .kh-still *::after { animation: none !important; transition: none !important; }';

/** Injects the rule that freezes snapshot animations, once per page. */
const StillStyle: React.FC = () => {
  useEffect(() => {
    if (document.getElementById('kh-still-style')) return;
    const style = document.createElement('style');
    style.id = 'kh-still-style';
    style.textContent = STILL_CSS;
    document.head.appendChild(style);
  }, []);
  return null;
};

export type AnyOverlayDesign = LyricsOverlayDesign | SetlistOverlayDesign;

const SNAPSHOT_SETLIST_STATE = { ...SAMPLE_SETLIST_STATE, isStreamWaiting: false, playbackMode: 'normal' as const };
const SNAPSHOT_LYRICS_TIME = 2.5;
/** A hovered card plays the sample lyrics from the snapshot time for this long, then starts again. */
const HOVER_LOOP_SECONDS = 12;

/** Seconds since `active` became true, ticking ten times a second; 0 while inactive. */
const useLoopClock = (active: boolean, loopSeconds: number) => {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active) return;
    const start = performance.now();
    const timer = window.setInterval(() => setElapsed(((performance.now() - start) / 1000) % loopSeconds), 100);
    return () => { window.clearInterval(timer); setElapsed(0); };
  }, [active, loopSeconds]);
  return active ? elapsed : 0;
};

/** Finds the area of the canvas that the overlay actually draws on (text, images, painted boxes). */
const measureContentBounds = (root: HTMLElement) => {
  const rootRect = root.getBoundingClientRect();
  const scale = rootRect.width / OVERLAY_CANVAS_WIDTH || 1;
  let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity;
  const include = (rect: DOMRect) => {
    // Only the part inside the canvas counts; off-canvas text (tickers, marquees) is never on stream.
    const l = Math.max(rect.left, rootRect.left);
    const t = Math.max(rect.top, rootRect.top);
    const r = Math.min(rect.right, rootRect.right);
    const b = Math.min(rect.bottom, rootRect.bottom);
    if (r - l <= 0 || b - t <= 0) return;
    left = Math.min(left, l); top = Math.min(top, t);
    right = Math.max(right, r); bottom = Math.max(bottom, b);
  };
  const canvasArea = rootRect.width * rootRect.height;
  root.querySelectorAll<HTMLElement>('*').forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width * rect.height >= canvasArea * 0.9) return;
    const style = window.getComputedStyle(element);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return;
    const tag = element.tagName.toLowerCase();
    const painted = tag === 'img' || tag === 'svg' || tag === 'canvas' || tag === 'video'
      || (style.backgroundColor && !/rgba\(.*,\s*0\)|transparent/.test(style.backgroundColor))
      || style.backgroundImage !== 'none'
      || parseFloat(style.borderTopWidth) > 0;
    const hasText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    if (painted || hasText) include(rect);
  });
  if (!Number.isFinite(left)) return null;
  return {
    x: (left - rootRect.left) / scale,
    y: (top - rootRect.top) / scale,
    width: (right - left) / scale,
    height: (bottom - top) / scale,
  };
};

/**
 * Renders an overlay at full canvas size and scales it to the given width.
 * With `fit`, it zooms in on the part of the canvas the overlay draws on, so small overlays stay readable on cards.
 * With `canvas` (a design's box), the overlay draws at that size instead and is fitted into the 16:9 area.
 */
export const ScaledOverlay: React.FC<{ width: number; still?: boolean; fit?: boolean; canvas?: OverlayBox | null; children: React.ReactNode }> = ({ width, still, fit: fitWanted, canvas, children }) => {
  const baseScale = width / OVERLAY_CANVAS_WIDTH;
  const height = OVERLAY_CANVAS_HEIGHT * baseScale;
  const fit = fitWanted && !canvas;
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<{ scale: number; x: number; y: number } | null>(null);
  const measuredRef = useRef(false);
  measuredRef.current = view !== null;

  useEffect(() => {
    if (!fit) return;
    // While a card plays, keep the framing found on the still picture so the view does not jump.
    if (!still && measuredRef.current) return;
    const element = innerRef.current;
    if (!element) return;
    let frame = 0;
    let tries = 0;
    const measure = () => {
      frame = 0;
      const bounds = measureContentBounds(element);
      if (!bounds) {
        if (tries++ < 120) frame = requestAnimationFrame(measure);
        return;
      }
      const pad = 24;
      const boxWidth = Math.min(OVERLAY_CANVAS_WIDTH, bounds.width + pad * 2);
      const boxHeight = Math.min(OVERLAY_CANVAS_HEIGHT, bounds.height + pad * 2);
      const scale = Math.min(width / boxWidth, height / boxHeight, baseScale * 4);
      const centerX = bounds.x + bounds.width / 2;
      const centerY = bounds.y + bounds.height / 2;
      const next = { scale, x: width / 2 - centerX * scale, y: height / 2 - centerY * scale };
      setView((prev) => (prev
        && Math.abs(prev.scale - next.scale) < 0.001
        && Math.abs(prev.x - next.x) < 0.5
        && Math.abs(prev.y - next.y) < 0.5 ? prev : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    // Re-measure when the overlay's content changes (fonts, images, design edits).
    const observer = new MutationObserver(schedule);
    observer.observe(element, { subtree: true, childList: true, attributes: true, characterData: true });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [fit, width, height, baseScale, still]);

  const boxScale = canvas ? Math.min(width / canvas.width, height / canvas.height) : 0;
  const transform = canvas
    ? `translate(${(width - canvas.width * boxScale) / 2}px, ${(height - canvas.height * boxScale) / 2}px) scale(${boxScale})`
    : fit && view
      ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
      : `scale(${baseScale})`;

  return (
    <div data-keep-motion style={{ width, height, position: 'relative', overflow: 'hidden', borderRadius: 8, ...CHECKER_BACKGROUND }}>
      {still && <StillStyle />}
      <div
        ref={innerRef}
        className={still ? 'kh-still' : undefined}
        aria-hidden="true"
        style={{
          width: canvas?.width ?? OVERLAY_CANVAS_WIDTH,
          height: canvas?.height ?? OVERLAY_CANVAS_HEIGHT,
          transform,
          transformOrigin: 'top left',
          position: 'absolute',
          inset: 0,
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
      >
        {children}
      </div>
    </div>
  );
};

/** Fills its parent while keeping the 16:9 canvas (with a box: the box, centered on that canvas). */
export const FillScaledOverlay: React.FC<{ canvas?: OverlayBox | null; children: React.ReactNode }> = ({ canvas, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const width = size.width > 0 && size.height > 0
    ? Math.min(size.width, size.height * (OVERLAY_CANVAS_WIDTH / OVERLAY_CANVAS_HEIGHT))
    : 0;
  return (
    <div ref={ref} style={{ width: '100%', height: '100%', minHeight: 0, display: 'grid', placeItems: 'center' }}>
      {width > 0 && <ScaledOverlay width={width} canvas={canvas}>{children}</ScaledOverlay>}
    </div>
  );
};

/** The overlay itself, drawn with sample songs or sample lyrics. */
export const SampleOverlay: React.FC<{ kind: OverlayKind; design: AnyOverlayDesign; still?: boolean; lyricsTime?: number }> = ({ kind, design, still, lyricsTime }) => {
  const sampleLyrics = useMemo(() => getSampleLyrics(), []);
  if (kind === 'lyrics') {
    return (
      <TemplatedLyricsOverlay
        design={design as LyricsOverlayDesign}
        status={sampleLyrics.status}
        lines={sampleLyrics.lines}
        currentTime={lyricsTime ?? SNAPSHOT_LYRICS_TIME}
        enrichedLines={sampleLyrics.enrichedLines}
        furiganaEnabled={true}
        romajiEnabled={true}
      />
    );
  }
  const setlistDesign = design as SetlistOverlayDesign;
  const shown = still
    ? { ...setlistDesign, config: { ...setlistDesign.config, autoScroll: false } }
    : setlistDesign;
  // A boxed design draws exactly as OBS shows it; the full canvas keeps the editor's preview spacing.
  return <TemplatedSetlistOverlay design={shown} state={SNAPSHOT_SETLIST_STATE} preview={!getDesignBox(setlistDesign.config)} />;
};

/** A small still picture of a design, used on cards. While `playing`, it moves: lyrics advance on a loop and animations run. */
export const DesignSnapshot: React.FC<{ kind: OverlayKind; design: AnyOverlayDesign; width: number; playing?: boolean }> = ({ kind, design, width, playing = false }) => {
  const elapsed = useLoopClock(playing, HOVER_LOOP_SECONDS);
  return (
    <ScaledOverlay width={width} still={!playing} fit canvas={getDesignBox(design.config)}>
      <SampleOverlay kind={kind} design={design} still={!playing} lyricsTime={SNAPSHOT_LYRICS_TIME + elapsed} />
    </ScaledOverlay>
  );
};

/** The picker's large preview: always playing the same short loop the cards play on hover. */
const PlayingSampleOverlay: React.FC<{ kind: OverlayKind; design: AnyOverlayDesign }> = ({ kind, design }) => {
  const elapsed = useLoopClock(true, HOVER_LOOP_SECONDS);
  return <SampleOverlay kind={kind} design={design} lyricsTime={SNAPSHOT_LYRICS_TIME + elapsed} />;
};

/** Marks a card whose snapshot plays while the pointer is over it (see FluidDesignSnapshot's playOnHover). */
export const HOVER_PREVIEW_ATTRIBUTE = 'data-hover-preview';

/** A snapshot as wide as its container. */
export const FluidDesignSnapshot: React.FC<{ kind: OverlayKind; design: AnyOverlayDesign; playOnHover?: boolean }> = ({ kind, design, playOnHover = false }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    // The whole card counts as hovered, not only its picture.
    const card = playOnHover ? ref.current?.closest(`[${HOVER_PREVIEW_ATTRIBUTE}]`) ?? ref.current : null;
    if (!card) return;
    const enter = () => setHovered(true);
    const leave = () => setHovered(false);
    card.addEventListener('pointerenter', enter);
    card.addEventListener('pointerleave', leave);
    return () => {
      card.removeEventListener('pointerenter', enter);
      card.removeEventListener('pointerleave', leave);
      setHovered(false);
    };
  }, [playOnHover]);
  return (
    <div ref={ref} data-playing={hovered ? 'true' : undefined} style={{ width: '100%', aspectRatio: '16 / 9' }}>
      {width > 0 && <DesignSnapshot kind={kind} design={design} width={width} playing={hovered} />}
    </div>
  );
};

/** Pinned at the top of the editor's controls: the theme and style this design is built on. */
export const ThemeCard: React.FC<{
  kind: OverlayKind;
  design: AnyOverlayDesign;
  choice: ThemeChoice;
  edited: boolean;
  onChange: () => void;
}> = ({ kind, design, choice, edited, onChange }) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onChange}
      data-testid="theme-card"
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: 10,
        width: '100%',
        padding: 8,
        borderRadius: 10,
        border: BORDER,
        background: PANEL_BG,
        color: 'var(--n-dddddd)',
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <DesignSnapshot kind={kind} design={design} width={96} />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', color: 'var(--n-ffffff)', fontWeight: 800, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {themeLabel(t, kind, choice.themeId)}
        </span>
        <span style={{ display: 'block', color: 'var(--n-aaaaaa)', fontSize: 12, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {styleLabel(t, kind, choice.themeId, choice.styleId)}
          {` · ${edited ? t('overlays.cards.edited') : t('overlays.cards.designersLook')}`}
        </span>
      </span>
      <span style={{ color: 'var(--accent-color)', fontSize: 12, fontWeight: 700 }}>{t('overlays.cards.change')}</span>
    </button>
  );
};

/** A theme offered in the picker: built-in (a layout and its presets) or custom (an imported theme). */
export interface PickerTheme {
  id: string;
  label: string;
  styles: { id: string; label: string }[];
  /** Custom themes: "Based on Classic List". */
  base?: string;
  author?: string;
}

/** The theme (outer) and its style (inner) a design uses. */
export interface ThemeChoice {
  themeId: string;
  styleId: string;
}

/**
 * Choose a theme, then one of its styles. Used for a new design and for changing an existing one.
 * The preview sits where the editor's preview sits, so the eye doesn't have to move.
 */
export const ThemePicker: React.FC<{
  kind: OverlayKind;
  mode: 'new' | 'switch';
  initial: ThemeChoice;
  /** Start with this choice selected instead of `initial` (for example a theme just imported). */
  initialSelection?: ThemeChoice;
  initialName?: string;
  namePlaceholder?: string;
  /** The design as it would look with this choice (for a switch: the user's design with the theme applied). */
  previewDesign: (choice: ThemeChoice) => AnyOverlayDesign;
  onUse: (choice: ThemeChoice, name: string) => void;
  onCancel: () => void;
  /** Imported themes of this type, listed under "Custom". */
  customThemes: PickerTheme[];
  /** Shown at the top of the side panel (the import button and drop area). */
  sideTop?: React.ReactNode;
}> = ({ kind, mode, initial, initialSelection, initialName = '', namePlaceholder, previewDesign, onUse, onCancel, customThemes, sideTop }) => {
  const { t } = useTranslation();
  const builtIn = useMemo(() => builtInPickerThemes(t, kind), [t, kind]);
  const allThemes = [...builtIn, ...customThemes];
  const [choice, setChoice] = useState<ThemeChoice>(initialSelection ?? initial);
  const [name, setName] = useState(initialName);
  const selectedTheme = allThemes.find((theme) => theme.id === choice.themeId);
  const styles = selectedTheme?.styles ?? [];
  const preview = useMemo(() => previewDesign(choice), [previewDesign, choice]);
  const isCurrent = mode === 'switch' && choice.themeId === initial.themeId && choice.styleId === initial.styleId;

  const pickTheme = (theme: PickerTheme) => {
    if (theme.id === choice.themeId) return;
    const styleId = theme.id === initial.themeId ? initial.styleId : theme.styles[0]?.id;
    setChoice({ themeId: theme.id, styleId: styleId ?? '' });
  };

  const tile = (theme: PickerTheme) => {
    const selected = theme.id === choice.themeId;
    const sampleStyle = theme.id === initial.themeId ? initial.styleId : theme.styles[0]?.id ?? '';
    return (
      <button
        key={theme.id}
        type="button"
        aria-pressed={selected}
        data-layout={theme.id}
        {...{ [HOVER_PREVIEW_ATTRIBUTE]: '' }}
        onClick={() => pickTheme(theme)}
        title={theme.author ? t('overlays.library.by', { author: theme.author }) : undefined}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          padding: 6,
          borderRadius: 10,
          border: selected ? '2px solid var(--accent-color)' : BORDER,
          background: selected ? 'rgba(var(--accent-color-rgb), 0.12)' : PANEL_BG,
          color: selected ? 'var(--n-ffffff)' : 'var(--n-cccccc)',
          cursor: 'pointer',
          textAlign: 'left',
          fontSize: 12,
          fontWeight: selected ? 800 : 600,
          minWidth: 0,
        }}
      >
        <FluidDesignSnapshot kind={kind} design={previewDesign({ themeId: theme.id, styleId: sampleStyle })} playOnHover />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{theme.label}</span>
        <span style={{ color: 'var(--n-888888)', fontSize: 11, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {theme.base ? t('overlays.library.basedOn', { layout: theme.base }) : t('overlays.library.styleCount', { count: theme.styles.length })}
        </span>
      </button>
    );
  };

  return (
    <div
      data-testid="theme-picker"
      style={{
        flex: 1,
        minHeight: 0,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(300px, 340px)',
        gap: 16,
      }}
    >
      <div style={{ background: CONTROL_BG, border: BORDER, borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0 }}>
        <div style={{ flex: 1, minHeight: 0, borderRadius: 12, border: '1px solid var(--n-444444)', overflow: 'hidden', padding: 8, ...CHECKER_BACKGROUND }}>
          <FillScaledOverlay canvas={getDesignBox(preview.config)}>
            <PlayingSampleOverlay kind={kind} design={preview} />
          </FillScaledOverlay>
        </div>
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
          <div style={{ color: 'var(--n-ffffff)', fontSize: 16, fontWeight: 800 }}>
            {selectedTheme?.label ?? themeLabel(t, kind, choice.themeId)} · {styleLabel(t, kind, choice.themeId, choice.styleId)}
            {selectedTheme?.author && <span style={{ color: 'var(--n-999999)', fontSize: 12, fontWeight: 600, marginLeft: 8 }}>{t('overlays.library.by', { author: selectedTheme.author })}</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--n-999999)', fontSize: 12, marginRight: 4 }}>{t('overlays.picker.styles')}</span>
            {styles.map((style) => {
              const selected = style.id === choice.styleId;
              return (
                <button
                  key={style.id}
                  type="button"
                  aria-pressed={selected}
                  data-theme-id={style.id}
                  onClick={() => setChoice({ themeId: choice.themeId, styleId: style.id })}
                  style={{
                    borderRadius: 999,
                    padding: '6px 12px',
                    border: selected ? '1px solid var(--accent-color)' : BORDER,
                    background: selected ? 'rgba(var(--accent-color-rgb), 0.18)' : PANEL_BG,
                    color: selected ? 'var(--n-ffffff)' : 'var(--n-cccccc)',
                    fontSize: 12,
                    fontWeight: selected ? 800 : 600,
                    cursor: 'pointer',
                  }}
                >
                  {style.label}
                </button>
              );
            })}
            <span style={{ flex: 1 }} />
            <button type="button" onClick={onCancel} style={secondaryButtonStyle}>{t('common.cancel')}</button>
            <button
              type="button"
              data-testid="picker-use"
              disabled={isCurrent || !choice.styleId}
              onClick={() => onUse(choice, name.trim())}
              style={{ ...primaryButtonStyle, opacity: isCurrent || !choice.styleId ? 0.45 : 1, cursor: isCurrent ? 'not-allowed' : 'pointer' }}
            >
              {isCurrent ? t('overlays.picker.current') : t('overlays.picker.use')}
            </button>
          </div>
        </div>
      </div>

      <div style={{ background: CONTROL_BG, border: BORDER, borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0, overflowY: 'auto' }}>
        {sideTop}
        {mode === 'new' && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--n-aaaaaa)', fontSize: 12 }}>
            {t('overlays.picker.name')}
            <input
              value={name}
              placeholder={namePlaceholder}
              onChange={(event) => setName(event.target.value)}
              style={{ background: 'var(--n-1f1f1f)', border: BORDER, borderRadius: 8, color: 'var(--n-ffffff)', padding: '8px 10px', fontSize: 13 }}
            />
          </label>
        )}
        {customThemes.length > 0 && (
          <>
            <div style={{ color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 700 }}>{t('overlays.library.custom')}</div>
            <div data-testid="picker-custom" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              {customThemes.map(tile)}
            </div>
          </>
        )}
        <div style={{ color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 700 }}>{t('overlays.library.builtIn')}</div>
        <div data-testid="picker-builtin" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
          {builtIn.map(tile)}
        </div>
      </div>
    </div>
  );
};

const primaryButtonStyle: React.CSSProperties = {
  border: 'none',
  background: 'var(--accent-color)',
  color: 'var(--n-041014)',
  borderRadius: 8,
  padding: '8px 14px',
  fontWeight: 800,
  fontSize: 13,
  whiteSpace: 'nowrap',
};

const secondaryButtonStyle: React.CSSProperties = {
  border: BORDER,
  background: PANEL_BG,
  color: 'var(--n-dddddd)',
  borderRadius: 8,
  padding: '8px 12px',
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};
