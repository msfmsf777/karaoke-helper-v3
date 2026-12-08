import { foldHanzi, hanziScript } from './hanziVariants';

// Smarter LRCLIB lyrics search: clean a stored song title into search terms, run a short fixed sequence of
// requests, and rank the merged results. Pure apart from the injected `getJson`, so it can be tested with fixtures.

export interface LrcLibTrack {
    id: number;
    name: string;
    artistName: string;
    albumName: string;
    duration: number;
    instrumental: boolean;
    plainLyrics: string;
    syncedLyrics: string;
}

export interface LyricsQuery {
    /** Best guess at the song title. */
    title: string;
    /** Best guess at the artist ('' when unknown). */
    artist: string;
    /** Cleaned title and artist words for a free-text search. */
    text: string;
    /** Every part of the title that might be the song name, for ranking. */
    titleCandidates: string[];
    /** Every part that might be the artist, for ranking. */
    artistCandidates: string[];
    /** Words left out of the search that may name the version (e.g. "first", "take", "live"), compared form. */
    hints: string[];
}

export interface RankedTrack {
    track: LrcLibTrack;
    titleMatch: boolean;
    artistMatch: boolean;
    /** Seconds between the result and the song's audio; null when either length is unknown. */
    durationDiff: number | null;
    /** Same song and within 2 s of the audio. */
    bestMatch: boolean;
}

const BEST_MATCH_SECONDS = 2;

// Tags found in video titles that are not part of the song name.
const TAGS = [
    'official\\s*(?:music\\s*)?(?:video|mv|audio|lyrics?\\s*video|visualizer)',
    'music\\s*video', 'lyrics?\\s*video', 'lyrics?', 'mv', 'pv', '4k', 'hd', 'hq',
    'the\\s*first\\s*take', 'first\\s*take',
    'acoustic\\s*(?:ver(?:sion)?\\.?|cover)?', '(?:full|short|tv)\\s*(?:ver(?:sion)?\\.?|size)', 'ver(?:sion)?\\.',
    'covered\\s*by', 'cover(?:ed)?', 'karaoke', 'instrumental', 'off\\s*vocal',
    '歌ってみた', '弾き語り', 'フル', '歌詞付き', '中字', '動態歌詞', '动态歌词',
];
const TAG_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${TAGS.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const BRACKETS_RE = /\([^()]*\)|\[[^\]]*\]|【[^】]*】|〔[^〕]*〕|〈[^〉]*〉|《[^》]*》/gu;
const QUOTED_RE = /[『「]([^』」]+)[』」]/u;
const SEPARATOR_RE = /\s*[/|｜]\s*|\s+[-~～]\s+/u;
const ARTIST_SPLIT_RE = /\s+(?:x|×|&|and|feat\.?|ft\.?|with|\/)\s+|[,、]/iu;
const DATE_RE = /(?<![\p{L}\p{N}])\d{6,8}(?![\p{L}\p{N}])/gu;

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-–—~.。・:|/]+|[\s\-–—~.。・:|/]+$/g, '').trim();

/** Comparable form: width-folded, traditional Chinese folded to simplified, lower case, letters and digits only. */
export const normalizeForMatch = (s: string) => foldHanzi(s.normalize('NFKC')).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const sameName = (a: string, b: string) => {
    const x = normalizeForMatch(a);
    const y = normalizeForMatch(b);
    return x.length > 0 && y.length > 0 && (x === y || (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x))));
};

const stripTags = (s: string) => tidy(s.replace(BRACKETS_RE, ' ').replace(TAG_RE, ' ').replace(DATE_RE, ' '));

// Words in titles that say nothing about which version a recording is.
const NOISE_WORDS = new Set([
    'official', 'music', 'video', 'mv', 'pv', 'audio', 'lyric', 'lyrics', 'visualizer', '4k', 'hd', 'hq', 'ver', 'version',
    'the', 'from', 'feat', 'ft', 'with', 'and', 'by', 'full', 'short', 'size', 'tv', 'covered', 'karaoke', 'instrumental', 'off',
    'vocal', '歌詞付き', '中字', '動態歌詞', '动态歌词', 'フル',
].map((w) => w.toLowerCase()));

/** Words of a title or typed search that the cleaned search left out, kept to rank versions (THE FIRST TAKE, live…). */
function versionHints(raw: string, kept: string[]): string[] {
    const keptText = kept.map(normalizeForMatch).join(' ');
    const words = raw.normalize('NFKC').split(/[\s/|｜()[\]【】〔〕〈〉《》『』「」\-~～・:,、]+/u).map(normalizeForMatch);
    return [...new Set(words.filter((w) => w && !NOISE_WORDS.has(w) && !/^\d+$/.test(w) && !keptText.includes(w)))];
}

