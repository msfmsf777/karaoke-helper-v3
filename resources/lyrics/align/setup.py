"""Installs what lyrics auto-align needs into one cache folder (<separation runtime>/lyrics-align/v2):

  model.int8.onnx (CPU) or model.fp32.onnx (GPU), vocab.json, cmudict.dict   from the aligner model repo, pinned
  whisper-base/                                                                Systran/faster-whisper-base (MIT), pinned
  packages/                                                                    pinned wheels via pip (onnxruntime, av,
                                                                               faster-whisper, ctranslate2, uroman)
Every file is checked against its SHA-256 before it is used; files are staged in a temporary folder and published at
the end, with ready.json written last. A verified file from an older cache (--reuse) is copied instead of downloaded.
usage: python -I setup.py --cache-dir DIR --variant cpu|gpu [--reuse DIR] [--watch-stdin]
stdout: LYRICS_ALIGN_SETUP_PROGRESS <stage> [percent]; on failure stderr: LYRICS_ALIGN_SETUP_ERROR <reason>.
The aligner download address can be pointed elsewhere for tests with KHELPER_ALIGN_MODEL_URL (http(s):// or file:///).
"""
import argparse
import errno
import hashlib
import http.client
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.request
from pathlib import Path

# The aligner model repo on Hugging Face (ONNX conversion of facebook/wav2vec2-xlsr-53-espeak-cv-ft, Apache-2.0).
ALIGNER_REPO = 'msfmsf777/khelper-lyrics-aligner'
ALIGNER_REVISION = '7568055e33ca35653b4897b45c1b4af8a64a7ccd'
ALIGNER_FILES = {  # name: (sha256, size)
    'model.int8.onnx': ('eeee4c28aaf02cee188e1864ed3be21256bf695fd8fc610cfb94fdb0bd94a8fb', 355393426),
    'model.fp32.onnx': ('cd62338e55a700c94194dbcf288b2f654d83e91af205eda3522aa0be3addc850', 1263773442),
    'vocab.json': ('d732ab2456c0c017930001dc9af0b41b3b93d25b2eb9740bf9d925508d7d87d0', 4637),
    'cmudict.dict': ('81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22', 3618488),
}
WHISPER_REPO = 'Systran/faster-whisper-base'
WHISPER_REVISION = 'ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66'
WHISPER_FILES = {
    'model.bin': ('d01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9', 145217532),
    'config.json': ('56a6d8110d311f19c8f0471e562832c7527f146b567275bfca59fcf7c184da9a', 2309),
    'tokenizer.json': ('fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab', 2203239),
    'vocabulary.txt': ('34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913', 459861),
}
# Licences: onnxruntime MIT, av BSD-3, faster-whisper MIT, ctranslate2 MIT, uroman MIT-style (with attribution).
PACKAGES = ['onnxruntime==1.23.2', 'av==17.1.0', 'faster-whisper==1.2.1', 'ctranslate2==4.6.3', 'uroman==1.3.1.1']
IMPORT_CHECK = 'import onnxruntime, av, faster_whisper, ctranslate2, uroman, numpy'
VERSION = 1  # bump when the set of files changes; ready.json must match
CANCELLED = threading.Event()


class SetupCancelled(Exception):
    pass


class DownloadFailed(Exception):
    pass


class ChecksumMismatch(ValueError):
    pass


class PackagesFailed(ValueError):
    pass


def failure_reason(error):
    if isinstance(error, SetupCancelled):
        return 'cancelled'
    if isinstance(error, DownloadFailed):
        return 'network'
    if isinstance(error, ChecksumMismatch):
        return 'verification'
    if isinstance(error, (PackagesFailed, subprocess.CalledProcessError)):
        return 'packages'
    if isinstance(error, OSError):
        if error.errno in (errno.ENOSPC, getattr(errno, 'EDQUOT', -1)) or getattr(error, 'winerror', None) in (39, 112):
            return 'disk-space'
        if error.errno in (errno.EACCES, errno.EPERM, errno.EROFS):
            return 'permissions'
    return 'unknown'


