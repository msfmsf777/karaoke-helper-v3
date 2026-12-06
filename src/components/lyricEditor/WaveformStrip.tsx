import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { computePeaks, decodeMono16k } from '../../audio/waveformPeaks';
import { toFileUrl } from '../../audio/useTrimAuditionPlayer';
import { getOriginalSongFilePath, getSeparatedSongPaths, getSongFilePath } from '../../library/songLibrary';
import type { EditableLyricLine } from '../../library/lyrics';

interface WaveformStripProps {
    songId: string;
    /** Song trim: line times count from trimStart; audio after trimEnd is not shown. */
    trimStart: number;
    trimEnd?: number;
    currentTime: number;
    lines: EditableLyricLine[];
    focusIndex: number;
    onSeek: (time: number) => void;
    /** Called once when a marker drag ends (one undo step). */
    onSetLineTime: (index: number, time: number) => void;
    /** Tap mode with an untimed tap target: that line is shown at the playhead, in the tap-target yellow. */
    tapPreview?: { index: number; text: string; color: string } | null;
}

const WINDOW_SECONDS = 6; // shown on each side of the playhead
const HEIGHT = 64;
const MARKER_HIT_PX = 6;
const PEAKS_PER_SECOND = 100;
const LABEL_TEXT_MAX_CHARS = 14; // lyric shown after a marker's number, trimmed with …
const TAP_PREVIEW_MAX_CHARS = 28;

