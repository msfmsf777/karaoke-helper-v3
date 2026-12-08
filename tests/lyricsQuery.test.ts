import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { foldHanzi, hanziScript } from '../src/library/hanziVariants';
import { buildLyricsQuery, findLyrics, normalizeForMatch, rankLyricsResults, searchTypedLyrics, type LrcLibTrack } from '../src/library/lyricsQuery';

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
    it('finds レオ, looking past the exact lookup for a FIRST TAKE version (LRCLIB has none)', async () => {
        const log: string[] = [];
        const ranked = await findLyrics(replay(log), 'レオ / THE FIRST TAKE', '優里', 270.792);
        expect(log[0]).toMatch(/^\/api\/get\?/);
        expect(log.length).toBeLessThanOrEqual(4);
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

    it('matches 周杰倫 to 周杰伦 and picks his version of Mojito with the right length', async () => {
        const ranked = await findLyrics(replay(), 'Mojito', '周杰倫', 188.352);
        expect(ranked[0]).toMatchObject({ bestMatch: true, artistMatch: true, track: { id: 24714703, artistName: '周杰伦' } });
        expect(ranked.find((r) => r.track.artistName === 'Gionathan')?.bestMatch).toBe(false);
    });

    it('handles "Title - Artist" uploads from another channel', async () => {
        const ranked = await findLyrics(replay(), '高嶺の花子さん - back number フル', 'high_note Music Lounge', 292);
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: '高嶺の花子さん', artistName: 'back number' } });
    });
});

describe('version words', () => {
    it('keeps the words a cleaned search leaves out as hints', () => {
        expect(buildLyricsQuery('レオ / THE FIRST TAKE', '優里').hints).toEqual(['first', 'take']);
        expect(buildLyricsQuery('Lemon (Official Music Video)', '米津玄師').hints).toEqual([]);
        expect(buildLyricsQuery('夜明けと蛍 acoustic ver.', 'n-buna').hints).toEqual(['acoustic']);
    });

    it('ranks the labelled version first within the same length band', () => {
        const query = buildLyricsQuery('Neko THE FIRST TAKE', 'DISH//');
        const results = [track(1, 'Neko', 'DISH//', 274), track(2, 'Neko -The First Take Version', 'DISH//', 274), track(3, 'Neko', 'DISH//', 273, true, { albumName: '猫 / THE FIRST TAKE' })];
        expect(rankLyricsResults(results, query, 273).map((r) => r.track.id).slice(0, 2).sort()).toEqual([2, 3]);
        // Length still decides first: a labelled version of another length ranks below the right length.
        const far = rankLyricsResults([track(1, 'Neko', 'DISH//', 273), track(2, 'Neko -The First Take Version', 'DISH//', 330)], query, 273);
        expect(far[0].track.id).toBe(1);
    });

    it('finds the FIRST TAKE version of Neko on LRCLIB', async () => {
        const ranked = await findLyrics(replay(), 'Neko THE FIRST TAKE', 'DISH//', 273);
        expect(ranked[0].bestMatch).toBe(true);
        expect(ranked[0].track.name).toMatch(/first take/i);
    });

    it('does not require a version LRCLIB lacks (Bling-Bang-Bang-Born / THE FIRST TAKE)', async () => {
        const ranked = await findLyrics(replay(), 'Bling-Bang-Bang-Born / THE FIRST TAKE', 'Creepy Nuts', 172);
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: 'Bling-Bang-Bang-Born', artistName: 'Creepy Nuts' } });
    });
});

describe('searchTypedLyrics', () => {
    it('finds レオ when extra words make LRCLIB return nothing ("レオ 優里 first take")', async () => {
        const log: string[] = [];
        const ranked = await searchTypedLyrics(replay(log), 'レオ 優里 first take', 270.792, buildLyricsQuery('レオ / THE FIRST TAKE', '優里'));
        expect(log[0]).toBe('/api/search?q=%E3%83%AC%E3%82%AA+%E5%84%AA%E9%87%8C+first+take');
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: 'レオ', artistName: '優里', duration: 271 } });
    });

    it('searches the full stored title as shown in the box', async () => {
        const ranked = await searchTypedLyrics(replay(), 'レオ / THE FIRST TAKE 優里', 270.792, buildLyricsQuery('レオ / THE FIRST TAKE', '優里'));
        expect(ranked[0]).toMatchObject({ bestMatch: true, track: { name: 'レオ', duration: 271 } });
    });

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

describe('traditional and simplified Chinese', () => {
    it('folds traditional characters for matching and tells the two scripts apart', () => {
        expect(normalizeForMatch('周杰倫')).toBe(normalizeForMatch('周杰伦'));
        expect(foldHanzi('告白氣球 レオ')).toBe('告白气球 レオ');
        expect(hanziScript('告白氣球')).toBe(1);
        expect(hanziScript('告白气球')).toBe(-1);
        // 台 and 后 are written the same way in both scripts; Japanese and Latin text has no lean.
        expect(hanziScript('台北以后')).toBe(0);
        expect(hanziScript('夜に駆ける Mojito')).toBe(0);
    });

    it('breaks a tie toward the script of the search, before the length difference', () => {
        const results = [track(1, '告白气球', '周杰伦', 215.5), track(2, '告白氣球', '周杰倫', 216.5)];
        expect(rankLyricsResults(results, buildLyricsQuery('告白氣球', '周杰倫'), 215).map((r) => r.track.id)).toEqual([2, 1]);
        expect(rankLyricsResults(results, buildLyricsQuery('告白气球', '周杰伦'), 215).map((r) => r.track.id)).toEqual([1, 2]);
        // Both are the same song: both count as best matches.
        expect(rankLyricsResults(results, buildLyricsQuery('告白氣球', '周杰倫'), 215).every((r) => r.bestMatch)).toBe(true);
    });

    it('uses the script of the typed text, or the song script when the typed text has none', async () => {
        const results = [track(1, '告白气球', '周杰伦', 215.5), track(2, '告白氣球', '周杰倫', 216.5)];
        const get = async () => results;
        const song = buildLyricsQuery('告白氣球', '周杰倫');
        expect((await searchTypedLyrics(get, '告白气球', 215, song)).map((r) => r.track.id)).toEqual([1, 2]);
        expect((await searchTypedLyrics(get, 'Love Confession Jay Chou', 215, song)).map((r) => r.track.id)).toEqual([2, 1]);
    });
});
