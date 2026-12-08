import React from 'react';
import { useTranslation } from 'react-i18next';
import FitText from '../FitText';
import { formatPlayTime } from './timeInput';

import TapModeIcon from '../../assets/icons/tap_mode.svg';
import SmartAlignIcon from '../../assets/icons/SmartAlign.svg';
import WaveformIcon from '../../assets/icons/waveform.svg';

// The waveform icon is drawn as a mask so it takes the button colour (green when shown).
const waveformMask = `url(${JSON.stringify(WaveformIcon)}) center / contain no-repeat`;

interface EditorBottomBarProps {
    currentTime: number;
    tapMode: boolean;
    onToggleTapMode: () => void;
    canTap: boolean;
    onTap: () => void;
    /** 0 = off; 1 / 2 = the two Smart Align steps (confirm start, confirm end). */
    smartAlignStep: 0 | 1 | 2;
    canSmartAlign: boolean;
    /** Opens or closes the Smart Align pane. */
    onStartSmartAlign: () => void;
    smartAlignOpen: boolean;
    /** Lines marked by AI timing that still need a look (shown on the Smart Lyrics button). */
    toCheck?: number;
    onConfirmSmartAlign: () => void;
    onCancelSmartAlign: () => void;
    showWaveform: boolean;
    onToggleWaveform: () => void;
    /** Multi-select on: tapping and Smart Align are off. */
    locked: boolean;
}

const bigButton: React.CSSProperties = {
    padding: '8px 32px',
    border: 'none',
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: 800,
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
};

/** Clock with milliseconds · centred Tap mode and Tap (J) · Smart Align at the right. */
const EditorBottomBar: React.FC<EditorBottomBarProps> = ({
    currentTime, tapMode, onToggleTapMode, canTap, onTap, smartAlignStep, canSmartAlign, onStartSmartAlign, smartAlignOpen, toCheck = 0, onConfirmSmartAlign, onCancelSmartAlign, showWaveform, onToggleWaveform, locked,
}) => {
    const { t } = useTranslation();
    return (
        <div
            data-testid="editor-bottom-bar"
            style={{
                background: '#121212',
                border: '1px solid #1f1f1f',
                borderRadius: '12px',
                padding: '8px 16px',
                display: 'grid',
                gridTemplateColumns: '1fr auto 1fr',
                alignItems: 'center',
                gap: '16px',
                flexShrink: 0,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div data-testid="editor-clock" style={{ color: '#fff', fontSize: '16px', fontFamily: 'monospace', fontWeight: 700 }}>
                    {formatPlayTime(currentTime)}
                </div>
                <button
                    type="button"
                    onClick={onToggleWaveform}
                    title={t('lyrics.editor.waveform.toggle')}
                    aria-pressed={showWaveform}
                    data-testid="waveform-toggle"
                    style={{
                        background: 'transparent',
                        border: showWaveform ? '1px solid var(--accent-color)' : '1px solid #333',
                        borderRadius: '8px',
                        padding: '2px 10px',
                        color: showWaveform ? 'var(--accent-color)' : '#aaa',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                    }}
                >
                    <span aria-hidden="true" style={{ width: '20px', height: '20px', background: 'currentColor', WebkitMask: waveformMask, mask: waveformMask }} />
                    <span style={{ fontSize: '9px', fontWeight: 600, marginTop: '2px', whiteSpace: 'nowrap' }}>{t('lyrics.editor.waveform.label')}</span>
                </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {smartAlignStep === 0 ? (
                    <>
                        <button
                            type="button"
                            onClick={onToggleTapMode}
                            disabled={locked}
                            title={t('lyrics.editor.tapModeTitle')}
                            aria-pressed={tapMode}
                            className="lyric-editor-icon-button"
                            style={{
                                cursor: locked ? 'not-allowed' : 'pointer',
                                color: tapMode ? 'var(--accent-color)' : '#aaa',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                padding: '2px 6px',
                                borderRadius: '8px',
                                background: 'transparent',
                                border: 'none',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            <img src={TapModeIcon} alt="" style={{ width: '20px', height: '20px', filter: tapMode ? 'none' : 'grayscale(100%) opacity(0.6)' }} />
                            <span style={{ fontSize: '9px', fontWeight: 600, marginTop: '2px' }}>{t('lyrics.editor.tapMode')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={onTap}
                            disabled={locked || !tapMode || !canTap}
                            style={{
                                ...bigButton,
                                background: tapMode && !locked ? 'var(--accent-color)' : '#333',
                                color: tapMode && !locked ? '#000' : '#888',
                                cursor: tapMode ? 'pointer' : 'not-allowed',
                                opacity: tapMode && !locked ? 1 : 0.5,
                            }}
                        >
                            <span>{t('lyrics.editor.tap')}</span>
                            <span style={{ background: 'rgba(0,0,0,0.2)', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 }}>J</span>
                        </button>
                    </>
                ) : (
                    <button
                        type="button"
                        onClick={onConfirmSmartAlign}
                        style={{ ...bigButton, background: 'var(--accent-color)', color: '#000', cursor: 'pointer', boxShadow: '0 0 15px rgba(var(--accent-color-rgb), 0.4)' }}
                    >
                        {smartAlignStep === 1 ? t('lyrics.editor.smartAlign.setStart') : t('lyrics.editor.smartAlign.setEnd')}
                    </button>
                )}
            </div>

            <div data-smart-align-toggle="true" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                {smartAlignStep === 0 ? (
                    <button
                        type="button"
                        onClick={onStartSmartAlign}
                        disabled={locked || !canSmartAlign}
                        data-testid="smart-lyrics-button"
                        title={toCheck ? t('lyrics.editor.smartLyrics.toCheckHint', { n: toCheck }) : t('lyrics.editor.smartLyrics.tooltip')}
                        style={{
                            background: 'transparent',
                            border: smartAlignOpen ? '1px solid var(--accent-color)' : '1px solid #333',
                            borderRadius: '8px',
                            padding: '2px 12px',
                            minWidth: '60px',
                            color: '#aaa',
                            cursor: canSmartAlign && !locked ? 'pointer' : 'not-allowed',
                            opacity: canSmartAlign && !locked ? 1 : 0.4,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            position: 'relative',
                        }}
                    >
                        {toCheck > 0 && (
                            <span data-testid="smart-lyrics-to-check" style={{ position: 'absolute', top: '-7px', right: '-7px', minWidth: '16px', height: '16px', padding: '0 4px', borderRadius: '8px', background: '#e0a040', color: '#1a1a1a', fontSize: '10px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                {toCheck}
                            </span>
                        )}
                        <img src={SmartAlignIcon} alt="" style={{ width: '20px', height: '20px' }} />
                        <FitText
                            text={t('lyrics.editor.smartLyrics.label')}
                            baseFontSize={9}
                            minFontSize={7}
                            style={{ fontWeight: 600, marginTop: '2px', lineHeight: 1, textAlign: 'center', width: '42px' }}
                        />
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={onCancelSmartAlign}
                        style={{ padding: '8px 16px', background: '#333', border: '1px solid #444', borderRadius: '8px', color: '#fff', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}
                    >
                        {t('common.cancel')}
                    </button>
                )}
            </div>
        </div>
    );
};

export default EditorBottomBar;
