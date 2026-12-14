// app.js — rack ui + lookahead scheduler engine.
// pure resolution lives in core.js; voices in voices.js; this file wires
// them to the webaudio clock and the dom. no framework, no network deps.

import {
  REGISTRY, unitDef, paramDef, clampParam, makePattern, resizePattern,
  PATTERN_LENGTHS, STEPS_PER_BAR, chainLayout, chainEnded, resolvePosition, eventsAt,
  isAudible, stepDuration, swingDelay, serializeProject, deserializeProject,
  resolvedParams, recordAutomation, CHORD_TYPES, createEmptyProject,
  addSection, duplicateSection, renameSection, setSectionBars, addChainEntry, removeChainEntry,
  moveChainEntry, setChainRepeats, setChainEntrySection,
  encodeWav, projectDurationSeconds, WAV_TAIL_SECONDS,
  classifyStepGesture, toggleStepGate, placeStepPitch, paintGateState,
  chordNotes, phraseTriggerMap, hauntedToPlayback,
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
let editEntryIndex = null; // chain entry being edited (pattern assignment target)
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

// ------------------------------------------------------------- phrase lane
// generated-voice phrases loaded locally inside the project file,
// triggered per section through the vp-330 strip (mixer + re-201 send
// apply). haunted dial smears formant/ensemble; timing never moves.
const phraseBuffers = new Map(); // id -> { buffer, dataLen }
const activePhrases = new Set();
let phraseMapCache = { sig: null, map: null, totalSteps: 0 };
window.__phraseStarts = 0; // headless verification hook

function base64ToBytes(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function decodePhrases(audioCtx) {
  for (const ph of project.phrases || []) {
    const have = phraseBuffers.get(ph.id);
    if (have && have.dataLen === ph.data.length) continue;
    try {
      const buffer = await audioCtx.decodeAudioData(base64ToBytes(ph.data).buffer);
      phraseBuffers.set(ph.id, { buffer, dataLen: ph.data.length });
    } catch { /* undecodable phrase stays silent, rack keeps playing */ }
  }
}
function currentPhraseMap() {
  const sig = JSON.stringify([project.chain,
    project.sections.map((x) => [x.id, x.bars, x.phrase])]);
  if (phraseMapCache.sig !== sig) {
    phraseMapCache = { sig, map: phraseTriggerMap(project),
                       totalSteps: chainLayout(project).totalSteps };
  }
  return phraseMapCache;
}
// one phrase voice: dry + formant ghost (ensemble chorus) into the
// vp-330 strip, plus a haunted-scaled extra throw into the re-201.
function playPhrase(audioCtx, trig, time, dest, echoIn, track) {
  const entry = phraseBuffers.get(trig.phraseId);
  if (!entry || trig.offsetSec >= entry.buffer.duration) return null;
  const h = hauntedToPlayback(trig.haunted);
  const src = audioCtx.createBufferSource();
  src.buffer = entry.buffer;
  const out = audioCtx.createGain();
  out.gain.value = trig.gain;
  const dry = audioCtx.createGain(); dry.gain.value = h.dry;
  src.connect(dry); dry.connect(out);
  if (h.formant > 0.01) {
    const bp = audioCtx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = h.formantHz; bp.Q.value = h.formantQ;
    const ghost = audioCtx.createGain(); ghost.gain.value = h.formant;
    const delay = audioCtx.createDelay(0.05); delay.delayTime.value = 0.016;
    const lfo = audioCtx.createOscillator(); lfo.frequency.value = 0.6;
    const lfoGain = audioCtx.createGain(); lfoGain.gain.value = 0.006 * h.ensemble;
    lfo.connect(lfoGain); lfoGain.connect(delay.delayTime);
    src.connect(bp); bp.connect(delay); delay.connect(ghost); ghost.connect(out);
    lfo.start(time); lfo.stop(time + entry.buffer.duration + 0.1);
    src._lfo = lfo;
  }
  out.connect(dest);
  if (echoIn && h.send > 0.01) {
    const send = audioCtx.createGain(); send.gain.value = h.send * 0.5;
    out.connect(send); send.connect(echoIn);
  }
  src.start(time, trig.offsetSec);
  window.__phraseStarts++;
  if (track) {
    activePhrases.add(src);
    src.onended = () => activePhrases.delete(src);
  }
  return src;
}
function stopPhrases() {
  for (const src of activePhrases) {
    try { src.stop(); } catch {}
    try { src._lfo?.stop(); } catch {}
  }
  activePhrases.clear();
}

// --------------------------------------------------------------- scheduler
// lookahead loop over the webaudio clock. bar-quantized changes (section
// jumps, pattern assignments) apply when the next bar-start step is
// scheduled; mutes/knobs/step edits are immediate for future steps.

function scheduleStep(globalStep, stepTime) {
  const { position, events } = eventsAt(project, globalStep);
  for (const ev of events) ev.params = applyGrabOverrides(ev.unitId, ev.params);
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
      applyGrabOverrides(def.id, resolvedParams(project, def.id, pattern, patternStep)), time);
  }
  const { map, totalSteps } = currentPhraseMap();
  const trigs = map.get(((globalStep % totalSteps) + totalSteps) % totalSteps);
  if (trigs) for (const trig of trigs)
    playPhrase(ctx, trig, time, audioUnits.vp330.gain,
               audioUnits.re201.voice.input, true);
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

let endTimer = null;
function tick() {
  while (nextStepTime < ctx.currentTime + 0.12) {
    if (chainEnded(project, nextGlobalStep) && !loopSection) {
      // hard ending: last step already scheduled; let tails decay,
      // then stop cleanly instead of wrapping to the top of the chain.
      clearInterval(timer);
      const waitMs = Math.max(0, (nextStepTime - ctx.currentTime + 2.5) * 1000);
      endTimer = setTimeout(() => { if (playing) stop(); }, waitMs);
      return;
    }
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
  await decodePhrases(ctx);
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
  motorTargetStep = -1; motorTargets = null;
  kickMotor();
  requestAnimationFrame(drawPlayhead);
}
function stop() {
  // stop means silence (oz, dec 13: the echo kept feedback-looping).
  // halt the scheduler, drop queued jumps/assignments, kill sustained
  // voices, flush the re-201 delay line, and ramp the master down fast
  // so already-scheduled lookahead notes land in silence.
  playing = false;
  clearInterval(timer);
  clearTimeout(endTimer); endTimer = null;
  stopPhrases();
  pendingJumpEntry = null;
  pendingAssignments = [];
  if (ctx) {
    for (const def of REGISTRY)
      audioUnits[def.id].voice.allNotesOff?.(ctx.currentTime);
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  }
  scheduled.length = 0;
  $('#playBtn').textContent = '▶ start';
  $('#playBtn').classList.remove('playing');
  document.body.classList.remove('playing');
  $('#position').textContent = 'stopped';
  clearPlayhead();
  kickMotor(); // knobs ease back to their manual values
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
  const i = editEntryIndex ?? (playing ? currentEntryIndex : 0);
  return entries[Math.min(i, entries.length - 1)].sectionId;
}

// + section / duplicate: appends to the END of the chain, so it is safe
// to apply immediately even while playing (nothing already scheduled
// moves); playback continues and the new section becomes the edit target.
function appendSection(section) {
  project.chain.push({ sectionId: section.id, repeats: 1 });
  editEntryIndex = project.chain.length - 1;
  if (!playing) currentEntryIndex = editEntryIndex;
  renderChain(); renderChainEditor(); renderPatternBars(); touch();
  $('#position').textContent = `editing ${section.name} — added to chain`;
}
const addSectionToChain = () => appendSection(addSection(project));
function duplicateCurrentSection() {
  const dup = duplicateSection(project, currentSectionId());
  if (dup) appendSection(dup);
}

let chainSig = null;
function renderChain() {
  const chain = $('#chain');
  // perf: chip clicks only move the queued class; rebuild the strip
  // only when the chain structure actually changed
  const sig = project.chain.map((c) => {
    const sec = project.sections.find((x) => x.id === c.sectionId);
    return `${c.sectionId}:${sec?.name}×${c.repeats}`;
  }).join('|');
  if (sig === chainSig && chain.childElementCount) {
    chain.querySelectorAll('.section-chip').forEach((chip) =>
      chip.classList.toggle('queued', Number(chip.dataset.entry) === pendingJumpEntry));
    return;
  }
  chainSig = sig;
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
      editEntryIndex = i;
      if (!playing) { currentEntryIndex = i; renderChain(); renderPatternBars(); renderPhrasePanel(); return; }
      pendingJumpEntry = i;
      renderChain(); renderPatternBars(); renderPhrasePanel();
    };
    chain.append(btn);
  });
  // unmissable: adding a section lives in the chain strip itself,
  // not buried in the editor panel (oz couldn't find it — our failure)
  const add = document.createElement('button');
  add.id = 'addSectionBtn';
  add.className = 'add-section-btn';
  add.textContent = '+ section';
  add.title = 'add a new section to the end of the chain and edit it';
  add.onclick = addSectionToChain;
  const dup = document.createElement('button');
  dup.id = 'dupSectionBtn';
  dup.className = 'add-section-btn dup';
  dup.textContent = 'duplicate section';
  dup.title = 'copy the section being edited and append it to the chain';
  dup.onclick = duplicateCurrentSection;
  chain.append(add, dup);
}

