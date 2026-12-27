import { clamp } from './scene/utils.js';

/**
 * DOM chrome for 《今晚，你有一颗星》:
 * the top bar, the dark-scene hints / breath meter / act label, the toast,
 * the finale blessing and the loader. The azure sky speaks for itself
 * (src/sky.js drives its own captions).
 */
export class UI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.app = document.getElementById('app');
    this.loader = document.getElementById('loader');
    this.canvas = document.getElementById('webgl');
    this.sky = document.getElementById('sky');
    this.topbar = document.getElementById('topbar');
    this.soundToggle = document.getElementById('sound-toggle');

    this.bottomUI = document.getElementById('bottom-ui');
    this.hint = document.getElementById('hint');
    this.mic = document.getElementById('mic');
    this.micFill = document.getElementById('mic-fill');
    this.actNum = document.getElementById('act-num');
    this.actName = document.getElementById('act-name');

    this.finale = document.getElementById('finale');
    this.returnBtn = document.getElementById('return-btn');
    this.againBtn = document.getElementById('again-btn');
    this.toast = document.getElementById('toast');

    this._hintTimer = null;
    this._toastTimer = null;
    this._currentHint = '';
    this._micShown = false;

    this.soundToggle.addEventListener('click', () => {
      if (this.callbacks.onSoundToggle) this.callbacks.onSoundToggle();
    });
    this.returnBtn.addEventListener('click', () => {
      if (this.callbacks.onReturnToSky) this.callbacks.onReturnToSky();
    });
    this.againBtn.addEventListener('click', () => {
      if (this.callbacks.onReplay) this.callbacks.onReplay();
    });
  }

  setReady() {
    this.loader.classList.add('is-hidden');
  }

  /** First paint of the azure sky is up. */
  skyReady() {
    this.sky.classList.add('is-ready');
  }

  /** The falling star has landed: swap the sky for the dark, warm scene. */
  enterNight() {
    this.app.dataset.phase = 'wish';
    this.canvas.classList.add('is-on');
    this.sky.classList.add('is-leaving');
    this.setHudVisible(true);
    this.setBottomVisible(true);
  }

  /** Debug jumps: skip the sky instantly. */
  skipSky() {
    this.loader.classList.add('is-hidden');
    this.sky.classList.remove('is-ready', 'is-blooming', 'is-caption', 'is-leaving', 'is-return');
    this.sky.classList.add('is-gone');
    this.canvas.classList.add('is-on');
    this.app.dataset.phase = 'wish';
    this.setHudVisible(true);
    this.setBottomVisible(true);
  }

  setPhase(phase) {
    this.app.dataset.phase = phase;
  }

  setHudVisible(visible) {
    this.topbar.classList.toggle('is-dim', !visible);
  }

  setBottomVisible(visible) {
    this.bottomUI.classList.toggle('is-hidden', !visible);
  }

  setAct(index, name) {
    this.actNum.textContent = String(index + 1).padStart(2, '0');
    this.actName.textContent = name;
  }

  setHint(html, { delay = 0 } = {}) {
    window.clearTimeout(this._hintTimer);
    if (!html) {
      this._currentHint = '';
      this.hint.classList.remove('is-visible');
      this._hintTimer = window.setTimeout(() => {
        if (!this._currentHint) this.hint.innerHTML = '';
      }, 950);
      return;
    }
    const apply = () => {
      this._currentHint = html;
      this.hint.innerHTML = html;
      this.hint.classList.add('is-visible');
    };
    if (delay > 0) {
      this.hint.classList.remove('is-visible');
      this._hintTimer = window.setTimeout(apply, delay);
    } else {
      apply();
    }
  }

  showMic(show) {
    this._micShown = show;
    this.mic.classList.toggle('is-visible', show);
    this.mic.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (!show) this.setMicLevel(0);
  }

  setMicLevel(level) {
    const v = clamp(level, 0, 1);
    this.micFill.style.transform = `scaleX(${v.toFixed(3)})`;
  }

  showFinale() {
    this.finale.classList.add('is-visible');
    this.finale.setAttribute('aria-hidden', 'false');
    this.setBottomVisible(false);
    this.setHint('');
  }

  hideFinale() {
    this.finale.classList.remove('is-visible');
    this.finale.setAttribute('aria-hidden', 'true');
  }

  markFinaleTouched() {
    this.finale.classList.add('is-touched');
  }

  setSoundMuted(muted) {
    this.soundToggle.classList.toggle('is-muted', muted);
    this.soundToggle.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.soundToggle.setAttribute('aria-label', muted ? '开启声音' : '静音');
    this.soundToggle.textContent = muted ? '声音 OFF' : '声音 ON';
  }

  showToast(text, duration = 4600) {
    window.clearTimeout(this._toastTimer);
    this.toast.textContent = text;
    this.toast.classList.add('is-visible');
    this._toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('is-visible');
    }, duration);
  }

  hideToast() {
    window.clearTimeout(this._toastTimer);
    this.toast.classList.remove('is-visible');
  }
}
