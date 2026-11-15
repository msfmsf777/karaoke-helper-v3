import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  areRubySegmentsEqual,
  carryOverPronunciationOverride,
  deriveRomajiFromRuby,
  isPronunciationOverrideEmpty,
  kanaToHepburnRomaji,
  mergePronunciationOverride,
} from '../shared/kanaToRomaji.ts';
import type { EnrichedLyricLine, LinePronunciationOverride } from '../shared/songTypes.ts';

describe('kanaToHepburnRomaji & deriveRomajiFromRuby', () => {
  it('converts hiragana and katakana digraphs, sokuon, and chōonpu into Hepburn romaji', () => {
    assert.equal(kanaToHepburnRomaji('きょう'), 'kyou');
    assert.equal(kanaToHepburnRomaji('きっと'), 'kitto');
    assert.equal(kanaToHepburnRomaji('まっちゃ'), 'matcha');
    assert.equal(kanaToHepburnRomaji('スーパー'), 'suupaa');
    assert.equal(kanaToHepburnRomaji('シャシン'), 'shashin');
  });

  it('derives clean space-separated romaji from ruby segments with punctuation attached', () => {
    const romaji = deriveRomajiFromRuby([
      { surface: '明日', furigana: 'あした' },
      { surface: 'は', furigana: null },
      { surface: '晴れる', furigana: 'はれる' },
      { surface: 'かな', furigana: null },
      { surface: '？', furigana: null },
    ]);

    assert.equal(romaji, 'ashita ha hareru kana?');
  });
});

describe('mergePronunciationOverride', () => {
  const baseJaLine: EnrichedLyricLine = {
    original: '今日は空へ',
    romaji: 'kyou ha sora he',
    ruby: [
      { surface: '今日', furigana: 'きょう' },
      { surface: 'は', furigana: null },
      { surface: '空', furigana: 'そら' },
      { surface: 'へ', furigana: null },
    ],
  };

  it('returns base line untouched when no override is supplied', () => {
    const merged = mergePronunciationOverride(baseJaLine, undefined, 'ja');
    assert.deepEqual(merged, baseJaLine);
  });

  it('automatically derives updated Japanese romaji when furigana changes without romajiCustom', () => {
    const override: LinePronunciationOverride = {
      ruby: [
        { surface: '今日', furigana: 'きょう' },
        { surface: 'は', furigana: null },
        { surface: '空', furigana: 'てん' },
        { surface: 'へ', furigana: null },
      ],
    };

    const merged = mergePronunciationOverride(baseJaLine, override, 'ja');
    assert.equal(merged.ruby[2]?.furigana, 'てん');
    assert.equal(merged.romaji, 'kyou ha ten he');
  });

  it('preserves explicit custom romaji over ruby-derived romaji', () => {
    const override: LinePronunciationOverride = {
      ruby: [
        { surface: '今日', furigana: 'きょう' },
        { surface: 'は', furigana: null },
        { surface: '空', furigana: 'てん' },
        { surface: 'へ', furigana: null },
      ],
      romaji: 'kyo wa ten e',
      romajiCustom: true,
    };

    const merged = mergePronunciationOverride(baseJaLine, override, 'ja');
    assert.equal(merged.ruby[2]?.furigana, 'てん');
    assert.equal(merged.romaji, 'kyo wa ten e');
  });

  it('ignores stale ruby override when surface text no longer matches base original', () => {
    const staleOverride: LinePronunciationOverride = {
      ruby: [{ surface: '古い歌詞', furigana: 'ふるいかし' }],
    };

    const merged = mergePronunciationOverride(baseJaLine, staleOverride, 'ja');
    assert.deepEqual(merged, baseJaLine);
  });

  it('applies Mandarin pinyin overrides without clobbering romaji', () => {
    const baseZh: EnrichedLyricLine = {
      original: '重逢',
      romaji: '',
      ruby: [
        { surface: '重', furigana: 'zhòng' },
        { surface: '逢', furigana: 'féng' },
      ],
    };
    const merged = mergePronunciationOverride(
      baseZh,
      {
        ruby: [
          { surface: '重', furigana: 'chóng' },
          { surface: '逢', furigana: 'féng' },
        ],
      },
      'zh',
    );
    assert.equal(merged.ruby[0]?.furigana, 'chóng');
    assert.equal(merged.romaji, '');
  });

  it('preserves Japanese furigana overrides when base original contains spaces stripped by MeCab', () => {
    const baseWithSpaces: EnrichedLyricLine = {
      original: '夢ならば どれほど　よかった',
      romaji: 'yume naraba dorehodo yokatta',
      ruby: [
        { surface: '夢', furigana: 'ゆめ' },
        { surface: 'ならば', furigana: null },
        { surface: 'どれほど', furigana: null },
        { surface: 'よかった', furigana: null },
      ],
    };
    const override: LinePronunciationOverride = {
      ruby: [
        { surface: '夢', furigana: 'ドリーム' },
        { surface: 'ならば', furigana: null },
        { surface: 'どれほど', furigana: null },
        { surface: 'よかった', furigana: null },
      ],
    };

    const merged = mergePronunciationOverride(baseWithSpaces, override, 'ja');
    assert.equal(merged.ruby[0]?.furigana, 'ドリーム');
    assert.equal(merged.romaji, 'doriimu naraba dorehodo yokatta');
  });
});

