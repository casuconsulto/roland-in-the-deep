"""spectral ghost: store the fft, resynthesize the singer.

oz's avenue (2026-12-13): fft the separated vocal, store the output,
resynth from it. two resynthesis paths, two different ghosts:

- griffin-lim from magnitude only: phase is invented, so the voice comes
  back watery and smeared — recognizably her, demonstrably not the stem.
- channel vocoder from band envelopes: store only how much energy sat in
  each frequency band over time (the spectral envelope, i.e. her actual
  formant trajectories), then excite it with a pulse train at the measured
  pitch contour. diction survives because the phoneme information comes
  from the real performance, not from a g2p guessing at spelling.

the honest boundary, noted in SPEC.md terms: magnitude+phase is just the
stem wearing a trench coat. magnitude-only and especially band envelopes
are lossy representations — ghosts, not bodies. how lossy we can go while
keeping the haunting is an experiment, and this module is the lab.
"""

from __future__ import annotations

import numpy as np
from scipy.signal import butter, lfilter

from .pitch import contour_at


def stft(x: np.ndarray, win: int = 2048, hop: int = 512) -> np.ndarray:
    """complex spectrogram, hann window, centre-padded."""
    x = np.pad(x, win // 2, mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
    return np.fft.rfft(frames * np.hanning(win), axis=1)


def istft(spec: np.ndarray, hop: int = 512, length: int | None = None) -> np.ndarray:
    win = (spec.shape[1] - 1) * 2
    frames = np.fft.irfft(spec, n=win, axis=1) * np.hanning(win)
    n = win + hop * (spec.shape[0] - 1)
    out = np.zeros(n)
    norm = np.zeros(n)
    window_sq = np.hanning(win) ** 2
    for i, frame in enumerate(frames):
        out[i * hop : i * hop + win] += frame
        norm[i * hop : i * hop + win] += window_sq
    out /= np.maximum(norm, 1e-8)
    out = out[win // 2 : len(out) - win // 2]
    if length is not None:
        if len(out) < length:
            out = np.pad(out, (0, length - len(out)))
        out = out[:length]
    return out


def griffin_lim(magnitude: np.ndarray, hop: int = 512, iterations: int = 32,
                seed: int = 343, length: int | None = None) -> np.ndarray:
    """resynthesize from magnitude only; phase starts random, then iterates."""
    win = (magnitude.shape[1] - 1) * 2
    if length is None:
        length = hop * (magnitude.shape[0] - 1)
    rng = np.random.default_rng(seed)
    phase = np.exp(2j * np.pi * rng.random(magnitude.shape))
    spec = magnitude * phase
    x = istft(spec, hop=hop, length=length)
    for _ in range(iterations):
        rebuilt = stft(x, win=win, hop=hop)
        m = min(len(rebuilt), len(magnitude))
        phase = np.exp(1j * np.angle(rebuilt[:m]))
        spec = magnitude[:m] * phase
        x = istft(spec, hop=hop, length=length)
    return x


def band_envelopes(x: np.ndarray, sr: int, n_bands: int = 28,
                   hop: int = 256) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """mel-spaced band energy envelopes. returns (times, env, band_edges_hz)."""
    lo, hi = 80.0, min(8000.0, sr / 2 * 0.95)
    mel = lambda f: 2595 * np.log10(1 + f / 700)
    inv_mel = lambda m: 700 * (10 ** (m / 2595) - 1)
    edges = inv_mel(np.linspace(mel(lo), mel(hi), n_bands + 1))
    spec = np.abs(stft(x, win=2048, hop=hop))
    freqs = np.fft.rfftfreq(2048, 1 / sr)
    env = np.zeros((spec.shape[0], n_bands))
    for b in range(n_bands):
        m = (freqs >= edges[b]) & (freqs < edges[b + 1])
        if m.any():
            env[:, b] = spec[:, m].mean(axis=1)
    times = np.arange(spec.shape[0]) * hop / sr
    return times, env, edges


def vocoder_resynth(
    env_times: np.ndarray,
    env: np.ndarray,
    edges: np.ndarray,
    contour_times: np.ndarray,
    contour_f0: np.ndarray,
    sr: int = 22050,
    start_s: float = 0.0,
    end_s: float | None = None,
    pitch_shift_semitones: float = 0.0,
    seed: int = 343,
) -> np.ndarray:
    """excite stored band envelopes with a pulse train at the contour pitch.

    unvoiced/low-confidence moments get noise excitation instead, so
    fricatives stay fricative. the envelope is hers; the voice is not.
    """
    if end_s is None:
        end_s = float(env_times[-1])
    n = int((end_s - start_s) * sr)
    sample_times = start_s + np.arange(n) / sr
    f0 = contour_at(contour_times, contour_f0, sample_times)
    f0 = f0 * 2 ** (pitch_shift_semitones / 12)
    phase = np.cumsum(2 * np.pi * f0 / sr)
    pulse = np.sin(phase) + 0.6 * np.sin(2 * phase) + 0.35 * np.sin(3 * phase) \
        + 0.2 * np.sin(4 * phase)
    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(n)

    # per-sample band envelopes, interpolated from frame rate
    env_sample = np.stack(
        [np.interp(sample_times, env_times, env[:, b]) for b in range(env.shape[1])],
        axis=1,
    )
    total_env = env_sample.sum(axis=1)
    # voicing guess: strong low-band energy relative to total = voiced
    low_ratio = env_sample[:, :6].sum(axis=1) / np.maximum(total_env, 1e-9)
    voiced_mix = np.clip((low_ratio - 0.25) * 3, 0, 1)
    # smooth the voicing mix so it doesn't chatter
    kernel = np.ones(512) / 512
    voiced_mix = np.convolve(np.pad(voiced_mix, 256, mode="edge"), kernel, mode="valid")[:n]
    excitation = voiced_mix * pulse + (1 - voiced_mix) * noise * 0.7

    out = np.zeros(n)
    for b in range(env.shape[1]):
        lo = max(edges[b], 40) / (sr / 2)
        hi = min(edges[b + 1], sr / 2 * 0.98) / (sr / 2)
        if hi <= lo:
            continue
        bb, aa = butter(2, [lo, hi], btype="band")
        band_sig = lfilter(bb, aa, excitation)
        # normalize band gain roughly by bandwidth so envelopes mean energy
        out += band_sig * env_sample[:, b] * np.sqrt(edges[b + 1] - edges[b]) / 22.0
    # gentle presence lift
    b_lp, a_lp = butter(1, 3000 / (sr / 2))
    out = out + 0.5 * (out - lfilter(b_lp, a_lp, out))
    peak = np.max(np.abs(out)) or 1.0
    return (out / peak * 0.85).astype(np.float32)
