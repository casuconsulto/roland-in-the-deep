"""full-song haunted remix: rolling in the deep, absurd gm edition.

oz's ruling 2026-12-13 21:22: "here i just want the full rolling in the
deep haunted remix with midi instruments and heavily synthetic tts
vocals" + "i need a more absurd midi instrumentation selection tho".
so: phrase-level tts vocal (hawking register, dial 0.85) across all 34
corpus phrases, full-duration gm backing, palette deliberately wrong:

  riff/keys   music box (gm10) verse, celesta (gm9) chorus
  bass        melodic tom (gm117) hits on the root + synth bass (gm38)
              floor underneath so pitch still reads
  pads        goblins (gm101) / echoes (gm102) / crystal (gm98) rotating
  choir role  voice lead (gm85) + fifths (gm86) in fuller sections
  percussion  woodblock (gm115), agogo (gm113), tinkle bell (gm112),
              taiko (gm116) downbeats, reverse cymbal (gm119) swells
              into fuller sections; stomp/clap kept underneath

harmony: measured, then smoothed. raw chroma chord-per-bar drifts
(G/Gm through the verse, C/Abm in later choruses). smoothing is a
key-constrained viterbi pass: states restricted to the Cm family
{Cm, Bb, Ab, G, Eb, Fm}, emission = same chroma+bass score as
skeleton.chord_per_bar, transition penalty 0.3 for changing chord.
that recovers the Cm Bb Ab Ab chorus loop from the measurement itself
in every chorus; the verse still reads G-heavy, which is the chroma's
opinion, documented not corrected. no chords hand-written from memory.

arrangement dynamics: per-bar intensity from instrumental-stem RMS
(normalized) + vocal-phrase presence. sparse bars get music box +
tom + woodblock; full bars add pads, voice lead/fifths, agogo/tinkle,
stomp/clap. the 180-207s phrase gap (instrumental break in the data)
keeps backing, no vocal. ending fades over the last bars.

usage: python3 -m roland.full [--tag full]
"""

from __future__ import annotations

import argparse
import json
import subprocess

import numpy as np

from .pitch import haunted_blend, map_register, smooth_contour, track_f0
from .proof import ROOT, ensure_mono_stems, extract_layers, load_wav, write_wav
from .skeleton import (NOTE_NAMES, TRIADS, bass_root_per_beat, chroma,
                       estimate_tempo)
from .synth import GM_PATCHES, render_events, write_midi
from .overlay import load_overlay, merge_overlay
from .tts import render_phrase_tts_vocal

SR = 22050
DIAL = 0.85
# key-constrained chord family: (root_pc, quality)
CHORD_FAMILY = [(0, "min"), (10, "maj"), (8, "maj"), (7, "maj"),
                (3, "maj"), (5, "min")]
TRANSITION_PENALTY = 0.3

PALETTE = {
    "riff_verse": (10, "music box — the menace riff as a nursery toy"),
    "riff_chorus": (9, "celesta — same toy, bigger room"),
    "bass_tom": (117, "melodic tom — bassline you hit with sticks"),
    "bass_floor": (38, "synth bass 1 — pitch floor so roots still read"),
    "pad_goblins": (101, "fx goblins — strings, but wrong"),
    "pad_echoes": (102, "fx echoes — pad with its own delay built in"),
    "pad_crystal": (98, "fx crystal — glass chapel"),
    "choir_voice": (85, "lead 6 voice — a second fake singer"),
    "choir_fifths": (86, "lead 7 fifths — harmony by construction"),
    "perc_woodblock": (115, "woodblock — the heartbeat, hollowed"),
    "perc_agogo": (113, "agogo — cowbell's haunted cousin"),
    "perc_tinkle": (112, "tinkle bell — sparkle with intent"),
    "perc_taiko": (116, "taiko — downbeats with weather"),
    "perc_revcymbal": (119, "reverse cymbal — swells into sections"),
}


def smooth_chords(emissions: np.ndarray,
                  penalty: float = TRANSITION_PENALTY) -> list[int]:
    """viterbi over chord-family states; emissions[bar, state] scores."""
    n_bars, n_states = emissions.shape
    dp = emissions[0].astype(np.float64).copy()
    back = []
    change = penalty * (1 - np.eye(n_states))
    for bi in range(1, n_bars):
        cand = dp[None, :] - change
        k = cand.argmax(axis=1)
        dp = emissions[bi] + cand[np.arange(n_states), k]
        back.append(k)
    path = [int(dp.argmax())]
    for k in reversed(back):
        path.append(int(k[path[-1]]))
    return path[::-1]


