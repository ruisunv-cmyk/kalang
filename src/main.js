import './style.css';
import { InkPhoto } from './photo.js';
import { Sound } from './sound.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const STEP_LABELS = ['点火', '许愿', '吹灭', '彩蛋', '封底'];
const prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const body = document.body;
const page = $('#page');
const svg = $('#stillSvg');
const fx = $('#stillFx');
const notes = $$('.note');
const markers = $$('.marker');
const candles = $$('.candle');
const match = $('#match');
const pageNo = $('#pageNo');
const stepLabel = $('#stepLabel');
const photoSpread = $('#photoSpread');
const backCover = $('#backCover');
const postcard = $('#postcard');
const matchbox = $('#matchbox');
const canvas = $('#photoCanvas');
const micBtn = $('#micBtn');
const micMsg = $('#micMsg');
const soundBtn = $('#soundBtn');
const sound = new Sound();

const state = {
  step: 0,
  busy: false,
  micStream: null,
  micCtx: null,
  micRaf: 0,
};

const photo = new InkPhoto(canvas, {
  src: '/assets/memory.jpg',
  onReady: (count) => {
    const el = $('#dotCount');
    if (el) el.textContent = count.toLocaleString('en-US');
  },
});

/* ───────────── 步骤状态 ───────────── */

function setStep(n) {
  state.step = n;
  page.dataset.step = String(n);
  body.classList.toggle('night', n >= 1);
  notes.forEach((el) => {
    const k = Number(el.dataset.note);
    el.classList.toggle('is-active', k === n + 1);
    el.classList.toggle('is-done', k <= n);
    el.classList.toggle('is-future', k > n + 1);
  });
  markers.forEach((m) => {
    const k = Number(m.dataset.mark);
    m.classList.toggle('is-active', k === n + 1);
    m.classList.toggle('is-done', k <= n);
    m.classList.toggle('is-future', k > n + 1);
    m.disabled = k !== n + 1;
  });
  if (pageNo) pageNo.textContent = String(n + 1).padStart(2, '0');
  if (stepLabel) stepLabel.textContent = STEP_LABELS[n] || '';
  if (window.innerWidth <= 900 && n < 3) {
    const active = notes[n];
    if (active) window.setTimeout(() => active.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
  }
}

/* ───────────── 星屑与火花 ───────────── */

function fxPoint(x, y) {
  return { left: (x / 900) * 100, top: (y / 620) * 100 };
}

function sparkBurst(x, y, n = 10) {
  const p = fxPoint(x, y);
  const palette = ['#e3b23c', '#e2542f', '#1b1b1b', '#f3c14f'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.className = 'spark';
    const a = Math.random() * Math.PI * 2;
    const d = 16 + Math.random() * 32;
    s.style.left = `calc(${p.left}% - 2.5px)`;
    s.style.top = `calc(${p.top}% - 2.5px)`;
    s.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * d - 8}px`);
    s.style.background = palette[i % palette.length];
    fx.appendChild(s);
    window.setTimeout(() => s.remove(), 700);
  }
}

function dustBurst() {
  const palette = ['#f3c14f', '#f1e9d6', '#f0623c', '#f3c14f', '#ffe9a8'];
  const n = 38;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    const star = i % 3 === 0;
    s.className = star ? 'dust dust--star' : 'dust';
    const x = 326 + Math.random() * 188;
    const y = 168 + Math.random() * 112;
    const size = star ? 8 + Math.random() * 10 : 3 + Math.random() * 5;
    const p = fxPoint(x, y);
    s.style.left = `calc(${p.left}% - ${size / 2}px)`;
    s.style.top = `calc(${p.top}% - ${size / 2}px)`;
    s.style.width = `${size}px`;
    s.style.height = `${size}px`;
    s.style.background = palette[i % palette.length];
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 130}px`);
    s.style.setProperty('--dy', `${-70 - Math.random() * 150}px`);
    s.style.setProperty('--rot', `${(Math.random() - 0.5) * 280}deg`);
    s.style.setProperty('--dur', `${1.6 + Math.random() * 1.2}s`);
    s.style.animationDelay = `${Math.random() * 0.25}s`;
    fx.appendChild(s);
    window.setTimeout(() => s.remove(), 3300);
  }
}

/* ───────────── ① 擦火柴：火柴走到每支蜡烛前点燃 ───────────── */

