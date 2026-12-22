import type { Game } from './game';
import type { InputState } from './input';
import { planHold } from './sim/autopilot';
import type { AutopilotGoal } from './sim/autopilot';
import type { HazardKind } from './sim/hazards';

/** Installed only with ?test. Time stands still until a test advances it. */
export function installTestApi(game: Game, input: InputState, errors: string[]) {
  const { sim } = game;
  let ticks = 0;
  let planned = false;
  const api = {
    errors,
    reset(seed: number, o: { spawning?: boolean } = {}) {
      game.reset(seed);
      if (o.spawning === false) {
        sim.spawning = false;
        sim.hazards.length = 0;
        sim.lumens.length = 0;
      }
      game.play();
    },
    state() {
      return {
        tick: sim.tick, run: sim.run, phase: sim.phase, x: sim.x, y: sim.y, vx: sim.vx, vy: sim.vy, depth: sim.depth,
        airborne: sim.airborne, pressure: sim.pressure, combo: sim.combo, bestCombo: sim.bestCombo, multiplier: sim.multiplier,
        score: sim.score, best: sim.best, boost: sim.boostTimer, timeScale: sim.timeScale, crashKind: sim.crashKind,
        held: input.held, counts: { ...game.counts }, hazards: sim.hazards.map((h) => ({ ...h })),
      };
    },
    /** Advance using real keyboard/pointer state. */
    advance(seconds: number) {
      sim.hold = input.held;
      for (let t = 0; t < seconds - 1e-9; t += 1 / 60) game.advance(1 / 60);
      return api.state();
    },
    /** What the look-ahead pilot would do with the button right now. */
    plan: (goal: AutopilotGoal = {}) => planHold(sim, goal),
    /** Advance with the look-ahead pilot pressing the button, then draw one frame. */
    pilotFrame(dt: number, goal: AutopilotGoal = {}, draw = true) {
      game.advance(dt, () => {
        if (ticks++ % 6 === 0) planned = planHold(sim, goal);
        sim.hold = planned;
      });
      if (draw) game.render(dt);
      return api.state();
    },
    render(dt = 1 / 60) {
      game.render(dt);
      return game.stats;
    },
    placeHead(o: { x?: number; altitude?: number; vx?: number; vy?: number }) {
      if (o.x !== undefined) sim.x = o.x;
      if (o.altitude !== undefined) {
        sim.y = sim.dunes.height(sim.x) + o.altitude;
        sim.airborne = o.altitude > 0;
        sim.airTime = sim.airborne ? 1 : 0;
      }
      if (o.vx !== undefined) sim.vx = o.vx;
      if (o.vy !== undefined) sim.vy = o.vy;
    },
    slope: (x: number) => sim.dunes.slope(x),
    height: (x: number) => sim.dunes.height(x),
    spawnHazard: (kind: HazardKind, x: number) => sim.spawnHazard(kind, x),
    spawnSpice: (x: number, y: number) => sim.spawnLumen(x, y),
  };
  window.__SANDRIDER_TEST__ = api;
  return api;
}

export type TestApi = ReturnType<typeof installTestApi>;

declare global {
  interface Window {
    __SANDRIDER_TEST__: TestApi;
  }
}
