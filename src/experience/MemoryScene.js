import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import {
  TAU,
  clamp,
  fract,
  gaussian,
  lerp,
  mulberry32,
  rand,
  smoothstep,
  srgbToLinear,
} from './utils.js';

export const PHOTO_W = 4.2;
export const PHOTO_H = 5.6;
export const PHOTO_CENTER_Y = 0.45;
export const PHOTO_CENTER = new THREE.Vector3(0, PHOTO_CENTER_Y, 0);

/** The tiny light is born on the woman's eye in the photo (normalised image coords). */
const SEED_U = 0.585;
const SEED_V = 0.823;
const SEED_Z = 0.3;
export const ASSEMBLY_START = 2.1;

const posShader = /* glsl */ `
  uniform float uDt;
  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec4 pos = texture2D(texturePosition, uv);
    vec4 vel = texture2D(textureVelocity, uv);
    pos.xyz += vel.xyz * uDt;
    gl_FragColor = vec4(pos.xyz, 1.0);
  }
`;

const velShader = /* glsl */ `
  uniform float uDt;
  uniform float uTime;
  uniform float uStart;
  uniform float uSpring;
  uniform float uDamping;
  uniform float uFloat;
  uniform float uInteractive;
  uniform vec3 uPointer;
  uniform float uPointerActive;
  uniform float uPush;
  uniform float uRadius;
  uniform vec3 uSeed;
  uniform sampler2D uTarget;
  uniform sampler2D uInfo;

  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec4 posData = texture2D(texturePosition, uv);
    vec4 velData = texture2D(textureVelocity, uv);
    vec3 pos = posData.xyz;
    vec3 vel = velData.xyz;
    vec3 target = texture2D(uTarget, uv).xyz;
    vec4 info = texture2D(uInfo, uv);

    float delay = info.r;
    float seed = info.g;
    float depthN = info.b;

    float simT = uTime - uStart;
    float awake = smoothstep(delay, delay + 0.16, simT);

    vec3 toTarget = target - pos;
    float dist = length(toTarget);

    // Spring physics: each particle is pulled back to its exact place in the photo.
    vec3 acc = toTarget * (uSpring * awake);

    // Swirling turbulence during flight, calming down as the particle reaches its target.
    float flight = smoothstep(0.06, 0.85, dist);
    vec3 swirl = vec3(
      sin(pos.y * 1.7 + uTime * 0.85 + seed * 6.283),
      cos(pos.x * 1.45 - uTime * 0.72 + seed * 4.0),
      sin(pos.x * 2.0 + pos.y * 1.35 + uTime * 0.65 + seed * 3.0)
    );
    float swirlAmp = mix(0.7, 2.3, awake) * (0.22 + 0.78 * flight);
    acc += swirl * swirlAmp;

    // Before assembly begins, keep the glowing cloud gathered around the seed.
    vec3 fromSeed = pos - uSeed;
    float seedDist = length(fromSeed);
    acc += (uSeed - pos) * 1.2 * (1.0 - awake) * (1.0 - 0.35 * smoothstep(0.5, 0.0, seedDist));

    // Barely-there breathing once the image is complete.
    vec3 breathe = vec3(
      sin(uTime * 0.9 + seed * 31.0),
      cos(uTime * 0.75 + seed * 23.0),
      sin(uTime * 0.6 + seed * 17.0)
    );
    acc += breathe * uFloat * smoothstep(0.4, 0.0, dist) * awake;

    // Warm candlelight touch: particles stay on the photo and only breathe upward
    // by a hair — no outward push, so the picture never breaks into a dark hole.
    float pActive = uInteractive * uPointerActive;
    if (pActive > 0.001) {
      vec3 d = pos - uPointer;
      float r = length(d.xy);
      float fall = smoothstep(uRadius, uRadius * 0.1, r);
      if (fall > 0.001) {
        float shimmer = sin(uTime * 3.4 + seed * 61.0);
        acc += vec3(shimmer * 0.12, 0.42 + 0.2 * shimmer, 0.08) * fall * pActive;
      }
    }

    float damping = mix(0.85, uDamping, awake);
    acc -= vel * damping;

    vel += acc * uDt;
    float speed = length(vel);
    if (speed > 26.0) vel *= 26.0 / speed;

    gl_FragColor = vec4(vel, 0.0);
  }
`;