def progress(stage, percent=None):
    print(f'LYRICS_ALIGN_SETUP_PROGRESS {stage}' + ('' if percent is None else f' {percent}'), flush=True)


def watch_stdin():
    try:
        while os.read(sys.stdin.fileno(), 1):
            pass
    except OSError:
        pass
    finally:
        CANCELLED.set()


def check_cancelled():
    if CANCELLED.is_set():
        raise SetupCancelled('Setup cancelled')


def copy_and_hash(source, destination=None, on_bytes=None, downloading=False):
    digest = hashlib.sha256()
    read = getattr(source, 'read1', source.read)
    received = 0
    while True:
        check_cancelled()
        try:
            chunk = read(1024 * 1024)
        except (OSError, http.client.HTTPException) as error:
            if downloading:
                raise DownloadFailed(str(error)) from error
            raise
        if not chunk:
            break
        digest.update(chunk)
        if destination is not None:
            destination.write(chunk)
        received += len(chunk)
        if on_bytes:
            on_bytes(received)
    return digest.hexdigest(), received


def file_ok(path, sha, size):
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open('rb') as f:
        return copy_and_hash(f)[0] == sha


def aligner_base_url():
    return os.environ.get('KHELPER_ALIGN_MODEL_URL') or f'https://huggingface.co/{ALIGNER_REPO}/resolve/{ALIGNER_REVISION}/'


def fetch(files, base_url, folder, sources, report):
    """Stage each file in folder: a verified copy from a source folder if any, else a download. report(done, total)."""
    total = sum(size for _, size in files.values())
    done = 0
    for name, (sha, size) in files.items():
        check_cancelled()
        target = folder / name
        reused = next((s / name for s in sources if file_ok(s / name, sha, size)), None)
        if reused is not None:
            try:
                os.link(reused, target)  # same volume: share the bytes; files are never modified in place
            except OSError:
                shutil.copyfile(reused, target)
        else:
            url = base_url.rstrip('/') + '/' + name
            try:
                response = urllib.request.urlopen(url, timeout=120)
            except (OSError, http.client.HTTPException) as error:
                raise DownloadFailed(f'{name}: {error}') from error
            with response, target.open('wb') as out:
                digest, received = copy_and_hash(response, out, lambda n: report(done + n, total), downloading=True)
            if received != size:
                raise DownloadFailed(f'{name}: the download ended early ({received} of {size} bytes)')
            if digest != sha:
                raise ChecksumMismatch(f'Checksum mismatch for {name}')
        done += size
        report(done, total)


def run_command(command):
    check_cancelled()
    with subprocess.Popen(command, stdin=subprocess.DEVNULL) as process:
        try:
            while True:
                check_cancelled()
                try:
                    return process.wait(timeout=0.2)
                except subprocess.TimeoutExpired:
                    pass
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait()


def packages_load(folder):
    return (folder / 'onnxruntime').is_dir() and run_command(
        [sys.executable, '-I', '-S', '-B', '-c', f'import sys; sys.path.insert(0, sys.argv[1]); {IMPORT_CHECK}', str(folder)]) == 0


def marker(variant):
    model = 'model.int8.onnx' if variant == 'cpu' else 'model.fp32.onnx'
    return {'version': VERSION, 'variant': variant, 'aligner': {'repo': ALIGNER_REPO, 'revision': ALIGNER_REVISION, 'model': model},
            'whisper': {'repo': WHISPER_REPO, 'revision': WHISPER_REVISION}, 'packages': PACKAGES}


def is_ready(cache, variant):
    try:
        if json.loads((cache / 'ready.json').read_text(encoding='utf-8')) != marker(variant):
            return False
    except (OSError, ValueError):
        return False
    files = {k: v for k, v in ALIGNER_FILES.items() if not k.startswith('model.') or k == marker(variant)['aligner']['model']}
    return all((cache / n).is_file() and (cache / n).stat().st_size == s for n, (_, s) in files.items()) and \
        all((cache / 'whisper-base' / n).is_file() for n in WHISPER_FILES) and (cache / 'packages' / 'onnxruntime').is_dir()


