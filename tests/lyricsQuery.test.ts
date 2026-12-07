import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildLyricsQuery, findLyrics, rankLyricsResults, searchTypedLyrics, type LrcLibTrack } from '../src/library/lyricsQuery';

// LRCLIB responses recorded for a few library songs (lyrics replaced by short markers).
const recorded: Record<string, unknown> = JSON.parse(fs.readFileSync(path.join(__dirname, 'lrclibResponses.fixture.json'), 'utf8'));
const replay = (log: string[] = []) => async (p: string) => {
    log.push(p);
    if (!(p in recorded)) throw new Error(`not recorded: ${p}`);
    return recorded[p];
};

const track = (id: number, name: string, artistName: string, duration: number, synced = true, extra: Partial<LrcLibTrack> = {}): LrcLibTrack => ({
    id, name, artistName, albumName: '', duration, instrumental: false, plainLyrics: 'x', syncedLyrics: synced ? '[00:01.00] x' : '', ...extra,
});

describe('buildLyricsQuery', () => {
    it('drops THE FIRST TAKE and keeps the artist', () => {
        expect(buildLyricsQuery('レオ / THE FIRST TAKE', '優里')).toMatchObject({ title: 'レオ', artist: '優里', text: 'レオ 優里' });
        expect(buildLyricsQuery('Neko THE FIRST TAKE', 'DISH//')).toMatchObject({ title: 'Neko', artist: 'DISH//' });
    });

    it('drops bracketed tags like (Official MV), 【歌ってみた】 and [Music Bank]', () => {
        expect(buildLyricsQuery('夜に駆ける (Official MV)', 'YOASOBI').title).toBe('夜に駆ける');
        expect(buildLyricsQuery('【歌ってみた】夜に駆ける【Cover】', 'Someone').title).toBe('夜に駆ける');
        expect(buildLyricsQuery('夜明けと蛍（cover）', '小廻こま').title).toBe('夜明けと蛍');
        expect(buildLyricsQuery('Shape of You [Official Lyric Video] 4K', 'Ed Sheeran').text).toBe('Shape of You Ed Sheeran');
    });

    it('takes the name in 『』 when only tags are outside it', () => {
        expect(buildLyricsQuery('『糸』acoustic cover.', '優里').title).toBe('糸');
    });

    it('splits "Artist - Title" and "Title / Artist", and leaves a channel name out of the text', () => {
        expect(buildLyricsQuery('back number - 高嶺の花子さん', 'UNIVERSAL MUSIC JAPAN')).toMatchObject({ title: '高嶺の花子さん', artist: 'back number', text: 'back number 高嶺の花子さん' });
        expect(buildLyricsQuery('YOASOBI - アイドル / THE FIRST TAKE')).toMatchObject({ title: 'アイドル', artist: 'YOASOBI' });
        expect(buildLyricsQuery('Super Shy - NewJeans (뉴진스) [Music Bank] | KBS WORLD TV 230721', 'KBS WORLD TV')).toMatchObject({ text: 'Super Shy NewJeans' });
    });

    it('uses the first artist of " X " and feat. credits', () => {
        expect(buildLyricsQuery('썸 (Some)', 'SoYou X Jung Gi Go')).toMatchObject({ title: '썸', artist: 'SoYou' });
        expect(buildLyricsQuery('Despacito', 'Luis Fonsi feat. Daddy Yankee').artist).toBe('Luis Fonsi');
    });

    it('keeps plain titles as they are', () => {
        expect(buildLyricsQuery('Bling‐Bang‐Bang‐Born', 'Creepy Nuts').title).toBe('Bling-Bang-Bang-Born');
        expect(buildLyricsQuery('太陽與地球', '盧廣仲')).toMatchObject({ title: '太陽與地球', text: '太陽與地球 盧廣仲' });
    });

    it('offers each script of a bilingual title as a candidate', () => {
        expect(buildLyricsQuery('情緒廢物 Emotional Waste', '玥Itsuki').titleCandidates).toEqual(['情緒廢物 Emotional Waste', '情緒廢物', 'Emotional Waste']);
    });
});

