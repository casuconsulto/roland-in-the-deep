// core.js — pure logic for the rack: unit registry, eligibility rule,
// pattern/section resolution, scheduler timing math, serialization.
// no audio, no dom. everything here is headless-testable under node.
// see ../RACK-SPEC.md (in repo root) for the governing spec.

// ---------------------------------------------------------------- registry

const num = (id, label, min, max, def, unit = '') =>
  ({ id, label, type: 'number', min, max, default: def, unit });
const enm = (id, label, options, def) =>
  ({ id, label, type: 'enum', options, default: def });

// declarative unit registry. adding a bench unit later = one entry here
// plus a voice factory in voices.js; the ui renders from this data.
export const REGISTRY = [
  {
    id: 'tr808', manufacturer: 'roland', model: 'tr-808', kind: 'drum',
    label: 'TR-808', tagline: 'verse stomps, claps, huge empty-room kick',
    voices: [
      { id: 'bd', label: 'kick' }, { id: 'sd', label: 'snare' },
      { id: 'cp', label: 'clap' }, { id: 'lt', label: 'low tom' },
      { id: 'ch', label: 'closed hat' }, { id: 'oh', label: 'open hat' },
    ],
    params: [
      num('tune', 'tune', -12, 12, 0, 'st'),
      num('decay', 'decay', 0.2, 2.5, 1, 'x'),
      num('tone', 'tone', 0, 1, 0.6),
      num('accentAmt', 'accent', 0, 1, 0.7),
    ],
    faceplate: { bg: '#2b2622', panel: '#3a332c', ink: '#e8dcc8', accent: '#e07840', led: '#ffb347' },
  },
  {
    id: 'tr909', manufacturer: 'roland', model: 'tr-909', kind: 'drum',
    label: 'TR-909', tagline: 'chorus drive; brooding stops, accusing starts',
    voices: [
      { id: 'bd', label: 'kick' }, { id: 'sd', label: 'snare' },
      { id: 'cp', label: 'clap' }, { id: 'ch', label: 'closed hat' },
      { id: 'oh', label: 'open hat' }, { id: 'rd', label: 'ride' },
    ],
    params: [
      num('tune', 'tune', -12, 12, 0, 'st'),
      num('decay', 'decay', 0.2, 2.5, 1, 'x'),
      num('tone', 'tone', 0, 1, 0.7),
      num('accentAmt', 'accent', 0, 1, 0.7),
    ],
    faceplate: { bg: '#23262b', panel: '#31353d', ink: '#dfe6ee', accent: '#d8d8dc', led: '#ff5a4e' },
  },
  {
    id: 'tb303a', manufacturer: 'roland', model: 'tb-303', kind: 'mono',
    label: 'TB-303 (a)', tagline: 'the riff, muted and mean; filter opens as it angers',
    params: [
      num('cutoff', 'cutoff', 80, 8000, 700, 'hz'),
      num('resonance', 'resonance', 0.5, 22, 12, 'q'),
      num('envmod', 'env mod', 0, 1, 0.55),
      num('decay', 'decay', 0.05, 2, 0.35, 's'),
      num('accentAmt', 'accent', 0, 1, 0.7),
      num('tune', 'tune', -12, 12, 0, 'st'),
      enm('waveform', 'wave', ['sawtooth', 'square'], 'sawtooth'),
    ],
    faceplate: { bg: '#c9ccd1', panel: '#b4b8be', ink: '#1c1e22', accent: '#c0392b', led: '#e0342b' },
  },
  {
    id: 'tb303b', manufacturer: 'roland', model: 'tb-303', kind: 'mono',
    label: 'TB-303 (b)', tagline: 'the answering line; octave stabs, counter-riff',
    params: [
      num('cutoff', 'cutoff', 80, 8000, 1100, 'hz'),
      num('resonance', 'resonance', 0.5, 22, 10, 'q'),
      num('envmod', 'env mod', 0, 1, 0.45),
      num('decay', 'decay', 0.05, 2, 0.3, 's'),
      num('accentAmt', 'accent', 0, 1, 0.7),
      num('tune', 'tune', -12, 12, 0, 'st'),
      enm('waveform', 'wave', ['sawtooth', 'square'], 'square'),
    ],
    faceplate: { bg: '#b9bcc2', panel: '#a3a7ae', ink: '#1c1e22', accent: '#2456a6', led: '#2b6fe0' },
  },
  {
    id: 'tr606', manufacturer: 'roland', model: 'tr-606', kind: 'drum',
    label: 'TR-606', tagline: 'nervous hats, ghost percussion, battery-powered anxiety',
    voices: [
      { id: 'bd', label: 'kick' }, { id: 'sd', label: 'snare' },
      { id: 'lt', label: 'low tom' }, { id: 'ht', label: 'high tom' },
      { id: 'ch', label: 'closed hat' }, { id: 'oh', label: 'open hat' },
    ],
    params: [
      num('tune', 'tune', -12, 12, 0, 'st'),
      num('decay', 'decay', 0.2, 2.5, 1, 'x'),
      num('tone', 'tone', 0, 1, 0.65),
      num('accentAmt', 'accent', 0, 1, 0.7),
    ],
    faceplate: { bg: '#3d3a33', panel: '#4c483f', ink: '#efe6d0', accent: '#c8a24a', led: '#ffd76a' },
  },
  {
    id: 'sh101', manufacturer: 'roland', model: 'sh-101', kind: 'mono',
    label: 'SH-101', tagline: 'sub reinforcement and portamento cries between phrases',
    params: [
      num('cutoff', 'cutoff', 80, 9000, 1800, 'hz'),
      num('resonance', 'resonance', 0.5, 18, 6, 'q'),
      num('envmod', 'env mod', 0, 1, 0.4),
      num('decay', 'decay', 0.05, 2, 0.4, 's'),
      num('sub', 'sub osc', 0, 1, 0.5),
      num('pwm', 'pulse width', 0.05, 0.5, 0.5),
      num('glide', 'glide', 0, 0.5, 0.08, 's'),
      num('tune', 'tune', -12, 12, 0, 'st'),
      enm('waveform', 'wave', ['sawtooth', 'square'], 'sawtooth'),
    ],
    faceplate: { bg: '#d8d5cc', panel: '#c2bfb4', ink: '#22201c', accent: '#b03a2e', led: '#e0342b' },
  },
  {
    id: 'd50', manufacturer: 'roland', model: 'd-50', kind: 'poly',
    label: 'D-50', tagline: 'glassy pads and pseudo-piano of legally distinct dignity',
    params: [
      num('cutoff', 'tvf cutoff', 200, 12000, 4200, 'hz'),
      num('resonance', 'tvf reso', 0.5, 14, 2, 'q'),
      num('brightness', 'attack partial', 0, 1, 0.65),
      num('attack', 'attack', 0.001, 1.5, 0.01, 's'),
      num('release', 'release', 0.05, 4, 1.2, 's'),
      num('detune', 'detune', 0, 30, 7, 'ct'),
      enm('preset', 'preset', ['glass pad', 'pseudo-piano', 'breath choir'], 'glass pad'),
    ],
    faceplate: { bg: '#1e2126', panel: '#2a2e36', ink: '#d7e3ee', accent: '#4aa3c8', led: '#7fd4ff' },
  },
  {
    id: 'vp330', manufacturer: 'roland', model: 'vp-330', kind: 'poly',
    label: 'VP-330', tagline: 'choir and strings ensemble; the vocal carrier, warming up',
    params: [
      num('balance', 'choir/string', 0, 1, 0.65),
      num('attack', 'attack', 0.01, 2, 0.35, 's'),
      num('release', 'release', 0.05, 4, 1.4, 's'),
      num('ensemble', 'ensemble', 0, 1, 0.7),
      num('tone', 'tone', 0, 1, 0.6),
      enm('vowel', 'vowel', ['a', 'e', 'o', 'u'], 'a'),
    ],
    faceplate: { bg: '#4a4238', panel: '#5a5044', ink: '#f2e8d5', accent: '#c86a3a', led: '#ffb347' },
  },
  {
    id: 're201', manufacturer: 'roland', model: 're-201', kind: 'fx',
    label: 'RE-201', tagline: 'space echo throws; feedback slowly eating the room',
    params: [
      num('delayTime', 'delay time', 0.05, 1.2, 0.38, 's'),
      num('feedback', 'feedback', 0, 0.85, 0.45),
      num('wow', 'wow/flutter', 0, 1, 0.35),
      num('saturation', 'tape sat', 0, 1, 0.4),
      num('spring', 'spring verb', 0, 1, 0.25),
      num('tone', 'tone', 0, 1, 0.55),
    ],
    faceplate: { bg: '#2e3a34', panel: '#3c4a42', ink: '#dce8dc', accent: '#7ab648', led: '#b8e986' },
  },
];