def chord_emissions(chroma_frames: np.ndarray, fps: float,
                    bars: list[tuple[float, float]],
                    bass_roots: list[int | None]) -> np.ndarray:
    """same scoring as skeleton.chord_per_bar, restricted to the family."""
    out = np.zeros((len(bars), len(CHORD_FAMILY)))
    for bi, (t0, t1) in enumerate(bars):
        seg = chroma_frames[int(t0 * fps):int(t1 * fps)]
        if len(seg) == 0:
            continue
        c = seg.mean(axis=0)
        c = c / (c.max() or 1.0)
        bar_bass = [r % 12 for r in bass_roots[bi * 4:bi * 4 + 4] if r]
        bass_mode = max(set(bar_bass), key=bar_bass.count) if bar_bass else None
        for si, (root, quality) in enumerate(CHORD_FAMILY):
            pcs = [(root + p) % 12 for p in TRIADS[quality]]
            score = sum(c[p] for p in pcs)
            score -= 0.35 * sum(c[p] for p in range(12) if p not in pcs)
            if bass_mode is not None and root == bass_mode:
                score += 0.6
            out[bi, si] = score
    return out


def bar_intensity(instrumental: np.ndarray, sr: int,
                  bars: list[tuple[float, float]],
                  phrases: list[dict]) -> np.ndarray:
    """0..1 per bar: stem loudness + whether a vocal phrase overlaps."""
    rms = np.array([
        float(np.sqrt(np.mean(
            instrumental[int(t0 * sr):int(t1 * sr)] ** 2))) if t1 > t0 else 0.0
        for t0, t1 in bars])
    lo, hi = np.percentile(rms, 10), np.percentile(rms, 90)
    loud = np.clip((rms - lo) / max(hi - lo, 1e-9), 0, 1)
    sung = np.array([
        any(p["start_s"] < t1 and p["end_s"] > t0 for p in phrases)
        for t0, t1 in bars], dtype=float)
    return np.clip(0.65 * loud + 0.35 * sung, 0, 1)


