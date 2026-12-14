"""tests for full-song arrangement, chord smoothing, absurd gm bank."""

import unittest

import numpy as np

from roland.full import PALETTE, arrange, bar_intensity, mix_full, smooth_chords
from roland.synth import GM_PATCHES, render_events


class TestSmoothChords(unittest.TestCase):
    def test_penalty_suppresses_single_bar_flips(self):
        # state 0 wins everywhere except one bar where state 1 barely wins
        e = np.tile(np.array([2.0, 0.0, 0.0]), (8, 1))
        e[4] = [1.9, 2.0, 0.0]
        self.assertEqual(smooth_chords(e, penalty=0.3), [0] * 8)

    def test_real_change_survives(self):
        e = np.vstack([np.tile([2.0, 0.0], (4, 1)),
                       np.tile([0.0, 2.0], (4, 1))])
        self.assertEqual(smooth_chords(e, penalty=0.3), [0] * 4 + [1] * 4)


class TestAbsurdBank(unittest.TestCase):
    def test_palette_patches_exist_and_render(self):
        for gm, _ in PALETTE.values():
            self.assertIn(gm, GM_PATCHES)
        events = [{"start_s": i * 0.3, "dur_s": 0.25, "note": 60,
                   "velocity": 90, "patch": gm, "channel": i % 12}
                  for i, (gm, _) in enumerate(PALETTE.values())]
        audio = render_events(events, sr=22050)
        self.assertGreater(float(np.max(np.abs(audio))), 0.05)
        self.assertLessEqual(float(np.max(np.abs(audio))), 0.921)


class TestArrange(unittest.TestCase):
    def test_density_follows_intensity(self):
        bars = [(i * 2.2857, (i + 1) * 2.2857) for i in range(4)]
        chords = [(0, "min")] * 4
        roots = [36] * 16
        sparse = arrange(bars, chords, roots, np.zeros(4), 0.5714)
        full = arrange(bars, chords, roots, np.ones(4), 0.5714)
        self.assertGreater(len(full), len(sparse) * 1.5)
        patches_full = {e["patch"] for e in full}
        self.assertTrue({9, 101, 85, 86, 113, 116} <= patches_full)
        self.assertIn(10, {e["patch"] for e in sparse})

    def test_bar_intensity_range(self):
        sr = 22050
        inst = np.concatenate([np.zeros(sr * 4), np.ones(sr * 4) * 0.5])
        bars = [(0.0, 4.0), (4.0, 8.0)]
        inten = bar_intensity(inst, sr, bars,
                              [{"start_s": 5.0, "end_s": 7.0}])
        self.assertTrue(np.all((inten >= 0) & (inten <= 1)))
        self.assertGreater(inten[1], inten[0])


class TestMixFull(unittest.TestCase):
    def test_fades_out_and_no_clipping(self):
        sr = 22050
        backing = np.ones(sr * 8, dtype=np.float32) * 0.5
        vocal = np.ones(sr * 8, dtype=np.float32) * 0.5
        mix = mix_full(backing, vocal, [], sr=sr)
        self.assertLessEqual(float(np.max(np.abs(mix))), 0.921)
        self.assertLess(abs(float(mix[-1])), 0.01)
        self.assertGreater(abs(float(mix[0])), 0.1)


if __name__ == "__main__":
    unittest.main()
