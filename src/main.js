import './style.css';
import { InkPhoto } from './photo.js';
import { Sound } from './sound.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const body = document.body;
const book = $('#book');
const cover = $('#cover');
const spreads = $$('.spread');
const turner = $('#turner');
const cakeSvg = $('#cakeSvg');
const flames = $$('.flame', cakeSvg);
const wishTexts = $$('[data-wish-text]');
const wishActions = $$('[data-wish-actions]');
const micBtn = $('#micBtn');
const micMsg = $('#micMsg');
const soundBtn = $('#soundBtn');
const ribbon = $('#ribbon');
const canvas = $('#photoCanvas');
const scene = $('#scene');
const sound = new Sound();

/* ───────────── 状态 ───────────── */

const state = {
  view: 'closed', // closed | opening | open
  spread: 0, // 0 环衬·扉页 / 1 许愿 / 2 纸窗 / 3 终章
  wish: 0, // 0 未点 / 1 已点 / 2 可吹 / 3 已吹灭
  busy: false,
  micStream: null,
  micCtx: null,
  micRaf: 0,
};

const photo = new InkPhoto(canvas, {
  src: '/assets/memory.jpg',
  rows: 140,
  onReady: (count) => {
    const el = $('#dotCount');
    if (el) el.textContent = count.toLocaleString('en-US');
    if (state.view === 'open' && state.spread === 2) photo.play();
  },
});

/* 桌面星点 */
(() => {
  const box = $('#deskStars');
  if (!box) return;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 20; i++) {
    const s = document.createElement('i');
    s.style.setProperty('--x', `${(Math.random() * 100).toFixed(1)}%`);
    s.style.setProperty('--y', `${(Math.random() * 100).toFixed(1)}%`);
    s.style.setProperty('--s', `${(1 + Math.random() * 2.1).toFixed(1)}px`);
    s.style.setProperty('--d', `${(Math.random() * 3.2).toFixed(2)}s`);
    frag.appendChild(s);
  }
  box.appendChild(frag);
})();

/* ───────────── 翻页与纸雕 ───────────── */

function sheen(el) {
  el.classList.remove('is-sheen');
  void el.offsetWidth;
  el.classList.add('is-sheen');
  window.setTimeout(() => el.classList.remove('is-sheen'), 1300);
}

function afterSpreadShown(n) {
  if (n === 2) {
    window.setTimeout(() => {
      if (state.view === 'open' && state.spread === 2) photo.play();
    }, prefersReduced ? 80 : 900);
  }
}

function activateSpread(n) {
  spreads.forEach((s) => s.classList.toggle('is-active', Number(s.dataset.spread) === n));
  book.dataset.spread = String(n);
  state.spread = n;
  cover.classList.toggle('is-away', n >= 1);
  sheen(spreads[n]);
}

async function openBook() {
  if (state.view !== 'closed' || state.busy) return;
  state.busy = true;
  state.view = 'opening';
  sound.paper();
  book.dataset.state = 'opening';
  body.classList.add('is-open');
  await wait(prefersReduced ? 80 : 1780);
  state.view = 'open';
  book.dataset.state = 'open';
  state.busy = false;
  activateSpread(0);
  await wait(prefersReduced ? 0 : 120);
  spreads[0].classList.add('is-up');
  afterSpreadShown(0);
}

async function turnTo(next) {
  if (state.view !== 'open' || state.busy) return;
  if (next < 0 || next > 3 || next === state.spread) return;
  state.busy = true;
  const prev = state.spread;
  const prevEl = spreads[prev];
  const nextEl = spreads[next];

  // ① 先把纸雕折回去
  prevEl.classList.remove('is-up');
  prevEl.classList.add('is-collapsing');
  sound.paper();
  if (prev === 2) photo.stop();
  await wait(prefersReduced ? 30 : 420);

  // ② 纸页绕书脊翻过去
  turner.classList.add('is-on');
  void turner.offsetWidth;
  turner.classList.add('is-turning');
  book.classList.add('is-turning');
  await wait(prefersReduced ? 40 : 520);

  // 翻到一半：换页
  prevEl.classList.remove('is-active', 'is-collapsing', 'is-stars');
  activateSpread(next);
  await wait(prefersReduced ? 40 : 600);

  turner.classList.remove('is-turning');
  await wait(prefersReduced ? 0 : 60);
  turner.classList.remove('is-on');
  book.classList.remove('is-turning');

  // ③ 新一页的纸雕「啪」地立起来
  nextEl.classList.add('is-up');
  afterSpreadShown(next);
  state.busy = false;
}

function nextAllowed() {
  if (state.view !== 'open' || state.busy) return;
  if (state.spread === 0) turnTo(1);
  else if (state.spread === 1 && state.wish === 3) turnTo(2);
  else if (state.spread === 2) turnTo(3);
}

/* ───────────── ② 许愿：点蜡烛 / 许愿 / 吹灭 ───────────── */

function setWish(n) {
  state.wish = n;
  wishTexts.forEach((el) => {
    el.hidden = Number(el.dataset.wishText) !== n;
  });
  wishActions.forEach((el) => {
    el.hidden = Number(el.dataset.wishActions) !== n;
  });
}

async function strikeMatch() {
  if (state.busy || state.view !== 'open' || state.spread !== 1 || state.wish !== 0) return;
  state.busy = true;
  sound.strike();
  await wait(140);
  cakeSvg.classList.add('cake-lit');
  flames.forEach((f, i) => {
    f.style.transitionDelay = `${0.06 + i * 0.13}s`;
  });
  for (let i = 0; i < flames.length; i++) {
    await wait(125);
    sound.ignite(0.5);
  }
  await wait(260);
  setWish(1);
  state.busy = false;
}

