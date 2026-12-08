"""Lyrics auto-align worker: times each lyric line against a separated vocal track.

Run with the bundled Python: python worker.py <request.json>
Request: {"audio": vocal stem path, "lines": [text, ...], "language": "ja" | "zh" | "ko" | "none",
          "trimStart": s, "trimEnd": s | null, "device": "auto" | "cpu",
          "modelDir": folder with model.fp32.onnx and/or model.int8.onnx, vocab.json, cmudict.dict, whisper-base/,
          "packagesDir": downloaded Python packages, "runtimeDir": separation runtime (GPU libraries) or null}
stdout: one JSON object per line: {"type": "progress", "stage", "progress"} / {"type": "log", "message"} and finally
{"type": "result", ...} or {"type": "error", "code", "message"}. Times in the result are on the song's trim clock.
"""
import ctypes
import json
import os
from pathlib import Path
import sys
import time
import traceback

HERE = Path(__file__).resolve().parent
CUDA_DLLS = ('cublas64_12.dll', 'cublasLt64_12.dll', 'cudnn64_9.dll', 'cudart64_12.dll', 'cufft64_11.dll')


def send(obj):
    sys.stdout.write(json.dumps(obj) + '\n')  # ASCII: the console code page can't encode every lyric character
    sys.stdout.flush()


def emit(kind, **fields):
    send({'type': kind, **fields})


def log(message):
    emit('log', message=message)


def gpu_libraries(runtime):
    """(site-packages, torch/lib) of a separation runtime with onnxruntime-gpu and CUDA 12 libraries, else None."""
    if not runtime:
        return None
    sep = Path(runtime) / 'Lib' / 'site-packages'
    lib = sep / 'torch' / 'lib'
    if not (sep / 'onnxruntime' / 'capi' / 'onnxruntime_providers_cuda.dll').is_file():
        return None
    if any(not (lib / name).is_file() for name in CUDA_DLLS):
        return None
    return sep, lib


def setup_paths(device, packages, runtime):
    """CPU: our packages first. CUDA: the separation runtime's onnxruntime-gpu first (same import name as the CPU
    wheel), CUDA DLLs from its torch/lib without touching PATH, then our packages. Returns the device to try."""
    gpu = gpu_libraries(runtime) if device == 'auto' else None
    if gpu:
        sep, lib = gpu
        sys.path.insert(0, str(sep))
        kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel32.SetDefaultDllDirectories(0x00001000)  # LOAD_LIBRARY_SEARCH_DEFAULT_DIRS
        os.add_dll_directory(str(lib))
        os.environ['CT2_CUDA_ALLOCATOR'] = 'cub_caching'  # CTranslate2 can abort on teardown with its default
        sys.path.append(str(packages))
    else:
        sys.path.insert(0, str(packages))
    sys.path.insert(0, str(HERE))
    os.environ['HF_HUB_OFFLINE'] = '1'
    return 'cuda' if gpu else 'cpu'


def decode(path):
    """Mono 16 kHz float32, decoded with PyAV like faster_whisper.decode_audio."""
    import av
    import numpy as np
    out = []
    with av.open(str(path)) as container:
        resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)
        for frame in container.decode(audio=0):
            for f in resampler.resample(frame):
                out.append(f.to_ndarray().reshape(-1))
        for f in resampler.resample(None):
            out.append(f.to_ndarray().reshape(-1))
    return np.concatenate(out).astype(np.float32) / 32768.0


def aligner_session(model_dir, device):
    """ONNX session: fp32 on CUDA, int8 on CPU (fp32 when it's the only file). Falls back to CPU, logged."""
    import onnxruntime as ort
    fp32, int8 = model_dir / 'model.fp32.onnx', model_dir / 'model.int8.onnx'
    if device == 'cuda' and fp32.is_file():
        session = ort.InferenceSession(str(fp32), ort.SessionOptions(),
                                       providers=['CUDAExecutionProvider', 'CPUExecutionProvider'])
        if session.get_providers()[0] == 'CUDAExecutionProvider':
            return session, 'cuda', 'fp32'
        log('The GPU could not be used for alignment; using the CPU.')
    model = int8 if int8.is_file() else fp32
    session = ort.InferenceSession(str(model), ort.SessionOptions(), providers=['CPUExecutionProvider'])
    return session, 'cpu', 'int8' if model == int8 else 'fp32'


def line_features(rows, words, own, spans, path, scores, best, ts, ratio, blank):
    """Per line: start/end (file clock) and the features the confidence rule uses (lab round 5)."""
    import numpy as np
    per = [{'start': None, 'end': None, 'tok_probs': [], 'f0': None, 'f1': None, 'n_tokens': 0} for _ in rows]
    k = 0
    for w, i in zip(words, own):
        ws = spans[k:k + len(w)]
        k += len(w)
        d = per[i]
        if d['start'] is None:
            d['start'] = ts + ws[0].start * ratio
            d['f0'] = ws[0].start
        d['end'] = ts + ws[-1].end * ratio
        d['f1'] = ws[-1].end
        d['tok_probs'] += [s.score for s in ws]
        d['n_tokens'] += len(w)
    out = []
    for d in per:
        if d['start'] is None:
            out.append({'start': None, 'end': None})
            continue
        f0, f1 = d['f0'], d['f1']
        forced = float(scores[f0:f1].sum())
        free = float(best[f0:f1].sum())
        out.append({'start': d['start'], 'end': d['end'],
                    'mean_tok': round(float(np.mean(d['tok_probs'])), 4),
                    'llr_per_frame': round((forced - free) / max(1, f1 - f0), 4),
                    'sec_per_token': round((d['end'] - d['start']) / d['n_tokens'], 4),
                    'nonblank_frac': round(float(np.mean(path[f0:f1] != blank)), 3)})
    return out


