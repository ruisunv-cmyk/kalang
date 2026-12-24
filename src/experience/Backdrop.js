import * as THREE from 'three';
import { GLSL_SIMPLEX_3D } from './utils.js';

/**
 * Builds a tiny warm studio environment so gold and lacquer materials have
 * something beautiful to reflect without loading an HDRI.
 */
export function createStudioEnvironment(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#050302');
  bg.addColorStop(0.45, '#1b0d05');
  bg.addColorStop(0.62, '#2a1609');
  bg.addColorStop(1, '#040201');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  const blob = (x, y, r, stops) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [offset, color] of stops) g.addColorStop(offset, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
  };

  // Big softbox on the left, a hotter strip light on the right, and two small rim lights.
  blob(125, 105, 130, [
    [0, 'rgba(255, 214, 158, 0.95)'],
    [0.25, 'rgba(255, 160, 76, 0.55)'],
    [1, 'rgba(255, 120, 30, 0)'],
  ]);
  blob(380, 75, 95, [
    [0, 'rgba(255, 240, 214, 1)'],
    [0.2, 'rgba(255, 174, 92, 0.7)'],
    [1, 'rgba(255, 120, 30, 0)'],
  ]);
  blob(255, 170, 60, [
    [0, 'rgba(255, 140, 50, 0.7)'],
    [1, 'rgba(255, 90, 20, 0)'],
  ]);
  blob(460, 190, 80, [
    [0, 'rgba(255, 110, 40, 0.55)'],
    [1, 'rgba(255, 80, 10, 0)'],
  ]);

  // A thin warm horizon streak adds a long highlight to metal.
  const streak = ctx.createLinearGradient(0, 128, 0, 150);
  streak.addColorStop(0, 'rgba(255, 180, 90, 0)');
  streak.addColorStop(0.5, 'rgba(255, 190, 110, 0.35)');
  streak.addColorStop(1, 'rgba(255, 180, 90, 0)');
  ctx.fillStyle = streak;
  ctx.fillRect(0, 128, 512, 22);

  const source = new THREE.CanvasTexture(canvas);
  source.mapping = THREE.EquirectangularReflectionMapping;
  source.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(source).texture;
  source.dispose();
  pmrem.dispose();

  return envMap;
}

/**
 * A camera-locked dome with a very dark, breathing amber nebula. It keeps the
 * entire piece feeling like one continuous golden world across all scenes.
 */
export class Backdrop {
  constructor() {
    this.group = new THREE.Group();
    this.group.renderOrder = -100;

    this.uniforms = {
      uTime: { value: 0 },
      uGlow: { value: 0.65 },
      uWarmth: { value: 0.8 },
      uMode: { value: 0 },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      side: THREE.BackSide,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlow;
        uniform float uWarmth;
        uniform float uMode;
        varying vec3 vDir;
        ${GLSL_SIMPLEX_3D}

        void main() {
          vec3 dir = normalize(vDir);
          float y = dir.y;

          // Deep charcoal base with a touch of warm brown near the horizon.
          vec3 base = mix(vec3(0.0025, 0.0018, 0.0012), vec3(0.006, 0.003, 0.0015), smoothstep(-0.7, 0.8, y));

          // The glow sits behind the subject, centered on the camera's view axis.
          vec2 c = dir.xy;
          c.y += 0.015;
          float r = length(c);
          float halo = exp(-r * r * 6.4);
          float core = exp(-r * r * 22.0);

          float n1 = fbm3(vec3(dir.xy * 2.4, uTime * 0.018));
          float n2 = fbm3(vec3(dir.xy * 5.2 + 3.7, uTime * 0.012 + 8.0));
          float nebula = smoothstep(-0.25, 0.75, n1) * 0.7 + smoothstep(0.05, 0.8, n2) * 0.3;

          vec3 amber = mix(vec3(0.072, 0.03, 0.009), vec3(0.12, 0.055, 0.016), uMode);
          vec3 col = base;
          col += amber * halo * (0.34 + 0.46 * nebula) * uWarmth;
          col += vec3(0.16, 0.075, 0.022) * core * (0.2 + 0.14 * nebula) * uWarmth;
          col += vec3(0.02, 0.008, 0.002) * smoothstep(0.05, -0.85, y) * uWarmth;

          // Faint vignette baked into the dome.
          col *= 1.0 - 0.34 * smoothstep(0.4, 1.0, r);

          gl_FragColor = vec4(col * uGlow, 1.0);
        }
      `,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 32), material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
  }

  update(time, camera) {
    this.uniforms.uTime.value = time;
    // Lock the dome to the camera so the gradient never slides off-axis.
    this.group.position.copy(camera.position);
  }

  setMood({ glow, warmth, mode }) {
    if (glow !== undefined) this.uniforms.uGlow.value = glow;
    if (warmth !== undefined) this.uniforms.uWarmth.value = warmth;
    if (mode !== undefined) this.uniforms.uMode.value = mode;
  }
}
