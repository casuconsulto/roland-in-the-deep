# the expanded rebirth rack — spec v0

*a simple rebirth-like rack environment, stocked with more roland
instruments than rebirth ever had, built so the roland in the deep cover
can be orchestrated inside it — visibly, playably, under the rule.*

seeded 2026-12-13 ~17:09 cst, on oz's tap: "spec the expanded rebirth
rack." this document is a sub-spec of roland in the deep (`SPEC.md` in
this repo); where the two disagree, this one governs the rack and the
parent governs the engine.

## provenance

- 2026-12-12: oz's typo "roland in the deep" produced the sibling idea —
  a cover of rolling in the deep made only with roland instruments whose
  names consist of a group of letters, a dash, and a group of numbers.
  boss pedals match the pattern but don't say roland, so they're out.
- 2026-12-13 ~02:48 cst: the typo grew into the parent project, the
  private nightmare-fuel remix engine. the roland rule survived inside it
  as a founding instrument palette.
- 2026-12-13 ~17:08 cst, oz, verbatim: "as an aside, for roland in the
  deep, i thought it would be funny if we reimplemented a simple version
  of rebirth but with more of the roland instruments available then
  orchestrate the roland in the deep cover inside of that environment"

the joke, stated plainly so the build doesn't lose it: an mp3 can *claim*
it only used roland gear. a rack *shows* it. the constraint becomes a
physical object you can watch light up section by section, and poke.

## decisions already made (oz)

1. **simple rebirth, expanded roster.** reimplement a simple version of
   rebirth — the rack-of-units, pattern-sequencer environment — but with
   more of the roland instruments available than rebirth's two tb-303s,
   tr-808, and tr-909.
2. **the cover lives inside the environment.** the roland in the deep
   arrangement is orchestrated in the rack, not rendered elsewhere and
   played back through it as a costume.
3. **the naming rule** (2026-12-12): roland instruments whose names are
   letters-dash-numbers. boss is out — right shape, wrong name on the box.

everything below this section is tacitus's proposal unless marked
otherwise. proposals are defaults to build against, not decisions oz has
ratified; underspecified edges get answered by building and iterating,
and this spec gets amended as the build teaches.

## the eligibility rule, formalized (proposal)

a unit may enter the rack only if all of these hold:

- **manufacturer is roland.** the name on the box says roland. (boss:
  out, per oz. this also excludes every other maker's letters-dash-numbers
  gear, however charming.)
- **model name matches `^[a-z]{1,3}-[0-9]+[a-z]?$`** — one to three
  letters, a dash, digits, optional single letter suffix. tb-303 ✓,
  tr-808 ✓, sh-101 ✓, d-50 ✓, vp-330 ✓, re-201 ✓, jx-3p ✓, mc-202 ✓.
  juno-106 and jupiter-8 fail the letter cap and stay out unless oz
  rules otherwise — that question was raised 2026-12-12 and is still
  open; the cap is the conservative reading, so the build uses it.
- **no arbitrary-audio smuggling.** a sampler satisfies the naming rule
  while letting you load literally any sound on earth (sp-404, looking
  at you). that is technically-legal cheating, which is what the rule
  exists to prevent. samplers are out even when their names qualify.
  fixed internal pcm partials inside a synth voice (the d-50's attack
  transients) are part of that instrument's voice and are fine; user
  samples are not.
- **the vocal exception, narrowly drawn.** the vp-330 is a vocoder: it
  needs a modulator signal. that modulator is a *performance input*, not
  a sampled instrument, and it must be the parent engine's generated
  voice (formant/tts re-performance on measured timing and pitch), never
  the original vocal stem. adele does not sing in this rack; a robot
  choir wearing her phrasing does.
- **effects qualify.** the re-201 is not an instrument that originates
  notes, but it is roland, letters-dash-numbers, and half the sound of
  everything it touches. effect units are rack citizens.

the rule is enforced in code, not just in this document: the unit
registry carries manufacturer and model per unit, and a validator test
rejects any registered unit that fails the rule. adding a unit that
breaks the rule should fail the test suite, loudly, like a bouncer who
has seen this trick before.

## the roster (proposal)

founding rack, top to bottom. each unit is a *caricature voice* — the
recognizable gesture of the instrument, synthesized live — not a circuit
model. nobody's ear is being fooled into thinking a real 303 is in the
room; everybody's ear should know instantly which box is playing.

