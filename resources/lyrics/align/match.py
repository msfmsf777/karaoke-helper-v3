"""Map trusted lyric lines onto measured ASR word boundaries."""

from array import array
from collections import defaultdict
from functools import cache
from math import isfinite
import re
import sys
import unicodedata


CJK = re.compile(r"[々〆〻\u3041-\u309f\u30a1-\u30fa\u30fc-\u30ff\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U000323af]")
HANGUL = re.compile(r"[\uac00-\ud7a3]")
HANGUL_UNITS = re.compile(r"[\uac00-\ud7a3]|[^\uac00-\ud7a3]+")
SECTION = re.compile(r"(?:verse|(?:pre[- ]?)?chorus|bridge|intro|outro|interlude|instrumental|refrain)(?:\s*(?:\d+|one|two|three|four))?", re.I)
CREDIT = re.compile(r"(?:lyrics?|music|composer|vocals?|arrangement|translation|作詞|作词|作曲|編曲|编曲|歌手|翻訳|翻译)\s*:", re.I)
MAX_INTERNAL_GAP = 4.0
NEAR_BEST_MARGIN = 1


@cache
def _chinese_mapper():
    import ctypes
    from ctypes import wintypes

    convert = ctypes.WinDLL("kernel32", use_last_error=True).LCMapStringEx
    convert.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.LPCWSTR, ctypes.c_int,
                        wintypes.LPWSTR, ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ssize_t)
    return convert


