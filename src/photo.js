/**
 * InkPhoto — the Venice photo printed as a field of screen-print dots.
 * Canvas 2D, bucketed by quantised ink colour so ~15k dots stay at 60fps.
 * Dots scatter on open, settle with a spring, breathe a little, and get
 * pushed around by the pointer before drifting home.
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class InkPhoto {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.src = opts.src || '/assets/memory.jpg';
    this.rows = opts.rows || 140;
    this.cols = 0;
    this.count = 0;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.pointer = null;
    this.time = 0;
    this.last = 0;
    this.running = false;
    this.raf = 0;
    this.reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.onReady = opts.onReady || (() => {});
    this._frame = this._frame.bind(this);
    this._onResize = this._onResize.bind(this);
  }

  async load() {
    const img = new Image();
    img.decoding = 'async';
    img.src = this.src;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('photo failed to load'));
    });
    this._sample(img);
    window.addEventListener('resize', this._onResize);
    this._onResize();
    this.onReady(this.count);
    return this;
  }

  _sample(img) {
    const iw = img.naturalWidth || 810;
    const ih = img.naturalHeight || 1080;
    const rows = this.rows;
    const cols = Math.max(1, Math.round(rows * (iw / ih)));
    this.cols = cols;
    this.rows = rows;

    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.drawImage(img, 0, 0, cols, rows);
    const data = octx.getImageData(0, 0, cols, rows).data;

    const n = cols * rows;
    this.count = n;
    this.tx = new Float32Array(n);
    this.ty = new Float32Array(n);
    this.ox = new Float32Array(n);
    this.oy = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.ph = new Float32Array(n);
    this.sp = new Float32Array(n);
    this.sz = new Float32Array(n);
    this.ord = new Float32Array(n);
    this.ci = new Uint16Array(n);

    const map = new Map();
    const colors = [];
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      // warm print grade: a touch of contrast, blacks kept deep, blues pulled down
      const R = clamp((data[p] - 124) * 1.16 + 132, 0, 255);
      const G = clamp((data[p + 1] - 124) * 1.14 + 126, 0, 255);
      const B = clamp((data[p + 2] - 124) * 1.08 + 116, 0, 255);
      // 3 bits per channel — posterised like screen-print ink
      const qr = Math.min(255, ((R >> 5) << 5) + 12);
      const qg = Math.min(255, ((G >> 5) << 5) + 12);
      const qb = Math.min(255, ((B >> 5) << 5) + 12);
      const key = (qr << 16) | (qg << 8) | qb;
      let bi = map.get(key);
      if (bi === undefined) {
        bi = colors.length;
        map.set(key, bi);
        colors.push(`rgb(${qr},${qg},${qb})`);
      }
      this.ci[i] = bi;
      this.ph[i] = Math.random() * Math.PI * 2;
      this.sp[i] = 0.45 + Math.random() * 0.9;
      this.ord[i] = Math.random();
    }
    this.colors = colors;
    const buckets = colors.map(() => []);
    for (let i = 0; i < n; i++) buckets[this.ci[i]].push(i);
    this.buckets = buckets;
  }

  _onResize() {
    if (!this.tx) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const prevW = this.w;
    const prevH = this.h;
    this.w = rect.width;
    this.h = rect.height;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);

    const cw = this.w / this.cols;
    const ch = this.h / this.rows;
    const cell = Math.min(cw, ch);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        this.tx[i] = (c + 0.5) * cw + (this.ord[i] - 0.5) * cw * 0.12;
        this.ty[i] = (r + 0.5) * ch + (this.ord[i] - 0.5) * ch * 0.12;
        this.sz[i] = cell * (0.88 + ((this.ph[i] / 6.283) % 1) * 0.1);
      }
    }
    if (prevW && (Math.abs(prevW - this.w) > 2 || Math.abs(prevH - this.h) > 2)) {
      this.ox.fill(0);
      this.oy.fill(0);
      this.vx.fill(0);
      this.vy.fill(0);
    }
    this._draw(this.time);
  }

  start() {
    if (this.running || !this.tx) return;
    this.running = true;
    this.last = performance.now();
    this._onResize();
    this.raf = requestAnimationFrame(this._frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Scatter the dots and let them find their way back. */
  play() {
    if (!this.tx) return;
    this.start();
    if (this.reduced) {
      this.ox.fill(0);
      this.oy.fill(0);
      this.vx.fill(0);
      this.vy.fill(0);
      return;
    }
    this.scatter(1);
  }

  scatter(strength = 1) {
    if (!this.tx) return;
    for (let i = 0; i < this.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = (90 + Math.random() * 420) * strength;
      this.ox[i] = Math.cos(a) * d * 0.85;
      this.oy[i] = Math.sin(a) * d * 0.6 - 46 * strength;
      this.vx[i] = Math.cos(a) * d * 1.5;
      this.vy[i] = Math.sin(a) * d * 1.0 - 50;
    }
  }

  reset() {
    if (!this.tx) return;
    this.ox.fill(0);
    this.oy.fill(0);
    this.vx.fill(0);
    this.vy.fill(0);
    this.pointer = null;
    this._draw(this.time);
  }

  setPointer(x, y) {
    this.pointer = { x, y };
  }

  clearPointer() {
    this.pointer = null;
  }

  _step(dt) {
    const { tx, ty, ox, oy, vx, vy } = this;
    const K = 34;
    const C = 8.6;
    const PUSH = 3600;
    const R = 88;
    const R2 = R * R;
    const n = this.count;
    const p = this.pointer;
    if (p) {
      for (let i = 0; i < n; i++) {
        let ax = -K * ox[i] - C * vx[i];
        let ay = -K * oy[i] - C * vy[i];
        const dx = tx[i] + ox[i] - p.x;
        const dy = ty[i] + oy[i] - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < R2 && d2 > 0.5) {
          const d = Math.sqrt(d2);
          const f = 1 - d / R;
          const a = (PUSH * f * f) / d;
          ax += dx * a;
          ay += dy * a;
        }
        vx[i] += ax * dt;
        vy[i] += ay * dt;
        ox[i] += vx[i] * dt;
        oy[i] += vy[i] * dt;
      }
    } else {
      for (let i = 0; i < n; i++) {
        vx[i] += (-K * ox[i] - C * vx[i]) * dt;
        vy[i] += (-K * oy[i] - C * vy[i]) * dt;
        ox[i] += vx[i] * dt;
        oy[i] += vy[i] * dt;
      }
    }
  }

  _draw(t) {
    const ctx = this.ctx;
    if (!ctx || !this.tx) return;
    const { w, h, dpr, tx, ty, ox, oy, ph, sp, sz, buckets, colors } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const wob = this.reduced ? 0 : 0.6;
    for (let b = 0; b < buckets.length; b++) {
      const list = buckets[b];
      if (!list.length) continue;
      ctx.fillStyle = colors[b];
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        const wx = Math.sin(t * sp[i] * 0.9 + ph[i]) * wob;
        const wy = Math.cos(t * sp[i] * 0.7 + ph[i] * 1.3) * wob;
        const s = sz[i];
        ctx.fillRect(tx[i] + ox[i] + wx - s * 0.5, ty[i] + oy[i] + wy - s * 0.5, s, s);
      }
    }
  }

  _frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.034, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    this._step(dt);
    this._draw(this.time);
    this.raf = requestAnimationFrame(this._frame);
  }
}
