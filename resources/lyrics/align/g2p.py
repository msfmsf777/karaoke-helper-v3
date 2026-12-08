"""Lyrics -> IPA phoneme tokens for the CTC aligner. Only redistributable tools (no espeak, pykakasi or GPL code).

- ja: fugashi + unidic-lite `pron` readings, katakana -> IPA table.
- zh: pypinyin plain pinyin through a small letter table (tones are not used).
- ko: own Hangul rules (liaison, final neutralisation, nasalisation, lenis voicing).
- en: CMU Pronouncing Dictionary ARPAbet -> IPA, letter fallback for unknown words.
- anything else: uroman romanisation + one generic letter table.

Each line is split into same-script runs, keeping word order: Hangul -> Korean; kana/Han -> Japanese when the line has
kana or the song is Japanese, otherwise Mandarin; Latin -> English, or the generic table in an untuned Latin-script
language (e.g. es); other scripts -> generic. Ported unchanged from the lab (rounds 4 and 6).
"""
from collections import Counter
from functools import lru_cache
from pathlib import Path
import re
import unicodedata

CMUDICT_PATH = None  # set by the worker: Path to cmudict.dict
UNKNOWN = Counter()
LATIN = re.compile(r"[A-Za-z']+")
TUNED = {'ja', 'zh', 'ko', 'en'}


class Vocab:
    def __init__(self, vocab):
        self.v = vocab

    def tokens(self, phones):
        """Map IPA phone strings onto vocabulary tokens; split unknown multi-char phones; log the rest."""
        out = []
        for ph in phones:
            if ph in self.v:
                out.append(ph)
                continue
            parts = [c for c in ph]
            ok = [c for c in parts if c in self.v]
            if len(ok) != len(parts):
                UNKNOWN[ph] += 1
            out.extend(ok)
        dedup = []
        for t in out:
            if not dedup or dedup[-1] != t:
                dedup.append(t)
        return dedup


# ---------------- English ----------------
ARPA = {'AA': 'ɑ', 'AE': 'æ', 'AH': 'ʌ', 'AO': 'ɔ', 'AW': 'aʊ', 'AY': 'aɪ', 'EH': 'ɛ', 'ER': 'ɚ', 'EY': 'eɪ',
        'IH': 'ɪ', 'IY': 'i', 'OW': 'oʊ', 'OY': 'ɔɪ', 'UH': 'ʊ', 'UW': 'u', 'B': 'b', 'CH': 'tʃ', 'D': 'd',
        'DH': 'ð', 'F': 'f', 'G': 'ɡ', 'HH': 'h', 'JH': 'dʒ', 'K': 'k', 'L': 'l', 'M': 'm', 'N': 'n', 'NG': 'ŋ',
        'P': 'p', 'R': 'ɹ', 'S': 's', 'SH': 'ʃ', 'T': 't', 'TH': 'θ', 'V': 'v', 'W': 'w', 'Y': 'j', 'Z': 'z',
        'ZH': 'ʒ'}
LETTERS = {'a': 'a', 'b': 'b', 'c': 'k', 'd': 'd', 'e': 'e', 'f': 'f', 'g': 'ɡ', 'h': 'h', 'i': 'i', 'j': 'dʒ',
           'k': 'k', 'l': 'l', 'm': 'm', 'n': 'n', 'o': 'o', 'p': 'p', 'q': 'k', 'r': 'ɹ', 's': 's', 't': 't',
           'u': 'u', 'v': 'v', 'w': 'w', 'x': 'k', 'y': 'j', 'z': 'z'}


@lru_cache(maxsize=1)
def cmudict():
    d = {}
    for line in Path(CMUDICT_PATH).read_text(encoding='utf-8').splitlines():
        parts = line.split('#')[0].split()
        if parts and '(' not in parts[0]:
            d[parts[0]] = parts[1:]
    return d


def english_word(word):
    arpa = cmudict().get(word.lower())
    if arpa:
        out = []
        for p in arpa:
            base = re.sub(r'\d', '', p)
            out.append('ə' if p == 'AH0' else ARPA[base])
        return out
    UNKNOWN[f'en-oov:{word}'] += 1
    return [LETTERS[c] for c in word.lower() if c in LETTERS]


