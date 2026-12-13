"""tests for the gm synth bank, midi writer, and skeleton extraction."""

import tempfile
import unittest
from pathlib import Path

import numpy as np

from roland.skeleton import build_skeleton, estimate_tempo
from roland.synth import GM_PATCHES, render_events, write_midi

SR = 22050


class TestSynth(unittest.TestCase):
    def test_render_events_audible(self):
        events = [
            {"start_s": 0.0, "dur_s": 0.5, "note": 60, "velocity": 100,
             "patch": 6, "channel": 0},
            {"start_s": 0.0, "dur_s": 0.2, "note": 36, "velocity": 110,
             "patch": 0, "channel": 9},
            {"start_s": 0.5, "dur_s": 0.5, "note": 39, "velocity": 100,
             "patch": 0, "channel": 9},
        ]
        out = render_events(events, sr=SR)
        self.assertGreater(len(out), SR // 2)
        self.assertGreater(float(np.sqrt(np.mean(out**2))), 0.01)
        self.assertLessEqual(float(np.max(np.abs(out))), 0.93)

    def test_all_patches_render(self):
        for patch in GM_PATCHES:
            out = render_events(
                [{"start_s": 0.0, "dur_s": 0.3, "note": 60, "velocity": 90,
                  "patch": patch, "channel": 0}], sr=SR)
            self.assertGreater(float(np.max(np.abs(out))), 0.001, f"patch {patch}")

    def test_write_midi_header(self):
        events = [{"start_s": 0.0, "dur_s": 0.5, "note": 60, "velocity": 90,
                   "patch": 6, "channel": 0}]
        with tempfile.TemporaryDirectory() as td:
            path = str(Path(td) / "x.mid")
            write_midi(events, path, 105.0)
            data = Path(path).read_bytes()
        self.assertTrue(data.startswith(b"MThd"))
        self.assertIn(b"MTrk", data)


class TestSkeleton(unittest.TestCase):
    def _click_track(self, bpm=105.0, dur=20.0):
        x = np.zeros(int(dur * SR))
        beat = 60.0 / bpm
        for t in np.arange(0.3, dur, beat):
            i = int(t * SR)
            x[i:i + 400] += np.hanning(400) * np.sin(2 * np.pi * 180 * np.arange(400) / SR)
        return x

    def test_tempo_estimation(self):
        bpm, phase = estimate_tempo(self._click_track(105.0), SR)
        self.assertAlmostEqual(bpm, 105.0, delta=3.0)

    def test_build_skeleton_events(self):
        # c minor-ish pad + clicks so chroma/bass have something to chew
        t = np.arange(20 * SR) / SR
        x = self._click_track()
        for f in (130.8, 155.6, 196.0):  # C3 Eb3 G3
            x = x + 0.15 * np.sin(2 * np.pi * f * t)
        events, analysis = build_skeleton(
            x, SR, 2.0, 18.0,
            {"keys": 6, "bass": 38, "strings": 48, "choir": 52})
        self.assertGreater(len(events), 50)
        self.assertTrue(all(e["start_s"] >= -0.01 for e in events))
        self.assertGreater(len(analysis["bars"]), 2)
        self.assertAlmostEqual(analysis["tempo_bpm"], 105.0, delta=4.0)


if __name__ == "__main__":
    unittest.main()
