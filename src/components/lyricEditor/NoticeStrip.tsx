import React from 'react';

interface NoticeStripProps {
    message: string;
    actionLabel?: string;
    onAction?: () => void;
}

/** One thin line of editor notices, with an optional action. */
const NoticeStrip: React.FC<NoticeStripProps> = ({ message, actionLabel, onAction }) => (
    <div
        role="status"
        style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '4px 10px',
            borderRadius: '8px',
            background: 'rgba(255, 107, 107, 0.08)',
            border: '1px solid rgba(255, 107, 107, 0.25)',
            color: '#ffb3b3',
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
