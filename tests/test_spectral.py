"""tests for the spectral ghost paths."""

import unittest

import numpy as np

from roland.spectral import band_envelopes, griffin_lim, istft, stft, vocoder_resynth

SR = 22050


class TestSpectral(unittest.TestCase):
    def setUp(self):
        t = np.arange(SR) / SR
        self.x = 0.5 * np.sin(2 * np.pi * 220 * t) + 0.25 * np.sin(2 * np.pi * 660 * t)

    def test_stft_istft_roundtrip(self):
        y = istft(stft(self.x), length=len(self.x))
        self.assertLess(float(np.max(np.abs(self.x[2000:-2000] - y[2000:-2000]))), 1e-6)

    def test_griffin_lim_preserves_energy(self):
        g = griffin_lim(np.abs(stft(self.x)), iterations=16, length=len(self.x))
        self.assertEqual(len(g), len(self.x))
        self.assertAlmostEqual(float(np.sqrt(np.mean(g**2))),
                               float(np.sqrt(np.mean(self.x**2))), delta=0.08)

    def test_band_envelopes_shape(self):
        times, env, edges = band_envelopes(self.x, SR, n_bands=28)
        self.assertEqual(env.shape[1], 28)
        self.assertEqual(len(edges), 29)
        self.assertGreater(float(env.max()), 0)

    def test_vocoder_resynth(self):
        times, env, edges = band_envelopes(self.x, SR)
        out = vocoder_resynth(times, env, edges, times,
                              np.full_like(times, 220.0), sr=SR,
                              start_s=0.0, end_s=1.0)
        self.assertEqual(len(out), SR)
        self.assertGreater(float(np.sqrt(np.mean(out.astype(float) ** 2))), 0.01)


if __name__ == "__main__":
    unittest.main()