const trimText = (text: string, max: number) => {
    const chars = Array.from(text.trim());
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

type Waveform = { peaks: number[]; secondsPerPeak: number } | 'loading' | 'unavailable';

/** Vocal stem when the song is separated, otherwise the full mix. */
async function resolveAudioUrl(songId: string): Promise<string | null> {
    const separated = await getSeparatedSongPaths(songId).catch(() => null);
    const filePath = separated?.vocal || await getOriginalSongFilePath(songId) || await getSongFilePath(songId);
    return filePath ? toFileUrl(filePath) : null;
}

/**
 * Waveform around the playhead (±6 s) with a marker at each line start, labelled with its number and the start of its
 * lyric (hover shows the whole line). Click to seek; drag a marker to move that line's time.
 */
const WaveformStrip: React.FC<WaveformStripProps> = ({ songId, trimStart, trimEnd, currentTime, lines, focusIndex, onSeek, onSetLineTime, tapPreview }) => {
    const { t } = useTranslation();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [width, setWidth] = useState(0);
    const [wave, setWave] = useState<Waveform>('loading');
    const [drag, setDrag] = useState<{ index: number; time: number; moved: boolean } | null>(null);
    // Marker labels drawn in the last frame, for the tooltip with the full lyric.
    const labelBoxesRef = useRef<{ index: number; x0: number; x1: number }[]>([]);
    const [hoverLabel, setHoverLabel] = useState<number | null>(null);

    useEffect(() => {
        let cancelled = false;
        setWave('loading');
        void (async () => {
            try {
                const url = await resolveAudioUrl(songId);
                if (!url) throw new Error('no audio file');
                const samples = await decodeMono16k(url);
                const seconds = samples.length / 16000;
                const count = Math.max(1, Math.round(seconds * PEAKS_PER_SECOND));
                if (!cancelled) setWave({ peaks: computePeaks(samples, count, 2), secondsPerPeak: seconds / count });
            } catch (err) {
                console.warn('[WaveformStrip] Waveform unavailable', songId, err);
                if (!cancelled) setWave('unavailable');
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [songId]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const observer = new ResizeObserver(() => setWidth(canvas.clientWidth));
        observer.observe(canvas);
        return () => observer.disconnect();
    }, []);

    const viewStart = currentTime - WINDOW_SECONDS;
    const pxPerSecond = width / (2 * WINDOW_SECONDS);
    const toX = (time: number) => (time - viewStart) * pxPerSecond;
    const toTime = (x: number) => Math.max(0, viewStart + x / pxPerSecond);
    const markers = lines
        .map((line, index) => ({ index, time: drag?.index === index ? drag.time : line.timeSeconds }))
        .filter((m): m is { index: number; time: number } => m.time !== null && m.time >= viewStart - 1 && m.time <= viewStart + 2 * WINDOW_SECONDS + 1);

    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx || width === 0) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(HEIGHT * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, HEIGHT);
        const mid = HEIGHT / 2 + 6;

        const accent = getComputedStyle(canvas).getPropertyValue('--accent-color').trim() || '#1db954';
        if (typeof wave === 'object') {
            const fileEnd = trimEnd ?? Infinity;
            for (let x = 0; x < width; x += 3) {
                const t0 = toTime(x);
                const t1 = toTime(x + 3);
                const f0 = t0 + trimStart;
                const f1 = Math.min(t1 + trimStart, fileEnd);
                if (viewStart + x / pxPerSecond < 0 || f0 >= fileEnd) continue;
                let peak = 0;
                for (let i = Math.floor(f0 / wave.secondsPerPeak); i < Math.ceil(f1 / wave.secondsPerPeak) && i < wave.peaks.length; i++) {
                    if (wave.peaks[i] > peak) peak = wave.peaks[i];
                }
                const h = Math.max(1, peak * (HEIGHT - 20));
                // Played part in the accent colour, the rest grey.
                ctx.fillStyle = x < width / 2 ? accent : '#4a4a4a';
                ctx.globalAlpha = x < width / 2 ? 0.6 : 1;
                ctx.fillRect(x, mid - h / 2, 2, h);
                ctx.globalAlpha = 1;
            }
        }

        // Line markers with their number and the start of their lyric; a label stops before the next marker.
        const sorted = [...markers].sort((a, b) => a.time - b.time);
        const boxes: { index: number; x0: number; x1: number }[] = [];
        sorted.forEach((m, i) => {
            const x = Math.round(toX(m.time)) + 0.5;
            const nextX = i + 1 < sorted.length ? toX(sorted[i + 1].time) - 3 : width;
            const focused = m.index === focusIndex || drag?.index === m.index;
            ctx.strokeStyle = focused ? accent : 'rgba(255, 255, 255, 0.45)';
            ctx.lineWidth = focused ? 2 : 1;
            ctx.beginPath();
            ctx.moveTo(x, 12);
            ctx.lineTo(x, HEIGHT);
            ctx.stroke();
            const label = String(m.index + 1);
            ctx.font = '600 10px monospace';
            const w = ctx.measureText(label).width + 8;
            ctx.fillStyle = focused ? accent : '#2e2e2e';
            ctx.fillRect(x - 0.5, 0, w, 13);
            ctx.fillStyle = focused ? '#0b0b0b' : '#ddd';
            ctx.fillText(label, x + 3.5, 10);
            const text = trimText(lines[m.index]?.text ?? '', LABEL_TEXT_MAX_CHARS);
            const room = nextX - (x + w + 3);
            if (text && room > 12) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(x + w, 0, nextX - (x + w), 13);
                ctx.clip();
                ctx.font = '500 10px sans-serif';
                ctx.fillStyle = focused ? '#fff' : '#9a9a9a';
                ctx.fillText(text, x + w + 3, 10);
                ctx.restore();
            }
            boxes.push({ index: m.index, x0: x, x1: Math.max(x + w, Math.min(nextX, x + w + 3 + ctx.measureText(text).width)) });
        });
        labelBoxesRef.current = boxes;

        // Tap mode, untimed tap target: show which line the next tap sets, at the playhead.
        if (tapPreview) {
            ctx.font = '600 10px sans-serif';
            const text = `${tapPreview.index + 1}  ${trimText(tapPreview.text, TAP_PREVIEW_MAX_CHARS)}`;
            const w = ctx.measureText(text).width + 10;
            const x = Math.min(Math.round(width / 2) + 4, width - w);
            ctx.fillStyle = 'rgba(16, 16, 16, 0.9)';
            ctx.fillRect(x, 16, w, 15);
            ctx.strokeStyle = tapPreview.color;
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, 16.5, w - 1, 14);
            ctx.fillStyle = tapPreview.color;
            ctx.fillText(text, x + 5, 27);
        }

        // Playhead.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(width / 2) - 1, 0, 2, HEIGHT);
    });

    const markerAt = (x: number) => {
        let best: { index: number; dist: number } | null = null;
        for (const m of markers) {
            const dist = Math.abs(toX(m.time) - x);
            if (dist <= MARKER_HIT_PX && (!best || dist < best.dist)) best = { index: m.index, dist };
        }
        return best?.index ?? null;
    };
    const localX = (e: React.PointerEvent) => e.clientX - e.currentTarget.getBoundingClientRect().left;
    const labelAt = (x: number, y: number) => (y <= 14 ? labelBoxesRef.current.find((b) => x >= b.x0 && x <= b.x1)?.index ?? null : null);
    const hoverText = hoverLabel !== null ? lines[hoverLabel]?.text : '';

    return (
        <div
            data-testid="waveform-strip"
            title={hoverText ? `${hoverLabel! + 1}  ${hoverText}` : t('lyrics.editor.waveform.hint')}
            style={{ position: 'relative', height: `${HEIGHT}px`, flexShrink: 0, background: '#101010', border: '1px solid #1f1f1f', borderRadius: '10px', overflow: 'hidden' }}
        >
            <canvas
                ref={canvasRef}
                style={{ width: '100%', height: '100%', display: 'block', cursor: drag ? 'ew-resize' : 'pointer' }}
                onPointerDown={(e) => {
                    const index = markerAt(localX(e));
                    if (index === null) {
                        onSeek(toTime(localX(e)));
                        return;
                    }
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({ index, time: lines[index].timeSeconds ?? 0, moved: false });
                }}
                onPointerMove={(e) => {
                    const label = labelAt(localX(e), e.clientY - e.currentTarget.getBoundingClientRect().top);
                    if (label !== hoverLabel) setHoverLabel(label);
                    if (drag) {
                        setDrag({ ...drag, time: toTime(localX(e)), moved: true });
                        return;
                    }
                    e.currentTarget.style.cursor = markerAt(localX(e)) === null ? 'pointer' : 'ew-resize';
                }}
                onPointerLeave={() => setHoverLabel(null)}
                onPointerUp={() => {
                    if (drag?.moved) onSetLineTime(drag.index, Math.round(drag.time * 100) / 100);
                    setDrag(null);
                }}
            />
            {typeof wave !== 'object' && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#666', fontSize: '12px', pointerEvents: 'none' }}>
                    {wave === 'loading' ? t('lyrics.editor.waveform.loading') : t('lyrics.editor.waveform.unavailable')}
                </div>
            )}
        </div>
    );
};

export default WaveformStrip;
