import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { planHold } from '../../src/sim/autopilot';
import { hazardDistance } from '../../src/sim/hazards';
import type { HazardKind } from '../../src/sim/hazards';
import { SandriderSim } from '../../src/sim/sim';
import type { SimEvent } from '../../src/sim/sim';
import { TUNING as T } from '../../src/sim/tuning';
import { runTrace } from '../trace';
import type { Trace } from '../trace';

let sim: SandriderSim;

function run(seconds: number, hold = false): SimEvent[] {
  const events: SimEvent[] = [];
  sim.hold = hold;
  for (let i = 0; i < Math.round(seconds * T.tickRate); i++) {
    sim.step();
    events.push(...sim.drainEvents());
  }
  return events;
}

function emptyCourse(seed = 1): void {
  sim = new SandriderSim(seed, T);
  sim.spawning = false;
  sim.hazards = [];
  sim.lumens = [];
}

/** Put the head in flight just above a slope matching `want`, entering at `offsetDeg` from tangent. */
function approach(want: (slope: number) => boolean, offsetDeg: number): void {
  let x = 100;
  while (!want(sim.dunes.slope(x))) x += 0.5;
  const angle = Math.atan(sim.dunes.slope(x)) - (offsetDeg * Math.PI) / 180;
  Object.assign(sim, { x, y: sim.dunes.height(x) + 0.05, vx: 34, vy: 34 * Math.tan(angle), airborne: true, airTime: 1 });
}

beforeEach(() => emptyCourse());

describe('dive and breach', () => {
  it('holding digs down and builds pressure', () => {
    Object.assign(sim, { y: sim.dunes.height(sim.x) - 1, vy: 0, airborne: false });
    run(0.6, true);
    expect(sim.depth).toBeGreaterThan(5);
    expect(sim.pressure).toBeGreaterThan(0.2);
  });

  it('never digs past the bedrock floor', () => {
    run(0.5, true);
    for (let i = 0; i < 600; i++) {
      run(1 / T.tickRate, true);
      expect(sim.depth).toBeLessThanOrEqual(T.maxDepth + 0.3);
    }
  });

  it('a longer dive breaches harder', () => {
    const launch = (held: number) => {
      emptyCourse();
      Object.assign(sim, { x: 40, y: sim.dunes.height(40) - 1, vy: 0, airborne: false });
      run(held, true);
      const breach = run(4).find((e) => e.type === 'breach');
      return breach!.value;
    };
    expect(launch(0.9)).toBeGreaterThan(launch(0.12) + 5);
  });

  it('holding in the air falls faster', () => {
    sim.vy = 20;
    run(0.4, true);
    const held = sim.vy;
    emptyCourse();
    sim.vy = 20;
    run(0.4);
    expect(held).toBeLessThan(sim.vy - 10);
  });
});

describe('landings', () => {
  it('a clean entry on a falling slope raises the combo and speed', () => {
    approach((s) => s < -0.3, 18);
    const events = run(0.05);
    expect(events.map((e) => e.type)).toContain('clean');
    expect(sim.combo).toBe(1);
    expect(sim.vx).toBeGreaterThan(36);
  });

  it('a near-tangent entry is perfect', () => {
    approach((s) => s < -0.3, 5);
    expect(run(0.05).map((e) => e.type)).toContain('perfect');
  });

  it('chained entries multiply the points', () => {
    const points: number[] = [];
    for (let i = 0; i < 3; i++) {
      approach((s) => s < -0.3, 18);
      points.push(run(0.05).find((e) => e.type === 'clean')!.value);
    }
    expect(points).toEqual([200, 300, 400]);
  });

  it('a steep slam into a rising slope drops the combo and speed', () => {
    sim.combo = 4;
    approach((s) => s > 0.3, 65);
    expect(run(0.05).map((e) => e.type)).toContain('sloppy');
    expect(sim.combo).toBe(0);
    expect(sim.vx).toBeLessThan(30);
  });
});

