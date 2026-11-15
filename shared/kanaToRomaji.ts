import type {
  EnrichedLyricLine,
  LinePronunciationOverride,
  RubySegment,
} from './songTypes';
import type { LyricLanguage } from './lyricsLanguage';

const DIGRAPH_MAP: Record<string, string> = {
  // Standard palatalized morae (yoon)
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  // Extended modern digraphs (mainly from katakana loanwords)
  いぇ: 'ye',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ヴぁ: 'va', ヴぃ: 'vi', ヴぇ: 've', ヴぉ: 'vo',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
  くぁ: 'kwa',
  しぇ: 'she',
  じぇ: 'je',
  ちぇ: 'che',
  つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
  てぃ: 'ti', てゅ: 'tyu',
  でぃ: 'di', でゅ: 'dyu',
  とぅ: 'tu', どぅ: 'du',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', ふゅ: 'fyu',
};

const MONOGRAPH_MAP: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ポ: 'po', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
};

function toHiragana(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else if (input[i] === 'ヴ') {
      out += 'ゔ';
    } else {
      out += input[i];
    }
  }
  return out;
}

function consumeKanaMora(hira: string, index: number): { mora: string; length: number } | null {
  if (index + 1 < hira.length) {
    const pair = hira.slice(index, index + 2);
    if (DIGRAPH_MAP[pair]) {
      return { mora: DIGRAPH_MAP[pair], length: 2 };
    }
  }
  const single = hira[index];
  if (MONOGRAPH_MAP[single]) {
    return { mora: MONOGRAPH_MAP[single], length: 1 };
  }
  return null;
}

/**
 * Converts Hiragana/Katakana text to Hepburn romaji matching the app's spacing style.
 * Non-kana characters are preserved cleanly in place.
 */
export function kanaToHepburnRomaji(input: string): string {
  const hira = toHiragana(input);
  let result = '';
  let lastVowel = '';
  let i = 0;

  while (i < hira.length) {
    const ch = hira[i];

    // Sokuon (っ / ッ): doubles the next consonant (t before ch -> tch)
    if (ch === 'っ') {
      const next = consumeKanaMora(hira, i + 1);
      if (next && next.mora.length > 0) {
        if (next.mora.startsWith('ch')) {
          result += 't';
        } else if (/^[a-z]/.test(next.mora) && !/^[aeiou]/.test(next.mora)) {
          result += next.mora[0];
        }
      }
      i += 1;
      continue;
    }

    // Prolonged sound mark (ー): repeats the preceding vowel (matching cutlet defaults)
    if (ch === 'ー') {
      if (lastVowel) {
        result += lastVowel;
      }
      i += 1;
      continue;
    }

    const parsed = consumeKanaMora(hira, i);
    if (parsed) {
      result += parsed.mora;
      const vowelMatch = parsed.mora.match(/[aeiou]$/);
      lastVowel = vowelMatch ? vowelMatch[0] : '';
      i += parsed.length;
      continue;
    }

    result += input[i];
    if (/^\s$/.test(input[i])) {
      lastVowel = '';
    }
    i += 1;
  }

  return result;
}

const SKIP_STANDALONE_PUNCTUATION = /^[\s、。・「」『』（）()［］\[\]【】…—―~～,.;:!?！？'"’“”]+$/;
const ATTACH_WITHOUT_SPACE = /^[、。,.!?;:!?！？)\]）」』】]+$/;

/**
 * Derives a readable space-separated Hepburn romaji line from resolved RubySegments.
 */
export function deriveRomajiFromRuby(ruby: RubySegment[]): string {
  const parts: string[] = [];

  for (const seg of ruby) {
    const surface = seg.surface ?? '';
    const trimmedSurface = surface.trim();

    if (seg.furigana && seg.furigana.trim().length > 0) {
      const tokenRomaji = kanaToHepburnRomaji(seg.furigana.trim()).trim();
      if (tokenRomaji) {
        parts.push(tokenRomaji);
      }
      continue;
    }

    if (!trimmedSurface) continue;

    if (ATTACH_WITHOUT_SPACE.test(trimmedSurface)) {
      if (parts.length > 0) {
        const asciiPunct = trimmedSurface
          .replace(/、/g, ',')
          .replace(/。/g, '.')
          .replace(/！/g, '!')
          .replace(/？/g, '?');
        if (/^[,.!?]+$/.test(asciiPunct)) {
          parts[parts.length - 1] += asciiPunct;
        }
      }
      continue;
    }

    if (SKIP_STANDALONE_PUNCTUATION.test(trimmedSurface)) {
      continue;
    }

    const tokenRomaji = kanaToHepburnRomaji(trimmedSurface).trim();
    if (tokenRomaji) {
      parts.push(tokenRomaji);
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function cloneRubySegments(ruby: RubySegment[]): RubySegment[] {
  return ruby.map((seg) => ({
    surface: seg.surface,
    furigana: seg.furigana ?? null,
  }));
}

export function areRubySegmentsEqual(a?: RubySegment[], b?: RubySegment[]): boolean {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].surface !== b[i].surface || (a[i].furigana ?? null) !== (b[i].furigana ?? null)) {
      return false;
    }
  }
  return true;
}