def _simplified_chinese(text):
    import ctypes

    convert = _chinese_mapper()
    simplified = 0x02000000  # LCMAP_SIMPLIFIED_CHINESE
    size = convert("zh-CN", simplified, text, -1, None, 0, None, None, 0)
    if not size:
        raise ctypes.WinError(ctypes.get_last_error())
    buffer = ctypes.create_unicode_buffer(size)
    if not convert("zh-CN", simplified, text, -1, buffer, size, None, None, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    return buffer.value


def _units(text, language=None):
    if text and language == "zh" and sys.platform == "win32":
        text = _simplified_chinese(text)
    units = []
    word = []
    for char in unicodedata.normalize("NFKC", text).casefold():
        if char in "'‘’ʼ":
            continue
        if "\u30a1" <= char <= "\u30f6":
            char = chr(ord(char) - 0x60)  # Shared hiragana/katakana readings.
        is_cjk = CJK.fullmatch(char)
        is_word_char = char.isalnum() or (word and unicodedata.category(char).startswith("M"))
        if not is_cjk and is_word_char:
            word.append(char)
            continue
        if word:
            units.append("".join(word))
            word.clear()
        if is_cjk:
            units.append(char)
    if word:
        units.append("".join(word))
    return tuple(units)


def _sung_text(text):
    text = unicodedata.normalize("NFKC", text).strip()
    if not any(char.isalnum() for char in text):
        return ""
    if (text.startswith("[") and text.endswith("]")) or (text.startswith("(") and text.endswith(")")):
        if SECTION.fullmatch(text[1:-1].strip()):
            return ""
    return "" if CREDIT.match(text) else text


def _span_edits(lyric, heard, budget):
    """Find measured ends after an exact opening unit using bounded edit distance."""
    # For longer lines, a short unrecognized lyric tail may follow the last
    # attested source unit. That tail contributes edits and no invented time.
    tail_limit = min(2, budget - 1)
    limit = budget + 1
    previous = [min(index, limit) for index in range(len(heard) + 1)]
    ends = {}
    for row, expected in enumerate(lyric, start=1):
        current = [limit] * (len(heard) + 1)
        current[0] = min(row, limit)
        tail = len(lyric) - row
        for col in range(max(1, row - budget), min(len(heard), row + budget) + 1):
            equal = expected == heard[col - 1]
            diagonal = previous[col - 1]
            current[col] = min(diagonal + (not equal), previous[col] + 1, current[col - 1] + 1)
            if equal and tail <= tail_limit and diagonal + tail <= budget:
                ends[col] = min(ends.get(col, limit), diagonal + tail)
        previous = current
    return ends


def _source_units(words, language=None):
    stream = []
    starts = {}
    ends = {}
    block_by_unit = []
    starts_by_unit = defaultdict(list)
    block = 0
    last_end = 0.0
    for word in words:
        units = _units(word["word"], language)
        if not units:
            continue
        start, end = word["start"], word["end"]
        if not (isfinite(start) and isfinite(end) and last_end <= start < end):
            block += 1
            continue
        if start - last_end > MAX_INTERNAL_GAP:
            block += 1
        pos = len(stream)
        starts[pos] = float(start)
        starts_by_unit[units[0]].append(pos)
        stream.extend(units)
        ends[len(stream)] = float(end)
        block_by_unit.extend([block] * len(units))
        last_end = end
    return tuple(stream), starts, ends, block_by_unit, starts_by_unit


def _candidates(lyric, stream, ends, block_by_unit, starts_by_unit):
    if not lyric:
        return []
    length = len(lyric)
    score = 10 + min(length, 8)
    budget = min(5, length // 4) if length >= 5 else 0
    candidates = []
    for start in starts_by_unit[lyric[0]]:
        if budget:
            # The opening is fixed at a source boundary. Edits can only change
            # the remaining span, and its end must still land on matched audio.
            edits = _span_edits(lyric[1:], stream[start + 1:start + length + budget], budget)
        else:
            edits = {length - 1: 0} if stream[start:start + length] == lyric else {}
        for length_after_opening, errors in edits.items():
            end = start + length_after_opening + 1
            if end not in ends or block_by_unit[start] != block_by_unit[end - 1]:
                continue
            candidates.append((start, end, score - 3 * errors))
    return candidates


def _spacing_source(stream, starts, ends):
    units = []
    offsets = [0]
    for unit in stream:
        units.extend(HANGUL_UNITS.findall(unit))
        offsets.append(len(units))
    by_unit = defaultdict(list)
    for start in starts:
        by_unit[units[offsets[start]]].append(start)
    return tuple(units), offsets, {offsets[end]: end for end in ends}, by_unit


def _spacing_candidates(lyric, source, block_by_unit):
    stream, offsets, ends, starts_by_unit = source
    for start in starts_by_unit[lyric[0]]:
        pos = offsets[start]
        stop = pos + len(lyric)
        end = ends.get(stop)
        if end is not None and block_by_unit[start] == block_by_unit[end - 1] and stream[pos:stop] == lyric:
            yield start, end


def align_rows(rows, words, *, language=None, on_unresolved=None, on_alternatives=None,
               include_disputed_spans=False):
    """Return {id, start, end} in lyric order, with nulls when evidence is ambiguous.

    Source words come in timeline order. A word may contain several normalized
    units, but only its measured start and end can bound a line. Matching consumes
    the full source span so consecutive lines cannot share any source word.
    Hangul may differ in spacing where the syllable sequence matches exactly.

    If supplied, on_unresolved receives each unresolved row's zero-based index
    and reason code, in reverse row order.
    on_alternatives receives the index and viable source-clock spans when
    several spans support the same row. With include_disputed_spans, it also
    reports measured candidates for an unresolved row, including a single
    occurrence that the ordered assignment can give to another row.
    """
    stream, starts, ends, block_by_unit, starts_by_unit = _source_units(words, language)
    size = len(stream) + 1
    choices = []
    candidates_by_lyric = {}
    lyrics = [_units(_sung_text(row["text"]), language) for row in rows]
    spacing_lyrics = {}
    spacing_weights = {}
    for lyric in dict.fromkeys(lyrics):
        if any(HANGUL.search(unit) for unit in lyric):
            normalized = tuple(part for unit in lyric for part in HANGUL_UNITS.findall(unit))
            spacing_lyrics[lyric] = normalized
            weight = min(len(lyric), 8)
            spacing_weights[normalized] = min(weight, spacing_weights.get(normalized, weight))
    if spacing_lyrics:
        spacing_source = _spacing_source(stream, starts, ends)

    for lyric in lyrics:
        if lyric not in candidates_by_lyric:
            candidates = _candidates(lyric, stream, ends, block_by_unit, starts_by_unit)
            if lyric in spacing_lyrics:
                normalized = spacing_lyrics[lyric]
                weight = spacing_weights[normalized]
                adjustment = weight - min(len(lyric), 8)
                scores = {(start, end): score + adjustment for start, end, score in candidates}
                # Accept spacing changes only on exact syllable matches, at
                # measured word edges. Give equivalent hook spellings equal weight.
                for span in _spacing_candidates(normalized, spacing_source, block_by_unit):
                    scores[span] = 10 + weight
                candidates = [(start, end, score) for (start, end), score in sorted(scores.items())]
            candidates_by_lyric[lyric] = candidates
        choices.append(candidates_by_lyric[lyric])

    # Prefix and suffix scores describe the best ordered assignment on either
    # side of each source boundary. A skipped row or a different span is tested
    # against the same global score before exposing any timestamp.
    prefixes = [array("i", [0]) * size]
    for candidates in choices:
        previous = prefixes[-1]
        current = previous[:]
        for start, end, score in candidates:
            current[end] = max(current[end], previous[start] + score)
        for pos in range(1, size):
            current[pos] = max(current[pos], current[pos - 1])
        prefixes.append(current)

    threshold = prefixes[-1][-1] - NEAR_BEST_MARGIN
    suffix = array("i", [0]) * size
    result = [{"id": row["id"], "start": None, "end": None} for row in rows]
    for index in range(len(rows) - 1, -1, -1):
        previous = prefixes[index]
        candidates = choices[index]
        viable = [
            (start, end) for start, end, score in candidates
            if previous[start] + score + suffix[end] >= threshold
        ]
        if not candidates:
            reason = "no_supported_span"
        elif not viable:
            reason = "lost_ordered_assignment"
        elif any(start != viable[0][0] for start, _ in viable):
            reason = "multiple_plausible_openings"
        elif any(before + after >= threshold for before, after in zip(previous, suffix)):
            reason = "near_best_assignment_can_skip_row"
        else:
            reason = None
            # Different supported ends with the same onset agree on the shorter
            # measured span. Its end safely bounds work on the following line.
            start = viable[0][0]
            end = min(end for _, end in viable)
            result[index].update(start=starts[start], end=ends[end])

        if on_alternatives is not None:
            if include_disputed_spans and reason is not None:
                spans = viable or [(start, end) for start, end, _ in candidates]
            else:
                spans = viable if len(viable) > 1 else ()
            if spans:
                on_alternatives(index, tuple((starts[start], ends[end]) for start, end in spans))
        if reason is not None and on_unresolved is not None:
            on_unresolved(index, reason)

        current = suffix[:]
        for start, end, score in candidates:
            current[start] = max(current[start], score + suffix[end])
        for pos in range(size - 2, -1, -1):
            current[pos] = max(current[pos], current[pos + 1])
        suffix = current
    return result
