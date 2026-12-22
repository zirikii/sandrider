import * as THREE from 'three';
import { Rng } from '../sim/rng';
import type { SandriderSim } from '../sim/sim';
import type { TextureSet } from './common';
import { crystalGeometry } from './meshes';

const PER_CLOUD = 15;
const MAX = 12;
const SHARDS = 7;

/** Floating lumen clouds: layered additive mist around drifting bright shards. */
export class LumenViews {
  readonly group = new THREE.Group();
  private readonly mist: THREE.InstancedMesh;
  private readonly shards: THREE.InstancedMesh;
  private readonly seeds: number[][] = [];

  constructor(tex: TextureSet) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex.lumen_sprite, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.6,
    });
    this.mist = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MAX * PER_CLOUD);
    this.mist.renderOrder = 11;
    this.shards = new THREE.InstancedMesh(
      crystalGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffb040, emissiveIntensity: 3.6, roughness: 0.15, flatShading: true }),
      MAX * SHARDS,
    );
    this.mist.frustumCulled = this.shards.frustumCulled = false;
    this.group.add(this.mist, this.shards);
    const rng = new Rng(5150);
    for (let i = 0; i < PER_CLOUD; i++) this.seeds.push(Array.from({ length: 6 }, () => rng.next()));
  }

  sync(sim: SandriderSim, time: number, camera: THREE.Camera): void {
    let n = 0;
    let s = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const roll = new THREE.Quaternion();
    const axis = new THREE.Vector3(0, 0, 1);
    const col = new THREE.Color();
    for (const l of sim.lumens) {
      if (l.taken || n >= MAX * PER_CLOUD) continue;
      const bob = Math.sin(time * 1.1 + l.id) * 0.5;
      for (let i = 0; i < PER_CLOUD; i++) {
        const [a, b, c, d, e, f] = this.seeds[i];
        const ang = a * 6.283 + time * (0.25 + b * 0.4) * (i % 2 ? 1 : -1);
        const rad = 0.5 + c * 3.1;
        const size = 3.2 + d * 4.6;
        roll.setFromAxisAngle(axis, e * 6.28 + time * (f - 0.5) * 0.9);
        q.copy(camera.quaternion).multiply(roll);
        m.compose(
          new THREE.Vector3(l.x + Math.cos(ang) * rad, l.y + bob + Math.sin(ang) * rad * 0.75, Math.sin(ang * 1.3 + b * 6) * 2.2),
          q, new THREE.Vector3(size, size, size),
        );
        this.mist.setMatrixAt(n, m);
        const pulse = 0.7 + 0.3 * Math.sin(time * 3 + i);
        this.mist.setColorAt(n, i % 3 === 0 ? col.setRGB(0.55 * pulse, 0.75 * pulse, 1.4 * pulse) : col.setRGB(1.0 * pulse, 0.85 * pulse, 0.62 * pulse));
        n++;
      }
      for (let i = 0; i < SHARDS; i++) {
        const [a, b, c, d, e] = this.seeds[i];
        const ang = a * 6.283 + time * (0.8 + b);
        const r = 0.7 + c * 2.1;
        q.setFromEuler(new THREE.Euler(time * (d + 0.4), time * e * 2, 0));
        const k = 0.16 + d * 0.24;
        m.compose(new THREE.Vector3(l.x + Math.cos(ang) * r, l.y + bob + Math.sin(ang) * r * 0.8, Math.sin(ang * 2) * 1.4), q, new THREE.Vector3(k, k, k));
        this.shards.setMatrixAt(s++, m);
      }
    }
    this.mist.count = n;
    this.shards.count = s;
    this.mist.instanceMatrix.needsUpdate = true;
    if (this.mist.instanceColor) this.mist.instanceColor.needsUpdate = true;
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
