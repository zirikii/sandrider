import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/rng';

/**
 * Procedural geometry. unity/Assets/Scripts/PbrMeshFactory.cs builds the same
 * shapes from the same formulas.
 */

type SurfaceFn = (u: number, v: number, out: THREE.Vector3) => void;

export function surface(cols: number, rows: number, fn: SurfaceFn, uvScale = [1, 1], wrapU = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      fn(c / cols, r / rows, p);
      pos.push(p.x, p.y, p.z);
      uv.push((c / cols) * uvScale[0], (r / rows) * uvScale[1]);
    }
  }
  const w = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * w + c;
      // Closed tubes sweep u clockwise around their axis, so their faces flip to point outward.
      if (wrapU) idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      else idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (wrapU) weldSeam(g, cols, rows);
  return g;
}

function weldSeam(g: THREE.BufferGeometry, cols: number, rows: number): void {
  const n = g.getAttribute('normal');
  for (let r = 0; r <= rows; r++) {
    const a = r * (cols + 1);
    const b = a + cols;
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
}

/** Radius multiplier around the body: keeled back, flared flanks, flat belly. a = 0 is straight up. */
export function bodySection(a: number): number {
  const top = Math.exp(-Math.pow(wrapAngle(a) / 0.2, 2));
  const flank = Math.exp(-Math.pow((Math.abs(wrapAngle(a)) - 1.75) / 0.26, 2));
  const belly = Math.exp(-Math.pow((Math.abs(wrapAngle(a)) - Math.PI) / 0.7, 2));
  const lobes = 0.045 * Math.abs(Math.cos(a * 4.5));
  return 1 + 0.2 * top + 0.16 * flank - 0.14 * belly + lobes;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** One overlapping armour ring; +x is forward, unit radius. `aGlow` marks the luminous seam. */
export function ringGeometry(): THREE.BufferGeometry {
  const cols = 54;
  const rows = 11;
  const profile = [
    [0.62, 0.7], [0.5, 0.82], [0.34, 0.92], [0.12, 1.0], [-0.12, 1.06], [-0.34, 1.12],
    [-0.52, 1.19], [-0.6, 1.2], [-0.62, 1.15], [-0.52, 1.04], [-0.3, 0.94], [-0.1, 0.86],
  ];
  const g = surface(cols, rows, (u, v, out) => {
    const i = Math.round(v * rows);
    const a = u * Math.PI * 2;
    const [x, r] = profile[i];
    const scallop = i >= 5 && i <= 9 ? 0.1 * Math.abs(Math.cos(a * 4.5)) : 0;
    const rad = r * bodySection(a);
    out.set(x - scallop, Math.cos(a) * rad, Math.sin(a) * rad);
  }, [2, 0.5], true);
  const glow = new Float32Array((cols + 1) * (rows + 1));
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const a = Math.abs(wrapAngle((c / cols) * Math.PI * 2));
      const lateral = Math.exp(-Math.pow((a - 1.4) / 0.13, 2));
      glow[r * (cols + 1) + c] = (r <= 1 ? 0.85 : r === 2 ? 0.25 : 0) + (r >= 3 && r <= 5 ? lateral * 0.9 : 0);
    }
  }
  g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
  return g;
}

/** Curved blade in the x/y plane, root on the x axis, sweeping back toward -x. */
export function bladeGeometry(length: number, chord: number, sweep: number, thick: number): THREE.BufferGeometry {
  return surface(16, 8, (u, v, out) => {
    const a = u * Math.PI * 2;
    const c = chord * Math.pow(1 - v, 0.75) * 0.5 + 0.012;
    out.set(Math.cos(a) * c - sweep * v * v, length * v, Math.sin(a) * thick * (1 - v * 0.9));
  }, [1, 1], true);
}

