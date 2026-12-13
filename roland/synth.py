"""tiny gm synth bank + midi writer.

v0 implements a curated subset of general midi patches as little digital
instruments (harmonic-decay keys, saw strings, formant choir, synth bass,
channel-10 drums). patch numbers are real gm; the sounds are ours and
proudly approximate. a render recipe names patches, so swapping in a
better bank later does not change the representation.
"""

from __future__ import annotations

import struct

import numpy as np
from scipy.signal import butter, lfilter

# gm patch -> (name, voice family)
GM_PATCHES = {
    0: ("acoustic grand piano", "keys"),
    4: ("electric piano 1", "keys"),
    6: ("harpsichord", "pluck"),
    16: ("drawbar organ", "organ"),
    19: ("church organ", "organ"),
    24: ("acoustic guitar (nylon)", "pluck"),
    27: ("electric guitar (clean)", "pluck"),
    33: ("electric bass (finger)", "bass"),
    38: ("synth bass 1", "bass"),
    48: ("string ensemble 1", "strings"),
    52: ("choir aahs", "choir"),
    80: ("lead 1 (square)", "lead"),
    81: ("lead 2 (sawtooth)", "lead"),
    88: ("pad 1 (new age)", "pad"),
    89: ("pad 2 (warm)", "pad"),
}


def midi_to_hz(note: int) -> float:
    return 440.0 * 2 ** ((note - 69) / 12)


def _adsr(n: int, sr: int, attack: float, decay_tau: float, sustain: float,
          release: float) -> np.ndarray:
    t = np.arange(n) / sr
    env = sustain + (1 - sustain) * np.exp(-t / max(decay_tau, 1e-4))
    a = int(attack * sr)
    if a > 0:
        env[:a] *= np.linspace(0, 1, a)
    r = int(release * sr)
    if r > 0 and n > r:
        env[-r:] *= np.linspace(1, 0, r)
    return env


def _voice(family: str, note: int, dur: float, velocity: int, sr: int,
           rng: np.random.Generator) -> np.ndarray:
    n = max(1, int(dur * sr))
    t = np.arange(n) / sr
    f = midi_to_hz(note)
    amp = velocity / 127.0
    if family == "keys":
        sig = sum((1.0 / k**1.4) * np.sin(2 * np.pi * f * k * t) for k in range(1, 7))
        env = _adsr(n, sr, 0.003, 0.55, 0.12, 0.08)
    elif family == "pluck":
        sig = sum((1.0 / k**1.1) * np.sin(2 * np.pi * f * k * t) for k in range(1, 10))
        env = _adsr(n, sr, 0.002, 0.28, 0.05, 0.05)
    elif family == "organ":
        sig = sum(a * np.sin(2 * np.pi * f * k * t)
                  for k, a in [(1, 1.0), (2, 0.7), (3, 0.45), (4, 0.3), (6, 0.18)])
        env = _adsr(n, sr, 0.015, 1.5, 0.9, 0.06)
    elif family == "bass":
        phase = 2 * np.pi * f * t
        sig = 2 * ((phase / (2 * np.pi)) % 1) - 1  # saw
        b, a = butter(2, min(900 / (sr / 2), 0.95))
        sig = lfilter(b, a, sig)
        env = _adsr(n, sr, 0.005, 0.35, 0.55, 0.05)
    elif family in ("strings", "pad"):
        sig = np.zeros(n)
        for detune in (-6, -2, 2, 6):  # cents
            fd = f * 2 ** (detune / 1200)
            phase = 2 * np.pi * fd * t
            sig += (2 * ((phase / (2 * np.pi)) % 1) - 1) / 4
        b, a = butter(2, min(2600 / (sr / 2), 0.95))
        sig = lfilter(b, a, sig)
        env = _adsr(n, sr, 0.22, 1.2, 0.8, 0.25)
    elif family == "choir":
        # formant-ish: harmonics weighted toward ah formants
        sig = np.zeros(n)
        for k in range(1, 24):
            fk = f * k
            w = sum(np.exp(-0.5 * ((fk - fc) / bw) ** 2)
                    for fc, bw in [(640, 160), (1190, 220), (2390, 320)])
            sig += (w / k**0.6) * np.sin(2 * np.pi * fk * t + rng.uniform(0, 0.4))
        env = _adsr(n, sr, 0.3, 1.4, 0.85, 0.3)
    elif family == "lead":
        phase = 2 * np.pi * f * t
        sig = np.sign(np.sin(phase)) * 0.6 + 0.4 * np.sin(phase)
        env = _adsr(n, sr, 0.01, 0.8, 0.7, 0.08)
    else:
        sig = np.sin(2 * np.pi * f * t)
        env = _adsr(n, sr, 0.01, 0.5, 0.5, 0.08)
    return (amp * env * sig).astype(np.float64)


