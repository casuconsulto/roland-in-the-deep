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

## phrase-level tts + creep mashup (oz ruling dec 13 20:48)

- oz ear verdict on the capped word-level chorus: "yesish", "it could
  be better", and the sharp one: "the you could have had it all is
  literally not even said in the thing". diagnosed: that line's words
  are absent from the corpus whisper transcription in the 60-98s window
  (a stray "all" at 59.94s, no could/had anywhere in the window). root
  cause is the lyric layer — whisper text from the ransom ingest — not
  the renderer. no renderer can sing words the representation doesn't
  hold. spec'd fix stands: third-party lyrics + forced alignment
  against the stem, feasibility gate on edits. not patched from memory.
- phrase-level renderer built (`render_phrase_tts_vocal`): flite speaks
  the whole phrase with its own prosody, wsola-stretched onto the
  measured span (same 2.5x cap), repitched segment-wise with segments
  following measured word proportions and target pitch from the contour
  median per word span, joins crossfaded, hawking register, de-hissed.
- adele chorus re-render (v6-phrase): whisper base overlap **82.0%**
  (50/61, seq 0.817) vs word-level cap-2.5x 70.5% (seq 0.699). phrase
  prosody was the missing diction. the missing line stays missing —
  lyric layer, see above.
- creep mashup test (`roland/mashup.py`): creep chorus cluster
  (phrases 65.24-108.82s, 8 phrases, 44 words) as phrase-level tts
  lead, creep contour in hawking register, over the adele chorus
  skeleton backing (105bpm). time-mapping is proportional: the cluster
  linearly mapped onto 63.46-98s (her first chorus onset to window
  end), phrase/word/contour times alike. proportional over bar-snapping
  because the songs don't share bar structure and phrase-internal
  timing is the thing under test. key clash is the aesthetic.
- creep vocal whisper base overlap **81.8%** (36/44, seq 0.867) —
  diction survives the transplant; whether the nightmare reads as
  music is oz's ears' call. scorer now takes an expected-representation
  path so non-adele vocals can be measured.
- tests 28/28. renders gitignored: v6-phrase-mix.mp3,
  creep-mashup-mix.mp3 (+ vocal wavs, mashup-recipe.json).

## actual-vocal mashup (oz, Dec 13 21:21 CST)

oz: "this might be more a thing for the ransom note thing. i want to do
the mashup with the actual vocals and audio, like a regular mashup."
built in roland for now as a self-contained module
(roland/actual_mashup.py) so it can move to audio-ransom-note later;
renders gitignored, corpus read by path.

- measured: adele chorus 105.0bpm, creep chorus 91.75bpm (onset-flux
  grid search; known creep ~92bpm confirmed). creep vocal rubberband
  time-stretched x1.1444 onto her grid, formant-preserved pitch shift.
- key: creep melody pitch-class histogram scored against adele chorus
  chord tones (Cm Bb Ab): -4 semitones = 81.9% of melody frames on
  chord tones, vs 60.9% unshifted, 75.8% at +1. theory agrees: creep's
  G B C Cm loop becomes Eb G Ab Abm in her Cm. -4 chosen despite being
  past the <=3 comfort zone because it is downward + formant-preserved
  (deeper voice, not chipmunk) and consonance wins by a wide margin.
- arrangement: adele instrumental 60-102s as bed, creep chorus cluster
  (64.7-109.4s segment, first phrase onset 65.24s) placed one adele bar
  in, bed ducked ~3db under vocal envelope, vocal staged as lead
  (rms 1.25x bed over span), presence lift, fades, peak -0.7db,
  mean -16.7db, 42s. renders/creep-actual-mashup.mp3.
- limits: demucs stem bleed rides along in both stems; rubberband at
  1.14x tempo + -4st is audible on close listen; bar alignment is
  onset-anchored, not downbeat-verified against either song's true
  bar 1; mono 22050hz stems, so no stereo width. oz's ears are the gate.

## full-song haunted remix, absurd gm edition (oz ruling dec 13 21:22)

- oz: "here i just want the full rolling in the deep haunted remix with
  midi instruments and heavily synthetic tts vocals" + "i need a more
  absurd midi instrumentation selection tho". actual-vocal mashup is
  ransom-note territory, separate build; this is the representation one.
