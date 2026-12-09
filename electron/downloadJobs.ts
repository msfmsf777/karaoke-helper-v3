import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { spawn } from 'node:child_process';
import { getSongsBaseDir, writeMeta } from './songLibrary';
import { writeAtomic } from './userData';
import type { SongMeta, SongType } from '../shared/songTypes';
import { trackAnalytics } from './analytics';
import { categorizeAnalyticsFailure, durationBucketFromMilliseconds } from '../shared/analytics';

// --- Types ---

export interface DownloadJob {
    id: string;
    youtubeId: string;
    title: string;
    artist?: string;
    quality: 'best' | 'high' | 'normal';
    type: SongType;
    lyricsText?: string;
    lyricsLrc?: string;
    thumbnailUrl?: string;
    status: 'queued' | 'downloading' | 'processing' | 'completed' | 'failed';
    progress: number;
    error?: string;
    createdAt: string;
    updatedAt: string;
    songId?: string; // ID of the created song in library
    analyticsTarget?: 'original' | 'instrumental' | 'custom';
    bgmPlaylistId?: string;
}

// --- Constants & Config ---

const YTDLP_FILENAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';


function getBinDir() {
    return path.join(app.getPath('userData'), 'bin');
}

function getYtDlpPath() {
    return path.join(getBinDir(), YTDLP_FILENAME);
}

// --- Binary Management ---

function getBundledBinDir() {
    if (app.isPackaged) {
        return path.join(process.resourcesPath, 'bin');
    }
    return path.join(process.cwd(), 'resources', 'bin');
}

async function ensureBinaries() {
    const binDir = getBinDir();
    await fs.mkdir(binDir, { recursive: true });

    const ytDlpPath = getYtDlpPath();

    try {
        await fs.access(ytDlpPath);
    } catch {
        console.log('[DownloadJobs] yt-dlp not found, downloading...');
        await downloadYtDlp();
    }
}

