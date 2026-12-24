import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const FilmShader = {
  name: 'CinematicFilmShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uFade: { value: 1 },
    uGrain: { value: 0.02 },
    uVignette: { value: 1.0 },
    uWarmth: { value: 0.55 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uFade;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uWarmth;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;

      // Warm cinematic grade: amber in the shadows, cream in the highlights.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.034, 0.014, 0.004);
      vec3 highlightTint = vec3(1.0, 0.975, 0.93);
      col += shadowTint * (1.0 - smoothstep(0.0, 0.35, luma)) * uWarmth * 0.5;
      col *= mix(vec3(1.0), highlightTint, smoothstep(0.35, 1.2, luma) * uWarmth);

      // Gentle filmic contrast.
      col = max(col, vec3(0.0));
      col = pow(col, vec3(0.98));

      // Vignette keeps the eye in the centre of the frame.
      vec2 q = vUv - 0.5;
      q.x *= 0.92;
      float vig = smoothstep(0.94, 0.2, length(q));
      col *= mix(1.0, 0.2 + 0.8 * vig, uVignette);

      // Fine grain, alive every frame.
      float grain = hash12(gl_FragCoord.xy + fract(uTime) * 713.0) - 0.5;
      col += grain * uGrain * (0.35 + 0.65 * (1.0 - smoothstep(0.0, 0.5, luma)));

      col *= 1.0 - clamp(uFade, 0.0, 1.0);
      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
};

export class PostFX {
  constructor(renderer, scene, camera, { samples = 0 } = {}) {
    this.renderer = renderer;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples,
    });

    this.composer = new EffectComposer(renderer, target);
    this.renderPass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.6, 0.62, 0.78);
    this.filmPass = new ShaderPass(FilmShader);
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.filmPass);
    this.composer.addPass(this.outputPass);

    this.filmPass.uniforms.uFade.value = 1;
    this._targetBloom = 0.85;
  }

  setSize(width, height, pixelRatio) {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  setBloom(strength) {
    this._targetBloom = strength;
    this.bloomPass.strength = strength;
  }

  render(time) {
    this.filmPass.uniforms.uTime.value = time;
    this.composer.render();
  }
}
