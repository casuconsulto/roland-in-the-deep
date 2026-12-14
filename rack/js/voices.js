// voices.js — caricature synth voices, synthesized live with webaudio.
// no samples, no circuit emulation: each voice is the recognizable gesture
// of the box, drawn with oscillators, noise, filters, and envelopes.
// a voice factory per registry entry; adding a bench unit adds one here.

import { midiToFreq, effectiveFeedback, tapeSaturation } from './core.js';

const noiseBuffers = new WeakMap();
function noiseBuffer(ctx) {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}
function noise(ctx) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  return src;
}
function env(ctx, time, peak, decay, destination) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  g.connect(destination);
  return g;
}
const tuneMul = (params) => Math.pow(2, (params.tune || 0) / 12);
const toneMul = (params) => Math.pow(2, ((params.tone ?? 0.6) - 0.5) * 1.6);
const accentGain = (params, accent) => accent ? 0.75 + 0.55 * (params.accentAmt ?? 0.7) : 0.62;

// ------------------------------------------------------------- drum voices

function drum808(ctx, out) {
  let openHatGain = null;
  const chokeHat = (time) => {
    if (openHatGain) {
      openHatGain.gain.cancelScheduledValues(time);
      openHatGain.gain.setTargetAtTime(0.0001, time, 0.008);
      openHatGain = null;
    }
  };
  return {
    trigger(voice, time, params, accent) {
      const tune = tuneMul(params), tone = toneMul(params);
      const dec = params.decay ?? 1, peak = accentGain(params, accent);
      if (voice === 'bd') {
        const osc = ctx.createOscillator(), g = env(ctx, time, peak, 0.5 * dec, out);
        osc.frequency.setValueAtTime(155 * tune, time);
        osc.frequency.exponentialRampToValueAtTime(47 * tune, time + 0.11);
        osc.connect(g); osc.start(time); osc.stop(time + 0.55 * dec);
      } else if (voice === 'lt') {
        const osc = ctx.createOscillator(), g = env(ctx, time, peak * 0.8, 0.34 * dec, out);
        osc.frequency.setValueAtTime(118 * tune, time);
        osc.frequency.exponentialRampToValueAtTime(72 * tune, time + 0.09);
        osc.connect(g); osc.start(time); osc.stop(time + 0.4 * dec);
      } else if (voice === 'sd') {
        const n = noise(ctx), bp = ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 1750 * tone; bp.Q.value = 0.9;
        n.connect(bp); bp.connect(env(ctx, time, peak * 0.75, 0.17 * dec, out));
        n.start(time); n.stop(time + 0.2 * dec);
        const osc = ctx.createOscillator(), g = env(ctx, time, peak * 0.55, 0.09, out);
        osc.type = 'triangle'; osc.frequency.value = 186 * tune;
        osc.connect(g); osc.start(time); osc.stop(time + 0.1);
      } else if (voice === 'cp') {
        // three quick bursts then a tail — the handclap gesture
        const n = noise(ctx), bp = ctx.createBiquadFilter(), g = ctx.createGain();
        bp.type = 'bandpass'; bp.frequency.value = 1150 * tone; bp.Q.value = 1.6;
        g.gain.setValueAtTime(0.0001, time);
        for (let i = 0; i < 3; i++) {
          g.gain.linearRampToValueAtTime(peak * 0.8, time + i * 0.012 + 0.002);
          g.gain.exponentialRampToValueAtTime(0.02, time + i * 0.012 + 0.011);
        }
        g.gain.linearRampToValueAtTime(peak * 0.7, time + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04 + 0.3 * dec);
        n.connect(bp); bp.connect(g); g.connect(out);
        n.start(time); n.stop(time + 0.45 * dec);
      } else if (voice === 'ch' || voice === 'oh') {
        chokeHat(time);
        const n = noise(ctx), hp = ctx.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = 7200 * tone;
        const decay = (voice === 'oh' ? 0.38 : 0.045) * dec;
        const g = env(ctx, time, peak * 0.42, decay, out);
        if (voice === 'oh') openHatGain = g;
        n.connect(hp); hp.connect(g);
        n.start(time); n.stop(time + decay + 0.05);
      }
    },
  };
}

