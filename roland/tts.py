"""actual tts, via flite (cmu_us_kal16) through ctypes.

oz's correction, 2026-12-13: generate an actual tts thing, then stretch
the individual words and repitch them according to timings and pitch.
the hand-rolled formant synth stays in the repo as an experiment; this
is the willow-talk/hawking-register path — a real diphone voice with
real diction, bent onto her timing and contour word by word.
"""

from __future__ import annotations

import ctypes
import glob

import numpy as np

_LIB_DIRS = ["/usr/lib/x86_64-linux-gnu", "/usr/lib", "/usr/local/lib"]


def _find(lib: str) -> str | None:
    for d in _LIB_DIRS:
        hits = sorted(glob.glob(f"{d}/{lib}.so*"))
        if hits:
            return hits[0]
    return None


class _Wave(ctypes.Structure):
    _fields_ = [("type", ctypes.c_char_p), ("sample_rate", ctypes.c_int),
                ("num_samples", ctypes.c_int), ("num_channels", ctypes.c_int),
                ("samples", ctypes.POINTER(ctypes.c_short))]


class FliteTTS:
    """flite diphone voice. kal16 by default: male, robotic, 16khz."""

    def __init__(self, voice: str = "cmu_us_kal16"):
        flite_path = _find("libflite")
        if flite_path is None:
            raise RuntimeError("libflite not found; install flite or use formant path")
        self._flite = ctypes.CDLL(flite_path)
        for dep in ("libflite_cmulex", "libflite_usenglish", f"libflite_{voice}"):
            path = _find(dep)
            if path:
                ctypes.CDLL(path, mode=ctypes.RTLD_GLOBAL)
        voice_lib = ctypes.CDLL(_find(f"libflite_{voice}"))
        self._flite.flite_init()
        register = getattr(voice_lib, f"register_{voice}")
        register.restype = ctypes.c_void_p
        self._voice = register(None)
        self._flite.flite_text_to_wave.restype = ctypes.POINTER(_Wave)
        self._flite.flite_text_to_wave.argtypes = [ctypes.c_char_p, ctypes.c_void_p]
        self._cache: dict[str, tuple[int, np.ndarray]] = {}

    def synthesize(self, text: str) -> tuple[int, np.ndarray]:
        """synthesize text -> (sample_rate, float32 mono in [-1, 1])."""
        key = text.lower().strip()
        if key in self._cache:
            return self._cache[key]
        wave = self._flite.flite_text_to_wave(key.encode(), self._voice)
        w = wave.contents
        samples = np.ctypeslib.as_array(w.samples, shape=(w.num_samples,)).copy()
        audio = samples.astype(np.float32) / 32768.0
        # trim leading/trailing silence so word timing means the word
        loud = np.where(np.abs(audio) > 0.02)[0]
        if len(loud):
            audio = audio[max(loud[0] - 80, 0) : loud[-1] + 160]
        result = (w.sample_rate, audio)
        self._cache[key] = result
        return result


def capped_target_dur(target_dur: float, natural_dur: float,
                      pitch_ratio: float,
                      max_stretch: float | None) -> float:
    """cap wsola stretch so a held sung note cannot smear a short word.

    fit_word resamples by pitch_ratio first (duration scales by
    1/pitch_ratio), then wsola-stretches to target_dur, so the stretch
    factor is target_dur / (natural_dur / pitch_ratio). sung spans run
    far longer than spoken words — in the proof window the median word
    stretched 1.52x and 23 of 61 stretched past 2x, function words past
    8x. capping lets the word end early inside its span instead:
    onset timing and pitch stay hers, diction stops dissolving.
    """
    if max_stretch is None:
        return target_dur
    # fit_word clips the pitch ratio it actually applies; mirror that
    ratio = float(np.clip(pitch_ratio, 0.6, 1.8))
    return min(target_dur, natural_dur / ratio * max_stretch)


