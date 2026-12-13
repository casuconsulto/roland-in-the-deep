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
