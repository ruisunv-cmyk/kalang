/**
 * A tiny procedural film score, synthesised entirely with the Web Audio API.
 * No audio files, no network: a warm evolving pad, a sparse music-box motif
 * and long hall reverb that carries the whole four-act experience.
 */

const CHORDS = [
  // B minor add9 — the wish
  { root: 61.74, notes: [123.47, 185.0, 277.18, 293.66, 369.99, 440.0] },
  // G major 9 — memory stirring
  { root: 49.0, notes: [98.0, 146.83, 246.94, 293.66, 369.99, 440.0] },
  // D add9 — warmth
  { root: 73.42, notes: [146.83, 220.0, 329.63, 369.99, 440.0, 587.33] },
  // A sus2 — openness
  { root: 55.0, notes: [110.0, 164.81, 246.94, 277.18, 329.63, 440.0] },
];

const MOTIFS = [
  [739.99, 587.33, 880.0, 1108.73],
  [587.33, 493.88, 739.99, 880.0],
  [739.99, 880.0, 659.25, 1174.66],
  [659.25, 554.37, 493.88, 880.0],
];

const CHIME_NOTES = [1174.66, 1479.98, 1760.0, 1318.51, 1975.53];

const CHORD_LENGTH = 8.0;
const BELL_INTERVAL = 2.0;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.muted = false;
    this.masterGain = null;
    this.dry = null;
    this.reverbIn = null;
    this.timer = null;
    this.nextChordTime = 0;
    this.nextBellTime = 0;
    this.chordIndex = 0;
    this.bellIndex = 0;
    this.noise = null;
    this.volume = 0.62;
  }

  async start() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;

    this.ctx = new Ctx();
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch (err) {
        console.warn('[Audio] resume failed', err);
      }
    }

    this._buildGraph();
    this.started = true;

    const now = this.ctx.currentTime;
    this.nextChordTime = now + 0.35;
    this.nextBellTime = now + 1.6;
    this._schedule();
    this.timer = window.setInterval(() => this._schedule(), 200);
  }

  _buildGraph() {
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 22;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.45;

    this.masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // Long, dark hall.
    const convolver = ctx.createConvolver();
    convolver.buffer = this._makeImpulse(3.6, 2.7);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.95;
    convolver.connect(reverbOut);
    reverbOut.connect(this.masterGain);

    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 1;
    this.reverbIn.connect(convolver);

    this.dry = ctx.createGain();
    this.dry.gain.value = 1;
    this.dry.connect(this.masterGain);

    // Airy high shimmer, barely audible but it makes the space feel huge.
    const shimmer = ctx.createBufferSource();
    shimmer.buffer = this._noiseBuffer();
    shimmer.loop = true;
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'bandpass';
    shimmerFilter.frequency.value = 3200;
    shimmerFilter.Q.value = 0.7;
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.012;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.006;
    lfo.connect(lfoGain);
    lfoGain.connect(shimmerGain.gain);
    shimmer.connect(shimmerFilter);
    shimmerFilter.connect(shimmerGain);
    shimmerGain.connect(this.reverbIn);
    shimmer.start();
    lfo.start();

    const now = ctx.currentTime;
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.gain.exponentialRampToValueAtTime(this.volume, now + 3.2);
  }

  _makeImpulse(seconds, decay) {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp += 0.28 * (white - lp);
        // A little early diffusion, then a smooth dark tail.
        const early = i < ctx.sampleRate * 0.06 ? (Math.random() * 2 - 1) * 0.35 : 0;
        data[i] = (lp * 0.9 + early) * env;
      }
    }
    return buffer;
  }

  _noiseBuffer() {
    if (this.noise) return this.noise;
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }

  _schedule() {
    if (!this.ctx || !this.started) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.nextChordTime < now - 0.25) this.nextChordTime = now + 0.15;
    while (this.nextChordTime < now + 1.6) {
      this._scheduleChord(this.nextChordTime, this.chordIndex);
      this.nextChordTime += CHORD_LENGTH;
      this.chordIndex++;
    }

    if (this.nextBellTime < now - 0.25) this.nextBellTime = now + 0.2;
    while (this.nextBellTime < now + 1.6) {
      const idx = this.bellIndex;
      const motif = MOTIFS[Math.floor(idx / 4) % MOTIFS.length];
      let freq = motif[idx % 4];
      const rest = idx % 11 === 5;
      const low = idx % 7 === 3;
      if (!rest) {
        if (low) freq *= 0.5;
        this._scheduleBell(this.nextBellTime, freq, 0.052 + Math.random() * 0.012);
      }
      this.nextBellTime += BELL_INTERVAL;
      this.bellIndex++;
    }
  }

  _scheduleChord(startTime, chordIndex) {
    const ctx = this.ctx;
    const chord = CHORDS[chordIndex % CHORDS.length];

    // Warm pad: six soft notes, each a pair of slightly detuned oscillators.
    chord.notes.forEach((freq, n) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 860 + n * 110;
      filter.Q.value = 0.45;

      const gain = ctx.createGain();
      const peak = 0.026 - n * 0.0015;
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peak, startTime + 2.4);
      gain.gain.setValueAtTime(peak, startTime + CHORD_LENGTH - 2.8);
      gain.gain.linearRampToValueAtTime(0.0001, startTime + CHORD_LENGTH + 0.25);

      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.sin(n * 1.7 + 0.4) * 0.55;

      const send = ctx.createGain();
      send.gain.value = 0.72;
      const drySend = ctx.createGain();
      drySend.gain.value = 0.72;

      filter.connect(gain);
      gain.connect(panner);
      panner.connect(drySend);
      drySend.connect(this.dry);
      panner.connect(send);
      send.connect(this.reverbIn);

      for (const [type, detune, level] of [
        ['sine', -5, 1.0],
        ['triangle', 6, 0.34],
      ]) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const oscGain = ctx.createGain();
        oscGain.gain.value = level;
        osc.connect(oscGain);
        oscGain.connect(filter);
        osc.start(startTime);
        osc.stop(startTime + CHORD_LENGTH + 0.35);
      }
    });

    // Sub bass root.
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = chord.root;
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, startTime);
    subGain.gain.linearRampToValueAtTime(0.075, startTime + 2.0);
    subGain.gain.setValueAtTime(0.075, startTime + CHORD_LENGTH - 2.4);
    subGain.gain.linearRampToValueAtTime(0.0001, startTime + CHORD_LENGTH);
    sub.connect(subGain);
    subGain.connect(this.dry);
    sub.start(startTime);
    sub.stop(startTime + CHORD_LENGTH + 0.1);
  }

  _scheduleBell(startTime, freq, gainAmount = 0.06, decay = 3.1) {
    const ctx = this.ctx;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 4200;
    filter.Q.value = 0.3;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainAmount, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.sin(freq * 0.013) * 0.5;

    const drySend = ctx.createGain();
    drySend.gain.value = 0.55;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.95;

    filter.connect(gain);
    gain.connect(panner);
    panner.connect(drySend);
    drySend.connect(this.dry);
    panner.connect(wetSend);
    wetSend.connect(this.reverbIn);

    const partials = [
      ['sine', 1, 1.0],
      ['sine', 2.004, 0.3],
      ['triangle', 3.002, 0.075],
    ];
    for (const [type, mult, level] of partials) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq * mult;
      const oscGain = ctx.createGain();
      oscGain.gain.value = level;
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start(startTime);
      osc.stop(startTime + decay + 0.15);
    }
  }

  /** A tiny glassy ping when a candle catches. */
  chime(index = 0) {
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    this._scheduleBell(t, CHIME_NOTES[index % CHIME_NOTES.length], 0.026, 1.1);
  }

  /** A soft breath of filtered noise when the candles are blown. */
  whoosh() {
    if (!this.started || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(520, t);
    filter.frequency.linearRampToValueAtTime(1250, t + 0.22);
    filter.frequency.exponentialRampToValueAtTime(380, t + 0.85);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.15, t + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);

    const wet = ctx.createGain();
    wet.gain.value = 0.55;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.dry);
    gain.connect(wet);
    wet.connect(this.reverbIn);

    src.start(t);
    src.stop(t + 1.05);
  }

  /** The portal opens: an airy rising swell with a few glassy glints. */
  portal() {
    if (!this.started || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.01;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(340, t);
    filter.frequency.exponentialRampToValueAtTime(2600, t + 0.7);
    filter.frequency.exponentialRampToValueAtTime(880, t + 1.7);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.15, t + 0.5);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);

    const wet = ctx.createGain();
    wet.gain.value = 0.85;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.dry);
    gain.connect(wet);
    wet.connect(this.reverbIn);
    src.start(t);
    src.stop(t + 2.1);

    [1174.66, 1479.98, 1760.0].forEach((freq, i) => {
      this._scheduleBell(t + 0.08 + i * 0.11, freq, 0.028, 2.6);
    });
  }

  /** Final lift: an open D major shimmer and a short cascade of bells. */
  finale() {
    if (!this.started || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.05;

    const liftNotes = [146.83, 293.66, 440.0, 587.33, 739.99];
    liftNotes.forEach((freq, n) => {
      const osc = ctx.createOscillator();
      osc.type = n % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = n * 2 - 4;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1500;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.021, t + 1.6);
      gain.gain.setValueAtTime(0.021, t + 6.0);
      gain.gain.linearRampToValueAtTime(0.0001, t + 9.5);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.dry);
      gain.connect(this.reverbIn);
      osc.start(t);
      osc.stop(t + 9.7);
    });

    const arp = [587.33, 739.99, 880.0, 1174.66, 1479.98];
    arp.forEach((freq, i) => {
      this._scheduleBell(t + 0.3 + i * 0.36, freq, 0.05, 3.6);
    });
  }

  setMuted(muted) {
    this.muted = muted;
    if (!this.started || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.exponentialRampToValueAtTime(muted ? 0.0001 : this.volume, now + 0.45);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }
}
