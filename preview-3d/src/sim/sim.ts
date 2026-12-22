import { DuneField } from './dunes';
import { advanceHazard, createHazard, hazardDistance, Spawner } from './hazards';
import type { Hazard, HazardKind, Lumen } from './hazards';
import { mixSeed, Rng } from './rng';
import type { Tuning } from './tuning';

export type SimEventType =
  | 'breach' | 'dive' | 'clean' | 'perfect' | 'sloppy'
  | 'lumen' | 'nearMiss' | 'crash' | 'restart';

export interface SimEvent {
  type: SimEventType;
  tick: number;
  x: number;
  y: number;
  /** breach: vertical speed; dive: impact speed; clean/perfect/lumen/nearMiss: points. */
  value: number;
  kind: HazardKind | '';
}

const DEG = 180 / Math.PI;
const TRAIL_STEP = 0.35;

/**
 * Fixed-tick arcade simulation in the x/y plane. Has no rendering dependency.
 * Mirrored in unity/Assets/Scripts/Core/SandriderSim.cs; the parity test
 * compares both against the same golden trace, so change them together.
 */
export class SandriderSim {
  dunes: DuneField;
  spawner: Spawner;
  hazards: Hazard[] = [];
  lumens: Lumen[] = [];
  events: SimEvent[] = [];

  tick = 0;
  run = 0;
  phase: 'running' | 'crashed' = 'running';
  crashTimer = 0;
  crashKind: HazardKind | '' = '';

  hold = false;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  pressure = 0;
  airborne = true;
  airTime = 0;
  boostTimer = 0;
  slowmoTimer = 0;
  hitStopTimer = 0;
  timeScale = 1;

  combo = 0;
  bestCombo = 0;
  score = 0;
  best = 0;
  lastScore = 0;
  spawning = true;

  /** Head path, newest last; [x, y] pairs at least TRAIL_STEP apart. */
  trail: number[] = [];

  constructor(public seed: number, readonly t: Tuning) {
    this.dunes = new DuneField(seed, t);
    this.spawner = new Spawner(new Rng(seed), t);
    this.startRun();
  }

  get multiplier(): number {
    return 1 + this.combo;
  }

  get depth(): number {
    return this.dunes.height(this.x) - this.y;
  }

  reset(seed: number): void {
    this.seed = seed >>> 0;
    this.run = 0;
    this.tick = 0;
    this.best = 0;
    this.lastScore = 0;
    this.spawning = true;
    this.startRun();
  }

  private startRun(): void {
    const t = this.t;
    const runSeed = mixSeed(this.seed, this.run + 1);
    this.dunes = new DuneField(runSeed, t);
    this.spawner = new Spawner(new Rng(mixSeed(runSeed, 77)), t);
    this.hazards = [];
    this.lumens = [];
    this.events = [];
    this.phase = 'running';
    this.crashTimer = 0;
    this.crashKind = '';
    this.x = 0;
    this.y = this.dunes.height(0) + 7;
    this.vx = t.cruiseSpeed;
    this.vy = 6;
    this.pressure = 0;
    this.airborne = true;
    this.airTime = 0;
    this.boostTimer = 0;
    this.slowmoTimer = 0;
    this.hitStopTimer = 0;
    this.timeScale = 1;
    this.combo = 0;
    this.bestCombo = 0;
    this.score = 0;
    this.trail = [];
    const length = t.segmentCount * t.segmentSpacing + 4;
    for (let d = length; d >= 0; d -= TRAIL_STEP) {
      this.trail.push(-d, this.dunes.height(-d) + 7 - d * 0.35);
    }
    if (this.spawning) this.spawner.fill(0, this.dunes, this.hazards, this.lumens);
  }

  /** Copy for look-ahead planning; the trail is not needed there. */
  cloneForPlanning(): SandriderSim {
    const c = Object.create(SandriderSim.prototype) as SandriderSim;
    Object.assign(c, this);
    c.hazards = this.hazards.map((h) => ({ ...h }));
    c.lumens = this.lumens.map((l) => ({ ...l }));
    c.spawner = this.spawner.clone();
    c.events = [];
    c.trail = [];
    return c;
  }