// metallic cluster: detuned squares through a bandpass — the hat/ride gesture
function metal(ctx, out, time, { freq, decay, peak }) {
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 1.1;
  const g = env(ctx, time, peak, decay, out);
  bp.connect(g);
  for (const f of [526, 800, 842, 948, 1174, 1690]) {
    const osc = ctx.createOscillator();
    osc.type = 'square'; osc.frequency.value = f;
    const og = ctx.createGain(); og.gain.value = 1 / 6;
    osc.connect(og); og.connect(bp);
    osc.start(time); osc.stop(time + decay + 0.05);
  }
  return g;
}

function drum909(ctx, out) {
  let openHatGain = null;
  const chokeHat = (time) => {
    if (openHatGain) {
      openHatGain.gain.cancelScheduledValues(time);
      openHatGain.gain.setTargetAtTime(0.0001, time, 0.008);
      openHatGain = null;
    }
  };
  return {
    trigger(voice, time, params, accent) {
      const tune = tuneMul(params), tone = toneMul(params);
      const dec = params.decay ?? 1, peak = accentGain(params, accent);
      if (voice === 'bd') {
        const osc = ctx.createOscillator(), g = env(ctx, time, peak, 0.34 * dec, out);
        osc.frequency.setValueAtTime(210 * tune, time);
        osc.frequency.exponentialRampToValueAtTime(54 * tune, time + 0.045);
        osc.connect(g); osc.start(time); osc.stop(time + 0.4 * dec);
        const n = noise(ctx), hp = ctx.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = 3500 * tone;
        n.connect(hp); hp.connect(env(ctx, time, peak * 0.5, 0.012, out));
        n.start(time); n.stop(time + 0.03);
      } else if (voice === 'sd') {
        const n = noise(ctx), bp = ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 2600 * tone; bp.Q.value = 0.7;
        n.connect(bp); bp.connect(env(ctx, time, peak * 0.8, 0.14 * dec, out));
        n.start(time); n.stop(time + 0.18 * dec);
        const osc = ctx.createOscillator(), g = env(ctx, time, peak * 0.5, 0.07, out);
        osc.type = 'triangle'; osc.frequency.value = 212 * tune;
        osc.connect(g); osc.start(time); osc.stop(time + 0.08);
      } else if (voice === 'cp') {
        const n = noise(ctx), bp = ctx.createBiquadFilter(), g = ctx.createGain();
        bp.type = 'bandpass'; bp.frequency.value = 1650 * tone; bp.Q.value = 1.4;
        g.gain.setValueAtTime(0.0001, time);
        for (let i = 0; i < 3; i++) {
          g.gain.linearRampToValueAtTime(peak * 0.75, time + i * 0.01 + 0.002);
          g.gain.exponentialRampToValueAtTime(0.02, time + i * 0.01 + 0.009);
        }
        g.gain.linearRampToValueAtTime(peak * 0.65, time + 0.033);
        g.gain.exponentialRampToValueAtTime(0.0001, time + 0.033 + 0.2 * dec);
        n.connect(bp); bp.connect(g); g.connect(out);
        n.start(time); n.stop(time + 0.3 * dec);
      } else if (voice === 'ch' || voice === 'oh') {
        chokeHat(time);
        const decay = (voice === 'oh' ? 0.3 : 0.04) * dec;
        const g = metal(ctx, out, time, { freq: 8200 * tone, decay, peak: peak * 0.3 });
        if (voice === 'oh') openHatGain = g;
      } else if (voice === 'rd') {
        metal(ctx, out, time, { freq: 6200 * tone, decay: 0.75 * dec, peak: peak * 0.26 });
      }
    },
  };
}

// ------------------------------------------------------------- mono voices
// persistent oscillator -> drive -> lowpass -> vca. slide is portamento
// with no envelope retrigger — non-negotiable (RACK-SPEC.md).

