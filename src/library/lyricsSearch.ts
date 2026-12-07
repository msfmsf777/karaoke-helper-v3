import type { LrcLibGet } from './lyricsQuery';

export type { LrcLibTrack } from './lyricsQuery';

const RATE_LIMIT_MAX_WAIT_MS = 5000;

/**
 * GET from the LRCLIB API. Resolves null for "not found" and on errors (logged), so a failed step only skips that
 * step. A 429 is retried once after the server's Retry-After (capped), with a little jitter.
 */
export const lrclibGet: LrcLibGet = async (pathAndQuery) => {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const res = await fetch(`https://lrclib.net${pathAndQuery}`, {
                headers: {
                    'User-Agent': 'KHelperLive/1.0 (https://github.com/msfmsf777/karaoke-helper-v3)'
                }
            });
            if (res.status === 429 && attempt === 0) {
                const wait = Math.min(RATE_LIMIT_MAX_WAIT_MS, (Number(res.headers.get('retry-after')) || 1) * 1000);
                await new Promise((r) => setTimeout(r, wait + Math.random() * 300));
                continue;
            }
            if (res.status === 404) return null;
            if (!res.ok) {
                console.warn('[LyricsSearch] Request failed', res.status, res.statusText);
                return null;
            }
            return await res.json();
        } catch (err) {
            console.error('[LyricsSearch] Error fetching lyrics', err);
            return null;
        }
    }
    return null;
};
