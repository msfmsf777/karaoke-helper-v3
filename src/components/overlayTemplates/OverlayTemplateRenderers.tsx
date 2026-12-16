import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { EditableLyricLine } from '../../library/lyrics';
import type { AlignedEnrichedLyricLine } from '../../../shared/lyrics';
import { EnrichedLyricLine, SongMeta } from '../../../shared/songTypes';
import {
  LyricsOverlayDesign,
  LyricsOverlayTemplateConfig,
  OverlayPlaybackMode,
  SetlistOverlayDesign,
  SetlistOverlayTemplateConfig,
} from '../../../shared/overlayTemplates';
import {
  getTextOnlyVisibleLineRange,
  resolveLyricTimingState,
  shouldRenderLyricsOverlayContent,
} from '../../../shared/lyricsOverlayState';
import {
  resolveScrollTopForTextOnlyLyricAnchor,
  type LyricLineLayout,
  type TextOnlyLyricScrollAnchor,
} from '../../../shared/lyricsScrollSync';
import i18nInstance from '../../i18n';
import { useOverlayExtras } from './OverlayExtrasLayer';
import { ChristmasOverlayLayer } from './ChristmasOverlayLayer';
import { christmasRootProps, useChristmasOverlay } from './christmasOverlay';
import { getDesignBox } from '../../../shared/overlayBox';
import { countdownState, resolveLyricsEngine } from '../../../shared/lyricsEngine';
import { KaraokeView, LyricLineBody, LyricsPagesView, VerticalScrollView } from './LyricsEngineViews';
import { lyricsLayoutEngine, lyricsLayoutOf, panelBackground } from '../../../shared/lyricsThemes';
import { LYRICS_MOTION_CSS, hasIdle, renderLyricContent } from './lyricsText';
import { grainTexture, scratchTexture } from './overlayTextures';
import { localizeOverlayDefaultText } from './overlayUiText';

export interface OverlaySongMetadata {
  id: string;
  title: string;
  artist?: string;
  type?: string;
  source?: string;
  duration?: number;
  thumbnailUrl?: string;
}

export interface OverlaySetlistState {
  queue: string[];
  currentIndex: number;
  songs: Record<string, OverlaySongMetadata>;
  isStreamWaiting: boolean;
  playbackMode: OverlayPlaybackMode;
  /** The song playing and how far in it is, in whole seconds. Only the Phone player reads it. */
  playback?: { songId: string; currentTime: number; isPlaying: boolean };
}

const localizeSetlistConfig = (t: TFunction, config: SetlistOverlayTemplateConfig): SetlistOverlayTemplateConfig => ({
  ...config,
  currentLabel: localizeOverlayDefaultText(t, config.currentLabel) ?? config.currentLabel,
  upcomingLabel: localizeOverlayDefaultText(t, config.upcomingLabel) ?? config.upcomingLabel,
  historyLabel: localizeOverlayDefaultText(t, config.historyLabel) ?? config.historyLabel,
  waitingText: localizeOverlayDefaultText(t, config.waitingText) ?? config.waitingText,
});

const overlayText = (key: string) => i18nInstance.t(key);

const SAMPLE_LINES: EditableLyricLine[] = [
  { id: 'sample-1', text: '夜明けのステージに光が差す', timeSeconds: 0 },
  { id: 'sample-2', text: '君の声が星空へ響いていく', timeSeconds: 1.2 },
  { id: 'sample-3', text: '夢の続きを今ここで歌おう', timeSeconds: 2.4 },
  { id: 'sample-4', text: '遠いメロディーも手を伸ばせば届く', timeSeconds: 3.6 },
  { id: 'sample-5', text: '最後のサビまで一緒に走ろう', timeSeconds: 4.8 },
  { id: 'sample-6', text: '明日の空へ拍手が舞い上がる', timeSeconds: 6 },
  { id: 'sample-7', text: 'また会える日を信じて笑う', timeSeconds: 7.2 },
];

const SAMPLE_ENRICHED_LINES: EnrichedLyricLine[] = [
  {
    original: '夜明けのステージに光が差す',
    romaji: 'yoake no suteeji ni hikari ga sasu',
    ruby: [
      { surface: '夜明け', furigana: 'よあけ' },
      { surface: 'のステージに', furigana: null },
      { surface: '光', furigana: 'ひかり' },
      { surface: 'が', furigana: null },
      { surface: '差す', furigana: 'さす' },
    ],
  },
  {
    original: '君の声が星空へ響いていく',
    romaji: 'kimi no koe ga hoshizora e hibiite iku',
    ruby: [
      { surface: '君', furigana: 'きみ' },
      { surface: 'の', furigana: null },
      { surface: '声', furigana: 'こえ' },
      { surface: 'が', furigana: null },
      { surface: '星空', furigana: 'ほしぞら' },
      { surface: 'へ', furigana: null },
      { surface: '響いて', furigana: 'ひびいて' },
      { surface: 'いく', furigana: null },
    ],
  },
  {
    original: '夢の続きを今ここで歌おう',
    romaji: 'yume no tsuzuki o ima koko de utaou',
    ruby: [
      { surface: '夢', furigana: 'ゆめ' },
      { surface: 'の', furigana: null },
      { surface: '続きを', furigana: 'つづきを' },
      { surface: '今', furigana: 'いま' },
      { surface: 'ここで', furigana: null },
      { surface: '歌おう', furigana: 'うたおう' },
    ],
  },
  {
    original: '遠いメロディーも手を伸ばせば届く',
    romaji: 'tooi merodii mo te o nobaseba todoku',
    ruby: [
      { surface: '遠い', furigana: 'とおい' },
      { surface: 'メロディーも', furigana: null },
      { surface: '手', furigana: 'て' },
      { surface: 'を', furigana: null },
      { surface: '伸ばせば', furigana: 'のばせば' },
      { surface: '届く', furigana: 'とどく' },
    ],
  },
  {
    original: '最後のサビまで一緒に走ろう',
    romaji: 'saigo no sabi made issho ni hashirou',
    ruby: [
      { surface: '最後', furigana: 'さいご' },
      { surface: 'のサビまで', furigana: null },
      { surface: '一緒', furigana: 'いっしょ' },
      { surface: 'に', furigana: null },
      { surface: '走ろう', furigana: 'はしろう' },
    ],
  },
  {
    original: '明日の空へ拍手が舞い上がる',
    romaji: 'ashita no sora e hakushu ga maiagaru',
    ruby: [
      { surface: '明日', furigana: 'あした' },
      { surface: 'の', furigana: null },
      { surface: '空', furigana: 'そら' },
      { surface: 'へ', furigana: null },
      { surface: '拍手', furigana: 'はくしゅ' },
      { surface: 'が', furigana: null },
      { surface: '舞い上がる', furigana: 'まいあがる' },
    ],
  },
  {
    original: 'また会える日を信じて笑う',
    romaji: 'mata aeru hi o shinjite warau',
    ruby: [
      { surface: 'また', furigana: null },
      { surface: '会える', furigana: 'あえる' },
      { surface: '日', furigana: 'ひ' },
      { surface: 'を', furigana: null },
      { surface: '信じて', furigana: 'しんじて' },
      { surface: '笑う', furigana: 'わらう' },
    ],
  },
];

export const SAMPLE_SETLIST_STATE: OverlaySetlistState = {
  queue: [
    'sample-current',
    'sample-next-1',
    'sample-next-2',
    'sample-next-3',
    'sample-next-4',
    'sample-next-5',
    'sample-next-6',
    'sample-history-1',
    'sample-history-2',
  ],
  currentIndex: 0,
  isStreamWaiting: false,
  playbackMode: 'normal',
  playback: { songId: 'sample-current', currentTime: 72, isPlaying: true },
  songs: {
    'sample-current': {
      id: 'sample-current',
      title: 'Signal - Demo Live',
      artist: 'KHelper',
      type: '原曲',
      source: 'youtube',
      duration: 226,
    },
    'sample-next-1': {
      id: 'sample-next-1',
      title: 'Blue Hour',
      artist: 'Sample Singer',
      type: '伴奏',
      source: 'file',
      duration: 241,
    },
    'sample-next-2': {
      id: 'sample-next-2',
      title: 'Midnight Request',
      artist: 'Guest',
      type: '原曲',
      source: 'youtube',
      duration: 208,
    },
    'sample-next-3': {
      id: 'sample-next-3',
      title: 'Encore Melody',
      artist: 'KHelper',
      type: '原曲',
      source: 'file',
      duration: 255,
    },
    'sample-next-4': {
      id: 'sample-next-4',
      title: 'Long Title Preview For Scrolling Reserve Area',
      artist: 'Viewer A',
      type: '原曲',
      source: 'youtube',
      duration: 198,
    },
    'sample-next-5': {
      id: 'sample-next-5',
      title: 'Next Stage',
      artist: 'Viewer B',
      type: '伴奏',
      source: 'file',
      duration: 232,
    },
    'sample-next-6': {
      id: 'sample-next-6',
      title: 'Final Request',
      artist: 'Viewer C',
      type: '原曲',
      source: 'youtube',
      duration: 215,
    },
    'sample-history-1': {
      id: 'sample-history-1',
      title: 'Opening Song',
      artist: 'KHelper',
      type: '原曲',
      source: 'file',
      duration: 189,
    },
    'sample-history-2': {
      id: 'sample-history-2',
      title: 'Warm Up Tune',
      artist: 'KHelper',
      type: '伴奏',
      source: 'file',
      duration: 203,
    },
  },
};

export function getSampleLyrics() {
  return {
    status: 'synced' as SongMeta['lyrics_status'],
    lines: SAMPLE_LINES,
    currentTime: 2.4,
    enrichedLines: SAMPLE_ENRICHED_LINES,
  };
}

const getVisibleLineRange = (
  lineCount: number,
  currentIdx: number,
  config: LyricsOverlayTemplateConfig
) => {
  if (lineCount <= 0) {
    return { start: 0, end: -1 };
  }

  if (config.lineMode === 'fill') {
    return { start: 0, end: Math.max(0, lineCount - 1) };
  }

  const fallbackIndex = currentIdx >= 0 ? currentIdx : 0;
  const count = Math.max(1, Math.min(15, Math.round(config.lineCount || 5)));
  const before = Math.floor((count - 1) / 2);
  const after = count - 1 - before;
  const start = Math.max(0, fallbackIndex - before);
  const end = Math.min(lineCount - 1, fallbackIndex + after);
  return { start, end };
};

const getOffsetTopWithin = (element: HTMLElement, ancestor: HTMLElement) => {
  let offsetTop = 0;
  let node: HTMLElement | null = element;

  while (node && node !== ancestor) {
    offsetTop += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }

  return node === ancestor ? offsetTop : null;
};

const getTextOnlyLineLayouts = (container: HTMLElement): LyricLineLayout[] => {
  const containerRect = container.getBoundingClientRect();
  return Array.from(container.querySelectorAll<HTMLElement>('[data-lyric-line-index]'))
    .map((element) => {
      const index = Number(element.dataset.lyricLineIndex);
      const rect = element.getBoundingClientRect();
      if (!Number.isInteger(index) || rect.height <= 0) return null;
      return {
        index,
        top: container.scrollTop + rect.top - containerRect.top,
        height: rect.height,
      };
    })
    .filter((layout): layout is LyricLineLayout => layout !== null);
};

