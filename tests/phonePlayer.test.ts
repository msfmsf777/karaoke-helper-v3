import { describe, expect, it } from 'vitest';
import { createDefaultSetlistConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { listOverlayLayouts, listOverlayThemes } from '../shared/overlayThemes';
import { defaultBox } from '../shared/overlayBox';
import { applyThemeChoice } from '../src/components/overlayTemplates/themeLibraryHelpers';

describe('Phone player and texture styles', () => {
  it('Phone player is a setlist theme with Glass, Dark and Pastel', () => {
    expect(listOverlayLayouts('setlist').map((layout) => layout.id)).toContain('phone_player');
    expect(listOverlayThemes('setlist', 'phone_player').map((style) => style.id)).toEqual(['glass', 'dark', 'pastel']);
  });

  it('a new Phone player design gets the tall 540x960 box', () => {
    const result = applyThemeChoice('setlist', { themeId: 'phone_player', styleId: 'dark' }, null, [])!;
    expect(result.config).toMatchObject({ templateId: 'phone_player', presetId: 'dark', box: { width: 540, height: 960 } });
    expect(defaultBox('phone_player', 'portrait')).toEqual({ width: 540, height: 960 });
  });

  it('a saved Phone player design loads as itself', () => {
    const merged = mergeOverlayTemplatesConfig({ lyricsDesigns: [], setlistDesigns: [{ id: 'p', name: 'p', config: createDefaultSetlistConfig('phone_player', 'pastel') }] });
    const saved = merged.setlistDesigns.find((design) => design.id === 'p')!;
    expect(saved.config).toMatchObject({ templateId: 'phone_player', presetId: 'pastel' });
  });

  it('Real LCD and Real tape are new styles; the old ones stay first and unchanged', () => {
    expect(listOverlayThemes('setlist', 'pager_console').map((style) => style.id)).toEqual(['lime_lcd', 'amber_lcd', 'night_pager', 'real_lcd']);
    expect(listOverlayThemes('setlist', 'cassette_deck').map((style) => style.id)).toEqual(['city_pop', 'noir_tape', 'cream_retro', 'real_tape']);
    expect(createDefaultSetlistConfig('pager_console').presetId).toBe('lime_lcd');
    expect(createDefaultSetlistConfig('cassette_deck').presetId).toBe('city_pop');
  });
});
