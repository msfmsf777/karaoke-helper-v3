import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MEDIA_SLOT_KINDS,
  parseThemeOptions,
  type MediaSlot,
  type OverlayMedia,
  type ThemeOptionDef,
  type ThemeOptionValue,
} from '../../../shared/overlayExtras';
import { sanitizeOverlayCss } from '../../../shared/overlayCss';
import { localizedText, type KthemeManifest } from '../../../shared/ktheme';
import { overlayAssetUrl } from '../../utils/overlayAssetUrl';

/**
 * Inspector groups for a design's own look: "Images & font", theme options (when the theme
 * offers any) and Advanced CSS (collapsed). Changes are design config patches, like every other control.
 */

const BORDER = '1px solid #3a3a3a';
const PANEL_BG = '#252525';

type Patch = Record<string, unknown>;

const groupStyle: React.CSSProperties = { borderTop: '1px solid #3a3a3a', paddingTop: 12, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 9 };
const titleStyle: React.CSSProperties = { color: '#fff', fontSize: 13, fontWeight: 700 };
const rowStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr) auto', alignItems: 'center', gap: 8, color: '#bbb', fontSize: 12 };
const smallButton: React.CSSProperties = { border: BORDER, background: PANEL_BG, color: '#ddd', borderRadius: 7, padding: '4px 8px', fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' };

const MediaRow: React.FC<{
  slot: MediaSlot;
  media: OverlayMedia;
  onPick: (slot: MediaSlot) => void;
  onClear: (slot: MediaSlot) => void;
}> = ({ slot, media, onPick, onClear }) => {
  const { t } = useTranslation();
  const ref = media[slot];
  const preview = ref && slot !== 'font' && !/\.(webm|mp4)$/.test(ref.id) ? overlayAssetUrl(ref.id) : null;
  return (
    <div style={rowStyle} data-testid={`media-${slot}`}>
      <span>{t(`overlays.look.${slot}`)}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        {preview && <img src={preview} alt="" style={{ width: 28, height: 18, objectFit: 'cover', borderRadius: 3, border: BORDER, flexShrink: 0 }} />}
        <span style={{ color: ref ? '#ddd' : '#777', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ref ? ref.name ?? ref.id : t('overlays.look.none')}</span>
      </span>
      <span style={{ display: 'flex', gap: 4 }}>
        <button type="button" style={smallButton} onClick={() => onPick(slot)} data-testid={`media-${slot}-pick`}>{ref ? t('overlays.look.replace') : t('overlays.look.choose')}</button>
        {ref && <button type="button" style={smallButton} onClick={() => onClear(slot)} aria-label={t('overlays.look.remove')} title={t('overlays.look.remove')}>✕</button>}
      </span>
    </div>
  );
};

export const DesignLookControls: React.FC<{
  config: object;
  /** The imported theme the design uses, for its options. */
  themeManifest?: KthemeManifest | null;
  onChange: (patch: Patch) => void;
}> = ({ config, themeManifest, onChange }) => {
  const { t, i18n } = useTranslation();
  const raw = config as { media?: OverlayMedia; customCss?: string; themeOptions?: Record<string, ThemeOptionValue> };
  const media: OverlayMedia = raw.media ?? {};
  const [error, setError] = useState<string | null>(null);
  const [cssOpen, setCssOpen] = useState(Boolean(raw.customCss));
  const [cssDraft, setCssDraft] = useState(raw.customCss ?? '');
  const options: ThemeOptionDef[] = useMemo(() => parseThemeOptions(themeManifest?.options), [themeManifest]);
  const removed = useMemo(() => sanitizeOverlayCss(cssDraft, { scope: '.x', resolveAsset: () => 'ok' }).removed, [cssDraft]);

  const setMedia = (next: OverlayMedia) => {
    const hasAny = next.background || next.frame || next.marker || next.font;
    onChange({ media: hasAny ? next : undefined });
  };

  const pick = async (slot: MediaSlot) => {
    setError(null);
    const result = await window.khelper?.overlayAssets?.pick(MEDIA_SLOT_KINDS[slot]);
    if (!result) return;
    if (!result.ok) {
      setError(t(`overlays.look.error_${result.code}`));
      return;
    }
    setMedia({ ...media, [slot]: { id: result.id, name: result.name } });
  };

  const clear = (slot: MediaSlot) => {
    const next = { ...media };
    delete next[slot];
    setMedia(next);
  };

  const setOption = (id: string, value: ThemeOptionValue) => {
    onChange({ themeOptions: { ...(raw.themeOptions ?? {}), [id]: value } });
  };

  return (
    <>
      <div style={groupStyle} data-testid="look-media">
        <div style={titleStyle}>{t('overlays.look.title')}</div>
        {(['background', 'frame', 'marker', 'font'] as MediaSlot[]).map((slot) => (
          <MediaRow key={slot} slot={slot} media={media} onPick={pick} onClear={clear} />
        ))}
        {media.background && (
          <>
            <div style={rowStyle}>
              <span>{t('overlays.look.backgroundFit')}</span>
              <select
                value={media.backgroundFit ?? 'cover'}
                onChange={(event) => setMedia({ ...media, backgroundFit: event.target.value as 'cover' | 'contain' })}
                style={{ background: '#1f1f1f', border: BORDER, borderRadius: 6, color: '#ddd', padding: '4px 6px', fontSize: 12 }}
              >
                <option value="cover">{t('overlays.look.fitCover')}</option>
                <option value="contain">{t('overlays.look.fitContain')}</option>
              </select>
              <span />
            </div>
            <div style={rowStyle}>
              <span>{t('overlays.look.backgroundOpacity')}</span>
              <input
                type="range" min={0} max={1} step={0.05}
                value={media.backgroundOpacity ?? 1}
                onChange={(event) => setMedia({ ...media, backgroundOpacity: Number(event.target.value) })}
                style={{ accentColor: 'var(--accent-color)' }}
              />
              <span style={{ color: '#999', fontSize: 11 }}>{Math.round((media.backgroundOpacity ?? 1) * 100)}%</span>
            </div>
          </>
        )}
        <div style={{ color: '#888', fontSize: 11, lineHeight: 1.5 }}>{t('overlays.look.hint')}</div>
        {error && <div style={{ color: '#ff9b9b', fontSize: 12 }}>{error}</div>}
      </div>

      {options.length > 0 && (
        <div style={groupStyle} data-testid="look-options">
          <div style={titleStyle}>{t('overlays.look.themeOptions')}</div>
          {options.map((option) => {
            const value = raw.themeOptions?.[option.id] ?? option.default;
            const label = localizedText(option.label, i18n.language, option.id);
            return (
              <label key={option.id} style={{ ...rowStyle, gridTemplateColumns: '1fr auto' }}>
                <span>{label}</span>
                {option.type === 'color' && <input type="color" value={String(value)} onChange={(event) => setOption(option.id, event.target.value)} />}
                {option.type === 'toggle' && <input type="checkbox" checked={Boolean(value)} onChange={(event) => setOption(option.id, event.target.checked)} style={{ accentColor: 'var(--accent-color)' }} />}
                {option.type === 'number' && (
                  <input type="number" min={option.min} max={option.max} step={option.step} value={Number(value)} onChange={(event) => setOption(option.id, Number(event.target.value))} style={{ width: 70, background: '#1f1f1f', border: BORDER, borderRadius: 6, color: '#ddd', padding: '3px 6px' }} />
                )}
                {option.type === 'choice' && (
                  <select value={String(value)} onChange={(event) => setOption(option.id, event.target.value)} style={{ background: '#1f1f1f', border: BORDER, borderRadius: 6, color: '#ddd', padding: '4px 6px', fontSize: 12 }}>
                    {option.choices?.map((choice) => <option key={choice.value} value={choice.value}>{localizedText(choice.label, i18n.language, choice.value)}</option>)}
                  </select>
                )}
              </label>
            );
          })}
        </div>
      )}

      <div style={groupStyle} data-testid="look-css">
        <button
          type="button"
          onClick={() => setCssOpen((open) => !open)}
          aria-expanded={cssOpen}
          data-testid="look-css-toggle"
          style={{ ...titleStyle, background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', display: 'flex', justifyContent: 'space-between' }}
        >
          <span>{t('overlays.look.advancedCss')}</span>
          <span style={{ color: '#888' }}>{cssOpen ? '▾' : '▸'}</span>
        </button>
        {cssOpen && (
          <>
            <div style={{ color: '#888', fontSize: 11, lineHeight: 1.5 }}>{t('overlays.look.cssHint')}</div>
            <textarea
              data-testid="look-css-input"
              value={cssDraft}
              spellCheck={false}
              onChange={(event) => setCssDraft(event.target.value)}
              onBlur={() => onChange({ customCss: cssDraft.trim() ? cssDraft : undefined })}
              rows={8}
              placeholder={'.kh-song-title {\n  letter-spacing: 2px;\n}'}
              style={{ width: '100%', boxSizing: 'border-box', background: '#161616', border: BORDER, borderRadius: 8, color: '#e6e6e6', padding: 8, fontSize: 12, fontFamily: 'Consolas, "Cascadia Mono", monospace', resize: 'vertical' }}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={smallButton} onClick={() => onChange({ customCss: cssDraft.trim() ? cssDraft : undefined })} data-testid="look-css-apply">{t('overlays.look.applyCss')}</button>
            </div>
            {removed.length > 0 && (
              <div data-testid="look-css-removed" style={{ color: '#ffcf7a', fontSize: 12, lineHeight: 1.5 }}>
                {t('overlays.look.cssRemoved', { count: removed.length })}
                <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#ccc', fontFamily: 'Consolas, monospace', fontSize: 11 }}>
                  {removed.slice(0, 8).map((item, index) => <li key={index}>{item}</li>)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};
