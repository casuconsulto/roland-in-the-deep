# history / design notes

the previous readme for this repo, preserved verbatim when the
readme was rewritten for newcomers. it carries deployment
history, design rationale, and operational detail that the
readme no longer repeats; some of it is dated, and local paths
in it refer to the author's own machines.

---

# roland in the deep

private nightmare fuel remix engine.

take a song apart into layers — stems, lyrics, word timing, sung pitch
contour, midi skeleton, harmony/structure — store the representation instead
of the song, then recombine: gm instruments chosen by an llm play the
skeleton while a willow-talk-style formant voice re-sings the lyrics on the
original singer's timing and pitch contour, slides and vibrato intact.

snap the pitch to note centers and you get robot karaoke. keep the contour
and you get something haunted. haunted is the point.

born from a typo (rolling → roland, 2026-12-12), seeded 2026-12-13.
sibling of audio ransom note: that one splices real voices at word level,
this one re-performs whole songs with fake ones.

status: spec v0 + one-song proof rendered 2026-12-13 (chorus window,
haunted dial 0.85, tempo measured at exactly 105 bpm, fake voice tracking
the original contour to a median 3 cents). see [SPEC.md](SPEC.md) and
[PROOF.md](PROOF.md). run it with `python3 -m roland.proof` against a
private corpus; renders and data stay gitignored.

private-first: no hosted stems, no public lyric browser, data lives outside
git. sophisticated and nuanced defacement of lyrics is, however, welcome,
provided it scans.
