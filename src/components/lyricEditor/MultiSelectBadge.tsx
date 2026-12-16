import React from 'react';
import { useTranslation } from 'react-i18next';

interface MultiSelectBadgeProps {
    count: number;
    total: number;
    onSelectAll: () => void;
    onDeselectAll: () => void;
    onDone: () => void;
}

const pillButton: React.CSSProperties = {
    padding: '4px 10px',
    background: 'rgba(255,255,255,0.08)',
    color: 'var(--n-eeeeee)',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
};

/** Floating bar over the bottom of the rows while multi-select is on (same look as the editor notices). */
const MultiSelectBadge: React.FC<MultiSelectBadgeProps> = ({ count, total, onSelectAll, onDeselectAll, onDone }) => {
    const { t } = useTranslation();
    return (
        <div
            data-testid="multi-select-badge"
            className="lyric-editor-badge-in"
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 8px 6px 14px',
                borderRadius: '14px',
                background: 'rgba(36, 36, 38, 0.86)',
                backdropFilter: 'blur(20px) saturate(160%)',
                WebkitBackdropFilter: 'blur(20px) saturate(160%)',
                border: '1px solid rgba(var(--accent-color-rgb), 0.35)',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                color: 'var(--n-eeeeee)',
                fontSize: '13px',
                pointerEvents: 'auto',
            }}
        >
            <span style={{ fontWeight: 700, color: 'var(--accent-color)' }}>{t('lyrics.editor.multi.title')}</span>
            <span style={{ color: 'var(--n-888888)' }}>·</span>
            <span data-testid="multi-select-count" style={{ marginRight: '6px' }}>{t('lyrics.editor.multi.count', { count })}</span>
            <button type="button" style={pillButton} onClick={onSelectAll} disabled={count === total}>{t('lyrics.editor.multi.selectAll')}</button>
            <button type="button" style={pillButton} onClick={onDeselectAll} disabled={count === 0}>{t('lyrics.editor.multi.deselectAll')}</button>
            <button type="button" title={t('lyrics.editor.multi.doneTitle')} style={{ ...pillButton, background: 'var(--accent-color)', color: 'var(--n-000000)', border: '1px solid var(--accent-color)' }} onClick={onDone}>
                {t('lyrics.editor.multi.done')}
            </button>
        </div>
    );
};

export default MultiSelectBadge;
