# proof v0 — one song, end to end

*2026-12-13, same night as the seed. oz said go; the haunting commenced.*

## what ran

`python3 -m roland.proof --start 60 --end 98 --dial 0.85`

- source: the private audio ransom note corpus (adele, rolling in the
  deep — stems already separated there, word timings already measured).
  nothing copyrighted lives in this repo; the proof reads the corpus by
  path and writes layers/renders into gitignored `data/` and `renders/`.
- window: 60–98s, the chorus and its aftermath. 61 words.
- pitch contour tracked off the vocal stem (autocorrelation, octave-fold
  smoothing), haunted dial at 0.85 — mostly possession, a little robot.
- skeleton transcribed off the instrumental stem: tempo measured at
  exactly 105.0 bpm, bass root per beat, chord per bar from chroma + bass.
  measured chorus progression: Cm Bb Ab Ab, twice. later bars drift
  (C, G, Abm appear where the ear expects otherwise) — chroma template
  matching is a v0 ear, documented as such.
- patches chosen by the llm (recipe in `renders/recipe.json`): gm 6
  harpsichord for the riff, gm 38 synth bass, gm 48 strings, gm 52 choir,
  channel-10 stomp/clap.
- vocal re-performed by the formant synth (`roland/formant.py`) on the
  measured word timings and pitch contour.

## measured, not vibes

- contour: 2,860 voiced frames in window, median f0 381 hz,
  5–95th percentile 248–536 hz. 3% of frames still sit above 700 hz
  (residual octave errors or genuine belt harmonics — unresolved).
- rendered vocal, re-tracked: median pitch error vs the original contour
  3 cents; 76% of voiced frames within a semitone, 92% within 300 cents.
  the fake voice is, measurably, singing her melody with her phrasing.
- mix: 38.0s, rms 0.144, peak 0.92. vocal/backing/mix renders and
  `skeleton.mid` in the gitignored folders; recipe json beside them.
- tests: 16/16 (`python3 -m unittest discover -s tests`). one commit
  message along the way claimed green at 15/16; the fix commit owns that.

## known limits, honestly

- intelligibility is willow-talk grade by design and by g2p crudeness.
  recognizable melody + phrasing is the proof criterion; diction is not.
- chord detection drifts outside the chorus; bass roots are per-beat
  dominant pitch, not a bassline transcription.
- arrangement (arpeggio pattern, stomp/clap, pads) is recipe, not
  transcription. found-midi alignment remains the upgrade path.
- no lyric gate, no corpus ingest, no ui yet. this is the one-song proof
  the spec demanded before any of that.

## next, when oz says

1. his ears on the render — dial position is an ear decision.
2. creep as second song; the mashup test the typo was born from.
3. only then: corpus scope, acquisition, billboard spine.

## iteration after oz's ears (same night)

- v1 verdict (oz): haunted, vocals unintelligible, mixed too low, pitched
  too high. whisper base word overlap: 3.3%.
- v2 formant fixes (cascade formants, consonants forward, backing ducked):
  1.6%. octave-down formant: 0%. the hand-rolled formant voice is an
  experiment, not the path.
- spectral ghost (oz's fft avenue: band envelopes + pulse excitation;
  griffin-lim magnitude resynth also built): 4.9%, and oz called it
  awesome but hissy and inconsistent. v3 de-hissed it (envelope smoothing,
  top-band rolloff, noise excitation cut, 6.5khz filter, word-span
  envelope floor + gap bridging).
- willow talk clarified by oz: a stephen-hawking-style voice, actual tts
  generated then individual words stretched and repitched according to
  timings and pitch. built exactly that: flite cmu_us_kal16 per word,
  base pitch measured, repitched to the contour mapped into hawking
  register (~115hz median, intervals compressed), wsola-stretched to the
  measured span, consistent word level, de-hissed, no noise sources.
- v4 tts vocal whisper overlap: **54.1%** (33/61 words), vs under 5% for
  every synth-voice variant. actual tts was the answer; the formant synth
  was a haunted detour.
- v5 stretch-cap experiment (proactive, same night, before oz's v4 ear
  verdict): sung spans are far longer than spoken words — median tts
  word stretched 1.52x to fill its span, 23 of 61 past 2x, short
  function words past 8x, which smears diction into the held note.
  `render_tts_vocal(max_stretch=...)` caps the wsola stretch so a word
  can end early inside its span; onset and pitch stay hers. whisper
  base, same scorer, v4 re-measured first to confirm the baseline:
  v4 exact-span 54.1% (seq 0.391), cap 1.5x 62.3% (0.593), cap 2x
  54.1% (0.600), cap 2.5x 70.5% (0.699), cap 3x 68.9% (0.667),
  cap 4x 70.5% (0.700). plateau from 2.5x up; cap25 mix rendered for
  oz's ears as the a/b against v4. whisper is a proxy, not the gate —
  if the capped version reads as spoken-over instead of sung, the
  exact span wins regardless of score. tests 26/26.
