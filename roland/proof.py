"""one-song proof: rolling in the deep, end to end.

reads the private corpus (audio ransom note's database + stems, by path —
nothing copyrighted lives in this repo), extracts the representation
layers for a window, renders the haunted version, and writes:
  data/representation.json   layers incl. lyric text (private, gitignored)
  data/skeleton.mid          midi skeleton (private, gitignored)
  renders/proof-*.wav        mix / vocal-only / backing-only (gitignored)
  renders/recipe.json        patches, dial, analysis — how to reproduce

usage: python3 -m roland.proof [--start 60] [--end 98] [--dial 0.85]
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import wave
from pathlib import Path

import numpy as np

from .formant import render_vocal
from .pitch import haunted_blend, map_register, smooth_contour, track_f0
from .skeleton import build_skeleton
from .spectral import band_envelopes, griffin_lim, stft, vocoder_resynth
from .synth import GM_PATCHES, render_events, write_midi
from .tts import render_tts_vocal

ROOT = Path(__file__).resolve().parent.parent
RANSOM = Path.home() / "workspace" / "audio-ransom-note"

# llm patch selection for the proof (recipe, not transcription):
# harpsichord for the piano riff because the original riff is all attack
# and menace; synth bass for tb-303-adjacent squelch; strings + choir to
# make the chorus feel like a haunted chapel instead of a pop record.
PATCHES = {"keys": 6, "bass": 38, "strings": 48, "choir": 52}
PATCH_RATIONALE = {
    "keys": "gm 6 harpsichord — the riff is attack and menace, piano is too polite",
    "bass": "gm 38 synth bass 1 — tb-303-adjacent, founding roland palette energy",
    "strings": "gm 48 string ensemble — chapel walls",
    "choir": "gm 52 choir aahs — a second fake voice haunting the first",
    "drums": "gm channel 10 stomp/clap — the song's own heartbeat, kept",
}


def load_wav(path: Path) -> tuple[int, np.ndarray]:
    with wave.open(str(path)) as w:
        sr = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    return sr, x.astype(np.float64) / 32768.0


def write_wav(path: Path, sr: int, x: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def extract_layers(song_title: str = "Rolling in the Deep") -> dict:
    """pull word timings + stems for a song from the private corpus."""
    db = sqlite3.connect(f"file:{RANSOM}/ransom.db?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    song = db.execute(
        "select song.id, artist.name artist, song.title, song.duration_s "
        "from song join artist on artist.id = song.artist_id where song.title = ?",
        [song_title],
    ).fetchone()
    if song is None:
        raise SystemExit(f"song not in corpus: {song_title}")
    stems = {}
    for row in db.execute(
        "select stem.kind, blob.ext, stem.blob_sha256 from stem "
        "join blob on blob.sha256 = stem.blob_sha256 where stem.song_id = ?",
        [song["id"]],
    ):
        stems[row["kind"]] = RANSOM / "blobs" / f"{row['blob_sha256']}.{row['ext']}"
    words = [
        {"text": r["text"], "start_s": r["start_s"], "end_s": r["end_s"]}
        for r in db.execute(
            "select w.text, w.start_s, w.end_s from word w "
            "join phrase p on p.id = w.phrase_id where p.song_id = ? "
            "order by w.start_s",
            [song["id"]],
        )
    ]
    phrases = []
    for r in db.execute(
        "select id, start_s, end_s from phrase where song_id = ? "
        "order by start_s",
        [song["id"]],
    ):
        pwords = [
            {"text": w["text"], "start_s": w["start_s"], "end_s": w["end_s"]}
            for w in db.execute(
                "select text, start_s, end_s from word where phrase_id = ? "
                "order by start_s",
                [r["id"]],
            )
        ]
        phrases.append({"start_s": r["start_s"], "end_s": r["end_s"],
                        "words": pwords})
    return {"artist": song["artist"], "title": song["title"],
            "duration_s": song["duration_s"], "stems": stems, "words": words,
            "phrases": phrases}


def ensure_mono_stems(layers: dict, sr: int = 22050,
                      prefix: str = "") -> dict[str, Path]:
    """decode stems to mono wav in data/ via ffmpeg (cached)."""
    import subprocess

    out = {}
    for kind in ("vocal", "instrumental"):
        dst = ROOT / "data" / f"{prefix}{kind}.wav"
        if not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-i", str(layers["stems"][kind]),
                 "-ac", "1", "-ar", str(sr), str(dst)],
                check=True,
            )
        out[kind] = dst
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--start", type=float, default=60.0)
    ap.add_argument("--end", type=float, default=98.0)
    ap.add_argument("--dial", type=float, default=0.85,
                    help="haunted dial: 0 robot karaoke, 1 full possession")
    ap.add_argument("--pitch-shift", type=float, default=0.0,
                    help="semitones to shift the re-performed vocal")
    ap.add_argument("--tag", default="proof",
                    help="output filename prefix in renders/")
    args = ap.parse_args()
    sr = 22050

    layers = extract_layers()
    stem_paths = ensure_mono_stems(layers, sr)
    _, vocal = load_wav(stem_paths["vocal"])
    _, instrumental = load_wav(stem_paths["instrumental"])

    # pitch contour off the vocal stem
    times, f0_raw, conf = track_f0(vocal, sr)
    f0 = smooth_contour(f0_raw, conf)
    voiced = f0 > 0
    in_window = voiced & (times >= args.start) & (times <= args.end)
    contour = haunted_blend(f0, args.dial)
    if args.pitch_shift:
        contour = np.where(contour > 0,
                           contour * 2 ** (args.pitch_shift / 12), contour)

    words = [w for w in layers["words"]
             if w["end_s"] > args.start and w["start_s"] < args.end]

    # skeleton from the instrumental stem
    events, analysis = build_skeleton(instrumental, sr, args.start, args.end, PATCHES)

    # renders
    vocal_render = render_vocal(words, times, contour, sr=sr,
                                start_s=args.start, end_s=args.end)
    backing = render_events(events, sr=sr)

    # spectral ghosts (oz's fft avenue): band-envelope vocoder + griffin-lim
    window_vocal = vocal[int(args.start * sr) : int(args.end * sr)]
    env_times, env, edges = band_envelopes(vocal, sr)
    ghost = vocoder_resynth(env_times, env, edges, times, contour, sr=sr,
                            start_s=args.start, end_s=args.end, words=words)
    # hawking register: willow-talk/dec-talk voice, pitched and stretched
    hawking = render_vocal(words, times, map_register(contour), sr=sr,
                           start_s=args.start, end_s=args.end,
                           formant_scale=0.85)
    magnitude = np.abs(stft(window_vocal))
    np.savez_compressed(ROOT / "data" / "spectral-magnitude.npz",
                        magnitude=magnitude.astype(np.float32),
                        band_env=env.astype(np.float32), band_edges=edges)
    gl = griffin_lim(magnitude, iterations=24, length=len(window_vocal))
    gl = (gl / (np.max(np.abs(gl)) or 1.0) * 0.85).astype(np.float32)

    def mix_with(vocal_sig: np.ndarray) -> np.ndarray:
        """vocal forward; backing ducked under sung words. v1 buried her."""
        n = max(len(vocal_sig), len(backing))
        duck = np.ones(n)
        for w in words:
            i0 = max(0, int((w["start_s"] - args.start) * sr))
            i1 = min(n, int((w["end_s"] - args.start) * sr))
            duck[i0:i1] = 0.45
        kernel = np.ones(2048) / 2048
        duck = np.convolve(np.pad(duck, 1024, mode="edge"), kernel, mode="valid")[:n]
        mix = np.zeros(n, dtype=np.float64)
        mix[: len(backing)] += backing * 0.55 * duck[: len(backing)]
        mix[: len(vocal_sig)] += vocal_sig * 1.1
        peak = np.max(np.abs(mix)) or 1.0
        return (mix / peak * 0.92).astype(np.float32)

    renders = ROOT / "renders"
    write_wav(renders / f"{args.tag}-mix.wav", sr, mix_with(vocal_render))
    write_wav(renders / f"{args.tag}-vocal.wav", sr, vocal_render)
    write_wav(renders / f"{args.tag}-backing.wav", sr, backing)
    write_wav(renders / f"{args.tag}-ghost-mix.wav", sr, mix_with(ghost))
    write_wav(renders / f"{args.tag}-ghost-vocal.wav", sr, ghost)
    write_wav(renders / f"{args.tag}-griffinlim.wav", sr, gl)
    write_wav(renders / f"{args.tag}-hawking-mix.wav", sr, mix_with(hawking))
    write_wav(renders / f"{args.tag}-hawking-vocal.wav", sr, hawking)
    # actual tts, words stretched + repitched (oz's specified path)
    tts_vocal = render_tts_vocal(words, times, map_register(contour), sr=sr,
                                 start_s=args.start, end_s=args.end)
    write_wav(renders / f"{args.tag}-tts-mix.wav", sr, mix_with(tts_vocal))
    write_wav(renders / f"{args.tag}-tts-vocal.wav", sr, tts_vocal)
    write_midi(events, str(ROOT / "data" / "skeleton.mid"), analysis["tempo_bpm"])

    representation = {
        "artist": layers["artist"], "title": layers["title"],
        "window_s": [args.start, args.end],
        "words": words,
        "contour": {
            "times_s": [round(float(t), 3) for t in times[in_window]],
            "f0_hz": [round(float(v), 1) for v in f0[in_window]],
            "confidence": [round(float(c), 3) for c in conf[in_window]],
        },
        "skeleton_analysis": analysis,
    }
    (ROOT / "data" / "representation.json").write_text(json.dumps(representation))

    recipe = {
        "song": f"{layers['artist']} — {layers['title']}",
        "window_s": [args.start, args.end],
        "haunted_dial": args.dial,
        "pitch_shift_semitones": args.pitch_shift,
        "patches": {k: {"gm": v, "name": GM_PATCHES[v][0],
                        "rationale": PATCH_RATIONALE[k]}
                    for k, v in PATCHES.items()},
        "drums_rationale": PATCH_RATIONALE["drums"],
        "tempo_bpm_measured": analysis["tempo_bpm"],
        "chords_measured": analysis["bars"],
        "words_in_window": len(words),
        "voiced_contour_frames_in_window": int(in_window.sum()),
        "median_f0_hz_in_window": float(np.median(f0[in_window])) if in_window.any() else None,
        "f0_range_hz_in_window": [float(np.percentile(f0[in_window], 5)),
                                  float(np.percentile(f0[in_window], 95))]
        if in_window.any() else None,
    }
    (renders / "recipe.json").write_text(json.dumps(recipe, indent=2))
    print(json.dumps(recipe, indent=2))


if __name__ == "__main__":
    main()