| unit | kind | role in the cover |
|---|---|---|
| tr-808 | drum | verse stomps, claps, huge empty-room kick |
| tr-909 | drum | chorus drive; the song stops brooding and starts accusing |
| tb-303 (a) | mono seq | the piano riff as a muted bass ostinato; filter opens as the vocal gets angrier |
| tb-303 (b) | mono seq | answering line, octave stabs, counter-riff |
| sh-101 | mono seq | sub reinforcement, portamento cries between phrases |
| d-50 | poly | glassy pads, breathy choir-ish layers, pseudo-piano of legally distinct dignity |
| vp-330 | vocoder/choir | the vocal itself: generated voice as modulator, chord carrier underneath |
| re-201 | effect | space-echo throws on vocal tails; bridge feedback eating the room |
| tr-606 | drum | nervous hats, ghost percussion (first bench unit; cut if the rack gets crowded) |

bench, for later units once the registry proves itself: mc-202 (second
sequenced mono with its own accent logic), sh-2 (fat mono), jx-3p
(chorused poly), cr-78 (preset-rhythm antique, comedy value high),
svc-350 (vocoder alternate). the registry is data-driven precisely so
adding a bench unit is a voice function plus a registry entry, not a
ui rewrite.

two tb-303s are not roster padding: rebirth had two, the riff wants a
call and an answer, and the rack should feel like rebirth's bigger
sibling, not a stranger wearing its jacket.

## what "simple rebirth" means here (proposal)

rebirth's essence, kept:

- a vertical rack of hardware-looking units, each with its own faceplate,
  knobs, and step row. you scroll the rack; the transport stays put.
- pattern-based sequencing: each unit owns patterns; a song is a chain
  of patterns per unit across sections.
- tweak while it plays. knobs are live, pattern switches land on the bar,
  mutes are performance gestures.
- the whole thing is one self-contained environment with a save format,
  not a plugin host.

rebirth's essence, deliberately not kept:

- no attempt at sample-accurate emulation of any unit (see caricature
  voices, above).
- no proprietary file format nostalgia. projects are json, readable,
  diffable, hand-editable in a pinch.
- no cd-rom-era install ritual, however funny. it opens in a browser.

and the line that keeps this from becoming a daw: **no piano roll, no
audio tracks, no arbitrary plugins, no timeline editing.** if a musical
idea can't be expressed as patterns, sections, knob positions, and
automation lanes inside eligible units, it doesn't belong in the rack.
the constraint is the instrument.

## sequencer model (proposal)

- **transport:** bpm (the cover sits at the measured 105.0), swing,
  play/stop, section loop, master volume. lookahead scheduling against
  the webaudio clock; step timing is pure logic, unit-tested without
  audio.
- **steps:** 16 per bar. pattern lengths 16/32/64 steps per unit,
  independent per unit — a 64-step 303 line over a 16-step 808 pattern
  is where the hypnosis lives.
- **sections:** verse / pre-chorus / chorus / bridge / outro, each a
  named bundle of one pattern choice per unit plus mixer state, chained
  with repeat counts. the chain is the song form; there is no other
  timeline.
- **per-kind step data:**
  - drums: on/off + accent per voice per step.
  - mono seq (303/101): note, gate, accent, slide per step. slide is
    non-negotiable — a 303 line without slides is a doorbell.
  - poly (d-50): chord steps — root + chord type, or explicit note set,
    with gate length.
  - vocoder (vp-330): carrier chord steps, plus the phrase lane (below).
  - effect (re-201): no steps; parameter automation only.
- **automation:** per-pattern parameter lanes — step values or
  breakpoints, per unit, over that unit's typed parameter schema (stable
  parameter ids, ranges, defaults; same discipline as the trackist
  automatable-instruments work). knob tweaks during playback can be
  recorded into the current pattern's lane. the 303 filter opening
  across the pre-chorus is arrangement, and it lives in the pattern,
  not in a post-hoc mix move.
- **live behavior:** pattern/section switches quantize to the next bar;
  mutes/solos are immediate; knob moves are immediate and optionally
  recorded. nothing the user does mid-bar should glitch the scheduler.

## the vocal lane (proposal)

