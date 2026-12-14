// node --test rack/tests/  (from repo root)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainEnded,
  REGISTRY, validateRegistry, eligibilityErrors, isEligible,
  paramSchemaErrors, clampParam, makePattern, resizePattern,
  automationValueAt, chainLayout, resolvePosition, eventsAt, isAudible,
  stepDuration, swingDelay, serializeProject, deserializeProject,
  normalizeProject, chordNotes, recordAutomation, CHORD_TYPES,
  phraseTriggerMap, hauntedToPlayback, createEmptyProject,
} from '../js/core.js';
import { createDemoProject } from '../js/demo.js';

// ---------------------------------------------------------- eligibility

test('the shipped registry passes the eligibility rule', () => {
  assert.deepEqual(validateRegistry(), []);
  assert.equal(REGISTRY.length, 9); // slice 2: full founding roster
});

test('boss is rejected: right shape, wrong name on the box', () => {
  const boss = { id: 'ds1', manufacturer: 'boss', model: 'ds-1', kind: 'effect' };
  assert.equal(isEligible(boss), false);
  assert.match(eligibilityErrors(boss)[0], /not roland/);
});

test('sp-404-style sampler is rejected even though the name qualifies', () => {
  const sp = { id: 'sp404', manufacturer: 'roland', model: 'sp-404', kind: 'sampler' };
  assert.equal(isEligible(sp), false);
  assert.match(eligibilityErrors(sp).join(' '), /sampler/);
  // also when it tries to sneak in wearing a synth kind
  assert.equal(isEligible({ ...sp, kind: 'poly', acceptsUserSamples: true }), false);
});

test('model name rule: letters-dash-numbers, cap of three letters', () => {
  for (const ok of ['tb-303', 'tr-808', 'sh-101', 'd-50', 'vp-330', 're-201', 'jx-3p', 'mc-202'])
    assert.equal(isEligible({ manufacturer: 'roland', model: ok, kind: 'mono' }), true, ok);
  for (const no of ['juno-106', 'jupiter-8', 'tb303', 'tb-303x2', '303', 'tb-'])
    assert.equal(isEligible({ manufacturer: 'roland', model: no, kind: 'mono' }), false, no);
});

// ------------------------------------------------------------- parameters

test('parameter schemas are sane: stable unique ids, defaults in range', () => {
  assert.deepEqual(paramSchemaErrors(), []);
  for (const u of REGISTRY) assert.ok(u.params.length >= 4, u.id);
});

test('clampParam clamps numbers and validates enums', () => {
  assert.equal(clampParam('tb303a', 'cutoff', 99999), 8000);
  assert.equal(clampParam('tb303a', 'cutoff', 1), 80);
  assert.equal(clampParam('tb303a', 'waveform', 'triangle'), 'sawtooth');
  assert.equal(clampParam('tb303a', 'waveform', 'square'), 'square');
});

// --------------------------------------------------------------- patterns

test('pattern lengths 16/32/64, resize preserves steps', () => {
  const pat = makePattern('tb303a', 'p', 16);
  pat.steps[0] = { note: 45, gate: true, accent: true, slide: false };
  const big = resizePattern('tb303a', pat, 64);
  assert.equal(big.steps.length, 64);
  assert.deepEqual(big.steps[0], pat.steps[0]);
  assert.equal(big.steps[63].gate, false);
  const small = resizePattern('tb303a', big, 16);
  assert.deepEqual(small.steps[0], pat.steps[0]);
  assert.throws(() => resizePattern('tb303a', pat, 24), /bad pattern length/);
});

test('drum patterns carry every voice; mono steps carry slide', () => {
  const drums = makePattern('tr808', 'p', 32);
  assert.deepEqual(Object.keys(drums.steps).sort(), ['bd', 'ch', 'cp', 'lt', 'oh', 'sd']);
  assert.equal(drums.steps.bd.length, 32);
  const mono = makePattern('tb303b', 'p', 16);
  assert.deepEqual(Object.keys(mono.steps[0]).sort(), ['accent', 'gate', 'note', 'slide']);
});

test('automation lane: breakpoint holds until the next, null means knob', () => {
  const pat = makePattern('tb303a', 'p', 16);
  pat.automation.cutoff = Array(16).fill(null);
  pat.automation.cutoff[4] = 2000;
  pat.automation.cutoff[12] = 500;
  assert.equal(automationValueAt(pat, 'cutoff', 0), null);
  assert.equal(automationValueAt(pat, 'cutoff', 4), 2000);
  assert.equal(automationValueAt(pat, 'cutoff', 11), 2000);
  assert.equal(automationValueAt(pat, 'cutoff', 15), 500);
  assert.equal(automationValueAt(pat, 'resonance', 8), null);
});

