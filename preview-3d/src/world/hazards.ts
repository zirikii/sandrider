import * as THREE from 'three';
import type { Hazard } from '../sim/hazards';
import type { SandriderSim } from '../sim/sim';
import { pbr } from './common';
import type { TextureSet } from './common';
import { basaltGeometry, dredgerGeometry, drumGeometry, mothcraftBody, mothWing, treadPadGeometry } from './meshes';

const PADS = 34;

interface View {
  root: THREE.Object3D;
  animate: (h: Hazard, time: number) => void;
  dispose: () => void;
}

/** One view per simulated hazard, created and dropped as the simulation spawns and culls. */
export class HazardViews {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, View>();
  private readonly basalt: THREE.MeshStandardMaterial;
  private readonly hull: THREE.MeshStandardMaterial;
  private readonly dark: THREE.MeshStandardMaterial;
  private readonly lamp = new THREE.MeshStandardMaterial({ color: 0x201005, emissive: 0xffb45a, emissiveIntensity: 5 });
  private readonly wing: THREE.MeshPhysicalMaterial;
  private readonly shell: THREE.MeshStandardMaterial;
  private readonly dredger = dredgerGeometry();
  private readonly drum = drumGeometry();
  private readonly pad = treadPadGeometry();
  private readonly mothBody = mothcraftBody();
  private readonly foreWing = mothWing(5.2, 2.7);
  private readonly hindWing = mothWing(3.1, 1.9);

  constructor(tex: TextureSet) {
    this.basalt = pbr(tex, 'basalt', { envMapIntensity: 1.2 });
    this.hull = pbr(tex, 'hull', { envMapIntensity: 0.9 });
    this.dark = pbr(tex, 'hull', { color: 0x4a4540, envMapIntensity: 0.6 });
    this.shell = pbr(tex, 'hull', { color: 0x8c7468, envMapIntensity: 1 });
    this.wing = new THREE.MeshPhysicalMaterial({
      color: 0xe0a060, map: tex.strata_albedo, roughness: 0.5, side: THREE.DoubleSide,
      transparent: true, opacity: 0.86, emissive: 0x9a4a18, emissiveIntensity: 0.35,
    });
  }

  sync(sim: SandriderSim, time: number): void {
    const alive = new Set<number>();
    for (const h of sim.hazards) {
      alive.add(h.id);
      let view = this.views.get(h.id);
      if (!view) {
        view = this.create(h, sim);
        this.views.set(h.id, view);
        this.group.add(view.root);
      }
      view.root.position.set(h.x, h.y, 0);
      view.animate(h, time);
    }
    for (const [id, view] of this.views) {
      if (alive.has(id)) continue;
      this.group.remove(view.root);
      view.dispose();
      this.views.delete(id);
    }
  }

  clear(): void {
    for (const view of this.views.values()) {
      this.group.remove(view.root);
      view.dispose();
    }
    this.views.clear();
  }

  private create(h: Hazard, sim: SandriderSim): View {
    switch (h.kind) {
      case 'ridge':
      case 'shelf':
        return this.createBasalt(h);
      case 'dredger':
        return this.createDredger(sim);
      case 'mothcraft':
        return this.createMothcraft();
      default: {
        const never: never = h.kind;
        throw new Error(`unknown hazard ${String(never)}`);
      }
    }
  }

  private createBasalt(h: Hazard): View {
    const geo = basaltGeometry(h.id * 7919 + 3, h.halfW, h.halfTop, Math.max(h.bottom, -32), h.top);
    const mesh = new THREE.Mesh(geo, this.basalt);
    mesh.castShadow = mesh.receiveShadow = true;
    return { root: mesh, animate: () => undefined, dispose: () => geo.dispose() };
  }