describe('carryOverPronunciationOverride & segment helpers', () => {
  it('carries over token-level custom readings across lyric text edits and derives new romaji', () => {
    const oldBase: EnrichedLyricLine = {
      original: '空を見上げて',
      romaji: 'sora wo miagete',
      ruby: [
        { surface: '空', furigana: 'そら' },
        { surface: 'を', furigana: null },
        { surface: '見上げて', furigana: 'みあげて' },
      ],
    };
    const oldOverride: LinePronunciationOverride = {
      ruby: [
        { surface: '空', furigana: 'てん' },
        { surface: 'を', furigana: null },
        { surface: '見上げて', furigana: 'みあげて' },
      ],
      romaji: 'ten wo miagete',
    };
    const newBase: EnrichedLyricLine = {
      original: '青い空を見よう',
      romaji: 'aoi sora wo miyou',
      ruby: [
        { surface: '青い', furigana: 'あおい' },
        { surface: '空', furigana: 'そら' },
        { surface: 'を', furigana: null },
        { surface: '見よう', furigana: 'みよう' },
      ],
    };

    const carried = carryOverPronunciationOverride(oldOverride, oldBase, newBase, 'ja');
    assert.ok(carried);
    assert.equal(carried.ruby?.[0]?.furigana, 'あおい');
    assert.equal(carried.ruby?.[1]?.furigana, 'てん');
    assert.equal(carried.romaji, 'aoi ten o miyou');
  });

  it('returns null when no customized token reading carries over', () => {
    const base: EnrichedLyricLine = {
      original: '星',
      romaji: 'hoshi',
      ruby: [{ surface: '星', furigana: 'ほし' }],
    };
    const carried = carryOverPronunciationOverride(
      { ruby: [{ surface: '星', furigana: 'ほし' }] },
      base,
      {
        original: '月',
        romaji: 'tsuki',
        ruby: [{ surface: '月', furigana: 'つき' }],
      },
      'ja',
    );
    assert.equal(carried, null);
  });

  it('checks equality and emptiness accurately', () => {
    assert.equal(
      areRubySegmentsEqual(
        [{ surface: '今日', furigana: 'きょう' }],
        [{ surface: '今日', furigana: 'きょう' }],
      ),
      true,
    );
    assert.equal(
      areRubySegmentsEqual(
        [{ surface: '今日', furigana: 'きょう' }],
        [{ surface: '今日', furigana: 'あした' }],
      ),
      false,
    );
    assert.equal(isPronunciationOverrideEmpty(undefined), true);
    assert.equal(isPronunciationOverrideEmpty({}), true);
    assert.equal(isPronunciationOverrideEmpty({ romaji: 'test', romajiCustom: true }), false);
  });
});
