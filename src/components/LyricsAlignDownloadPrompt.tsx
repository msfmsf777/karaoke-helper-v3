import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { formatAlignBytes } from '../hooks/useLyricsAlignSetup';

interface Props {
    bytes: number;
    onDownload: () => void;
    onCancel: () => void;
}

/** First use of Smart Lyrics: asks before the one-time model download (the download itself runs as the job's first step). */
const LyricsAlignDownloadPrompt: React.FC<Props> = ({ bytes, onDownload, onCancel }) => {
    const { t } = useTranslation();

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);

    return createPortal(
        <div className="kh-backdrop" onClick={onCancel} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="kh-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="lyrics-align-download-title"
                onClick={(e) => e.stopPropagation()}
                style={{ background: 'var(--n-2a2a2a)', padding: '20px', borderRadius: '12px', border: '1px solid var(--n-444444)', minWidth: '340px', maxWidth: '460px', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' }}
            >
                <h3 id="lyrics-align-download-title" style={{ margin: '0 0 12px', color: 'var(--n-ffffff)', fontSize: '16px' }}>
                    {t('settings.lyricsAlign.prompt.title')}
                </h3>
                <p style={{ color: 'var(--n-aaaaaa)', marginBottom: '20px', fontSize: '13px', lineHeight: 1.55 }}>
                    {t('settings.lyricsAlign.prompt.body', { size: formatAlignBytes(bytes) })}
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button type="button" onClick={onCancel} style={{ padding: '6px 12px', background: 'transparent', border: '1px solid var(--n-555555)', color: 'var(--n-cccccc)', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', marginRight: 'auto' }}>
                        {t('common.cancel')}
                    </button>
                    <button type="button" autoFocus onClick={onDownload} style={{ padding: '6px 14px', background: 'var(--accent-color)', border: 'none', color: 'var(--n-000000)', fontWeight: 700, borderRadius: '6px', cursor: 'pointer', fontSize: '13px' }}>
                        {t('settings.lyricsAlign.prompt.download')}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
};

export default LyricsAlignDownloadPrompt;