// ------------------------------------------------------- sections / chain

test('chain layout: repeats multiply section bars', () => {
  const p = createDemoProject();
  const { entries, totalSteps } = chainLayout(p);
  assert.equal(entries.length, 5);
  // void 2x2, needle 2x2, stack 2x2, void 2x1, stack 2x2 = 18 bars
  assert.equal(totalSteps, 18 * 16);
  assert.equal(entries[1].startStep, 64);
});

test('resolvePosition wraps, tracks repeats, pattern phase crosses repeats', () => {
  const p = createDemoProject();
  const start = resolvePosition(p, 0);
  assert.equal(start.sectionId, 'void');
  assert.equal(start.stepInBar, 0);
  // second repeat of void: 303a pattern is 32 steps, section is 32 steps,
  // so phase realigns; 303b in stack is 32 over a 32-step section too.
  const rep2 = resolvePosition(p, 32);
  assert.equal(rep2.sectionId, 'void');
  assert.equal(rep2.repeatIndex, 1);
  const stack = resolvePosition(p, 128);
  assert.equal(stack.sectionId, 'stack');
  assert.equal(stack.units.tr909.patternIndex, 1);
  // wrap past the end and negative steps
  assert.equal(resolvePosition(p, 18 * 16).sectionId, 'void');
  assert.equal(resolvePosition(p, -1).sectionId, 'stack');
});

test('independent pattern lengths: 64-step line over 16-step drums', () => {
  const p = createDemoProject();
  p.units.tb303a.patterns[0] = resizePattern('tb303a', p.units.tb303a.patterns[0], 64);
  const at40 = resolvePosition(p, 40); // still in void entry (64 steps)
  assert.equal(at40.units.tb303a.patternStep, 40);
  assert.equal(at40.units.tr808.patternStep, 40 % 16);
});

// ----------------------------------------------------------------- events

test('eventsAt: void is sparse, stack is stacked', () => {
  const p = createDemoProject();
  const count = (from, to) => {
    let n = 0;
    for (let s = from; s < to; s++) n += eventsAt(p, s).events.filter((e) => e.kind !== 'fx').length;
    return n;
  };
  const voidCount = count(0, 32);
  const stackCount = count(128, 160);
  assert.ok(voidCount > 0, 'void still grooves');
  assert.ok(stackCount > voidCount * 2, `stack ${stackCount} should dwarf void ${voidCount}`);
  // the 909 is silent in the void, present in the stack
  for (let s = 0; s < 32; s++)
    assert.ok(!eventsAt(p, s).events.some((e) => e.unitId === 'tr909'));
  assert.ok(eventsAt(p, 128).events.some((e) => e.unitId === 'tr909' && e.voice === 'bd'));
});

test('mono events: slide needs a gated predecessor, gate holds through slides', () => {
  const p = createDemoProject();
  // stack 303a: 'a1! a1 c2 a1 e2~ ...' step 3 gates into step 4 slide
  const at3 = eventsAt(p, 128 + 3).events.find((e) => e.unitId === 'tb303a');
  assert.equal(at3.slide, false);
  assert.equal(at3.gateSteps, 2); // held through the slide step
  const at4 = eventsAt(p, 64 + 4).events.find((e) => e.unitId === 'tb303a');
  assert.equal(at4.slide, true);
  // a slide flag after a rest is just a note
  const q = createDemoProject();
  q.units.tb303a.patterns[0].steps[1] = { note: 50, gate: true, accent: false, slide: true };
  q.units.tb303a.patterns[0].steps[0].gate = false;
  const ev = eventsAt(q, 1).events.find((e) => e.unitId === 'tb303a');
  assert.equal(ev.slide, false);
});

test('automation reaches events: 303 cutoff climbs across the stack bar', () => {
  const p = createDemoProject();
  const cutoffAt = (step) =>
    eventsAt(p, 64 + step).events.find((e) => e.unitId === 'tb303a').params.cutoff;
  assert.equal(cutoffAt(0), 900);
  assert.ok(cutoffAt(8) > cutoffAt(0));
  assert.equal(cutoffAt(12), 3400);
  // void filter stays shut
  const voidCutoff = eventsAt(p, 0).events.find((e) => e.unitId === 'tb303a').params.cutoff;
  assert.ok(voidCutoff < 400);
});