export const unitDef = (id) => REGISTRY.find((u) => u.id === id);
export const paramDef = (unitId, paramId) =>
  unitDef(unitId)?.params.find((p) => p.id === paramId);
export const defaultParams = (unitId) =>
  Object.fromEntries(unitDef(unitId).params.map((p) => [p.id, p.default]));

// ------------------------------------------------------------- eligibility
// the rule (RACK-SPEC.md): manufacturer is roland, model matches
// ^[a-z]{1,3}-[0-9]+[a-z]?$, and no arbitrary-audio smuggling —
// samplers are out even when their names qualify.

export const MODEL_RE = /^[a-z]{1,3}-[0-9]+[a-z]?$/;

export function eligibilityErrors(unit) {
  const errs = [];
  if (!unit || typeof unit !== 'object') return ['unit is not an object'];
  if (String(unit.manufacturer || '').toLowerCase() !== 'roland')
    errs.push(`manufacturer "${unit.manufacturer}" is not roland — right shape, wrong name on the box`);
  if (!MODEL_RE.test(String(unit.model || '').toLowerCase()))
    errs.push(`model "${unit.model}" does not match letters-dash-numbers (1-3 letters, dash, digits, optional letter)`);
  if (unit.kind === 'sampler' || unit.sampler === true || unit.acceptsUserSamples === true)
    errs.push(`"${unit.model}" is a sampler — arbitrary audio smuggling is technically-legal cheating, and out`);
  return errs;
}
export const isEligible = (unit) => eligibilityErrors(unit).length === 0;
export function validateRegistry(units = REGISTRY) {
  return units.flatMap((u) => eligibilityErrors(u).map((e) => `${u.id || u.model}: ${e}`));
}