const particleVertex = /* glsl */ `
  uniform sampler2D uPositionTexture;
  uniform sampler2D uTargetTexture;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uOpacity;
  uniform vec3 uPointer;
  uniform float uPointerActive;
  uniform float uInteractive;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  void main() {
    vec2 uv = position.xy;
    vec3 p = texture2D(uPositionTexture, uv).xyz;
    vec3 target = texture2D(uTargetTexture, uv).xyz;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.86 + 0.14 * sin(uTime * (0.9 + aSeed * 1.8) + aSeed * 39.0);
    float warm = smoothstep(1.15, 0.05, distance(p.xy, uPointer.xy)) * uPointerActive * uInteractive;
    float shimmer = 0.65 + 0.35 * sin(uTime * 5.2 + aSeed * 83.0);
    float glowW = warm * shimmer;
    gl_PointSize = clamp(aSize * (1.0 + 0.55 * glowW) * twinkle * uPixelRatio * uSizeScale / max(0.1, -mv.z), 1.0, 24.0);
    // Particles under the fingertip warm into bright candle-gold in place.
    vColor = mix(aColor, vec3(1.0, 0.76, 0.38), clamp(warm * 0.9, 0.0, 1.0)) * (1.0 + 0.6 * glowW);
    vTwinkle = twinkle;
    // Particles that have found their place glow a little brighter than those still in flight.
    // Settled particles stay slightly translucent so the real photograph breathes through them.
    float settled = 1.0 - smoothstep(0.12, 1.15, distance(p, target));
    vAlpha = clamp(uOpacity * mix(0.5, 0.74, settled) * (1.0 - 0.35 * glowW), 0.0, 1.0);
  }
`;

const particleFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float core = smoothstep(1.0, 0.26, d);
    float a = pow(core, 0.92) * vAlpha;
    vec3 col = vColor * vec3(1.0, 0.95, 0.88) * (0.95 + 0.1 * vTwinkle);
    gl_FragColor = vec4(col, a);
  }
`;

const glintVertex = /* glsl */ `
  uniform sampler2D uPositionTexture;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uOpacity;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = position.xy;
    vec3 p = texture2D(uPositionTexture, uv).xyz;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = pow(0.5 + 0.5 * sin(uTime * (1.2 + aSeed * 2.4) + aSeed * 51.0), 3.0);
    gl_PointSize = clamp(aSize * (0.65 + 0.75 * tw) * uPixelRatio * uSizeScale / max(0.1, -mv.z), 1.0, 34.0);
    vColor = mix(vec3(1.0, 0.58, 0.2), vec3(1.0, 0.8, 0.48), aColor.r);
    vAlpha = uOpacity * (0.25 + 0.75 * tw);
  }
`;

const glintFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float glow = exp(-d * d * 6.5) * smoothstep(1.0, 0.0, d);
    gl_FragColor = vec4(vColor * glow * vAlpha, glow * vAlpha);
  }
`;

const underlayVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const underlayFragment = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uOpacity;
  uniform float uReveal;
  uniform vec2 uSeed;
  uniform vec3 uMouse;
  uniform float uMouseActive;
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vec4 t = texture2D(uTexture, vUv);
    float d = distance(vWorld.xy, uMouse.xy);
    float glow = exp(-(d * d) / (2.0 * 0.6 * 0.6)) * uMouseActive;
    float edge = smoothstep(0.0, 0.022, vUv.x) * smoothstep(1.0, 0.978, vUv.x)
               * smoothstep(0.0, 0.018, vUv.y) * smoothstep(1.0, 0.982, vUv.y);
    // The real photograph only seeps in where the wave of particles has already passed.
    float reach = uReveal * 7.0;
    float mask = smoothstep(reach, reach - 2.0, distance(vWorld.xy, uSeed));
    float alpha = uOpacity * edge * mask;
    vec3 col = t.rgb * vec3(1.03, 0.995, 0.95);
    // A pool of warm candle-gold light gathers where the hand touches the photo.
    col = mix(col, vec3(1.0, 0.84, 0.54), glow * 0.34) + vec3(1.0, 0.7, 0.3) * glow * 0.22;
    gl_FragColor = vec4(col, alpha);
  }
