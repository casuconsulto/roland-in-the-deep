// app.js — rack ui + lookahead scheduler engine.
// pure resolution lives in core.js; voices in voices.js; this file wires
// them to the webaudio clock and the dom. no framework, no network deps.

import {
  REGISTRY, unitDef, paramDef, clampParam, makePattern, resizePattern,
  PATTERN_LENGTHS, STEPS_PER_BAR, chainLayout, resolvePosition, eventsAt,
  isAudible, stepDuration, swingDelay, serializeProject, deserializeProject,
  resolvedParams, recordAutomation, CHORD_TYPES, createEmptyProject,
  addSection, renameSection, setSectionBars, addChainEntry, removeChainEntry,
  moveChainEntry, setChainRepeats, setChainEntrySection,
  encodeWav, projectDurationSeconds, WAV_TAIL_SECONDS,
} from './core.js';
import { createDemoProject } from './demo.js';
import { createVoice } from './voices.js';

const $ = (sel, root = document) => root.querySelector(sel);
const NOTE_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const noteName = (m) => m == null ? '·' : NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);

// ------------------------------------------------------------------- state

let project = createDemoProject();
const editPattern = Object.fromEntries(REGISTRY.map((u) => [u.id, 0])); // pattern being edited per unit
const selectedStep = Object.fromEntries(REGISTRY.map((u) => [u.id, 0])); // mono step editor
const laneOpen = {}; const laneParam = {};
for (const u of REGISTRY) {
  laneOpen[u.id] = false;
  laneParam[u.id] = { mono: 'cutoff', drum: 'decay', poly: u.id === 'd50' ? 'cutoff' : 'balance', fx: 'feedback' }[u.kind];
}

// ------------------------------------------------------------------- audio

let ctx = null, masterGain = null;
const audioUnits = {}; // id -> { voice, gain, pan }
let playing = false, timer = null;
let nextStepTime = 0, nextGlobalStep = 0, currentEntryIndex = 0;
let pendingJumpEntry = null;       // bar-quantized section jump
let pendingAssignments = [];       // bar-quantized pattern assignments
let pendingEdits = [];             // bar-quantized chain/section edits
let loopSection = false;
let recAuto = false; // automation record arm (knob moves write breakpoints)
const scheduled = [];              // {time, position} for the playhead

function ensureAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  comp.connect(ctx.destination);
  masterGain = ctx.createGain();
  masterGain.gain.value = project.master;
  masterGain.connect(comp);
  for (const def of REGISTRY) {
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    gain.connect(pan); pan.connect(masterGain);
    audioUnits[def.id] = { voice: createVoice(ctx, def, gain), gain, pan };
  }
  // mixer sends land in the re-201 input (post-fader tap off each strip)
  const echoIn = audioUnits.re201.voice.input;
  for (const def of REGISTRY) {
    if (def.kind === 'fx') continue;
    const send = ctx.createGain();
    send.gain.value = project.units[def.id].mixer.send || 0;
    audioUnits[def.id].pan.connect(send); send.connect(echoIn);
    audioUnits[def.id].send = send;
  }
  applyAllMixer(true);
}

function applyMixer(unitId, instant = false) {
  if (!ctx) return;
  const m = project.units[unitId].mixer;
  const { gain, pan, send } = audioUnits[unitId];
  const target = isAudible(project, unitId) ? m.gain : 0;
  if (instant) {
    gain.gain.value = target; pan.pan.value = m.pan;
    if (send) send.gain.value = isAudible(project, unitId) ? (m.send || 0) : 0;
  } else {
    gain.gain.setTargetAtTime(target, ctx.currentTime, 0.015); // mutes are immediate
    pan.pan.setTargetAtTime(m.pan, ctx.currentTime, 0.015);
    if (send) send.gain.setTargetAtTime(
      isAudible(project, unitId) ? (m.send || 0) : 0, ctx.currentTime, 0.015);
  }
}
const applyAllMixer = (instant = false) => REGISTRY.forEach((u) => applyMixer(u.id, instant));

// --------------------------------------------------------------- scheduler
// lookahead loop over the webaudio clock. bar-quantized changes (section
// jumps, pattern assignments) apply when the next bar-start step is
// scheduled; mutes/knobs/step edits are immediate for future steps.

function scheduleStep(globalStep, stepTime) {
  const { position, events } = eventsAt(project, globalStep);
  currentEntryIndex = position.entryIndex;
  const time = stepTime + swingDelay(position.stepInBar, project.swing, project.bpm);
  const stepDur = stepDuration(project.bpm);
  const monoEventUnits = new Set();
  for (const ev of events) {
    const au = audioUnits[ev.unitId];
    if (ev.kind === 'drum') au.voice.trigger(ev.voice, time, ev.params, ev.accent);
    else if (ev.kind === 'fx') au.voice.applyStepParams(ev.params, time);
    else { au.voice.noteOn(ev, time, stepDur); monoEventUnits.add(ev.unitId); }
  }
  // mono units without a note this step still follow their automation lane
  for (const def of REGISTRY) {
    if (def.kind !== 'mono' || monoEventUnits.has(def.id)) continue;
    const { pattern, patternStep } = position.units[def.id];
    audioUnits[def.id].voice.applyStepParams(
      resolvedParams(project, def.id, pattern, patternStep), time);
  }
  scheduled.push({ time, position });
  while (scheduled.length && scheduled[0].time < ctx.currentTime - 0.5) scheduled.shift();
}