test('mute and solo audibility', () => {
  const p = createDemoProject();
  assert.equal(isAudible(p, 'tr808'), true);
  p.units.tr808.mixer.mute = true;
  assert.equal(isAudible(p, 'tr808'), false);
  p.units.tb303a.mixer.solo = true;
  assert.equal(isAudible(p, 'tr909'), false);
  assert.equal(isAudible(p, 'tb303a'), true);
});

// ----------------------------------------------------------------- timing

test('step duration and swing math', () => {
  assert.equal(stepDuration(120), 0.125);
  assert.equal(swingDelay(0, 0.5, 120), 0); // downbeats never move
  assert.equal(swingDelay(1, 0.5, 120), 0.0625);
  assert.equal(swingDelay(3, 0, 120), 0);
  assert.equal(swingDelay(1, 9, 120), 0.75 * 0.125); // clamped
});

// ----------------------------------------------------------- serialization

test('project json round-trip is lossless', () => {
  const p = createDemoProject();
  const back = deserializeProject(serializeProject(p));
  assert.deepEqual(back, p);
});

test('deserialize rejects junk and repairs out-of-range values', () => {
  assert.throws(() => deserializeProject('{"version":99}'), /version/);
  assert.throws(() => deserializeProject('null'), /not an object/);
  const p = createDemoProject();
  p.bpm = 9999;
  p.units.tb303a.params.cutoff = 10 ** 9;
  p.chain.push({ sectionId: 'nope', repeats: 3 });
  const fixed = normalizeProject(p);
  assert.equal(fixed.bpm, 240);
  assert.equal(fixed.units.tb303a.params.cutoff, 8000);
  assert.ok(!fixed.chain.some((c) => c.sectionId === 'nope'));
});


// ------------------------------------------------------------- slice 2

test('slice 2 roster: every founding unit registered and eligible', () => {
  const ids = REGISTRY.map((u) => u.id);
  for (const id of ['tr606', 'sh101', 'd50', 'vp330', 're201'])
    assert.ok(ids.includes(id), `${id} missing`);
  assert.deepEqual(validateRegistry(), []);
  assert.deepEqual(paramSchemaErrors(), []);
});

test('chord steps resolve root+type to notes', () => {
  assert.deepEqual(chordNotes({ root: 57, chord: 'min7' }), [57, 60, 64, 67]);
  assert.deepEqual(chordNotes({ root: 60, chord: 'maj' }), [60, 64, 67]);
  assert.deepEqual(chordNotes({ root: 50, chord: 'bogus' }), [50, 53, 57, 60]);
  assert.ok(Object.keys(CHORD_TYPES).length >= 8);
});

test('poly and fx events resolve at a step', () => {
  const p = createDemoProject();
  const pat = p.units.d50.patterns[0];
  pat.steps[0] = { root: 57, chord: 'min7', gate: true, accent: true, lengthSteps: 8 };
  const { events } = eventsAt(p, 0);
  const poly = events.find((e) => e.unitId === 'd50');
  assert.deepEqual(poly.notes, [57, 60, 64, 67]);
  assert.equal(poly.gateSteps, 8);
  assert.ok(events.some((e) => e.unitId === 're201' && e.kind === 'fx'));
});

test('fx patterns carry automation, not steps; resize keeps lanes', () => {
  const pat = makePattern('re201', 'throws', 16);
  assert.deepEqual(pat.steps, []);
  pat.automation.feedback = Array(16).fill(null);
  pat.automation.feedback[0] = 0.8;
  const big = resizePattern('re201', pat, 32);
  assert.equal(big.automation.feedback.length, 32);
  assert.equal(big.automation.feedback[0], 0.8);
});

test('automation recording writes clamped breakpoints, refuses enums', () => {
  const p = createDemoProject();
  assert.equal(recordAutomation(p, 'tb303a', 0, 'cutoff', 5, 99999), true);
  assert.equal(p.units.tb303a.patterns[0].automation.cutoff[5], 8000);
  assert.equal(recordAutomation(p, 'tb303a', 0, 'waveform', 5, 'square'), false);
  assert.equal(recordAutomation(p, 'tb303a', 0, 'cutoff', 999, 100), false);
  assert.equal(recordAutomation(p, 'nope', 0, 'cutoff', 0, 100), false);
});