describe('spice clouds', () => {
  it('boosts speed, slows time briefly and scores', () => {
    sim.spawnLumen(sim.x + 6, sim.y + 1);
    const vx = sim.vx;
    const events = run(0.15);
    expect(events.map((e) => e.type)).toContain('lumen');
    expect(sim.vx).toBeGreaterThan(vx + 6);
    expect(sim.timeScale).toBe(T.lumenSlowmoScale);
    run(T.lumenSlowmoTime + 0.05);
    expect(sim.timeScale).toBe(1);
  });
});

describe('hazards', () => {
  it.each<[HazardKind, number]>([['ridge', -5], ['shelf', -10], ['dredger', 3], ['mothcraft', 0]])('%s ends the run', (kind, dy) => {
    const h = sim.spawnHazard(kind, 200);
    const y = kind === 'mothcraft' ? h.y : sim.dunes.height(200) + dy;
    Object.assign(sim, { x: 200, y, airborne: dy >= 0 });
    const crash = run(0.02).find((e) => e.type === 'crash');
    expect(crash?.kind).toBe(kind);
    expect(sim.phase).toBe('crashed');
  });

  it('passing over a buried shelf is safe', () => {
    const h = sim.spawnHazard('shelf', 200);
    expect(hazardDistance(h, 200, h.y - 2)).toBeGreaterThan(T.headRadius);
  });

  it('skimming a hazard scores a near miss with hit-stop', () => {
    const h = sim.spawnHazard('ridge', 200);
    const top = h.y + h.top + T.headRadius + 1.2;
    Object.assign(sim, { x: 190, y: top, vx: 40, vy: 3.6, airborne: true });
    let sawStop = false;
    let near = false;
    for (let i = 0; i < 90; i++) {
      const events = run(1 / T.tickRate);
      near ||= events.some((e) => e.type === 'nearMiss');
      sawStop ||= sim.timeScale === T.hitStopScale;
    }
    expect(sim.phase).toBe('running');
    expect(near).toBe(true);
    expect(sawStop).toBe(true);
  });
});

describe('crash and restart', () => {
  it('restarts exactly 0.3s after the crash and keeps the best score', () => {
    sim.score = 1234;
    sim.spawnHazard('dredger', sim.x + 1).y = sim.y - 3;
    const crash = run(0.1).find((e) => e.type === 'crash')!;
    let restart: SimEvent | undefined;
    for (let i = 0; i < 60 && !restart; i++) restart = run(1 / T.tickRate).find((e) => e.type === 'restart');
    expect((restart!.tick - crash.tick) / T.tickRate).toBeCloseTo(0.3, 2);
    expect(sim.phase).toBe('running');
    expect(sim.score).toBeLessThan(5);
    expect(sim.best).toBeGreaterThanOrEqual(1234);
  });
});

describe('course', () => {
  it('score grows with distance', () => {
    run(1);
    const a = sim.score;
    run(1);
    expect(sim.score).toBeGreaterThan(a + 15);
  });

  it('is identical for the same seed and differs between seeds', () => {
    const layout = (seed: number) => {
      sim = new SandriderSim(seed, T);
      run(1);
      return [...sim.hazards, ...sim.lumens].map((o) => [o.id, o.x, o.y]);
    };
    expect(layout(9).length).toBeGreaterThan(1);
    expect(layout(9)).toEqual(layout(9));
    expect(layout(9)).not.toEqual(layout(10));
  });

  it.each([3, 4])('seed %i can be survived for 20 seconds', (seed) => {
    sim = new SandriderSim(seed, T);
    for (let i = 0; i < 20 * T.tickRate; i++) {
      if (i % 6 === 0) sim.hold = planHold(sim);
      sim.step();
    }
    expect(sim.run).toBe(0);
  }, 60_000);

  it('matches the golden trace shared with the Unity port', () => {
    const golden = JSON.parse(readFileSync(new URL('../../../shared/golden-trace.json', import.meta.url), 'utf8')) as { ticks: number; traces: Trace[] };
    for (const g of golden.traces) {
      const t = runTrace(g.seed, g.toggles, golden.ticks);
      expect(t.events).toEqual(g.events);
      t.samples.forEach((s, i) => s.forEach((v, j) => expect(v).toBeCloseTo(g.samples[i][j], 6)));
    }
  });
});
