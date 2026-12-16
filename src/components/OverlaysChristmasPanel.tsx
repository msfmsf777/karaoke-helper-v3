import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import { christmasSeason, seasonLastDayLabel } from '../../shared/season';
import { DEFAULT_CHRISTMAS_OVERLAY, type ChristmasOverlayEffects } from '../../shared/overlaySeason';
import { SegmentedControl } from './OverlayTemplateSettingsSection';

const GOLD = '#f2c14e';
const cardStyle: React.CSSProperties = { background: 'var(--n-1a1a1a)', borderRadius: 12, padding: '16px 20px', marginBottom: 16 };
const labelStyle: React.CSSProperties = { color: 'var(--n-bbbbbb)', fontSize: 12, fontWeight: 600 };

/** The Overlays page switch for Christmas effects, shown only during the season. One switch covers every design. */
export const OverlaysChristmasPanel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { overlaySeason, setOverlaySeason } = useUserData();
  const season = christmasSeason(new Date());
  if (!season) return null;
  const effects = overlaySeason.christmas ?? DEFAULT_CHRISTMAS_OVERLAY;
  const date = seasonLastDayLabel(season, i18n.language);
  const update = (patch: Partial<ChristmasOverlayEffects>) => setOverlaySeason({ ...overlaySeason, christmas: { ...effects, ...patch } });
  return (
    <div data-testid="overlays-christmas" style={{ ...cardStyle, border: `1px solid ${effects.on ? 'rgba(242, 193, 78, 0.55)' : 'var(--n-333333)'}` }}>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
        <input type="checkbox" data-testid="overlays-christmas-on" checked={effects.on} onChange={(e) => update({ on: e.target.checked })} style={{ accentColor: 'var(--accent-color)', width: 18, height: 18, cursor: 'pointer' }} />
        <span style={{ fontSize: 15, fontWeight: 700 }}>{t('overlays.christmas.toggle')}</span>
        <span style={{ fontSize: 12, color: GOLD, border: '1px solid rgba(242, 193, 78, 0.45)', borderRadius: 999, padding: '1px 8px' }}>{t('settings.appearance.christmas.until', { date })}</span>
      </label>
      <div style={{ margin: '6px 0 0 28px', fontSize: 13, lineHeight: 1.5, color: 'var(--n-aaaaaa)' }}>{t('overlays.christmas.help', { date })}</div>
      {effects.on && (
        <div style={{ margin: '14px 0 0 28px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 20px' }}>
          <label style={{ ...labelStyle, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" data-testid="overlays-christmas-snow" checked={effects.snow} onChange={(e) => update({ snow: e.target.checked })} style={{ accentColor: 'var(--accent-color)' }} />
            {t('overlays.christmas.snow')}
          </label>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>{t('overlays.christmas.fill')}</span>
            <SegmentedControl value={effects.fill} options={(['gold', 'candy', 'frost', 'none'] as const).map((id) => [id, t(`overlays.christmas.fills.${id}`)])} onChange={(fill) => update({ fill: fill as ChristmasOverlayEffects['fill'] })} />
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>{t('overlays.christmas.decoration')}</span>
            <SegmentedControl value={effects.decoration} options={(['tree', 'lights', 'none'] as const).map((id) => [id, t(`overlays.christmas.decorations.${id}`)])} onChange={(decoration) => update({ decoration: decoration as ChristmasOverlayEffects['decoration'] })} />
          </span>
          <span style={{ flexBasis: '100%', fontSize: 12, color: 'var(--n-888888)' }}>{t('overlays.christmas.previewHint')}</span>
        </div>
      )}
    </div>
  );
};

const WHATS_NEW_KEY = 'khelper_overlays_whats_new';
const WHATS_NEW_VERSION = '3.6';

/** A one-time card on the Overlays page listing what changed since v3.5. */
export const OverlaysWhatsNew: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [seen, setSeen] = useState(() => {
    try { return localStorage.getItem(WHATS_NEW_KEY) === WHATS_NEW_VERSION; } catch { return false; }
  });
  if (seen) return null;
  const season = christmasSeason(new Date());
  const items = ['layouts', 'import', 'drag', 'box'].map((key) => t(`overlays.whatsNew.${key}`));
  if (season) items.push(t('overlays.whatsNew.christmas', { date: seasonLastDayLabel(season, i18n.language) }));
  const dismiss = () => {
    try { localStorage.setItem(WHATS_NEW_KEY, WHATS_NEW_VERSION); } catch { /* shows again next time */ }
    setSeen(true);
  };
  return (
    <div data-testid="overlays-whats-new" style={{ ...cardStyle, border: '1px solid rgba(var(--accent-color-rgb), 0.45)', display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{t('overlays.whatsNew.title')}</div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: 'var(--n-cccccc)' }}>
          {items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
      <button type="button" className="kh-btn kh-btn-secondary" onClick={dismiss} style={{ padding: '6px 14px', fontSize: 13, flexShrink: 0 }}>{t('overlays.whatsNew.dismiss')}</button>
    </div>
  );
};
