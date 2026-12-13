"""midi skeleton extraction from the instrumental stem.

v0 transcription, honest about its limits: tempo + beat phase from onset
flux, bass root per beat from low-band pitch, chord per bar from chroma
template matching (root weighted by the bass), and an arrangement layer
(stomp/clap pattern, arpeggio) that belongs to the render recipe rather
than the transcription. found-midi alignment is the upgrade path in
SPEC.md; this is what we can measure ourselves today.
"""

from __future__ import annotations

import numpy as np
from scipy.signal import butter, lfilter

NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
# triad templates, pitch classes relative to root
TRIADS = {"maj": [0, 4, 7], "min": [0, 3, 7]}


def _stft_mag(x: np.ndarray, win: int = 2048, hop: int = 512) -> np.ndarray:
    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
    return np.abs(np.fft.rfft(frames * np.hanning(win), axis=1))


def onset_flux(x: np.ndarray, sr: int, hop: int = 512) -> tuple[np.ndarray, float]:
    spec = _stft_mag(x, hop=hop)
    flux = np.maximum(np.diff(spec, axis=0), 0).sum(axis=1)
    flux = np.concatenate([[0], flux])
    return flux / (flux.max() or 1.0), sr / hop


def estimate_tempo(x: np.ndarray, sr: int, lo: float = 80, hi: float = 130) -> tuple[float, float]:
    """grid-search tempo + beat phase maximizing onset flux on beats.

    returns (bpm, phase_s) where phase is the first beat time >= 0.
    half-time/double-time ambiguity is bounded by [lo, hi].
    """
    flux, fps = onset_flux(x, sr)
    times = np.arange(len(flux)) / fps
    best = (-1.0, 105.0, 0.0)
    for bpm in np.arange(lo, hi, 0.25):
        beat = 60.0 / bpm
        for phase in np.arange(0, beat, beat / 24):
            beats = np.arange(phase, times[-1], beat)
            score = np.interp(beats, times, flux).mean()
            # reward every-other-beat consistency (stomp/clap alternation)
            score += 0.25 * np.interp(beats[::2], times, flux).mean()
            if score > best[0]:
                best = (score, float(bpm), float(phase))
    return best[1], best[2]


def chroma(x: np.ndarray, sr: int, hop: int = 512, win: int = 4096) -> tuple[np.ndarray, float]:
    """pitch-class energy per frame. harmonic-aware-ish: log magnitude."""
    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
    spec = np.log1p(np.abs(np.fft.rfft(frames * np.hanning(win), axis=1)))
    freqs = np.fft.rfftfreq(win, 1 / sr)
    notes = np.round(69 + 12 * np.log2(np.maximum(freqs, 1) / 440)).astype(int)
    mask = (freqs > 55) & (freqs < 1600)
    out = np.zeros((spec.shape[0], 12))
    for pc in range(12):
        m = mask & (notes % 12 == pc)
        if m.any():
            out[:, pc] = spec[:, m].mean(axis=1)
    return out, sr / hop


def bass_root_per_beat(
    x: np.ndarray, sr: int, beats: np.ndarray
) -> list[int | None]:
    """dominant low pitch class per beat (midi note in octave 2), or None."""
    b, a = butter(2, 320 / (sr / 2))
    low = lfilter(b, a, x.astype(np.float64))
    roots: list[int | None] = []
    for i, beat in enumerate(beats):
        end = beats[i + 1] if i + 1 < len(beats) else beat + 0.57
        seg = low[int(beat * sr) : int(min(end, beat + 0.5) * sr)]
        if len(seg) < 2048 or np.sqrt(np.mean(seg**2)) < 1e-3:
            roots.append(None)
            continue
        spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 16384))
        freqs = np.fft.rfftfreq(16384, 1 / sr)
        m = (freqs > 38) & (freqs < 220)
        peak = freqs[m][np.argmax(spec[m])]
        midi = int(round(69 + 12 * np.log2(peak / 440)))
        roots.append(36 + (midi % 12))  # fold into octave 2
    return roots


