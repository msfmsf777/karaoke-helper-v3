import React from 'react';
import { useTranslation } from 'react-i18next';
import { LyricStyleConfig, DEFAULT_LYRIC_STYLES } from '../contexts/UserDataContext';

interface LyricStylePopupProps {
    styles: LyricStyleConfig;
    onChange: (styles: LyricStyleConfig) => void;
    onClose: () => void;
}

const LyricStylePopup: React.FC<LyricStylePopupProps> = ({ styles, onChange, onClose }) => {
    const { t } = useTranslation();

    const handleChange = (key: keyof LyricStyleConfig, value: LyricStyleConfig[keyof LyricStyleConfig]) => {
        onChange({ ...styles, [key]: value });
    };

    const handleReset = () => {
        onChange(DEFAULT_LYRIC_STYLES);
    };

    return (
        <div
            style={{
                position: 'absolute',
                bottom: '60px',
                right: '16px',
                width: '300px',
                backgroundColor: 'var(--n-222222)',
                borderRadius: '12px',
                border: '1px solid var(--n-333333)',
                padding: '16px',
                zIndex: 100,
                boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                color: 'var(--n-eeeeee)',
                fontSize: '14px',
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>{t('lyrics.style.title')}</h3>
                <button
                    onClick={onClose}
                    style={{ background: 'none', border: 'none', color: 'var(--n-888888)', cursor: 'pointer', fontSize: '18px' }}
                >
                    ✕
                </button>
            </div>

            <div style={{ color: 'var(--n-999999)', fontSize: '12px', lineHeight: 1.5, marginBottom: '14px' }}>
                {t('lyrics.style.description')}
            </div>

            {/* Font Size */}
            <div style={{ marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <label>{t('lyrics.style.fontSize')}</label>
                    <span style={{ color: 'var(--n-aaaaaa)' }}>{styles.fontSize}px</span>
                </div>
                <input
                    type="range"
                    min="20"
                    max="60"
                    value={styles.fontSize}
                    onChange={(e) => handleChange('fontSize', Number(e.target.value))}
                    style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                />
            </div>

            {/* Colors */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12px', color: 'var(--n-aaaaaa)' }}>{t('lyrics.style.inactiveColor')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                            type="color"
                            value={styles.inactiveColor}
                            onChange={(e) => handleChange('inactiveColor', e.target.value)}
                            style={{ width: '32px', height: '32px', border: 'none', padding: 0, borderRadius: '4px', cursor: 'pointer' }}
                        />
                        <span style={{ fontSize: '12px', color: 'var(--n-666666)' }}>{styles.inactiveColor}</span>
                    </div>
                </div>
                <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12px', color: 'var(--n-aaaaaa)' }}>{t('lyrics.style.activeColor')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                            type="color"
                            value={styles.activeColor}
                            onChange={(e) => handleChange('activeColor', e.target.value)}
                            style={{ width: '32px', height: '32px', border: 'none', padding: 0, borderRadius: '4px', cursor: 'pointer' }}
                        />
                        <span style={{ fontSize: '12px', color: 'var(--n-666666)' }}>{styles.activeColor}</span>
                    </div>
                </div>
            </div>

            {/* Glow & Stroke */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12px', color: 'var(--n-aaaaaa)' }}>{t('lyrics.style.glowColor')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                            type="color"
                            value={styles.activeGlowColor.startsWith('#') ? styles.activeGlowColor : '#ff4444'} // Simple fallback for rgba
                            onChange={(e) => handleChange('activeGlowColor', e.target.value)}
                            style={{ width: '32px', height: '32px', border: 'none', padding: 0, borderRadius: '4px', cursor: 'pointer' }}
                        />
                    </div>
                </div>
                <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12px', color: 'var(--n-aaaaaa)' }}>{t('lyrics.style.strokeColor')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                            type="color"
                            value={styles.strokeColor}
                            onChange={(e) => handleChange('strokeColor', e.target.value)}
                            style={{ width: '32px', height: '32px', border: 'none', padding: 0, borderRadius: '4px', cursor: 'pointer' }}
                        />
                    </div>
                </div>
            </div>

            {/* Stroke Width */}
            <div style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <label>{t('lyrics.style.strokeWidth')}</label>
                    <span style={{ color: 'var(--n-aaaaaa)' }}>{styles.strokeWidth}px</span>
                </div>
                <input
                    type="range"
                    min="0"
                    max="5"
                    step="0.5"
                    value={styles.strokeWidth}
                    onChange={(e) => handleChange('strokeWidth', Number(e.target.value))}
                    style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                />
            </div>

            <button
                onClick={handleReset}
                style={{
                    width: '100%',
                    padding: '8px',
                    backgroundColor: 'var(--n-333333)',
                    color: 'var(--n-cccccc)',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    transition: 'background-color 0.2s'
                }}
                onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--n-444444)'}
                onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'var(--n-333333)'}
            >
                {t('lyrics.style.resetDefault')}
            </button>
        </div>
    );
};

export default LyricStylePopup;
