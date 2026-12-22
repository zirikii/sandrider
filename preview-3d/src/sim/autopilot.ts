import type { HazardKind } from './hazards';
import type { SandriderSim } from './sim';

export interface AutopilotGoal {
  /** When set, the pilot steers into this hazard instead of around it. */
  crashInto?: HazardKind;
}

const HOLDS = [0, 0.15, 0.35, 0.65, 1.1];
const RELEASES = [0.5, 1.2, 2];
const HORIZON = 2.8;

/**
 * Look-ahead player: rolls candidate hold/release rhythms through a copy of the
 * real simulation and returns the button state that starts the best one.
 */
export function planHold(sim: SandriderSim, goal: AutopilotGoal = {}): boolean {
  if (sim.phase !== 'running') return false;
  let bestValue = -Infinity;
  let bestHold = false;
  for (const lead of [0, 0.2, 0.55]) {
    for (const hold of HOLDS) {
      if (hold === 0 && lead > 0) continue;
      for (const release of RELEASES) {
        if (hold === 0 && release !== RELEASES[0]) continue;
        const value = rollout(sim, lead, hold, release, goal);
        if (value > bestValue) {
          bestValue = value;
          bestHold = lead === 0 && hold > 0;
        }
      }
    }
  }
  return bestHold;
}

function rollout(src: SandriderSim, lead: number, hold: number, release: number, goal: AutopilotGoal): number {
  const s = src.cloneForPlanning();
  s.spawning = false;
  const start = s.score;
  const steps = Math.round(HORIZON * s.t.tickRate);
  let value = 0;
  for (let i = 0; i < steps; i++) {
    const time = i / s.t.tickRate - lead;
    s.hold = time >= 0 && (time < hold || (time > hold + release && time < hold * 2 + release));
    s.step();
    if (s.phase === 'crashed') {
      if (goal.crashInto && s.crashKind === goal.crashInto) return 1e6 - i * 100;
      return -1e6 + i * 100;
    }
  }
  for (const e of s.events) if (e.type === 'sloppy') value -= 600;
  return value + (s.score - start) + s.combo * 350;
}