function applyBarQuantized() {
  for (const fn of pendingEdits) fn();
  pendingEdits = [];
  for (const a of pendingAssignments) {
    const section = project.sections.find((s) => s.id === a.sectionId);
    if (section) section.patterns[a.unitId] = a.patternIndex;
  }
  pendingAssignments = [];
  if (pendingJumpEntry != null) {
    const { entries } = chainLayout(project);
    nextGlobalStep = entries[pendingJumpEntry].startStep;
    pendingJumpEntry = null;
    renderChain();
  }
  renderPatternBars();
}

function tick() {
  while (nextStepTime < ctx.currentTime + 0.12) {
    const pos = resolvePosition(project, nextGlobalStep);
    if (pos.stepInBar === 0 &&
        (pendingJumpEntry != null || pendingAssignments.length || pendingEdits.length))
      applyBarQuantized();
    scheduleStep(nextGlobalStep, nextStepTime);
    nextStepTime += stepDuration(project.bpm);
    nextGlobalStep++;
    if (loopSection) {
      const { entries } = chainLayout(project);
      const entry = entries[currentEntryIndex];
      if (nextGlobalStep >= entry.startStep + entry.steps) nextGlobalStep = entry.startStep;
    }
  }
}

async function play() {
  ensureAudio();
  await ctx.resume();
  // undo stop's silence: echo input back on its (empty) delay line,
  // master back to the project's level. stop mutated no project state.
  audioUnits.re201.voice.resume?.();
  masterGain.gain.cancelScheduledValues(ctx.currentTime);
  masterGain.gain.setTargetAtTime(project.master, ctx.currentTime, 0.015);
  playing = true;
  nextGlobalStep = 0;
  nextStepTime = ctx.currentTime + 0.06;
  scheduled.length = 0;
  timer = setInterval(tick, 25);
  tick();
  $('#playBtn').textContent = '■ stop';
  $('#playBtn').classList.add('playing');
  document.body.classList.add('playing');
  requestAnimationFrame(drawPlayhead);
}
function stop() {
  // stop means silence (oz, dec 13: the echo kept feedback-looping).
  // halt the scheduler, drop queued jumps/assignments, kill sustained
  // voices, flush the re-201 delay line, and ramp the master down fast
  // so already-scheduled lookahead notes land in silence.
  playing = false;
  clearInterval(timer);
  pendingJumpEntry = null;
  pendingAssignments = [];
  if (ctx) {
    for (const def of REGISTRY)
      audioUnits[def.id].voice.allNotesOff?.(ctx.currentTime);
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  }
  scheduled.length = 0;
  $('#playBtn').textContent = '▶ play';
  $('#playBtn').classList.remove('playing');
  document.body.classList.remove('playing');
  $('#position').textContent = 'stopped';
  clearPlayhead();
}

// ------------------------------------------------------------------ autosave

const DB_NAME = 'the-rack', STORE = 'projects', KEY = 'autosave';
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
let saveTimer = null;
function touch() { // any mutation: debounce-autosave to indexeddb
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const db = await idb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(serializeProject(project), KEY);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
      $('#saveState').textContent = `autosaved ${new Date().toLocaleTimeString()} (indexeddb)`;
    } catch (e) {
      $('#saveState').textContent = `autosave failed: ${e.message} — export json to keep this`;
    }
  }, 400);
}
async function loadAutosave() {
  try {
    const db = await idb();
    const json = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (json) { project = deserializeProject(json); return true; }
  } catch { /* first run or no idb: demo groove it is */ }
  return false;
}

// ---------------------------------------------------------------------- ui

const unitEls = {}; // id -> {root, grid, patternBar, lane, led, stepCells...}

function currentSectionId() {
  const { entries } = chainLayout(project);
  return entries[playing ? currentEntryIndex : 0].sectionId;
}

function renderChain() {
  const chain = $('#chain');
  chain.innerHTML = '';
  project.chain.forEach((c, i) => {
    if (i) chain.insertAdjacentHTML('beforeend', '<span class="arrow">→</span>');
    const section = project.sections.find((s) => s.id === c.sectionId);
    const btn = document.createElement('button');
    btn.className = 'section-chip' + (pendingJumpEntry === i ? ' queued' : '');
    btn.dataset.entry = i;
    btn.textContent = `${section.name} ×${c.repeats}`;
    btn.title = 'jump here on the next bar';
    btn.onclick = () => {
      if (!playing) { currentEntryIndex = i; renderChain(); renderPatternBars(); return; }
      pendingJumpEntry = i;
      renderChain();
    };
    chain.append(btn);
  });
}