// rotary control: drag vertically OR horizontally to turn, wheel
// adjusts, shift = fine, double-click/tap resets to default. this is
// the only continuous control on the faceplates — no native sliders.
function makeRotary(el, { min, max, get, set, def, log = false, onTurn, onGrab, onRelease }) {
  const toNorm = (v) => log
    ? (Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min))
    : (v - min) / (max - min);
  const fromNorm = (n) => log
    ? Math.exp(Math.log(min) + n * (Math.log(max) - Math.log(min)))
    : min + n * (max - min);
  const clamp01 = (n) => Math.min(1, Math.max(0, n));
  const paint = () => {
    el.style.setProperty('--rot', `${-135 + toNorm(get()) * 270}deg`);
    el.setAttribute('aria-valuenow', String(Math.round(get() * 1000) / 1000));
  };
  const apply = (n) => { set(fromNorm(clamp01(n))); paint(); onTurn?.(); };
  let lastX = null, lastY = null, lastTap = 0;
  el.addEventListener('pointerdown', (e) => {
    const now = performance.now();
    if (now - lastTap < 350) { // double-tap resets (dblclick covers mouse)
      set(def); paint(); onTurn?.();
      lastTap = 0; lastX = lastY = null;
      return;
    }
    lastTap = now;
    lastX = e.clientX; lastY = e.clientY;
    onGrab?.();
    el.setPointerCapture(e.pointerId);
    el.classList.add('turning');
    el.closest('.knob-wrap, .mini-knob-wrap')?.classList.add('turning');
  });
  el.addEventListener('pointermove', (e) => {
    if (lastX == null) return;
    const travel = (lastY - e.clientY) + (e.clientX - lastX);
    lastX = e.clientX; lastY = e.clientY;
    if (travel) apply(toNorm(get()) + travel / (e.shiftKey ? 900 : 170));
  });
  const release = () => {
    if (lastX != null) onRelease?.();
    lastX = lastY = null;
    el.classList.remove('turning');
    el.closest('.knob-wrap, .mini-knob-wrap')?.classList.remove('turning');
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('dblclick', () => { set(def); paint(); onTurn?.(); });
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    apply(toNorm(get()) - Math.sign(e.deltaY) * (e.shiftKey ? 0.004 : 0.04));
  }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    apply(toNorm(get()) + dir * (e.shiftKey ? 0.004 : 0.03));
  });
  paint();
  paint.isGrabbed = () => lastX != null;
  return paint;
}

