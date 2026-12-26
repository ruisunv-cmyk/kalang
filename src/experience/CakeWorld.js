import * as THREE from 'three';
import {
  TAU,
  clamp,
  damp,
  easeInOutCubic,
  lerp,
  mulberry32,
  rand,
  smoothstep,
} from './utils.js';

const TOP_Y = 0.25;
const CANDLE_HEIGHT = 0.72;
const CANDLE_RADIUS_TOP = 0.042;
const CANDLE_RADIUS_BOTTOM = 0.048;
const CANDLE_BASE_Y = TOP_Y + 0.035;
const CANDLE_TOP_Y = CANDLE_BASE_Y + CANDLE_HEIGHT;
const WICK_TIP_Y = CANDLE_TOP_Y + 0.06;

/* ------------------------------------------------------------------ */
/*  Procedural textures                                                */
/* ------------------------------------------------------------------ */

function makeSurfaceTexture({ base, light, dark, seed = 1, count = 9000, repeat = [3, 2] }) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const rng = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 0.35 + rng() * 1.8;
    const bright = rng() > 0.5;
    ctx.globalAlpha = 0.035 + rng() * 0.11;
    ctx.fillStyle = bright ? light : dark;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // A few barely-there warm veins for a hand-finished patisserie feel.
  for (let i = 0; i < 12; i++) {
    ctx.strokeStyle = light;
    ctx.globalAlpha = 0.035 + rng() * 0.03;
    ctx.lineWidth = 0.6 + rng() * 1.2;
    ctx.beginPath();
    let x = rng() * size;
    let y = rng() * size;
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rng() - 0.5) * 110;
      y += (rng() - 0.5) * 90;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = 8;
  return texture;
}

function makeBumpTexture(seed = 7) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 110 + rng() * 90;
    image.data[i] = v;
    image.data[i + 1] = v;
    image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 2);
  return texture;
}

function makeCandleTexture(opts = {}) {
  const stops = opts.stops || ['#d8bd96', '#fff3dd', '#f4dfbf', '#c6a276'];
  const spacing = opts.spacing || 46;
  const width = opts.width || 4;
  const w = 96;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, w, 0);
  bg.addColorStop(0, stops[0]);
  bg.addColorStop(0.28, stops[1]);
  bg.addColorStop(0.62, stops[2]);
  bg.addColorStop(1, stops[3]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Delicate diagonal gold threads.
  ctx.lineWidth = width;
  for (let y = -w; y < h + w; y += spacing) {
    const g = ctx.createLinearGradient(0, y, w, y + 32);
    g.addColorStop(0, 'rgba(196, 132, 48, 0.15)');
    g.addColorStop(0.5, 'rgba(255, 196, 96, 0.95)');
    g.addColorStop(1, 'rgba(170, 104, 30, 0.2)');
    ctx.strokeStyle = g;
    ctx.beginPath();
    ctx.moveTo(-4, y);
    ctx.lineTo(w + 4, y + 32);
    ctx.stroke();
  }

  // Soft specular streaks.
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(w * 0.26, 0, w * 0.08, h);
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  return texture;
}

function makeHaloTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 236, 196, 1)');
  g.addColorStop(0.14, 'rgba(255, 190, 100, 0.8)');
  g.addColorStop(0.36, 'rgba(255, 138, 42, 0.32)');
  g.addColorStop(0.7, 'rgba(255, 110, 20, 0.07)');
  g.addColorStop(1, 'rgba(255, 90, 10, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* ------------------------------------------------------------------ */
/*  Geometry helpers                                                   */
/* ------------------------------------------------------------------ */

/** Lathe a cylinder with softly rounded top and bottom edges. */
function roundedCylinderGeometry(radius, height, bevel = 0.06, segments = 96) {
  const half = height / 2;
  const b = Math.min(bevel, height * 0.45, radius * 0.45);
  const pts = [];
  pts.push(new THREE.Vector2(0, -half));
  pts.push(new THREE.Vector2(radius - b, -half));
  for (let i = 1; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(radius - b + Math.cos(a) * b, -half + b + Math.sin(a) * b));
  }
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(radius - b + Math.cos(a) * b, half - b + Math.sin(a) * b));
  }
  pts.push(new THREE.Vector2(0, half));
  return new THREE.LatheGeometry(pts, segments);
}

function starGeometry(outer = 1, inner = 0.44) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outer : inner;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.center();
  return geo;
}

/** Teardrop ganache drip; origin at the top, hanging down to y = -1 (unit length). */
function dripGeometry() {
  const R = 0.042;
  const raw = [
    [0.0, 0.0],
    [1.0, 0.0],
    [0.94, -0.22],
    [0.86, -0.46],
    [0.92, -0.66],
    [1.06, -0.82],
    [0.98, -0.93],
    [0.6, -1.0],
    [0.0, -1.0],
  ];
  const pts = raw.map(([r, y]) => new THREE.Vector2(r * R, y));
  return new THREE.LatheGeometry(pts, 16);
}

/** Fluted, slightly twisted piped-cream rosette (radius ~0.105, height ~0.12). */
function pipedRosetteGeometry() {
  const profile = [
    [0.0, 0.0],
    [0.098, 0.0],
    [0.11, 0.022],
    [0.104, 0.052],
    [0.088, 0.08],
    [0.062, 0.1],
    [0.03, 0.114],
    [0.0, 0.12],
  ];
  const geo = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    56,
  );
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-5) continue;
    const ang = Math.atan2(z, x);
    // Twisted flutes: the ridge angle rotates as the cream rises to the tip.
    const mod = 1 + 0.2 * Math.sin(9 * ang + y * 42);
    const twist = y * 3.2;
    pos.setX(i, Math.cos(ang + twist) * r * mod);
    pos.setZ(i, Math.sin(ang + twist) * r * mod);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ */
/*  Flame shader                                                       */
/* ------------------------------------------------------------------ */

const flameVertex = /* glsl */ `
  uniform float uTime;
  uniform float uBend;
  uniform float uSeed;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 p = position;
    float h = uv.y;

    // Natural sway plus a gust response: the tip bends far more than the base.
    float sway = sin(uTime * 6.2 + uSeed + h * 4.0) * 0.017
               + sin(uTime * 12.7 + uSeed * 2.3 + h * 7.0) * 0.008;
    float flutter = sin(uTime * 23.0 + uSeed * 5.0 + h * 10.0) * 0.008;
    float bend = uBend * (0.165 + 0.028 * sin(uTime * 15.0 + uSeed));

    p.x += (bend + sway + flutter * (0.4 + uBend)) * pow(h, 1.55);
    p.x -= uBend * 0.035 * (1.0 - h) * h;
    p.y *= 1.0 - 0.09 * uBend;
    p.x *= 1.0 - 0.14 * uBend;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const flameFragment = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uIntensity;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.07 + vec2(3.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = vUv;
    float y = uv.y;

    // Teardrop silhouette: narrow at the wick, widest around a third up, tapering to a tip.
    float body = sin(pow(clamp(y, 0.0, 1.0), 0.62) * 3.14159265);
    float halfWidth = 0.34 * pow(max(body, 0.0), 0.7);
    halfWidth *= 0.82 + 0.18 * (1.0 - y);

    float n1 = fbm(vec2(uv.x * 3.4 + uSeed, y * 2.8 - uTime * 2.5 + uSeed * 2.0));
    float n2 = noise(vec2(uv.x * 7.0 - uSeed, y * 6.0 - uTime * 4.2));
    float x = (uv.x - 0.5) + (n1 - 0.5) * 0.16 * y + (n2 - 0.5) * 0.035 * y;
    float d = abs(x) / max(halfWidth, 0.001);

    float edge = smoothstep(1.0, 0.2, d);
    float vertical = smoothstep(0.0, 0.10, y) * smoothstep(1.0, 0.80, y + (n1 - 0.5) * 0.18);
    float shape = edge * vertical;

    float core = smoothstep(0.84, 0.0, d);
    float inner = smoothstep(0.58, 0.0, d) * smoothstep(0.14, 0.56, y);

    vec3 outer = vec3(1.0, 0.17, 0.012);
    vec3 mid = vec3(1.0, 0.45, 0.055);
    vec3 hot = vec3(1.0, 0.84, 0.5);
    vec3 col = mix(outer, mid, smoothstep(0.0, 0.6, core));
    col = mix(col, hot, inner * 0.88);

    // The small blue zone at the base of a real candle flame.
    float blue = smoothstep(0.2, 0.0, y) * smoothstep(0.88, 0.0, d);
    col = mix(col, vec3(0.18, 0.38, 1.0), blue * 0.34);

    float alpha = shape * (0.46 + 0.66 * core) * uIntensity;
    vec3 finalColor = col * (0.95 + 1.25 * inner) * alpha;
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

/* ------------------------------------------------------------------ */
/*  Ambient particle shader                                            */
/* ------------------------------------------------------------------ */

const ambientVertex = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uOpacity;
  uniform float uTime;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSeed;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.62 + 0.38 * sin(uTime * (0.65 + aSeed * 1.9) + aSeed * 41.0);
    float size = aSize * (0.82 + 0.36 * twinkle);
    gl_PointSize = clamp(size * uPixelRatio * uSizeScale / max(1.0, -mv.z), 1.0, 42.0);
    vColor = aColor;
    vAlpha = aAlpha * uOpacity * (0.5 + 0.5 * twinkle);
  }
`;

const softParticleFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    a = pow(a, 2.1);
    gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  }
`;

/* ------------------------------------------------------------------ */
/*  Cake-forming particle shader                                       */
/* ------------------------------------------------------------------ */

const formingVertex = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uProgress;
  uniform vec3 uMouse;
  uniform float uMouseStrength;
  attribute vec3 aStart;
  attribute vec3 aTarget;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  attribute float aDelay;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float local = smoothstep(aDelay, aDelay + 0.56, uProgress);
    float e = local * local * (3.0 - 2.0 * local);
    vec3 pos = mix(aStart, aTarget, e);

    // Spiral inward instead of flying in a straight line.
    float spin = (1.0 - e) * (2.4 + aSeed * 3.2) * (0.35 + 0.65 * sin(uProgress * 3.14159 + aSeed * 6.283));
    float c = cos(spin);
    float s = sin(spin);
    pos.xz = mat2(c, -s, s, c) * pos.xz;
    pos.y += sin(e * 3.14159) * (aSeed - 0.5) * 2.6;

    // Once gathered, the dust breathes gently around the cake.
    pos += vec3(
      sin(uTime * 1.25 + aSeed * 31.0),
      cos(uTime * 1.05 + aSeed * 23.0),
      sin(uTime * 0.9 + aSeed * 17.0)
    ) * 0.018;

    // Gravity: dust near the pointer is pulled in and swirls around it.
    vec3 rel = pos - uMouse;
    float md = length(rel);
    float infl = smoothstep(3.5, 0.25, md) * uMouseStrength;
    vec3 tangent = vec3(-rel.z, 0.0, rel.x);
    float breath = 0.6 + 0.4 * sin(uTime * 1.5 + aSeed * 27.0);
    pos += (-rel * 0.30 + tangent * 0.52 + vec3(0.0, 0.22 * sin(uTime * 1.3 + aSeed * 19.0), 0.0)) * infl * breath;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.7 + 0.3 * sin(uTime * 2.2 + aSeed * 40.0);
    gl_PointSize = clamp(aSize * uPixelRatio * uSizeScale / max(1.0, -mv.z), 1.0, 18.0);
    vColor = aColor;
    vAlpha = uOpacity * (0.55 + 0.45 * twinkle);
  }
`;

/* ------------------------------------------------------------------ */
/*  Smoke & embers                                                     */
/* ------------------------------------------------------------------ */

const smokeVertex = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uSizeScale;
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uPixelRatio * uSizeScale / max(1.0, -mv.z), 2.0, 200.0);
    vColor = aColor;
    vAlpha = aAlpha;
    vSeed = aSeed;
  }
`;

const smokeFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c) * 2.0;
    if (r > 1.0) discard;
    float ang = atan(c.y, c.x);
    // Soft, slightly lopsided vapour: a feathered falloff with only a whisper
    // of angular variation, so overlapping puffs melt into one another.
    float wob = 1.0 + 0.10 * sin(ang * 2.0 + vSeed * 17.0) + 0.06 * sin(ang * 3.0 - vSeed * 29.0);
    float rr = r / wob;
    float a = smoothstep(1.0, 0.0, rr);
    a = pow(a, 1.8) * vAlpha;
    vec3 col = vColor * (0.86 + 0.14 * a);
    gl_FragColor = vec4(col, a);
  }
`;

const sparkFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    a = pow(a, 2.4);
    gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  }
