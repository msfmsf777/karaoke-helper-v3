/**
 * The lyrics building blocks every lyrics theme shares: display mode (Scroll or Pages), direction,
 * where furigana and romaji sit, alignment and line offset, long lines, estimated fill and countdown dots.
 *
 * They are optional fields of a lyrics design's config. A design without them draws exactly as before
 * (Scroll, horizontal, centred, furigana above, romaji below, wrapped lines, no fill, no dots), and older
 * builds ignore them. The renderer reads them only through resolveLyricsEngine, which also repairs bad values.
 */

import type { EditableLyricLine } from './lyrics';

export type LyricsDisplayMode = 'scroll' | 'pages';
export type LyricsPageReveal = 'follow' | 'together';
export type LyricsDirection = 'horizontal' | 'vertical';
export type LyricsFuriganaSide = 'over' | 'under';
export type LyricsRomajiSide = 'below' | 'above';
export type LyricsTextAlign = 'start' | 'center' | 'end';
export type LyricsLongLines = 'wrap' | 'shrink' | 'next_row';
export const LYRICS_ENTRANCES = ['none', 'fade', 'rise', 'pop', 'blur', 'typewriter', 'wave', 'spread'] as const;
export type LyricsEntrance = typeof LYRICS_ENTRANCES[number];
export type LyricsMotionSpeed = 'slow' | 'normal' | 'fast';
export const LYRICS_IDLE_MOTIONS = ['none', 'float', 'breathe', 'sway', 'tremble', 'shimmer', 'glow'] as const;
export type LyricsIdleMotion = typeof LYRICS_IDLE_MOTIONS[number];
export type LyricsIdleStrength = 'subtle' | 'normal';
export type LyricsIdleScope = 'active' | 'all';

export interface LyricsEngineFields {
  displayMode?: LyricsDisplayMode;
  /** Lines on a page: 1 or 2. */
  pageLines?: number;
  /** With 2 lines: the second line appears when it is sung (follow) or with the first (together). */
  pageReveal?: LyricsPageReveal;
  direction?: LyricsDirection;
  /** Furigana above the text (right of it when vertical) or below it (left of it when vertical). */
  furiganaSide?: LyricsFuriganaSide;
  romajiSide?: LyricsRomajiSide;
  textAlign?: LyricsTextAlign;
  /** Pixels each following line is shifted, for a staggered look. */
  lineOffset?: number;
  longLines?: LyricsLongLines;
  /** Sweep the active line from its start to its end time. */
  estimatedFill?: boolean;
  /** Three dots count down before singing resumes after a long gap. */
  countdownDots?: boolean;
  /** How lines arrive in Pages; they leave the same way, reversed. */
  entrance?: LyricsEntrance;
  motionSpeed?: LyricsMotionSpeed;
  /** A small continuous motion while a line is on screen. */
  idleMotion?: LyricsIdleMotion;
  idleStrength?: LyricsIdleStrength;
  idleScope?: LyricsIdleScope;
}

export type LyricsEngine = Required<LyricsEngineFields>;

export const LYRICS_ENGINE_DEFAULTS: LyricsEngine = {
  displayMode: 'scroll',
  pageLines: 2,
  pageReveal: 'follow',
  direction: 'horizontal',
  furiganaSide: 'over',
  romajiSide: 'below',
  textAlign: 'center',
  lineOffset: 0,
  longLines: 'wrap',
  estimatedFill: false,
  countdownDots: false,
  entrance: 'none',
  motionSpeed: 'normal',
  idleMotion: 'none',
  idleStrength: 'subtle',
  idleScope: 'active',
};

/** The line offset slider goes to LINE_OFFSET_SLIDER_MAX; a typed value can go up to LINE_OFFSET_MAX. */
export const LINE_OFFSET_SLIDER_MAX = 200;
export const LINE_OFFSET_MAX = 600;
/** A gap this long or longer before a line gets countdown dots, and lets Pages clear the screen. */
export const LONG_GAP_SECONDS = 5;
/** How long before singing resumes a page comes back after a long gap, and the dots count down. */
export const LEAD_IN_SECONDS = 3;
/** A line with nothing after it lasts this long for the fill. */
const LAST_LINE_SECONDS = 5;

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

export function resolveLyricsEngine(config: object): LyricsEngine {
  const raw = config as LyricsEngineFields;
  const d = LYRICS_ENGINE_DEFAULTS;
  const offset = Number(raw.lineOffset);
  return {
    displayMode: pick(raw.displayMode, ['scroll', 'pages'], d.displayMode),
    pageLines: Number(raw.pageLines) === 1 ? 1 : 2,
    pageReveal: pick(raw.pageReveal, ['follow', 'together'], d.pageReveal),
    direction: pick(raw.direction, ['horizontal', 'vertical'], d.direction),
    furiganaSide: pick(raw.furiganaSide, ['over', 'under'], d.furiganaSide),
    romajiSide: pick(raw.romajiSide, ['below', 'above'], d.romajiSide),
    textAlign: pick(raw.textAlign, ['start', 'center', 'end'], d.textAlign),
    lineOffset: Number.isFinite(offset) ? Math.round(Math.max(0, Math.min(LINE_OFFSET_MAX, offset))) : d.lineOffset,
    longLines: pick(raw.longLines, ['wrap', 'shrink', 'next_row'], d.longLines),
    estimatedFill: raw.estimatedFill === true,
    countdownDots: raw.countdownDots === true,
    entrance: pick(raw.entrance, LYRICS_ENTRANCES, d.entrance),
    motionSpeed: pick(raw.motionSpeed, ['slow', 'normal', 'fast'], d.motionSpeed),
    idleMotion: pick(raw.idleMotion, LYRICS_IDLE_MOTIONS, d.idleMotion),
    idleStrength: pick(raw.idleStrength, ['subtle', 'normal'], d.idleStrength),
    idleScope: pick(raw.idleScope, ['active', 'all'], d.idleScope),
  };
}

