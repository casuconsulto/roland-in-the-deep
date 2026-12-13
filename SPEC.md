# roland in the deep — spec v0

*private nightmare fuel remix engine. seed captured 2026-12-13, from a bathtub.*

## provenance

the name started as oz's typo (2026-12-12): "roland in the deep" instead of
adele's "rolling in the deep", in the same breath as the adele/creep mashup
that became audio ransom note. the first sibling idea was a cover of rolling
in the deep made only with roland instruments whose names are
letters-dash-numbers (tb-303, tr-808, sh-101, d-50, vp-330, re-201 qualify;
boss pedals match the pattern but don't say roland, so they're out).

this spec is the second, larger animal the typo grew into. the roland
constraint survives inside it as a founding instrument palette (see below),
but the project itself is the engine.

## the idea in one paragraph

download songs — billboard top songs over the years as the corpus-selection
spine — and decompose each one into independent layers: stems, lyric text,
word timing, sung pitch contour, midi skeleton, harmony/structure. store the
representation, not the song. then recombine the layers: reskin the midi
skeleton with digital instruments implementing the gm standard (or a single
instrument associated with a single midi patch), patches selected by an llm,
and re-perform the vocal with a willow-talk-style formant tts voice driven by
the original timing and pitch contour. the result is a remix/mashup engine in
the family of audio ransom note, except ransom note splices real voices at
word level and this one re-performs whole songs with fake ones.

## decisions already made (oz, 2026-12-13)

1. **private first.** "i mostly intend it to be a private thing anyway like
   most of my things for now." the private nightmare fuel remix engine is the
   product. the public lyric browser is not — it demotes to an internal
   editing surface, maybe opened to friends someday.
2. **haunted and uncanny is the aesthetic.** snap pitch to note centers and
   you get robot karaoke; keep the slides and vibrato shape and you get
   something haunted. oz, verbatim in substance: "this plus timing is kind
   of the aesthetic. like i want it to be haunted and uncanny."
3. **sophisticated defacement is welcome.** lyric edits are checked against
   the timings for physical feasibility (could this text have been sung in
   the time available?) and the criteria are not disclosed. a defacement
   that scans, lands on the stresses, and fits the sung durations is fine —
   oz is "fine with sophisticated and nuanced defacement ngl." the gate
   protects singability, not truth.
4. **stems are not hosted.** hosting lyrics and a midi representation is a
   different legal beast than hosting stems — still a beast (composition /
   publishing side), but no master recording is distributed. stems are an
   ephemeral processing step or a private local cache, never the product,
   never in git.
5. **separate stems first, before the timing pass.** timing and pitch are
   measured on the isolated vocal stem, not the full mix.

## the layers (data model sketch)

a song record holds representations, each with provenance and confidence:

- **identity** — title, artist, billboard chart history (peak, weeks, years),
  source identifiers. chart metadata is the corpus spine, not the corpus.
- **source audio** — private, local, outside git. acquisition route tbd.
- **stems** — demucs separation (vocals / drums / bass / other at minimum).
  private cache; regenerable; not hosted.
- **lyrics** — canonical text plus variants, versioned. sourced from a third
  party (genius or similar) when available, otherwise transcribed. every
  version keeps provenance; sophisticated defacements coexist with the
  canonical text instead of overwriting it.
- **timing** — word onsets/offsets from the vocal stem, with syllable and
  ideally phoneme timing as the real target: word timing alone will smear a
  sung tts render. confidence per unit.
- **pitch contour** — f0 track of the sung vocal, note segmentation, and the
  expressive features that carry the haunting: slides/scoops into notes,
  fall-offs, vibrato onset and shape, breaths. confidence per segment.
- **midi skeleton** — a midi representation of the song with the vocal track
  stripped. found midi if a good one exists, audio-to-midi transcription if
  not. includes an alignment map onto the recording's timeline, because a
  found midi is usually a different arrangement (tempo map, repeats, a fan's
  approximation) and marrying it to the recording is a first-class problem,
  not plumbing.
- **harmony / structure** — key, chord progression, beat grid, downbeats,
  section and phrase boundaries. stems + lyrics get remixes; this layer is
  what gets mashups that don't sound like two radios.
- **render recipes** — patch assignments with the llm's rationale, haunted
  dial settings (below), seeds, engine versions. a render is reproducible
  from its recipe plus the layers.

## pipeline

1. **acquire** — song audio into the private store.
2. **separate** — demucs stems. first, before any timing work (decision 5).
3. **measure the vocal** — timing and pitch contour off the vocal stem.
4. **lyrics** — fetch from a third party if available, else transcribe;
   align text to the measured timing.
5. **midi** — find a midi version or transcribe one; strip the vocal track;
   align to the recording timeline.
