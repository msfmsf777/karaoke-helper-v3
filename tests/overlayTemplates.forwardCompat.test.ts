import { describe, expect, it } from 'vitest';
import {
  createDefaultOverlayTemplatesConfig,
  createSetlistDesign,
  mergeOverlayTemplatesConfig,
} from '../shared/overlayTemplates';

// Theme support stores new data as extra keys at the top level of a design's
// `config` (for example themeRef, themeValues, presetId). Older and newer builds
// must both keep those keys when settings are loaded and saved again.
describe('overlay settings forward compatibility', () => {
  const base = createDefaultOverlayTemplatesConfig();
  const custom = createSetlistDesign('setlist-custom', 'Custom', base.setlistDesigns[0]);
  const futureFields = {
    themeRef: { id: 'com.example.neon', version: '1.2.0' },
    themeValues: { accent: '#ff00aa', glow: 0.4 },
    userCss: '.kh-song-title { letter-spacing: 1px; }',
  };
  const input = {
    ...base,
    lyricsDesigns: [{ ...base.lyricsDesigns[0], config: { ...base.lyricsDesigns[0].config, ...futureFields, templateId: 'classic_scroll' } }],
    setlistDesigns: [base.setlistDesigns[0], { ...custom, config: { ...custom.config, ...futureFields } }],
  };

  it('keeps unknown top-level config keys on lyrics and setlist designs', () => {
    const merged = mergeOverlayTemplatesConfig(input);
    expect(merged.lyricsDesigns[0].config).toMatchObject({ ...futureFields, templateId: 'classic_scroll' });
    expect(merged.setlistDesigns[1].config).toMatchObject(futureFields);
  });

  it('is idempotent, so repeated load and save cycles change nothing', () => {
    const once = mergeOverlayTemplatesConfig(input);
    const twice = mergeOverlayTemplatesConfig(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });

  it('keeps every existing design and the active selection', () => {
    const merged = mergeOverlayTemplatesConfig({ ...input, activeSetlistDesignId: 'setlist-custom' });
    expect(merged.setlistDesigns.map((d) => d.id)).toEqual(['default', 'setlist-custom']);
    expect(merged.activeSetlistDesignId).toBe('setlist-custom');
  });
});
