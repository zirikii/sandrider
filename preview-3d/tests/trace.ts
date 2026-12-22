import { planHold } from '../src/sim/autopilot';
import { Rng } from '../src/sim/rng';
import { SandriderSim } from '../src/sim/sim';
import { TUNING } from '../src/sim/tuning';

export interface Trace {
  seed: number;
  /** Ticks at which the button toggles, starting released. */
  toggles: number[];
  /** Every 60 ticks: x, y, vx, vy, pressure, score, combo, run. */
  samples: number[][];
  events: string[];
}

export function makeToggles(seed: number, ticks: number): number[] {
  const rng = new Rng(seed * 31 + 7);
  const out: number[] = [];
  for (let t = 20; t < ticks; ) {
    out.push(t);
    t += Math.floor(rng.range(15, 130));
  }
  return out;
}

export function pilotToggles(seed: number, ticks: number): number[] {
  const sim = new SandriderSim(seed, TUNING);
  const out: number[] = [];
  for (let i = 0; i < ticks; i++) {
    if (i % 6 === 0) {
      const hold = planHold(sim);
      if (hold !== sim.hold) out.push(i);
      sim.hold = hold;
    }
    sim.step();
  }
  return out;
}

export function runTrace(seed: number, toggles: number[], ticks: number): Trace {
  const sim = new SandriderSim(seed, TUNING);
  const samples: number[][] = [];
  const events: string[] = [];
  let k = 0;
  for (let i = 0; i < ticks; i++) {
    if (toggles[k] === i) {
      sim.hold = !sim.hold;
      k++;
    }
    sim.step();
    for (const e of sim.drainEvents()) events.push(`${e.tick}:${e.type}:${e.kind}`);
    if (i % 60 === 59) samples.push([sim.x, sim.y, sim.vx, sim.vy, sim.pressure, sim.score, sim.combo, sim.run]);
  }
  return { seed, toggles, samples, events };
}