function knob(unitId, p) {
  const wrap = document.createElement('div');
  wrap.className = 'knob-wrap';
  const log = p.min > 0 && p.max / p.min > 50;
  const toNorm = (v) => log
    ? (Math.log(v) - Math.log(p.min)) / (Math.log(p.max) - Math.log(p.min))
    : (v - p.min) / (p.max - p.min);
  const fromNorm = (n) => log
    ? Math.exp(Math.log(p.min) + n * (Math.log(p.max) - Math.log(p.min)))
    : p.min + n * (p.max - p.min);
  const fmt = (v) => p.max >= 100 ? String(Math.round(v)) : v.toFixed(2).replace(/0$/, '');
  wrap.innerHTML = `<div class="knob" tabindex="0" role="slider" aria-label="${p.label}"
      aria-valuemin="${p.min}" aria-valuemax="${p.max}"></div>
    <div class="klabel">${p.label}</div><div class="kval"></div>`;
  const el = $('.knob', wrap), val = $('.kval', wrap);
  const paint = () => {
    const v = project.units[unitId].params[p.id];
    el.style.setProperty('--rot', `${-135 + toNorm(v) * 270}deg`);
    el.setAttribute('aria-valuenow', fmt(v));
    val.textContent = fmt(v) + (p.unit ? ` ${p.unit}` : '');
  };
  const set = (v) => {
    const clamped = clampParam(unitId, p.id, v);
    project.units[unitId].params[p.id] = clamped;
    if (recAuto && playing && ctx) {
      // write into the pattern actually playing, at the step sounding now
      const now = ctx.currentTime;
      let current = null;
      for (const sch of scheduled) if (sch.time <= now) current = sch;
      const u = current?.position.units[unitId];
      if (u && recordAutomation(project, unitId, u.patternIndex, p.id, u.patternStep, clamped)
          && editPattern[unitId] === u.patternIndex && laneOpen[unitId])
        renderLane(unitId);
    }
    if (ctx && audioUnits[unitId].voice.setParam)
      audioUnits[unitId].voice.setParam(p.id, clamped, ctx.currentTime); // knob moves are immediate
    paint(); touch();
  };
  let startY = null, startNorm = 0;
  el.addEventListener('pointerdown', (e) => {
    startY = e.clientY; startNorm = toNorm(project.units[unitId].params[p.id]);
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (startY == null) return;
    const n = Math.min(1, Math.max(0, startNorm + (startY - e.clientY) / 140));
    set(fromNorm(n));
  });
  el.addEventListener('pointerup', () => { startY = null; });
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const n = Math.min(1, Math.max(0,
      toNorm(project.units[unitId].params[p.id]) - Math.sign(e.deltaY) * 0.04));
    set(fromNorm(n));
  }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const n = Math.min(1, Math.max(0,
      toNorm(project.units[unitId].params[p.id]) + dir * 0.03));
    set(fromNorm(n));
  });
  paint();
  wrap._paint = paint;
  return wrap;
}

function renderPatternBars() {
  for (const def of REGISTRY) {
    const bar = unitEls[def.id]?.patternBar;
    if (!bar) continue;
    const section = project.sections.find((s) => s.id === currentSectionId());
    bar.innerHTML = '<span class="plabel">pattern</span>';
    project.units[def.id].patterns.forEach((pat, i) => {
      const btn = document.createElement('button');
      btn.textContent = `${i + 1}. ${pat.name}`;
      btn.className = (editPattern[def.id] === i ? 'on' : '') +
        (section.patterns[def.id] === i ? ' in-section' : '');
      btn.title = 'edit this pattern (underlined = used in current section)';
      btn.onclick = () => { editPattern[def.id] = i; renderUnitBody(def.id); renderPatternBars(); };
      bar.append(btn);
    });
    const add = document.createElement('button');
    add.textContent = '+ pattern';
    add.onclick = () => {
      const pats = project.units[def.id].patterns;
      pats.push(makePattern(def.id, `pattern ${pats.length + 1}`, 16));
      editPattern[def.id] = pats.length - 1;
      renderUnitBody(def.id); renderPatternBars(); touch();
    };
    bar.append(add);
    const use = document.createElement('button');
    use.textContent = `use in “${section.name}”`;
    use.title = 'assign the edited pattern to the current section (lands on the next bar)';
    use.onclick = () => {
      const a = { unitId: def.id, patternIndex: editPattern[def.id], sectionId: section.id };
      if (playing) pendingAssignments.push(a);
      else section.patterns[def.id] = a.patternIndex;
      renderPatternBars(); touch();
    };
    bar.append(use);
    const len = document.createElement('select');
    len.setAttribute('aria-label', 'pattern length in steps');
    for (const L of PATTERN_LENGTHS) {
      const opt = document.createElement('option');
      opt.value = L; opt.textContent = `${L} steps`;
      if (project.units[def.id].patterns[editPattern[def.id]].length === L) opt.selected = true;
      len.append(opt);
    }
    len.onchange = () => {
      const pats = project.units[def.id].patterns;
      pats[editPattern[def.id]] = resizePattern(def.id, pats[editPattern[def.id]], Number(len.value));
      renderUnitBody(def.id); touch();
    };
    bar.append(len);
  }
}

function stepCell(unitId, pattern, index) {
  const def = unitDef(unitId);
  const btn = document.createElement('button');
  btn.className = 'step' + (index % 4 === 0 ? ' beat' : '');
  btn.dataset.step = index;
  if (def.kind === 'mono') {
    const s = pattern.steps[index];
    if (s.gate) btn.classList.add(s.accent ? 'accent' : 'on');
    if (selectedStep[unitId] === index) btn.classList.add('selected');
    btn.innerHTML = (s.gate ? noteName(s.note) : '·') +
      (s.slide && s.gate ? '<span class="slide-mark">~</span>' : '');
    let startY = null, startNote = s.note, dragged = false;
    btn.addEventListener('pointerdown', (e) => {
      startY = e.clientY; startNote = pattern.steps[index].note ?? 45; dragged = false;
      btn.setPointerCapture(e.pointerId);
    });
    btn.addEventListener('pointermove', (e) => {
      if (startY == null) return;
      const semis = Math.round((startY - e.clientY) / 9);
      if (semis !== 0) {
        dragged = true;
        pattern.steps[index].note = Math.min(84, Math.max(24, startNote + semis));
        pattern.steps[index].gate = true;
        selectedStep[unitId] = index;
        renderUnitBody(unitId); touch();
      }
    });
    btn.addEventListener('pointerup', () => {
      if (!dragged) {
        if (selectedStep[unitId] === index) pattern.steps[index].gate = !pattern.steps[index].gate;
        selectedStep[unitId] = index;
        renderUnitBody(unitId); touch();
      }
      startY = null;
    });
  }
  return btn;
}

