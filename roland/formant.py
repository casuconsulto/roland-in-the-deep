"""willow-talk-style formant voice.

a glottal-ish pulse source (plus noise for fricatives) through parallel
formant resonators. phoneme targets interpolate over time; pitch comes
from the measured contour of the original singer, sample by sample, so
slides and vibrato possess the fake voice. this is deliberately not a
good tts. good tts is available elsewhere and sounds like nobody.
"""

from __future__ import annotations

import numpy as np
from scipy.signal import lfilter, lfilter_zi

from .g2p import word_to_phonemes
from .pitch import contour_at

# vowel formant targets (f1, f2, f3) hz, neutral adult-ish
VOWELS = {
    "IY": (270, 2290, 3010), "IH": (390, 1990, 2550),
    "EH": (530, 1840, 2480), "AE": (660, 1720, 2410),
    "AA": (730, 1090, 2440), "AO": (570, 840, 2410),
    "UH": (440, 1020, 2240), "UW": (300, 870, 2240),
    "AH": (640, 1190, 2390), "ER": (490, 1350, 1690),
}
DIPHTHONGS = {  # start -> end vowel
    "EY": ("EH", "IY"), "AY": ("AA", "IY"), "AW": ("AA", "UW"),
    "OY": ("AO", "IY"), "OW": ("AO", "UW"),
}
# consonant classes: (kind, formant-ish centre hz, relative amp, base dur s)
CONSONANTS = {
    "M": ("nasal", 250, 0.5, 0.07), "N": ("nasal", 250, 0.5, 0.06),
    "NG": ("nasal", 250, 0.5, 0.07),
    "L": ("liquid", 360, 0.6, 0.06), "R": ("liquid", 490, 0.6, 0.06),
    "W": ("liquid", 300, 0.6, 0.06), "Y": ("liquid", 270, 0.6, 0.05),
    "B": ("voiced_stop", 200, 0.4, 0.06), "D": ("voiced_stop", 200, 0.4, 0.05),
    "G": ("voiced_stop", 200, 0.4, 0.06),
    "V": ("voiced_fric", 4000, 0.35, 0.08), "DH": ("voiced_fric", 4000, 0.3, 0.06),
    "Z": ("voiced_fric", 5500, 0.4, 0.09), "ZH": ("voiced_fric", 3500, 0.4, 0.09),
    "JH": ("voiced_fric", 3000, 0.45, 0.09),
    "P": ("stop", 1200, 0.5, 0.07), "T": ("stop", 1800, 0.5, 0.06),
    "K": ("stop", 1500, 0.5, 0.07),
    "F": ("fric", 5000, 0.35, 0.09), "TH": ("fric", 6000, 0.3, 0.08),
    "S": ("fric", 6500, 0.45, 0.10), "SH": ("fric", 3500, 0.45, 0.10),
    "CH": ("fric", 3200, 0.5, 0.10), "HH": ("fric", 1500, 0.25, 0.06),
}
VOWEL_BASE_DUR = 0.11


def _resonator(freq: float, bw: float, sr: int) -> tuple[np.ndarray, np.ndarray]:
    """two-pole resonator coefficients (klatt-style)."""
    r = np.exp(-np.pi * bw / sr)
    theta = 2 * np.pi * freq / sr
    b = np.array([1 - r])
    a = np.array([1.0, -2 * r * np.cos(theta), r * r])
    return b, a


def _phoneme_plan(phones: list[str], duration_s: float) -> list[tuple[str, float]]:
    """allocate phoneme durations inside a word's measured time span."""
    weights = []
    for p in phones:
        if p in VOWELS or p in DIPHTHONGS:
            weights.append(VOWEL_BASE_DUR * 1.6)
        elif p in CONSONANTS:
            weights.append(CONSONANTS[p][3])
        else:
            weights.append(0.05)
    total = sum(weights) or 1.0
    return [(p, duration_s * w / total) for p, w in zip(phones, weights)]


