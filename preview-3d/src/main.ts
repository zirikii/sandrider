import '@fontsource/saira-condensed/500.css';
import '@fontsource/saira-condensed/700.css';
import './ui/style.css';
import { Game } from './game';
import { planHold } from './sim/autopilot';
import type { AutopilotGoal } from './sim/autopilot';
import { InputState } from './input';
import { installTestApi } from './testApi';

const q = new URLSearchParams(location.search);
const testMode = q.has('test');
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);

const errors: string[] = [];
addEventListener('error', (e) => errors.push(String(e.message)));
addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

const game = new Game(document.querySelector<HTMLCanvasElement>('#view')!, document.querySelector<HTMLElement>('#hud')!, {
  seed: num('seed', testMode ? 3 : (Date.now() & 0xffff) + 1),
  scale: num('scale', Math.min(devicePixelRatio, 1.5)),
  shadows: num('shadows', 2048),
  samples: num('samples', 4),
});
const input = new InputState();
await game.load();
addEventListener('resize', () => game.resize());

input.onPress = () => {
  game.audio.start();
  if (!game.playing) {
    if (!testMode) game.reset(game.sim.seed);
    game.play();
  }
};

if (testMode) {
  installTestApi(game, input, errors);
  game.render(1 / 60);
} else {
  let last = performance.now();
  let tick = 0;
  let demoHold = false;
  const goal: AutopilotGoal = {};
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    input.poll();
    // The title screen plays itself.
    if (!game.playing && tick++ % 6 === 0) demoHold = planHold(game.sim, goal);
    game.sim.hold = game.playing ? input.held : demoHold;
    game.advance(dt);
    game.render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
