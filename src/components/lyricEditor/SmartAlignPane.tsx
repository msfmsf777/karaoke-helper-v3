import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SongMeta } from '../../../shared/songTypes';
import type { LyricsAlignJob, LyricsAlignMode } from '../../../shared/lyricsAlignTypes';

import CloseIcon from '../../assets/icons/cancel.svg';

type Quality = 'high' | 'normal' | 'fast';

interface SmartAlignPaneProps {
    song: SongMeta;
    /** Timed lines in the song; shift / stretch needs a start and an end line. */
    timedCount: number;
    hasLyrics: boolean;
    dirty: boolean;
    /** The song's AI timing run, while it is queued or running. */
    job?: LyricsAlignJob;
    defaultQuality: Quality;
    finding: boolean;
    onRun: (mode: LyricsAlignMode) => void;
    onSeparate: (quality: Quality) => void;
    onFindLyrics: () => void;
    onCancelJob: (jobId: string) => void;
    onManual: () => void;
    onClose: () => void;
}

const QUALITIES: Quality[] = ['high', 'normal', 'fast'];

const BetaBadge: React.FC = () => {
    const { t } = useTranslation();
    return (
        <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-color)', border: '1px solid var(--accent-color)', borderRadius: '999px', padding: '0 6px', lineHeight: 1.5 }}>
            {t('settings.lyricsAlign.beta')}
        </span>
    );
};

const Card: React.FC<{ title: React.ReactNode; desc: string; onClick?: () => void; primary?: boolean; testid?: string }> = ({ title, desc, onClick, primary, testid }) => {
    const { t } = useTranslation();
    return (
        <button
            type="button"
            data-testid={testid}
            onClick={onClick}
            style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: '8px', cursor: 'pointer', color: '#fff',
                background: primary ? 'rgba(var(--accent-color-rgb), 0.08)' : '#232323',
                border: `1px solid ${primary ? 'rgba(var(--accent-color-rgb), 0.45)' : '#2f2f2f'}`,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
                {title}
                {primary && <span style={{ marginLeft: 'auto', fontSize: '10px', color: 'var(--accent-color)' }}>{t('lyrics.editor.smartLyrics.recommended')}</span>}
            </div>
            <div style={{ fontSize: '12px', color: '#b3b3b3', marginTop: '3px', lineHeight: 1.4 }}>{desc}</div>
        </button>
    );
};

const Step: React.FC<{ title: string; note: string }> = ({ title, note }) => (
    <div style={{ padding: '2px 2px 4px' }}>
        <div style={{ fontSize: '13px', fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: '12px', color: '#b3b3b3', marginTop: '3px', lineHeight: 1.4 }}>{note}</div>
    </div>
);

const primaryButton: React.CSSProperties = {
    padding: '6px 12px', background: 'var(--accent-color)', border: 'none', color: '#000', fontWeight: 700, fontSize: '13px', cursor: 'pointer',
};

/**
 * Smart Lyrics, opened from the bottom-right button. Shows the next step the song needs (download, separation,
 * lyrics), then the AI timing choices and the manual shift / stretch. Closes on Esc or an outside click.
 */