function renderUnitBody(unitId) {
  const def = unitDef(unitId);
  const els = unitEls[unitId];
  const pattern = project.units[unitId].patterns[editPattern[unitId]];
  const bars = pattern.length / STEPS_PER_BAR;
  els.grid.innerHTML = '';
  els.stepCells = {}; // step index -> [cells] for playhead
  const register = (cell, index) => (els.stepCells[index] ||= []).push(cell);

  if (def.kind === 'drum') {
    for (let b = 0; b < bars; b++) {
      const group = document.createElement('div');
      group.className = 'bar-group';
      for (const v of def.voices) {
        const row = document.createElement('div');
        row.className = 'drum-row';
        row.innerHTML = `<div class="vlabel">${v.label}</div>`;
        const steps = document.createElement('div');
        steps.className = 'steps';
        for (let i = 0; i < STEPS_PER_BAR; i++) {
          const index = b * STEPS_PER_BAR + i;
          const s = pattern.steps[v.id][index];
          const cell = document.createElement('button');
          cell.className = 'step' + (i % 4 === 0 ? ' beat' : '') +
            (s.on ? (s.accent ? ' accent' : ' on') : '');
          cell.textContent = s.accent && s.on ? '!' : '';
          cell.setAttribute('aria-label', `${v.label} step ${index + 1}`);
          cell.onclick = () => { // off -> on -> accent -> off
            if (!s.on) { s.on = true; s.accent = false; }
            else if (!s.accent) s.accent = true;
            else { s.on = false; s.accent = false; }
            renderUnitBody(unitId); touch();
          };
          register(cell, index);
          steps.append(cell);
        }
        row.append(steps);
        group.append(row);
      }
      els.grid.append(group);
    }
    els.editor.innerHTML = '<span class="hint">tap: off → on → accent → off</span>';
  } else if (def.kind === 'fx') {
    els.grid.innerHTML = '<p class="hint" style="opacity:.65;margin:4px 0">send effect — no steps of its own. ' +
      'raise the echo send on other units; this unit\'s patterns are automation presets for the throws.</p>';
    els.editor.innerHTML = '';
  } else if (def.kind === 'poly') {
    for (let b = 0; b < bars; b++) {
      const steps = document.createElement('div');
      steps.className = 'steps';
      for (let i = 0; i < STEPS_PER_BAR; i++) {
        const index = b * STEPS_PER_BAR + i;
        const st = pattern.steps[index];
        const cell = document.createElement('button');
        cell.className = 'step' + (i % 4 === 0 ? ' beat' : '') +
          (st.gate ? (st.accent ? ' accent' : ' on') : '') +
          (selectedStep[unitId] === index ? ' selected' : '');
        cell.textContent = st.gate ? noteName(st.root) + st.chord.replace('maj7', '△7').replace('min7', 'm7').replace('min', 'm').replace('maj', '').replace('dom7', '7') : '·';
        cell.onclick = () => {
          if (selectedStep[unitId] === index) st.gate = !st.gate;
          selectedStep[unitId] = index;
          renderUnitBody(unitId); touch();
        };
        register(cell, index);
        steps.append(cell);
      }
      els.grid.append(steps);
    }
    const st = pattern.steps[selectedStep[unitId]] || pattern.steps[0];
    els.editor.innerHTML = '';
    const mk = (label, fn, on = false) => {
      const btn = document.createElement('button');
      btn.textContent = label; if (on) btn.className = 'on';
      btn.onclick = () => { fn(); renderUnitBody(unitId); touch(); };
      els.editor.append(btn);
    };
    els.editor.insertAdjacentHTML('beforeend',
      `<span>step ${selectedStep[unitId] + 1}: <b>${noteName(st.root)} ${st.chord}</b></span>`);
    mk('gate', () => { st.gate = !st.gate; }, st.gate);
    mk('accent', () => { st.accent = !st.accent; }, st.accent);
    mk('chord ▸', () => {
      const types = Object.keys(CHORD_TYPES);
      st.chord = types[(types.indexOf(st.chord) + 1) % types.length];
    });
    mk('root −', () => { st.root = Math.max(24, st.root - 1); });
    mk('root +', () => { st.root = Math.min(84, st.root + 1); });
    mk('oct −', () => { st.root = Math.max(24, st.root - 12); });
    mk('oct +', () => { st.root = Math.min(84, st.root + 12); });
    mk(`len ${st.lengthSteps}`, () => {
      const lens = [1, 2, 4, 8, 16];
      st.lengthSteps = lens[(lens.indexOf(st.lengthSteps) + 1) % lens.length];
    });
    els.editor.insertAdjacentHTML('beforeend',
      '<span class="hint">tap a step to select, tap again for gate</span>');
  } else {
    for (let b = 0; b < bars; b++) {
      const steps = document.createElement('div');
      steps.className = 'steps';
      for (let i = 0; i < STEPS_PER_BAR; i++) {
        const index = b * STEPS_PER_BAR + i;
        const cell = stepCell(unitId, pattern, index);
        register(cell, index);
        steps.append(cell);
      }
      els.grid.append(steps);
    }
    const s = pattern.steps[selectedStep[unitId]] || pattern.steps[0];
    els.editor.innerHTML = '';
    const mk = (label, fn, on = false) => {
      const btn = document.createElement('button');
      btn.textContent = label; if (on) btn.className = 'on';
      btn.onclick = () => { fn(); renderUnitBody(unitId); touch(); };
      els.editor.append(btn);
    };
    els.editor.insertAdjacentHTML('beforeend',
      `<span>step ${selectedStep[unitId] + 1}: <b>${noteName(s.note)}</b></span>`);
    mk('gate', () => { s.gate = !s.gate; }, s.gate);
    mk('accent', () => { s.accent = !s.accent; }, s.accent);
    mk('slide ~', () => { s.slide = !s.slide; }, s.slide);
    mk('note −', () => { s.note = Math.max(24, (s.note ?? 45) - 1); });
    mk('note +', () => { s.note = Math.min(84, (s.note ?? 45) + 1); });
    mk('oct −', () => { s.note = Math.max(24, (s.note ?? 45) - 12); });
    mk('oct +', () => { s.note = Math.min(84, (s.note ?? 45) + 12); });
    els.editor.insertAdjacentHTML('beforeend',
      '<span class="hint">tap a step to select, tap again for gate, drag ↕ for pitch</span>');
  }
  renderLane(unitId);
}

