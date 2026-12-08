# Smart Lyrics (lyrics auto-align): third-party notices

Smart Lyrics downloads these components on first use (Settings > Lyrics auto-align). None of them ship inside the
installer.

| Component | Source | Licence |
|---|---|---|
| Aligner model (ONNX conversion of facebook/wav2vec2-xlsr-53-espeak-cv-ft) | huggingface.co/msfmsf777/khelper-lyrics-aligner | Apache-2.0 |
| CMU Pronouncing Dictionary (cmudict.dict) | same repo, with cmudict-LICENSE | BSD-2-Clause |
| Whisper base (CTranslate2 conversion) | huggingface.co/Systran/faster-whisper-base | MIT |
| onnxruntime 1.23.2 | PyPI | MIT |
| av (PyAV) 17.1.0 | PyPI | BSD-3-Clause |
| faster-whisper 1.2.1 | PyPI | MIT |
| ctranslate2 4.6.3 | PyPI | MIT |
| uroman 1.3.1.1 | PyPI | MIT-style, with attribution (below) |

## uroman

This project uses the universal romanizer software 'uroman' written by Ulf Hermjakob, USC Information Sciences
Institute (2015-2020).

Ulf Hermjakob, Jonathan May, and Kevin Knight. 2018. Out-of-the-box universal romanization tool uroman. In
Proceedings of the 56th Annual Meeting of Association for Computational Linguistics, Demo Track.

Copyright (C) 2015-2020 Ulf Hermjakob, USC Information Sciences Institute. The full licence text is installed with the
package (uroman-1.3.1.1.dist-info/licenses/LICENSE.txt).