test('mixer send normalizes and defaults to zero', () => {
  const p = createDemoProject();
  assert.ok(p.units.tr808.mixer.send > 0); // demo sends into the echo
  p.units.tb303a.mixer.send = 7;
  assert.equal(normalizeProject(p).units.tb303a.mixer.send, 1);
});

test('slice 1 project json still loads (new units default in)', () => {
  const p = createDemoProject();
  const raw = JSON.parse(serializeProject(p));
  for (const id of ['tr606', 'sh101', 'd50', 'vp330', 're201']) delete raw.units[id];
  const back = deserializeProject(JSON.stringify(raw));
  assert.ok(back.units.d50.patterns.length >= 1);
  assert.equal(back.units.re201.mixer.send, 0);
});

// ------------------------------------------- stop means silence / blank

test('echo loop gain stays below unity at any feedback setting', async () => {
  const { effectiveFeedback, tapeSaturation, MAX_FEEDBACK } = await import('../js/core.js');
  // small-signal slope of the in-loop saturation must not exceed 1,
  // or it multiplies the feedback gain into self-oscillation
  const slope = (tapeSaturation(0.001) - tapeSaturation(-0.001)) / 0.002;
  assert.ok(slope <= 1.001, `saturation slope ${slope}`);
  assert.equal(effectiveFeedback(0.92), MAX_FEEDBACK);
  assert.equal(effectiveFeedback(99), MAX_FEEDBACK);
  assert.ok(effectiveFeedback(99) * slope < 0.86, 'loop gain below unity with room');
  // the demo never asks for a near-forever tail either
  const demo = createDemoProject();
  for (const pat of demo.units.re201.patterns)
    for (const v of pat.automation.feedback || [])
      if (v != null) assert.ok(v <= 0.7, `demo feedback ${v} decays in seconds`);
});

test('empty project is genuinely blank', async () => {
  const { createEmptyProject } = await import('../js/core.js');
  const p = createEmptyProject();
  assert.equal(p.sections.length, 1);
  assert.equal(p.chain.length, 1);
  for (const def of REGISTRY) {
    const u = p.units[def.id];
    assert.equal(u.patterns.length, 1, def.id);
    assert.equal(u.mixer.send, 0, `${def.id} echo send`);
    assert.equal(u.mixer.mute, false);
    const pat = u.patterns[0];
    if (def.kind === 'drum')
      for (const v of def.voices)
        assert.ok(pat.steps[v.id].every((s) => !s.on), `${def.id}.${v.id} silent`);
    else if (def.kind !== 'fx')
      assert.ok(pat.steps.every((s) => !s.gate), `${def.id} silent`);
    assert.deepEqual(pat.automation, {});
  }
  // nothing sounds at any step (fx heartbeat events aside)
  for (let s = 0; s < 64; s++)
    assert.equal(eventsAt(p, s).events.filter((e) => e.kind !== 'fx').length, 0);
  // round-trips like any project
  assert.deepEqual(deserializeProject(serializeProject(p)), p);
});

test('demo restore is deterministic and distinct from blank', async () => {
  const { createEmptyProject } = await import('../js/core.js');
  assert.deepEqual(createDemoProject(), createDemoProject());
  assert.notEqual(serializeProject(createDemoProject()),
    serializeProject(createEmptyProject()));
});

// ------------------------------------------------------------- slice 4

test('chain editing: add/move/remove/repeats/sections', async () => {
  const { createEmptyProject, addSection, renameSection, setSectionBars,
    addChainEntry, removeChainEntry, moveChainEntry, setChainRepeats,
    setChainEntrySection } = await import('../js/core.js');
  const p = createEmptyProject();
  const sec = addSection(p, 'chorus');
  assert.equal(sec.name, 'chorus');
  assert.equal(renameSection(p, sec.id, 'big chorus'), true);
  assert.equal(renameSection(p, sec.id, '   '), false);
  assert.equal(setSectionBars(p, sec.id, 99), true);
  assert.equal(p.sections[1].bars, 16);
  assert.equal(addChainEntry(p, sec.id, 3), true);
  assert.equal(addChainEntry(p, 'nope'), false);
  assert.equal(p.chain.length, 2);
  assert.equal(moveChainEntry(p, 1, -1), true);
  assert.equal(p.chain[0].sectionId, sec.id);
  assert.equal(moveChainEntry(p, 0, -1), false);
  assert.equal(setChainRepeats(p, 0, 0), true);
  assert.equal(p.chain[0].repeats, 1);
  assert.equal(setChainEntrySection(p, 0, p.sections[0].id), true);
  assert.equal(removeChainEntry(p, 1), true);
  assert.equal(removeChainEntry(p, 0), false); // last entry stays
  // edited project still resolves and round-trips
  assert.ok(chainLayout(p).totalSteps > 0);
  assert.deepEqual(deserializeProject(serializeProject(p)), p);
});

