import * as THREE from 'three';
import type { SandriderSim } from '../sim/sim';

/** Side-on chase camera: pulls back with height and speed, dips and tilts on dives, shakes on impact. */
export class AdaptiveCamera {
  readonly camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 2600);
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private dist = 36;
  private roll = 0;
  private trauma = 0;
  private kick = 0;
  private time = 0;

  addTrauma(v: number): void {
    this.trauma = Math.min(1, this.trauma + v);
  }

  punch(v: number): void {
    this.kick = v;
  }

  snap(sim: SandriderSim): void {
    this.trauma = 0;
    this.update(sim, 10);
  }

  update(sim: SandriderSim, dt: number): void {
    this.time += Math.min(dt, 0.1);
    const ground = sim.dunes.height(sim.x + 8);
    const alt = Math.max(0, -sim.depth);
    const deep = Math.max(0, sim.depth);
    const speed = (sim.vx - 27) / 40;

    const wantDist = 38 + Math.min(alt, 34) * 0.62 + deep * 0.12 + speed * 7;
    this.dist += (wantDist - this.dist) * ease(dt, 2.4);
    const focusY = sim.depth > 0 ? ground * 0.5 + sim.y * 0.5 : ground * 0.42 + sim.y * 0.58;
    const lead = 11 + speed * 5;
    const target = new THREE.Vector3(sim.x + lead, focusY + 0.5, -3);
    const wantPos = new THREE.Vector3(sim.x - 5 - this.dist * 0.16, focusY + 5.5 + this.dist * 0.1 - deep * 0.22, this.dist);

    // x tracks rigidly so the skarn holds its place on screen; y and z breathe.
    this.pos.x = wantPos.x;
    this.look.x = target.x;
    this.pos.y += (wantPos.y - this.pos.y) * ease(dt, 5);
    this.pos.z += (wantPos.z - this.pos.z) * ease(dt, 4);
    this.look.y += (target.y - this.look.y) * ease(dt, 6);
    this.look.z = target.z;

    const wantRoll = THREE.MathUtils.clamp(-sim.vy * 0.0016, -0.06, 0.06);
    this.roll += (wantRoll - this.roll) * ease(dt, 3.5);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    this.kick *= Math.exp(-6 * dt);

    const s = this.trauma * this.trauma;
    const n = (f: number, o: number) => Math.sin(this.time * f + o) * 0.6 + Math.sin(this.time * f * 1.73 + o * 2.1) * 0.4;
    const cam = this.camera;
    cam.position.set(this.pos.x + n(47, 1) * s * 1.3, this.pos.y + n(53, 4) * s * 1.5, this.pos.z + n(41, 2) * s);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look.x + n(39, 7) * s, this.look.y + n(44, 3) * s, this.look.z);
    cam.rotateZ(this.roll + n(35, 9) * s * 0.035);
    cam.fov = 42 + Math.max(0, speed) * 8 - this.kick * 5;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}

function ease(dt: number, rate: number): number {
  return 1 - Math.exp(-rate * dt);
}
