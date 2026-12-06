import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import InfoIcon from '../../assets/icons/about.svg';
import CloseIcon from '../../assets/icons/cancel.svg';

export interface EditorNotice {
    /** Changes for every new notice, so the same text shown twice restarts the timer. */
    id: number | string;
    message: string;
    tone?: 'info' | 'warning';
    actionLabel?: string;
    onAction?: () => void;
}

interface NoticeBannerProps {
    notice: EditorNotice | null;
    /** Called when the notice hides itself (info, after a few seconds) or the user closes it. */
    onClose: () => void;
}

const AUTO_HIDE_MS = 2500;
const LEAVE_MS = 160;

/**
 * Floating notification over the editor header. It takes no layout space, slides in lightly from the top,
 * and fades out. Info notices hide after 2.5 s (paused while hovered); notices with an action stay until
 * acted on or closed. A newer notice replaces the older one.
 */
const NoticeBanner: React.FC<NoticeBannerProps> = ({ notice, onClose }) => {
    const { t } = useTranslation();
    const [shown, setShown] = useState<EditorNotice | null>(notice);
    const [phase, setPhase] = useState<'enter' | 'shown' | 'leaving'>('enter');
    const [hovered, setHovered] = useState(false);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    // Enter on a new notice; play the exit before unmounting when it goes away.
    useEffect(() => {
        if (notice) {
            setShown(notice);
            setPhase('enter');
            const frame = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('shown')));
            return () => cancelAnimationFrame(frame);
        }
        setPhase('leaving');
        const timer = setTimeout(() => setShown(null), LEAVE_MS);
        return () => clearTimeout(timer);
    }, [notice]);

    const autoHide = Boolean(shown && !shown.onAction);
    useEffect(() => {
        if (!autoHide || hovered || !notice) return;
        const timer = setTimeout(() => onCloseRef.current(), AUTO_HIDE_MS);
        return () => clearTimeout(timer);
    }, [autoHide, hovered, notice]);

    if (!shown) return null;
    const warning = shown.tone === 'warning';
    return (
        <div
            role="status"
            data-testid="notice-strip"
            className={`lyric-editor-notice${phase === 'shown' ? ' shown' : phase === 'leaving' ? ' leaving' : ''}`}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            style={{
                pointerEvents: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                maxWidth: '100%',
                padding: '8px 12px 8px 10px',
                borderRadius: '14px',
                background: 'rgba(36, 36, 38, 0.82)',
                backdropFilter: 'blur(20px) saturate(160%)',
                WebkitBackdropFilter: 'blur(20px) saturate(160%)',
                border: warning ? '1px solid rgba(255, 107, 107, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                color: '#eee',
                fontSize: '13px',
            }}
        >
            <span
                aria-hidden="true"
                style={{
                    width: '22px',
                    height: '22px',
                    borderRadius: '7px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: warning ? 'rgba(255, 107, 107, 0.18)' : 'rgba(var(--accent-color-rgb), 0.18)',
                    color: warning ? '#ff6b6b' : 'var(--accent-color)',
                    fontWeight: 800,
                    fontSize: '13px',
                }}
            >
                {warning ? '!' : <img src={InfoIcon} alt="" style={{ width: '14px', height: '14px' }} />}
            </span>
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={shown.message}>{shown.message}</span>
            {shown.actionLabel && shown.onAction && (
                <>
                    <button
                        type="button"
                        onClick={shown.onAction}
                        style={{ flexShrink: 0, padding: '3px 10px', background: 'rgba(255,255,255,0.1)', color: '#fff', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                    >
                        {shown.actionLabel}
                    </button>
                    <button
                        type="button"
                        title={t('common.close')}
                        aria-label={t('common.close')}
                        onClick={onClose}
                        style={{ flexShrink: 0, width: '22px', height: '22px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                    >
                        <img src={CloseIcon} alt="" style={{ width: '14px', height: '14px', filter: 'invert(1)', opacity: 0.7 }} />
                    </button>
                </>
            )}
        </div>
    );
};

export default NoticeBanner;