test('wav encoder: header, frames, clipping', async () => {
  const { encodeWav, projectDurationSeconds } = await import('../js/core.js');
  const frames = 4410;
  const left = new Float32Array(frames).fill(0.5);
  const right = new Float32Array(frames).fill(2); // clips to full scale
  const wav = encodeWav({ sampleRate: 44100, channels: [left, right] });
  const view = new DataView(wav.buffer);
  const str = (o, n) => String.fromCharCode(...wav.slice(o, o + n));
  assert.equal(str(0, 4), 'RIFF');
  assert.equal(str(8, 4), 'WAVE');
  assert.equal(view.getUint16(22, true), 2); // stereo
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(40, true), frames * 2 * 2);
  assert.equal(wav.length, 44 + frames * 4);
  assert.equal(view.getInt16(44, true), Math.round(0.5 * 32767));
  assert.equal(view.getInt16(46, true), 32767);
  const demo = createDemoProject();
  const dur = projectDurationSeconds(demo);
  assert.ok(dur > 39 && dur < 40.5, `demo duration ${dur}`);
});

test('duplicate section: copies bars + assignments, independent after', async () => {
  const { createEmptyProject, addSection, duplicateSection, addChainEntry } =
    await import('../js/core.js');
  const p = createEmptyProject();
  const a = addSection(p, 'verse');
  a.bars = 4; a.patterns.tr808 = 0;
  const dup = duplicateSection(p, a.id);
  assert.ok(dup);
  assert.equal(dup.name, 'verse copy');
  assert.equal(dup.bars, 4);
  assert.deepEqual(dup.patterns, a.patterns);
  dup.patterns.tr808 = 99; dup.bars = 1;
  assert.equal(a.patterns.tr808, 0);
  assert.equal(a.bars, 4);
  assert.equal(duplicateSection(p, 'nope'), null);
  assert.ok(addChainEntry(p, dup.id));
  assert.equal(p.chain[p.chain.length - 1].sectionId, dup.id);
});

// ------------------------------------------- one-tap note entry (oz dec 13)

test('step gesture: tap inside slop, dominant axis locks drag mode', async () => {
  const { classifyStepGesture, STEP_TAP_SLOP_PX } = await import('../js/core.js');
  assert.equal(classifyStepGesture(0, 0), 'tap');
  assert.equal(classifyStepGesture(STEP_TAP_SLOP_PX - 1, -(STEP_TAP_SLOP_PX - 1)), 'tap');
  assert.equal(classifyStepGesture(30, 4), 'paint');   // horizontal paints gates
  assert.equal(classifyStepGesture(-30, -4), 'paint');
  assert.equal(classifyStepGesture(4, -30), 'pitch');  // vertical scrubs pitch
  assert.equal(classifyStepGesture(-4, 30), 'pitch');
  assert.equal(classifyStepGesture(20, 20), 'pitch');  // diagonal tie -> pitch
  assert.equal(classifyStepGesture(STEP_TAP_SLOP_PX, 0), 'paint'); // at slop = drag
});

test('pitch from drag: semitone steps, up is up, clamped to rack range', async () => {
  const { pitchFromDrag, STEP_PX_PER_SEMITONE } = await import('../js/core.js');
  assert.equal(pitchFromDrag(45, 0), 45);
  assert.equal(pitchFromDrag(45, -STEP_PX_PER_SEMITONE), 46);
  assert.equal(pitchFromDrag(45, STEP_PX_PER_SEMITONE * 3), 42);
  assert.equal(pitchFromDrag(45, -STEP_PX_PER_SEMITONE * 12), 57); // octave up
  assert.equal(pitchFromDrag(45, -4), 45); // sub-semitone drag holds pitch
  assert.equal(pitchFromDrag(80, -STEP_PX_PER_SEMITONE * 30), 84); // clamp high
  assert.equal(pitchFromDrag(30, STEP_PX_PER_SEMITONE * 30), 24);  // clamp low
});

