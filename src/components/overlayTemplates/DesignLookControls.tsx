import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { parseThemeOptions, type ThemeOptionDef, type ThemeOptionValue } from '../../../shared/overlayExtras';
import { localizedText, type KthemeManifest } from '../../../shared/ktheme';

/**
 * Inspector group for the options an imported theme offers (shown only when it has any).
 * A theme's images, font and CSS come from its own files and are not edited here.
 * Changes are design config patches, like every other control.
 */

const BORDER = '1px solid var(--n-3a3a3a)';

type Patch = Record<string, unknown>;

const groupStyle: React.CSSProperties = { borderTop: '1px solid var(--n-3a3a3a)', paddingTop: 12, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 9 };
const titleStyle: React.CSSProperties = { color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 700 };
const rowStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: 8, color: 'var(--n-bbbbbb)', fontSize: 12 };

export const DesignLookControls: React.FC<{
  config: object;
  /** The imported theme the design uses, for its options. */
  themeManifest?: KthemeManifest | null;
  onChange: (patch: Patch) => void;
}> = ({ config, themeManifest, onChange }) => {
  const { t, i18n } = useTranslation();
  const raw = config as { themeOptions?: Record<string, ThemeOptionValue> };
  const options: ThemeOptionDef[] = useMemo(() => parseThemeOptions(themeManifest?.options), [themeManifest]);
  if (!options.length) return null;

  const setOption = (id: string, value: ThemeOptionValue) => {
    onChange({ themeOptions: { ...(raw.themeOptions ?? {}), [id]: value } });
  };

  return (
    <div style={groupStyle} data-testid="look-options">
      <div style={titleStyle}>{t('overlays.look.themeOptions')}</div>
      {options.map((option) => {
        const value = raw.themeOptions?.[option.id] ?? option.default;
        const label = localizedText(option.label, i18n.language, option.id);
        return (
          <label key={option.id} style={rowStyle}>
            <span>{label}</span>
            {option.type === 'color' && <input type="color" value={String(value)} onChange={(event) => setOption(option.id, event.target.value)} />}
            {option.type === 'toggle' && <input type="checkbox" checked={Boolean(value)} onChange={(event) => setOption(option.id, event.target.checked)} style={{ accentColor: 'var(--accent-color)' }} />}
            {option.type === 'number' && (
              <input type="number" min={option.min} max={option.max} step={option.step} value={Number(value)} onChange={(event) => setOption(option.id, Number(event.target.value))} style={{ width: 70, background: 'var(--n-1f1f1f)', border: BORDER, borderRadius: 6, color: 'var(--n-dddddd)', padding: '3px 6px' }} />
            )}
            {option.type === 'choice' && (
              <select value={String(value)} onChange={(event) => setOption(option.id, event.target.value)} style={{ background: 'var(--n-1f1f1f)', border: BORDER, borderRadius: 6, color: 'var(--n-dddddd)', padding: '4px 6px', fontSize: 12 }}>
                {option.choices?.map((choice) => <option key={choice.value} value={choice.value}>{localizedText(choice.label, i18n.language, choice.value)}</option>)}
              </select>
            )}
          </label>
        );
      })}
    </div>
  );
};