function mono303(ctx, out) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth'; osc.frequency.value = 110;
  const drive = ctx.createWaveShaper();
  const curve = new Float32Array(257);
  for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(2.2 * x); }
  drive.curve = curve;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 700; filter.Q.value = 12;
  const vca = ctx.createGain(); vca.gain.value = 0;
  osc.connect(drive); drive.connect(filter); filter.connect(vca); vca.connect(out);
  osc.start();
  let started = false;

  return {
    // called every step (even rests) so automation lanes move the filter
    // while the line breathes; note steps go through noteOn instead.
    applyStepParams(params, time) {
      filter.frequency.setTargetAtTime(params.cutoff, time, 0.03);
      filter.Q.setTargetAtTime(params.resonance, time, 0.03);
      if (osc.type !== params.waveform) osc.type = params.waveform;
    },
    setParam(id, value, time) {
      if (id === 'cutoff') filter.frequency.setTargetAtTime(value, time, 0.02);
      else if (id === 'resonance') filter.Q.setTargetAtTime(value, time, 0.02);
      else if (id === 'waveform') osc.type = value;
    },
    noteOn(event, time, stepDur) {
      const p = event.params;
      const freq = midiToFreq(event.note + (p.tune || 0));
      if (osc.type !== p.waveform) osc.type = p.waveform;
      filter.Q.setTargetAtTime(p.resonance, time, 0.02);
      const gateEnd = time + event.gateSteps * stepDur * 0.92;
      if (event.slide && started) {
        // portamento into the note; gate stays open, filter env untouched.
        // cancel the previous note's scheduled gate-off (it lands after us).
        osc.frequency.cancelScheduledValues(time);
        osc.frequency.setTargetAtTime(freq, time, 0.035);
        vca.gain.cancelScheduledValues(time);
        vca.gain.setTargetAtTime(event.accent ? 0.95 : 0.8, time, 0.02);
        filter.frequency.setTargetAtTime(p.cutoff, time, 0.05);
      } else {
        osc.frequency.cancelScheduledValues(time);
        osc.frequency.setValueAtTime(freq, time);
        const envPeak = Math.min(12000,
          p.cutoff + p.envmod * 6500 * (event.accent ? 0.8 + 0.7 * p.accentAmt : 1));
        filter.frequency.cancelScheduledValues(time);
        filter.frequency.setValueAtTime(envPeak, time);
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(60, p.cutoff), time + Math.max(0.04, p.decay));
        vca.gain.cancelScheduledValues(time);
        vca.gain.setValueAtTime(0.0001, time);
        vca.gain.linearRampToValueAtTime(event.accent ? 0.95 : 0.78, time + 0.004);
      }
      started = true;
      vca.gain.setTargetAtTime(0.0001, gateEnd, 0.018);
    },
    allNotesOff(time) {
      vca.gain.cancelScheduledValues(time);
      vca.gain.setTargetAtTime(0.0001, time, 0.02);
      started = false;
    },
  };
}

const FACTORIES = {
  tr808: drum808,
  tr909: drum909,
  tb303a: mono303,
  tb303b: mono303,
};

export function createVoice(ctx, unitDef, destination) {
  const factory = FACTORIES[unitDef.id];
  if (!factory) throw new Error(`no voice factory for ${unitDef.id}`);
  return factory(ctx, destination);
}

// ---------------------------------------------------------- slice 2 voices

function drum606(ctx, out) {
  let openHatGain = null;
  const chokeHat = (time) => {
    if (openHatGain) {
      openHatGain.gain.cancelScheduledValues(time);
      openHatGain.gain.setTargetAtTime(0.0001, time, 0.006);
      openHatGain = null;
    }
  };
  return {
    trigger(voice, time, params, accent) {
      const tune = tuneMul(params), tone = toneMul(params);
      const dec = params.decay ?? 1, peak = accentGain(params, accent) * 0.8;
      if (voice === 'bd' || voice === 'lt' || voice === 'ht') {
        const base = voice === 'bd' ? 52 : voice === 'lt' ? 84 : 118;
        const osc = ctx.createOscillator(), g = env(ctx, time, peak, (voice === 'bd' ? 0.22 : 0.16) * dec, out);
        osc.frequency.setValueAtTime(base * 2.4 * tune, time);
        osc.frequency.exponentialRampToValueAtTime(base * tune, time + 0.05);
        osc.connect(g); osc.start(time); osc.stop(time + 0.3 * dec);
      } else if (voice === 'sd') {
        const n = noise(ctx), hp = ctx.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = 1400 * tone;
        n.connect(hp); hp.connect(env(ctx, time, peak * 0.7, 0.09 * dec, out));
        n.start(time); n.stop(time + 0.12 * dec);
        const osc = ctx.createOscillator(), g = env(ctx, time, peak * 0.4, 0.05, out);
        osc.type = 'triangle'; osc.frequency.value = 330 * tune;
        osc.connect(g); osc.start(time); osc.stop(time + 0.06);
      } else if (voice === 'ch' || voice === 'oh') {
        chokeHat(time);
        const decay = (voice === 'oh' ? 0.22 : 0.03) * dec;
        const g = metal(ctx, out, time, { freq: 9500 * tone, decay, peak: peak * 0.22 });
        if (voice === 'oh') openHatGain = g;
      }
    },
  };
}