test('one tap toggles gate; drag places then adjusts, never ungates', async () => {
  const { toggleStepGate, placeStepPitch, paintGateState, STEP_PX_PER_SEMITONE } =
    await import('../js/core.js');
  const mono = { note: 45, gate: false, accent: false, slide: false };
  assert.equal(toggleStepGate(mono), true);  // single tap: note on
  assert.equal(toggleStepGate(mono), false); // single tap again: note off
  // drag from empty: note placed, pitch follows the drag
  assert.equal(placeStepPitch(mono, 'note', 45, -STEP_PX_PER_SEMITONE * 5), 50);
  assert.equal(mono.gate, true);
  assert.equal(mono.note, 50);
  // dragging back past the start keeps the gate on (no release toggle)
  placeStepPitch(mono, 'note', 45, STEP_PX_PER_SEMITONE * 2);
  assert.equal(mono.gate, true);
  assert.equal(mono.note, 43);
  // chord steps share the semantics on the root field
  const chord = { root: 57, chord: 'min7', gate: false, accent: false, lengthSteps: 4 };
  toggleStepGate(chord);
  assert.equal(chord.gate, true);
  placeStepPitch(chord, 'root', 57, STEP_PX_PER_SEMITONE * 12);
  assert.equal(chord.root, 45);
  assert.equal(chord.gate, true);
  // paint state: first cell toggles itself, that state paints across
  assert.equal(paintGateState(false), true);  // from empty: paint notes on
  assert.equal(paintGateState(true), false);  // from gated: erase
});

test('phrase lane: normalize, triggers, haunted map (synthetic only)', () => {
  const raw = JSON.parse(serializeProject(createDemoProject()));
  raw.phrases = [
    { id: 'synth', name: 'synthetic tone', mime: 'audio/wav', data: 'UklGRg==' },
    { id: 'bad', name: 'bad data', mime: 'audio/wav', data: 'not base64!!' },
    { id: 'empty', name: 'empty', mime: 'audio/wav', data: '' },
  ];
  raw.sections[0].phrase = { phraseId: 'synth', atStep: 0, offsetSec: 0.5, gain: 0.8, haunted: 0.4 };
  raw.sections[1].phrase = { phraseId: 'nope', atStep: 0 }; // unknown id dropped
  const p = normalizeProject(raw);
  assert.equal(p.phrases.length, 1);
  assert.equal(p.phrases[0].id, 'synth');
  assert.equal(p.sections[0].phrase.haunted, 0.4);
  assert.equal(p.sections[1].phrase, null);
  // roundtrip keeps the phrase
  const p2 = deserializeProject(serializeProject(p));
  assert.equal(p2.phrases[0].data, 'UklGRg==');
  assert.equal(p2.sections[0].phrase.offsetSec, 0.5);
  // triggers: section 0 repeats in the demo chain -> one per repeat
  const map = phraseTriggerMap(p);
  const first = [...map.entries()].sort((a, b) => a[0] - b[0]);
  assert.ok(first.length >= 1);
  assert.equal(first[0][0], 0);
  assert.equal(first[0][1][0].phraseId, 'synth');
  // haunted map: dry falls, ghost rises, timing untouched (no rate)
  const dry = hauntedToPlayback(0), ghost = hauntedToPlayback(1);
  assert.ok(dry.dry > ghost.dry && ghost.formant > dry.formant);
  assert.ok(ghost.formantHz < dry.formantHz && ghost.send > dry.send);
  assert.equal(hauntedToPlayback(5).dry, ghost.dry); // clamped
  // no phrases in demo/empty by default
  assert.deepEqual(createDemoProject().phrases, []);
  assert.deepEqual(createEmptyProject().phrases, []);
});

test('playOnce: chain has a hard ending, grooves loop by default', () => {
  const demo = createDemoProject();
  assert.equal(demo.playOnce, false);
  const total = chainLayout(demo).totalSteps;
  assert.equal(chainEnded(demo, total + 100), false); // loops forever
  const raw = JSON.parse(serializeProject(demo));
  raw.playOnce = true;
  const song = normalizeProject(raw);
  assert.equal(song.playOnce, true);
  assert.equal(chainEnded(song, total - 1), false);
  assert.equal(chainEnded(song, total), true);
  // roundtrip preserves it; absent in old projects defaults false
  assert.equal(deserializeProject(serializeProject(song)).playOnce, true);
  delete raw.playOnce;
  assert.equal(normalizeProject(raw).playOnce, false);
});
