// Lyrics auto-align (Smart Lyrics, Beta): a persisted queue that runs one alignment at a time in the background.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { app } from 'electron';
import type { FoundLyrics, LyricsAlignJob, LyricsAlignMode, LyricsAlignOptions, LyricsAlignSidecar, LyricsAlignSummary } from '../shared/lyricsAlignTypes';
import {
    categorizeAnalyticsFailure,
    durationBucketFromMilliseconds,
    type AnalyticsSmartLyricsOutcome,
    type FailureCategory,
} from '../shared/analytics';
import { applyAuto, hitsFromSidecar, linesFromFound, lyricsHash, marksToSidecar } from '../shared/lyricsAlign';
import { formatLrc, linesFromRawText, parseLrc, type EditableLyricLine } from '../shared/lyrics';
import { detectLyricLanguage } from '../shared/lyricsLanguage';
import { findLyrics } from '../src/library/lyricsQuery';
import { lrclibGet } from '../src/library/lyricsSearch';
import { trackAnalytics } from './analytics';
import { readRawLyrics, readSyncedLyrics, writeRawLyrics, writeSyncedLyrics } from './lyrics';
import { getAlignCacheDir, getAlignDevice, getAlignScriptDir, getGpuRuntimeDir, lyricsAlignSetup } from './lyricsAlignSetup';
import { getPythonPath } from './pythonRuntime';
import { separationEnvManager } from './separationEnvManager';
import { cancelSeparationJob, getAllJobs as getSeparationJobs, isSeparationRunning, queueSeparationJob, subscribeJobUpdates } from './separationJobs';
import { getSeparatedSongPaths, getSongDirById, getSongMeta, updateSongMeta } from './songLibrary';
import { writeAtomic } from './userData';

export const SIDECAR_FILENAME = 'lyrics_align.json';
const JOBS_FILE = 'lyricsAlignJobs.json';
const ACTIVE: LyricsAlignJob['status'][] = ['queued', 'finding', 'waiting-separation', 'setup', 'running'];
// Overall progress: setup (if needed) is shown on its own; a run is loading 0–5 %, listening 5–45 %, aligning 45–98 %.
const STAGE_SPAN = { loading: [0, 0.05], listening: [0.05, 0.45], aligning: [0.45, 0.98] } as const;

type Subscriber = (jobs: LyricsAlignJob[]) => void;

class JobError extends Error {
    constructor(message: string, readonly detail?: string) {
        super(message);
    }
}

export async function readSidecar(songId: string): Promise<LyricsAlignSidecar | null> {
    try {
        const parsed = JSON.parse(await fs.readFile(path.join(getSongDirById(songId), SIDECAR_FILENAME), 'utf8'));
        return parsed?.version === 1 && Array.isArray(parsed.lines) ? parsed : null;
    } catch {
        return null;
    }
}

/** Saves the editor's remaining marks into the sidecar (keeps the run itself). */
export async function saveSidecarMarks(songId: string, marks: LyricsAlignSidecar['marks']): Promise<void> {
    const sidecar = await readSidecar(songId);
    if (!sidecar) return;
    await writeAtomic(path.join(getSongDirById(songId), SIDECAR_FILENAME), JSON.stringify({ ...sidecar, marks }, null, 2));
    const toCheck = marks?.length ?? 0;
    await updateSongMeta(songId, (cur) => cur.lyrics_align && cur.lyrics_align.state !== 'mismatch'
        ? { ...cur, lyrics_align: { ...cur.lyrics_align, state: toCheck ? 'review' : 'aligned', toCheck, updatedAt: new Date().toISOString() } }
        : cur);
}

