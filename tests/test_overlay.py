"""tests for the lyric overlay gate + merge (no lyric text, fake words)."""

import unittest

from roland.overlay import gate_recovered, merge_overlay

GAPS = [(10.0, 12.0), (20.0, 22.0)]
EXISTING = [
    {"text": "before", "start_s": 9.2, "end_s": 9.9},
    {"text": "after", "start_s": 12.1, "end_s": 12.8},
]


def cand(text, s, e, p=0.9):
    return {"text": text, "start_s": s, "end_s": e, "probability": p}


class TestGate(unittest.TestCase):
    def test_keeps_inside_gap_word(self):
        kept = gate_recovered([cand("alpha", 10.4, 10.9)], EXISTING, GAPS)
        self.assertEqual([k["text"] for k in kept], ["alpha"])
        self.assertEqual(kept[0]["gap"], [10.0, 12.0])

    def test_drops_outside_gap(self):
        kept = gate_recovered([cand("alpha", 13.0, 13.5),
                               cand("beta", 11.8, 12.6)], EXISTING, GAPS)
        self.assertEqual(kept, [])

    def test_drops_low_probability(self):
        kept = gate_recovered([cand("alpha", 10.4, 10.9, p=0.1)],
                              EXISTING, GAPS)
        self.assertEqual(kept, [])

    def test_drops_edge_duplicate_of_neighbour(self):
        # margin bleed re-hearing the word before the gap
        kept = gate_recovered([cand("before", 10.05, 10.5),
                               cand("after", 11.4, 11.95)], EXISTING, GAPS)
        self.assertEqual(kept, [])

    def test_drops_time_overlapping_existing(self):
        existing = EXISTING + [{"text": "x", "start_s": 10.3, "end_s": 11.0}]
        kept = gate_recovered([cand("alpha", 10.4, 10.9)], existing, GAPS)
        self.assertEqual(kept, [])

    def test_dedupes_recovered(self):
        kept = gate_recovered([cand("alpha", 10.4, 10.9),
                               cand("alpha", 10.6, 11.1)], EXISTING, GAPS)
        self.assertEqual(len(kept), 1)


class TestMerge(unittest.TestCase):
    def test_groups_by_gap_and_sorts(self):
        phrases = [{"start_s": 9.2, "end_s": 9.9,
                    "words": [EXISTING[0]]},
                   {"start_s": 12.1, "end_s": 12.8,
                    "words": [EXISTING[1]]}]
        overlay = [cand("beta", 10.9, 11.4), cand("alpha", 10.3, 10.8),
                   cand("gamma", 20.5, 21.0)]
        for w, g in zip(overlay, [(10.0, 12.0)] * 2 + [(20.0, 22.0)]):
            w["gap"] = list(g)
        merged_p, merged_w = merge_overlay(phrases, EXISTING, overlay)
        self.assertEqual([p["start_s"] for p in merged_p],
                         [9.2, 10.3, 12.1, 20.5])
        self.assertEqual([w["text"] for w in merged_w],
                         ["before", "alpha", "beta", "after", "gamma"])
        new = [p for p in merged_p if p.get("source") == "lyric-overlay"]
        self.assertEqual(len(new), 2)
        self.assertEqual([w["text"] for w in new[0]["words"]],
                         ["alpha", "beta"])

    def test_empty_overlay_is_identity(self):
        phrases = [{"start_s": 1.0, "end_s": 2.0, "words": []}]
        self.assertEqual(merge_overlay(phrases, EXISTING, []),
                         (phrases, EXISTING))


if __name__ == "__main__":
    unittest.main()