// ---------------------------------------------------------- param sanity

export function paramSchemaErrors(units = REGISTRY) {
  const errs = [];
  for (const u of units) {
    const seen = new Set();
    for (const p of u.params || []) {
      if (!p.id || seen.has(p.id)) errs.push(`${u.id}: duplicate or missing param id "${p.id}"`);
      seen.add(p.id);
      if (p.type === 'number') {
        if (!(p.min < p.max)) errs.push(`${u.id}.${p.id}: min must be < max`);
        if (p.default < p.min || p.default > p.max)
          errs.push(`${u.id}.${p.id}: default ${p.default} outside [${p.min}, ${p.max}]`);
      } else if (p.type === 'enum') {
        if (!Array.isArray(p.options) || !p.options.includes(p.default))
          errs.push(`${u.id}.${p.id}: enum default not in options`);
      } else errs.push(`${u.id}.${p.id}: unknown param type "${p.type}"`);
    }
  }
  return errs;
}

export function clampParam(unitId, paramId, value) {
  const p = paramDef(unitId, paramId);
  if (!p) return value;
  if (p.type === 'enum') return p.options.includes(value) ? value : p.default;
  return Math.min(p.max, Math.max(p.min, Number(value)));
}

// ---------------------------------------------------------------- patterns

export const PATTERN_LENGTHS = [16, 32, 64];
export const STEPS_PER_BAR = 16;

export const emptyDrumStep = () => ({ on: false, accent: false });
export const emptyMonoStep = (note = 45) => ({ note, gate: false, accent: false, slide: false });
export const emptyChordStep = (root = 57) =>
  ({ root, chord: 'min7', gate: false, accent: false, lengthSteps: 4 });

// chord types as semitone offsets from the root. explicit note sets were
// the other specced shape; root+type won for phone editing (one tap cycles
// the type, root +/- moves it) and because the harmony layer thinks in
// roots and qualities anyway.
export const CHORD_TYPES = {
  single: [0], power: [0, 7], maj: [0, 4, 7], min: [0, 3, 7],
  dom7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10],
  sus4: [0, 5, 7], dim: [0, 3, 6],
};
export const chordNotes = (step) =>
  (CHORD_TYPES[step.chord] || CHORD_TYPES.min7).map((o) => step.root + o);

// ------------------------------------------------- step gesture semantics
// hardware-first note entry (oz, dec 13: "tapping then tapping again to
// add a note on the 303 is super annoying"). one tap toggles the gate
// and selects; vertical drag scrubs pitch (placing the note first if
// the step was empty); horizontal drag paints gate state across steps.
// pure logic here so the gesture rules are testable without a browser.

export const STEP_TAP_SLOP_PX = 8;      // movement under this is a tap
export const STEP_PX_PER_SEMITONE = 9;  // vertical drag pitch resolution
export const STEP_NOTE_MIN = 24;
export const STEP_NOTE_MAX = 84;

// classify a pointer displacement from pointerdown. returns 'tap'
// inside the slop radius, else locks to the dominant axis: 'paint'
// (horizontal) or 'pitch' (vertical). ties go to pitch — a diagonal
// drag on a note step is almost always someone reaching for pitch.
export function classifyStepGesture(dx, dy, slop = STEP_TAP_SLOP_PX) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) < slop) return 'tap';
  return ax > ay ? 'paint' : 'pitch';
}

