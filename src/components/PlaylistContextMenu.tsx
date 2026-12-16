import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import PlayMenuIcon from '../assets/icons/play_menu.svg';
import QueueAddIcon from '../assets/icons/queue_add.svg';
import ModeRandomIcon from '../assets/icons/mode_random.svg';
import PlaylistIcon from '../assets/icons/playlist.svg';
import EditIcon from '../assets/icons/edit.svg';
import DeleteIcon from '../assets/icons/delete.svg';

interface PlaylistContextMenuProps {
    position: { x: number; y: number };
    hasSongs: boolean;
    onClose: () => void;
    onPlay: () => void;
    onAddToQueue: () => void;
    onShufflePlay: () => void;
    onReplaceQueue: () => void;
    onRename?: () => void;
    onDelete?: () => void;
}

const PlaylistContextMenu: React.FC<PlaylistContextMenuProps> = ({
    position,
    hasSongs,
    onClose,
    onPlay,
    onAddToQueue,
    onShufflePlay,
    onReplaceQueue,
    onRename,
    onDelete,
}) => {
    const { t } = useTranslation();
    const menuRef = useRef<HTMLDivElement>(null);
    const [adjustedPosition, setAdjustedPosition] = useState(position);

    // Smart viewport edge clamping
    useLayoutEffect(() => {
        if (!menuRef.current) return;
        const rect = menuRef.current.getBoundingClientRect();
        const { innerHeight, innerWidth } = window;
        let { x, y } = position;

        if (y + rect.height > innerHeight) {
            y -= rect.height;
        }
        if (x + rect.width > innerWidth) {
            x = innerWidth - rect.width - 10;
        }

        setAdjustedPosition({
            x: Math.max(10, x),
            y: Math.max(10, y),
        });
    }, [position]);

    useEffect(() => {
        const handleMouseDown = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleMouseDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleMouseDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [onClose]);

    const style: React.CSSProperties = {
        position: 'fixed',
        left: adjustedPosition.x,
        top: adjustedPosition.y,
        backgroundColor: 'var(--n-2d2d2d)',
        border: '1px solid var(--n-3a3a3a)',
        borderRadius: '8px',
        padding: '6px 0',
        zIndex: 10000,
        boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
        minWidth: '185px',
        color: 'var(--n-ffffff)',
        fontSize: '14px',
    };

    const baseItemStyle: React.CSSProperties = {
        width: '100%',
        border: 'none',
        background: 'transparent',
        color: 'var(--n-ffffff)',
        padding: '8px 12px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        fontSize: '14px',
        textAlign: 'left',
    };

    const iconStyle: React.CSSProperties = {
        width: '18px',
        height: '18px',
        filter: 'brightness(0) invert(1)',
        opacity: 0.85,
        display: 'block',
        flexShrink: 0,
    };

    const queueItems = [
        { key: 'play', label: t('songList.play'), icon: PlayMenuIcon, onClick: onPlay },
        { key: 'add', label: t('songList.addToQueue'), icon: QueueAddIcon, onClick: onAddToQueue },
        { key: 'shuffle', label: t('songList.shufflePlay'), icon: ModeRandomIcon, onClick: onShufflePlay },
        { key: 'replace', label: t('songList.replaceQueueOnly'), icon: PlaylistIcon, onClick: onReplaceQueue },
    ];

    const renderActionButton = (
        key: string,
        label: string,
        icon: string,
        onClick: () => void,
        options?: { disabled?: boolean; danger?: boolean }
    ) => {
        const disabled = Boolean(options?.disabled);
        const danger = Boolean(options?.danger);
        return (
            <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => {
                    if (disabled) return;
                    onClick();
                    onClose();
                }}
                onMouseEnter={(e) => {
                    if (!disabled) e.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)';
                }}
                onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                }}
                style={{
                    ...baseItemStyle,
                    color: danger ? 'var(--danger-text)' : 'var(--n-ffffff)',
                    opacity: disabled ? 0.4 : 1,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                }}
            >
                <img
                    src={icon}
                    alt=""
                    style={danger ? { ...iconStyle, filter: 'sepia(1) saturate(5) hue-rotate(-50deg)' } : iconStyle}
                />
                <span>{label}</span>
            </button>
        );
    };

    return createPortal(
        <div ref={menuRef} style={style} onClick={(e) => e.stopPropagation()}>
            {queueItems.map((item) =>
                renderActionButton(item.key, item.label, item.icon, item.onClick, { disabled: !hasSongs })
            )}
            {(onRename || onDelete) && (
                <>
                    <div style={{ height: '1px', background: 'rgba(255,255,255,0.08)', margin: '4px 8px' }} />
                    {onRename && renderActionButton('rename', t('songManagement.renamePlaylist'), EditIcon, onRename)}
                    {onDelete && renderActionButton('delete', t('songManagement.deletePlaylist'), DeleteIcon, onDelete, { danger: true })}
                </>
            )}
        </div>,
        document.body
    );
};

export default PlaylistContextMenu;