  private createDredger(sim: SandriderSim): View {
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    tilt.add(new THREE.Mesh(this.dredger.hull, this.hull), new THREE.Mesh(this.dredger.dark, this.dark), new THREE.Mesh(this.dredger.lamps, this.lamp));
    const drum = new THREE.Mesh(this.drum, this.dark);
    drum.position.set(-7.0, 1.7, -1);
    tilt.add(drum);
    const pads = new THREE.InstancedMesh(this.pad, this.dark, PADS * 2);
    pads.frustumCulled = false;
    tilt.add(pads);
    const beacons = [v3(3.6, 8.7, -1.2), v3(-1.5, 6.9, 1.8)].map((p, i) => {
      const mat = new THREE.MeshStandardMaterial({ color: 0x200502, emissive: i ? 0xffa020 : 0xff2a10, emissiveIntensity: 1 });
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), mat);
      b.position.copy(p);
      tilt.add(b);
      return mat;
    });
    const beam = makeBeam(0xffb060, 17, 3.2, 0.2);
    beam.position.set(-6.6, 4.0, 1.4);
    beam.rotation.z = -Math.PI / 2 - 0.12;
    tilt.add(beam);
    tilt.traverse((o) => {
      if (o instanceof THREE.Mesh && o !== beam) o.castShadow = o.receiveShadow = true;
    });
    const m = new THREE.Matrix4();
    return {
      root,
      animate: (hz, time) => {
        tilt.rotation.z = Math.atan(sim.dunes.slope(hz.x)) * 0.8;
        drum.rotation.z = time * 3.4;
        const roll = hz.x / 23;
        for (let i = 0; i < PADS * 2; i++) {
          const [x, y, a] = trackPoint(((((i % PADS) / PADS + roll) % 1) + 1) % 1);
          m.makeRotationZ(a).setPosition(x + 0.6, y, i < PADS ? 2.3 : -4.3);
          pads.setMatrixAt(i, m);
        }
        pads.instanceMatrix.needsUpdate = true;
        beacons[0].emissiveIntensity = Math.pow(0.5 + 0.5 * Math.sin(time * 6), 6) * 26;
        beacons[1].emissiveIntensity = Math.pow(0.5 + 0.5 * Math.sin(time * 6 + 2.4), 6) * 20;
      },
      dispose: () => {
        beacons.forEach((b) => b.dispose());
        pads.dispose();
      },
    };
  }

  private createMothcraft(): View {
    const root = new THREE.Group();
    const body = new THREE.Mesh(this.mothBody, this.shell);
    root.add(body);
    const eyes = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), this.lamp);
    eyes.position.set(-1.95, -0.05, 0);
    eyes.scale.set(0.6, 0.8, 1.35);
    root.add(eyes);
    const wings: { mesh: THREE.Mesh; side: number; lag: number; amp: number }[] = [];
    for (const side of [1, -1]) {
      for (const [geo, x, lag, amp] of [[this.foreWing, -0.1, 0, 0.75], [this.hindWing, 0.95, 0.9, 0.6]] as const) {
        const mesh = new THREE.Mesh(geo, this.wing);
        mesh.position.set(x, 0.55, side * 0.45);
        mesh.scale.z = side;
        root.add(mesh);
        wings.push({ mesh, side, lag, amp });
      }
    }
    const beam = makeBeam(0xffd08a, 15, 3.4, 0.16);
    beam.position.set(-1.4, -0.5, 0);
    root.add(beam);
    root.traverse((o) => {
      if (o instanceof THREE.Mesh && o !== beam) o.castShadow = true;
    });
    return {
      root,
      animate: (hz, time) => {
        for (const w of wings) w.mesh.rotation.x = -w.side * (0.22 + w.amp * Math.sin(time * 23 + hz.id - w.lag));
        root.rotation.z = 0.09 + 0.07 * Math.sin(hz.phase);
        root.rotation.x = 0.1 * Math.sin(hz.phase * 0.7);
        beam.rotation.z = -0.35 + 0.4 * Math.sin(time * 1.3 + hz.id);
      },
      dispose: () => undefined,
    };
  }
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Position along the stadium-shaped track loop, u in 0..1. */
function trackPoint(u: number): [number, number, number] {
  const L = 9.9;
  const R = 0.92;
  const arc = Math.PI * R;
  let d = u * (2 * L + 2 * arc);
  if (d < L) return [-L / 2 + d, 0.86 + R, 0];
  d -= L;
  if (d < arc) return [L / 2 + Math.sin(d / R) * R, 0.86 + Math.cos(d / R) * R, -d / R];
  d -= arc;
  if (d < L) return [L / 2 - d, 0.86 - R, Math.PI];
  d -= L;
  return [-L / 2 - Math.sin(d / R) * R, 0.86 - Math.cos(d / R) * R, Math.PI - d / R];
}

function makeBeam(color: number, length: number, radius: number, strength: number): THREE.Mesh {
  const g = new THREE.CylinderGeometry(0.15, radius, length, 24, 1, true);
  g.translate(0, -length / 2, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform vec3 uColor; uniform float uStrength;
      void main() { float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(uColor * uStrength * f * vUv.y * vUv.y, 1.0); }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 8;
  return m;
}