// pitch after dragging dy pixels from the note at pointerdown
// (drag up = pitch up), semitone-quantized and clamped to the rack range.
export function pitchFromDrag(startNote, dy, pxPerSemitone = STEP_PX_PER_SEMITONE) {
  const semis = Math.round(-dy / pxPerSemitone);
  return Math.min(STEP_NOTE_MAX, Math.max(STEP_NOTE_MIN, startNote + semis));
}

// one tap on a gate step (mono or chord): toggle the gate, nothing else.
// selection is the ui's business and happens on the same tap.
export function toggleStepGate(step) {
  step.gate = !step.gate;
  return step.gate;
}

// vertical drag: place-then-adjust. dragging on an empty step puts the
// note in, then the same drag sets its pitch; dragging on a gated step
// just moves the pitch. the gate never toggles off mid-drag.
export function placeStepPitch(step, pitchField, startPitch, dy) {
  step[pitchField] = pitchFromDrag(startPitch, dy);
  step.gate = true;
  return step[pitchField];
}

// horizontal paint: the first cell decides the painted gate state by
// toggling itself (like drum paint cycling then painting that state),
// so dragging from an empty step paints notes on, dragging from a
// gated step erases.
export const paintGateState = (initialGate) => !initialGate;

export function makePattern(unitId, name, length = 16) {
  const def = unitDef(unitId);
  const steps = def.kind === 'drum'
    ? Object.fromEntries(def.voices.map((v) => [v.id, Array.from({ length }, emptyDrumStep)]))
    : def.kind === 'poly'
      ? Array.from({ length }, () => emptyChordStep())
      : def.kind === 'fx'
        ? [] // effect units have no steps; patterns are automation presets
        : Array.from({ length }, () => emptyMonoStep());
  return { name, length, steps, automation: {} };
}

// resize preserving existing steps (truncate or pad with empties)
export function resizePattern(unitId, pattern, length) {
  if (!PATTERN_LENGTHS.includes(length)) throw new Error(`bad pattern length ${length}`);
  const def = unitDef(unitId);
  const fit = (arr, make) => Array.from({ length }, (_, i) => arr[i] ? { ...arr[i] } : make());
  const steps = def.kind === 'drum'
    ? Object.fromEntries(def.voices.map((v) => [v.id, fit(pattern.steps[v.id] || [], emptyDrumStep)]))
    : def.kind === 'poly'
      ? fit(pattern.steps, () => emptyChordStep())
      : def.kind === 'fx'
        ? []
        : fit(pattern.steps, () => emptyMonoStep());
  const automation = {};
  for (const [pid, lane] of Object.entries(pattern.automation || {}))
    automation[pid] = Array.from({ length }, (_, i) => lane[i] ?? null);
  return { name: pattern.name, length, steps, automation };
}

// automation lane value in force at a step: last non-null at or before it
// within the pattern; null when the lane says nothing (knob rules).
export function automationValueAt(pattern, paramId, step) {
  const lane = pattern.automation?.[paramId];
  if (!lane) return null;
  for (let i = Math.min(step, lane.length - 1); i >= 0; i--)
    if (lane[i] != null) return lane[i];
  return null;
}

// record a live knob move into a pattern's automation lane at a step.
// returns true when a breakpoint was written. enum params don't record.
export function recordAutomation(project, unitId, patternIndex, paramId, step, value) {
  const p = paramDef(unitId, paramId);
  const pattern = project.units[unitId]?.patterns[patternIndex];
  if (!p || p.type !== 'number' || !pattern) return false;
  if (step < 0 || step >= pattern.length) return false;
  const lane = pattern.automation[paramId] ||= Array(pattern.length).fill(null);
  lane[step] = clampParam(unitId, paramId, value);
  return true;
}

export function resolvedParams(project, unitId, pattern, step) {
  const params = { ...defaultParams(unitId), ...project.units[unitId].params };
  for (const p of unitDef(unitId).params) {
    if (p.type !== 'number') continue;
    const v = automationValueAt(pattern, p.id, step);
    if (v != null) params[p.id] = clampParam(unitId, p.id, v);
  }
  return params;
}

// ------------------------------------------------------- phrase lane
// a phrase is a chunk of generated voice audio the user loads locally
// (vp-330 modulator). it lives inside the project file as embedded
// base64 so a private project is one file; it is never part of the
// shipped demo and the rack treats it as opaque audio. a section may
// trigger one phrase at a step offset, with a haunted dial that
// trades intelligibility for formant/ensemble smear (timing never
// moves: no playback-rate tricks, the words stay on the grid).

