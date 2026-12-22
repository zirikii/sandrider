import * as THREE from 'three';
import type { DuneField } from '../sim/dunes';
import { Rng } from '../sim/rng';
import { FOG_COLOR, SUN_DIR } from './common';
import type { TextureSet } from './common';

const STRIDE = 16;
const enum F { X, Y, Z, VX, VY, VZ, AGE, LIFE, SIZE, GROW, ROT, SPIN, ALPHA, R, G, B }

interface PoolOptions {
  max: number;
  map: THREE.Texture | null;
  atlas: boolean;
  additive: boolean;
  /** Stretch along screen-space velocity (grains, sparks). */
  streak: number;
  gravity: number;
  drag: number;
}

/** CPU-simulated, GPU-instanced billboards. */
export class SpritePool {
  readonly mesh: THREE.Mesh;
  private readonly data: Float32Array;
  private count = 0;
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aVel: THREE.InstancedBufferAttribute;
  private readonly aLook: THREE.InstancedBufferAttribute;
  private readonly aCol: THREE.InstancedBufferAttribute;
  private readonly geo: THREE.InstancedBufferGeometry;

  constructor(private readonly o: PoolOptions) {
    this.data = new Float32Array(o.max * STRIDE);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(o.max * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a;
    };
    this.aPos = attr('iPos', 4);
    this.aVel = attr('iVel', 4);
    this.aLook = attr('iLook', 4);
    this.aCol = attr('iCol', 4);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { tMap: { value: o.map }, uFog: { value: FOG_COLOR }, uStreak: { value: o.streak } },
      defines: { ...(o.map ? { USE_SPRITE: 1 } : {}), ...(o.atlas ? { ATLAS: 1 } : {}), ...(o.additive ? { ADDITIVE: 1 } : {}) },
      vertexShader: /* glsl */ `
        attribute vec4 iPos; attribute vec4 iVel; attribute vec4 iLook; attribute vec4 iCol;
        uniform float uStreak; varying vec2 vUv; varying vec4 vCol; varying float vDist; varying vec3 vRay;
        void main() {
          vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
          vec2 q = position.xy;
          float c = cos(iLook.x), s = sin(iLook.x);
          if (uStreak > 0.0) {
            vec2 sv = (viewMatrix * vec4(iVel.xyz, 0.0)).xy;
            float sp = length(sv);
            vec2 dir = sp > 0.001 ? sv / sp : vec2(1.0, 0.0);
            q = dir * q.x * (1.0 + sp * uStreak) + vec2(-dir.y, dir.x) * q.y;
          } else q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          mv.xy += q * iPos.w;
          vUv = position.xy * 0.5 + 0.5;
          #ifdef ATLAS
            vUv = (vUv + vec2(mod(iLook.y, 2.0), floor(iLook.y * 0.5))) * 0.5;
          #endif
          vCol = iCol; vDist = -mv.z; vRay = iPos.xyz - cameraPosition;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap; uniform vec3 uFog; varying vec2 vUv; varying vec4 vCol; varying float vDist; varying vec3 vRay;
        void main() {
          #ifdef USE_SPRITE
            vec4 t = texture2D(tMap, vUv);
          #else
            float r = length(vUv * 2.0 - 1.0);
            vec4 t = vec4(vec3(1.0), smoothstep(1.0, 0.25, r));
          #endif
          vec3 col = vCol.rgb * t.rgb;
          float a = vCol.a * t.a;
          #ifdef ADDITIVE
            gl_FragColor = vec4(col, a);
          #else
            float toward = pow(max(dot(normalize(vRay), vec3(${SUN_DIR.toArray().map((n) => n.toFixed(4)).join(',')})), 0.0), 3.0);
            col += vCol.rgb * vec3(1.25, 0.72, 0.36) * toward * (1.0 - a * 0.7) * 1.5;
            col = mix(col, uFog, 1.0 - exp(-vDist * 0.0032));
            gl_FragColor = vec4(col, a);
          #endif
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = o.additive ? 12 : 10;
  }

  clear(): void {
    this.count = 0;
  }

  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, size: number, grow: number, alpha: number, r: number, g: number, b: number, rot = 0, spin = 0,
  ): void {
    if (this.count >= this.o.max) return;
    this.data.set([x, y, z, vx, vy, vz, 0, life, size, grow, rot, spin, alpha, r, g, b], this.count * STRIDE);
    this.count++;
  }

  update(dt: number, dunes: DuneField): void {
    const d = this.data;
    const { gravity, drag, streak } = this.o;
    const damp = Math.exp(-drag * dt);
    for (let i = 0; i < this.count; ) {
      const k = i * STRIDE;
      d[k + F.AGE] += dt;
      const sunk = streak > 0 && d[k + F.VY] < 0 && d[k + F.Z] > -60 && d[k + F.Y] < dunes.height3(d[k], d[k + F.Z]) - 0.1;
      if (d[k + F.AGE] >= d[k + F.LIFE] || sunk) {
        this.count--;
        d.copyWithin(k, this.count * STRIDE, (this.count + 1) * STRIDE);
        continue;
      }
      d[k + F.VX] *= damp;
      d[k + F.VY] = (d[k + F.VY] - gravity * dt) * damp;
      d[k + F.VZ] *= damp;
      d[k] += d[k + F.VX] * dt;
      d[k + F.Y] += d[k + F.VY] * dt;
      d[k + F.Z] += d[k + F.VZ] * dt;
      d[k + F.SIZE] += d[k + F.GROW] * dt;
      d[k + F.GROW] *= Math.exp(-1.4 * dt);
      d[k + F.ROT] += d[k + F.SPIN] * dt;
      i++;
    }
    for (let i = 0; i < this.count; i++) {
      const k = i * STRIDE;
      const u = d[k + F.AGE] / d[k + F.LIFE];
      const fade = Math.min(1, u * 9) * Math.pow(1 - u, 1.3);
      this.aPos.setXYZW(i, d[k], d[k + 1], d[k + 2], d[k + F.SIZE]);
      this.aVel.setXYZW(i, d[k + F.VX], d[k + F.VY], d[k + F.VZ], 0);
      this.aLook.setXYZW(i, d[k + F.ROT], i % 4, u, 0);
      this.aCol.setXYZW(i, d[k + F.R], d[k + F.G], d[k + F.B], d[k + F.ALPHA] * fade);
    }
    for (const a of [this.aPos, this.aVel, this.aLook, this.aCol]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
    this.geo.instanceCount = this.count;
  }
}

/** Every loose-sand, spark and mist effect in the game. */
export class Effects {
  readonly group = new THREE.Group();
  readonly dust: SpritePool;
  readonly grains: SpritePool;
  readonly sparks: SpritePool;
  readonly glow: SpritePool;
  private readonly rng = new Rng(90210);
  private carry = { wake: 0, drift: 0, shed: 0, dig: 0 };

  constructor(tex: TextureSet) {
    this.dust = new SpritePool({ max: 1400, map: tex.plume_atlas, atlas: true, additive: false, streak: 0, gravity: 3.2, drag: 1.5 });
    this.grains = new SpritePool({ max: 4500, map: null, atlas: false, additive: false, streak: 0.045, gravity: 26, drag: 0.35 });
    this.sparks = new SpritePool({ max: 700, map: null, atlas: false, additive: true, streak: 0.06, gravity: 22, drag: 0.6 });
    this.glow = new SpritePool({ max: 700, map: tex.lumen_sprite, atlas: false, additive: true, streak: 0, gravity: -1.5, drag: 1.8 });
    this.group.add(this.dust.mesh, this.grains.mesh, this.sparks.mesh, this.glow.mesh);
  }

  clear(): void {
    for (const p of [this.dust, this.grains, this.sparks, this.glow]) p.clear();
  }

  private r(a: number, b: number): number {
    return this.rng.range(a, b);
  }

  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, alpha: number, tone = 1): void {
    const t = tone * this.r(0.85, 1.12);
    this.dust.spawn(x, y, z, vx, vy, vz, life, size, grow, alpha, 0.46 * t, 0.235 * t, 0.105 * t, this.r(0, 6.3), this.r(-0.7, 0.7));
  }

  grain(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const t = this.r(0.5, 1.3);
    this.grains.spawn(x, y, z, vx, vy, vz, life, this.r(0.045, 0.14), 0, 0.9, 0.62 * t, 0.33 * t, 0.15 * t);
  }

  breach(x: number, y: number, slope: number, speed: number, vx: number): void {
    const p = Math.min(1.6, speed / 24);
    const nx = -slope * 0.5;
    for (let i = 0; i < 135 * p; i++) {
      const a = this.r(0, Math.PI * 2);
      const out = Math.sqrt(this.rng.next());
      const up = speed * this.r(0.18, 0.95) * (1.1 - out * 0.55);
      this.puff(
        x + Math.cos(a) * out * 2.6, y + this.r(-0.8, 1.2), Math.sin(a) * out * 2.6,
        vx * this.r(0.12, 0.5) + Math.cos(a) * out * 11 * p + nx * up, up, Math.sin(a) * out * 9 * p,
        this.r(1.1, 2.9), this.r(1.0, 2.5), this.r(3.2, 7.5), this.r(0.5, 0.95),
      );
    }
    for (let i = 0; i < 900 * p; i++) {
      const a = this.r(0, Math.PI * 2);
      const out = Math.sqrt(this.rng.next());
      this.grain(
        x + Math.cos(a) * 2, y + this.r(0, 1), Math.sin(a) * 2,
        vx * this.r(0.15, 0.85) + Math.cos(a) * out * 14, speed * this.r(0.25, 1.25), Math.sin(a) * out * 12, this.r(1, 2.6),
      );
    }
  }

  dive(x: number, y: number, speed: number, vx: number, clean: boolean): void {
    const p = Math.min(1.4, speed / 40);
    for (let i = 0; i < 70 * p; i++) {
      const back = this.r(-1, 0.6);
      this.puff(
        x + this.r(-2, 1), y + this.r(-0.4, 0.8), this.r(-2.6, 2.8),
        vx * (0.15 + back * 0.25), this.r(3, 15) * p, this.r(-6, 7), this.r(0.8, 1.8), this.r(0.6, 1.4), this.r(2, 4.6), this.r(0.4, 0.75),
      );
    }
    for (let i = 0; i < 330 * p; i++) {
      this.grain(x + this.r(-2, 1), y + 0.4, this.r(-2, 2.4), vx * this.r(-0.2, 0.7), this.r(5, 25) * p, this.r(-10, 10), this.r(0.7, 1.9));
    }
    if (!clean) return;
    for (let i = 0; i < 60; i++) {
      this.sparks.spawn(x, y + 0.5, this.r(-1.5, 2.2), vx * this.r(-0.1, 0.9), this.r(4, 20), this.r(-8, 8), this.r(0.4, 1), this.r(0.05, 0.11), 0, 1, 1.6, 1.0, 0.35);
    }
  }

  impact(x: number, y: number, vx: number, vy: number): void {
    for (let i = 0; i < 210; i++) {
      const a = this.r(0, Math.PI * 2);
      const s = this.r(6, 38);
      const warm = this.rng.next();
      this.sparks.spawn(x, y, this.r(-1, 2), Math.cos(a) * s - vx * 0.2, Math.sin(a) * s * 0.8 + 6, this.r(-14, 16), this.r(0.25, 0.9), this.r(0.06, 0.17), 0, 1, 3, 1.1 + warm, 0.25 + warm * 0.4);
    }
    for (let i = 0; i < 55; i++) {
      const a = this.r(0, Math.PI * 2);
      this.puff(x, y, this.r(-1, 3), Math.cos(a) * this.r(3, 17), Math.sin(a) * this.r(3, 14) + 5 - vy * 0.1, this.r(-5, 9), this.r(0.8, 1.7), 1.2, 6, 0.8, 0.62);
    }
  }

  nearMiss(x: number, y: number, side: number): void {
    for (let i = 0; i < 85; i++) {
      this.sparks.spawn(x + this.r(-1.5, 0.5), y + side * 1.4, this.r(-1, 2), this.r(-24, 12), side * this.r(1, 15), this.r(-9, 11), this.r(0.25, 0.7), this.r(0.05, 0.12), 0, 1, 1.2, 1.9, 2.1);
    }
  }

  lumenBurst(x: number, y: number, vx: number): void {
    for (let i = 0; i < 46; i++) {
      const a = this.r(0, Math.PI * 2);
      const s = this.r(3, 17);
      const blue = this.rng.next() > 0.55;
      this.glow.spawn(x, y, this.r(-2, 2), Math.cos(a) * s + vx * 0.6, Math.sin(a) * s, this.r(-6, 6), this.r(0.5, 1.2), this.r(0.5, 1.7), 3, 0.42, blue ? 0.5 : 1.2, blue ? 0.8 : 0.9, blue ? 1.7 : 0.6, this.r(0, 6), this.r(-2, 2));
    }
    for (let i = 0; i < 130; i++) {
      const a = this.r(0, Math.PI * 2);
      const s = this.r(4, 26);
      this.sparks.spawn(x, y, 0, Math.cos(a) * s + vx * 0.7, Math.sin(a) * s, this.r(-9, 9), this.r(0.4, 1.2), this.r(0.05, 0.12), 0, 1, i % 3 ? 2.1 : 0.5, 1.35, i % 3 ? 0.4 : 2.6);
    }
  }

  /** Continuous effects tied to the body and the wind. */
  ambient(dt: number, o: { x: number; y: number; vx: number; vy: number; depth: number; boost: boolean; dunes: DuneField; camX: number; dredgers: { x: number; y: number }[] }): void {
    const shallow = o.depth > -1.6 && o.depth < 4.5;
    this.carry.wake += dt * (shallow ? 70 : 0);
    while (this.carry.wake >= 1) {
      this.carry.wake--;
      const bx = o.x - this.r(0, 9);
      const by = o.dunes.height(bx);
      if (this.rng.next() < 0.45) this.puff(bx, by + 0.7, this.r(-2.5, 3), o.vx * this.r(-0.05, 0.3), this.r(1.5, 8), this.r(-6, 7), this.r(0.6, 1.5), 0.6, this.r(1.6, 3.6), this.r(0.3, 0.6));
      for (let i = 0; i < 3; i++) this.grain(bx, by + 0.8, this.r(-2, 3), o.vx * this.r(0, 0.6), this.r(3, 13), this.r(-9, 10), 1.2);
    }
    this.carry.shed += dt * (o.depth < -1.5 ? 130 : 0);
    while (this.carry.shed >= 1) {
      this.carry.shed--;
      const k = this.r(0, 0.75);
      this.grain(o.x - o.vx * k * 0.7, o.y - o.vy * k * 0.7 + this.r(-1.6, 0), this.r(-1.5, 1.5), o.vx * this.r(0.3, 0.7), o.vy * 0.4 + this.r(-4, 1), this.r(-2, 2), 1.4);
      if (this.rng.next() < 0.13) this.puff(o.x - o.vx * k * 0.6, o.y - o.vy * k * 0.6 - 1, 0, o.vx * 0.35, this.r(-4, 0), this.r(-1, 1), 1, 0.5, 1.7, 0.26);
    }
    this.carry.dig += dt * (o.depth > 2 ? 46 : 0);
    while (this.carry.dig >= 1) {
      this.carry.dig--;
      const a = this.r(-1.5, 1.5);
      this.sparks.spawn(o.x + 1 + Math.cos(a), o.y + Math.sin(a) * 2.2, this.r(1, 2.6), -o.vx * this.r(0.1, 0.4), Math.sin(a) * 9 + 12, 0, 0.5, this.r(0.03, 0.07), 0, 0.8, 0.9, 0.5, 0.2);
    }
    if (o.boost && this.rng.next() < dt * 60) {
      this.glow.spawn(o.x - this.r(0, 12), o.y + this.r(-2, 2), this.r(-1.5, 2), o.vx * 0.2, 0, 0, 0.7, this.r(0.7, 1.7), 1.5, 0.3, 0.7, 0.8, 1.2, this.r(0, 6), 1);
    }
    this.carry.drift += dt * 26;
    while (this.carry.drift >= 1) {
      this.carry.drift--;
      const dx = o.camX + this.r(-55, 130);
      const z = -Math.pow(this.rng.next(), 1.6) * 110 + 2;
      const y = o.dunes.height3(dx, z);
      const ahead = o.dunes.height3(dx + 4, z);
      // Wind lifts sand where the crest falls away.
      if (ahead > y - 0.4) continue;
      this.puff(dx, y + 0.5, z, this.r(7, 14), this.r(1.8, 3.2), 0, this.r(1.6, 3.2), this.r(0.9, 2), 2.4, this.r(0.12, 0.26), 1.15);
    }
    for (const d of o.dredgers) {
      if (this.rng.next() < dt * 34) this.puff(d.x + this.r(4, 8), d.y + 0.7, this.r(-5, 3.4), this.r(1, 6), this.r(1, 4), this.r(-1, 2), this.r(1.2, 2.6), 1, 2.8, 0.5, 0.9);
      if (this.rng.next() < dt * 9) this.puff(d.x + this.r(0, 1.6), d.y + 9, -2.8, this.r(1, 3), this.r(4, 6), 0, 2.2, 0.6, 1.8, 0.42, 0.4);
      if (this.rng.next() < dt * 50) this.grain(d.x - 8, d.y + 2.6, this.r(-4, 2.4), this.r(-7, 2), this.r(3, 10), this.r(-3, 5), 1.2);
    }
  }

  update(dt: number, dunes: DuneField): void {
    this.dust.update(dt, dunes);
    this.grains.update(dt, dunes);
    this.sparks.update(dt, dunes);
    this.glow.update(dt, dunes);
  }
}
