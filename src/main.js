import './style.css';
import { Experience } from './scene/Experience.js';
import { UI } from './ui.js';
import { Sky } from './sky.js';

/** The sky draws its copy in canvas and DOM fonts; give the subsets a beat to land. */
async function waitForFonts() {
  if (!document.fonts || !document.fonts.ready) return;
  try {
    const load = (spec, text) => document.fonts.load(spec, text).catch(() => null);
    await Promise.race([
      Promise.all([
        load('300 40px "Noto Serif SC"', '今晚，你有一颗星'),
        load('400 16px "Noto Serif SC"', '三十一岁，一颗星变成三十一颗。'),
        load('500 40px "LXGW WenKai"', '今晚，你有一颗星给家琅'),
        load('400 16px "LXGW WenKai"', '三十一岁，一颗星变成三十一颗。'),
        load('italic 500 24px "Fraunces"', 'Tonight, you have a star 31'),
        load('italic 400 20px "Cormorant"', 'to Kalang'),
        document.fonts.ready,
      ]),
      new Promise((resolve) => window.setTimeout(resolve, 2200)),
    ]);
  } catch (err) {
    /* system fallbacks are fine */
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
    onSoundToggle: () => {
      const muted = experience.toggleSound();
      ui.setSoundMuted(muted);
    },
    onReturnToSky: () => {
      ui.hideFinale();
      ui.setPhase('return');
      ui.setBottomVisible(false);
      experience.pause();
      sky.returnToSky();
    },
    onReplay: () => window.location.reload(),
  });

  const sky = new Sky({
    root: document.getElementById('sky'),
    canvas: document.getElementById('sky-canvas'),
    flash: document.getElementById('flash'),
    onFirstGesture: () => experience.startAudio(),
    onEnter: () => {
      ui.enterNight();
      experience.begin();
    },
  });

  experience.attachUI(ui);

  try {
    await experience.init();
    await waitForFonts();
    ui.setReady();

    // Hidden preview/test jumps: /?skip=wish | lit | blow | memory | forever
    const skip = new URLSearchParams(window.location.search).get('skip');
    if (skip) {
      sky.skip();
      experience.debugJump(skip);
      ui.setPhase(skip === 'memory' || skip === 'forever' ? 'memory' : 'wish');
    } else {
      // A breath of azure while the loader clears, then the star wakes up.
      window.setTimeout(() => {
        ui.skyReady();
        sky.start();
      }, 300);
    }
  } catch (err) {
    console.error('[Boot] failed to gather starlight', err);
    if (loaderText) loaderText.textContent = '星光没能如约而至，请刷新页面再试';
  }

  // Handy for debugging and for automated visual checks.
  window.__experience = experience;
  window.__sky = sky;
  window.__ui = ui;
}

boot();
