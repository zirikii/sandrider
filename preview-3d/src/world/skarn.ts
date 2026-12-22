import * as THREE from 'three';
import type { SandriderSim } from '../sim/sim';
import { pbr, shared, TEAL } from './common';
import type { TextureSet } from './common';
import { bladeGeometry, hornGeometry, jawGeometry, ringGeometry, skullGeometry, throatTeethGeometry } from './meshes';
import { Rider } from './rider';

const RADIUS = 1.5;
const RIDER_SEGMENT = 4;
const HEAD_OFFSET = 1.5;

/** Body thickness from neck (0) to tail (1). */
export function bodyProfile(s: number): number {
  const neck = 0.86 + 0.16 * Math.min(1, s / 0.14);
  const taper = s < 0.42 ? 1 : 1 - Math.pow((s - 0.42) / 0.58, 1.35) * 0.86;
  return RADIUS * neck * taper;
}

/** The skarn: an armoured, plough-headed burrower, posed along the simulated head path. */
export class SkarnView {
  readonly group = new THREE.Group();
  readonly rider: Rider;
  readonly headPos = new THREE.Vector3();
  readonly headDir = new THREE.Vector3(1, 0, 0);
  private readonly n: number;
  private readonly rings: THREE.InstancedMesh;
  private readonly spines: THREE.InstancedMesh;
  private readonly fins: THREE.InstancedMesh;
  private readonly head = new THREE.Group();
  private readonly jaws: THREE.Object3D[] = [];
  private readonly tail = new THREE.Group();
  private readonly throat: THREE.Mesh;
  private readonly light: THREE.PointLight;
  private readonly distances: Float64Array;
  private readonly samples: Float64Array;
  private readonly frames: THREE.Matrix4[] = [];
  private readonly glow = { value: 1 };
  private jawOpen = 0.15;