6. **harmony/structure** — key, chords, beats, phrases.
7. **store the representation** — layers above; audio and stems stay private
   and outside git.
8. **render** — gm instruments play the skeleton, formant tts sings the
   lyrics on the original timing and pitch contour.

## the haunted dial

the aesthetic core, and a parameter rather than a binary:

- one end: pitch snapped to note centers, timing quantized — robot karaoke.
- the other end: full contour preserved — slides, vibrato shape, rushed and
  dragged phrasing, breaths — a fake voice possessed by a performance it
  could never have given.
- the work is separating intentional gesture from measurement error
  (pitch-tracker noise, demucs bleed). preserve the expression, discard the
  artifact. where the dial sits by default is an ear decision, made on real
  renders, not in this document.

## instruments

- a bank of digital instruments implementing the gm standard, or single
  instruments associated with single midi patches. a curated subset worth
  hearing beats 128 patches of obligation; building the full bank is its own
  project and not a v0 requirement.
- patch selection by llm, with the known catch: the llm can't hear. v0 can
  run on patch names, genre/era tags, and timbral descriptors; an audition
  loop (render, analyze, revise) is the upgrade path.
- founding palette: the original roland rule — instruments named
  letters-dash-numbers (tb-303, tr-808, sh-101, d-50, vp-330, re-201) — as a
  preset constraint the engine can be asked to obey. whether juno-106 /
  jupiter-8 count (letter-group length cap) is still undecided.
- amendment 2026-12-13 ~17:08 cst (oz): the palette also gets a place to
  live — a simple rebirth-like rack environment with more roland
  instruments available, inside which the roland in the deep cover is
  orchestrated. sub-spec: `RACK-SPEC.md` in this repo.

## the lyric gate

- anyone with access can edit lyrics; submissions are silently checked
  against the measured timings for feasibility — syllable count, stress
  pattern, duration per word — and infeasible edits are rejected without
  disclosing the criteria.
- known limits, accepted: meter-fitting defacement passes (by design,
  decision 3); legitimate oddities (live ad-libs, mumbled lines, crammed
  syllables) may be rejected; every rejection is an oracle query and the
  boundary can be probed. the boundary is a real physical constraint, not a
  password, so probing it is fine.
- version history is mandatory, so canonical text and variants coexist.

## rights posture

private-first (decision 1) is the load-bearing wall. no hosted stems, no
public lyric browser, no public renders in v0. lyrics + midi still implicate
the composition; that beast sleeps while the thing is private and wakes up
the moment anything is published, at which point this section gets rewritten
before the publish button does. data (audio, stems, lyrics corpus, database)
lives outside git; the repo is code-first and public per standing rule.

## smallest honest proof

one song, end to end: rolling in the deep, since she started this.

- stems → vocal timing + pitch → lyrics aligned → midi skeleton aligned →
  llm-chosen gm patches → formant vocal on the contour, haunted dial
  somewhere past halfway.
- success = recognizable, singable, and haunted in the right way; render
  reproducible from its recipe. if the one render isn't horrible in the
  right way, a billboard-scale corpus is expensive procrastination with good
  metadata, and we stop and rethink before ingesting anything.
- second song, when the first works: creep, for the mashup test — adele's
  skeleton, thom's lines, the thesis exchange the typo was born from.
- corpus expansion (billboard years, depth per year) is decided only after
  the proof, with acquisition route and compute cost measured, not guessed.

## non-goals for v0

- public hosting of anything: stems, lyrics, renders, the browser.
- full billboard ingest before the one-song proof.
- building all 128 gm instruments.
- real-time performance. renders are renders.
- replacing audio ransom note. sibling, not successor: ransom note splices
  real voices; this re-performs with fake ones.

## open questions

- willow talk: exact engine/voice to emulate or use, and its pitch/timing
  control surface. (oz named it; specifics tbd.)
- midi: found-midi sources and licensing posture for private use, alignment
  method, and how bad audio-to-midi transcription is allowed to be before a
  song is skipped.
- pitch tracking and phoneme alignment tool choices, measured on the adele
  vocal stem rather than argued in the abstract.
- gm bank: existing soundfonts vs built instruments vs the roland palette
  as actual synth models.
- llm patch selection: descriptors first, audition loop when.
- corpus scope: which billboard years, how deep per year, acquisition route.
- where renders live and who (if anyone) besides oz ever hears them.

## engineering rules that apply from birth

per standing practice: git from the start with granular commits; public repo
under ozmos343, code-first, data ingested afterwards and kept outside git;
tests live in the repo and new work ships with them; documentation is
first-class; mobile interface early if/when a ui exists; preview-first
deployment through the deployment driver if/when anything deploys. none of
that is authorized by this seed beyond the repo itself — implementation
starts when oz says go, on the one-song proof.