describe('rankLyricsResults', () => {
    const query = buildLyricsQuery('ヒロイン', 'back number');

    it('puts the same song by the same artist first, then the closest length, then synced', () => {
        const ranked = rankLyricsResults([
            track(1, 'ヒロイン', 'BUCK-TICK', 264),
            track(2, 'ヒロイン', 'back number', 370),
            track(3, 'ヒロイン', 'back number', 269, false),
            track(4, 'Other', 'back number', 264),
            track(5, 'ヒロイン', 'back number', 265),
        ], query, 264);
        expect(ranked.map((r) => r.track.id)).toEqual([5, 3, 2, 1, 4]);
        expect(ranked[0].bestMatch).toBe(true);
    });

    it('never marks a same-titled song by another artist as the best match once the artist is confirmed', () => {
        const ranked = rankLyricsResults([track(1, 'ヒロイン', 'BUCK-TICK', 264), track(2, 'ヒロイン', 'back number', 300)], query, 264);
        expect(ranked[0].track.id).toBe(2);
        expect(ranked.some((r) => r.bestMatch)).toBe(false);
    });

    it('puts instrumental entries last, removes duplicates, and has no best match without a length', () => {
        const ranked = rankLyricsResults([
            track(1, 'ヒロイン', 'back number', 264, true, { instrumental: true }),
            track(2, 'ヒロイン', 'back number', 280),
            track(2, 'ヒロイン', 'back number', 280),
        ], query, null);
        expect(ranked.map((r) => r.track.id)).toEqual([2, 1]);
        expect(ranked[0].bestMatch).toBe(false);
    });
});

describe('findLyrics (recorded LRCLIB responses)', () => {
    it('finds レオ with one exact lookup', async () => {
        const log: string[] = [];
        const ranked = await findLyrics(replay(log), 'レオ / THE FIRST TAKE', '優里', 270.792);
        expect(log).toHaveLength(1);
        expect(log[0]).toMatch(/^\/api\/get\?/);
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: 'レオ', artistName: '優里' } });
        expect(Math.abs(ranked[0].track.duration - 270.792)).toBeLessThanOrEqual(2);
    });

    it('finds 썸 though the stored artist is romanized, within four requests', async () => {
        const log: string[] = [];
        const ranked = await findLyrics(replay(log), '썸 (Some)', 'SoYou X Jung Gi Go', 211.488);
        expect(log.length).toBeLessThanOrEqual(4);
        expect(ranked[0].bestMatch).toBe(true);
        expect(ranked[0].track.name).toContain('썸');
    });

    it('ranks back number\'s ヒロイン above the same-titled BUCK-TICK song of the same length', async () => {
        const ranked = await findLyrics(replay(), 'ヒロイン', 'back number', 264);
        expect(ranked[0].track.artistName).toBe('back number');
        expect(ranked.findIndex((r) => r.track.artistName === 'BUCK-TICK')).toBeGreaterThan(0);
        expect(ranked[0].bestMatch).toBe(false);
    });

    it('picks the right length of Despacito', async () => {
        const ranked = await findLyrics(replay(), 'Despacito', 'Luis Fonsi', 282);
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: 'Despacito', artistName: 'Luis Fonsi' } });
    });

    it('handles "Title - Artist" uploads from another channel', async () => {
        const ranked = await findLyrics(replay(), '高嶺の花子さん - back number フル', 'high_note Music Lounge', 292);
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: '高嶺の花子さん', artistName: 'back number' } });
    });
});

describe('searchTypedLyrics', () => {
    it('runs the typed text and ranks against the song being searched for', async () => {
        const log: string[] = [];
        const results: Record<string, LrcLibTrack[]> = {
            '/api/search?q=hiroin+back+number': [track(1, 'ヒロイン', 'BUCK-TICK', 264), track(2, 'ヒロイン', 'back number', 265)],
        };
        const ranked = await searchTypedLyrics(async (p) => { log.push(p); return results[p] ?? []; }, 'hiroin back number', 264, buildLyricsQuery('ヒロイン', 'back number'));
        expect(log[0]).toBe('/api/search?q=hiroin+back+number');
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { id: 2 } });
    });
});