const buzz = () => { try { navigator.vibrate?.(2); } catch { /* no haptics, fine */ } };

// ------------------------------------------------------- motorized knobs
// oz, dec 13: "if you automate a parameter it should make the
// corresponding knob moove". during playback every unit-param knob is
// motorized: its pointer eases toward the same resolved automation
// value the audio is using (resolvedParams at the sounding step —
// single source of truth, no parallel math). grabbing a knob wins
// over automation for as long as the hand is on it (audio included:
// scheduleStep overrides grabbed params with the manual value); on
// release the knob eases back to the automation target, no snap.
// on stop, knobs settle back to their manual/base values.
// mixer mini-knobs and transport swing/master have no automation
// lanes in the data model, so there is nothing to motorize there.
let motorKnobs = []; // rebuilt by renderAll: {unitId, paramId, range, entry}
const grabbedParams = new Map(); // unitId -> Set(paramId) currently held
function setGrabbed(unitId, paramId, held) {
  if (!grabbedParams.has(unitId)) grabbedParams.set(unitId, new Set());
  if (held) grabbedParams.get(unitId).add(paramId);
  else grabbedParams.get(unitId).delete(paramId);
}
// user hand wins over automation in the audio path too, while held
function applyGrabOverrides(unitId, params) {
  const held = grabbedParams.get(unitId);
  if (!held?.size) return params;
  const out = { ...params };
  for (const pid of held) out[pid] = project.units[unitId].params[pid];
  return out;
}
let motorRaf = null, motorLastTs = 0, motorTargets = null, motorTargetStep = -1;
function motorFrame(ts) {
  motorRaf = null;
  const dt = Math.min(0.1, Math.max(0.001, (ts - motorLastTs) / 1000 || 0.016));
  motorLastTs = ts;
  if (playing && ctx) {
    const now = ctx.currentTime;
    let current = null;
    for (const sch of scheduled) if (sch.time <= now) current = sch;
    if (current && current.position.globalStep !== motorTargetStep) {
      motorTargetStep = current.position.globalStep;
      motorTargets = {};
      for (const def of REGISTRY) {
        const { pattern, patternStep } = current.position.units[def.id];
        motorTargets[def.id] = resolvedParams(project, def.id, pattern, patternStep);
      }
    }
  }
  let settling = false;
  const ease = 1 - Math.exp(-dt * 14); // motor slew: fast, no snap
  for (const mk of motorKnobs) {
    if (mk.isGrabbed()) continue; // the hand is in charge
    const target = playing
      ? (motorTargets?.[mk.unitId]?.[mk.paramId] ?? mk.manual())
      : mk.manual(); // stopped: settle at the base/manual value
    const diff = target - mk.display;
    if (Math.abs(diff) <= mk.range * 0.0005) {
      if (mk.display !== target) { mk.display = target; mk.paintDisplay(); }
      continue;
    }
    settling = true;
    mk.display += diff * ease;
    if (Math.abs(target - mk.display) <= mk.range * 0.0005) mk.display = target;
    mk.paintDisplay();
  }
  if (playing || settling) motorRaf = requestAnimationFrame(motorFrame);
}
function kickMotor() {
  if (motorRaf == null) { motorLastTs = performance.now(); motorRaf = requestAnimationFrame(motorFrame); }
}

function knob(unitId, p) {
  const wrap = document.createElement('div');
  wrap.className = 'knob-wrap';
  const log = p.min > 0 && p.max / p.min > 50;
  const fmt = (v) => p.max >= 100 ? String(Math.round(v)) : v.toFixed(2).replace(/0$/, '');
  wrap.innerHTML = `<div class="knob" tabindex="0" role="slider" aria-label="${p.label}"
      aria-valuemin="${p.min}" aria-valuemax="${p.max}"
      title="drag to turn · shift fine · double-click resets"></div>
    <div class="klabel">${p.label}</div><div class="kval"></div>`;
  const el = $('.knob', wrap), val = $('.kval', wrap);
  // display value: what the pointer shows. manual value lives in
  // project params; automation motors the display during playback.
  const entry = {
    unitId, paramId: p.id, range: p.max - p.min,
    display: project.units[unitId].params[p.id],
    manual: () => project.units[unitId].params[p.id],
    isGrabbed: () => false, paintDisplay: () => {},
  };
  const paintVal = (showReadout = false) => {
    const v = entry.display;
    const text = fmt(v) + (p.unit ? ` ${p.unit}` : '');
    if (val.textContent !== text) val.textContent = text;
    if (showReadout) {
      const readout = unitEls[unitId]?.readout;
      const rtext = `${p.label} ${text}`;
      if (readout && readout.textContent !== rtext) readout.textContent = rtext;
    }
  };
  const set = (v) => {
    const clamped = clampParam(unitId, p.id, v);
    project.units[unitId].params[p.id] = clamped;
    entry.display = clamped; // the hand is in charge while it turns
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
    paintVal(true); touch();
  };
  const paint = makeRotary(el, {
    min: p.min, max: p.max, log, def: p.default,
    get: () => entry.display, set,
    onGrab: () => setGrabbed(unitId, p.id, true),
    onRelease: () => { setGrabbed(unitId, p.id, false); kickMotor(); },
  });
  entry.isGrabbed = paint.isGrabbed;
  let lastPainted = null;
  entry.paintDisplay = () => {
    if (lastPainted != null &&
        Math.abs(entry.display - lastPainted) <= entry.range * 0.0005) return;
    lastPainted = entry.display;
    paint(); paintVal();
  };
  motorKnobs.push(entry);
  paintVal();
  wrap._paint = () => {
    entry.display = entry.manual(); lastPainted = null;
    paint(); paintVal();
  };
  return wrap;
}