  spawnHazard(kind: HazardKind, x: number): Hazard {
    const h = createHazard(this.spawner.nextId++, kind, x, this.dunes, this.spawner.rng);
    this.hazards.push(h);
    return h;
  }

  spawnLumen(x: number, y: number): Lumen {
    const l: Lumen = { id: this.spawner.nextId++, x, y, taken: false };
    this.lumens.push(l);
    return l;
  }

  private emit(type: SimEventType, value: number, kind: HazardKind | '' = ''): void {
    this.events.push({ type, tick: this.tick, x: this.x, y: this.y, value, kind });
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  step(): void {
    const t = this.t;
    const real = 1 / t.tickRate;
    this.tick++;

    if (this.phase === 'crashed') {
      this.timeScale = 0;
      this.crashTimer -= real;
      if (this.crashTimer <= 1e-9) {
        this.run++;
        this.startRun();
        this.emit('restart', this.lastScore);
      }
      return;
    }

    this.timeScale = 1;
    if (this.slowmoTimer > 0) {
      this.slowmoTimer -= real;
      this.timeScale = t.lumenSlowmoScale;
    }
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= real;
      this.timeScale = t.hitStopScale;
    }
    const dt = real * this.timeScale;

    this.integrate(dt);
    this.crossSurface();
    this.pushTrail();
    this.collectLumens();
    this.collide(dt);
    if (this.phase !== 'running') return;

    if (this.spawning) this.spawner.fill(this.x, this.dunes, this.hazards, this.lumens);
    const cull = this.x - t.cullBehind;
    if (this.hazards.length > 0 && this.hazards[0].x < cull) this.hazards.shift();
    if (this.lumens.length > 0 && this.lumens[0].x < cull) this.lumens.shift();
  }

  private integrate(dt: number): void {
    const t = this.t;
    const cruise = Math.min(t.cruiseSpeedMax, t.cruiseSpeed + this.x * t.cruiseGainPerMeter);
    if (this.boostTimer > 0) this.boostTimer -= dt;
    const relax = this.boostTimer > 0 ? t.speedRelax * 0.25 : t.speedRelax;
    this.vx += (cruise - this.vx) * relax * dt;
    this.vx = clamp(this.vx, t.speedMin, t.speedMax);

    if (this.airborne) {
      this.airTime += dt;
      this.vy -= (t.airGravity + (this.hold ? t.airDiveAccel : 0)) * dt;
    } else {
      const depth = Math.max(0, this.depth);
      let ay: number;
      if (this.hold) {
        ay = -t.sandDigAccel - this.vy * t.sandDigDrag;
        this.pressure = Math.min(
          1,
          this.pressure + t.pressureChargeRate * (0.35 + 0.65 * Math.min(1, depth / t.maxDepth)) * dt,
        );
      } else {
        ay = t.sandRiseAccel + this.pressure * t.sandPressureAccel - this.vy * t.sandRiseDrag;
        this.pressure = Math.max(0, this.pressure - t.pressureLeakRate * dt);
      }
      if (depth > t.softFloorDepth) {
        ay += (depth - t.softFloorDepth) * t.softFloorStiffness;
        if (this.vy < 0) ay -= this.vy * t.softFloorDamping;
      }
      this.vy += ay * dt;
    }
    this.vy = clamp(this.vy, -t.verticalSpeedMax, t.verticalSpeedMax);

    const x0 = this.x;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.score += (this.x - x0) * t.scorePerMeter;

    const floor = this.dunes.height(this.x) - t.maxDepth;
    if (this.y < floor) {
      this.y = floor;
      if (this.vy < 0) this.vy = 0;
    }
  }

  private crossSurface(): void {
    const t = this.t;
    const depth = this.depth;
    if (this.airborne) {
      if (depth <= 0) return;
      this.airborne = false;
      const slope = this.dunes.slope(this.x);
      const angle = Math.abs(Math.atan2(this.vy, this.vx) - Math.atan(slope)) * DEG;
      const impact = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
      this.emit('dive', impact);
      if (this.airTime >= t.minAirTime) this.gradeLanding(slope, angle);
      this.airTime = 0;
      return;
    }
    if (depth >= 0) return;
    this.airborne = true;
    this.airTime = 0;
    const slope = this.dunes.slope(this.x);
    if (this.vy > 0) {
      this.vy += this.pressure * t.breachImpulse + Math.max(0, slope) * this.vx * t.breachSlopeGain;
    }
    this.pressure = 0;
    this.emit('breach', this.vy);
  }

