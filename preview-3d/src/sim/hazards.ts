import type { DuneField } from './dunes';
import { Rng } from './rng';
import type { Tuning } from './tuning';

/** ridge: basalt you must clear from above. shelf: buried basalt you must stay above. */
export type HazardKind = 'ridge' | 'shelf' | 'dredger' | 'mothcraft';

export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  /** Half width at the base (or radius for mothcraft). */
  halfW: number;
  /** Half width at the top. */
  halfTop: number;
  /** Lower and upper extents relative to y. */
  bottom: number;
  top: number;
  vx: number;
  phase: number;
  baseY: number;
  minClearance: number;
  nearMissed: boolean;
}

export interface Lumen {
  id: number;
  x: number;
  y: number;
  taken: boolean;
}

export function createHazard(id: number, kind: HazardKind, x: number, dunes: DuneField, rng: Rng): Hazard {
  const h: Hazard = {
    id, kind, x, y: dunes.height(x),
    halfW: 0, halfTop: 0, bottom: 0, top: 0,
    vx: 0, phase: rng.range(0, Math.PI * 2), baseY: 0,
    minClearance: 1e9, nearMissed: false,
  };
  switch (kind) {
    case 'ridge':
      h.halfW = rng.range(6, 8.5);
      h.halfTop = rng.range(2, 3.2);
      h.bottom = -34;
      h.top = rng.range(3, 6);
      break;
    case 'shelf':
      h.halfW = rng.range(13, 19);
      h.halfTop = h.halfW * 0.72;
      h.bottom = -40;
      h.top = -rng.range(7, 8.5);
      break;
    case 'dredger':
      h.halfW = 7.6;
      h.halfTop = 6.2;
      h.bottom = -0.6;
      h.top = 8.6;
      h.vx = rng.range(-3.2, -1.2);
      break;
    case 'mothcraft':
      h.halfW = 2.7;
      h.halfTop = 2.7;
      h.baseY = rng.range(13, 20);
      h.vx = rng.range(-5, -2);
      h.y += h.baseY;
      break;
    default: {
      const never: never = kind;
      throw new Error(`unknown hazard ${String(never)}`);
    }
  }
  return h;
}

export function advanceHazard(h: Hazard, dt: number, dunes: DuneField): void {
  if (h.vx === 0) return;
  h.x += h.vx * dt;
  if (h.kind === 'mothcraft') {
    h.phase += dt * 1.7;
    h.y = dunes.height(h.x) * 0.5 + h.baseY + 2.2 * Math.sin(h.phase);
  } else {
    h.y = dunes.height(h.x);
  }
}

/** Signed distance from a point to the hazard's solid (negative inside). */
export function hazardDistance(h: Hazard, px: number, py: number): number {
  const dx = px - h.x;
  const dy = py - h.y;
  if (h.kind === 'mothcraft') return Math.sqrt(dx * dx + dy * dy) - h.halfW;
  // Symmetric trapezoid, folded onto its right half.
  const ax = Math.abs(dx);
  const ex = h.halfTop - h.halfW;
  const ey = h.top - h.bottom;
  const len = Math.sqrt(ex * ex + ey * ey);
  const nx = ey / len;
  const ny = -ex / len;
  const side = (ax - h.halfW) * nx + (dy - h.bottom) * ny;
  const inside = Math.max(side, dy - h.top, h.bottom - dy);
  if (inside <= 0) return inside;
  let u = ((ax - h.halfW) * ex + (dy - h.bottom) * ey) / (len * len);
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const sx = ax - (h.halfW + ex * u);
  const sy = dy - (h.bottom + ey * u);
  let d2 = sx * sx + sy * sy;
  if (ax <= h.halfTop) d2 = Math.min(d2, (dy - h.top) * (dy - h.top));
  if (ax <= h.halfW) d2 = Math.min(d2, (dy - h.bottom) * (dy - h.bottom));
  return Math.sqrt(d2);
}

/** Deterministic course: placement depends only on the seed and distance. */
export class Spawner {
  nextHazardX: number;
  nextLumenX: number;
  nextId = 1;
  private lastKind: HazardKind | '' = '';

  constructor(public rng: Rng, private readonly t: Tuning) {
    this.nextHazardX = t.firstHazardX;
    this.nextLumenX = t.firstLumenX;
  }

  clone(): Spawner {
    const s = new Spawner(new Rng(this.rng.state), this.t);
    s.nextHazardX = this.nextHazardX;
    s.nextLumenX = this.nextLumenX;
    s.nextId = this.nextId;
    s.lastKind = this.lastKind;
    return s;
  }

  fill(headX: number, dunes: DuneField, hazards: Hazard[], lumens: Lumen[]): void {
    const t = this.t;
    while (this.nextHazardX < headX + t.spawnAhead) {
      const roll = this.rng.next();
      let kind: HazardKind = roll < 0.3 ? 'ridge' : roll < 0.5 ? 'shelf' : roll < 0.77 ? 'dredger' : 'mothcraft';
      if (kind === this.lastKind) kind = kind === 'dredger' ? 'ridge' : 'dredger';
      this.lastKind = kind;
      hazards.push(createHazard(this.nextId++, kind, this.nextHazardX, dunes, this.rng));
      const ramp = Math.min(1, this.nextHazardX / t.hazardGapRampMeters);
      const gap = t.hazardGapStart + (t.hazardGapEnd - t.hazardGapStart) * ramp;
      this.nextHazardX += gap * this.rng.range(0.85, 1.3);
    }
    while (this.nextLumenX < headX + t.spawnAhead) {
      const x = this.nextLumenX;
      lumens.push({ id: this.nextId++, x, y: dunes.height(x) + this.rng.range(8, 17), taken: false });
      this.nextLumenX += this.rng.range(t.lumenGapMin, t.lumenGapMax);
    }
  }
}
