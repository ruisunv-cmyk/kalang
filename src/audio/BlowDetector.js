import { clamp, damp, lerp } from '../experience/utils.js';

/**
 * Approximate breath detection with the Web Audio API.
 *
 * Browsers cannot tell whether a sound is "blowing" — so we combine three
 * cheap signals: loudness, spectral flatness (breath is broadband noise, not a
 * tone) and spectral centroid. It is deliberately forgiving: a sustained
 * breath-like noise fills an energy meter, while tapping the screen always
 * works as a fallback.
 */
export class BlowDetector {
  constructor() {
    this.available = false;
    this.active = false;
    this.error = null;
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.ownsContext = false;
    this.ctx = null;

    this.timeData = null;
    this.freqData = null;
    this.binHz = 20;
    this.binStart = 4;
    this.binEnd = 200;

    this.noiseFloor = 0.006;
    this.level = 0;
    this.energy = 0;
    this.rawRms = 0;
    this.flatness = 0;
    this.centroid = 0;
    this.gate = 0.03;
  }

  async start(sharedContext = null) {
    if (this.active) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.error = 'unsupported';
      this.available = false;
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });

      if (sharedContext) {
        this.ctx = sharedContext;
        this.ownsContext = false;
      } else {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx();
        this.ownsContext = true;
      }
      if (this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch (err) {
          /* the shared context is resumed by the audio engine */
        }
      }

      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.22;
      this.analyser.minDecibels = -100;
      this.analyser.maxDecibels = -18;
      this.source.connect(this.analyser);

      this.timeData = new Float32Array(this.analyser.fftSize);
      this.freqData = new Float32Array(this.analyser.frequencyBinCount);
      this.binHz = this.ctx.sampleRate / this.analyser.fftSize;
      this.binStart = Math.max(1, Math.floor(90 / this.binHz));
      this.binEnd = Math.min(this.freqData.length - 1, Math.ceil(4600 / this.binHz));

      this.available = true;
      this.active = true;
      this.error = null;
      this.noiseFloor = 0.006;
      this.level = 0;
      this.energy = 0;
      return true;
    } catch (err) {
      this.error = err && err.name ? err.name : 'unavailable';
      this.available = false;
      this.active = false;
      this._release();
      return false;
    }
  }

  stop() {
    this.active = false;
    this.level = 0;
    this.energy = 0;
    this._release();
  }

  _release() {
    try {
      if (this.source) this.source.disconnect();
    } catch (err) {
      /* noop */
    }
    try {
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    } catch (err) {
      /* noop */
    }
    if (this.ownsContext && this.ctx) {
      try {
        this.ctx.close();
      } catch (err) {
        /* noop */
      }
    }
    this.source = null;
    this.stream = null;
    this.analyser = null;
    this.ctx = null;
  }

  /** Returns the smoothed breath state. Call once per frame while listening. */
  update(dt) {
    if (!this.active || !this.analyser) {
      this.level = damp(this.level, 0, 8, dt);
      return {
        available: this.available,
        level: this.level,
        energy: this.energy,
        rms: this.rawRms,
        flatness: this.flatness,
        centroid: this.centroid,
        isBlow: false,
      };
    }

    const time = this.timeData;
    const freq = this.freqData;
    this.analyser.getFloatTimeDomainData(time);
    this.analyser.getFloatFrequencyData(freq);

    let sumSq = 0;
    for (let i = 0; i < time.length; i++) {
      const v = time[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / time.length);
    this.rawRms = rms;

    // Spectral flatness (geometric mean / arithmetic mean of power) and centroid.
    let sumPow = 0;
    let sumLog = 0;
    let weighted = 0;
    let count = 0;
    for (let k = this.binStart; k <= this.binEnd; k++) {
      const db = freq[k];
      const p = Math.pow(10, db / 10);
      sumPow += p;
      weighted += p * (k * this.binHz);
      sumLog += Math.log(p + 1e-12);
      count++;
    }
    const arithmetic = sumPow / Math.max(1, count);
    const geometric = Math.exp(sumLog / Math.max(1, count));
    const flatness = arithmetic > 0 ? clamp(geometric / (arithmetic + 1e-12), 0, 1) : 0;
    const centroid = sumPow > 0 ? weighted / sumPow : 0;
    this.flatness = flatness;
    this.centroid = centroid;

    // Learn the room tone whenever it is quiet.
    if (rms < this.noiseFloor * 1.7 + 0.0025) {
      this.noiseFloor = lerp(this.noiseFloor, rms, 0.025);
    }
    this.noiseFloor = clamp(this.noiseFloor, 0.0012, 0.06);

    const gate = Math.max(0.028, this.noiseFloor * 2.8 + 0.008);
    this.gate = gate;

    const broadband = flatness > 0.2;
    const inBand = centroid > 140 && centroid < 4200;
    const isBlow = rms > gate && broadband && inBand;

    let strength = 0;
    if (isBlow) {
      strength = clamp((rms - gate) / 0.12 + 0.38 * flatness, 0, 1);
    }

    this.level = damp(this.level, strength, isBlow ? 10 : 7, dt);
    if (this.level > 0.22) {
      this.energy = clamp(this.energy + dt * (0.55 + 0.85 * this.level), 0, 1.5);
    } else {
      this.energy = clamp(this.energy - dt * 0.6, 0, 1.5);
    }

    return {
      available: true,
      level: this.level,
      energy: this.energy,
      rms,
      flatness,
      centroid,
      isBlow,
    };
  }
}
