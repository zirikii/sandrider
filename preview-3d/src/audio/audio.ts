import type { SandriderSim, SimEvent } from '../sim/sim';

const ROOT = 36.71;
const SCALE = [0, 1, 5, 7, 8, 12, 13, 17];
const semi = (n: number) => Math.pow(2, n / 12);

/** Fully synthesised score and effects: no samples. Layers open up as the combo climbs. */
export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private rumble!: GainNode;
  private rumbleFilter!: BiquadFilterNode;
  private wind!: GainNode;
  private pad!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private nextStep = 0;
  private step = 0;

  /** Must be called from a user gesture. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const c = new AudioContext();
    this.ctx = c;
    const comp = c.createDynamicsCompressor();
    this.master = c.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(comp).connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.rumbleFilter = this.filter('lowpass', 90);
    this.rumble = this.gain(0);
    this.loopNoise().connect(this.rumbleFilter).connect(this.rumble).connect(this.master);
    const sub = this.osc('sine', ROOT);
    sub.connect(this.rumble);
    this.wind = this.gain(0);
    this.loopNoise().connect(this.filter('bandpass', 900, 0.6)).connect(this.wind).connect(this.master);

    this.pad = this.filter('lowpass', 240, 3);
    const padGain = this.gain(0.055);
    for (const n of [12, 12.08, 19, 24.05]) this.osc('sawtooth', ROOT * semi(n)).connect(this.pad);
    this.pad.connect(padGain).connect(this.master);
    this.nextStep = c.currentTime + 0.1;
  }

  private gain(v: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    return g;
  }

  private filter(type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start();
    return o;
  }

  private loopNoise(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start();
    return s;
  }

  private tone(at: number, type: OscillatorType, f0: number, f1: number, len: number, vol: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + len);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + len);
  }

  private burst(at: number, type: BiquadFilterType, f0: number, f1: number, len: number, vol: number): void {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = this.filter(type, f0, 0.8);
    f.frequency.setValueAtTime(f0, at);
    f.frequency.exponentialRampToValueAtTime(f1, at + len);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f).connect(g).connect(this.master);
    s.start(at, Math.random());
    s.stop(at + len);
  }

  onEvent(e: SimEvent, combo: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const note = (n: number) => ROOT * 8 * semi(SCALE[n % SCALE.length]);
    switch (e.type) {
      case 'breach':
        this.burst(t, 'lowpass', 2600, 160, 1.1, Math.min(0.9, e.value / 45));
        this.tone(t, 'sine', 95, 28, 0.7, 0.7);
        break;
      case 'dive':
        this.burst(t, 'lowpass', 900, 70, 0.55, 0.5);
        this.tone(t, 'sine', 70, 24, 0.45, 0.6);
        break;
      case 'clean':
      case 'perfect':
        for (let i = 0; i < (e.type === 'perfect' ? 4 : 2); i++) this.tone(t + i * 0.06, 'triangle', note(combo + i * 2), note(combo + i * 2), 0.5, 0.2);
        break;
      case 'lumen':
        for (let i = 0; i < 6; i++) this.tone(t + i * 0.045, 'sine', note(i) * 2, note(i) * 2.02, 0.7, 0.13);
        break;
      case 'nearMiss':
        this.burst(t, 'bandpass', 5200, 700, 0.3, 0.6);
        this.tone(t, 'square', 1900, 420, 0.12, 0.09);
        break;
      case 'sloppy':
        this.burst(t, 'lowpass', 500, 60, 0.4, 0.7);
        break;
      case 'crash':
        this.burst(t, 'lowpass', 5000, 90, 0.7, 1);
        this.tone(t, 'sawtooth', 130, 22, 0.6, 0.6);
        break;
      case 'restart':
        this.tone(t, 'triangle', 110, 220, 0.2, 0.2);
        break;
      default: {
        const never: never = e.type;
        throw new Error(`unknown event ${String(never)}`);
      }
    }
  }

  update(sim: SandriderSim): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const deep = Math.max(0, Math.min(1, sim.depth / 12));
    this.rumble.gain.setTargetAtTime(sim.airborne ? 0.03 : 0.2 + deep * 0.4 + sim.pressure * 0.2, t, 0.06);
    this.rumbleFilter.frequency.setTargetAtTime(150 - deep * 80 + sim.pressure * 60, t, 0.08);
    this.wind.gain.setTargetAtTime(sim.airborne ? Math.min(0.22, sim.vx / 260) : 0.015, t, 0.1);
    this.pad.frequency.setTargetAtTime((220 + sim.combo * 190) * (sim.airborne ? 1.5 : 0.7), t, 0.15);

    const beat = 60 / (108 + sim.combo * 3) / 4;
    if (this.nextStep < t - 0.5) this.nextStep = t;
    while (this.nextStep < t + 0.12) {
      const s = this.step++ % 16;
      const at = this.nextStep;
      if (s === 0 || s === 6 || s === 10) this.tone(at, 'sine', 120, 36, 0.28, 0.55);
      if (sim.combo >= 1 && s % 4 === 2) this.burst(at, 'highpass', 7000, 5000, 0.05, 0.13);
      if (sim.combo >= 2 && (s === 4 || s === 12)) this.burst(at, 'bandpass', 1500, 600, 0.16, 0.36);
      if (sim.combo >= 3 && s % 2 === 0) this.tone(at, 'sawtooth', ROOT * 4 * semi(SCALE[(s * 3) % 8]), ROOT * 4 * semi(SCALE[(s * 3) % 8]), 0.13, 0.06);
      if (sim.combo >= 5 && s % 2 === 1) this.burst(at, 'highpass', 9000, 8000, 0.03, 0.09);
      this.nextStep += beat;
    }
  }
}