# ---------------- Japanese ----------------
VOWEL = {'ア': 'a', 'イ': 'i', 'ウ': 'ɯ', 'エ': 'e', 'オ': 'o'}
ROWS = {
    'カキクケコ': ('k', 'k', 'k', 'k', 'k'), 'ガギグゲゴ': ('ɡ',) * 5,
    'サシスセソ': ('s', 'ɕ', 's', 's', 's'), 'ザジズゼゾ': ('z', 'dʑ', 'z', 'z', 'z'),
    'タチツテト': ('t', 'tɕ', 'ts', 't', 't'), 'ダヂヅデド': ('d', 'dʑ', 'z', 'd', 'd'),
    'ナニヌネノ': ('n', 'n', 'n', 'n', 'n'), 'ハヒフヘホ': ('h', 'ç', 'ɸ', 'h', 'h'),
    'バビブベボ': ('b',) * 5, 'パピプペポ': ('p',) * 5, 'マミムメモ': ('m',) * 5, 'ラリルレロ': ('ɾ',) * 5,
}
VOWELS5 = ('a', 'i', 'ɯ', 'e', 'o')
KANA = dict(VOWEL)
for row, cons in ROWS.items():
    for ch, c, v in zip(row, cons, VOWELS5):
        KANA[ch] = c + ' ' + v
KANA.update({'ヤ': 'j a', 'ユ': 'j ɯ', 'ヨ': 'j o', 'ワ': 'w a', 'ヲ': 'o', 'ヴ': 'b ɯ', 'ン': 'n'})
SMALL_Y = {'ャ': 'a', 'ュ': 'ɯ', 'ョ': 'o'}
SMALL_V = {'ァ': 'a', 'ィ': 'i', 'ゥ': 'ɯ', 'ェ': 'e', 'ォ': 'o'}
PALATAL = {'ɕ', 'tɕ', 'dʑ'}


def kana_ipa(kata):
    out = []
    for ch in kata:
        if ch in KANA:
            out += KANA[ch].split()
        elif ch in SMALL_Y and out and out[-1] == 'i':
            out.pop()
            if out and out[-1] not in PALATAL:
                out.append('j')
            out.append(SMALL_Y[ch])
        elif ch in SMALL_V and out and out[-1] in VOWELS5:
            out[-1] = SMALL_V[ch]
        elif ch == 'ー' and out and out[-1] in VOWELS5:
            out[-1] = out[-1] + 'ː'
        elif ch == 'ッ':
            continue  # gemination: no extra token
        elif ch in SMALL_Y or ch in SMALL_V:
            out.append((SMALL_Y.get(ch) or SMALL_V.get(ch)))
        else:
            UNKNOWN[f'ja-kana:{ch}'] += 1
    return out


@lru_cache(maxsize=1)
def tagger():
    import fugashi
    return fugashi.Tagger()


def to_kata(s):
    return ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)


def japanese_words(text):
    words = []
    for w in tagger()(unicodedata.normalize('NFKC', text)):
        surface = w.surface
        if LATIN.fullmatch(surface):
            words.append(english_word(surface))
            continue
        pron = getattr(w.feature, 'pron', None)
        if not pron or pron == '*':
            k = to_kata(surface)
            pron = k if all('ァ' <= c <= 'ヶ' or c == 'ー' for c in k) else None
        if not pron:
            if any(c.isalnum() for c in surface):
                UNKNOWN[f'ja-noread:{surface}'] += 1
            continue
        ph = kana_ipa(pron)
        if ph:
            words.append(ph)
    return words


# ---------------- Mandarin ----------------
SIMPLE_RULES = [('tch', 'tʃ'), ('sh', 'ʃ'), ('ch', 'tʃ'), ('ts', 'ts'), ('zh', 'dʒ'), ('ng', 'ŋ'), ('j', 'dʒ'),
                ('y', 'j'), ('r', 'ɾ'), ('g', 'ɡ'), ('x', 'ɕ'), ('q', 'tɕ'), ('c', 'ts'), ('ü', 'y'), ('v', 'y')]


def simple_ipa(word):
    out, i = [], 0
    while i < len(word):
        for src, dst in SIMPLE_RULES:
            if word.startswith(src, i):
                out.append(dst)
                i += len(src)
                break
        else:
            out.append(word[i])
            i += 1
    return out


def mandarin_words(text):
    from pypinyin import lazy_pinyin
    han = ''.join(c for c in unicodedata.normalize('NFKC', text) if '㐀' <= c <= '鿿' or c.isspace())
    return [simple_ipa(w) for w in lazy_pinyin(han) if w.strip()] + [english_word(w) for w in LATIN.findall(text)]


# ---------------- Korean ----------------
CHO_JAMO = list('ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ')
CHO_IPA = {'ㄱ': 'k', 'ㄲ': 'k', 'ㄴ': 'n', 'ㄷ': 't', 'ㄸ': 't', 'ㄹ': 'ɾ', 'ㅁ': 'm', 'ㅂ': 'p', 'ㅃ': 'p',
           'ㅅ': 's', 'ㅆ': 's', 'ㅇ': '', 'ㅈ': 'tɕ', 'ㅉ': 'tɕ', 'ㅊ': 'tɕh', 'ㅋ': 'kh', 'ㅌ': 'th', 'ㅍ': 'ph',
           'ㅎ': 'h'}