  private gradeLanding(slope: number, angle: number): void {
    const t = this.t;
    if (slope <= -t.cleanMinDownSlope && angle <= t.cleanMaxAngleDeg) {
      const perfect = angle <= t.perfectMaxAngleDeg;
      this.combo = Math.min(t.comboMax, this.combo + 1);
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.vx = Math.min(t.speedMax, this.vx + (perfect ? t.perfectSpeedBoost : t.cleanSpeedBoost));
      this.award(perfect ? 'perfect' : 'clean', perfect ? t.scorePerfect : t.scoreClean);
    } else if (angle >= t.sloppyMinAngleDeg) {
      this.combo = 0;
      this.vx = Math.max(t.speedMin, this.vx * t.sloppySpeedKeep);
      this.emit('sloppy', angle);
    }
  }

  private award(type: SimEventType, base: number, kind: HazardKind | '' = ''): void {
    const points = base * this.multiplier;
    this.score += points;
    this.emit(type, points, kind);
  }

  private collectLumens(): void {
    const t = this.t;
    const reach = t.lumenRadius + t.headRadius;
    for (const l of this.lumens) {
      if (l.taken) continue;
      const dx = l.x - this.x;
      const dy = l.y - this.y;
      if (dx * dx + dy * dy > reach * reach) continue;
      l.taken = true;
      this.vx = Math.min(t.speedMax, this.vx + t.lumenSpeedBoost);
      this.boostTimer = t.lumenBoostTime;
      this.slowmoTimer = t.lumenSlowmoTime;
      this.award('lumen', t.scoreLumen);
    }
  }

  private collide(dt: number): void {
    const t = this.t;
    for (const h of this.hazards) {
      advanceHazard(h, dt, this.dunes);
      if (Math.abs(h.x - this.x) > 40) continue;
      const clearance = hazardDistance(h, this.x, this.y) - t.headRadius;
      if (clearance <= 0) {
        this.crash(h.kind);
        return;
      }
      if (clearance < h.minClearance) {
        h.minClearance = clearance;
      } else if (
        !h.nearMissed && this.x > h.x &&
        h.minClearance < t.nearMissDistance && clearance > h.minClearance + 0.15
      ) {
        h.nearMissed = true;
        this.hitStopTimer = t.hitStopTime;
        this.award('nearMiss', t.scoreNearMiss, h.kind);
      }
    }
  }

  private crash(kind: HazardKind): void {
    this.phase = 'crashed';
    this.crashKind = kind;
    this.crashTimer = this.t.restartDelay;
    this.lastScore = this.score;
    this.best = Math.max(this.best, this.score);
    this.emit('crash', this.score, kind);
  }

  private pushTrail(): void {
    const n = this.trail.length;
    if (n >= 2) {
      const dx = this.x - this.trail[n - 2];
      const dy = this.y - this.trail[n - 1];
      if (dx * dx + dy * dy < TRAIL_STEP * TRAIL_STEP) return;
    }
    this.trail.push(this.x, this.y);
    const max = Math.ceil((this.t.segmentCount * this.t.segmentSpacing + 6) / TRAIL_STEP) * 2;
    if (this.trail.length > max * 2) this.trail.splice(0, this.trail.length - max);
  }

  /** Arc-length sample of the body path behind the head; out = [x, y]. */
  sampleBody(distances: ArrayLike<number>, out: Float64Array): void {
    const tr = this.trail;
    let i = tr.length - 2;
    let px = this.x;
    let py = this.y;
    let walked = 0;
    for (let s = 0; s < distances.length; s++) {
      const target = distances[s];
      for (;;) {
        if (i < 0) {
          out[s * 2] = px - (target - walked);
          out[s * 2 + 1] = py;
          break;
        }
        const dx = tr[i] - px;
        const dy = tr[i + 1] - py;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (walked + len >= target && len > 1e-9) {
          const u = (target - walked) / len;
          out[s * 2] = px + dx * u;
          out[s * 2 + 1] = py + dy * u;
          break;
        }
        walked += len;
        px = tr[i];
        py = tr[i + 1];
        i -= 2;
      }
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