/** One of five jaw plates; closed, the five form a pointed prow. Hinge at the origin, +y outward. */
export function jawGeometry(): { shell: THREE.BufferGeometry; teeth: THREE.BufferGeometry } {
  const half = (Math.PI / 5) * 1.04;
  const len = 2.5;
  const radius = (s: number) => 1.02 * Math.pow(Math.max(0, 1 - s), 0.62) * (1 + 0.22 * Math.sin(s * Math.PI));
  const shell = surface(16, 14, (u, v, out) => {
    const outer = u < 0.5;
    const t = outer ? u * 4 - 1 : 3 - u * 4;
    const s = v;
    const a = t * half * (1 - 0.12 * s);
    const keel = outer ? 0.16 * Math.exp(-Math.pow(t / 0.3, 2)) * (1 - s) : 0;
    const rad = radius(s) + (outer ? 0.17 * (1 - 0.55 * s) : 0) + keel;
    out.set(len * s, Math.cos(a) * rad - 1.02, Math.sin(a) * rad);
  }, [1, 1]);
  const teeth: THREE.BufferGeometry[] = [];
  for (let row = 0; row < 5; row++) {
    const s = 0.1 + row * 0.165;
    for (let k = -2; k <= 2; k++) {
      const a = (k / 2) * half * 0.8;
      const h = 0.42 - row * 0.045;
      const tooth = new THREE.ConeGeometry(0.075, h, 6);
      tooth.translate(0, h / 2, 0);
      tooth.rotateZ(0.5);
      tooth.rotateX(Math.PI);
      tooth.translate(0, radius(s) + 0.03, 0);
      tooth.rotateX(a);
      tooth.translate(len * s, -1.02, 0);
      teeth.push(tooth);
    }
  }
  return { shell, teeth: mergeGeometries(teeth) };
}

/** Rings of fangs lining the throat, pointing inward and back. */
export function throatTeethGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let ring = 0; ring < 4; ring++) {
    const n = 22 - ring * 3;
    const rad = 0.98 - ring * 0.17;
    for (let i = 0; i < n; i++) {
      const h = 0.4 - ring * 0.04;
      const c = new THREE.ConeGeometry(0.065, h, 5);
      c.translate(0, h / 2, 0);
      c.rotateX(Math.PI);
      c.rotateZ(-0.45);
      c.translate(0, rad, 0);
      c.rotateX(((i + (ring % 2) * 0.5) / n) * Math.PI * 2);
      c.translate(0.05 - ring * 0.3, 0, 0);
      parts.push(c);
    }
  }
  return mergeGeometries(parts);
}

/** Armoured skull collar with a raised brow crest. */
export function skullGeometry(): THREE.BufferGeometry {
  return surface(54, 16, (u, v, out) => {
    const a = u * Math.PI * 2;
    const x = 0.55 - v * 2.7;
    const swell = 1.02 + 0.26 * Math.sin(Math.min(1, v * 1.25) * Math.PI * 0.75);
    const lip = v < 0.08 ? -0.1 * (1 - v / 0.08) : 0;
    const brow = 0.3 * Math.exp(-Math.pow(wrapAngle(a) / 0.5, 2)) * Math.exp(-Math.pow((v - 0.3) / 0.25, 2));
    const rad = (swell + lip + brow) * (0.5 + 0.5 * bodySection(a));
    out.set(x + 0.4 * brow, Math.cos(a) * rad, Math.sin(a) * rad);
  }, [2, 1.2], true);
}

export function hornGeometry(length: number, base: number): THREE.BufferGeometry {
  return surface(12, 18, (u, v, out) => {
    const a = u * Math.PI * 2;
    const r = base * Math.pow(1 - v, 0.8) * (1 + 0.1 * Math.sin(v * 44)) + 0.01;
    out.set(-length * v + Math.cos(a) * r * 0.3, length * 0.42 * Math.sin(v * 1.9) + Math.cos(a) * r, Math.sin(a) * r);
  }, [1, 3], true);
}