`;

/* ------------------------------------------------------------------ */
/*  Smoke pools                                                        */
/* ------------------------------------------------------------------ */

class ParticlePool {
  constructor({ max, material }) {
    this.max = max;
    this.items = [];
    this.positions = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.colors = new Float32Array(max * 3);
    this.seeds = new Float32Array(max);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }

  spawn(particle) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push(particle);
  }

  beginFrame() {
    this.count = 0;
  }

  push(x, y, z, size, alpha, r, g, b, seed) {
    const i = this.count;
    if (i >= this.max) return;
    this.positions[i * 3] = x;
    this.positions[i * 3 + 1] = y;
    this.positions[i * 3 + 2] = z;
    this.sizes[i] = size;
    this.alphas[i] = alpha;
    this.colors[i * 3] = r;
    this.colors[i * 3 + 1] = g;
    this.colors[i * 3 + 2] = b;
    this.seeds[i] = seed;
    this.count++;
  }

  endFrame() {
    const g = this.points.geometry;
    g.setDrawRange(0, this.count);
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSeed.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/*  CakeWorld                                                          */
/* ------------------------------------------------------------------ */

export class CakeWorld {
  constructor({ renderer, scene, quality = 'high', callbacks = {} }) {
    this.renderer = renderer;
    this.scene = scene;
    this.callbacks = callbacks;
    this.isMobile = quality !== 'high';
    this.pixelRatio = renderer.getPixelRatio();

    this.group = new THREE.Group();
    this.group.name = 'CakeWorld';
    this.scene.add(this.group);

    this.cakeMeshGroup = new THREE.Group();
    this.cakeMeshGroup.name = 'CakeMeshes';
    this.group.add(this.cakeMeshGroup);

    this.flameGroup = new THREE.Group();
    this.flameGroup.name = 'Flames';
    this.group.add(this.flameGroup);

    this.state = 'idle';
    this.wishTime = 0;
    this.blowStrength = 0;
    this.baseDim = 1;
    this.baseDimTarget = 1;
    this.reveal = -1;
    this.ambientOpacity = 0.55;
    this.ambientOpacityTarget = 0.55;
    this.starHalo = null;
    this.candles = [];
    this.flameMaterials = [];
    this.smokeOpacity = 1;
    this.cakeFade = 0;
    this.cakeFadeTarget = 0;

    this.rng = mulberry32(20261224);
    this.haloTexture = makeHaloTexture();
    this.candleTexture = makeCandleTexture({ spacing: 54, width: 3.2 });
    this.champagneCandleTexture = makeCandleTexture({
      stops: ['#d9704a', '#fbe9d6', '#f3c3a4', '#c25c3c'],
      spacing: 38,
      width: 3.4,
    });
    this.bumpTexture = makeBumpTexture();

    this._buildLights();
    this._buildMaterials();
    this._buildCake();
    this._buildCandles();
    this._collectRevealMaterials();
    this._buildFloorGlow();
    this._buildAmbientParticles();
    this._buildFormingParticles();
    this._buildSmoke();
    this.setReveal(0);
  }

  /* --------------------------- lights --------------------------- */

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xffe2c0, 0x1a1426, 0.26);
    this.group.add(this.hemi);

    // Warm cream key from front-right, terracotta rim from behind-left, amber kicker from behind-right.
    this.keyLight = new THREE.PointLight(0xffe0b8, 25, 32, 2);
    this.keyLight.position.set(4.8, 4.8, 6.0);
    this.group.add(this.keyLight);

    this.rimLight = new THREE.PointLight(0xe8743c, 22, 26, 2);
    this.rimLight.position.set(-4.8, 2.4, -4.6);
    this.group.add(this.rimLight);

    this.rimLight2 = new THREE.PointLight(0xffb066, 16, 26, 2);
    this.rimLight2.position.set(4.6, 1.9, -4.8);
    this.group.add(this.rimLight2);

    this.fillLight = new THREE.PointLight(0xfff0dc, 12, 22, 2);
    this.fillLight.position.set(-3.6, 0.9, 5.2);
    this.group.add(this.fillLight);

    this.baseLightValues = {
      hemi: this.hemi.intensity,
      key: this.keyLight.intensity,
      rim: this.rimLight.intensity,
      rim2: this.rimLight2.intensity,
      fill: this.fillLight.intensity,
    };
  }

  /* -------------------------- materials ------------------------- */

  _buildMaterials() {
    const darkMap = makeSurfaceTexture({
      base: '#e2a27c',
      light: '#f8d2b0',
      dark: '#bf7a55',
      seed: 11,
      count: 11000,
      repeat: [3, 2],
    });
    const ivoryMap = makeSurfaceTexture({
      base: '#fff0dc',
      light: '#fffbf4',
      dark: '#e0bd9c',
      seed: 23,
      count: 9000,
      repeat: [3, 2],
    });

    this.materials = {
      darkTier: new THREE.MeshPhysicalMaterial({
        map: darkMap,
        bumpMap: this.bumpTexture,
        bumpScale: 0.012,
        color: 0xffffff,
        roughness: 0.48,
        metalness: 0.02,
        clearcoat: 0.62,
        clearcoatRoughness: 0.24,
        envMapIntensity: 0.5,
      }),
      ivoryTier: new THREE.MeshPhysicalMaterial({
        map: ivoryMap,
        bumpMap: this.bumpTexture,
        bumpScale: 0.008,
        color: 0xffffff,
        roughness: 0.54,
        metalness: 0.02,
        clearcoat: 0.26,
        clearcoatRoughness: 0.36,
        sheen: 0.3,
        sheenColor: new THREE.Color(0xffd9a0),
        sheenRoughness: 0.6,
        emissive: new THREE.Color(0x3d1e0a),
        emissiveIntensity: 0.07,
        envMapIntensity: 0.42,
      }),
      gold: new THREE.MeshStandardMaterial({
        color: 0xffc56a,
        metalness: 1.0,
        roughness: 0.2,
        emissive: 0x6a3508,
        emissiveIntensity: 0.46,
        envMapIntensity: 2.0,
      }),
      goldDark: new THREE.MeshStandardMaterial({
        color: 0xb27a36,
        metalness: 1.0,
        roughness: 0.27,
        emissive: 0x3a1c04,
        emissiveIntensity: 0.34,
        envMapIntensity: 1.65,
      }),
      goldBright: new THREE.MeshStandardMaterial({
        color: 0xf7c671,
        metalness: 1.0,
        roughness: 0.16,
        emissive: 0x7a3f0a,
        emissiveIntensity: 0.52,
        envMapIntensity: 1.9,
      }),
      goldFlake: new THREE.MeshStandardMaterial({
        color: 0xffdd96,
        metalness: 1.0,
        roughness: 0.2,
        emissive: 0xa66a1c,
        emissiveIntensity: 0.42,
        envMapIntensity: 2.3,
        side: THREE.DoubleSide,
      }),
      // Soft self-lit gold for the floating star so it never clips to a hard
      // white specular streak under bloom.
      starGold: new THREE.MeshStandardMaterial({
        color: 0xffc470,
        metalness: 0.82,
        roughness: 0.42,
        emissive: 0xff8c2c,
        emissiveIntensity: 0.46,
        envMapIntensity: 0.9,
      }),
      pearl: new THREE.MeshPhysicalMaterial({
        color: 0xffe6c2,
        metalness: 0.42,
        roughness: 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.1,
        emissive: 0x744414,
        emissiveIntensity: 0.34,
        envMapIntensity: 1.65,
      }),
      candle: new THREE.MeshPhysicalMaterial({
        map: this.candleTexture,
        roughness: 0.42,
        metalness: 0.06,
        clearcoat: 0.4,
        clearcoatRoughness: 0.28,
        emissive: 0x3c1d08,
        emissiveIntensity: 0.1,
        envMapIntensity: 0.6,
      }),
      candleChampagne: new THREE.MeshPhysicalMaterial({
        map: this.champagneCandleTexture,
        roughness: 0.3,
        metalness: 0.5,
        clearcoat: 0.55,
        clearcoatRoughness: 0.2,
        emissive: 0x4a2406,
        emissiveIntensity: 0.14,
        envMapIntensity: 1.4,
      }),
      waxCream: new THREE.MeshPhysicalMaterial({
        color: 0xfbead0,
        roughness: 0.4,
        metalness: 0.03,
        clearcoat: 0.35,
        emissive: 0x3c1d08,
        emissiveIntensity: 0.08,
      }),
      // Warm golden butter-caramel glaze for drips on the vanilla top tier.
      ganache: new THREE.MeshPhysicalMaterial({
        color: 0xf0b24a,
        metalness: 0.32,
        roughness: 0.2,
        clearcoat: 1.0,
        clearcoatRoughness: 0.12,
        emissive: 0x4d2a06,
        emissiveIntensity: 0.22,
        envMapIntensity: 1.6,
      }),
      mirrorGold: new THREE.MeshStandardMaterial({
        color: 0xf2c06a,
        metalness: 1.0,
        roughness: 0.12,
        emissive: 0x5a2c06,
        emissiveIntensity: 0.24,
        envMapIntensity: 2.4,
      }),
      cream: new THREE.MeshPhysicalMaterial({
        color: 0xfff1e2,
        roughness: 0.52,
        metalness: 0.02,
        clearcoat: 0.2,
        sheen: 0.45,
        sheenColor: new THREE.Color(0xffd9a0),
        sheenRoughness: 0.55,
        emissive: 0x3d1e0a,
        emissiveIntensity: 0.07,
        envMapIntensity: 0.55,
      }),
      // Textured metallic gold for the 「3」「1」 number candles.
      digitGold: new THREE.MeshPhysicalMaterial({
        color: 0xf8c871,
        metalness: 1.0,
        roughness: 0.22,
        bumpMap: this.bumpTexture,
        bumpScale: 0.006,
        clearcoat: 0.45,
        clearcoatRoughness: 0.24,
        emissive: 0x5e2d06,
        emissiveIntensity: 0.32,
        envMapIntensity: 2.3,
      }),
      wick: new THREE.MeshStandardMaterial({
        color: 0x1c1009,
        roughness: 0.9,
        metalness: 0.0,
      }),
    };
  }

  /* ---------------------------- cake ---------------------------- */

  _addMesh(geometry, material, { parent = this.cakeMeshGroup, position, rotation, scale } = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    if (position) mesh.position.set(position[0], position[1], position[2]);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
    parent.add(mesh);
    return mesh;
  }

  _buildCake() {
    const m = this.materials;

    // Stand: two stacked brushed-gold plinths with a bright lip.
    this._addMesh(new THREE.CylinderGeometry(1.99, 2.03, 0.18, 96), m.goldDark, { position: [0, -1.94, 0] });
    this._addMesh(new THREE.CylinderGeometry(1.72, 1.81, 0.09, 96), m.goldDark, { position: [0, -2.075, 0] });
    this._addMesh(new THREE.TorusGeometry(1.975, 0.026, 12, 128), m.goldBright, {
      position: [0, -1.855, 0],
      rotation: [Math.PI / 2, 0, 0],
    });
    this._addMesh(new THREE.TorusGeometry(1.8, 0.022, 10, 128), m.gold, {
      position: [0, -2.035, 0],
      rotation: [Math.PI / 2, 0, 0],
    });

    // Two tiers with softly rounded edges.
    this._addMesh(roundedCylinderGeometry(1.65, 1.15, 0.085, 96), m.darkTier, { position: [0, -1.275, 0] });
    this._addMesh(roundedCylinderGeometry(1.08, 0.95, 0.065, 96), m.ivoryTier, { position: [0, -0.225, 0] });

    // Gold bands wrapped around the base of each tier.
    this._addMesh(new THREE.CylinderGeometry(1.662, 1.668, 0.075, 96, 1, true), m.gold, { position: [0, -1.80, 0] });
    this._addMesh(new THREE.CylinderGeometry(1.094, 1.099, 0.065, 96, 1, true), m.gold, { position: [0, -0.652, 0] });

    for (const [r, y] of [
      [1.665, -1.838],
      [1.665, -1.762],
      [1.096, -0.685],
      [1.096, -0.619],
    ]) {
      this._addMesh(new THREE.TorusGeometry(r, 0.012, 8, 128), m.goldBright, {
        position: [0, y, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
    }

    // Top rim.
    this._addMesh(new THREE.TorusGeometry(1.055, 0.024, 12, 128), m.gold, {
      position: [0, TOP_Y, 0],
      rotation: [Math.PI / 2, 0, 0],
    });
    this._addMesh(new THREE.TorusGeometry(0.92, 0.008, 8, 128), m.gold, {
      position: [0, TOP_Y + 0.008, 0],
      rotation: [Math.PI / 2, 0, 0],
    });

    // Mirror-polished gold cake board sitting on the plinth.
    this._addMesh(roundedCylinderGeometry(1.69, 0.032, 0.012, 96), m.mirrorGold, {
      position: [0, -1.868, 0],
    });

    this._buildPatisserieDetails();
    this._buildPearls();
    this._buildGoldFlakes();
    this._buildFloatingStar();
  }

  /** Gold ganache drips, beaded lace trim, and piped cream rosettes with gold pearls. */
  _buildPatisserieDetails() {
    const m = this.materials;
    const rng = this.rng;

    const addDripRing = ({ radius, topY, count, minLen, maxLen, ringTube, mat = m.ganache }) => {
      // Continuous glaze collar that the drips hang from.
      this._addMesh(new THREE.TorusGeometry(radius - 0.01, ringTube, 12, 128), mat, {
        position: [0, topY - 0.004, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
      this._addMesh(new THREE.CylinderGeometry(radius - 0.004, radius - 0.002, 0.026, 128, 1, true), mat, {
        position: [0, topY - 0.012, 0],
      });

      const geo = dripGeometry();
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        // Slightly irregular spacing so it reads hand-poured, not mechanical.
        const a = (i / count) * TAU + (rng() - 0.5) * (TAU / count) * 0.45;
        // Smoothly varying lengths so drips look hand-poured rather than jagged.
        const wave = 0.5 + 0.5 * Math.sin(a * 6.0 + 1.3) * 0.65 + 0.35 * Math.sin(a * 13.0);
        const len = lerp(minLen, maxLen, clamp(wave * 0.72 + rng() * 0.34, 0, 1));
        const w = 0.78 + rng() * 0.34;
        const r = radius + 0.003;
        dummy.position.set(Math.cos(a) * r, topY + 0.002, Math.sin(a) * r);
        dummy.rotation.set(0, Math.PI / 2 - a, 0);
        dummy.scale.set(w, len, w * 0.75);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.cakeMeshGroup.add(mesh);
    };

    // Dark chocolate tier: gold ganache pouring down the top edge.
    addDripRing({ radius: 1.648, topY: -0.702, count: 52, minLen: 0.085, maxLen: 0.25, ringTube: 0.022, mat: m.waxCream });
    // Ivory tier: delicate gold glaze along its rim.
    addDripRing({ radius: 1.078, topY: TOP_Y, count: 42, minLen: 0.06, maxLen: 0.17, ringTube: 0.017 });

    // Beaded gold sugar lace just below the dark tier's glaze.
    {
      const count = 92;
      const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.016, 10, 8), m.goldBright, count);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        dummy.position.set(Math.cos(a) * 1.653, -0.744, Math.sin(a) * 1.653);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.cakeMeshGroup.add(mesh);
    }

    // Ring of piped cream rosettes on the lower tier's ledge, each crowned with a gold pearl,
    // with tiny gold dragees between them.
    {
      const rosetteCount = 20;
      const rosetteGeo = pipedRosetteGeometry();
      const rosettes = new THREE.InstancedMesh(rosetteGeo, m.cream, rosetteCount);
      const crowns = new THREE.InstancedMesh(new THREE.SphereGeometry(0.027, 14, 10), m.goldBright, rosetteCount);
      const dragees = new THREE.InstancedMesh(new THREE.SphereGeometry(0.026, 12, 10), m.goldBright, rosetteCount);
      const dummy = new THREE.Object3D();
      const ringR = 1.352;
      for (let i = 0; i < rosetteCount; i++) {
        const a = (i / rosetteCount) * TAU + 0.08;
        dummy.position.set(Math.cos(a) * ringR, -0.698, Math.sin(a) * ringR);
        dummy.rotation.set(0, rng() * TAU, 0);
        dummy.scale.set(0.92, 0.92 + rng() * 0.08, 0.92);
        dummy.updateMatrix();
        rosettes.setMatrixAt(i, dummy.matrix);

        dummy.position.set(Math.cos(a) * ringR, -0.698 + 0.114, Math.sin(a) * ringR);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        crowns.setMatrixAt(i, dummy.matrix);

        const aMid = a + Math.PI / rosetteCount;
        dummy.position.set(Math.cos(aMid) * ringR, -0.674, Math.sin(aMid) * ringR);
        dummy.updateMatrix();
        dragees.setMatrixAt(i, dummy.matrix);
      }
      rosettes.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      dragees.instanceMatrix.needsUpdate = true;
      this.cakeMeshGroup.add(rosettes, crowns, dragees);
    }

    // A delicate string of tiny sugar pearls around the inner top rim of the ivory tier.
    {
      const count = 56;
      const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.021, 10, 8), m.pearl, count);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        dummy.position.set(Math.cos(a) * 0.985, TOP_Y + 0.016, Math.sin(a) * 0.985);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.cakeMeshGroup.add(mesh);
    }
  }

  _buildPearls() {
    const m = this.materials;
    const count = 74;
    const geo = new THREE.SphereGeometry(0.046, 12, 10);
    const mesh = new THREE.InstancedMesh(geo, m.pearl, count);
    const dummy = new THREE.Object3D();
    let idx = 0;

    // 42 pearls on the dark tier, 32 on the ivory tier.
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * TAU;
      dummy.position.set(Math.cos(a) * 1.678, -1.80, Math.sin(a) * 1.678);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 0.86, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU + 0.05;
      dummy.position.set(Math.cos(a) * 1.108, -0.652, Math.sin(a) * 1.108);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(0.9, 0.78, 0.9);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.cakeMeshGroup.add(mesh);
  }

  _buildGoldFlakes() {
    const m = this.materials;
    const count = 198;
    const geo = new THREE.CircleGeometry(1, 5);
    const mesh = new THREE.InstancedMesh(geo, m.goldFlake, count);
    const dummy = new THREE.Object3D();
    const normal = new THREE.Vector3();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const qAlign = new THREE.Quaternion();
    const qSpin = new THREE.Quaternion();
    const rng = this.rng;
    let idx = 0;

    const addSideFlake = (radius, yMin, yMax) => {
      const a = rng() * TAU;
      const y = yMin + rng() * (yMax - yMin);
      normal.set(Math.cos(a), 0, Math.sin(a));
      qAlign.setFromUnitVectors(zAxis, normal);
      qSpin.setFromAxisAngle(normal, rng() * TAU);
      dummy.quaternion.copy(qSpin).multiply(qAlign);
      dummy.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
      const s = 0.010 + rng() * 0.024;
      dummy.scale.set(s * (0.75 + rng() * 0.7), s * (0.65 + rng() * 0.65), 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    };

    const addTopFlake = (radiusMax, ySurface = TOP_Y, minR = 0.18) => {
      const a = rng() * TAU;
      const r = minR + rng() * (radiusMax - minR);
      normal.set(0, 1, 0);
      qAlign.setFromUnitVectors(zAxis, normal);
      qSpin.setFromAxisAngle(normal, rng() * TAU);
      dummy.quaternion.copy(qSpin).multiply(qAlign);
      dummy.position.set(Math.cos(a) * r, ySurface + 0.008 + rng() * 0.004, Math.sin(a) * r);
      const s = 0.010 + rng() * 0.020;
      dummy.scale.set(s * (0.8 + rng() * 0.6), s * (0.7 + rng() * 0.6), 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    };

    for (let i = 0; i < 64; i++) addSideFlake(1.662, -1.70, -0.84);
    for (let i = 0; i < 60; i++) addSideFlake(1.094, -0.60, 0.13);
    for (let i = 0; i < 40; i++) addTopFlake(0.94);
    // Gold leaf flecks scattered on the piped lower-tier ledge.
    for (let i = 0; i < 34; i++) addTopFlake(i % 2 ? 1.57 : 1.2, -0.698, i % 2 ? 1.5 : 1.15);

    mesh.instanceMatrix.needsUpdate = true;
    this.cakeMeshGroup.add(mesh);
  }

  _buildFloatingStar() {
    const m = this.materials;
    const geo = starGeometry(1, 0.44);
    this.star = this._addMesh(geo, m.starGold, { position: [0, 2.08, -0.14], scale: [0.2, 0.2, 0.2] });
    this.star.rotation.set(0.12, 0, 0.12);

    const haloMat = new THREE.SpriteMaterial({
      map: this.haloTexture,
      color: 0xffc27a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.starHalo = new THREE.Sprite(haloMat);
    this.starHalo.position.set(0, 1.95, -0.15);
    this.starHalo.scale.set(0.82, 0.82, 1);
    this.group.add(this.starHalo);
  }

  _collectRevealMaterials() {
    const set = new Set();
    this.cakeMeshGroup.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) set.add(mat);
    });
    this.revealMaterials = [...set].map((mat) => {
      mat.userData.baseOpacity = mat.opacity;
      mat.userData.baseTransparent = mat.transparent;
      return mat;
    });
  }

  setReveal(reveal) {
    const r = clamp(reveal);
    if (Math.abs(r - this.reveal) < 0.0005) return;
    this.reveal = r;
    const solid = r >= 0.999;
    for (const mat of this.revealMaterials) {
      if (solid) {
        mat.transparent = mat.userData.baseTransparent;
        mat.opacity = mat.userData.baseOpacity;
        mat.depthWrite = true;
      } else {
        mat.transparent = true;
        mat.opacity = mat.userData.baseOpacity * r;
        mat.depthWrite = false;
      }
    }
    this.cakeMeshGroup.visible = r > 0.002;
    if (this.starHalo) this.starHalo.visible = r > 0.002;
  }

  /* --------------------------- candles -------------------------- */

  /** Two-pointed rounded metal rod segment (used for the serif numeral candles). */
  _addCapsule(a, b, radius, material, parent, radialSegments = 20) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const cyl = this._addMesh(new THREE.CylinderGeometry(radius, radius, len, radialSegments), material, {
      parent,
      position: [mid.x, mid.y, mid.z],
    });
    cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    for (const p of [a, b]) {
      this._addMesh(new THREE.SphereGeometry(radius, radialSegments, 14), material, {
        parent,
        position: [p.x, p.y, p.z],
      });
    }
  }

  /** Metallic gold 「3」/「1」 number candle; returns its wick tip (cake-local Y). */
  _buildNumeralCandle(digit, group, rotY = 0) {
    const m = this.materials;
    group.rotation.y = rotY;

    // Gold foot with a bright rim so the numeral sits cleanly on the icing.
    this._addMesh(roundedCylinderGeometry(0.155, 0.028, 0.012, 48), m.gold, {
      parent: group,
      position: [0, TOP_Y + 0.014, 0],
      scale: [1.12, 1, 0.92],
    });
    this._addMesh(new THREE.TorusGeometry(0.155, 0.008, 10, 56), m.goldBright, {
      parent: group,
      position: [0, TOP_Y + 0.029, 0],
      rotation: [Math.PI / 2, 0, 0],
      scale: [1.12, 0.92, 1],
    });

    const yBase = TOP_Y + 0.042;
    const H = 0.68;
    const yTop = yBase + H;
    const R = 0.056;

    if (digit === 3) {
      const pts = [
        [-0.165, 0.585],
        [0.005, 0.675],
        [0.155, 0.61],
        [0.205, 0.49],
        [0.095, 0.385],
        [-0.02, 0.35],
        [0.135, 0.315],
        [0.22, 0.195],
        [0.19, 0.06],
        [0.055, -0.015],
        [-0.12, 0.005],
        [-0.19, 0.07],
      ].map(([x, y]) => new THREE.Vector3(x, yBase + y, 0));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
      this._addMesh(new THREE.TubeGeometry(curve, 180, R, 22, false), m.digitGold, { parent: group });
      for (const p of [pts[0], pts[pts.length - 1]]) {
        this._addMesh(new THREE.SphereGeometry(R, 22, 16), m.digitGold, {
          parent: group,
          position: [p.x, p.y, p.z],
        });
      }
      // Wick on the top crest of the curve.
      let crest = pts[1].clone();
      for (const p of curve.getPoints(240)) if (p.y > crest.y) crest = p;
      const tipY = crest.y + R + 0.05;
      this._addMesh(new THREE.CylinderGeometry(0.005, 0.0065, 0.06, 8), m.wick, {
        parent: group,
        position: [crest.x, crest.y + R + 0.018, 0],
      });
      return new THREE.Vector3(crest.x, tipY, 0);
    }

    // '1': vertical stem with a classic serif flag and foot bar.
    const A = (x, y) => new THREE.Vector3(x, y, 0);
    this._addCapsule(A(0, yBase + 0.01), A(0, yTop - 0.01), R, m.digitGold, group, 24);
    this._addCapsule(A(-0.12, yTop - 0.12), A(-0.004, yTop - 0.012), 0.048, m.digitGold, group);
    this._addCapsule(A(-0.125, yBase + 0.024), A(0.125, yBase + 0.024), 0.048, m.digitGold, group);
    const tipY = yTop + R + 0.05;
    this._addMesh(new THREE.CylinderGeometry(0.005, 0.0065, 0.06, 8), m.wick, {
      parent: group,
      position: [0, yTop + R + 0.018, 0],
    });
    return new THREE.Vector3(0, tipY, 0);
  }

  /** Slender tapered candle on a turned brass cup, with melted wax drips. */
  _buildSlimTaper(group, { height, material }) {
    const m = this.materials;
    // Turned brass cup + bright rim.
    this._addMesh(new THREE.CylinderGeometry(0.056, 0.072, 0.026, 32), m.gold, {
      parent: group,
      position: [0, TOP_Y + 0.013, 0],
    });
    this._addMesh(new THREE.TorusGeometry(0.057, 0.008, 10, 36), m.goldBright, {
      parent: group,
      position: [0, TOP_Y + 0.027, 0],
      rotation: [Math.PI / 2, 0, 0],
    });

    const rTop = 0.027;
    const rBot = 0.033;
    const base = TOP_Y + 0.026;
    const top = base + height;
    this._addMesh(new THREE.CylinderGeometry(rTop, rBot, height, 32), material, {
      parent: group,
      position: [0, base + height / 2, 0],
    });
    // Softly melted wax crown + two tiny frozen wax runs on the rim.
    this._addMesh(new THREE.SphereGeometry(rTop, 20, 10, 0, TAU, 0, Math.PI / 2), m.waxCream, {
      parent: group,
      position: [0, top, 0],
      scale: [1, 0.36, 1],
    });
    for (const [a, len] of [[0.55, 0.05], [2.4, 0.032]]) {
      const rr = rTop + (rBot - rTop) * 0.85 + 0.001;
      this._addMesh(new THREE.CapsuleGeometry(0.0055, len, 4, 8), m.waxCream, {
        parent: group,
        position: [Math.cos(a) * rr, top - 0.022 - len / 2, Math.sin(a) * rr],
      });
    }
    // Wick.
    this._addMesh(new THREE.CylinderGeometry(0.0045, 0.0055, 0.048, 8), m.wick, {
      parent: group,
      position: [0, top + 0.024, 0],
    });
    return new THREE.Vector3(0, top + 0.05, 0);
  }

  _createFlameRig({ parentGroup, localWickTip, flameScale, lightScale, litAt, seed, index }) {
    const flameGeo = new THREE.PlaneGeometry(0.25, 0.42, 1, 10);
    flameGeo.translate(0, 0.21, 0);
    const flameMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBend: { value: 0 },
        uSeed: { value: seed },
        uIntensity: { value: 0 },
      },
      vertexShader: flameVertex,
      fragmentShader: flameFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const flameMesh = new THREE.Mesh(flameGeo, flameMat);
    flameMesh.position.copy(localWickTip);
    flameMesh.frustumCulled = false;
    flameMesh.renderOrder = 10;
    flameMesh.visible = false;
    this.flameGroup.add(flameMesh);
    this.flameMaterials.push(flameMat);

    const haloMat = new THREE.SpriteMaterial({
      map: this.haloTexture,
      color: 0xff9a3c,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.visible = false;
    halo.renderOrder = 9;
    this.flameGroup.add(halo);

    // Tiny glowing ember at the wick tip.
    const emberMat = new THREE.MeshBasicMaterial({
      color: 0xff7a1a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), emberMat);
    ember.visible = false;
    this.flameGroup.add(ember);

    const light = new THREE.PointLight(0xffa64d, 0, 4.4, 2);
    // Keep the light in the scene permanently (intensity 0 while unlit) so toggling a
    // candle never changes NUM_POINT_LIGHTS and triggers full material recompiles.
    light.visible = true;
    this.group.add(light);

    this.candles.push({
      index,
      group: parentGroup,
      flameMesh,
      flameMat,
      halo,
      ember,
      emberMat,
      light,
      flameScale,
      lightScale,
      localWickTip,
      localHaloPos: new THREE.Vector3(localWickTip.x, localWickTip.y + 0.13 * flameScale, localWickTip.z),
      localLightPos: new THREE.Vector3(localWickTip.x, localWickTip.y + 0.2 * flameScale, localWickTip.z),
      litAt,
      lit: false,
      extinguished: false,
      extinguishAt: Infinity,
      flame: 0,
      litAge: 0,
      extinguishAge: 0,
      seed,
    });
  }

  _buildCandles() {
    const m = this.materials;
    // Thirty-first birthday: golden 「3」 and 「1」 numeral candles in the centre,
    // framed by four slender tapers in ivory-gold and champagne.
    const specs = [
      { kind: 'digit', digit: 3, x: -0.26, z: -0.06, rotY: 0.06, flameScale: 1.14, lightScale: 1.05, litAt: 6.0 },
      { kind: 'digit', digit: 1, x: 0.26, z: -0.06, rotY: -0.07, flameScale: 1.14, lightScale: 1.05, litAt: 6.24 },
      { kind: 'slim', x: -0.54, z: -0.17, height: 0.5, mat: m.candle, flameScale: 0.84, lightScale: 0.72, litAt: 6.48 },
      { kind: 'slim', x: 0.54, z: -0.17, height: 0.5, mat: m.candle, flameScale: 0.84, lightScale: 0.72, litAt: 6.72 },
      { kind: 'slim', x: -0.79, z: 0.12, height: 0.64, mat: m.candleChampagne, flameScale: 0.88, lightScale: 0.76, litAt: 6.96 },
      { kind: 'slim', x: 0.79, z: 0.12, height: 0.64, mat: m.candleChampagne, flameScale: 0.88, lightScale: 0.76, litAt: 7.2 },
    ];

    specs.forEach((spec, i) => {
      const group = new THREE.Group();
      group.position.set(spec.x, 0, spec.z);
      this.cakeMeshGroup.add(group);

      const localWickTip =
        spec.kind === 'digit'
          ? this._buildNumeralCandle(spec.digit, group, spec.rotY)
          : this._buildSlimTaper(group, { height: spec.height, material: spec.mat });

      this._createFlameRig({
        parentGroup: group,
        localWickTip,
        flameScale: spec.flameScale,
        lightScale: spec.lightScale,
        litAt: spec.litAt,
        seed: i * 3.17 + 0.6,
        index: i,
      });
    });
  }

  /* ------------------------- floor glow ------------------------- */

  _buildFloorGlow() {
    this.floorUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0.5 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.floorUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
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
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float glow = exp(-r * r * 8.5) * 0.48 + exp(-r * r * 34.0) * 0.2;
          float ripple = 0.86 + 0.14 * sin(r * 26.0 - uTime * 0.55) * exp(-r * 3.2);
          vec3 col = mix(vec3(1.0, 0.46, 0.13), vec3(1.0, 0.72, 0.36), exp(-r * r * 20.0));
          float a = glow * ripple * uOpacity;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    this.floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(17, 17), mat);
    this.floorGlow.rotation.x = -Math.PI / 2;
    this.floorGlow.position.y = -2.125;
    this.floorGlow.renderOrder = 1;
    this.group.add(this.floorGlow);
  }

  /* ---------------------- ambient particles --------------------- */

  _buildAmbientParticles() {
    const count = this.isMobile ? 1100 : 2000;
    this.ambientCount = count;
    this.ambientPositions = new Float32Array(count * 3);
    this.ambientVelocities = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    const seeds = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const rng = this.rng;
    const palette = [
      [1.0, 0.72, 0.34],
      [1.0, 0.58, 0.22],
      [1.0, 0.84, 0.56],
      [0.95, 0.45, 0.14],
    ];

    for (let i = 0; i < count; i++) {
      const x = (rng() * 2 - 1) * 7.6;
      const y = -3.8 + rng() * 9.8;
      const z = -5.2 + rng() * 9.4;
      this.ambientPositions[i * 3] = x;
      this.ambientPositions[i * 3 + 1] = y;
      this.ambientPositions[i * 3 + 2] = z;

      sizes[i] = 0.03 + Math.pow(rng(), 1.9) * 0.105;
      alphas[i] = 0.34 + rng() * 0.68;
      seeds[i] = rng();
      const c = palette[Math.floor(rng() * palette.length)];
      const boost = 0.7 + rng() * 0.5;
      colors[i * 3] = c[0] * boost;
      colors[i * 3 + 1] = c[1] * boost;
      colors[i * 3 + 2] = c[2] * boost;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.ambientPositions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    this.ambientUniforms = {
      uPixelRatio: { value: this.pixelRatio },
      uSizeScale: { value: 480 },
      uOpacity: { value: 0.55 },
      uTime: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.ambientUniforms,
      vertexShader: ambientVertex,
      fragmentShader: softParticleFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.ambientPoints = new THREE.Points(geometry, material);
    this.ambientPoints.frustumCulled = false;
    this.ambientPoints.renderOrder = 4;
    this.group.add(this.ambientPoints);
  }

  _updateAmbient(dt, time, pointerWorld, pointerStrength) {
    const pos = this.ambientPositions;
    const vel = this.ambientVelocities;
    const count = this.ambientCount;
    const mx = pointerWorld.x;
    const my = pointerWorld.y;
    const mz = pointerWorld.z;
    const strength = pointerStrength;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      let x = pos[i3];
      let y = pos[i3 + 1];
      let z = pos[i3 + 2];
      const seed = i * 0.137;

      let ax = Math.sin(time * 0.21 + seed * 7.0 + y * 0.55) * 0.014;
      let ay = 0.011 + Math.sin(time * 0.17 + seed * 11.0 + x * 0.45) * 0.009;
      let az = Math.cos(time * 0.19 + seed * 5.0 + x * 0.5) * 0.014;

      if (strength > 0.001) {
        const dx = mx - x;
        const dy = my - y;
        const dz = mz - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 49) {
          const d = Math.sqrt(d2) + 0.001;
          const infl = Math.exp(-d2 / 7.2) * strength;
          const pull = (d - 1.15) * 0.72 * infl;
          const swirl = 2.0 * infl;
          ax += (dx / d) * pull - (dz / d) * swirl;
          az += (dz / d) * pull + (dx / d) * swirl;
          ay += (dy / d) * pull * 0.55 + 0.16 * infl;
        }
      }

      let vx = vel[i3] * 0.985 + ax * dt;
      let vy = vel[i3 + 1] * 0.985 + ay * dt;
      let vz = vel[i3 + 2] * 0.985 + az * dt;
      const speed2 = vx * vx + vy * vy + vz * vz;
      if (speed2 > 20) {
        const s = Math.sqrt(20 / speed2);
        vx *= s;
        vy *= s;
        vz *= s;
      }
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;

      x += vx * dt;
      y += vy * dt;
      z += vz * dt;

      if (y > 6.2) {
        y = -3.8;
        x = rand(-7.6, 7.6);
        z = rand(-5.2, 4.2);
      }
      if (x > 8.2) x = -8.2;
      else if (x < -8.2) x = 8.2;
      if (z > 4.8) z = -5.2;
      else if (z < -5.2) z = 4.8;

      pos[i3] = x;
      pos[i3 + 1] = y;
      pos[i3 + 2] = z;
    }

    this.ambientPoints.geometry.attributes.position.needsUpdate = true;
  }

  /* --------------------- cake forming particles ------------------ */

  _buildFormingParticles() {
    const count = this.isMobile ? 3200 : 6200;
    const starts = new Float32Array(count * 3);
    const targets = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    const delays = new Float32Array(count);
    const positions = new Float32Array(count * 3); // dummy, real positions live in attributes

    const rng = this.rng;
    const palette = [
      [1.0, 0.76, 0.38],
      [1.0, 0.62, 0.24],
      [1.0, 0.88, 0.62],
      [0.95, 0.5, 0.15],
    ];

    for (let i = 0; i < count; i++) {
      // Start far out in a loose cloud around the cake.
      const theta = rng() * TAU;
      const phi = Math.acos(2 * rng() - 1);
      const rad = 4.2 + Math.pow(rng(), 0.7) * 6.5;
      starts[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
      starts[i * 3 + 1] = Math.cos(phi) * rad * 0.65 + 0.6;
      starts[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad * 0.85;

      // Target: a point on the silhouette / surfaces of the cake.
      const region = rng();
      let a = rng() * TAU;
      let tx;
      let ty;
      let tz;
      if (region < 0.1) {
        // stand
        const r = rng() < 0.7 ? 1.72 + rng() * 0.28 : rng() * 2.0;
        tx = Math.cos(a) * r;
        ty = -2.1 + rng() * 0.25;
        tz = Math.sin(a) * r;
      } else if (region < 0.48) {
        // dark tier
        if (rng() < 0.76) {
          tx = Math.cos(a) * 1.66;
          ty = -1.82 + rng() * 1.1;
          tz = Math.sin(a) * 1.66;
        } else {
          const r = Math.sqrt(rng()) * 1.64;
          tx = Math.cos(a) * r;
          ty = -0.7;
          tz = Math.sin(a) * r;
        }
      } else if (region < 0.9) {
        // ivory tier
        if (rng() < 0.7) {
          tx = Math.cos(a) * 1.09;
          ty = -0.68 + rng() * 0.93;
          tz = Math.sin(a) * 1.09;
        } else {
          const r = Math.sqrt(rng()) * 1.07;
          tx = Math.cos(a) * r;
          ty = TOP_Y;
          tz = Math.sin(a) * r;
        }
      } else {
        // candle zone
        const r = 0.25 + rng() * 0.5;
        tx = Math.cos(a) * r;
        ty = 0.32 + rng() * 0.9;
        tz = Math.sin(a) * r * 0.7 + 0.15;
      }

      targets[i * 3] = tx;
      targets[i * 3 + 1] = ty;
      targets[i * 3 + 2] = tz;

      sizes[i] = 0.034 + Math.pow(rng(), 1.8) * 0.056;
      seeds[i] = rng();
      delays[i] = rng() * 0.42;
      const c = palette[Math.floor(rng() * palette.length)];
      const boost = 0.75 + rng() * 0.45;
      colors[i * 3] = c[0] * boost;
      colors[i * 3 + 1] = c[1] * boost;
      colors[i * 3 + 2] = c[2] * boost;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aStart', new THREE.BufferAttribute(starts, 3));
    geometry.setAttribute('aTarget', new THREE.BufferAttribute(targets, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aDelay', new THREE.BufferAttribute(delays, 1));

    this.formingUniforms = {
      uPixelRatio: { value: this.pixelRatio },
      uSizeScale: { value: 520 },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uMouse: { value: new THREE.Vector3(0, 0, 0) },
      uMouseStrength: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.formingUniforms,
      vertexShader: formingVertex,
      fragmentShader: softParticleFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.formingPoints = new THREE.Points(geometry, material);
    this.formingPoints.frustumCulled = false;
    this.formingPoints.renderOrder = 6;
    this.formingPoints.visible = false;
    this.group.add(this.formingPoints);
  }

  /* -------------------------- smoke ---------------------------- */

  _buildSmoke() {
    const smokeMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uSizeScale: { value: 460 },
      },
      vertexShader: smokeVertex,
      fragmentShader: smokeFragment,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });
    this.smokePool = new ParticlePool({ max: 460, material: smokeMat });
    this.smokeUniforms = smokeMat.uniforms;
    this.group.add(this.smokePool.points);

    const sparkMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uSizeScale: { value: 400 },
      },
      vertexShader: ambientVertex,
      fragmentShader: sparkFragment,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    // The ambient vertex shader expects time/opacity attributes; embers use their own simpler vertex path.
    sparkMat.vertexShader = /* glsl */ `
      uniform float uPixelRatio;
      uniform float uSizeScale;
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPixelRatio * uSizeScale / max(1.0, -mv.z), 1.0, 26.0);
        vColor = aColor;
        vAlpha = aAlpha;
      }
    `;
    this.sparkPool = new ParticlePool({ max: 220, material: sparkMat });
    this.sparkUniforms = sparkMat.uniforms;
    this.group.add(this.sparkPool.points);
  }

  _spawnSmoke(origin) {
    const count = this.isMobile ? 13 : 20;
    for (let i = 0; i < count; i++) {
      this.smokePool.spawn({
        x: origin.x + rand(-0.015, 0.015),
        y: origin.y + rand(0.0, 0.03),
        z: origin.z + rand(-0.015, 0.015),
        vx: rand(-0.025, 0.025),
        vy: rand(0.2, 0.56),
        vz: rand(-0.025, 0.025),
        age: -rand(0.0, 0.7),
        life: rand(2.8, 4.6),
        size: rand(0.2, 0.38),
        seed: Math.random(),
      });
    }
    const sparkCount = this.isMobile ? 10 : 18;
    for (let i = 0; i < sparkCount; i++) {
      this.sparkPool.spawn({
        x: origin.x + rand(-0.03, 0.03),
        y: origin.y + rand(-0.01, 0.04),
        z: origin.z + rand(-0.03, 0.03),
        vx: rand(-0.28, 0.28),
        vy: rand(0.25, 0.8),
        vz: rand(-0.28, 0.28),
        age: -rand(0.0, 0.55),
        life: rand(1.3, 3.1),
        size: rand(0.025, 0.06),
        seed: Math.random(),
      });
    }
  }

  _updateSmoke(dt, time) {
    // ---- smoke ----
    const sp = this.smokePool;
    sp.beginFrame();
    const smokeItems = sp.items;
    let w = 0;
    for (let i = 0; i < smokeItems.length; i++) {
      const p = smokeItems[i];
      p.age += dt;
      if (p.age < 0) {
        smokeItems[w++] = p;
        continue;
      }
      if (p.age >= p.life) continue;

      const u = p.age / p.life;
      p.vx += (Math.sin(p.y * 3.0 + time * 1.3 + p.seed * 6.0) * 0.32 + Math.sin(p.z * 2.6 + time * 0.9) * 0.08) * dt;
      p.vz += Math.cos(p.y * 2.8 + time * 1.1 + p.seed * 4.0) * 0.28 * dt;
      p.vy += (0.05 + 0.05 * Math.sin(time * 0.7 + p.seed * 10.0)) * dt;
      p.vx *= 0.986;
      p.vy *= 0.993;
      p.vz *= 0.986;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const alpha = smoothstep(0, 0.08, u) * Math.pow(1 - u, 1.7) * 0.2 * this.smokeOpacity;
      const goldMix = smoothstep(0.32, 0.95, u);
      const r = lerp(0.4, 0.98, goldMix);
      const g = lerp(0.32, 0.63, goldMix);
      const b = lerp(0.26, 0.28, goldMix);
      const size = p.size * (1 + 2.8 * u);
      sp.push(p.x, p.y, p.z, size, alpha, r, g, b, p.seed);
      smokeItems[w++] = p;
    }
    smokeItems.length = w;
    sp.endFrame();

    // ---- embers ----
    const ep = this.sparkPool;
    ep.beginFrame();
    const sparkItems = ep.items;
    w = 0;
    for (let i = 0; i < sparkItems.length; i++) {
      const p = sparkItems[i];
      p.age += dt;
      if (p.age < 0) {
        sparkItems[w++] = p;
        continue;
      }
      if (p.age >= p.life) continue;
      const u = p.age / p.life;
      p.vx += (Math.sin(p.y * 3.6 + time * 1.6 + p.seed * 11.0) * 0.14 - p.x * 0.04) * dt;
      p.vz += Math.cos(p.x * 3.2 + time * 1.3 + p.seed * 7.0) * 0.14 * dt;
      p.vy += (-0.03 + 0.12 * Math.exp(-u * 4.0)) * dt;
      p.vx *= 0.988;
      p.vy *= 0.992;
      p.vz *= 0.988;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const twinkle = 0.55 + 0.45 * Math.sin(time * 13.0 + p.seed * 30.0);
      const alpha = smoothstep(0, 0.1, u) * Math.pow(1 - u, 1.15) * (0.35 + 0.65 * twinkle) * 0.95;
      const size = p.size * (1 - 0.45 * u);
      ep.push(p.x, p.y, p.z, size, alpha, 1.0, 0.66, 0.28, p.seed);
      sparkItems[w++] = p;
    }
    sparkItems.length = w;
    ep.endFrame();
  }

  /* ------------------------- public API ------------------------- */

  startWish() {
    this.state = 'wish';
    this.wishTime = 0;
    this.baseDimTarget = 1;
    this.cakeFade = 0;
    this.cakeFadeTarget = 0;
    this.reveal = -1;
    this.ambientOpacityTarget = 0.85;
    this.formingPoints.visible = true;
  }

  setBlowStrength(strength) {
    this.blowStrength = clamp(strength, 0, 1);
  }

  extinguishAll() {
    if (this.state === 'out' || this.state === 'extinguishing') return;
    this.state = 'extinguishing';
    const now = this.wishTime;
    this.candles.forEach((c, i) => {
      if (!c.extinguished) c.extinguishAt = now + i * 0.12;
    });
  }

  areAllOut() {
    return this.candles.every((c) => c.extinguished && c.flame < 0.02);
  }

  dimForInterlude() {
    this.baseDimTarget = 0;
    this.cakeFadeTarget = 1;
    this.ambientOpacityTarget = 0.16;
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  setAmbientOpacityTarget(value) {
    this.ambientOpacityTarget = value;
  }

  setPixelRatio(pr) {
    this.pixelRatio = pr;
    this.ambientUniforms.uPixelRatio.value = pr;
    this.formingUniforms.uPixelRatio.value = pr;
    this.smokeUniforms.uPixelRatio.value = pr;
    this.sparkUniforms.uPixelRatio.value = pr;
  }

  update(dt, time, { camera, pointerWorld, pointerStrength }) {
    const wishTime = this.wishTime;
    this.baseDim = damp(this.baseDim, this.baseDimTarget, 3.0, dt);
    this.cakeFade = damp(this.cakeFade, this.cakeFadeTarget, 3.4, dt);
    this.ambientOpacity = damp(this.ambientOpacity, this.ambientOpacityTarget, 2.5, dt);

    // ---- timeline-driven lighting of candles ----
    if (this.state === 'wish') {
      this.wishTime += dt;
      for (const c of this.candles) {
        if (!c.lit && this.wishTime >= c.litAt) {
          c.lit = true;
          c.litAge = 0;
          if (this.callbacks.onCandleLit) this.callbacks.onCandleLit(c.index);
        }
      }
    } else if (this.state === 'extinguishing') {
      this.wishTime += dt;
      for (const c of this.candles) {
        if (!c.extinguished && this.wishTime >= c.extinguishAt) {
          c.extinguished = true;
          c.extinguishAge = 0;
          const worldOrigin = c.localWickTip.clone().add(c.group.position);
          this._spawnSmoke(worldOrigin);
          if (this.callbacks.onCandleOut) this.callbacks.onCandleOut(c.index);
        }
      }
      if (this.areAllOut()) {
        this.state = 'out';
      }
    } else {
      // Keep smoke moving even after everything is out.
      if (this.state === 'out') this.wishTime += dt;
    }

    // ---- cake reveal & particle convergence ----
    if (this.state === 'wish' || this.state === 'extinguishing' || this.state === 'out') {
      const reveal = smoothstep(1.7, 5.9, wishTime) * (1 - this.cakeFade);
      this.setReveal(reveal);
      if (this.starHalo) {
        const haloBase = this.reveal > 0.002 ? this.reveal : 0;
        this.starHalo.material.opacity = haloBase * (0.12 + 0.04 * Math.sin(time * 1.7));
        this.starHalo.scale.setScalar(0.82 + 0.08 * Math.sin(time * 1.2));
      }

      const progress = clamp(wishTime / 5.3, 0, 1);
      this.formingUniforms.uProgress.value = progress;
      this.formingUniforms.uTime.value = time;
      this.formingUniforms.uMouse.value.copy(pointerWorld);
      this.formingUniforms.uMouseStrength.value = pointerStrength;
      const fadeOut = 1 - smoothstep(4.9, 6.35, wishTime);
      const fadeIn = smoothstep(0.0, 0.7, wishTime);
      this.formingUniforms.uOpacity.value = fadeOut * fadeIn;
      this.formingPoints.visible = wishTime < 6.4 && fadeOut > 0.002;
    }

    // ---- flames ----
    for (const c of this.candles) {
      const ext = c.extinguished;
      if (ext) {
        c.extinguishAge += dt;
        c.flame = damp(c.flame, 0, 9.5, dt);
        if (c.flame < 0.004) c.flame = 0;
      } else if (c.lit) {
        c.litAge += dt;
        c.flame = damp(c.flame, 1, 6.0, dt);
      }

      const pop = !ext && c.lit ? 1 + 0.32 * Math.sin(clamp(c.litAge / 0.55) * Math.PI) : 1;
      const flicker =
        0.84 +
        0.10 * Math.sin(time * 10.7 + c.seed) +
        0.05 * Math.sin(time * 21.3 + c.seed * 2.1) +
        0.03 * Math.sin(time * 4.1 + c.seed * 0.7);

      const f = c.flame;
      const visible = f > 0.012;

      // Billboard the flame toward the camera so the shader's bend stays screen-space.
      if (visible) {
        c.flameMesh.visible = true;
        c.flameMesh.position.copy(c.group.position).add(c.localWickTip);
        c.flameMesh.quaternion.copy(camera.quaternion);
        const sx = c.flameScale * (0.72 + 0.28 * f) * (1 - 0.12 * this.blowStrength) * (0.94 + 0.06 * flicker);
        const sy = c.flameScale * (0.5 + 0.5 * f) * pop * (1 - 0.10 * this.blowStrength);
        c.flameMesh.scale.set(sx, sy, 1);
        c.flameMat.uniforms.uTime.value = time;
        c.flameMat.uniforms.uBend.value = this.blowStrength * (1.15 + 0.12 * Math.sin(time * 14.0 + c.seed));
        c.flameMat.uniforms.uIntensity.value = f * (0.86 + 0.14 * flicker) * pop;
      } else {
        c.flameMesh.visible = false;
      }

      c.halo.visible = visible;
      if (visible) {
        c.halo.position.copy(c.group.position).add(c.localHaloPos);
        c.halo.material.opacity = 0.25 * f * flicker * pop;
        const hs = c.flameScale * (0.42 + 0.24 * f) * (0.92 + 0.08 * flicker) * (1 + 0.28 * this.blowStrength);
        c.halo.scale.set(hs, hs, 1);
      }

      c.light.visible = true;
      c.light.position.copy(c.group.position).add(c.localLightPos);
      c.light.intensity = visible ? 2.0 * c.lightScale * f * flicker * pop : 0;

      // Ember at the wick: bright while burning, then a fading orange afterglow.
      let emberAlpha = 0;
      if (ext) emberAlpha = Math.exp(-c.extinguishAge * 2.1) * 0.95;
      else if (c.lit) emberAlpha = 0.8 * f;
      c.ember.visible = emberAlpha > 0.012;
      if (c.ember.visible) {
        c.ember.position.copy(c.group.position).add(c.localWickTip);
        c.emberMat.opacity = emberAlpha;
        const es = (0.8 + 0.4 * emberAlpha) * c.flameScale;
        c.ember.scale.setScalar(es);
      }
    }

    // ---- base lights dim after the candles go out ----
    this.hemi.intensity = this.baseLightValues.hemi * this.baseDim;
    this.keyLight.intensity = this.baseLightValues.key * this.baseDim;
    this.rimLight.intensity = this.baseLightValues.rim * this.baseDim;
    this.rimLight2.intensity = this.baseLightValues.rim2 * this.baseDim;
    this.fillLight.intensity = this.baseLightValues.fill * this.baseDim;

    // ---- particles ----
    this.ambientUniforms.uTime.value = time;
    this.ambientUniforms.uOpacity.value = this.ambientOpacity;
    this._updateAmbient(dt, time, pointerWorld, this.state === 'idle' ? 0 : pointerStrength);

    // ---- floor glow ----
    this.floorUniforms.uTime.value = time;
    this.floorUniforms.uOpacity.value = 0.42 * this.baseDim;

    // ---- floating star ----
    if (this.star) {
      this.star.position.y = 2.08 + Math.sin(time * 0.9) * 0.055;
      this.star.rotation.y = time * 0.45;
      this.star.rotation.z = 0.12 + Math.sin(time * 0.7) * 0.08;
    }

    // ---- smoke ----
    this._updateSmoke(dt, time);
  }
}
