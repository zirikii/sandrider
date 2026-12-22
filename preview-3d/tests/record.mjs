/**
 * Records gameplay video and screenshots.
 *
 * A software renderer cannot reach 30 fps, so game time is stepped 1/30 s per
 * frame and each finished frame is encoded; playback is therefore true speed.
 * The look-ahead pilot decides, but every press goes through the real Space key.
 *
 * Usage: node tests/record.mjs [combo|hazards|stills ...]   (OUT_DIR overrides the output folder)
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { launch } from './browser.mjs';

const OUT = process.env.OUT_DIR ?? '/opt/cursor/artifacts';
const FPS = 30;
const want = process.argv.slice(2);
const wants = (name) => want.length === 0 || want.includes(name);
const problems = [];

mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: 4180 } });
const browser = await chromium.launch({ channel: launch.channel, args: launch.options.args });

async function open(width, height, showKey) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(120_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('http://localhost:4180/?test&scale=1&samples=4&shadows=2048');
  await page.waitForFunction(() => window.__SANDRIDER_TEST__ !== undefined);
  if (showKey) await page.evaluate(() => {
    const key = document.createElement('div');
    key.textContent = 'Space';
    key.style.cssText = 'position:fixed;right:36px;bottom:32px;padding:6px 26px;font:700 22px "Saira Condensed";color:#2a1206;background:#ffb052;border-radius:5px;opacity:.18';
    document.body.append(key);
    addEventListener('keydown', () => (key.style.opacity = '1'), true);
    addEventListener('keyup', () => (key.style.opacity = '.18'), true);
  });
  return page;
}

/** Plan, press or release the real key, advance one frame, draw it. */
async function frame(page, goal, draw = true) {
  const hold = await page.evaluate((g) => window.__SANDRIDER_TEST__.plan(g), goal);
  if (hold !== page.held) {
    await page.keyboard[hold ? 'down' : 'up']('Space');
    page.held = hold;
  }
  return page.evaluate(([dt, d]) => {
    const t = window.__SANDRIDER_TEST__;
    const s = t.advance(dt);
    if (d) t.render(dt);
    return s;
  }, [1 / FPS, draw]);
}

async function record(name, seconds, seed, goalAt, check) {
  const page = await open(1280, 720, true);
  await page.evaluate((s) => window.__SANDRIDER_TEST__.reset(s), seed);
  const file = `${OUT}/${name}.mp4`;
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const total = Math.round(seconds * FPS);
  let last;
  for (let i = 0; i < total; i++) {
    last = await frame(page, goalAt(i / FPS, last));
    const jpg = await page.screenshot({ type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(jpg)) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  const [code] = await once(ff, 'close');
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  console.log(file, JSON.stringify({ counts: last.counts, bestCombo: last.bestCombo, run: last.run, score: Math.round(last.score), best: Math.round(last.best) }));
  check(last);
  await page.close();
}

function must(ok, what) {
  if (!ok) throw new Error(`recording did not show: ${what}`);
}

if (wants('combo')) {
  await record('gameplay-dive-breach-combo', 18, 33, () => ({}), (s) => {
    must(s.counts.breach >= 4, 'four breaches');
    must(s.counts.lumen >= 1, 'a spice cloud');
    must(s.bestCombo >= 3, 'a combo of three');
    must(s.run === 0, 'an uninterrupted run');
  });
}

if (wants('hazards')) {
  // Dodge first, then ride into a dredger, restart, and ride into basalt.
  await record('gameplay-hazards-crash-restart', 15, 33, (t, s) => {
    if (t < 6.5) return {};
    return { crashInto: (s?.run ?? 0) === 0 ? 'dredger' : 'ridge' };
  }, (s) => {
    must(s.counts.nearMiss >= 1, 'a near miss');
    must(s.counts.crash >= 1, 'a crash');
    must(s.counts.restart >= 1, 'a restart');
  });
}

if (wants('stills')) {
  const page = await open(1920, 1080, false);
  const shot = async (name) => {
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log(`${OUT}/${name}.png`);
  };
  await shot('title-desert-vista');
  await page.evaluate(() => window.__SANDRIDER_TEST__.reset(33));
  const until = async (name, test) => {
    let launched = -1;
    for (let i = 0; i < 700; i++) {
      const s = await frame(page, {}, false);
      if (launched < 0 && !test(s)) continue;
      // Draw a run-up so the particle systems are populated.
      if (launched < 0) launched = i;
      await page.evaluate((dt) => window.__SANDRIDER_TEST__.render(dt), 1 / FPS);
      if (i - launched >= 9) return shot(name);
    }
    throw new Error(`never reached: ${name}`);
  };
  await until('subterranean-dive', (s) => s.depth > 8 && s.vy < 0);
  await until('breach-sand-plume', (s) => !s.airborne && s.depth < 2.5 && s.vy > 26);
  await until('hud-combo', (s) => s.combo >= 3 && s.airborne);
  await page.close();
}

await browser.close();
await new Promise((r) => server.httpServer.close(r));
if (problems.length) throw new Error(`runtime errors: ${problems.join(' | ')}`);