export const TemplatedLyricsOverlay: React.FC<{
  design: LyricsOverlayDesign;
  status: SongMeta['lyrics_status'];
  lines: EditableLyricLine[];
  currentTime: number;
  enrichedLines?: AlignedEnrichedLyricLine[] | null;
  furiganaEnabled: boolean;
  romajiEnabled: boolean;
  externalScrollTop?: number | null;
  externalScrollAnchor?: TextOnlyLyricScrollAnchor | null;
}> = ({ design, status, lines, currentTime, enrichedLines, furiganaEnabled, romajiEnabled, externalScrollTop, externalScrollAnchor }) => {
  const config = design.config;
  const extras = useOverlayExtras(design.config, config.fontFamily);
  const xmas = useChristmasOverlay();
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const { timingAnchorIndex, activeTextIndex } = resolveLyricTimingState(status, lines, currentTime);
  const visibleRange = getVisibleLineRange(lines.length, timingAnchorIndex, config);
  const textOnlyVisibleRange = getTextOnlyVisibleLineRange({
    lineCount: lines.length,
    anchorLineIndex: externalScrollAnchor?.anchorLineIndex ?? 0,
    maxVisibleLines: config.lineCount,
  });
  const showFurigana = config.furiganaPolicy === 'show' || (config.furiganaPolicy === 'follow_app' && furiganaEnabled);
  const showRomaji = config.romajiPolicy === 'show' || (config.romajiPolicy === 'follow_app' && romajiEnabled);
  const usesEntranceAnimation = config.animation === 'fade' || config.animation === 'slide' || config.animation === 'scale';
  const layoutId = lyricsLayoutOf(config);
  const engine = lyricsLayoutEngine(layoutId, resolveLyricsEngine(config));
  const engineView = layoutId === 'karaoke'
    ? KaraokeView
    : engine.displayMode === 'pages' ? LyricsPagesView : engine.direction === 'vertical' ? VerticalScrollView : null;
  // Caption box: the box is a translucent panel. Card pop: each line sits on its own card.
  const panel = layoutId === 'caption_box' || layoutId === 'card_pop'
    ? { background: panelBackground(config), borderRadius: config.panelRadius ?? 12, ...(config.panelBlur ? { backdropFilter: 'blur(14px)' } : {}) }
    : null;
  const countdown = engine.countdownDots && status === 'synced' ? countdownState(lines, currentTime) : null;

  useLayoutEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer || status !== 'synced') return;
    if (timingAnchorIndex < 0) {
      scrollContainer.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }

    const centerActiveLine = () => {
      const activeLine = activeLineRef.current;
      if (!activeLine || scrollContainer.clientHeight <= 0 || activeLine.offsetHeight <= 0) return;

      const activeOffsetTop = getOffsetTopWithin(activeLine, scrollContainer);
      if (activeOffsetTop === null) return;

      const activeCenter = activeOffsetTop + activeLine.offsetHeight / 2;
      const targetTop = activeCenter - scrollContainer.clientHeight / 2;
      const maxTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
      const nextTop = Math.max(0, Math.min(maxTop, targetTop));

      if (trackRef.current) {
        const originY = Math.max(0, activeCenter - trackRef.current.offsetTop);
        trackRef.current.style.transformOrigin = `center ${originY}px`;
      }

      scrollContainer.scrollTo({
        top: nextTop,
        behavior: config.animation === 'scroll' ? 'smooth' : 'auto',
      });
    };

    centerActiveLine();
    const frame = requestAnimationFrame(centerActiveLine);
    const settleTimer = usesEntranceAnimation
      ? window.setTimeout(centerActiveLine, config.animationDurationMs + 60)
      : 0;

    return () => {
      cancelAnimationFrame(frame);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, [
    timingAnchorIndex,
    status,
    config.lineMode,
    config.activeFontSize,
    config.inactiveFontSize,
    config.lineGap,
    config.animation,
    config.animationDurationMs,
    config.letterSpacing,
    config.romajiLetterSpacing,
    config.romajiMarginTop,
    showFurigana,
    showRomaji,
    usesEntranceAnimation,
    lines.length,
  ]);

  useLayoutEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer || status !== 'text_only' || externalScrollTop === null || externalScrollTop === undefined) return;

    const maxTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
    const anchorScrollTop = resolveScrollTopForTextOnlyLyricAnchor({
      anchor: externalScrollAnchor ?? null,
      lineLayouts: getTextOnlyLineLayouts(scrollContainer),
      viewportHeight: scrollContainer.clientHeight,
      maxScrollTop: maxTop,
    });

    if (anchorScrollTop !== null) {
      scrollContainer.scrollTop = anchorScrollTop;
      return;
    }

    scrollContainer.scrollTop = Math.max(0, Math.min(maxTop, externalScrollTop));
  }, [
    externalScrollAnchor,
    externalScrollTop,
    status,
    lines.length,
    config.inactiveFontSize,
    config.lineGap,
    config.letterSpacing,
    config.romajiLetterSpacing,
    config.romajiMarginTop,
    showFurigana,
    showRomaji,
  ]);

  if (!shouldRenderLyricsOverlayContent(status, lines)) {
    return null;
  }

  return (
    <div
      className="kh-overlay kh-lyrics"
      data-layout={layoutId}
      data-lyrics={status}
      data-display={engine.displayMode}
      data-direction={engine.direction}
      {...extras?.rootProps}
      {...christmasRootProps(xmas)}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: config.fontFamily,
        color: config.inactiveColor,
        background: 'transparent',
        // Keeps the Christmas snow, drawn behind the lyrics, inside this box.
        ...(xmas ? { isolation: 'isolate' as const } : null),
        ...extras?.rootStyle,
      }}
    >
      {extras?.before}
      {extras?.after}
      {xmas && <ChristmasOverlayLayer effects={xmas} kind="lyrics" boxed={Boolean(getDesignBox(config))} />}
      {!engineView && engine.idleMotion !== 'none' && <style>{LYRICS_MOTION_CSS}</style>}
      <style>{`
        @keyframes khelperObsLyricFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes khelperObsLyricSlide { from { opacity: 0; transform: translateX(${Math.round(24 * config.animationIntensity)}px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes khelperObsLyricScale { from { opacity: 0; transform: scale(${Math.max(0.85, 1 - config.animationIntensity * 0.15)}); } to { opacity: 1; transform: scale(1); } }
      `}</style>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          // In a box the box is the content area; on the full canvas the lyrics keep clear of the edges.
          padding: getDesignBox(config) ? 16 : 'clamp(28px, 5vw, 72px)',
          boxSizing: 'border-box',
          pointerEvents: 'none',
          ...(layoutId === 'caption_box' && panel ? { ...panel, padding: getDesignBox(config) ? '12px 28px' : 'clamp(18px, 3vw, 40px)' } : null),
        }}
        data-testid={layoutId === 'caption_box' ? 'lyrics-caption-panel' : undefined}
      >
        {engineView ? React.createElement(engineView, {
          config,
          engine,
          status,
          lines,
          currentTime,
          enrichedLines,
          showFurigana,
          showRomaji,
          timingAnchorIndex,
          activeTextIndex,
          textOnlyLine: externalScrollAnchor?.anchorLineIndex ?? 0,
          lineFrame: layoutId === 'card_pop' && panel ? { ...panel, padding: '0.35em 0.9em' } : undefined,
        }) : (
        <div
          ref={scrollRef}
          style={{
            width: '100%',
            height: '100%',
            position: 'relative',
            overflow: 'hidden',
            textAlign: engine.textAlign,
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            maskImage: config.lineMode === 'fill'
              ? 'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)'
              : undefined,
            WebkitMaskImage: config.lineMode === 'fill'
              ? 'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)'
              : undefined,
          }}
        >
          <div style={{ height: '50%', flexShrink: 0 }} />
          <div
            ref={trackRef}
            key={usesEntranceAnimation ? `${config.animation}-${timingAnchorIndex}` : 'lyric-scroll-track'}
            style={{
              width: '100%',
              transformOrigin: 'center center',
              animation: usesEntranceAnimation
                ? `khelperObsLyric${config.animation === 'fade' ? 'Fade' : config.animation === 'slide' ? 'Slide' : 'Scale'} ${config.animationDurationMs}ms ease both`
                : undefined,
            }}
          >
            {lines.map((line, index) => {
              const isActive = index === activeTextIndex;
              const isTimingAnchor = index === timingAnchorIndex;
              const isPast = status === 'synced' && timingAnchorIndex >= 0 && index < timingAnchorIndex;
              const isVisible = status !== 'synced'
                ? index >= textOnlyVisibleRange.start && index <= textOnlyVisibleRange.end
                : config.lineMode === 'fill'
                  || (index >= visibleRange.start && index <= visibleRange.end);
              const fontSize = isActive || isTimingAnchor ? config.activeFontSize : config.inactiveFontSize;
              const lineHeight = showFurigana ? 1.58 : 1.22;
              const isBlankLine = line.text.trim().length === 0;
              const textShadow = [
                config.strokeWidth > 0
                  ? `0 0 1px ${config.strokeColor}, -${config.strokeWidth}px 0 ${config.strokeColor}, ${config.strokeWidth}px 0 ${config.strokeColor}, 0 -${config.strokeWidth}px ${config.strokeColor}, 0 ${config.strokeWidth}px ${config.strokeColor}`
                  : '',
                isActive && config.glowStrength > 0
                  ? `0 0 ${Math.round(30 * config.glowStrength)}px ${config.glowColor}`
                  : '',
              ].filter(Boolean).join(', ');

              return (
                <div
                  key={line.id}
                  ref={isTimingAnchor ? activeLineRef : null}
                  className="kh-lyric-line"
                  data-state={isActive ? 'active' : isPast ? 'past' : 'upcoming'}
                  data-blank={isBlankLine ? 'true' : undefined}
                  data-lyric-line-index={index}
                  style={{
                    color: isActive && !engine.estimatedFill ? config.activeColor : isPast ? config.passedColor : config.inactiveColor,
                    fontSize,
                    fontWeight: isActive ? 850 : 600,
                    lineHeight,
                    minHeight: isBlankLine ? Math.ceil(fontSize * lineHeight) : undefined,
                    marginBottom: index === lines.length - 1 ? 0 : config.lineGap,
                    visibility: isVisible ? 'visible' : 'hidden',
                    opacity: isVisible ? isActive ? 1 : isPast ? 0.48 : 0.72 : 0,
                    filter: config.inactiveBlur && !isActive ? `blur(${config.inactiveBlur}px)` : undefined,
                    textShadow: textShadow || undefined,
                    transition: config.animation === 'none' ? 'none' : 'color 180ms ease, opacity 180ms ease',
                    overflowWrap: 'anywhere',
                    letterSpacing: config.letterSpacing,
                    paddingInlineStart: engine.lineOffset > 0 && index % 2 === 1 ? engine.lineOffset : undefined,
                  }}
                >
                  {engine.estimatedFill || engine.longLines === 'shrink' || countdown?.lineIndex === index || (isVisible && hasIdle(engine, isActive)) ? (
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
                      balanced={false}
                      countdownDots={countdown?.lineIndex === index ? countdown.dots : 0}
                      fontSize={fontSize}
                      baseColor={config.inactiveColor}
                      onScreen={isVisible}
                    />
                  ) : renderLyricContent(line, enrichedLines?.[index], showFurigana, showRomaji, config, engine)}
                </div>
              );
            })}
          </div>
          <div style={{ height: '50%', flexShrink: 0 }} />
        </div>
        )}
      </div>
    </div>
  );
};

const getFrameStyle = (config: SetlistOverlayTemplateConfig): React.CSSProperties => {
  const opacity = alphaValue(config.overallOpacity);
  const base: React.CSSProperties = {
    borderRadius: config.outerRadius,
    border: '1px solid transparent',
  };
  const isLightPanel = config.presetId === 'clean_white';

  if (config.frameStyle === 'solid') {
    return {
      ...base,
      background: isLightPanel ? withAlpha('#ffffff', opacity) : withAlpha('#080c12', opacity),
      borderColor: isLightPanel ? 'rgba(17,24,39,0.18)' : 'rgba(255,255,255,0.12)',
      boxShadow: isLightPanel ? '0 18px 46px rgba(0,0,0,0.18)' : undefined,
    };
  }
  if (config.frameStyle === 'glass') {
    return { ...base, background: withAlpha('#080e16', opacity), borderColor: 'rgba(255,255,255,0.22)', backdropFilter: 'blur(8px)' };
  }
  if (config.frameStyle === 'neon') {
    return {
      ...base,
      background: withAlpha('#000000', opacity),
      borderColor: config.accentColor,
      boxShadow: `0 0 20px ${config.accentColor}66`,
    };
  }
  return base;
};

const formatElapsed = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