function renderLane(unitId) {
  const def = unitDef(unitId);
  const els = unitEls[unitId];
  const pattern = project.units[unitId].patterns[editPattern[unitId]];
  els.lane.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'ahead';
  const toggle = document.createElement('button');
  toggle.textContent = laneOpen[unitId] ? 'automation ▾' : 'automation ▸';
  toggle.onclick = () => { laneOpen[unitId] = !laneOpen[unitId]; renderLane(unitId); };
  head.append(toggle);
  els.lane.append(head);
  if (!laneOpen[unitId]) return;

  const sel = document.createElement('select');
  sel.setAttribute('aria-label', 'automation parameter');
  for (const p of def.params.filter((x) => x.type === 'number')) {
    const opt = document.createElement('option');
    opt.value = p.id; opt.textContent = p.label;
    if (laneParam[unitId] === p.id) opt.selected = true;
    sel.append(opt);
  }
  sel.onchange = () => { laneParam[unitId] = sel.value; renderLane(unitId); };
  head.append(sel);
  const clear = document.createElement('button');
  clear.textContent = 'clear lane';
  clear.onclick = () => { delete pattern.automation[laneParam[unitId]]; renderLane(unitId); touch(); };
  head.append(clear);
  head.insertAdjacentHTML('beforeend',
    '<span class="hint">drag bars to set breakpoints (value holds until the next); alt-tap clears one</span>');

  const p = paramDef(unitId, laneParam[unitId]);
  const log = p.min > 0 && p.max / p.min > 50;
  const toNorm = (v) => log
    ? (Math.log(v) - Math.log(p.min)) / (Math.log(p.max) - Math.log(p.min))
    : (v - p.min) / (p.max - p.min);
  const fromNorm = (n) => clampParam(unitId, p.id, log
    ? Math.exp(Math.log(p.min) + n * (Math.log(p.max) - Math.log(p.min)))
    : p.min + n * (p.max - p.min));
  const lane = pattern.automation[p.id] ||= Array(pattern.length).fill(null);
  els.laneCells = {};
  for (let b = 0; b < pattern.length / STEPS_PER_BAR; b++) {
    const row = document.createElement('div');
    row.className = 'lane';
    for (let i = 0; i < STEPS_PER_BAR; i++) {
      const index = b * STEPS_PER_BAR + i;
      const cell = document.createElement('div');
      cell.className = 'lane-cell';
      const fill = document.createElement('div');
      fill.className = 'fill';
      fill.style.height = lane[index] == null ? '0%' : `${toNorm(lane[index]) * 100}%`;
      if (lane[index] == null) cell.style.opacity = '.55';
      cell.append(fill);
      const setFromEvent = (e) => {
        const r = cell.getBoundingClientRect();
        const n = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
        lane[index] = fromNorm(n);
        fill.style.height = `${n * 100}%`;
        cell.style.opacity = '1';
        touch();
      };
      cell.addEventListener('pointerdown', (e) => {
        if (e.altKey) { lane[index] = null; renderLane(unitId); touch(); return; }
        cell.setPointerCapture(e.pointerId);
        setFromEvent(e);
        const move = (ev) => setFromEvent(ev);
        const up = () => {
          cell.removeEventListener('pointermove', move);
          cell.removeEventListener('pointerup', up);
        };
        cell.addEventListener('pointermove', move);
        cell.addEventListener('pointerup', up);
      });
      (els.laneCells[index] ||= []).push(cell);
      row.append(cell);
    }
    els.lane.append(row);
  }
}