the vp-330 unit carries a phrase lane fed by the parent engine's
representation of the song: word timing, pitch contour, lyric text
(private data, loaded locally, never in git — parent spec's rights
posture applies unchanged).

- modulator: the generated voice render (the flite-tts-per-word path
  that won the intelligibility fight, stretch cap and all), or the
  formant synth for maximum haunting. selectable per section, because
  verse-haunted / chorus-intelligible is a real arrangement choice.
- carrier: chord steps on the vp-330 following the harmony (the proof
  measured the chorus as cm–bb–ab–ab; the rack arrangement works from
  the representation, not from memory).
- the haunted dial from the parent spec survives as a vp-330 knob:
  contour fidelity vs note-center snapping, per section.

if the vocal lane proves too coupled for slice 1, the rack ships first
with the vp-330 as a plain choir/pad unit and the phrase lane lands in
its own slice. the rack must be fun with the vocal muted; the vocal is
the crown, not the load-bearing wall.

## the arrangement, staged (proposal)

so the build has a target that isn't abstract:

- **verse:** nearly empty. 303(a) ticking muted, 808 clap and stomp in
  a void, vp-330 voice dry and close. space is the arrangement.
- **pre-chorus:** sh-101 starts needling, 303 filter lane opens,
  606 hats creep in, re-201 throws lengthen.
- **chorus:** 909 arrives, d-50 pads bloom, vp-330 full stack, both
  303s arguing. the rack visibly lights up — this is the screenshot.
- **bridge:** strip to voice + re-201 feedback + a single 808 heartbeat.
  the emptiest the rack gets, on purpose.
- **final chorus:** everything, automation lanes at their most open,
  then a hard stop rather than a fade. the song ends like a door.

## architecture (proposal)

- **one web page, vanilla js + webaudio.** no framework tax for a rack
  of knobs. runs anywhere a browser runs; phone-usable from the start
  (standing rule: usable mobile interface early, not as a retrofit).
- **unit registry:** declarative entries — id, manufacturer, model, kind,
  parameter schema, voice factory, faceplate theme tokens. ui renders
  from the registry; the eligibility validator tests the registry.
- **voices:** small synth functions per unit (oscillator/noise/filter/
  envelope recipes), created per note, garbage-collected by the audio
  graph. caricature, not emulation: each voice is maybe 30–80 lines and
  proud of it.
- **scheduler:** lookahead loop over the webaudio clock resolving
  section → pattern → step → events; pure resolution logic separated
  from audio so it can be tested headlessly.
- **offline render:** the same graph-builder against
  `offlineaudiocontext`, so wav export is the same performance, not a
  second implementation that drifts. export is how a rack performance
  becomes a file oz can keep.
- **project format:** json — transport, sections, patterns, automation,
  mixer, unit parameters, seeds. import/export as a file; autosave to
  indexeddb. the cover's project file references private vocal data by
  local path/id and is itself kept out of git if it embeds lyric text;
  the repo ships the engine plus an original demo groove, not the cover.
- **reuse, honestly assessed:** trackist's synth lab has drum/subtractive/
  additive/fm engines that currently bake wav samples; voices here need
  to be live and parameter-driven. borrow recipes and lessons, not code
  that assumes baking. if a shared live-voice core emerges, it can be
  extracted later for both.

## slices

per standing rule, a spec is the beginning of the project, not a
permission slip to ask again. slices in order; each lands with tests;
granular commits; preview-first if/when it deploys as a site (middleware
pattern, switch defaulting to dev, per standing rules — deployment is a
later slice, not slice 1).

1. **rack skeleton + rebirth core.** transport, scheduler, section
   chain, mixer, registry + eligibility validator, and four units:
   tr-808, tr-909, tb-303 ×2. an original demo groove (not the cover)
   proves patterns, slides, accents, automation lanes, bar-quantized
   switching. success: it grooves, on desktop and phone, and tweaking
   the 303 filter while it plays feels like the toy it is.
2. **the expanded roster.** sh-101, d-50, vp-330 (choir mode), re-201
   send effect, tr-606 if it earns its faceplate. automation recording
   from live knob moves. success: the full founding rack plays the demo
   arrangement's section dynamics — verse void to chorus stack — with
   the vocal still muted.
