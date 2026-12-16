import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditableLyricLine } from '../../library/lyrics';
import type { AlignedEnrichedLyricLine } from '../../../shared/lyrics';
import type { SongMeta } from '../../../shared/songTypes';
import { LYRICS_MOTION_CSS, engineTextStyle, entranceLineStyle, hasIdle, idleLineStyle, lyricTextShadow, motionLetterStyle, renderLyricContent } from './lyricsText';
import type { LyricsOverlayTemplateConfig } from '../../../shared/overlayTemplates';
import {
  buildLyricPages,
  countdownState,
  lineFillProgress,
  pageForLine,
  resolvePageState,
  karaokeState,
  MOTION_MS,
  motionMsFor,
  type LyricsEngine,
} from '../../../shared/lyricsEngine';

/**
 * The parts of the lyrics overlay that the shared lyrics building blocks add: how one line draws
 * (reading positions, estimated fill, shrink to fit, countdown dots), the Pages display mode, and Scroll
 * in vertical writing. Horizontal Scroll stays in OverlayTemplateRenderers, unchanged for old designs.
 */

/** Text that keeps to one row and shrinks until it fits the line's width (its height when vertical). */
const FitToLine: React.FC<{ vertical: boolean; children: React.ReactNode; deps: unknown[] }> = ({ vertical, children, deps }) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const fit = () => {
      inner.style.zoom = '1';
      const room = vertical ? outer.clientHeight : outer.clientWidth;
      const need = vertical ? inner.scrollHeight : inner.scrollWidth;
      inner.style.zoom = room > 0 && need > room ? String(Math.max(0.35, room / need)) : '1';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vertical, ...deps]);
  return (
    <div ref={outerRef} style={{ [vertical ? 'height' : 'width']: '100%', overflow: 'hidden' }}>
      <div ref={innerRef} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>{children}</div>
    </div>
  );
};

/** Three dots that count down to the next line after a long gap. */
const CountdownDots: React.FC<{ dots: number; color: string; size: number; vertical: boolean }> = ({ dots, color, size, vertical }) => {
  const dot = Math.max(8, Math.round(size * 0.28));
  return (
    <div className="kh-lyric-countdown" data-dots={dots} aria-hidden="true" style={{ display: 'flex', flexDirection: vertical ? 'column' : 'row', gap: Math.round(dot * 0.7), justifyContent: 'inherit', margin: vertical ? `0 0 0 ${dot}px` : `0 0 ${dot}px`, alignItems: 'center' }}>
      {[0, 1, 2].map((index) => (
        <span key={index} style={{ width: dot, height: dot, borderRadius: 999, background: color, opacity: index < dots ? 1 : 0.18, transition: 'opacity 200ms ease' }} />
      ))}
    </div>
  );
};

export interface LyricLineBodyProps {
  line: EditableLyricLine;
  index: number;
  lines: EditableLyricLine[];
  enriched: AlignedEnrichedLyricLine | undefined;
  config: LyricsOverlayTemplateConfig;
  engine: LyricsEngine;
  showFurigana: boolean;
  showRomaji: boolean;
  isActive: boolean;
  currentTime: number;
  /** Wrapped lines: even out rows and break Japanese at phrases (OBS 31+; older browsers just wrap). */
  balanced: boolean;
  countdownDots: number;
  fontSize: number;
  baseColor: string;
  /** The line has just appeared (Pages), or is on its way out. */
  entering?: boolean;
  leaving?: boolean;
  /** Off for lines that are not on screen, so hidden lines never animate. */
  onScreen?: boolean;
  /** The entrance time, shortened for quick lines (see motionMsFor). */
  motionMs?: number;
}

