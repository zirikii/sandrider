import * as THREE from 'three';
import { ProceduralAudio } from './audio/audio';
import { SandriderSim } from './sim/sim';
import type { SimEvent } from './sim/sim';
import { TUNING } from './sim/tuning';
import { Hud } from './ui/hud';
import { AdaptiveCamera } from './world/camera';
import { FOG_COLOR, installAtmosphere, KEY_DIR, loadTextures, shared, SUN_COLOR } from './world/common';
import type { TextureSet } from './world/common';
import { HazardViews } from './world/hazards';
import { LumenViews } from './world/lumens';
import { Effects } from './world/particles';
import { PostStack } from './world/post';
import { SkarnView } from './world/skarn';
import { makeSky, TerrainView } from './world/terrain';

export interface GameOptions {
  seed: number;
  /** Pixel ratio; lower is faster. */
  scale: number;
  shadows: number;
  samples: number;
}

const STEP = 1 / TUNING.tickRate;

/** Owns the simulation and turns its state and events into pictures and sound. */
export class Game {
  readonly sim: SandriderSim;
  readonly hud: Hud;
  readonly audio = new ProceduralAudio();
  readonly counts: Record<string, number> = {};
  playing = false;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new AdaptiveCamera();
  private readonly key = new THREE.DirectionalLight(SUN_COLOR, 4.6);
  private terrain!: TerrainView;
  private skarn!: SkarnView;
  private hazards!: HazardViews;
  private lumens!: LumenViews;
  private fx!: Effects;
  private post!: PostStack;
  private time = 0;
  private acc = 0;

  constructor(private readonly canvas: HTMLCanvasElement, hudRoot: HTMLElement, private readonly o: GameOptions) {
    this.sim = new SandriderSim(o.seed, TUNING);
    this.hud = new Hud(hudRoot);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = o.shadows > 0;
    this.renderer.toneMapping = THREE.NoToneMapping;
  }

  async load(): Promise<void> {
    installAtmosphere();
    const tex: TextureSet = await loadTextures(this.renderer);
    this.scene.fog = new THREE.FogExp2(FOG_COLOR, 0.003);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromEquirectangular(tex.sky_dusk).texture;
    this.scene.environmentIntensity = 0.75;
    pmrem.dispose();

    this.key.castShadow = this.o.shadows > 0;
    this.key.shadow.mapSize.set(this.o.shadows || 1, this.o.shadows || 1);
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.06;
    const s = this.key.shadow.camera;
    s.left = -48; s.right = 48; s.top = 42; s.bottom = -42; s.near = 1; s.far = 220;
    const fill = new THREE.DirectionalLight(0x8094c8, 0.75);
    fill.position.set(-0.4, 0.5, 1);
    this.scene.add(this.key, this.key.target, fill, new THREE.HemisphereLight(0xb08a90, 0x6a3a1c, 0.7));

    this.terrain = new TerrainView(tex);
    this.skarn = new SkarnView(tex, TUNING.segmentCount, TUNING.segmentSpacing);
    this.hazards = new HazardViews(tex);
    this.lumens = new LumenViews(tex);
    this.fx = new Effects(tex);
    this.scene.add(makeSky(tex), this.terrain.group, this.skarn.group, this.hazards.group, this.lumens.group, this.fx.group);
    this.post = new PostStack(this.renderer, this.scene, this.cam.camera, this.o.samples);
    this.resize();
    this.rebuild();
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.cam.camera.aspect = w / h;
    this.post.setSize(w, h, this.o.scale);
  }

  /** Rebuild everything derived from the current run's dunes. */
  private rebuild(): void {
    this.terrain.setDunes(this.sim.dunes);
    this.terrain.update(this.sim.x, 0);
    this.hazards.clear();
    this.fx.clear();
    this.cam.snap(this.sim);
  }