function renderUnit(def) {
  const root = document.createElement('section');
  root.className = `unit unit-${def.id}`;
  root.style.setProperty('--u-bg', def.faceplate.bg);
  root.style.setProperty('--u-panel', def.faceplate.panel);
  root.style.setProperty('--u-ink', def.faceplate.ink);
  root.style.setProperty('--u-accent', def.faceplate.accent);
  root.style.setProperty('--u-led', def.faceplate.led);
  root.innerHTML = `
    <div class="unit-head">
      <span class="led"></span><h2>${def.label}</h2>
      <span class="kind">${{ mono: 'mono seq', drum: 'drum', poly: 'poly', fx: 'send fx' }[def.kind]}</span>
      <span class="tagline">${def.tagline}</span>
      ${def.id === 'd50' ? '<span class="lcd" aria-hidden="true"></span>' : ''}
      ${def.id === 're201' ? '<span class="reels" aria-hidden="true"><span class="reel"></span><span class="reel"></span></span>' : ''}
    </div>
    <div class="mixer"></div>
    <div class="knobs"></div>
    <div class="pattern-bar"></div>
    <div class="grid"></div>
    <div class="step-editor"></div>
    <div class="automation"></div>`;
  const els = {
    root, led: $('.led', root), grid: $('.grid', root),
    patternBar: $('.pattern-bar', root), editor: $('.step-editor', root),
    lane: $('.automation', root), stepCells: {}, laneCells: {},
  };
  unitEls[def.id] = els;

  // mixer: gain / pan / mute / solo, all immediate
  const mixer = $('.mixer', root);
  const m = project.units[def.id].mixer;
  mixer.innerHTML = `
    <label>gain <input type="range" min="0" max="1.5" step="0.01" value="${m.gain}" data-mix="gain"></label>
    <label>pan <input type="range" min="-1" max="1" step="0.01" value="${m.pan}" data-mix="pan"></label>
    ${def.kind === 'fx' ? '' : `<label>echo send <input type="range" min="0" max="1" step="0.01" value="${m.send || 0}" data-mix="send"></label>`}`;
  for (const input of mixer.querySelectorAll('input')) {
    input.oninput = () => {
      project.units[def.id].mixer[input.dataset.mix] = Number(input.value);
      applyMixer(def.id); touch();
    };
  }
  for (const key of ['mute', 'solo']) {
    const btn = document.createElement('button');
    btn.textContent = key;
    btn.className = m[key] ? 'on' : '';
    btn.onclick = () => {
      project.units[def.id].mixer[key] = !project.units[def.id].mixer[key];
      btn.className = project.units[def.id].mixer[key] ? 'on' : '';
      applyAllMixer(); touch(); // solo affects everyone
    };
    mixer.append(btn);
  }

  const knobs = $('.knobs', root);
  for (const p of def.params) {
    if (p.type === 'number') knobs.append(knob(def.id, p));
    else {
      const wrap = document.createElement('div');
      wrap.className = 'enum-wrap';
      const btn = document.createElement('button');
      const paint = () => { btn.textContent = project.units[def.id].params[p.id]; };
      btn.onclick = () => {
        const opts = p.options;
        const next = opts[(opts.indexOf(project.units[def.id].params[p.id]) + 1) % opts.length];
        project.units[def.id].params[p.id] = next;
        if (ctx && audioUnits[def.id].voice.setParam)
          audioUnits[def.id].voice.setParam(p.id, next, ctx.currentTime);
        paint(); touch();
      };
      paint();
      wrap.append(btn);
      wrap.insertAdjacentHTML('beforeend', `<div class="klabel" style="font-size:11px;opacity:.75">${p.label}</div>`);
      knobs.append(wrap);
    }
  }
  renderUnitBody(def.id);
  return root;
}

function renderAll() {
  $('#projectName').value = project.name;
  $('#bpm').value = project.bpm;
  $('#swing').value = project.swing;
  $('#master').value = project.master;
  const rack = $('#rack');
  rack.innerHTML = '';
  for (const def of REGISTRY) rack.append(renderUnit(def));
  renderChain();
  renderChainEditor();
  renderPatternBars();
  paintLcd();
}

function paintLcd(sectionName) {
  const lcd = $('.unit-d50 .lcd');
  if (!lcd) return;
  const preset = project.units.d50.params.preset;
  lcd.textContent = `${preset}${sectionName ? ` · ${sectionName}` : ''}`;
}

// ------------------------------------------------------- chain editor ui
// structural edits queue to the next bar while playing, apply at once
// while stopped. rename is cosmetic and immediate.
function queueEdit(fn) {
  const apply = () => {
    fn();
    currentEntryIndex = Math.min(currentEntryIndex, project.chain.length - 1);
    renderChain(); renderChainEditor(); renderPatternBars(); touch();
  };
  if (playing) pendingEdits.push(apply);
  else apply();
}
function renderChainEditor() {
  const host = $('#chainEditor');
  if (!host) return;
  host.innerHTML = '';
  const mkBtn = (label, title, fn) => {
    const b = document.createElement('button');
    b.textContent = label; b.title = title;
    b.onclick = fn;
    return b;
  };
  const chainRow = document.createElement('div');
  chainRow.className = 'editor-row';
  chainRow.insertAdjacentHTML('beforeend', '<span class="elabel">chain</span>');
  project.chain.forEach((entry, i) => {
    const wrap = document.createElement('span');
    wrap.className = 'chain-entry';
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `chain entry ${i + 1} section`);
    for (const sec of project.sections) {
      const opt = document.createElement('option');
      opt.value = sec.id; opt.textContent = sec.name;
      if (sec.id === entry.sectionId) opt.selected = true;
      sel.append(opt);
    }
    sel.onchange = () => queueEdit(() => setChainEntrySection(project, i, sel.value));
    const reps = document.createElement('input');
    reps.type = 'number'; reps.min = 1; reps.max = 64; reps.value = entry.repeats;
    reps.title = 'repeats'; reps.setAttribute('aria-label', `chain entry ${i + 1} repeats`);
    reps.onchange = () => queueEdit(() => setChainRepeats(project, i, Number(reps.value)));
    wrap.append(sel, document.createTextNode('×'), reps,
      mkBtn('↑', 'move earlier', () => queueEdit(() => moveChainEntry(project, i, -1))),
      mkBtn('↓', 'move later', () => queueEdit(() => moveChainEntry(project, i, 1))),
      mkBtn('✕', 'remove from chain', () => queueEdit(() => removeChainEntry(project, i))));
    chainRow.append(wrap);
  });
  chainRow.append(mkBtn('+ entry', 'append a chain entry',
    () => queueEdit(() => addChainEntry(project, project.sections[0].id))));
  host.append(chainRow);

  const secRow = document.createElement('div');
  secRow.className = 'editor-row';
  secRow.insertAdjacentHTML('beforeend', '<span class="elabel">sections</span>');
  for (const sec of project.sections) {
    const wrap = document.createElement('span');
    wrap.className = 'chain-entry';
    const name = document.createElement('input');
    name.type = 'text'; name.value = sec.name; name.maxLength = 40;
    name.setAttribute('aria-label', 'section name');
    name.onchange = () => {
      if (renameSection(project, sec.id, name.value)) { renderChain(); renderPatternBars(); touch(); }
      else name.value = sec.name;
    };
    const bars = document.createElement('input');
    bars.type = 'number'; bars.min = 1; bars.max = 16; bars.value = sec.bars;
    bars.title = 'bars'; bars.setAttribute('aria-label', `${sec.name} bars`);
    bars.onchange = () => queueEdit(() => setSectionBars(project, sec.id, Number(bars.value)));
    wrap.append(name, bars, document.createTextNode('bars'));
    secRow.append(wrap);
  }
  secRow.append(mkBtn('+ section', 'add a section (patterns default to pattern 1)',
    () => queueEdit(() => addSection(project))));
  host.append(secRow);
}