  constructor(tex: TextureSet, segmentCount: number, private readonly spacing: number) {
    this.n = segmentCount;
    const armour = this.armourMaterial(tex);
    this.rings = new THREE.InstancedMesh(ringGeometry(), armour, segmentCount);
    const bone = new THREE.MeshStandardMaterial({ color: 0xd8b48a, roughness: 0.48, normalMap: tex.carapace_normal, normalScale: new THREE.Vector2(0.35, 0.35) });
    const horn = new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.42, metalness: 0.25, map: tex.carapace_albedo });
    this.spines = new THREE.InstancedMesh(bladeGeometry(1.25, 1.35, 0.95, 0.13), horn, segmentCount);
    this.fins = new THREE.InstancedMesh(bladeGeometry(1.5, 1.05, 0.9, 0.09), horn, segmentCount);
    for (const m of [this.rings, this.spines, this.fins]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }

    const plain = pbr(tex, 'carapace', { envMapIntensity: 1.15 });
    const skull = new THREE.Mesh(skullGeometry(), plain);
    const jaw = jawGeometry();
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Group();
      spoke.rotation.x = (i / 5) * Math.PI * 2;
      const hinge = new THREE.Group();
      hinge.position.set(0.42, 1.02, 0);
      hinge.add(new THREE.Mesh(jaw.shell, plain), new THREE.Mesh(jaw.teeth, bone));
      spoke.add(hinge);
      this.head.add(spoke);
      this.jaws.push(hinge);
    }
    const throatMat = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uGlow: this.glow },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vP; uniform float uTime; uniform float uGlow;
        void main() {
          float r = length(vP), a = atan(vP.y, vP.x);
          float folds = 0.55 + 0.45 * sin(a * 14.0 + sin(r * 11.0 - uTime * 3.0) * 1.4);
          vec3 col = mix(vec3(2.6, 1.25, 0.32), vec3(0.05, 0.42, 0.42), smoothstep(0.05, 0.75, r));
          gl_FragColor = vec4(col * folds * uGlow * (1.05 - r * 0.8), 1.0);
        }`,
    });
    this.throat = new THREE.Mesh(new THREE.CircleGeometry(1.0, 36), throatMat);
    this.throat.rotation.y = Math.PI / 2;
    this.throat.position.x = -0.75;
    const fangs = new THREE.Mesh(throatTeethGeometry(), bone);
    fangs.position.x = 0.35;
    this.head.add(skull, this.throat, fangs);

    const eye = new THREE.MeshStandardMaterial({ color: 0x120a04, emissive: 0xffa030, emissiveIntensity: 5, roughness: 0.2 });
    const big = hornGeometry(3.7, 0.3);
    const small = hornGeometry(2.1, 0.19);
    for (const side of [-1, 1]) {
      const h1 = new THREE.Mesh(big, horn);
      h1.position.set(-0.55, 1.0, side * 0.72);
      h1.rotation.set(side * 0.42, side * 0.22, 0.05);
      const h2 = new THREE.Mesh(small, horn);
      h2.position.set(-0.7, 0.15, side * 1.35);
      h2.rotation.set(side * 1.25, side * 0.32, 0);
      this.head.add(h1, h2);
      for (let i = 0; i < 3; i++) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.105 - i * 0.018, 12, 8), eye);
        const a = 0.82 + i * 0.27;
        const rr = 1.3 - i * 0.015;
        e.position.set(-0.05 - i * 0.36, Math.cos(a) * rr, Math.sin(a) * rr * side);
        this.head.add(e);
      }
    }
    this.head.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = o !== this.throat;
    });
    this.group.add(this.head);

    const fluke = bladeGeometry(2.4, 1.5, 1.9, 0.09);
    for (const r of [0.35, Math.PI / 2 + 0.25, -Math.PI / 2 - 0.25]) {
      const f = new THREE.Mesh(fluke, horn);
      f.rotation.x = r;
      f.castShadow = true;
      this.tail.add(f);
    }
    this.group.add(this.tail);

    this.light = new THREE.PointLight(TEAL, 0, 26, 1.6);
    this.group.add(this.light);

    this.rider = new Rider();
    this.group.add(this.rider.group);

    this.distances = Float64Array.from({ length: segmentCount + 3 }, (_, i) => (i === 0 ? 0 : HEAD_OFFSET + (i - 1) * spacing));
    this.samples = new Float64Array(this.distances.length * 2);
    for (let i = 0; i < segmentCount; i++) this.frames.push(new THREE.Matrix4());
  }

  private armourMaterial(tex: TextureSet): THREE.MeshStandardMaterial {
    const m = pbr(tex, 'carapace', { envMapIntensity: 1.15 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTime: shared.uTime, uGlow: this.glow });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow; varying float vSeg;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vSeg = float(gl_InstanceID);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vSeg; uniform float uTime; uniform float uGlow;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          float wave = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(vSeg * 0.55 + uTime * 5.0), 3.0);
          totalEmissiveRadiance += vec3(0.07, 0.95, 0.84) * vGlow * wave * uGlow * 0.95;`);
    };
    return m;
  }

  update(sim: SandriderSim, time: number, dt: number): void {
    sim.sampleBody(this.distances, this.samples);
    const smp = this.samples;
    const m = new THREE.Matrix4();
    const q = new THREE.Matrix4();
    const t = new THREE.Vector3();
    const up = new THREE.Vector3();
    const side = new THREE.Vector3();
    const p = new THREE.Vector3();
    const sway = (i: number) => Math.sin(time * 2.6 - i * 0.34) * 0.03 * Math.min(i, 14);

    for (let i = 0; i < this.n; i++) {
      const k = (i + 1) * 2;
      const j = Math.max(0, k - 2);
      const l = k + 2;
      t.set(smp[j] - smp[l], smp[j + 1] - smp[l + 1], sway(i) - sway(i + 1)).normalize();
      side.set(0, 0, 1);
      up.crossVectors(side, t).normalize();
      side.crossVectors(t, up);
      p.set(smp[k], smp[k + 1], sway(i));
      const s = i / (this.n - 1);
      const r = bodyProfile(s);
      m.makeBasis(t, up, side).setPosition(p);
      this.frames[i].copy(m);
      q.makeScale(this.spacing * 1.12, r, r);
      this.rings.setMatrixAt(i, q.premultiply(m));

      const hideNearRider = i >= RIDER_SEGMENT - 1 && i <= RIDER_SEGMENT + 1 ? 0.001 : 1;
      const sp = (0.35 + 0.75 * Math.sin(Math.min(1, s * 1.35 + 0.12) * Math.PI)) * (r / RADIUS + 0.25) * hideNearRider;
      q.makeScale(sp, sp, sp).setPosition(0, r * 1.05, 0);
      this.spines.setMatrixAt(i, q.premultiply(m));

      const finSide = i % 2 === 0 ? 1 : -1;
      const stroke = Math.sin(time * 9 - i * 0.7) * 0.32;
      const fs = (r / RADIUS) * (i > 5 ? 0.85 : 0.001);
      q.makeRotationX(finSide * (1.75 + stroke * 0.5)).scale(up.set(fs, fs, fs));
      q.setPosition(0, Math.cos(1.75) * r, finSide * r * 0.98);
      this.fins.setMatrixAt(i, q.premultiply(m));
    }
    this.rings.instanceMatrix.needsUpdate = true;
    this.spines.instanceMatrix.needsUpdate = true;
    this.fins.instanceMatrix.needsUpdate = true;

    const target = sim.phase === 'crashed' ? 0.75 : sim.airborne ? 0.95 : sim.hold ? 0.03 : 0.14;
    this.jawOpen += (target - this.jawOpen) * Math.min(1, dt * (sim.airborne ? 7 : 12));
    this.jaws.forEach((j, i) => (j.rotation.z = this.jawOpen * (0.92 + 0.08 * Math.sin(time * 6 + i * 2))));

    this.headDir.set(Math.cos(Math.atan2(sim.vy, sim.vx)), Math.sin(Math.atan2(sim.vy, sim.vx)), 0);
    t.set(smp[0] - smp[4], smp[1] - smp[5], 0).normalize().lerp(this.headDir, 0.35).normalize();
    side.set(0, 0, 1);
    up.crossVectors(side, t);
    this.headPos.set(sim.x, sim.y, 0);
    m.makeBasis(t, up, side).setPosition(p.copy(this.headPos).addScaledVector(t, -0.35));
    this.head.matrixAutoUpdate = false;
    this.head.matrix.copy(m).scale(up.set(1.22, 1.22, 1.22));

    this.tail.matrixAutoUpdate = false;
    this.tail.matrix.copy(this.frames[this.n - 1]);

    const energy = 0.75 + sim.pressure * 1.5 + (sim.boostTimer > 0 ? 1.6 : 0) + sim.combo * 0.06;
    this.glow.value += (energy - this.glow.value) * Math.min(1, dt * 8);
    this.light.position.copy(this.headPos).addScaledVector(t, 1.5);
    this.light.position.z += 1.8;
    this.light.intensity = 14 + this.glow.value * 26;

    const buried = Math.max(0, Math.min(1, sim.depth / 2));
    shared.uGlowPoints.value.forEach((g, i) => {
      const f = this.frames[Math.min(this.n - 1, i * 6)];
      g.set(f.elements[12], f.elements[13], 0, (0.35 + this.glow.value * 0.4) * (i === 0 ? 0.6 + buried * 0.8 : 0.75 - i * 0.08));
    });
    shared.uBulge.value.forEach((b, i) => {
      const f = this.frames[Math.min(this.n - 1, i * 4)];
      const x = f.elements[12];
      const d = sim.dunes.height(x) - f.elements[13];
      const near = Math.max(0, 1 - Math.abs(d - 1.8) / 4.2);
      b.set(x, near * 1.15 * (1 - i * 0.09), 3.4);
    });

    this.rider.update(this.frames[RIDER_SEGMENT], bodyProfile(RIDER_SEGMENT / (this.n - 1)), this.head.matrix, sim, time, dt);
  }

  /** World position of a body segment centre. */
  segment(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.setFromMatrixPosition(this.frames[Math.min(this.n - 1, i)]);
  }
}