def run(req):
    started = time.monotonic()
    model_dir = Path(req['modelDir'])
    device = setup_paths(req.get('device', 'auto'), Path(req['packagesDir']), req.get('runtimeDir'))
    import numpy as np
    import ctc
    import g2p
    import confidence
    import whisper_pass
    from match import _sung_text

    g2p.CMUDICT_PATH = model_dir / 'cmudict.dict'
    rows = [{'id': str(i), 'text': t} for i, t in enumerate(req['lines'])]
    emit('progress', stage='loading', progress=0)
    audio = decode(req['audio'])
    duration = len(audio) / ctc.SR
    ts = max(0.0, float(req.get('trimStart') or 0))
    te = req.get('trimEnd')
    end = min(float(te), duration) if te else duration

    # 1. Whisper Base: the song language for Latin-script lyrics, then the lines it confidently hears.
    whisper_device = device
    try:
        model = whisper_pass.load_model(model_dir / 'whisper-base', device)
    except Exception as error:  # e.g. missing CUDA support in CTranslate2
        if device != 'cuda':
            raise
        log(f'The GPU could not be used for Whisper ({error}); using the CPU.')
        whisper_device = 'cpu'
        model = whisper_pass.load_model(model_dir / 'whisper-base', 'cpu')
    lang = req.get('language') or 'none'
    if lang not in whisper_pass.CJK_LANGS:
        lang, prob = whisper_pass.detect_language(model, audio)
        log(f'Detected language {lang} ({prob:.2f}).')
    emit('progress', stage='listening', progress=0)
    whisper_starts, _ = whisper_pass.whisper_lines(
        model, audio, rows, lang, lambda p: emit('progress', stage='listening', progress=round(p, 3)))
    del model

    # 2. Phoneme aligner over the trimmed vocals.
    emit('progress', stage='aligning', progress=0)
    session, aligner_device, precision = aligner_session(model_dir, device)
    vocab = g2p.Vocab(json.loads((model_dir / 'vocab.json').read_text(encoding='utf-8')))
    blank = vocab.v['<pad>']
    words, own = [], []
    for i, r in enumerate(rows):
        text = _sung_text(r['text'])
        if text:
            for w in g2p.line_words(text, lang, vocab):
                words.append(w)
                own.append(i)
    if not words:
        return {'type': 'error', 'code': 'no_lyrics', 'message': 'No singable lyrics to align.'}
    clip = audio[round(ts * ctc.SR):round(end * ctc.SR)]
    em = ctc.emissions(session, clip, on_progress=lambda p: emit('progress', stage='aligning', progress=round(p, 3)))
    tokens = [vocab.v[c] for w in words for c in w]
    if em.shape[0] < len(tokens):
        return {'type': 'error', 'code': 'too_short', 'message': 'The vocals are too short for these lyrics.'}
    path, scores = ctc.forced_align(em, tokens, blank)
    spans = ctc.merge_tokens(path, np.exp(scores), blank)
    feats = line_features(rows, words, own, spans, path, scores, em.max(axis=1), ts, (len(clip) / ctc.SR) / em.shape[0], blank)

    # 3. Confidence labels.
    for x, w in zip(feats, whisper_starts):
        x['whisper_start'] = w
    labels, check = confidence.label_lines(feats, confidence.RULE)
    lines = []
    for x, label in zip(feats, labels):
        if x['start'] is None:
            lines.append({'start': None, 'end': None, 'label': None})
        else:
            lines.append({'start': round(x['start'] - ts, 3), 'end': round(x['end'] - ts, 3), 'label': label,
                          'whisper': None if x['whisper_start'] is None else round(x['whisper_start'] - ts, 3),
                          'features': {k: x[k] for k in ('mean_tok', 'llr_per_frame', 'sec_per_token', 'nonblank_frac')}})
    return {'type': 'result', 'lines': lines, 'lyricsMatch': check['match'], 'agree': check['agree'],
            'anchors': check['anchors'], 'language': lang, 'device': aligner_device, 'whisperDevice': whisper_device,
            'precision': precision, 'seconds': round(time.monotonic() - started, 2),
            'unknownSymbols': dict(g2p.UNKNOWN)}


def main():
    try:
        req = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
        send(run(req))
    except Exception as error:
        emit('error', code='failed', message=f'{type(error).__name__}: {error}', detail=traceback.format_exc())
        sys.exit(1)


if __name__ == '__main__':
    main()
