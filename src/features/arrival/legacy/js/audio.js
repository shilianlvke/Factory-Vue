/* ============================================================
   audio · generated ambience + interface tones
   ============================================================ */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambient = null;
    this.enabled = true;
    this.started = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.55 : 0;
      this.master.connect(this.ctx.destination);
      this.buildAmbient();
    } catch {
      this.ctx = null;
    }
  }

  buildAmbient() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    filter.Q.value = 0.8;
    filter.connect(gain);

    const freqs = [55, 82.5, 110.2];
    const oscs = freqs.map((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 1 ? 'triangle' : 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = i === 2 ? 0.08 : 0.16;
      o.connect(g);
      g.connect(filter);
      o.start();
      return o;
    });

    // slow drift
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.035;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 3.5;
    lfo.connect(lfoGain);
    lfoGain.connect(oscs[0].frequency);
    lfo.start();

    // filtered noise wash
    const len = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.985 + white * 0.015;
      data[i] = last * 7.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 420;
    noiseFilter.Q.value = 0.6;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.12;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(gain);
    noise.start();

    gain.gain.linearRampToValueAtTime(0.07, ctx.currentTime + 6);
    this.ambient = gain;
    this.started = true;
  }

  setEnabled(on) {
    this.enabled = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.linearRampToValueAtTime(on ? 0.55 : 0, t + 0.4);
    if (on && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  tone({ freq = 660, to = 220, dur = 0.12, gain = 0.04, type = 'sine', delay = 0 }) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  click() {
    this.init();
    this.tone({ freq: 720, to: 320, dur: 0.1, gain: 0.035, type: 'triangle' });
  }

  hover() {
    if (!this.ctx || !this.enabled) return;
    this.tone({ freq: 1180, to: 980, dur: 0.045, gain: 0.008, type: 'sine' });
  }

  open() {
    this.init();
    this.tone({ freq: 300, to: 620, dur: 0.2, gain: 0.03, type: 'sine' });
    this.tone({ freq: 600, to: 900, dur: 0.25, gain: 0.018, type: 'sine', delay: 0.04 });
  }

  success() {
    this.init();
    this.tone({ freq: 523.25, to: 523.25, dur: 0.4, gain: 0.03, type: 'sine' });
    this.tone({ freq: 783.99, to: 783.99, dur: 0.55, gain: 0.024, type: 'sine', delay: 0.12 });
    this.tone({ freq: 1046.5, to: 1046.5, dur: 0.7, gain: 0.012, type: 'sine', delay: 0.24 });
  }

  error() {
    this.init();
    this.tone({ freq: 180, to: 110, dur: 0.22, gain: 0.05, type: 'sawtooth' });
  }

  warp() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = ctx.sampleRate * 2.4;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const p = i / len;
      data[i] = (Math.random() * 2 - 1) * Math.pow(p, 2.4) * 0.6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(180, t);
    filter.frequency.exponentialRampToValueAtTime(2400, t + 1.9);
    filter.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.1, t + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    this.tone({ freq: 48, to: 32, dur: 2.1, gain: 0.12, type: 'sine' });
    this.tone({ freq: 440, to: 1320, dur: 1.6, gain: 0.018, type: 'triangle', delay: 0.35 });
  }
}

export const audio = new AudioEngine();
