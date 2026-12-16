import React from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import {
    DEFAULT_CUSTOM_COLORS,
    MOTION_PREFS,
    MotionPref,
    SKIN_IDS,
    SKIN_PRESETS,
    SkinColors,
    SkinId,
    tintNeutral,
    usableAccent,
} from '../theme/skins';
import { christmasSeason, seasonLastDayLabel, withSeasonOff } from '../../shared/season';
import { useShownSeason } from '../theme/useShownSeason';
import PaletteIcon from '../assets/icons/palette.svg';

const headingStyle: React.CSSProperties = {
    margin: '0 0 16px',
    fontSize: '18px',
    color: 'var(--n-ffffff)',
    borderLeft: '4px solid var(--accent-color)',
    paddingLeft: '12px',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
};
const cardStyle: React.CSSProperties = { background: 'var(--n-2a2a2a)', padding: '24px', borderRadius: '12px', border: '1px solid var(--n-333333)' };
const labelStyle: React.CSSProperties = { display: 'block', color: 'var(--n-dddddd)', fontSize: '14px', fontWeight: 'bold', marginBottom: '10px' };
const noteStyle: React.CSSProperties = { margin: 0, color: 'var(--n-aaaaaa)', fontSize: '13px', lineHeight: 1.6 };

/** Colors a skin card previews: Classic's own, a preset's, or the Custom colors. */
function previewColors(id: SkinId, custom: SkinColors): { colors: SkinColors | null; accent: string } {
    if (id === 'classic') return { colors: null, accent: '#1db954' };
    const colors = id === 'custom' ? custom : SKIN_PRESETS[id];
    return { colors, accent: usableAccent(colors.accent) };
}

/** A small drawing of the app window in a skin: sidebar, page, a row, the player bar and the accent. */
const SkinPreview: React.FC<{ id: SkinId; custom: SkinColors }> = ({ id, custom }) => {
    const { colors, accent } = previewColors(id, custom);
    const c = (hex: string) => (colors ? tintNeutral(hex, colors) : hex);
    return (
        <div aria-hidden="true" style={{ width: '100%', aspectRatio: '16 / 10', borderRadius: '8px', overflow: 'hidden', display: 'grid', gridTemplateColumns: '28% 1fr', gridTemplateRows: '1fr 22%', background: c('#1e1e1e') }}>
            <div style={{ background: c('#121212'), padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <div style={{ height: '6px', borderRadius: '3px', background: c('#2a2a2a') }} />
                <div style={{ height: '6px', width: '70%', borderRadius: '3px', background: c('#333333') }} />
                <div style={{ height: '6px', width: '80%', borderRadius: '3px', background: c('#333333') }} />
            </div>
            <div style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ height: '7px', width: '45%', borderRadius: '3px', background: c('#dddddd') }} />
                <div style={{ height: '14px', borderRadius: '4px', background: c('#2a2a2a'), border: `1px solid ${c('#3a3a3a')}` }} />
                <div style={{ height: '14px', borderRadius: '4px', background: c('#252525') }} />
                <div style={{ height: '8px', width: '30%', borderRadius: '4px', background: accent }} />
            </div>
            <div style={{ gridColumn: '1 / 3', background: c('#181818'), borderTop: `1px solid ${c('#282828')}`, display: 'flex', alignItems: 'center', padding: '0 10px', gap: '8px' }}>
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: c('#ffffff') }} />
                <div style={{ flex: 1, height: '3px', borderRadius: '2px', background: c('#444444'), position: 'relative' }}>
                    <div style={{ position: 'absolute', inset: '0 60% 0 0', borderRadius: '2px', background: accent }} />
                </div>
            </div>
        </div>
    );
};

