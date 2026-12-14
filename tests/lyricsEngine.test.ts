import { describe, expect, it } from 'vitest';
import {
  LYRICS_ENGINE_DEFAULTS,
  buildLyricPages,
  countdownState,
  lineEndTime,
  letterDelayMs,
  motionMsFor,
  lineFillProgress,
  pageForLine,
  resolveLyricsEngine,
  resolvePageState,
} from '../shared/lyricsEngine';
import { createDefaultLyricsConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import type { EditableLyricLine } from '../shared/lyrics';

const line = (id: string, text: string, timeSeconds: number | null): EditableLyricLine => ({ id, text, timeSeconds });

// a(0) b(2) c(4) end(6) …gap… d(14) e(16) end(18)
const SONG = [
  line('a', 'A line', 0),
  line('b', 'B line', 2),
  line('c', 'C line', 4),
  line('x', '', 6),
  line('d', 'D line', 14),
  line('e', 'E line', 16),
  line('y', '', 18),
];

describe('lyrics engine settings', () => {
  it('an old design gets the behaviour it always had', () => {
    expect(resolveLyricsEngine(createDefaultLyricsConfig())).toEqual(LYRICS_ENGINE_DEFAULTS);
    expect(LYRICS_ENGINE_DEFAULTS).toMatchObject({ displayMode: 'scroll', direction: 'horizontal', textAlign: 'center', longLines: 'wrap', estimatedFill: false, countdownDots: false });
  });

  it('repairs values it cannot use', () => {
    const engine = resolveLyricsEngine({ displayMode: 'grid', pageLines: 7, lineOffset: 900, longLines: 'x', estimatedFill: 'yes' });
    expect(engine.displayMode).toBe('scroll');
    expect(engine.pageLines).toBe(2);
    expect(engine.lineOffset).toBe(600);
    expect(engine.longLines).toBe('wrap');
    expect(engine.estimatedFill).toBe(false);
  });

  it('saved engine fields survive loading', () => {
    const config = mergeOverlayTemplatesConfig({
      lyricsDesigns: [{ id: 'default', name: 'a', config: { displayMode: 'pages', pageLines: 1, direction: 'vertical', countdownDots: true } }],
      setlistDesigns: [],
    });
    expect(resolveLyricsEngine(config.lyricsDesigns[0].config)).toMatchObject({ displayMode: 'pages', pageLines: 1, direction: 'vertical', countdownDots: true });
  });
});

describe('line timing', () => {
  it('a line ends when the next line or end marker starts', () => {
    expect(lineEndTime(SONG, 0)).toBe(2);
    expect(lineEndTime(SONG, 2)).toBe(6);
    expect(lineEndTime([line('a', 'A', 3)], 0)).toBe(8);
    expect(lineEndTime([line('a', 'A', null)], 0)).toBeNull();
  });

  it('the fill sweeps from start to end', () => {
    expect(lineFillProgress(SONG, 2, 3)).toBe(0);
    expect(lineFillProgress(SONG, 2, 5)).toBe(0.5);
    expect(lineFillProgress(SONG, 2, 7)).toBe(1);
  });

  it('countdown dots show over the last three seconds before a long gap ends', () => {
    expect(countdownState(SONG, 9)).toBeNull();
    expect(countdownState(SONG, 11.5)).toEqual({ lineIndex: 4, dots: 3 });
    expect(countdownState(SONG, 12.5)).toEqual({ lineIndex: 4, dots: 2 });
    expect(countdownState(SONG, 13.5)).toEqual({ lineIndex: 4, dots: 1 });
    expect(countdownState(SONG, 1)).toBeNull(); // b follows a directly
  });

  it('a long intro also gets countdown dots', () => {
    const song = [line('a', 'A', 10), line('b', 'B', 12)];
    expect(countdownState(song, 8)).toEqual({ lineIndex: 0, dots: 2 });
    expect(countdownState(song, 5)).toBeNull();
  });
});

describe('pages', () => {
  it('pairs lines and never across a gap', () => {
    expect(buildLyricPages(SONG, 2).map((page) => page.lines)).toEqual([[0, 1], [2], [4, 5]]);
    expect(buildLyricPages(SONG, 1).map((page) => page.lines)).toEqual([[0], [1], [2], [4], [5]]);
  });

  it('a line that needs both rows gets a page of its own', () => {
    expect(buildLyricPages(SONG, 2, (index) => index === 1).map((page) => page.lines)).toEqual([[0], [1], [2], [4, 5]]);
  });

  it('follow: the second line appears when it is sung; together: at once', () => {
    const pages = buildLyricPages(SONG, 2);
    expect(resolvePageState(SONG, pages, 0.5, 'follow')).toEqual({ pageIndex: 0, shown: [0] });
    expect(resolvePageState(SONG, pages, 2.5, 'follow')).toEqual({ pageIndex: 0, shown: [0, 1] });
    expect(resolvePageState(SONG, pages, 0.5, 'together')).toEqual({ pageIndex: 0, shown: [0, 1] });
  });

  it('the next page replaces the last when it starts, and the screen clears in a long gap', () => {
    const pages = buildLyricPages(SONG, 2);
    expect(resolvePageState(SONG, pages, 4.5, 'follow').pageIndex).toBe(1);
    expect(resolvePageState(SONG, pages, 7, 'follow')).toEqual({ pageIndex: -1, shown: [] });
    expect(resolvePageState(SONG, pages, 19, 'follow')).toEqual({ pageIndex: -1, shown: [] });
  });

  it('after a long gap the next page comes back three seconds early', () => {
    const pages = buildLyricPages(SONG, 2);
    expect(resolvePageState(SONG, pages, 10.9, 'follow').pageIndex).toBe(-1);
    expect(resolvePageState(SONG, pages, 11.1, 'follow')).toEqual({ pageIndex: 2, shown: [4] });
  });

  it('lyrics without timing show the page holding the line the app shows', () => {
    const pages = buildLyricPages(SONG, 2);
    expect(pageForLine(pages, 1)).toBe(0);
    expect(pageForLine(pages, 3)).toBe(2);
    expect(pageForLine(pages, 99)).toBe(2);
  });
});

describe('motion settings', () => {
  it('motion is off unless chosen, and bad values fall back', () => {
    expect(resolveLyricsEngine({})).toMatchObject({ entrance: 'none', idleMotion: 'none', motionSpeed: 'normal', idleStrength: 'subtle', idleScope: 'active' });
    expect(resolveLyricsEngine({ entrance: 'explode', idleMotion: 'spin' })).toMatchObject({ entrance: 'none', idleMotion: 'none' });
    expect(resolveLyricsEngine({ entrance: 'wave', idleMotion: 'float', idleScope: 'all' })).toMatchObject({ entrance: 'wave', idleMotion: 'float', idleScope: 'all' });
  });

  it('motion fits quick lines and keeps its base time otherwise', () => {
    const engine = { motionSpeed: 'slow' as const, entrance: 'rise' as const };
    expect(motionMsFor(engine)).toBe(900);
    expect(motionMsFor(engine, 10)).toBe(900);
    expect(motionMsFor(engine, 1)).toBe(350); // 35% of the second it is on screen, for the entrance (the exit takes as long)
    expect(motionMsFor({ motionSpeed: 'slow', entrance: 'typewriter' }, 1)).toBe(292); // letters run 1.2× the base time
    expect(motionMsFor(engine, 0.1)).toBe(80);
  });

  it('letters are spread over the same time however long the line is', () => {
    expect(letterDelayMs(0, 10, 500)).toBe(0);
    expect(letterDelayMs(9, 10, 500)).toBe(400);
    expect(letterDelayMs(29, 30, 500)).toBe(400);
    expect(letterDelayMs(0, 1, 500)).toBe(0);
  });
});