async function downloadYtDlp() {
    const url = process.platform === 'win32'
        ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
        : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

    const dest = getYtDlpPath();

    // Using fetch to download
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to download yt-dlp: ${response.statusText}`);

    const buffer = await response.arrayBuffer();
    await fs.writeFile(dest, Buffer.from(buffer));

    if (process.platform !== 'win32') {
        await fs.chmod(dest, 0o755);
    }
    console.log('[DownloadJobs] yt-dlp downloaded to', dest);
}

// --- Auto Update Logic ---

let lastUpdateCheck = 0;
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000; // 1 hour

async function checkYtDlpUpdate() {
    // 1. Throttle checks
    if (Date.now() - lastUpdateCheck < UPDATE_CHECK_INTERVAL) {
        return;
    }

    console.log('[DownloadJobs] Checking for yt-dlp updates...');
    lastUpdateCheck = Date.now();

    const ytDlpPath = getYtDlpPath();

    try {
        // 2. Get Local Version
        // If file doesn't exist, ensureBinaries will handle it, so we can skip
        try {
            await fs.access(ytDlpPath);
        } catch {
            return;
        }

        const localVersion = await new Promise<string | null>((resolve) => {
            const proc = spawn(ytDlpPath, ['--version']);
            let stdout = '';
            proc.stdout.on('data', d => stdout += d.toString());
            proc.on('close', code => {
                if (code === 0) resolve(stdout.trim());
                else resolve(null);
            });
            proc.on('error', () => resolve(null));
        });

        if (!localVersion) return;

        // 3. Get Remote Version (Latest Release)
        // GitHub API: https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest
        const response = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest');
        if (!response.ok) return;

        const data: any = await response.json();
        const startIdx = data.tag_name.lastIndexOf('20');
        const remoteVersion = data.tag_name.substring(startIdx); // e.g., "2023.11.16"

        // 4. Compare
        // yt-dlp versions are dates (YYYY.MM.DD), so lexicographical comparison works for standard format
        // We remove dots to treat as numbers for safety or just string compare if format is strict
        if (isNewer(remoteVersion, localVersion)) {
            console.log(`[DownloadJobs] Update found: ${localVersion} -> ${remoteVersion}. Downloading...`);
            await downloadYtDlp(); // Reuse existing download function
        } else {
            console.log('[DownloadJobs] yt-dlp is up to date.');
        }

    } catch (err) {
        console.error('[DownloadJobs] Update check failed:', err);
    }
}

function isNewer(remote: string, local: string) {
    // Simple string compare for YYYY.MM.DD format
    // 2023.11.16 > 2023.10.01
    return remote > local;
}

// --- Job Management ---

class DownloadJobManager {
    private jobs: DownloadJob[] = [];
    private subscribers = new Set<(jobs: DownloadJob[]) => void>();
    private activeJobId: string | null = null;
    public onLibraryChanged?: () => void;

    constructor() {
        // Check binaries on startup
        ensureBinaries().catch(err => console.error('[DownloadJobs] Failed to ensure binaries on startup:', err));
        this.loadJobs();
    }

    private getJobsFilePath() {
        return path.join(app.getPath('userData'), 'downloadJobs.json');
    }

    private get jobsFilePath(): string {
        return this.getJobsFilePath();
    }

    private saveJobsTimer: NodeJS.Timeout | null = null;

    private async saveJobs(immediate = true) {
        if (!immediate) {
            if (!this.saveJobsTimer) {
                this.saveJobsTimer = setTimeout(() => {
                    this.saveJobsTimer = null;
                    void this.saveJobs(true);
                }, 500);
            }
            return;
        }

        if (this.saveJobsTimer) {
            clearTimeout(this.saveJobsTimer);
            this.saveJobsTimer = null;
        }

        try {
            await writeAtomic(this.jobsFilePath, JSON.stringify(Array.from(this.jobs.values()), null, 2));
        } catch (err) {
            console.error('[DownloadJobs] Failed to save jobs', err);
        }
    }

    private async loadJobs() {
        let mutatedOnLoad = false;
        try {
            const data = await fs.readFile(this.jobsFilePath, 'utf-8');
            const parsed = JSON.parse(data);
            if (!Array.isArray(parsed)) {
                console.error('[DownloadJobs] Jobs file is not an array, quarantining');
                await fs.copyFile(this.jobsFilePath, `${this.jobsFilePath}.corrupt-${Date.now()}`).catch(() => {});
                this.jobs = [];
            } else {
                this.jobs = parsed.map((j: DownloadJob) => {
                    if (j.status === 'downloading' || j.status === 'processing') {
                        mutatedOnLoad = true;
                        return { ...j, status: 'failed' as const, error: 'Interrupted by app restart', updatedAt: new Date().toISOString() };
                    }
                    return j;
                });
            }
        } catch (err: any) {
            if (err.code !== 'ENOENT') {
                console.error('[DownloadJobs] Failed to load jobs, quarantining corrupt file', err);
                await fs.copyFile(this.jobsFilePath, `${this.jobsFilePath}.corrupt-${Date.now()}`).catch(() => {});
            }
            this.jobs = [];
        } finally {
            if (mutatedOnLoad) {
                await this.saveJobs(true);
            }
            // Notify subscribers that initial load is complete
            const snapshot = [...this.jobs];
            this.subscribers.forEach(sub => sub(snapshot));
        }
    }

    private notify(immediateSave = true) {
        const snapshot = [...this.jobs];
        this.subscribers.forEach(sub => sub(snapshot));
        void this.saveJobs(immediateSave);
    }

    subscribe(callback: (jobs: DownloadJob[]) => void) {
        this.subscribers.add(callback);
        callback([...this.jobs]);
        return () => this.subscribers.delete(callback);
    }

    getAll() {
        return [...this.jobs];
    }

    removeJobBySongId(songId: string) {
        const initialLength = this.jobs.length;
        this.jobs = this.jobs.filter(j => j.songId !== songId);
        if (this.jobs.length !== initialLength) {
            this.notify();
        }
    }

    private getBestThumbnailUrl(data: any): string | undefined {
        if (typeof data.thumbnail === 'string' && data.thumbnail) {
            return data.thumbnail;
        }

        if (Array.isArray(data.thumbnails) && data.thumbnails.length > 0) {
            const sorted = [...data.thumbnails].sort((a, b) => {
                const aSize = (Number(a.width) || 0) * (Number(a.height) || 0);
                const bSize = (Number(b.width) || 0) * (Number(b.height) || 0);
                return bSize - aSize;
            });
            return sorted.find((item) => typeof item.url === 'string' && item.url)?.url;
        }

        return undefined;
    }

    async validateUrl(url: string): Promise<{ videoId: string; title: string; duration?: number; thumbnailUrl?: string } | null> {
        await ensureBinaries();
        const ytDlp = getYtDlpPath();
        const bundledBin = getBundledBinDir();
        const ffmpegPath = bundledBin; // yt-dlp expects directory for --ffmpeg-location
        const nodePath = path.join(bundledBin, 'node.exe');

        return new Promise((resolve) => {
            const proc = spawn(ytDlp, [
                '--ffmpeg-location', ffmpegPath,
                '--js-runtimes', `node:${nodePath}`,
                '--dump-json',
                '--no-playlist',
                url
            ]);

            let stdout = '';
            proc.stdout.on('data', d => stdout += d.toString());

            proc.on('close', code => {
                if (code !== 0) {
                    resolve(null); // Invalid URL or error
                    return;
                }
                try {
                    const data = JSON.parse(stdout);
                    resolve({
                        videoId: data.id,
                        title: data.title,
                        duration: data.duration,
                        thumbnailUrl: this.getBestThumbnailUrl(data)
                    });
                } catch (e) {
                    resolve(null);
                }
            });
        });
    }

    removeJob(id: string) {
        const initialLength = this.jobs.length;
        this.jobs = this.jobs.filter(j => j.id !== id);
        if (this.jobs.length !== initialLength) {
            this.notify();
        }
    }

    async queueJob(
        url: string,
        quality: 'best' | 'high' | 'normal',
        titleOverride?: string,
        artistOverride?: string,
        type: SongType = '原曲',
        lyricsText?: string,
        lyricsLrc?: string,
        analyticsTarget: 'original' | 'instrumental' | 'custom' = (type === '伴奏' || type === 'BGM') ? 'instrumental' : 'original',
        bgmPlaylistId?: string
    ) {
        // 1. Create preliminary job IMMEDIATELY so UI sees it right away
        const preliminaryId = Date.now().toString();
        const preliminaryJob: DownloadJob = {
            id: preliminaryId,
            youtubeId: '',
            title: titleOverride || '正在驗證...',
            artist: artistOverride,
            quality,
            type,
            lyricsText,
            lyricsLrc,
            analyticsTarget,
            bgmPlaylistId,
            status: 'queued',
            progress: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        };
        this.jobs.unshift(preliminaryJob);
        this.notify(); // UI sees job instantly as "排隊中..."

        try {
            // 2. Validate & Get Metadata (5-15s — UI already shows the job)
            const meta = await this.validateUrl(url);
            if (!meta) throw new Error('Invalid YouTube URL');

            // 3. Check Duplicates in active jobs
            const existing = this.jobs.find(j => j.id !== preliminaryId && j.youtubeId === meta.videoId);
            if (existing) {
                // Self-healing: If existing job failed, remove it and allow retry
                if (existing.status === 'failed') {
                    console.log('[DownloadJobs] Found failed duplicate, removing old job for retry', existing.id);
                    this.removeJob(existing.id);
                } else {
                    throw new Error('Download already exists for this video');
                }
            }

            // 4. Check library for duplicates
            const { loadAllSongs } = await import('./songLibrary');
            const allSongs = await loadAllSongs();
            const existingSong = allSongs.find(s =>
                s.source.kind === 'youtube' && (s.source as any).youtubeId === meta.videoId
            );

            let targetSongId: string | undefined;

            if (existingSong) {
                if (existingSong.audio_status === 'streaming') {
                     targetSongId = existingSong.id;
                } else {
                     throw new Error(`Song already exists in library: "${existingSong.title}"`);
                }
            }

            // 5. Update preliminary job with validated data
            this.updateJob(preliminaryId, {
                youtubeId: meta.videoId,
                title: titleOverride || meta.title,
                songId: targetSongId,
                thumbnailUrl: meta.thumbnailUrl,
            });

            this.processQueue();
            return this.jobs.find(j => j.id === preliminaryId)!;

        } catch (err) {
            // Remove preliminary job and re-throw (preserves caller error contract)
            this.jobs = this.jobs.filter(j => j.id !== preliminaryId);
            this.notify();
            throw err;
        }
    }


    private async processQueue() {
        if (this.activeJobId) return;
        const next = this.jobs.find(j => j.status === 'queued' && j.youtubeId !== '');
        if (!next) return;

        this.activeJobId = next.id;
        await this.runJob(next);
        this.activeJobId = null;
        this.processQueue();
    }

    private updateJob(id: string, updates: Partial<DownloadJob>, immediateSave = true) {
        this.jobs = this.jobs.map(j => j.id === id ? { ...j, ...updates, updatedAt: new Date().toISOString() } : j);
        this.notify(immediateSave);
    }

    private async runJob(job: DownloadJob) {
        this.updateJob(job.id, { status: 'downloading', progress: 0 });

        try {
            // Check for updates before ensuring binaries (max once per hour)
            await checkYtDlpUpdate();
            await ensureBinaries();
            const ytDlp = getYtDlpPath();
            const bundledBin = getBundledBinDir();
            const ffmpegPath = bundledBin;
            const nodePath = path.join(bundledBin, 'node.exe');

            // Create song directory
            const songId = job.songId || Date.now().toString(); 
            const songsDir = getSongsBaseDir();
            const songDir = path.join(songsDir, songId);
            await fs.mkdir(songDir, { recursive: true });

            const outputTemplate = path.join(songDir, 'Original.%(ext)s');

            // Quality mapping for MP3
            // 0 = best (approx 320k), 2 = high (~190-250k), 5 = normal (~128k)
            let audioQuality = '5';
            if (job.quality === 'best') audioQuality = '0';
            if (job.quality === 'high') audioQuality = '2';

            const args = [
                '--ffmpeg-location', ffmpegPath,
                '--js-runtimes', `node:${nodePath}`,
                '-f', 'bestaudio/best', // Download best source
                '-x', // Extract audio
                '--audio-format', 'mp3', // Convert to MP3
                '--audio-quality', audioQuality,
                '-o', outputTemplate,
                '--no-playlist',
                '--newline', // For progress parsing
                `https://www.youtube.com/watch?v=${job.youtubeId}`
            ];

            // Spawn process
            await new Promise<void>((resolve, reject) => {
                const proc = spawn(ytDlp, args);

                proc.stdout.on('data', data => {
                    const line = data.toString();
                    // Parse progress: [download]  23.5% of ...
                    const match = line.match(/\[download\]\s+(\d+\.\d+)%/);
                    if (match) {
                        const percent = parseFloat(match[1]);
                        this.updateJob(job.id, { progress: percent }, false);
                    }
                });

                let errOut = '';
                proc.stderr.on('data', d => errOut += d.toString());

                proc.on('close', code => {
                    if (code === 0) resolve();
                    else reject(new Error(`yt-dlp exited with code ${code}: ${errOut}`));
                });
            });

            // Download complete. Now register song in library.
            const finalPath = path.join(songDir, 'Original.mp3');

            // Calculate duration
            let duration: number | undefined;
            try {
                const { parseFile } = await import('music-metadata');
                const metadata = await parseFile(finalPath);
                duration = metadata.format.duration;
            } catch (e) {
                console.warn('Failed to parse duration for downloaded song', e);
            }

            // Create Meta
            const now = new Date().toISOString();

            // Handle Lyrics if provided
            let lyricsRawPath: string | undefined;
            if (job.lyricsText && job.lyricsText.trim().length > 0) {
                const { RAW_LYRICS_FILENAME } = await import('./songLibrary');
                lyricsRawPath = path.join(songDir, RAW_LYRICS_FILENAME);
                // Sanitize line endings
                const content = job.lyricsText.replace(/\r\n/g, '\n');
                await fs.writeFile(lyricsRawPath, content, 'utf-8');
            }

            let lyricsLrcPath: string | undefined;
            if (job.lyricsLrc && job.lyricsLrc.trim().length > 0) {
                const { SYNCED_LYRICS_FILENAME } = await import('./songLibrary');
                lyricsLrcPath = path.join(songDir, SYNCED_LYRICS_FILENAME);
                const content = job.lyricsLrc.replace(/\r\n/g, '\n');
                await fs.writeFile(lyricsLrcPath, content, 'utf-8');
            }

            // Determine lyrics status
            let lyricsStatus: 'none' | 'text_only' | 'synced' = 'none';
            if (lyricsLrcPath) lyricsStatus = 'synced';
            else if (lyricsRawPath) lyricsStatus = 'text_only';

            let thumbnailPath: string | undefined;
            try {
                const { downloadYoutubeThumbnailToSongDir } = await import('./songLibrary');
                thumbnailPath = await downloadYoutubeThumbnailToSongDir(songDir, job.youtubeId, job.thumbnailUrl);
            } catch (e) {
                console.warn('Failed to download thumbnail for YouTube song', e);
            }

            // Create or Upgrade Meta
            const metaFile = path.join(songDir, 'meta.json');
            let meta: SongMeta;

            try {
                 const existingMeta = JSON.parse(await fs.readFile(metaFile, 'utf-8'));
                 meta = {
                     ...existingMeta,
                     title: job.title,
                     artist: job.artist || existingMeta.artist,
                     audio_status: 'original_only',
                     lyrics_status: lyricsStatus !== 'none' ? lyricsStatus : existingMeta.lyrics_status,
                     lyrics_raw_path: lyricsRawPath || existingMeta.lyrics_raw_path,
                     lyrics_lrc_path: lyricsLrcPath || existingMeta.lyrics_lrc_path,
                     thumbnailUrl: job.thumbnailUrl || existingMeta.thumbnailUrl,
                     thumbnail_path: thumbnailPath || existingMeta.thumbnail_path,
                     updated_at: now,
                     duration: duration || existingMeta.duration
                 };
            } catch {
                 // Create new meta
                 meta = {
                     id: songId,
                     title: job.title,
                     artist: job.artist,
                     type: job.type || '原曲', // type from job
                     audio_status: 'original_only',
                     lyrics_status: lyricsStatus,
                     lyrics_raw_path: lyricsRawPath,
                     lyrics_lrc_path: lyricsLrcPath,
                     source: {
                         kind: 'youtube',
                         youtubeId: job.youtubeId,
                         originalPath: finalPath
                     },
                     stored_filename: 'Original.mp3',
                     created_at: now,
                     updated_at: now,
                     last_separation_error: null,
                     duration,
                     thumbnailUrl: job.thumbnailUrl,
                     thumbnail_path: thumbnailPath
                 };
            }

            await writeMeta(songDir, meta);

            this.updateJob(job.id, { status: 'completed', progress: 100, songId });
            void trackAnalytics({
                type: 'Feature.DownloadFinished',
                result: 'success',
                target: job.analyticsTarget ?? (job.type === 'BGM' ? 'bgm' : job.type === '伴奏' ? 'instrumental' : 'original'),
                durationBucket: durationBucketFromMilliseconds(Date.now() - new Date(job.createdAt).getTime()),
            });

            // Invalidate library cache so the new song is picked up
            const { invalidateCache } = await import('./songLibrary');
            invalidateCache();

            // Notify library change
            this.onLibraryChanged?.();

        } catch (err: any) {
            console.error('Download failed', err);
            this.updateJob(job.id, { status: 'failed', error: err.message });
            void trackAnalytics({
                type: 'Feature.DownloadFinished',
                result: 'failure',
                target: job.analyticsTarget ?? (job.type === 'BGM' ? 'bgm' : job.type === '伴奏' ? 'instrumental' : 'original'),
                durationBucket: durationBucketFromMilliseconds(Date.now() - new Date(job.createdAt).getTime()),
                failureCategory: categorizeAnalyticsFailure(err),
            });
        }
    }
}

