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
4. **circuit emulation, eventually, if possible** (oz, 2026-12-13
   ~17:20 cst, verbatim in substance: "i eventually want to do circuit
   emulation if possible"). caricature voices are the starting point,
   not the destination. this supersedes this spec's original
   caricature-forever framing, which was tacitus's proposal, never oz's
   decision. "eventually" and "if possible" are load-bearing: it does
   not block the roster, the cover, or shipping the toy, and feasibility
   is per-unit, established by measurement, not declared by enthusiasm.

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

founding rack, top to bottom. each unit starts as a *caricature voice*
— the recognizable gesture of the instrument, synthesized live — and
climbs the fidelity ladder below as far as feasibility and ears justify
(decision 4). at caricature level nobody's ear is fooled into thinking
a real 303 is in the room; everybody's ear should know instantly which
box is playing. that stays the floor, not the ceiling.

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

- no sample-accurate emulation *as the price of admission*. rebirth
  shipped finished; this rack ships playable and gets more faithful
  unit by unit (decision 4, fidelity ladder below).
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
  graph. caricature first: each voice is maybe 30–80 lines and proud of
  it. the voice interface must not paint us into a corner, though —
  circuit-level models are stateful dsp, not per-note node recipes, so
  the registry's voice factory is allowed to return a stateful engine
  (audioworklet, wasm if it earns it) behind the same parameter schema.
  a project file must survive a voice upgrade unchanged: same knobs,
  same patterns, better physics. voice engine + version are recorded
  in the project so a render is reproducible.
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

## the fidelity ladder (decision 4, elaborated as proposal)

"circuit emulation if possible" decomposes per unit, because the roster
is not one kind of machine:

- **level 0 — caricature.** oscillator/noise/filter/envelope recipes
  that capture the gesture. where every unit starts; stays available
  forever as the low-cpu mode and the a/b reference.
- **level 1 — behavioral.** the measured behavior of the circuit,
  modeled as dsp: the 303's diode-ladder filter as a nonlinear ladder
  with the right resonance/bass-loss interaction, accent that bumps
  filter env and vca together the way the accent circuit does, slide
  time constants, 808 bridged-t drum resonators with their decay
  shapes, 909's sampled-hat-meets-analog-body split handled honestly.
  no component-level simulation, but every knob interacts the way the
  real knob interacts.
- **level 2 — circuit-level.** nodal/wave-digital models derived from
  the published schematics and service manuals: component values in,
  behavior out, including the quirks nobody designed (filter bleed,
  envelope overshoot, supply-rail sag under accent load). oversampled
  where aliasing would lie about the circuit. this is the "if
  possible" tier: possible means it runs on oz's phone at rack scale,
  not just in an offline render.

per-unit honesty about what emulation even means:

- **tb-303 / sh-101 / tr-808 / tr-909 / tr-606 / vp-330:** analog
  circuits; the ladder applies as written. the 303 filter is the
  flagship — it is the single most identity-bearing circuit in the
  rack, and the accent/slide/filter interaction is the instrument.
- **d-50:** digital la synthesis. circuit emulation is the wrong frame;
  the equivalent fidelity move is reimplementing the algorithm
  (pcm attack partial + synthesized sustain, tvf/tva structure) with
  our own partials. roland's pcm rom content does not get copied —
  that is the sampler rule wearing a lab coat.
- **re-201:** electromechanical. the fidelity move is physical
  modeling — tape saturation, head spacing, motor wow/flutter, splice
  and wear — not circuit simulation of its (comparatively plain)
  electronics.

rules of the climb:

- **ears and measurements gate promotion.** a level-up ships when it
  beats the level below in a/b listening and, where reference
  recordings or published measurements exist, measures closer. "more
  simulated" is not automatically "more right" — a wrong component
  value faithfully simulated is still wrong.
- **schematics are facts; roms and samples are not ours.** derive from
  published service documentation and measured behavior. check licenses
  before borrowing any existing model's code — the open-source 303
  world is substantially gpl, and this repo is public; clean-room from
  schematics is the default.
- **cpu is a design constraint, not an afterthought.** quality tiers
  (caricature / behavioral / circuit) selectable per unit, so the rack
  degrades gracefully on a phone instead of dropping audio. offline
  export can always afford the top tier.
- **no unit blocks another.** the ladder is climbed one unit at a
  time, in identity order (303 filter first), whenever it is climbed.
  the cover does not wait for level 2.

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
   slice order amended by oz 2026-12-13 ~17:59 cst: "do slice 4
   first, then slice 3." export/polish/skeuomorphism before the cover;
   the cover waits for a report/poke between them.

3. **the cover, orchestrated.** private project file: sections mapped
   to the song form, patterns written against the representation's
   harmony/structure, vp-330 phrase lane fed by the generated voice,
   haunted dial per section. success: oz's ear says the rack version
   is funnier and/or more haunted than the proof render, or says
   exactly why not, in terms the next iteration can use.
4. **export + polish + (maybe) a home.** wav export via offline render,
   project import/export, faceplate/material pass so units feel
   different from each other and not like one skin in nine colors,
   keyboard control, and driver deployment to a preview subdomain with
   the switch on dev (oz asked for slice 1 on preview 2026-12-13, so
   the home may arrive early; the cover itself stays private per the
   parent spec — a public rack ships with the demo groove, not adele).
5. **the fidelity ladder.** behavioral models first, circuit-level
   where feasible (decision 4): 303 diode-ladder + accent circuit as
   the flagship, then 808/909 drum voices, sh-101 filter, vp-330
   filterbank; d-50 algorithm reimplementation and re-201 physical
   model on their own terms. per-unit quality tiers, a/b against the
   caricature, promotion gated by ears + measurement. open-ended by
   design — this slice is a direction, not a deadline.

## non-goals

- emulation as a blocker: no unit, slice, or the cover waits on
  circuit fidelity (decision 4 says eventually/if possible, and means
  it). equally, no pretending caricature is the destination anymore.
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

## slice 2 build notes (2026-12-13, landed same day)

oz's instructions that day, in order: slice 1 on preview to poke
(phone and laptop — "make sure it has both phone and mobile modes",
read as phone mode + laptop/desktop mode), then build slice 2.
both done; canonical switch on development, prod flip is oz's call.

- **two layout modes, css-only switch.** phone (<=640px): single
  column, >=44px touch targets, safe-area insets, sticky transport,
  ios audio unlock on the play gesture. laptop (>=1100px): two-column
  rack using the width, hover affordances, mouse precision. resize
  never restarts playback or loses edits — it is the same dom.
- **full founding roster landed**, tr-606 included (it earned its
  faceplate: cheap voices, no crowding at either width). sh-101
  (sub osc, pwm periodic wave, glide knob), d-50 (la caricature:
  synthesized attack partial, tvf/tva, three presets, no rom),
  vp-330 choir mode (formant vowel filters + ensemble chorus;
  phrase lane still slice 3), re-201 as a send effect (saturating
  feedback delay, wow/flutter, generated-ir spring; per-strip echo
  send in the mixer, post-fader).
- **chord steps are root + type**, not explicit note sets: one tap
  cycles type, root/octave buttons move it — phone editing decided
  it, and the harmony layer thinks in roots/qualities anyway.
  gate length per step (1/2/4/8/16).
- **fx patterns are automation presets.** the re-201 has no steps;
  its patterns carry lanes (feedback/delay-time throws per section).
- **automation recording**: arm "rec auto" in the transport, knob
  moves write breakpoints into the pattern actually playing at the
  step sounding now. pure helper in core, tested.
- **demo** gained a needle section (void -> needle -> stack):
  606 nerves + 101 needling + d-50/vp-330 first breath, then the
  stack bloom. offline-render rms: void 0.12, needle 0.24,
  stack 0.29 — dynamics real, peaks ~2.0 pre-compressor (the live
  chain compresses). slice 1 project json still loads; new units
  default in silent, reset demo for the full groove.
- **proof level:** 26/26 node tests; headless chromium at 390px
  and 1440px, zero console errors, zero horizontal overflow both,
  play + bar-quantized section jump both. preview token observed
  live through the driver; canonical serves development with the
  pill via the ssr router (x-served-from verified both modes).
  none of that is an ear check — oz's phone + laptop poke is owed.

## fix pass + slice 4 build notes (2026-12-13, landed same day)

oz poked slice 2 and reported two things; then ruled slice 4 before
slice 3. in order:

- **stop means silence.** root cause of the feedback-after-stop was
  triple: the re-201's `allNotesOff` was a deliberate no-op ("tails
  ring out"), the tanh saturation inside the feedback loop had
  small-signal slope 1.6 so demo feedback 0.78 was loop gain 1.25 (a
  self-sustaining limit cycle), and the 256-point waveshaper curve
  injected a dc offset every pass (input 0 maps between two samples).
  fixes: saturation slope normalized to 1, odd-length curves with an
  exact zero center, feedback capped at 0.85, demo lanes tamed to
  <=0.68, stop flushes the re-201 (input cut, delay/spring graph
  rebuilt empty, params preserved, resume on play), master ramps down
  ~60ms so lookahead notes land in silence. measured headless, both
  widths: stack rms ~0.39 -> 0.00000 at +300ms after stop; restart
  echo works at full level; blank project measures ~0.00006.
- **blank/demo project actions.** "new empty project" (defaults,
  empty patterns, zero sends, one section, simple chain — genuinely
  blank, tested no active steps anywhere) and "restore demo" (the
  shipped groove exactly, deterministic). both confirm before
  overwriting a non-pristine autosave, with export-json named as the
  escape hatch. canonical host resolved itself meanwhile: dns was
  correct all along, vercel cert/domain verification lagged ~25
  minutes, then canonical served 200 on the development switch.
- **slice 4: wav export.** offline render of the full chain through
  the same voices/events graph, 3s echo tail, 16-bit pcm stereo,
  filename from project name, elapsed-time progress (suspend
  checkpoints stall in some contexts; honesty over fake percent).
  poly voices were restructured to shared per-chord filters after
  profiling showed per-note filter banks made renders crawl
  (vp-330 8s excerpt: 31s -> 5s headless).
- **slice 4: skeuomorphic faceplates** (oz: "man i wish the things
  were skeuomorphic"). era-evoking materials, css only, no logos or
  trade dress: 808 silver with orange/red/yellow step groups, 909
  grey with red glow, 303 small silver silkscreen, sh-101 grey/red,
  d-50 black glass + green lcd (preset/section), vp-330 wood cheeks,
  re-201 tolex + metal corners + reels that spin while playing
  (prefers-reduced-motion respected), 606 silver sibling. screws,
  knob shadows/pointers, led bloom. touch targets, contrast, and
  step readability guarded at 390px; zero overflow both widths.
- **slice 4: keyboard + chain editor + project name.** space
  play/stop, [ ] section jump, l loop, r rec auto, 1-9 mute,
  shift+1-9 solo (never while typing, never with modifiers).
  sections/chain editor: add/remove/reorder chain entries, repeats,
  rename sections, bars, add section — structural edits queue to the
  next bar while playing. project rename in the transport; blank /
  demo / json / wav actions grouped.
- **proof level:** node tests and headless measurements in the build
  report; screenshots eyeballed at both widths. ear/phone/laptop
  verdict still oz's. slice 3 (the cover) is next and not started.

## tactile pass build notes (2026-12-13, oz feedback same evening)

oz poked slice 4: "is there a way to add new sections? also the
interface works but like... it feels like im using a web app. not like
im interacting with synthesizers. lol" — both treated as defects:
discoverability failure and interaction-model failure, not user failure.

- **add section is unmissable**: "+ section" and "duplicate section"
  hardware buttons live in the chain strip itself, not the editor
  panel. both append to the chain end (safe mid-playback, nothing
  scheduled moves), become the edit target, autosave round-trips.
  duplicate copies bars + pattern assignments (`duplicateSection`,
  tested).
- **controls became hardware**: every continuous control is a rotary
  knob — drag vertically or horizontally, wheel, shift = fine,
  double-click/tap resets to default, value readout on the faceplate
  while turning. mixer gain/pan/echo-send and transport swing/master
  are mini knobs; bpm is a stepper with an lcd readout. zero native
  range sliders and zero selects remain anywhere: pattern length is a
  button bank, automation/chain section pickers cycle, repeats/bars
  are steppers.
- **steps press and paint**: press travel, led in the button,
  playhead bloom, drag across drum steps to paint the first cell's
  state, sideways drag paints note/chord gates, `navigator.vibrate`
  2ms on toggle, reduced-motion respected.
- **switches and banks**: mute/solo/loop/rec are chunky illuminated
  switches with throw; transport is a big start/stop; section and
  pattern banks show one lit. file/project actions moved to a
  back-panel strip below the sticky transport — hardware has one,
  faceplates don't.
- **proof level**: node tests 32/32; headless 390+1440 zero
  overflow/console errors, +section while playing (chain 5→6→7,
  playback continued), knob drag 700→8000hz with dblclick reset to
  700, paint-drag and autosave reload verified, screenshots eyeballed.
  whether it now *feels* like synthesizers is oz's hands to judge.
  slice 3 (the cover) still next, still not started.

## one-tap + motorized knobs + perf build notes (2026-12-13, oz feedback)

oz, same evening, three reports: "tapping then tapping again to add a
note on the 303 is super annoying ngl", "if you automate a parameter
it should make the corresponding knob moove" [sic], "the interface
does feel ever so slightly sluggish ngl".

- **one-tap note entry**: the tap-to-select / tap-again-for-gate state
  machine is gone everywhere. mono (tb-303 ×2, sh-101) and chord
  (d-50, vp-330) steps share semantics: single tap toggles the gate
  immediately and selects the step; vertical drag place-then-adjusts
  pitch/root (semitone steps, faceplate readout, audition while
  stopped with audio unlocked, never double-triggering while playing);
  sideways drag paints the first cell's toggled gate state across
  steps (from empty = notes on, from gated = erase). dominant-axis
  lock, 8px tap slop, drag never toggles on release. accent/slide
  stay in the editor strip — selection rides the same tap, so they
  are one tap away, never a prerequisite. long-press-accent was
  considered and skipped: discoverability beats cleverness. pure
  gesture logic in core (`classifyStepGesture`, `pitchFromDrag`,
  `toggleStepGate`, `placeStepPitch`, `paintGateState`), tested.
- **motorized knobs**: during playback every unit-param knob's
  pointer eases toward the same resolved automation value the audio
  uses (`resolvedParams` at the sounding step — single source of
  truth). grabbing a knob wins over automation, audio included,
  until release; then it eases back to the automation target (no
  snap). rec-auto armed: drag writes breakpoints as before. not
  armed: manual value changes, automation resumes control on
  release/next step. stop settles every knob at its manual/base
  value. mixer mini-knobs and transport swing/master have no
  automation lanes in the data model, so nothing to motorize there.
  verified headless both widths: tb-303 cutoff knob rotation delta
  111.2° across the demo stack sweep, settling exactly at the
  manual 700hz / −7.8° after stop.
- **perf pass, profiled first**: synchronous handler costs were the
  honest metric (vm load confounded frame times). before: step tap
  3.4/6.7ms (1440/390, full unit-body rebuild per tap), paint move
  1.9ms (elementFromPoint per move), section chip 10.7ms @390 (all
  9 pattern bars + chain strip rebuilt). fixes: tap/drag repaint one
  cell + editor strip only; paint hit-tests cached rects; pattern
  bars and chain strip class-toggle fast paths; playhead caches
  elements, skips offscreen units (intersectionobserver, reels pause
  offscreen); content-visibility on unit cards; sticky transport
  loses backdrop-filter; transform-only step transitions; outline
  instead of filter for playhead/hover; knob text writes only on
  change; motor updates epsilon-skip dom writes. after: tap
  0.2–0.8ms, paint 0.01–0.07ms, chip 0.9–2.2ms. hardware feel kept;
  the expensive effects got cheaper, not deleted.
- **proof level**: node tests 35/35; headless 390+1440 zero
  overflow/console errors; single tap on empty 303 step gates on
  (a1), tap again off, vertical drag +45px places d2 (+5 semitones,
  gate held), sideways paint gates 3 steps, d-50 one-tap chord on.
  oz's hands remain the feel verdict.

## slice 3 build notes (2026-12-13, oz: "do the roland in the deep thing")

the cover is orchestrated in the rack. privacy posture held exactly:
the cover project file, its embedded generated-voice phrase audio,
and the offline render live only in gitignored local directories —
never committed, never deployed, never in the public bundle. what
shipped publicly is the phrase-lane machinery, tested with synthetic
fixtures only.

- **phrase lane (public machinery)**: a phrase is locally-loaded
  generated-voice audio embedded base64 in the project file, so a
  private project is one file oz loads locally. a section triggers
  one phrase at a step offset (offset into the phrase audio, so a
  long vocal line can be sliced across sections) through the vp-330
  strip — mixer and re-201 send apply. per-section haunted dial:
  dry level falls, formant-bandpassed ghost + ensemble chorus +
  extra echo throw rise; timing never moves (no playback-rate
  tricks, words stay on the grid). modulator is the generated voice
  only, never the original vocal stem. scheduler and offline wav
  export share one `playPhrase`; stop kills active phrases
  (stop=silence holds). vp-330 faceplate panel cycles the edit
  section's phrase, haunted/gain steppers, load-phrase-audio.
- **the arrangement (tacitus's choices, oz's ears to judge)**: the
  representation covers 16 bars at the measured 105.0bpm, harmony
  from its skeleton bars (quality noise smoothed), so the cover is
  four 4-bar sections: void (808 stomp/clap in space, 303a ticking
  muted, vp-330 choir, voice haunted 85%), verse (606 hats creep,
  sh-101 needle sparse, d-50 pad enters, haunted 70%), lift (909
  pulse arrives, 303b starts answering, haunted 55%), stack
  (everything, both 303s arguing, d-50 bloom, re-201 throws,
  haunted 35% — intelligibility rises as the rack fills). automation
  lanes open the 303/sh-101/d-50 filters across sections so the
  knobs visibly perform it (motorized knobs, same evening). known
  limits: chain loops (no hard-stop ending yet), representation
  window is the verse stretch only — no chorus in the source data,
  so no chorus in the rack version until the representation grows.
- **proof level**: node tests 36/36 (phrase normalize/triggers/
  haunted map, synthetic only); headless 390+1440 synthetic phrase
  import → play → phrase triggered → stop, zero console errors/
  overflow; private cover imports and plays locally with the phrase
  triggering in void. whether it is funnier/more haunted than the
  proof render is oz's ear, by design.

## slice 3 v2 build notes (2026-12-13, oz: "this is not rolling in the deep yet")

oz listened to v1 and was right. diagnosis, concretely: the phrase
audio was the chorus-window generated voice, but the arrangement
under it was built from the verse representation's skeleton bars —
whose bass-root detection reads a g pedal — smoothed into a g-minor
groove. so the hook vocal floated over the wrong tonal center, at
85% haunted, with no intro riff, no chorus lift, no song form, and
a looping chain. an homage, not a cover.

v2 fixes recognizability first, privacy unchanged (project, phrase
audio, render all gitignored local files; nothing song-derived in
git or the deployed bundle):

- **form**: intro (2 bars) → verse ×4 sections → pre ×2 → chorus ×2
  → outro, 38 bars at the measured 105bpm, following the
  representation's word-timing timeline section by section.
- **harmony**: c minor throughout, cm–bb–ab–ab per 4-bar section.
  d-50 pseudo-piano plays the signature eighth-note chord-stab riff;
  808 stomp/clap is the heartbeat; 303a bass follows roots, 303b
  answers in the chorus, sh-101 needle, vp-330 choir pads in verse
  becoming choir stabs in chorus, re-201 throws.
- **voice**: three generated-voice phrases (verse / pre / chorus,
  flite tts, stretch cap 2.5x, never the original stem), sliced by
  offset so lines land on the section grid. chorus phrase contains
  all three hook lines plus the tag (23 words in window, verified
  against word timings — no skipped lines). haunted dial: verse
  ~0.45 → pre ~0.3 → chorus 0.15–0.18, so the hook is front and
  intelligible; phrase gain up in chorus.
- **hard ending**: new public machinery — `playOnce` project flag.
  chain is a song form, not a loop: scheduler stops after the last
  step plus tail decay; outro's final bar is a single root hit.
  grooves still loop by default (`playOnce` absent = false).
- v1 project/render kept intact for a/b.
