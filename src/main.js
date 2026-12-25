import './style.css';
import { Experience } from './experience/Experience.js';
import { UI } from './ui.js';

/** The dust name is rasterised from the real font, so wait (briefly) for it. */
async function waitForFonts() {
  if (!document.fonts || !document.fonts.ready) return;
  try {
    const load = (spec, text) => document.fonts.load(spec, text).catch(() => null);
    await Promise.race([
      Promise.all([
        load('400 100px "ZCOOL KuaiLe"', '家琅!生日快乐呀'),
        load('400 24px "ZCOOL KuaiLe"', '吃蛋糕去再玩一次'),
        load('500 16px "Noto Sans SC"', '正在撒星星糖'),
        document.fonts.ready,
      ]),
      new Promise((resolve) => window.setTimeout(resolve, 2400)),
    ]);
  } catch (err) {
    /* fall back to system serif metrics */
  }
}

async function boot() {
  const canvas = document.getElementById('webgl');
  const loaderText = document.querySelector('.loader p');

  let experience;
  try {
    experience = new Experience({ canvas });
  } catch (err) {
    console.error('[Boot] WebGL unavailable', err);
    if (loaderText) loaderText.textContent = '这个页面需要支持 WebGL 的浏览器';
    return;
  }

  const ui = new UI({
    onBegin: () => experience.begin(),
    onReplay: () => window.location.reload(),
    onSoundToggle: () => {
      const muted = experience.toggleSound();
      ui.setSoundMuted(muted);
    },
    onLandingLayout: () => experience.layoutLanding(),
  });
  experience.attachUI(ui);

  try {
    await experience.init();
    await waitForFonts();
    ui.setReady();

    // Hidden preview/test hooks, e.g. /?skip=lit or /?skip=forever
    const skip = new URLSearchParams(window.location.search).get('skip');
    if (skip) {
      experience.debugJump(skip);
    } else {
      // A beat of darkness while the loader clears, then the opening ritual begins.
      window.setTimeout(() => {
        experience.startPrelude();
        ui.startLanding();
      }, 520);
    }
  } catch (err) {
    console.error('[Boot] failed to gather starlight', err);
    if (loaderText) loaderText.textContent = '星星糖撒了一地…刷新一下再试试';
  }

  // Handy for debugging and for automated visual checks.
  window.__experience = experience;
  window.__ui = ui;
}

boot();
