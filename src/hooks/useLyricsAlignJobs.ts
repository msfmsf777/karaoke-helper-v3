import { useSyncExternalStore } from 'react';
import type { LyricsAlignJob } from '../../shared/lyricsAlignTypes';

export const isLyricsAlignActive = (job: LyricsAlignJob) =>
    job.status === 'queued' || job.status === 'finding' || job.status === 'waiting-separation' || job.status === 'setup' || job.status === 'running';

/** A finished run the user should look at (amber dot until it is opened or dismissed). */
export const lyricsAlignNeedsReview = (job: LyricsAlignJob) =>
    job.status === 'done' && !job.seen && (job.outcome === 'review' || job.outcome === 'mismatch' || (job.outcome === 'needs-lyrics' && Boolean(job.find)) || (job.outcome === 'written' && (job.toCheck ?? 0) > 0));

// One shared subscription, so every song row can read the jobs without an IPC call of its own.
let jobs: LyricsAlignJob[] = [];
let started = false;
const listeners = new Set<() => void>();
const setJobs = (next: LyricsAlignJob[]) => {
    jobs = next;
    listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const api = window.khelper?.lyricsAlign;
    if (!started && api) {
        started = true;
        api.subscribeJobs(setJobs);
        void api.getJobs().then(setJobs);
    }
    return () => { listeners.delete(listener); };
};
const getSnapshot = () => jobs;

export function useLyricsAlignJobs(): LyricsAlignJob[] {
    return useSyncExternalStore(subscribe, getSnapshot);
}