- `roland/full.py`: phrase-level tts vocal across all 34 corpus phrases
  (326 words, 228s), hawking register, dial 0.85; full-duration gm
  backing, density driven per bar by instrumental-stem loudness +
  vocal-phrase presence (sparse verse, fuller chorus, 180.0-207.2s
  phrase gap = backing-only break, 5s faded ending).
- absurd palette (bank extended in synth.py, real gm numbers): music
  box gm10 riff sparse / celesta gm9 full, melodic tom gm117 bass hits
  over synth bass gm38 floor, goblins gm101 / echoes gm102 / crystal
  gm98 pads rotating per 4 bars, voice lead gm85 + fifths gm86 as the
  fake choir, woodblock gm115 heartbeat, agogo gm113 offbeats, tinkle
  bell gm112, taiko gm116 downbeats, reverse cymbal gm119 swells into
  fuller sections, stomp/clap underneath full bars only.
- harmony measured then smoothed: raw chroma drifts (G/Gm verse,
  C/Abm later choruses); key-constrained viterbi (family
  Cm/Bb/Ab/G/Eb/Fm, transition penalty 0.3, same chroma+bass emission
  as chord_per_bar) recovers Cm Bb Ab Ab in every chorus from the
  measurement itself. verse still reads G-heavy — chroma's opinion,
  documented, not corrected from memory. bridge bars ~151-160 read
  Eb/Ab, the one real departure.
- full vocal whisper base: **82.5%** overlap (269/326, seq 0.742),
  vs 82.0% chorus-only phrase render. diction holds full-song.
- lyric-layer gaps unchanged and audible as absences: missing chorus
  line (see above), phrase gaps at 60.9-63.5, 65.4-67.6, 70.2-72.8,
  120.3-122.9, 180.0-207.2 (break), 208.6-213.5s. rendered what's in
  the data; nothing patched.
- renders gitignored: full-mix.mp3/wav (228.0s, peak 0.92),
  full-vocal.wav, full-backing.wav, full-recipe.json,
  data/full-skeleton.mid. tests 38/38.

## lyric overlay: gap re-transcription (dec 21)

- method: no third-party lyrics, nothing from memory. the five known
  phrase gaps (60.9-63.5, 65.4-67.6, 70.2-72.8, 120.3-122.9,
  208.6-213.5s) re-transcribed from the vocal stem with
  faster-whisper-small (largest cached model, no download), settings
  sweep over margin (0 / 0.5 / 2.0s) and temperature (0 / fallback
  ladder). per gap, the pass with the most gated words wins
  (probability mass breaks ties). gate: word inside the gap window,
  whisper probability >= 0.30, not a duplicate of a neighbouring
  corpus word. survivors live in data/lyric-overlay.json (private,
  gitignored, provenance per gap); ransom.db untouched.
  `roland/overlay.py` gate+merge, `tools/retranscribe_gaps.py` runner,
  `roland.full --overlay` merges at render time.
- recovered per gap: 60.9-63.5s: 2 words (probs 0.50, 0.44);
  65.4-67.6s: 2 (0.74, 0.64); 70.2-72.8s: 3 (0.86, 0.80, 1.00);
  120.3-122.9s: 0 in every pass — honest absence, nothing credible
  there for whisper-small; 208.6-213.5s: 9 (probs 0.94-0.97, two
  distinct words repeated, outro backing-vocal shape). total 16.
- settings sensitivity is the story: margin 2s/temp 0 recovered
  almost nothing in the chorus gaps (candidates inside the windows
  scored 0.05-0.37); tight margins with the temperature ladder
  recovered the chorus words. whisper segment suppression on sung
  stems is brittle; one setting would have reported false absence.
- limits, plainly: the line oz named dec 13 is still not recovered —
  its key words appear in no pass. what came back is gap vocalisation
  around the chorus phrases and the outro repeat, not the missing
  lead line; that line may be mis-transcribed inside an existing
  phrase rather than sitting in a gap, which this method cannot see.
  recovered words are whisper's hearing of a demucs stem (bleed and
  backing vocals included), gated but not ear-verified.
- full-v2 render: absurd palette unchanged, 38 phrases / 342 words
  (326 corpus + 16 overlay), renders/full-v2-mix.mp3 + full-v2-vocal.wav.
- score: full-v2 vocal whisper-small 90.6% overlap (310/342,
  seq 0.902) vs full v1 re-scored same model 89.9% (293/326,
  seq 0.846). the dec 13 82.5% was whisper-base; not comparable.
  scorer and recovery share a model family, so treat as diction
  sanity, not truth. tests 46/46.
