import { describe, expect, it } from 'vitest';
import {
  SETLIST_TEMPLATE_PRESETS,
  createDefaultSetlistConfig,
  getSetlistTemplatePreset,
  type SetlistOverlayTemplateConfig,
} from '../shared/overlayTemplates';
import {
  SETLIST_LAYOUT_IDS,
  applySetlistPreset,
  createSetlistThemeConfig,
  isSetlistThemeEdited,
  listOverlayLayouts,
  listOverlayThemes,
  switchSetlistTheme,
} from '../shared/overlayThemes';

// The v3.5 editor's preset switch, copied verbatim, to prove the new code behaves the same.
const v35ApplyPreset = (current: SetlistOverlayTemplateConfig, presetId: string): SetlistOverlayTemplateConfig => {
  const preset = getSetlistTemplatePreset(current.templateId, presetId);
  const { templateOptions: presetTemplateOptions, ...presetDefaults } = preset.defaults;
  const { currentLabel, upcomingLabel, historyLabel, showCurrent, showUpcoming, showHistory } = current;
  return {
    ...current,
    ...presetDefaults,
    templateId: current.templateId,
    presetId: preset.id,
    templateOptions: { ...current.templateOptions, ...presetTemplateOptions },
    currentLabel, upcomingLabel, historyLabel, showCurrent, showUpcoming, showHistory,
  };
};

describe('built-in themes', () => {
  it('lists every setlist layout with its presets as themes', () => {
    expect(listOverlayLayouts('setlist').map((l) => l.id)).toEqual(SETLIST_LAYOUT_IDS);
    const total = SETLIST_LAYOUT_IDS.reduce((sum, id) => sum + listOverlayThemes('setlist', id).length, 0);
    expect(total).toBe(41); // 36, plus Phone player (3) and Real LCD and Real tape
  });

  it('lists Classic scroll first, with its default style first', () => {
    expect(listOverlayLayouts('lyrics')[0].id).toBe('classic_scroll');
    expect(listOverlayThemes('lyrics', 'classic_scroll')[0].id).toBe('default');
  });
});

describe('same-layout theme switch', () => {
  it('matches the v3.5 preset switch for every preset', () => {
    for (const layoutId of SETLIST_LAYOUT_IDS) {
      const tweaked = { ...createDefaultSetlistConfig(layoutId), currentLabel: 'MY LABEL', showHistory: false, accentColor: '#123456' };
      for (const preset of SETLIST_TEMPLATE_PRESETS[layoutId]) {
        expect(applySetlistPreset(tweaked, preset.id)).toEqual(v35ApplyPreset(tweaked, preset.id));
        expect(switchSetlistTheme(tweaked, layoutId, preset.id).config).toEqual(v35ApplyPreset(tweaked, preset.id));
      }
    }
  });
});

