/** Line time as mm:ss.xx (hundredths), or --:--.-- when untimed. */
export function formatLineTime(seconds: number | null): string {
    if (seconds === null || Number.isNaN(seconds)) return '--:--.--';
    const centis = Math.round(Math.max(0, seconds) * 100);
    const mins = Math.floor(centis / 6000);
    const secs = Math.floor((centis % 6000) / 100);
    const hundredths = centis % 100;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

/**
 * Parse a typed line time. Digits only fill from the right as mm ss xx ("512" → 5.12 s, "1234" → 12.34 s,
 * "12345" → 1:23.45; "9000" → 90 s). "m:ss.xx" and plain seconds with a dot ("83.4") also work.
 * Returns seconds, or null when the text is not a time.
 */
export function parseTimeInput(input: string): number | null {
    const s = input.trim();
    if (/^\d+$/.test(s)) {
        const padded = s.padStart(5, '0');
        const centis = Number(padded.slice(-2));
        const secs = Number(padded.slice(-4, -2));
        const mins = Number(padded.slice(0, -4));
        return mins * 60 + secs + centis / 100;
    }
    const mmss = s.match(/^(\d+):(\d+(?:\.\d*)?)$/);
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
    if (/^\d*\.\d*$/.test(s) && s !== '.') return Number(s);
    return null;
}

/** Playback clock with milliseconds, mm:ss.mmm. */
export function formatPlayTime(seconds: number): string {
    const ms = Math.round(Math.max(0, seconds) * 1000);
    const mins = Math.floor(ms / 60000);
    const secs = Math.floor((ms % 60000) / 1000);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
