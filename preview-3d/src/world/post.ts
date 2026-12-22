import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SUN_DIR } from './common';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSun: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uFlash: { value: new THREE.Vector4() },
    uDesat: { value: 0 },
    uExposure: { value: 1.12 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec3 uSun; uniform float uTime, uSpeed, uDesat, uExposure, uAspect; uniform vec4 uFlash;
    vec3 filmic(vec3 x) {
      x = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * x;
      vec3 a = x * (x + 0.0245786) - 0.000090537; vec3 b = x * (0.983729 * x + 0.4329510) + 0.238081;
      x = a / b;
      return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * x, 0.0, 1.0);
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (uSpeed > 0.01) {
        float edge = smoothstep(0.18, 0.75, length(c));
        for (int i = 1; i < 6; i++) col += texture2D(tDiffuse, vUv - c * edge * uSpeed * 0.028 * float(i)).rgb;
        col /= 6.0;
      }
      if (uSun.z > 0.0) {
        vec2 stepv = (uSun.xy - vUv) / 14.0;
        float j = hash(gl_FragCoord.xy) * 0.9;
        vec3 shaft = vec3(0.0); float w = 1.0;
        for (int i = 0; i < 12; i++) {
          vec3 s = texture2D(tDiffuse, clamp(vUv + stepv * (float(i) + j), 0.0, 1.0)).rgb;
          shaft += max(s - 0.95, 0.0) * w; w *= 0.93;
        }
        vec2 q = (uSun.xy - vUv) * vec2(uAspect, 1.0);
        col += min(shaft, vec3(14.0)) * 0.032 * uSun.z * exp(-dot(q, q) * 1.1);
      }
      col += uFlash.rgb * uFlash.a;
      col = filmic(col * uExposure);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * mix(vec3(0.90, 0.99, 1.12), vec3(1.05, 1.0, 0.93), smoothstep(0.05, 0.6, l)), 0.75);
      col = mix(vec3(l), col, 1.1 - uDesat);
      col *= 1.0 - 0.42 * smoothstep(0.32, 0.88, length(c * vec2(1.0, 0.92)));
      col = pow(col, vec3(1.0 / 2.2));
      col += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.02;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class PostStack {
  readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private flash = 0;
  private readonly flashColor = new THREE.Color();
  speed = 0;
  desat = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera, samples: number) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.55, 1.0);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  setSize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    this.grade.uniforms.uAspect.value = w / h;
  }

  pulse(color: THREE.ColorRepresentation, amount: number): void {
    this.flashColor.set(color);
    this.flash = amount;
  }

  render(time: number, dt: number): void {
    this.flash *= Math.exp(-9 * dt);
    const u = this.grade.uniforms;
    const sun = SUN_DIR.clone().multiplyScalar(1000).add(this.camera.position).project(this.camera);
    const off = Math.max(Math.abs(sun.x), Math.abs(sun.y));
    u.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, sun.z < 1 ? THREE.MathUtils.clamp(1.6 - off, 0, 1) : 0);
    u.uTime.value = time;
    u.uSpeed.value = this.speed;
    u.uDesat.value = this.desat;
    u.uFlash.value.set(this.flashColor.r, this.flashColor.g, this.flashColor.b, this.flash);
    this.composer.render(dt);
  }
}
