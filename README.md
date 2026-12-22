# roland in the deep

a private remix engine. it takes a song apart into layers — stems
(the separated instrument/vocal tracks), lyrics, word timing, the
sung pitch contour, a midi skeleton, harmony and structure — stores
that representation instead of the song, then recombines it:
instruments chosen by a language model play the skeleton while a
synthetic formant voice (a voice built from resonances, in the style
of old speech synthesizers) re-sings the lyrics on the original
singer's timing and pitch contour, slides and vibrato intact.

snap the pitch to note centers and you get robot karaoke. keep the
contour and you get something haunted. haunted is the point.

the name is a typo that stuck: "rolling in the deep" misheard as
"roland in the deep". a sibling project, audio ransom note, splices
real voices at word level; this one re-performs whole songs with
fake ones.

## what it does

- decomposes songs into the layers above and stores the representation
- re-performs them with general-midi instruments and the formant voice
- mashup/overlay tools for combining layers across songs
  (`roland/mashup.py`, `roland/actual_mashup.py`, `roland/overlay.py`)
- a browser instrument rack under `rack/` — a small rebirth-style
  rack of synthesized roland-style units (tr-808, tr-909, tb-303 ×2)
  with a demo groove, built so a cover can be orchestrated visibly

## how it works

the engine is python (`roland/`): pitch tracking, grapheme-to-phoneme
conversion for lyrics, time-stretching, spectral analysis, synthesis,
and the formant voice each have their own module. design and proof
results are written up in [SPEC.md](SPEC.md) and [PROOF.md](PROOF.md):
a one-song proof render exists, with the fake voice tracking the
original pitch contour closely. the rack is vanilla js + webaudio,
no build step, no samples — voices are synthesized live.

## structure

- `roland/` — the python engine (proof, pitch, formant voice, synth,
  mashup, overlay, stretch, spectral, skeleton, tts, g2p)
- `rack/` — browser instrument rack; see [rack/README.md](rack/README.md)
- `SPEC.md` — design spec; `RACK-SPEC.md` — rack spec
- `PROOF.md` — proof-render results
- `tools/` — intelligibility measurement and retranscription helpers
- `tests/` — python tests; `rack/tests/` — node tests for the rack core
- `docs/history.md` — earlier readme notes

## run / use

the rack runs anywhere static:

```sh
python3 -m http.server 8000 --directory rack
# open http://localhost:8000/
node --test rack/tests/core.test.mjs
```

the python engine needs numpy. its tests run standalone:

```sh
python3 -m unittest discover -s tests
```

the proof render (`python3 -m roland.proof`) runs against the
author's private local corpus — song data and renders are gitignored
and never committed — so it will not run from a fresh clone without
that corpus in place.

## status / notes

experimental and private-first by design: no hosted stems, no public
lyric browser, corpus data lives outside git. expect rough edges and
missing pieces outside the author's own setup.