def _drum(note: int, velocity: int, sr: int, rng: np.random.Generator) -> np.ndarray:
    """gm channel-10 basics: 36 kick, 38 snare, 39 clap, 42/46 hats."""
    amp = velocity / 127.0
    if note in (35, 36):  # kick / stomp
        dur = 0.28
        t = np.arange(int(dur * sr)) / sr
        f = 130 * np.exp(-t * 14) + 42
        sig = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 11)
        sig += 0.25 * rng.standard_normal(len(t)) * np.exp(-t * 90)
    elif note in (38, 40):  # snare
        dur = 0.22
        t = np.arange(int(dur * sr)) / sr
        b, a = butter(2, [1200 / (sr / 2), 0.92], btype="band")
        sig = lfilter(b, a, rng.standard_normal(len(t))) * np.exp(-t * 18)
        sig += 0.5 * np.sin(2 * np.pi * 185 * t) * np.exp(-t * 30)
    elif note == 39:  # clap: three noise bursts + tail
        dur = 0.3
        t = np.arange(int(dur * sr)) / sr
        b, a = butter(2, [900 / (sr / 2), 3200 / (sr / 2)], btype="band")
        noise = lfilter(b, a, rng.standard_normal(len(t)))
        env = np.exp(-t * 9)
        for burst in (0.0, 0.012, 0.024):
            env += 1.6 * np.exp(-np.maximum(t - burst, 0) * 160) * (t >= burst)
        sig = noise * env
    else:  # hats and everything else: short high noise
        dur = 0.06 if note != 46 else 0.3
        t = np.arange(int(dur * sr)) / sr
        b, a = butter(2, min(7500 / (sr / 2), 0.95), btype="high")
        sig = lfilter(b, a, rng.standard_normal(len(t))) * np.exp(-t * (55 if note != 46 else 12))
    peak = np.max(np.abs(sig)) or 1.0
    return amp * sig / peak


def render_events(events: list[dict], sr: int = 22050, seed: int = 343) -> np.ndarray:
    """render note events to mono audio.

    events: [{'start_s','dur_s','note','velocity','patch','channel'}].
    channel 9 (gm channel 10) is drums; patch selects the voice family.
    """
    if not events:
        return np.zeros(0, dtype=np.float32)
    end = max(e["start_s"] + e["dur_s"] for e in events)
    out = np.zeros(int(end * sr) + sr // 2)
    rng = np.random.default_rng(seed)
    for e in events:
        i0 = int(e["start_s"] * sr)
        if e.get("channel", 0) == 9:
            sig = _drum(e["note"], e["velocity"], sr, rng)
        else:
            family = GM_PATCHES.get(e.get("patch", 0), ("?", "keys"))[1]
            sig = _voice(family, e["note"], e["dur_s"] + 0.35, e["velocity"], sr, rng)
        i1 = min(len(out), i0 + len(sig))
        if i1 > i0:
            out[i0:i1] += sig[: i1 - i0]
    peak = np.max(np.abs(out)) or 1.0
    if peak > 0.92:
        out *= 0.92 / peak
    return out.astype(np.float32)


# --- midi file writing (format 1, one track per channel) -------------------

def _vlq(value: int) -> bytes:
    out = [value & 0x7F]
    value >>= 7
    while value:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    return bytes(reversed(out))


def write_midi(events: list[dict], path: str, tempo_bpm: float, ppq: int = 480) -> None:
    """write events as a standard midi file. times are seconds in song time."""
    sec_per_tick = 60.0 / tempo_bpm / ppq
    channels = sorted({e.get("channel", 0) for e in events})
    tracks: list[bytes] = []
    # conductor track: tempo
    us_per_beat = int(60_000_000 / tempo_bpm)
    conductor = _vlq(0) + b"\xff\x51\x03" + struct.pack(">I", us_per_beat)[1:]
    conductor += _vlq(0) + b"\xff\x2f\x00"
    tracks.append(conductor)
    for ch in channels:
        msgs: list[tuple[int, bytes]] = []
        patches = {e.get("patch", 0) for e in events if e.get("channel", 0) == ch}
        for patch in patches:
            msgs.append((0, bytes([0xC0 | ch, patch & 0x7F])))
        for e in events:
            if e.get("channel", 0) != ch:
                continue
            on = int(e["start_s"] / sec_per_tick)
            off = int((e["start_s"] + e["dur_s"]) / sec_per_tick)
            msgs.append((on, bytes([0x90 | ch, e["note"] & 0x7F, e["velocity"] & 0x7F])))
            msgs.append((off, bytes([0x80 | ch, e["note"] & 0x7F, 0])))
        msgs.sort(key=lambda m: (m[0], m[1][0] >> 4))
        data = b""
        last = 0
        for tick, msg in msgs:
            data += _vlq(max(tick - last, 0)) + msg
            last = tick
        data += _vlq(0) + b"\xff\x2f\x00"
        tracks.append(data)
    with open(path, "wb") as fh:
        fh.write(b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), ppq))
        for track in tracks:
            fh.write(b"MTrk" + struct.pack(">I", len(track)) + track)