def render_tts_vocal(
    words: list[dict],
    contour_times: np.ndarray,
    contour_f0: np.ndarray,
    sr: int = 22050,
    start_s: float = 0.0,
    end_s: float | None = None,
    voice: str = "cmu_us_kal16",
    max_stretch: float | None = 2.5,
) -> np.ndarray:
    """sing the words: actual tts per word, stretched + repitched to fit.

    contour_f0 should already be in the target register (see
    pitch.map_register for the hawking mapping). each word's tts base
    pitch is measured, then repitched by target/base and wsola-stretched
    to the measured word span (minimum duration, capped at next word).
    max_stretch caps that stretch (see capped_target_dur); 2.5 measured
    best (whisper 70.5% vs 54.1% exact-span), None keeps exact spans.
    """
    from scipy.signal import butter, lfilter

    from .pitch import track_f0
    from .stretch import fit_word, resample

    if end_s is None:
        end_s = max((w["end_s"] for w in words), default=start_s)
    n = int((end_s - start_s) * sr)
    out = np.zeros(n, dtype=np.float64)
    tts = FliteTTS(voice)

    for i, word in enumerate(words):
        text = word["text"].strip(".,!?;:")
        if not text:
            continue
        tts_sr, audio = tts.synthesize(text)
        if len(audio) == 0:
            continue
        # measured base pitch of this tts word
        _, f0, _ = track_f0(audio.astype(np.float64), tts_sr,
                            fmin=60, fmax=400, hop=128, win=1024)
        base_hz = float(np.median(f0[f0 > 0])) if (f0 > 0).any() else 110.0
        # target pitch: median contour inside the word span
        in_span = (contour_times >= word["start_s"]) & (contour_times <= word["end_s"]) \
            & (contour_f0 > 0)
        target_hz = float(np.median(contour_f0[in_span])) if in_span.any() else 115.0
        span = word["end_s"] - word["start_s"]
        next_start = words[i + 1]["start_s"] if i + 1 < len(words) else end_s
        target_dur = min(max(span, 0.13),
                         max(next_start - word["start_s"], 0.08))
        target_dur = capped_target_dur(target_dur, len(audio) / tts_sr,
                                       target_hz / base_hz, max_stretch)
        fitted = fit_word(audio, tts_sr, target_dur, target_hz / base_hz)
        if tts_sr != sr:
            fitted = resample(fitted.astype(np.float64), tts_sr / sr).astype(np.float32)
        # consistent word level: diction should not wander in volume
        rms = float(np.sqrt(np.mean(fitted.astype(np.float64) ** 2))) or 1.0
        fitted = fitted * min(0.20 / rms, 3.0)
        i0 = max(0, int((word["start_s"] - start_s) * sr))
        i1 = min(n, i0 + len(fitted))
        if i1 > i0:
            out[i0:i1] += fitted[: i1 - i0]
    # de-hiss: diphone joins + resampling leave fizz above 7khz; ban it
    b_lp, a_lp = butter(2, 7000 / (sr / 2))
    out = lfilter(b_lp, a_lp, out)
    peak = np.max(np.abs(out)) or 1.0
    return (out / peak * 0.85).astype(np.float32)


def segment_bounds(weights: list[float], total_len: int) -> list[tuple[int, int]]:
    """split total_len into contiguous segments proportional to weights."""
    if not weights:
        return []
    w = np.maximum(np.asarray(weights, dtype=np.float64), 1e-6)
    edges = np.round(np.concatenate([[0], np.cumsum(w) / w.sum() * total_len]))
    edges = np.maximum.accumulate(edges).astype(int)
    edges[-1] = total_len
    return [(int(edges[i]), int(edges[i + 1])) for i in range(len(weights))]