def render_vocal(
    words: list[dict],
    contour_times: np.ndarray,
    contour_f0: np.ndarray,
    sr: int = 22050,
    start_s: float = 0.0,
    end_s: float | None = None,
    seed: int = 343,
) -> np.ndarray:
    """sing words at their measured times on the measured pitch contour.

    words: [{'text', 'start_s', 'end_s'}, ...] in song time. the render
    covers [start_s, end_s] and is returned as float32 mono.
    """
    if end_s is None:
        end_s = max((w["end_s"] for w in words), default=start_s)
    n = int((end_s - start_s) * sr)
    out = np.zeros(n, dtype=np.float64)
    rng = np.random.default_rng(seed)

    # per-sample pitch for the whole window, phase-continuous
    sample_times = start_s + np.arange(n) / sr
    f0 = contour_at(contour_times, contour_f0, sample_times)
    phase = np.cumsum(2 * np.pi * f0 / sr)
    # glottal-ish source: pulse train shaped by one-pole lowpass
    source = np.sin(phase) + 0.5 * np.sin(2 * phase) + 0.25 * np.sin(3 * phase)
    source = lfilter([0.2], [1, -0.8], source)
    noise = rng.standard_normal(n)

    frame = int(0.005 * sr)  # 5ms control frames
    # resonator states for 3 formants + fricative band
    states: list[np.ndarray | None] = [None, None, None, None]
    gains = [1.0, 0.55, 0.28]

    def run_resonator(idx: int, sig: np.ndarray, freq: float, bw: float) -> np.ndarray:
        b, a = _resonator(freq, bw, sr)
        zi = states[idx]
        if zi is None:
            zi = lfilter_zi(b, a) * sig[0]
        y, zo = lfilter(b, a, sig, zi=zi)
        states[idx] = zo
        return y

    for word in words:
        phones = word_to_phonemes(word["text"])
        if not phones:
            continue
        w_start, w_end = word["start_s"], word["end_s"]
        if w_end <= start_s or w_start >= end_s:
            continue
        plan = _phoneme_plan(phones, max(w_end - w_start, 0.05))
        cursor = w_start
        for phone, dur in plan:
            seg_start, seg_end = cursor, cursor + dur
            cursor = seg_end
            i0 = max(0, int((seg_start - start_s) * sr))
            i1 = min(n, int((seg_end - start_s) * sr))
            if i1 <= i0:
                continue
            # process in control frames so formants can glide
            pos = i0
            while pos < i1:
                j = min(i1, pos + frame)
                t_frac = (pos - i0) / max(i1 - i0, 1)
                env = np.sin(np.pi * np.clip((np.arange(pos, j) - i0) / max(i1 - i0, 1), 0, 1)) ** 0.5
                env = 0.25 + 0.75 * env
                if phone in VOWELS or phone in DIPHTHONGS:
                    if phone in DIPHTHONGS:
                        a_v, b_v = DIPHTHONGS[phone]
                        fa, fb = np.array(VOWELS[a_v]), np.array(VOWELS[b_v])
                        formants = fa + (fb - fa) * t_frac
                    else:
                        formants = np.array(VOWELS[phone], dtype=float)
                    sig = np.zeros(j - pos)
                    for k in range(3):
                        sig += gains[k] * run_resonator(k, source[pos:j], formants[k], 90 + 60 * k)
                    out[pos:j] += sig * env
                elif phone in CONSONANTS:
                    kind, centre, amp, _ = CONSONANTS[phone]
                    if kind in ("nasal", "liquid", "voiced_stop"):
                        sig = run_resonator(0, source[pos:j], centre, 120)
                        sig += 0.4 * run_resonator(1, source[pos:j], centre * 3.2, 200)
                        out[pos:j] += amp * sig * env
                    elif kind == "voiced_fric":
                        sig = run_resonator(3, noise[pos:j], centre, 1200)
                        sig += 0.35 * run_resonator(0, source[pos:j], 300, 150)
                        out[pos:j] += amp * sig * env
                    elif kind == "fric":
                        sig = run_resonator(3, noise[pos:j], centre, 1400)
                        out[pos:j] += amp * sig * env
                    else:  # stop: silence then burst at the end
                        burst_at = i0 + int(0.7 * (i1 - i0))
                        if j > burst_at:
                            b0 = max(pos, burst_at)
                            sig = run_resonator(3, noise[b0:j], centre, 900)
                            decay = np.exp(-np.arange(j - b0) / (0.012 * sr))
                            out[b0:j] += amp * sig * decay
                pos = j
    peak = np.max(np.abs(out)) or 1.0
    return (out / peak * 0.85).astype(np.float32)