async function confirmWish() {
  if (state.busy || state.view !== 'open' || state.spread !== 1 || state.wish !== 1) return;
  state.busy = true;
  sound.paper();
  await wait(180);
  setWish(2);
  state.busy = false;
}

async function blowOut() {
  if (state.busy || state.view !== 'open' || state.spread !== 1 || state.wish !== 2) return;
  state.busy = true;
  stopMic();
  sound.whoosh();
  cakeSvg.classList.remove('is-out');
  cakeSvg.classList.add('is-blowing');
  await wait(340);
  cakeSvg.classList.remove('is-blowing');
  cakeSvg.classList.add('is-out');
  await wait(240);
  spreads[1].classList.add('is-stars');
  await wait(320);
  setWish(3);
  state.busy = false;
}

/* ───────────── ④ 再翻一遍 ───────────── */

async function resetBook() {
  if (state.busy || state.view !== 'open') return;
  state.busy = true;
  stopMic();
  sound.paper();
  const cur = spreads[state.spread];
  cur.classList.remove('is-up');
  cur.classList.add('is-collapsing');
  await wait(prefersReduced ? 30 : 420);
  cur.classList.remove('is-active', 'is-collapsing', 'is-stars');
  if (state.spread === 2) {
    photo.stop();
    photo.reset();
  }
  spreads.forEach((s) => s.classList.remove('is-up', 'is-stars'));

  // 封面合回去
  cover.classList.remove('is-away');
  state.view = 'opening';
  book.dataset.state = 'opening';
  await wait(prefersReduced ? 80 : 1800);
  book.dataset.state = 'closed';
  state.view = 'closed';
  state.spread = 0;
  book.dataset.spread = '0';

  // 重置许愿这一页
  cakeSvg.classList.remove('cake-lit', 'is-out', 'is-blowing');
  flames.forEach((f) => {
    f.style.transitionDelay = '';
  });
  setWish(0);
  body.classList.remove('is-open');
  state.busy = false;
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
  if (state.spread !== 1 || state.wish !== 2) return;
  if (state.micStream) {
    stopMic();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showMicMsg('这个浏览器不给麦克风，点「吹灭蜡烛」也一样。');
    return;
  }
  try {
    micBtn.textContent = '正在开麦克风…';
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
    });
    if (state.spread !== 1 || state.wish !== 2) {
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
    showMicMsg('对着麦克风呼呼吹气，纸火苗就会倒下去。');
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
    showMicMsg('没拿到麦克风，点「吹灭蜡烛」也一样。');
  }
}

/* ───────────── 事件 ───────────── */

function primaryAction() {
  if (state.view === 'closed') {
    openBook();
    return;
  }
  if (state.view !== 'open' || state.busy) return;
  if (state.spread === 0) turnTo(1);
  else if (state.spread === 1) {
    if (state.wish === 0) strikeMatch();
    else if (state.wish === 1) confirmWish();
    else if (state.wish === 2) blowOut();
    else turnTo(2);
  } else if (state.spread === 2) turnTo(3);
}

function handleAction(action) {
  switch (action) {
    case 'open':
      openBook();
      break;
    case 'next':
      nextAllowed();
      break;
    case 'strike':
      strikeMatch();
      break;
    case 'wish':
      confirmWish();
      break;
    case 'blow':
      blowOut();
      break;
    case 'scatter':
      sound.paper();
      if (state.spread === 2) photo.scatter(0.9);
      break;
    case 'reset':
      resetBook();
      break;
    default:
      break;
  }
}

$$('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => handleAction(btn.dataset.action));
});

ribbon.addEventListener('click', (e) => {
  e.stopPropagation();
  openBook();
});
cover.addEventListener('click', () => {
  if (state.view === 'closed') openBook();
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

/* 星尘照片：手放上去拨一拨 */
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

/* 纸雕层随鼠标轻微错位 */
function setParallax(e) {
  if (prefersReduced || state.view === 'closed') return;
  const r = scene.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const nx = clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1);
  const ny = clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1);
  book.style.setProperty('--mx', nx.toFixed(3));
  book.style.setProperty('--my', ny.toFixed(3));
}
window.addEventListener('pointermove', setParallax, { passive: true });
document.addEventListener('pointerleave', () => {
  book.style.setProperty('--mx', '0');
  book.style.setProperty('--my', '0');
});

/* 键盘：空格 / 回车 = 主要动作，→ = 翻页 */
window.addEventListener('keydown', (e) => {
  const key = e.key;
  if (key !== ' ' && key !== 'Enter' && key !== 'ArrowRight') return;
  const t = e.target;
  if (t && t.closest && t.closest('button, [role="button"], a, input, textarea')) return;
  if (state.view === 'closed') {
    if (key === 'ArrowRight') return;
    e.preventDefault();
    openBook();
    return;
  }
  if (state.view !== 'open' || state.busy) return;
  if (key === 'ArrowRight') {
    e.preventDefault();
    nextAllowed();
    return;
  }
  e.preventDefault();
  primaryAction();
});

/* ───────────── 启动 ───────────── */

book.dataset.state = 'closed';
setWish(0);

photo.load().catch((err) => {
  console.warn('[InkPhoto]', err);
  const el = $('#dotCount');
  if (el) el.textContent = '—';
});

window.__mpb = {
  state,
  openBook,
  turnTo,
  nextAllowed,
  strikeMatch,
  confirmWish,
  blowOut,
  resetBook,
  setWish,
  photo,
  sound,
};
