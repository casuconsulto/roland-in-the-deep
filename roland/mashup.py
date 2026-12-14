"""phrase-level demos: adele chorus re-render + creep mashup test.

oz's ruling 2026-12-13 20:48: "phrase-level tts but creep mashup test".
two renders, one backing (the adele chorus skeleton, 105bpm):

  v6-phrase-*   adele chorus, phrase-level tts voice
  creep-*       creep lead (phrase-level tts, creep words, creep contour
                in hawking register) over the adele chorus backing

creep time-mapping: proportional. the creep chorus cluster (phrases
65.24-108.82s in the corpus) is linearly mapped onto the adele chorus
window from her first chorus phrase onset (63.46s) to the window end
(98s), phrase/word/contour times all transformed by the same map.
proportional over bar-snapping because creep phrases don't share
adele's bar structure; snapping onsets to her grid would shred his
phrase-internal timing, which is the thing being tested. the key
clash is the aesthetic; diction is the gate.

usage: python3 -m roland.mashup
"""

from __future__ import annotations

import json
import subprocess

import numpy as np

from .pitch import haunted_blend, map_register, smooth_contour, track_f0
from .proof import PATCHES, ROOT, ensure_mono_stems, extract_layers, load_wav, write_wav
from .skeleton import build_skeleton
from .synth import render_events
from .tts import render_phrase_tts_vocal

SR = 22050
ADELE_START, ADELE_END = 60.0, 98.0
CREEP_SRC = (65.24, 108.82)   # chorus cluster in the corpus
CREEP_DST = (63.46, 98.0)     # adele first chorus onset -> window end


def contour_for(vocal: np.ndarray, lo: float, hi: float) -> tuple[np.ndarray, np.ndarray]:
    """hawking-register contour over a window of a vocal stem."""
    pad = 5.0
    a = max(0, int((lo - pad) * SR))
    b = int((hi + pad) * SR)
    times, f0_raw, conf = track_f0(vocal[a:b], SR)
    times = times + a / SR
    f0 = smooth_contour(f0_raw, conf)
    return times, map_register(haunted_blend(f0, 0.85))


def mix_with(backing: np.ndarray, vocal_sig: np.ndarray,
             words: list[dict], start_s: float) -> np.ndarray:
    """vocal forward, backing ducked under sung words (same as proof)."""
    n = max(len(vocal_sig), len(backing))
    duck = np.ones(n)
    for w in words:
        i0 = max(0, int((w["start_s"] - start_s) * SR))
        i1 = min(n, int((w["end_s"] - start_s) * SR))
        duck[i0:i1] = 0.45
    kernel = np.ones(2048) / 2048
    duck = np.convolve(np.pad(duck, 1024, mode="edge"), kernel, mode="valid")[:n]
    mix = np.zeros(n, dtype=np.float64)
    mix[: len(backing)] += backing * 0.55 * duck[: len(backing)]
    mix[: len(vocal_sig)] += vocal_sig * 1.1
    peak = np.max(np.abs(mix)) or 1.0
    return (mix / peak * 0.92).astype(np.float32)


def to_mp3(wav_name: str) -> None:
    src = ROOT / "renders" / wav_name
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(src),
         "-codec:a", "libmp3lame", "-b:a", "160k",
         str(src.with_suffix(".mp3"))],
        check=True,
    )


def map_time(t: float) -> float:
    (s0, s1), (d0, d1) = CREEP_SRC, CREEP_DST
    return d0 + (t - s0) * (d1 - d0) / (s1 - s0)


def main() -> None:
    renders = ROOT / "renders"
    renders.mkdir(parents=True, exist_ok=True)

    # adele: layers, stems, backing, contour
    adele = extract_layers("Rolling in the Deep")
    adele_stems = ensure_mono_stems(adele, SR)
    _, adele_vocal = load_wav(adele_stems["vocal"])
    _, adele_inst = load_wav(adele_stems["instrumental"])
    events, analysis = build_skeleton(adele_inst, SR, ADELE_START, ADELE_END, PATCHES)
    backing = render_events(events, sr=SR)
    write_wav(renders / "v6-backing.wav", SR, backing)

    # 1. adele chorus, phrase-level voice
    a_times, a_contour = contour_for(adele_vocal, ADELE_START, ADELE_END)
    a_phrases = [p for p in adele["phrases"]
                 if p["end_s"] > ADELE_START and p["start_s"] < ADELE_END]
    a_words = [w for p in a_phrases for w in p["words"]
               if w["end_s"] > ADELE_START and w["start_s"] < ADELE_END]
    a_vocal = render_phrase_tts_vocal(a_phrases, a_times, a_contour, sr=SR,
                                      start_s=ADELE_START, end_s=ADELE_END)
    write_wav(renders / "v6-phrase-vocal.wav", SR, a_vocal)
    write_wav(renders / "v6-phrase-mix.wav", SR,
              mix_with(backing, a_vocal, a_words, ADELE_START))
    to_mp3("v6-phrase-mix.wav")
    (ROOT / "data" / "representation.json").write_text(
        json.dumps({"words": a_words}))

    # 2. creep lead over the adele chorus backing
    creep = extract_layers("Creep")
    creep_stems = ensure_mono_stems(creep, SR, prefix="creep-")
    _, creep_vocal = load_wav(creep_stems["vocal"])
    c_times, c_contour = contour_for(creep_vocal, *CREEP_SRC)
    c_phrases = []
    for p in creep["phrases"]:
        if p["end_s"] <= CREEP_SRC[0] or p["start_s"] >= CREEP_SRC[1]:
            continue
        c_phrases.append({
            "start_s": map_time(p["start_s"]),
            "end_s": map_time(p["end_s"]),
            "words": [{"text": w["text"],
                       "start_s": map_time(w["start_s"]),
                       "end_s": map_time(w["end_s"])} for w in p["words"]],
        })
    c_words = [w for p in c_phrases for w in p["words"]]
    c_vocal = render_phrase_tts_vocal(
        c_phrases, np.array([map_time(t) for t in c_times]), c_contour,
        sr=SR, start_s=ADELE_START, end_s=ADELE_END)
    write_wav(renders / "creep-mashup-vocal.wav", SR, c_vocal)
    write_wav(renders / "creep-mashup-mix.wav", SR,
              mix_with(backing, c_vocal, c_words, ADELE_START))
    to_mp3("creep-mashup-mix.wav")
    (ROOT / "data" / "creep-representation.json").write_text(
        json.dumps({"words": c_words}))

    recipe = {
        "adele_phrase_chorus": {
            "window_s": [ADELE_START, ADELE_END],
            "phrases": len(a_phrases), "words": len(a_words),
            "tempo_bpm_measured": analysis["tempo_bpm"],
        },
        "creep_mashup": {
            "creep_src_window_s": list(CREEP_SRC),
            "mapped_onto_s": list(CREEP_DST),
            "time_map": "proportional (linear), phrase/word/contour alike",
            "phrases": len(c_phrases), "words": len(c_words),
            "backing": "adele chorus skeleton, same events as v6",
        },
    }
    (renders / "mashup-recipe.json").write_text(json.dumps(recipe, indent=2))
    print(json.dumps(recipe, indent=2))


if __name__ == "__main__":
    main()