  reset(seed: number): void {
    this.sim.reset(seed);
    this.acc = 0;
    for (const k of Object.keys(this.counts)) delete this.counts[k];
    this.rebuild();
  }

  play(): void {
    if (this.playing) return;
    this.playing = true;
    this.hud.setPlaying(true);
  }

  /** Advance by real seconds, in whole simulation ticks. */
  advance(dt: number, onTick?: () => void): void {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP - 1e-9) {
      this.acc -= STEP;
      onTick?.();
      this.sim.step();
      for (const e of this.sim.drainEvents()) this.handle(e);
    }
  }

  private handle(e: SimEvent): void {
    this.counts[e.type] = (this.counts[e.type] ?? 0) + 1;
    const { sim, fx, cam, post } = this;
    if (this.playing) {
      this.hud.onEvent(e);
      this.audio.onEvent(e, sim.combo);
    }
    switch (e.type) {
      case 'breach':
        fx.breach(e.x, e.y, sim.dunes.slope(e.x), Math.max(8, e.value), sim.vx);
        cam.addTrauma(Math.min(0.55, e.value / 70));
        cam.punch(e.value > TUNING.bigBreachSpeed ? -1 : -0.4);
        break;
      case 'dive':
        fx.dive(e.x, e.y, e.value, sim.vx, false);
        cam.addTrauma(0.24);
        break;
      case 'clean':
      case 'perfect':
        fx.dive(e.x, e.y, 26, sim.vx, true);
        cam.punch(1);
        post.pulse(0xffa040, 0.1);
        break;
      case 'lumen':
        fx.lumenBurst(e.x, e.y, sim.vx);
        cam.punch(1.4);
        post.pulse(0x6090ff, 0.16);
        break;
      case 'nearMiss':
        fx.nearMiss(e.x, e.y, sim.airborne ? -1 : 1);
        cam.addTrauma(0.45);
        post.pulse(0x50e0d0, 0.1);
        break;
      case 'sloppy':
        cam.addTrauma(0.5);
        break;
      case 'crash':
        fx.impact(e.x, e.y, sim.vx, sim.vy);
        cam.addTrauma(1);
        post.pulse(0xff5020, 0.5);
        break;
      case 'restart':
        this.rebuild();
        break;
      default: {
        const never: never = e.type;
        throw new Error(`unknown event ${String(never)}`);
      }
    }
  }

  render(dt: number): void {
    const { sim } = this;
    // Effects keep moving a little through hit-stop and the crash freeze so those read as impact, not lag.
    const fxDt = dt * Math.max(sim.timeScale, sim.phase === 'crashed' ? 0.45 : 0.12);
    this.time += fxDt;
    shared.uTime.value = this.time;
    this.terrain.update(sim.x, 2);
    this.skarn.update(sim, this.time, Math.max(fxDt, 1e-4));
    this.hazards.sync(sim, this.time);
    this.cam.update(sim, dt);
    this.lumens.sync(sim, this.time, this.cam.camera);
    this.fx.ambient(fxDt, {
      x: sim.x, y: sim.y, vx: sim.vx, vy: sim.vy, depth: sim.depth, boost: sim.boostTimer > 0, dunes: sim.dunes, camX: sim.x,
      dredgers: sim.hazards.filter((h) => h.kind === 'dredger'),
    });
    this.fx.update(fxDt, sim.dunes);

    this.key.target.position.set(sim.x + 14, sim.dunes.height(sim.x + 14), -4);
    this.key.position.copy(this.key.target.position).addScaledVector(KEY_DIR, 110);
    this.post.speed = Math.max(0, (sim.vx - 38) / 30) * 0.8;
    this.post.desat = sim.phase === 'crashed' ? 0.65 : 0;
    this.hud.update(sim, dt);
    if (this.playing) this.audio.update(sim);
    this.post.render(this.time, dt);
  }

  get stats(): { calls: number; triangles: number; programs: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, programs: this.renderer.info.programs?.length ?? 0 };
  }
}