describe('layout switch', () => {
  it('gives exactly the new theme when nothing was tweaked', () => {
    const current = createSetlistThemeConfig('classic_list', 'neon_cyan');
    const result = switchSetlistTheme(current, 'cassette_deck', SETLIST_TEMPLATE_PRESETS.cassette_deck[0].id);
    expect(result.config).toEqual(createSetlistThemeConfig('cassette_deck', SETLIST_TEMPLATE_PRESETS.cassette_deck[0].id));
    expect(result.keptFields).toEqual([]);
    expect(result.layoutChanged).toBe(true);
  });

  it('keeps labels, toggles and other tweaks the new theme does not set', () => {
    const current = {
      ...createSetlistThemeConfig('classic_list', 'neon_cyan'),
      currentLabel: 'うたってる',
      showArtist: false,
      waitingText: 'BRB',
      fontFamily: '"My Font", sans-serif',
    };
    const result = switchSetlistTheme(current, 'spinning_disk_list', SETLIST_TEMPLATE_PRESETS.spinning_disk_list[0].id);
    expect(result.config.currentLabel).toBe('うたってる');
    expect(result.config.showArtist).toBe(false);
    expect(result.config.waitingText).toBe('BRB');
    expect(result.config.fontFamily).toBe('"My Font", sans-serif');
    expect(result.config.templateId).toBe('spinning_disk_list');
  });

  it('lets the new theme replace colors it sets, and reports it', () => {
    const target = SETLIST_TEMPLATE_PRESETS.cassette_deck.find((p) => 'accentColor' in p.defaults)!;
    const current = { ...createSetlistThemeConfig('classic_list', 'neon_cyan'), accentColor: '#abcdef' };
    const result = switchSetlistTheme(current, 'cassette_deck', target.id);
    expect(result.config.accentColor).toBe(target.defaults.accentColor);
    expect(result.replacedFields).toContain('accentColor');
  });

  it('resets layout options and lists the ones the user had changed', () => {
    const base = createSetlistThemeConfig('spinning_disk_list', SETLIST_TEMPLATE_PRESETS.spinning_disk_list[0].id);
    const current = { ...base, templateOptions: { ...base.templateOptions, diskSpinSpeed: base.templateOptions.diskSpinSpeed + 3 } };
    const result = switchSetlistTheme(current, 'classic_list', 'neon_cyan');
    expect(result.resetLayoutOptions).toContain('diskSpinSpeed');
    expect(result.config.templateOptions).toEqual(createSetlistThemeConfig('classic_list', 'neon_cyan').templateOptions);
  });

  it('never drops fields written by a newer build', () => {
    const current = { ...createSetlistThemeConfig('classic_list', 'neon_cyan'), futureField: { id: 'x' } } as SetlistOverlayTemplateConfig & { futureField: unknown };
    const result = switchSetlistTheme(current, 'record_card', SETLIST_TEMPLATE_PRESETS.record_card[0].id);
    expect((result.config as SetlistOverlayTemplateConfig & { futureField?: unknown }).futureField).toEqual({ id: 'x' });
  });

  it('drops the imported theme reference when a built-in theme is picked', () => {
    const withRef = { ...createSetlistThemeConfig('classic_list', 'neon_cyan'), themeRef: { id: 'sakura', version: '1.0.0' } };
    expect('themeRef' in switchSetlistTheme(withRef, 'classic_list', 'dark_glass').config).toBe(false);
    expect('themeRef' in switchSetlistTheme(withRef, 'record_card', SETLIST_TEMPLATE_PRESETS.record_card[0].id).config).toBe(false);
  });
});

describe('edited marker', () => {
  it('is off for an untouched theme and on after a color change', () => {
    for (const layoutId of SETLIST_LAYOUT_IDS) {
      for (const preset of SETLIST_TEMPLATE_PRESETS[layoutId]) {
        const config = createSetlistThemeConfig(layoutId, preset.id);
        expect(isSetlistThemeEdited(config)).toBe(false);
      }
    }
    const config = createSetlistThemeConfig('classic_list', 'neon_cyan');
    expect(isSetlistThemeEdited({ ...config, accentColor: '#000001' })).toBe(true);
  });

  it('ignores label and section toggles, which themes never own', () => {
    const config = createSetlistThemeConfig('classic_list', 'neon_cyan');
    expect(isSetlistThemeEdited({ ...config, currentLabel: 'X', showHistory: !config.showHistory })).toBe(false);
  });
});

describe('designs made from the picker', () => {
  it('survive a settings load and save unchanged', async () => {
    const { mergeOverlayTemplatesConfig, createDefaultOverlayTemplatesConfig } = await import('../shared/overlayTemplates');
    const base = createDefaultOverlayTemplatesConfig();
    for (const layoutId of SETLIST_LAYOUT_IDS) {
      for (const preset of SETLIST_TEMPLATE_PRESETS[layoutId]) {
        const design = { id: `setlist-${layoutId}-${preset.id}`, name: 'X', config: createSetlistThemeConfig(layoutId, preset.id) };
        const config = { ...base, setlistDesigns: [...base.setlistDesigns, design] };
        const merged = mergeOverlayTemplatesConfig(config);
        expect(merged.setlistDesigns[1]).toEqual(design);
      }
    }
  });
});
