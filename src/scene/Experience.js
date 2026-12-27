import * as THREE from 'three';
import { Backdrop, createStudioEnvironment } from './Backdrop.js';
import { CakeWorld } from './CakeWorld.js';
import {
  MemoryScene,
  PHOTO_W,
  PHOTO_H,
  PHOTO_CENTER_Y,
} from './MemoryScene.js';
import { PostFX } from './PostFX.js';
import { AudioEngine } from '../audio/AudioEngine.js';
import { BlowDetector } from '../audio/BlowDetector.js';
import { clamp, damp, easeInOutCubic, easeOutCubic, lerp, smoothstep } from './utils.js';

/**
 * 《今晚，你有一颗星》 — the dark, warm half of the night.
 *
 * The azure opening (src/sky.js) ends with one star falling out of the
 * "31" constellation; at the moment it lands, the sky calls begin() and this
 * scene takes over: the same golden stardust gathers into the black-and-gold
 * cake from v1, the six candles catch, a breath puts them out, and the light
 * becomes the golden Venice photograph.
 */
const WISH_END = 9.6;
const FINAL_AT = 8.3;
const WISH_HINT_AT = 5.0;
const WISH_HINT_UNTIL = 9.3;
const MEMORY_HINT_UNTIL = 4.6;

export class Experience {
  constructor({ canvas }) {
    this.canvas = canvas;
    this.ui = null;
    this.ready = false;
    this.started = false;
    this.paused = false;

    this.isCoarse = window.matchMedia('(pointer: coarse)').matches;
    this.isMobile = this.isCoarse || window.innerWidth < 720;
    this.quality = this.isMobile ? 'low' : 'high';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });
    this.renderer.setClearColor(0x030201, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    const width = window.innerWidth;
    const height = window.innerHeight;
    this.pixelRatio = this._computePixelRatio(width, height);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 130);
    this.camera.position.set(0, 2.4, 16);
    this.camera.lookAt(0, 0.3, 0);

    this.envMap = createStudioEnvironment(this.renderer);
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 0.62;

    this.backdrop = new Backdrop();
    this.scene.add(this.backdrop.group);

    this.post = new PostFX(this.renderer, this.scene, this.camera, {
      samples: this.isMobile ? 0 : 4,
    });
    this.post.setSize(width, height, this.pixelRatio);

    // ---- state ----
    this.phase = 'landing';
    this.stateTime = 0;
    this.elapsed = 0;
    this.memoryTime = 0;
    this.fade = 0;
    this.debugHold = false;
    this.enterT = 0;
    this.timePaused = false;
    this._layoutTimer = null;

    this.pointerNDC = new THREE.Vector2(0, 0);
    this.pointerSmooth = new THREE.Vector2(0, 0);
    this.pointerInside = false;
    this.pointerDown = false;
    this.pointerStrength = 0;
    this.pointerMotion = 0;
    this.pointerWorld = new THREE.Vector3(0, 0.3, 0);
    this.memoryPointerActive = 0;
    this.raycaster = new THREE.Raycaster();
    this.rayPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.tmpVec = new THREE.Vector3();

    this.wishHintShown = false;
    this.memoryHintShown = false;

    this.autoBlow = null;
    this.blowStarted = false;
    this.extinguishT = -1;
    this.blowStrength = 0;
    this.micAvailable = false;
    this.micRequested = false;
    this._whooshed = false;

    this.audio = new AudioEngine();
    this.blow = new BlowDetector();

    this.mood = { glow: 0.62, warmth: 0.8, mode: 0, bloom: 0.5 };
    this.moodTarget = { ...this.mood };

    this.clock = new THREE.Clock(false);
    this._tick = this._tick.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);

    this._bindEvents();
  }

  attachUI(ui) {
    this.ui = ui;
  }

  async init() {
    const loader = new THREE.ImageLoader();
    const image = await loader.loadAsync('/assets/memory.jpg');

    this.cakeWorld = new CakeWorld({
      renderer: this.renderer,
      scene: this.scene,
      quality: this.quality,
      callbacks: {
        onCandleLit: (i) => {
          if (this.audio.started) this.audio.chime(i);
        },
      },
    });
    this.cakeWorld.setPixelRatio(this.pixelRatio);
    // The cake sleeps behind the azure sky; it wakes when the falling star lands.
    this.cakeWorld.setVisible(false);

    this.memory = new MemoryScene({
      renderer: this.renderer,
      image,
      quality: this.quality,
    });
    this.memory.setPixelRatio(this.pixelRatio);
    this.scene.add(this.memory.group);

    // Warm the shaders up while the loader is still on screen, so the landing at
    // the end of the azure opening never hitches on a first-frame compile.
    this.cakeWorld.setVisible(true);
    this.memory.setVisible(true);
    this.memory.update(0.016, 0, { camera: this.camera, pointerWorld: this.pointerWorld, pointerActive: 0 });
    this.post.render(0);
    this.memory.setVisible(false);
    this.cakeWorld.setVisible(false);

    this.ready = true;
    this.clock.start();
    this._tick();
  }

  /* ------------------------------------------------------------ */
  /*  Public controls                                              */
  /* ------------------------------------------------------------ */

  /** Called on the very first gesture (the click on the sky) so audio is unlocked. */
  startAudio() {
    this.audio.start().catch((err) => console.warn('[Audio] start failed', err));
  }

  /** The falling star has landed: reveal the cake and let its stardust gather. */
  begin() {
    if (!this.ready || this.started) return;
    this.started = true;
    this.debugHold = false;
    this.paused = false;

    if (this.ui) {
      this.ui.setPhase('wish');
      this.ui.setAct(0, '许愿');
      this.ui.setHint('');
      this.ui.showMic(false);
    }

    this.phase = 'wish';
    this.stateTime = 0;
    this.enterT = 0;
    this.wishHintShown = false;
    this.fade = 0;
    this.cakeWorld.setVisible(true);
    this.cakeWorld.startWish();
    this._setMood({ glow: 0.8, warmth: 0.86, mode: 0, bloom: 0.62 });

    if (this.audio.started) this.audio.portal();
    this._requestMic();
  }

  toggleSound() {
    const muted = this.audio.toggleMute();
    if (this.ui) this.ui.setSoundMuted(muted);
    return muted;
  }

  /** Freeze the 3D scene (used when the night returns to the azure sky). */
  pause() {
    this.paused = true;
  }

  /** Hidden test / preview jumps: ?skip=wish | lit | blow | memory | forever */
  debugJump(mode) {
    if (!this.ready) return;
    this.started = true;
    this.debugHold = false;
    this.enterT = 10;
    this.paused = false;

    if (this.ui) {
      this.ui.skipSky();
      this.ui.setHudVisible(true);
      this.ui.setBottomVisible(true);
      this.ui.showMic(false);
      this.ui.setHint('');
      this.wishHintShown = true;
    }

    this.fade = 0;
    this.post.filmPass.uniforms.uFade.value = 0;

    if (mode === 'wish' || mode === 'lit' || mode === 'blow') {
      this.phase = 'wish';
      this.cakeWorld.setVisible(true);
      this.cakeWorld.startWish();
      this.stateTime = mode === 'wish' ? 0.7 : 9.2;
      this.cakeWorld.wishTime = mode === 'wish' ? 0.7 : mode === 'lit' ? 8.95 : 9.8;
      this.debugHold = mode === 'lit';
      this.ui.setAct(0, '许愿');
      this._setMood({ glow: 0.8, warmth: 0.86, mode: 0, bloom: 0.62 });
      this.mood = { ...this.moodTarget };
      this.backdrop.setMood(this.mood);
      return;
    }

    if (mode === 'memory' || mode === 'forever') {
      this.phase = mode === 'memory' ? 'memory' : 'forever';
      this.cakeWorld.setVisible(false);
      this.memory.setVisible(true);
      this.stateTime = mode === 'forever' ? 4 : 0;
      this.memoryTime = 0;
      this.ui.setAct(mode === 'memory' ? 2 : 3, mode === 'memory' ? '回忆' : '永远');
      if (mode === 'memory') {
        this.ui.setHint('想对你说');
        this.memoryHintShown = true;
        this._setMood({ glow: 0.7, warmth: 0.62, mode: 1, bloom: 0.55 });
      } else {
        this.memory.warmStart(9.2);
        this.memoryTime = 9.2;
        this.ui.showFinale();
        this._setMood({ glow: 0.75, warmth: 0.66, mode: 1, bloom: 0.62 });
      }
      this.mood = { ...this.moodTarget };
      this.backdrop.setMood(this.mood);
      this.post.setBloom(this.mood.bloom);
    }
  }

  /* ------------------------------------------------------------ */
  /*  Events                                                       */
  /* ------------------------------------------------------------ */

  _bindEvents() {
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('pointermove', this._onPointerMove, { passive: true });
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    window.addEventListener('keydown', this._onKeyDown);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.pixelRatio = this._computePixelRatio(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h, this.pixelRatio);
    if (this.cakeWorld) this.cakeWorld.setPixelRatio(this.pixelRatio);
    if (this.memory) this.memory.setPixelRatio(this.pixelRatio);
  }

  _computePixelRatio(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 2 : 1.75);
    const maxPixels = this.isMobile ? 2.6e6 : 4.2e6;
    let pr = dpr;
    if (w * h * pr * pr > maxPixels) {
      pr = Math.max(1, Math.sqrt(maxPixels / (w * h)));
    }
    return pr;
  }

  _updatePointerFromEvent(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  }

  _onPointerMove(e) {
    this._updatePointerFromEvent(e);
    this.pointerMotion = 1;
    if (e.pointerType === 'mouse' || this.pointerDown) {
      this.pointerInside = true;
    }
    if (this.phase === 'forever' && this.ui) {
      const overPhoto = this._isPointerOverPhoto();
      if (overPhoto) this.ui.markFinaleTouched();
    }
  }

  _onPointerDown(e) {
    this._updatePointerFromEvent(e);
    this.pointerDown = true;
    this.pointerInside = true;

    if (this.phase === 'blow' && this.extinguishT < 0 && !this.blowStarted && !this.autoBlow) {
      // Tap / click fallback: a visible gust bends the flames before they go out.
      this.autoBlow = { t: 0 };
      if (!this._whooshed) {
        this._whooshed = true;
        this.audio.whoosh();
      }
      if (e.cancelable) e.preventDefault();
    }

    if (this.phase === 'forever' && this.ui) this.ui.markFinaleTouched();
  }

  _onPointerUp(e) {
    this.pointerDown = false;
    if (e.pointerType !== 'mouse') this.pointerInside = false;
  }

  _onPointerLeave() {
    this.pointerInside = false;
    this.pointerDown = false;
  }

  _onKeyDown(e) {
    if (e.code === 'Space' && this.phase === 'blow' && this.extinguishT < 0 && !this.blowStarted && !this.autoBlow) {
      if (e.target && e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      this.autoBlow = { t: 0 };
      if (!this._whooshed) {
        this._whooshed = true;
        this.audio.whoosh();
      }
    }
  }

  _isPointerOverPhoto() {
    const margin = 0.2;
    return (
      Math.abs(this.pointerWorld.x) < PHOTO_W / 2 + margin &&
      Math.abs(this.pointerWorld.y - PHOTO_CENTER_Y) < PHOTO_H / 2 + margin
    );
  }

  /* ------------------------------------------------------------ */
  /*  Microphone & blowing                                         */
  /* ------------------------------------------------------------ */

  _requestMic() {
    if (this.micRequested) return;
    this.micRequested = true;
    this.blow
      .start(this.audio.ctx)
      .then((ok) => {
        this.micAvailable = ok;
        if (ok) {
          if (this.phase === 'blow' && this.extinguishT < 0) {
            this._refreshBlowHint();
            this.ui.showMic(true);
          }
        } else {
          if (this.phase === 'blow' && this.extinguishT < 0) {
            this._refreshBlowHint();
            this.ui.showMic(false);
          }
        }
      })
      .catch(() => {
        this.micAvailable = false;
      });
  }

  _refreshBlowHint() {
    if (!this.ui) return;
    if (this.micAvailable) {
      this.ui.setHint('深吸一口气，轻轻吹向蜡烛<small>或轻点任意处，吹灭蜡烛</small>');
    } else {
      this.ui.setHint('轻点任意处，吹灭蜡烛<small>麦克风未开启，你的触碰就足够</small>');
    }
  }

  _enterBlow() {
    this.phase = 'blow';
    this.stateTime = 0;
    this.extinguishT = -1;
    this.blowStarted = false;
    this.autoBlow = null;
    this.blowStrength = 0;
    this.blow.energy = 0;
    this.blow.level = 0;
    this._whooshed = false;

    if (this.ui) {
      this.ui.setAct(1, '此刻');
      this._refreshBlowHint();
      this.ui.showMic(this.micAvailable);
      if (this.micRequested && !this.micAvailable) {
        this.ui.showToast('没有麦克风也没关系——轻点一下就能吹灭。', 4200);
      }
    }
  }

  _startExtinguish() {
    if (this.blowStarted) return;
    this.blowStarted = true;
    this.extinguishT = 0;
    this.autoBlow = null;
    this.cakeWorld.extinguishAll();
    if (!this._whooshed) {
      this._whooshed = true;
      this.audio.whoosh();
    }
    this.blow.stop();
    if (this.ui) {
      this.ui.showMic(false);
      this.ui.setHint('');
    }
  }

  _updateBlow(dt) {
    let targetStrength = 0;

    if (this.extinguishT >= 0) {
      this.extinguishT += dt;
      targetStrength = 0;
    } else if (this.autoBlow) {
      this.autoBlow.t += dt;
      const t = this.autoBlow.t;
      targetStrength = smoothstep(0, 0.22, t) * (1 - smoothstep(0.55, 0.95, t));
      if (t > 0.42 && !this.blowStarted) this._startExtinguish();
      if (t > 1.15) this.autoBlow = null;
    } else if (this.micAvailable) {
      const res = this.blow.update(dt);
      targetStrength = res.level;
      if (this.ui) this.ui.setMicLevel(res.level);
      if (res.level > 0.18 && !this._whooshed) {
        this._whooshed = true;
        this.audio.whoosh();
      }
      if (res.level < 0.06) this._whooshed = false;
      if (res.energy >= 0.62 && !this.blowStarted) this._startExtinguish();
    } else {
      this.blow.level = damp(this.blow.level, 0, 8, dt);
    }

    this.blowStrength = damp(this.blowStrength, targetStrength, 9, dt);
    this.cakeWorld.setBlowStrength(this.blowStrength);
  }

  /* ------------------------------------------------------------ */
  /*  Act transitions                                              */
  /* ------------------------------------------------------------ */

  _enterInterlude() {
    this.phase = 'interlude';
    this.stateTime = 0;
    this.autoBlow = null;
    this.blowStrength = 0;
    this.cakeWorld.setBlowStrength(0);
    this.cakeWorld.dimForInterlude();

    if (this.ui) {
      this.ui.setBottomVisible(false);
      this.ui.setHint('');
      this.ui.showMic(false);
    }
    this._setMood({ glow: 0.24, warmth: 0.35, mode: 0, bloom: 0.4 });
  }

  _enterMemory() {
    this.phase = 'memory';
    this.stateTime = 0;
    this.memoryTime = 0;
    this.memoryHintShown = false;
    this.memoryPointerActive = 0;
    this.cakeWorld.setVisible(false);
    this.memory.setVisible(true);

    if (this.ui) {
      this.ui.setBottomVisible(true);
      this.ui.setAct(2, '回忆');
      this.ui.showMic(false);
      this.ui.setHint('想对你说', { delay: 1900 });
    }
    this._setMood({ glow: 0.7, warmth: 0.62, mode: 1, bloom: 0.55 });
  }

  _enterForever() {
    this.phase = 'forever';
    this.stateTime = 0;
    if (this.ui) {
      this.ui.setAct(3, '永远');
      this.ui.showFinale();
    }
    this.audio.finale();
    this._setMood({ glow: 0.75, warmth: 0.66, mode: 1, bloom: 0.62 });
  }

  _setMood(target) {
    Object.assign(this.moodTarget, target);
  }

  /* ------------------------------------------------------------ */
  /*  Camera                                                       */
  /* ------------------------------------------------------------ */

  _cakeCameraEnd(aspect) {
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const distByWidth = 4.95 / (2 * tanHalf * aspect);
    return Math.max(8.9, distByWidth);
  }

  /** Slow drifting pose of the opening universe; also the start of the push-in. */
  _landingPose(t, px, py) {
    return {
      x: Math.sin(t * 0.09) * 0.55 + px * 0.85,
      y: 2.55 + Math.sin(t * 0.13) * 0.16 + py * 0.28,
      z: 19.4 + Math.sin(t * 0.07) * 0.35,
      tx: px * 0.3,
      ty: 0.55 + py * 0.14,
    };
  }

  _updateCamera(dt) {
    const aspect = this.camera.aspect;
    const px = this.pointerSmooth.x;
    const py = this.pointerSmooth.y;
    const t = this.elapsed;
    let fov = 36;

    if (this.phase === 'landing') {
      const p = this._landingPose(t, px, py);
      this.camera.position.set(p.x, p.y, p.z);
      this.camera.lookAt(p.tx, p.ty, 0);
    } else if (this.phase === 'wish' || this.phase === 'blow' || this.phase === 'interlude') {
      const dist = this._cakeCameraEnd(aspect);
      const pushT = easeInOutCubic(clamp(this.stateTime / 10.8));
      const startX = 0.0;
      const startY = 2.85;
      const startZ = dist * 1.55 + 1.2;
      const endX = 0.28;
      const endY = 1.28;
      const endZ = dist - (this.phase === 'blow' ? this.blowStrength * 0.32 : 0);

      let x = startX + (endX - startX) * pushT;
      let y = startY + (endY - startY) * pushT;
      let z = startZ + (endZ - startZ) * pushT;

      x += Math.sin(t * 0.12) * 0.16 + px * 0.4;
      y += Math.cos(t * 0.16) * 0.05 + py * 0.18;
      if (this.phase === 'interlude') z += this.stateTime * 0.18;

      let targetX = px * 0.1;
      let targetY = 0.35 + (-0.36 - 0.35) * pushT + py * 0.05;

      // Leaving the opening: glide from the drifting universe into the cake framing.
      if (this.phase === 'wish' && this.enterT < 1.7) {
        const k = easeInOutCubic(clamp(this.enterT / 1.7, 0, 1));
        const p = this._landingPose(t, px, py);
        x = lerp(p.x, x, k);
        y = lerp(p.y, y, k);
        z = lerp(p.z, z, k);
        targetX = lerp(p.tx, targetX, k);
        targetY = lerp(p.ty, targetY, k);
      }

      this.camera.position.set(x, y, z);
      this.camera.lookAt(targetX, targetY, 0);
    } else {
      // Memory / Forever: frame the photo with room for the blessing underneath.
      // As the finale arrives the photo lifts and shrinks a little, so the whole
      // seven-line verse fits below it without crowding the frame.
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
      const narrow = aspect < 0.85;
      const landscape = window.innerHeight < 560 && aspect > 1.5;
      const toForever = this.phase === 'forever' ? smoothstep(0, 2.6, this.stateTime) : 0;
      // Shorter windows give the photo slightly less height, so the verse never touches it.
      const roomy = clamp((window.innerHeight - 620) / 280, 0, 1);
      const restH = lerp(narrow ? 0.5 : 0.46, narrow ? 0.56 : 0.54, roomy);
      const restC = lerp(narrow ? 0.325 : 0.318, narrow ? 0.345 : 0.348, roomy);
      const photoH = landscape ? 0.78 : lerp(0.62, restH, toForever);
      const photoW = landscape ? 0.46 : lerp(0.88, narrow ? 0.88 : 0.82, toForever);
      const centerFrac = landscape ? 0.515 : lerp(0.402, restC, toForever);
      const visibleH = Math.max(PHOTO_H / photoH, PHOTO_W / photoW / aspect);
      const dist = visibleH / (2 * tanHalf);
      const lookY = PHOTO_CENTER_Y - (0.5 - centerFrac) * visibleH;
      // In short landscape windows the finale sits on the right, so the photo moves left.
      const sideShift = landscape ? 0.24 * visibleH * aspect : 0;

      const introT = easeOutCubic(clamp(this.memoryTime / 7.2));
      const par = smoothstep(6.1, 8.2, this.memoryTime);
      const z = dist + (1 - introT) * 0.9;
      const parX = px * 0.42 * par;
      const camY = lookY + py * 0.24 * par;

      this.camera.position.set(sideShift + parX, camY, z);
      this.camera.lookAt(sideShift + parX * 0.28, camY * 0.28 + lookY * 0.72, 0.12);
    }

    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  _updatePointerWorld() {
    const isMemory = this.phase === 'memory' || this.phase === 'forever';
    const planeZ = isMemory ? 0.18 : 0;
    this.rayPlane.constant = -planeZ;

    // While the mouse is outside (or a finger is lifted) let the ray fall back to the centre.
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.rayPlane, this.tmpVec);
    if (hit) {
      if (isMemory) {
        this.pointerWorld.set(
          clamp(hit.x, -PHOTO_W * 0.75, PHOTO_W * 0.75),
          clamp(hit.y, -1.6, PHOTO_CENTER_Y + PHOTO_H * 0.75),
          planeZ,
        );
      } else {
        this.pointerWorld.set(clamp(hit.x, -6.5, 6.5), clamp(hit.y, -3.6, 5.2), 0);
      }
    }

    const dt = this._lastDt || 0.016;
    // A resting cursor should let the memory heal, so the scatter only responds
    // while the hand is actually moving (or a finger is held on the glass).
    this.pointerMotion = damp(this.pointerMotion, 0, 2.0, dt);
    if (isMemory) {
      this.pointerStrength = damp(this.pointerStrength, 0, 4, dt);
      const engaged = this.isCoarse ? this.pointerDown : this.pointerInside && this.pointerMotion > 0.16;
      const active = this.phase === 'forever' && engaged && this._isPointerOverPhoto() ? 1 : 0;
      this.memoryPointerActive = damp(this.memoryPointerActive, active, 9, dt);
    } else {
      this.memoryPointerActive = 0;
      const d = Math.hypot(this.pointerWorld.x, (this.pointerWorld.y + 0.2) * 0.78);
      const target = this.pointerInside ? smoothstep(5.6, 1.9, d) : 0;
      this.pointerStrength = damp(this.pointerStrength, target, 3.2, dt);
    }
  }

  /* ------------------------------------------------------------ */
  /*  Main loop                                                    */
  /* ------------------------------------------------------------ */

  _tick() {
    requestAnimationFrame(this._tick);
    if (!this.ready || this.paused) return;

    const rawDt = Math.min(this.clock.getDelta(), 0.05);
    const dt = this.timePaused ? 0 : rawDt;
    this._lastDt = dt;
    this.elapsed += dt;

    // Behind the azure sky nothing is visible yet — keep the GPU quiet.
    if (this.phase === 'landing') return;

    this.stateTime += dt;
    if (this.phase === 'wish') this.enterT += dt;
    if (this.phase === 'memory' || this.phase === 'forever') this.memoryTime += dt;

    if (this.debugHold && this.phase === 'wish') this.stateTime = 9.2;

    // Smooth pointer for camera parallax.
    const targetPX = this.pointerInside ? this.pointerNDC.x : 0;
    const targetPY = this.pointerInside ? this.pointerNDC.y : 0;
    this.pointerSmooth.x = damp(this.pointerSmooth.x, targetPX, 3.6, dt);
    this.pointerSmooth.y = damp(this.pointerSmooth.y, targetPY, 3.6, dt);

    this._updateCamera(dt);
    this._updatePointerWorld();

    const pointerArgs = {
      camera: this.camera,
      pointerWorld: this.pointerWorld,
      pointerStrength: this.pointerStrength,
    };

    switch (this.phase) {
      case 'wish': {
        this.fade = 0;
        this.cakeWorld.update(dt, this.elapsed, pointerArgs);

        if (!this.wishHintShown && this.stateTime >= WISH_HINT_AT) {
          this.wishHintShown = true;
          if (this.ui) {
            this.ui.setHint(
              this.isCoarse ? '在蛋糕旁滑动，星尘在听。' : '把光标靠近蛋糕，星尘在听。',
            );
          }
        }
        if (this.wishHintShown && this.stateTime >= WISH_HINT_UNTIL && this.ui) {
          this.ui.setHint('');
        }
        if (this.stateTime >= WISH_END && !this.debugHold) this._enterBlow();
        break;
      }
      case 'blow': {
        this.fade = 0;
        this._updateBlow(dt);
        this.cakeWorld.update(dt, this.elapsed, pointerArgs);
        if (this.extinguishT >= 0 && this.extinguishT > 0.92 && this.cakeWorld.areAllOut()) {
          this._enterInterlude();
        }
        break;
      }
      case 'interlude': {
        this.cakeWorld.update(dt, this.elapsed, { ...pointerArgs, pointerStrength: 0 });
        this.fade = smoothstep(1.5, 1.88, this.stateTime);
        if (this.stateTime >= 1.9) this._enterMemory();
        break;
      }
      case 'memory': {
        this.fade = 1 - smoothstep(0.0, 1.25, this.stateTime);
        // Start almost in darkness; let the golden world return as the memory forms.
        const bgReveal = smoothstep(1.2, 6.4, this.memoryTime);
        this.moodTarget.glow = lerp(0.2, 0.7, bgReveal);
        this.moodTarget.warmth = lerp(0.22, 0.62, bgReveal);
        this.moodTarget.bloom = lerp(0.34, 0.55, bgReveal);
        this.memory.update(dt, this.memoryTime, {
          camera: this.camera,
          pointerWorld: this.pointerWorld,
          pointerActive: 0,
        });
        if (this.memoryHintShown && this.memoryTime >= MEMORY_HINT_UNTIL && this.ui) {
          this.ui.setHint('');
        }
        if (this.memoryTime >= FINAL_AT) this._enterForever();
        break;
      }
      case 'forever': {
        this.fade = 0;
        this._setMood({ glow: 0.75, warmth: 0.66, mode: 1, bloom: 0.62 });
        this.memory.update(dt, this.memoryTime, {
          camera: this.camera,
          pointerWorld: this.pointerWorld,
          pointerActive: this.memoryPointerActive,
        });
        break;
      }
      default:
        break;
    }

    // Mood interpolation: glow, warmth, bloom and backdrop mode.
    const k = 1 - Math.exp(-1.7 * dt);
    this.mood.glow += (this.moodTarget.glow - this.mood.glow) * k;
    this.mood.warmth += (this.moodTarget.warmth - this.mood.warmth) * k;
    this.mood.bloom += (this.moodTarget.bloom - this.mood.bloom) * k;
    this.mood.mode += (this.moodTarget.mode - this.mood.mode) * k;

    this.backdrop.setMood({ glow: this.mood.glow, warmth: this.mood.warmth, mode: this.mood.mode });
    this.backdrop.update(this.elapsed, this.camera);
    this.post.setBloom(this.mood.bloom);
    this.post.filmPass.uniforms.uFade.value = this.fade;

    this.post.render(this.elapsed);
  }
}
