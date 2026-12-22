import { defineConfig } from '@playwright/test';
import { launch } from './tests/browser.mjs';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', viewport: { width: 640, height: 360 }, launchOptions: launch.options, channel: launch.channel },
  webServer: { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: true },
});