LENIS_VOICED = {'ㄱ': 'ɡ', 'ㄷ': 'd', 'ㅂ': 'b', 'ㅈ': 'dʑ'}
JUNG = ['a', 'ɛ', 'ja', 'jɛ', 'ʌ', 'e', 'jʌ', 'je', 'o', 'wa', 'wɛ', 'we', 'jo', 'u', 'wʌ', 'we', 'wi', 'ju', 'ɯ',
        'ɯi', 'i']
JONG_JAMO = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ',
             'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
# final -> (coda sound, consonant carried over on liaison, coda kept on liaison)
JONG_RULE = {'': ('', None, ''), 'ㄱ': ('k', 'ㄱ', ''), 'ㄲ': ('k', 'ㄲ', ''), 'ㄳ': ('k', 'ㅆ', 'k'),
             'ㄴ': ('n', 'ㄴ', ''), 'ㄵ': ('n', 'ㅈ', 'n'), 'ㄶ': ('n', 'ㄴ', ''), 'ㄷ': ('t', 'ㄷ', ''),
             'ㄹ': ('l', 'ㄹ', ''), 'ㄺ': ('k', 'ㄱ', 'l'), 'ㄻ': ('m', 'ㅁ', 'l'), 'ㄼ': ('l', 'ㅂ', 'l'),
             'ㄽ': ('l', 'ㅆ', 'l'), 'ㄾ': ('l', 'ㅌ', 'l'), 'ㄿ': ('p', 'ㅍ', 'l'), 'ㅀ': ('l', 'ㄹ', ''),
             'ㅁ': ('m', 'ㅁ', ''), 'ㅂ': ('p', 'ㅂ', ''), 'ㅄ': ('p', 'ㅆ', 'p'), 'ㅅ': ('t', 'ㅅ', ''),
             'ㅆ': ('t', 'ㅆ', ''), 'ㅇ': ('ŋ', None, 'ŋ'), 'ㅈ': ('t', 'ㅈ', ''), 'ㅊ': ('t', 'ㅊ', ''),
             'ㅋ': ('k', 'ㅋ', ''), 'ㅌ': ('t', 'ㅌ', ''), 'ㅍ': ('p', 'ㅍ', ''), 'ㅎ': ('', None, '')}
NASAL = {'k': 'ŋ', 't': 'n', 'p': 'm'}