function setMatch(x, y, rot, opacity = 1) {
  match.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})`);
  match.style.opacity = String(opacity);
}

function tweenMatch(from, to, dur) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = (now) => {
      const p = clamp((now - t0) / dur, 0, 1);
      const e = easeInOut(p);
      setMatch(
        from.x + (to.x - from.x) * e,
        from.y + (to.y - from.y) * e,
        from.rot + (to.rot - from.rot) * e,
        to.opacity ?? 1
      );
      if (p < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}

async function strikeMatch() {
  if (state.step !== 0 || state.busy) return;
  state.busy = true;
  match.classList.remove('is-lit');

  const tips = candles.map((c) => {
    const [x, y] = c.dataset.tip.split(',').map(Number);
    return { x, y, el: c };
  });

  const start = { x: 224, y: 492, rot: -16, opacity: 0 };
  const shown = { ...start, opacity: 1 };
  const strikeA = { x: 268, y: 534, rot: -30 };
  const strikeB = { x: 280, y: 544, rot: -6 };

  setMatch(start.x, start.y, start.rot, 0);
  await tweenMatch(start, shown, 160);
  await tweenMatch(shown, strikeA, 330);

  sound.strike();
  await tweenMatch(strikeA, strikeB, 110);
  match.classList.add('is-lit');
  sound.ignite();
  sparkBurst(strikeB.x, strikeB.y, 11);
  await wait(150);

  let prev = strikeB;
  for (const tip of tips) {
    const target = { x: tip.x, y: tip.y + 13, rot: -24 };
    await tweenMatch(prev, target, 310);
    tip.el.classList.add('lit');
    sound.ignite(0.55);
    prev = target;
    await wait(95);
  }

  const lifted = { x: prev.x + 50, y: prev.y - 28, rot: -42 };
  await tweenMatch(prev, lifted, 240);
  await tweenMatch(lifted, { ...lifted, opacity: 0 }, 200);
  match.classList.remove('is-lit');

  state.busy = false;
  sound.paper();
  setStep(1);
}

/* ───────────── ② 许愿 ───────────── */

async function confirmWish() {
  if (state.step !== 1 || state.busy) return;
  state.busy = true;
  sound.paper();
  await wait(140);
  state.busy = false;
  setStep(2);
}

/* ───────────── ③ 吹灭 ───────────── */

async function blowOut() {
  if (state.step !== 2 || state.busy) return;
  state.busy = true;
  stopMic();
  sound.whoosh();
  svg.classList.remove('out');
  svg.classList.add('blowing');
  await wait(340);
  svg.classList.remove('blowing');
  svg.classList.add('out');
  dustBurst();
  await wait(1500);
  state.busy = false;
  setStep(3);
  await wait(140);
  openPhoto();
}

/* ───────────── ④ 明信片展开 ───────────── */

function openPhoto() {
  if (state.step !== 3 || photoSpread.classList.contains('is-open')) return;
  const origin = postcard.getBoundingClientRect();
  const top = clamp(origin.top, 0, window.innerHeight);
  const left = clamp(origin.left, 0, window.innerWidth);
  const right = clamp(window.innerWidth - origin.right, 0, window.innerWidth);
  const bottom = clamp(window.innerHeight - origin.bottom, 0, window.innerHeight);
  const inset = `inset(${top}px ${right}px ${bottom}px ${left}px round 6px)`;

  sound.paper();
  photoSpread.classList.add('is-open');
  photoSpread.setAttribute('aria-hidden', 'false');
  photoSpread.scrollTop = 0;
  if (!prefersReduced) {
    photoSpread.animate(
      [{ clipPath: inset }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }],
      { duration: 780, easing: 'cubic-bezier(0.2, 0.78, 0.2, 1)' }
    );
  }
  window.setTimeout(() => photo.play(), prefersReduced ? 80 : 640);
}

/* ───────────── ⑤ 封底 ───────────── */

function openBackCover() {
  if (state.step !== 3) return;
  photo.stop();
  photoSpread.classList.remove('is-open');
  photoSpread.setAttribute('aria-hidden', 'true');
  setStep(4);
  sound.paper();
  backCover.classList.add('is-open');
  backCover.setAttribute('aria-hidden', 'false');
  backCover.scrollTop = 0;
  if (!prefersReduced) {
    backCover.animate(
      [
        { opacity: 0, transform: 'translateY(18px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 480, easing: 'cubic-bezier(0.2, 0.75, 0.2, 1)' }
    );
  }
}

/* ───────────── 重置 ───────────── */

function resetAll() {
  stopMic();
  photo.stop();
  photo.reset();
  [photoSpread, backCover].forEach((el) => {
    el.classList.remove('is-open');
    el.setAttribute('aria-hidden', 'true');
  });
  svg.classList.remove('blowing', 'out');
  candles.forEach((c) => c.classList.remove('lit'));
  match.classList.remove('is-lit');
  match.style.opacity = '0';
  fx.innerHTML = '';
  state.busy = false;
  setStep(0);
  window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  sound.paper();
}

/* ───────────── 麦克风吹气 ───────────── */

function showMicMsg(text) {
  if (!micMsg) return;
  micMsg.hidden = false;
  micMsg.textContent = text;
}

function stopMic() {
  if (state.micRaf) cancelAnimationFrame(state.micRaf);
  state.micRaf = 0;
  if (state.micStream) {
    state.micStream.getTracks().forEach((t) => t.stop());
    state.micStream = null;
  }
  if (state.micCtx) {
    try {
      state.micCtx.close();
    } catch (err) {
      /* already closed */
    }
    state.micCtx = null;
  }
  if (micBtn) micBtn.textContent = '用麦克风吹';
  if (micMsg) micMsg.hidden = true;
}

async function toggleMic() {
  if (state.step !== 2) return;
  if (state.micStream) {
    stopMic();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showMicMsg('这个浏览器不给麦克风，点一下屏幕也能吹。');
    return;
  }
  try {
    micBtn.textContent = '正在开麦克风…';
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
    });
    if (state.step !== 2) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    state.micStream = stream;
    const AC = window.AudioContext || window.webkitAudioContext;
    const actx = new AC();
    state.micCtx = actx;
    const src = actx.createMediaStreamSource(stream);
    const analyser = actx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    micBtn.textContent = '麦克风已开 · 吹吧';
    showMicMsg('对着麦克风呼呼吹气，火苗就会灭。');
    let base = 0.02;
    let blowFrames = 0;
    const loop = () => {
      if (!state.micStream) return;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      base = base * 0.96 + rms * 0.04;
      const threshold = Math.max(0.11, base * 2.6);
      if (rms > threshold) blowFrames += 1;
      else blowFrames = Math.max(0, blowFrames - 1);
      if (blowFrames > 6) {
        stopMic();
        blowOut();
        return;
      }
      state.micRaf = requestAnimationFrame(loop);
    };
    loop();
  } catch (err) {
    micBtn.textContent = '用麦克风吹';
    showMicMsg('没拿到麦克风，点一下屏幕也能吹。');
  }
}

/* ───────────── 事件绑定 ───────────── */

function primaryAction() {
  switch (state.step) {
    case 0:
      strikeMatch();
      break;
    case 1:
      confirmWish();
      break;
    case 2:
      blowOut();
      break;
    case 3:
      openPhoto();
      break;
    default:
      break;
  }
}

function handleAction(action) {
  switch (action) {
    case 'strike':
      strikeMatch();
      break;
    case 'wish':
      confirmWish();
      break;
    case 'blow':
      blowOut();
      break;
    case 'extract':
      openPhoto();
      break;
    case 'finale':
      openBackCover();
      break;
    case 'scatter':
      sound.paper();
      photo.scatter(0.9);
      break;
    case 'reset':
      resetAll();
      break;
    default:
      break;
  }
}

$$('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => handleAction(btn.dataset.action));
});

markers.forEach((m) => {
  m.addEventListener('click', () => {
    if (Number(m.dataset.mark) === state.step + 1) primaryAction();
  });
});

function onHitKey(el, fn) {
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  });
}

matchbox.addEventListener('click', () => {
  if (state.step === 0) strikeMatch();
});
onHitKey(matchbox, () => {
  if (state.step === 0) strikeMatch();
});

postcard.addEventListener('click', () => {
  if (state.step === 3) openPhoto();
});
onHitKey(postcard, () => {
  if (state.step === 3) openPhoto();
});

$('#candles').addEventListener('click', () => {
  if (state.step === 0) strikeMatch();
  else if (state.step === 2) blowOut();
});

if (micBtn) micBtn.addEventListener('click', toggleMic);

if (soundBtn) {
  soundBtn.addEventListener('click', () => {
    sound.on = !sound.on;
    soundBtn.textContent = sound.on ? '声音 ON' : '声音 OFF';
    soundBtn.setAttribute('aria-pressed', String(sound.on));
    if (sound.on) sound.paper();
  });
}

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  photo.setPointer(e.clientX - r.left, e.clientY - r.top);
});
canvas.addEventListener('pointerdown', (e) => {
  const r = canvas.getBoundingClientRect();
  photo.setPointer(e.clientX - r.left, e.clientY - r.top);
});
canvas.addEventListener('pointerleave', () => photo.clearPointer());
canvas.addEventListener('pointercancel', () => photo.clearPointer());
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'mouse') photo.clearPointer();
});

window.addEventListener('keydown', (e) => {
  if (e.key !== ' ' && e.key !== 'Enter') return;
  const t = e.target;
  if (t && t.closest && t.closest('button, [role="button"], a, input, textarea')) return;
  if (photoSpread.classList.contains('is-open') || backCover.classList.contains('is-open')) return;
  if (state.step <= 3) {
    e.preventDefault();
    primaryAction();
  }
});

/* ───────────── 启动 ───────────── */

setStep(0);

photo.load().catch((err) => {
  console.warn('[InkPhoto]', err);
  const el = $('#dotCount');
  if (el) el.textContent = '—';
});

// Handy for debugging and automated checks.
window.__btb = {
  state,
  setStep,
  strikeMatch,
  confirmWish,
  blowOut,
  openPhoto,
  openBackCover,
  resetAll,
  photo,
  sound,
};