export const downloadManager = new DownloadJobManager();

// --- YouTube Native IPC Implementations ---

import { Innertube } from 'youtubei.js';

let ytSession: Innertube | null = null;
let lastSearchData: any = null;
let searchResultQueue: any[] = [];

function mapYtVideo(v: any) {
    const viewsMatch = v.view_count?.text?.replace(/\D/g, '');
    const views = viewsMatch ? parseInt(viewsMatch, 10) : 0;
    return {
        videoId: v.id,
        title: v.title?.text || '',
        artist: v.author?.name || '',
        duration: { seconds: v.duration?.seconds || 0, timestamp: v.length_text?.text || '' },
        thumbnailUrl: v.thumbnails?.[0]?.url || '',
        views: views,
        ago: v.published?.text || ''
    };
}

export async function searchYouTube(query: string): Promise<any[]> {
    try {
        if (!ytSession) {
            ytSession = await Innertube.create();
        }
        lastSearchData = await ytSession.search(query, { type: 'video' });
        
        const allVideos = lastSearchData.videos
            .filter((v: any) => v.type === 'Video')
            .map(mapYtVideo);

        const chunk = allVideos.slice(0, 20);
        searchResultQueue = allVideos.slice(20);
        
        return chunk;
    } catch (e) {
        console.error("youtubei.js error:", e);
        return [];
    }
}

