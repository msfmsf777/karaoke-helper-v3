import { isOverlayAssetId } from '../../shared/overlayCss';

/** The overlay server hands out a design's images, videos and fonts at /obs-assets/<id>. */
export const OVERLAY_SERVER_ORIGIN = 'http://localhost:10001';

export function overlayAssetUrl(id: string): string | null {
  if (!isOverlayAssetId(id)) return null;
  const onOverlayServer = typeof window !== 'undefined' && window.location.port === '10001' && window.location.protocol === 'http:';
  return `${onOverlayServer ? '' : OVERLAY_SERVER_ORIGIN}/obs-assets/${id}`;
}
