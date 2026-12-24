import { clamp } from './experience/utils.js';

export class UI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.app = document.getElementById('app');
    this.loader = document.getElementById('loader');
    this.landing = document.getElementById('landing');
    this.beginBtn = document.getElementById('begin-btn');
    this.nameText = document.getElementById('landing-name');
    this.replayBtn = document.getElementById('replay-btn');
    this.soundToggle = document.getElementById('sound-toggle');
    this.hud = document.getElementById('hud');
    this.chapters = document.getElementById('chapters');
    this.chapterItems = [...this.chapters.querySelectorAll('span')];

    this.bottomUI = document.getElementById('bottom-ui');
    this.hint = document.getElementById('hint');
    this.mic = document.getElementById('mic');
    this.micFill = document.getElementById('mic-fill');
    this.actNum = document.getElementById('act-num');
    this.actName = document.getElementById('act-name');

    this.finale = document.getElementById('finale');
    this.finaleHint = document.querySelector('.finale__hint');
    this.toast = document.getElementById('toast');

    this._hintTimer = null;
    this._toastTimer = null;
    this._liveTimer = null;
    this._currentHint = '';
    this._micShown = false;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.beginBtn.addEventListener('click', () => this.callbacks.onBegin && this.callbacks.onBegin());
    this.replayBtn.addEventListener('click', () => this.callbacks.onReplay && this.callbacks.onReplay());
    this.soundToggle.addEventListener('click', () => this.callbacks.onSoundToggle && this.callbacks.onSoundToggle());
  }

  setPhase(phase) {
    this.app.dataset.phase = phase;
  }

  setReady() {
    this.loader.classList.add('is-hidden');
  }

  /** Start the opening clock (CSS timeline + dust layout); unlock the portal once it has formed. */
  startLanding() {
    this.landing.classList.add('is-ready');
    if (this.callbacks.onLandingLayout) this.callbacks.onLandingLayout();
    window.clearTimeout(this._liveTimer);
    const delay = this.reducedMotion ? 320 : 5900;
    this._liveTimer = window.setTimeout(() => {
      this.beginBtn.disabled = false;
      this.landing.classList.add('is-live');
    }, delay);
  }

  getLandingNameRect() {
    return this.nameText ? this.nameText.getBoundingClientRect() : null;
  }

  getLandingButtonRect() {
    return this.beginBtn.getBoundingClientRect();
  }

  /** The portal was pressed: flash from its centre, dissolve the cover, then clear it. */
  burstLanding({ autoHide = true } = {}) {
    window.clearTimeout(this._liveTimer);
    const rect = this.beginBtn.getBoundingClientRect();
    this.landing.style.setProperty('--bx', `${rect.left + rect.width / 2}px`);
    this.landing.style.setProperty('--by', `${rect.top + rect.height / 2}px`);
    this.beginBtn.disabled = true;
    this.landing.classList.add('is-burst');
    if (autoHide) window.setTimeout(() => this.hideLanding(), 1180);
  }

  hideLanding() {
    this.landing.classList.add('is-hidden');
    this.landing.setAttribute('aria-hidden', 'true');
    this.setHudVisible(true);
    this.setBottomVisible(true);
  }

  setHudVisible(visible) {
    this.hud.classList.toggle('is-visible', visible);
    this.chapters.classList.toggle('is-visible', visible);
    this.hud.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  setBottomVisible(visible) {
    this.bottomUI.classList.toggle('is-hidden', !visible);
  }

  setAct(index, name) {
    this.actNum.textContent = String(index + 1).padStart(2, '0');
    this.actName.textContent = name;
    this.chapterItems.forEach((item, i) => {
      item.classList.toggle('is-active', i === index);
      item.classList.toggle('is-done', i < index);
    });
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
  }

  markFinaleTouched() {
    this.finale.classList.add('is-touched');
  }

  setFinaleHint(text) {
    if (this.finaleHint) this.finaleHint.textContent = text;
  }

  setSoundMuted(muted) {
    this.soundToggle.classList.toggle('is-muted', muted);
    this.soundToggle.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.soundToggle.setAttribute('aria-label', muted ? '开启音乐' : '静音');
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
