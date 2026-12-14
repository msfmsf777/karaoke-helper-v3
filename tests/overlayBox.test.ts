import { describe, expect, it } from 'vitest';
import {
  boxAfterThemeChange,
  clampBox,
  defaultBox,
  getDesignBox,
  minBox,
  obsLink,
  obsSourceSize,
  scaleBox,
  withBox,
} from '../shared/overlayBox';
import { createDefaultSetlistConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { SETLIST_LAYOUT_IDS } from '../shared/overlayThemes';

describe('overlay boxes', () => {
  it('a design without a box draws on the full canvas, as before', () => {
    const config = createDefaultSetlistConfig('compact_strip');
    expect(getDesignBox(config)).toBeNull();
    expect(obsSourceSize(config)).toEqual({ width: 1920, height: 1080 });
  });

  it('every setlist layout and the lyrics layout has default and minimum sizes that fit', () => {
    for (const layout of [...SETLIST_LAYOUT_IDS, 'classic_scroll']) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        const box = defaultBox(layout, orientation);
        const min = minBox(layout);
        expect(box.width).toBeGreaterThanOrEqual(min.width);
        expect(box.height).toBeGreaterThanOrEqual(min.height);
        const stage = orientation === 'landscape' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
        expect(box.width).toBeLessThanOrEqual(stage.width);
        expect(box.height).toBeLessThanOrEqual(stage.height);
      }
    }
  });

  it('keeps a box within the minimum and the largest canvas', () => {
    expect(clampBox('compact_strip', { width: 10, height: 5000 })).toEqual({ width: minBox('compact_strip').width, height: 3840 });
    expect(clampBox('compact_strip', { width: 1600.4, height: 131.6 })).toEqual({ width: 1600, height: 132 });
  });

  it('ignores a box it cannot read', () => {
    expect(getDesignBox({ box: { width: 'x', height: 10 } })).toBeNull();
    expect(getDesignBox({ box: null })).toBeNull();
    expect(getDesignBox({ box: { width: 0, height: 100 } })).toBeNull();
  });

  it('withBox adds or removes the box without touching the rest', () => {
    const config = createDefaultSetlistConfig('classic_list');
    const boxed = withBox(config, { width: 500, height: 700 });
    expect(boxed.box).toEqual({ width: 500, height: 700 });
    expect({ ...boxed, box: undefined }).toEqual({ ...config, box: undefined });
    expect('box' in withBox(boxed, null)).toBe(false);
  });

  it('saved boxes survive loading, and unreadable ones are dropped', () => {
    const config = mergeOverlayTemplatesConfig({
      lyricsDesigns: [{ id: 'default', name: 'a', config: { box: { width: 1200, height: 600 } } }],
      setlistDesigns: [
        { id: 'default', name: 'b', config: { templateId: 'compact_strip' } },
        { id: 's2', name: 'c', config: { templateId: 'compact_strip', box: { width: 1600, height: 132 } } },
        { id: 's3', name: 'd', config: { templateId: 'compact_strip', box: 'bad' } },
      ],
    });
    expect(config.lyricsDesigns[0].config.box).toEqual({ width: 1200, height: 600 });
    expect(config.setlistDesigns[0].config.box).toBeUndefined();
    expect(config.setlistDesigns[1].config.box).toEqual({ width: 1600, height: 132 });
    expect('box' in config.setlistDesigns[2].config).toBe(false);
  });

  it('a theme change keeps the box on the same layout and uses the new layout size otherwise', () => {
    const strip = { ...createDefaultSetlistConfig('compact_strip'), box: { width: 1500, height: 120 } };
    const sameLayout = { ...strip, presetId: 'other' };
    expect(boxAfterThemeChange('setlist', strip, sameLayout)).toEqual({ width: 1500, height: 120 });
    expect(boxAfterThemeChange('setlist', strip, createDefaultSetlistConfig('classic_list'))).toEqual(defaultBox('classic_list'));
    expect(boxAfterThemeChange('setlist', createDefaultSetlistConfig('compact_strip'), createDefaultSetlistConfig('classic_list'))).toBeNull();
  });

  it('builds OBS links that OBS can name and size on drop', () => {
    expect(obsLink('setlist', 'set 1')).toBe('http://localhost:10001/obs/setlist?design=set+1');
    const url = new URL(obsLink('lyrics', 'default', { name: 'My lyrics', size: { width: 1200, height: 600 } }));
    expect(url.pathname).toBe('/obs/lyrics');
    expect(url.searchParams.get('design')).toBe('default');
    expect(url.searchParams.get('layer-name')).toBe('My lyrics');
    expect(url.searchParams.get('layer-width')).toBe('1200');
    expect(url.searchParams.get('layer-height')).toBe('600');
  });
});

describe('scaleBox (proportion lock)', () => {
  const stage = { width: 1920, height: 1080 };
  it('keeps the shape, and stops at the minimum height', () => {
    expect(scaleBox({ width: 1600, height: 96 }, 0.5, { width: 480, height: 56 }, stage)).toEqual({ width: 933, height: 56 });
  });
  it('stops at the minimum and the stage, still keeping the shape', () => {
    expect(scaleBox({ width: 540, height: 960 }, 0.1, { width: 300, height: 520 }, stage)).toEqual({ width: 300, height: 533 });
    expect(scaleBox({ width: 540, height: 960 }, 3, { width: 300, height: 520 }, stage)).toEqual({ width: 608, height: 1080 });
  });
});
