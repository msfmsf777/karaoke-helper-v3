import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { app } from 'electron';
import type {
    LyricsAlignDevice, LyricsAlignSetupFailure, LyricsAlignSetupProgress, LyricsAlignSetupStatus, LyricsAlignVariant,
} from '../shared/lyricsAlignTypes';
import { durationBucketFromMilliseconds, type FailureCategory } from '../shared/analytics';
import { trackAnalytics } from './analytics';
import { getPythonPath } from './pythonRuntime';
import { separationEnvManager } from './separationEnvManager';
import { loadSettings } from './userData';

function mapSetupFailureCategory(reason?: LyricsAlignSetupFailure): FailureCategory {
    switch (reason) {
        case 'disk-space':
            return 'disk_space';
        case 'network':
            return 'network';
        case 'verification':
            return 'model_download';
        case 'packages':
            return 'runtime_start';
        case 'permissions':
            return 'permission';
        case 'cancelled':
            return 'interrupted';
        default:
            return 'unknown';
    }
}

// Approximate download sizes (model + Whisper Base + Python packages), shown before the first download.
const DOWNLOAD_BYTES: Record<LyricsAlignVariant, number> = { cpu: 650_000_000, gpu: 1_560_000_000 };

export function getAlignScriptDir(): string {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'lyrics', 'align')
        : path.join(process.cwd(), 'resources', 'lyrics', 'align');
}

/** <separation runtime>/lyrics-align/v2: follows the runtime folder the user chose. */
export function getAlignCacheDir(): string {
    return path.join(separationEnvManager.getSeparationEnvDir(), 'lyrics-align', 'v2');
}

/** The separation runtime when it can run on the GPU (onnxruntime-gpu + CUDA libraries), else null. */
export function getGpuRuntimeDir(): string | null {
    const runtime = separationEnvManager.getSeparationEnvDir();
    const sitePackages = path.join(runtime, 'Lib', 'site-packages');
    const cuda = path.join(sitePackages, 'onnxruntime', 'capi', 'onnxruntime_providers_cuda.dll');
    const cudnn = path.join(sitePackages, 'torch', 'lib', 'cudnn64_9.dll');
    return existsSync(cuda) && existsSync(cudnn) ? runtime : null;
}

export async function getAlignDevice(): Promise<LyricsAlignDevice> {
    const settings = await loadSettings();
    return settings.lyricsAlign?.device === 'cpu' ? 'cpu' : 'auto';
}

async function folderBytes(dir: string): Promise<number> {
    let total = 0;
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) total += await folderBytes(full);
        else if (entry.isFile()) total += (await fs.stat(full).catch(() => ({ size: 0 }))).size;
    }
    return total;
}

async function readMarker(): Promise<{ variant?: LyricsAlignVariant } | null> {
    try {
        return JSON.parse(await fs.readFile(path.join(getAlignCacheDir(), 'ready.json'), 'utf8'));
    } catch {
        return null;
    }
}

type ProgressListener = (progress: LyricsAlignSetupProgress) => void;

class LyricsAlignSetup {
    private running: { promise: Promise<void>; cancel: () => void } | null = null;
    private listeners = new Set<ProgressListener>();

