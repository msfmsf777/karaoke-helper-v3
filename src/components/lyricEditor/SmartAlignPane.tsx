import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import CloseIcon from '../../assets/icons/cancel.svg';

interface SmartAlignPaneProps {
    /** Timed lines in the song; shift / stretch needs a start and an end line. */
    timedCount: number;
    onManual: () => void;
    onClose: () => void;
}

/**
 * Smart Align choices, opened from the bottom-right button. For now it holds the manual shift / stretch
 * (set a start and an end point; every time is moved and stretched to fit). Closes on Esc or an outside click.
 */
const SmartAlignPane: React.FC<SmartAlignPaneProps> = ({ timedCount, onManual, onClose }) => {
    const { t } = useTranslation();
    const ref = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as HTMLElement | null;
            if (ref.current?.contains(target) || target?.closest('[data-smart-align-toggle]')) return;
            onCloseRef.current();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onCloseRef.current();
        };
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, []);

    const blocked = timedCount < 2;
    return (
        <div
            ref={ref}
            data-testid="smart-align-pane"
            className="lyric-editor-badge-in"
            style={{
                width: '340px',
                padding: '12px',
                borderRadius: '14px',
                background: 'rgba(36, 36, 38, 0.92)',
                backdropFilter: 'blur(20px) saturate(160%)',
                WebkitBackdropFilter: 'blur(20px) saturate(160%)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                color: '#eee',
                pointerEvents: 'auto',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontWeight: 700, fontSize: '14px' }}>{t('lyrics.editor.smartAlign.label')}</span>
                <button
                    type="button"
                    title={t('common.close')}
                    aria-label={t('common.close')}
                    onClick={onClose}
                    style={{ marginLeft: 'auto', width: '24px', height: '24px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                >
                    <img src={CloseIcon} alt="" style={{ width: '14px', height: '14px', filter: 'invert(1)', opacity: 0.7 }} />
                </button>
            </div>
            <button
                type="button"
                data-testid="smart-align-manual"
                disabled={blocked}
                onClick={onManual}
                style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: '#232323',
                    border: '1px solid #2f2f2f',
                    color: blocked ? '#777' : '#fff',
                    cursor: blocked ? 'default' : 'pointer',
                }}
            >
                <div style={{ fontSize: '13px', fontWeight: 600 }}>{t('lyrics.editor.smartAlign.manualTitle')}</div>
                <div style={{ fontSize: '12px', color: blocked ? '#777' : '#b3b3b3', marginTop: '3px', lineHeight: 1.4 }}>
                    {blocked ? t('lyrics.editor.smartAlign.needsTwoTimed') : t('lyrics.editor.smartAlign.manualDescription')}
                </div>
            </button>
        </div>
    );
};

export default SmartAlignPane;