// small rotary for mixer strips + transport (gain/pan/send/swing/master)
function miniKnob(label, { min, max, get, set, def, fmt = (v) => v.toFixed(2) }) {
  const wrap = document.createElement('div');
  wrap.className = 'mini-knob-wrap';
  wrap.innerHTML = `<div class="knob mini" tabindex="0" role="slider" aria-label="${label}"
      aria-valuemin="${min}" aria-valuemax="${max}"
      title="drag to turn · shift fine · double-click resets"></div>
    <div class="klabel">${label}</div><div class="kval"></div>`;
  const el = $('.knob', wrap), val = $('.kval', wrap);
  const paintVal = () => { val.textContent = fmt(get()); };
  const paint = makeRotary(el, {
    min, max, def, get,
    set: (v) => { set(Math.min(max, Math.max(min, v))); paintVal(); },
  });
  paintVal();
  wrap._paint = () => { paint(); paintVal(); };
  return wrap;
}

const patternBarSig = {};
function renderPatternBars() {
  const section = project.sections.find((s) => s.id === currentSectionId());
  for (const def of REGISTRY) {
    const bar = unitEls[def.id]?.patternBar;
    if (!bar) continue;
    const structSig = project.units[def.id].patterns
      .map((x) => `${x.name}:${x.length}`).join('|');
    if (patternBarSig[def.id] === structSig && bar.childElementCount) {
      // fast path: only edit/in-section highlights + use-label move
      const pats = project.units[def.id].patterns;
      [...bar.querySelectorAll(':scope > button')].forEach((btn, i) => {
        if (i < pats.length) {
          btn.classList.toggle('on', editPattern[def.id] === i);
          btn.classList.toggle('in-section', section.patterns[def.id] === i);
        }
      });
      const use = bar.querySelector('.use-btn');
      if (use) use.textContent = `use in “${section.name}”`;
      bar.querySelectorAll('.len-bank button').forEach((b) =>
        b.classList.toggle('on',
          pats[editPattern[def.id]].length === Number(b.textContent)));
      continue;
    }
    patternBarSig[def.id] = structSig;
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
    use.className = 'use-btn';
    use.textContent = `use in “${section.name}”`;
    use.title = 'assign the edited pattern to the current section (lands on the next bar)';
    use.onclick = () => {
      const sec = project.sections.find((x) => x.id === currentSectionId());
      const a = { unitId: def.id, patternIndex: editPattern[def.id], sectionId: sec.id };
      if (playing) pendingAssignments.push(a);
      else sec.patterns[def.id] = a.patternIndex;
      renderPatternBars(); touch();
    };
    bar.append(use);
    const lenBank = document.createElement('span');
    lenBank.className = 'len-bank';
    lenBank.setAttribute('aria-label', 'pattern length in steps');
    for (const L of PATTERN_LENGTHS) {
      const b = document.createElement('button');
      b.textContent = `${L}`;
      b.title = `${L} steps`;
      b.className = project.units[def.id].patterns[editPattern[def.id]].length === L ? 'on' : '';
      b.onclick = () => {
        const pats = project.units[def.id].patterns;
        pats[editPattern[def.id]] = resizePattern(def.id, pats[editPattern[def.id]], L);
        renderUnitBody(def.id); renderPatternBars(); touch();
      };
      lenBank.append(b);
    }
    bar.append(lenBank);
  }
}

// audition a step while stopped (audio already unlocked): tap/drag
// note entry you can hear. while playing the sequencer owns the voice,
// so no audition — no double-triggering.
function auditionStep(unitId, pattern, index) {
  if (playing || !ctx || ctx.state !== 'running') return;
  const def = unitDef(unitId);
  const st = pattern.steps[index];
  if (!st.gate) return;
  const params = resolvedParams(project, unitId, pattern, index);
  const ev = def.kind === 'poly'
    ? { unitId, kind: 'poly', notes: chordNotes(st), root: st.root, chord: st.chord,
        accent: !!st.accent, gateSteps: 2, params }
    : { unitId, kind: 'mono', note: st.note, accent: !!st.accent, slide: false,
        gateSteps: 2, params };
  audioUnits[unitId].voice.noteOn(ev, ctx.currentTime + 0.01, stepDuration(project.bpm));
}

// one-tap note entry (oz, dec 13: tap-then-tap-again is "super
// annoying"). semantics for mono + chord steps:
//   tap            -> toggle gate immediately, and select the step
//   drag vertical  -> place-then-adjust pitch/root (gate stays on)
//   drag sideways  -> paint gate state across steps (first cell toggles
//                     itself, that state paints; from empty = notes on,
//                     from gated = erase)
// accent/slide/chord controls for the selected step live in the editor
// strip — selection happens on the same tap that gates, so they are
// always one tap away, never a prerequisite.
// repaint one gate cell in place (perf: a tap must not rebuild the
// whole unit body — that was the sluggishness oz felt)
function paintGateCell(unitId, index) {
  const pattern = project.units[unitId].patterns[editPattern[unitId]];
  const st = pattern.steps[index];
  const cell = unitEls[unitId]?.stepCells?.[index]?.[0];
  if (!cell || !st) return;
  const def = unitDef(unitId);
  cell.classList.toggle('on', st.gate && !st.accent);
  cell.classList.toggle('accent', st.gate && !!st.accent);
  cell.classList.toggle('selected', selectedStep[unitId] === index);
  cell.innerHTML = (st.gate
    ? (def.kind === 'poly' ? chordLabel(st) : noteName(st.note)) : '·') +
    (st.slide && st.gate ? '<span class="slide-mark">~</span>' : '');
}
function selectStep(unitId, index) {
  const prev = selectedStep[unitId];
  selectedStep[unitId] = index;
  if (prev !== index) paintGateCell(unitId, prev);
  paintGateCell(unitId, index);
}

