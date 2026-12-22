import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { TestApi } from '../../src/testApi';

declare global {
  interface Window {
    __SANDRIDER_TEST__: TestApi;
  }
}

const problems: string[] = [];

test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

async function open(page: Page): Promise<void> {
  await page.goto('/?test&scale=1&samples=0&shadows=512');
  await page.waitForFunction(() => window.__SANDRIDER_TEST__ !== undefined, null, { timeout: 90_000 });
  await page.evaluate(() => window.__SANDRIDER_TEST__.reset(1, { spawning: false }));
}

const advance = (page: Page, seconds: number) => page.evaluate((s) => window.__SANDRIDER_TEST__.advance(s), seconds);

test('Space dives and builds pressure; releasing breaches', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__SANDRIDER_TEST__.placeHead({ altitude: -1, vy: 0 }));
  await page.keyboard.down('Space');
  const deep = await advance(page, 0.8);
  expect(deep.held).toBe(true);
  expect(deep.depth).toBeGreaterThan(6);
  expect(deep.pressure).toBeGreaterThan(0.3);
  await page.keyboard.up('Space');
  let s = deep;
  for (let i = 0; i < 40 && !s.airborne; i++) s = await advance(page, 0.05);
  expect(s.airborne).toBe(true);
  expect(s.counts.breach).toBe(1);
  await page.evaluate(() => window.__SANDRIDER_TEST__.render());
});

test('clean landings raise the multiplier shown on the HUD', async ({ page }) => {
  await open(page);
  for (let i = 1; i <= 3; i++) {
    await page.evaluate(() => {
      const t = window.__SANDRIDER_TEST__;
      let x = 100;
      while (t.slope(x) > -0.3) x += 0.5;
      t.placeHead({ x, altitude: 0.05, vx: 34, vy: 34 * Math.tan(Math.atan(t.slope(x)) - 0.3) });
    });
    expect((await advance(page, 0.05)).combo).toBe(i);
  }
  await page.evaluate(() => window.__SANDRIDER_TEST__.render());
  await expect(page.locator('[data-k=mult]')).toHaveText('x4');
  await expect(page.locator('[data-k=call]')).toContainText('Clean entry');
});

test('a lumen cloud boosts speed and slows time', async ({ page }) => {
  await open(page);
  const before = await page.evaluate(() => {
    const t = window.__SANDRIDER_TEST__;
    const s = t.state();
    t.spawnLumen(s.x + 6, s.y + 1);
    return s;
  });
  const after = await advance(page, 0.15);
  expect(after.counts.lumen).toBe(1);
  expect(after.vx).toBeGreaterThan(before.vx + 6);
  expect(after.timeScale).toBeLessThan(1);
});

for (const [kind, altitude, label] of [['ridge', -5, 'Hit basalt'], ['dredger', 3, 'Hit dredger'], ['mothcraft', null, 'Hit mothcraft']] as const) {
  test(`hitting a ${kind} crashes, then restarts in 0.3s`, async ({ page }) => {
    await open(page);
    await page.evaluate(([k, alt]) => {
      const t = window.__SANDRIDER_TEST__;
      const h = t.spawnHazard(k, 200);
      t.placeHead({ x: 200, altitude: alt ?? h.y - t.height(200), vx: 30, vy: 0 });
    }, [kind, altitude] as const);
    const crashed = await advance(page, 1 / 60);
    expect(crashed.phase).toBe('crashed');
    expect(crashed.crashKind).toBe(kind);
    await page.evaluate(() => window.__SANDRIDER_TEST__.render());
    await expect(page.locator('[data-k=call]')).toHaveText(label);
    expect((await advance(page, 0.2)).phase).toBe('crashed');
    const back = await advance(page, 0.12);
    expect(back.phase).toBe('running');
    expect(back.run).toBe(1);
    expect(back.best).toBeGreaterThan(0);
  });
}

test('score rises over a piloted run and frames are not blank', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__SANDRIDER_TEST__.reset(33));
  const scores: number[] = [];
  for (let i = 0; i < 4; i++) {
    scores.push(await page.evaluate(() => {
      const t = window.__SANDRIDER_TEST__;
      let s = t.state();
      for (let k = 0; k < 30; k++) s = t.pilotFrame(1 / 20, {}, false);
      t.render();
      return s.score;
    }));
  }
  expect(scores).toEqual([...scores].sort((a, b) => a - b));
  expect(scores[3]).toBeGreaterThan(scores[0] + 100);
  const spread = await page.evaluate(() => {
    window.__SANDRIDER_TEST__.render();
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 36;
    const g = c.getContext('2d')!;
    g.drawImage(document.querySelector<HTMLCanvasElement>('#view')!, 0, 0, 64, 36);
    const d = g.getImageData(0, 0, 64, 36).data;
    let lo = 255;
    let hi = 0;
    for (let i = 0; i < d.length; i += 4) {
      lo = Math.min(lo, d[i]);
      hi = Math.max(hi, d[i]);
    }
    return hi - lo;
  });
  expect(spread).toBeGreaterThan(80);
});

test('live mode: a click starts play and the score climbs in real time', async ({ page }) => {
  await page.goto('/?scale=0.5&samples=0&shadows=0&seed=33');
  const title = page.locator('[data-k=title]');
  await expect(title).not.toHaveClass(/hidden/, { timeout: 90_000 });
  await expect(page.locator('[data-k=meta]')).not.toBeEmpty({ timeout: 90_000 });
  await page.mouse.click(320, 180);
  await expect(title).toHaveClass(/hidden/);
  await expect.poll(async () => Number((await page.locator('[data-k=score]').textContent())!.replace(/,/g, '')), { timeout: 60_000 }).toBeGreaterThan(20);
});

test('live mode: gamepad A starts play', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.assign(window, { fakePad: pad });
    navigator.getGamepads = () => [pad as unknown as Gamepad, null, null, null];
  });
  await page.goto('/?scale=0.5&samples=0&shadows=0&seed=33');
  await expect(page.locator('[data-k=meta]')).not.toBeEmpty({ timeout: 90_000 });
  await page.evaluate(() => {
    (window as unknown as { fakePad: { buttons: { pressed: boolean }[] } }).fakePad.buttons[0].pressed = true;
  });
  await expect(page.locator('[data-k=title]')).toHaveClass(/hidden/, { timeout: 30_000 });
});