export const PHRASE_DATA_MAX = 12 * 1024 * 1024; // base64 chars

export function normalizePhrase(raw, i) {
  if (!raw || typeof raw !== 'object') return null;
  const data = typeof raw.data === 'string' ? raw.data : '';
  if (!data || data.length > PHRASE_DATA_MAX || !/^[a-zA-Z0-9+/=\s]+$/.test(data))
    return null;
  return {
    id: String(raw.id || `phrase-${i + 1}`),
    name: String(raw.name || `phrase ${i + 1}`).slice(0, 80),
    mime: String(raw.mime || 'audio/wav').slice(0, 40),
    data,
  };
}

export function normalizeSectionPhrase(raw, phraseIds) {
  if (!raw || typeof raw !== 'object' || !phraseIds.has(raw.phraseId))
    return null;
  return {
    phraseId: String(raw.phraseId),
    atStep: Math.min(255, Math.max(0, Math.round(raw.atStep) || 0)),
    offsetSec: Math.min(600, Math.max(0, Number(raw.offsetSec) || 0)),
    gain: Math.min(1.5, Math.max(0, raw.gain ?? 0.9)),
    haunted: Math.min(1, Math.max(0, Number(raw.haunted) || 0)),
  };
}

// haunted 0 = dry and intelligible; 1 = formant-smeared ensemble
// ghost. pure mapping so the dial is testable without audio.
export function hauntedToPlayback(haunted) {
  const h = Math.min(1, Math.max(0, Number(haunted) || 0));
  return {
    dry: 1 - 0.55 * h,          // direct voice level
    formant: 0.9 * h,           // bandpassed ghost level
    formantHz: 1100 - 550 * h,  // ghost formant sinks as it haunts
    formantQ: 2 + 7 * h,
    ensemble: h,                // chorus depth on the ghost path
    send: 0.15 + 0.65 * h,      // extra re-201 throw
  };
}

// every phrase trigger in the chain, keyed by global step within one
// chain pass. a repeating section retriggers its phrase each repeat.
export function phraseTriggerMap(project) {
  const { entries } = chainLayout(project);
  const map = new Map();
  for (const entry of entries) {
    const trig = entry.section.phrase;
    if (!trig) continue;
    const sectionSteps = entry.section.bars * STEPS_PER_BAR;
    for (let r = 0; r < entry.repeats; r++) {
      const step = entry.startStep + r * sectionSteps + trig.atStep;
      if (step >= entry.startStep + entry.steps) continue;
      if (!map.has(step)) map.set(step, []);
      map.get(step).push({ ...trig, sectionId: entry.sectionId,
                           entryIndex: entry.index, repeatIndex: r });
    }
  }
  return map;
}

// ------------------------------------------------------- sections and chain
// a section is a named bundle: bars long, one pattern choice per unit.
// the chain is the song form: ordered {sectionId, repeats} entries.

export function chainLayout(project) {
  const byId = Object.fromEntries(project.sections.map((s) => [s.id, s]));
  let start = 0;
  const entries = project.chain.map((c, i) => {
    const section = byId[c.sectionId];
    if (!section) throw new Error(`chain references unknown section "${c.sectionId}"`);
    const steps = section.bars * STEPS_PER_BAR * c.repeats;
    const entry = { index: i, sectionId: c.sectionId, section, repeats: c.repeats, startStep: start, steps };
    start += steps;
    return entry;
  });
  return { entries, totalSteps: start };
}

// pure resolution: global step -> where we are and what each unit plays.
// pattern phase runs across repeats (stepInEntry), so a 64-step line over
// a 2-bar section cycles through repeats instead of truncating.
export function chainEnded(project, globalStep) {
  return !!project.playOnce && globalStep >= chainLayout(project).totalSteps;
}

export function resolvePosition(project, globalStep) {
  const { entries, totalSteps } = chainLayout(project);
  const pos = ((globalStep % totalSteps) + totalSteps) % totalSteps;
  const entry = entries.find((e) => pos >= e.startStep && pos < e.startStep + e.steps);
  const stepInEntry = pos - entry.startStep;
  const sectionSteps = entry.section.bars * STEPS_PER_BAR;
  const repeatIndex = Math.floor(stepInEntry / sectionSteps);
  const stepInSection = stepInEntry % sectionSteps;
  const units = {};
  for (const def of REGISTRY) {
    const patternIndex = entry.section.patterns[def.id] ?? 0;
    const pattern = project.units[def.id].patterns[patternIndex];
    units[def.id] = { patternIndex, pattern, patternStep: stepInEntry % pattern.length };
  }
  return {
    globalStep: pos, entryIndex: entry.index, sectionId: entry.sectionId,
    section: entry.section, repeatIndex, stepInEntry, stepInSection,
    barInSection: Math.floor(stepInSection / STEPS_PER_BAR),
    stepInBar: stepInSection % STEPS_PER_BAR, units, totalSteps,
  };
}

