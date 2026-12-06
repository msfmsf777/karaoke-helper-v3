/**
 * Peak envelope of mono samples: the largest |sample| in each of `bucketCount` equal slices (every `stride`-th sample
 * is read), normalised so the loudest bucket is 1.
 */
export function computePeaks(samples: Float32Array, bucketCount: number, stride = 4): number[] {
    if (bucketCount <= 0 || samples.length === 0) return [];
    const step = Math.max(1, Math.floor(samples.length / bucketCount));
    const peaks: number[] = [];
    for (let i = 0; i < bucketCount; i++) {
        let max = 0;
        const start = i * step;
        const end = Math.min(start + step, samples.length);
        for (let j = start; j < end; j += stride) {
            const val = Math.abs(samples[j]);
            if (val > max) max = val;
        }
        peaks.push(max);
    }
    let top = 0.01;
    for (const p of peaks) if (p > top) top = p;
    return peaks.map((p) => Math.min(1, p / top));
}

/** Fetch and decode an audio file to 16 kHz mono samples (channel 0). */
export async function decodeMono16k(url: string): Promise<Float32Array> {
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const audioCtx = new AudioContextClass({ sampleRate: 16000 });
    try {
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        return audioBuffer.getChannelData(0);
    } finally {
        void audioCtx.close();
    }
}
