/**
 * 《今晚，你有一颗星》 — the azure opening.
 *
 * A single warm star breathes in an azure night sky and follows the pointer
 * with a soft spring. Click it: a ring of light sweeps the sky, the one star
 * blooms into thirty-one that settle into the constellation 「31」, and one of
 * them (the brightest) lets go and falls as a meteor toward the bottom of the
 * screen. When it lands, the golden flash hands over to the dark cake scene
 * (src/scene/Experience.js). At the very end the stars come back to this sky.
 */

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeOutBack = (t, s = 0.8) => {
  const k = clamp(t);
  const u = k - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---- the 「31」 grid (one unit = one star spacing) ------------------- */
const GRID_3 = [
  [0, 0], [1, 0], [2, 0], [3, 0], [4, 0],
  [4, 1], [4, 2],
  [4, 3], [3, 3], [2, 3], [1, 3], [0, 3],
  [4, 4], [4, 5],
  [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
];
const GRID_1 = [
  [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 6],
  [7, 6], [9, 6], [7, 0.5],
];
const GRID_DRIFT = [
  [5.85, -1.25], [10.55, 7.25],
];
const GRID = [...GRID_3, ...GRID_1, ...GRID_DRIFT];
const HERO_INDEX = GRID_3.length; // top of the "1"
const GRID_CX = 5.275;
const GRID_CY = 3.0;
const GRID_W = 11.6;

/* ---- sprite factories ------------------------------------------------ */

function makeGlow(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const h = size / 2;
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, 'rgba(255, 249, 234, 0.92)');
  g.addColorStop(0.1, 'rgba(255, 240, 206, 0.5)');
  g.addColorStop(0.26, 'rgba(255, 226, 170, 0.17)');
  g.addColorStop(0.5, 'rgba(255, 214, 150, 0.045)');
  g.addColorStop(0.78, 'rgba(255, 205, 140, 0.012)');
  g.addColorStop(1, 'rgba(255, 200, 130, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/* One star: a wide quiet halo, a round white core, four needle spikes and
   four fainter diagonal pinions. The spikes are drawn as thin tapered
   triangles so the space between them stays dark — it reads as light, not
   as a diamond sticker. */
function makeSpark(size = 160) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const h = size / 2;
  const R = size * 0.4;

  // soft atmospheric halo
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, 'rgba(255, 249, 234, 0.42)');
  g.addColorStop(0.1, 'rgba(255, 239, 206, 0.2)');
  g.addColorStop(0.3, 'rgba(255, 224, 172, 0.06)');
  g.addColorStop(0.62, 'rgba(255, 212, 155, 0.014)');
  g.addColorStop(1, 'rgba(255, 206, 145, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const spike = (len, halfW, alpha) => {
    const lg = ctx.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, `rgba(255, 253, 246, ${alpha})`);
    lg.addColorStop(0.22, `rgba(255, 245, 220, ${alpha * 0.62})`);
    lg.addColorStop(0.55, `rgba(255, 230, 180, ${alpha * 0.18})`);
    lg.addColorStop(1, 'rgba(255, 214, 150, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(0, -halfW);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, halfW);
    ctx.closePath();
    ctx.fill();
  };

  ctx.globalCompositeOperation = 'lighter';
  ctx.save();
  ctx.translate(h, h);
  // diagonal pinions, short and faint
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    spike(R * 0.42, R * 0.026, 0.26);
    ctx.restore();
  }
  // the four main needles
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    spike(R, R * 0.056, 0.95);
    ctx.restore();
  }
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';

  // round white-hot core
  const cr = R * 0.21;
  const cg = ctx.createRadialGradient(h, h, 0, h, h, cr);
  cg.addColorStop(0, 'rgba(255, 255, 255, 1)');
  cg.addColorStop(0.34, 'rgba(255, 252, 242, 0.94)');
  cg.addColorStop(0.68, 'rgba(255, 244, 220, 0.42)');
  cg.addColorStop(1, 'rgba(255, 240, 210, 0)');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.arc(h, h, cr, 0, TAU);
  ctx.fill();
  return c;
}

