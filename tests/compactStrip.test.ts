import { describe, expect, it } from 'vitest';
import { createDefaultSetlistConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { setlistConfigFromValues } from '../shared/overlayThemes';
import { boxAfterShapeChange, defaultBox, layoutIdOf } from '../shared/overlayBox';
import { manifestFromDesign } from '../shared/ktheme';
import { applyThemeChoice } from '../src/components/overlayTemplates/themeLibraryHelpers';

describe('Compact strip arrangement', () => {
  it('a new Compact strip design is a Strip, with the slim box', () => {
    const result = applyThemeChoice('setlist', { themeId: 'compact_strip', styleId: 'minimal_text' }, null, [])!;
    const config = result.config as ReturnType<typeof createDefaultSetlistConfig>;
    expect(config.templateOptions.stripArrangement).toBe('strip');
    expect(config.box).toEqual({ width: 1600, height: 96 });
  });

  it('a saved Compact strip design from before keeps Split', () => {
    const old = createDefaultSetlistConfig('compact_strip') as unknown as Record<string, unknown>;
    const oldOptions = { ...(old.templateOptions as Record<string, unknown>) };
    delete oldOptions.stripArrangement;
    delete oldOptions.tickerMode;
    const merged = mergeOverlayTemplatesConfig({
      lyricsDesigns: [],
      setlistDesigns: [{ id: 's', name: 'old', config: { ...old, templateOptions: oldOptions } }],
    });
    const saved = merged.setlistDesigns.find((design) => design.id === 's')!;
    expect(saved.config.templateId).toBe('compact_strip');
    expect(saved.config.templateOptions).toMatchObject({ stripArrangement: 'split', tickerMode: 'scroll' });
    expect(layoutIdOf('setlist', saved.config)).toBe('compact_strip');
  });

  it('a Compact strip theme file from before keeps Split; a new one keeps its arrangement', () => {
    expect(setlistConfigFromValues('compact_strip', { accentColor: '#ff0000' }).templateOptions.stripArrangement).toBe('split');
    const strip = createDefaultSetlistConfig('compact_strip');
    const manifest = manifestFromDesign('setlist', strip, { id: 't', version: '1.0.0', name: 'T', appVersion: '3.6.0' });
    expect(setlistConfigFromValues('compact_strip', manifest.values).templateOptions.stripArrangement).toBe('strip');
  });

  it('other layouts are not affected', () => {
    expect(createDefaultSetlistConfig('classic_list').templateOptions.stripArrangement).toBe('split');
    expect(layoutIdOf('setlist', createDefaultSetlistConfig('classic_list'))).toBe('classic_list');
  });

  it('switching arrangement moves a default-sized box to the new shape, and keeps a sized one', () => {
    const strip = { ...createDefaultSetlistConfig('compact_strip'), box: defaultBox('compact_strip_bar') };
    const split = { ...strip, templateOptions: { ...strip.templateOptions, stripArrangement: 'split' as const } };
    expect(boxAfterShapeChange('setlist', strip, split)).toEqual(defaultBox('compact_strip'));
    const sized = { ...strip, box: { width: 1800, height: 110 } };
    expect(boxAfterShapeChange('setlist', sized, { ...sized, templateOptions: split.templateOptions })).toEqual({ width: 1800, height: 110 });
  });
});
