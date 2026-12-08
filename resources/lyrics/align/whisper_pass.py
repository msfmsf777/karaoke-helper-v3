"""Whisper Base cross-check: which lyric lines Whisper confidently hears, and when.

Ported from the archived Smart Align engine's first pass (align_vocals.align_song + align_match.align_rows), which
the lab used for the confidence rule. Each line's language now comes from its script and the song language instead
of fastText: kana -> ja, Hangul -> ko, Han -> the song's CJK language, Latin -> the song's Latin-script language.
"""
from collections import Counter

from match import _sung_text, align_rows

SAMPLE_RATE = 16000
CJK_LANGS = ('ja', 'zh', 'ko')


def line_languages(rows, song_lang, supported):
    """Whisper language per row (None: not sung, or no supported language)."""
    out = []
    for row in rows:
        text = _sung_text(row['text'])
        lang = None
        if text:
            kana = any('぀' <= c <= 'ヿ' for c in text)
            hangul = any('가' <= c <= '힣' or 'ᄀ' <= c <= 'ᇿ' or '㄰' <= c <= '㆏' for c in text)
            han = any('㐀' <= c <= '鿿' or '豈' <= c <= '﫿' for c in text)
            latin = any(c.isalpha() and c.isascii() for c in text)
            if kana:
                lang = 'ja'
            elif hangul:
                lang = 'ko'
            elif han:
                lang = song_lang if song_lang in ('ja', 'zh') else 'zh'
            elif latin:
                lang = song_lang if song_lang not in CJK_LANGS else 'en'
            else:
                lang = song_lang
        out.append(lang if lang in supported else None)
    return out


def align_song(rows, languages, duration, recognize, matcher):
    """Unchanged from the archived engine (without its retry bookkeeping): the dominant language over the whole
    song, then each other language between the anchors it left."""
    result = [{"id": row["id"], "start": None, "end": None} for row in rows]
    counts = Counter(lang for lang in languages if lang)
    if not counts:
        return result
    dominant = counts.most_common(1)[0][0]

    def align_window(indices, language, start, end):
        if end <= start:
            return
        words = recognize(language, start, end)
        lyrics = [rows[i] for i in indices]
        comparison = {"language": "zh"} if language == "zh" else {}
        matches = matcher(lyrics, words, **comparison)
        for i, match in zip(indices, matches):
            if match["start"] is None:
                continue
            if start <= match["start"] < end:
                result[i] = match

    first_pass = [i for i, lang in enumerate(languages) if lang == dominant]
    align_window(first_pass, dominant, 0, duration)
    anchors = [i for i in first_pass if result[i]["end"] is not None]
    for left, right in zip([-1] + anchors, anchors + [len(rows)]):
        start = result[left]["end"] if left >= 0 else 0
        end = result[right]["start"] if right < len(rows) else duration
        candidates = [i for i in range(left + 1, right) if languages[i] and languages[i] != dominant]
        if candidates and not anchors:
            continue
        for lang in dict.fromkeys(languages[i] for i in candidates):
            align_window([i for i in candidates if languages[i] == lang], lang, start, end)

    # Competing language passes cannot claim overlapping or reversed occurrences.
    placed = [(i, row) for i, row in enumerate(result) if row["start"] is not None]
    invalid = set()
    for (i, earlier), (j, later) in zip(placed, placed[1:]):
        if earlier["start"] >= later["start"] or earlier["end"] > later["start"] + 0.01:
            invalid.update((earlier["id"], later["id"]))
    return [dict(row, start=None, end=None) if row["id"] in invalid else row for row in result]


def load_model(model_dir, device):
    """faster-whisper model on CUDA (best supported compute type) or CPU (int8, 4 threads)."""
    from faster_whisper import WhisperModel
    compute_type = 'int8'
    if device == 'cuda':
        import ctranslate2
        supported = ctranslate2.get_supported_compute_types('cuda')
        compute_type = next((kind for kind in ('int8_float16', 'float16', 'int8_float32', 'int8', 'float32',
                                               'int8_bfloat16', 'bfloat16') if kind in supported), None)
        if compute_type is None:
            raise RuntimeError('No supported CTranslate2 CUDA compute type')
    return WhisperModel(str(model_dir), device=device, compute_type=compute_type, cpu_threads=4, local_files_only=True)


def detect_language(model, audio):
    """Language of the singing, for songs whose lyrics are in a Latin script (e.g. en, es)."""
    lang, prob, _ = model.detect_language(audio, language_detection_segments=4, language_detection_threshold=0.5)
    return lang, prob


def whisper_lines(model, audio, rows, song_lang, on_progress=None):
    """Whisper's start for each row it confidently matched, else None. audio: 16 kHz mono float32."""
    from faster_whisper.tokenizer import _LANGUAGE_CODES
    duration = len(audio) / SAMPLE_RATE
    languages = line_languages(rows, song_lang, _LANGUAGE_CODES)

    def recognize(language, start, end):
        sample = round(start * SAMPLE_RATE)
        offset = sample / SAMPLE_RATE
        clips, _ = model.transcribe(audio[sample:round(end * SAMPLE_RATE)], language=language, task='transcribe',
                                    multilingual=False, word_timestamps=True, vad_filter=False,
                                    condition_on_previous_text=False)
        words = []
        for segment in clips:
            words.extend({'word': w.word, 'start': offset + w.start, 'end': offset + w.end}
                         for w in segment.words or [] if w.end > w.start)
            if on_progress and duration:
                on_progress(min(1.0, (offset + segment.end) / duration))
        return words

    rows_out = align_song(rows, languages, duration, recognize, align_rows)
    return [r['start'] for r in rows_out], languages
