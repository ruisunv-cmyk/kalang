import * as THREE from 'three';
import {
  GLSL_SIMPLEX_3D,
  TAU,
  clamp,
  damp,
  easeInOutCubic,
  easeOutCubic,
  lerp,
  mulberry32,
  smoothstep,
} from './utils.js';

/**
 * Timeline of the opening ritual, in seconds after `start()`.
 * The DOM overlay (see style.css, "Landing" section) follows the same clock:
 *   streak sweeps        0.50 → 1.85   (CSS: nothing yet)
 *   dust gathers         1.00 → 2.80
 *   "Happy Birthday"     1.95 → 4.35   (CSS letter delays 1.95s + i * 0.075s)
 *   "家琅!" from dust    3.35 → 5.15   (CSS name fade 4.75s)
 *   orbit dust           4.90 → 6.30
 *   portal button        5.35 → 6.65   (CSS .portal delay 5.35s)
 */
export const PRELUDE_TIMING = {
  STREAK_START: 0.5,
  STREAK_DUR: 1.35,
  GATHER_START: 1.0,
  NAME_START: 3.35,
  NAME_DELAY: 0.8,
  NAME_FLIGHT: 1.0,
  ORBIT_IN: 4.9,
  PORTAL_IN: 5.35,
};

const NAME_TEXT = '家琅!';
const CAM_DIST = 5.0;

export class Prelude {
  constructor({ scene, camera, quality = 'high', reducedMotion = false }) {
    this.scene = scene;
    this.camera = camera;
    this.isMobile = quality === 'low';
    this.reducedMotion = reducedMotion;

    this.group = new THREE.Group();
    this.group.name = 'Prelude';
    scene.add(this.group);

    // Camera-space layer: everything that must stay locked to the screen
    // (the sweeping light line, the name written in dust, the click burst).
    scene.add(camera);
    this.camGroup = new THREE.Group();
    this.camGroup.name = 'PreludeCam';
    camera.add(this.camGroup);

    this.visible = true;
    this.active = false;
    this.time = reducedMotion ? 9.0 : 0;
    this.clock = 0;
    this.departT = -1;
    this.pixelRatio = 1;
    this.viewW = 1;
    this.viewH = 1;
    this.aspect = 1;
    this.tanHalf = Math.tan(THREE.MathUtils.degToRad(18));
    this.worldPx = 1000;
    this.pxScale = 1;
    this.parallax = new THREE.Vector2();
    this.rng = mulberry32(20261224);
    this.nameCount = this.isMobile ? 3800 : 7200;
    this._meteorTimer = 2.6;
    this._nameCenterNdc = new THREE.Vector2(0, 0.05);
    this._burstCenterNdc = new THREE.Vector2(0, -0.22);

    this.nebulaMats = [];
    this.beamMats = [];
    this.dustLayers = [];
    this.meteors = [];

    this._buildNebula();
    this._buildBeams();
    this._buildCore();
    this._buildDust();
    this._buildMeteors();
    this._buildStreak();
    this._buildNameDust();
    this._buildOrbitDust();
    this._buildBurst();

    this.setSize(window.innerWidth, window.innerHeight, 1);
    this.setVisible(true);
  }

  /* ------------------------------------------------------------------ */
  /*  Builders                                                           */
  /* ------------------------------------------------------------------ */