/** Splits a stored title (often a video title) and artist (often a channel name) into search terms. */
export function buildLyricsQuery(rawTitle: string, rawArtist = ''): LyricsQuery {
    const title = rawTitle.normalize('NFKC').replace(/[‐-―−]/g, '-');
    // Artists keep their punctuation (e.g. "DISH//"); only tags and credits are removed.
    const artistPieces = rawArtist.normalize('NFKC').replace(BRACKETS_RE, ' ').replace(TAG_RE, ' ')
        .split(ARTIST_SPLIT_RE).map((a) => a.replace(/\s+/g, ' ').trim()).filter(Boolean);

    // 『糸』acoustic cover. → 糸, when nothing else is left outside the quotes.
    const quoted = QUOTED_RE.exec(title)?.[1];
    const outside = quoted !== undefined ? stripTags(title.replace(QUOTED_RE, ' ')) : '';
    const base = quoted !== undefined && !outside ? quoted : title.replace(/[『』「」]/g, ' ');

    const separator = SEPARATOR_RE.exec(stripTags(base))?.[0].trim() ?? '';
    const parts = stripTags(base).split(SEPARATOR_RE).map(stripTags).filter(Boolean);
    const isArtist = (p: string) => artistPieces.some((a) => sameName(a, p));
    const named = parts.filter((p) => !isArtist(p));
    const artistParts = parts.filter(isArtist);

    let songTitle = named[0] ?? parts[0] ?? stripTags(base);
    let artist = artistParts[0] ?? artistPieces[0] ?? '';
    if (named.length >= 2) {
        // Two names and no known artist among them: "Artist - Title" or "Title / Artist".
        const [first, second] = named;
        if (separator === '-' || separator === '~' || separator === '～') {
            songTitle = second;
            artist = first;
        } else {
            songTitle = first;
            artist = second;
        }
    }
    // When the title already names the artist, the stored artist is usually the uploading channel: leave it out.
    const textParts = named.length >= 2 ? named : [...named, ...(artistParts[0] ? [artistParts[0]] : artistPieces.slice(0, 1))];
    // "情緒廢物 Emotional Waste": the title in each script on its own.
    const scripts = songTitle.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー々]+(?:\s+[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー々]+)*|[\p{Script=Latin}\d][\p{Script=Latin}\d'’.!?&-]*(?:\s+[\p{Script=Latin}\d][\p{Script=Latin}\d'’.!?&-]*)*/gu) ?? [];
    const scriptTitles = scripts.length >= 2 ? scripts.map(tidy).filter(Boolean) : [];
    return {
        title: songTitle,
        artist,
        text: tidy([...new Set(textParts)].join(' ')),
        titleCandidates: [...new Set([songTitle, ...named, ...scriptTitles, ...(quoted ? [quoted] : [])])],
        artistCandidates: [...new Set([artist, ...artistParts, ...artistPieces, ...named.filter((p) => p !== songTitle)].filter(Boolean))],
        hints: versionHints(title, [...parts, ...artistPieces]),
    };
}

/**
 * Songs with lyrics first, then same title, same artist, length band, version words and synced lyrics. Remaining ties go to the
 * result written in the same Chinese script as the search (traditional or simplified), then to the closest length.
 */
export function rankLyricsResults(results: LrcLibTrack[], query: LyricsQuery, audioDuration?: number | null): RankedTrack[] {
    const seen = new Set<number>();
    const ranked: RankedTrack[] = [];
    for (const track of results) {
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        const titleMatch = query.titleCandidates.some((c) => sameName(c, track.name ?? ''));
        const artistMatch = query.artistCandidates.some((c) => sameName(c, track.artistName ?? ''));
        const durationDiff = audioDuration && track.duration ? Math.abs(track.duration - audioDuration) : null;
        ranked.push({ track, titleMatch, artistMatch, durationDiff, bestMatch: titleMatch && durationDiff !== null && durationDiff <= BEST_MATCH_SECONDS });
    }
    // Once the artist is confirmed by a result, a same-titled song by someone else is never the best match.
    if (ranked.some((r) => r.titleMatch && r.artistMatch)) {
        for (const r of ranked) r.bestMatch = r.bestMatch && r.artistMatch;
    }
    // Length bands: same version, near, same song but another cut, far (e.g. a live medley).
    const bucket = (d: number | null) => (d === null ? 2 : d <= BEST_MATCH_SECONDS ? 0 : d <= 5 ? 1 : d <= 15 ? 2 : 3);
    const noLyrics = (t: LrcLibTrack) => t.instrumental || (!t.syncedLyrics && !t.plainLyrics);
    // The script typed or stored for the song; a Latin search for a known song falls back to the song's names.
    const lean = hanziScript(query.text) || hanziScript([...query.titleCandidates, ...query.artistCandidates].join(' '));
    const sameScript = (t: LrcLibTrack) => lean * hanziScript(`${t.name ?? ''} ${t.artistName ?? ''}`);
    // Version words from the title or search ("THE FIRST TAKE", "live"…) found in the result's name or album.
    const hintScore = new Map(ranked.map((r) => [r, hintMatches(r.track, query)]));
    return ranked.sort((a, b) =>
        Number(noLyrics(a.track)) - Number(noLyrics(b.track))
        || Number(b.titleMatch) - Number(a.titleMatch)
        || Number(b.artistMatch) - Number(a.artistMatch)
        || bucket(a.durationDiff) - bucket(b.durationDiff)
        || hintScore.get(b)! - hintScore.get(a)!
        || Number(!!b.track.syncedLyrics) - Number(!!a.track.syncedLyrics)
        || sameScript(b.track) - sameScript(a.track)
        || (a.durationDiff ?? 0) - (b.durationDiff ?? 0));
}

