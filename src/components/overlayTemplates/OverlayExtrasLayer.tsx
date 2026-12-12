import React, { useId, useMemo } from 'react';
import { getDesignExtras, themeOptionAttributes, type OverlayDesignExtras } from '../../../shared/overlayExtras';
import { sanitizeOverlayCss } from '../../../shared/overlayCss';
import { overlayAssetUrl } from '../../utils/overlayAssetUrl';

/**
 * Draws a design's own look (background, frame, marker, font, Advanced CSS, theme options)
 * around a layout. A design without any of these renders exactly as before: no extra elements,
 * no extra attributes.
 */

export interface OverlayExtrasRender {
  rootProps: Record<string, string | undefined>;
  rootStyle: React.CSSProperties;
  before: React.ReactNode;
  after: React.ReactNode;
}

const css = (value: string) => value.replace(/[<>]/g, '');

function buildCss(scope: string, extras: OverlayDesignExtras, fallbackFont: string | undefined) {
  const parts: string[] = [];
  const media = extras.media;
  if (media?.font) {
    const family = `kh-font-${media.font.id.slice(0, 12)}`;
    parts.push(`@font-face { font-family: "${family}"; src: url("${overlayAssetUrl(media.font.id) ?? ''}"); font-display: block; }`);
    const fallback = fallbackFont ? `, ${css(fallbackFont)}` : '';
    parts.push(`${scope}, ${scope} * { font-family: "${family}"${fallback} !important; }`);
  }
  if (media?.marker) {
    parts.push(`${scope} .kh-song[data-state="current"] .kh-song-title::before, ${scope} .kh-song.kh-song-title[data-state="current"]::before, ${scope} .kh-lyric-line[data-state="active"] .kh-lyric-text::before {
      content: ""; display: inline-block; width: 1em; height: 1em; margin-right: 0.35em; vertical-align: -0.12em;
      background: url("${overlayAssetUrl(media.marker.id) ?? ''}") center / contain no-repeat;
    }`);
  }
  const custom = sanitizeOverlayCss(extras.customCss, { scope, resolveAsset: overlayAssetUrl });
  if (custom.css) parts.push(custom.css);
  return parts.join('\n');
}

export function useOverlayExtras(config: object, fallbackFont?: string): OverlayExtrasRender | null {
  const reactId = useId();
  const scopeId = useMemo(() => `s${reactId.replace(/[^a-zA-Z0-9]/g, '')}`, [reactId]);
  const found = getDesignExtras(config);
  const key = found ? JSON.stringify(found) : '';
  return useMemo(() => {
    if (!key) return null;
    const extras = JSON.parse(key) as OverlayDesignExtras;
    const scope = `[data-kh-scope="${scopeId}"]`;
    const options = themeOptionAttributes(extras.themeOptions);
    const media = extras.media;
    const opacity = media?.backgroundOpacity ?? 1;
    const fit = media?.backgroundFit ?? 'cover';
    const layerStyle: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, opacity, pointerEvents: 'none' };
    const background = media?.background
      ? media.background.id.endsWith('.webm') || media.background.id.endsWith('.mp4')
        ? <video className="kh-bg" src={overlayAssetUrl(media.background.id) ?? undefined} autoPlay loop muted playsInline style={{ ...layerStyle, zIndex: -1 }} />
        : <img className="kh-bg" src={overlayAssetUrl(media.background.id) ?? undefined} alt="" style={{ ...layerStyle, zIndex: -1 }} />
      : null;
    const frame = media?.frame
      ? <img className="kh-frame" src={overlayAssetUrl(media.frame.id) ?? undefined} alt="" style={{ ...layerStyle, objectFit: 'fill', opacity: 1, zIndex: 50 }} />
      : null;
    const styleText = buildCss(scope, extras, fallbackFont);
    return {
      rootProps: { 'data-kh-scope': scopeId, ...options.data },
      rootStyle: { position: 'relative', isolation: 'isolate', ...(options.style as React.CSSProperties) },
      before: background,
      after: (
        <>
          {frame}
          {styleText && <style>{styleText}</style>}
        </>
      ),
    };
  }, [key, scopeId, fallbackFont]);
}