export async function searchYouTubeMore(): Promise<any[]> {
    try {
        if (searchResultQueue.length > 0) {
            const chunk = searchResultQueue.slice(0, 20);
            searchResultQueue = searchResultQueue.slice(20);
            return chunk;
        }

        if (!lastSearchData || !lastSearchData.has_continuation) return [];
        lastSearchData = await lastSearchData.getContinuation();
        
        const vids = lastSearchData.videos || lastSearchData.items || lastSearchData.contents || [];
        const allVideos = vids
            .filter((v: any) => v.type === 'Video')
            .map(mapYtVideo);
            
        const chunk = allVideos.slice(0, 20);
        searchResultQueue = allVideos.slice(20);
        return chunk;
    } catch (e) {
        console.error("youtubei.js continuation error:", e);
        return [];
    }
}

export async function getYouTubeStreamUrl(videoId: string): Promise<string | null> {
    await ensureBinaries();
    const ytDlp = getYtDlpPath();
    const bundledBin = getBundledBinDir();
    const ffmpegPath = bundledBin;
    const nodePath = path.join(bundledBin, 'node.exe');

    return new Promise((resolve) => {
        const proc = spawn(ytDlp, [
            '--ffmpeg-location', ffmpegPath,
            '--js-runtimes', `node:${nodePath}`,
            '-g', 
            '-f', 'bestaudio', 
            `https://www.youtube.com/watch?v=${videoId}`
        ]);

        let stdout = '';
        proc.stdout.on('data', d => stdout += d.toString());

        proc.on('close', code => {
            if (code === 0 && stdout.trim()) {
                resolve(stdout.trim());
            } else {
                resolve(null);
            }
        });
    });
}

export async function getYouTubeSuggestions(query: string): Promise<string[]> {
    try {
        const res = await fetch(`https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&client=firefox&q=${encodeURIComponent(query)}`);
        if (!res.ok) return [];
        const data = await res.json();
        return data[1] || [];
    } catch {
        return [];
    }
}