const AppearanceSettingsSection: React.FC = () => {
    const { t, i18n } = useTranslation();
    const { appearance, setAppearance } = useUserData();
    const season = christmasSeason(new Date());
    const christmasOn = useShownSeason() === 'christmas';
    const custom = appearance.custom ?? DEFAULT_CUSTOM_COLORS;
    const accentAdjusted = usableAccent(custom.accent) !== custom.accent.toLowerCase();

    const pickSkin = (skin: SkinId) => setAppearance({ ...appearance, skin, ...(skin === 'custom' ? { custom } : {}) });
    const setCustom = (patch: Partial<SkinColors>) => setAppearance({ ...appearance, skin: 'custom', custom: { ...custom, ...patch } });
    const setMotion = (motion: MotionPref) => setAppearance({ ...appearance, motion });
    const setChristmas = (on: boolean) => {
        if (!season) return;
        const next = { ...appearance };
        const seasonOff = withSeasonOff(appearance.seasonOff, season.key, !on);
        if (seasonOff) next.seasonOff = seasonOff;
        else delete next.seasonOff;
        setAppearance(next);
    };

    return (
        <section id="settings-appearance" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
            <h2 style={headingStyle}>
                <img src={PaletteIcon} alt="" aria-hidden="true" style={{ width: '18px', height: '18px', opacity: 0.9, flexShrink: 0 }} />
                <span>{t('settings.appearance.title')}</span>
            </h2>

            {season && (
                <div data-testid="christmas-card" style={{ ...cardStyle, marginBottom: '16px' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', cursor: 'pointer', margin: 0 }}>
                        <input
                            type="checkbox"
                            checked={christmasOn}
                            onChange={(e) => setChristmas(e.target.checked)}
                            style={{ accentColor: 'var(--accent-color)', width: '18px', height: '18px', cursor: 'pointer' }}
                        />
                        <span style={{ fontSize: '15px', color: 'var(--n-ffffff)', fontWeight: 'bold' }}>{t('settings.appearance.christmas.title')}</span>
                        <span style={{ fontSize: '12px', color: '#f2c14e', border: '1px solid rgba(242, 193, 78, 0.45)', borderRadius: '999px', padding: '1px 8px' }}>
                            {t('settings.appearance.christmas.until', { date: seasonLastDayLabel(season, i18n.language) })}
                        </span>
                    </label>
                    <p style={{ ...noteStyle, marginTop: '6px', marginLeft: '28px' }}>{t('settings.appearance.christmas.help')}</p>
                </div>
            )}

            <div style={{ ...cardStyle, marginBottom: '16px' }}>
                <span style={labelStyle}>{t('settings.appearance.skin')}</span>
                {christmasOn && <p style={{ ...noteStyle, marginBottom: '12px' }}>{t('settings.appearance.christmas.skinNote')}</p>}
                <div role="radiogroup" aria-label={t('settings.appearance.skin')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(128px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                    {SKIN_IDS.map((id) => {
                        const selected = appearance.skin === id;
                        return (
                            <button
                                key={id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                data-skin={id}
                                onClick={() => pickSkin(id)}
                                style={{
                                    padding: '8px',
                                    borderRadius: '12px',
                                    border: selected ? '2px solid var(--accent-color)' : '2px solid transparent',
                                    background: selected ? 'rgba(var(--accent-color-rgb), 0.12)' : 'var(--n-222222)',
                                    color: selected ? 'var(--n-ffffff)' : 'var(--n-cccccc)',
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                    transition: 'background-color 0.12s ease, border-color 0.12s ease',
                                }}
                            >
                                <SkinPreview id={id} custom={custom} />
                                <div style={{ marginTop: '8px', fontSize: '13px', fontWeight: selected ? 600 : 500 }}>{t(`settings.appearance.skins.${id}`)}</div>
                            </button>
                        );
                    })}
                </div>

                {appearance.skin === 'custom' && (
                    <div data-testid="custom-skin" style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: '12px 16px', padding: '16px', borderRadius: '10px', background: 'var(--n-222222)', marginBottom: '16px' }}>
                        <label htmlFor="skin-hue" style={{ color: 'var(--n-cccccc)', fontSize: '13px' }}>{t('settings.appearance.customHue')}</label>
                        <input
                            id="skin-hue"
                            type="range"
                            min={0}
                            max={359}
                            value={Math.round(custom.hue)}
                            onChange={(e) => setCustom({ hue: Number(e.target.value) })}
                            style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                        />
                        <label htmlFor="skin-tint" style={{ color: 'var(--n-cccccc)', fontSize: '13px' }}>{t('settings.appearance.customTint')}</label>
                        <input
                            id="skin-tint"
                            type="range"
                            min={0}
                            max={100}
                            value={Math.round(custom.tint * 100)}
                            onChange={(e) => setCustom({ tint: Number(e.target.value) / 100 })}
                            style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                        />
                        <label htmlFor="skin-accent" style={{ color: 'var(--n-cccccc)', fontSize: '13px' }}>{t('settings.appearance.customAccent')}</label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <input
                                id="skin-accent"
                                type="color"
                                value={custom.accent}
                                onChange={(e) => setCustom({ accent: e.target.value.toLowerCase() })}
                                style={{ width: '44px', height: '28px', padding: 0, border: '1px solid var(--n-444444)', borderRadius: '6px', background: 'transparent', cursor: 'pointer' }}
                            />
                            <span style={{ color: 'var(--n-888888)', fontSize: '12px', fontVariantNumeric: 'tabular-nums' }}>{custom.accent}</span>
                            {accentAdjusted && <span style={{ color: 'var(--n-aaaaaa)', fontSize: '12px' }}>{t('settings.appearance.accentAdjusted')}</span>}
                        </div>
                    </div>
                )}

                <p style={noteStyle}>{t('settings.appearance.overlayNote')}</p>
            </div>

            <div style={cardStyle}>
                <span style={labelStyle}>{t('settings.appearance.motion')}</span>
                <div role="radiogroup" aria-label={t('settings.appearance.motion')} style={{ display: 'inline-flex', padding: '3px', borderRadius: '10px', background: 'var(--n-1a1a1a)', border: '1px solid var(--n-333333)', marginBottom: '12px' }}>
                    {MOTION_PREFS.map((motion) => {
                        const selected = appearance.motion === motion;
                        return (
                            <button
                                key={motion}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => setMotion(motion)}
                                style={{
                                    padding: '6px 14px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    background: selected ? 'var(--n-3a3a3a)' : 'transparent',
                                    color: selected ? 'var(--n-ffffff)' : 'var(--n-aaaaaa)',
                                    fontSize: '13px',
                                    fontWeight: selected ? 600 : 500,
                                    cursor: 'pointer',
                                }}
                            >
                                {t(`settings.appearance.motions.${motion}`)}
                            </button>
                        );
                    })}
                </div>
                <p style={noteStyle}>{t(`settings.appearance.motionHelp.${appearance.motion}`)}</p>
            </div>
        </section>
    );
};

export default AppearanceSettingsSection;
