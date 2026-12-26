/**
 * Tiny synthesised sound kit: match scratch, flame pop, breath, paper.
 * No audio files — everything is shaped from short noise / sine bursts.
 */
export class Sound {
  constructor() {
    this.on = true;
    this.ctx = null;
    this.master = null;
  }

  _ctx() {
    if (!this.on) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch (err) {
        return null;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _noise(ctx, dur) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  /** Short scratchy noise burst when the match is struck. */
  strike() {
    const ctx = this._ctx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = this._noise(ctx, 0.16);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3400, t);
    filter.frequency.exponentialRampToValueAtTime(1400, t + 0.14);
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.26, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
  }

  /** Soft pop when a wick catches. `scale` lets candle ticks be quieter. */
  ignite(scale = 1) {
    const ctx = this._ctx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.085 * scale, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.22);

    const src = this._noise(ctx, 0.12);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1900;
    f.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.07 * scale, t + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    src.connect(f).connect(ng).connect(this.master);
    src.start(t);
  }

  /** A breath of wind that puts the candles out. */
  whoosh() {
    const ctx = this._ctx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dur = 0.95;
    const src = this._noise(ctx, dur);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1250, t);
    f.frequency.exponentialRampToValueAtTime(260, t + dur * 0.85);
    f.Q.value = 0.65;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  /** Dry paper flick for page / card changes. */
  paper() {
    const ctx = this._ctx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = this._noise(ctx, 0.26);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(2200, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }
}
