import { describe, expect, it } from 'vitest';
import { mergeOverlayTemplatesConfig, resolveOverlayDesign } from '../shared/overlayTemplates';
import { applyThemeChoice } from '../src/components/overlayTemplates/themeLibraryHelpers';

// The OBS page asks the overlay server for a design by id; the server reads the saved settings and resolves it.
// Every new theme must survive that save-and-read round trip.
describe('OBS links find designs made from every new theme', () => {
  const made = [
    ['lyrics', 'karaoke', 'gold'],
    ['lyrics', 'caption_box', 'glass'],
    ['lyrics', 'card_pop', 'candy'],
    ['lyrics', 'classic_scroll', 'focus'],
    ['setlist', 'compact_strip', undefined],
    ['setlist', 'phone_player', 'dark'],
  ] as const;

  it.each(made)('%s %s', (kind, themeId, styleId) => {
    const result = applyThemeChoice(kind, { themeId, styleId: styleId ?? '' }, null, [])!;
    const design = { id: `${themeId}-test`, name: themeId, config: result.config };
    const saved = JSON.parse(JSON.stringify(mergeOverlayTemplatesConfig({
      lyricsDesigns: kind === 'lyrics' ? [design] : [],
      setlistDesigns: kind === 'setlist' ? [design] : [],
    } as never)));
    const resolved = resolveOverlayDesign(mergeOverlayTemplatesConfig(saved), kind, design.id);
    expect(resolved.status).toBe('ok');
    expect(resolved.status === 'ok' && resolved.design.config).toMatchObject(kind === 'lyrics' ? { layoutId: themeId } : { templateId: themeId });
  });
});