const formatDuration = (seconds?: number) => {
  if (!Number.isFinite(seconds) || !seconds || seconds <= 0) return '--:--';
  const safe = Math.floor(seconds);
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

const setlistScrollSpeedToPixels = (speed: number) => {
  const safeSpeed = Math.max(1, Math.min(10, Number(speed) || 1));
  return 42 + safeSpeed * 12;
};

const SetlistRow: React.FC<{
  song: OverlaySongMetadata;
  index?: number;
  config: SetlistOverlayTemplateConfig;
  active?: boolean;
  waitingNext?: boolean;
  state?: 'history';
}> = ({ song, index, config, active, waitingNext, state }) => {
  const showNumber = Boolean(config.showNumbering && !active && index !== undefined);

  return (
    <div
      className="kh-song"
      data-state={active ? 'current' : waitingNext ? 'next' : state ?? 'upcoming'}
      data-index={index}
      style={{
        display: 'grid',
        gridTemplateColumns: `${showNumber ? '34px ' : ''}${config.showThumbnails ? '42px ' : ''}minmax(0,1fr)${config.showDuration ? ' 54px' : ''}`,
        gap: 10,
        alignItems: 'center',
        padding: config.density === 'compact' ? '6px 8px' : '9px 10px',
        borderRadius: config.innerRadius,
        background: active || waitingNext ? `${config.accentColor}22` : 'rgba(255,255,255,0.04)',
        color: config.textColor,
        minWidth: 0,
        border: waitingNext ? `1px solid ${config.accentColor}66` : '1px solid transparent',
        animation: getSetlistChangeAnimation(config),
      }}
    >
    {showNumber && (
      <div className="kh-song-number" style={{
        width: 26,
        height: 26,
        borderRadius: 8,
        display: 'grid',
        placeItems: 'center',
        background: active || waitingNext ? config.accentColor : 'rgba(255,255,255,0.1)',
        color: active || waitingNext ? '#071015' : config.secondaryColor,
        fontWeight: 800,
        fontSize: 12,
      }}>
        {index}
      </div>
    )}
    {config.showThumbnails && (
      <div className="kh-song-thumb" style={{
        width: 38,
        height: 38,
        borderRadius: config.templateId === 'record_card' ? '50%' : Math.min(14, config.innerRadius),
        overflow: 'hidden',
        background: 'rgba(255,255,255,0.1)',
      }}>
        {song.thumbnailUrl && (
          <img src={song.thumbnailUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        )}
      </div>
    )}
    <div style={{ minWidth: 0 }}>
      <div className="kh-song-title" style={{
        fontSize: active ? 24 : config.density === 'compact' ? 15 : 17,
        fontWeight: active ? 850 : 700,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}>
        {song.title}
      </div>
      {config.showArtist && (
        <div className="kh-song-artist" style={{
          color: config.secondaryColor,
          fontSize: active ? 15 : 12,
          marginTop: 2,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}>
          {song.artist || 'Unknown Artist'}
        </div>
      )}
    </div>
    {config.showDuration && (
      <div className="kh-song-duration" style={{
        color: config.accentColor,
        fontSize: 12,
        fontWeight: 800,
        textAlign: 'center',
      }}>
        {formatDuration(song.duration)}
      </div>
    )}
  </div>
  );
};

const SetlistAnimationStyles: React.FC = () => (
  <style>{`
    @keyframes khelperSetlistFade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes khelperSetlistSlide { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes khelperSetlistDiskSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes khelperSetlistTicker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
    @keyframes khelperSetlistTextMarquee { 0%, 12% { transform: translateX(0); } 88%, 100% { transform: translateX(calc(-50% - 14px)); } }
    @keyframes khelperSetlistLightBreathe { 0%, 100% { opacity: .42; transform: scale(.92); } 50% { opacity: 1; transform: scale(1.08); } }
    @keyframes khelperSetlistLightFlash { 0%, 48%, 100% { opacity: .36; } 50%, 72% { opacity: 1; } }
    @keyframes khelperSetlistLightChase { 0% { filter: brightness(.72); } 35% { filter: brightness(1.75); } 70%, 100% { filter: brightness(.72); } }
    @keyframes khelperSetlistCardSlide { from { opacity: 0; transform: translateX(42px) rotate(-4deg); } to { opacity: 1; transform: translateX(0) rotate(var(--khelper-card-tilt, -1deg)); } }
  `}</style>
);

const getSetlistChangeAnimation = (config: SetlistOverlayTemplateConfig): React.CSSProperties['animation'] => {
  if (config.changeAnimation === 'none') return undefined;
  return `khelperSetlist${config.changeAnimation === 'fade' ? 'Fade' : 'Slide'} 260ms ease both`;
};

const getSetlistCurrentAnimationKey = (
  state: OverlaySetlistState,
  current: ReturnType<typeof getSetlistCurrentDisplay>
) => `${state.isStreamWaiting ? 'waiting' : 'playing'}-${current.song?.id ?? 'empty'}-${current.title}`;

const ScrollingText: React.FC<{
  text: string;
  threshold?: number;
  style?: React.CSSProperties;
  className?: string;
}> = ({ text, threshold = 24, style, className }) => {
  const shouldScroll = Array.from(text || '').length > threshold;
  return (
    <div className={className} style={{ ...style, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: shouldScroll ? undefined : 'ellipsis' }}>
      {shouldScroll ? (
        <span style={{
          display: 'inline-flex',
          gap: 28,
          minWidth: 'max-content',
          animation: 'khelperSetlistTextMarquee 12s ease-in-out infinite',
        }}>
          <span>{text}</span>
          <span>{text}</span>
        </span>
      ) : text}
    </div>
  );
};

const AutoScrollArea: React.FC<{
  enabled: boolean;
  speed: number;
  pauseMs: number;
  children: React.ReactNode;
}> = ({ enabled, speed, pauseMs, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const speedRef = useRef(setlistScrollSpeedToPixels(speed));
  const pauseRef = useRef(pauseMs);
  const virtualScrollTopRef = useRef(0);
  const directionRef = useRef<1 | -1>(1);
  const pauseUntilRef = useRef(0);
  const lastMaxScrollRef = useRef(0);

  useEffect(() => {
    speedRef.current = setlistScrollSpeedToPixels(speed);
  }, [speed]);

  useEffect(() => {
    pauseRef.current = pauseMs;
  }, [pauseMs]);

  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) {
      virtualScrollTopRef.current = 0;
      directionRef.current = 1;
      pauseUntilRef.current = 0;
      lastMaxScrollRef.current = 0;
      if (element) element.scrollTop = 0;
      return;
    }

    let frame = 0;
    let last = performance.now();
    virtualScrollTopRef.current = Math.max(0, element.scrollTop);
    directionRef.current = 1;
    pauseUntilRef.current = last + pauseRef.current;
    lastMaxScrollRef.current = Math.max(0, element.scrollHeight - element.clientHeight);

    const tick = (now: number) => {
      const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
      const previousMaxScroll = lastMaxScrollRef.current;
      lastMaxScrollRef.current = maxScroll;

      if (maxScroll <= 1) {
        virtualScrollTopRef.current = 0;
        element.scrollTop = 0;
        last = now;
        frame = requestAnimationFrame(tick);
        return;
      }

      if (previousMaxScroll !== maxScroll) {
        virtualScrollTopRef.current = Math.min(Math.max(0, virtualScrollTopRef.current), maxScroll);
      }

      if (now >= pauseUntilRef.current) {
        const delta = Math.min(Math.max((now - last) / 1000, 0), 0.1);
        let nextScrollTop = virtualScrollTopRef.current + directionRef.current * speedRef.current * delta;

        if (nextScrollTop >= maxScroll) {
          nextScrollTop = maxScroll;
          directionRef.current = -1;
          pauseUntilRef.current = now + pauseRef.current;
        } else if (nextScrollTop <= 0) {
          nextScrollTop = 0;
          directionRef.current = 1;
          pauseUntilRef.current = now + pauseRef.current;
        }

        virtualScrollTopRef.current = nextScrollTop;
        element.scrollTop = nextScrollTop;
      }

      last = now;
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [enabled]);

  return (
    <div ref={ref} style={{ overflow: 'hidden', minHeight: 0, height: '100%' }}>
      {children}
    </div>
  );
};

interface SetlistViewData {
  currentSong: OverlaySongMetadata | null;
  upcomingStart: number;
  upcomingSongs: OverlaySongMetadata[];
  historySongs: OverlaySongMetadata[];
  waitingSong: OverlaySongMetadata | null;
}

const getSetlistCurrentDisplay = (
  config: SetlistOverlayTemplateConfig,
  state: OverlaySetlistState,
  view: SetlistViewData
) => {
  const song = state.isStreamWaiting
    ? config.emptyState === 'waiting' && config.showWaitingSongTitle
      ? view.waitingSong
      : null
    : view.currentSong;
  const label = state.isStreamWaiting
    ? config.emptyState === 'waiting'
      ? config.waitingText || config.currentLabel
      : '...'
    : config.currentLabel;

  return {
    song,
    label,
    title: song?.title || '...',
    artist: song?.artist || 'Unknown Artist',
  };
};

const alphaHex = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, '0');

const alphaValue = (value: number) => Math.max(0, Math.min(1, Number(value) || 0));

const withAlpha = (color: string, alpha: number) => {
  const safeAlpha = alphaValue(alpha);
  const hex = color.trim().match(/^#([\da-f]{6})$/i);
  if (hex) {
    const value = hex[1];
    return `rgba(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)}, ${safeAlpha})`;
  }

  const rgba = color.trim().match(/^rgba\(([^,]+),\s*([^,]+),\s*([^,]+),\s*[^)]+\)$/i);
  if (rgba) return `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${safeAlpha})`;

  return color;
};

const getTickerDuration = (speed: number) => `${Math.max(10, 42 - Math.max(1, Math.min(10, speed)) * 3)}s`;

const getTextEffectStyle = (config: SetlistOverlayTemplateConfig): React.CSSProperties => {
  if (config.templateOptions.textEffect === 'lcd') {
    return {
      letterSpacing: 1,
      textShadow: `0 0 10px ${config.accentColor}66`,
      fontVariantNumeric: 'tabular-nums',
    };
  }
  if (config.templateOptions.textEffect === 'pixel') {
    return {
      letterSpacing: 1.4,
      textShadow: `1px 0 ${config.accentColor}55, 0 1px ${config.accentColor}44`,
      imageRendering: 'pixelated',
      fontVariantNumeric: 'tabular-nums',
    };
  }
  return {};
};

const getLightColor = (config: SetlistOverlayTemplateConfig, index: number) => {
  if (config.templateOptions.lightPalette === 'warm') {
    return ['#facc15', '#fb923c', '#fff7ad'][index % 3];
  }
  if (config.templateOptions.lightPalette === 'cool') {
    return ['#38bdf8', '#818cf8', '#a5f3fc'][index % 3];
  }
  if (config.templateOptions.lightPalette === 'rainbow' || config.templateOptions.lightAnimation === 'rainbow') {
    return ['#fb7185', '#facc15', '#34d399', '#38bdf8', '#a78bfa'][index % 5];
  }
  return config.accentColor;
};

export const TemplatedSetlistOverlay: React.FC<{
  design: SetlistOverlayDesign;
  state: OverlaySetlistState;
  preview?: boolean;
}> = ({ design, state, preview = false }) => {
  const { t } = useTranslation();
  const config = useMemo(() => localizeSetlistConfig(t, design.config), [design.config, t]);
  const extras = useOverlayExtras(design.config, config.fontFamily);
  const xmas = useChristmasOverlay();
  const currentSong = !state.isStreamWaiting && state.queue[state.currentIndex]
    ? state.songs[state.queue[state.currentIndex]]
    : null;
  const upcomingStart = state.isStreamWaiting ? state.currentIndex : state.currentIndex + 1;
  const upcomingSongs = state.queue.slice(Math.max(0, upcomingStart))
    .map((id) => state.songs[id])
    .filter(Boolean);
  const historySongs = state.queue.slice(0, Math.max(0, state.currentIndex)).reverse()
    .map((id) => state.songs[id])
    .filter(Boolean);
  const waitingSong = state.isStreamWaiting && state.queue[upcomingStart]
    ? state.songs[state.queue[upcomingStart]]
    : null;
  const view: SetlistViewData = {
    currentSong,
    upcomingStart,
    upcomingSongs,
    historySongs,
    waitingSong,
  };
  const renderWithOpacity = (content: React.ReactNode) => (
    <div
      className="kh-overlay kh-setlist"
      data-layout={config.templateId}
      data-waiting={state.isStreamWaiting ? 'true' : undefined}
      {...extras?.rootProps}
      {...christmasRootProps(xmas)}
      style={{
        width: '100%',
        height: '100%',
        background: 'transparent',
        overflow: 'hidden',
        ...extras?.rootStyle,
        // The Christmas layer fills this box.
        ...(xmas ? { position: 'relative' as const } : null),
      }}
    >
      {extras?.before}
      {content}
      {extras?.after}
      {xmas && <ChristmasOverlayLayer effects={xmas} kind="setlist" boxed={Boolean(getDesignBox(design.config))} />}
    </div>
  );

  if (config.templateId === 'compact_strip') {
    return renderWithOpacity(<CompactStripSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'neon_signboard') {
    return renderWithOpacity(<NeonSignboardSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'countdown_counter') {
    return renderWithOpacity(<CountdownCounterSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'index_grid') {
    return renderWithOpacity(<IndexGridSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'pager_console') {
    return renderWithOpacity(<PagerConsoleSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'phone_player') {
    return renderWithOpacity(<PhonePlayerSetlist config={config} state={state} view={view} />);
  }

  if (config.templateId === 'cassette_deck') {
    return renderWithOpacity(<CassetteDeckSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'stage_marquee') {
    return renderWithOpacity(<StageMarqueeSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'photo_stack') {
    return renderWithOpacity(<PhotoStackSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'vertical_column') {
    return renderWithOpacity(<VerticalColumnSetlist config={config} state={state} view={view} preview={preview} />);
  }

  if (config.templateId === 'spinning_disk_list') {
    return renderWithOpacity(<SpinningDiskListSetlist config={config} state={state} view={view} preview={preview} />);
  }

  const hasUpcoming = config.showUpcoming;
  const hasHistory = config.templateId !== 'record_card' && config.showHistory;
  const reserveFlex = hasUpcoming && hasHistory ? 2 : 1;
  const historyFlex = hasUpcoming && hasHistory ? 1 : 1;

  return renderWithOpacity(
    <div
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        padding: preview ? 26 : 0,
        background: 'transparent',
        color: config.textColor,
        fontFamily: config.fontFamily,
        overflow: 'hidden',
      }}
    >
      <SetlistAnimationStyles />
      <div
        style={{
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          padding: preview ? 20 : 12,
          display: 'flex',
          flexDirection: 'column',
          gap: config.density === 'compact' ? 12 : 18,
          ...getFrameStyle(config),
        }}
      >
        {config.showCurrent && (
          <Section label={config.currentLabel} config={config} flex="0 0 auto" showCount={false} section="current">
            {currentSong ? (
              <SetlistRow song={currentSong} config={config} active />
            ) : (
              <WaitingCurrent
                text={config.emptyState === 'waiting'
                  ? (config.waitingText || (state.playbackMode === 'stream' ? overlayText('overlays.defaults.waitingNext') : overlayText('overlays.defaults.notPlaying')))
                  : '...'}
                song={config.emptyState === 'waiting' && config.showWaitingSongTitle ? waitingSong : null}
                config={config}
              />
            )}
          </Section>
        )}

        {(hasUpcoming || hasHistory) && (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: config.density === 'compact' ? 12 : 18 }}>
            {hasUpcoming && (
              <Section label={config.upcomingLabel} count={upcomingSongs.length} config={config} flex={`${reserveFlex} 1 0`} section="upcoming">
                {upcomingSongs.length ? (
                  <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: config.density === 'compact' ? 6 : 8 }}>
                      {upcomingSongs.map((song, index) => (
                        <SetlistRow
                          key={`${song.id}-${index}`}
                          song={song}
                          index={upcomingStart + index + 1}
                          config={config}
                          waitingNext={state.isStreamWaiting && index === 0}
                        />
                      ))}
                    </div>
                  </AutoScrollArea>
                ) : config.emptyState === 'waiting' ? (
                  <EmptyText text={overlayText('overlays.defaults.noUpcoming')} color={config.secondaryColor} />
                ) : null}
              </Section>
            )}

            {hasHistory && (
              <Section label={config.historyLabel} count={historySongs.length} config={config} flex={`${historyFlex} 1 0`} section="history">
                {historySongs.length ? (
                  <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: config.density === 'compact' ? 6 : 8 }}>
                      {historySongs.map((song, index) => (
                        <SetlistRow key={`${song.id}-${index}`} song={song} config={config} state="history" />
                      ))}
                    </div>
                  </AutoScrollArea>
                ) : config.emptyState === 'waiting' ? (
                  <EmptyText text={overlayText('overlays.defaults.noHistory')} color={config.secondaryColor} />
                ) : null}
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const CompactStripSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const current = getSetlistCurrentDisplay(config, state, view);
  if (config.templateOptions.stripArrangement === 'strip') return <CompactStripBar config={config} state={state} view={view} current={current} />;
  const stripHeight = preview ? config.presetId === 'minimal_text' ? '24%' : '32%' : '100%';
  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 28 : 0,
      display: 'flex',
      alignItems: preview ? 'flex-end' : 'stretch',
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: '100%',
        height: stripHeight,
        minHeight: preview ? 132 : 0,
        boxSizing: 'border-box',
        padding: preview
          ? config.presetId === 'tag_queue' ? '18px 22px' : '16px 20px'
          : config.presetId === 'tag_queue' ? '14px 18px' : '12px 16px',
        display: 'grid',
        gridTemplateColumns: config.showUpcoming ? 'minmax(240px, 0.42fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
        gap: 18,
        ...getFrameStyle(config),
        borderRadius: config.outerRadius,
      }}>
        <div
          className="kh-song"
          data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'}
          style={{
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          {config.showThumbnails && current.song?.thumbnailUrl && (
            <img className="kh-song-thumb" src={current.song.thumbnailUrl} alt="" style={{
              width: 76,
              height: 76,
              borderRadius: Math.min(18, config.innerRadius),
              objectFit: 'cover',
              boxShadow: `0 0 18px ${config.accentColor}44`,
            }} />
          )}
          <div style={{ minWidth: 0 }}>
            <div className="kh-label" style={{ color: config.accentColor, fontSize: 13, fontWeight: 900, letterSpacing: 1.6 }}>
              {current.label}
            </div>
            <div className="kh-song-title" style={{
              fontSize: 30,
              fontWeight: 900,
              lineHeight: 1.1,
              marginTop: 8,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}>
              {current.title}
            </div>
            {config.showArtist && current.song && (
              <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: 14, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {current.artist}
              </div>
            )}
          </div>
        </div>
        {config.showUpcoming && (
          <div className="kh-section" data-section="upcoming" style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="kh-section-header" style={{ display: 'flex', justifyContent: 'space-between', color: config.accentColor, fontSize: 12, fontWeight: 900, letterSpacing: 1.2 }}>
              <span className="kh-label">{config.upcomingLabel}</span>
              {config.showCounts && <span className="kh-count">{view.upcomingSongs.length}</span>}
            </div>
            <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignContent: 'flex-start',
                gap: 8,
              }}>
                {view.upcomingSongs.length ? view.upcomingSongs.map((song, index) => (
                  <div key={`${song.id}-${index}`} className="kh-song kh-song-title" data-state={state.isStreamWaiting && index === 0 ? 'next' : 'upcoming'} data-index={view.upcomingStart + index + 1} style={{
                    maxWidth: 220,
                    minWidth: 0,
                    padding: config.presetId === 'tag_queue' ? '8px 14px' : '7px 10px',
                    borderRadius: config.presetId === 'tag_queue' ? 999 : config.innerRadius,
                    background: state.isStreamWaiting && index === 0 ? `${config.accentColor}34` : 'rgba(255,255,255,0.08)',
                    border: state.isStreamWaiting && index === 0 ? `1px solid ${config.accentColor}aa` : '1px solid rgba(255,255,255,0.1)',
                    color: config.textColor,
                    fontSize: config.density === 'compact' ? 14 : 15,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    animation: getSetlistChangeAnimation(config),
                  }}>
                    {config.showNumbering ? `${view.upcomingStart + index + 1}. ` : ''}{song.title}
                    {config.showDuration ? ` · ${formatDuration(song.duration)}` : ''}
                  </div>
                )) : (
                  <EmptyText text={overlayText('overlays.defaults.noUpcoming')} color={config.secondaryColor} />
                )}
              </div>
            </AutoScrollArea>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * Compact strip as one slim bar: cover, NOW with title and artist, a "5 / 12" counter, then after a divider the
 * up-next (or history) titles as one line that scrolls sideways or shows as many as fit. Text follows the bar's
 * height. On the full canvas the bar sits at the bottom at its natural height.
 */
const CompactStripBar: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  current: ReturnType<typeof getSetlistCurrentDisplay>;
}> = ({ config, state, view, current }) => {
  const boxed = Boolean(getDesignBox(config));
  const options = config.templateOptions;
  const tickerItems = options.tickerSource === 'history' ? view.historySongs : view.upcomingSongs;
  const tickerLabel = options.tickerSource === 'history' ? config.historyLabel : config.upcomingLabel;
  const total = state.queue.length;
  const position = Math.min(total, state.currentIndex + 1);
  const titleOf = (song: { title: string; artist?: string }) => `${song.title}${config.showArtist && song.artist ? ` / ${song.artist}` : ''}`;
  const item = (song: typeof tickerItems[number], index: number, copy = '') => (
    <span
      key={`${copy}${song.id}-${index}`}
      className="kh-song kh-song-title"
      data-state={options.tickerSource === 'history' ? 'history' : state.isStreamWaiting && index === 0 ? 'next' : 'upcoming'}
      style={{ flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 800 }}
    >
      {/* The separator belongs to the title after it, so a title that does not fit leaves no stray dot. */}
      {index > 0 && <span aria-hidden style={{ color: config.accentColor, opacity: 0.7, marginRight: '0.6em' }}>·</span>}
      {config.showNumbering && options.tickerSource !== 'history' ? `${view.upcomingStart + index + 1}. ` : ''}{titleOf(song)}
    </span>
  );
  const list = (copy = '') => tickerItems.map((song, index) => item(song, index, copy));
  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: boxed ? 0 : 28,
      display: 'flex',
      alignItems: boxed ? 'stretch' : 'flex-end',
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
    }}>
      <SetlistAnimationStyles />
      <div data-testid="strip-bar" style={{
        width: '100%',
        height: boxed ? '100%' : 96,
        boxSizing: 'border-box',
        // Sizes inside are in cqh (a share of the bar's height), so text follows the box height.
        containerType: 'size',
        ...getFrameStyle(config),
        borderRadius: config.outerRadius,
        overflow: 'hidden',
      }}>
        <div style={{ height: '100%', boxSizing: 'border-box', padding: '0 24cqh', display: 'flex', alignItems: 'center', gap: '24cqh' }}>
        {config.showThumbnails && current.song?.thumbnailUrl && (
          <img className="kh-song-thumb" src={current.song.thumbnailUrl} alt="" style={{
            height: '74cqh',
            aspectRatio: '1',
            flexShrink: 0,
            borderRadius: Math.min(14, config.innerRadius),
            objectFit: 'cover',
          }} />
        )}
        {config.showCurrent && (
          <div
            key={getSetlistCurrentAnimationKey(state, current)}
            className="kh-song"
            data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'}
            style={{ minWidth: 0, flex: '0 1 auto', maxWidth: '50%', display: 'flex', alignItems: 'center', gap: '12cqh', animation: getSetlistChangeAnimation(config) }}
          >
            {state.isStreamWaiting ? (
              // Between songs, a pause mark holds NOW's place so the bar keeps its shape; the waiting text sits where the artist goes.
              <svg data-testid="strip-waiting-icon" aria-label={current.label} viewBox="0 0 24 24" style={{ flexShrink: 0, height: '22cqh', width: '22cqh', color: config.accentColor }}>
                <rect x="6" y="4" width="4" height="16" rx="1.5" fill="currentColor" />
                <rect x="14" y="4" width="4" height="16" rx="1.5" fill="currentColor" />
              </svg>
            ) : (
              <span className="kh-label" style={{ flexShrink: 0, color: config.accentColor, fontSize: '18cqh', fontWeight: 900, letterSpacing: '0.12em' }}>{current.label}</span>
            )}
            <div style={{ minWidth: 0 }}>
              <ScrollingText className="kh-song-title" text={state.isStreamWaiting && !current.song ? current.label : current.title} threshold={26} style={{ fontSize: '30cqh', fontWeight: 900, lineHeight: 1.15 }} />
              {state.isStreamWaiting && current.song ? (
                <div className="kh-label" data-testid="strip-waiting-text" style={{ color: config.secondaryColor, fontSize: '17cqh', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.label}</div>
              ) : config.showArtist && current.song && current.artist && (
                <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: '17cqh', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.artist}</div>
              )}
            </div>
          </div>
        )}
        {config.showCounts && total > 0 && (
          <span className="kh-count" data-testid="strip-counter" style={{ flexShrink: 0, color: config.secondaryColor, fontSize: '20cqh', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
            {position} / {total}
          </span>
        )}
        {config.showUpcoming && (
          <>
            {config.showCurrent && <span aria-hidden style={{ alignSelf: 'stretch', margin: '22cqh 0', width: 1, flexShrink: 0, background: config.secondaryColor, opacity: 0.4 }} />}
            <div className="kh-section" data-section={options.tickerSource} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '12cqh' }}>
              <span className="kh-label" style={{ flexShrink: 0, color: config.accentColor, fontSize: '18cqh', fontWeight: 900, letterSpacing: '0.12em' }}>{tickerLabel}</span>
              {tickerItems.length ? (
                options.tickerMode === 'still' ? (
                  // Still: as many whole titles as fit on one row; the rest wrap out of sight.
                  <div data-testid="strip-ticker" data-mode="still" style={{ flex: 1, minWidth: 0, height: '1.3em', fontSize: '22cqh', lineHeight: 1.3, display: 'flex', flexWrap: 'wrap', columnGap: '0.6em', overflow: 'hidden' }}>
                    {list()}
                  </div>
                ) : (
                  <div data-testid="strip-ticker" data-mode="scroll" style={{ flex: 1, minWidth: 0, overflow: 'hidden', fontSize: '22cqh', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', minWidth: 'max-content', animation: `khelperSetlistTicker ${getTickerDuration(options.tickerSpeed)} linear infinite` }}>
                      {/* Two equal halves, so the loop is seamless. */}
                      <span style={{ display: 'inline-flex', gap: '0.6em', paddingRight: '2em' }}>{list()}</span>
                      <span aria-hidden style={{ display: 'inline-flex', gap: '0.6em', paddingRight: '2em' }}>{list('copy-')}</span>
                    </div>
                  </div>
                )
              ) : (
                <EmptyText text={overlayText('overlays.defaults.noUpcoming')} color={config.secondaryColor} />
              )}
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
};

const NeonSignboardSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const hasHistory = config.showHistory;
  const current = getSetlistCurrentDisplay(config, state, view);
  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 34 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: `radial-gradient(circle at 50% 0%, ${config.accentColor}22, transparent 42%)`,
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: preview ? '58%' : '100%',
        height: '100%',
        margin: '0 auto',
        boxSizing: 'border-box',
        padding: preview ? 22 : 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        transform: preview && config.presetId === 'pink_neon' ? 'rotate(-1deg)' : undefined,
        ...getFrameStyle(config),
        boxShadow: `0 0 28px ${config.accentColor}88, inset 0 0 24px ${config.accentColor}22`,
      }}>
        {config.showCurrent && (
          <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            flex: '0 0 auto',
            border: `2px solid ${config.accentColor}`,
            borderRadius: config.innerRadius,
            padding: '14px 18px',
            background: `${config.accentColor}16`,
            boxShadow: `0 0 18px ${config.accentColor}66`,
            animation: getSetlistChangeAnimation(config),
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: config.accentColor, fontWeight: 900, fontSize: 13, letterSpacing: 2 }}>
              <span className="kh-label">{current.label}</span>
              {config.showCounts && <span>{view.upcomingSongs.length}</span>}
            </div>
            <div className="kh-song-title" style={{ marginTop: 10, fontSize: 30, fontWeight: 900, textShadow: `0 0 14px ${config.accentColor}`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {current.title}
            </div>
            {config.showArtist && current.song && (
              <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: 14, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {current.artist}
              </div>
            )}
          </div>
        )}

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: hasHistory ? '2fr 1fr' : '1fr', gap: 14 }}>
          {config.showUpcoming && (
            <Section label={config.upcomingLabel} count={view.upcomingSongs.length} config={config} flex="1 1 0" section="upcoming">
              <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {view.upcomingSongs.map((song, index) => (
                    <SetlistRow
                      key={`${song.id}-${index}`}
                      song={song}
                      index={view.upcomingStart + index + 1}
                      config={config}
                      waitingNext={state.isStreamWaiting && index === 0}
                    />
                  ))}
                </div>
              </AutoScrollArea>
            </Section>
          )}
          {hasHistory && (
            <Section label={config.historyLabel} count={view.historySongs.length} config={config} flex="1 1 0" section="history">
              <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {view.historySongs.map((song, index) => (
                    <SetlistRow key={`${song.id}-${index}`} song={song} config={config} state="history" />
                  ))}
                </div>
              </AutoScrollArea>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
};

const CountdownCounterSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const reserveCount = config.showUpcoming ? view.upcomingSongs.length : 0;
  const current = getSetlistCurrentDisplay(config, state, view);
  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 36 : 0,
      display: 'grid',
      placeItems: 'center',
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: config.presetId === 'gold_countdown'
        ? `radial-gradient(circle at 50% 40%, ${config.accentColor}22, transparent 42%)`
        : undefined,
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: preview ? '64%' : '100%',
        height: preview ? '74%' : '100%',
        boxSizing: 'border-box',
        padding: preview ? 24 : 16,
        display: 'grid',
        gridTemplateRows: 'auto auto minmax(0, 1fr)',
        gap: 14,
        textAlign: 'center',
        overflow: 'hidden',
        ...getFrameStyle(config),
      }}>
        <div style={{ color: config.secondaryColor, fontSize: 16, fontWeight: 800, letterSpacing: 3 }}>
          {config.upcomingLabel}
        </div>
        <div style={{ display: 'grid', placeItems: 'center' }}>
          <div style={{
            width: 136,
            height: 136,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            border: `2px solid ${config.accentColor}`,
            color: config.accentColor,
            fontSize: 66,
            fontWeight: 950,
            lineHeight: 1,
            textShadow: `0 0 18px ${config.accentColor}88`,
            boxShadow: `0 0 24px ${config.accentColor}55, inset 0 0 20px ${config.accentColor}18`,
          }}>
            {reserveCount}
          </div>
        </div>
        <div style={{ minHeight: 0, overflow: 'hidden', display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', gap: 12 }}>
          <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            borderRadius: config.innerRadius,
            background: `${config.accentColor}12`,
            padding: '10px 16px',
            border: `1px solid ${config.accentColor}44`,
            animation: getSetlistChangeAnimation(config),
          }}>
            <div className="kh-label" style={{ color: config.accentColor, fontSize: 12, fontWeight: 900, letterSpacing: 2 }}>
              {current.label}
            </div>
            <div className="kh-song-title" style={{ marginTop: 6, fontSize: 26, fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {current.title}
            </div>
            {config.showArtist && current.song && (
              <div className="kh-song-artist" style={{ color: config.secondaryColor, marginTop: 3, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {current.artist}
              </div>
            )}
          </div>
          {config.showUpcoming && (
            <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                {view.upcomingSongs.map((song, index) => (
                  <SetlistRow
                    key={`${song.id}-${index}`}
                    song={song}
                    index={view.upcomingStart + index + 1}
                    config={config}
                    waitingNext={state.isStreamWaiting && index === 0}
                  />
                ))}
              </div>
            </AutoScrollArea>
          )}
        </div>
      </div>
    </div>
  );
};

const IndexGridSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const allSongs = config.showUpcoming
    ? state.queue.map((id) => state.songs[id]).filter(Boolean)
    : [];
  const columns = Math.max(2, Math.min(6, config.gridColumns || 4));
  const current = getSetlistCurrentDisplay(config, state, view);
  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 34 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: config.presetId === 'rose_grid'
        ? `linear-gradient(135deg, ${config.accentColor}18, transparent 55%)`
        : undefined,
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        padding: preview ? 22 : 12,
        display: 'grid',
        gridTemplateRows: config.showCurrent ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)',
        gap: 16,
        ...getFrameStyle(config),
      }}>
        {config.showCurrent && (
          <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) auto',
            gap: 14,
            alignItems: 'center',
            padding: '12px 16px',
            borderRadius: config.innerRadius,
            border: `1px solid ${config.accentColor}55`,
            background: `${config.accentColor}12`,
            animation: getSetlistChangeAnimation(config),
          }}>
            <div style={{ minWidth: 0 }}>
              <div className="kh-label" style={{ color: config.accentColor, fontSize: 12, fontWeight: 900, letterSpacing: 2 }}>
                {current.label}
              </div>
              <div className="kh-song-title" style={{ marginTop: 5, fontSize: 26, fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {current.title}
              </div>
            </div>
            {config.showCounts && <div className="kh-count" style={{ color: config.accentColor, fontSize: 34, fontWeight: 950 }}>{allSongs.length}</div>}
          </div>
        )}
        <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
          <div style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gap: config.density === 'compact' ? 8 : 10,
          }}>
            {allSongs.map((song, index) => {
              const active = !state.isStreamWaiting && index === state.currentIndex;
              const waitingNext = state.isStreamWaiting && index === state.currentIndex;
              return (
                <div
                  key={`${song.id}-${index}`}
                  className="kh-song"
                  data-state={active ? 'current' : waitingNext ? 'next' : index < state.currentIndex ? 'history' : 'upcoming'}
                  data-index={index + 1}
                  style={{
                  minWidth: 0,
                  padding: config.density === 'compact' ? '7px 8px' : '9px 10px',
                  borderRadius: config.innerRadius,
                  background: active || waitingNext ? `${config.accentColor}24` : 'rgba(255,255,255,0.04)',
                  border: active || waitingNext ? `1px solid ${config.accentColor}88` : '1px solid rgba(255,255,255,0.08)',
                  animation: getSetlistChangeAnimation(config),
                  display: 'grid',
                  gridTemplateColumns: config.showNumbering ? '30px minmax(0,1fr)' : 'minmax(0,1fr)',
                  gap: 8,
                  alignItems: 'center',
                }}>
                  {config.showNumbering && (
                    <div className="kh-song-number" style={{ color: active || waitingNext ? config.accentColor : config.secondaryColor, fontWeight: 900, fontSize: 13, textAlign: 'right' }}>
                      {index + 1}
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div className="kh-song-title" style={{ fontSize: config.density === 'compact' ? 14 : 15, fontWeight: active || waitingNext ? 900 : 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {song.title}
                    </div>
                    {(config.showArtist || config.showDuration) && (
                      <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: 11, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {config.showArtist ? (song.artist || 'Unknown Artist') : ''}
                        {config.showArtist && config.showDuration ? ' · ' : ''}
                        {config.showDuration ? formatDuration(song.duration) : ''}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </AutoScrollArea>
      </div>
    </div>
  );
};

const GraphicReserveList: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  compact?: boolean;
}> = ({ config, state, view, compact = false }) => (
  <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 6 : 8 }}>
      {view.upcomingSongs.length ? view.upcomingSongs.map((song, index) => (
        <SetlistRow
          key={`${song.id}-${index}`}
          song={song}
          index={view.upcomingStart + index + 1}
          config={config}
          waitingNext={state.isStreamWaiting && index === 0}
        />
      )) : (
        <EmptyText text={overlayText('overlays.defaults.noUpcoming')} color={config.secondaryColor} />
      )}
    </div>
  </AutoScrollArea>
);

const PagerConsoleSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const current = getSetlistCurrentDisplay(config, state, view);
  const realLcd = config.presetId === 'real_lcd';
  const lcdColor = config.presetId === 'lime_lcd' ? '#bdd3a5' : config.presetId === 'amber_lcd' ? '#2f2110' : realLcd ? '#a9bd8c' : '#0f172a';
  const shellColor = config.presetId === 'lime_lcd' ? '#49698a' : config.presetId === 'amber_lcd' ? '#5b3920' : realLcd ? '#3a4339' : '#1f2937';
  const surfaceOpacity = alphaValue(config.overallOpacity);
  const tickerItems = config.templateOptions.tickerSource === 'history' ? view.historySongs : view.upcomingSongs;
  const tickerLabel = config.templateOptions.tickerSource === 'history' ? config.historyLabel : config.upcomingLabel;
  const tickerText = tickerItems.map((song) => `${song.title}${config.showArtist && song.artist ? ` / ${song.artist}` : ''}`).join('   ·   ');
  const lcdTextStyle = getTextEffectStyle(config);

  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 34 : 0,
      display: 'grid',
      placeItems: 'center',
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: `radial-gradient(circle at 50% 18%, ${config.accentColor}${Math.round(config.templateOptions.textureOpacity * 80).toString(16).padStart(2, '0')}, transparent 50%)`,
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: preview ? '78%' : '100%',
        height: preview ? '76%' : '100%',
        maxWidth: preview ? 820 : undefined,
        boxSizing: 'border-box',
        padding: preview ? 28 : 22,
        borderRadius: config.outerRadius,
        border: '3px solid rgba(0,0,0,0.55)',
        background: `linear-gradient(145deg, ${withAlpha(shellColor, surfaceOpacity)}, rgba(255,255,255,0.18)), ${withAlpha(shellColor, surfaceOpacity)}`,
        boxShadow: `inset 0 0 0 2px rgba(255,255,255,0.18), 0 20px 48px rgba(0,0,0,0.35)`,
        display: 'grid',
        gridTemplateRows: 'minmax(0, 1fr) auto',
        gap: 18,
        overflow: 'hidden',
      }}>
        <div style={{
          minHeight: 0,
          display: 'grid',
          gridTemplateRows: config.showUpcoming ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)',
          gap: 14,
          padding: preview ? 18 : 14,
          borderRadius: config.innerRadius,
          background: withAlpha(lcdColor, surfaceOpacity),
          color: config.presetId === 'lime_lcd' ? '#344234' : config.textColor,
          boxShadow: `inset 0 0 0 4px rgba(0,0,0,0.45), inset 0 0 28px rgba(0,0,0,${config.templateOptions.textureOpacity})`,
          ...(realLcd ? { position: 'relative' as const } : null),
        }}>
          {realLcd && (
            // Real LCD: pixel grid, backlight bleeding in from the bottom edge, and faint scratches on the glass.
            <div className="kh-deco" data-part="lcd-texture" aria-hidden style={{
              position: 'absolute',
              inset: 0,
              borderRadius: 'inherit',
              pointerEvents: 'none',
              backgroundImage: [
                scratchTexture,
                'repeating-linear-gradient(0deg, rgba(20,30,10,0.09) 0 1px, transparent 1px 3px)',
                'repeating-linear-gradient(90deg, rgba(20,30,10,0.09) 0 1px, transparent 1px 3px)',
                'radial-gradient(ellipse at 50% 115%, rgba(255,255,215,0.42), transparent 62%)',
                'radial-gradient(ellipse at 50% 50%, transparent 58%, rgba(0,0,0,0.2) 100%)',
              ].join(', '),
              backgroundSize: '480px 280px, auto, auto, auto, auto',
              mixBlendMode: 'multiply',
            }} />
          )}
          <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            minWidth: 0,
            minHeight: 0,
            display: 'grid',
            placeItems: 'center',
            textAlign: 'center',
            animation: getSetlistChangeAnimation(config),
          }}>
            <div style={{ width: '100%', minWidth: 0 }}>
              <div className="kh-label" style={{ fontSize: 13, fontWeight: 900, letterSpacing: 2.5, opacity: 0.72, ...lcdTextStyle }}>{current.label}</div>
              <ScrollingText
                className="kh-song-title"
                text={current.title}
                threshold={18}
                style={{
                  marginTop: 12,
                  fontSize: 'clamp(34px, 8vw, 82px)',
                  lineHeight: 1.02,
                  fontWeight: 950,
                  ...lcdTextStyle,
                }}
              />
              {config.showArtist && current.song && (
                <ScrollingText
                  className="kh-song-artist"
                  text={current.artist}
                  threshold={28}
                  style={{ marginTop: 8, fontSize: 'clamp(14px, 2.1vw, 24px)', fontWeight: 800, opacity: 0.72, ...lcdTextStyle }}
                />
              )}
            </div>
          </div>
          {config.showUpcoming && tickerText && (
            <div className="kh-ticker" data-section={config.templateOptions.tickerSource} style={{
              minWidth: 0,
              overflow: 'hidden',
              borderTop: `1px solid ${config.accentColor}${alphaHex(0.38)}`,
              background: 'rgba(0,0,0,0.16)',
              padding: '8px 10px',
              fontSize: 14,
              fontWeight: 850,
              whiteSpace: 'nowrap',
            }}>
              <div style={{
                display: 'inline-flex',
                gap: 32,
                minWidth: '200%',
                animation: `khelperSetlistTicker ${getTickerDuration(config.templateOptions.tickerSpeed)} linear infinite`,
                ...lcdTextStyle,
              }}>
                <span>{tickerLabel}: {tickerText}</span>
                <span>{tickerLabel}: {tickerText}</span>
              </div>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: 0.9 }}>
          <div className="kh-footer-label" style={{ fontStyle: 'italic', fontWeight: 700, color: '#fff' }}>{config.templateOptions.footerLabel}</div>
          <div style={{ display: 'flex', gap: 10 }}>
            {[0, 1, 2].map((item) => (
              <div key={item} style={{ width: 44, height: 44, borderRadius: '50%', background: 'linear-gradient(#fff, #bbb)', boxShadow: 'inset 0 -4px 8px rgba(0,0,0,0.22)' }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const PHONE_EQ_CSS = '@keyframes khPhoneEq { 0%, 100% { transform: scaleY(0.3); } 50% { transform: scaleY(1); } }';

/**
 * Phone player: a phone-like now-singing card, tall (540×960 by default). Cover or disc, title and artist,
 * EQ bars, a line for how far through the set we are, and a small "next" card. Sizes are a share of the
 * card's width, so it reads the same at any size.
 */
const PhonePlayerSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
}> = ({ config, state, view }) => {
  const current = getSetlistCurrentDisplay(config, state, view);
  const boxed = Boolean(getDesignBox(config));
  const opacity = alphaValue(config.overallOpacity);
  const hasSong = Boolean(current.song) && !state.isStreamWaiting;
  const live = state.playback && current.song && state.playback.songId === current.song.id ? state.playback : null;
  // Playing: the line shows how far into the song we are. Paused or waiting: it rests, and the count shows instead.
  const playing = hasSong && (state.playback ? Boolean(live?.isPlaying) : true);
  const spin = playing && config.templateOptions.diskSpinMode !== 'off';
  const total = state.queue.length;
  const position = Math.min(total, state.currentIndex + 1);
  const duration = hasSong ? current.song?.duration ?? 0 : 0;
  const elapsed = hasSong && live ? Math.min(duration || Infinity, live.currentTime) : 0;
  const coverUrl = config.showThumbnails ? current.song?.thumbnailUrl : undefined;
  const coverOnLabel = Boolean(coverUrl) && config.templateOptions.phoneCover === 'label';
  const spinAnimation = spin ? `khelperSetlistDiskSpin ${Math.max(1.5, 10 - config.templateOptions.diskSpinSpeed * 0.7)}s linear infinite` : undefined;
  const next = view.upcomingSongs[state.isStreamWaiting ? 1 : 0] ?? null;
  const surface: React.CSSProperties = config.presetId === 'pastel'
    ? { background: `linear-gradient(165deg, ${withAlpha('#ffe4f1', opacity)}, ${withAlpha('#e6e1ff', opacity)})`, border: '1px solid rgba(255,255,255,0.7)' }
    : config.presetId === 'dark'
      ? { background: withAlpha('#0c0c12', opacity), border: '1px solid rgba(255,255,255,0.1)' }
      : getFrameStyle(config);
  const soft = config.presetId === 'pastel' ? 'rgba(59,42,74,0.08)' : 'rgba(255,255,255,0.08)';
  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: boxed ? 0 : 36,
      display: 'grid',
      placeItems: boxed ? 'stretch' : 'center',
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
    }}>
      <SetlistAnimationStyles />
      <style>{PHONE_EQ_CSS}</style>
      <div data-testid="phone-card" style={{
        ...surface,
        width: boxed ? '100%' : undefined,
        height: '100%',
        aspectRatio: boxed ? undefined : '9 / 16',
        boxSizing: 'border-box',
        borderRadius: config.outerRadius,
        // Sizes inside are in cqw, a share of the card's width.
        containerType: 'size',
        overflow: 'hidden',
        boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
      }}>
        <div style={{ height: '100%', boxSizing: 'border-box', padding: '8cqw 8cqw 7cqw', display: 'flex', flexDirection: 'column', gap: '5cqw' }}>
          <div className="kh-label" style={{ color: config.accentColor, fontSize: '4cqw', fontWeight: 900, letterSpacing: '0.14em', textAlign: 'center' }}>{current.label}</div>
          {/* Its own size container, so the cover or disc is as large as the smaller of width and height, and centered. */}
          <div key={getSetlistCurrentAnimationKey(state, current)} style={{ flex: '1 1 auto', minHeight: 0, containerType: 'size', display: 'grid', placeItems: 'center', animation: getSetlistChangeAnimation(config) }}>
            {coverUrl && !coverOnLabel ? (
              <img className="kh-song-thumb" data-part="cover" src={coverUrl} alt="" style={{ width: 'min(100cqw, 100cqh)', aspectRatio: '1', objectFit: 'cover', borderRadius: config.innerRadius, boxShadow: '0 14px 34px rgba(0,0,0,0.3)' }} />
            ) : (
              <div className="kh-deco" data-part="disc" style={{
                position: 'relative',
                width: 'min(100cqw, 100cqh)',
                aspectRatio: '1',
                borderRadius: '50%',
                overflow: 'hidden',
                background: coverOnLabel
                  ? 'radial-gradient(circle, transparent 0 30%, #151515 30.5% 31.5%, transparent 32%), repeating-radial-gradient(circle, #1b1b1f 0 1.2%, #26262c 1.2% 2.4%)'
                  : `radial-gradient(circle, #111 0 5%, ${config.accentColor} 5.5% 30%, #151515 30.5% 31.5%, transparent 32%), repeating-radial-gradient(circle, #1b1b1f 0 1.2%, #26262c 1.2% 2.4%)`,
                boxShadow: '0 14px 34px rgba(0,0,0,0.35), inset 0 0 0 2px rgba(255,255,255,0.06)',
                animation: spinAnimation,
              }}>
                {coverOnLabel && (
                  // The cover is the disc's label: it turns with the disc, with no center hole.
                  <img className="kh-song-thumb" data-part="disc-label" src={coverUrl} alt="" style={{ position: 'absolute', inset: '20%', width: '60%', height: '60%', objectFit: 'cover', borderRadius: '50%' }} />
                )}
              </div>
            )}
          </div>
          <div className="kh-song" data-state={playing ? 'current' : 'waiting'} style={{ minWidth: 0, textAlign: 'center' }}>
            <ScrollingText className="kh-song-title" text={current.title} threshold={20} style={{ fontSize: '7.4cqw', fontWeight: 900, lineHeight: 1.15 }} />
            {config.showArtist && current.song && (
              <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: '4.4cqw', fontWeight: 700, marginTop: '1cqw', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.artist}</div>
            )}
          </div>
          <div aria-hidden className="kh-deco" data-part="eq" style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: '1.6cqw', height: '7cqw' }}>
            {[0.9, 0.5, 1.1, 0.7, 1.3, 0.6, 1].map((speed, index) => (
              <span key={index} style={{
                width: '2cqw',
                height: '100%',
                borderRadius: '1cqw',
                background: config.accentColor,
                transformOrigin: 'bottom',
                transform: 'scaleY(0.3)',
                animation: playing ? `khPhoneEq ${speed}s ease-in-out ${-index * 0.17}s infinite` : undefined,
              }} />
            ))}
          </div>
          {(config.showDuration || config.showCounts) && (
            <div>
              {config.showDuration && (
                <div style={{ height: '1.2cqw', borderRadius: '1cqw', background: soft, overflow: 'hidden' }}>
                  <div data-testid="phone-progress" style={{ width: `${duration ? Math.min(100, (elapsed / duration) * 100) : 0}%`, height: '100%', borderRadius: 'inherit', background: config.accentColor }} />
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: config.showDuration ? '1.6cqw' : 0, color: config.secondaryColor, fontSize: '3.4cqw', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                <span data-testid="phone-time-left" className={playing && config.showDuration ? undefined : 'kh-count'}>
                  {playing && config.showDuration ? formatElapsed(elapsed) : config.showCounts && total ? `${position} / ${total}` : ''}
                </span>
                <span>{config.showDuration && hasSong ? formatDuration(duration) : ''}</span>
              </div>
            </div>
          )}
          {config.showUpcoming && (
            <div className="kh-section" data-section="upcoming" data-testid="phone-next" style={{ display: 'flex', alignItems: 'center', gap: '3cqw', padding: '3cqw 4cqw', borderRadius: config.innerRadius, background: soft }}>
              <span className="kh-label" style={{ flexShrink: 0, color: config.accentColor, fontSize: '3.4cqw', fontWeight: 900, letterSpacing: '0.12em' }}>{config.upcomingLabel}</span>
              {next ? (
                <div className="kh-song kh-song-title" data-state="upcoming" style={{ minWidth: 0, fontSize: '4cqw', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {next.title}{config.showArtist && next.artist ? <span style={{ color: config.secondaryColor, fontWeight: 600 }}> · {next.artist}</span> : null}
                </div>
              ) : (
                <EmptyText text={overlayText('overlays.defaults.noUpcoming')} color={config.secondaryColor} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const CassetteDeckSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const current = getSetlistCurrentDisplay(config, state, view);
  const reelSpin = config.templateOptions.diskSpinMode !== 'off' && !state.isStreamWaiting;
  const reelDuration = `${Math.max(1.5, 10 - config.templateOptions.diskSpinSpeed * 0.7)}s`;
  const depth = config.templateOptions.cassetteDepth;
  const realTape = config.presetId === 'real_tape';
  const shellBase = config.presetId === 'cream_retro' ? '#fff7dc' : config.presetId === 'noir_tape' ? '#1a1c20' : realTape ? '#33353b' : '#222430';
  const shellLight = withAlpha(shellBase, config.overallOpacity);
  const labelBg = config.presetId === 'cream_retro' ? '#fff7d6' : config.presetId === 'noir_tape' ? '#111827' : realTape ? '#eee3c6' : `${config.accentColor}20`;
  // Real tape: spools of wound tape with a white hub show through the window.
  const reelBackground = realTape
    ? 'radial-gradient(circle, transparent 0 10%, #f2eee4 10.5% 26%, rgba(0,0,0,0.35) 26.5% 28%, #4a3424 28.5% 70%, #2b1e15 70.5% 100%)'
    : `repeating-conic-gradient(from 0deg, ${config.accentColor} 0 8deg, rgba(255,255,255,0.18) 8deg 16deg, rgba(0,0,0,0.28) 16deg 24deg)`;
  const screw = (position: React.CSSProperties) => (
    <span aria-hidden className="kh-deco" data-part="screw" style={{
      position: 'absolute',
      width: 'clamp(10px, 1.5vw, 18px)',
      aspectRatio: '1',
      borderRadius: '50%',
      background: 'linear-gradient(45deg, transparent 44%, rgba(0,0,0,0.55) 45% 55%, transparent 56%), radial-gradient(circle at 35% 30%, #f4f4f4, #9a9a9a 55%, #4b4b4b)',
      boxShadow: '0 1px 2px rgba(0,0,0,0.5)',
      ...position,
    }} />
  );

  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 36 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: `linear-gradient(135deg, ${config.accentColor}${Math.round(config.templateOptions.textureOpacity * 120).toString(16).padStart(2, '0')}, transparent 60%)`,
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        padding: preview ? 42 : 22,
        display: 'grid',
        placeItems: 'center',
        overflow: 'hidden',
      }}>
        <div
          key={getSetlistCurrentAnimationKey(state, current)} className="kh-deco" data-part="cassette"
          style={{
            width: 'min(92%, 980px)',
            aspectRatio: '1.68',
            borderRadius: `clamp(18px, ${config.outerRadius}px, 42px)`,
            padding: 'clamp(18px, 4vw, 46px)',
            boxSizing: 'border-box',
            position: 'relative',
            display: 'grid',
            gridTemplateRows: 'auto minmax(0, 1fr) auto',
            gap: 'clamp(12px, 2vw, 22px)',
            color: config.textColor,
            background: `
              linear-gradient(145deg, rgba(255,255,255,${0.1 + depth * 0.18}), transparent 28%),
              linear-gradient(315deg, rgba(0,0,0,${0.22 + depth * 0.35}), transparent 34%),
              ${shellLight}
            `,
            border: `2px solid rgba(255,255,255,${0.14 + depth * 0.18})`,
            boxShadow: `0 ${Math.round(18 + depth * 38)}px ${Math.round(32 + depth * 50)}px rgba(0,0,0,${0.22 + depth * 0.28}), inset 0 0 0 3px rgba(255,255,255,0.08), inset 0 -18px 40px rgba(0,0,0,${0.12 + depth * 0.22})`,
            animation: getSetlistChangeAnimation(config),
          }}
        >
          {realTape && (
            <>
              {/* Moulded plastic: a soft sheen across the shell and a fine grain. */}
              <div aria-hidden className="kh-deco" data-part="tape-texture" style={{
                position: 'absolute',
                inset: 0,
                borderRadius: 'inherit',
                pointerEvents: 'none',
                backgroundImage: `linear-gradient(112deg, transparent 28%, rgba(255,255,255,0.14) 40%, rgba(255,255,255,0.04) 48%, transparent 56%), ${grainTexture(0.22, 1.1)}`,
              }} />
              {screw({ top: '4%', left: '2.6%' })}
              {screw({ top: '4%', right: '2.6%' })}
              {screw({ bottom: '4%', left: '2.6%' })}
              {screw({ bottom: '4%', right: '2.6%' })}
              {screw({ bottom: '3%', left: '50%', transform: 'translateX(-50%)' })}
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: config.accentColor, fontWeight: 950, letterSpacing: 2, fontSize: 'clamp(12px, 1.5vw, 18px)' }}>
            <span className="kh-label">{current.label}</span>
            {config.showDuration && current.song && <span>{formatDuration(current.song.duration)}</span>}
          </div>

          <div style={{
            minHeight: 0,
            borderRadius: 'clamp(14px, 2vw, 24px)',
            border: `2px solid ${config.accentColor}55`,
            background: 'rgba(0,0,0,0.22)',
            display: 'grid',
            gridTemplateRows: 'minmax(0, 1fr) auto',
            gap: 'clamp(10px, 2vw, 18px)',
            padding: 'clamp(14px, 3vw, 34px)',
            boxShadow: 'inset 0 0 24px rgba(0,0,0,0.35)',
          }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr minmax(120px, 0.8fr) 1fr', alignItems: 'center', gap: 'clamp(12px, 3vw, 34px)' }}>
              <div className="kh-deco" data-part="reel" style={{
                justifySelf: 'end',
                width: 'clamp(78px, 14vw, 152px)',
                aspectRatio: '1',
                borderRadius: '50%',
                border: `clamp(8px, 1.4vw, 16px) solid rgba(255,255,255,0.18)`,
                background: reelBackground,
                boxShadow: `0 0 24px ${config.accentColor}44, inset 0 0 22px rgba(0,0,0,0.42)`,
                animation: reelSpin ? `khelperSetlistDiskSpin ${reelDuration} linear infinite` : undefined,
              }} />
              <div style={{
                justifySelf: 'center',
                width: '100%',
                height: '56%',
                borderRadius: 999,
                border: `2px solid ${config.accentColor}55`,
                background: 'linear-gradient(90deg, rgba(0,0,0,0.45), rgba(255,255,255,0.12), rgba(0,0,0,0.45))',
              }} />
              <div className="kh-deco" data-part="reel" style={{
                justifySelf: 'start',
                width: 'clamp(78px, 14vw, 152px)',
                aspectRatio: '1',
                borderRadius: '50%',
                border: `clamp(8px, 1.4vw, 16px) solid rgba(255,255,255,0.18)`,
                background: reelBackground,
                boxShadow: `0 0 24px ${config.accentColor}44, inset 0 0 22px rgba(0,0,0,0.42)`,
                animation: reelSpin ? `khelperSetlistDiskSpin ${reelDuration} linear infinite` : undefined,
              }} />
            </div>
            <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
              minWidth: 0,
              textAlign: 'center',
              padding: 'clamp(10px, 2vw, 18px) clamp(14px, 3vw, 28px)',
              borderRadius: 'clamp(8px, 1.5vw, 16px)',
              background: labelBg,
              // Real tape: a paper label with a little grain.
              ...(realTape ? { backgroundImage: grainTexture(0.16, 0.7), color: config.textColor } : null),
              border: `1px solid ${config.accentColor}55`,
              boxShadow: 'inset 0 0 18px rgba(0,0,0,0.18)',
              animation: getSetlistChangeAnimation(config),
            }}>
              <div className="kh-song-title" style={{ fontSize: 'clamp(24px, 5vw, 56px)', lineHeight: 1.05, fontWeight: 950, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.title}</div>
              {config.showArtist && current.song && <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: 'clamp(13px, 1.8vw, 22px)', marginTop: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.artist}</div>}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            {[0, 1, 2, 3, 4].map((item) => <div key={item} style={{ flex: 1, height: 'clamp(7px, 1vw, 12px)', borderRadius: 999, background: `${config.accentColor}66`, boxShadow: `0 0 10px ${config.accentColor}22` }} />)}
          </div>
        </div>
      </div>
    </div>
  );
};

const StageMarqueeSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const current = getSetlistCurrentDisplay(config, state, view);
  const bulbs = Array.from({ length: preview ? 18 : 24 });
  const lightsActive = !state.isStreamWaiting && config.templateOptions.lightAnimation !== 'off';
  const lightDuration = `${Math.max(0.65, 3.2 - config.templateOptions.tickerSpeed * 0.22)}s`;
  const lightAnimationName = config.templateOptions.lightAnimation === 'flash'
    ? 'khelperSetlistLightFlash'
    : config.templateOptions.lightAnimation === 'chase'
      ? 'khelperSetlistLightChase'
      : 'khelperSetlistLightBreathe';
  const waitingDim = state.isStreamWaiting ? 0.38 : 1;

  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 34 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: `radial-gradient(circle at 50% 0%, ${config.accentColor}${Math.round(config.templateOptions.textureOpacity * 120).toString(16).padStart(2, '0')}, transparent 45%)`,
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        padding: preview ? 24 : 16,
        display: 'grid',
        gridTemplateRows: 'auto auto minmax(0, 1fr)',
        gap: 16,
        overflow: 'hidden',
        ...getFrameStyle(config),
        boxShadow: `0 0 ${Math.round(30 + config.templateOptions.decorationIntensity * 30)}px ${config.accentColor}66, inset 0 0 36px ${config.accentColor}1f`,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          {bulbs.map((_, index) => (
            <div key={index} style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: getLightColor(config, index),
              opacity: lightsActive ? 0.68 + (index % 2) * 0.22 : 0.22,
              boxShadow: lightsActive ? `0 0 ${Math.round(9 + config.templateOptions.decorationIntensity * 15)}px ${getLightColor(config, index)}` : 'none',
              animation: lightsActive
                ? `${config.templateOptions.lightAnimation === 'rainbow' ? 'khelperSetlistLightBreathe' : lightAnimationName} ${lightDuration} ease-in-out infinite`
                : undefined,
              animationDelay: config.templateOptions.lightAnimation === 'chase' ? `${index * 70}ms` : undefined,
            }} />
          ))}
        </div>
        {config.showCurrent && (
          <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            minWidth: 0,
            textAlign: 'center',
            padding: '18px 22px',
            borderRadius: config.innerRadius,
            border: `2px solid ${config.accentColor}${alphaHex(0.25 + waitingDim * 0.55)}`,
            background: `${config.accentColor}${alphaHex(state.isStreamWaiting ? 0.06 : 0.14)}`,
            boxShadow: state.isStreamWaiting ? `0 0 8px ${config.accentColor}22` : `0 0 22px ${config.accentColor}55`,
            opacity: state.isStreamWaiting ? 0.78 : 1,
            animation: getSetlistChangeAnimation(config),
          }}>
            <div className="kh-label" style={{ color: config.accentColor, fontSize: 13, fontWeight: 950, letterSpacing: 3 }}>{current.label}</div>
            <div className="kh-song-title" style={{ marginTop: 8, fontSize: 34, fontWeight: 950, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: `0 0 16px ${config.accentColor}88` }}>{current.title}</div>
            {config.showArtist && current.song && <div className="kh-song-artist" style={{ color: config.secondaryColor, marginTop: 4, fontSize: 15 }}>{current.artist}</div>}
          </div>
        )}
        <div style={{ minHeight: 0, display: 'grid', gridTemplateColumns: config.showHistory ? '2fr 1fr' : '1fr', gap: 14 }}>
          {config.showUpcoming && (
            <Section label={config.upcomingLabel} count={view.upcomingSongs.length} config={config} flex="1 1 0" section="upcoming">
              <GraphicReserveList config={config} state={state} view={view} />
            </Section>
          )}
          {config.showHistory && (
            <Section label={config.historyLabel} count={view.historySongs.length} config={config} flex="1 1 0" section="history">
              <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {view.historySongs.map((song, index) => <SetlistRow key={`${song.id}-${index}`} song={song} config={config} state="history" />)}
                </div>
              </AutoScrollArea>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
};

const PhotoStackSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const current = getSetlistCurrentDisplay(config, state, view);
  const currentSong = current.song;
  const cardTilt = config.templateOptions.decorationIntensity * -4;
  const paperColor = withAlpha(
    config.presetId === 'polaroid_white'
      ? '#ffffff'
      : config.presetId === 'sakura_cards'
        ? '#ffeff6'
        : '#1a1820',
    config.overallOpacity,
  );
  const foreground = config.presetId === 'polaroid_white' || config.presetId === 'sakura_cards' ? '#111827' : config.textColor;
  const animation = config.templateOptions.cardTransition === 'slide'
    ? 'khelperSetlistCardSlide 360ms cubic-bezier(.2,.8,.2,1) both'
    : getSetlistChangeAnimation(config);
  const photoAnimationKey = state.isStreamWaiting
    ? view.waitingSong?.id ?? 'empty'
    : view.currentSong?.id ?? 'empty';
  const showWaitingLabel = state.isStreamWaiting && current.label && current.label !== '...';

  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 20 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: `linear-gradient(135deg, ${config.accentColor}${Math.round(config.templateOptions.textureOpacity * 110).toString(16).padStart(2, '0')}, transparent 55%)`,
    }}>
      <SetlistAnimationStyles />
      <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', boxSizing: 'border-box', padding: preview ? 8 : 12 }}>
        {config.showCurrent && (
          <div key={photoAnimationKey} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            minWidth: 0,
            width: preview ? 'min(72%, 520px)' : 'min(82%, 620px)',
            padding: preview ? 'clamp(12px, 2vw, 24px)' : 'clamp(16px, 2.8vw, 34px)',
            paddingBottom: preview ? 'clamp(24px, 4vw, 54px)' : 'clamp(34px, 5vw, 76px)',
            borderRadius: `clamp(8px, ${Math.max(8, config.outerRadius)}px, 24px)`,
            background: paperColor,
            color: foreground,
            boxShadow: `0 28px 72px rgba(0,0,0,0.34), 0 0 ${Math.round(config.templateOptions.currentGlow * 34)}px ${config.accentColor}66, inset 0 0 0 1px rgba(255,255,255,0.52)`,
            transform: `rotate(${cardTilt}deg)`,
            ['--khelper-card-tilt' as any]: `${cardTilt}deg`,
            animation,
            position: 'relative',
          }}>
            <div style={{
              position: 'absolute',
              top: -8,
              left: '12%',
              width: '24%',
              height: 26,
              transform: 'rotate(-5deg)',
              borderRadius: 4,
              background: `rgba(255,255,255,${0.32 + config.templateOptions.textureOpacity * 0.38})`,
              boxShadow: '0 4px 12px rgba(0,0,0,0.16)',
            }} />
            <div style={{
              width: '100%',
              aspectRatio: '4/3',
              borderRadius: Math.max(6, config.innerRadius),
              overflow: 'hidden',
              position: 'relative',
              background: `${config.accentColor}22`,
              display: 'grid',
              placeItems: 'center',
              boxShadow: `inset 0 0 0 ${Math.max(4, Math.round(10 * config.templateOptions.textureOpacity))}px rgba(255,255,255,0.08)`,
            }}>
              {showWaitingLabel && (
                <div className="kh-label" style={{
                  position: 'absolute',
                  top: 'clamp(10px, 2vw, 18px)',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  maxWidth: '82%',
                  padding: '6px 14px',
                  borderRadius: 999,
                  color: config.presetId === 'polaroid_white' || config.presetId === 'sakura_cards' ? '#111827' : config.textColor,
                  background: 'rgba(255,255,255,0.78)',
                  boxShadow: '0 8px 22px rgba(0,0,0,0.18)',
                  fontSize: 'clamp(11px, 1.7vw, 16px)',
                  fontWeight: 900,
                  letterSpacing: 1.2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  zIndex: 1,
                }}>
                  {current.label}
                </div>
              )}
              {config.showThumbnails && currentSong?.thumbnailUrl ? (
                <img className="kh-song-thumb" src={currentSong.thumbnailUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <div style={{ fontSize: 'clamp(34px, 5vw, 56px)', fontWeight: 900, color: config.templateOptions.noteColor }}>♪</div>
              )}
            </div>
            <div style={{ marginTop: 14, textAlign: 'center' }}>
              <div className="kh-label" style={{ color: config.accentColor, fontSize: 12, fontWeight: 900, letterSpacing: 2 }}>{current.label}</div>
              <div className="kh-song-title" style={{ marginTop: 8, fontSize: 'clamp(24px, 4.2vw, 54px)', fontWeight: 950, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.title}</div>
              {config.showArtist && currentSong && <div className="kh-song-artist" style={{ color: config.presetId === 'polaroid_white' ? '#4b5563' : config.secondaryColor, fontSize: 'clamp(13px, 1.8vw, 21px)', marginTop: 5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{current.artist}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const VerticalColumnSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const options = config.templateOptions;
  const current = getSetlistCurrentDisplay(config, state, view);
  const sideInset = `${options.contentInset}%`;

  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 28 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: 'transparent',
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        padding: `${options.topOffset}% ${sideInset} 18px`,
      }}>
        <div style={{
          width: '100%',
          height: `${Math.max(22, 92 - options.topOffset)}%`,
          minHeight: 0,
          display: 'grid',
          gridTemplateRows: config.showCurrent ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)',
          gap: Math.max(8, options.rowGap + 2),
          borderRadius: config.outerRadius,
          background: withAlpha('#080e16', config.overallOpacity),
          overflow: 'hidden',
        }}>
          {config.showCurrent && (
            <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
              minWidth: 0,
              width: '100%',
              padding: '8px 12px',
              boxSizing: 'border-box',
              color: config.textColor,
              background: `rgba(0, 0, 0, ${Math.max(options.titleBarOpacity, alphaValue(config.overallOpacity))})`,
              borderBottom: `1px solid ${config.accentColor}${Math.round(options.dividerOpacity * 255).toString(16).padStart(2, '0')}`,
              animation: getSetlistChangeAnimation(config),
            }}>
              <div className="kh-song-title" style={{
                fontSize: options.currentFontSize,
                fontWeight: 900,
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}>
                {current.title}
              </div>
              {(config.showArtist || config.showDuration) && current.song && (
                <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: Math.max(10, options.reserveFontSize - 1), marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {config.showArtist ? current.artist : ''}
                  {config.showArtist && config.showDuration ? ' · ' : ''}
                  {config.showDuration ? formatDuration(current.song.duration) : ''}
                </div>
              )}
            </div>
          )}

          {config.showUpcoming && (
            <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: options.rowGap }}>
                {view.upcomingSongs.length ? view.upcomingSongs.map((song, index) => {
                  const waitingNext = state.isStreamWaiting && index === 0;
                  return (
                    <div key={`${song.id}-${index}`} className="kh-song" data-state={waitingNext ? 'next' : 'upcoming'} data-index={view.upcomingStart + index + 1} style={{
                      minWidth: 0,
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '2px 8px',
                      borderLeft: waitingNext ? `3px solid ${config.accentColor}` : `1px solid ${config.accentColor}${Math.round(options.dividerOpacity * 120).toString(16).padStart(2, '0')}`,
                      color: waitingNext ? config.accentColor : config.textColor,
                      background: waitingNext ? `${config.accentColor}16` : 'transparent',
                      animation: getSetlistChangeAnimation(config),
                    }}>
                      <div className="kh-song-title" style={{
                        fontSize: options.reserveFontSize,
                        fontWeight: waitingNext ? 850 : 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}>
                        {song.title}
                      </div>
                      {(config.showArtist || config.showDuration) && (
                        <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: Math.max(9, options.reserveFontSize - 3), marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {config.showArtist ? (song.artist || 'Unknown Artist') : ''}
                          {config.showArtist && config.showDuration ? ' · ' : ''}
                          {config.showDuration ? formatDuration(song.duration) : ''}
                        </div>
                      )}
                    </div>
                  );
                }) : (
                  <EmptyText text={overlayText('overlays.defaults.noUpcoming')} color={config.secondaryColor} />
                )}
              </div>
            </AutoScrollArea>
          )}
        </div>
      </div>
    </div>
  );
};