// sh-101: persistent osc + sub osc -> ir3109-flavored lowpass (steeper
// resonance peak, gentler drive than the 303) -> vca. glide is a knob,
// slide steps use it; pwm via a generated periodic wave for square.
function mono101(ctx, out) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth'; osc.frequency.value = 110;
  const sub = ctx.createOscillator();
  sub.type = 'square'; sub.frequency.value = 55;
  const subGain = ctx.createGain(); subGain.gain.value = 0.3;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 1800; filter.Q.value = 6;
  const vca = ctx.createGain(); vca.gain.value = 0;
  osc.connect(filter); sub.connect(subGain); subGain.connect(filter);
  filter.connect(vca); vca.connect(out);
  osc.start(); sub.start();
  let started = false;
  const pulseWaves = new Map();
  const pulseWave = (width) => {
    const key = Math.round(width * 20);
    if (!pulseWaves.has(key)) {
      const n = 32, real = new Float32Array(n), imag = new Float32Array(n);
      for (let k = 1; k < n; k++) imag[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * width);
      pulseWaves.set(key, ctx.createPeriodicWave(real, imag));
    }
    return pulseWaves.get(key);
  };
  const setWave = (params) => {
    if (params.waveform === 'square') osc.setPeriodicWave(pulseWave(params.pwm ?? 0.5));
    else if (osc.type !== 'sawtooth') osc.type = 'sawtooth';
  };
  return {
    applyStepParams(params, time) {
      filter.frequency.setTargetAtTime(params.cutoff, time, 0.03);
      filter.Q.setTargetAtTime(params.resonance, time, 0.03);
      subGain.gain.setTargetAtTime(0.55 * (params.sub ?? 0.5), time, 0.03);
      setWave(params);
    },
    setParam(id, value, time) {
      if (id === 'cutoff') filter.frequency.setTargetAtTime(value, time, 0.02);
      else if (id === 'resonance') filter.Q.setTargetAtTime(value, time, 0.02);
      else if (id === 'sub') subGain.gain.setTargetAtTime(0.55 * value, time, 0.02);
    },
    noteOn(event, time, stepDur) {
      const p = event.params;
      const freq = midiToFreq(event.note + (p.tune || 0));
      setWave(p);
      subGain.gain.setTargetAtTime(0.55 * (p.sub ?? 0.5), time, 0.02);
      filter.Q.setTargetAtTime(p.resonance, time, 0.02);
      const gateEnd = time + event.gateSteps * stepDur * 0.94;
      if (event.slide && started) {
        const tc = Math.max(0.005, (p.glide ?? 0.08) / 3);
        osc.frequency.cancelScheduledValues(time);
        osc.frequency.setTargetAtTime(freq, time, tc);
        sub.frequency.cancelScheduledValues(time);
        sub.frequency.setTargetAtTime(freq / 2, time, tc);
        vca.gain.cancelScheduledValues(time);
        vca.gain.setTargetAtTime(event.accent ? 0.9 : 0.75, time, 0.02);
      } else {
        osc.frequency.cancelScheduledValues(time);
        osc.frequency.setValueAtTime(freq, time);
        sub.frequency.cancelScheduledValues(time);
        sub.frequency.setValueAtTime(freq / 2, time);
        const envPeak = Math.min(14000, p.cutoff + p.envmod * 8000 * (event.accent ? 1.4 : 1));
        filter.frequency.cancelScheduledValues(time);
        filter.frequency.setValueAtTime(envPeak, time);
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(80, p.cutoff), time + Math.max(0.04, p.decay));
        vca.gain.cancelScheduledValues(time);
        vca.gain.setValueAtTime(0.0001, time);
        vca.gain.linearRampToValueAtTime(event.accent ? 0.9 : 0.72, time + 0.005);
      }
      started = true;
      vca.gain.setTargetAtTime(0.0001, gateEnd, 0.025);
    },
    allNotesOff(time) {
      vca.gain.cancelScheduledValues(time);
      vca.gain.setTargetAtTime(0.0001, time, 0.02);
      started = false;
    },
  };
}