/** The song's lyric lines as the editor would load them: the LRC when it has timing, else the raw text. */
async function readSongLines(songId: string): Promise<{ lines: EditableLyricLine[]; timed: boolean }> {
    const synced = await readSyncedLyrics(songId);
    if (synced?.content.trim()) {
        const lines = parseLrc(synced.content);
        if (lines.some((l) => l.timeSeconds !== null)) return { lines, timed: true };
    }
    const raw = await readRawLyrics(songId);
    return { lines: raw?.content.trim() ? linesFromRawText(raw.content.replace(/\n+$/, '')) : [], timed: false };
}

class LyricsAlignJobs {
    private jobs: LyricsAlignJob[] = [];
    private subscribers = new Set<Subscriber>();
    private processing = false;
    private again = false;
    /** Tasks that waited for a separation they did not start (its end without vocals ends them too). */
    private watched = new Set<string>();
    private child: ChildProcess | null = null;
    private cancelled = new Set<string>();
    private startedAt = new Map<string, number>();
    private trackedJobs = new Set<string>();
    private editorSongId: string | null = null;
    private initialized = false;

    private trackTerminal(
        job: LyricsAlignJob,
        result: 'success' | 'failure',
        outcome?: AnalyticsSmartLyricsOutcome,
        device?: 'gpu' | 'cpu',
        failureCategory?: FailureCategory,
    ): void {
        if (this.trackedJobs.has(job.id)) return;
        this.trackedJobs.add(job.id);
        const start = this.startedAt.get(job.id) ?? Date.parse(job.createdAt);
        this.startedAt.delete(job.id);
        const elapsed = Number.isFinite(start) ? Date.now() - start : 0;
        const mode: 'auto' | 'fix' | 'retime' | 'find' = job.find === 'only' ? 'find' : job.mode;
        void trackAnalytics({
            type: 'Feature.SmartLyricsFinished',
            result,
            mode,
            durationBucket: durationBucketFromMilliseconds(elapsed),
            ...(device ? { device } : {}),
            ...(outcome ? { outcome } : {}),
            ...(failureCategory ? { failureCategory } : {}),
        });
    }