const isText = (line: EditableLyricLine | undefined) => Boolean(line && line.text.trim().length > 0);
const timeOf = (line: EditableLyricLine | undefined) => (line && typeof line.timeSeconds === 'number' && Number.isFinite(line.timeSeconds) ? line.timeSeconds : null);

/** When a line stops being sung: the next line's start (a blank line marks the end), else a few seconds on. */
export function lineEndTime(lines: EditableLyricLine[], index: number): number | null {
  const start = timeOf(lines[index]);
  if (start === null) return null;
  for (let next = index + 1; next < lines.length; next++) {
    const time = timeOf(lines[next]);
    if (time !== null && time > start) return time;
  }
  return start + LAST_LINE_SECONDS;
}

/** How far the fill has swept the line, from 0 before its start to 1 at its end. */
export function lineFillProgress(lines: EditableLyricLine[], index: number, currentTime: number): number {
  const start = timeOf(lines[index]);
  const end = lineEndTime(lines, index);
  if (start === null || end === null) return 0;
  if (currentTime <= start) return 0;
  if (currentTime >= end) return 1;
  return (currentTime - start) / (end - start);
}

/** How long nobody sang before this text line: since the last text line ended, or since the start for the first. */
export function gapBefore(lines: EditableLyricLine[], textIndex: number): number {
  const start = timeOf(lines[textIndex]);
  if (start === null) return 0;
  for (let previous = textIndex - 1; previous >= 0; previous--) {
    if (!isText(lines[previous])) continue;
    const end = lineEndTime(lines, previous);
    return end === null ? 0 : start - end;
  }
  return start; // the first line: the gap is the intro
}

/**
 * Countdown dots for the line about to be sung after a long gap: 3, 2, then 1 dot over the last three
 * seconds before it starts. Null when no dots show.
 */
export function countdownState(lines: EditableLyricLine[], currentTime: number): { lineIndex: number; dots: number } | null {
  for (let index = 0; index < lines.length; index++) {
    const start = timeOf(lines[index]);
    if (start === null || !isText(lines[index]) || start <= currentTime) continue;
    const remaining = start - currentTime;
    if (remaining > LEAD_IN_SECONDS || gapBefore(lines, index) < LONG_GAP_SECONDS) return null;
    return { lineIndex: index, dots: Math.max(1, Math.min(3, Math.ceil(remaining))) };
  }
  return null;
}

export interface LyricPage {
  /** Indexes into the lyric lines, in singing order. */
  lines: number[];
}

/**
 * Splits the lyrics into pages of 1 or 2 text lines. A blank line (an instrumental gap) always ends a page.
 * With isAlone, a line that needs both rows (Use the next row) gets a page of its own.
 */
export function buildLyricPages(lines: EditableLyricLine[], pageLines: number, isAlone: (index: number) => boolean = () => false): LyricPage[] {
  const size = pageLines === 1 ? 1 : 2;
  const pages: LyricPage[] = [];
  let current: number[] = [];
  const flush = () => {
    if (current.length) pages.push({ lines: current });
    current = [];
  };
  lines.forEach((line, index) => {
    if (!isText(line)) {
      flush();
      return;
    }
    if (isAlone(index)) {
      flush();
      pages.push({ lines: [index] });
      return;
    }
    current.push(index);
    if (current.length >= size) flush();
  });
  flush();
  return pages;
}

export interface LyricPageState {
  /** The page on screen, or -1 when the screen is clear. */
  pageIndex: number;
  /** The lines of that page that show now. */
  shown: number[];
}

/**
 * Which page shows at this time. A page comes on when its first line starts and stays until the next page
 * starts, or until its last line ends when a long gap follows (the screen then clears). After a long gap
 * or before the first line, the next page comes back LEAD_IN_SECONDS early so the singer can read ahead.
 * With "follow", a page's later lines appear only when they start.
 */