    subscribe(listener: ProgressListener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private emit(progress: LyricsAlignSetupProgress) {
        for (const l of this.listeners) l(progress);
    }

    /** cpu (int8, 355 MB) unless the separation runtime can use the GPU (fp32, 1.26 GB). */
    wantedVariant(): LyricsAlignVariant {
        return getGpuRuntimeDir() ? 'gpu' : 'cpu';
    }

    /** Fast startup read of ready.json without recursive directory size traversal. */
    async getInstalledVariant(): Promise<'gpu' | 'cpu' | 'not_installed'> {
        const marker = await readMarker();
        return marker?.variant === 'cpu' || marker?.variant === 'gpu' ? marker.variant : 'not_installed';
    }

    /** Ready when the installer's marker is there; a CPU install also serves a GPU runtime (on the CPU). */
    async isReady(): Promise<boolean> {
        if (this.running) return false;
        const marker = await readMarker();
        return marker?.variant === 'cpu' || marker?.variant === 'gpu';
    }

    async getStatus(): Promise<LyricsAlignSetupStatus> {
        const device = await getAlignDevice();
        const marker = await readMarker();
        const gpu = device === 'auto' && getGpuRuntimeDir() !== null;
        const settings = await loadSettings();
        const base = { device: gpu ? 'gpu' as const : 'cpu' as const, gpuName: gpu ? settings.separationEngine?.gpuModel : undefined };
        if (this.running) return { state: 'installing', variant: this.wantedVariant(), bytes: DOWNLOAD_BYTES[this.wantedVariant()], ...base };
        if (marker?.variant === 'cpu' || marker?.variant === 'gpu') {
            return { state: 'ready', variant: marker.variant, bytes: await folderBytes(getAlignCacheDir()), ...base };
        }
        return { state: 'not-installed', variant: this.wantedVariant(), bytes: DOWNLOAD_BYTES[this.wantedVariant()], ...base };
    }

    /** Downloads and verifies everything (or reuses a running install). Rejects with the failure reason. */
    install(): Promise<void> {
        if (this.running) return this.running.promise;
        const startedAt = Date.now();
        const variant = this.wantedVariant();
        let child: ReturnType<typeof spawn> | null = null;
        let cancelled = false;
        const promise = (async () => {
            const python = await getPythonPath();
            const args = ['-I', path.join(getAlignScriptDir(), 'setup.py'), '--cache-dir', getAlignCacheDir(),
                '--variant', variant, '--reuse', path.join(separationEnvManager.getSeparationEnvDir(), 'lyrics-align', 'v1'),
                '--watch-stdin'];
            if (cancelled) throw new Error('cancelled');
            await new Promise<void>((resolve, reject) => {
                child = spawn(python, args, { windowsHide: true });
                let reason: LyricsAlignSetupFailure | undefined;
                let lastError = '';
                createInterface({ input: child.stdout! }).on('line', (line) => {
                    const m = /^LYRICS_ALIGN_SETUP_PROGRESS (downloading|installing|verifying)(?: (\d+))?$/.exec(line);
                    if (m) this.emit({ stage: m[1] as LyricsAlignSetupProgress['stage'], percent: m[2] === undefined ? undefined : Number(m[2]) });
                });
                createInterface({ input: child.stderr! }).on('line', (line) => {
                    const m = /^LYRICS_ALIGN_SETUP_ERROR (\S+)$/.exec(line);
                    if (m) reason = m[1] as LyricsAlignSetupFailure;
                    else if (line.trim()) lastError = line.trim();
                });
                child.stdin?.on('error', () => {});
                child.on('error', (error) => reject(Object.assign(new Error(error.message), { reason: 'unknown' })));
                child.on('close', (code) => {
                    if (code === 0) resolve();
                    else reject(Object.assign(new Error(lastError || 'Setup failed'), { reason: cancelled ? 'cancelled' : reason ?? 'unknown' }));
                });
            });
        })();
        this.running = {
            promise,
            cancel: () => {
                cancelled = true;
                // Closing stdin lets the installer stop pip and discard staged files before it exits.
                (child as ReturnType<typeof spawn> | null)?.stdin?.end();
            },
        };
        promise.then(
            () => {
                this.emit({ stage: 'done' });
                void trackAnalytics({
                    type: 'Feature.SmartLyricsSetupFinished',
                    result: 'success',
                    variant,
                    durationBucket: durationBucketFromMilliseconds(Date.now() - startedAt),
                });
            },
            (error) => {
                const failureReason = (error as { reason?: LyricsAlignSetupFailure }).reason;
                this.emit({ stage: 'error', error: failureReason ?? 'unknown' });
                void trackAnalytics({
                    type: 'Feature.SmartLyricsSetupFinished',
                    result: 'failure',
                    variant,
                    durationBucket: durationBucketFromMilliseconds(Date.now() - startedAt),
                    failureCategory: mapSetupFailureCategory(failureReason),
                });
            },
        ).finally(() => { this.running = null; });
        return promise;
    }

    cancel(): void {
        this.running?.cancel();
    }

    async remove(): Promise<void> {
        if (this.running) throw new Error('An install is running');
        await fs.rm(getAlignCacheDir(), { recursive: true, force: true });
    }
}

export const lyricsAlignSetup = new LyricsAlignSetup();
