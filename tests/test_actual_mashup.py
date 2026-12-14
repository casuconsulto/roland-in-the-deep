"""tests for actual-vocal mashup pure helpers."""

import unittest

import numpy as np

from roland.actual_mashup import (
    ADELE_CHORD_PCS, choose_shift, consonance, duck_bed, fade,
    pitch_class_hist,
)

SR = 22050


class TestKeyChoice(unittest.TestCase):
    def test_hist_sums_to_one(self):
        hist = pitch_class_hist(np.array([440.0, 440.0, 261.63, 0.0]))
        self.assertAlmostEqual(hist.sum(), 1.0)
        self.assertAlmostEqual(hist[9], 2 / 3)  # A

    def test_minus_four_wins_for_creep_shaped_melody(self):
        # creep chorus melody shape: G-heavy with F#/B (measured)
        hist = np.zeros(12)
        hist[7], hist[6], hist[11], hist[0] = 0.31, 0.14, 0.14, 0.08
        hist += 0.33 / 12
        hist /= hist.sum()
        shift, scores = choose_shift(hist, ADELE_CHORD_PCS)
        self.assertEqual(shift, -4)
        self.assertGreater(scores[-4], scores[0])


class TestMixHelpers(unittest.TestCase):
    def test_duck_reduces_bed_under_vocal(self):
        bed = np.ones(SR)
        vocal = np.zeros(SR)
        vocal[SR // 2:] = 0.8
        out = duck_bed(bed, vocal, SR, max_duck_db=3.0)
        self.assertAlmostEqual(out[100], 1.0, delta=0.05)
        self.assertLess(out[-100], 0.85)

    def test_fade_endpoints(self):
        out = fade(np.ones(SR), SR, 0.1, 0.1)
        self.assertAlmostEqual(out[0], 0.0)
        self.assertAlmostEqual(out[-1], 0.0, delta=0.01)
        self.assertAlmostEqual(out[SR // 2], 1.0)


if __name__ == "__main__":
    unittest.main()
