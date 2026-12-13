// voices.js — caricature synth voices, synthesized live with webaudio.
// no samples, no circuit emulation: each voice is the recognizable gesture
// of the box, drawn with oscillators, noise, filters, and envelopes.
// a voice factory per registry entry; adding a bench unit adds one here.

import { midiToFreq } from './core.js';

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
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(2.2 * x); }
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