const DiskIcon: React.FC<{
  config: SetlistOverlayTemplateConfig;
  active: boolean;
  spin: boolean;
  song?: OverlaySongMetadata | null;
}> = ({ config, active, spin, song }) => {
  const options = config.templateOptions;
  const size = options.diskSize;
  const duration = `${Math.max(1.4, 9 - options.diskSpinSpeed * 0.65)}s`;
  const common: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: '50%',
    flex: '0 0 auto',
    position: 'relative',
    animation: spin ? `khelperSetlistDiskSpin ${duration} linear infinite` : undefined,
    boxShadow: active ? `0 0 14px ${config.accentColor}66` : undefined,
  };

  if (options.diskStyle === 'thumbnail' && song?.thumbnailUrl) {
    return (
      <div style={{
        ...common,
        overflow: 'hidden',
        border: `${options.diskBorderWidth}px solid ${active ? config.accentColor : `${config.secondaryColor}bb`}`,
        boxSizing: 'border-box',
        background: 'rgba(0,0,0,0.28)',
      }}>
        <img src={song.thumbnailUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </div>
    );
  }

  if (options.diskStyle === 'dot') {
    return <div style={{ ...common, background: active ? config.accentColor : `${config.secondaryColor}88` }} />;
  }

  if (options.diskStyle === 'ring') {
    return (
      <div style={{
        ...common,
        border: `${Math.max(2, Math.round(size * 0.12))}px solid ${active ? config.accentColor : `${config.secondaryColor}aa`}`,
        boxSizing: 'border-box',
      }}>
        <div style={{
          position: 'absolute',
          inset: '34%',
          borderRadius: '50%',
          background: active ? config.accentColor : `${config.secondaryColor}88`,
        }} />
      </div>
    );
  }

  return (
    <div style={{
      ...common,
      overflow: 'hidden',
      background: `
        radial-gradient(circle at 50% 50%, rgba(0,0,0,0.86) 0 14%, transparent 15%),
        repeating-radial-gradient(circle, ${active ? config.accentColor : config.secondaryColor} 0 1px, rgba(0,0,0,0.32) 1px 3px, rgba(255,255,255,0.1) 3px 5px),
        conic-gradient(from 28deg, rgba(255,255,255,0.18), rgba(0,0,0,0.15) 18%, rgba(255,255,255,0.08) 34%, rgba(0,0,0,0.35) 58%, rgba(255,255,255,0.16) 76%, rgba(0,0,0,0.18))
      `,
      border: `1px solid ${active ? config.accentColor : `${config.secondaryColor}99`}`,
    }}>
      <div style={{
        position: 'absolute',
        left: '57%',
        top: '16%',
        width: '28%',
        height: '10%',
        borderRadius: 999,
        background: active ? `${config.accentColor}dd` : 'rgba(255,255,255,0.42)',
        boxShadow: `0 0 8px ${config.accentColor}66`,
        transform: 'rotate(24deg)',
      }} />
      <div style={{
        position: 'absolute',
        left: '23%',
        top: '68%',
        width: '15%',
        height: '6%',
        borderRadius: 999,
        background: 'rgba(255,255,255,0.35)',
        transform: 'rotate(-32deg)',
      }} />
      <div style={{
        position: 'absolute',
        inset: '34%',
        borderRadius: '50%',
        background: `radial-gradient(circle, rgba(0,0,0,0.52), ${active ? config.accentColor : config.secondaryColor} 72%)`,
        border: `1px solid ${active ? config.textColor : 'rgba(255,255,255,0.45)'}`,
      }} />
    </div>
  );
};