def render_phrase_tts_vocal(
    phrases: list[dict],
    contour_times: np.ndarray,
    contour_f0: np.ndarray,
    sr: int = 22050,
    start_s: float = 0.0,
    end_s: float | None = None,
    voice: str = "cmu_us_kal16",
    max_stretch: float | None = 2.5,
) -> np.ndarray:
    """sing whole phrases: actual tts per phrase, contour bent inside it.

    oz's ruling 2026-12-13: phrase-level tts. word-by-word killed the
    prosody — every word read off a list, pitch constant per word. here
    flite speaks the whole phrase with its own phrasing, the phrase is
    wsola-stretched onto the measured span (same 2.5x cap as the word
    path, so held notes can't smear it), then repitched segment by
    segment: segments follow the measured word proportions inside the
    phrase, each segment's target pitch is the contour median over that
    word's span, joins crossfaded. contour_f0 should already be in the
    target register (pitch.map_register). onset stays on the measured
    phrase timing; if the cap bites, the phrase ends early in its span.
    """
    from scipy.signal import butter, lfilter

    from .pitch import track_f0
    from .stretch import fit_word, resample, wsola

    if end_s is None:
        end_s = max((p["end_s"] for p in phrases), default=start_s)
    n = int((end_s - start_s) * sr)
    out = np.zeros(n, dtype=np.float64)
    tts = FliteTTS(voice)

    for i, phrase in enumerate(phrases):
        words = phrase.get("words") or []
        text = " ".join(w["text"].strip(".,!?;:") for w in words) \
            or phrase.get("text", "").strip()
        if not text:
            continue
        tts_sr, audio = tts.synthesize(text)
        if len(audio) == 0:
            continue
        natural_dur = len(audio) / tts_sr
        # base pitch of the spoken phrase, measured once
        _, f0, _ = track_f0(audio.astype(np.float64), tts_sr,
                            fmin=60, fmax=400, hop=128, win=1024)
        base_hz = float(np.median(f0[f0 > 0])) if (f0 > 0).any() else 110.0
        # phrase-level target pitch for the stretch cap's pitch adjustment
        in_phrase = (contour_times >= phrase["start_s"]) \
            & (contour_times <= phrase["end_s"]) & (contour_f0 > 0)
        phrase_hz = float(np.median(contour_f0[in_phrase])) \
            if in_phrase.any() else 115.0
        span = phrase["end_s"] - phrase["start_s"]
        next_start = phrases[i + 1]["start_s"] if i + 1 < len(phrases) else end_s
        target_dur = min(max(span, 0.13),
                         max(next_start - phrase["start_s"], 0.08))
        target_dur = capped_target_dur(target_dur, natural_dur,
                                       phrase_hz / base_hz, max_stretch)
        # stretch the whole phrase first, prosody intact
        stretched = wsola(audio.astype(np.float64),
                          max(1, int(target_dur * tts_sr)))
        # repitch segment-wise, segments = measured word proportions
        if len(words) > 1:
            weights = [max(w["end_s"] - w["start_s"], 0.05) for w in words]
            bent = np.zeros(len(stretched) + tts_sr // 20, dtype=np.float64)
            fade = max(1, int(0.012 * tts_sr))
            for (a, b), word in zip(segment_bounds(weights, len(stretched)), words):
                if b <= a:
                    continue
                in_span = (contour_times >= word["start_s"]) \
                    & (contour_times <= word["end_s"]) & (contour_f0 > 0)
                target_hz = float(np.median(contour_f0[in_span])) \
                    if in_span.any() else phrase_hz
                seg = fit_word(stretched[a:b].astype(np.float32), tts_sr,
                               (b - a) / tts_sr, target_hz / base_hz)
                # crossfade the join: overlap the segment head onto the tail
                head = min(fade, len(seg), a) if a > 0 else 0
                if head:
                    ramp = np.linspace(0, 1, head)
                    bent[a - head:a] = bent[a - head:a] * (1 - ramp) \
                        + seg[:head] * ramp
                    bent[a:a + len(seg) - head] += seg[head:]
                else:
                    bent[a:a + len(seg)] += seg
            fitted = bent[:len(stretched)]
        else:
            fitted = fit_word(stretched.astype(np.float32), tts_sr,
                              target_dur, phrase_hz / base_hz).astype(np.float64)
        if tts_sr != sr:
            fitted = resample(fitted, tts_sr / sr)
        # consistent phrase level, same target as the word path
        rms = float(np.sqrt(np.mean(fitted ** 2))) or 1.0
        fitted = fitted * min(0.20 / rms, 3.0)
        i0 = max(0, int((phrase["start_s"] - start_s) * sr))
        i1 = min(n, i0 + len(fitted))
        if i1 > i0:
            out[i0:i1] += fitted[: i1 - i0]
    # de-hiss, same as word path: fizz above 7khz is banned
    b_lp, a_lp = butter(2, 7000 / (sr / 2))
    out = lfilter(b_lp, a_lp, out)
    peak = np.max(np.abs(out)) or 1.0
    return (out / peak * 0.85).astype(np.float32)
