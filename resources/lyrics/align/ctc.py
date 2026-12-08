"""Pure-numpy CTC forced alignment + ONNX Runtime emissions (no torch). Ported unchanged from the lab (round 5).

forced_align() reproduces torchaudio.functional.forced_align (CPU kernel) semantics: blank-interleaved states,
the same reachable-state window (start/end), tie-breaking (skip only if strictly best, then advance, else stay),
float32 accumulation, final state = S-1 if strictly better than S-2.
"""
from dataclasses import dataclass

import numpy as np

SR = 16000
HOP = 320
CHUNK_S, CONTEXT_S = 30.0, 2.0


def emissions(session, clip, chunk_s=CHUNK_S, context_s=CONTEXT_S, on_progress=None):
    """Chunked log-prob emissions [T, V] (float32): 30 s chunks with 2 s of context on each side."""
    chunk, ctx = int(chunk_s * SR), int(context_s * SR)
    parts = []
    name = session.get_inputs()[0].name
    for s in range(0, len(clip), chunk):
        lo, hi = max(0, s - ctx), min(len(clip), s + chunk + ctx)
        em = session.run(None, {name: clip[lo:hi][None, :].astype(np.float32)})[0]
        a = (s - lo) // HOP
        parts.append(em[a:a + (min(s + chunk, len(clip)) - s) // HOP])
        if on_progress:
            on_progress(min(1.0, (s + chunk) / len(clip)))
    return np.concatenate(parts).astype(np.float32)


def forced_align(log_probs, targets, blank=0):
    """log_probs: [T, V] float32, targets: list[int]. Returns (path labels [T] int64, scores [T] float32)."""
    lp = np.ascontiguousarray(log_probs, dtype=np.float32)
    tg = np.asarray(targets, dtype=np.int64)
    T, L = lp.shape[0], len(tg)
    S = 2 * L + 1
    R = int(np.sum(tg[1:] == tg[:-1])) if L > 1 else 0
    if T < L + R:
        raise ValueError(f'targets length {L} + repeats {R} exceeds {T} frames')
    neg = np.float32(-np.inf)
    labels = np.full(S, blank, dtype=np.int64)
    labels[1::2] = tg
    # skip (i-2 -> i) allowed for odd i != 1 with target differing from previous target
    skip = np.zeros(S, dtype=bool)
    if L > 1:
        odd = np.arange(3, S, 2)
        skip[odd] = tg[odd // 2] != tg[odd // 2 - 1]
    back = np.zeros((T, S), dtype=np.int8)
    prev = np.full(S, neg, dtype=np.float32)
    start = 0 if T - (L + R) > 0 else 1
    end = 1 if S == 1 else 2
    for i in range(start, end):
        prev[i] = lp[0, labels[i]]
    for t in range(1, T):
        if T - t <= L + R:
            if start % 2 == 1 and tg[start // 2] != tg[start // 2 + 1]:
                start += 1
            start += 1
        if t <= L + R:
            if end % 2 == 0 and end < 2 * L and tg[end // 2 - 1] != tg[end // 2]:
                end += 1
            end += 1
        cur = np.full(S, neg, dtype=np.float32)
        lo = start
        if start == 0:
            cur[0] = prev[0] + lp[t, blank]
            back[t, 0] = 0
            lo = 1
        if lo < end:
            idx = np.arange(lo, end)
            x0 = prev[idx]
            x1 = prev[idx - 1]
            x2 = np.where(skip[idx] & (idx >= 2), prev[np.maximum(idx - 2, 0)], neg)
            pick2 = (x2 > x1) & (x2 > x0)
            pick1 = ~pick2 & (x1 > x0) & (x1 > x2)
            best = np.where(pick2, x2, np.where(pick1, x1, x0))
            back[t, idx] = np.where(pick2, 2, np.where(pick1, 1, 0)).astype(np.int8)
            cur[idx] = (best + lp[t, labels[idx]]).astype(np.float32)
        prev = cur
    state = int(S - 1 if S == 1 or prev[S - 1] > prev[S - 2] else S - 2)
    path = np.empty(T, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = labels[state]
        state -= int(back[t, state])
    scores = lp[np.arange(T), path]
    return path, scores


@dataclass
class Span:
    token: int
    start: int
    end: int
    score: float


def merge_tokens(path, probs, blank=0):
    """Same as torchaudio.functional.merge_tokens: runs of identical non-blank labels -> spans with mean score."""
    spans = []
    change = np.flatnonzero(np.diff(path)) + 1
    bounds = np.concatenate([[0], change, [len(path)]])
    for a, b in zip(bounds[:-1], bounds[1:]):
        tok = int(path[a])
        if tok != blank:
            spans.append(Span(tok, int(a), int(b), float(np.mean(probs[a:b]))))
    return spans