def arrange(bars, chords, bass_roots, intensity, beat) -> list[dict]:
    """absurd-gm arrangement events, density follows bar intensity."""
    events: list[dict] = []

    def add(t, dur, note, vel, patch, channel):
        events.append({"start_s": float(t), "dur_s": float(dur),
                       "note": int(note), "velocity": int(vel),
                       "patch": int(patch), "channel": int(channel)})

    pads = [101, 102, 98]  # goblins, echoes, crystal — rotate per 4 bars
    for bi, ((t0, _), (root_pc, quality)) in enumerate(zip(bars, chords)):
        pcs = TRIADS[quality]
        inten = float(intensity[bi])
        full = inten >= 0.55
        mid = inten >= 0.32
        chord_notes = [60 + ((root_pc + pc) % 12) + (12 if root_pc + pc >= 12 else 0)
                       for pc in pcs]

        # riff: music box sparse, celesta full; eighth-note arpeggio
        pattern = [0, 2, 1, 2, 0, 2, 1, 2]
        base = 48 + root_pc
        arp = [base + pcs[0], base + pcs[1], base + pcs[2], base + 12]
        steps = range(8) if mid else (0, 2, 4, 6)
        for step in steps:
            add(t0 + step * beat / 2, beat / 2 * 0.92,
                arp[pattern[step] % len(arp)] + (12 if step % 4 == 3 else 0),
                84 if step % 2 == 0 else 64, 9 if full else 10, 0)

        # bass: melodic tom hits + synth floor on half notes
        for j in range(4):
            beat_idx = bi * 4 + j
            root = bass_roots[beat_idx] if beat_idx < len(bass_roots) else None
            note = root if root is not None else 36 + root_pc
            if mid or j % 2 == 0:
                add(t0 + j * beat, beat * 0.9, note + 12, 92, 117, 1)
            if j % 2 == 0:
                add(t0 + j * beat, 2 * beat * 0.95, note, 88, 38, 2)

        # pads + fake choir in fuller bars
        if mid:
            pad_patch = pads[(bi // 4) % len(pads)]
            for note in chord_notes:
                add(t0, 4 * beat, note - 12, 46, pad_patch, 3)
        if full:
            for note in chord_notes:
                add(t0, 4 * beat, note, 40, 85, 4)
            add(t0, 4 * beat, chord_notes[0], 36, 86, 5)

        # percussion: woodblock always, the rest by intensity
        for j in range(4):
            add(t0 + j * beat, 0.12, 72 if j % 2 == 0 else 79,
                66 if j % 2 == 0 else 52, 115, 6)
            if full:
                add(t0 + j * beat, 0.2, 36 if j % 2 == 0 else 39,
                    104 if j % 2 == 0 else 96, 0, 9)  # stomp/clap under
                add(t0 + (j + 0.5) * beat, 0.1, 84, 44, 113, 7)  # agogo offbeat
            if mid:
                add(t0 + (j + 0.5) * beat, 0.08, 96, 30, 112, 8)  # tinkle
        if full and bi % 4 == 0:
            add(t0, beat, 36 + root_pc, 100, 116, 10)  # taiko downbeat
        # reverse cymbal swell into a fuller section
        if bi + 1 < len(bars) and intensity[bi + 1] >= 0.55 > inten:
            add(t0 + 2 * beat, 2 * beat, 72, 58, 119, 11)
    return events


def mix_full(backing: np.ndarray, vocal_sig: np.ndarray,
             words: list[dict], sr: int = SR) -> np.ndarray:
    """vocal forward, backing ducked under words, ending faded."""
    n = max(len(vocal_sig), len(backing))
    duck = np.ones(n)
    for w in words:
        i0 = max(0, int(w["start_s"] * sr))
        i1 = min(n, int(w["end_s"] * sr))
        duck[i0:i1] = 0.45
    kernel = np.ones(2048) / 2048
    duck = np.convolve(np.pad(duck, 1024, mode="edge"), kernel,
                       mode="valid")[:n]
    mix = np.zeros(n, dtype=np.float64)
    mix[:len(backing)] += backing * 0.55 * duck[:len(backing)]
    mix[:len(vocal_sig)] += vocal_sig * 1.1
    # ending that ends: 5s fade to silence
    fade = min(int(5 * sr), n)
    mix[-fade:] *= np.linspace(1, 0, fade) ** 1.5
    peak = np.max(np.abs(mix)) or 1.0
    return (mix / peak * 0.92).astype(np.float32)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--tag", default="full")
    ap.add_argument("--overlay", default=None,
                    help="lyric overlay json (data/lyric-overlay.json) "
                         "merged over corpus phrases before rendering")
    args = ap.parse_args()
    renders = ROOT / "renders"
    renders.mkdir(parents=True, exist_ok=True)

    layers = extract_layers("Rolling in the Deep")
    stems = ensure_mono_stems(layers, SR)
    _, vocal_stem = load_wav(stems["vocal"])
    _, instrumental = load_wav(stems["instrumental"])
    duration = layers["duration_s"]
    phrases = layers["phrases"]
    words = layers["words"]
    overlay_words = []
    if args.overlay:
        overlay_words = load_overlay(ROOT / args.overlay)
        phrases, words = merge_overlay(phrases, words, overlay_words)

    # harmony: measured chroma + key-constrained viterbi smoothing
    bpm, phase = estimate_tempo(instrumental, SR)
    beat = 60.0 / bpm
    beats = np.arange(phase, duration, beat)
    bars = [(beats[i], beats[i] + 4 * beat)
            for i in range(0, len(beats) - 3, 4)]
    roots = bass_root_per_beat(instrumental, SR, beats)
    chroma_frames, fps = chroma(instrumental, SR)
    emissions = chord_emissions(chroma_frames, fps, bars, roots)
    chords = [CHORD_FAMILY[i] for i in smooth_chords(emissions)]
    intensity = bar_intensity(instrumental, SR, bars, phrases)
    events = arrange(bars, chords, roots, intensity, beat)
    backing = render_events(events, sr=SR)

    # vocal: phrase-level tts, hawking register, haunted dial
    times, f0_raw, conf = track_f0(vocal_stem, SR)
    contour = map_register(haunted_blend(smooth_contour(f0_raw, conf), DIAL))
    vocal = render_phrase_tts_vocal(phrases, times, contour, sr=SR,
                                    start_s=0.0, end_s=duration)

    write_wav(renders / f"{args.tag}-backing.wav", SR, backing)
    write_wav(renders / f"{args.tag}-vocal.wav", SR, vocal)
    write_wav(renders / f"{args.tag}-mix.wav", SR,
              mix_full(backing, vocal, words))
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i",
         str(renders / f"{args.tag}-mix.wav"),
         "-codec:a", "libmp3lame", "-b:a", "160k",
         str(renders / f"{args.tag}-mix.mp3")], check=True)
    write_midi(events, str(ROOT / "data" / f"{args.tag}-skeleton.mid"), bpm)
    (ROOT / "data" / f"{args.tag}-representation.json").write_text(
        json.dumps({"words": words}))

    chord_names = [NOTE_NAMES[r] + ("m" if q == "min" else "")
                   for r, q in chords]
    recipe = {
        "song": f"{layers['artist']} — {layers['title']}",
        "duration_s": duration,
        "haunted_dial": DIAL,
        "tempo_bpm_measured": bpm,
        "phrases": len(phrases), "words": len(words),
        "overlay_words": len(overlay_words),
        "palette": {k: {"gm": v[0], "name": GM_PATCHES[v[0]][0],
                        "rationale": v[1]} for k, v in PALETTE.items()},
        "chord_smoothing": "key-constrained viterbi, family "
                           "Cm/Bb/Ab/G/Eb/Fm, transition penalty 0.3",
        "bars": [{"start_s": round(float(t0), 2), "chord": chord_names[i],
                  "intensity": round(float(intensity[i]), 2)}
                 for i, (t0, _) in enumerate(bars)],
    }
    (renders / f"{args.tag}-recipe.json").write_text(
        json.dumps(recipe, indent=2))
    print(json.dumps({k: v for k, v in recipe.items() if k != "bars"},
                     indent=2))
    print("chords:", " ".join(chord_names))


if __name__ == "__main__":
    main()
