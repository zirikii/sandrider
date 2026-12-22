import type { SandriderSim, SimEvent } from '../sim/sim';

const HAZARD_NAME = { ridge: 'basalt', shelf: 'buried basalt', dredger: 'dredger', mothcraft: 'mothcraft', '': '' } as const;

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private callTimer = 0;
  private pop = 0;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="score" data-k="score">0</div><div class="meta" data-k="meta"></div>
      <div class="combo" data-k="combo"><span data-k="mult"></span><small>combo</small></div>
      <div class="pressure" data-k="pressure">Pressure<i><b data-k="bar"></b></i></div>
      <div class="call" data-k="call" role="status"></div>
      <div class="title" data-k="title"><h1>Sandrider</h1>
        <p>Hold to dive. Release to breach. Land along a falling slope to build your combo.</p>
        <p class="go">Press Space, click, or gamepad A to ride</p></div>`;
    root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => (this.el[e.dataset.k!] = e));
    this.setPlaying(false);
  }

  setPlaying(on: boolean): void {
    this.el.title.classList.toggle('hidden', on);
    for (const k of ['score', 'meta', 'pressure']) this.el[k].classList.toggle('hidden', !on);
  }

  private call(text: string, color: string, time = 0.9): void {
    this.el.call.textContent = text;
    this.el.call.style.color = color;
    this.callTimer = time;
  }

  onEvent(e: SimEvent): void {
    const pts = `+${Math.round(e.value)}`;
    switch (e.type) {
      case 'clean': this.pop = 1; this.call(`Clean entry ${pts}`, 'var(--sand)'); break;
      case 'perfect': this.pop = 1.5; this.call(`Perfect entry ${pts}`, 'var(--amber)'); break;
      case 'lumen': this.call(`Lumen surge ${pts}`, 'var(--teal)'); break;
      case 'nearMiss': this.call(`Near miss ${pts}`, 'var(--teal)'); break;
      case 'sloppy': this.call('Rough landing', 'var(--alarm)', 0.7); break;
      case 'crash': this.call(`Hit ${HAZARD_NAME[e.kind]}`, 'var(--alarm)', 1.1); break;
      case 'breach': case 'dive': case 'restart': break;
      default: { const never: never = e.type; throw new Error(`unknown event ${String(never)}`); }
    }
  }

  update(sim: SandriderSim, dt: number): void {
    this.callTimer -= dt;
    this.pop *= Math.exp(-8 * dt);
    this.el.score.textContent = Math.floor(sim.score).toLocaleString('en');
    this.el.meta.textContent = `${Math.floor(sim.x)} m     best ${Math.floor(sim.best).toLocaleString('en')}`;
    this.el.mult.textContent = `x${sim.multiplier}`;
    this.el.combo.classList.toggle('on', sim.combo > 0);
    this.el.combo.style.transform = `scale(${1 + this.pop * 0.35})`;
    this.el.bar.style.transform = `scaleX(${sim.pressure})`;
    this.el.call.style.opacity = String(Math.max(0, Math.min(1, this.callTimer * 4)));
  }
}
