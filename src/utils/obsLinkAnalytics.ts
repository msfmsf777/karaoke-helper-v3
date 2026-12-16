import type { AnalyticsEvent } from '../../shared/analytics';
import { lyricsLayoutOf } from '../../shared/lyricsThemes';
import { DEFAULT_OVERLAY_DESIGN_ID, type LyricsOverlayDesign, type SetlistOverlayDesign } from '../../shared/overlayTemplates';

/** Counts an OBS link handed over (copied or dragged onto OBS), if the person allowed statistics. Sends only the layout, never names or links. */
export function trackObsLink(
    kind: 'lyrics' | 'setlist',
    design: Pick<LyricsOverlayDesign | SetlistOverlayDesign, 'id' | 'config'>,
    method: 'copy' | 'drag',
    source: 'overlays_page' | 'stream_mode',
): void {
    const event: AnalyticsEvent = kind === 'setlist'
        ? { type: 'Feature.ObsLinkCopied', kind, designClass: 'built_in', builtInTemplateId: (design.config as SetlistOverlayDesign['config']).templateId, method, source }
        : {
            type: 'Feature.ObsLinkCopied',
            kind,
            designClass: design.id === DEFAULT_OVERLAY_DESIGN_ID ? 'built_in' : 'custom',
            lyricsLayoutId: lyricsLayoutOf(design.config),
            method,
            source,
        };
    void window.khelper?.analytics.track(event);
}