// d-50: la-synthesis caricature. each note = synthesized pcm-ish attack
// partial (short bright burst, ours — no rom content) + sustained partials
// through a tvf lowpass with its own envelope, tva amp envelope overall.
function polyD50(ctx, out) {
  const active = new Set();
  return {
    noteOn(event, time, stepDur) {
      const p = event.params;
      const preset = p.preset || 'glass pad';
      const gate = event.gateSteps * stepDur;
      const peak = (event.accent ? 0.5 : 0.38) / Math.sqrt(event.notes.length);
      for (const note of event.notes) {
        const freq = midiToFreq(note);
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(0.0001, time);
        const atk = preset === 'pseudo-piano' ? 0.002 : Math.max(0.002, p.attack);
        amp.gain.linearRampToValueAtTime(peak, time + atk);
        const sustain = preset === 'pseudo-piano' ? peak * 0.25 : peak * 0.8;
        amp.gain.setTargetAtTime(sustain, time + atk, preset === 'pseudo-piano' ? 0.25 : 0.6);
        amp.gain.setTargetAtTime(0.0001, time + gate, Math.max(0.03, p.release / 3));
        amp.connect(out); active.add(amp);
        // tvf
        const tvf = ctx.createBiquadFilter();
        tvf.type = 'lowpass'; tvf.Q.value = p.resonance;
        tvf.frequency.setValueAtTime(Math.min(16000, p.cutoff * 2.2), time);
        tvf.frequency.exponentialRampToValueAtTime(Math.max(120, p.cutoff), time + 0.5);
        tvf.connect(amp);
        // sustained partials: two detuned saws + a sine octave
        for (const det of [-(p.detune || 0), p.detune || 0]) {
          const osc = ctx.createOscillator();
          osc.type = preset === 'breath choir' ? 'triangle' : 'sawtooth';
          osc.frequency.value = freq; osc.detune.value = det;
          const og = ctx.createGain(); og.gain.value = 0.32;
          osc.connect(og); og.connect(tvf);
          osc.start(time); osc.stop(time + gate + p.release + 0.5);
        }
        const sine = ctx.createOscillator();
        sine.type = 'sine'; sine.frequency.value = freq * 2;
        const sg = ctx.createGain(); sg.gain.value = 0.12;
        sine.connect(sg); sg.connect(tvf);
        sine.start(time); sine.stop(time + gate + p.release + 0.5);
        // attack partial: short synthesized transient, brightness = level
        if (p.brightness > 0.02) {
          const atkOsc = ctx.createOscillator();
          atkOsc.type = 'triangle';
          atkOsc.frequency.setValueAtTime(freq * 4, time);
          atkOsc.frequency.exponentialRampToValueAtTime(freq * 2, time + 0.06);
          const ag = env(ctx, time, peak * 1.6 * p.brightness, 0.09, amp);
          atkOsc.connect(ag);
          atkOsc.start(time); atkOsc.stop(time + 0.15);
          const n = noise(ctx), hp = ctx.createBiquadFilter();
          hp.type = 'highpass'; hp.frequency.value = 3000;
          n.connect(hp);
          hp.connect(env(ctx, time, peak * 0.5 * p.brightness, 0.03, amp));
          n.start(time); n.stop(time + 0.06);
        }
        setTimeout(() => active.delete(amp), (gate + p.release + 1) * 1000);
      }
    },
    allNotesOff(time) {
      for (const amp of active) {
        amp.gain.cancelScheduledValues(time);
        amp.gain.setTargetAtTime(0.0001, time, 0.03);
      }
      active.clear();
    },
  };
}