function attachGateStep(cell, unitId, pattern, index, pitchField, defaultPitch, labelOf) {
  const st = pattern.steps[index];
  let startX = null, startY = null, startPitch = defaultPitch;
  let mode = null; // null (undecided/tap) | 'pitch' | 'paint'
  let lastAuditioned = null;
  const paintCell = () => {
    cell.classList.toggle('on', st.gate && !st.accent);
    cell.classList.toggle('accent', st.gate && !!st.accent);
    cell.classList.toggle('selected', selectedStep[unitId] === index);
    cell.innerHTML = (st.gate ? labelOf(st) : '·') +
      (st.slide && st.gate ? '<span class="slide-mark">~</span>' : '');
  };
  cell.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    startX = e.clientX; startY = e.clientY;
    startPitch = st[pitchField] ?? defaultPitch;
    mode = null; lastAuditioned = null;
    cell.setPointerCapture(e.pointerId);
  });
  cell.addEventListener('pointermove', (e) => {
    if (startX == null) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (!mode) {
      const g = classifyStepGesture(dx, dy);
      if (g === 'tap') return;
      mode = g;
      selectStep(unitId, index);
      if (mode === 'paint') {
        startPaint({ kind: 'gate', unitId, gate: paintGateState(st.gate), visited: new Set() });
        applyPaint(cell);
        return;
      }
      buzz(); // pitch drag engaged: note is being placed
    }
    if (mode === 'pitch') {
      const pitch = placeStepPitch(st, pitchField, startPitch, dy);
      paintCell();
      const readout = unitEls[unitId]?.readout;
      if (readout) readout.textContent =
        `step ${index + 1} ${labelOf(st)}`;
      if (pitch !== lastAuditioned) { lastAuditioned = pitch; auditionStep(unitId, pattern, index); }
      touch();
    }
    // paint mode: document pointermove paints cells under the pointer
  });
  const finish = (cancelled) => {
    if (startX == null) return;
    const wasMode = mode;
    startX = startY = null; mode = null;
    if (wasMode === 'paint') return; // document pointerup re-renders
    if (!wasMode && !cancelled) {
      // one tap: gate toggles NOW, selection rides along
      toggleStepGate(st);
      selectStep(unitId, index);
      buzz();
      if (st.gate) auditionStep(unitId, pattern, index);
    } else {
      paintCell();
    }
    renderStepEditor(unitId); touch();
  };
  cell.addEventListener('pointerup', () => finish(false));
  cell.addEventListener('pointercancel', () => finish(true));
  cell.onclick = (e) => { // keyboard activation only; pointer handled above
    if (e.detail !== 0) return;
    toggleStepGate(st);
    selectStep(unitId, index);
    renderStepEditor(unitId); touch();
  };
}

function stepCell(unitId, pattern, index) {
  const btn = document.createElement('button');
  btn.className = 'step' + (index % 4 === 0 ? ' beat' : '');
  btn.dataset.step = index;
  btn.dataset.unit = unitId;
  btn.dataset.paint = 'gate';
  btn.setAttribute('aria-label', `step ${index + 1}`);
  const s = pattern.steps[index];
  if (s.gate) btn.classList.add(s.accent ? 'accent' : 'on');
  if (selectedStep[unitId] === index) btn.classList.add('selected');
  btn.innerHTML = (s.gate ? noteName(s.note) : '·') +
    (s.slide && s.gate ? '<span class="slide-mark">~</span>' : '');
  attachGateStep(btn, unitId, pattern, index, 'note', 45, (st) => noteName(st.note));
  return btn;
}

const chordLabel = (st) => noteName(st.root) + st.chord
  .replace('maj7', '△7').replace('min7', 'm7').replace('min', 'm')
  .replace('maj', '').replace('dom7', '7');

// drag across steps to paint, like hardware sequencers. the first cell
// decides the painted state; cells update in place (no re-render, so
// the drag never loses its target).
let paint = null;
function startPaint(p) {
  paint = p;
  // cache this unit's cell rects once; hit-testing cached rects is far
  // cheaper than elementFromPoint over a 1200-node document per move
  paint.rects = [...document.querySelectorAll(
    `.unit-${p.unitId} .step[data-paint]`)].map((c) => ({ c, r: c.getBoundingClientRect() }));
}
function applyPaint(cell) {
  if (!paint || !cell || paint.visited.has(cell)) return;
  paint.visited.add(cell);
  const unitId = cell.dataset.unit;
  const index = Number(cell.dataset.step);
  const pattern = project.units[unitId].patterns[editPattern[unitId]];
  if (paint.kind === 'drum') {
    const st = pattern.steps[cell.dataset.voice][index];
    st.on = paint.state.on; st.accent = paint.state.accent;
    cell.className = 'step' + (index % 4 === 0 ? ' beat' : '') +
      (st.on ? (st.accent ? ' accent' : ' on') : '');
    cell.textContent = st.accent && st.on ? '!' : '';
  } else {
    const st = pattern.steps[index];
    st.gate = paint.gate;
    selectStep(unitId, index);
    cell.classList.toggle('on', st.gate && !st.accent);
    cell.classList.toggle('accent', st.gate && !!st.accent);
    const label = st.root != null ? chordLabel(st) : noteName(st.note);
    cell.childNodes[0].textContent = st.gate ? label : '·';
  }
  buzz();
  touch();
}
document.addEventListener('pointermove', (e) => {
  if (!paint) return;
  const hit = paint.rects?.find(({ r }) =>
    e.clientX >= r.left && e.clientX <= r.right &&
    e.clientY >= r.top && e.clientY <= r.bottom);
  if (hit) applyPaint(hit.c);
});
document.addEventListener('pointerup', () => {
  if (paint) {
    const u = paint.unitId; paint = null;
    if (u && unitDef(u).kind !== 'drum') renderStepEditor(u);
  }
});
document.addEventListener('pointercancel', () => { paint = null; });


