import React from 'react';

interface IconButtonProps {
    icon: string;
    title: string;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
    active?: boolean;
    danger?: boolean;
    size?: number;
    /** Button height and minimum width in px. */
    boxSize?: number;
    children?: React.ReactNode;
    'data-testid'?: string;
}

/** Rounded icon button with a tooltip, used across the Lyric Editor header, toolbar and rows. */
const IconButton: React.FC<IconButtonProps> = ({ icon, title, onClick, disabled, active, danger, size = 16, boxSize = 30, children, ...rest }) => (
    <button
        type="button"
        title={title}
        aria-label={title}
        aria-pressed={active}
        disabled={disabled}
        data-no-seek="true"
        onClick={(e) => {
            e.stopPropagation();
            onClick(e);
        }}
        data-testid={rest['data-testid']}
        className="lyric-editor-icon-button"
        style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            minWidth: `${boxSize}px`,
            height: `${boxSize}px`,
            padding: children ? '0 8px' : 0,
            borderRadius: '8px',
            border: danger ? '1px solid #5a2a2a' : active ? '1px solid var(--accent-color)' : '1px solid transparent',
            background: danger ? '#3a1a1a' : active ? 'rgba(var(--accent-color-rgb), 0.12)' : 'transparent',
            color: danger ? '#ff6b6b' : '#ddd',
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.35 : 1,
            fontSize: '12px',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            flexShrink: 0,
            transition: 'background-color 0.15s, border-color 0.15s',
        }}
    >
        <img src={icon} alt="" style={{ width: `${size}px`, height: `${size}px`, opacity: 0.9 }} />
        {children}
    </button>
);

export default IconButton;