// vp-330 choir mode: detuned saw ensemble through vowel formant filters
// (choir) blended with a plain string lowpass, ensemble chorus from two
// lfo-modulated delays. phrase lane / vocoder modulator is slice 3.
const VOWELS = { a: [730, 1090, 2440], e: [530, 1840, 2480], o: [570, 840, 2410], u: [440, 1020, 2240] };
function polyVP330(ctx, out) {
  const active = new Set();
  // shared ensemble chorus
  const chorusIn = ctx.createGain();
  const chorusOut = ctx.createGain(); chorusOut.gain.value = 0.5;
  chorusIn.connect(chorusOut); chorusOut.connect(out);
  for (const rate of [0.6, 0.83]) {
    const delay = ctx.createDelay(0.05); delay.delayTime.value = 0.014;
    const lfo = ctx.createOscillator(); lfo.frequency.value = rate;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.004;
    lfo.connect(lfoGain); lfoGain.connect(delay.delayTime); lfo.start();
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    chorusIn.connect(delay); delay.connect(wet); wet.connect(out);
  }
  return {
    noteOn(event, time, stepDur) {
      const p = event.params;
      const gate = event.gateSteps * stepDur;
      const peak = (event.accent ? 0.42 : 0.33) / Math.sqrt(event.notes.length);
      const formants = VOWELS[p.vowel] || VOWELS.a;
      for (const note of event.notes) {
        const freq = midiToFreq(note);
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(0.0001, time);
        amp.gain.linearRampToValueAtTime(peak, time + Math.max(0.01, p.attack));
        amp.gain.setTargetAtTime(0.0001, time + gate, Math.max(0.03, p.release / 3));
        // ensemble amount = how much goes through the chorus vs dry out
        const dry = ctx.createGain(); dry.gain.value = 1 - 0.6 * (p.ensemble ?? 0.7);
        const wetSend = ctx.createGain(); wetSend.gain.value = 0.6 * (p.ensemble ?? 0.7) + 0.2;
        amp.connect(dry); dry.connect(out);
        amp.connect(wetSend); wetSend.connect(chorusIn);
        active.add(amp);
        // choir path: formant bandpasses
        const choirGain = ctx.createGain(); choirGain.gain.value = p.balance ?? 0.65;
        choirGain.connect(amp);
        formants.forEach((f, i) => {
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 6 - i;
          const bg = ctx.createGain(); bg.gain.value = [1, 0.6, 0.3][i];
          bp.connect(bg); bg.connect(choirGain);
          choirGain._inputs = choirGain._inputs || [];
          choirGain._inputs.push(bp);
        });
        // string path: plain lowpass
        const strings = ctx.createBiquadFilter();
        strings.type = 'lowpass';
        strings.frequency.value = 900 + 3200 * (p.tone ?? 0.6);
        const stringGain = ctx.createGain(); stringGain.gain.value = 1 - (p.balance ?? 0.65);
        strings.connect(stringGain); stringGain.connect(amp);
        for (const det of [-9, 0, 9]) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth'; osc.frequency.value = freq; osc.detune.value = det;
          const og = ctx.createGain(); og.gain.value = 0.22;
          osc.connect(og);
          og.connect(strings);
          for (const bp of choirGain._inputs) og.connect(bp);
          osc.start(time); osc.stop(time + gate + p.release + 0.5);
        }
        setTimeout(() => active.delete(amp), (gate + p.release + 1) * 1000);
      }
    },
    allNotesOff(time) {
      for (const amp of active) {
        amp.gain.cancelScheduledValues(time);
        amp.gain.setTargetAtTime(0.0001, time, 0.03);
      }
      active.clear();
    },
  };
}