const SpinningDiskListSetlist: React.FC<{
  config: SetlistOverlayTemplateConfig;
  state: OverlaySetlistState;
  view: SetlistViewData;
  preview: boolean;
}> = ({ config, state, view, preview }) => {
  const options = config.templateOptions;
  const current = getSetlistCurrentDisplay(config, state, view);
  const historySongs = config.showHistory ? view.historySongs : [];
  const currentSpin = options.diskSpinMode === 'current' || options.diskSpinMode === 'all';
  const historySpin = options.diskSpinMode === 'all';

  return (
    <div style={{
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: preview ? 32 : 0,
      color: config.textColor,
      fontFamily: config.fontFamily,
      overflow: 'hidden',
      background: 'transparent',
    }}>
      <SetlistAnimationStyles />
      <div style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        display: 'grid',
        gridTemplateRows: 'minmax(0, 1fr) auto',
        gap: options.rowGap,
        padding: preview ? '20px 30px' : `${options.contentInset}%`,
        overflow: 'hidden',
      }}>
        <AutoScrollArea enabled={config.autoScroll} speed={config.autoScrollSpeed} pauseMs={config.autoScrollPauseMs}>
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', minHeight: '100%', gap: options.rowGap }}>
            {historySongs.length ? historySongs.map((song, index) => (
              <div key={`${song.id}-${index}`} className="kh-song" data-state="history" style={{
                minWidth: 0,
                width: '86%',
                alignSelf: 'flex-start',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '7px 10px',
                borderRadius: config.innerRadius,
                background: `rgba(12, 10, 18, ${alphaValue(config.overallOpacity)})`,
                border: '1px solid rgba(255,255,255,0.1)',
                opacity: Math.max(options.rowOpacity, alphaValue(config.overallOpacity)),
                animation: getSetlistChangeAnimation(config),
              }}>
                <DiskIcon config={config} active={false} spin={historySpin} song={song} />
                <div style={{ minWidth: 0 }}>
                  <div className="kh-song-title" style={{ fontSize: 15, fontWeight: 750, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {song.title}
                  </div>
                  {(config.showArtist || config.showDuration) && (
                    <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: 12, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {config.showArtist ? (song.artist || 'Unknown Artist') : ''}
                      {config.showArtist && config.showDuration ? ' · ' : ''}
                      {config.showDuration ? formatDuration(song.duration) : ''}
                    </div>
                  )}
                </div>
              </div>
            )) : null}
          </div>
        </AutoScrollArea>

        {config.showCurrent && (
          <div key={getSetlistCurrentAnimationKey(state, current)} className="kh-song" data-state={current.song && !state.isStreamWaiting ? 'current' : 'waiting'} style={{
            minWidth: 0,
            width: '100%',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 14px',
            borderRadius: config.innerRadius,
            background: `rgba(12, 10, 18, ${Math.max(alphaValue(config.overallOpacity), Math.min(0.96, options.rowOpacity + options.currentEmphasis * 0.24))})`,
            border: `1px solid ${config.accentColor}88`,
            boxShadow: `0 0 ${Math.round(options.currentGlow * 28)}px ${config.accentColor}66`,
            animation: getSetlistChangeAnimation(config),
          }}>
            <DiskIcon config={config} active spin={currentSpin && !state.isStreamWaiting} song={current.song} />
            <div style={{ minWidth: 0 }}>
              <div className="kh-label" style={{
                color: config.accentColor,
                fontSize: 11,
                fontWeight: 900,
                letterSpacing: 1.4,
              }}>
                {current.label}
              </div>
              <div className="kh-song-title" style={{
                fontSize: 18 + Math.round(options.currentEmphasis * 8),
                fontWeight: 950,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}>
                {current.title}
              </div>
              {(config.showArtist || config.showDuration) && current.song && (
                <div className="kh-song-artist" style={{ color: config.secondaryColor, fontSize: 12, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {config.showArtist ? current.artist : ''}
                  {config.showArtist && config.showDuration ? ' · ' : ''}
                  {config.showDuration ? formatDuration(current.song.duration) : ''}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const Section: React.FC<{
  label: string;
  count?: number;
  config: SetlistOverlayTemplateConfig;
  flex: React.CSSProperties['flex'];
  children: React.ReactNode;
  showCount?: boolean;
  section?: 'current' | 'upcoming' | 'history';
}> = ({ label, count = 0, config, flex, children, showCount = true, section }) => (
  <section className="kh-section" data-section={section} style={{ flex, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div className="kh-section-header" style={{
      flex: '0 0 auto',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      color: config.accentColor,
      fontSize: 12,
      fontWeight: 900,
      letterSpacing: 1.6,
      textTransform: 'uppercase',
      borderBottom: `1px solid ${config.accentColor}66`,
      paddingBottom: 5,
    }}>
      <span className="kh-label">{label}</span>
      {showCount && config.showCounts && <span className="kh-count">{count}</span>}
    </div>
    <div style={{
      flex: 1,
      display: 'flex',
      flexDirection: 'column',
      gap: config.density === 'compact' ? 6 : 8,
      overflow: 'hidden',
      minHeight: 0,
    }}>
      {children}
    </div>
  </section>
);

const WaitingCurrent: React.FC<{ text: string; song: OverlaySongMetadata | null; config: SetlistOverlayTemplateConfig }> = ({ text, song, config }) => {
  const title = song?.title || '...';

  return (
    <div className="kh-waiting" style={{
      borderRadius: config.innerRadius,
      border: `1px solid ${config.accentColor}55`,
      background: `${config.accentColor}12`,
      padding: config.density === 'compact' ? '10px 12px' : '14px 16px',
      color: config.textColor,
    }}>
      <div style={{ color: config.accentColor, fontSize: 12, fontWeight: 900, letterSpacing: 1.3 }}>{text}</div>
      <div style={{ marginTop: 6, minWidth: 0 }}>
        <div style={{ fontSize: 20, fontWeight: 850, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', opacity: song ? 1 : 0.55 }}>{title}</div>
        {song && config.showArtist && <div style={{ color: config.secondaryColor, fontSize: 13, marginTop: 2 }}>{song.artist || 'Unknown Artist'}</div>}
      </div>
    </div>
  );
};

const EmptyText: React.FC<{ text: string; color: string }> = ({ text, color }) => (
  <div className="kh-empty" style={{ color, fontSize: 13, opacity: 0.75, padding: '8px 4px' }}>{text}</div>
);

export function useOverlayDesignFromConfig<T extends LyricsOverlayDesign | SetlistOverlayDesign>(design: T) {
  return useMemo(() => design, [design]);
}