export function isAudible(project, unitId) {
  const anySolo = REGISTRY.some((u) => project.units[u.id].mixer.solo);
  const m = project.units[unitId].mixer;
  return !m.mute && (!anySolo || m.solo);
}

// events sounding at a global step. mono gateSteps counts following
// slide-steps the gate stays open through; slide only counts when the
// previous step was gated (otherwise it is just a note).
export function eventsAt(project, globalStep) {
  const pos = resolvePosition(project, globalStep);
  const events = [];
  for (const def of REGISTRY) {
    const { pattern, patternStep } = pos.units[def.id];
    const params = resolvedParams(project, def.id, pattern, patternStep);
    const audible = isAudible(project, def.id);
    if (def.kind === 'drum') {
      for (const v of def.voices) {
        const s = pattern.steps[v.id][patternStep];
        if (s?.on) events.push({ unitId: def.id, kind: 'drum', voice: v.id, accent: !!s.accent, params, audible });
      }
    } else if (def.kind === 'mono') {
      const s = pattern.steps[patternStep];
      if (s?.gate && s.note != null) {
        const prev = pattern.steps[(patternStep - 1 + pattern.length) % pattern.length];
        let gateSteps = 1;
        for (let i = patternStep + 1; i < pattern.length; i++) {
          const n = pattern.steps[i];
          if (n.gate && n.slide && n.note != null) gateSteps++;
          else break;
        }
        events.push({
          unitId: def.id, kind: 'mono', note: s.note, accent: !!s.accent,
          slide: !!s.slide && !!prev?.gate, gateSteps, params, audible,
        });
      }
    } else if (def.kind === 'poly') {
      const s = pattern.steps[patternStep];
      if (s?.gate) events.push({
        unitId: def.id, kind: 'poly', notes: chordNotes(s), root: s.root,
        chord: s.chord, accent: !!s.accent,
        gateSteps: Math.max(1, s.lengthSteps || 4), params, audible,
      });
    } else if (def.kind === 'fx') {
      // one event per step so automation lanes move the effect live
      events.push({ unitId: def.id, kind: 'fx', params, audible });
    }
  }
  return { position: pos, events };
}

// ------------------------------------------------------------------ timing

export const stepDuration = (bpm) => 60 / bpm / 4; // 16th notes
// swing delays odd 16ths by swing * stepDur; swing in [0, 0.75]
export const swingDelay = (stepInBar, swing, bpm) =>
  stepInBar % 2 === 1 ? Math.min(0.75, Math.max(0, swing)) * stepDuration(bpm) : 0;
export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ------------------------------------------------------- re-201 loop safety
// stop means silence, and even while playing the echo must decay.
// the tape saturation sits INSIDE the feedback loop, so its small-signal
// slope multiplies the feedback gain: tanh(1.6x) alone has slope 1.6 at
// zero, which made demo feedback 0.78 a loop gain of 1.25 — a
// self-sustaining limit cycle that kept looping after stop (oz, dec 13).
// dividing by 1.6 makes the slope exactly 1 at zero, so loop gain is
// just the feedback value, and the cap keeps that below unity with room.
export const MAX_FEEDBACK = 0.85;
export const effectiveFeedback = (v) =>
  Math.min(MAX_FEEDBACK, Math.max(0, Number(v) || 0));
export const tapeSaturation = (x) => Math.tanh(1.6 * x) / 1.6;

// ------------------------------------------------------------ serialization

export const PROJECT_VERSION = 1;

export function emptyUnitState(unitId) {
  return {
    params: defaultParams(unitId),
    mixer: { gain: 0.8, pan: 0, mute: false, solo: false, send: 0 },
    patterns: [makePattern(unitId, 'pattern 1', 16)],
  };
}

// a genuinely blank project: every unit present at default params, one
// empty 16-step pattern each, no notes anywhere, echo sends at zero,
// one section, simple chain. not the demo with mutes — blank.
export function createEmptyProject() {
  return normalizeProject({
    version: PROJECT_VERSION,
    name: 'empty project',
    bpm: 120,
    swing: 0,
    master: 0.8,
    units: Object.fromEntries(REGISTRY.map((def) => [def.id, emptyUnitState(def.id)])),
    sections: [{
      id: 'section-1', name: 'section 1', bars: 2,
      patterns: Object.fromEntries(REGISTRY.map((def) => [def.id, 0])),
    }],
    chain: [{ sectionId: 'section-1', repeats: 2 }],
  });
}

