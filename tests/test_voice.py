"""tests for pitch tracking, g2p, and the formant voice."""

import unittest

import numpy as np

from roland.formant import render_vocal
from roland.g2p import text_to_phonemes, word_to_phonemes
from roland.pitch import (haunted_blend, map_register, quantize_to_notes,
                          smooth_contour, track_f0)

SR = 22050


def synth_tone(freq_fn, dur=1.0, sr=SR):
    t = np.arange(int(dur * sr)) / sr
    phase = np.cumsum(2 * np.pi * freq_fn(t) / sr)
    return (0.6 * np.sin(phase) + 0.3 * np.sin(2 * phase)).astype(np.float64)


class TestPitch(unittest.TestCase):
    def test_tracks_constant_tone(self):
        x = synth_tone(lambda t: np.full_like(t, 220.0))
        _, f0, conf = track_f0(x, SR)
        voiced = f0[f0 > 0]
        self.assertGreater(len(voiced), 20)
        self.assertAlmostEqual(float(np.median(voiced)), 220.0, delta=6.0)

    def test_tracks_slide(self):
        x = synth_tone(lambda t: 200.0 * 2 ** t)  # octave slide over 1s
        times, f0, _ = track_f0(x, SR)
        early = np.median(f0[(times < 0.2) & (f0 > 0)])
        late = np.median(f0[(times > 0.8) & (f0 > 0)])
        self.assertLess(early, 260)
        self.assertGreater(late, 340)

    def test_silence_is_unvoiced(self):
        _, f0, _ = track_f0(np.zeros(SR), SR)
        self.assertEqual(int((f0 > 0).sum()), 0)

    def test_haunted_dial_endpoints(self):
        f0 = np.array([0.0, 233.0, 466.0, 220.0])
        self.assertTrue(np.allclose(haunted_blend(f0, 1.0), f0))
        q = haunted_blend(f0, 0.0)
        self.assertTrue(np.allclose(q, quantize_to_notes(f0)))
        mid = haunted_blend(f0, 0.5)
        self.assertTrue(np.all(mid[1:] > 0))
        with self.assertRaises(ValueError):
            haunted_blend(f0, 1.5)

    def test_smooth_kills_spike_keeps_slide(self):
        f0 = np.linspace(200, 300, 51)
        f0[25] = 1200.0  # tracker spike
        conf = np.ones_like(f0)
        out = smooth_contour(f0, conf)
        self.assertLess(out[25], 400)
        self.assertAlmostEqual(out[0], 200.0, delta=1.0)
        self.assertAlmostEqual(out[-1], 300.0, delta=1.0)

    def test_smooth_folds_octave_errors(self):
        f0 = np.full(51, 300.0)
        f0[20:26] = 600.0  # sustained octave-up segment
        out = smooth_contour(f0, np.ones_like(f0))
        self.assertLess(float(np.median(out[20:26])), 400.0)


    def test_map_register_hawking(self):
        f0 = np.array([0.0, 300.0, 380.0, 600.0])
        out = map_register(f0, target_median_hz=115.0, compression=0.55)
        self.assertEqual(out[0], 0.0)
        self.assertAlmostEqual(float(np.median(out[1:])), 115.0, delta=8.0)
        # intervals compressed: octave in, ~half-octave out
        self.assertLess(out[3] / out[1], 1.6)


class TestG2P(unittest.TestCase):
    def test_exceptions(self):
        self.assertEqual(word_to_phonemes("the"), ["DH", "AH"])
        self.assertEqual(word_to_phonemes("could"), ["K", "UH", "D"])

    def test_digraphs_and_silent_e(self):
        self.assertIn("SH", word_to_phonemes("ship"))
        self.assertEqual(word_to_phonemes("fire")[0], "F")
        self.assertIn("AY", word_to_phonemes("time"))

    def test_junk_does_not_crash(self):
        self.assertEqual(word_to_phonemes(""), [])
        self.assertTrue(word_to_phonemes("xyzzy"))
        self.assertIn("PAU", text_to_phonemes("hello there"))


class TestFormant(unittest.TestCase):
    def test_render_duration_and_level(self):
        words = [
            {"text": "hello", "start_s": 0.1, "end_s": 0.6},
            {"text": "there", "start_s": 0.7, "end_s": 1.1},
        ]
        times = np.arange(0, 1.2, 0.01)
        f0 = np.full_like(times, 220.0)
        out = render_vocal(words, times, f0, sr=SR, start_s=0.0, end_s=1.2)
        self.assertEqual(len(out), int(1.2 * SR))
        self.assertGreater(float(np.sqrt(np.mean(out**2))), 0.01)
        self.assertLessEqual(float(np.max(np.abs(out))), 0.86)

    def test_render_follows_contour(self):
        # same word sung low vs high: re-tracked f0 should follow the contour
        words = [{"text": "ah", "start_s": 0.0, "end_s": 0.8}]
        times = np.arange(0, 0.9, 0.01)
        low = render_vocal(words, times, np.full_like(times, 130.0), sr=SR, end_s=0.9)
        high = render_vocal(words, times, np.full_like(times, 520.0), sr=SR, end_s=0.9)

        def median_f0(x):
            _, f0, _ = track_f0(x.astype(np.float64), SR)
            return float(np.median(f0[f0 > 0]))

        self.assertAlmostEqual(median_f0(low), 130.0, delta=25.0)
        self.assertAlmostEqual(median_f0(high), 520.0, delta=80.0)


if __name__ == "__main__":
    unittest.main()
