import React from 'react';

interface IconButtonProps {
    icon: string;
    title: string;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
    /** Toggled on: the icon turns the accent green. */
    active?: boolean;
    /** Armed (waiting for a second click): red box with the label. */
    danger?: boolean;
    /** Icon colour at rest (default white), e.g. red for Delete. */
    color?: string;
    size?: number;
    /** Button height and minimum width in px. */
    boxSize?: number;
    children?: React.ReactNode;
    'data-testid'?: string;
}

/**
 * Borderless icon button with a tooltip, used across the Lyric Editor header, toolbar and rows. Like the top bar
 * icons it only changes transparency: dimmed at rest, full on hover, accent green when toggled on.
 */
const IconButton: React.FC<IconButtonProps> = ({ icon, title, onClick, disabled, active, danger, color = 'var(--n-ffffff)', size = 16, boxSize = 30, children, ...rest }) => {
    const mask = `url(${JSON.stringify(icon)}) center / contain no-repeat`;
    return (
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
            className={`lyric-editor-icon-button${danger ? ' armed' : ''}`}
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                minWidth: `${boxSize}px`,
                height: `${boxSize}px`,
                padding: children ? '0 8px' : 0,
                borderRadius: '8px',
                border: danger ? '1px solid var(--danger-edge)' : '1px solid transparent',
                background: danger ? 'var(--danger-tint)' : 'transparent',
                color: danger ? 'var(--danger-text)' : active ? 'var(--accent-color)' : color,
                cursor: disabled ? 'not-allowed' : 'pointer',
                fontSize: '12px',
                fontWeight: 600,
                whiteSpace: 'nowrap',
                flexShrink: 0,
            }}
        >
            <span aria-hidden="true" style={{ width: `${size}px`, height: `${size}px`, flexShrink: 0, background: 'currentColor', WebkitMask: mask, mask }} />
            {children}
        </button>
    );
};

export default IconButton;