// re-201: tape-echo caricature as a send effect. delay loop with
// saturation + tone lowpass in the feedback path, wow/flutter lfo on the
// delay time, cheap spring reverb (generated noise ir) in parallel.
// input is where mixer sends land; output goes to the unit's mixer strip.
//
// stop means silence: allNotesOff flushes the box — input disconnected,
// delay/spring graph rebuilt fresh so no tail can resurrect on the next
// play. resume() reconnects the input; params are preserved across the
// flush, so stopping never neuters the echo or mutates the project.
// loop safety (saturation slope, feedback cap) lives in core.js.
function fxRE201(ctx, out) {
  const input = ctx.createGain();
  const satCurve = new Float32Array(257); // odd length: exact zero at center, no DC injection into the loop
  for (let i = 0; i < 257; i++) satCurve[i] = tapeSaturation(i / 128 - 1);
  // wow/flutter lfos persist across flushes; they re-aim at each new delay
  const wowLfo = ctx.createOscillator(); wowLfo.frequency.value = 0.7;
  const flutterLfo = ctx.createOscillator(); flutterLfo.frequency.value = 6.3;
  const wowGain = ctx.createGain(); wowGain.gain.value = 0.0012;
  const flutterGain = ctx.createGain(); flutterGain.gain.value = 0.0003;
  wowLfo.connect(wowGain); wowLfo.start();
  flutterLfo.connect(flutterGain); flutterLfo.start();

  let delay, feedback, loopTone, springGain, nodes = [];
  let lastParams = { delayTime: 0.38, feedback: 0.45, wow: 0.35, tone: 0.55, spring: 0.25 };
  let flushed = false;

  function build() {
    delay = ctx.createDelay(1.5);
    const sat = ctx.createWaveShaper(); sat.curve = satCurve;
    loopTone = ctx.createBiquadFilter(); loopTone.type = 'lowpass';
    feedback = ctx.createGain();
    const wet = ctx.createGain(); wet.gain.value = 0.9;
    delay.connect(sat); sat.connect(loopTone); loopTone.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet); wet.connect(out);
    wowGain.disconnect(); flutterGain.disconnect();
    wowGain.connect(delay.delayTime); flutterGain.connect(delay.delayTime);
    // spring: generated stereo noise ir, boing approximated by ring mod
    const spring = ctx.createConvolver();
    const irLen = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++)
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6) *
          (0.7 + 0.3 * Math.sin(i / ctx.sampleRate * 2 * Math.PI * 37));
    }
    spring.buffer = ir;
    springGain = ctx.createGain();
    spring.connect(springGain); springGain.connect(out);
    nodes = [delay, sat, loopTone, feedback, wet, spring, springGain];
    if (!flushed) { input.connect(delay); input.connect(spring); }
    apply(lastParams, ctx.currentTime, true);
  }
  function apply(p, time, instant = false) {
    lastParams = { ...lastParams, ...p };
    const q = lastParams;
    const set = (param, value) => instant
      ? param.setValueAtTime(value, time)
      : param.setTargetAtTime(value, time, 0.05);
    set(delay.delayTime, q.delayTime);
    set(feedback.gain, effectiveFeedback(q.feedback));
    set(wowGain.gain, 0.004 * (q.wow ?? 0.35));
    set(flutterGain.gain, 0.001 * (q.wow ?? 0.35));
    set(loopTone.frequency, 700 + 5200 * (q.tone ?? 0.55));
    set(springGain.gain, 0.9 * (q.spring ?? 0.25));
  }
  build();
  return {
    input,
    applyStepParams: (p, time) => apply(p, time),
    setParam(id, value, time) { apply({ [id]: value }, time); },
    // stop: cut the input, tear the loop down, rebuild it empty.
    // the fresh delay line holds no audio, so nothing can ring or
    // resurrect; params survive in lastParams for the next play.
    allNotesOff() {
      flushed = true;
      try { input.disconnect(); } catch { /* already disconnected */ }
      for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } }
      build();
    },
    resume() {
      if (!flushed) return;
      flushed = false;
      // rebuild once more so input lands on a guaranteed-empty line
      for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } }
      build();
    },
  };
}

Object.assign(FACTORIES, {
  tr606: drum606,
  sh101: mono101,
  d50: polyD50,
  vp330: polyVP330,
  re201: fxRE201,
});
