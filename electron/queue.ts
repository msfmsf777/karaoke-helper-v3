import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { writeAtomic } from './userData';

export interface QueueData {
    songIds: string[];
    currentIndex: number;
}

const QUEUE_FILE = 'playback_queue.json';

function getQueueFilePath(): string {
    return path.join(app.getPath('userData'), QUEUE_FILE);
}

export async function saveQueue(songIdsOrData: string[] | QueueData): Promise<void> {
    try {
        const queuePath = getQueueFilePath();
        const data: QueueData = Array.isArray(songIdsOrData)
            ? { songIds: songIdsOrData, currentIndex: -1 }
            : {
                songIds: Array.isArray(songIdsOrData?.songIds) ? songIdsOrData.songIds : [],
                currentIndex: typeof songIdsOrData?.currentIndex === 'number' ? songIdsOrData.currentIndex : -1,
            };
        await writeAtomic(queuePath, JSON.stringify(data, null, 2));
        console.log('[Queue] Saved queue to', queuePath);
    } catch (err) {
        console.error('[Queue] Failed to save queue', err);
    }
}

export async function loadQueue(): Promise<QueueData | null> {
    const queuePath = getQueueFilePath();
    try {
        const content = await fs.readFile(queuePath, 'utf-8');
        const data = JSON.parse(content);
        if (Array.isArray(data)) {
            console.log('[Queue] Loaded queue from', queuePath);
            return { songIds: data as string[], currentIndex: -1 };
        }
        if (data && typeof data === 'object' && Array.isArray((data as QueueData).songIds)) {
            console.log('[Queue] Loaded queue from', queuePath);
            return {
                songIds: (data as QueueData).songIds,
                currentIndex: typeof (data as QueueData).currentIndex === 'number' ? (data as QueueData).currentIndex : -1,
            };
        }
        console.error('[Queue] Queue file has invalid format, quarantining');
        await fs.copyFile(queuePath, `${queuePath}.corrupt-${Date.now()}`).catch(() => {});
        return null;
    } catch (err: any) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return null;
        }
        console.error('[Queue] Failed to load queue, quarantining', err);
        await fs.copyFile(queuePath, `${queuePath}.corrupt-${Date.now()}`).catch(() => {});
        return null;
    }
}
