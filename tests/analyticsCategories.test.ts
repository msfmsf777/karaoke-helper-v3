import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAnalyticsEvent } from '../shared/analytics';
import { LYRICS_LAYOUT_IDS } from '../shared/lyricsThemes';
import { SETLIST_TEMPLATE_LABELS, type SetlistTemplateId } from '../shared/overlayTemplates';
import { MOTION_PREFS, SKIN_IDS } from '../src/theme/skins';
import { trackObsLink } from '../src/utils/obsLinkAnalytics';

// The statistics allowlist keeps its own copy of each category. A new skin, layout or setlist template must be added
// there too, or its events would be dropped without a sound.
describe('statistics categories follow the app', () => {
    const sent: unknown[] = [];
    vi.stubGlobal('window', { khelper: { analytics: { track: (event: unknown) => { sent.push(event); return Promise.resolve(true); } } } });
    afterEach(() => { sent.length = 0; });

    it('every skin and animation setting is an allowed launch value', () => {
        for (const skin of SKIN_IDS) expect(isAnalyticsEvent({ type: 'App.Launched', skin })).toBe(true);
        for (const motion of MOTION_PREFS) expect(isAnalyticsEvent({ type: 'App.Launched', motion })).toBe(true);
    });

    it('an OBS link of every lyrics layout and setlist template is sent', () => {
        for (const layoutId of LYRICS_LAYOUT_IDS) {
            trackObsLink('lyrics', { id: 'design-1', config: { layoutId } as never }, 'drag', 'overlays_page');
        }
        for (const templateId of Object.keys(SETLIST_TEMPLATE_LABELS) as SetlistTemplateId[]) {
            trackObsLink('setlist', { id: 'design-2', config: { templateId } as never }, 'copy', 'stream_mode');
        }
        expect(sent).toHaveLength(LYRICS_LAYOUT_IDS.length + Object.keys(SETLIST_TEMPLATE_LABELS).length);
        for (const event of sent) expect(isAnalyticsEvent(event), JSON.stringify(event)).toBe(true);
    });
});