  _buildNebula() {
    const geo = new THREE.PlaneGeometry(1, 1);
    const defs = [
      { pos: [-2.2, 1.6, -16], size: [56, 32], seed: 1.3, base: 0.62, speed: 1.0 },
      { pos: [3.2, -0.6, -11.5], size: [42, 25], seed: 7.1, base: 0.5, speed: 1.4 },
    ];
    for (const d of defs) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: d.seed },
          uBase: { value: d.base },
          uOpacity: { value: 0 },
          uSpeed: { value: d.speed },
          uParallax: { value: new THREE.Vector2() },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uSeed;
          uniform float uBase;
          uniform float uOpacity;
          uniform float uSpeed;
          uniform vec2 uParallax;
          varying vec2 vUv;
          ${GLSL_SIMPLEX_3D}
          float fbm2(vec3 p) {
            float s = 0.0;
            float a = 0.55;
            for (int i = 0; i < 2; i++) {
              s += a * snoise(p);
              p = p * 2.07 + vec3(9.1, 5.3, 2.7);
              a *= 0.5;
            }
            return s;
          }
          void main() {
            vec2 p = (vUv - 0.5) * vec2(2.7, 1.6) + uParallax * 0.1 + uSeed;
            float t = uTime * 0.05 * uSpeed;
            float n1 = fbm2(vec3(p * 0.95, t));
            float n2 = fbm2(vec3(p * 1.9 + n1 * 0.6 - uSeed, t * 1.3 + 5.0));
            float n = n1 * 0.62 + n2 * 0.38;
            float cloud = smoothstep(0.18, 0.7, n);
            float r = length((vUv - vec2(0.5, 0.52)) * vec2(1.3, 1.0));
            float mask = smoothstep(0.8, 0.08, r);
            vec3 deep = vec3(0.42, 0.17, 0.04);
            vec3 hot = vec3(1.0, 0.64, 0.28);
            vec3 col = mix(deep, hot, smoothstep(0.3, 0.88, n));
            col += vec3(0.3, 0.2, 0.08) * smoothstep(0.66, 0.95, n);
            float a = cloud * mask * uBase * uOpacity;
            gl_FragColor = vec4(col * a * 1.15, a);
          }
        `,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...d.pos);
      mesh.scale.set(d.size[0], d.size[1], 1);
      mesh.renderOrder = -60;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.nebulaMats.push(mat);
    }
  }

  _buildBeams() {
    const geo = new THREE.PlaneGeometry(1, 1);
    const defs = [
      { x: -1.4, y: 4.4, z: -8.5, w: 2.5, h: 20, tilt: 0.17, seed: 0.3, base: 0.18, phase: 0.0 },
      { x: 1.7, y: 4.8, z: -9.6, w: 3.1, h: 22, tilt: -0.23, seed: 1.9, base: 0.155, phase: 1.7 },
      { x: 0.1, y: 5.0, z: -10.6, w: 1.7, h: 21, tilt: 0.05, seed: 4.4, base: 0.13, phase: 3.1 },
    ];
    for (const d of defs) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: d.seed },
          uBase: { value: d.base },
          uOpacity: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uSeed;
          uniform float uBase;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float x = (vUv.x - 0.5) * 2.0;
            float y = vUv.y;
            float rays = 0.7 + 0.3 * sin(y * 7.0 - uTime * 0.42 + uSeed * 5.0 + sin(x * 2.6 + uTime * 0.28 + uSeed) * 1.4);
            float body = smoothstep(0.0, 0.5, y) * (1.0 - smoothstep(0.6, 1.0, y));
            float edge = pow(max(0.0, 1.0 - abs(x)), 2.4);
            float a = body * edge * rays * uBase * uOpacity;
            gl_FragColor = vec4(vec3(1.0, 0.7, 0.36) * a * 1.5, a);
          }
        `,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(d.x, d.y, d.z);
      mesh.scale.set(d.w, d.h, 1);
      mesh.rotation.z = d.tilt;
      mesh.renderOrder = -50;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.beamMats.push({ mat, mesh, phase: d.phase, baseX: d.x });
    }
  }

  _buildCore() {
    this.coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBase: { value: 0.5 },
        uOpacity: { value: 0 },
        uFlare: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uBase;
        uniform float uOpacity;
        uniform float uFlare;
        varying vec2 vUv;
        void main() {
          vec2 c = (vUv - 0.5) * 2.0;
          float d = length(c);
          float halo = exp(-d * d * 4.2);
          float core = exp(-d * d * 30.0);
          float streak = exp(-abs(c.y) * 46.0) * exp(-abs(c.x) * 2.2);
          float pulse = 0.76 + 0.24 * sin(uTime * 0.52);

          // Lens flare: ghost discs strung along the anamorphic axis.
          vec2 g1 = c - vec2(-0.34, 0.07);
          vec2 g2 = c - vec2(0.23, -0.05);
          vec2 g3 = c - vec2(0.52, -0.11);
          float ghosts = exp(-dot(g1, g1) * 120.0) * 0.5
                       + exp(-dot(g2, g2) * 70.0) * 0.34
                       + exp(-dot(g3, g3) * 46.0) * 0.22;
          float flareAmt = 0.14 + 0.86 * uFlare;

          float base = (halo * 0.4 * pulse + core * (0.5 + 0.28 * pulse)) * uBase * uOpacity;
          float anam = (streak * 1.15 + ghosts) * uBase * uOpacity * flareAmt;
          vec3 col = mix(vec3(1.0, 0.52, 0.18), vec3(1.0, 0.87, 0.64), clamp(core * 1.3 + streak * 0.45 * flareAmt, 0.0, 1.0));
          vec3 flareCol = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.9, 0.72), clamp(ghosts * 1.6, 0.0, 1.0));
          vec3 outc = col * base + flareCol * anam;
          gl_FragColor = vec4(outc * 2.2, base + anam);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.coreMat);
    mesh.position.set(0, 0.42, -3.6);
    mesh.scale.set(17, 11, 1);
    mesh.renderOrder = -30;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  _dustMaterial(layer) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uGather: { value: 0 },
        uOpacity: { value: 0 },
        uBurst: { value: 0 },
        uLayer: { value: layer },
        uWorldPx: { value: 1000 },
        uParallax: { value: new THREE.Vector2() },
        uCenter: { value: new THREE.Vector3(0, 0.85, 0) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uGather;
        uniform float uOpacity;
        uniform float uBurst;
        uniform float uLayer;
        uniform float uWorldPx;
        uniform vec2 uParallax;
        uniform vec3 uCenter;
        attribute float aSeed;
        attribute float aSize;
        attribute float aParallax;
        attribute float aTone;
        attribute vec3 aOrbit;
        varying float vAlpha;
        varying float vTone;
        void main() {
          vec3 p = position;
          float t = uTime;
          p.x += sin(t * 0.13 + aSeed * 6.283 + p.y * 0.22) * 0.55 + sin(t * 0.05 + p.z * 0.17 + aSeed * 3.0) * 0.42;
          p.y += cos(t * 0.11 + aSeed * 5.0 + p.x * 0.18) * 0.42 + sin(t * 0.07 + aSeed * 2.0) * 0.26;
          p.z += sin(t * 0.09 + aSeed * 4.0 + p.y * 0.2) * 0.36;
          p.xy += uParallax * aParallax;

          // Gathering: dust spirals in and settles into a slow orbit around the title.
          float dir = aSeed > 0.5 ? 1.0 : -1.0;
          float ang = aOrbit.y + t * (0.15 + 0.11 * aSeed) * dir;
          float r = aOrbit.x * (1.0 + 0.06 * sin(t * 0.7 + aSeed * 9.0));
          vec3 orbitPos = uCenter + vec3(
            cos(ang) * r,
            sin(ang) * r * 0.42 + aOrbit.z,
            sin(ang * 0.7 + aSeed * 6.0) * r * 0.42 - 1.6
          );
          p = mix(p, orbitPos, uGather * uLayer);

          vec3 rel = p - uCenter;
          float d2 = length(rel.xy) + 0.001;
          p.xy += (rel.xy / d2) * uBurst * (2.4 + 2.4 * aSeed);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float distZ = max(0.6, -mv.z);
          gl_PointSize = clamp(aSize * uWorldPx / distZ, 1.0, uLayer < 0.5 ? 72.0 : 36.0);
          float tw = 0.62 + 0.38 * sin(t * (0.8 + aSeed * 2.2) + aSeed * 40.0);
          vAlpha = uOpacity * tw * (1.0 + uBurst * 0.9);
          vTone = aTone;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vTone;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float soft = smoothstep(1.0, 0.0, d);
          float core = smoothstep(0.42, 0.0, d);
          float a = (pow(soft, 1.7) * 0.62 + core * 0.55) * vAlpha;
          vec3 col = mix(vec3(1.0, 0.6, 0.24), vec3(1.0, 0.88, 0.66), vTone);
          gl_FragColor = vec4(col * a * 1.85, a);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }

  _buildDust() {
    const rng = this.rng;
    const layers = [
      // far, mid, near (near = big out-of-focus bokeh close to the lens)
      { count: this.isMobile ? 850 : 1900, box: [15, 8, -20, -6], size: [0.05, 0.11], parallax: [0.25, 0.6], layer: 1.0, opacity: 0.62, orbit: [2.4, 6.8], zOff: [-2.2, 0.2] },
      { count: this.isMobile ? 560 : 1250, box: [11, 6, -6, 2], size: [0.055, 0.13], parallax: [0.5, 1.05], layer: 0.95, opacity: 0.74, orbit: [1.7, 5.0], zOff: [-1.0, 1.0] },
      { count: this.isMobile ? 18 : 36, box: [9, 5, 8.5, 12.5], size: [0.16, 0.34], parallax: [0.75, 1.25], layer: 0.25, opacity: 0.12, orbit: [3.0, 7.0], zOff: [-3.0, -0.5] },
    ];
    for (const L of layers) {
      const n = L.count;
      const pos = new Float32Array(n * 3);
      const seed = new Float32Array(n);
      const size = new Float32Array(n);
      const par = new Float32Array(n);
      const tone = new Float32Array(n);
      const orbit = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = (rng() * 2 - 1) * L.box[0];
        pos[i * 3 + 1] = (rng() * 2 - 1) * L.box[1] + 0.4;
        pos[i * 3 + 2] = L.box[2] + rng() * (L.box[3] - L.box[2]);
        seed[i] = rng();
        size[i] = L.size[0] + Math.pow(rng(), 2.0) * (L.size[1] - L.size[0]);
        par[i] = L.parallax[0] + rng() * (L.parallax[1] - L.parallax[0]);
        tone[i] = Math.pow(rng(), 1.4);
        orbit[i * 3] = L.orbit[0] + rng() * (L.orbit[1] - L.orbit[0]);
        orbit[i * 3 + 1] = rng() * TAU;
        orbit[i * 3 + 2] = L.zOff[0] + rng() * (L.zOff[1] - L.zOff[0]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
      geo.setAttribute('aParallax', new THREE.BufferAttribute(par, 1));
      geo.setAttribute('aTone', new THREE.BufferAttribute(tone, 1));
      geo.setAttribute('aOrbit', new THREE.BufferAttribute(orbit, 3));
      const mat = this._dustMaterial(L.layer);
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = L.layer < 0.5 ? 6 : 2;
      this.group.add(points);
      this.dustLayers.push({ mat, points, base: L.opacity });
    }
  }

  _buildMeteors() {
    const geo = new THREE.PlaneGeometry(1, 1);
    const count = this.isMobile ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uHead: { value: new THREE.Vector3() },
          uDir: { value: new THREE.Vector3(1, -0.3, 0) },
          uLen: { value: 5 },
          uWidth: { value: 0.18 },
          uAlpha: { value: 0 },
        },
        vertexShader: /* glsl */ `
          uniform vec3 uHead;
          uniform vec3 uDir;
          uniform float uLen;
          uniform float uWidth;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 dir = normalize(uDir);
            vec3 side = normalize(cross(dir, vec3(0.0, 0.0, 1.0)));
            float along = uv.x;
            vec3 p = uHead - dir * uLen * (1.0 - along)
                   + side * (uv.y - 0.5) * uWidth * (0.18 + 0.82 * along);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            // Clamped base: pow() with a negative base is undefined and yields
            // NaN on ANGLE/D3D, which bloom then smears into black rectangles.
            float x = clamp(vUv.x, 0.0, 1.0);
            float y = (vUv.y - 0.5) * 2.0;
            float taper = pow(x, 1.6);
            float core = exp(-(y * y) / (0.012 + 0.05 * taper));
            float glow = exp(-(y * y) / (0.09 + 0.5 * taper));
            float trail = pow(x, 2.6);
            float dx = (1.0 - x) * 16.0;
            float head = exp(-dx * dx) * exp(-(y * y) / 0.35);
            float a = ((core * 0.85 + glow * 0.3) * trail + head * 0.9) * uAlpha;
            // Only luminous fragments should render; hide the rectangular plane's
            // transparent corners so they cannot appear as a dark polygon.
            if (a < 0.012) discard;
            vec3 col = mix(vec3(1.0, 0.66, 0.3), vec3(1.0, 0.93, 0.8), clamp(head + core * trail * 0.4, 0.0, 1.0));
            gl_FragColor = vec4(col * a * 1.3, a);
          }
        `,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      mesh.visible = false;
      this.group.add(mesh);
      this.meteors.push({ mesh, mat, active: false, t: 0, life: 1, head: new THREE.Vector3(), vel: new THREE.Vector3(), brightness: 1 });
    }
  }

  _buildStreak() {
    this.streakMat = new THREE.ShaderMaterial({
      uniforms: {
        uHead: { value: -1.2 },
        uTail: { value: 0.85 },
        uY: { value: 0.06 },
        uThick: { value: 0.3 },
        uAspect: { value: 1 },
        uTan: { value: 0.325 },
        uDist: { value: CAM_DIST },
        uAlpha: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uHead;
        uniform float uTail;
        uniform float uY;
        uniform float uThick;
        uniform float uAspect;
        uniform float uTan;
        uniform float uDist;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          float x = mix(uHead - uTail, uHead, uv.x);
          float y = uY + (uv.y - 0.5) * uThick;
          vec3 p = vec3(x * uAspect * uTan * uDist, y * uTan * uDist, -uDist);
          gl_Position = projectionMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          float x = clamp(vUv.x, 0.0, 1.0);
          float y = (vUv.y - 0.5) * 2.0;
          float trail = pow(x, 2.6);
          float core = exp(-y * y * 26.0);
          float glow = exp(-y * y * 3.2) * 0.42;
          float sx = (1.0 - x) * 9.0;
          float head = exp(-sx * sx);
          float a = ((core * 0.9 + glow) * trail + head * (core * 0.9 + glow * 1.6)) * uAlpha;
          vec3 col = mix(vec3(1.0, 0.7, 0.36), vec3(1.0, 0.95, 0.84), clamp(head + core * trail, 0.0, 1.0));
          gl_FragColor = vec4(col * a * 1.25, a);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.streak = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.streakMat);
    this.streak.frustumCulled = false;
    this.streak.renderOrder = 30;
    this.streak.visible = false;
    this.camGroup.add(this.streak);
  }

  _buildNameDust() {
    const N = this.nameCount;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('aTarget', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
    geo.setAttribute('aStart', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
    geo.setAttribute('aOffset', new THREE.BufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(N), 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
    geo.setAttribute('aTone', new THREE.BufferAttribute(new Float32Array(N), 1));
    geo.setAttribute('aDelay', new THREE.BufferAttribute(new Float32Array(N), 1));
    geo.setAttribute('aHero', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.nameGeo = geo;

    // CPU spring state for pointer interaction (aspect-corrected NDC units).
    this.nameOffX = new Float32Array(N);
    this.nameOffY = new Float32Array(N);
    this.nameVelX = new Float32Array(N);
    this.nameVelY = new Float32Array(N);
    this._namePtrPrev = new THREE.Vector2(0, 0);
    this._namePtrInit = false;

    this.nameMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStart: { value: PRELUDE_TIMING.NAME_START },
        uDur: { value: PRELUDE_TIMING.NAME_FLIGHT },
        uAspect: { value: 1 },
        uTan: { value: 0.325 },
        uDist: { value: CAM_DIST },
        uPxScale: { value: 1 },
        uOpacity: { value: 0 },
        uBurst: { value: 0 },
        uCenterNdc: { value: new THREE.Vector2() },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uStart;
        uniform float uDur;
        uniform float uAspect;
        uniform float uTan;
        uniform float uDist;
        uniform float uPxScale;
        uniform float uOpacity;
        uniform float uBurst;
        uniform vec2 uCenterNdc;
        attribute vec2 aTarget;
        attribute vec2 aStart;
        attribute vec2 aOffset;
        attribute float aSeed;
        attribute float aSize;
        attribute float aTone;
        attribute float aDelay;
        attribute float aHero;
        varying float vAlpha;
        varying float vHero;
        varying vec3 vColor;
        void main() {
          float local = (uTime - uStart - aDelay) / uDur;
          float t = clamp(local, 0.0, 1.0);
          float e = 1.0 - pow(1.0 - t, 3.0);
          vec2 rel = aTarget - aStart;
          vec2 perp = vec2(-rel.y, rel.x);
          vec2 ndc = aStart + rel * e + perp * sin((1.0 - e) * 3.14159) * 0.22 * (aSeed - 0.5) * 2.0;
          // extra spiral wobble while travelling
          ndc += vec2(sin(aSeed * 40.0 + uTime * 1.7), cos(aSeed * 31.0 + uTime * 1.3)) * 0.035 * (1.0 - e);
          // Once gathered, stars breathe gently in place.
          float gathered = smoothstep(0.85, 1.0, t);
          ndc += vec2(
            sin(uTime * (0.9 + aSeed) + aSeed * 50.0),
            cos(uTime * (0.8 + aSeed * 1.3) + aSeed * 23.0)
          ) * 0.0028 * gathered;
          // Pointer-driven spring offset (aOffset is in aspect-corrected NDC).
          float excite = length(aOffset);
          ndc += aOffset / vec2(uAspect, 1.0);
          // push outward on the click burst
          ndc += (ndc - uCenterNdc) * uBurst * 0.55;

          vec3 pos = vec3(ndc.x * uAspect * uTan * uDist, ndc.y * uTan * uDist, -uDist + 0.5 * (1.0 - e) * (aSeed - 0.3));
          gl_Position = projectionMatrix * vec4(pos, 1.0);

          // Deep starfield twinkle: each star breathes on its own rhythm plus sharp glints.
          float tw = 0.5 + 0.5 * sin(uTime * (1.4 + aSeed * 3.8) + aSeed * 40.0);
          float glint = pow(max(0.0, sin(uTime * (0.8 + aSeed * 1.6) + aSeed * 91.0)), 24.0);
          float baseSize = aSize * (1.0 + aHero * 0.85);
          float exciteBoost = min(excite * 6.0, 1.0);
          float scale = (0.62 + 0.48 * tw) * (1.0 + 0.75 * glint) * (1.0 + 0.85 * exciteBoost);
          gl_PointSize = clamp(baseSize * scale * uPxScale, 1.2, 16.0);

          float settle = smoothstep(0.86, 1.0, t);
          vAlpha = uOpacity * smoothstep(0.0, 0.12, t) * (0.44 + 0.34 * settle)
                 * (0.3 + 0.72 * tw + 0.95 * glint) * (1.0 + 0.9 * exciteBoost);
          vHero = aHero;
          // Rich candle-gold to amber variation across the glyph, flashing champagne on glints.
          vec3 goldA = vec3(1.0, 0.48, 0.12);
          vec3 goldB = vec3(1.0, 0.76, 0.32);
          vec3 goldC = vec3(1.0, 0.92, 0.68);
          float mixSeed = fract(aSeed * 7.31 + aTone * 0.35);
          vec3 starGold = mix(goldA, goldB, smoothstep(0.0, 0.85, mixSeed));
          vColor = mix(starGold, goldC, clamp(glint * 0.8 + aHero * 0.22 + exciteBoost * 0.35, 0.0, 1.0));
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vHero;
        varying vec3 vColor;
        void main() {
          vec2 c = (gl_PointCoord - 0.5) * 2.0;
          float r2 = dot(c, c);
          float core = exp(-r2 * 5.5);
          // Four-point star diffraction spikes on hero stars only.
          float ax = exp(-abs(c.x) * 19.0) * exp(-abs(c.y) * 4.2);
          float ay = exp(-abs(c.y) * 19.0) * exp(-abs(c.x) * 4.2);
          float rays = (ax + ay) * vHero * 0.6;
          float halo = exp(-r2 * 3.2) * (0.05 + 0.1 * vHero);
          float a = (core + rays + halo) * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor * a * 0.95, a);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.namePoints = new THREE.Points(geo, this.nameMat);
    this.namePoints.frustumCulled = false;
    this.namePoints.renderOrder = 31;
    this.namePoints.visible = false;
    this.camGroup.add(this.namePoints);
  }

  /** Spring physics so pointer sweeps scatter the stars of the name and they spring back. */
  _updateNameStars(dt, t, pointer, master, pointerInside = true) {
    if (!this.nameReady) return;
    const attr = this.nameGeo.attributes;
    const offArr = attr.aOffset.array;
    const targets = attr.aTarget.array;
    const N = this.nameCount;
    const aspect = this.aspect;

    const mx = (pointer ? pointer.x : 0) * aspect;
    const my = pointer ? pointer.y : 0;
    if (!this._namePtrInit) {
      this._namePtrPrev.set(mx, my);
      this._namePtrInit = true;
    }
    let vxPtr = 0;
    let vyPtr = 0;
    if (dt > 0.0001) {
      vxPtr = (mx - this._namePtrPrev.x) / dt;
      vyPtr = (my - this._namePtrPrev.y) / dt;
    }
    this._namePtrPrev.set(mx, my);
    const ptrSpeed = Math.hypot(vxPtr, vyPtr);
    if (ptrSpeed > 12) {
      const s = 12 / ptrSpeed;
      vxPtr *= s;
      vyPtr *= s;
    }

    // Stars only react once gathered, while on stage AND while the cursor is really on the page
    // (otherwise pointerSmooth sits at (0, 0) and carves a phantom crater out of the name).
    this._ptrInfluence = damp(this._ptrInfluence || 0, pointerInside ? 1 : 0, 9, Math.max(dt, 1 / 60));
    const interact = this.reducedMotion
      ? 0
      : smoothstep(PRELUDE_TIMING.NAME_START + 0.7, PRELUDE_TIMING.NAME_START + 2.0, t) * master * this._ptrInfluence;
    const R = 0.26;
    const R2 = R * R;
    const springK = 30;
    const damping = 4.8;
    const pushAcc = 34;
    const steps = dt > 0.025 ? 2 : 1;
    const subDt = dt / steps;

    for (let step = 0; step < steps; step++) {
      for (let i = 0; i < N; i++) {
        let ox = this.nameOffX[i];
        let oy = this.nameOffY[i];
        let vx = this.nameVelX[i];
        let vy = this.nameVelY[i];
        let fx = -springK * ox - damping * vx;
        let fy = -springK * oy - damping * vy;

        if (interact > 0.01) {
          // Current star position in aspect-corrected NDC (approximate settled base).
          const bx = targets[i * 2] * aspect + ox;
          const by = targets[i * 2 + 1] + oy;
          const dx = bx - mx;
          const dy = by - my;
          const d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            const d = Math.sqrt(d2) + 1e-4;
            const fall = 1 - d / R;
            const push = fall * fall * pushAcc * interact;
            fx += (dx / d) * push - (dy / d) * push * 0.38;
            fy += (dy / d) * push + (dx / d) * push * 0.38;
            // A breeze following the cursor's motion.
            fx += vxPtr * fall * 6.0 * interact;
            fy += vyPtr * fall * 6.0 * interact;
          }
        }

        vx += fx * subDt;
        vy += fy * subDt;
        ox += vx * subDt;
        oy += vy * subDt;
        // Keep stars near their home.
        const oLen = Math.hypot(ox, oy);
        if (oLen > 0.42) {
          ox *= 0.42 / oLen;
          oy *= 0.42 / oLen;
        }
        this.nameOffX[i] = ox;
        this.nameOffY[i] = oy;
        this.nameVelX[i] = vx;
        this.nameVelY[i] = vy;
      }
    }

    for (let i = 0; i < N; i++) {
      offArr[i * 2] = this.nameOffX[i];
      offArr[i * 2 + 1] = this.nameOffY[i];
    }
    attr.aOffset.needsUpdate = true;
  }

  _buildOrbitDust() {
    const N = this.isMobile ? 170 : 340;
    const rng = this.rng;
    const geo = new THREE.BufferGeometry();
    const seed = new Float32Array(N);
    const radius = new Float32Array(N);
    const size = new Float32Array(N);
    const tone = new Float32Array(N);
    const speed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      seed[i] = rng();
      radius[i] = 0.2 + Math.pow(rng(), 0.8) * 0.5;
      size[i] = 1.1 + Math.pow(rng(), 2.0) * 2.6;
      tone[i] = Math.pow(rng(), 1.3);
      speed[i] = (0.1 + rng() * 0.26) * (rng() < 0.82 ? 1 : -1);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aTone', new THREE.BufferAttribute(tone, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));

    this.orbitMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAspect: { value: 1 },
        uTan: { value: 0.325 },
        uDist: { value: CAM_DIST },
        uPxScale: { value: 1 },
        uOpacity: { value: 0 },
        uCenter: { value: new THREE.Vector2(0, 0.05) },
        uBurst: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uAspect;
        uniform float uTan;
        uniform float uDist;
        uniform float uPxScale;
        uniform float uOpacity;
        uniform vec2 uCenter;
        uniform float uBurst;
        attribute float aSeed;
        attribute float aRadius;
        attribute float aSize;
        attribute float aTone;
        attribute float aSpeed;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float ang = aSeed * 6.2831 + uTime * aSpeed;
          float r = aRadius * (1.0 + 0.05 * sin(uTime * 0.9 + aSeed * 20.0));
          vec2 ndc = uCenter + vec2(cos(ang) * r * 1.45, sin(ang) * r * 0.5);
          ndc += (ndc - uCenter) * uBurst * 0.8;
          vec3 pos = vec3(ndc.x * uAspect * uTan * uDist, ndc.y * uTan * uDist, -uDist - 0.4);
          gl_Position = projectionMatrix * vec4(pos, 1.0);
          float tw = 0.55 + 0.45 * sin(uTime * (1.1 + aSeed * 2.0) + aSeed * 50.0);
          gl_PointSize = clamp(aSize * uPxScale * (0.75 + 0.35 * tw), 1.0, 16.0);
          vAlpha = uOpacity * (0.35 + 0.65 * tw);
          vColor = mix(vec3(1.0, 0.62, 0.26), vec3(1.0, 0.88, 0.66), aTone);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float a = pow(smoothstep(1.0, 0.0, d), 1.6) * vAlpha;
          gl_FragColor = vec4(vColor * a * 1.55, a);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.orbitPoints = new THREE.Points(geo, this.orbitMat);
    this.orbitPoints.frustumCulled = false;
    this.orbitPoints.renderOrder = 32;
    this.orbitPoints.visible = false;
    this.camGroup.add(this.orbitPoints);
  }

  _buildBurst() {
    this.burstMat = new THREE.ShaderMaterial({
      uniforms: {
        uAspect: { value: 1 },
        uCenter: { value: new THREE.Vector2() },
        uRadius: { value: 0 },
        uThick: { value: 0.1 },
        uAlpha: { value: 0 },
        uFlash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vNdc;
        void main() {
          vNdc = (uv - 0.5) * 2.5;
          gl_Position = vec4(vNdc, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAspect;
        uniform vec2 uCenter;
        uniform float uRadius;
        uniform float uThick;
        uniform float uAlpha;
        uniform float uFlash;
        varying vec2 vNdc;
        void main() {
          vec2 d = (vNdc - uCenter) * vec2(uAspect, 1.0);
          float r = length(d);
          float q = (r - uRadius) / max(0.001, uThick);
          float ring = exp(-q * q);
          float inner = smoothstep(uRadius, uRadius * 0.1, r) * 0.2;
          float flash = exp(-r * r * 2.4) * uFlash;
          float a = (ring * 0.95 + inner * step(0.001, uRadius)) * uAlpha + flash;
          vec3 col = mix(vec3(1.0, 0.66, 0.3), vec3(1.0, 0.95, 0.86), clamp(ring + flash, 0.0, 1.0));
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.burstMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.burstMat);
    this.burstMesh.frustumCulled = false;
    this.burstMesh.renderOrder = 40;
    this.burstMesh.visible = false;
    this.camGroup.add(this.burstMesh);
  }

  /* ------------------------------------------------------------------ */
  /*  Layout driven by the DOM (name rect, portal centre)                */
  /* ------------------------------------------------------------------ */

  /** Rasterise the name once and scatter particles over its glyph pixels. */
  setNameRect(rect, vw, vh) {
    if (!rect || rect.width < 8 || rect.height < 8) return;
    this._nameCenterNdc.set(
      ((rect.left + rect.width / 2) / vw) * 2 - 1,
      1 - ((rect.top + rect.height / 2) / vh) * 2,
    );
    this.orbitMat.uniforms.uCenter.value.copy(this._nameCenterNdc);
    this.nameMat.uniforms.uCenterNdc.value.copy(this._nameCenterNdc);

    // `rect` is the tight text box of the DOM glyphs (line-height: 1), so the canvas
    // mirrors the real font size and the sampled pixels land under the visible letters.
    const H = Math.max(48, Math.round(rect.height));
    const W = Math.max(64, Math.round(rect.width));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, W, H);
    const fontPx = H;
    ctx.font = `500 ${fontPx}px "Noto Serif SC", "Songti SC", "STSong", "SimSun", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Keep in sync with .title__name { letter-spacing: 0.08em }.
    try {
      ctx.letterSpacing = `${(fontPx * 0.08).toFixed(2)}px`;
    } catch (err) {
      /* older browsers simply skip letter spacing */
    }
    ctx.fillStyle = '#fff';
    // The DOM box includes the trailing letter-spacing, so nudge by half of it.
    ctx.fillText(NAME_TEXT, W / 2 + fontPx * 0.04, H * 0.5);

    const data = ctx.getImageData(0, 0, W, H).data;
    const step = H < 112 ? 1 : 2;
    const pts = [];
    for (let y = 0; y < H; y += step) {
      for (let x = 0; x < W; x += step) {
        if (data[(y * W + x) * 4 + 3] > 110) pts.push(x / W, y / H);
      }
    }
    const count = pts.length / 2;
    if (count < 40) return;

    const rng = this.rng;
    const N = this.nameCount;
    const attr = this.nameGeo.attributes;
    const target = attr.aTarget.array;
    const start = attr.aStart.array;
    const seed = attr.aSeed.array;
    const size = attr.aSize.array;
    const tone = attr.aTone.array;
    const delay = attr.aDelay.array;
    const hero = attr.aHero.array;
    this.nameOffX.fill(0);
    this.nameOffY.fill(0);
    this.nameVelX.fill(0);
    this.nameVelY.fill(0);
    const jitterU = (step / W) * 0.55;
    const jitterV = (step / H) * 0.55;

    for (let i = 0; i < N; i++) {
      const k = Math.floor(rng() * count);
      const u = clamp(pts[k * 2] + (rng() - 0.5) * jitterU, 0, 1);
      const v = clamp(pts[k * 2 + 1] + (rng() - 0.5) * jitterV, 0, 1);
      const ndcX = ((rect.left + u * rect.width) / vw) * 2 - 1;
      const ndcY = 1 - ((rect.top + v * rect.height) / vh) * 2;
      target[i * 2] = ndcX;
      target[i * 2 + 1] = ndcY;

      // Start scattered around the title, biased toward a wide ring so the dust
      // visibly travels in from every direction.
      const ang = rng() * TAU;
      const rad = 0.28 + Math.pow(rng(), 0.7) * 0.95;
      start[i * 2] = this._nameCenterNdc.x * 0.4 + Math.cos(ang) * rad * 1.25;
      start[i * 2 + 1] = this._nameCenterNdc.y * 0.4 + Math.sin(ang) * rad * 0.75;
      seed[i] = rng();
      size[i] = 1.55 + Math.pow(rng(), 2.2) * 2.3;
      tone[i] = 1 - u;
      delay[i] = Math.pow(rng(), 1.35) * PRELUDE_TIMING.NAME_DELAY;
      hero[i] = rng() < 0.08 ? 1 : 0;
    }
    attr.aOffset.array.fill(0);
    attr.aOffset.needsUpdate = true;
    attr.aHero.needsUpdate = true;
    attr.aTarget.needsUpdate = true;
    attr.aStart.needsUpdate = true;
    attr.aSeed.needsUpdate = true;
    attr.aSize.needsUpdate = true;
    attr.aTone.needsUpdate = true;
    attr.aDelay.needsUpdate = true;
    this.nameReady = true;
  }

  /** Where the portal button sits, in NDC, so the click burst starts there. */
  setBurstCenter(rect, vw, vh) {
    if (!rect) return;
    this._burstCenterNdc.set(
      ((rect.left + rect.width / 2) / vw) * 2 - 1,
      1 - ((rect.top + rect.height / 2) / vh) * 2,
    );
    this.burstMat.uniforms.uCenter.value.copy(this._burstCenterNdc);
  }

  /* ------------------------------------------------------------------ */
  /*  Public control                                                     */
  /* ------------------------------------------------------------------ */

  setVisible(visible) {
    this.visible = visible;
    this.group.visible = visible;
    this.camGroup.visible = visible;
  }

  setPixelRatio(pr) {
    this.pixelRatio = pr;
    this._refreshScales();
  }

  setSize(w, h, pr = this.pixelRatio) {
    this.viewW = w;
    this.viewH = h;
    this.pixelRatio = pr;
    this._refreshScales();
  }

  _refreshScales() {
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    this.worldPx = (this.viewH * this.pixelRatio) / (2 * tanHalf);
    this.pxScale = (this.pixelRatio * this.viewH) / 1000;
  }

  /** Start (or restart) the opening timeline. */
  start() {
    this.active = true;
    this.time = this.reducedMotion ? 9.0 : 0;
    this.departT = -1;
    this.clock = 0;
    this._meteorTimer = 2.4;
    this.parallax.set(0, 0);
    this.setVisible(true);
  }

  /** Test hook: freeze the opening clock on `t` seconds (see Experience.debugEnterAt). */
  seek(t) {
    this.time = t;
    this.clock = t;
    this.parallax.set(0, 0);
    this.nameOffX.fill(0);
    this.nameOffY.fill(0);
    this.nameVelX.fill(0);
    this.nameVelY.fill(0);
    this._ptrInfluence = 0;
    if (this.nameGeo) {
      this.nameGeo.attributes.aOffset.array.fill(0);
      this.nameGeo.attributes.aOffset.needsUpdate = true;
    }
    this._namePtrInit = false;
  }

  /** The guest pressed the portal: light burst, then the whole prelude fades. */
  burst() {
    if (this.departT < 0) this.departT = 0;
    this.burstMesh.visible = true;
    this.burstMat.uniforms.uCenter.value.copy(this._burstCenterNdc);
  }

  /* ------------------------------------------------------------------ */
  /*  Per-frame update                                                   */
  /* ------------------------------------------------------------------ */

  _master() {
    if (this.departT >= 0) return 1 - smoothstep(0.5, 1.55, this.departT);
    return smoothstep(0.0, 0.55, this.time);
  }

  update(dt, elapsed, { pointer, pointerRaw = null, pointerInside = true }) {
    if (!this.visible) return;
    const safeDt = Math.min(dt, 0.05);
    this.clock += safeDt;
    if (this.active) this.time += safeDt;

    if (this.departT >= 0) {
      this.departT += safeDt;
      if (this.departT > 1.95) {
        this.setVisible(false);
        return;
      }
    }

    const t = this.time;
    const tc = this.clock;
    const master = this._master();
    const T = PRELUDE_TIMING;

    // Camera-derived uniforms (fov can change during the push-in).
    this.tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    this.aspect = this.camera.aspect;
    this.worldPx = (this.viewH * this.pixelRatio) / (2 * this.tanHalf);
    this.pxScale = (this.pixelRatio * this.viewH) / 1000;

    // Pointer parallax, smoothed.
    const px = pointer ? pointer.x : 0;
    const py = pointer ? pointer.y : 0;
    this.parallax.x = damp(this.parallax.x, px, 2.2, safeDt);
    this.parallax.y = damp(this.parallax.y, py, 2.2, safeDt);
    const parX = this.parallax.x;
    const parY = this.parallax.y;

    // ---- nebula ----
    const nebIn = smoothstep(0.05, 1.6, t) * master;
    for (let i = 0; i < this.nebulaMats.length; i++) {
      const u = this.nebulaMats[i].uniforms;
      u.uTime.value = tc;
      u.uOpacity.value = nebIn * (0.9 + 0.1 * Math.sin(tc * 0.21 + i));
      u.uParallax.value.set(parX, parY);
    }

    // ---- volumetric beams ----
    const beamIn = smoothstep(0.3, 2.2, t) * master;
    for (const b of this.beamMats) {
      b.mat.uniforms.uTime.value = tc;
      b.mat.uniforms.uOpacity.value = beamIn * (0.85 + 0.15 * Math.sin(tc * 0.33 + b.phase));
      b.mesh.rotation.y = Math.sin(tc * 0.07 + b.phase) * 0.32 + parX * 0.06;
      b.mesh.position.x = b.baseX + parX * 0.35;
    }

    // ---- central breathing light + occasional cinematic lens flare ----
    const coreIn = smoothstep(0.1, 1.4, t);
    const sweepPeak = Math.exp(-Math.pow((t - 1.2) / 0.34, 2.0));
    const burstFlare = this.departT >= 0 ? Math.exp(-this.departT * 2.0) * 1.5 : 0;
    const lensFlare = Math.pow(Math.max(0, Math.sin(t * 0.33 + 1.1)), 26.0) * 0.6;
    this.coreMat.uniforms.uTime.value = tc;
    this.coreMat.uniforms.uOpacity.value = coreIn * master * (0.85 + 0.15 * smoothstep(1.0, 3.0, t));
    // Let the star-built name own the stage: soften the breathing core behind it.
    const nameHold = smoothstep(T.NAME_START - 0.15, T.NAME_START + 1.1, t);
    const departSwell = this.departT >= 0 ? smoothstep(0.0, 0.35, this.departT) : 0;
    this.coreMat.uniforms.uBase.value = 0.5 * (1 - 0.86 * nameHold * (1 - departSwell));
    this.coreMat.uniforms.uFlare.value = Math.max(sweepPeak * 0.9, burstFlare, lensFlare);

    // ---- dust field ----
    // Once the name is written in stars, the gathered dust drifts back out of the
    // letterforms so it frames the name instead of hazing behind it.
    const nameRelease = smoothstep(T.NAME_START - 0.1, T.NAME_START + 1.4, t) * (1 - departSwell);
    const gather = (0.62 * smoothstep(1.0, 2.8, t) - 0.2 * smoothstep(3.4, 5.4, t)) * (1 - 0.82 * nameRelease);
    const burstU = this.departT >= 0 ? easeOutCubic(clamp(this.departT / 1.2, 0, 1)) : 0;
    for (const L of this.dustLayers) {
      const u = L.mat.uniforms;
      u.uTime.value = tc;
      u.uGather.value = gather;
      u.uOpacity.value = L.base * master * smoothstep(0.1, 1.1, t) * (1 + 0.25 * gather) * (1 - 0.28 * nameRelease);
      u.uBurst.value = burstU;
      u.uWorldPx.value = this.worldPx;
      u.uParallax.value.set(parX * 1.6, parY * 0.9);
    }

    // ---- intro streak ----
    {
      const u = this.streakMat.uniforms;
      const sU = clamp((t - T.STREAK_START) / T.STREAK_DUR, 0, 1);
      const sE = easeInOutCubic(sU);
      u.uHead.value = lerp(-1.25, 1.28, sE);
      u.uTail.value = 0.9;
      u.uAspect.value = this.aspect;
      u.uTan.value = this.tanHalf;
      u.uAlpha.value = smoothstep(T.STREAK_START, T.STREAK_START + 0.12, t) * (1 - smoothstep(T.STREAK_START + T.STREAK_DUR - 0.1, T.STREAK_START + T.STREAK_DUR + 0.4, t)) * master;
      this.streak.visible = u.uAlpha.value > 0.002;
    }

    // ---- name written in dust ----
    {
      const u = this.nameMat.uniforms;
      u.uTime.value = t;
      u.uAspect.value = this.aspect;
      u.uTan.value = this.tanHalf;
      u.uPxScale.value = this.pxScale;
      u.uOpacity.value = smoothstep(T.NAME_START - 0.05, T.NAME_START + 0.3, t) * master;
      u.uBurst.value = burstU;
      this.namePoints.visible = this.nameReady && u.uOpacity.value > 0.002;
      this._updateNameStars(safeDt, t, pointerRaw || pointer, master, pointerInside);
    }

    // ---- orbit dust around the title ----
    {
      const u = this.orbitMat.uniforms;
      u.uTime.value = t;
      u.uAspect.value = this.aspect;
      u.uTan.value = this.tanHalf;
      u.uPxScale.value = this.pxScale;
      u.uOpacity.value = smoothstep(T.ORBIT_IN, T.ORBIT_IN + 1.5, t) * 0.8 * master * (1 - smoothstep(0.0, 0.55, this.departT));
      u.uBurst.value = burstU;
      this.orbitPoints.visible = u.uOpacity.value > 0.002;
    }

    // ---- click burst ----
    {
      const u = this.burstMat.uniforms;
      u.uAspect.value = this.aspect;
      if (this.departT >= 0 && this.departT < 1.3) {
        const e = easeOutCubic(clamp(this.departT / 0.95, 0, 1));
        u.uRadius.value = 0.02 + e * 2.6;
        u.uThick.value = lerp(0.11, 0.035, e);
        u.uAlpha.value = 1 - smoothstep(0.5, 1.0, e);
        u.uFlash.value = Math.exp(-this.departT * 4.6) * 0.9;
        this.burstMesh.visible = true;
      } else {
        this.burstMesh.visible = false;
      }
    }

    this._updateMeteors(safeDt, master);
  }

  _updateMeteors(dt, master) {
    if (!this.reducedMotion && this.active && this.time > 1.5 && this.departT < 0) {
      this._meteorTimer -= dt;
      if (this._meteorTimer <= 0) {
        this._meteorTimer = 3.4 + this.rng() * 5.8;
        const m = this.meteors.find((item) => !item.active);
        if (m) this._spawnMeteor(m);
      }
    }
    for (const m of this.meteors) {
      if (!m.active) continue;
      m.t += dt;
      const u = m.t / m.life;
      if (u >= 1) {
        m.active = false;
        m.mesh.visible = false;
        continue;
      }
      m.head.addScaledVector(m.vel, dt);
      const env = Math.min(1, u / 0.16) * (1 - smoothstep(0.6, 1.0, u));
      const uni = m.mat.uniforms;
      uni.uHead.value.copy(m.head);
      uni.uDir.value.copy(m.vel).normalize();
      uni.uAlpha.value = env * m.brightness * master;
    }
  }

  _spawnMeteor(m) {
    const rng = this.rng;
    const dirX = rng() < 0.5 ? 1 : -1;
    const dirY = -(0.22 + rng() * 0.36);
    const speed = 12 + rng() * 6;
    m.head.set(-dirX * (13 + rng() * 3), 3.2 + rng() * 5.2, -7.5 - rng() * 4.5);
    m.vel.set(dirX, dirY, 0).normalize().multiplyScalar(speed);
    m.life = (27 + rng() * 6) / speed;
    m.t = 0;
    m.brightness = 0.75 + rng() * 0.35;
    m.mat.uniforms.uLen.value = 3.4 + rng() * 2.8;
    m.mat.uniforms.uWidth.value = 0.13 + rng() * 0.1;
    m.mat.uniforms.uAlpha.value = 0;
    m.active = true;
    m.mesh.visible = true;
  }
}