export function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('project is not an object');
  if (raw.version !== PROJECT_VERSION) throw new Error(`unsupported project version ${raw.version}`);
  const project = {
    version: PROJECT_VERSION,
    name: String(raw.name || 'untitled rack'),
    bpm: Math.min(240, Math.max(40, Number(raw.bpm) || 120)),
    swing: Math.min(0.75, Math.max(0, Number(raw.swing) || 0)),
    master: Math.min(1, Math.max(0, raw.master ?? 0.8)),
    // playOnce: chain is a song form with a hard ending, not a loop.
    // scheduler stops (after tail decay) at chain end; export already
    // renders exactly one pass. default false = groove loops forever.
    playOnce: !!raw.playOnce,
    units: {}, sections: [], chain: [], phrases: [],
  };
  project.phrases = (Array.isArray(raw.phrases) ? raw.phrases : [])
    .map((ph, i) => normalizePhrase(ph, i)).filter(Boolean);
  const phraseIds = new Set(project.phrases.map((ph) => ph.id));
  for (const def of REGISTRY) {
    const u = raw.units?.[def.id] || {};
    const state = emptyUnitState(def.id);
    for (const p of def.params)
      if (u.params && p.id in u.params) state.params[p.id] = clampParam(def.id, p.id, u.params[p.id]);
    Object.assign(state.mixer, u.mixer || {});
    state.mixer.gain = Math.min(1.5, Math.max(0, Number(state.mixer.gain) || 0));
    state.mixer.pan = Math.min(1, Math.max(-1, Number(state.mixer.pan) || 0));
    state.mixer.mute = !!state.mixer.mute; state.mixer.solo = !!state.mixer.solo;
    state.mixer.send = Math.min(1, Math.max(0, Number(state.mixer.send) || 0));
    if (Array.isArray(u.patterns) && u.patterns.length)
      state.patterns = u.patterns.map((pat, i) => normalizePattern(def.id, pat, i));
    project.units[def.id] = state;
  }
  if (!Array.isArray(raw.sections) || !raw.sections.length) throw new Error('project has no sections');
  project.sections = raw.sections.map((s, i) => ({
    id: String(s.id || `section-${i}`),
    name: String(s.name || `section ${i + 1}`),
    bars: Math.min(16, Math.max(1, Math.round(s.bars) || 1)),
    patterns: Object.fromEntries(REGISTRY.map((def) => {
      const idx = Math.round(s.patterns?.[def.id]) || 0;
      return [def.id, Math.min(project.units[def.id].patterns.length - 1, Math.max(0, idx))];
    })),
    phrase: normalizeSectionPhrase(s.phrase, phraseIds),
  }));
  const sectionIds = new Set(project.sections.map((s) => s.id));
  project.chain = (Array.isArray(raw.chain) && raw.chain.length ? raw.chain : [{ sectionId: project.sections[0].id, repeats: 1 }])
    .filter((c) => sectionIds.has(c.sectionId))
    .map((c) => ({ sectionId: c.sectionId, repeats: Math.min(64, Math.max(1, Math.round(c.repeats) || 1)) }));
  if (!project.chain.length) project.chain = [{ sectionId: project.sections[0].id, repeats: 1 }];
  return project;
}

function normalizePattern(unitId, pat, index) {
  const def = unitDef(unitId);
  const length = PATTERN_LENGTHS.includes(pat?.length) ? pat.length : 16;
  const out = makePattern(unitId, String(pat?.name || `pattern ${index + 1}`), length);
  if (def.kind === 'drum') {
    for (const v of def.voices)
      (pat.steps?.[v.id] || []).slice(0, length).forEach((s, i) => {
        out.steps[v.id][i] = { on: !!s?.on, accent: !!s?.accent };
      });
  } else if (def.kind === 'poly') {
    (pat.steps || []).slice(0, length).forEach((s, i) => {
      out.steps[i] = {
        root: Math.min(96, Math.max(12, Math.round(s?.root ?? 57))),
        chord: CHORD_TYPES[s?.chord] ? s.chord : 'min7',
        gate: !!s?.gate, accent: !!s?.accent,
        lengthSteps: [1, 2, 4, 8, 16].includes(s?.lengthSteps) ? s.lengthSteps : 4,
      };
    });
  } else if (def.kind !== 'fx') {
    (pat.steps || []).slice(0, length).forEach((s, i) => {
      out.steps[i] = {
        note: s?.note == null ? null : Math.min(96, Math.max(12, Math.round(s.note))),
        gate: !!s?.gate, accent: !!s?.accent, slide: !!s?.slide,
      };
    });
  }
  for (const [pid, lane] of Object.entries(pat?.automation || {})) {
    if (!paramDef(unitId, pid) || !Array.isArray(lane)) continue;
    out.automation[pid] = Array.from({ length }, (_, i) =>
      lane[i] == null ? null : clampParam(unitId, pid, lane[i]));
  }
  return out;
}

