import React from 'react';
import { useTranslation } from 'react-i18next';

interface ReviewPillProps {
    direction: 'up' | 'down';
    /** Lines to review above or below the focused line. */
    count: number;
    onClick: () => void;
}

/**
 * "↑ n" / "↓ n" at the top or bottom right of the lyric list, held in view while it scrolls (sticky, no height of its
 * own); a click goes to the nearest line to review that way.
 */
const ReviewPill: React.FC<ReviewPillProps> = ({ direction, count, onClick }) => {
    const { t } = useTranslation();
    const up = direction === 'up';
    return (
        <div
            style={{
                position: 'sticky', [up ? 'top' : 'bottom']: 0, height: 0, zIndex: 3,
                display: 'flex', justifyContent: 'flex-end', margin: up ? '0 0 -8px' : '-8px 0 0',
            }}
        >
            <button
                type="button"
                data-testid={`review-pill-${direction}`}
                title={up ? t('lyrics.editor.review.previous') : t('lyrics.editor.review.next')}
                onClick={onClick}
                style={{
                    height: '22px', padding: '0 10px', borderRadius: '11px', transform: up ? undefined : 'translateY(-100%)',
                    background: 'var(--warning-tint)', border: '1px solid var(--warning)', color: 'var(--warning-text)', fontSize: '11px', fontWeight: 700,
                    cursor: 'pointer', boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)', whiteSpace: 'nowrap',
                }}
            >
                {up ? '↑' : '↓'} {count}
            </button>
        </div>
    );
};

export default ReviewPill;