// step editor strip only — taps/drags repaint this + one cell, never
// the whole unit body (perf pass, oz: "ever so slightly sluggish")
function renderStepEditor(unitId) {
  const def = unitDef(unitId);
  const els = unitEls[unitId];
  if (!els) return;
  const pattern = project.units[unitId].patterns[editPattern[unitId]];
  if (def.kind === 'poly') {
    const st = pattern.steps[selectedStep[unitId]] || pattern.steps[0];
    els.editor.innerHTML = '';
    const mk = (label, fn, on = false) => {
      const btn = document.createElement('button');
      btn.textContent = label; if (on) btn.className = 'on';
      btn.setAttribute('aria-pressed', String(!!on));
      btn.onclick = () => { fn(); paintGateCell(unitId, selectedStep[unitId]); renderStepEditor(unitId); touch(); };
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
      '<span class="hint">tap = chord on/off · drag ↕ root · drag ↔ paint</span>');
  } else if (def.kind === 'mono') {
    const s = pattern.steps[selectedStep[unitId]] || pattern.steps[0];
    els.editor.innerHTML = '';
    const mk = (label, fn, on = false) => {
      const btn = document.createElement('button');
      btn.textContent = label; if (on) btn.className = 'on';
      btn.setAttribute('aria-pressed', String(!!on));
      btn.onclick = () => { fn(); paintGateCell(unitId, selectedStep[unitId]); renderStepEditor(unitId); touch(); };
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
      '<span class="hint">tap = note on/off · drag ↕ pitch · drag ↔ paint</span>');
  }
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
          cell.dataset.unit = unitId;
          cell.dataset.voice = v.id;
          cell.dataset.step = index;
          cell.dataset.paint = 'drum';
          const cycle = () => { // off -> on -> accent -> off
            if (!s.on) { s.on = true; s.accent = false; }
            else if (!s.accent) s.accent = true;
            else { s.on = false; s.accent = false; }
          };
          cell.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            cycle();
            startPaint({ kind: 'drum', unitId, state: { on: s.on, accent: s.accent }, visited: new Set() });
            applyPaint(cell);
          });
          cell.onclick = (e) => { // keyboard activation only; pointer handled above
            if (e.detail !== 0) return;
            cycle();
            cell.className = 'step' + (i % 4 === 0 ? ' beat' : '') +
              (s.on ? (s.accent ? ' accent' : ' on') : '');
            cell.textContent = s.accent && s.on ? '!' : '';
            touch();
          };
          register(cell, index);
          steps.append(cell);
        }
        row.append(steps);
        group.append(row);
      }
      els.grid.append(group);
    }
    els.editor.innerHTML = '<span class="hint">tap: off → on → accent → off · drag across steps to paint</span>';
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
        cell.textContent = st.gate ? chordLabel(st) : '·';
        cell.dataset.unit = unitId;
        cell.dataset.step = index;
        cell.dataset.paint = 'gate';
        cell.setAttribute('aria-label', `step ${index + 1}`);
        // same one-tap semantics as mono: tap toggles gate + selects,
        // drag ↕ moves the root, drag ↔ paints gates
        attachGateStep(cell, unitId, pattern, index, 'root', 57, chordLabel);
        register(cell, index);
        steps.append(cell);
      }
      els.grid.append(steps);
    }
    renderStepEditor(unitId);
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
    renderStepEditor(unitId);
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

  const numeric = def.params.filter((x) => x.type === 'number');
  const sel = document.createElement('button');
  sel.className = 'param-cycle';
  sel.setAttribute('aria-label', 'automation parameter');
  sel.textContent = `param: ${numeric.find((x) => x.id === laneParam[unitId])?.label} ▸`;
  sel.title = 'tap to cycle automation parameter';
  sel.onclick = () => {
    const i = numeric.findIndex((x) => x.id === laneParam[unitId]);
    laneParam[unitId] = numeric[(i + 1) % numeric.length].id;
    renderLane(unitId);
  };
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
      <span class="face-readout" aria-hidden="true"></span>
      ${def.id === 'd50' ? '<span class="lcd" aria-hidden="true"></span>' : ''}
      ${def.id === 're201' ? '<span class="reels" aria-hidden="true"><span class="reel"></span><span class="reel"></span></span>' : ''}
    </div>
    <div class="mixer"></div>
    <div class="knobs"></div>
    <div class="pattern-bar"></div>
    <div class="grid"></div>
    <div class="step-editor"></div>
    ${def.id === 'vp330' ? '<div class="phrase-lane"></div>' : ''}
    <div class="automation"></div>`;
  const els = {
    root, led: $('.led', root), grid: $('.grid', root),
    patternBar: $('.pattern-bar', root), editor: $('.step-editor', root),
    lane: $('.automation', root), readout: $('.face-readout', root),
    phraseLane: $('.phrase-lane', root),
    stepCells: {}, laneCells: {},
  };
  unitEls[def.id] = els;

  // mixer: gain / pan / mute / solo, all immediate
  const mixer = $('.mixer', root);
  const m = project.units[def.id].mixer;
  const mixKnob = (label, key, min, max, deflt, fmt) => miniKnob(label, {
    min, max, def: deflt, fmt,
    get: () => project.units[def.id].mixer[key] || 0,
    set: (v) => { project.units[def.id].mixer[key] = v; applyMixer(def.id); touch(); },
  });
  mixer.append(
    mixKnob('gain', 'gain', 0, 1.5, 0.8),
    mixKnob('pan', 'pan', -1, 1, 0, (v) => v === 0 ? 'c' : (v < 0 ? `l${Math.round(-v * 10)}` : `r${Math.round(v * 10)}`)),
  );
  if (def.kind !== 'fx') mixer.append(mixKnob('echo send', 'send', 0, 1, 0));
  for (const key of ['mute', 'solo']) {
    const btn = document.createElement('button');
    btn.textContent = key;
    btn.className = `switch-btn ${key}` + (m[key] ? ' on' : '');
    btn.setAttribute('aria-pressed', String(!!m[key]));
    btn.onclick = () => {
      project.units[def.id].mixer[key] = !project.units[def.id].mixer[key];
      btn.classList.toggle('on', project.units[def.id].mixer[key]);
      btn.setAttribute('aria-pressed', String(project.units[def.id].mixer[key]));
      buzz();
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
  els.visible = true;
  unitObserver.observe(root);
  root._unitId = def.id;
  return root;
}
const unitObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const els = unitEls[e.target._unitId];
    if (els) els.visible = e.isIntersecting;
    e.target.classList.toggle('offscreen', !e.isIntersecting);
  }
}, { rootMargin: '120px' });

// vp-330 phrase lane panel: assign a locally-loaded phrase to the
// section being edited, haunted dial per section. phrases embed in
// the project file (base64) — private projects stay one local file.
function renderPhrasePanel() {
  const host = unitEls.vp330?.phraseLane;
  if (!host) return;
  host.innerHTML = '';
  const section = project.sections.find((x) => x.id === currentSectionId());
  const phrases = project.phrases || [];
  const label = document.createElement('span');
  label.className = 'plabel';
  label.textContent = 'phrase lane';
  host.append(label);
  const cycle = document.createElement('button');
  const cur = section?.phrase;
  cycle.textContent = cur
    ? `“${section.name}”: ${phrases.find((x) => x.id === cur.phraseId)?.name || cur.phraseId} ▸`
    : `“${section?.name}”: no phrase ▸`;
  cycle.title = 'tap to cycle this section’s phrase (none, then each loaded phrase)';
  cycle.onclick = () => {
    if (!section) return;
    const ids = [null, ...phrases.map((x) => x.id)];
    const next = ids[(ids.indexOf(cur?.phraseId ?? null) + 1) % ids.length];
    section.phrase = next
      ? { phraseId: next, atStep: 0, offsetSec: 0, gain: 0.9, haunted: 0.5 }
      : null;
    renderPhrasePanel(); touch();
  };
  host.append(cycle);
  if (cur) {
    const step = (text, fn) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.onclick = () => { fn(); renderPhrasePanel(); touch(); };
      host.append(b);
    };
    const h = document.createElement('span');
    h.textContent = `haunted ${Math.round(cur.haunted * 100)}%`;
    host.append(h);
    step('haunted −', () => { cur.haunted = Math.max(0, +(cur.haunted - 0.1).toFixed(2)); });
    step('haunted +', () => { cur.haunted = Math.min(1, +(cur.haunted + 0.1).toFixed(2)); });
    const g = document.createElement('span');
    g.textContent = `gain ${cur.gain.toFixed(2)}`;
    host.append(g);
    step('gain −', () => { cur.gain = Math.max(0, +(cur.gain - 0.1).toFixed(2)); });
    step('gain +', () => { cur.gain = Math.min(1.5, +(cur.gain + 0.1).toFixed(2)); });
  }
  const load = document.createElement('button');
  load.textContent = '+ load phrase audio';
  load.title = 'embed a local audio file as a phrase (stays in the project file, never uploaded)';
  const file = document.createElement('input');
  file.type = 'file'; file.accept = 'audio/*'; file.hidden = true;
  load.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const id = `phrase-${Date.now().toString(36)}`;
    project.phrases = [...phrases,
      { id, name: f.name.slice(0, 80), mime: f.type || 'audio/wav', data: btoa(bin) }];
    phraseBuffers.delete(id);
    renderPhrasePanel(); touch();
  };
  host.append(load, file);
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = phrases.length
    ? `${phrases.length} phrase(s) embedded in this project file`
    : 'no phrases loaded — import a private project or load audio';
  host.append(hint);
}

function renderAll() {
  $('#projectName').value = project.name;
  paintBpm();
  swingKnob._paint();
  masterKnob._paint();
  const rack = $('#rack');
  rack.innerHTML = '';
  motorKnobs = []; grabbedParams.clear();
  for (const def of REGISTRY) rack.append(renderUnit(def));
  renderChain();
  renderChainEditor();
  renderPatternBars();
  renderPhrasePanel();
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
    if (editEntryIndex != null)
      editEntryIndex = Math.min(editEntryIndex, project.chain.length - 1);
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
    const secName = project.sections.find((x) => x.id === entry.sectionId)?.name || '?';
    const sel = mkBtn(`${secName} ▸`, 'tap to cycle section', () => queueEdit(() => {
      const idx = project.sections.findIndex((x) => x.id === entry.sectionId);
      setChainEntrySection(project, i, project.sections[(idx + 1) % project.sections.length].id);
    }));
    sel.className = 'param-cycle';
    sel.setAttribute('aria-label', `chain entry ${i + 1} section`);
    const reps = document.createElement('span');
    reps.className = 'stepper';
    reps.append(
      mkBtn('−', 'fewer repeats', () => queueEdit(() => setChainRepeats(project, i, entry.repeats - 1))),
      Object.assign(document.createElement('span'), { textContent: `×${entry.repeats}`, className: 'stepper-val' }),
      mkBtn('+', 'more repeats', () => queueEdit(() => setChainRepeats(project, i, entry.repeats + 1))),
    );
    wrap.append(sel, reps,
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
    const bars = document.createElement('span');
    bars.className = 'stepper';
    bars.append(
      mkBtn('−', 'fewer bars', () => queueEdit(() => setSectionBars(project, sec.id, sec.bars - 1))),
      Object.assign(document.createElement('span'), { textContent: `${sec.bars}`, className: 'stepper-val' }),
      mkBtn('+', 'more bars', () => queueEdit(() => setSectionBars(project, sec.id, sec.bars + 1))),
    );
    wrap.append(name, bars, document.createTextNode('bars'));
    secRow.append(wrap);
  }
  secRow.append(mkBtn('+ section', 'add a section and append it to the chain',
    addSectionToChain));
  host.append(secRow);
}

// ---------------------------------------------------------------- playhead

let lastDrawnStep = -1;
let lastPlayheadEls = [], lastLitLeds = [], lastPlayingChip = null, lastLcdSection = null;
function clearPlayhead() {
  for (const el of lastPlayheadEls) el.classList.remove('playhead');
  for (const el of lastLitLeds) el.classList.remove('lit');
  lastPlayheadEls = []; lastLitLeds = [];
  lastPlayingChip?.classList.remove('playing'); lastPlayingChip = null;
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
    for (const el of lastPlayheadEls) el.classList.remove('playhead');
    lastPlayheadEls = [];
    const chip = document.querySelector(
      `.section-chip[data-entry="${pos.entryIndex}"]`);
    if (chip !== lastPlayingChip) {
      lastPlayingChip?.classList.remove('playing');
      chip?.classList.add('playing');
      lastPlayingChip = chip;
    }
    const posText =
      `${pos.section.name} · repeat ${pos.repeatIndex + 1} · bar ${pos.barInSection + 1} · step ${pos.stepInBar + 1}`;
    const posEl = $('#position');
    if (posEl.textContent !== posText) posEl.textContent = posText;
    if (pos.section.name !== lastLcdSection) {
      lastLcdSection = pos.section.name;
      paintLcd(pos.section.name);
    }
    for (const def of REGISTRY) {
      const els = unitEls[def.id];
      if (!els || els.visible === false) continue; // offscreen: no dom churn
      const { patternIndex, patternStep } = pos.units[def.id];
      const lit = pos.stepInBar % 4 === 0;
      if (els.led.classList.contains('lit') !== lit) {
        els.led.classList.toggle('lit', lit);
        if (lit) lastLitLeds.push(els.led);
      }
      if (editPattern[def.id] === patternIndex) {
        for (const c of els.stepCells[patternStep] || []) {
          c.classList.add('playhead'); lastPlayheadEls.push(c);
        }
        for (const c of els.laneCells?.[patternStep] || []) {
          c.classList.add('playhead'); lastPlayheadEls.push(c);
        }
      }
    }
  }
  requestAnimationFrame(drawPlayhead);
}

// ------------------------------------------------------------------ wiring

$('#playBtn').onclick = () => (playing ? stop() : play());
$('#recBtn').onclick = (e) => {
  recAuto = !recAuto;
  e.currentTarget.classList.toggle('on', recAuto);
  e.currentTarget.setAttribute('aria-pressed', String(recAuto));
  buzz();
};
$('#loopBtn').onclick = (e) => {
  loopSection = !loopSection;
  e.currentTarget.classList.toggle('on', loopSection);
  e.currentTarget.setAttribute('aria-pressed', String(loopSection));
  buzz();
};
const paintBpm = () => { $('#bpmVal').textContent = String(Math.round(project.bpm)); };
const bumpBpm = (d) => {
  project.bpm = Math.min(240, Math.max(40, Math.round(project.bpm) + d));
  paintBpm(); touch();
};
$('#bpmDown').onclick = () => bumpBpm(-1);
$('#bpmUp').onclick = () => bumpBpm(1);
$('#bpmDown').ondblclick = () => bumpBpm(-10);
$('#bpmUp').ondblclick = () => bumpBpm(10);
const swingKnob = miniKnob('swing', {
  min: 0, max: 0.75, def: 0,
  get: () => project.swing,
  set: (v) => { project.swing = v; touch(); },
});
const masterKnob = miniKnob('master', {
  min: 0, max: 1, def: 0.8,
  get: () => project.master,
  set: (v) => {
    project.master = v;
    // while stopped the master stays down (stop means silence);
    // play() restores it to the project level
    if (masterGain && playing)
      masterGain.gain.setTargetAtTime(project.master, ctx.currentTime, 0.02);
    touch();
  },
});
$('#transportKnobs').append(swingKnob, masterKnob);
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
  currentEntryIndex = 0; editEntryIndex = null;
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
    await decodePhrases(ctx);
    for (const [step, trigs] of phraseTriggerMap(project))
      for (const trig of trigs)
        playPhrase(ctx, trig, step * stepDur, units.vp330.gain,
                   units.re201.voice.input, false);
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
    editEntryIndex = next;
    if (playing) { pendingJumpEntry = next; renderChain(); renderPatternBars(); }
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