/** One lyric line's content: the countdown, the text with its readings, and the estimated fill over it. */
export const LyricLineBody: React.FC<LyricLineBodyProps> = ({
  line, index, lines, enriched, config, engine, showFurigana, showRomaji, isActive, currentTime, balanced, countdownDots, fontSize, baseColor, entering = false, leaving = false, onScreen = true, motionMs,
}) => {
  const vertical = engine.direction === 'vertical';
  const idle = onScreen && !leaving && hasIdle(engine, isActive);
  const letterStyle = motionLetterStyle(engine, { entering, leaving, idle, ms: motionMs });
  const content = renderLyricContent(line, enriched, showFurigana, showRomaji, config, engine, letterStyle);
  const filling = engine.estimatedFill && isActive;
  const progress = filling ? lineFillProgress(lines, index, currentTime) : 0;
  const hidden = `${((1 - progress) * 100).toFixed(2)}%`;
  const shrink = engine.longLines === 'shrink';
  // Shrink keeps one row (text-wrap would turn wrapping back on); otherwise the line wraps within its box.
  const wrapStyle: React.CSSProperties = shrink
    ? {}
    : { maxWidth: vertical ? undefined : '100%', maxHeight: vertical ? '100%' : undefined, ...(balanced ? { textWrap: 'balance', wordBreak: 'auto-phrase' } as React.CSSProperties : {}) };
  const text = (
    <div data-filling={filling ? '' : undefined} style={{ position: 'relative', display: 'inline-block', color: filling ? baseColor : undefined, ...wrapStyle, ...(idle ? idleLineStyle(engine, isActive) : undefined) }}>
      {content}
      {filling && (
        <div
          className="kh-lyric-fill"
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            color: config.activeColor,
            clipPath: vertical ? `inset(0 0 ${hidden} 0)` : `inset(0 ${hidden} 0 0)`,
            transition: 'clip-path 300ms linear',
          }}
        >
          {content}
        </div>
      )}
    </div>
  );
  return (
    <>
      {countdownDots > 0 && <CountdownDots dots={countdownDots} color={config.activeColor} size={fontSize} vertical={vertical} />}
      {shrink
        ? <FitToLine vertical={vertical} deps={[line.text, fontSize, showFurigana, showRomaji, config.letterSpacing]}>{text}</FitToLine>
        : text}
    </>
  );
};

/** Keyframes for entrances and idle motion. */
const ENGINE_CSS = LYRICS_MOTION_CSS;

interface EngineViewProps {
  config: LyricsOverlayTemplateConfig;
  engine: LyricsEngine;
  status: SongMeta['lyrics_status'];
  lines: EditableLyricLine[];
  currentTime: number;
  enrichedLines?: AlignedEnrichedLyricLine[] | null;
  showFurigana: boolean;
  showRomaji: boolean;
  timingAnchorIndex: number;
  activeTextIndex: number;
  /** For lyrics without timing: the line the app shows. */
  textOnlyLine: number;
  /** Each line sits on its own card (Card pop). */
  lineFrame?: React.CSSProperties;
}

/** Measures how wide a line would be on one row, to decide whether it needs both rows. */
function useLineMeasure(config: LyricsOverlayTemplateConfig) {
  const canvas = useMemo(() => document.createElement('canvas'), []);
  return (text: string) => {
    const context = canvas.getContext('2d');
    if (!context) return 0;
    context.font = `850 ${config.activeFontSize}px ${config.fontFamily || 'sans-serif'}`;
    return context.measureText(text).width + Math.max(0, text.length - 1) * config.letterSpacing;
  };
}

/** A page on its way out: what it showed, kept on screen while its exit plays. */
interface LeavingPage { pageIndex: number; shown: number[] }

/** Keeps the page that was just replaced for `ms` milliseconds, so it can play its exit. */
function useLeavingPage(pageIndex: number, shown: number[], ms: number): LeavingPage | null {
  const previous = useRef<LeavingPage>({ pageIndex, shown });
  const [leaving, setLeaving] = useState<LeavingPage | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = { pageIndex, shown };
    if (before.pageIndex === pageIndex || before.pageIndex < 0 || ms <= 0) return;
    setLeaving(before);
    const timer = window.setTimeout(() => setLeaving(null), ms);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex, ms]);
  useEffect(() => {
    if (previous.current.pageIndex === pageIndex) previous.current = { pageIndex, shown };
  });
  return leaving && leaving.pageIndex !== pageIndex ? leaving : null;
}

/**
 * Pages: one or two lines at a time. The page comes on with its first line; with "follow" the second line
 * appears when it is sung, with "together" both show at once. The screen clears in long gaps.
 * Each line plays the entrance as it appears, and a replaced page plays it in reverse as it leaves.
 */