function makeDot(size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const h = size / 2;
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, 'rgba(255, 247, 230, 0.95)');
  g.addColorStop(0.28, 'rgba(255, 228, 180, 0.42)');
  g.addColorStop(1, 'rgba(255, 208, 140, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export class Sky {
  constructor({ root, canvas, flash, onFirstGesture, onEnter }) {
    this.root = root;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.flash = flash;
    this.onFirstGesture = onFirstGesture || (() => {});
    this.onEnter = onEnter || (() => {});
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.mode = 'idle'; // idle | bloom | falling | leaving | off | return
    this.running = false;
    this.time = 0;
    this.modeT = 0;
    this.last = 0;
    this.intro = 0;
    this.vw = 0;
    this.vh = 0;
    this.dpr = 1;
    this._placed = false;

    this.pointer = { x: 0, y: 0, hasMoved: false, lastMove: -99 };
    this.star = { x: 0, y: 0, vx: 0, vy: 0 };
    this.home = { x: 0, y: 0 };
    this.targets = [];
    this.constellation = { x: 0, y: 0, s: 30 };
    this.baseSize = 24;
    this.heroSize = 60;

    this.dust = [];
    this.emitAcc = 0;
    this.moteAcc = 0;
    this.stars = [];
    this.burst = [];
    this.trail = [];
    this.ring = null;
    this.meteor = null;
    this.bloomOrigin = { x: 0, y: 0 };
    this.captionShown = false;

    this.sprites = { glow: makeGlow(), spark: makeSpark(), dot: makeDot() };
    this.bgStars = this._makeBgStars();

    this._frame = this._frame.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);

    this._onResize();
    window.addEventListener('resize', this._onResize);
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    window.addEventListener('keydown', this._onKeyDown);
  }

  /* ------------------------------------------------------------ */
  /*  Public controls                                              */
  /* ------------------------------------------------------------ */

  start() {
    if (this.running || this.mode !== 'idle') return;
    this.running = true;
    this.intro = 0;
    this.last = performance.now();
    this.root.classList.add('is-ready');
    requestAnimationFrame(this._frame);
  }

  /** Debug jumps: put the sky away without the show. */
  skip() {
    this.running = false;
    this.mode = 'off';
    this.root.classList.remove('is-ready', 'is-blooming', 'is-caption', 'is-leaving', 'is-return');
    this.root.classList.add('is-gone');
  }

  /** The night is over: the thirty-one stars come back to the sky. */
  returnToSky() {
    this.mode = 'return';
    this.modeT = 0;
    this.root.classList.remove('is-gone', 'is-leaving', 'is-blooming', 'is-caption');
    void this.root.offsetWidth;
    this.root.classList.add('is-return');
    this._layout();

    const rnd = mulberry32(77);
    this.stars = this.targets.map((t, i) => ({
      sx: t.x, sy: t.y, cx: t.x, cy: t.y, tx: t.x, ty: t.y,
      x: t.x, y: t.y,
      ph: rnd() * TAU, tw: 0.9 + rnd() * 1.6,
      hero: i === HERO_INDEX,
      size: 0.86 + rnd() * 0.3,
      rot: 0, k: 1, pop: 0, arrived: true, delay: 0, dur: 1, spin: 0,
    }));
    this.dust.length = 0;
    this.burst.length = 0;
    this.trail.length = 0;
    this.ring = null;
    this.intro = 1;

    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this._frame);
    }
  }

  /* ------------------------------------------------------------ */
  /*  Layout                                                       */
  /* ------------------------------------------------------------ */

  _makeBgStars() {
    const rnd = mulberry32(20261231);
    const list = [];
    const add = (o) =>
      list.push({
        rot: rnd() * 0.6 - 0.3,
        sp: 0.35 + rnd() * 1.5,
        ph: rnd() * TAU,
        big: false,
        ...o,
      });

    // A faint river of dust drifting from lower-left to upper-right.
    for (let i = 0; i < 46; i++) {
      const t = rnd();
      add({
        x: 0.02 + t * 0.94 + (rnd() - 0.5) * 0.07,
        y: 0.9 - t * 0.78 + (rnd() - 0.5) * 0.1,
        r: 0.32 + rnd() * 0.5,
        s: 0,
        a: 0.1 + rnd() * 0.22,
      });
    }
    // Scattered field stars.
    for (let i = 0; i < 112; i++) {
      add({
        x: rnd(),
        y: rnd(),
        r: 0.38 + rnd() * 0.92,
        s: 0,
        a: 0.12 + rnd() * 0.36,
      });
    }
    // A few brighter pinpoints with tiny flares.
    for (let i = 0; i < 6; i++) {
      add({
        x: rnd(),
        y: rnd() * 0.82,
        r: 0,
        s: 0.018 + rnd() * 0.015,
        a: 0.42 + rnd() * 0.28,
        big: true,
      });
    }
    return list;
  }

  _layout() {
    const vw = this.vw;
    const vh = this.vh;
    this.home = { x: vw * 0.5, y: vh * 0.56 };

    const s = Math.min(vw * (vw < 640 ? 0.72 : 0.56), vh * 0.46) / GRID_W;
    this.baseSize = clamp(s * 0.58, 13, 27);
    this.heroSize = clamp(Math.min(vw, vh) * 0.08, 40, 68);

    const cy = vh * (this.mode === 'return' ? 0.4 : 0.44);
    this.constellation = { x: vw / 2, y: cy, s };
    this.targets = GRID.map(([gx, gy]) => ({
      x: vw / 2 + (gx - GRID_CX) * s,
      y: cy + (gy - GRID_CY) * s,
    }));

    if (this.mode === 'idle' && !this._placed) {
      this.star.x = this.home.x;
      this.star.y = this.home.y;
      this._placed = true;
    }
    if (this.mode === 'return' && this.stars.length) {
      this.stars.forEach((st, i) => {
        st.tx = this.targets[i].x;
        st.ty = this.targets[i].y;
        st.x = st.tx;
        st.y = st.ty;
      });
    }
  }

  _onResize() {
    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.vw * this.dpr);
    this.canvas.height = Math.round(this.vh * this.dpr);
    this.canvas.style.width = `${this.vw}px`;
    this.canvas.style.height = `${this.vh}px`;
    this._layout();
  }

  /* ------------------------------------------------------------ */
  /*  Events                                                       */
  /* ------------------------------------------------------------ */

  _onPointerMove(e) {
    this.pointer.x = e.clientX;
    this.pointer.y = e.clientY;
    this.pointer.lastMove = this.time;
    this.pointer.hasMoved = true;
  }

  _onPointerDown(e) {
    if (this.mode !== 'idle') return;
    const target = e.target;
    if (target && target.closest && target.closest('button, a, .sky__finale')) return;
    if (e.button !== undefined && e.button !== 0) return;
    this.pointer.x = e.clientX;
    this.pointer.y = e.clientY;
    this.pointer.lastMove = this.time;
    this.pointer.hasMoved = true;
    if (e.cancelable) e.preventDefault();
    this._triggerBloom();
  }

  _onKeyDown(e) {
    if (this.mode !== 'idle') return;
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    if (e.target && e.target.closest && e.target.closest('button, a')) return;
    e.preventDefault();
    this._triggerBloom();
  }

  /* ------------------------------------------------------------ */
  /*  Bloom → 31 → falling star → hand over                        */
  /* ------------------------------------------------------------ */

  _triggerBloom() {
    if (this.mode !== 'idle') return;
    this.onFirstGesture();
    this.mode = 'bloom';
    this.modeT = 0;
    this.captionShown = false;
    this.bloomOrigin = { x: this.star.x, y: this.star.y };
    this.root.classList.add('is-blooming');
    this.ring = {
      x: this.star.x,
      y: this.star.y,
      t: 0,
      dur: this.reduced ? 0.6 : 1.0,
      maxR: Math.hypot(this.vw, this.vh) * 0.52,
      w: 1.8,
    };

    const rnd = mulberry32(31031);
    const origin = this.bloomOrigin;
    const diag = Math.hypot(this.vw, this.vh) * 0.9;
    this.stars = this.targets.map((t, i) => {
      const dx = t.x - origin.x;
      const dy = t.y - origin.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const bend = (rnd() - 0.5) * 2 * Math.min(dist * 0.42, 150);
      const delay = 0.02 + rnd() * 0.14 + clamp(dist / diag) * 0.16;
      const dur = (this.reduced ? 0.55 : 0.78) + rnd() * 0.34;
      return {
        sx: origin.x,
        sy: origin.y,
        cx: origin.x + dx * 0.5 + nx * bend,
        cy: origin.y + dy * 0.5 + ny * bend,
        tx: t.x,
        ty: t.y,
        x: origin.x,
        y: origin.y,
        delay,
        dur,
        spin: (rnd() - 0.5) * 4.2,
        rot: 0,
        k: 0,
        pop: 0,
        arrived: false,
        ph: rnd() * TAU,
        tw: 1.1 + rnd() * 1.8,
        hero: i === HERO_INDEX,
        size: 0.82 + rnd() * 0.36,
      };
    });
  }

  _startFall() {
    const hero = this.stars[HERO_INDEX];
    const sx = hero.tx;
    const sy = hero.ty;
    const ex = this.vw * 0.5;
    const ey = this.vh * 0.86;
    const dx = ex - sx;
    const dy = ey - sy;
    this.meteor = {
      p0: { x: sx, y: sy },
      p1: { x: sx + dx * 0.2 + this.vw * 0.025, y: sy + dy * 0.02 - this.vh * 0.05 },
      p2: { x: sx + dx * 0.66, y: sy + dy * 0.46 },
      p3: { x: ex, y: ey },
      dur: this.reduced ? 0.5 : 0.74,
    };
    this.trail = [{ x: sx, y: sy }];
    this.mode = 'falling';
    this.modeT = 0;
    this.root.classList.remove('is-caption');
  }

  _impact() {
    const m = this.meteor;
    const x = m.p3.x;
    const y = m.p3.y;
    this.mode = 'leaving';
    this.modeT = 0;
    this.bloomOrigin = { x, y };
    this.ring = {
      x,
      y,
      t: 0,
      dur: this.reduced ? 0.5 : 0.9,
      maxR: Math.hypot(this.vw, this.vh) * 0.6,
      w: 2.6,
    };
    this.trail.length = 0;
    this.burst.length = 0;
    const n = this.reduced ? 18 : 56;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.06 + Math.random() * 0.88);
      const sp = 70 + Math.random() * 560;
      this.burst.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.5 + Math.random() * 0.65,
        max: 1.15,
        size: 8 + Math.random() * 12,
        g: 420,
      });
    }
    this.flash.classList.remove('is-on');
    void this.flash.offsetWidth;
    this.flash.classList.add('is-on');
    this.root.classList.add('is-leaving');
    this.onEnter();
  }

  /* ------------------------------------------------------------ */
  /*  Particles                                                    */
  /* ------------------------------------------------------------ */

  _spawnDust(x, y, { vx = 0, vy = 0, spread = 14, size = 7, life = 0.9, alpha = 0.8, g = 0 } = {}) {
    if (this.dust.length > 230) return;
    const a = Math.random() * TAU;
    const r = Math.random() * spread;
    const l = life * (0.7 + Math.random() * 0.6);
    this.dust.push({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r,
      vx: vx + (Math.random() - 0.5) * 26,
      vy: vy + (Math.random() - 0.5) * 26,
      life: l,
      max: l,
      size: size * (0.6 + Math.random() * 0.8),
      a: alpha * (0.6 + Math.random() * 0.4),
      g,
    });
  }

  _updateDust(dt) {
    const drag = Math.exp(-2.4 * dt);
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.dust[i] = this.dust[this.dust.length - 1];
        this.dust.pop();
        continue;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= drag;
      d.vy = d.vy * drag + d.g * dt;
    }
  }

  /* ------------------------------------------------------------ */
  /*  Update                                                       */
  /* ------------------------------------------------------------ */

  _update(dt) {
    this.time += dt;
    this.modeT += dt;
    if (this.intro < 1) this.intro = clamp(this.intro + dt / 1.15);
    const t = this.time;

    if (this.mode === 'idle') {
      // Where the star wants to be: the pointer while you are moving it,
      // otherwise its home a little below the title, drifting on its own.
      const idle = t - this.pointer.lastMove > 4.2;
      let tx;
      let ty;
      if (this.pointer.hasMoved && !idle) {
        tx = this.pointer.x;
        ty = this.pointer.y;
      } else {
        tx = this.home.x + Math.sin(t * 0.33) * this.vw * 0.01;
        ty = this.home.y + Math.cos(t * 0.24) * this.vh * 0.008;
      }
      const K = 22;
      const C = 6.6;
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        this.star.vx += ((tx - this.star.x) * K - this.star.vx * C) * h;
        this.star.vy += ((ty - this.star.y) * K - this.star.vy * C) * h;
        const v = Math.hypot(this.star.vx, this.star.vy);
        if (v > 2600) {
          this.star.vx *= 2600 / v;
          this.star.vy *= 2600 / v;
        }
        this.star.x += this.star.vx * h;
        this.star.y += this.star.vy * h;
      }
      const m = 16;
      if (this.star.x < m) { this.star.x = m; this.star.vx = Math.abs(this.star.vx) * 0.3; }
      if (this.star.x > this.vw - m) { this.star.x = this.vw - m; this.star.vx = -Math.abs(this.star.vx) * 0.3; }
      if (this.star.y < m) { this.star.y = m; this.star.vy = Math.abs(this.star.vy) * 0.3; }
      if (this.star.y > this.vh - m) { this.star.y = this.vh - m; this.star.vy = -Math.abs(this.star.vy) * 0.3; }

      const speed = Math.hypot(this.star.vx, this.star.vy);
      this.emitAcc += (2.4 + speed * 0.085) * dt;
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        this._spawnDust(this.star.x, this.star.y, {
          vx: -this.star.vx * 0.06,
          vy: -this.star.vy * 0.06,
          spread: 4,
          size: 5.4,
          life: 0.7,
          alpha: 0.78,
        });
      }
    } else if (this.mode === 'bloom') {
      const bt = this.modeT;
      for (const s of this.stars) {
        const lt = bt - s.delay;
        if (lt <= 0) {
          s.x = s.sx;
          s.y = s.sy;
          s.k = 0;
          s.rot = s.spin;
          s.pop = 0;
          s.arrived = false;
          continue;
        }
        const k = clamp(lt / s.dur);
        const e = easeOutBack(k, 0.75);
        const u = 1 - e;
        s.x = u * u * s.sx + 2 * u * e * s.cx + e * e * s.tx;
        s.y = u * u * s.sy + 2 * u * e * s.cy + e * e * s.ty;
        s.rot = (1 - k) * s.spin;
        s.k = k;
        const at = lt - s.dur;
        s.pop = at > 0 ? Math.exp(-at * 6.5) * Math.sin(at * 18) : 0;
        s.arrived = k >= 1;
      }
      if (!this.captionShown && bt >= (this.reduced ? 0.5 : 0.95)) {
        this.captionShown = true;
        this.root.classList.add('is-caption');
      }
      if (bt >= (this.reduced ? 1.25 : 2.3)) this._startFall();
    } else if (this.mode === 'falling' && this.meteor) {
      const m = this.meteor;
      const k = clamp(this.modeT / m.dur);
      const p = Math.pow(k, 1.55);
      const u = 1 - p;
      const x =
        u * u * u * m.p0.x + 3 * u * u * p * m.p1.x + 3 * u * p * p * m.p2.x + p * p * p * m.p3.x;
      const y =
        u * u * u * m.p0.y + 3 * u * u * p * m.p1.y + 3 * u * p * p * m.p2.y + p * p * p * m.p3.y;
      const hero = this.stars[HERO_INDEX];
      hero.x = x;
      hero.y = y;
      hero.rot += dt * 5.5;
      this.trail.push({ x, y });
      if (this.trail.length > 22) this.trail.shift();
      for (let i = 0; i < 3; i++) {
        this._spawnDust(x, y, { spread: 6, size: 12, life: 0.8, alpha: 0.85 });
      }
      if (k >= 1) this._impact();
    } else if (this.mode === 'leaving') {
      const drag = Math.exp(-1.3 * dt);
      for (let i = this.burst.length - 1; i >= 0; i--) {
        const b = this.burst[i];
        b.life -= dt;
        if (b.life <= 0) {
          this.burst.splice(i, 1);
          continue;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= drag;
        b.vy = b.vy * drag + b.g * dt;
      }
      if (this.modeT >= 1.3) {
        this.mode = 'off';
        this.root.classList.add('is-gone');
        this.root.classList.remove('is-leaving', 'is-blooming', 'is-caption');
        this.flash.classList.remove('is-on');
        this.running = false;
      }
    } else if (this.mode === 'return') {
      for (const s of this.stars) {
        s.x = s.tx;
        s.y = s.ty + Math.sin(t * 0.7 + s.ph) * 3;
        s.rot = Math.sin(t * 0.25 + s.ph) * 0.12;
      }
      this.moteAcc += dt * 4;
      const c = this.constellation;
      while (this.moteAcc >= 1) {
        this.moteAcc -= 1;
        this._spawnDust(
          c.x + (Math.random() - 0.5) * c.s * 13,
          c.y + (Math.random() - 0.5) * c.s * 9 + 24,
          { vy: -9, spread: 4, size: 4.4, life: 2.6, alpha: 0.42 },
        );
      }
    }

    if (this.ring) {
      this.ring.t += dt;
      if (this.ring.t >= this.ring.dur) this.ring = null;
    }
    this._updateDust(dt);
  }

  /* ------------------------------------------------------------ */
  /*  Draw                                                         */
  /* ------------------------------------------------------------ */

  _blitSparkle(ctx, x, y, size, alpha, rot) {
    if (alpha <= 0.004) return;
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(this.sprites.spark, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  _blitHero(ctx, x, y, size, alpha, rot) {
    const outer = size * 5.4;
    ctx.globalAlpha = clamp(alpha * 0.5, 0, 1);
    ctx.drawImage(this.sprites.glow, x - outer / 2, y - outer / 2, outer, outer);
    const inner = size * 2.1;
    ctx.globalAlpha = clamp(alpha * 0.6, 0, 1);
    ctx.drawImage(this.sprites.glow, x - inner / 2, y - inner / 2, inner, inner);
    this._blitSparkle(ctx, x, y, size, alpha, rot);
    ctx.globalAlpha = 1;
  }

  _draw() {
    const ctx = this.ctx;
    const t = this.time;
    const sp = this.sprites;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);

    // ---- far stars
    ctx.globalCompositeOperation = 'source-over';
    const bgScale = clamp(Math.min(this.vw, this.vh) / 900, 0.72, 1.2);
    for (const b of this.bgStars) {
      const tw = 0.55 + 0.45 * Math.sin(t * b.sp + b.ph);
      const a = b.a * tw;
      if (a <= 0.01) continue;
      if (b.big) {
        const size = b.s * Math.min(this.vw, this.vh);
        this._blitSparkle(ctx, b.x * this.vw, b.y * this.vh, size, a, b.rot + Math.sin(t * 0.2 + b.ph) * 0.2);
      } else {
        ctx.globalAlpha = a;
        ctx.fillStyle = '#e8f3ff';
        ctx.beginPath();
        ctx.arc(b.x * this.vw, b.y * this.vh, b.r * bgScale, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // ---- stardust
    ctx.globalCompositeOperation = 'lighter';
    for (const d of this.dust) {
      const k = clamp(d.life / d.max);
      const a = Math.pow(k, 1.4) * d.a;
      if (a <= 0.01) continue;
      ctx.globalAlpha = clamp(a, 0, 1);
      const s = d.size * 2.4 * (0.6 + 0.4 * k);
      ctx.drawImage(sp.dot, d.x - s / 2, d.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // ---- the one star, waiting
    if (this.mode === 'idle') {
      const a = smoothstep(0, 1, this.intro);
      if (a > 0.005) {
        const breathe = 1 + 0.075 * Math.sin(t * 1.55) + 0.03 * Math.sin(t * 3.7);
        const size = this.heroSize * (0.85 + 0.15 * a) * breathe;
        const tw = 0.9 + 0.1 * Math.sin(t * 2.1);
        this._blitHero(ctx, this.star.x, this.star.y, size, a * tw, t * 0.22);
      }
    }

    // ---- bloom / meteor / burst
    if (this.mode === 'bloom' || this.mode === 'falling' || this.mode === 'leaving') {
      if (this.mode === 'bloom') {
        const k = clamp(this.modeT / 0.9);
        if (k < 1) {
          const g = this.bloomOrigin;
          const s = lerp(90, Math.hypot(this.vw, this.vh) * 0.75, easeOutCubic(k));
          ctx.globalAlpha = Math.pow(1 - k, 2) * 0.95;
          ctx.drawImage(sp.glow, g.x - s / 2, g.y - s / 2, s, s);
          ctx.globalAlpha = 1;
        }
      }

      const falling = this.mode === 'falling' || this.mode === 'leaving';
      for (const s of this.stars) {
        if (falling && s.hero) continue;
        if (this.mode === 'bloom' && s.k <= 0) continue;
        const k = s.k;
        const tw = 0.76 + 0.24 * Math.sin(t * s.tw + s.ph);
        const size =
          this.baseSize * s.size * (s.hero ? 1.5 : 1) * (0.45 + 0.55 * clamp(k * 1.25)) * (1 + 0.34 * s.pop);
        let alpha = (0.35 + 0.65 * clamp(k)) * tw;
        if (s.hero) {
          alpha = Math.min(1, alpha * 1.1);
          const gs = size * 4.6;
          ctx.globalAlpha = clamp(alpha * 0.52, 0, 1);
          ctx.drawImage(sp.glow, s.x - gs / 2, s.y - gs / 2, gs, gs);
        }
        this._blitSparkle(ctx, s.x, s.y, size, alpha, s.rot);
      }
    }

    if (this.mode === 'falling' && this.meteor) {
      const n = this.trail.length;
      for (let i = 0; i < n; i++) {
        const p = this.trail[i];
        const k = i / Math.max(1, n - 1);
        const s = lerp(22, 168, k * k);
        ctx.globalAlpha = Math.pow(k, 1.5) * 0.46;
        ctx.drawImage(sp.glow, p.x - s / 2, p.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      const hero = this.stars[HERO_INDEX];
      const size = this.baseSize * 1.8 * (1 + 0.1 * Math.sin(t * 30));
      this._blitHero(ctx, hero.x, hero.y, size, 1, hero.rot);
    }

    if (this.mode === 'leaving') {
      const k = clamp(this.modeT / 0.8);
      const g = this.bloomOrigin;
      const s = lerp(120, Math.hypot(this.vw, this.vh) * 1.1, easeOutCubic(k));
      ctx.globalAlpha = Math.pow(1 - k, 1.5) * 0.95;
      ctx.drawImage(sp.glow, g.x - s / 2, g.y - s / 2, s, s);
      for (const b of this.burst) {
        const kk = clamp(b.life / b.max);
        ctx.globalAlpha = Math.pow(kk, 1.2) * 0.9;
        const s2 = b.size * 2.6 * (0.5 + 0.5 * kk);
        ctx.drawImage(sp.dot, b.x - s2 / 2, b.y - s2 / 2, s2, s2);
      }
      ctx.globalAlpha = 1;
    }

    // ---- the ring of light
    if (this.ring) {
      const k = clamp(this.ring.t / this.ring.dur);
      if (k < 1) {
        const r = easeOutCubic(k) * this.ring.maxR;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.pow(1 - k, 1.7) * 0.75;
        ctx.strokeStyle = 'rgba(255, 235, 195, 1)';
        ctx.lineWidth = this.ring.w * (1 - 0.6 * k);
        ctx.beginPath();
        ctx.arc(this.ring.x, this.ring.y, r, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    // ---- the stars come home
    if (this.mode === 'return') {
      const c = this.constellation;
      const gs = c.s * 34;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.07 + 0.018 * Math.sin(t * 0.8);
      ctx.drawImage(sp.glow, c.x - gs / 2, c.y - gs / 2, gs, gs);
      ctx.globalAlpha = 1;
      for (const s of this.stars) {
        const tw = 0.72 + 0.28 * Math.sin(t * s.tw + s.ph);
        const size = this.baseSize * s.size * (s.hero ? 1.5 : 1);
        if (s.hero) {
          const g2 = size * 4.8;
          ctx.globalAlpha = clamp(tw * 0.52, 0, 1);
          ctx.drawImage(sp.glow, s.x - g2 / 2, s.y - g2 / 2, g2, g2);
        }
        this._blitSparkle(ctx, s.x, s.y, size, 0.5 + 0.5 * tw, s.rot);
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  _frame(now) {
    if (!this.running) return;
    requestAnimationFrame(this._frame);
    const dt = Math.min((now - this.last) / 1000 || 0.016, 0.05);
    this.last = now;
    this._update(dt);
    this._draw();
  }
}
