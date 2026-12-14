// demo.js — the original demo groove that ships with the rack.
// written for this rack, in a minor, at 118bpm. it is not the cover:
// no cover melody, lyrics, or data anywhere in here (RACK-SPEC.md slice 1).
// its job is to prove the section dynamics on first play:
// void (sparse, muted, space) -> stack (everything, filter open) -> void.

import { makePattern, normalizeProject } from './core.js';

// drum pattern from compact rows: 'x' hit, 'X' accented hit, '.' rest.
// rows are per-bar strings; length must divide the pattern length.
function drumPattern(unitId, name, length, rows) {
  const pat = makePattern(unitId, name, length);
  for (const [voice, row] of Object.entries(rows)) {
    const cells = row.replace(/\s/g, '');
    for (let i = 0; i < length; i++) {
      const c = cells[i % cells.length];
      pat.steps[voice][i] = { on: c === 'x' || c === 'X', accent: c === 'X' };
    }
  }
  return pat;
}

// mono pattern from tokens: 'a1' note, 'a1!' accent, 'a1~' slide into it,
// 'a1!~' both, '.' rest (gate off, note remembered). sharps: 'f#2'.
const NOTE_BASE = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
function monoPattern(unitId, name, length, tokens) {
  const pat = makePattern(unitId, name, length);
  const list = tokens.trim().split(/\s+/);
  let lastNote = 45;
  for (let i = 0; i < length; i++) {
    const tok = list[i % list.length];
    if (tok === '.') { pat.steps[i] = { note: lastNote, gate: false, accent: false, slide: false }; continue; }
    const m = tok.match(/^([a-g])(#|b)?(\d)(!)?(~)?$/);
    if (!m) throw new Error(`bad demo token "${tok}"`);
    let semis = NOTE_BASE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    lastNote = 12 * (Number(m[3]) + 1) + semis;
    pat.steps[i] = { note: lastNote, gate: true, accent: !!m[4], slide: !!m[5] };
  }
  return pat;
}

// chord pattern from tokens: 'am7' 'f△7'... written as root+type:
// 'a:min7' 'f:maj7' 'c:maj' '.' rest. optional ! accent, /len gate steps.
function chordPattern(unitId, name, length, tokens) {
  const pat = makePattern(unitId, name, length);
  const list = tokens.trim().split(/\s+/);
  for (let i = 0; i < length; i++) {
    const tok = list[i % list.length];
    if (tok === '.') continue;
    const m = tok.match(/^([a-g])(#|b)?(\d):(\w+?)(!)?(?:\/(\d+))?$/);
    if (!m) throw new Error(`bad demo chord token "${tok}"`);
    let semis = NOTE_BASE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    pat.steps[i] = {
      root: 12 * (Number(m[3]) + 1) + semis, chord: m[4],
      gate: true, accent: !!m[5], lengthSteps: m[6] ? Number(m[6]) : 4,
    };
  }
  return pat;
}

// automation lane from [step, value] breakpoints; null elsewhere
// (value holds from its breakpoint until the next one).
function lane(length, points) {
  const out = Array(length).fill(null);
  for (const [step, value] of points) out[step] = value;
  return out;
}

export function createDemoProject() {
  // --- tr-808: void stomps vs stack pulse
  const tr808void = drumPattern('tr808', 'void stomp', 16, {
    bd: 'X.......x.......',
    cp: '....X.......X...',
    lt: '..............x.',
    ch: '..x...x...x...x.',
  });
  const tr808stack = drumPattern('tr808', 'stack pulse', 16, {
    bd: 'X.....x...X.....',
    sd: '....x.......x...',
    cp: '....X.......X..x',
    lt: '..........x.....',
    ch: 'x.x.x.x.x.x.x.xx',
    oh: '..............x.',
  });

  // --- tr-909: silent in the void (empty pattern), drive in the stack
  const tr909void = drumPattern('tr909', 'held breath', 16, {});
  const tr909stack = drumPattern('tr909', 'accusation', 16, {
    bd: 'X...x...X...x...',
    sd: '....X.......X...',
    cp: '....x.......x..X',
    ch: '..x...x...x...x.',
    oh: '......x.......x.',
    rd: 'x...x...x...x...',
  });

  // --- tb-303 (a): the riff. void = 32 steps, sparse, filter shut.
  // stack = driving 16ths with slides, filter lane climbing each bar.
  const tb303avoid = monoPattern('tb303a', 'ticking in a void', 32,
    'a1 . . . . . c2 . . . . e2 . . d2 . a1 . . . . . g1 . . . . e2 . . . .');
  tb303avoid.automation.cutoff = lane(32, [[0, 240], [16, 320]]);
  tb303avoid.automation.resonance = lane(32, [[0, 14]]);
  const tb303astack = monoPattern('tb303a', 'the argument', 16,
    'a1! a1 c2 a1 e2~ d2 c2 a1! g1 a1 c2! d2 e2~ g2 e2 d2~');
  tb303astack.automation.cutoff = lane(16, [[0, 900], [4, 1600], [8, 2400], [12, 3400]]);
  tb303astack.automation.resonance = lane(16, [[0, 16], [8, 19]]);

  // --- tb-303 (b): near-silent in the void, answering stabs in the stack
  const tb303bvoid = monoPattern('tb303b', 'one eyebrow raised', 16,
    '. . . . . . . . . . . . . . a2! .');
  const tb303bstack = monoPattern('tb303b', 'counter-riff', 32,
    '. . a2! . . . e3~ d3 . . c3! . . . b2 . . . a2! . . . g2~ e2 . . d2! . . . e2 .');
  tb303bstack.automation.cutoff = lane(32, [[0, 1400], [16, 2200]]);

  // --- tr-606: silent void, nervous hats from the needle on
  const tr606void = drumPattern('tr606', 'held breath', 16, {});
  const tr606needle = drumPattern('tr606', 'nerves', 16, {
    ch: '..x...x...x...xx', oh: '..............x.', sd: '.......x........',
  });
  const tr606stack = drumPattern('tr606', 'ghost percussion', 16, {
    ch: 'x.xx.x.xxx.xx.x.', oh: '......x.......x.', ht: '..........x.....',
    lt: '..............x.', sd: '...x......x.....',
  });

  // --- sh-101: needling pre-chorus line, sub cry in the stack
  const sh101void = monoPattern('sh101', 'held breath', 16,
    '. . . . . . . . . . . . . . . .');
  const sh101needle = monoPattern('sh101', 'needling', 32,
    'a2 . e3 . a2 . c3~ b2 . a2 . e3 . g2~ a2 . a2 . e3 . a2 . d3~ c3 . b2 . e3 . g2 . a2~ . .');
  sh101needle.automation.cutoff = lane(32, [[0, 900], [16, 2400]]);
  const sh101stack = monoPattern('sh101', 'sub cry', 16,
    'a1! . . a1 . . c2~ . . e2 . . d2~ . . .');
  sh101stack.automation.cutoff = lane(16, [[0, 1600], [8, 3200]]);

  // --- d-50: glass pads bloom in the stack, one breath in the needle
  const d50void = chordPattern('d50', 'held breath', 16, '. . . . . . . . . . . . . . . .');
  const d50needle = chordPattern('d50', 'first breath', 16,
    'a2:min7/8 . . . . . . . f2:maj7/8 . . . . . . .');
  const d50stack = chordPattern('d50', 'glass bloom', 16,
    'a2:min7/8 . . . . . . . f2:maj7/4 . . . g2:dom7/4 . . .');

  // --- vp-330: choir enters with the stack
  const vp330void = chordPattern('vp330', 'held breath', 16, '. . . . . . . . . . . . . . . .');
  const vp330needle = chordPattern('vp330', 'humming', 16,
    'a3:min7/16 . . . . . . . . . . . . . . .');
  const vp330stack = chordPattern('vp330', 'full choir', 16,
    'a3:min7/8 . . . . . . . f3:maj7/4 . . . g3:dom7/4 . . .');
  vp330stack.automation.balance = lane(16, [[0, 0.8], [8, 0.45]]);

  // --- re-201: automation presets — short throws, then the room eats itself
  const re201void = makePattern('re201', 'distant room', 16);
  re201void.automation.feedback = lane(16, [[0, 0.35]]);
  re201void.automation.delayTime = lane(16, [[0, 0.51]]);
  const re201needle = makePattern('re201', 'throws lengthen', 16);
  re201needle.automation.feedback = lane(16, [[0, 0.45], [8, 0.55]]);
  re201needle.automation.delayTime = lane(16, [[0, 0.38]]);
  const re201stack = makePattern('re201', 'eating the room', 16);
  re201stack.automation.feedback = lane(16, [[0, 0.5], [12, 0.68]]);
  re201stack.automation.delayTime = lane(16, [[0, 0.29]]);

  return normalizeProject({
    version: 1,
    name: 'demo groove — void / needle / stack',
    bpm: 118,
    swing: 0.06,
    master: 0.85,
    units: {
      tr808: {
        params: { tune: 0, decay: 1.1, tone: 0.55, accentAmt: 0.8 },
        mixer: { gain: 0.8, pan: 0, mute: false, solo: false, send: 0.12 },
        patterns: [tr808void, tr808stack],
      },
      tr909: {
        params: { tune: 0, decay: 0.9, tone: 0.75, accentAmt: 0.7 },
        mixer: { gain: 0.65, pan: 0, mute: false, solo: false, send: 0.08 },
        patterns: [tr909void, tr909stack],
      },
      tb303a: {
        params: { cutoff: 700, resonance: 13, envmod: 0.6, decay: 0.32, accentAmt: 0.8, tune: 0, waveform: 'sawtooth' },
        mixer: { gain: 0.7, pan: -0.15, mute: false, solo: false, send: 0.25 },
        patterns: [tb303avoid, tb303astack],
      },
      tb303b: {
        params: { cutoff: 1200, resonance: 10, envmod: 0.45, decay: 0.28, accentAmt: 0.7, tune: 0, waveform: 'square' },
        mixer: { gain: 0.55, pan: 0.2, mute: false, solo: false, send: 0.3 },
        patterns: [tb303bvoid, tb303bstack],
      },
      tr606: {
        params: { tune: 2, decay: 0.9, tone: 0.7, accentAmt: 0.7 },
        mixer: { gain: 0.5, pan: 0.25, mute: false, solo: false, send: 0.15 },
        patterns: [tr606void, tr606needle, tr606stack],
      },
      sh101: {
        params: { cutoff: 1500, resonance: 7, envmod: 0.45, decay: 0.35, sub: 0.55, pwm: 0.35, glide: 0.09, tune: 0, waveform: 'sawtooth' },
        mixer: { gain: 0.55, pan: -0.25, mute: false, solo: false, send: 0.3 },
        patterns: [sh101void, sh101needle, sh101stack],
      },
      d50: {
        params: { cutoff: 4200, resonance: 2, brightness: 0.65, attack: 0.01, release: 1.4, detune: 7, preset: 'glass pad' },
        mixer: { gain: 0.6, pan: 0, mute: false, solo: false, send: 0.2 },
        patterns: [d50void, d50needle, d50stack],
      },
      vp330: {
        params: { balance: 0.65, attack: 0.35, release: 1.5, ensemble: 0.7, tone: 0.6, vowel: 'a' },
        mixer: { gain: 0.55, pan: 0, mute: false, solo: false, send: 0.35 },
        patterns: [vp330void, vp330needle, vp330stack],
      },
      re201: {
        params: { delayTime: 0.38, feedback: 0.45, wow: 0.35, saturation: 0.4, spring: 0.25, tone: 0.55 },
        mixer: { gain: 0.7, pan: 0, mute: false, solo: false, send: 0 },
        patterns: [re201void, re201needle, re201stack],
      },
    },
    sections: [
      { id: 'void', name: 'void', bars: 2, patterns: { tr808: 0, tr909: 0, tb303a: 0, tb303b: 0, tr606: 0, sh101: 0, d50: 0, vp330: 0, re201: 0 } },
      { id: 'needle', name: 'needle', bars: 2, patterns: { tr808: 0, tr909: 0, tb303a: 1, tb303b: 0, tr606: 1, sh101: 1, d50: 1, vp330: 1, re201: 1 } },
      { id: 'stack', name: 'stack', bars: 2, patterns: { tr808: 1, tr909: 1, tb303a: 1, tb303b: 1, tr606: 2, sh101: 2, d50: 2, vp330: 2, re201: 2 } },
    ],
    chain: [
      { sectionId: 'void', repeats: 2 },
      { sectionId: 'needle', repeats: 2 },
      { sectionId: 'stack', repeats: 2 },
      { sectionId: 'void', repeats: 1 },
      { sectionId: 'stack', repeats: 2 },
    ],
  });
}
