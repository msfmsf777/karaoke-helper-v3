// Lyrics auto-align (Smart Lyrics, Beta): shared types between the main process and the renderer.

export type LyricsAlignDevice = 'auto' | 'cpu';
export type LyricsAlignVariant = 'cpu' | 'gpu';

export type LyricsAlignSetupFailure = 'cancelled' | 'network' | 'verification' | 'packages' | 'disk-space' | 'permissions' | 'unknown';

export interface LyricsAlignSetupStatus {
    state: 'not-installed' | 'installing' | 'ready';
    /** Which model the install holds (or would download): int8 for CPU, fp32 for a GPU separation runtime. */
    variant: LyricsAlignVariant;
    /** Bytes on disk when installed, else the approximate download size. */
    bytes: number;
    /** Where the processing runs with the current setting and runtime. */
    device: 'gpu' | 'cpu';
    gpuName?: string;
}

export interface LyricsAlignSetupProgress {
    stage: 'downloading' | 'installing' | 'verifying' | 'done' | 'error';
    percent?: number;
    error?: LyricsAlignSetupFailure;
}

/** Per-line result label: trust ('strong'), worth a check ('approx'), or no usable time ('blank'). */
export type LyricsAlignLabel = 'strong' | 'approx' | 'blank';

export interface LyricsAlignLine {
    /** Seconds on the song's trim clock (what the LRC uses), or null for unsung lines. */
    start: number | null;
    end: number | null;
    label: LyricsAlignLabel | null;
}

/** lyrics_align.json, saved next to the song. Older builds ignore it. */
export interface LyricsAlignSidecar {
    version: 1;
    createdAt: string;
    /** Hash of the lyric lines the run used; a different hash means the result is out of date. */
    lyricsHash: string;
    lines: Array<LyricsAlignLine & { text: string }>;
    lyricsMatch: boolean;
    language: string;
    device: 'gpu' | 'cpu';
    /** Lines still to check in the editor ("≈" or "needs timing"), saved when the editor saves. */
    marks?: Array<{ index: number; text: string; kind: 'check' | 'needs' | 'suggest'; ai: number | null }>;
}

/** One-line summary kept in meta.json for the song list pill. Older builds ignore it. */
export interface LyricsAlignSummary {
    state: 'aligned' | 'review' | 'mismatch' | 'needs-lyrics';
    toCheck: number;
    updatedAt: string;
}

export type LyricsAlignMode = 'auto' | 'fix' | 'retime';

export interface LyricsAlignJob {
    id: string;
    songId: string;
    title: string;
    mode: LyricsAlignMode;
    status: 'queued' | 'waiting-separation' | 'setup' | 'running' | 'done' | 'failed' | 'cancelled';
    stage?: 'downloading' | 'installing' | 'verifying' | 'loading' | 'listening' | 'aligning';
    progress: number;
    device?: 'gpu' | 'cpu';
    /** When done: what the user should do next. */
    outcome?: 'written' | 'review' | 'mismatch' | 'needs-lyrics';
    toCheck?: number;
    error?: string;
    errorDetail?: string;
    createdAt: string;
    updatedAt: string;
    /** The user has opened or dismissed the finished job. */
    seen?: boolean;
}