/** Columnar basalt: clustered hexagonal prisms with stepped, broken caps. */
export function basaltGeometry(seed: number, halfW: number, halfTop: number, bottom: number, top: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const cell = Math.max(1.25, halfW / 7.5);
  const depth = 13;
  const span = top - bottom;
  for (let ix = -Math.ceil(halfW / cell); ix <= Math.ceil(halfW / cell); ix++) {
    for (let iz = -Math.ceil(depth / (cell * 0.87)); iz <= 3; iz++) {
      const x = (ix + (Math.abs(iz) % 2) * 0.5) * cell + rng.range(-0.1, 0.1);
      const z = iz * cell * 0.87 + rng.range(-0.1, 0.1);
      if (z > 2.9) continue;
      const back = z < 0 ? Math.pow(-z / depth, 2) : 0;
      const ax = Math.abs(x) / (1 - 0.35 * back);
      if (ax > halfW + 0.3) continue;
      // Column tops follow the collision trapezoid the player is tested against.
      const slope = ax <= halfTop ? 1 : 1 - (ax - halfTop) / Math.max(0.01, halfW - halfTop + 0.3);
      const h = Math.min(top, bottom + span * Math.pow(slope, 0.8)) - back * span * 0.25;
      const capY = h - rng.next() * Math.min(1.6, span * 0.08);
      if (capY < bottom + 1) continue;
      const r = cell * 0.575 * rng.range(0.94, 1.03);
      const col = new THREE.CylinderGeometry(r * 0.97, r, capY - bottom, 6, 1).toNonIndexed();
      const pos = col.getAttribute('position');
      const uvAttr = col.getAttribute('uv');
      const tilt = rng.range(-0.22, 0.22);
      for (let i = 0; i < pos.count; i++) {
        const isTop = pos.getY(i) > 0;
        if (isTop) pos.setY(i, pos.getY(i) + pos.getX(i) * tilt);
        uvAttr.setXY(i, uvAttr.getX(i) * 0.9 + ix * 0.37, (pos.getY(i) + iz * 3.1) * 0.13);
      }
      col.computeVertexNormals();
      col.rotateY(rng.range(-0.08, 0.08));
      col.translate(x, bottom + (capY - bottom) / 2, z);
      parts.push(col);
    }
  }
  return mergeGeometries(parts);
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const t = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getX(i)) > 0.5) t.setXY(i, p.getZ(i) * 0.12, p.getY(i) * 0.12);
    else if (Math.abs(n.getY(i)) > 0.5) t.setXY(i, p.getX(i) * 0.12, p.getZ(i) * 0.12);
    else t.setXY(i, p.getX(i) * 0.12, p.getY(i) * 0.12);
  }
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

