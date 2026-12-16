import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SongMeta } from '../../../shared/songTypes';
import type { LyricsAlignJob, LyricsAlignMode, LyricsAlignOptions, SeparationQuality } from '../../../shared/lyricsAlignTypes';

import CloseIcon from '../../assets/icons/cancel.svg';
import SeparateIcon from '../../assets/icons/separate.svg';
import SmartAlignIcon from '../../assets/icons/SmartAlign.svg';

interface SmartAlignPaneProps {
    song: SongMeta;
    /** Lines with text, and how many of them have a time. */
    sungCount: number;
    timedSungCount: number;
    /** Timed lines in the song; shift / stretch needs a start and an end line. */
    timedCount: number;
    dirty: boolean;
    /** The song's Smart Lyrics task, while it is running. */
    job?: LyricsAlignJob;
    /** The Separation setting: the quality used when the song still needs separating. */
    defaultQuality: SeparationQuality;
    finding: boolean;
    onRun: (mode: LyricsAlignMode, options: LyricsAlignOptions) => void;
    onFindLyrics: () => void;
    onCancelJob: (jobId: string) => void;
    onManual: () => void;
    onClose: () => void;
}

const QUALITIES: SeparationQuality[] = ['high', 'normal', 'fast'];

const BetaBadge: React.FC = () => {
    const { t } = useTranslation();
    return (
        <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-color)', border: '1px solid var(--accent-color)', borderRadius: '999px', padding: '0 6px', lineHeight: 1.5 }}>
            {t('settings.lyricsAlign.beta')}
        </span>
    );
};

/** A small pill after a card title: green for Recommended, neutral for AI. */
const Pill: React.FC<{ green?: boolean; testid: string; children: React.ReactNode }> = ({ green, testid, children }) => (
    <span
        data-testid={testid}
        style={{
            fontSize: '10px', fontWeight: 600, lineHeight: 1.5, padding: '0 6px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0,
            background: green ? 'rgba(74, 222, 128, 0.18)' : 'rgba(255, 255, 255, 0.08)', color: green ? '#4ade80' : 'var(--n-b3b3b3)',
        }}
    >
        {children}
    </span>
);

const AiBadge: React.FC = () => {
    const { t } = useTranslation();
    return <Pill testid="smart-lyrics-ai-badge">{t('lyrics.editor.smartLyrics.aiBadge')}</Pill>;
};

/** One action: the whole card is the button (no separate start), with a hover highlight. */
const Card: React.FC<{ title: string; desc: string; note?: string; recommended?: boolean; ai?: boolean; disabled?: boolean; onClick: () => void; testid: string }> = ({
    title, desc, note, recommended, ai, disabled, onClick, testid,
}) => {
    const { t } = useTranslation();
    const [hover, setHover] = useState(false);
    const lit = hover && !disabled;
    return (
        <button
            type="button"
            data-testid={testid}
            data-recommended={recommended ? 'true' : undefined}
            disabled={disabled}
            onClick={onClick}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: '8px',
                cursor: disabled ? 'default' : 'pointer', color: disabled ? 'var(--n-777777)' : 'var(--n-ffffff)',
                background: lit ? 'var(--n-2c2c2c)' : 'var(--n-232323)', border: `1px solid ${lit ? 'var(--n-444444)' : 'var(--n-2f2f2f)'}`,
                transition: 'background-color 0.12s ease, border-color 0.12s ease',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
                {title}
                {ai && <AiBadge />}
                {recommended && <Pill green testid="smart-lyrics-recommended">{t('lyrics.editor.smartLyrics.recommended')}</Pill>}
            </div>
            <div style={{ fontSize: '12px', color: disabled ? 'var(--n-777777)' : 'var(--n-b3b3b3)', marginTop: '3px', lineHeight: 1.4 }}>{desc}</div>
            {note && <div style={{ fontSize: '12px', color: 'var(--warning-text)', marginTop: '3px', lineHeight: 1.4 }}>{note}</div>}
        </button>
    );
};

const Step: React.FC<{ title: string; note: string }> = ({ title, note }) => (
    <div style={{ padding: '2px 2px 4px' }}>
        <div style={{ fontSize: '13px', fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: '12px', color: 'var(--n-b3b3b3)', marginTop: '3px', lineHeight: 1.4 }}>{note}</div>
    </div>
);

const primaryButton: React.CSSProperties = {
    padding: '6px 12px', background: 'var(--accent-color)', border: 'none', color: 'var(--n-000000)', fontWeight: 700, fontSize: '13px', cursor: 'pointer',
};