export function isPronunciationOverrideEmpty(override: LinePronunciationOverride | undefined): boolean {
  if (!override) return true;
  return !override.ruby && !override.romajiCustom && override.romaji === undefined;
}

/**
 * Merges a LinePronunciationOverride onto a base auto-enriched lyric line.
 */
export function mergePronunciationOverride(
  base: EnrichedLyricLine,
  override?: LinePronunciationOverride,
  lang?: LyricLanguage,
): EnrichedLyricLine {
  if (!override) return base;

  let resolvedRuby = base.ruby;
  let rubyWasOverridden = false;

  if (Array.isArray(override.ruby) && override.ruby.length > 0) {
    const joinedSurface = override.ruby.map((seg) => seg.surface).join('');
    const baseJoinedSurface = base.ruby.map((seg) => seg.surface).join('');
    const normalizeSurface = (s: string) => s.replace(/\s+/g, '');
    const normOverride = normalizeSurface(joinedSurface);
    if (
      joinedSurface === base.original
      || joinedSurface === baseJoinedSurface
      || (
        normOverride.length > 0
        && (
          normOverride === normalizeSurface(baseJoinedSurface)
          || normOverride === normalizeSurface(base.original)
        )
      )
    ) {
      resolvedRuby = cloneRubySegments(override.ruby);
      rubyWasOverridden = !areRubySegmentsEqual(resolvedRuby, base.ruby);
    }
  }

  let resolvedRomaji = base.romaji;
  if (override.romajiCustom && typeof override.romaji === 'string') {
    resolvedRomaji = override.romaji;
  } else if (rubyWasOverridden && lang === 'ja') {
    resolvedRomaji = deriveRomajiFromRuby(resolvedRuby);
  } else if (typeof override.romaji === 'string' && !rubyWasOverridden && override.romajiCustom) {
    resolvedRomaji = override.romaji;
  }

  return {
    original: base.original,
    romaji: resolvedRomaji,
    ruby: resolvedRuby,
  };
}

/**
 * When a user edits a line's lyric text (oldText -> newText), carries over any
 * per-token manual furigana/pinyin overrides whose surface text still exists in newBase.
 */
export function carryOverPronunciationOverride(
  oldOverride: LinePronunciationOverride | undefined,
  oldBase: EnrichedLyricLine | undefined,
  newBase: EnrichedLyricLine,
  lang: LyricLanguage,
): LinePronunciationOverride | null {
  if (!oldOverride?.ruby || oldOverride.ruby.length === 0) {
    return null;
  }

  // Build map of surface -> custom furigana from tokens that differed from oldBase (or all non-null if oldBase missing)
  const customTokenReadings = new Map<string, string | null>();
  if (oldBase && areRubySegmentsEqual(
    oldOverride.ruby.map((s) => ({ surface: s.surface, furigana: null })),
    oldBase.ruby.map((s) => ({ surface: s.surface, furigana: null })),
  )) {
    for (let i = 0; i < oldOverride.ruby.length; i += 1) {
      const ovSeg = oldOverride.ruby[i];
      const baseSeg = oldBase.ruby[i];
      if ((ovSeg.furigana ?? null) !== (baseSeg.furigana ?? null)) {
        customTokenReadings.set(ovSeg.surface, ovSeg.furigana ?? null);
      }
    }
  } else {
    for (const ovSeg of oldOverride.ruby) {
      if (ovSeg.furigana !== null) {
        customTokenReadings.set(ovSeg.surface, ovSeg.furigana);
      }
    }
  }

  if (customTokenReadings.size === 0) {
    return null;
  }

  let changed = false;
  const carriedRuby: RubySegment[] = newBase.ruby.map((seg) => {
    if (customTokenReadings.has(seg.surface)) {
      const nextFurigana = customTokenReadings.get(seg.surface) ?? null;
      if (nextFurigana !== (seg.furigana ?? null)) {
        changed = true;
      }
      return { surface: seg.surface, furigana: nextFurigana };
    }
    return { surface: seg.surface, furigana: seg.furigana ?? null };
  });

  if (!changed) {
    return null;
  }

  return {
    ruby: carriedRuby,
    ...(lang === 'ja' ? { romaji: deriveRomajiFromRuby(carriedRuby), romajiCustom: false } : {}),
  };
}
