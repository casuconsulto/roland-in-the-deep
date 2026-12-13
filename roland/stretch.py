"""stretch and repitch individual tts words onto measured timing/pitch.

wsola time-stretch (waveform-similarity overlap-add) for duration,
resampling for pitch, composed: resample by the pitch ratio first
(which also scales duration), then wsola to the exact word span.
no noise sources anywhere in this path — static is banned by design.
"""

from __future__ import annotations

import numpy as np


def resample(x: np.ndarray, ratio: float) -> np.ndarray:
    """resample by ratio: >1 = shorter and higher pitched."""
    if ratio == 1.0 or len(x) == 0:
        return x.copy()
    n = max(1, int(len(x) / ratio))
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(x.dtype)


def wsola(x: np.ndarray, target_len: int, win: int = 512, hop: int = 128) -> np.ndarray:
    """time-stretch x to exactly target_len samples, pitch preserved."""
    x = np.asarray(x, dtype=np.float64)
    if len(x) == 0:
        return np.zeros(target_len)
    if abs(len(x) - target_len) < hop:
        out = np.zeros(target_len)
        out[: min(len(x), target_len)] = x[:target_len]
        return out
    window = np.hanning(win)
    out = np.zeros(target_len + win)
    norm = np.zeros(target_len + win)
    # synthesis hop fixed; analysis position advances by the stretch ratio
    ratio = len(x) / target_len
    synth_pos = 0
    analysis_pos = 0.0
    tolerance = win // 2
    while synth_pos < target_len:
        centre = int(analysis_pos)
        lo = max(0, centre - tolerance)
        hi = min(len(x) - win, centre + tolerance)
        if hi <= lo:
            start = min(max(centre, 0), max(len(x) - win, 0))
        elif synth_pos == 0:
            start = 0
        else:
            # find the analysis frame most similar to the natural
            # continuation of what we already synthesized
            ref_start = synth_pos
            ref = out[ref_start : ref_start + win]
            if len(ref) < win:
                ref = np.pad(ref, (0, win - len(ref)))
            best, best_score = lo, -1e18
            # coarse-to-fine search keeps this fast enough in numpy
            for cand in range(lo, hi, 16):
                seg = x[cand : cand + win]
                score = float(np.dot(seg, ref))
                if score > best_score:
                    best, best_score = cand, score
            for cand in range(max(lo, best - 16), min(hi, best + 16)):
                seg = x[cand : cand + win]
                score = float(np.dot(seg, ref))
                if score > best_score:
                    best, best_score = cand, score
            start = best
        frame = x[start : start + win]
        if len(frame) < win:
            frame = np.pad(frame, (0, win - len(frame)))
        out[synth_pos : synth_pos + win] += frame * window
        norm[synth_pos : synth_pos + win] += window
        synth_pos += hop
        analysis_pos += hop * ratio
    out /= np.maximum(norm, 1e-8)
    return out[:target_len]


def fit_word(
    audio: np.ndarray,
    sr: int,
    target_dur_s: float,
    pitch_ratio: float,
) -> np.ndarray:
    """repitch by pitch_ratio and stretch to target_dur_s, edge-faded."""
    pitch_ratio = float(np.clip(pitch_ratio, 0.6, 1.8))
    shifted = resample(np.asarray(audio, dtype=np.float64), pitch_ratio)
    target_len = max(1, int(target_dur_s * sr))
    out = wsola(shifted, target_len)
    fade = min(int(0.008 * sr), target_len // 4)
    if fade > 0:
        out[:fade] *= np.linspace(0, 1, fade)
        out[-fade:] *= np.linspace(1, 0, fade)
    return out.astype(np.float32)
