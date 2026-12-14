"""actual-vocal mashup: real creep vocal over real adele instrumental.

oz's ruling 2026-12-13 21:21: "i want to do the mashup with the actual
vocals and audio, like a regular mashup" — and noted it might belong to
audio ransom note rather than roland. it lives here for now (renders
gitignored, corpus read by path); the module is deliberately
self-contained (pure helpers + one cli) so it can move to the ransom
repo later without dragging the tts machinery along.

craft, measured not assumed:
  tempo   creep chorus 91.75bpm, adele chorus 105.0bpm (onset-flux grid
          search, skeleton.estimate_tempo). creep vocal rubberband
          time-stretched by 105/91.75 so his bars land on her bars.
  key     creep melody pitch-class histogram (f0-tracked vocal stem)
          scored against adele chorus chord tones (Cm Bb Ab). -4
          semitones wins clearly: 81.7% of melody frames on chord
          tones vs 61.5% unshifted, 75.2% at +1. theory agrees: creep's
          G B C Cm loop becomes Eb G Ab Abm, i.e. III-V-VI-ish in her
          Cm. rubberband formant-preserved pitch shift, so -4 reads as
          a deeper voice, not a chipmunk in reverse.
  align   creep first chorus phrase onset (65.24s corpus) placed one
          adele bar (2.286s) into the bed; after tempo stretch his
          phrase onsets keep their sung relationship to the bar grid.
  mix     bed ducked up to ~3db under vocal envelope, vocal gain-staged
          to sit as lead, fades in/out, peak-normalized, no clipping.

usage: python3 -m roland.actual_mashup
"""

from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.signal import butter, lfilter

from .pitch import smooth_contour, track_f0
from .proof import ROOT, load_wav, write_wav
from .skeleton import estimate_tempo

SR = 22050
ADELE_BED = (60.0, 102.0)       # chorus instrumental, extended tail
CREEP_SEG = (64.70, 109.40)     # chorus cluster + breath padding
CREEP_ONSET = 65.24             # first chorus phrase onset in segment
ADELE_CHORD_PCS = {0, 2, 3, 5, 7, 8, 10}  # Cm Bb Ab chord tones


def pitch_class_hist(f0: np.ndarray) -> np.ndarray:
    """voiced f0 frames -> pitch-class histogram (12,), sums to 1."""
    voiced = f0[f0 > 0]
    if len(voiced) == 0:
        return np.zeros(12)
    midi = np.round(69 + 12 * np.log2(voiced / 440.0)).astype(int)
    hist = np.bincount(midi % 12, minlength=12).astype(float)
    return hist / hist.sum()


def consonance(hist: np.ndarray, shift: int, chord_pcs: set[int]) -> float:
    """fraction of melody frames landing on chord tones after shift."""
    return float(sum(hist[i] for i in range(12)
                     if (i + shift) % 12 in chord_pcs))


def choose_shift(hist: np.ndarray, chord_pcs: set[int],
                 lo: int = -6, hi: int = 6,
                 penalty_per_semitone: float = 0.015) -> tuple[int, dict]:
    """best shift by consonance, mildly penalized for distance."""
    scores = {s: consonance(hist, s, chord_pcs) for s in range(lo, hi + 1)}
    best = max(scores, key=lambda s: scores[s] - penalty_per_semitone * abs(s))
    return best, scores


def duck_bed(bed: np.ndarray, vocal: np.ndarray, sr: int,
             max_duck_db: float = 3.0, smooth_s: float = 0.15) -> np.ndarray:
    """duck bed under vocal envelope (sidechain-ish, offline)."""
    n = min(len(bed), len(vocal))
    env = np.abs(vocal[:n])
    win = max(1, int(smooth_s * sr))
    env = np.convolve(env, np.ones(win) / win, mode="same")
    env = env / (np.percentile(env, 95) or 1.0)
    gain = 1.0 - (1.0 - 10 ** (-max_duck_db / 20)) * np.clip(env, 0, 1)
    out = bed.copy()
    out[:n] *= gain
    return out


def fade(x: np.ndarray, sr: int, fade_in_s: float, fade_out_s: float) -> np.ndarray:
    out = x.astype(np.float64).copy()
    fi, fo = int(fade_in_s * sr), int(fade_out_s * sr)
    if fi > 0:
        out[:fi] *= np.linspace(0, 1, fi)
    if fo > 0:
        out[-fo:] *= np.linspace(1, 0, fo)
    return out


