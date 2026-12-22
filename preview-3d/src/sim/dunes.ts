import { Rng } from './rng';
import type { Tuning } from './tuning';

const TAU = Math.PI * 2;

/**
 * Dune surface. `height(x)` is the gameplay profile the physics rides on;
 * `height3(x, z)` extends it into depth and equals `height(x)` at z = 0.
 * Mirrored in unity/Assets/Scripts/Core/DuneField.cs.
 */
export class DuneField {
  private readonly p0: number;
  private readonly p1: number;
  private readonly p2: number;
  private readonly p3: number;

  constructor(seed: number, private readonly t: Tuning) {
    const rng = new Rng(seed);
    this.p0 = rng.range(0, TAU);
    this.p1 = rng.range(0, TAU);
    this.p2 = rng.range(0, TAU);
    this.p3 = rng.range(0, TAU);
  }

  height(x: number): number {
    const t = this.t;
    const long = Math.sin((x * TAU) / t.duneLongWave + this.p0);
    const swell = 0.82 + 0.18 * Math.sin((x * TAU) / 523 + this.p3);
    const a = (x * TAU) / t.duneMainWave + this.p1;
    // Positive skew leans crests forward: long windward climb, steep slip face.
    const main = Math.sin(a - t.duneMainSkew * Math.sin(a + 0.6));
    const minor = Math.sin((x * TAU) / t.duneMinorWave + this.p2);
    return t.duneLongAmp * long + t.duneMainAmp * swell * main + t.duneMinorAmp * minor;
  }

  slope(x: number): number {
    const e = 0.05;
    return (this.height(x + e) - this.height(x - e)) / (2 * e);
  }

  height3(x: number, z: number): number {
    const az = Math.abs(z);
    const shift = z * 0.42 + 11 * (Math.sin(z * 0.023 + 1.3) - Math.sin(1.3));
    const far = smooth01((az - 18) / 200);
    const rise =
      far * (7 + 9 * Math.sin(x * 0.0113 + z * 0.017 + this.p2) + 5 * Math.sin(x * 0.021 - z * 0.031 + this.p3));
    return this.height(x + shift) * (1 + 0.35 * far) + rise;
  }
}

export function smooth01(v: number): number {
  const c = v < 0 ? 0 : v > 1 ? 1 : v;
  return c * c * (3 - 2 * c);
}
