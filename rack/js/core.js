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

export function makePattern(unitId, name, length = 16) {
  const def = unitDef(unitId);
  const steps = def.kind === 'drum'
    ? Object.fromEntries(def.voices.map((v) => [v.id, Array.from({ length }, emptyDrumStep)]))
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

export function resolvedParams(project, unitId, pattern, step) {
  const params = { ...defaultParams(unitId), ...project.units[unitId].params };
  for (const p of unitDef(unitId).params) {
    if (p.type !== 'number') continue;
    const v = automationValueAt(pattern, p.id, step);
    if (v != null) params[p.id] = clampParam(unitId, p.id, v);
  }
  return params;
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

// ------------------------------------------------------------ serialization

export const PROJECT_VERSION = 1;

export function emptyUnitState(unitId) {
  return {
    params: defaultParams(unitId),
    mixer: { gain: 0.8, pan: 0, mute: false, solo: false },
    patterns: [makePattern(unitId, 'pattern 1', 16)],
  };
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
    units: {}, sections: [], chain: [],
  };
  for (const def of REGISTRY) {
    const u = raw.units?.[def.id] || {};
    const state = emptyUnitState(def.id);
    for (const p of def.params)
      if (u.params && p.id in u.params) state.params[p.id] = clampParam(def.id, p.id, u.params[p.id]);
    Object.assign(state.mixer, u.mixer || {});
    state.mixer.gain = Math.min(1.5, Math.max(0, Number(state.mixer.gain) || 0));
    state.mixer.pan = Math.min(1, Math.max(-1, Number(state.mixer.pan) || 0));
    state.mixer.mute = !!state.mixer.mute; state.mixer.solo = !!state.mixer.solo;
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
  } else {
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