    async init(): Promise<void> {
        if (this.initialized) return;
        this.initialized = true;
        try {
            const parsed = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), JOBS_FILE), 'utf8'));
            if (Array.isArray(parsed)) {
                // Interrupted runs start again from the queue (the separation step looks for the song's job again).
                this.jobs = parsed.map((j: LyricsAlignJob) => (ACTIVE.includes(j.status)
                    ? { ...j, status: 'queued' as const, stage: undefined, progress: 0, separationJobId: undefined } : j));
            }
        } catch {
            this.jobs = [];
        }
        subscribeJobUpdates(() => void this.process());
        separationEnvManager.subscribeProgress((p) => { if (p.stage === 'completed') void this.process(); });
        this.notify();
        void this.process();
    }

    subscribe(fn: Subscriber): () => void {
        this.subscribers.add(fn);
        return () => this.subscribers.delete(fn);
    }

    getAll(): LyricsAlignJob[] {
        return this.jobs.map((j) => ({ ...j }));
    }

    /** The song open in the Lyric Editor: its run is never written to disk automatically. */
    setEditorSong(songId: string | null): void {
        this.editorSongId = songId;
    }

    async queue(songId: string, mode: LyricsAlignMode, options: LyricsAlignOptions = {}): Promise<LyricsAlignJob> {
        await this.init();
        const existing = this.jobs.find((j) => j.songId === songId && ACTIVE.includes(j.status));
        if (existing) {
            if (existing.mode !== mode) this.update(existing.id, { mode });
            return { ...existing, mode };
        }
        const meta = await getSongMeta(songId);
        const now = new Date().toISOString();
        const job: LyricsAlignJob = {
            id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
            songId, title: meta?.title ?? songId, mode, status: 'queued', progress: 0, createdAt: now, updatedAt: now,
            ...(options.find ? { find: options.find } : {}), ...(options.quality ? { quality: options.quality } : {}),
        };
        this.jobs = [...this.jobs.filter((j) => j.songId !== songId), job];
        this.notify();
        void this.process();
        return { ...job };
    }

    cancel(jobId: string): void {
        const job = this.jobs.find((j) => j.id === jobId);
        if (!job || !ACTIVE.includes(job.status)) return;
        this.cancelled.add(jobId);
        if (job.status === 'setup') lyricsAlignSetup.cancel();
        if (job.status === 'running') this.child?.kill();
        if (job.status === 'queued' || job.status === 'finding' || job.status === 'waiting-separation') {
            this.update(jobId, { status: 'cancelled', stage: undefined });
            this.trackTerminal(job, 'failure', undefined, job.device, 'interrupted');
        }
        // The remaining steps go too: the separation this task started.
        if (job.separationJobId) void cancelSeparationJob(job.separationJobId);
    }

    /** Starts again from the step that stopped (found lyrics are kept). */
    retry(jobId: string): void {
        const job = this.jobs.find((j) => j.id === jobId);
        if (!job || ACTIVE.includes(job.status)) return;
        this.cancelled.delete(jobId);
        this.trackedJobs.delete(jobId);
        this.startedAt.delete(jobId);
        this.watched.delete(jobId);
        this.update(jobId, {
            status: 'queued', progress: 0, stage: undefined, error: undefined, errorDetail: undefined, outcome: undefined, seen: false,
            separationJobId: undefined,
        });
        void this.process();
    }

    /** Opened or dismissed by the user: drops a finished job from the list. */
    dismiss(jobId: string): void {
        const job = this.jobs.find((j) => j.id === jobId);
        if (!job || ACTIVE.includes(job.status)) return;
        this.jobs = this.jobs.filter((j) => j.id !== jobId);
        this.notify();
    }

    killActive(): void {
        this.child?.kill();
    }

    private update(jobId: string, patch: Partial<LyricsAlignJob>): void {
        this.jobs = this.jobs.map((j) => (j.id === jobId ? { ...j, ...patch, updatedAt: new Date().toISOString() } : j));
        this.notify();
    }

    private notify(): void {
        const snapshot = this.getAll();
        for (const fn of this.subscribers) {
            try { fn(snapshot); } catch (error) { console.warn('[LyricsAlign] subscriber threw', error); }
        }
        void writeAtomic(path.join(app.getPath('userData'), JOBS_FILE), JSON.stringify(this.jobs, null, 2))
            .catch((error) => console.error('[LyricsAlign] Failed to save jobs', error));
    }

    /** Runs the tasks one at a time; a task waiting for separation lets the ones after it go first. */
    private async process(): Promise<void> {
        if (this.processing) {
            this.again = true;
            return;
        }
        this.processing = true;
        try {
            for (;;) {
                this.again = false;
                let ran = false;
                for (const { id } of this.jobs.filter((j) => j.status === 'queued' || j.status === 'waiting-separation')) {
                    if (await this.prepare(id)) {
                        await this.run(id);
                        ran = true;
                        break;
                    }
                }
                if (!ran && !this.again) return;
            }
        } finally {
            this.processing = false;
        }
    }

    /** The steps before the timing. True when the task can time the lines now. */
    private async prepare(jobId: string): Promise<boolean> {
        const job = () => this.jobs.find((j) => j.id === jobId) as LyricsAlignJob;
        if (!this.startedAt.has(jobId)) {
            this.startedAt.set(jobId, Date.now());
        }
        try {
            if (job().find && !job().findDone) {
                this.update(jobId, { status: 'finding', stage: undefined });
                const ended = await this.findStep(job());
                if (this.cancelled.has(jobId)) return false;
                if (ended) return false;
            }
            return await this.separationStep(job());
        } catch (error) {
            const message = error instanceof JobError ? error.message : 'failed';
            const detail = error instanceof JobError ? error.detail : (error as Error)?.stack ?? String(error);
            if (this.cancelled.has(jobId)) {
                this.update(jobId, { status: 'cancelled', stage: undefined });
                this.trackTerminal(job(), 'failure', undefined, job().device, 'interrupted');
            } else {
                this.update(jobId, { status: 'failed', stage: undefined, error: message, errorDetail: detail });
                this.trackTerminal(job(), 'failure', undefined, job().device, categorizeAnalyticsFailure(message));
            }
            console.warn('[LyricsAlign] Task step failed', { jobId, message, detail });
            return false;
        }
    }

    /**
     * Finds lyrics online (Best match only). Saves them when the song has none and is not open in the editor;
     * otherwise keeps them on the task for the editor. True when the task ends here.
     */
    private async findStep(job: LyricsAlignJob): Promise<boolean> {
        const meta = await getSongMeta(job.songId);
        if (!meta) throw new JobError('song-missing');
        const ranked = await findLyrics(lrclibGet, meta.title, meta.artist ?? '', meta.duration);
        const { lines } = await readSongLines(job.songId);
        if (this.cancelled.has(job.id)) return true;
        const best = ranked[0]?.bestMatch ? ranked[0].track : null;
        const content = best?.syncedLyrics || best?.plainLyrics;
        if (!best || !content) {
            this.update(job.id, { findDone: true });
            await this.finish(job, 'needs-lyrics', 0);
            return true;
        }
        const found: FoundLyrics = { content, synced: Boolean(best.syncedLyrics) };
        const mode: LyricsAlignMode = found.synced ? 'fix' : 'auto';
        const empty = !lines.some((l) => l.text.trim());
        if (empty && this.editorSongId !== job.songId) {
            if (found.synced) await writeSyncedLyrics(job.songId, content);
            else await writeRawLyrics(job.songId, content);
            this.update(job.id, { findDone: true, mode });
        } else {
            this.update(job.id, { findDone: true, mode, found });
        }
        if (job.find === 'only') {
            const outcome = this.jobs.find((j) => j.id === job.id)?.found ? 'review' : 'found';
            this.update(job.id, { status: 'done', stage: undefined, progress: 1, outcome, seen: false });
            this.trackTerminal(job, 'success', outcome);
            return true;
        }
        return false;
    }

    /**
     * Separates the song first when it needs it: waits for a separation already queued, starts one at the task's
     * quality, or waits while the separation engine is not installed. True when the vocals are ready (or not needed).
     */
    private async separationStep(job: LyricsAlignJob): Promise<boolean> {
        const meta = await getSongMeta(job.songId);
        if (!meta) throw new JobError('song-missing');
        const wait = (stage?: LyricsAlignJob['stage']) => {
            if (job.status !== 'waiting-separation' || job.stage !== stage) this.update(job.id, { status: 'waiting-separation', stage });
            return false;
        };
        const sepJobs = await getSeparationJobs();
        const pending = sepJobs.find((j) => j.songId === job.songId && (j.status === 'queued' || j.status === 'running' || j.status === 'waiting_for_engine'));
        if (pending) {
            if (pending.id !== job.separationJobId) this.watched.add(job.id);
            return wait();
        }
        const separable = meta.type === '原曲' && meta.audio_status !== 'streaming';
        if (meta.audio_status !== 'separated' && separable) {
            if (job.separationJobId || this.watched.has(job.id)) {
                this.watched.delete(job.id);
                // The separation this task started has ended without vocals.
                if (meta.audio_status === 'separation_failed') throw new JobError('separation-failed', meta.last_separation_error ?? undefined);
                this.cancelled.add(job.id);
                throw new JobError('cancelled');
            }
            const env = await separationEnvManager.getStatus();
            if (env.status !== 'ready') return wait('engine'); // resumed when the engine install completes
            const sep = await queueSeparationJob(job.songId, job.quality);
            this.update(job.id, { status: 'waiting-separation', stage: undefined, separationJobId: sep.id });
            return false;
        }
        // Separation of another song runs first (it needs the GPU).
        if (isSeparationRunning()) return wait();
        return true;
    }

    private async run(jobId: string): Promise<void> {
        const job = () => this.jobs.find((j) => j.id === jobId) as LyricsAlignJob;
        try {
            if (!(await lyricsAlignSetup.isReady())) {
                this.update(jobId, { status: 'setup', progress: 0 });
                const off = lyricsAlignSetup.subscribe((p) => {
                    if (p.stage === 'downloading' || p.stage === 'installing' || p.stage === 'verifying') {
                        this.update(jobId, { stage: p.stage, progress: (p.percent ?? 0) / 100 });
                    }
                });
                try {
                    await lyricsAlignSetup.install();
                } catch (error) {
                    const reason = (error as { reason?: string }).reason ?? 'unknown';
                    throw new JobError(reason === 'cancelled' ? 'cancelled' : `setup-${reason}`, (error as Error).message);
                } finally {
                    off();
                }
            }
            if (this.cancelled.has(jobId)) throw new JobError('cancelled');
            this.update(jobId, { status: 'running', stage: 'loading', progress: 0 });
            await this.align(job());
        } catch (error) {
            const message = error instanceof JobError ? error.message : 'failed';
            const detail = error instanceof JobError ? error.detail : (error as Error)?.stack ?? String(error);
            if (message === 'cancelled' || this.cancelled.has(jobId)) {
                this.update(jobId, { status: 'cancelled', stage: undefined });
                this.trackTerminal(job(), 'failure', undefined, job().device, 'interrupted');
            } else {
                this.update(jobId, { status: 'failed', stage: undefined, error: message, errorDetail: detail });
                this.trackTerminal(job(), 'failure', undefined, job().device, categorizeAnalyticsFailure(message));
            }
            console.warn('[LyricsAlign] Job failed', { jobId, message, detail });
        } finally {
            this.cancelled.delete(jobId);
            this.watched.delete(jobId);
        }
    }

    private async align(job: LyricsAlignJob): Promise<void> {
        const meta = await getSongMeta(job.songId);
        if (!meta) throw new JobError('song-missing');
        const { vocal } = await getSeparatedSongPaths(job.songId);
        if (meta.audio_status !== 'separated' || !vocal) throw new JobError('not-separated');
        // Find & sync with lyrics it could not save: times the found lyrics for the editor to apply.
        const found = job.found;
        const { lines, timed } = found ? { lines: linesFromFound(found), timed: true } : await readSongLines(job.songId);
        const texts = lines.map((l) => l.text);
        if (!texts.some((t) => t.trim())) {
            await this.finish(job, 'needs-lyrics', 0);
            return;
        }
        const hash = lyricsHash(texts);
        const device = await getAlignDevice();
        const cache = getAlignCacheDir();
        const request = {
            audio: vocal, lines: texts, language: detectLyricLanguage(texts.join('\n')),
            trimStart: meta.trimStart ?? 0, trimEnd: meta.trimEnd ?? null, device,
            modelDir: cache, packagesDir: path.join(cache, 'packages'), runtimeDir: device === 'auto' ? getGpuRuntimeDir() : null,
        };
        const requestPath = path.join(os.tmpdir(), `khelper-lyrics-align-${job.id}.json`);
        await fs.writeFile(requestPath, JSON.stringify(request), 'utf8');
        let result: Record<string, unknown>;
        try {
            result = await this.runWorker(job.id, requestPath);
        } finally {
            await fs.rm(requestPath, { force: true });
        }
        const rows = result.lines as Array<{ start: number | null; end: number | null; label: LyricsAlignSidecar['lines'][number]['label'] }>;
        const sidecar: LyricsAlignSidecar = {
            version: 1, createdAt: new Date().toISOString(), lyricsHash: hash,
            lines: texts.map((text, i) => ({ text, start: rows[i]?.start ?? null, end: rows[i]?.end ?? null, label: rows[i]?.label ?? null })),
            lyricsMatch: result.lyricsMatch === true, language: String(result.language ?? ''),
            device: result.device === 'cuda' ? 'gpu' : 'cpu',
            ...(found ? { replacement: found } : {}),
        };
        this.update(job.id, { device: sidecar.device });

        // Write the LRC only when nothing can be lost: no timing on disk, the lyrics unchanged since the run,
        // the lyrics match the vocals, and the song is not open in the editor.
        const now = await readSongLines(job.songId);
        const canWrite = !timed && !now.timed && lyricsHash(now.lines.map((l) => l.text)) === hash
            && sidecar.lyricsMatch && this.editorSongId !== job.songId;
        const state = canWrite ? applyAuto(now.lines, hitsFromSidecar(now.lines, sidecar), true) : null;
        if (state) sidecar.marks = marksToSidecar(state);
        await writeAtomic(path.join(getSongDirById(job.songId), SIDECAR_FILENAME), JSON.stringify(sidecar, null, 2));
        if (state) {
            await writeSyncedLyrics(job.songId, formatLrc(state.lines));
            await this.finish(job, 'written', sidecar.marks?.length ?? 0);
        } else {
            const pending = sidecar.lines.filter((l) => l.text.trim() && l.label !== 'strong').length;
            await this.finish(job, sidecar.lyricsMatch ? 'review' : 'mismatch', pending);
        }
    }

    private async finish(job: LyricsAlignJob, outcome: Exclude<NonNullable<LyricsAlignJob['outcome']>, 'found'>, toCheck: number): Promise<void> {
        const state: LyricsAlignSummary['state'] = outcome === 'written' ? (toCheck ? 'review' : 'aligned') : outcome;
        await updateSongMeta(job.songId, { lyrics_align: { state, toCheck, updatedAt: new Date().toISOString() } });
        const currentDevice = this.jobs.find((j) => j.id === job.id)?.device;
        this.update(job.id, { status: 'done', stage: undefined, progress: 1, outcome, toCheck, seen: false });
        this.trackTerminal(job, 'success', outcome, currentDevice);
    }

    private async runWorker(jobId: string, requestPath: string): Promise<Record<string, unknown>> {
        const python = await getPythonPath();
        return new Promise((resolve, reject) => {
            const child = spawn(python, ['-I', path.join(getAlignScriptDir(), 'worker.py'), requestPath], { windowsHide: true });
            this.child = child;
            let result: Record<string, unknown> | null = null;
            let failure: { message?: string; detail?: string; code?: string } | null = null;
            let stderr = '';
            createInterface({ input: child.stdout! }).on('line', (line) => {
                let msg: Record<string, unknown>;
                try { msg = JSON.parse(line); } catch { return; }
                if (msg.type === 'progress') {
                    const span = STAGE_SPAN[msg.stage as keyof typeof STAGE_SPAN];
                    if (span) {
                        const p = Number(msg.progress) || 0;
                        this.update(jobId, { stage: msg.stage as LyricsAlignJob['stage'], progress: span[0] + (span[1] - span[0]) * p });
                    }
                } else if (msg.type === 'log') {
                    console.log('[LyricsAlign]', msg.message);
                } else if (msg.type === 'result') {
                    result = msg;
                } else if (msg.type === 'error') {
                    failure = msg as typeof failure;
                }
            });
            child.stderr?.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-4000); });
            child.on('error', (error) => reject(new JobError('failed', error.message)));
            child.on('close', (code) => {
                this.child = null;
                if (this.cancelled.has(jobId)) reject(new JobError('cancelled'));
                else if (result) resolve(result);
                else {
                    const f = failure as { message?: string; detail?: string; code?: string } | null;
                    reject(new JobError(f?.code === 'no_lyrics' || f?.code === 'too_short' ? f.code : 'failed',
                        [f?.message, f?.detail, stderr.trim(), `exit code ${code}`].filter(Boolean).join('\n')));
                }
            });
        });
    }
}

export const lyricsAlignJobs = new LyricsAlignJobs();