export function resolvePageState(lines: EditableLyricLine[], pages: LyricPage[], currentTime: number, reveal: LyricsPageReveal): LyricPageState {
  const startOf = (page: LyricPage) => timeOf(lines[page.lines[0]]);
  let pageIndex = -1;
  for (let index = 0; index < pages.length; index++) {
    const start = startOf(pages[index]);
    if (start === null) continue;
    const leadIn = gapBefore(lines, pages[index].lines[0]) >= LONG_GAP_SECONDS ? LEAD_IN_SECONDS : 0;
    if (currentTime >= start - leadIn) pageIndex = index;
    else break;
  }
  if (pageIndex < 0) return { pageIndex: -1, shown: [] };
  const page = pages[pageIndex];
  const last = page.lines[page.lines.length - 1];
  const end = lineEndTime(lines, last);
  const next = pages[pageIndex + 1];
  const nextStart = next ? startOf(next) : null;
  const longGapAfter = nextStart === null || (end !== null && nextStart - end >= LONG_GAP_SECONDS);
  if (longGapAfter && end !== null && currentTime >= end) return { pageIndex: -1, shown: [] };
  const firstStart = startOf(page) ?? 0;
  const shown = reveal === 'together' || currentTime < firstStart
    ? page.lines.slice(0, reveal === 'together' ? page.lines.length : 1)
    : page.lines.filter((index, position) => position === 0 || (timeOf(lines[index]) ?? Infinity) <= currentTime);
  return { pageIndex, shown };
}

/** Pages for lyrics without timing: the page holding the line the app shows. */
export function pageForLine(pages: LyricPage[], lineIndex: number): number {
  let found = -1;
  pages.forEach((page, index) => {
    if (found < 0 && page.lines[page.lines.length - 1] >= lineIndex) found = index;
  });
  return found < 0 ? pages.length - 1 : found;
}

/** How long an entrance (or exit) takes at each speed. */
export const MOTION_MS: Record<LyricsMotionSpeed, number> = { slow: 900, normal: 550, fast: 320 };
/** Entrances that move letter by letter; the others move the whole line. */
export const LETTER_ENTRANCES: readonly LyricsEntrance[] = ['typewriter', 'wave', 'spread'];

/**
 * When each letter starts, for letter-by-letter motion: spread evenly over most of the entrance time,
 * so a long line takes no longer than a short one.
 */
/**
 * How long an entrance takes, shortened when lines come quickly: the entrance and its reversed exit together
 * take at most 70% of the time the line is on screen, so a quick line is never cut off mid-motion.
 * Letter-by-letter entrances run longer than their base time (the letters start one after another), so their
 * base time is shortened more.
 */
export function motionMsFor(engine: Pick<LyricsEngine, 'motionSpeed' | 'entrance'>, onScreenSeconds?: number): number {
  const base = MOTION_MS[engine.motionSpeed];
  if (onScreenSeconds === undefined || !Number.isFinite(onScreenSeconds) || onScreenSeconds <= 0) return base;
  const stretch = engine.entrance === 'typewriter' ? 1.2 : LETTER_ENTRANCES.includes(engine.entrance) ? 1.4 : 1;
  const budget = (onScreenSeconds * 1000 * 0.35) / stretch;
  return Math.round(Math.max(80, Math.min(base, budget)));
}

export function letterDelayMs(index: number, count: number, totalMs: number): number {
  if (count <= 1) return 0;
  return Math.round((index / (count - 1)) * totalMs * 0.8);
}

export interface KaraokeState {
  /** The line in each row (One: the line, then the next one small; Two: KTV rows), or null for an empty row. */
  rows: [number | null, number | null];
  /** The line being sung, or about to be. */
  focus: number;
  /** True while the focus line is being sung (it fills); false while it waits. */
  focusActive: boolean;
}

/**
 * Karaoke rows at this time. The focus is the line being sung, else the next line, which shows early only
 * when no long gap comes first (then it comes back LEAD_IN_SECONDS before it starts). With Two rows, lines
 * alternate between the rows from the start of each passage, and the other row always shows the next line:
 * while the top row is sung the bottom one waits, and the top one is replaced once its line is over.
 */
export function karaokeState(lines: EditableLyricLine[], currentTime: number, rowCount: number): KaraokeState | null {
  const text = lines.map((line, index) => (isText(line) && timeOf(line) !== null ? index : -1)).filter((index) => index >= 0);
  let focus = -1;
  let focusActive = false;
  for (const index of text) {
    const start = timeOf(lines[index])!;
    const end = lineEndTime(lines, index) ?? start;
    if (start <= currentTime && currentTime < end) { focus = index; focusActive = true; }
  }
  if (focus < 0) {
    const upcoming = text.find((index) => timeOf(lines[index])! > currentTime);
    if (upcoming === undefined) return null;
    if (gapBefore(lines, upcoming) >= LONG_GAP_SECONDS && timeOf(lines[upcoming])! - currentTime > LEAD_IN_SECONDS) return null;
    focus = upcoming;
  }
  const position = text.indexOf(focus);
  const following = text[position + 1];
  const next = following !== undefined && gapBefore(lines, following) < LONG_GAP_SECONDS ? following : null;
  if (rowCount === 1) return { rows: [focus, next], focus, focusActive };
  let ordinal = 0;
  for (let back = position; back > 0 && gapBefore(lines, text[back]) < LONG_GAP_SECONDS; back--) ordinal++;
  const rows: [number | null, number | null] = ordinal % 2 === 0 ? [focus, next] : [next, focus];
  return { rows, focus, focusActive };
}
