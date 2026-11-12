import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { EditableLyricLine } from '../library/lyrics';
import { SongMeta, EnrichedLyricLine } from '../../shared/songTypes';
import type { AlignedEnrichedLyricLine } from '../../shared/lyrics';
import { detectLyricLanguage } from '../../shared/lyricsLanguage';
import {
    createTextOnlyLyricScrollAnchor,
    type LyricLineLayout,
    type TextOnlyLyricScrollPayload,
} from '../../shared/lyricsScrollSync';
import { LyricStyleConfig, DEFAULT_LYRIC_STYLES } from '../contexts/UserDataContext';

interface LyricsOverlayProps {
    status: SongMeta['lyrics_status'];
    lines: EditableLyricLine[];
    currentTime: number;
    className?: string;
    onLineClick?: (time: number) => void;
    styleConfig?: LyricStyleConfig;
    enrichedLines?: AlignedEnrichedLyricLine[] | null;
    furiganaEnabled?: boolean;
    romajiEnabled?: boolean;
    onToggleFurigana?: () => void;
    onToggleRomaji?: () => void;
    onScrollChange?: (payload: TextOnlyLyricScrollPayload) => void;
    externalScrollTop?: number | null;
    showControls?: boolean;
}

const LyricLine = React.memo(({
    line,
    enriched,
    isActive,
    isPast,
    styleConfig,
    furiganaEnabled,
    romajiEnabled,
    onLineClick
}: {
    line: EditableLyricLine;
    enriched?: EnrichedLyricLine | null;
    isActive: boolean;
    isPast: boolean;
    styleConfig: LyricStyleConfig;
    furiganaEnabled?: boolean;
    romajiEnabled?: boolean;
    onLineClick?: (time: number) => void;
}) => {
    let mainContent: React.ReactNode = line.text;

    if (furiganaEnabled && enriched) {
        mainContent = enriched.ruby.map((seg, i) => {
            if (seg.furigana) {
                return (
                    <ruby key={i} style={{ rubyPosition: 'over' }}>
                        {seg.surface}
                        <rt style={{
                            fontSize: '0.5em',
                            color: 'inherit',
                            opacity: 0.9,
                            userSelect: 'none',
                            paddingBottom: '3px'
                        }}>{seg.furigana}</rt>
                    </ruby>
                );
            }
            return <span key={i}>{seg.surface}</span>;
        });
    }

    return (
        <div
            onClick={() => {
                if (line.timeSeconds !== null && onLineClick) {
                    onLineClick(line.timeSeconds);
                }
            }}
            style={{
                fontSize: isActive ? `${styleConfig.fontSize * 1.25}px` : `${styleConfig.fontSize}px`,
                fontWeight: isActive ? 800 : 500,
                color: isActive ? styleConfig.activeColor : isPast ? '#444' : styleConfig.inactiveColor,
                textAlign: 'center',
                marginBottom: '24px',
                transition: 'all 0.3s ease-out',
                transform: isActive ? 'scale(1.05)' : 'scale(1)',
                opacity: isActive ? 1 : isPast ? 0.4 : 0.6,
                textShadow: isActive
                    ? `0 0 20px ${styleConfig.activeGlowColor}`
                    : styleConfig.strokeWidth > 0
                        ? `-${styleConfig.strokeWidth}px -${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}, 
                           ${styleConfig.strokeWidth}px -${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}, 
                           -${styleConfig.strokeWidth}px ${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}, 
                           ${styleConfig.strokeWidth}px ${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}`
                        : 'none',
                WebkitTextStroke: isActive && styleConfig.strokeWidth > 0 ? `${styleConfig.strokeWidth}px ${styleConfig.strokeColor}` : 'none',
                cursor: onLineClick ? 'pointer' : 'default',
                flexShrink: 0,
            }}
        >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div style={{ lineHeight: furiganaEnabled ? 1.5 : 1.2 }}>
                    {mainContent}
                </div>
                {romajiEnabled && enriched && (
                    <div style={{
                        fontSize: '0.5em',
                        marginTop: '4px',
                        opacity: 0.8,
                        fontWeight: 'normal',
                        lineHeight: 1.2
                    }}>
                        {enriched.romaji}
                    </div>
                )}
            </div>
        </div>
    );
}, (prev, next) => {
    return (
        prev.line === next.line &&
        prev.enriched === next.enriched &&
        prev.isActive === next.isActive &&
        prev.isPast === next.isPast &&
        prev.styleConfig === next.styleConfig &&
        prev.furiganaEnabled === next.furiganaEnabled &&
        prev.romajiEnabled === next.romajiEnabled &&
        prev.onLineClick === next.onLineClick
    );
});