def setup(cache, variant, reuse):
    if is_ready(cache, variant):
        print(f'Already installed: {cache}')
        return
    cache.parent.mkdir(parents=True, exist_ok=True)
    model = marker(variant)['aligner']['model']
    aligner = {k: v for k, v in ALIGNER_FILES.items() if not k.startswith('model.') or k == model}
    with tempfile.TemporaryDirectory(dir=cache.parent, prefix='.v2-staging-') as staging:
        build = Path(staging)
        sizes = {'aligner': sum(s for _, s in aligner.values()), 'whisper': sum(s for _, s in WHISPER_FILES.values())}
        last = [-1]

        def report(offset):
            def on(done, total):
                percent = min(99, (offset + done) * 100 // (sizes['aligner'] + sizes['whisper']))
                if percent != last[0]:
                    last[0] = percent
                    progress('downloading', percent)
            return on

        progress('downloading', 0)
        fetch(aligner, aligner_base_url(), build, [cache] + ([reuse] if reuse else []), report(0))
        (build / 'whisper-base').mkdir()
        fetch(WHISPER_FILES, f'https://huggingface.co/{WHISPER_REPO}/resolve/{WHISPER_REVISION}/', build / 'whisper-base',
              [cache / 'whisper-base'] + ([reuse / 'whisper-base'] if reuse else []), report(sizes['aligner']))
        progress('installing')
        if packages_load(cache / 'packages'):
            packages = None  # keep the installed packages
        else:
            packages = build / 'packages'
            command = [sys.executable, '-m', 'pip', 'install', '--only-binary=:all:', '--disable-pip-version-check',
                       '--no-warn-script-location', '--no-compile', '--ignore-installed', '--target', str(packages), *PACKAGES]
            if result := run_command(command):
                raise subprocess.CalledProcessError(result, command)
            if not packages_load(packages):
                raise PackagesFailed('The installed packages failed to load')
        progress('verifying')
        check_cancelled()
        # Publish: replace files one by one, the marker last, so an interrupted run can simply be repeated.
        cache.mkdir(exist_ok=True)
        (cache / 'ready.json').unlink(missing_ok=True)
        for other in ('model.int8.onnx', 'model.fp32.onnx'):
            if other != model:
                (cache / other).unlink(missing_ok=True)
        for name in aligner:
            (build / name).replace(cache / name)
        if (cache / 'whisper-base').exists():
            shutil.rmtree(cache / 'whisper-base')
        (build / 'whisper-base').replace(cache / 'whisper-base')
        if packages is not None:
            if (cache / 'packages').exists():
                shutil.rmtree(cache / 'packages')
            packages.replace(cache / 'packages')
        (cache / 'ready.json').write_text(json.dumps(marker(variant), indent=2), encoding='utf-8')
    print(f'Installed to {cache}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache-dir', type=Path, required=True)
    parser.add_argument('--variant', choices=('cpu', 'gpu'), required=True)
    parser.add_argument('--reuse', type=Path, help='an older cache whose verified files can be copied')
    parser.add_argument('--watch-stdin', action='store_true', help='stop when the parent closes stdin')
    parser.add_argument('--check', action='store_true', help='only report whether the cache is ready (exit 0 = ready)')
    args = parser.parse_args()
    if args.check:
        raise SystemExit(0 if is_ready(args.cache_dir, args.variant) else 1)
    if args.watch_stdin:
        threading.Thread(target=watch_stdin, daemon=True).start()
    reuse = args.reuse if args.reuse and args.reuse.is_dir() and args.reuse.resolve() != args.cache_dir.resolve() else None
    try:
        setup(args.cache_dir, args.variant, reuse)
    except (OSError, ValueError, subprocess.CalledProcessError, SetupCancelled, DownloadFailed) as error:
        print(f'LYRICS_ALIGN_SETUP_ERROR {failure_reason(error)}', file=sys.stderr, flush=True)
        raise SystemExit(f'Lyrics auto-align setup failed: {error}') from None


if __name__ == '__main__':
    main()
