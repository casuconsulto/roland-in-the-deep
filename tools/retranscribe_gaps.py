"""re-transcribe corpus gap windows with a better whisper model.

the ingest whisper pass ate whole lines of rolling in the deep. this
re-runs the vocal stem over just the known phrase-gap windows (plus a
margin, so whisper gets context) with the largest cached model, gates
the result through roland.overlay.gate_recovered, and writes the
survivors to data/lyric-overlay.json (private, gitignored) with
provenance. ransom.db is read-only here and never modified. prints
counts/timestamps only — lyric text stays in data/.

usage (needs faster-whisper, e.g. the transcribe venv):
  ~/workspace/.venv-transcribe/bin/python tools/retranscribe_gaps.py \
      [--model small] [--margin 2.0]
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import wave
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from roland.overlay import GAP_WINDOWS, MIN_PROB, gate_recovered  # noqa: E402

RANSOM_DB = Path.home() / "workspace" / "audio-ransom-note" / "ransom.db"


def existing_words() -> list[dict]:
    db = sqlite3.connect(f"file:{RANSOM_DB}?mode=ro", uri=True)
    return [{"text": t, "start_s": s, "end_s": e} for t, s, e in db.execute(
        "select w.text, w.start_s, w.end_s from word w "
        "join phrase p on p.id = w.phrase_id "
        "join song on song.id = p.song_id "
        "where song.title = 'Rolling in the Deep' order by w.start_s")]


def load_vocal_16k() -> "object":
    import numpy as np

    with wave.open(str(ROOT / "data" / "vocal.wav")) as w:
        sr = w.getframerate()
        audio = np.frombuffer(w.readframes(w.getnframes()),
                              dtype=np.int16).astype(np.float32) / 32768.0
    if sr != 16000:
        n = int(len(audio) * 16000 / sr)
        audio = np.interp(np.linspace(0, len(audio) - 1, n),
                          np.arange(len(audio)), audio).astype(np.float32)
    return audio


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--model", default="small",
                    help="faster-whisper model (largest cached: small)")
    ap.add_argument("--margin", type=float, default=2.0,
                    help="context seconds either side of each gap")
    ap.add_argument("--out", default="data/lyric-overlay.json")
    args = ap.parse_args()

    from faster_whisper import WhisperModel

    audio = load_vocal_16k()
    existing = existing_words()
    model = WhisperModel(args.model, device="cpu", compute_type="int8")

    gaps_out = []
    for gs, ge in GAP_WINDOWS:
        s = max(0.0, gs - args.margin)
        seg = audio[int(s * 16000):int((ge + args.margin) * 16000)]
        segments, _ = model.transcribe(
            seg, language="en", beam_size=5, word_timestamps=True,
            condition_on_previous_text=False, temperature=0.0)
        candidates = []
        for segment in segments:
            for wd in segment.words or []:
                candidates.append({
                    "text": wd.word.strip(),
                    "start_s": round(s + wd.start, 3),
                    "end_s": round(s + wd.end, 3),
                    "probability": round(float(wd.probability), 3),
                })
        kept = gate_recovered(candidates, existing, [(gs, ge)])
        gaps_out.append({
            "start_s": gs, "end_s": ge,
            "candidates": len(candidates),
            "recovered": [{k: w[k] for k in
                           ("text", "start_s", "end_s", "probability")}
                          for w in kept],
        })
        print(f"gap {gs}-{ge}s: {len(candidates)} candidates, "
              f"{len(kept)} recovered "
              f"(probs {[w['probability'] for w in kept]})")

    overlay = {
        "provenance": {
            "method": "re-transcribe vocal-stem gap windows, gated",
            "model": f"faster-whisper-{args.model} int8 cpu",
            "margin_s": args.margin,
            "min_probability": MIN_PROB,
            "source_stem": "data/vocal.wav (demucs vocal, mono 22050)",
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "ransom_db_modified": False,
        },
        "gaps": gaps_out,
    }
    out = ROOT / args.out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(overlay, indent=2))
    total = sum(len(g["recovered"]) for g in gaps_out)
    print(f"wrote {args.out}: {total} recovered words total")


if __name__ == "__main__":
    main()
