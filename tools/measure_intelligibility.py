"""measure vocal intelligibility with whisper, without printing lyrics.

transcribes a rendered vocal and compares against the representation's
word list: word overlap (multiset) and sequence similarity. prints only
metrics — the lyric text stays in the private data/ folder where it lives.

usage (needs faster-whisper, e.g. the transcribe venv):
  ~/workspace/.venv-transcribe/bin/python tools/measure_intelligibility.py \
      renders/proof-vocal.wav
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def normalize(text: str) -> list[str]:
    return re.findall(r"[a-z']+", text.lower())


def main() -> None:
    wav = sys.argv[1] if len(sys.argv) > 1 else "renders/proof-vocal.wav"
    model_size = sys.argv[2] if len(sys.argv) > 2 else "small"
    from faster_whisper import WhisperModel

    # load wav ourselves and hand whisper a 16k float array; its bundled
    # decoder disagrees with the installed av version about kwargs.
    import wave

    import numpy as np

    with wave.open(str(ROOT / wav)) as w:
        sr = w.getframerate()
        audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    audio = audio.astype(np.float32) / 32768.0
    if sr != 16000:
        n = int(len(audio) * 16000 / sr)
        audio = np.interp(np.linspace(0, len(audio) - 1, n),
                          np.arange(len(audio)), audio).astype(np.float32)

    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(audio, language="en", beam_size=5)
    heard = normalize(" ".join(s.text for s in segments))

    rep_path = sys.argv[3] if len(sys.argv) > 3 else "data/representation.json"
    rep = json.loads((ROOT / rep_path).read_text())
    expected = normalize(" ".join(w["text"] for w in rep["words"]))

    overlap = sum((Counter(heard) & Counter(expected)).values())
    seq = SequenceMatcher(None, expected, heard).ratio()
    print(json.dumps({
        "wav": wav,
        "model": model_size,
        "expected_words": len(expected),
        "heard_words": len(heard),
        "word_overlap": overlap,
        "overlap_pct_of_expected": round(100 * overlap / max(len(expected), 1), 1),
        "sequence_similarity": round(seq, 3),
    }, indent=2))


if __name__ == "__main__":
    main()
