import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { PlaybackMode } from '../contexts/QueueContext';

export type QueueSwitchAction = 'play' | 'shuffle' | 'replace';

export function needsQueueSwitchConfirm(playbackMode: PlaybackMode, currentQueueLength: number): boolean {
    return playbackMode === 'stream' && currentQueueLength > 0;
}

export function shuffleSongIds(songIds: readonly string[]): string[] {
    const shuffled = [...songIds];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

export function executeQueueSwitchAction(
    action: QueueSwitchAction,
    songIds: readonly string[],
    queueActions: {
        playVisibleList: (songIds: string[], startIndex?: number) => void;
        loadListToQueue: (songIds: string[]) => void;
    }
): void {
    if (songIds.length === 0) return;
    if (action === 'play') {
        queueActions.playVisibleList([...songIds], 0);
    } else if (action === 'shuffle') {
        queueActions.playVisibleList(shuffleSongIds(songIds), 0);
    } else {
        queueActions.loadListToQueue([...songIds]);
    }
}

export interface QueueSwitchConfirmModalProps {
    action: QueueSwitchAction;
    targetName: string;
    currentCount: number;
    nextCount: number;
    onConfirm: () => void;
    onCancel: () => void;
}

const QueueSwitchConfirmModal: React.FC<QueueSwitchConfirmModalProps> = ({
    action,
    targetName,
    currentCount,
    nextCount,
    onConfirm,
    onCancel,
}) => {
    const { t } = useTranslation();

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onCancel();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [onCancel]);

    const messageKey = action === 'shuffle'
        ? 'songList.queueSwitchConfirm.shuffleMessage'
        : action === 'replace'
            ? 'songList.queueSwitchConfirm.replaceMessage'
            : 'songList.queueSwitchConfirm.playMessage';

    const confirmLabel = action === 'replace'
        ? t('songList.queueSwitchConfirm.confirmReplace')
        : t('songList.queueSwitchConfirm.confirmPlay');

    return createPortal(
        <div className="kh-backdrop"
            onClick={onCancel}
            style={{
                position: 'fixed',
                top: 0,
                left: 0,
                width: '100vw',
                height: '100vh',
                background: 'rgba(0,0,0,0.7)',
                zIndex: 10000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
        >
            <div className="kh-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="queue-switch-confirm-title"
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: 'var(--n-2a2a2a)',
                    padding: '20px',
                    borderRadius: '12px',
                    border: '1px solid var(--n-444444)',
                    minWidth: '340px',
                    maxWidth: '460px',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                    position: 'relative',
                }}
            >
                <button
                    type="button"
                    onClick={onCancel}
                    aria-label={t('common.cancel')}
                    style={{
                        position: 'absolute',
                        top: '12px',
                        right: '12px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--n-888888)',
                        fontSize: '16px',
                        cursor: 'pointer',
                        padding: '4px',
                    }}
                >
                    ✕
                </button>
                <h3 id="queue-switch-confirm-title" style={{ margin: '0 0 12px', color: 'var(--n-ffffff)', fontSize: '16px' }}>
                    {t('songList.queueSwitchConfirm.title')}
                </h3>
                <p style={{ color: 'var(--n-aaaaaa)', marginBottom: '20px', fontSize: '13px', lineHeight: 1.55 }}>
                    {t(messageKey, { currentCount, name: targetName, nextCount })}
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                        type="button"
                        onClick={onCancel}
                        style={{
                            padding: '6px 12px',
                            background: 'transparent',
                            border: '1px solid var(--n-555555)',
                            color: 'var(--n-cccccc)',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            marginRight: 'auto',
                        }}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        style={{
                            padding: '6px 14px',
                            background: 'var(--accent-color)',
                            border: 'none',
                            color: 'var(--n-000000)',
                            fontWeight: 700,
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '13px',
                        }}
                    >
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default QueueSwitchConfirmModal;
