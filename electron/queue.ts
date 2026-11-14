import { app } from 'electron';
import path from 'node:path';
import { writeAtomic, readJsonWithRecovery } from './userData';

export interface QueueData {
    songIds: string[];
    currentIndex: number;
}

const QUEUE_FILE = 'playback_queue.json';

function getQueueFilePath(): string {
    return path.join(app.getPath('userData'), QUEUE_FILE);
}

function isValidQueuePayload(parsed: unknown): parsed is QueueData | string[] {
    return Array.isArray(parsed) || Boolean(parsed && typeof parsed === 'object' && Array.isArray((parsed as QueueData).songIds));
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
        await writeAtomic(queuePath, JSON.stringify(data, null, 2), {
            backupLabel: 'queue',
            validateExisting: isValidQueuePayload,
        });
        console.log('[Queue] Saved queue to', queuePath);
    } catch (err) {
        console.error('[Queue] Failed to save queue', err);
    }
}

export async function loadQueue(): Promise<QueueData | null> {
    const queuePath = getQueueFilePath();
    try {
        const res = await readJsonWithRecovery<QueueData | string[]>(queuePath, {
            label: 'queue',
            validate: isValidQueuePayload,
        });
        if (!res.data) {
            return null;
        }
        if (Array.isArray(res.data)) {
            console.log('[Queue] Loaded queue from', queuePath);
            return { songIds: res.data as string[], currentIndex: -1 };
        }
        console.log('[Queue] Loaded queue from', queuePath);
        return {
            songIds: res.data.songIds,
            currentIndex: typeof res.data.currentIndex === 'number' ? res.data.currentIndex : -1,
        };
    } catch (err) {
        console.error('[Queue] Failed to load queue', err);
        return null;
    }
}