`;

const auraFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * vec2(${(PHOTO_W + 0.9).toFixed(2)}, ${(PHOTO_H + 0.9).toFixed(2)});
    vec2 b = vec2(${(PHOTO_W * 0.5).toFixed(2)}, ${(PHOTO_H * 0.5).toFixed(2)}) - 0.03;
    float rad = 0.07;
    vec2 q = abs(p) - b + rad;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;

    float line = exp(-abs(d) * 72.0);
    float outerGlow = exp(-max(d, 0.0) * 4.4) * step(0.0, d) * 0.16;
    float innerGlow = exp(min(d, 0.0) * 3.2) * 0.055;

    float ang = atan(p.y, p.x);
    float flow = 0.22 + 0.78 * pow(0.5 + 0.5 * sin(ang * 3.0 - uTime * 0.75 + p.x * 0.55 + p.y * 0.35), 5.0);
    float sideSweep = pow(0.5 + 0.5 * sin(p.y * 2.4 + uTime * 0.65), 9.0) * exp(-abs(d) * 5.0) * 0.35;

    float a = (line * flow + outerGlow + innerGlow + sideSweep * step(0.0, d)) * uOpacity;
    vec3 col = mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.88, 0.66), clamp(flow * line, 0.0, 1.0));
    gl_FragColor = vec4(col * a, a);
  }
`;

const seedFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uIris;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);

    float core = exp(-r * r * 72.0) * 2.2;
    float halo = exp(-r * r * 7.5) * 0.5;
    float ringR = mix(0.10, 0.82, uIris);
    float ring = smoothstep(0.06, 0.0, abs(r - ringR)) * (0.35 + 0.65 * (1.0 - uIris)) * 0.7;
    float streak = exp(-abs(p.y) * 68.0) * exp(-abs(p.x) * 3.2) * 0.7;
    float pulse = 0.86 + 0.14 * sin(uTime * 5.0);

    vec3 col = mix(vec3(1.0, 0.48, 0.13), vec3(1.0, 0.84, 0.52), clamp(core * 0.7 + halo * 0.55, 0.0, 1.0));
    float a = (core + halo + ring + streak) * uOpacity * pulse;
    gl_FragColor = vec4(col * a, a);
  }
`;

const dustVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;
  attribute float aSize;
  attribute float aSeed;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.08 + aSeed * 31.0) * 0.55;
    p.y += cos(uTime * 0.065 + aSeed * 23.0) * 0.4;
    p.z += sin(uTime * 0.055 + aSeed * 17.0) * 0.4;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.55 + 0.45 * sin(uTime * (0.5 + aSeed * 1.6) + aSeed * 44.0);
    gl_PointSize = clamp(aSize * (0.7 + 0.5 * tw) * uPixelRatio * 470.0 / max(1.0, -mv.z), 1.0, 32.0);
    vColor = aColor;
    vAlpha = uOpacity * (0.35 + 0.65 * tw);
  }
`;

const dustFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    a = pow(a, 2.0);
    gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  }
