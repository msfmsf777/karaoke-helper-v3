import React from 'react';

interface NoticeStripProps {
    message: string;
    tone?: 'info' | 'warning';
    actionLabel?: string;
    onAction?: () => void;
}

/** One thin line under the toolbar for editor notices (saved, out-of-order times, why a switch is held), with an optional action. */
const NoticeStrip: React.FC<NoticeStripProps> = ({ message, tone = 'info', actionLabel, onAction }) => (
    <div
        role="status"
        data-testid="notice-strip"
        style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '4px 10px',
            borderRadius: '8px',
            background: tone === 'warning' ? 'rgba(255, 107, 107, 0.08)' : 'rgba(var(--accent-color-rgb), 0.08)',
            border: tone === 'warning' ? '1px solid rgba(255, 107, 107, 0.25)' : '1px solid rgba(var(--accent-color-rgb), 0.25)',
            color: tone === 'warning' ? '#ffb3b3' : '#cfe',
            fontSize: '12px',
            flexShrink: 0,
        }}
    >
        <span style={{ flex: 1, minWidth: 0 }}>{message}</span>
        {actionLabel && onAction && (
            <button
                type="button"
                onClick={onAction}
                style={{
                    padding: '2px 10px',
                    background: '#2a2a2a',
                    color: '#fff',
                    border: '1px solid #444',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '12px',
                }}
            >
                {actionLabel}
            </button>
        )}
    </div>
);

export default NoticeStrip;