3. **the cover, orchestrated.** private project file: sections mapped
   to the song form, patterns written against the representation's
   harmony/structure, vp-330 phrase lane fed by the generated voice,
   haunted dial per section. success: oz's ear says the rack version
   is funnier and/or more haunted than the proof render, or says
   exactly why not, in terms the next iteration can use.
4. **export + polish + (maybe) a home.** wav export via offline render,
   project import/export, faceplate/material pass so units feel
   different from each other and not like one skin in nine colors,
   keyboard control, and — only if oz wants it public-facing — driver
   deployment to a preview subdomain with the switch on dev. the cover
   itself stays private per the parent spec; a public rack would ship
   with the demo groove, not adele.

## non-goals

- faithful emulation of any unit, at any slice. caricature is the spec.
- a daw: no piano roll, audio tracks, plugin hosting, or timeline.
- samplers and user samples, per the eligibility rule.
- the original vocal stem anywhere near the rack.
- public release of the cover arrangement or its project file.
- replacing trackist, euthymia, or poop-structures. this is a rack toy
  with one song to perform; its siblings have their own ambitions.
- using roland's or propellerhead's branding, logos, or trade dress.
  model names are nominative reference; faceplates evoke, they do not
  counterfeit. "rebirth" in this document names the inspiration, not
  the product; a public name is an open question below.

## open questions

- juno-106 / jupiter-8: does the letter group cap at three, or does
  "juno" count as a name rather than a letter group? (open since
  2026-12-12; build assumes cap, roster above needs neither.)
- public name, if it ever goes public. working title is "the rack";
  the repo keeps it under roland-in-the-deep until it earns its own.
- does the rack stay a room inside this repo, or graduate to its own
  repo/project once slice 2 lands? (standing rule: every project gets
  a repo; whether this is a project or a room is oz's call.)
- vocal modulator default: tts-intelligible, formant-haunted, or
  per-section split as proposed? ear decision, on real renders.
- midi in/out: driving the rack from trackist, or exporting patterns as
  midi for the parent engine's skeleton layer. tempting, unscheduled.
- how far the faceplates go: material-different units (per the themes
  work) vs clean labeled panels. fun-per-hour favors clean first.

## engineering rules that apply from birth

git from the start, granular commits at every substantial feature;
public repo, code-first, private data (audio, lyrics, the cover project
file) outside git; tests in-repo and shipped with the work — scheduler
resolution, eligibility validator, project round-trip, parameter schema
sanity at minimum; documentation first-class, this spec amended as the
build teaches; mobile interface early; preview-first deployment through
the driver with token-verified success if/when it deploys, switch flips
to prod are oz's call. proof levels labeled honestly: headless tests
are not an ear check, and the ear check is oz's.

## slice 1 build notes (2026-12-13, landed same day)

built as specced: transport, lookahead scheduler, section chain, mixer,
registry + eligibility validator, tr-808 / tr-909 / tb-303 ×2, original
demo groove (void → stack → void → stack, 118bpm, a minor), json
import/export + indexeddb autosave. decisions the build made where the
spec was underspecified:

- **chain entries are separate from sections.** a section is a named
  bundle; the chain is ordered `{sectionId, repeats}` entries, so the
  same section can return later in the form (void comes back) without
  duplicating it.
- **pattern phase runs across repeats.** a unit's pattern step is
  `stepInEntry % pattern.length`, so a 64-step line over a 2-bar section
  cycles through repeats instead of truncating — the hypnosis clause,
  made literal.
- **automation lanes are breakpoints, not per-step values.** a lane value
  holds from its step until the next breakpoint; steps before the first
  breakpoint (or with no lane) leave the knob in charge. lane editing is
  drag-bars per step, alt-tap clears a breakpoint.
- **editing vs assignment are separate gestures.** pattern buttons choose
  what you edit; "use in <section>" assigns it to the current section,
  bar-quantized while playing. section jumps likewise land on the bar.
- **slide semantics:** a slide step portamentos from the previous gated
  step with no envelope retrigger and the gate held through it; a slide
  flag after a rest is just a note. gate length is computed in the pure
  core (`gateSteps`), so it is tested headlessly.
- **proof level:** 19/19 node tests; headless chromium load + play +
  bar-quantized jump + phone-width screenshot, zero console errors;
  offline-render measurement: stack rms ≈ 2× void rms. none of that is
  an ear check — whether it grooves is oz's verdict, still owed.
