import { describe, expect, it } from 'vitest';
import { karaokeState } from '../shared/lyricsEngine';
import {
  createLyricsThemeConfig,
  lyricsLayoutOf,
  lyricsStyleOf,
  normalizeLyricsThemeFields,
  panelBackground,
} from '../shared/lyricsThemes';
import { createDefaultLyricsConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { listOverlayLayouts, listOverlayThemes, switchLyricsTheme } from '../shared/overlayThemes';
import { boxAfterShapeChange, defaultBox, layoutIdOf } from '../shared/overlayBox';
import { filterThemeValues, manifestFromDesign } from '../shared/ktheme';
import { applyThemeChoice, currentThemeChoice } from '../src/components/overlayTemplates/themeLibraryHelpers';
import type { EditableLyricLine } from '../shared/lyrics';

const line = (id: string, text: string, timeSeconds: number | null): EditableLyricLine => ({ id, text, timeSeconds });

// a(0) b(2) c(4) d(6) end(8) …gap… e(16) f(18) end(20)
const SONG = [
  line('a', 'A', 0),
  line('b', 'B', 2),
  line('c', 'C', 4),
  line('d', 'D', 6),
  line('x', '', 8),
  line('e', 'E', 16),
  line('f', 'F', 18),
  line('y', '', 20),
];

describe('lyrics themes', () => {
  it('an old design is Classic scroll with its default style, unchanged', () => {
    const old = createDefaultLyricsConfig();
    expect(lyricsLayoutOf(old)).toBe('classic_scroll');
    expect(lyricsStyleOf(old)).toBe('default');
    expect(currentThemeChoice('lyrics', old, [])).toEqual({ themeId: 'classic_scroll', styleId: 'default' });
    const merged = mergeOverlayTemplatesConfig({ lyricsDesigns: [{ id: 'd', name: 'a', config: old }], setlistDesigns: [] });
    expect(merged.lyricsDesigns[0].config).toEqual(old);
  });

  it('lists four layouts, each with its styles', () => {
    expect(listOverlayLayouts('lyrics').map((layout) => layout.id)).toEqual(['classic_scroll', 'karaoke', 'caption_box', 'card_pop']);
    expect(listOverlayThemes('lyrics', 'classic_scroll').map((style) => style.id)).toEqual(['default', 'focus']);
    expect(listOverlayThemes('lyrics', 'karaoke').map((style) => style.id)).toEqual(['white', 'gold', 'sakura', 'stage_blue']);
    expect(listOverlayThemes('lyrics', 'caption_box').map((style) => style.id)).toEqual(['broadcast', 'glass', 'pill']);
    expect(listOverlayThemes('lyrics', 'card_pop').map((style) => style.id)).toEqual(['candy', 'night', 'clear']);
  });

  it('a new design on a theme gets its layout, style and box', () => {
    const result = applyThemeChoice('lyrics', { themeId: 'karaoke', styleId: 'gold' }, null, [])!;
    expect(result.config).toMatchObject({ layoutId: 'karaoke', styleId: 'gold', karaokeLines: 2, estimatedFill: true, countdownDots: true, activeColor: '#ffc533' });
    expect(result.config.box).toEqual(defaultBox('karaoke'));
    expect(currentThemeChoice('lyrics', result.config, [])).toEqual({ themeId: 'karaoke', styleId: 'gold' });
  });

  it('switching theme keeps the person\'s own changes unless the new theme sets them', () => {
    const mine = { ...createDefaultLyricsConfig(), fontFamily: '"Mine", sans-serif', activeColor: '#123456', lineGap: 40 };
    const result = switchLyricsTheme(mine, 'karaoke', 'white');
    expect(result.config.fontFamily).toBe('"Mine", sans-serif');
    expect(result.config.activeColor).toBe('#ffffff'); // the style's colour wins
    expect(result.config.lineGap).toBe(14); // the layout's spacing wins
    expect(result.keptFields).toContain('fontFamily');
    expect(result.replacedFields).toEqual(expect.arrayContaining(['activeColor', 'lineGap']));
    expect(result.layoutChanged).toBe(true);
    const back = switchLyricsTheme(result.config, 'classic_scroll', 'default');
    expect(back.config.fontFamily).toBe('"Mine", sans-serif');
    expect(back.config.estimatedFill).toBeUndefined();
    expect(back.config.karaokeLines).toBeUndefined();
  });

  it('a style switch within a layout keeps settings the person changed', () => {
    const gold = { ...createLyricsThemeConfig('karaoke', 'gold'), karaokeLines: 1, strokeWidth: 6 };
    const result = switchLyricsTheme(gold, 'karaoke', 'sakura');
    expect(result.config).toMatchObject({ styleId: 'sakura', karaokeLines: 1, strokeWidth: 6, activeColor: '#ff7eb3' });
    expect(result.layoutChanged).toBe(false);
  });

  it('repairs unreadable theme options and keeps unknown layouts out', () => {
    expect(normalizeLyricsThemeFields({ layoutId: 'nope', karaokeLines: 7, panelOpacity: 4, panelColor: 'red', inactiveBlur: 'x' }))
      .toEqual({ karaokeLines: 2, panelOpacity: 1 });
    expect(panelBackground({ panelColor: '#102030', panelOpacity: 0.5 })).toBe('rgba(16, 32, 48, 0.5)');
  });

  it('theme files carry the layout and the theme options, never the style id', () => {
    const config = createLyricsThemeConfig('caption_box', 'glass');
    const manifest = manifestFromDesign('lyrics', config, { id: 't', version: '1.0.0', name: 'T', appVersion: '3.6.0' });
    expect(manifest.layout.id).toBe('caption_box');
    expect(manifest.values).toMatchObject({ panelBlur: true, panelRadius: 18, displayMode: 'pages' });
    expect(manifest.values).not.toHaveProperty('styleId');
    expect(manifest.values).not.toHaveProperty('layoutId');
    expect(filterThemeValues('lyrics', { karaokeLines: 1 }).values).toEqual({ karaokeLines: 1 });
  });
});

describe('theme shapes and boxes', () => {
  it('Karaoke is always two rows (an old One-line value is kept but ignored); a vertical Caption box has its own box size', () => {
    expect(layoutIdOf('lyrics', { layoutId: 'karaoke', karaokeLines: 1 })).toBe('karaoke');
    expect(normalizeLyricsThemeFields({ karaokeLines: 1 })).toEqual({ karaokeLines: 1 });
    expect(layoutIdOf('lyrics', { layoutId: 'caption_box', direction: 'vertical' })).toBe('caption_box_tall');
    expect(defaultBox('caption_box_tall')).toEqual({ width: 220, height: 900 });
  });

  it('a box at the default size follows a shape change; a sized box stays', () => {
    const wide = { ...createLyricsThemeConfig('caption_box'), box: defaultBox('caption_box') };
    expect(boxAfterShapeChange('lyrics', wide, { ...wide, direction: 'vertical' })).toEqual(defaultBox('caption_box_tall'));
    const sized = { ...wide, box: { width: 1500, height: 300 } };
    expect(boxAfterShapeChange('lyrics', sized, { ...sized, direction: 'vertical' })).toEqual({ width: 1500, height: 300 });
    expect(boxAfterShapeChange('lyrics', createDefaultLyricsConfig(), { direction: 'vertical' })).toBeNull();
  });

  it('new Karaoke designs use one size for both rows', () => {
    const config = createLyricsThemeConfig('karaoke');
    expect(config.inactiveFontSize).toBe(config.activeFontSize);
  });
});

describe('karaoke rows', () => {
  it('one line: the line being sung with the next beneath', () => {
    expect(karaokeState(SONG, 2.5, 1)).toEqual({ rows: [1, 2], focus: 1, focusActive: true });
    expect(karaokeState(SONG, 7, 1)).toEqual({ rows: [3, null], focus: 3, focusActive: true });
  });

  it('two lines: rows alternate, and the other row shows the next line', () => {
    expect(karaokeState(SONG, 0.5, 2)?.rows).toEqual([0, 1]);
    expect(karaokeState(SONG, 2.5, 2)?.rows).toEqual([2, 1]);
    expect(karaokeState(SONG, 4.5, 2)?.rows).toEqual([2, 3]);
    expect(karaokeState(SONG, 6.5, 2)?.rows).toEqual([null, 3]);
  });

  it('clears during a long gap, brings the next passage back early and starts it on the top row', () => {
    expect(karaokeState(SONG, 10, 2)).toBeNull();
    expect(karaokeState(SONG, 13.5, 2)).toEqual({ rows: [5, 6], focus: 5, focusActive: false });
    expect(karaokeState(SONG, 16.5, 2)).toEqual({ rows: [5, 6], focus: 5, focusActive: true });
  });

  it('shows the first line before the song starts only in its lead-in', () => {
    const late = SONG.map((item) => ({ ...item, timeSeconds: item.timeSeconds === null ? null : item.timeSeconds + 10 }));
    expect(karaokeState(late, 2, 2)).toBeNull();
    expect(karaokeState(late, 8, 2)?.focus).toBe(0);
  });
});