def chord_per_bar(
    chroma_frames: np.ndarray, fps: float, bars: list[tuple[float, float]],
    bass_roots: list[int | None], beats_per_bar: int = 4,
) -> list[tuple[int, str]]:
    """template-match a triad per bar; bass root breaks ties. (root_pc, quality)"""
    chords = []
    for bi, (t0, t1) in enumerate(bars):
        seg = chroma_frames[int(t0 * fps) : int(t1 * fps)]
        if len(seg) == 0:
            chords.append((0, "min"))
            continue
        c = seg.mean(axis=0)
        c = c / (c.max() or 1.0)
        bar_bass = [r % 12 for r in bass_roots[bi * beats_per_bar:(bi + 1) * beats_per_bar] if r]
        best = (-1e9, 0, "min")
        for root in range(12):
            for quality, pcs in TRIADS.items():
                score = sum(c[(root + pc) % 12] for pc in pcs)
                score -= 0.35 * sum(c[pc] for pc in range(12)
                                    if pc not in [(root + p) % 12 for p in pcs])
                if bar_bass and root == max(set(bar_bass), key=bar_bass.count):
                    score += 0.6
                if score > best[0]:
                    best = (score, root, quality)
        chords.append((best[1], best[2]))
    return chords


def build_skeleton(
    instrumental: np.ndarray,
    sr: int,
    start_s: float,
    end_s: float,
    patches: dict[str, int],
) -> tuple[list[dict], dict]:
    """transcribe + arrange a window into midi events (times relative to start_s).

    patches: {'keys','bass','strings','choir'} gm patch numbers, chosen by
    the recipe (the llm), not by the transcription.
    returns (events, analysis) where analysis carries tempo/phase/chords.
    """
    bpm, phase = estimate_tempo(instrumental, sr)
    beat = 60.0 / bpm
    first_beat = phase + np.ceil((start_s - phase) / beat) * beat
    beats = np.arange(first_beat, end_s, beat)
    bars = [(beats[i], beats[i] + 4 * beat) for i in range(0, len(beats) - 3, 4)]
    roots = bass_root_per_beat(instrumental, sr, beats)
    chroma_frames, fps = chroma(instrumental, sr)
    chords = chord_per_bar(chroma_frames, fps, bars, roots)

    events: list[dict] = []

    def add(t, dur, note, vel, patch, channel):
        events.append({"start_s": float(t - start_s), "dur_s": float(dur),
                       "note": int(note), "velocity": int(vel),
                       "patch": int(patch), "channel": int(channel)})

    for bi, ((t0, _), (root_pc, quality)) in enumerate(zip(bars, chords)):
        pcs = TRIADS[quality]
        chord_notes = [60 + ((root_pc + pc) % 12) + (12 if (root_pc + pc) >= 12 else 0)
                       for pc in pcs]
        # choir + strings pad, whole bar
        for note in chord_notes:
            add(t0, 4 * beat, note, 52, patches["choir"], 3)
            add(t0, 4 * beat, note - 12, 44, patches["strings"], 2)
        # keys: eighth-note arpeggio, riff-shaped (root, fifth, octave, third...)
        pattern = [0, 2, 1, 2, 0, 2, 1, 2]
        base = 48 + root_pc
        arp = [base + pcs[0], base + pcs[1], base + pcs[2], base + 12]
        for step in range(8):
            add(t0 + step * beat / 2, beat / 2 * 0.92,
                arp[pattern[step] % len(arp)] + (12 if step % 4 == 3 else 0),
                78 if step % 2 == 0 else 62, patches["keys"], 0)
        # bass: transcribed root per beat, held half notes
        for j in range(0, 4, 2):
            beat_idx = bi * 4 + j
            root = roots[beat_idx] if beat_idx < len(roots) else None
            note = root if root is not None else 36 + root_pc
            add(t0 + j * beat, 2 * beat * 0.95, note, 96, patches["bass"], 1)
        # drums: stomp on 1/3, clap on 2/4, hats on eighths (arrangement)
        for j in range(4):
            add(t0 + j * beat, 0.2, 36 if j % 2 == 0 else 39,
                112 if j % 2 == 0 else 104, 0, 9)
            for half in (0, 0.5):
                add(t0 + (j + half) * beat, 0.05, 42, 38 if half else 52, 0, 9)

    analysis = {
        "tempo_bpm": bpm,
        "beat_phase_s": phase,
        "first_beat_s": float(first_beat),
        "bars": [{"start_s": float(t0), "root": NOTE_NAMES[root], "quality": q}
                 for (t0, _), (root, q) in zip(bars, chords)],
        "bass_roots": [None if r is None else NOTE_NAMES[r % 12] for r in roots],
    }
    return events, analysis