def rubberband(x: np.ndarray, sr: int, tempo: float, semitones: float) -> np.ndarray:
    """ffmpeg rubberband: time-stretch + formant-preserved pitch shift."""
    pitch = 2 ** (semitones / 12)
    with tempfile.TemporaryDirectory() as td:
        src, dst = Path(td) / "in.wav", Path(td) / "out.wav"
        write_wav(src, sr, x.astype(np.float32))
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af",
             f"rubberband=tempo={tempo:.6f}:pitch={pitch:.6f}:formant=preserved",
             str(dst)], check=True)
        _, y = load_wav(dst)
    return y


def main() -> None:
    data, renders = ROOT / "data", ROOT / "renders"
    _, adele_inst = load_wav(data / "instrumental.wav")
    _, creep_vocal = load_wav(data / "creep-vocal.wav")
    _, creep_inst = load_wav(data / "creep-instrumental.wav")

    adele_bpm, _ = estimate_tempo(
        adele_inst[int(60 * SR):int(98 * SR)], SR, lo=90, hi=120)
    creep_bpm, _ = estimate_tempo(
        creep_inst[int(60 * SR):int(115 * SR)], SR, lo=80, hi=110)
    tempo_ratio = adele_bpm / creep_bpm

    seg = creep_vocal[int(CREEP_SEG[0] * SR):int(CREEP_SEG[1] * SR)]
    _, f0, conf = track_f0(seg, SR)
    hist = pitch_class_hist(smooth_contour(f0, conf))
    shift, scores = choose_shift(hist, ADELE_CHORD_PCS)

    stretched = rubberband(seg, SR, tempo_ratio, shift)
    # gentle presence lift so the lead cuts without shouting
    b, a = butter(2, 3000 / (SR / 2), btype="high")
    stretched = stretched + 0.35 * lfilter(b, a, stretched)

    bed = adele_inst[int(ADELE_BED[0] * SR):int(ADELE_BED[1] * SR)].copy()
    bar_s = 4 * 60 / adele_bpm
    onset_pad = (CREEP_ONSET - CREEP_SEG[0]) / tempo_ratio
    place_at = bar_s - onset_pad  # first phrase onset one bar in
    vocal_track = np.zeros_like(bed)
    i0 = int(place_at * SR)
    i1 = min(len(bed), i0 + len(stretched))
    vocal_track[i0:i1] += stretched[:i1 - i0]

    # gain staging: vocal lead rms ~1.25x bed rms over the vocal span
    span = slice(i0, i1)
    bed_rms = float(np.sqrt(np.mean(bed[span] ** 2))) or 1.0
    voc_rms = float(np.sqrt(np.mean(vocal_track[span] ** 2))) or 1.0
    vocal_track *= 1.25 * bed_rms / voc_rms
    bed = duck_bed(bed, vocal_track, SR)

    mix = fade(bed + vocal_track, SR, 0.4, 2.5)
    mix = mix / (np.max(np.abs(mix)) or 1.0) * 0.92
    renders.mkdir(exist_ok=True)
    write_wav(renders / "creep-actual-mashup.wav", SR, mix.astype(np.float32))
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i",
         str(renders / "creep-actual-mashup.wav"),
         "-codec:a", "libmp3lame", "-b:a", "160k",
         str(renders / "creep-actual-mashup.mp3")], check=True)

    recipe = {
        "adele_bed_s": ADELE_BED, "creep_segment_s": CREEP_SEG,
        "adele_bpm_measured": adele_bpm, "creep_bpm_measured": creep_bpm,
        "tempo_stretch_ratio": round(tempo_ratio, 4),
        "pitch_shift_semitones": shift,
        "consonance_by_shift": {str(k): round(v, 3) for k, v in scores.items()},
        "vocal_onset_placed_s": round(bar_s, 3),
        "mix_duration_s": round(len(mix) / SR, 2),
    }
    (renders / "creep-actual-mashup-recipe.json").write_text(
        json.dumps(recipe, indent=1))
    print(json.dumps(recipe, indent=1))


if __name__ == "__main__":
    main()