/** "Not separated yet · Separates first at [Normal ▾]": the quality for this run (the setting stays as it is). */
const QualityLine: React.FC<{ quality: SeparationQuality; onChange: (q: SeparationQuality) => void; defaultQuality: SeparationQuality }> = ({ quality, onChange, defaultQuality }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const label = (q: SeparationQuality) => t(`settings.separation.${q}`);
    // The quality sits where the translation puts {{quality}}.
    const [before, after = ''] = t('lyrics.editor.smartLyrics.separatesFirst', { quality: '\u0000' }).split('\u0000');
    return (
        <div data-testid="smart-lyrics-separation" style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: 'var(--n-b3b3b3)', padding: '0 2px 2px', flexWrap: 'wrap' }}>
            <img src={SeparateIcon} alt="" style={{ width: '14px', height: '14px', flexShrink: 0, marginRight: '2px' }} />
            {before.trim() && <span>{before.trim()}</span>}
            <div style={{ position: 'relative' }}>
                <button
                    type="button"
                    data-testid="smart-lyrics-quality"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    title={t('lyrics.editor.smartLyrics.qualityHint')}
                    onClick={() => setOpen((o) => !o)}
                    style={{
                        display: 'flex', alignItems: 'center', gap: '4px', padding: '2px 6px', background: open ? 'rgba(255,255,255,0.08)' : 'transparent',
                        border: 'none', borderRadius: '6px', color: 'var(--n-e6e6e6)', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                    }}
                >
                    {label(quality)}
                    <span aria-hidden="true" style={{ color: 'var(--n-aaaaaa)', fontSize: '11px' }}>▾</span>
                </button>
                {open && (
                    <div
                        role="listbox"
                        aria-label={t('lyrics.editor.smartLyrics.qualityHint')}
                        style={{
                            position: 'absolute', top: 'calc(100% + 4px)', left: 0, minWidth: '150px', padding: '4px', zIndex: 2,
                            backgroundColor: 'var(--n-252525)', border: '1px solid var(--n-444444)', borderRadius: '8px', boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
                        }}
                    >
                        {QUALITIES.map((q) => (
                            <button
                                key={q}
                                type="button"
                                role="option"
                                aria-selected={q === quality}
                                onClick={() => { onChange(q); setOpen(false); }}
                                onMouseEnter={(e) => { if (q !== quality) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)'; }}
                                onMouseLeave={(e) => { if (q !== quality) e.currentTarget.style.backgroundColor = 'transparent'; }}
                                style={{
                                    display: 'flex', width: '100%', gap: '8px', alignItems: 'baseline', padding: '6px 8px', border: 'none', borderRadius: '6px',
                                    backgroundColor: q === quality ? 'rgba(255,255,255,0.12)' : 'transparent', color: 'var(--n-ffffff)', fontSize: '12px', textAlign: 'left', cursor: 'pointer',
                                }}
                            >
                                {label(q)}
                                {q === defaultQuality && <span style={{ color: 'var(--n-888888)', fontSize: '11px' }}>{t('common.default')}</span>}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            {after.trim() && <span>{after.trim()}</span>}
        </div>
    );
};

/**
 * Smart Lyrics, opened from the bottom-right button. Lists the actions for the song's lyrics (the suggested one
 * first, marked Recommended); a click starts the action as one background task. A song that still needs separating
 * shows the separation quality for the run at the top. Closes on Esc or an outside click.
 */
const SmartAlignPane: React.FC<SmartAlignPaneProps> = ({
    song, sungCount, timedSungCount, timedCount, dirty, job, defaultQuality, finding, onRun, onFindLyrics, onCancelJob, onManual, onClose,
}) => {
    const { t } = useTranslation();
    const ref = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const [quality, setQuality] = useState<SeparationQuality>(defaultQuality);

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
    const k = (key: string) => t(`lyrics.editor.smartLyrics.${key}`);
    const manual = (
        <Card
            testid="smart-align-manual"
            title={k('shiftTitle')}
            desc={timedCount < 2 ? t('lyrics.editor.smartAlign.needsTwoTimed') : t('lyrics.editor.smartAlign.manualDescription')}
            disabled={timedCount < 2}
            onClick={onManual}
        />
    );

    let body: React.ReactNode;
    if (job) {
        const percent = Math.round(job.progress * 100);
        const status = job.status === 'finding' ? t('tasks.lyricsAlign.finding')
            : job.status === 'waiting-separation' ? (job.stage === 'engine' ? t('tasks.lyricsAlign.waitingEngine')
                : job.separationJobId ? t('tasks.lyricsAlign.separating') : t('tasks.lyricsAlign.waitingSeparation'))
            : job.status === 'setup' ? (job.stage === 'downloading' || !job.stage ? t('tasks.lyricsAlign.setup', { percent }) : t('tasks.lyricsAlign.setupInstalling'))
            : job.status === 'queued' ? t('tasks.lyricsAlign.queued')
            : job.stage === 'listening' ? t('tasks.lyricsAlign.listening', { percent })
            : job.stage === 'aligning' ? t('tasks.lyricsAlign.aligning', { percent }) : t('tasks.lyricsAlign.loading');
        const name = job.find === 'sync' ? k('findSyncTitle') : job.find === 'only' ? k('findOnlyTitle') : job.mode === 'fix' ? k('refineTitle') : k('autoSyncTitle');
        body = (
            <div data-testid="smart-lyrics-running" style={{ background: 'var(--n-232323)', border: '1px solid var(--n-2f2f2f)', borderRadius: '8px', padding: '10px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                    <span style={{ fontWeight: 600 }}>{name}</span>
                    {job.find !== 'only' && <AiBadge />}
                    <span style={{ marginLeft: 'auto', color: 'var(--warning-text)', fontSize: '12px', textAlign: 'right' }}>{status}</span>
                </div>
                <div style={{ height: '3px', background: 'var(--n-333333)', borderRadius: '2px', overflow: 'hidden', marginTop: '8px' }}>
                    <div style={{ width: `${job.status === 'running' || job.status === 'setup' ? percent : 0}%`, height: '100%', background: 'var(--accent-color)', transition: 'width 0.3s ease' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', gap: '8px' }}>
                    <span style={{ fontSize: '12px', color: 'var(--n-888888)' }}>{k('runningNote')}</span>
                    <button type="button" onClick={() => onCancelJob(job.id)} style={{ background: 'none', border: 'none', color: 'var(--danger-text)', cursor: 'pointer', fontSize: '12px' }}>{t('common.cancel')}</button>
                </div>
            </div>
        );
    } else if (song.type === '伴奏') {
        // Instrumentals have no vocals to align: lyrics search (a synced result keeps its timing) and the manual tools.
        body = (
            <>
                <Step title={k('stepInstrumental')} note={k('noteInstrumental')} />
                <button type="button" data-testid="smart-lyrics-find" disabled={finding} onClick={onFindLyrics} style={{ ...primaryButton, borderRadius: '6px', alignSelf: 'flex-start', opacity: finding ? 0.6 : 1 }}>
                    {finding ? k('finding') : k('findLyrics')}
                </button>
                {timed && manual}
            </>
        );
    } else if (song.audio_status === 'streaming') {
        body = (
            <>
                <Step title={k('stepStreaming')} note={k('noteStreaming')} />
                {timed && manual}
            </>
        );
    } else {
        const run = (mode: LyricsAlignMode, find?: 'sync') => onRun(mode, { quality, ...(find ? { find } : {}) });
        const hasLyrics = sungCount > 0;
        const findSync = (recommended: boolean) => (
            <Card key="findSync" testid="smart-lyrics-find-sync" recommended={recommended} ai title={k('findSyncTitle')} desc={k('findSyncDescription')}
                note={hasLyrics ? k('replacesLyrics') : undefined} onClick={() => run('auto', 'sync')} />
        );
        const findOnly = (
            <Card key="findOnly" testid="smart-lyrics-find" disabled={finding} title={finding ? k('finding') : k('findOnlyTitle')} desc={k('findOnlyDescription')} onClick={onFindLyrics} />
        );
        const autoSync = (recommended: boolean) => (
            <Card key="auto" testid="smart-lyrics-auto" recommended={recommended} ai title={k('autoSyncTitle')} desc={k('autoSyncDescription')} onClick={() => run('auto')} />
        );
        const refine = (recommended: boolean) => (
            <Card key="refine" testid="smart-lyrics-refine" recommended={recommended} ai disabled={timedSungCount < 2} title={k('refineTitle')}
                desc={timedSungCount < 2 ? t('lyrics.editor.smartAlign.needsTwoTimed') : k('refineDescription')} onClick={() => run('fix')} />
        );
        // Suggested first: no lyrics → find & sync; text only or under half timed → sync every line; else refine.
        let cards: React.ReactNode[];
        if (!hasLyrics) cards = [findSync(true), findOnly];
        else if (timedSungCount === 0) cards = [autoSync(true), findSync(false), findOnly];
        else if (timedSungCount * 2 < sungCount || timedSungCount < 2) cards = [autoSync(true), refine(false), findSync(false), manual];
        else cards = [refine(true), autoSync(false), findSync(false), manual];
        const separating = song.audio_status === 'separating' || song.audio_status === 'separation_pending';
        body = (
            <>
                {song.type === '原曲' && song.audio_status !== 'separated' && (separating
                    ? <div style={{ fontSize: '12px', color: 'var(--n-b3b3b3)', padding: '0 2px 2px' }}>{k('noteSeparating')}</div>
                    : <QualityLine quality={quality} onChange={setQuality} defaultQuality={defaultQuality} />)}
                {dirty && hasLyrics && <div style={{ fontSize: '12px', color: 'var(--warning-text)', padding: '0 2px' }}>{k('savedFirst')}</div>}
                {cards}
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
                color: 'var(--n-eeeeee)',
                pointerEvents: 'auto',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
                <img src={SmartAlignIcon} alt="" data-testid="smart-lyrics-title-icon" style={{ width: '18px', height: '18px', flexShrink: 0 }} />
                <span style={{ fontWeight: 700, fontSize: '14px' }}>{k('label')}</span>
                <BetaBadge />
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
