"""sung pitch contour tracking and the haunted dial.

the contour is the haunting: slides into notes, vibrato shape, fall-offs.
this module measures it off an isolated vocal stem (autocorrelation f0,
yin-flavoured thresholding) and provides the dial that blends between
note-center quantization (robot karaoke) and the raw contour (possession).

numpy only, on purpose: the proof should run anywhere the corpus lives.
"""

from __future__ import annotations

import numpy as np


def track_f0(
    x: np.ndarray,
    sr: int,
    fmin: float = 70.0,
    fmax: float = 1000.0,
    hop: int = 256,
    win: int = 2048,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """track f0 by normalized autocorrelation.

    returns (times_s, f0_hz, confidence). f0 is 0 where unvoiced.
    confidence is the normalized autocorrelation peak, 0..1.
    """
    x = np.asarray(x, dtype=np.float64)
    x = x - np.mean(x)
    min_lag = max(2, int(sr / fmax))
    max_lag = min(win - 2, int(sr / fmin))
    n_frames = max(0, (len(x) - win) // hop + 1)
    times = np.arange(n_frames) * hop / sr
    f0 = np.zeros(n_frames)
    conf = np.zeros(n_frames)
    window = np.hanning(win)
    for i in range(n_frames):
        frame = x[i * hop : i * hop + win]
        rms = np.sqrt(np.mean(frame**2))
        if rms < 1e-4:
            continue
        frame = frame * window
        # autocorrelation via fft
        spec = np.fft.rfft(frame, 2 * win)
        ac = np.fft.irfft(spec * np.conj(spec))[:win]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0]
        seg = ac[min_lag:max_lag]
        if len(seg) == 0:
            continue
        # yin-flavoured: first peak above threshold, else global max.
        # this fights octave-up errors on strong harmonics.
        lag = int(np.argmax(seg)) + min_lag
        thresh = 0.9 * ac[lag]
        for cand in range(min_lag, lag):
            if ac[cand] > thresh and ac[cand] >= ac[cand - 1] and ac[cand] >= ac[cand + 1]:
                lag = cand
                break
        # parabolic interpolation for sub-sample lag
        if 0 < lag < win - 1:
            a, b, c = ac[lag - 1], ac[lag], ac[lag + 1]
            denom = a - 2 * b + c
            shift = 0.5 * (a - c) / denom if denom != 0 else 0.0
        else:
            shift = 0.0
        conf[i] = ac[lag]
        if ac[lag] > 0.55:
            f0[i] = sr / (lag + shift)
    return times, f0, conf


def smooth_contour(f0: np.ndarray, conf: np.ndarray, median_width: int = 5) -> np.ndarray:
    """median-filter voiced f0 in log domain; kills tracker spikes, keeps slides.

    unvoiced frames (f0 == 0) stay 0. octave jumps relative to neighbours
    are folded back when they are isolated.
    """
    out = f0.copy()
    voiced = f0 > 0
    if voiced.sum() < 3:
        return out
    logf = np.where(voiced, np.log2(np.maximum(f0, 1.0)), np.nan)
    # interpolate nan for filtering, restore mask after
    idx = np.arange(len(f0))
    filled = np.interp(idx, idx[voiced], logf[voiced])
    half = median_width // 2
    padded = np.pad(filled, half, mode="edge")
    med = np.array([np.median(padded[i : i + median_width]) for i in range(len(f0))])
    # octave errors first: fold frames sitting ~an octave from a wide-window
    # median back toward it (autocorrelation loves a strong second harmonic;
    # the wide window keeps a short error segment from becoming its own median)
    wide = 21
    padded_wide = np.pad(filled, wide // 2, mode="edge")
    med_wide = np.array([np.median(padded_wide[i : i + wide]) for i in range(len(f0))])
    diff = filled - med_wide
    filled = np.where((diff > 0.85) & (diff < 1.15), filled - 1.0, filled)
    filled = np.where((diff < -0.85) & (diff > -1.15), filled + 1.0, filled)
    # then replace remaining wild deviations (> 4 semitones from local
    # median, recomputed after folding); slides/vibrato pass through.
    padded = np.pad(filled, half, mode="edge")
    med = np.array([np.median(padded[i : i + median_width]) for i in range(len(f0))])
    wild = np.abs(filled - med) > 4 / 12
    cleaned = np.where(wild, med, filled)
    out[voiced] = 2 ** cleaned[voiced]
    out[~voiced] = 0.0
    return out


def quantize_to_notes(f0: np.ndarray) -> np.ndarray:
    """snap voiced f0 to nearest equal-tempered note center. robot karaoke."""
    out = f0.copy()
    voiced = f0 > 0
    midi = 69 + 12 * np.log2(np.maximum(f0[voiced], 1.0) / 440.0)
    out[voiced] = 440.0 * 2 ** ((np.round(midi) - 69) / 12)
    return out


def haunted_blend(f0: np.ndarray, dial: float) -> np.ndarray:
    """blend quantized <-> raw contour in log domain.

    dial 0.0 = note centers only. dial 1.0 = full contour, slides and
    vibrato intact. the interesting haunting lives past halfway.
    """
    if not 0.0 <= dial <= 1.0:
        raise ValueError("dial must be in [0, 1]")
    if dial == 1.0:
        return f0.copy()
    q = quantize_to_notes(f0)
    out = f0.copy()
    voiced = (f0 > 0) & (q > 0)
    out[voiced] = np.exp((1 - dial) * np.log(q[voiced]) + dial * np.log(f0[voiced]))
    return out


def map_register(
    f0: np.ndarray, target_median_hz: float = 115.0, compression: float = 0.55
) -> np.ndarray:
    """transpose a contour into another voice's register, intervals compressed.

    a stephen-hawking-style synth voice cannot belt at 380hz and stay
    intelligible; it lives around 115hz. this maps the contour's median
    there and compresses melodic intervals (and vibrato/slide depth) by
    `compression` in log domain, so the phrasing shape survives the move.
    """
    out = f0.copy()
    voiced = f0 > 0
    if voiced.sum() == 0:
        return out
    median_log = np.median(np.log2(f0[voiced]))
    mapped = np.log2(target_median_hz) + compression * (np.log2(np.maximum(f0, 1)) - median_log)
    out[voiced] = 2 ** mapped[voiced]
    return out


def contour_at(
    times: np.ndarray, f0: np.ndarray, query_s: np.ndarray, fallback_hz: float = 220.0
) -> np.ndarray:
    """sample the contour at arbitrary times, holding through unvoiced gaps."""
    voiced = f0 > 0
    if voiced.sum() == 0:
        return np.full_like(query_s, fallback_hz, dtype=float)
    logf = np.interp(query_s, times[voiced], np.log2(f0[voiced]))
    return 2**logf