const JapaneseToggleButton = React.memo(({
    label,
    title,
    active,
    onToggle
}: {
    label: string;
    title?: string;
    active?: boolean;
    onToggle?: () => void;
}) => (
    <button
        type="button"
        title={title}
        aria-label={title || label}
        onPointerDown={(event) => {
            event.stopPropagation();
        }}
        onClick={(event) => {
            event.stopPropagation();
            onToggle?.();
        }}
        disabled={!onToggle}
        style={{
            width: '24px',
            height: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: active ? 'var(--accent-color, #00e5ff)' : 'rgba(255,255,255,0.1)',
            color: active ? '#000' : '#fff',
            borderRadius: '4px',
            fontSize: '12px',
            cursor: onToggle ? 'pointer' : 'default',
            fontWeight: 'bold',
            transition: 'all 0.2s',
            border: '1px solid rgba(255,255,255,0.1)',
            opacity: onToggle ? 1 : 0.7,
            padding: 0,
            lineHeight: 1,
            WebkitAppRegion: 'no-drag',
        } as React.CSSProperties}
    >
        {label}
    </button>
));

const LyricsOverlay: React.FC<LyricsOverlayProps> = ({
    status,
    lines,
    currentTime,
    className,
    onLineClick,
    styleConfig = DEFAULT_LYRIC_STYLES,
    enrichedLines,
    furiganaEnabled,
    romajiEnabled,
    onToggleFurigana,
    onToggleRomaji,
    onScrollChange,
    externalScrollTop,
    showControls = false
}) => {
    const { t } = useTranslation();
    const activeLineRef = useRef<HTMLDivElement | null>(null);
    const firstLineRef = useRef<HTMLDivElement | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const isUserScrolling = useRef(false);
    const scrollTimeout = useRef<NodeJS.Timeout | null>(null);
    const fontSize = styleConfig.fontSize;

    const detectedLang = useMemo(() => {
        const fullText = lines.map(l => l.text).join('\n');
        return detectLyricLanguage(fullText);
    }, [lines]);

    // Find current line index
    let currentIdx = -1;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].timeSeconds !== null && lines[i].timeSeconds! <= currentTime) {
            currentIdx = i;
        } else if (lines[i].timeSeconds !== null && lines[i].timeSeconds! > currentTime) {
            break;
        }
    }

    const getTextOnlyLineLayouts = (container: HTMLElement): LyricLineLayout[] => {
        const containerRect = container.getBoundingClientRect();
        return Array.from(container.querySelectorAll<HTMLElement>('[data-lyric-line-index]'))
            .map((element) => {
                const index = Number(element.dataset.lyricLineIndex);
                const rect = element.getBoundingClientRect();
                if (!Number.isInteger(index) || rect.height <= 0) return null;
                return {
                    index,
                    top: container.scrollTop + rect.top - containerRect.top,
                    height: rect.height,
                };
            })
            .filter((layout): layout is LyricLineLayout => layout !== null);
    };

    const handleTextOnlyScroll = (container: HTMLElement) => {
        const anchor = createTextOnlyLyricScrollAnchor({
            lineLayouts: getTextOnlyLineLayouts(container),
            scrollTop: container.scrollTop,
            viewportHeight: container.clientHeight,
        });

        onScrollChange?.({
            scrollTop: container.scrollTop,
            ...(anchor ?? {}),
        });
    };

    // Handle user scroll interactions
    const handleUserScroll = () => {
        isUserScrolling.current = true;
        if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
        scrollTimeout.current = setTimeout(() => {
            isUserScrolling.current = false;
        }, 3000); // Resume auto-scroll after 3 seconds of no scrolling
    };

    // Reset scroll when new song lyrics load or status changes
    useEffect(() => {
        if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
        isUserScrolling.current = false;

        if (!containerRef.current) return;

        if (status === 'synced') {
            const container = containerRef.current;
            if (firstLineRef.current) {
                const line = firstLineRef.current;
                const containerRect = container.getBoundingClientRect();
                const lineRect = line.getBoundingClientRect();
                const lineCenterInContainer = (lineRect.top - containerRect.top) + (lineRect.height / 2);
                const scrollDelta = lineCenterInContainer - (container.clientHeight / 2);
                container.scrollTo({
                    top: Math.max(0, container.scrollTop + scrollDelta),
                    behavior: 'auto'
                });
            } else {
                container.scrollTop = 0;
            }
        } else {
            containerRef.current.scrollTop = 0;
            if (status === 'text_only') {
                onScrollChange?.({ scrollTop: 0, anchorLineIndex: 0, anchorRatio: 0 });
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lines, status]);

    // Auto-scroll for synced lyrics
    useEffect(() => {
        if (status === 'synced' && containerRef.current && !isUserScrolling.current) {
            const container = containerRef.current;
            if (currentIdx < 0) {
                if (firstLineRef.current) {
                    const line = firstLineRef.current;
                    const containerRect = container.getBoundingClientRect();
                    const lineRect = line.getBoundingClientRect();
                    const lineCenterInContainer = (lineRect.top - containerRect.top) + (lineRect.height / 2);
                    const scrollDelta = lineCenterInContainer - (container.clientHeight / 2);
                    container.scrollTo({
                        top: Math.max(0, container.scrollTop + scrollDelta),
                        behavior: 'auto'
                    });
                } else {
                    container.scrollTop = 0;
                }
            } else if (activeLineRef.current) {
                const activeLine = activeLineRef.current;
                const containerRect = container.getBoundingClientRect();
                const activeLineRect = activeLine.getBoundingClientRect();

                // Calculate the center of the container relative to the viewport
                const containerCenter = containerRect.top + (containerRect.height / 2);
                // Calculate the center of the active line relative to the viewport
                const activeLineCenter = activeLineRect.top + (activeLineRect.height / 2);

                // The distance we need to scroll is the difference between the line center and the container center
                const scrollDelta = activeLineCenter - containerCenter;

                if (Math.abs(scrollDelta) > 5) { // Only scroll if difference is significant to avoid jitter
                    container.scrollTo({
                        top: container.scrollTop + scrollDelta,
                        behavior: 'smooth'
                    });
                }
            }
        }
    }, [currentIdx, lines, status, fontSize, enrichedLines, furiganaEnabled, romajiEnabled]);

    // External Scroll Sync (Text Only)
    useEffect(() => {
        if (status === 'text_only' && containerRef.current && externalScrollTop !== undefined && externalScrollTop !== null) {
            containerRef.current.scrollTop = externalScrollTop;
        }
    }, [externalScrollTop, status]);


    if (status === 'none') {
        return null;
    }

    const maskStyle = {
        maskImage: 'linear-gradient(to bottom, transparent 0%, black 15%, black 75%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 15%, black 75%, transparent 100%)',
    };

    // Render logic
    const content = (
        <div className={className} style={{ height: '100%', position: 'relative' }}>
            {/* Plain Text Badge */}
            {showControls && status === 'text_only' && (
                <div style={{
                    position: 'absolute',
                    top: '16px',
                    left: '16px',
                    padding: '4px 8px',
                    backgroundColor: 'rgba(0,0,0,0.6)',
                    borderRadius: '4px',
                    fontSize: '12px',
                    color: '#aaa',
                    pointerEvents: 'none',
                    border: '1px solid rgba(255,255,255,0.1)',
                    zIndex: 10
                }}>
                    {t('domain.lyricsStatus.text_only')}
                </div>
            )}

            {/* Furigana/Romaji/Pinyin Switches (Bottom Right) */}
            {showControls && enrichedLines && detectedLang !== 'none' && (
                <div style={{
                    position: 'absolute',
                    bottom: '16px',
                    right: '16px',
                    display: 'flex',
                    gap: '8px',
                    zIndex: 30,
                    pointerEvents: 'auto',
                    WebkitAppRegion: 'no-drag',
                } as React.CSSProperties}>
                    {detectedLang === 'ja' && (
                        <>
                            <JapaneseToggleButton
                                label="あ"
                                title={t('lyrics.ruby.furigana', { defaultValue: '振假名 (Furigana)' })}
                                active={furiganaEnabled}
                                onToggle={onToggleFurigana}
                            />
                            <JapaneseToggleButton
                                label="a"
                                title={t('lyrics.ruby.romaji', { defaultValue: '羅馬字 (Romaji)' })}
                                active={romajiEnabled}
                                onToggle={onToggleRomaji}
                            />
                        </>
                    )}
                    {detectedLang === 'zh' && (
                        <JapaneseToggleButton
                            label="拼"
                            title={t('lyrics.ruby.pinyin', { defaultValue: '拼音 (Pinyin)' })}
                            active={furiganaEnabled}
                            onToggle={onToggleFurigana}
                        />
                    )}
                    {detectedLang === 'ko' && (
                        <JapaneseToggleButton
                            label="a"
                            title={t('lyrics.ruby.koreanRomanization', { defaultValue: '韓語羅馬拼音 (Korean Romanization)' })}
                            active={romajiEnabled}
                            onToggle={onToggleRomaji}
                        />
                    )}
                </div>
            )}

            <div
                ref={containerRef}
                onScroll={status === 'text_only' ? (e) => handleTextOnlyScroll(e.currentTarget) : undefined}
                onWheel={status === 'synced' ? handleUserScroll : undefined}
                onTouchMove={status === 'synced' ? handleUserScroll : undefined}
                style={{
                    height: '100%',
                    overflowY: 'auto',
                    padding: '0 32px',
                    textAlign: status === 'text_only' ? 'center' : undefined,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: status === 'synced' ? 'center' : undefined,
                    scrollbarWidth: 'none',
                    msOverflowStyle: 'none',
                    fontSize: status === 'text_only' ? `${styleConfig.fontSize}px` : undefined,
                    lineHeight: status === 'text_only' ? 1.8 : undefined,
                    color: status === 'text_only' ? styleConfig.inactiveColor : undefined,
                    whiteSpace: status === 'text_only' ? 'pre-wrap' : undefined,
                    textShadow: status === 'text_only' && styleConfig.strokeWidth > 0 ?
                        `-${styleConfig.strokeWidth}px -${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}, 
                         ${styleConfig.strokeWidth}px -${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}, 
                         -${styleConfig.strokeWidth}px ${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}, 
                         ${styleConfig.strokeWidth}px ${styleConfig.strokeWidth}px 0 ${styleConfig.strokeColor}` : 'none',
                    ...maskStyle
                }}
            >
                <style>{`
                .${className}::-webkit-scrollbar {
                    display: none;
                }
            `}</style>
                <div style={{ height: '50vh', flexShrink: 0 }} />
                {lines.map((line, index) => {
                    const isCurrent = index === currentIdx;
                    return (
                        <div
                            key={line.id}
                            ref={(node) => {
                                if (index === 0) {
                                    firstLineRef.current = node;
                                }
                                if (isCurrent) {
                                    activeLineRef.current = node;
                                } else if (activeLineRef.current === node) {
                                    activeLineRef.current = null;
                                }
                            }}
                            data-lyric-line-index={index}
                            style={{ marginBottom: status === 'text_only' ? '16px' : undefined, flexShrink: 0 }}
                        >
                            <LyricLine
                                line={line}
                                enriched={enrichedLines?.[index]}
                                isActive={isCurrent}
                                isPast={index < currentIdx}
                                styleConfig={styleConfig}
                                furiganaEnabled={furiganaEnabled}
                                romajiEnabled={romajiEnabled}
                                onLineClick={onLineClick}
                            />
                        </div>
                    );
                })}
                <div style={{ height: '50vh', flexShrink: 0 }} />
            </div>
        </div>
    );

    return content;
};

export default LyricsOverlay;