/** How many of the query's version words the result's name or album contains. */
const hintMatches = (track: LrcLibTrack, query: LyricsQuery) => {
    const text = normalizeForMatch(`${track.name ?? ''} ${track.albumName ?? ''}`);
    return query.hints.filter((h) => text.includes(h)).length;
};

/** The search can stop: a best match on top that also carries the version words, when there are any. */
const settled = (ranked: RankedTrack[], query: LyricsQuery) =>
    Boolean(ranked[0]?.bestMatch) && (query.hints.length === 0 || hintMatches(ranked[0].track, query) > 0);

/** Fetches JSON from an LRCLIB API path (e.g. "/api/search?q=…"); resolves null for "not found". */
export type LrcLibGet = (pathAndQuery: string) => Promise<unknown>;

const params = (o: Record<string, string>) => new URLSearchParams(o).toString();

/**
 * Finds lyrics for a song in at most four requests, stopping once a best match turns up (one carrying the title's
 * version words, such as "THE FIRST TAKE", when there are any):
 * exact lookup by title + artist + length, field search by title + artist, free-text search by the cleaned
 * title and artist, then by the title alone (the other name when the title had two, e.g. "Title - Artist").
 */
export async function findLyrics(getJson: LrcLibGet, rawTitle: string, rawArtist = '', audioDuration?: number | null): Promise<RankedTrack[]> {
    const query = buildLyricsQuery(rawTitle, rawArtist);
    const steps: string[] = [];
    if (query.artist && audioDuration) {
        steps.push(`/api/get?${params({ track_name: query.title, artist_name: query.artist, duration: String(Math.round(audioDuration)) })}`);
    }
    if (query.artist) steps.push(`/api/search?${params({ track_name: query.title, artist_name: query.artist })}`);
    if (query.text) steps.push(`/api/search?${params({ q: query.text })}`);
    const lastTitle = query.titleCandidates.find((c) => c !== query.title) ?? query.title;
    if (lastTitle && lastTitle !== query.text) steps.push(`/api/search?${params({ q: lastTitle })}`);

    const found: LrcLibTrack[] = [];
    let ranked: RankedTrack[] = [];
    for (const step of steps) {
        const data = await getJson(step);
        if (Array.isArray(data)) found.push(...(data as LrcLibTrack[]));
        else if (data && typeof data === 'object' && 'id' in data) found.push(data as LrcLibTrack);
        ranked = rankLyricsResults(found, query, audioDuration);
        if (settled(ranked, query)) break;
    }
    return ranked;
}

/**
 * A search typed by the user. LRCLIB only returns results containing every word, so extra words (e.g. "first take")
 * can empty a search: the text runs as typed and without tag words, then (until a best match turns up) by title and
 * artist fields and by the title alone. Words left out still rank versions. Ranked against what was typed and, when
 * the search is for a known song, against that song too.
 */
export async function searchTypedLyrics(getJson: LrcLibGet, typed: string, audioDuration?: number | null, song?: LyricsQuery): Promise<RankedTrack[]> {
    const text = typed.trim();
    const query = buildLyricsQuery(text);
    const merged: LyricsQuery = {
        ...query,
        titleCandidates: [...new Set([...query.titleCandidates, text, ...(song?.titleCandidates ?? [])])],
        artistCandidates: [...new Set([...query.artistCandidates, ...(song?.artistCandidates ?? [])])],
        hints: [...new Set([...query.hints, ...(song?.hints ?? [])])],
    };
    // When the text names the known song, its title and artist make the field search.
    const has = (s: string) => Boolean(s) && normalizeForMatch(text).includes(normalizeForMatch(s));
    const fieldTitle = song && has(song.title) ? song.title : query.title;
    const fieldArtist = song && has(song.title) && has(song.artist) ? song.artist : query.artist;
    const steps = [`/api/search?${params({ q: text })}`];
    if (query.text && query.text !== text) steps.push(`/api/search?${params({ q: query.text })}`);
    const more: string[] = [];
    if (fieldTitle) more.push(`/api/search?${params(fieldArtist ? { track_name: fieldTitle, artist_name: fieldArtist } : { track_name: fieldTitle })}`);
    if (fieldTitle && fieldTitle !== query.text) more.push(`/api/search?${params({ q: fieldTitle })}`);

    const found: LrcLibTrack[] = [];
    let ranked: RankedTrack[] = [];
    for (const step of [...new Set([...steps, ...more])]) {
        if (more.includes(step) && !steps.includes(step) && settled(ranked, merged)) break;
        const data = await getJson(step);
        if (Array.isArray(data)) found.push(...(data as LrcLibTrack[]));
        ranked = rankLyricsResults(found, merged, audioDuration);
    }
    return ranked;
}