const SmartAlignPane: React.FC<SmartAlignPaneProps> = ({
    song, timedCount, hasLyrics, dirty, job, defaultQuality, finding, onRun, onSeparate, onFindLyrics, onCancelJob, onManual, onClose,
}) => {
    const { t } = useTranslation();
    const ref = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const [qualityOpen, setQualityOpen] = useState(false);

    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as HTMLElement | null;
            if (ref.current?.contains(target) || target?.closest('[data-smart-align-toggle]')) return;
            onCloseRef.current();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onCloseRef.current();
        };
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, []);

    const timed = timedCount > 0;
    const blocked = timedCount < 2;
    const qualityLabel = (q: Quality) => t(`settings.separation.${q}`);
    const manual = (
        <button
            type="button"
            data-testid="smart-align-manual"
            disabled={blocked}
            onClick={onManual}
            style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: '8px', background: '#232323',
                border: '1px solid #2f2f2f', color: blocked ? '#777' : '#fff', cursor: blocked ? 'default' : 'pointer',
            }}
        >
            <div style={{ fontSize: '13px', fontWeight: 600 }}>{t('lyrics.editor.smartAlign.manualTitle')}</div>
            <div style={{ fontSize: '12px', color: blocked ? '#777' : '#b3b3b3', marginTop: '3px', lineHeight: 1.4 }}>
                {blocked ? t('lyrics.editor.smartAlign.needsTwoTimed') : t('lyrics.editor.smartAlign.manualDescription')}
            </div>
        </button>
    );

    let body: React.ReactNode;
    if (job) {
        const percent = Math.round(job.progress * 100);
        const status = job.status === 'waiting-separation' ? t('tasks.lyricsAlign.waitingSeparation')
            : job.status === 'setup' ? (job.stage === 'downloading' || !job.stage ? t('tasks.lyricsAlign.setup', { percent }) : t('tasks.lyricsAlign.setupInstalling'))
            : job.status === 'queued' ? t('tasks.lyricsAlign.queued')
            : job.stage === 'listening' ? t('tasks.lyricsAlign.listening', { percent })
            : job.stage === 'aligning' ? t('tasks.lyricsAlign.aligning', { percent }) : t('tasks.lyricsAlign.loading');
        body = (
            <div data-testid="smart-lyrics-running" style={{ background: '#232323', border: '1px solid #2f2f2f', borderRadius: '8px', padding: '10px 12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '13px' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>{t('lyrics.editor.smartLyrics.running')} <BetaBadge /></span>
                    <span style={{ color: '#e0a040', fontSize: '12px', textAlign: 'right' }}>{status}</span>
                </div>
                <div style={{ height: '3px', background: '#333', borderRadius: '2px', overflow: 'hidden', marginTop: '8px' }}>
                    <div style={{ width: `${job.status === 'running' || job.status === 'setup' ? percent : 0}%`, height: '100%', background: 'var(--accent-color)', transition: 'width 0.3s ease' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', gap: '8px' }}>
                    <span style={{ fontSize: '12px', color: '#888' }}>{t('lyrics.editor.smartLyrics.runningNote')}</span>
                    <button type="button" onClick={() => onCancelJob(job.id)} style={{ background: 'none', border: 'none', color: '#ff8888', cursor: 'pointer', fontSize: '12px' }}>{t('common.cancel')}</button>
                </div>
            </div>
        );
    } else if (song.type === '伴奏') {
        // Instrumentals have no vocals to align: lyrics search (a synced result keeps its timing) and the manual tools.
        body = (
            <>
                <Step title={t('lyrics.editor.smartLyrics.stepInstrumental')} note={t('lyrics.editor.smartLyrics.noteInstrumental')} />
                <button type="button" data-testid="smart-lyrics-find" disabled={finding} onClick={onFindLyrics} style={{ ...primaryButton, borderRadius: '6px', alignSelf: 'flex-start', opacity: finding ? 0.6 : 1 }}>
                    {finding ? t('lyrics.editor.smartLyrics.finding') : t('lyrics.editor.smartLyrics.findLyrics')}
                </button>
                {timed && manual}
            </>
        );
    } else if (song.audio_status === 'streaming') {
        body = (
            <>
                <Step title={t('lyrics.editor.smartLyrics.stepStreaming')} note={t('lyrics.editor.smartLyrics.noteStreaming')} />
                {timed && manual}
            </>
        );
    } else if (song.audio_status !== 'separated' && song.audio_status !== 'separating' && song.audio_status !== 'separation_pending') {
        body = (
            <>
                <Step title={t('lyrics.editor.smartLyrics.stepSeparate')} note={t('lyrics.editor.smartLyrics.noteSeparate')} />
                <div style={{ position: 'relative', display: 'inline-flex', alignSelf: 'flex-start' }}>
                    <button type="button" data-testid="smart-lyrics-separate" onClick={() => onSeparate(defaultQuality)} style={{ ...primaryButton, borderRadius: '6px 0 0 6px' }}>
                        {t('lyrics.editor.smartLyrics.separateAndTime', { quality: qualityLabel(defaultQuality) })}
                    </button>
                    <button
                        type="button"
                        aria-label={t('lyrics.editor.smartLyrics.otherQualities')}
                        title={t('lyrics.editor.smartLyrics.otherQualities')}
                        onClick={() => setQualityOpen((o) => !o)}
                        style={{ ...primaryButton, borderRadius: '0 6px 6px 0', borderLeft: '1px solid rgba(0,0,0,0.3)', padding: '6px 8px' }}
                    >
                        ▾
                    </button>
                    {qualityOpen && (
                        <div role="menu" style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, background: '#2a2a2a', border: '1px solid #3a3a3a', borderRadius: '8px', padding: '4px', zIndex: 2, minWidth: '180px' }}>
                            {QUALITIES.map((q) => (
                                <button
                                    key={q}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setQualityOpen(false); onSeparate(q); }}
                                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 10px', background: 'none', border: 'none', color: '#e6e6e6', fontSize: '13px', cursor: 'pointer', borderRadius: '6px' }}
                                >
                                    {qualityLabel(q)}{q === defaultQuality ? ` · ${t('common.default')}` : ''}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                {timed && manual}
            </>
        );
    } else if (!hasLyrics) {
        body = (
            <>
                <Step title={t('lyrics.editor.smartLyrics.stepLyrics')} note={t('lyrics.editor.smartLyrics.noteLyrics')} />
                <button type="button" data-testid="smart-lyrics-find" disabled={finding} onClick={onFindLyrics} style={{ ...primaryButton, borderRadius: '6px', alignSelf: 'flex-start', opacity: finding ? 0.6 : 1 }}>
                    {finding ? t('lyrics.editor.smartLyrics.finding') : t('lyrics.editor.smartLyrics.findLyrics')}
                </button>
            </>
        );
    } else {
        const title = (key: string) => <>{t(key)} <BetaBadge /></>;
        body = (
            <>
                {song.audio_status !== 'separated' && <div style={{ fontSize: '12px', color: '#b3b3b3' }}>{t('lyrics.editor.smartLyrics.noteSeparating')}</div>}
                {dirty && <div style={{ fontSize: '12px', color: '#f0c36b' }}>{t('lyrics.editor.smartLyrics.savedFirst')}</div>}
                {timed ? (
                    <>
                        <Card testid="smart-lyrics-fix" primary title={title('lyrics.editor.smartLyrics.fixTitle')} desc={t('lyrics.editor.smartLyrics.fixDescription')} onClick={() => onRun('fix')} />
                        <Card testid="smart-lyrics-retime" title={title('lyrics.editor.smartLyrics.retimeTitle')} desc={t('lyrics.editor.smartLyrics.retimeDescription')} onClick={() => onRun('retime')} />
                    </>
                ) : (
                    <Card testid="smart-lyrics-auto" primary title={title('lyrics.editor.smartLyrics.autoTitle')} desc={t('lyrics.editor.smartLyrics.autoDescription')} onClick={() => onRun('auto')} />
                )}
                {manual}
            </>
        );
    }

    return (
        <div
            ref={ref}
            data-testid="smart-align-pane"
            className="lyric-editor-badge-in"
            style={{
                width: '360px',
                padding: '12px',
                borderRadius: '14px',
                background: 'rgba(36, 36, 38, 0.92)',
                backdropFilter: 'blur(20px) saturate(160%)',
                WebkitBackdropFilter: 'blur(20px) saturate(160%)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                color: '#eee',
                pointerEvents: 'auto',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontWeight: 700, fontSize: '14px' }}>{t('lyrics.editor.smartLyrics.label')}</span>
                <button
                    type="button"
                    title={t('common.close')}
                    aria-label={t('common.close')}
                    onClick={onClose}
                    style={{ marginLeft: 'auto', width: '24px', height: '24px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                >
                    <img src={CloseIcon} alt="" style={{ width: '14px', height: '14px', filter: 'invert(1)', opacity: 0.7 }} />
                </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>{body}</div>
        </div>
    );
};

export default SmartAlignPane;
