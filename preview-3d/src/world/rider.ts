import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SandriderSim } from '../sim/sim';
import { cylinder } from './meshes';

const CW = 7;
const CH = 11;
const LINK = 0.27;

function limb(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function riderGeometry(): Record<'suit' | 'plate' | 'visor' | 'saddle', THREE.BufferGeometry> {
  const suitGeo = mergeGeometries([
    limb(v(-0.05, 0.95, 0.16), v(0.24, 0.5, 0.42), 0.14), limb(v(0.24, 0.5, 0.42), v(0.0, 0.06, 0.5), 0.11),
    limb(v(-0.05, 0.95, -0.16), v(0.24, 0.5, -0.42), 0.14), limb(v(0.24, 0.5, -0.42), v(0.0, 0.06, -0.5), 0.11),
    limb(v(-0.05, 0.98, 0), v(0.22, 1.5, 0), 0.24),
    limb(v(0.24, 1.56, 0.32), v(0.52, 1.24, 0.42), 0.095), limb(v(0.52, 1.24, 0.42), v(0.9, 1.3, 0.3), 0.08),
    limb(v(0.24, 1.56, -0.32), v(0.52, 1.24, -0.42), 0.095), limb(v(0.52, 1.24, -0.42), v(0.9, 1.3, -0.3), 0.08),
  ]);
  const helm = new THREE.SphereGeometry(0.235, 20, 16);
  helm.scale(1.12, 1.05, 0.95);
  helm.translate(0.36, 1.94, 0);
  const crest = new THREE.ConeGeometry(0.1, 0.62, 8);
  crest.rotateZ(1.25);
  crest.translate(0.05, 2.1, 0);
  const pads = [0.34, -0.34].map((z) => {
    const p = new THREE.SphereGeometry(0.17, 14, 10);
    p.scale(1.1, 0.75, 1.1);
    p.translate(0.2, 1.62, z);
    return p;
  });
  const band = new THREE.SphereGeometry(0.2, 16, 8, -0.95, 1.9, 1.25, 0.42);
  band.rotateY(Math.PI);
  band.scale(1.2, 1.0, 1.0);
  band.translate(0.39, 1.93, 0);
  const seat = [
    cylinder(0.62, 0.78, 0.2, 0, 0.0, 0), cylinder(0.05, 0.05, 1.25, 0.72, 0.52, 0.3), cylinder(0.05, 0.05, 1.25, 0.72, 0.52, -0.3),
    cylinder(0.05, 0.05, 0.7, 0.72, 1.14, 0, 'z'),
  ];
  return { suit: suitGeo, plate: mergeGeometries([helm, crest, ...pads]), visor: band, saddle: mergeGeometries(seat) };
}

export function hookGeometry(): THREE.BufferGeometry {
  return new THREE.TorusGeometry(0.24, 0.045, 8, 18, Math.PI * 1.35);
}

/** Rider standing in a harness saddle, holding rein lines to the skarn's horns, with a simulated cloak. */
export class Rider {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly cloak: THREE.Mesh;
  private readonly pts: THREE.Vector3[] = [];
  private readonly prev: THREE.Vector3[] = [];
  private readonly reins: THREE.Mesh[] = [];
  private readonly hooks: THREE.Mesh[] = [];
  private crouch = 0;
  private started = false;

  constructor() {
    const suit = new THREE.MeshStandardMaterial({ color: 0x2b2a33, roughness: 0.72 });
    const plate = new THREE.MeshStandardMaterial({ color: 0xc9b394, roughness: 0.45, metalness: 0.2 });
    const saddle = new THREE.MeshStandardMaterial({ color: 0x4a2418, roughness: 0.65 });
    const visor = new THREE.MeshStandardMaterial({ color: 0x03100f, emissive: 0x2ff0dc, emissiveIntensity: 2.6, roughness: 0.1 });

    const parts = riderGeometry();
    this.body.add(
      new THREE.Mesh(parts.suit, suit),
      new THREE.Mesh(parts.plate, plate),
      new THREE.Mesh(parts.visor, visor),
      new THREE.Mesh(parts.saddle, saddle),
    );

    const cg = new THREE.PlaneGeometry(1, 1, CW - 1, CH - 1);
    this.cloak = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: 0xa3202c, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x3a0508, emissiveIntensity: 0.6 }));
    this.cloak.frustumCulled = false;
    for (let i = 0; i < CW * CH; i++) {
      this.pts.push(v(0, 0, 0));
      this.prev.push(v(0, 0, 0));
    }
    const hookGeo = hookGeometry();
    const rope = new THREE.CylinderGeometry(0.028, 0.028, 1, 5);
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(rope, saddle);
      const hook = new THREE.Mesh(hookGeo, plate);
      hook.matrixAutoUpdate = false;
      this.reins.push(r);
      this.hooks.push(hook);
      this.group.add(r, hook);
    }
    this.body.matrixAutoUpdate = false;
    this.group.add(this.body, this.cloak);
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
  }

  update(frame: THREE.Matrix4, radius: number, head: THREE.Matrix4, sim: SandriderSim, time: number, dt: number): void {
    const want = !sim.airborne || sim.hold ? 1 : 0;
    this.crouch += (want - this.crouch) * Math.min(1, dt * 9);
    const c = this.crouch;
    this.body.matrix.copy(frame)
      .multiply(new THREE.Matrix4().makeTranslation(0, radius * 1.17, 0))
      .multiply(new THREE.Matrix4().makeRotationZ(-0.1 - c * 0.38 + 0.03 * Math.sin(time * 7)))
      .scale(v(1.12, 1.12 * (1 - c * 0.2), 1.12));

    this.simulateCloak(sim, time, dt);

    [0.3, -0.3].forEach((z, i) => {
      const a = v(0.92, 1.3, z).applyMatrix4(this.body.matrix);
      const b = v(-1.5, 1.75, z * 3.2).applyMatrix4(head);
      this.hooks[i].matrix.copy(head).multiply(new THREE.Matrix4().makeTranslation(-1.5, 1.6, z * 3.2));
      const r = this.reins[i];
      r.position.copy(a).add(b).multiplyScalar(0.5);
      r.scale.set(1, a.distanceTo(b), 1);
      r.quaternion.setFromUnitVectors(v(0, 1, 0), b.sub(a).normalize());
    });
  }

  private simulateCloak(sim: SandriderSim, time: number, dt: number): void {
    const { pts, prev } = this;
    const anchor = (i: number) => {
      const u = i / (CW - 1) - 0.5;
      return v(0.02 - 0.12 * Math.cos(u * 3), 1.72, u * 0.86).applyMatrix4(this.body.matrix);
    };
    const jump = pts[0].distanceTo(anchor(0));
    if (!this.started || jump > 12) {
      for (let r = 0; r < CH; r++) {
        for (let i = 0; i < CW; i++) {
          pts[r * CW + i].copy(anchor(i)).add(v(-r * LINK, -r * 0.04, 0));
          prev[r * CW + i].copy(pts[r * CW + i]);
        }
      }
      this.started = true;
    }
    const steps = Math.min(4, Math.max(1, Math.round(dt * 120)));
    const h = dt / steps;
    // The cloth lives in world space, so it is carried most of the way with the rider and wind does the rest.
    const carry = v(sim.vx, sim.vy, 0).multiplyScalar(sim.timeScale * h * 0.93);
    const drag = sim.airborne ? 1 : 0.55;
    for (let n = 0; n < steps; n++) {
      for (let k = CW; k < pts.length; k++) {
        const p = pts[k];
        const o = prev[k];
        const row = Math.floor(k / CW);
        const vx = (p.x - o.x) * 0.9;
        const vy = (p.y - o.y) * 0.9;
        const vz = (p.z - o.z) * 0.9;
        o.copy(p).add(carry);
        const flutter = Math.sin(time * 15 - row * 0.9 + k) * 26 + Math.sin(time * 8.3 - row * 0.5) * 22;
        p.x += carry.x + vx + (-62 * drag) * h * h * 6;
        p.y += carry.y + vy + (-9 + flutter * 0.55) * h * h * 6;
        p.z += carry.z + vz + flutter * 0.42 * h * h * 6;
      }
      for (let i = 0; i < CW; i++) pts[i].copy(anchor(i));
      for (let it = 0; it < 5; it++) {
        for (let r = 0; r < CH; r++) {
          const spread = (0.86 / (CW - 1)) * (1 + r * 0.075);
          for (let i = 0; i < CW; i++) {
            const k = r * CW + i;
            if (i < CW - 1) this.link(k, k + 1, spread * 1.12);
            if (r < CH - 1) this.link(k, k + CW, LINK);
          }
        }
      }
    }
    const pos = this.cloak.geometry.getAttribute('position');
    pts.forEach((p, k) => pos.setXYZ(k, p.x, p.y, p.z));
    pos.needsUpdate = true;
    this.cloak.geometry.computeVertexNormals();
  }

  private link(a: number, b: number, rest: number): void {
    const p = this.pts[a];
    const q = this.pts[b];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const dz = q.z - p.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const f = (d - rest) / d;
    const wa = a < CW ? 0 : b < CW ? 1 : 0.5;
    const wb = b < CW ? 0 : a < CW ? 1 : 0.5;
    p.x += dx * f * wa; p.y += dy * f * wa; p.z += dz * f * wa;
    q.x -= dx * f * wb; q.y -= dy * f * wb; q.z -= dz * f * wb;
  }
}