def korean_words(text):
    words = []
    for token in unicodedata.normalize('NFC', text).split():
        sylls = []
        for ch in token:
            code = ord(ch) - 0xAC00
            if 0 <= code < 11172:
                sylls.append([CHO_JAMO[code // 588], JUNG[(code % 588) // 28], JONG_JAMO[code % 28]])
            elif LATIN.fullmatch(ch):
                sylls.append(['LATIN', ch, ''])
        if not sylls:
            continue
        latin = ''.join(s[1] for s in sylls if s[0] == 'LATIN')
        if latin:
            words.append(english_word(latin))
        sylls = [s for s in sylls if s[0] != 'LATIN']
        if not sylls:
            continue
        out = []
        for i, (cho, vowel, jong) in enumerate(sylls):
            nxt = sylls[i + 1] if i + 1 < len(sylls) else None
            prev_coda = out[-1] if out else None
            onset = CHO_IPA[cho]
            if cho in LENIS_VOICED and prev_coda is not None and prev_coda in ('a', 'ɛ', 'ʌ', 'e', 'o', 'u', 'ɯ', 'i',
                                                                               'n', 'm', 'ŋ', 'l'):
                onset = LENIS_VOICED[cho]
            if cho == 'ㄹ' and prev_coda == 'l':
                onset = 'l'
            if onset:
                out.append(onset)
            out += [p for p in re.findall(r'[jw]|ɯi|[^jw]', vowel) if p]
            coda, carry, keep = JONG_RULE[jong]
            if nxt and nxt[0] == 'ㅇ' and carry:
                nxt[0] = carry  # liaison: final consonant becomes next onset
                if keep:
                    out.append(keep)
                continue
            if nxt and coda in NASAL and nxt[0] in ('ㄴ', 'ㅁ'):
                coda = NASAL[coda]
            if coda:
                out.append(coda)
        words.append(out)
    return words


# ---------------- Other languages: uroman + generic letters ----------------
GENERIC = [('sch', 'ʃ'), ('tch', 'tʃ'), ('dzh', 'dʒ'), ('ch', 'tʃ'), ('sh', 'ʃ'), ('zh', 'ʒ'), ('th', 't'),
           ('ph', 'f'), ('ng', 'ŋ'), ('qu', 'k'), ('kh', 'x'), ('gh', 'ɡ'), ('ny', 'ɲ'), ('ts', 'ts'), ('ll', 'l'),
           ('a', 'a'), ('e', 'e'), ('i', 'i'), ('o', 'o'), ('u', 'u'), ('b', 'b'), ('c', 'k'), ('d', 'd'),
           ('f', 'f'), ('g', 'ɡ'), ('h', 'h'), ('j', 'dʒ'), ('k', 'k'), ('l', 'l'), ('m', 'm'), ('n', 'n'),
           ('p', 'p'), ('q', 'k'), ('r', 'r'), ('s', 's'), ('t', 't'), ('v', 'v'), ('w', 'w'), ('x', 'k s'),
           ('z', 'z')]
VOW = set('aeiou')


@lru_cache(maxsize=1)
def uroman():
    import uroman as ur
    return ur.Uroman()


def generic_word(rom):
    w = rom.lower()
    out, i = [], 0
    while i < len(w):
        ch = w[i]
        if ch == 'y':  # glide before a vowel, vowel otherwise
            out.append('j' if i + 1 < len(w) and w[i + 1] in VOW else 'i')
            i += 1
            continue
        for src, dst in GENERIC:
            if w.startswith(src, i):
                out += dst.split()
                i += len(src)
                break
        else:
            i += 1  # punctuation / digits: no sound
    return out


def fallback_words(text):
    rom = uroman().romanize_string(unicodedata.normalize('NFC', text))
    return [p for p in (generic_word(t) for t in re.findall(r"[A-Za-z]+", rom)) if p]


# ---------------- Per-script split ----------------
def script(ch):
    o = ord(ch)
    if 0xAC00 <= o <= 0xD7A3 or 0x1100 <= o <= 0x11FF or 0x3130 <= o <= 0x318F:
        return 'hangul'
    if 0x3040 <= o <= 0x30FF or ch in 'ー々〆ヶ' or 0xFF66 <= o <= 0xFF9F:
        return 'kana'
    if 0x3400 <= o <= 0x9FFF or 0xF900 <= o <= 0xFAFF:
        return 'han'
    if ('A' <= ch <= 'Z') or ('a' <= ch <= 'z') or ch == "'" or (ch.isalpha() and unicodedata.name(ch, '').startswith('LATIN')):
        return 'latin'
    if ch.isalpha():
        return 'other'
    return None  # space, punctuation, digits


def runs(text):
    """Maximal same-script runs, in order. kana and Han are joined into one 'cjk' run (fugashi needs context)."""
    out = []
    for ch in text:
        s = script(ch)
        if s in ('kana', 'han'):
            s = 'cjk'
        if s is None:
            if out and out[-1][0] == 'cjk' and ch in '・':
                continue
            out.append((None, ch))
            continue
        if out and out[-1][0] == s:
            out[-1] = (s, out[-1][1] + ch)
        else:
            out.append((s, ch))
    # any separator (space, hyphen, comma, ...) inside a same-script run becomes a word break (space)
    merged = []
    for s, t in out:
        if s is None:
            if merged and not merged[-1][1].endswith(' '):
                merged[-1] = (merged[-1][0], merged[-1][1] + ' ')
            continue
        if merged and merged[-1][0] == s:
            merged[-1] = (s, merged[-1][1] + t)
        else:
            merged.append((s, t))
    return [(s, t.strip()) for s, t in merged if t.strip()]


def line_words(text, lang, vocab):
    """Phoneme tokens per word of one lyric line. lang: the song language (ja, zh, ko, en, yue, or another code)."""
    text = unicodedata.normalize('NFKC', text).replace('’', "'").replace('‘', "'")
    has_kana = any(script(c) == 'kana' for c in text)
    words = []
    for s, t in runs(text):
        if s == 'hangul':
            words += korean_words(t)
        elif s == 'cjk':
            if has_kana or lang == 'ja':
                words += japanese_words(t)
            else:  # zh, Cantonese (read as Mandarin pinyin), and Han inside ko/en/other songs
                words += mandarin_words(t)
        elif s == 'latin':
            if lang in TUNED or lang == 'yue':
                words += [english_word(w) for w in LATIN.findall(t)]
            else:
                words += fallback_words(t)
        else:
            words += fallback_words(t)
    return [tk for tk in (vocab.tokens(w) for w in words) if tk]