export const LyricsPagesView: React.FC<EngineViewProps> = ({
  config, engine, status, lines, currentTime, enrichedLines, showFurigana, showRomaji, activeTextIndex, textOnlyLine, lineFrame,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  const vertical = engine.direction === 'vertical';
  useLayoutEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const update = () => setRoom(vertical ? element.clientHeight : element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [vertical]);
  const measure = useLineMeasure(config);
  const twoRows = engine.pageLines === 2 && engine.longLines === 'next_row';
  const pages = useMemo(
    () => buildLyricPages(lines, engine.pageLines, twoRows && room > 0 ? (index) => measure(lines[index].text) > room - engine.lineOffset : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, engine.pageLines, twoRows, room, engine.lineOffset, config.activeFontSize, config.fontFamily, config.letterSpacing],
  );
  const state = status === 'synced'
    ? resolvePageState(lines, pages, currentTime, engine.pageReveal)
    : (() => {
      const pageIndex = pageForLine(pages, textOnlyLine);
      return { pageIndex, shown: pageIndex >= 0 ? pages[pageIndex].lines : [] };
    })();
  // The page clears when the line after its last one starts (the next page, or a gap). The motion fits the
  // shortest time any of its lines is on screen; the outgoing page's exit uses the same time.
  const motionMs = (() => {
    const page = state.pageIndex >= 0 ? pages[state.pageIndex] : null;
    if (status !== 'synced' || !page) return MOTION_MS[engine.motionSpeed];
    const clearsAt = lines[page.lines[page.lines.length - 1] + 1]?.timeSeconds;
    const starts = page.lines.map((index) => lines[index].timeSeconds);
    if (typeof clearsAt !== 'number' || starts.some((start) => typeof start !== 'number')) return MOTION_MS[engine.motionSpeed];
    return motionMsFor(engine, Math.min(...starts.map((start) => clearsAt - (start as number))));
  })();
  const leaving = useLeavingPage(state.pageIndex, state.shown, engine.entrance === 'none' ? 0 : motionMs);
  const countdown = status === 'synced' && engine.countdownDots ? countdownState(lines, currentTime) : null;
  const lineHeight = showFurigana ? 1.58 : 1.22;

  const layer = (pageIndex: number, shownLines: number[], isLeaving: boolean) => {
    const rows = pageIndex >= 0 && pages[pageIndex] ? pages[pageIndex].lines : [];
    return (
      <div
        key={`page-${pageIndex}-${isLeaving ? 'out' : 'in'}`}
        data-testid={isLeaving ? 'lyrics-page-leaving' : 'lyrics-page'}
        style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', ...engineTextStyle(engine) }}
      >
        {rows.map((index, position) => {
          const shown = shownLines.includes(index);
          const isActive = !isLeaving && (index === activeTextIndex || (status !== 'synced' && index === textOnlyLine));
          const isPast = isLeaving || (status === 'synced' && activeTextIndex >= 0 && index < activeTextIndex);
          const fontSize = isActive ? config.activeFontSize : config.inactiveFontSize;
          const baseColor = isActive && !engine.estimatedFill ? config.activeColor : isPast ? config.passedColor : config.inactiveColor;
          // On a card, the card floats rather than the text inside it (shimmer still runs letter by letter).
          const cardIdle = lineFrame && engine.idleMotion !== 'shimmer' && !isLeaving ? idleLineStyle(engine, isActive) : undefined;
          const lineEngine = cardIdle ? { ...engine, idleMotion: 'none' as const } : engine;
          const body = (
            <LyricLineBody
              line={lines[index]}
              index={index}
              lines={lines}
              enriched={enrichedLines?.[index]}
              config={config}
              engine={lineEngine}
              showFurigana={showFurigana}
              showRomaji={showRomaji}
              isActive={isActive}
              currentTime={currentTime}
              balanced
              countdownDots={!isLeaving && countdown?.lineIndex === index ? countdown.dots : 0}
              fontSize={fontSize}
              baseColor={config.inactiveColor}
              entering={shown && !isLeaving}
              leaving={isLeaving}
              motionMs={motionMs}
            />
          );
          return (
            <div
              key={`${index}-${shown}`}
              className="kh-lyric-line"
              data-state={isActive ? 'active' : isPast ? 'past' : 'upcoming'}
              data-lyric-line-index={isLeaving ? undefined : index}
              style={{
                color: baseColor,
                fontSize,
                fontWeight: isActive ? 850 : 600,
                lineHeight,
                marginBlockEnd: position === rows.length - 1 ? 0 : config.lineGap,
                paddingInlineStart: position > 0 ? engine.lineOffset * position : 0,
                visibility: shown ? 'visible' : 'hidden',
                opacity: shown ? (isActive ? 1 : 0.82) : 0,
                filter: config.inactiveBlur && !isActive ? `blur(${config.inactiveBlur}px)` : undefined,
                textShadow: lyricTextShadow(config, isActive),
                transition: 'color 180ms ease, opacity 220ms ease',
                overflowWrap: 'anywhere',
                letterSpacing: config.letterSpacing,
                ...(shown ? entranceLineStyle(engine, isLeaving, motionMs) : undefined),
              }}
            >
              {lineFrame ? <div className="kh-lyric-card" style={{ display: 'inline-block', maxWidth: '100%', boxSizing: 'border-box', ...lineFrame, ...cardIdle }}>{body}</div> : body}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={boxRef} data-testid="lyrics-pages" data-page={state.pageIndex} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <style>{ENGINE_CSS}</style>
      {leaving && layer(leaving.pageIndex, leaving.shown, true)}
      {layer(state.pageIndex, state.shown, false)}
    </div>
  );
};

/**
 * Scroll in vertical writing: columns run right to left and the active column is kept at the center.
 * The track is moved with a transform, since scroll positions in right-to-left flow differ between browsers.
 */
export const VerticalScrollView: React.FC<EngineViewProps> = ({
  config, engine, status, lines, currentTime, enrichedLines, showFurigana, showRomaji, timingAnchorIndex, activeTextIndex, textOnlyLine,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [shift, setShift] = useState(0);
  const anchor = status === 'synced' ? timingAnchorIndex : textOnlyLine;
  const countdown = status === 'synced' && engine.countdownDots ? countdownState(lines, currentTime) : null;
  const count = Math.max(1, Math.min(15, Math.round(config.lineCount || 5)));
  const before = Math.floor((count - 1) / 2);
  const after = count - 1 - before;
  const center = anchor >= 0 ? anchor : 0;

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const active = track.querySelector<HTMLElement>(`[data-lyric-line-index="${center}"]`);
    if (!active) return;
    const fromRight = track.offsetWidth - (active.offsetLeft + active.offsetWidth / 2);
    setShift(Math.max(0, fromRight));
  }, [center, lines.length, config.activeFontSize, config.inactiveFontSize, config.lineGap, config.letterSpacing, showFurigana, showRomaji, engine.lineOffset, engine.longLines]);

  const lineHeight = showFurigana ? 1.58 : 1.22;
  return (
    <div data-testid="lyrics-vertical-scroll" style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden' }}>
      <style>{ENGINE_CSS}</style>
      <div
        ref={trackRef}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          right: '50%',
          transform: `translateX(${shift}px)`,
          transition: config.animation === 'scroll' ? 'transform 420ms ease' : undefined,
          ...engineTextStyle(engine),
        }}
      >
        {lines.map((line, index) => {
          const isActive = index === activeTextIndex || (status !== 'synced' && index === textOnlyLine);
          const isPast = status === 'synced' && timingAnchorIndex >= 0 && index < timingAnchorIndex;
          const isVisible = config.lineMode === 'fill' || (index >= center - before && index <= center + after);
          const fontSize = isActive || index === timingAnchorIndex ? config.activeFontSize : config.inactiveFontSize;
          return (
            <div
              key={line.id}
              className="kh-lyric-line"
              data-state={isActive ? 'active' : isPast ? 'past' : 'upcoming'}
              data-lyric-line-index={index}
              style={{
                height: '100%',
                color: isActive && !engine.estimatedFill ? config.activeColor : isPast ? config.passedColor : config.inactiveColor,
                fontSize,
                fontWeight: isActive ? 850 : 600,
                lineHeight,
                minWidth: line.text.trim() ? undefined : Math.ceil(fontSize * lineHeight),
                marginBlockEnd: index === lines.length - 1 ? 0 : config.lineGap,
                paddingInlineStart: index % 2 === 1 ? engine.lineOffset : 0,
                visibility: isVisible ? 'visible' : 'hidden',
                opacity: isVisible ? isActive ? 1 : isPast ? 0.48 : 0.72 : 0,
                filter: config.inactiveBlur && !isActive ? `blur(${config.inactiveBlur}px)` : undefined,
                textShadow: lyricTextShadow(config, isActive),
                transition: config.animation === 'none' ? 'none' : 'color 180ms ease, opacity 180ms ease',
                overflowWrap: 'anywhere',
                letterSpacing: config.letterSpacing,
                boxSizing: 'border-box',
              }}
            >
              <LyricLineBody
                line={line}
                index={index}
                lines={lines}
                enriched={enrichedLines?.[index]}
                config={config}
                engine={engine}
                showFurigana={showFurigana}
                showRomaji={showRomaji}
                isActive={isActive}
                currentTime={currentTime}
                balanced
                countdownDots={countdown?.lineIndex === index ? countdown.dots : 0}
                fontSize={fontSize}
                baseColor={config.inactiveColor}
                onScreen={isVisible}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Karaoke (KTV): the line being sung fills from its unsung color to its sung color. Two rows alternate,
 * the first from the start and the second from the end, and the row not being sung shows the next line.
 * (Designs saved with the earlier One-line choice keep that value, and show as two rows too.)
 */
export const KaraokeView: React.FC<EngineViewProps> = ({
  config, engine, status, lines, currentTime, enrichedLines, showFurigana, showRomaji, textOnlyLine,
}) => {
  const rowCount = 2;
  const state = status === 'synced'
    ? karaokeState(lines, currentTime, rowCount)
    : (() => {
      const textLines = lines.map((line, index) => (line.text.trim() ? index : -1)).filter((index) => index >= 0);
      const focus = textLines.find((index) => index >= textOnlyLine) ?? textLines[textLines.length - 1];
      if (focus === undefined) return null;
      const next = textLines[textLines.indexOf(focus) + 1] ?? null;
      return { rows: [focus, next] as [number | null, number | null], focus, focusActive: true };
    })();
  const countdown = status === 'synced' && engine.countdownDots ? countdownState(lines, currentTime) : null;
  const lineHeight = showFurigana ? 1.58 : 1.22;
  const rows = state ? state.rows : [null, null];
  return (
    <div data-testid="lyrics-karaoke" data-rows={rowCount} style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', ...engineTextStyle(engine) }}>
      <style>{ENGINE_CSS}</style>
      {rows.map((index, row) => {
        const isFocus = state !== null && index === state.focus;
        const isActive = isFocus && state!.focusActive;
        const fontSize = isFocus ? config.activeFontSize : config.inactiveFontSize;
        const align = row === 0 ? 'start' : 'end';
        // A row's line stays until the line after it starts; its entrance fits that time.
        const start = index !== null ? lines[index].timeSeconds : null;
        const nextStart = index !== null ? lines[index + 1]?.timeSeconds : null;
        const lineMs = status === 'synced' && typeof start === 'number' && typeof nextStart === 'number' ? motionMsFor(engine, nextStart - start) : MOTION_MS[engine.motionSpeed];
        return (
          <div
            key={index === null ? `empty-${row}` : `${index}`}
            className="kh-lyric-line"
            data-state={isActive ? 'active' : 'upcoming'}
            data-lyric-line-index={index ?? undefined}
            data-row={row}
            style={{
              color: isActive && !engine.estimatedFill ? config.activeColor : config.inactiveColor,
              fontSize,
              fontWeight: isFocus ? 850 : 700,
              lineHeight,
              textAlign: align,
              marginBlockEnd: row === 0 ? config.lineGap : 0,
              visibility: index === null ? 'hidden' : 'visible',
              minBlockSize: Math.ceil(fontSize * lineHeight),
              opacity: 1,
              textShadow: lyricTextShadow(config, isActive),
              overflowWrap: 'anywhere',
              letterSpacing: config.letterSpacing,
              ...(index !== null ? entranceLineStyle(engine, false, lineMs) : undefined),
            }}
          >
            {index !== null && (
              <LyricLineBody
                line={lines[index]}
                index={index}
                lines={lines}
                enriched={enrichedLines?.[index]}
                config={config}
                engine={engine}
                showFurigana={showFurigana}
                showRomaji={showRomaji}
                isActive={isActive}
                currentTime={currentTime}
                balanced
                countdownDots={countdown?.lineIndex === index ? countdown.dots : 0}
                fontSize={fontSize}
                baseColor={config.inactiveColor}
                entering
                motionMs={lineMs}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};