// ---------------------------------------------------------------- playhead

let lastDrawnStep = -1;
function clearPlayhead() {
  document.querySelectorAll('.playhead').forEach((el) => el.classList.remove('playhead'));
  document.querySelectorAll('.led.lit').forEach((el) => el.classList.remove('lit'));
  document.querySelectorAll('.section-chip.playing').forEach((el) => el.classList.remove('playing'));
  lastDrawnStep = -1;
}
function drawPlayhead() {
  if (!playing) return;
  const now = ctx.currentTime;
  let current = null;
  for (const s of scheduled) if (s.time <= now) current = s;
  if (current && current.position.globalStep !== lastDrawnStep) {
    lastDrawnStep = current.position.globalStep;
    const pos = current.position;
    clearPlayheadKeepStep();
    document.querySelectorAll('.section-chip').forEach((chip) =>
      chip.classList.toggle('playing', Number(chip.dataset.entry) === pos.entryIndex));
    $('#position').textContent =
      `${pos.section.name} · repeat ${pos.repeatIndex + 1} · bar ${pos.barInSection + 1} · step ${pos.stepInBar + 1}`;
    paintLcd(pos.section.name);
    for (const def of REGISTRY) {
      const els = unitEls[def.id];
      const { patternIndex, patternStep } = pos.units[def.id];
      els.led.classList.toggle('lit', pos.stepInBar % 4 === 0);
      if (editPattern[def.id] === patternIndex) {
        els.stepCells[patternStep]?.forEach((c) => c.classList.add('playhead'));
        els.laneCells?.[patternStep]?.forEach((c) => c.classList.add('playhead'));
      }
    }
  }
  requestAnimationFrame(drawPlayhead);
}
function clearPlayheadKeepStep() {
  document.querySelectorAll('.playhead').forEach((el) => el.classList.remove('playhead'));
}

// ------------------------------------------------------------------ wiring

