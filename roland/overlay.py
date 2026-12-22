"""lyric overlay: recovered words for corpus transcription gaps.

the ransom corpus whisper pass ate whole lines (oz named one in the
chorus dec 13). the fix here is not third-party lyrics and not memory:
re-transcribe the vocal stem's gap windows with a better whisper model
(tools/retranscribe_gaps.py), gate the result hard, and merge it as a
private overlay (data/lyric-overlay.json, gitignored) over the corpus
phrases/words at render time. ransom.db is never modified.

sanity gate, because whisper on singing hallucinates with confidence:
a recovered word survives only if it falls inside a known gap window,
clears a probability floor, and is not a duplicate of an existing
corpus word (time overlap, or same text hard against a gap edge).
honest absence beats hallucinated lyrics.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

# phrase gaps in the full render where a line should be (dec 13 proof).
# 180.0-207.2 is the instrumental break, deliberately not a gap here.
GAP_WINDOWS = [(60.9, 63.5), (65.4, 67.6), (70.2, 72.8),
               (120.3, 122.9), (208.6, 213.5)]

EPS = 0.05            # timestamp slop allowed at gap edges, seconds
MIN_PROB = 0.30       # whisper word-probability floor
EDGE_DUP_S = 0.6      # same-text word this close to a gap edge = duplicate


def _norm(text: str) -> str:
    return re.sub(r"[^a-z']", "", text.lower())


def _overlap(a: dict, b: dict) -> float:
    return max(0.0, min(a["end_s"], b["end_s"]) - max(a["start_s"], b["start_s"]))


def gate_recovered(candidates: list[dict], existing_words: list[dict],
                   gaps: list[tuple[float, float]] = GAP_WINDOWS,
                   min_prob: float = MIN_PROB) -> list[dict]:
    """filter re-transcribed candidates down to credible gap words."""
    kept: list[dict] = []
    for cand in sorted(candidates, key=lambda w: w["start_s"]):
        text = _norm(cand.get("text", ""))
        if not text or cand["end_s"] <= cand["start_s"]:
            continue
        if cand.get("probability") is not None \
                and cand["probability"] < min_prob:
            continue
        gap = next(((gs, ge) for gs, ge in gaps
                    if cand["start_s"] >= gs - EPS
                    and cand["end_s"] <= ge + EPS), None)
        if gap is None:
            continue
        # duplicate of a corpus word: real time overlap, or the same
        # text sitting right at the gap edge (margin bleed re-hearing
        # the neighbouring line's first/last word)
        dup = False
        for ex in existing_words:
            if _overlap(cand, ex) > 0.5 * (cand["end_s"] - cand["start_s"]):
                dup = True
                break
            if _norm(ex["text"]) == text and (
                    abs(ex["end_s"] - gap[0]) <= EDGE_DUP_S
                    or abs(ex["start_s"] - gap[1]) <= EDGE_DUP_S):
                dup = True
                break
        if dup:
            continue
        # duplicate of an already-kept recovered word
        if any(_norm(k["text"]) == text and _overlap(cand, k) > 0
               for k in kept):
            continue
        kept.append({**cand, "text": cand["text"].strip(),
                     "gap": [gap[0], gap[1]]})
    return kept


def merge_overlay(phrases: list[dict], words: list[dict],
                  overlay_words: list[dict]) -> tuple[list[dict], list[dict]]:
    """merge gated overlay words into phrase/word lists for rendering.

    overlay words group into one new phrase per gap window; existing
    phrases/words pass through untouched. returns (phrases, words),
    both time-sorted.
    """
    if not overlay_words:
        return phrases, words
    by_gap: dict[tuple, list[dict]] = {}
    for w in overlay_words:
        by_gap.setdefault(tuple(w.get("gap") or (w["start_s"], w["end_s"])),
                          []).append(w)
    new_phrases = list(phrases)
    for gap_words in by_gap.values():
        gap_words = sorted(gap_words, key=lambda w: w["start_s"])
        new_phrases.append({
            "start_s": gap_words[0]["start_s"],
            "end_s": gap_words[-1]["end_s"],
            "words": [{"text": w["text"], "start_s": w["start_s"],
                       "end_s": w["end_s"]} for w in gap_words],
            "source": "lyric-overlay",
        })
    merged_words = sorted(
        words + [{"text": w["text"], "start_s": w["start_s"],
                  "end_s": w["end_s"]} for w in overlay_words],
        key=lambda w: w["start_s"])
    return sorted(new_phrases, key=lambda p: p["start_s"]), merged_words


def load_overlay(path: str | Path) -> list[dict]:
    """read data/lyric-overlay.json -> flat gated word list."""
    data = json.loads(Path(path).read_text())
    out = []
    for gap in data.get("gaps", []):
        for w in gap.get("recovered", []):
            out.append({**w, "gap": [gap["start_s"], gap["end_s"]]})
    return sorted(out, key=lambda w: w["start_s"])
