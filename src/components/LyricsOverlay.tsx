import React, { useEffect, useMemo, useRef, useState } from 'react';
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

const formatLineBadgeTime = (seconds: number): string => {
    const clamped = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(clamped / 60).toString().padStart(2, '0');
    const secs = (clamped % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
};

const LyricLine = React.memo(({
    line,
    enriched,
    isActive,
    isPast,
    styleConfig,
    furiganaEnabled,
    romajiEnabled,
    isInteractive,
    showSeekBadge,
    onLineClick
}: {
    line: EditableLyricLine;
    enriched?: EnrichedLyricLine | null;
    isActive: boolean;
    isPast: boolean;
    styleConfig: LyricStyleConfig;
    furiganaEnabled?: boolean;
    romajiEnabled?: boolean;
    isInteractive?: boolean;
    showSeekBadge?: boolean;
    onLineClick?: (time: number) => void;
}) => {
    const [isHovered, setIsHovered] = useState(false);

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

    const activeAccent = isActive ? styleConfig.activeColor : styleConfig.inactiveColor;
    const resolvedColor = isActive
        ? styleConfig.activeColor
        : isHovered
            ? `color-mix(in srgb, ${styleConfig.inactiveColor} 80%, #ffffff 20%)`
            : isPast
                ? '#444'
                : styleConfig.inactiveColor;

    const resolvedOpacity = isActive ? 1 : isHovered ? 0.95 : isPast ? 0.4 : 0.6;
    const hoverBorderColor = isHovered
        ? `color-mix(in srgb, ${activeAccent} 34%, rgba(255, 255, 255, 0.16))`
        : 'transparent';

    return (
        <div
            onMouseEnter={() => {
                if (isInteractive) setIsHovered(true);
            }}
            onMouseLeave={() => {
                if (isHovered) setIsHovered(false);
            }}
            onClick={() => {
                if (line.timeSeconds !== null && onLineClick) {
                    onLineClick(line.timeSeconds);
                }
            }}
            style={{
                position: 'relative',
                display: 'inline-block',
                maxWidth: '100%',
                fontSize: isActive ? `${styleConfig.fontSize * 1.25}px` : `${styleConfig.fontSize}px`,
                fontWeight: isActive ? 800 : 500,
                color: resolvedColor,
                textAlign: 'center',
                padding: '6px 18px',
                borderRadius: '10px',
                border: `1px solid ${hoverBorderColor}`,
                backgroundColor: isHovered ? 'rgba(255, 255, 255, 0.06)' : 'transparent',
                marginBottom: '18px',
                transition: 'all 0.22s ease-out',
                transform: isActive ? 'scale(1.05)' : 'scale(1)',
                opacity: resolvedOpacity,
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
            {showSeekBadge && isHovered && line.timeSeconds !== null && (
                <div
                    aria-hidden="true"
                    style={{
                        position: 'absolute',
                        right: 'calc(100% + 10px)',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '3px 9px',
                        borderRadius: '999px',
                        backgroundColor: 'rgba(18, 18, 18, 0.9)',
                        border: '1px solid rgba(255, 255, 255, 0.24)',
                        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.45)',
                        color: 'var(--n-ffffff)',
                        fontSize: '12px',
                        fontWeight: 700,
                        fontFamily: 'monospace',
                        lineHeight: 1.2,
                        whiteSpace: 'nowrap',
                        pointerEvents: 'none',
                        WebkitTextStroke: '0',
                        textShadow: 'none',
                    }}
                >
                    <svg width="9" height="9" viewBox="0 0 12 12" fill="#ffffff" aria-hidden="true">
                        <polygon points="2,1 11,6 2,11" />
                    </svg>
                    <span>{formatLineBadgeTime(line.timeSeconds)}</span>
                </div>
            )}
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
        prev.isInteractive === next.isInteractive &&
        prev.showSeekBadge === next.showSeekBadge &&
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
            color: active ? 'var(--n-000000)' : 'var(--n-ffffff)',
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
    const [displacedDirection, setDisplacedDirection] = React.useState<'up' | 'down' | null>(null);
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

    const centerLineInContainer = (container: HTMLDivElement, line: HTMLDivElement, behavior: ScrollBehavior) => {
        const containerRect = container.getBoundingClientRect();
        const lineRect = line.getBoundingClientRect();
        const containerCenter = containerRect.top + (containerRect.height / 2);
        const lineCenter = lineRect.top + (lineRect.height / 2);
        const scrollDelta = lineCenter - containerCenter;
        if (behavior === 'auto' || Math.abs(scrollDelta) > 5) {
            container.scrollTo({
                top: Math.max(0, container.scrollTop + scrollDelta),
                behavior,
            });
        }
    };

    const computeDisplacedDirection = React.useCallback((): 'up' | 'down' | null => {
        const container = containerRef.current;
        if (!container || status !== 'synced') return null;
        const targetLine = activeLineRef.current ?? (currentIdx < 0 ? firstLineRef.current : null);
        if (!targetLine) return null;
        const containerRect = container.getBoundingClientRect();
        const lineRect = targetLine.getBoundingClientRect();
        const scrollDelta = (lineRect.top + (lineRect.height / 2)) - (containerRect.top + (containerRect.height / 2));
        const threshold = Math.max(100, containerRect.height * 0.25);
        if (Math.abs(scrollDelta) <= threshold) return null;
        return scrollDelta < 0 ? 'up' : 'down';
    }, [currentIdx, status]);

    const scrollToActiveLine = React.useCallback((behavior: ScrollBehavior = 'smooth') => {
        const container = containerRef.current;
        if (!container || status !== 'synced') return;
        const targetLine = activeLineRef.current ?? (currentIdx < 0 ? firstLineRef.current : null);
        if (targetLine) {
            centerLineInContainer(container, targetLine, behavior);
        } else {
            container.scrollTo({ top: 0, behavior });
        }
    }, [currentIdx, status]);

    useEffect(() => {
        return () => {
            if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
        };
    }, []);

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
        setDisplacedDirection(computeDisplacedDirection());
        if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
        scrollTimeout.current = setTimeout(() => {
            isUserScrolling.current = false;
            setDisplacedDirection(null);
            scrollToActiveLine('smooth');
        }, 3000); // Resume auto-scroll after 3 seconds of no scrolling
    };

    const handleSyncedScroll = () => {
        if (isUserScrolling.current) {
            setDisplacedDirection(computeDisplacedDirection());
        }
    };

    const handleReturnToCurrentLine = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
        isUserScrolling.current = false;
        setDisplacedDirection(null);
        scrollToActiveLine('smooth');
    };

    // Reset scroll when new song lyrics load or status changes
    useEffect(() => {
        if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
        isUserScrolling.current = false;
        setDisplacedDirection(null);

        if (!containerRef.current) return;

        if (status === 'synced') {
            const container = containerRef.current;
            if (firstLineRef.current) {
                centerLineInContainer(container, firstLineRef.current, 'auto');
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
        if (status !== 'synced' || !containerRef.current) return;

        if (isUserScrolling.current) {
            setDisplacedDirection(computeDisplacedDirection());
            return;
        }

        const container = containerRef.current;
        if (currentIdx < 0) {
            if (firstLineRef.current) {
                centerLineInContainer(container, firstLineRef.current, 'auto');
            } else {
                container.scrollTop = 0;
            }
        } else if (activeLineRef.current) {
            centerLineInContainer(container, activeLineRef.current, 'smooth');
        }
    }, [currentIdx, lines, status, fontSize, enrichedLines, furiganaEnabled, romajiEnabled, computeDisplacedDirection]);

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
                    color: 'var(--n-aaaaaa)',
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

            {showControls && status === 'synced' && displacedDirection !== null && (
                <button
                    type="button"
                    onClick={handleReturnToCurrentLine}
                    style={{
                        position: 'absolute',
                        bottom: '18px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        zIndex: 30,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '7px 14px',
                        borderRadius: '999px',
                        border: '1px solid rgba(255, 255, 255, 0.22)',
                        backgroundColor: 'rgba(18, 18, 22, 0.82)',
                        backdropFilter: 'blur(8px)',
                        color: 'var(--n-ffffff)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
                        cursor: 'pointer',
                        pointerEvents: 'auto',
                        WebkitAppRegion: 'no-drag',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease',
                    } as React.CSSProperties}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(32, 32, 38, 0.92)';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.38)';
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(18, 18, 22, 0.82)';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                    }}
                >
                    <span aria-hidden="true">{displacedDirection === 'up' ? '↑' : '↓'}</span>
                    <span>{t('lyrics.stream.returnToCurrentLine', { defaultValue: '回到目前歌詞' })}</span>
                </button>
            )}

            <div
                ref={containerRef}
                onScroll={status === 'text_only' ? (e) => handleTextOnlyScroll(e.currentTarget) : (status === 'synced' ? handleSyncedScroll : undefined)}
                onWheel={status === 'synced' ? handleUserScroll : undefined}
                onTouchMove={status === 'synced' ? handleUserScroll : undefined}
                onPointerDown={status === 'synced' ? handleUserScroll : undefined}
                style={{
                    height: '100%',
                    overflowY: 'auto',
                    padding: status === 'synced' ? '0 84px' : '0 32px',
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
                                isInteractive={Boolean(showControls)}
                                showSeekBadge={Boolean(showControls && status === 'synced' && line.timeSeconds !== null && onLineClick)}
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