export function cylinder(r0: number, r1: number, h: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', seg = 18): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** Dredger: slab-sided strip-mining crawler. Origin at ground level, facing -x. */
export function dredgerGeometry(): { hull: THREE.BufferGeometry; dark: THREE.BufferGeometry; lamps: THREE.BufferGeometry } {
  const hull = [
    box(11.5, 2.6, 7.2, 0.4, 3.1, -1),
    box(8.2, 2.3, 6.2, 1.4, 5.4, -1),
    box(3.0, 2.6, 4.6, 3.6, 7.1, -1.2),
    box(4.4, 1.0, 6.6, -4.6, 4.7, -1, 0.42),
    box(1.0, 3.4, 7.6, -0.6, 4.6, -1, -0.18),
    box(1.0, 3.4, 7.6, 2.4, 4.6, -1, -0.18),
    box(5.4, 0.7, 1.1, -5.4, 3.3, 2.2, 0.16),
    box(5.4, 0.7, 1.1, -5.4, 3.3, -4.2, 0.16),
    cylinder(0.5, 0.65, 2.6, 0.2, 7.4, -2.8),
    cylinder(0.5, 0.65, 2.1, 1.5, 7.2, -2.8),
  ];
  const dark: THREE.BufferGeometry[] = [];
  for (const z of [2.3, -4.3]) {
    dark.push(box(11.2, 1.5, 1.7, 0.6, 1.05, z));
    for (let i = 0; i < 7; i++) dark.push(cylinder(0.72, 0.72, 1.9, -4.4 + i * 1.65, 0.8, z, 'z'));
  }
  dark.push(box(2.3, 0.75, 0.3, -2.9, 5.9, 2.25), box(4.6, 0.5, 0.2, 1.8, 5.6, 2.16));
  const lamps = [box(0.3, 0.28, 0.5, -6.5, 4.0, 1.4), box(0.3, 0.28, 0.5, -6.5, 4.0, -3.4), box(1.9, 0.3, 0.1, -2.9, 5.95, 2.42)];
  return { hull: mergeGeometries(hull), dark: mergeGeometries(dark), lamps: mergeGeometries(lamps) };
}

export function treadPadGeometry(): THREE.BufferGeometry {
  return mergeGeometries([box(0.62, 0.2, 2.0, 0, 0, 0), box(0.14, 0.2, 2.0, 0, 0.17, 0)]);
}

/** Toothed intake drum carried at the dredger's bow. */
export function drumGeometry(): THREE.BufferGeometry {
  const parts = [cylinder(1.25, 1.25, 7.0, 0, 0, 0, 'z', 24)];
  for (let r = 0; r < 7; r++) {
    for (let i = 0; i < 9; i++) {
      const b = box(0.7, 0.34, 0.5, 1.5, 0, -3 + r);
      b.rotateZ((i / 9 + r * 0.04) * Math.PI * 2);
      parts.push(b);
    }
  }
  return mergeGeometries(parts);
}

/** Mothcraft fuselage: humped thorax, lens cluster, curled segmented abdomen. Faces -x. */
export function mothcraftBody(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blob = (x: number, y: number, sx: number, sy: number, sz: number) => {
    const g = new THREE.SphereGeometry(1, 20, 14);
    g.scale(sx, sy, sz);
    g.translate(x, y, 0);
    parts.push(g);
  };
  blob(0, 0.15, 1.45, 0.95, 0.95);
  blob(-1.35, -0.1, 0.75, 0.62, 0.66);
  for (let i = 0; i < 6; i++) {
    const a = i * 0.21;
    blob(1.2 + i * 0.52, 0.12 - 0.5 * Math.sin(a) * i * 0.32, 0.46 - i * 0.03, 0.55 - i * 0.065, 0.55 - i * 0.065);
  }
  for (const z of [-0.5, 0.5]) {
    for (let i = 0; i < 3; i++) {
      const leg = cylinder(0.05, 0.03, 1.5, 0, -0.7, 0, 'y', 6);
      leg.rotateX(z > 0 ? -0.5 : 0.5);
      leg.rotateZ(-0.35 + i * 0.35);
      leg.translate(-0.5 + i * 0.55, -0.45, z);
      parts.push(leg);
    }
  }
  return mergeGeometries(parts);
}

/** Broad scalloped membrane wing, root at the origin, spanning +z. */
export function mothWing(span: number, chord: number): THREE.BufferGeometry {
  return surface(14, 12, (u, v, out) => {
    const lead = -chord * 0.35 + 0.55 * chord * v * v;
    const c = chord * (0.45 + 0.75 * Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.8)) * (1 - 0.55 * Math.pow(v, 5));
    const scallop = u > 0.95 ? 0.16 * Math.abs(Math.sin(v * Math.PI * 4)) : 0;
    out.set(lead + (u - scallop) * c, 0.13 * Math.sin(u * Math.PI) - 0.2 * v * v, span * v);
  });
}

export function crystalGeometry(): THREE.BufferGeometry {
  return mergeVertices(new THREE.OctahedronGeometry(1, 0).scale(0.45, 1, 0.45).toNonIndexed());
}
