import React from 'react';
import type { EditableLyricLine } from '../../library/lyrics';
import type { EnrichedLyricLine } from '../../../shared/songTypes';
import type { LyricsOverlayTemplateConfig } from '../../../shared/overlayTemplates';
import { LETTER_ENTRANCES, MOTION_MS, letterDelayMs, type LyricsEngine } from '../../../shared/lyricsEngine';

/** How a lyric line's text, readings, outline and motion draw; shared by every lyrics display mode. */

/** Letter-by-letter motion: the style for letter `index` of `count`, or null to keep the text whole. */
export type LetterStyle = ((index: number, count: number) => React.CSSProperties) | null;

// Intl.Segmenter is in Chromium (Electron, OBS) but not in this project's TypeScript lib.
type Segmenter = new (locale: undefined, options: { granularity: 'grapheme' | 'word' }) => { segment: (text: string) => Iterable<{ segment: string }> };
const SegmenterClass = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter;

const graphemes = (text: string) => (SegmenterClass
  ? Array.from(new SegmenterClass(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment)
  : Array.from(text));
const words = (text: string) => (SegmenterClass
  ? Array.from(new SegmenterClass(undefined, { granularity: 'word' }).segment(text), (part) => part.segment)
  : text.split(/(\s+)/));

/** Letters as their own boxes, kept together by word so lines still break between words. */
const splitLetters = (text: string, start: number, count: number, letterStyle: (index: number, count: number) => React.CSSProperties, key: string) => {
  let index = start;
  return words(text).map((word, wordIndex) => {
    if (/^\s+$/.test(word)) return word;
    return (
      <span key={`${key}-${wordIndex}`} style={{ whiteSpace: 'nowrap' }}>
        {graphemes(word).map((letter) => {
          const style = letterStyle(index, count);
          index += 1;
          return <span key={index} className="kh-ch" style={{ display: 'inline-block', ...style }}>{letter}</span>;
        })}
      </span>
    );
  });
};

/** In vertical text, runs of one or two digits sit upright side by side (tate-chu-yoko). */
const uprightDigits = (text: string, key: string): React.ReactNode => {
  const parts = text.split(/(?<![0-9])([0-9]{1,2})(?![0-9])/);
  if (parts.length === 1) return text;
  return parts.map((part, index) => (index % 2 === 1
    ? <span key={`${key}-${index}`} style={{ textCombineUpright: 'all' }}>{part}</span>
    : part));
};

const letterCount = (text: string) => words(text).reduce((sum, word) => sum + (/^\s+$/.test(word) ? 0 : graphemes(word).length), 0);

export const renderLyricContent = (
  line: EditableLyricLine,
  enriched: EnrichedLyricLine | null | undefined,
  showFurigana: boolean,
  showRomaji: boolean,
  config: LyricsOverlayTemplateConfig,
  engine?: Partial<Pick<LyricsEngine, 'furiganaSide' | 'romajiSide' | 'direction'>>,
  letterStyle: LetterStyle = null,
) => {
  if (line.text.trim().length === 0) {
    return <div aria-hidden="true">&nbsp;</div>;
  }

  const furiganaUnder = engine?.furiganaSide === 'under';
  const ruby = showFurigana && enriched ? enriched.ruby : null;
  const segments = ruby ?? [{ surface: line.text, furigana: null as string | null }];
  // A ruby group moves as one letter so its reading stays over it.
  const count = letterStyle ? segments.reduce((sum, segment) => sum + (segment.furigana ? 1 : letterCount(segment.surface)), 0) : 0;
  let next = 0;
  const pieces = segments.map((segment, index) => {
    const key = `${segment.surface}-${index}`;
    if (segment.furigana) {
      const rubyNode = (
        <ruby key={key} className="kh-lyric-ruby" style={{ rubyPosition: furiganaUnder ? 'under' : 'over' }}>
          {segment.surface}
          <rt className="kh-lyric-furigana" style={{ fontSize: '0.46em', opacity: 0.88, ...(furiganaUnder ? { paddingTop: 4 } : { paddingBottom: 4 }) }}>{segment.furigana}</rt>
        </ruby>
      );
      if (!letterStyle) return rubyNode;
      const style = letterStyle(next, count);
      next += 1;
      return <span key={key} className="kh-ch" style={{ display: 'inline-block', ...style }}>{rubyNode}</span>;
    }
    const surface = engine?.direction === 'vertical' ? uprightDigits(segment.surface, key) : segment.surface;
    if (!letterStyle) return ruby ? <span key={key}>{surface}</span> : surface;
    const nodes = splitLetters(segment.surface, next, count, letterStyle, key);
    next += letterCount(segment.surface);
    return <span key={key}>{nodes}</span>;
  });
  const mainContent = ruby || letterStyle || engine?.direction === 'vertical' ? pieces : line.text;

  const romajiAbove = engine?.romajiSide === 'above';
  const romaji = showRomaji && enriched?.romaji ? (
    <div className="kh-lyric-romaji" style={{
      fontSize: '0.5em',
      opacity: 0.8,
      ...(romajiAbove ? { marginBottom: config.romajiMarginTop } : { marginTop: config.romajiMarginTop }),
      fontWeight: 500,
      letterSpacing: config.romajiLetterSpacing,
    }}>
      {enriched.romaji}
    </div>
  ) : null;

  return (
    <>
      {romajiAbove && romaji}
      <div className="kh-lyric-text">{mainContent}</div>
      {!romajiAbove && romaji}
    </>
  );
};

export const lyricTextShadow = (config: LyricsOverlayTemplateConfig, glowing: boolean) => [
  config.strokeWidth > 0
    ? `0 0 1px ${config.strokeColor}, -${config.strokeWidth}px 0 ${config.strokeColor}, ${config.strokeWidth}px 0 ${config.strokeColor}, 0 -${config.strokeWidth}px ${config.strokeColor}, 0 ${config.strokeWidth}px ${config.strokeColor}`
    : '',
  glowing && config.glowStrength > 0 ? `0 0 ${Math.round(30 * config.glowStrength)}px ${config.glowColor}` : '',
].filter(Boolean).join(', ') || undefined;

/** The writing direction and alignment for a lyrics box. */
export const engineTextStyle = (engine: LyricsEngine): React.CSSProperties => ({
  writingMode: engine.direction === 'vertical' ? 'vertical-rl' : undefined,
  textOrientation: engine.direction === 'vertical' ? 'mixed' : undefined,
  textAlign: engine.textAlign,
});

/**
 * Entrance and idle keyframes. Idle motion reads --kh-s (strength: 0.5 subtle, 1 normal) and stays within
 * about 2 px of movement or 1° of tilt, so text never smears.
 */
export const LYRICS_MOTION_CSS = `
@keyframes kh-in-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes kh-in-rise { from { opacity: 0; transform: translateY(0.45em); } to { opacity: 1; transform: none; } }
@keyframes kh-in-pop { 0% { opacity: 0; transform: scale(0.82); } 70% { opacity: 1; transform: scale(1.04); } 100% { opacity: 1; transform: none; } }
@keyframes kh-in-blur { from { opacity: 0; filter: blur(10px); } to { opacity: 1; filter: none; } }
@keyframes kh-in-typewriter { from { opacity: 0; } to { opacity: 1; } }
@keyframes kh-in-wave { 0% { opacity: 0; transform: translateY(-0.5em); } 60% { opacity: 1; transform: translateY(0.08em); } 100% { opacity: 1; transform: none; } }
@keyframes kh-in-spread { from { opacity: 0; transform: translateX(calc(var(--kh-d, 0) * -1.2em)); } to { opacity: 1; transform: none; } }
@keyframes kh-idle-float { from { transform: translateY(0); } to { transform: translateY(calc(var(--kh-s) * -2px)); } }
@keyframes kh-idle-breathe { from { transform: scale(1); } to { transform: scale(calc(1 + var(--kh-s) * 0.004)); } }
@keyframes kh-idle-sway { from { transform: rotate(calc(var(--kh-s) * -1deg)); } to { transform: rotate(calc(var(--kh-s) * 1deg)); } }
@keyframes kh-idle-tremble { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(calc(var(--kh-s) * 0.8px), calc(var(--kh-s) * -0.6px)); } 50% { transform: translate(calc(var(--kh-s) * -0.6px), calc(var(--kh-s) * 0.8px)); } 75% { transform: translate(calc(var(--kh-s) * 0.6px), calc(var(--kh-s) * 0.6px)); } }
@keyframes kh-idle-shimmer { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(calc(1 + var(--kh-s) * 0.6)); } }
@keyframes kh-idle-glow { from { filter: drop-shadow(0 0 0 currentColor); } to { filter: drop-shadow(0 0 calc(var(--kh-s) * 10px) currentColor); } }
`;

const IDLE_ANIMATION: Record<Exclude<LyricsEngine['idleMotion'], 'none' | 'shimmer'>, string> = {
  float: 'kh-idle-float 2.6s ease-in-out infinite alternate',
  breathe: 'kh-idle-breathe 3s ease-in-out infinite alternate',
  sway: 'kh-idle-sway 3.2s ease-in-out infinite alternate',
  tremble: 'kh-idle-tremble 0.5s linear infinite',
  glow: 'kh-idle-glow 2.2s ease-in-out infinite alternate',
};

/** Whether this line moves while idle. */
export const hasIdle = (engine: LyricsEngine, isActive: boolean) => engine.idleMotion !== 'none' && (engine.idleScope === 'all' || isActive);

/** The idle motion for a whole line (shimmer moves letter by letter instead, see motionLetterStyle). */
export const idleLineStyle = (engine: LyricsEngine, isActive: boolean): React.CSSProperties | undefined => {
  if (!hasIdle(engine, isActive) || engine.idleMotion === 'none' || engine.idleMotion === 'shimmer') return undefined;
  return { ['--kh-s' as string]: engine.idleStrength === 'normal' ? 1 : 0.5, animation: IDLE_ANIMATION[engine.idleMotion], transformOrigin: 'center' } as React.CSSProperties;
};

/** The entrance (or, reversed, exit) for a whole line. */
export const entranceLineStyle = (engine: LyricsEngine, leaving: boolean, ms = MOTION_MS[engine.motionSpeed]): React.CSSProperties | undefined => {
  if (engine.entrance === 'none' || LETTER_ENTRANCES.includes(engine.entrance)) return undefined;
  return { animation: `kh-in-${engine.entrance} ${ms}ms ease ${leaving ? 'reverse' : 'normal'} both` };
};

/** Letter-by-letter motion for a line, or null when nothing moves by letter. */
export const motionLetterStyle = (engine: LyricsEngine, options: { entering: boolean; leaving: boolean; idle: boolean; ms?: number }): LetterStyle => {
  const letterEntrance = (options.entering || options.leaving) && LETTER_ENTRANCES.includes(engine.entrance);
  const shimmer = options.idle && engine.idleMotion === 'shimmer';
  if (!letterEntrance && !shimmer) return null;
  const total = options.ms ?? MOTION_MS[engine.motionSpeed];
  const strength = engine.idleStrength === 'normal' ? 1 : 0.5;
  return (index, count) => {
    const animations: string[] = [];
    if (letterEntrance) {
      const each = engine.entrance === 'typewriter' ? 1 : Math.round(total * 0.6);
      const delay = letterDelayMs(index, count, engine.entrance === 'typewriter' ? total * 1.5 : total);
      animations.push(`kh-in-${engine.entrance} ${each}ms ${engine.entrance === 'typewriter' ? 'steps(1, end)' : 'ease'} ${delay}ms ${options.leaving ? 'reverse' : 'normal'} both`);
    }
    if (shimmer) animations.push(`kh-idle-shimmer 2.4s ease-in-out ${Math.round((index / Math.max(1, count)) * 1200)}ms infinite`);
    return {
      animation: animations.join(', '),
      ['--kh-d' as string]: count > 1 ? (index - (count - 1) / 2) / count : 0,
      ['--kh-s' as string]: strength,
    } as React.CSSProperties;
  };
};