`;

export class MemoryScene {
  constructor({ renderer, image, quality = 'high' }) {
    this.renderer = renderer;
    this.isMobile = quality !== 'high';
    this.pixelRatio = renderer.getPixelRatio();
    this.size = this.isMobile ? 144 : 192;
    this.count = this.size * this.size;

    this.group = new THREE.Group();
    this.group.name = 'MemoryScene';
    this.group.visible = false;

    this.time = 0;
    this.seedPos = new THREE.Vector3(
      (SEED_U - 0.5) * PHOTO_W,
      PHOTO_CENTER_Y + (0.5 - SEED_V) * PHOTO_H,
      SEED_Z,
    );

    this.photoTexture = new THREE.Texture(image);
    this.photoTexture.colorSpace = THREE.SRGBColorSpace;
    this.photoTexture.minFilter = THREE.LinearFilter;
    this.photoTexture.magFilter = THREE.LinearFilter;
    this.photoTexture.generateMipmaps = false;
    this.photoTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.photoTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.photoTexture.needsUpdate = true;

    this._buildPhotoData(image);
    this._buildSimulation();
    this._buildPhotoParticles();
    this._buildUnderlay();
    this._buildAura();
    this._buildSeedGlow();
    this._buildStarDust();
  }

  /* ------------------------------------------------------------ */
  /*  Sample the photo into targets, colours, depth and delays     */
  /* ------------------------------------------------------------ */

  _buildPhotoData(image) {
    const sw = 270;
    const sh = 360;
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, sw, sh);
    const pixels = ctx.getImageData(0, 0, sw, sh).data;

    const N = this.count;
    const targetData = new Float32Array(N * 4);
    const infoData = new Float32Array(N * 4);
    const posData = new Float32Array(N * 4);
    const velData = new Float32Array(N * 4);

    const colorAttr = new Float32Array(N * 3);
    const sizeAttr = new Float32Array(N);
    const seedAttr = new Float32Array(N);
    const delayAttr = new Float32Array(N);

    const seedX = (SEED_U - 0.5) * PHOTO_W;
    const seedY = PHOTO_CENTER_Y + (0.5 - SEED_V) * PHOTO_H;
    const corners = [
      [-PHOTO_W / 2, PHOTO_CENTER_Y - PHOTO_H / 2],
      [PHOTO_W / 2, PHOTO_CENTER_Y - PHOTO_H / 2],
      [-PHOTO_W / 2, PHOTO_CENTER_Y + PHOTO_H / 2],
      [PHOTO_W / 2, PHOTO_CENTER_Y + PHOTO_H / 2],
    ];
    let maxDist = 0.001;
    for (const [cx, cy] of corners) {
      maxDist = Math.max(maxDist, Math.hypot(cx - seedX, cy - seedY));
    }

    const rng = mulberry32(19891024);
    const g = 1.32471795724474602596;
    const a1 = 1 / g;
    const a2 = 1 / (g * g);

    const glintIndices = [];
    const glintLimit = this.isMobile ? 800 : 1500;

    for (let i = 0; i < N; i++) {
      // R2 low-discrepancy sequence: even coverage with no visible clumps.
      const u = fract(0.5 + a1 * i);
      const v = fract(0.5 + a2 * i);

      const px = Math.min(sw - 1, Math.floor(u * sw));
      const py = Math.min(sh - 1, Math.floor(v * sh));
      const o = (py * sw + px) * 4;
      const sr = pixels[o] / 255;
      const sg = pixels[o + 1] / 255;
      const sb = pixels[o + 2] / 255;
      const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;

      // Slightly richer, warmer colour; the photo is already amber, so keep its truth.
      const rLin = srgbToLinear(clamp(sr * 1.035));
      const gLin = srgbToLinear(clamp(sg * 1.015));
      const bLin = srgbToLinear(clamp(sb * 0.985));

      const tx = (u - 0.5) * PHOTO_W;
      const ty = PHOTO_CENTER_Y + (0.5 - v) * PHOTO_H;

      // Pseudo depth map: faces and warm highlights step forward for real 2.5D parallax.
      const face1 = Math.exp(-(Math.pow((u - 0.33) / 0.21, 2) + Math.pow((v - 0.815) / 0.155, 2)));
      const face2 = Math.exp(-(Math.pow((u - 0.6) / 0.23, 2) + Math.pow((v - 0.835) / 0.165, 2)));
      const faces = Math.min(1, face1 + face2);
      const tz = 0.17 * (lum - 0.5) + 0.52 * faces + 0.05 * (v - 0.5) + gaussian() * 0.012;

      targetData[i * 4] = tx;
      targetData[i * 4 + 1] = ty;
      targetData[i * 4 + 2] = tz;
      targetData[i * 4 + 3] = 1;

      const dist = Math.hypot(tx - seedX, ty - seedY);
      // A slow radial wave: the eye wakes first, the far corners last.
      const delay = Math.pow(clamp(dist / maxDist), 1.05) * 3.0 + rng() * 0.5;
      const seed = rng();
      infoData[i * 4] = delay;
      infoData[i * 4 + 1] = seed;
      infoData[i * 4 + 2] = clamp((tz + 0.15) / 0.75);
      infoData[i * 4 + 3] = rng();

      // Every particle begins inside a tiny golden cloud on the seed.
      const theta = rng() * TAU;
      const cosPhi = rng() * 2 - 1;
      const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
      const rad = 0.018 + Math.pow(rng(), 1.6) * 0.105;
      const ox = Math.sin(theta) * sinPhi * rad;
      const oy = cosPhi * rad;
      const oz = Math.cos(theta) * sinPhi * rad * 0.8;
      posData[i * 4] = seedX + ox;
      posData[i * 4 + 1] = seedY + oy;
      posData[i * 4 + 2] = SEED_Z + oz;
      posData[i * 4 + 3] = 1;

      // A gentle orbital start so the cloud feels alive before the reveal.
      velData[i * 4] = -oz * 0.6 + rand(-0.16, 0.16);
      velData[i * 4 + 1] = rand(-0.18, 0.18);
      velData[i * 4 + 2] = ox * 0.6 + rand(-0.16, 0.16);
      velData[i * 4 + 3] = 0;

      colorAttr[i * 3] = rLin;
      colorAttr[i * 3 + 1] = gLin;
      colorAttr[i * 3 + 2] = bLin;

      const size = 0.74 + lum * 0.56 + rng() * 0.26;
      sizeAttr[i] = size;
      seedAttr[i] = seed;
      delayAttr[i] = delay;

      if (lum > 0.5 && glintIndices.length < glintLimit && rng() < 0.12) {
        glintIndices.push(i);
      }
    }

    // Top up glints from random bright-ish particles if needed.
    if (glintIndices.length < glintLimit) {
      for (let i = 0; i < N && glintIndices.length < glintLimit; i += 11) {
        if (!glintIndices.includes(i)) glintIndices.push(i);
      }
    }

    this.targetTexture = new THREE.DataTexture(targetData, this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
    this.targetTexture.minFilter = THREE.NearestFilter;
    this.targetTexture.magFilter = THREE.NearestFilter;
    this.targetTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.targetTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.targetTexture.needsUpdate = true;

    this.infoTexture = new THREE.DataTexture(infoData, this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
    this.infoTexture.minFilter = THREE.NearestFilter;
    this.infoTexture.magFilter = THREE.NearestFilter;
    this.infoTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.infoTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.infoTexture.needsUpdate = true;

    this.posInit = posData;
    this.velInit = velData;
    this.colorAttr = colorAttr;
    this.sizeAttr = sizeAttr;
    this.seedAttr = seedAttr;
    this.delayAttr = delayAttr;
    this.glintIndices = glintIndices;
  }

  /* ------------------------------------------------------------ */
  /*  GPGPU simulation                                             */
  /* ------------------------------------------------------------ */

  _buildSimulation() {
    this.gpu = new GPUComputationRenderer(this.size, this.size, this.renderer);
    if (!this.renderer.extensions.has('EXT_color_buffer_float')) {
      this.gpu.setDataType(THREE.HalfFloatType);
    }

    const posInitTex = this.gpu.createTexture();
    posInitTex.image.data.set(this.posInit);
    posInitTex.needsUpdate = true;

    const velInitTex = this.gpu.createTexture();
    velInitTex.image.data.set(this.velInit);
    velInitTex.needsUpdate = true;

    this.posVar = this.gpu.addVariable('texturePosition', posShader, posInitTex);
    this.velVar = this.gpu.addVariable('textureVelocity', velShader, velInitTex);
    this.gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);
    this.gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);

    this.posVar.material.uniforms.uDt = { value: 1 / 60 };

    const vu = this.velVar.material.uniforms;
    vu.uDt = { value: 1 / 60 };
    vu.uTime = { value: 0 };
    vu.uStart = { value: ASSEMBLY_START };
    vu.uSpring = { value: 16.0 };
    vu.uDamping = { value: 5.2 };
    vu.uFloat = { value: 0.32 };
    vu.uInteractive = { value: 0 };
    vu.uPointer = { value: new THREE.Vector3(0, 0.4, 0.15) };
    vu.uPointerActive = { value: 0 };
    vu.uPush = { value: 4.0 };
    vu.uRadius = { value: 0.95 };
    vu.uSeed = { value: this.seedPos.clone() };
    vu.uTarget = { value: this.targetTexture };
    vu.uInfo = { value: this.infoTexture };

    const error = this.gpu.init();
    if (error) {
      console.error('[MemoryScene] GPGPU init failed:', error);
    }
    this.gpuReady = !error;
  }

  /* ------------------------------------------------------------ */
  /*  Render geometry & materials                                  */
  /* ------------------------------------------------------------ */

  _buildPhotoParticles() {
    const N = this.count;
    const positions = new Float32Array(N * 3);
    const g = 1.32471795724474602596;
    const a1 = 1 / g;
    const a2 = 1 / (g * g);
    for (let i = 0; i < N; i++) {
      positions[i * 3] = fract(0.5 + a1 * i);
      positions[i * 3 + 1] = fract(0.5 + a2 * i);
      positions[i * 3 + 2] = 0;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colorAttr, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seedAttr, 1));

    this.particleMat = new THREE.ShaderMaterial({
      uniforms: {
        uPositionTexture: { value: null },
        uTargetTexture: { value: this.targetTexture },
        uTime: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uSizeScale: { value: 38.0 },
        uOpacity: { value: 0 },
        uPointer: { value: new THREE.Vector3(0, 0.4, 0.2) },
        uPointerActive: { value: 0 },
        uInteractive: { value: 0 },
      },
      vertexShader: particleVertex,
      fragmentShader: particleFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.particles = new THREE.Points(geometry, this.particleMat);
    this.particles.frustumCulled = false;
    this.particles.renderOrder = 4;
    this.group.add(this.particles);

    // ---- glints: a sparse additive layer that makes highlights feel like starlight ----
    const gi = this.glintIndices;
    const gPos = new Float32Array(gi.length * 3);
    const gCol = new Float32Array(gi.length * 3);
    const gSize = new Float32Array(gi.length);
    const gSeed = new Float32Array(gi.length);
    for (let k = 0; k < gi.length; k++) {
      const idx = gi[k];
      gPos[k * 3] = fract(0.5 + a1 * idx);
      gPos[k * 3 + 1] = fract(0.5 + a2 * idx);
      gPos[k * 3 + 2] = 0;
      gCol[k * 3] = this.colorAttr[idx * 3];
      gCol[k * 3 + 1] = this.colorAttr[idx * 3 + 1];
      gCol[k * 3 + 2] = this.colorAttr[idx * 3 + 2];
      gSize[k] = 0.7 + this.seedAttr[idx] * 0.9;
      gSeed[k] = this.seedAttr[idx];
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
    gGeo.setAttribute('aColor', new THREE.BufferAttribute(gCol, 3));
    gGeo.setAttribute('aSize', new THREE.BufferAttribute(gSize, 1));
    gGeo.setAttribute('aSeed', new THREE.BufferAttribute(gSeed, 1));

    this.glintMat = new THREE.ShaderMaterial({
      uniforms: {
        uPositionTexture: { value: null },
        uTime: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uSizeScale: { value: 62.0 },
        uOpacity: { value: 0 },
      },
      vertexShader: glintVertex,
      fragmentShader: glintFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.glints = new THREE.Points(gGeo, this.glintMat);
    this.glints.frustumCulled = false;
    this.glints.renderOrder = 5;
    this.group.add(this.glints);
  }

  _buildUnderlay() {
    this.underlayMat = new THREE.ShaderMaterial({
      uniforms: {
        uTexture: { value: this.photoTexture },
        uOpacity: { value: 0 },
        uReveal: { value: 0 },
        uSeed: { value: new THREE.Vector2(this.seedPos.x, this.seedPos.y) },
        uMouse: { value: new THREE.Vector3(0, 0.4, 0.2) },
        uMouseActive: { value: 0 },
      },
      vertexShader: underlayVertex,
      fragmentShader: underlayFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.underlay = new THREE.Mesh(new THREE.PlaneGeometry(PHOTO_W, PHOTO_H), this.underlayMat);
    this.underlay.position.set(0, PHOTO_CENTER_Y, -0.03);
    this.underlay.renderOrder = 3;
    this.group.add(this.underlay);

    this._buildTouchHalo();
  }

  /** A soft golden light ripple that follows the cursor over the photograph. */
  _buildTouchHalo() {
    this.touchMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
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
        uniform float uOpacity;
        varying vec2 vUv;
        float hash11(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          // Soft candle-gold light pool (brightest at the heart, never hollow).
          float core = exp(-r * r * 4.6) * 0.33;
          // A gentle, wide breathing halo ring.
          float ringR = 0.56 + 0.04 * sin(uTime * 2.1);
          float d1 = (r - ringR) * 8.5;
          float ring = exp(-d1 * d1) * 0.2;
          // Slow warm ripples of light drifting outward.
          float cycle = mod(uTime * 0.34, 1.0);
          float waveR = 0.12 + cycle * 0.84;
          float d2 = (r - waveR) * 14.0;
          float wave = exp(-d2 * d2) * (1.0 - cycle) * (1.0 - cycle) * 0.32;
          // Tiny golden sparks rising around the fingertip.
          float sparks = 0.0;
          for (int i = 0; i < 12; i++) {
            float fi = float(i) + 1.0;
            float life = fract(uTime * (0.28 + 0.12 * hash11(fi * 3.1)) + hash11(fi * 7.7));
            float ang = hash11(fi * 13.3) * 6.28318 + uTime * 0.35 + life * 1.2;
            float rad = 0.12 + life * 0.68;
            vec2 sp = vec2(cos(ang), sin(ang) + life * 0.25) * rad;
            vec2 ds = p - sp;
            float tw = sin(life * 3.14159);
            sparks += exp(-dot(ds, ds) * 2600.0) * tw * 0.85;
          }
          float a = (core + ring + wave + sparks) * uOpacity;
          vec3 col = mix(vec3(1.0, 0.6, 0.2), vec3(1.0, 0.86, 0.56), exp(-r * r * 4.5));
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.touchHalo = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 1.85), this.touchMat);
    this.touchHalo.visible = false;
    this.touchHalo.renderOrder = 7;
    this.group.add(this.touchHalo);
  }

  _buildAura() {
    this.auraMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: auraFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.aura = new THREE.Mesh(new THREE.PlaneGeometry(PHOTO_W + 0.9, PHOTO_H + 0.9), this.auraMat);
    this.aura.position.set(0, PHOTO_CENTER_Y, -0.14);
    this.aura.renderOrder = 2;
    this.group.add(this.aura);
  }

  _buildSeedGlow() {
    this.seedMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uIris: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: seedFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.seedGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.seedMat);
    this.seedGlow.position.copy(this.seedPos);
    this.seedGlow.scale.setScalar(0.3);
    this.seedGlow.renderOrder = 12;
    this.seedGlow.visible = false;
    this.group.add(this.seedGlow);
  }

  _buildStarDust() {
    const count = this.isMobile ? 480 : 900;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const rng = mulberry32(77123);
    const palette = [
      [1.0, 0.74, 0.38],
      [1.0, 0.6, 0.24],
      [1.0, 0.88, 0.66],
    ];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rng() * 2 - 1) * 8.0;
      positions[i * 3 + 1] = -4.8 + rng() * 10.2;
      positions[i * 3 + 2] = -4.2 + rng() * 4.6;
      sizes[i] = 0.022 + Math.pow(rng(), 1.9) * 0.068;
      seeds[i] = rng();
      const c = palette[Math.floor(rng() * palette.length)];
      const boost = 0.55 + rng() * 0.45;
      colors[i * 3] = c[0] * boost;
      colors[i * 3 + 1] = c[1] * boost;
      colors[i * 3 + 2] = c[2] * boost;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    this.dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uOpacity: { value: 0 },
      },
      vertexShader: dustVertex,
      fragmentShader: dustFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(geo, this.dustMat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 0;
    this.group.add(this.dust);
  }

  /* ------------------------------------------------------------ */
  /*  Runtime                                                      */
  /* ------------------------------------------------------------ */

  setVisible(visible) {
    this.group.visible = visible;
  }

  setPixelRatio(pr) {
    this.pixelRatio = pr;
    this.particleMat.uniforms.uPixelRatio.value = pr;
    this.glintMat.uniforms.uPixelRatio.value = pr;
    this.dustMat.uniforms.uPixelRatio.value = pr;
  }

  /** Advance the simulation quickly; used by the hidden debug jumps. */
  warmStart(seconds, dt = 1 / 60) {
    if (!this.gpuReady) return;
    const steps = Math.ceil(seconds / dt);
    const vu = this.velVar.material.uniforms;
    const pu = this.posVar.material.uniforms;
    for (let i = 0; i < steps; i++) {
      const t = i * dt;
      pu.uDt.value = dt;
      vu.uDt.value = dt;
      vu.uTime.value = t;
      vu.uInteractive.value = smoothstep(7.0, 7.9, t);
      vu.uPointerActive.value = 0;
      this.gpu.compute();
    }
    this.time = seconds;
  }

  update(dt, time, { camera, pointerWorld, pointerActive = 0 }) {
    this.time = time;
    const safeDt = Math.min(dt, 1 / 30);

    const interactive = smoothstep(5.6, 7.2, time);
    const pActive = interactive * pointerActive;

    if (this.gpuReady) {
      const pu = this.posVar.material.uniforms;
      const vu = this.velVar.material.uniforms;
      pu.uDt.value = safeDt;
      vu.uDt.value = safeDt;
      vu.uTime.value = time;
      vu.uInteractive.value = interactive;
      vu.uPointer.value.copy(pointerWorld);
      vu.uPointerActive.value = pActive;
      this.gpu.compute();
      const posTex = this.gpu.getCurrentRenderTarget(this.posVar).texture;
      this.particleMat.uniforms.uPositionTexture.value = posTex;
      this.glintMat.uniforms.uPositionTexture.value = posTex;
    }

    // Particles emerge from the seed, then settle into the photo.
    const particleOpacity = smoothstep(2.0, 2.75, time) * 0.96;
    this.particleMat.uniforms.uTime.value = time;
    this.particleMat.uniforms.uOpacity.value = particleOpacity;

    this.glintMat.uniforms.uTime.value = time;
    this.glintMat.uniforms.uOpacity.value = smoothstep(4.6, 7.4, time) * 0.42;

    const revealPhoto = smoothstep(4.3, 6.4, time);
    this.underlayMat.uniforms.uOpacity.value = 0.66;
    this.underlayMat.uniforms.uReveal.value = revealPhoto;
    this.underlayMat.uniforms.uMouse.value.copy(pointerWorld);
    this.underlayMat.uniforms.uMouseActive.value = pActive;
    this.particleMat.uniforms.uPointer.value.copy(pointerWorld);
    this.particleMat.uniforms.uPointerActive.value = pActive;
    this.particleMat.uniforms.uInteractive.value = interactive;

    if (this.touchHalo) {
      this._haloAlpha = THREE.MathUtils.damp(this._haloAlpha || 0, pActive, 7, safeDt);
      if (this._haloAlpha > 0.004) {
        if (!this.touchHalo.visible || this._haloAlpha < 0.01) {
          this.touchHalo.position.lerp(pointerWorld, 0.5);
        }
        this.touchHalo.visible = true;
        const follow = 1 - Math.exp(-safeDt * 12);
        this.touchHalo.position.lerp(pointerWorld, follow);
        this.touchHalo.position.z = 0.25;
        this.touchHalo.quaternion.copy(camera.quaternion);
      } else {
        this.touchHalo.visible = false;
      }
      this.touchMat.uniforms.uTime.value = time;
      this.touchMat.uniforms.uOpacity.value = this._haloAlpha * 0.95;
    }

    this.auraMat.uniforms.uTime.value = time;
    // A faint golden frame sketches the photo's outline early, then fills in.
    this.auraMat.uniforms.uOpacity.value = smoothstep(1.9, 3.4, time) * 0.34 + smoothstep(4.2, 7.3, time) * 0.51;

    // The seed: a single ember that blooms into an iris of light.
    const seedAppear = smoothstep(0.7, 1.25, time);
    const seedFade = 1 - smoothstep(2.5, 3.6, time);
    const seedAlpha = seedAppear * seedFade;
    this.seedMat.uniforms.uTime.value = time;
    this.seedMat.uniforms.uOpacity.value = seedAlpha;
    const iris = smoothstep(1.35, 2.65, time);
    this.seedMat.uniforms.uIris.value = iris;
    this.seedGlow.visible = seedAlpha > 0.002;
    if (this.seedGlow.visible) {
      this.seedGlow.position.copy(this.seedPos);
      this.seedGlow.quaternion.copy(camera.quaternion);
      const scale = 0.52 + seedAppear * 0.08 + iris * 2.75;
      this.seedGlow.scale.setScalar(scale);
    }

    this.dustMat.uniforms.uTime.value = time;
    this.dustMat.uniforms.uOpacity.value = smoothstep(2.2, 5.6, time) * 0.68;
  }
}
