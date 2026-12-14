"""tests for wsola stretch/repitch and the flite tts path."""

import unittest

import numpy as np

from roland.pitch import track_f0
from roland.stretch import fit_word, resample, wsola
from roland.tts import capped_target_dur

SR = 22050


class TestStretch(unittest.TestCase):
    def setUp(self):
        t = np.arange(SR // 2) / SR
        self.x = (0.5 * np.sin(2 * np.pi * 150 * t)).astype(np.float64)

    def test_wsola_exact_length(self):
        for target in (SR // 4, SR, int(SR * 0.37)):
            out = wsola(self.x, target)
            self.assertEqual(len(out), target)
            self.assertGreater(float(np.sqrt(np.mean(out**2))), 0.05)

    def test_resample_pitch(self):
        up = resample(self.x, 2.0)
        self.assertAlmostEqual(len(up), len(self.x) // 2, delta=2)

    def test_fit_word_duration_and_pitch(self):
        out = fit_word(self.x.astype(np.float32), SR, 0.8, pitch_ratio=1.5)
        self.assertEqual(len(out), int(0.8 * SR))
        _, f0, _ = track_f0(out.astype(np.float64), SR, fmin=80, fmax=500)
        self.assertAlmostEqual(float(np.median(f0[f0 > 0])), 225.0, delta=35.0)

    def test_capped_target_dur(self):
        # no cap: exact span, unchanged behavior
        self.assertEqual(capped_target_dur(0.8, 0.1, 1.0, None), 0.8)
        # cap 2x on a 0.1s word at unity pitch: ends at 0.2s, not 0.8s
        self.assertAlmostEqual(capped_target_dur(0.8, 0.1, 1.0, 2.0), 0.2)
        # repitch up 2x (clipped to 1.8) shortens first, so cap scales too
        self.assertAlmostEqual(capped_target_dur(0.8, 0.18, 2.0, 2.0), 0.2)
        # words already inside the cap keep their span
        self.assertEqual(capped_target_dur(0.15, 0.1, 1.0, 2.0), 0.15)


class TestFlite(unittest.TestCase):
    def test_synthesize_word(self):
        try:
            from roland.tts import FliteTTS

            tts = FliteTTS()
        except Exception as exc:  # libflite absent on this machine
            self.skipTest(str(exc))
        sr, audio = tts.synthesize("haunted")
        self.assertGreater(sr, 0)
        self.assertGreater(len(audio), sr // 10)
        self.assertGreater(float(np.max(np.abs(audio))), 0.05)


if __name__ == "__main__":
    unittest.main()


class TestPhraseTTS(unittest.TestCase):
    def test_segment_bounds_proportional(self):
        from roland.tts import segment_bounds

        bounds = segment_bounds([1.0, 3.0], 100)
        self.assertEqual(bounds, [(0, 25), (25, 100)])
        bounds = segment_bounds([0.5, 0.5, 1.0], 90)
        self.assertEqual(bounds[0][0], 0)
        self.assertEqual(bounds[-1][1], 90)
        self.assertEqual(segment_bounds([], 10), [])

    def test_render_phrase_vocal(self):
        try:
            from roland.tts import FliteTTS, render_phrase_tts_vocal

            FliteTTS()
        except Exception as exc:
            self.skipTest(str(exc))
        sr = 22050
        phrases = [{
            "start_s": 1.0, "end_s": 3.0,
            "words": [
                {"text": "hello", "start_s": 1.0, "end_s": 1.7},
                {"text": "haunted", "start_s": 1.7, "end_s": 2.4},
                {"text": "world", "start_s": 2.4, "end_s": 3.0},
            ],
        }]
        times = np.arange(0, 4, 0.01)
        contour = np.where(times < 2.0, 100.0, 140.0)
        out = render_phrase_tts_vocal(phrases, times, contour, sr=sr,
                                      start_s=0.0, end_s=4.0)
        self.assertEqual(len(out), 4 * sr)
        # silence before the phrase onset, voice after it
        self.assertLess(float(np.max(np.abs(out[: int(0.9 * sr)]))), 0.01)
        self.assertGreater(float(np.max(np.abs(out[sr: 3 * sr]))), 0.05)