$('#playBtn').onclick = () => (playing ? stop() : play());
$('#recBtn').onclick = (e) => {
  recAuto = !recAuto;
  e.currentTarget.classList.toggle('on', recAuto);
  e.currentTarget.textContent = recAuto ? '● rec auto' : '○ rec auto';
};
$('#loopBtn').onclick = (e) => {
  loopSection = !loopSection;
  e.currentTarget.classList.toggle('on', loopSection);
};
$('#bpm').oninput = (e) => {
  project.bpm = Math.min(240, Math.max(40, Number(e.target.value) || 120));
  touch();
};
$('#swing').oninput = (e) => { project.swing = Number(e.target.value); touch(); };
$('#master').oninput = (e) => {
  project.master = Number(e.target.value);
  // while stopped the master stays down (stop means silence);
  // play() restores it to the project level
  if (masterGain && playing)
    masterGain.gain.setTargetAtTime(project.master, ctx.currentTime, 0.02);
  touch();
};
$('#exportBtn').onclick = () => {
  const blob = new Blob([serializeProject(project)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${project.name.replace(/[^\w-]+/g, '-').toLowerCase()}.rack.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    project = deserializeProject(await file.text());
    for (const u of REGISTRY) { editPattern[u.id] = 0; selectedStep[u.id] = 0; }
    renderAll(); applyAllMixer(); touch();
  } catch (err) {
    $('#saveState').textContent = `import failed: ${err.message}`;
  }
  e.target.value = '';
};
// replace the whole project (blank or demo). confirm first unless the
// current project is pristine demo/blank — autosave would otherwise be
// silently overwritten. export json is the keep-it-forever escape hatch.
function replaceProject(next, label) {
  const pristine = [createDemoProject(), createEmptyProject()]
    .some((p) => serializeProject(p) === serializeProject(project));
  if (!pristine && !confirm(
    `replace the current project with ${label}?\n\n` +
    'the current project is autosaved, but this will overwrite that autosave. ' +
    'export json first if you want to keep it.')) return;
  if (playing) stop();
  project = next;
  for (const u of REGISTRY) { editPattern[u.id] = 0; selectedStep[u.id] = 0; }
  currentEntryIndex = 0;
  renderAll(); applyAllMixer(); touch();
  $('#saveState').textContent = `${label} loaded — autosaving to indexeddb`;
}
$('#emptyBtn').onclick = () => replaceProject(createEmptyProject(), 'a new empty project');
$('#resetBtn').onclick = () => replaceProject(createDemoProject(), 'the demo groove');

// ------------------------------------------------------------- wav export
// offline render of the whole chain through the same voices/events graph
// as live playback — not a second implementation. tail allowance lets
// the re-201 ring out after the last step.
let rendering = false;
async function exportWav() {
  if (rendering) return;
  rendering = true;
  const btn = $('#wavBtn');
  const label = btn.textContent;
  btn.disabled = true;
  try {
    const sampleRate = 44100;
    const duration = projectDurationSeconds(project);
    const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    comp.connect(ctx.destination);
    const master = ctx.createGain();
    master.gain.value = project.master;
    master.connect(comp);
    const units = {};
    for (const def of REGISTRY) {
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      gain.connect(pan); pan.connect(master);
      units[def.id] = { voice: createVoice(ctx, def, gain), gain, pan };
      const m = project.units[def.id].mixer;
      gain.gain.value = isAudible(project, def.id) ? m.gain : 0;
      pan.pan.value = m.pan;
    }
    for (const def of REGISTRY) {
      if (def.kind === 'fx') continue;
      const send = ctx.createGain();
      send.gain.value = isAudible(project, def.id) ? (project.units[def.id].mixer.send || 0) : 0;
      units[def.id].pan.connect(send); send.connect(units.re201.voice.input);
    }
    const { totalSteps } = chainLayout(project);
    const stepDur = stepDuration(project.bpm);
    for (let step = 0; step < totalSteps; step++) {
      const { position, events } = eventsAt(project, step);
      const time = step * stepDur + swingDelay(position.stepInBar, project.swing, project.bpm);
      const mono = new Set();
      for (const ev of events) {
        const au = units[ev.unitId];
        if (ev.kind === 'drum') au.voice.trigger(ev.voice, time, ev.params, ev.accent);
        else if (ev.kind === 'fx') au.voice.applyStepParams(ev.params, time);
        else { au.voice.noteOn(ev, time, stepDur); mono.add(ev.unitId); }
      }
      for (const def of REGISTRY) {
        if (def.kind !== 'mono' || mono.has(def.id)) continue;
        const { pattern, patternStep } = position.units[def.id];
        units[def.id].voice.applyStepParams(
          resolvedParams(project, def.id, pattern, patternStep), time);
      }
    }
    // indeterminate progress with elapsed time (suspend checkpoints
    // stall in some headless/background contexts; honesty over %)
    const t0 = Date.now();
    btn.textContent = 'rendering…';
    const ticker = setInterval(() => {
      btn.textContent = `rendering… ${Math.round((Date.now() - t0) / 1000)}s`;
    }, 1000);
    let buffer;
    try { buffer = await ctx.startRendering(); }
    finally { clearInterval(ticker); }
    const wav = encodeWav({
      sampleRate,
      channels: [buffer.getChannelData(0), buffer.getChannelData(1)],
    });
    const blob = new Blob([wav], { type: 'audio/wav' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name.replace(/[^\w-]+/g, '-').toLowerCase()}.wav`;
    a.click();
    URL.revokeObjectURL(a.href);
    $('#saveState').textContent =
      `exported wav: ${duration.toFixed(1)}s incl. ${WAV_TAIL_SECONDS}s echo tail`;
  } catch (err) {
    $('#saveState').textContent = `wav export failed: ${err.message}`;
  } finally {
    rendering = false;
    btn.disabled = false;
    btn.textContent = label;
  }
}
$('#wavBtn').onclick = exportWav;

$('#projectName').onchange = (e) => {
  const name = e.target.value.trim().slice(0, 80);
  if (name) { project.name = name; touch(); }
  e.target.value = project.name;
};

// --------------------------------------------------------------- keyboard
// space play/stop · [ ] section jump · l loop · r rec auto ·
// 1-9 mute units in rack order · shift+1-9 solo. never while typing,
// never with modifier keys (browser shortcuts stay the browser's).
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t.matches?.('input, textarea, select, [contenteditable]')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') {
    e.preventDefault();
    playing ? stop() : play();
  } else if (e.key === '[' || e.key === ']') {
    const n = project.chain.length;
    const next = ((currentEntryIndex + (e.key === ']' ? 1 : -1)) % n + n) % n;
    if (playing) { pendingJumpEntry = next; renderChain(); }
    else { currentEntryIndex = next; renderChain(); renderPatternBars(); }
  } else if (e.key === 'l') $('#loopBtn').click();
  else if (e.key === 'r') $('#recBtn').click();
  else if (/^[1-9]$/.test(e.key) || /^[!@#$%^&*(]$/.test(e.key)) {
    const idx = '123456789!@#$%^&*('.indexOf(e.key) % 9;
    const def = REGISTRY[idx];
    if (!def) return;
    const key = e.shiftKey ? 'solo' : 'mute';
    project.units[def.id].mixer[key] = !project.units[def.id].mixer[key];
    applyAllMixer(); renderAll(); touch();
  }
});

loadAutosave().then((restored) => {
  renderAll();
  if (restored) $('#saveState').textContent = 'restored autosave from indexeddb — restore demo for the factory groove, new empty project for a blank rack';
});