export const serializeProject = (project) => JSON.stringify(normalizeProject(project), null, 2);
export const deserializeProject = (json) => normalizeProject(JSON.parse(json));

// ------------------------------------------------------- chain editing
// pure project mutations for the section/chain editor. each returns
// true when it changed something; the ui decides when to apply them
// (bar-quantized while playing).

export function addSection(project, name) {
  const n = project.sections.length + 1;
  let id = `section-${n}`;
  while (project.sections.some((s) => s.id === id)) id += 'x';
  const section = {
    id, name: String(name || `section ${n}`).slice(0, 40) || `section ${n}`,
    bars: 2,
    patterns: Object.fromEntries(REGISTRY.map((def) => [def.id, 0])),
    phrase: null,
  };
  project.sections.push(section);
  return section;
}
export function duplicateSection(project, sectionId) {
  const src = project.sections.find((x) => x.id === sectionId);
  if (!src) return null;
  const n = project.sections.length + 1;
  let id = `section-${n}`;
  while (project.sections.some((s) => s.id === id)) id += 'x';
  let name = `${src.name} copy`.slice(0, 40);
  let k = 2;
  while (project.sections.some((s) => s.name === name))
    name = `${src.name} copy ${k++}`.slice(0, 40);
  const section = {
    id, name, bars: src.bars,
    patterns: { ...src.patterns }, // same pattern assignments, own section
    phrase: src.phrase ? { ...src.phrase } : null,
  };
  project.sections.push(section);
  return section;
}
export function renameSection(project, sectionId, name) {
  const s = project.sections.find((x) => x.id === sectionId);
  const clean = String(name || '').trim().slice(0, 40);
  if (!s || !clean) return false;
  s.name = clean;
  return true;
}
export function setSectionBars(project, sectionId, bars) {
  const s = project.sections.find((x) => x.id === sectionId);
  if (!s) return false;
  s.bars = Math.min(16, Math.max(1, Math.round(bars) || 1));
  return true;
}
export function addChainEntry(project, sectionId, repeats = 1) {
  if (!project.sections.some((s) => s.id === sectionId)) return false;
  project.chain.push({ sectionId, repeats: Math.min(64, Math.max(1, Math.round(repeats) || 1)) });
  return true;
}
export function removeChainEntry(project, index) {
  if (project.chain.length <= 1 || index < 0 || index >= project.chain.length) return false;
  project.chain.splice(index, 1);
  return true;
}
export function moveChainEntry(project, index, dir) {
  const j = index + dir;
  if (index < 0 || index >= project.chain.length || j < 0 || j >= project.chain.length) return false;
  [project.chain[index], project.chain[j]] = [project.chain[j], project.chain[index]];
  return true;
}
export function setChainRepeats(project, index, repeats) {
  if (!project.chain[index]) return false;
  project.chain[index].repeats = Math.min(64, Math.max(1, Math.round(repeats) || 1));
  return true;
}
export function setChainEntrySection(project, index, sectionId) {
  if (!project.chain[index] || !project.sections.some((s) => s.id === sectionId)) return false;
  project.chain[index].sectionId = sectionId;
  return true;
}

// ------------------------------------------------------------ wav export

export const WAV_TAIL_SECONDS = 3;
export function projectDurationSeconds(project, tail = WAV_TAIL_SECONDS) {
  return chainLayout(project).totalSteps * stepDuration(project.bpm) + tail;
}

// 16-bit pcm wav encoder. channels: array of Float32Array (1 or 2).
// pure and headless-testable; the offline render feeds it real buffers.
export function encodeWav({ sampleRate, channels }) {
  const numCh = channels.length;
  const frames = channels[0].length;
  const bytes = 44 + frames * numCh * 2;
  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF'); view.setUint32(4, bytes - 8, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // pcm
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data'); view.setUint32(40, frames * numCh * 2, true);
  let off = 44;
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < numCh; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(off, Math.round(v * 32767), true);
      off += 2;
    }
  return out;
}
